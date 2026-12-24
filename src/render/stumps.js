// What is left of a tree that has come down: a splintered stump in the ground, and the torn end of the trunk that lies beside it.
// Both are broken along the same jagged line, at a height of the tree's own.
import * as THREE from 'three';
import { TAU } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { breakOf } from '../world/layout.js';
import { FETCH, JAG } from './blocks.js';
import { HEAD, LIGHT, mat, TILES } from './glsl.js';

const WOOD = `${TILES.indexOf('wood')}.`, KINDS = ['pine_a', 'pine_b', 'pine_c', 'birch'];
const INST = 'attribute vec4 a0,a1,a2,a3; '; // a0 where it stood, how it was turned · a1 size, height of the break, seed, which end · a2 frost, burnt, when, birch · a3 middle and radius of the trunk there

export class Stumps {
  constructor(engine, world, trees, blocks) {
    this.w = world; this.b = blocks; this.on = new Map(); this.dirty = false;
    this.kinds = KINDS.map((k) => trees.get(k + '_0')).filter(Boolean); if (!this.kinds.length) return;
    this.rings = new Map();
    const uni = blocks.uni, geo = this.kinds.map(foot);
    this.feet = geo.map((g) => this.mesh(engine, g, uni, false, 120)); this.ends = this.mesh(engine, torn(), uni, true, 480);
  }

  mesh(engine, base, uni, core, cap) {
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
    const at = ['a0', 'a1', 'a2', 'a3'].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
    let id = null; if (core) { id = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aId', id); }
    g.instanceCount = 0; const main = new THREE.Mesh(g, core ? coreMat(uni) : barkMat(uni)), out = { g, at, id, cap, n: 0, all: [main] }; main.frustumCulled = false; engine.main.add(main);
    const dep = core ? coreMat(uni, true) : barkMat(uni, true); for (let c = 0; c < 2; c++) { const m = new THREE.Mesh(g, dep); m.frustumCulled = false; m.layers.set(c + 1); engine.shadows.add(m); out.all.push(m); }
    return out;
  }

  // Tree i stands (0) or does not.
  set(i, st) {
    if (!this.kinds.length) return; const { w, b } = this;
    if (st === 0) { if (this.on.delete(i)) this.dirty = true; return; }
    const t = w.trees[i - w.firstTree], o = i * 16, f = b.fix; let s = this.on.get(i);
    if (!s) { const cut = breakOf(w.seed[i]); s = { i, t, cut, ring: this.ring(t.kind, cut), born: b.uni.uSimT.value, frost: 0, burnt: 0, y: t.y, gone: false }; this.on.set(i, s); }
    if (f[o + 8] > 0.5) s.frost = 1; if ((f[o + 9] > 0.5 || f[o + 10] > 0.15) && b.uni.uSimT.value - s.born < 2.5) { s.burnt = 1; s.frost = 0; }
    this.settle(s); this.dirty = true;
  }
  // Something heavy has rolled over it.
  crush(i) { const s = this.on.get(i); if (s) { s.gone = true; this.dirty = true; } return s; }
  // Where the ground has been blown away there is no stump either.
  settle(s) { const y = heightAt(this.w.H, s.t.x, s.t.z) - 0.12; s.out = y < s.t.y - 0.4; s.y = Math.min(y, s.t.y); }
  ground() { for (const s of this.on.values()) this.settle(s); this.dirty = true; }
  clear() { this.on.clear(); this.dirty = true; }

  // Middle and radius of a kind of trunk at a height.
  ring(kind, y) {
    const key = kind * 1000 + Math.round(y * 100); let r = this.rings.get(key); if (r) return r;
    const g = this.kinds[Math.min(kind, this.kinds.length - 1)], P = g.attributes.position, C = g.attributes.color, X = g.index, px = [], pz = [];
    for (let k = 0; k < X.count; k += 3) {
      const v = [X.getX(k), X.getX(k + 1), X.getX(k + 2)]; if (C.getZ(v[0]) > 0.25) continue;
      for (let e = 0; e < 3; e++) { const a = v[e], c = v[(e + 1) % 3], ya = P.getY(a) - y, yc = P.getY(c) - y; if (ya * yc >= 0) continue; const f = ya / (ya - yc); px.push(P.getX(a) + (P.getX(c) - P.getX(a)) * f); pz.push(P.getZ(a) + (P.getZ(c) - P.getZ(a)) * f); }
    }
    const mid = (a) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1] ?? 0; }; let cx = mid(px), cz = mid(pz), R = 0.24;
    for (let n = 0; n < 3 && px.length > 3; n++) { let sx = 0, sz = 0, m = 0; const d = []; px.forEach((x, k) => { const q = Math.hypot(x - cx, pz[k] - cz); if (q > 0.42) return; sx += x; sz += pz[k]; m++; d.push(q); }); if (!m) break; cx = sx / m; cz = sz / m; R = mid(d); }
    r = [cx, cz, Math.min(Math.max(R, 0.1), 0.4)]; this.rings.set(key, r); return r;
  }

  update() {
    if (!this.dirty || !this.kinds.length) return; this.dirty = false;
    for (const m of [...this.feet, this.ends]) m.n = 0;
    const put = (m, s, end) => {
      if (m.n >= m.cap) return; const n = m.n++, t = s.t;
      m.at[0].setXYZW(n, t.x, s.y, t.z, t.yaw); m.at[1].setXYZW(n, t.s, s.cut, this.w.seed[s.i], end); m.at[2].setXYZW(n, s.frost, s.burnt, s.born, t.kind === 3 ? 1 : 0); m.at[3].setXYZW(n, s.ring[0], s.ring[1], s.ring[2], 0); if (m.id) m.id.setX(n, s.i);
    };
    for (const s of this.on.values()) { if (!s.gone && !s.out) { put(this.feet[Math.min(s.t.kind, this.feet.length - 1)], s, 0); put(this.ends, s, 0); } put(this.ends, s, 1); }
    for (const m of [...this.feet, this.ends]) { m.g.instanceCount = m.n; for (const q of m.all) q.visible = m.n > 0; for (const a of [...m.at, m.id]) if (a) a.needsUpdate = true; }
  }
}

// The lowest part of a trunk, without anything that grows on it.
function foot(g) {
  const P = g.attributes.position, C = g.attributes.color, X = g.index, ix = []; for (let k = 0; k < X.count; k += 3) { const v = [X.getX(k), X.getX(k + 1), X.getX(k + 2)]; if (C.getZ(v[0]) < 0.25 && Math.min(...v.map((i) => P.getY(i))) < 1.7) ix.push(...v); }
  const o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) o.setAttribute(k, g.attributes[k]); o.setIndex(ix); return o;
}

// Torn wood. position: how far out (0-1), how high, which way · hair: 1 for a splinter that stands by itself.
function torn() {
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 34, rings = [0, 0.22, 0.44, 0.64, 0.82, 1], p = [], hair = [], ix = [];
  const at = rings.map((q, k) => Array.from({ length: k ? N : 1 }, (_, i) => { p.push(q, k < 5 ? (R() - 0.42) * (0.10 + 0.13 * R()) : 0, ((i + (R() - 0.5) * 0.7 * (k < 5 ? 1 : 0)) / N) * TAU); hair.push(0); return p.length / 3 - 1; }));
  for (let i = 0; i < N; i++) ix.push(at[0][0], at[1][(i + 1) % N], at[1][i]);
  for (let k = 1; k < rings.length - 1; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N; ix.push(at[k][i], at[k][j], at[k + 1][i], at[k][j], at[k + 1][j], at[k + 1][i]); }
  for (let n = 0; n < 15; n++) { // splinters: flat, broad at the foot, some of them still leaning over
    const q = 0.2 + R() * 0.74, a = R() * TAU, w = 0.09 + R() * 0.13, h = 0.07 + R() * R() * 0.30, b = p.length / 3, lean = (R() - 0.5) * 0.25;
    for (const [dq, da] of [[-w * 0.35, 0], [w * 0.3, (w * 0.9) / q], [w * 0.3, (-w * 0.9) / q]]) { p.push(q + dq, -0.14, a + da); hair.push(1); } p.push(q + lean, h, a + lean * 0.7 + w * 0.5); hair.push(1); p.push(q + lean, h * 0.8, a + lean * 0.7 - w * 0.3); hair.push(1);
    ix.push(b, b + 1, b + 3, b + 1, b + 2, b + 4, b + 1, b + 4, b + 3, b + 2, b, b + 4, b, b + 3, b + 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('hair', new THREE.Float32BufferAttribute(hair, 1)); g.setIndex(ix); return g;
}

const EMBER = /* glsl */ `float embers(vec3 p, float born, float now){ return pow(sat(nz(vec2(p.x+p.z*.7,p.y*.8)*5.5)*.75+.42),3.)*exp(-max(now-born,0.)/16.)*(.8+.2*sin(uTime*5.+p.x*9.)); }`;

function barkMat(uni, depth) {
  const vs = /* glsl */ `${HEAD} ${INST} varying vec3 vP, vN; varying vec4 vC, vK; flat varying vec4 vF; flat varying float vS;
    void main(){ float s=a1.x, c=cos(a0.w), q=sin(a0.w); vec3 l=position*s; vP=a0.xyz+vec3(c*l.x+q*l.z,l.y,-q*l.x+c*l.z); vN=vec3(c*normal.x+q*normal.z,normal.y,-q*normal.x+c*normal.z); vC=color; vK=vec4(position,a1.y); vF=a2; vS=a1.z; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
  const cut = 'if(vK.y>vK.w+jag(atan(vK.z,vK.x),vS)) discard;', o = { vs, side: THREE.DoubleSide };
  if (depth) return mat({ ...o, uniforms: {}, extra: { vertexColors: true, colorWrite: false }, fs: `precision highp float; varying vec4 vK; flat varying float vS; ${JAG} void main(){ ${cut} }` });
  return mat({ world: 1,
    ...o, uniforms: { uSimT: uni.uSimT }, extra: { vertexColors: true, alphaToCoverage: true },
    fs: /* glsl */ `${HEAD}${LIGHT}${JAG}${EMBER} uniform highp sampler2DArray uTileC; uniform float uSimT; varying vec3 vP, vN; varying vec4 vC, vK; flat varying vec4 vF; flat varying float vS;
    void main(){ ${cut} vec3 N=normalize(vN), V=normalize(uCam-vP); bool in_=!gl_FrontFacing; if(in_) N=-N; float sh=sunAt(vP,N); vec4 t=texture(uTileC,vec3(vec2(vP.y*.5,atan(N.x,N.z)*.5),${WOOD}));
      vec3 b=mix(vec3(.085,.058,.045),vec3(.165,.115,.085),t.r); if(vF.w>.5) b=mix(b,vec3(.57,.51,.455)*(.8+.4*t.r),smoothstep(.35,.8,vC.r)); if(in_) b=vec3(.42,.27,.15)*(.7+.5*t.r);
      float up=vK.y-vK.w-jag(atan(vK.z,vK.x),vS); b=mix(b,vec3(.60,.41,.23)*(.75+.5*t.r),smoothstep(-.035,-.012,up)*(1.-vF.y)); b=mix(b,vec3(.50,.72,.86),vF.x*.5); b*=mix(1.,.11,vF.y);
      vec3 c=lit(b,N,V,vP,.9,0.,mix(.45,1.,smoothstep(0.,.35,vK.y)),sh,.1,vec3(0.)); if(vF.y>.5) c+=vec3(3.2,.62,.06)*embers(vP,vF.z,uSimT)*smoothstep(-.5,0.,up)*1.6; gl_FragColor=vec4(fogged(c,vP),1.); }`,
  });
}

function coreMat(uni, depth) {
  const vs = /* glsl */ `${HEAD}${FETCH}${JAG} ${INST} attribute float hair; varying vec3 vP; varying vec4 vO; flat varying vec4 vF;
    void main(){ float s=a1.x, cut=a1.y, end=a1.w, an=position.z+a1.z*6.28*hair, q=position.x, r=q*a3.z*.97; vec3 l=vec3(a3.x+cos(an)*r,0.,a3.y+sin(an)*r);
      float j=jag(atan(l.z,l.x),a1.z); l.y=cut+.16*q*cos(atan(l.z,l.x)-a1.z*39.)*(1.-smoothstep(.7,1.,q))+(hair>.5?position.y*(end>.5?-1.:1.)*(.7+.6*fract(a1.z*13.)):mix(position.y,j-.02,smoothstep(.7,1.,q)));
      vO=vec4(l.x,l.y,an,q); vF=a2; l*=s;
      if(end>.5){ Piece o=piece(); if(o.vis<.5){ gl_Position=vec4(2.,2.,2.,1.); return; } l.y-=o.h.y; vP=o.p+qrot(o.q,l); } else { float c=cos(a0.w), n=sin(a0.w); vP=a0.xyz+vec3(c*l.x+n*l.z,l.y,-n*l.x+c*l.z); }
      gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
  if (depth) return mat({ vs, uniforms: uni, side: THREE.DoubleSide, extra: { colorWrite: false }, fs: 'void main(){}' });
  return mat({ world: 1,
    vs, uniforms: uni, side: THREE.DoubleSide,
    fs: /* glsl */ `${HEAD}${LIGHT}${EMBER} uniform highp sampler2DArray uTileC; uniform float uSimT; varying vec3 vP; varying vec4 vO; flat varying vec4 vF;
    void main(){ vec3 N=normalize(cross(dFdx(vP),dFdy(vP))), V=normalize(uCam-vP); if(dot(N,V)<0.) N=-N; float sh=sunAt(vP,N), f=nz(vec2(vO.z*17.+vO.w*9.,vO.y*3.5))*.5+.5, g=texture(uTileC,vec3(vec2(vO.y*.9,vO.z*.8+vO.w*.7),${WOOD})).r;
      vec3 b=mix(vec3(.50,.30,.15),vec3(.97,.78,.52),sat(f*.65+g*.6)); b*=mix(1.,.62,smoothstep(.80,1.,vO.w)); b=mix(b,vec3(.56,.79,.92),vF.x*.62); b*=mix(1.,.075,vF.y);
      vec3 c=lit(b,N,V,vP,mix(.86,.35,vF.x),0.,.92,sh,.4,vec3(.30,.15,.06)*(1.-vF.y)); if(vF.y>.5) c+=vec3(3.6,.75,.08)*embers(vP,vF.z,uSimT)*2.2; gl_FragColor=vec4(fogged(c,vP),1.); }`,
  });
}
