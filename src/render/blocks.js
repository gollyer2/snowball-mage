// Draws every piece that can move: stones, beams, tiles, glass, trees, rocks. Where each one is lives
// in a texture; the meshes are drawn as instances that look themselves up there. The snow lying on
// ledges and roofs is one continuous blanket that opens where a neighbour is gone.
import * as THREE from 'three';
import { clamp01, lerp, quatRot } from '../core/util.js';
import { MAT, SHAPE } from '../world/build.js';
import { breakOf } from '../world/layout.js';
import { SPACE } from './fold.js';
import { HEAD, ICE, LIGHT, mat, SEE, SNOW, TILES, U } from './glsl.js';

const W = 512, PER = W / 4;            // four texels per piece in each of the two textures

export const FETCH = /* glsl */ `
uniform highp sampler2D uDyn, uFix; uniform float uAlpha, uSimT;
attribute float aId;
vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
struct Piece { vec3 p; vec4 q; float vis; vec3 h; float taper; float m, seed, tag, cap; float frost, heat, chr, since; float lit, open, shake, snow; };
Piece piece(){
  int i=int(aId+.5); ivec2 b=ivec2((i%${PER})*4,i/${PER}); Piece o;
  vec4 a0=texelFetch(uDyn,b,0), a1=texelFetch(uDyn,b+ivec2(1,0),0), a2=texelFetch(uDyn,b+ivec2(2,0),0), a3=texelFetch(uDyn,b+ivec2(3,0),0);
  o.p=mix(a0.xyz,a2.xyz,uAlpha); if(dot(a1,a3)<0.) a1=-a1; o.q=normalize(mix(a1,a3,uAlpha)); o.vis=min(a0.w,a2.w);
  vec4 f0=texelFetch(uFix,b,0), f1=texelFetch(uFix,b+ivec2(1,0),0), f2=texelFetch(uFix,b+ivec2(2,0),0), f3=texelFetch(uFix,b+ivec2(3,0),0);
  o.h=f0.xyz; o.taper=f0.w; o.m=f1.x; o.seed=f1.y; o.tag=f1.z; o.cap=f1.w; o.frost=f2.x; o.heat=f2.y; o.chr=f2.z; o.since=f2.w; o.lit=f3.x; o.open=f3.y; o.shake=f3.z; o.snow=f3.w;
  return o;
}
`;

// Where a tree breaks: a jagged line round the trunk, at a height (in metres of a tree of size 1) that goes with its seed.
export const JAG = /* glsl */ `float jag(float a, float s){ float b=a*.159155; return .16*cos(a-s*39.)+.10*(abs(fract(b*5.+s*3.1)*2.-1.)-.5)+.13*(abs(fract(b*11.+s*9.7)*2.-1.)-.5)*(.4+.6*abs(fract(b*3.+s)*2.-1.)); }
`;


const SHAPE_VS = /* glsl */ `
uniform float uSlice; uniform float uKind;
void shapeIt(Piece o, inout vec3 l, inout vec3 n){
  vec3 s=sign(position), a=abs(position), f=o.h*2.;
  if(uSlice>.5){
    vec3 c=min(vec3(.15),f*.32), hi=step(vec3(.35),a);
    l=s*mix(a/.35*(o.h-c),o.h-(.5-a)/.15*c,hi);
    vec3 k=mix((o.h-c)/.35,c/.15,hi); n=normalize(normal/max(k,vec3(.02)));
  } else { l=position*f; n=normalize(normal/max(f,vec3(.02))); }
  l.x*=1.+o.taper*(l.z/f.z);
  if(uKind>.5&&uKind<1.5){ // ice pushing up out of the ground
    float t=clamp((uSimT-o.since)/.24,0.,1.); float e=1.-pow(1.-t,3.); e+=sin(t*PI)*.12; l.y=-o.h.y+(l.y+o.h.y)*e; l.xz*=sqrt(max(e,0.));
  }
  if(uKind>1.5&&uKind<2.5){ // a flag in the wind
    float x=position.x+.5; l.z+=sin(position.x*7.-uTime*6.3+o.seed*9.)*.16*x*f.x*.6+sin(position.y*4.+position.x*3.-uTime*4.1)*.05*x*f.x; l.y-=x*x*f.y*.22; }
}
`;

const DEPTH_FS = 'void main(){}';

export class Blocks {
  constructor(scene, shadows, world, gltf, trees) {
    this.w = world; this.scene = scene; this.shadows = shadows;
    const n = (this.n = world.count), rows = Math.ceil(n / PER);
    this.dyn = new Float32Array(W * rows * 4); this.fix = new Float32Array(W * rows * 4);
    const mk = (d) => { const t = new THREE.DataTexture(d, W, rows, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
    this.tDyn = mk(this.dyn); this.tFix = mk(this.fix);
    this.uni = { uDyn: { value: this.tDyn }, uFix: { value: this.tFix }, uSimT: { value: 0 } };
    this.state = new Uint8Array(n);
    this.cur = new Float32Array(n * 3);
    this.rad = new Float32Array(n);
    this.pending = [];
    this.gone = new Map(); this.way = null;
    this.batches = [];
    this.gltf = gltf;
    this.trees = trees;
    this.capNeighbours();
    this.reset();
    this.build();
  }

  geo(name) {
    const o = this.gltf.get(name) || this.trees?.get(name);
    return o || null;
  }

  // ------------------------------------------------------------------------------------------ state

  reset() {
    const { w, n, dyn, fix } = this;
    for (let i = 0; i < n; i++) {
      const o = i * 16, r = i * 7, spare = i >= w.firstExtra;
      for (const k of [0, 8]) {
        dyn[o + k] = w.rest[r]; dyn[o + k + 1] = w.rest[r + 1]; dyn[o + k + 2] = w.rest[r + 2]; dyn[o + k + 3] = spare ? 0 : 1;
        dyn[o + k + 4] = w.rest[r + 3]; dyn[o + k + 5] = w.rest[r + 4]; dyn[o + k + 6] = w.rest[r + 5]; dyn[o + k + 7] = w.rest[r + 6];
      }
      this.cur[i * 3] = w.rest[r]; this.cur[i * 3 + 1] = w.rest[r + 1]; this.cur[i * 3 + 2] = w.rest[r + 2];
      this.state[i] = spare ? 6 : 0;
      this.fixOne(i);
    }
    this.tDyn.needsUpdate = this.tFix.needsUpdate = true;
    this.pending.length = 0;
  }

  fixOne(i) {
    const { w, fix } = this, o = i * 16, s = w.struct[i] >= 0 ? w.structs[w.struct[i]] : null;
    fix[o] = w.half[i * 3]; fix[o + 1] = w.half[i * 3 + 1]; fix[o + 2] = w.half[i * 3 + 2]; fix[o + 3] = w.taper[i];
    fix[o + 4] = w.mat[i]; fix[o + 5] = w.seed[i]; fix[o + 6] = w.tag[i]; fix[o + 7] = w.cap[i];
    fix[o + 8] = fix[o + 9] = fix[o + 10] = 0; fix[o + 11] = -9;
    fix[o + 12] = s && s.hearth ? 1 : s && s.name === 'barn' ? 0 : 0.55; fix[o + 13] = this.openAtRest ? this.openAtRest[i] : 15; fix[o + 14] = -9; fix[o + 15] = 1;
    this.rad[i] = Math.hypot(w.half[i * 3], w.half[i * 3 + 1], w.half[i * 3 + 2]) * (w.shape[i] >= 32 && w.shape[i] < 40 ? 1.1 : 1);
  }

  // Which ledges lie side by side, so that their snow joins up.
  capNeighbours() {
    const { w } = this, N = w.nBlocks, cell = 1.2, grid = new Map(), key = (a, b, c) => (a + 512) * 1048576 + (b + 512) * 1024 + c + 512;
    const top = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      if (w.cap[i] <= 0) continue;
      const q = w.rest.subarray(i * 7 + 3, i * 7 + 7), t = quatRot(q, 0, w.half[i * 3 + 1], 0);
      top[i * 3] = w.rest[i * 7] + t[0]; top[i * 3 + 1] = w.rest[i * 7 + 1] + t[1]; top[i * 3 + 2] = w.rest[i * 7 + 2] + t[2];
      const k = key(Math.floor(top[i * 3] / cell), Math.floor(top[i * 3 + 1] / cell), Math.floor(top[i * 3 + 2] / cell));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
    this.nb = new Int32Array(N * 4).fill(-1);
    this.rev = Array.from({ length: N }, () => []);
    this.openAtRest = new Float32Array(this.n).fill(15);
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < N; i++) {
      if (w.cap[i] <= 0) continue;
      const q = w.rest.subarray(i * 7 + 3, i * 7 + 7);
      let open = 15;
      D.forEach(([a, b], s) => {
        const e = quatRot(q, a * (w.half[i * 3] + 0.1), w.half[i * 3 + 1], b * (w.half[i * 3 + 2] + 0.1));
        const x = w.rest[i * 7] + e[0], y = w.rest[i * 7 + 1] + e[1], z = w.rest[i * 7 + 2] + e[2];
        const ci = Math.floor(x / cell), cj = Math.floor(y / cell), ck = Math.floor(z / cell);
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let t = -1; t <= 1; t++) for (const j of grid.get(key(ci + u, cj + v, ck + t)) || []) {
          if (j === i || this.nb[i * 4 + s] >= 0) continue;
          const r = w.rest.subarray(j * 7 + 3, j * 7 + 7), l = quatRot([-r[0], -r[1], -r[2], r[3]], x - w.rest[j * 7], y - w.rest[j * 7 + 1], z - w.rest[j * 7 + 2]);
          if (Math.abs(l[0]) < w.half[j * 3] + 0.05 && Math.abs(l[2]) < w.half[j * 3 + 2] + 0.05 && Math.abs(l[1] - w.half[j * 3 + 1]) < 0.16) { this.nb[i * 4 + s] = j; this.rev[j].push(i * 4 + s); open &= ~(1 << s); }
        }
      });
      this.openAtRest[i] = open;
    }
  }

  // One step of the simulation arrives. Returns the pieces that have just come loose.
  apply(st, freed) {
    const { dyn, cur, state } = this;
    // Last step's movers rest where they are unless they move again.
    for (const i of this.pending) { const o = i * 16; for (let k = 0; k < 8; k++) dyn[o + k] = dyn[o + 8 + k]; }
    this.pending.length = 0;
    const B = st.blocks;
    let lo = this.n, hi = -1;
    for (let k = 0; k < B.length; k += 9) {
      const i = B[k], o = i * 16, s = B[k + 8], was = state[i];
      const vis = s === 4 || s === 6 ? 0 : 1, fresh = dyn[o + 11] === 0 && vis;
      if (fresh) { dyn[o] = B[k + 1]; dyn[o + 1] = B[k + 2]; dyn[o + 2] = B[k + 3]; dyn[o + 4] = B[k + 4]; dyn[o + 5] = B[k + 5]; dyn[o + 6] = B[k + 6]; dyn[o + 7] = B[k + 7]; }
      dyn[o + 3] = vis;
      dyn[o + 8] = B[k + 1]; dyn[o + 9] = B[k + 2]; dyn[o + 10] = B[k + 3]; dyn[o + 11] = vis;
      dyn[o + 12] = B[k + 4]; dyn[o + 13] = B[k + 5]; dyn[o + 14] = B[k + 6]; dyn[o + 15] = B[k + 7];
      cur[i * 3] = B[k + 1]; cur[i * 3 + 1] = B[k + 2]; cur[i * 3 + 2] = B[k + 3];
      this.pending.push(i);
      if (i < lo) lo = i;
      if (i > hi) hi = i;
      if (s !== was) {
        state[i] = s;
        if (was === 0) { this.capGone(i); if (freed) freed.push(i); }
        else if (s === 0) this.capBack(i);
        if ((was === 0 || s === 0) && i >= this.w.firstTree && i < this.w.firstRock) { this.fix[o + 6] = s ? breakOf(this.w.seed[i]) : 0; this.fixDirty = true; this.onTree?.(i, s); }
      }
    }
    if (hi >= 0 || this.tail) this.tDyn.needsUpdate = true;
    this.tail = hi >= 0;
    const L = st.look;
    for (let k = 0; k < L.length; k += 6) { const o = L[k] * 16; this.fix[o + 8] = L[k + 1]; this.fix[o + 9] = L[k + 2]; this.fix[o + 10] = L[k + 3]; this.fix[o + 11] = L[k + 5]; if (L[k] >= this.w.firstTree && L[k] < this.w.firstRock && this.state[L[k]]) this.onTree?.(L[k], this.state[L[k]]); }
    if (L.length || this.fixDirty) { this.tFix.needsUpdate = true; this.fixDirty = false; }
    this.uni.uSimT.value = st.time;
  }

  capGone(i) {
    if (i >= this.w.nBlocks) return;
    for (const r of this.rev[i]) { const j = r >> 2; this.fix[j * 16 + 13] |= 1 << (r & 3); }
    this.fix[i * 16 + 12] *= 0.0;
    this.fixDirty = true;
  }
  capBack(i) {
    if (i >= this.w.nBlocks) return;
    let open = this.openAtRest[i];
    for (let s = 0; s < 4; s++) { const j = this.nb[i * 4 + s]; if (j >= 0 && this.state[j] !== 0) open |= 1 << s; }
    this.fix[i * 16 + 13] = open;
    for (const r of this.rev[i]) { const j = r >> 2; this.fix[j * 16 + 13] &= ~(1 << (r & 3)); }
    const s = this.w.struct[i] >= 0 ? this.w.structs[this.w.struct[i]] : null;
    this.fix[i * 16 + 12] = s && s.hearth ? 1 : 0.55;
    this.fixDirty = true;
  }
  setLit(structId, v) { const s = this.w.structs[structId]; for (let i = s.first; i < s.first + s.count; i++) this.fix[i * 16 + 12] = v; this.fixDirty = true; }
  shake(i, t, snow) { this.fix[i * 16 + 14] = t; if (snow !== undefined) this.fix[i * 16 + 15] = snow; this.fixDirty = true; }
  spare(i, m, s, h, tag = 0) {
    const w = this.w; w.tag[i] = tag; w.mat[i] = m; w.shape[i] = s; w.half.set(h, i * 3); w.taper[i] = 0; w.cap[i] = 0;
    const o = i * 16, keep = [this.fix[o + 8], this.fix[o + 9], this.fix[o + 10], this.fix[o + 11]];
    this.fixOne(i);
    this.fix.set(keep, o + 8);
    this.fixDirty = true;
    // The same spare piece may have been something else before.
    for (const q of this.batches) if (q.has.delete(i)) q.ids.splice(q.ids.indexOf(i), 1);
    if (s === SHAPE.plate) return; // the boss's own plates bring their own mesh
    const b = this.batchOf(i);
    if (b) { b.has.add(i); b.ids.push(i); }
  }

  // ------------------------------------------------------------------------------------------ meshes

  meshName(i) {
    const m = this.w.mat[i], s = this.w.shape[i], q = Math.floor(this.w.seed[i] * 997), S = SHAPE;
    const pick = (b, n) => `${b}_${'abcd'[q % n]}`;
    if (s >= 40) return `rock_${'abc'[s - 40]}`;
    if (s >= 32) return s === 35 ? 'birch' : `pine_${'abc'[s - 32]}`;
    switch (s) {
      case S.block: return m === MAT.brick ? pick('brick', 2) : pick('stone', 4);
      case S.beam: return pick('beam', 2);
      case S.plank: return pick('plank', 2);
      case S.panel: return 'panel';
      case S.shingle: return m === MAT.slate ? pick('slate', 2) : pick('tile', 3);
      case S.window: return 'window';
      case S.door: return 'door';
      case S.drum: return m === MAT.stone ? 'pillar' : m === MAT.hay ? 'hay' : 'barrel';
      case S.log: return 'log';
      case S.ball: return 'ball';
      case S.crate: return 'crate';
      case S.hearth: return 'hearth';
      case S.bell: return 'bell';
      case S.hat: return 'hat';
      case S.carrot: return 'carrot';
      case S.sail: return 'sail';
      case S.flag: return 'flag';
      case S.wheel: return 'wheel';
      case S.shard: return pick('shard', 4);
      default: return 'stone_a';
    }
  }

  batchOf(i) {
    const name = this.meshName(i);
    let b = this.batches.find((q) => q.name === name);
    if (!b) b = this.addBatch(name);
    return b;
  }

  addBatch(name) {
    const tree = /^(pine|birch)/.test(name);
    const lods = tree ? [this.geo(name + '_0'), this.geo(name + '_1'), this.geo(name + '_2')] : [this.geo(name), this.geo(name + '_lo')];
    if (!lods[0]) { lods[0] = this.geo('stone_a'); lods[1] = this.geo('stone_a_lo'); }
    for (let k = 1; k < lods.length; k++) lods[k] = lods[k] || lods[k - 1];
    const slice = /^(stone|brick|beam|plank|panel|tile|slate|window|door|crate)/.test(name) ? 1 : 0;
    const kind = name.startsWith('shard') ? 1 : name === 'flag' ? 2 : name === 'sail' ? 3 : name === 'birch' ? 1 : 0;
    const uni = { ...this.uni, uSlice: { value: slice }, uKind: { value: kind } };
    const main = tree ? treeMaterial(uni) : blockMaterial(uni), dep = tree ? treeMaterial(uni, true) : blockMaterial(uni, true);
    const b = { name, tree, ids: [], has: new Set(), main: [], shad: [] };
    const cap = /^(shard|stone_a)/.test(name) ? 1600 : this.countFor(name) + 40;
    const inst = (geo) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = geo.index;
      for (const k of ['position', 'normal', 'color']) if (geo.attributes[k]) g.setAttribute(k, geo.attributes[k]);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aId', a);
      g.instanceCount = 0;
      return { g, a, n: 0, cap };
    };
    lods.forEach((geo) => { const q = inst(geo); q.mesh = new THREE.Mesh(q.g, main); q.mesh.frustumCulled = false; q.mesh.renderOrder = tree ? 5 : 0; this.scene.add(q.mesh); b.main.push(q); });
    // Shadows: the near cascade takes the light mesh, the far one the lightest. Big stones throw the shadow of their full form near by: the light one lies a hair in front of it here and there, and draws stripes on it.
    if (!tree) { dep.polygonOffset = true; dep.polygonOffsetFactor = 1.1; dep.polygonOffsetUnits = 1; }
    for (let c = 0; c < 2; c++) { const q = inst(lods[tree ? 1 + c : /^rock/.test(name) && !c ? 0 : 1]); q.mesh = new THREE.Mesh(q.g, dep); q.mesh.frustumCulled = false; q.mesh.layers.set(c + 1); this.shadows.add(q.mesh); b.shad.push(q); }
    this.batches.push(b);
    return b;
  }

  countFor(name) { let n = 0; for (let i = 0; i < this.w.firstExtra; i++) if (this.meshName(i) === name) n++; return n; }

  build() {
    for (let i = 0; i < this.w.firstExtra; i++) { const b = this.batchOf(i); b.ids.push(i); b.has.add(i); }
    this.addBatch('shard_a'); this.addBatch('shard_b'); this.addBatch('shard_c'); this.addBatch('shard_d');
    // The snow blanket.
    const caps = []; for (let i = 0; i < this.w.nBlocks; i++) if (this.w.cap[i] > 0) caps.push(i);
    this.caps = { ids: caps, main: [], shad: [] };
    const mk = (k, dep, layer) => {
      const base = new THREE.PlaneGeometry(2, 2, k, k).rotateX(-Math.PI / 2), g = new THREE.InstancedBufferGeometry();
      g.index = base.index; g.setAttribute('position', base.attributes.position);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(caps.length + 1), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aId', a); g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, capMaterial(this.uni, dep)); mesh.frustumCulled = false;
      if (dep) { mesh.layers.set(layer); this.shadows.add(mesh); } else { mesh.renderOrder = 1; this.scene.add(mesh); }
      return { g, a, n: 0, mesh };
    };
    this.caps.main = [mk(10, false), mk(4, false)];
    this.caps.shad = [mk(4, true, 1), mk(2, true, 2)];
  }

  // How much of a tree is gone, 0 to 1, because it stands between the eye (E, d metres away) and the mage, or the eye is in
  // it. It goes and comes back within a moment, as a whole, and never stays half there. Where something great is to be seen
  // (way: from where, which way, how wide and how far), so does every tree that would take up much of that picture.
  aside(i, E, d, dt) {
    const was = this.gone.get(i) || 0, S = U.uSee.value, W = this.way; if (!was && !W && (d > 9 || S.w <= 0)) return 0;
    let to = 0;
    if (S.w > 0 && (was || d <= 9)) {
      const o = i * 16, { dyn, fix } = this, h = fix[o + 1], s = fix[o] / 0.24, q = [-dyn[o + 12], -dyn[o + 13], -dyn[o + 14], dyn[o + 15]], x = dyn[o + 8], y = dyn[o + 9], z = dyn[o + 10];
      const a = quatRot(q, E.x - x, E.y - y, E.z - z), m = quatRot(q, S.x - x, S.y - y, S.z - z), dx = m[0] - a[0], dz = m[2] - a[2], wide = (v) => s * lerp(2.1, 1.1, clamp01((v / h) * 0.5 + 0.5)); // as the tree has them
      const t = -(a[0] * dx + a[2] * dz) / Math.max(dx * dx + dz * dz, 0.01), u = clamp01(t), v = a[1] + (m[1] - a[1]) * u, more = was > 0 ? 0.12 : 0; // once gone, it waits until there is room
      const inside = Math.hypot(Math.max(Math.hypot(a[0], a[2]) - wide(a[1]), 0), Math.max(Math.abs(a[1]) - h, 0)) < 0.25 + more * 2.5, before = Math.hypot(a[0] + dx * u, a[2] + dz * u) < wide(v) * (0.86 + more) && t < 0.97 + more * 0.3 && v < h * (0.93 + more * 0.4);
      to = inside || before ? 1 : 0;
    }
    if (W && !to) {
      const o = i * 16, { dyn, fix } = this, w = (fix[o] / 0.24) * 2, x = dyn[o + 8] - W.x, z = dyn[o + 10] - W.z, a = x * W.fx + z * W.fz, b = z * W.fx - x * W.fz, more = was > 0 ? 1.15 : 1;
      if (a > -w && a < W.D - 4 && dyn[o + 9] + fix[o + 1] > W.y + a * W.low) to = (w * more > 0.115 * W.w * a && Math.abs(b) < (Math.max(a, 0) * W.w + w) * more) || Math.abs(b - a * W.s) < (w * 0.8 + (3.4 * a) / W.D) * more ? 2 : 0;
    }
    const k = to ? Math.min(1, was + dt / (to > 1 ? 0.45 : 0.13)) : Math.max(0, was - dt / 0.2); if (k > 0) this.gone.set(i, k); else this.gone.delete(i); return k;
  }

  // Sorts the pieces into what the camera and the two shadow maps can see.
  cull(cam, planes, s0, s1, lod = 1, dt = 1 / 60) {
    const { cur, rad, state } = this, cx = cam.x, cy = cam.y, cz = cam.z;
    const P = planes, seen = (x, y, z, r) => { for (let k = 0; k < 20; k += 4) if (P[k] * x + P[k + 1] * y + P[k + 2] * z + P[k + 3] < -r) return false; return true; };
    const inBox = (m, x, y, z, r) => { const e = m.e, u = e[0] * x + e[4] * y + e[8] * z + e[12], v = e[1] * x + e[5] * y + e[9] * z + e[13]; return Math.abs(u - 0.5) < 0.5 + r * m.k && Math.abs(v - 0.5) < 0.5 + r * m.k; };
    const fill = (b, cuts, isCap) => {
      for (const q of b.main) q.n = 0;
      for (const q of b.shad) q.n = 0;
      for (const i of b.ids) {
        const st = state[i];
        if (st === 4 || st === 6 || (isCap && st !== 0)) continue;
        const x = cur[i * 3], y = cur[i * 3 + 1], z = cur[i * 3 + 2], r = rad[i];
        let X = x, Y = y, Z = z; if (SPACE.on) { const f = SPACE.at(x, y, z); X = f[0]; Y = f[1]; Z = f[2]; } // while the valley is folded, a piece is where it is seen
        if (seen(X, Y, Z, r + (SPACE.on ? 1.5 : 0.4))) {
          const d = Math.hypot(X - cx, Y - cy, Z - cz) - r * 0.5;
          let l = 0; while (l < cuts.length && d > cuts[l] * lod) l++;
          const q = b.main[l]; if (q.n < q.a.array.length) q.a.array[q.n++] = b.tree && !isCap ? i + 0.45 * this.aside(i, cam, d, dt) : i;
        }
        if (this.way && b.tree && this.gone.get(i) >= 1) continue; // and its shadow with it
        if (inBox(s0, x, y, z, r)) { const q = b.shad[0]; if (q.n < q.a.array.length) q.a.array[q.n++] = i; }
        if (inBox(s1, x, y, z, r)) { const q = b.shad[1]; if (q.n < q.a.array.length) q.a.array[q.n++] = i; }
      }
      for (const q of [...b.main, ...b.shad]) { q.g.instanceCount = q.n; q.mesh.visible = q.n > 0; if (q.n) { q.a.clearUpdateRanges(); q.a.addUpdateRange(0, q.n); q.a.needsUpdate = true; } }
    };
    for (const b of this.batches) fill(b, b.tree ? [34, 88] : [b.name.startsWith('rock') ? 60 : 42], false);
    fill(this.caps, [30], true);
  }
}

// ----------------------------------------------------------------------------------------- materials

const L = (n) => TILES.indexOf(n);
const v3 = (r, g, b) => `vec3(${r},${g},${b})`;
//            base colour          second colour        tile          scale normal rough metal
const LOOK = [
  [v3(0.285, 0.275, 0.315), v3(0.36, 0.315, 0.29), 'stone', 0.42, 0.85, 0.86, 0],
  [v3(0.36, 0.145, 0.095), v3(0.25, 0.115, 0.10), 'brick', 0.62, 0.8, 0.85, 0],
  [v3(0.170, 0.092, 0.050), v3(0.245, 0.140, 0.075), 'wood', 0.42, 0.9, 0.78, 0],
  [v3(0.285, 0.165, 0.088), v3(0.36, 0.235, 0.135), 'wood', 0.40, 0.8, 0.80, 0],
  [v3(0.70, 0.59, 0.44), v3(0.60, 0.46, 0.34), 'plaster', 0.40, 0.6, 0.90, 0],
  [v3(0.42, 0.125, 0.062), v3(0.33, 0.150, 0.105), 'clay', 0.52, 0.8, 0.74, 0],
  [v3(0.130, 0.150, 0.225), v3(0.180, 0.165, 0.210), 'slate', 0.5, 0.9, 0.62, 0],
  [v3(0.115, 0.075, 0.048), v3(0.150, 0.100, 0.060), 'wood', 0.5, 0.6, 0.6, 0],
  [v3(0.100, 0.096, 0.112), v3(0.230, 0.110, 0.060), 'iron', 0.5, 0.8, 0.52, 0.7],
  [v3(0.205, 0.098, 0.052), v3(0.150, 0.075, 0.045), 'wood', 0.42, 0.9, 0.72, 0],
  [v3(0.54, 0.38, 0.135), v3(0.43, 0.285, 0.105), 'hay', 0.6, 1.0, 0.92, 0],
  [v3(0.86, 0.895, 0.96), v3(0.80, 0.85, 0.95), 'snow', 0.6, 0.6, 0.9, 0],
  [v3(0.50, 0.050, 0.045), v3(0.34, 0.035, 0.045), 'cloth', 0.8, 0.5, 0.95, 0],
  [v3(0.36, 0.63, 0.78), v3(0.62, 0.84, 0.93), 'ice', 0.3, 0.5, 0.16, 0],
  [v3(0.55, 0.335, 0.115), v3(0.30, 0.260, 0.130), 'iron', 0.5, 0.5, 0.36, 1],
];
const f = (x) => Number(x).toFixed(3);
const TABLES = /* glsl */ `
const vec3 BASE[15]=vec3[15](${LOOK.map((l) => l[0]).join(',')});
const vec3 ALT[15]=vec3[15](${LOOK.map((l) => l[1]).join(',')});
const vec4 SURF[15]=vec4[15](${LOOK.map((l) => `vec4(${f(l[3])},${f(l[4])},${f(l[5])},${f(l[6])})`).join(',')});
const int LAYER[15]=int[15](${LOOK.map((l) => L(l[2])).join(',')});
`;

function blockMaterial(uni, depth) {
  const vs = /* glsl */ `${HEAD}${FETCH}
    varying vec3 vP, vL, vN; varying vec3 vC; flat varying vec4 vQ; flat varying vec4 vA; flat varying vec4 vF; flat varying vec4 vS; flat varying vec3 vH;
    ${SHAPE_VS}
    void main(){
      Piece o=piece(); if(o.vis<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
      vec3 l,n; shapeIt(o,l,n);
      if(o.shake>uSimT-.5){ float k=(uSimT-o.shake)*2.; l+=vec3(sin(uTime*90.+o.seed*50.),0.,cos(uTime*83.+o.seed*70.))*.012*(1.-k); }
      vP=o.p+qrot(o.q,l); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      #ifndef DEPTH
      vL=l+vec3(o.seed*7.3,o.seed*3.1,o.seed*11.7); vN=n; vC=color.rgb; vQ=o.q;
      float lg=o.h.x>=o.h.y&&o.h.x>=o.h.z?0.:(o.h.y>=o.h.z?1.:2.); vA=vec4(o.m,o.seed,o.tag,lg); vF=vec4(o.frost*clamp((uSimT-o.since)*3.2,0.,1.),o.heat,o.chr,o.cap); vS=vec4(o.m<.5&&o.tag>6.5?uSimT-o.since:o.lit,o.snow,o.h.y,max(o.h.x,o.h.z)); vH=o.h;
      #endif
    }`;
  if (depth) return mat({ vs, fs: DEPTH_FS, uniforms: uni, defines: { DEPTH: 1 }, extra: { vertexColors: true, colorWrite: false } });
  return mat({
    world: 1, vs, uniforms: uni, extra: { vertexColors: true, alphaToCoverage: true },
    fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE}${SEE}${TABLES}
    uniform highp sampler2DArray uTileN, uTileC;
    varying vec3 vP, vL, vN; varying vec3 vC; flat varying vec4 vQ; flat varying vec4 vA; flat varying vec4 vF; flat varying vec4 vS; flat varying vec3 vH;
    vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
    void main(){
      see(vP,vH); int m=int(vA.x+.5), lg=int(vA.w+.5); vec3 n0=normalize(vN), a=abs(n0), V=normalize(uCam-vP); float D=distance(uCam,vP);
      int fx=a.x>a.y&&a.x>a.z?0:(a.y>a.z?1:2); vec3 dx=dFdx(vL), dy=dFdy(vL);
      // paint runs along the grain; stone and plaster simply face outwards
      int ui,vi; bool wood=m==2||m==3||m==9||m==7||m==10;
      if(wood&&fx!=lg){ ui=lg; vi=3-fx-lg; } else { ui=fx==0?2:0; vi=fx==1?2:1; }
      vec4 sf=SURF[m]; float sc=sf.x; vec2 uv=vec2(vL[ui],vL[vi])*sc, gx=vec2(dx[ui],dx[vi])*sc, gy=vec2(dy[ui],dy[vi])*sc;
      vec3 T=vec3(0.), B=vec3(0.); T[ui]=1.; B[vi]=1.;
      float part=vC.b; vec4 tN=textureGrad(uTileN,vec3(uv,float(LAYER[m])),gx,gy), tC=textureGrad(uTileC,vec3(uv,float(LAYER[m])),gx,gy);
      vec2 t=tN.rg*2.-1.; vec3 nl=normalize(n0+(T*t.x+B*t.y)*sf.y*smoothstep(70.,18.,D));
      vec3 N=normalize(qrot(vQ,nl)), Ng=normalize(qrot(vQ,n0));
      float s1=vA.y, s2=fract(vA.y*17.3), s3=fract(vA.y*41.7);
      vec3 alb=mix(BASE[m],ALT[m],sat((tC.g-.5)*1.1+s2*.75)); alb*=(.42+tC.r*1.16)*(.84+.34*s1); alb*=mix(vec3(1.),vec3(1.05,.98,.92),s3);
      float rough=sf.z*(.72+tC.b*.42), metal=sf.w, ao=vC.g*mix(1.,tN.b,.75);
      if(wood&&fx==lg) alb*=.62;
      alb=mix(alb,alb*1.55+.025,vC.r*vC.r*.55*(.4+tC.r)); alb*=mix(.62,1.,ao);
      vec3 emi=vec3(0.); int tag=int(vA.z+.5); float fl=.86+.14*sin(uTime*7.+s1*40.)*sin(uTime*11.3+s2*20.);
      // the parts that are made of something else
      if(m==7&&part>.75){ // panes
        vec3 tint=vec3(1.,.56,.20); if(tag>=10) tint=tag==10?vec3(1.,.16,.06):tag==11?vec3(.10,.34,1.):tag==12?vec3(1.,.62,.09):vec3(.10,.72,.32);
        float q=.55+.45*nz(vP.xy*3.+vP.z*3.); alb=tint*.12; rough=.18; metal=0.; float li=vS.x; if(li<-.5){ float w=fract(s1*7.7+s2*3.1)*.62, on=smoothstep(w+.10,w+.22,uNight.x); li=max((-1.-li)*(1.-uYear.x),on*1.35*(1.+2.6*smoothstep(30.,90.,D))); } emi=tint*max(li,0.)*(1.7+q*1.6)*fl; emi+=skyLight(reflect(-V,N))*.18; }
      else if(m==7&&part>.25){ alb=vec3(.09); rough=.5; metal=.8; }
      if(m==0&&tag==7){ // a piece of the moon: pale dust, small craters, and light that dies away in its cracks
        float pit=0., rm=0.; for(int k=0;k<2;k++){ vec3 q=vL*(k==0?1.25:2.9)+float(k)*5.1, o=floor(q); for(int z=-1;z<=0;z++) for(int y=-1;y<=0;y++) for(int x=-1;x<=0;x++){ vec3 e=o+vec3(x,y,z)+step(.5,q-o), h=h33(e+3.7); float r=.16+.26*h.x, d=length(q-e-.5-(h-.5)*.5)/r; pit=max(pit,smoothstep(1.,.55,d)*(k==0?1.:.7)); rm=max(rm,smoothstep(.28,.0,abs(d-1.05))*(k==0?1.:.6)); } }
        alb=mix(vec3(.46,.52,.66),vec3(.70,.76,.90),tC.g*.7+.3*s1)*(.66+tC.r*.6); alb*=mix(1.,.66,pit); alb=mix(alb,vec3(.86,.89,.95),rm*.5*(1.-pit)); rough=.96; metal=0.; ao*=1.-pit*.35;
        vec3 jq=vL+vec3(nz(vL.yz*4.3),nz(vL.zx*4.3+3.),nz(vL.xy*4.3+7.))*.085; float r1=abs(nz(jq.xy*.9+jq.z*.8)), r2=abs(nz(jq.zy*2.1-jq.x*1.4+4.)), w1=max(fwidth(r1)*1.4,.030), w2=max(fwidth(r2)*1.4,.026);
        float near1=smoothstep(.34,.05,r1), core=smoothstep(w1,0.,r1)*.030/w1, thin=smoothstep(w2,0.,r2)*.026/w2*near1, gap=max(smoothstep(.10,.02,r1),smoothstep(.07,.015,r2)*near1);
        ao*=1.-.45*gap; alb*=1.-.35*gap; emi+=(vec3(.62,.80,1.25)*(core*1.5+thin*.8)+vec3(.20,.36,1.05)*(pow(sat(1.-r1*8.),2.)*.30+pow(sat(1.-r2*12.),2.)*near1*.12))*(4.2*exp(-vS.x/11.)+.55*exp(-vS.x/70.)); }
      if(m==0&&tag==8){ // the heart of a comet: black, full of holes, and still burning inside
        float a1=abs(nz(vL.xy*1.05+vL.z*.9)), b1=abs(nz(vL.zy*2.3-vL.x*1.7+4.)), hot=exp(-vS.x/17.), cr=pow(sat(1.-a1*6.5),2.)+.6*pow(sat(1.-b1*7.),2.);
        alb=mix(vec3(.030,.027,.032),vec3(.105,.095,.105),tC.r*.8)*(.7+.5*s1); rough=.62; metal=.25; ao*=mix(1.,.55,sat(cr)); float br=.8+.2*sin(uTime*3.+vL.x*5.+vL.z*4.), i=(cr*(.8+hot)+sat(1.-vS.x*.22)*.9)*hot*br; emi+=mix(vec3(1.,.09,.01),vec3(1.,.58,.18),smoothstep(.35,1.5,i))*i*3.4; }
      if((m==9||m==2||m==3)&&part>.75){ alb=vec3(.10,.095,.11)*(.6+tC.r*.8); rough=.5; metal=.75; }
      if(m==10&&part>.75) alb=vec3(.22,.15,.08);
      if(m==12&&part>.75&&tag==0) alb=vec3(.86,.74,.52)*(.5+tC.r*.8);
      if(m==2&&tag==3&&part>.75) alb=vec3(.80,.72,.58)*(.55+tC.r*.75)*(.85+.3*s1);
      if(m==8&&tag==1){ if(part>.75){ float q=nz(vP.xz*4.+vec2(0.,-uTime*2.4))+nz(vP.yx*5.-uTime*3.); emi=mix(vec3(1.,.16,.02),vec3(1.,.62,.16),sat(q*.5+.6))*5.5*vS.x*fl; alb=vec3(.03); } else if(part>.25){ alb=vec3(.55,.33,.11); rough=.32; metal=1.; } emi+=vec3(1.,.2,.03)*pow(sat(1.-tN.b),2.)*2.*vS.x; }
      if(m==12&&tag==0&&part<.25&&vS.z>vS.w*.55) alb=vec3(.05,.05,.065)*(.6+tC.r*.9);
      if(m==10&&vS.w<.3) alb=vec3(.92,.30,.05)*(.7+tC.r*.5);
      // wind-driven snow that caught on the tops
      float held=step(.001,vF.w); float cling=smoothstep(.45,.8,Ng.y+(tC.r-.5)*.7)*held*vS.y;
      vec3 Nf=cross(dFdx(vP),dFdy(vP)); Nf/=max(length(Nf),1e-12); if(dot(Nf,Ng)<0.) Nf=-Nf; float sh=sunOn(vP,Nf,Nf); vec3 c;
      if(m==0&&tag==7) c=snowLit(alb*1.05,N,V,vP,ao,sh,.12);
      else if(m==11){ c=snowLit(alb,N,V,vP,ao,sh,.7)*mix(vec3(1.),vec3(.74,.80,.93),smoothstep(.1,.9,dot(Ng,uSun))*sh); } // a low sun would burn this side out flat
      else {
        // frost creeping over the piece
        float fr=vF.x; if(fr>.01){ vec3 q=vL*2.2; float k=nz(q.xy+q.z*1.7)*.35+tC.r*.6; float e=smoothstep(1.-fr,1.25-fr*.95,k+.35); alb=mix(alb,mix(vec3(.42,.68,.86),vec3(.80,.92,.99),k),e*.86); rough=mix(rough,.2+.3*k,e); metal*=1.-e; emi+=vec3(.10,.26,.42)*e*pow(1.-sat(dot(N,V)),2.5)*1.6; ao=mix(ao,1.,e*.5); }
        if(vF.z>.01||vF.y>.5){ float cr=smoothstep(.0,.8,vF.z+tC.r*.35-.1); alb*=mix(1.,.09,cr); rough=mix(rough,.95,cr); }
        if(uYear.x>0.&&m!=13&&m!=7){ // wet and dark when the snow goes, then moss on whatever looks up
          vec4 yr=season(vP.xz,(s1-.5)*.05-.03); cling*=yr.x; if(m!=8&&m!=14){ alb*=1.-.38*yr.w; rough=mix(rough,rough*.6,yr.w); float mo=smoothstep(.62,.95,Ng.y*.45+tC.r*.55+nz(vP.xz*.9+vP.y*.7)*.38+(m==1||m==4?-.12:0.))*yr.y*(1.-.35*yr.z); alb=mix(alb,mix(vec3(.10,.17,.028),vec3(.21,.29,.055),tC.r)*mix(vec3(1.),vec3(1.5,.95,.7),yr.z*.7),mo*.88); rough=mix(rough,.95,mo); } }
        if(uFoldA.w>0.) alb=mix(alb,dot(alb,vec3(.35,.45,.2))*vec3(.82,1.,1.08),uFoldA.w*(.25+.45*uNight.x)); // overhead, slates and stones are blue in the moonlight, not violet
        c=lit(alb,N,V,vP,rough,metal,ao,sh,m==13?.4:.06,m==13?vec3(.2,.5,.7):vec3(0.));
        if(m==13){ // cut ice: deep blue where it is thick, white along the edges, with cracks that lie inside it
          float y=sat((vL.y-vA.y*3.1)/(2.*vS.z)+.5), cr=0., w=1.; vec3 vl=normalize(qrot(vec4(-vQ.xyz,vQ.w),-V)-nl*.5);
          for(int k=1;k<4;k++){ vec3 q=vL+vl*vS.w*.55*float(k); float a1=abs(nz(q.xy*vec2(1.3,.55)+q.z*.9+float(k)*3.7)), b1=nz(q.zy*2.1-q.x*1.3); cr+=w*(smoothstep(.07,0.,a1)*.8+smoothstep(.35,.9,b1)*.35); w*=.62; }
          float e=smoothstep(.45,.95,vC.r+(tC.r-.5)*.25); c=iceLit(N,V,vP,clamp(vS.w*(2.3-1.5*y),.12,2.2),sat(cr)*(.55+.45*y),e,smoothstep(.34,.0,y+(tC.r-.5)*.30)*.75+smoothstep(.90,1.12,y+(tC.r-.5)*.4)*.4,sh); }
        if(cling>.01) c=mix(c,snowLit(vec3(.88,.91,.97),normalize(mix(Ng,N,.4)),V,vP,1.,sh,.5),smoothstep(.2,.7,cling));
      }
      // burning: embers in the cracks, brighter where the char is thin
      if(vF.y>.5){ float q=nz(vP.xy*3.1+vP.zz*2.3+vec2(0.,-uTime*.9)); float g=pow(sat(1.15-tC.r+q*.35),3.)*(1.2+.6*sin(uTime*9.+s1*60.)); emi+=(vF.y>1.5?vec3(.08,.42,1.):vec3(1.,.22,.03))*g*3.4; }
      gl_FragColor=vec4(fogged(c+emi,vP),thin);
    }`,
  });
}

function capMaterial(uni, depth) {
  const vs = /* glsl */ `${HEAD}${FETCH}
    varying vec3 vP, vN; varying float vE; flat varying vec3 vH;
    // Height of the blanket over a ledge: full in the middle, round at every open edge.
    float hgt(vec2 u, vec3 h, float cap, int op, vec3 w0, vec4 q, vec3 p){
      vec4 d=vec4((1.-u.x)*h.x,(1.+u.x)*h.x,(1.-u.y)*h.z,(1.+u.y)*h.z); float R=max(cap*1.25,.10), e=1e3;
      if((op&1)!=0) e=min(e,d.x); if((op&2)!=0) e=min(e,d.y); if((op&4)!=0) e=min(e,d.z); if((op&8)!=0) e=min(e,d.w);
      vec3 wp=p+qrot(q,vec3(u.x*h.x,h.y,u.y*h.z)); float t=clamp(e/R,0.,1.); float r=sqrt(max(1.-(1.-t)*(1.-t),0.));
      return cap*r*(1.+.26*nz(wp.xz*1.3+wp.y*.7)+.12*nz(wp.xz*3.7));
    }
    void main(){
      Piece o=piece(); if(o.vis<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
      vec2 u=position.xz; int op=int(o.open+.5); vec3 h=o.h; float cap=o.cap*o.snow; if(uYear.x>0.){ cap*=season(o.p.xz,(o.seed-.5)*.05-.03).x; if(cap<.012){ gl_Position=vec4(2.,2.,2.,1.); return; } }
      vec2 u2=u; // crowd the vertices towards the edges, where it curves
      u=sign(u)*(1.-pow(1.-abs(u),vec2(1.7)));
      float over=.055; vec3 g=h+vec3(((op&1)!=0&&u.x>0.)||((op&2)!=0&&u.x<0.)?over:.012,0.,((op&4)!=0&&u.y>0.)||((op&8)!=0&&u.y<0.)?over:.012);
      float y=hgt(u,g,cap,op,vec3(0.),o.q,o.p), e=.035; float y1=hgt(u+vec2(e/g.x,0.),g,cap,op,vec3(0.),o.q,o.p), y2=hgt(u+vec2(0.,e/g.z),g,cap,op,vec3(0.),o.q,o.p);
      vec3 l=vec3(u.x*g.x,h.y+y-.015,u.y*g.z); vec3 n=normalize(vec3(-(y1-y)/e,1.,-(y2-y)/e));
      // at the very rim the snow curls outwards and under
      float rim=1.-smoothstep(0.,.35,y/max(cap,.01)); vec2 od=vec2(((op&1)!=0&&u.x>.9)?1.:((op&2)!=0&&u.x<-.9)?-1.:0.,((op&4)!=0&&u.y>.9)?1.:((op&8)!=0&&u.y<-.9)?-1.:0.);
      n=normalize(n+vec3(od.x,0.,od.y)*rim*1.6-vec3(0.,rim*.35,0.)); l.y-=rim*.035*step(.5,abs(od.x)+abs(od.y));
      float tp=1.+o.taper*(l.z/(2.*h.z)); l.x*=tp;
      vP=o.p+qrot(o.q,l); vN=qrot(o.q,n); vE=rim; vH=o.h; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
    }`;
  if (depth) return mat({ vs, fs: DEPTH_FS, uniforms: uni, side: THREE.DoubleSide, extra: { colorWrite: false } });
  return mat({
    world: 1, vs, uniforms: uni, side: THREE.DoubleSide, extra: { alphaToCoverage: true },
    fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${SEE} uniform highp sampler2DArray uTileN; varying vec3 vP, vN; varying float vE; flat varying vec3 vH;
    void main(){ see(vP,vH); vec3 N=normalize(vN), V=normalize(uCam-vP); if(dot(N,V)<-.25) N=-N; vec2 t=texture(uTileN,vec3(vP.xz*.55+vP.y*.3,${L('snow')}.)).rg*2.-1.; vec3 Nd=normalize(N+vec3(t.x,0.,t.y)*.22); float sh=sunAt(vP,N);
      vec3 c=snowLit(mix(vec3(.88,.915,.975),vec3(.80,.86,.97),vE*.6),Nd,V,vP,1.-vE*.3,sh,.8); gl_FragColor=vec4(fogged(c,vP),thin); }`,
  });
}

function treeMaterial(uni, depth) {
  // Holes cut into a crown look bad: the whole tree steps aside when the eye gets into it, or when it hides the mage
  // (see aside). How far it is gone travels along with its number, behind the point.
  const vs = /* glsl */ `${HEAD}${FETCH}${depth ? '' : 'flat varying float vSee;'}
    uniform float uKind; varying vec3 vP, vN; varying vec4 vC, vK; flat varying vec4 vF; varying vec3 vO; varying vec4 vY;
    void main(){
      Piece o=piece(); vY=vec4(1.,0.,0.,0.); if(uYear.x>0.){ vY=season(o.p.xz,(o.seed-.5)*.10-.02+position.y*.004); o.snow=uKind>.5?1.:o.snow*vY.x; } if(o.vis<.5||(uKind>.5&&color.b>.75&&o.snow<.3)){ gl_Position=vec4(2.,2.,2.,1.); return; } // under the snow of a birch there is nothing but the twig
      float s=o.h.x/.24; ${depth ? '' : 'vSee=1.-min(fract(aId)/.45,1.); if(vSee<.03){ gl_Position=vec4(2.,2.,2.,1.); return; }'} vec3 l=position*s*foldTall(o.p.xz); l.y-=o.h.y; ${depth ? '' : 'if(uFold.w>0.){ float sink=1.-smoothstep(.2,.8,uFoldA.w)*smoothstep(128.,160.,distance(o.p.xz,uFold.xy)); if(sink<.04){ gl_Position=vec4(2.,2.,2.,1.); return; } l=vec3(l.x,l.y+o.h.y,l.z)*sink; l.y-=o.h.y; }'} vec4 col=color; // high up on the sheets one would look at the trees from their tips: dark dots. There they sink into the snow
      float part=col.b; if(part>.75) l-=normal*s*(uKind>.5?.03:.16)*(1.-o.snow);
      // the wind in the boughs, and the shudder after a blow
      float sw=col.a; vec3 w=vec3(sin(uTime*1.1+o.p.x*.23+l.y*.35),0.,cos(uTime*.93+o.p.z*.21+l.y*.3)); vec3 off=w*sw*.055*s+uWind*sw*.03;
      off.y+=sin(uTime*2.3+dot(position,vec3(3.1,1.7,2.3))+o.seed*30.)*.022*sw*s;
      float k=uSimT<o.shake?1.:clamp((uSimT-o.shake)/1.4,0.,1.); if(k<1.) off+=vec3(sin(uTime*23.+l.y),0.,cos(uTime*19.+l.y))*.13*sw*(1.-k)*(1.-k);
      vP=o.p+qrot(o.q,l)+off; vN=qrot(o.q,normal); vC=col; vF=vec4(o.frost*clamp((uSimT-o.since)*3.,0.,1.),o.heat,o.chr,o.snow); vO=vec3(o.seed,l.y/o.h.y*.5+.5,s); vK=vec4(position,o.tag);
      gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
    }`;
  if (depth) return mat({ vs, fs: DEPTH_FS, uniforms: uni, extra: { vertexColors: true, colorWrite: false }, side: THREE.DoubleSide });
  return mat({
    world: 1, vs, uniforms: uni, extra: { vertexColors: true, alphaToCoverage: true }, side: THREE.DoubleSide,
    fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${SEE}${JAG} uniform highp sampler2DArray uTileN, uTileC; uniform float uKind;
    varying vec3 vP, vN; varying vec4 vC, vK; flat varying vec4 vF; varying vec3 vO; varying vec4 vY; flat varying float vSee;
    void main(){
      if(vK.w>0.&&vK.y<vK.w+(vC.b<.25?jag(atan(vK.z,vK.x),vO.x):-.3)) discard; // broken off here
      if(vF.z>.15&&vC.b>.25&&nz(vK.xy*vec2(5.,4.)+vK.zz*vec2(4.3,1.7))*.5+.5<vF.z*(vC.b>.75?1.4:.62)) discard; // what the fire has eaten
      see(vP,vec3(1.),vSee);
      vec3 N=normalize(vN), V=normalize(uCam-vP); if(!gl_FrontFacing) N=-N; float part=vC.b, D=distance(uCam,vP); float sh=sunAt(vP,N); vec3 c; float ao=vC.g;
      if(uYear.x>0.&&uKind>.5&&part>.75&&nz(vK.xy*4.1+vK.z*3.3)*.6+.5>vY.x*1.35-.1){ // a birch carries leaves where the snow lay
        if(nz(vK.xy*vec2(9.,8.)+vK.zz*vec2(7.,3.))*.62+.5>vY.y*1.15-.95*smoothstep(.72,1.,vY.z)*0.-.12*D*.0) discard; float q=nz(vK.xz*3.+vK.y*2.)*.5+.5; vec3 g=mix(mix(vec3(.10,.22,.035),vec3(.24,.42,.08),q),mix(vec3(.80,.30,.03),vec3(1.0,.62,.07),q),smoothstep(.15,.85,vY.z+(q-.5)*.5)); c=lit(g,N,V,vP,.7,0.,mix(.6,1.,ao),sh,.5,vec3(.5,.55,.12)); c+=g*uSunCol*pow(sat(dot(-V,uSun)),3.)*1.4*sh; }
      else if(part>.75&&vF.w>.3){ vec2 t=texture(uTileN,vec3(vP.xz*.5+vP.y*.23,${L('snow')}.)).rg*2.-1.; N=normalize(N+vec3(t.x,0.,t.y)*.2); vec3 a=mix(vec3(.88,.915,.975),vec3(.62,.80,.94),vF.x*.6)*mix(vec3(1.),vec3(.1),vF.z); c=snowLit(a,N,V,vP,mix(.55,1.,ao),sh,.7); }
      else if(part>.25){ vec3 g=mix(vec3(.022,.060,.052),vec3(.065,.128,.078),vC.r)*(1.+1.5*sat(gTurn*2.)); g*=.8+.45*fract(vO.x*13.); if(uYear.x>0.){ float la=step(.50,fract(vO.x*7.3)), q=nz(vK.xz*2.3+vK.y*1.7)*.5+.5; vec3 y0=mix(vec3(.030,.085,.036),vec3(.100,.200,.070),vC.r), y1=mix(vec3(.075,.170,.030),vec3(.200,.360,.075),vC.r), y2=mix(mix(vec3(.62,.130,.020),vec3(.88,.38,.035),fract(vO.x*31.)),vec3(.98,.60,.08),vC.r*.45+q*.2); g=mix(g,mix(y0,mix(y1,y2,smoothstep(.15,.85,vY.z+(q-.5)*.45)),la),sat(vY.y+.35*(1.-vY.x))); }
        g=mix(g,vec3(.35,.60,.72),vF.x*.7); g*=mix(1.,.12,vF.z);
        c=lit(g,N,V,vP,.72,0.,ao,sh,.45,vec3(.35,.5,.12)); c+=g*uSunCol*pow(sat(dot(-V,uSun)),4.)*1.5*sh*ao; if(uYear.x>0.) c*=mix(vec3(1.),EMBER,step(.50,fract(vO.x*7.3))*vY.y*vY.z*uFoldA.w); }
      else { vec4 t=texture(uTileC,vec3(vec2(vP.y*.5,atan(N.x,N.z)*.5),${L('wood')}.)); vec3 b=mix(vec3(.085,.058,.045),vec3(.165,.115,.085),t.r); if(uKind>.5) b=mix(b,vec3(.57,.51,.455)*(.8+.4*t.r),smoothstep(.35,.8,vC.r)); b*=mix(1.,.12,vF.z); c=lit(b,N,V,vP,.9,0.,ao,sh,.1,vec3(0.)); }
      if(vF.y>.5) c+=vec3(1.,.25,.04)*pow(sat(nz(vP.xy*2.3+vec2(0.,-uTime*1.3))*.6+.55),3.)*4.;
      gl_FragColor=vec4(fogged(c,vP),thin);
    }`,
  });
}

