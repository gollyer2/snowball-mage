// What a beaten cinderling leaves: its own body in pieces. Lid, goggles, mouth, legs and straps come off whole, the pot between
// them cracks into thick shards. Whoever was frozen breaks cold, with the frost still on it; the others glow along the breaks
// and cool down in the snow. The pieces are hurled, tumble, bump into walls, lie where they stop, and sink in after a while.
import * as THREE from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp01, smooth } from '../core/util.js';
import { heightAt, LAKE, overLake } from '../world/height.js';
import { FIGURE } from './actor.js';
import { SNOW_LIFT } from './terrain.js';
import { HEAD, mat } from './glsl.js';
import { P } from './particles.js';

const ROWS = 16, SHARDS = 10, THICK = 0.032, STEP = 1 / 60, G = 13, LIE = 9; // wrecks at once, shards of the pot, metres of iron, seconds until they sink

const VS = /* glsl */ `${HEAD}
  uniform highp sampler2D uWay; attribute vec4 a0; attribute vec3 aRest, aO, aK; // a0 row, heat, cold, seed · aK piece, inside, close to a break
  varying vec3 vP, vN, vR, vO; varying vec2 vU; varying vec4 vW;
  vec3 turn(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
  void main(){ ivec2 c=ivec2(int(aK.x+.5)*2,int(a0.x+.5)); vec4 p=texelFetch(uWay,c,0), q=texelFetch(uWay,c+ivec2(1,0),0);
    vP=p.xyz+turn(q,position)*p.w; vN=turn(q,normal); vR=aRest; vO=aO; vU=uv; vW=vec4(aK.y,a0.y*(.38+.62*max(aK.y,aK.z)),a0.z,aK.z);
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

// Cuts the figure up as it stands in a clip's last picture. Gives back the mesh, with every piece round its own middle, and for
// each piece where that middle is, the corners it lands on and how large it is.
function pieces(gltf, name, clip) {
  const root = cloneRig(gltf.scene), mix = new THREE.AnimationMixer(root), c = gltf.animations.find((a) => a.name === clip); let me = null; root.traverse((n) => { if (n.name === name) me = n; });
  if (c) { const a = mix.clipAction(c); a.play(); a.time = c.duration * 0.999; mix.update(0); } root.updateMatrixWorld(true);
  const A = me.geometry.attributes, X = me.geometry.index, n = A.position.count, pos = [], nor = [], v = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const e = new Array(16).fill(0); for (const k of ['X', 'Y', 'Z', 'W']) { const w = A.skinWeight['get' + k](i); if (!w) continue; const b = A.skinIndex['get' + k](i); q.multiplyMatrices(me.skeleton.bones[b].matrixWorld, me.skeleton.boneInverses[b]); for (let j = 0; j < 16; j++) e[j] += q.elements[j] * w; }
    m.fromArray(e).multiply(me.bindMatrix); pos.push(v.fromBufferAttribute(A.position, i).applyMatrix4(m).toArray()); nor.push(v.fromBufferAttribute(A.normal, i).transformDirection(m).toArray());
  }
  const rest = (i) => [A.position.getX(i), A.position.getY(i), A.position.getZ(i)], restN = (i) => [A.normal.getX(i), A.normal.getY(i), A.normal.getZ(i)], uv = (i) => [A.uv.getX(i), A.uv.getY(i)];
  // The separate shells it is made of.
  const id = new Map(), up = [], root_ = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, weld = []; for (let i = 0; i < n; i++) { const k = rest(i).map((x) => Math.round(x * 2000)).join(); if (!id.has(k)) { id.set(k, up.length); up.push(up.length); } weld[i] = id.get(k); }
  const T = []; for (let i = 0; i < X.count; i += 3) { const t = [X.getX(i), X.getX(i + 1), X.getX(i + 2)]; T.push(t); up[root_(weld[t[1]])] = root_(weld[t[0]]); up[root_(weld[t[2]])] = root_(weld[t[0]]); }
  const shells = new Map(); for (const t of T) { const r = root_(weld[t[0]]); let s = shells.get(r); if (!s) shells.set(r, (s = { t: [], lo: [9, 9, 9], hi: [-9, -9, -9] })); s.t.push(t); for (const i of t) rest(i).forEach((x, j) => { s.lo[j] = Math.min(s.lo[j], x); s.hi[j] = Math.max(s.hi[j], x); }); }
  // Which of them hold together: what sits on the lid, what belongs to a leg, an eye, the mouth.
  const groups = new Map(), put = (k, t) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(...t); }, sign = (x) => (x < 0 ? 'l' : 'r'); let pot = null;
  for (const s of shells.values()) {
    const [x, y, z] = s.lo.map((l, j) => (l + s.hi[j]) / 2), wide = s.hi[0] - s.lo[0], tall = s.hi[1] - s.lo[1];
    if (wide > 0.55 && tall > 0.35) pot = s; else if (s.lo[1] > 0.56 && z < 0.2) put('lid', s.t); else if (s.t.length === 24 && z > 0.15) put('mouth', s.t); /* a hinge */ else if (wide > 0.4) put('foot', s.t); else if (s.hi[1] < 0.3 && Math.abs(x) > 0.06 && Math.abs(z) > 0.05) put('leg' + sign(x) + sign(z), s.t); else if (z > 0.2) put(y > 0.44 ? 'eye' + sign(x) : 'mouth', s.t); else if (z < -0.24) put('back', s.t); else put('strap' + sign(x) + sign(z), s.t);
  }
  const O = { p: [], n: [], r: [], o: [], u: [], k: [], i: [] }, list = [], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const add = (c0, k, inside, edge) => { O.p.push(...c0.p); O.n.push(...c0.n); O.r.push(...c0.r); O.o.push(...c0.o); O.u.push(...c0.u); O.k.push(k, inside, edge); return O.p.length / 3 - 1; };
  const done = (from, hot) => { // moves a finished piece round its middle
    const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = from; i < O.p.length / 3; i++) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], O.p[i * 3 + j]); hi[j] = Math.max(hi[j], O.p[i * 3 + j]); }
    const c0 = lo.map((l, j) => (l + hi[j]) / 2), far = Array.from({ length: 8 }, () => [-9, 0, 0, 0]); for (let i = from; i < O.p.length / 3; i++) { const p = [0, 1, 2].map((j) => (O.p[i * 3 + j] -= c0[j])); for (let q0 = 0; q0 < 8; q0++) { const d = (q0 & 1 ? 1 : -1) * p[0] + (q0 & 2 ? 1 : -1) * p[1] + (q0 & 4 ? 1 : -1) * p[2]; if (d > far[q0][0]) far[q0] = [d, ...p]; } }
    const seen = new Set(), pts = far.map((f) => f.slice(1)).filter((f) => { const k = f.map((x) => Math.round(x * 100)).join(); if (seen.has(k)) return false; seen.add(k); return true; });
    list.push({ c: c0, pts, r: Math.hypot(...hi.map((h, j) => (h - lo[j]) / 2)), hot });
  };
  const corner = (i) => ({ p: pos[i], n: nor[i], r: rest(i), o: restN(i), u: uv(i) });
  for (const [k, t] of groups) { const from = O.p.length / 3, map = new Map(), no = list.length; for (const tri of t) for (const i of tri) { if (!map.has(i)) map.set(i, add(corner(i), no, 0, 0)); O.i.push(map.get(i)); } done(from, k); }
  // The pot: every shard is what lies nearer to its own seed than to any other, cut exactly along the line between two of them.
  // Each corner is measured from a little beside where it is, which makes the breaks crooked and still lets neighbours fit.
  const key = (c0) => c0.r.map((x) => Math.round(x * 5000)).join(), tri = pot.t.map((t) => t.map(corner)), at = tri.map((t) => [0, 1, 2].map((j) => (t[0].r[j] + t[1].r[j] + t[2].r[j]) / 3)); let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const seeds = [at[0]]; while (seeds.length < SHARDS) { let best = 0, far = -1; at.forEach((p, i) => { const d = Math.min(...seeds.map((s) => away(p, s))) * (0.65 + 0.7 * rnd()); if (d > far) { far = d; best = i; } }); seeds.push(at[best]); } const pull = seeds.map(() => rnd() * 0.022), side = new Map();
  for (const t of tri) for (const c0 of t) { const k = key(c0); if (!side.has(k)) side.set(k, [rnd(), rnd(), rnd()].map((x) => (x - 0.5) * 0.07)); const e = side.get(k), q0 = c0.r.map((x, j) => x + e[j]); c0.f = seeds.map((s, i) => away(q0, s) ** 2 - pull[i]); }
  const mix3 = (a, b, k) => a.map((x, j) => x + (b[j] - x) * k), cut = (a, b, s, o) => { if (key(a) > key(b)) [a, b] = [b, a]; const x = a.f[s] - a.f[o], y = b.f[s] - b.f[o], k = x / (x - y); return { p: mix3(a.p, b.p, k), n: unit(mix3(a.n, b.n, k)), r: mix3(a.r, b.r, k), o: unit(mix3(a.o, b.o, k)), u: mix3(a.u, b.u, k), f: mix3(a.f, b.f, k) }; };
  for (let s = 0; s < SHARDS; s++) {
    const mine = []; for (const t of tri) { let g = t; for (let o = 0; o < SHARDS && g.length; o++) { if (o === s) continue; const h = []; g.forEach((a, i) => { const b = g[(i + 1) % g.length], x = a.f[s] <= a.f[o], y = b.f[s] <= b.f[o]; if (x) h.push(a); if (x !== y) h.push(cut(a, b, s, o)); }); g = h; } if (g.length > 2) mine.push(g); }
    if (mine.length < 3) continue; const from = O.p.length / 3, no = list.length, ends = new Map(), inner = (c0) => ({ ...c0, p: c0.p.map((x, j) => x - c0.n[j] * THICK), n: c0.n.map((x) => -x), o: c0.o.map((x) => -x) });
    const near = (c0) => { let d = 9; for (let o = 0; o < SHARDS; o++) if (o !== s) d = Math.min(d, (c0.f[o] - c0.f[s]) / (2 * away(seeds[s], seeds[o]))); return clamp01(1 - d / 0.085); };
    for (const g of mine) {
      for (let j = 0; j < g.length; j++) { const a = key(g[j]), b = key(g[(j + 1) % g.length]); if (a === b) continue; if (ends.has(b + '|' + a)) ends.delete(b + '|' + a); else ends.set(a + '|' + b, [g[j], g[(j + 1) % g.length]]); }
      const o = g.map((c0) => add(c0, no, 0, near(c0))), i = g.map((c0) => add(inner(c0), no, 1, near(c0))); for (let j = 1; j + 1 < g.length; j++) O.i.push(o[0], o[j], o[j + 1], i[0], i[j + 1], i[j]);
    }
    for (const [a, b] of ends.values()) { const e = b.p.map((x, j) => x - a.p[j]), w = unit([e[1] * a.n[2] - e[2] * a.n[1], e[2] * a.n[0] - e[0] * a.n[2], e[0] * a.n[1] - e[1] * a.n[0]]), f = (c0, deep) => add({ ...c0, p: deep ? inner(c0).p : c0.p, n: w }, no, 0.6, 1), i = [f(a), f(b), f(b, 1), f(a, 1)]; O.i.push(i[0], i[2], i[1], i[0], i[3], i[2]); }
    done(from, 'shard');
  }
  const g = new THREE.InstancedBufferGeometry(); for (const [k, a, s] of [['position', O.p, 3], ['normal', O.n, 3], ['uv', O.u, 2], ['aRest', O.r, 3], ['aO', O.o, 3], ['aK', O.k, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); g.setIndex(O.i); return { g, list };
}

export class Wrecks {
  // look: the uniforms of the living one's body
  constructor(game, gltf, look) {
    this.g = game; const { g, list } = pieces(gltf, 'Cinderling_Body', 'Frozen'); this.list = list; this.geo = g; const N = list.length;
    this.d = new Float32Array(N * 2 * ROWS * 4); this.t = new THREE.DataTexture(this.d, N * 2, ROWS, THREE.RGBAFormat, THREE.FloatType); this.t.needsUpdate = true;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(ROWS * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('a0', this.a); g.instanceCount = 0;
    const u = { uWay: { value: this.t }, uLook: { value: new THREE.Vector4(0, 0, 0, 1) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSeed: { value: 0.4 }, uGone: { value: new THREE.Vector4() }, uKind: { value: new THREE.Vector3(1, 1, 0) }, uCoat: { value: 0 }, uWarm: { value: new THREE.Vector2() } }; for (const k of ['uMap', 'uNor', 'uOrm', 'uEmi', 'uBase', 'uRM', 'uEmC', 'uSize']) u[k] = look[k];
    this.m = new THREE.Mesh(g, mat({ world: 1, vs: VS, fs: FIGURE.FS, uniforms: u, side: THREE.DoubleSide, defines: { BUMP: 1, EMIT: 1, FROST: 1, WRECK: 1 } })); this.s = new THREE.Mesh(g, mat({ vs: VS, fs: 'void main(){}', uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } })); this.s.layers.set(1);
    for (const m of [this.m, this.s]) m.frustumCulled = false; this.m.renderOrder = 1; game.engine.main.add(this.m); game.engine.shadows.add(this.s);
    this.all = []; this.left = 0;
  }
  clear() { this.all.length = 0; this.show(); }

  // What it lands on: ice, a floor, grass, or snow, which it presses in by about half.
  floor(x, z, base) { const h = heightAt(this.g.world.H, x, z); return Math.max(h < LAKE.level && overLake(x, z) ? LAKE.level : this.g.impacts.grass(x, z) ? h : h + SNOW_LIFT * 0.62, base); }

  // p: where it stood, yaw: which way it looked. o: { cold, push [x, z] from where the blow came, k how hard, v its own speed }
  fall(p, yaw, o = {}) {
    const s = Math.sin(yaw), c = Math.cos(yaw), k = o.k ?? 1, V = o.v || [0, 0, 0], D = o.push || [0, 0], w = { t: 0, left: 0, cold: o.cold ? 1 : 0, seed: Math.random(), asleep: 0, out: LIE + Math.random() * 2, q: [], still: false };
    // Is there a house next to it, or under it?
    const { sight, blocks: b } = this.g; let near = false; for (let i = 0; i < b.n && !near; i++) { const r = b.rad[i] + 6; if (b.state[i] === 0 && r < 15) { const x = b.cur[i * 3] - p[0], y = b.cur[i * 3 + 1] - p[1], z = b.cur[i * 3 + 2] - p[2]; if (x * x + y * y + z * z < r * r) near = true; } }
    let base = -1e9; if (near) { const h = sight.cast(p[0], p[1] + 0.5, p[2], 0, -1, 0, 1.3); if (h.i >= 0) base = p[1] + 0.5 - h.t; }
    for (const a of this.list) {
      const [x, y, z] = a.c, px = x * c + z * s, pz = -x * s + z * c, l = Math.hypot(px, y - 0.42, pz) || 1, r = Math.random, lid = a.hot === 'lid', q = { a, p: [p[0] + px, p[1] + y, p[2] + pz], r: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], hit: 0, sleep: 0, base: -1e9, wall: null };
      const f = (lid ? 0.5 : 1.3 + 2.1 * r()) * (0.7 + 0.45 * k), g = (0.6 + 1.7 * r()) * k * (lid ? 0.7 : 1);
      q.v = [(px / l) * f + D[0] * g + V[0] * 0.5 + (r() - 0.5) * 0.9, (lid ? 5.2 + 1.8 * r() : 1.5 + 2.6 * r() + ((y - 0.42) / l) * 1.7) * (0.75 + 0.3 * k) + V[1] * 0.3, (pz / l) * f + D[1] * g + V[2] * 0.5 + (r() - 0.5) * 0.9];
      const e = (lid ? 9 : 5 + 9 * r()) * (0.7 + 0.4 * k), h = r() * 6.283; q.w = [Math.cos(h) * e, (r() - 0.5) * e * 0.8, Math.sin(h) * e]; q.p0 = q.p.slice(); q.r0 = q.r.slice();
      if (near) { // a wall in its way, and the floor where it comes down
        const vh = Math.hypot(q.v[0], q.v[2]); if (vh > 0.4) { const X = q.v[0] / vh, Z = q.v[2] / vh, m = sight.cast(q.p[0], q.p[1], q.p[2], X, 0, Z, Math.min(8, 0.5 + vh * 1.2), 0, true); let go = Math.min(4, vh * 0.7); if (m.i >= 0) { const at = [q.p[0] + X * m.t, q.p[1], q.p[2] + Z * m.t], n = sight.side(m.i, at); q.wall = [...at, ...n]; go = Math.min(go, m.t * 0.9); }
          if (base > -1e8) { const T = sight.cast(q.p[0] + X * go, p[1] + 0.8, q.p[2] + Z * go, 0, -1, 0, 9); if (T.i >= 0) q.base = p[1] + 0.8 - T.t; } } else q.base = base; }
      w.q.push(q);
    }
    this.all.push(w); if (this.all.length > ROWS) this.all.shift(); const old = this.all.length - (ROWS - 3); for (let i = 0; i < old; i++) this.all[i].out = Math.min(this.all[i].out, this.all[i].t); return w;
  }

  // One step of a piece: a body that knows eight of its corners.
  step(w, q) {
    const { p, v, r, w: o } = q, dt = STEP; q.p0[0] = p[0]; q.p0[1] = p[1]; q.p0[2] = p[2]; for (let i = 0; i < 4; i++) q.r0[i] = r[i]; if (q.sleep > 12) return;
    v[1] -= G * dt; for (let i = 0; i < 3; i++) { v[i] *= 0.9985; p[i] += v[i] * dt; }
    const x = o[0] * dt * 0.5, y = o[1] * dt * 0.5, z = o[2] * dt * 0.5, [a, b, c, d] = r; r[0] += x * d + y * c - z * b; r[1] += y * d + z * a - x * c; r[2] += z * d + x * b - y * a; r[3] -= x * a + y * b + z * c; const l = Math.hypot(r[0], r[1], r[2], r[3]); for (let i = 0; i < 4; i++) r[i] /= l;
    if (q.wall) { const [X, Y, Z, nx, ny, nz] = q.wall, e = (p[0] - X) * nx + (p[1] - Y) * ny + (p[2] - Z) * nz - q.a.r * 0.6; if (e < 0) { const u = v[0] * nx + v[1] * ny + v[2] * nz; if (u < 0) { v[0] -= 1.35 * u * nx; v[1] -= 1.35 * u * ny; v[2] -= 1.35 * u * nz; o[0] *= 0.6; o[2] *= 0.6; } p[0] -= e * nx; p[2] -= e * nz; } }
    if (p[1] - q.a.r > Math.max(heightAt(this.g.world.H, p[0], p[2]), q.base) + SNOW_LIFT + 0.05) return; const fl = this.floor(p[0], p[2], q.base) - 0.012;
    let deep = 0, touch = false; const I = 1 / (0.35 * q.a.r * q.a.r + 0.0012);
    for (const [lx, ly, lz] of q.a.pts) { // ground under each corner: a push upwards and a grip sideways, both of which turn it
      const tx = 2 * (r[1] * lz - r[2] * ly), ty = 2 * (r[2] * lx - r[0] * lz), tz = 2 * (r[0] * ly - r[1] * lx), X = lx + r[3] * tx + r[1] * tz - r[2] * ty, Y = ly + r[3] * ty + r[2] * tx - r[0] * tz, Z = lz + r[3] * tz + r[0] * ty - r[1] * tx, e = p[1] + Y - fl; if (e > 0) continue;
      deep = Math.min(deep, e); touch = true; const vx = v[0] + o[1] * Z - o[2] * Y, vy = v[1] + o[2] * X - o[0] * Z, vz = v[2] + o[0] * Y - o[1] * X; if (vy > 0) continue;
      const j = (-(vy < -1.2 ? 1.24 : 1) * vy) / (1 + (X * X + Z * Z) * I) * 0.62, s = Math.hypot(vx, vz) || 1, f = Math.min(j * 0.85, s * 0.4) / s, fx = -vx * f, fz = -vz * f;
      v[0] += fx; v[1] += j; v[2] += fz; o[0] += (Y * fz - Z * j) * I; o[1] += (Z * fx - X * fz) * I; o[2] += (X * j - Y * fx) * I;
    }
    if (!touch) return; if (!q.hit++) this.land(w, q); p[1] -= deep * 0.5; for (let i = 0; i < 3; i++) { o[i] *= 0.93; if (i !== 1) v[i] *= 0.95; }
    if (Math.hypot(...v) < 0.22 && Math.hypot(...o) < 0.9) { if (++q.sleep === 8) this.dent(w, q); } else q.sleep = 0;
  }

  // Where it stays it has pressed itself in, and a hot one melts in deeper.
  dent(w, q) { const [x, y, z] = q.p, r = q.a.r; if (y - heightAt(this.g.world.H, x, z) < 0.4) { const s = this.g.snow, h = w.t < 6 && !w.cold; s.cut(2, x, z, r * (h ? 1.25 : 1.05) + 0.03, Math.min(0.07, 0.03 + r * (h ? 0.22 : 0.14)), h ? 0.012 : 0.03, Math.random() * 6); if (h && r > 0.07) s.mark(3, x, z, r * 1.15 + 0.05, 0.8, 0.4); } }
  // The first time it comes down: a puff of snow, and if it is hot, a hiss.
  land(w, q) {
    const g = this.g, [x, y, z] = q.p, r = q.a.r, hit = Math.hypot(...q.v); if (q.base > -1e8 && y - heightAt(g.world.H, x, z) > 0.5) return;
    g.snow.cut(2, x, z, r * 0.8 + 0.02, 0.02 + Math.min(0.03, hit * 0.006), 0.03, Math.random() * 6); if (hit > 2.4 && r > 0.07) g.parts.puff(P.powder, x, y, z, q.v[0] * 0.2, 0.7, q.v[2] * 0.2, 0.45, r * 0.6, r * 2.6, { a: 0.6, drag: 3 });
    if (!w.cold && r > 0.08 && Math.random() < 0.55) g.parts.puff(P.steam, x, y + 0.05, z, 0, 0.9, 0, 1 + Math.random() * 0.8, 0.05, 0.34, { a: 0.34, pull: -0.7 });
  }

  update(dt) {
    if (!this.all.length) { if (this.geo.instanceCount) this.show(); return; }
    for (const w of this.all) {
      w.t += dt; w.left += Math.min(dt, 0.1); if (!w.still) { let n = 0; while (w.left >= STEP && n++ < 8) { w.left -= STEP; let on = 0; for (const q of w.q) { this.step(w, q); if (q.sleep <= 12) on++; } if (!on) w.still = true; } }
    }
    this.all = this.all.filter((w) => w.t < w.out + 2.6); this.show();
  }
  show() {
    const N = this.list.length, D = this.d, A = this.a.array; this.all.forEach((w, row) => {
      const k = w.still ? 1 : clamp01(w.left / STEP), down = smooth(0, 2.6, w.t - w.out), hot = w.cold ? 0 : Math.exp(-w.t * 0.24) * (1 - 0.12 * smooth(0.3, 1.4, w.t));
      w.q.forEach((q, i) => { const o = (row * N + i) * 8; for (let j = 0; j < 3; j++) D[o + j] = q.p0[j] + (q.p[j] - q.p0[j]) * k; D[o + 1] -= down * (q.a.r * 1.7 + 0.1); D[o + 3] = 1; let l = 0; const s = q.r[0] * q.r0[0] + q.r[1] * q.r0[1] + q.r[2] * q.r0[2] + q.r[3] * q.r0[3] < 0 ? -1 : 1; for (let j = 0; j < 4; j++) { const x = q.r0[j] * s + (q.r[j] - q.r0[j] * s) * k; D[o + 4 + j] = x; l += x * x; } l = Math.sqrt(l) || 1; for (let j = 0; j < 4; j++) D[o + 4 + j] /= l; });
      A[row * 4] = row; A[row * 4 + 1] = hot; A[row * 4 + 2] = w.cold; A[row * 4 + 3] = w.seed;
    });
    const n = this.all.length; this.geo.instanceCount = n; this.m.visible = this.s.visible = n > 0; if (n) { this.t.needsUpdate = true; this.a.needsUpdate = true; }
  }
}
