// The snowman the mage leaves standing: three snowballs that roll themselves up, the mage's own hat and scarf on them,
// twigs for arms, coal for eyes, and a stick with a little snowball on it, for he thinks he is a mage.
import * as THREE from 'three';
import { clamp, clamp01, lerp, smooth } from '../core/util.js';
import { FIGURE } from './actor.js';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';

// Every loose part of a figure that `want` says yes to, in the shape it was modelled in.
function parts(mesh, want) {
  const g = mesh.geometry, P = g.attributes.position, ix = g.index, n = P.count, at = new Map(), who = new Int32Array(n), up = new Int32Array(n), root = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(P.getX(i) * 5000)},${Math.round(P.getY(i) * 5000)},${Math.round(P.getZ(i) * 5000)}`; let o = at.get(k); if (o === undefined) at.set(k, (o = i)); who[i] = o; up[i] = i; }
  for (let t = 0; t < ix.count; t += 3) { const a = root(who[ix.getX(t)]), b = root(who[ix.getX(t + 1)]); up[b] = a; up[root(who[ix.getX(t + 2)])] = root(a); }
  const box = new Map();
  for (let i = 0; i < n; i++) { const r = root(who[i]); let b = box.get(r); if (!b) box.set(r, (b = { lo: 9, hi: -9, out: 0, n: 0 })); const y = P.getY(i); b.lo = Math.min(b.lo, y); b.hi = Math.max(b.hi, y); b.out = Math.max(b.out, Math.hypot(P.getX(i), P.getZ(i) + 0.03)); b.n++; }
  for (const b of box.values()) b.on = want(b);
  const I = [], map = new Map(), src = [];
  for (let t = 0; t < ix.count; t++) { const i = ix.getX(t); if (!box.get(root(who[i])).on) continue; let o = map.get(i); if (o === undefined) { map.set(i, (o = src.length)); src.push(i); } I.push(o); }
  return { I, src, weld: src.map((i) => who[i]) };
}

function geometry(mesh, { I, src }, place) {
  const a = mesh.geometry.attributes, p = new Float32Array(src.length * 3), n = new Float32Array(src.length * 3), u = new Float32Array(src.length * 2), t = new Float32Array(src.length * 2), v = new THREE.Vector3();
  src.forEach((i, k) => { v.fromBufferAttribute(a.position, i); const q = place ? place(v, i) : null; p.set([v.x, v.y, v.z], k * 3); n.set([a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i)], k * 3); if (q) t.set(q, k * 2); u.set([a.uv.getX(i), a.uv.getY(i)], k * 2); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('aT', new THREE.BufferAttribute(t, 2)); g.setIndex(I); return g;
}

// Normals of a bent shape: smooth across the seams of the picture that is laid on it.
function smoothed(g, weld) {
  const p = g.attributes.position, n = new Map(), ix = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < ix.count; t += 3) { const i = ix.getX(t), j = ix.getX(t + 1), k = ix.getX(t + 2); a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j).sub(a); c.fromBufferAttribute(p, k).sub(a); b.cross(c); for (const q of [i, j, k]) { let v = n.get(weld[q]); if (!v) n.set(weld[q], (v = new THREE.Vector3())); v.add(b); } }
  for (let i = 0; i < p.count; i++) { a.copy(n.get(weld[i]) || b.set(0, 1, 0)).normalize(); g.attributes.normal.setXYZ(i, a.x, a.y, a.z); }
}

// The three balls: how high, how thick.
export const BODY = [[0.42, 0.50], [1.02, 0.365], [1.50, 0.285]];
const RIM = (y) => { let r = 0.05; for (const [h, R] of BODY) { const d = R * R - (y - h) ** 2; if (d > 0) r = Math.max(r, Math.sqrt(d)); } return r; };
// A cloth hangs straight down from whatever sticks out above, and does not follow into the folds between two balls.
const HANG = (y) => { let r = 0; for (let h = Math.max(y, 0.1); h <= 1.27; h += 0.02) r = Math.max(r, RIM(h)); return Math.max(r, RIM(1.27)); };
const DRAPE = (y) => (HANG(y - 0.05) + HANG(y) * 2 + HANG(y + 0.05)) / 4;

const VS = /* glsl */ `${HEAD} attribute vec2 aT; uniform vec4 uGone; uniform vec2 uFly; varying vec3 vP, vN, vR; varying vec2 vU;
  void main(){
    vec3 p=position, o=vec3(sin(aT.y),0.,cos(aT.y)), s=vec3(o.z,0.,-o.x); float k=aT.x, t=uTime+aT.y*2.; vR=position; vU=uv;
    if(k>0.){ float w=k*k; p+=o*w*(.05+.055*sin(t*3.1-k*4.2)+.03*sin(t*7.3-k*8.))+s*w*(.06*sin(t*2.2-k*3.4)+.03*sin(t*5.1-k*6.)); }
    if(k>0.&&uFly.x>0.) p=mix(p,o*(.28+k*1.12*uFly.y)+s*dot(p,s)+vec3(0.,1.31+k*(.10+.06*sin(t*9.-k*7.))+.012*sign(dot(normal,o)),0.),uFly.x); // thrown round the neck, its ends still fly
    vec4 w=modelMatrix*vec4(p,1.); vN=normalize(mat3(modelMatrix)*normal);
    if(uGone.x>0.){ float q=uGone.x*uGone.x, n=nz(position.xy*5.+position.z*3.)*.5+.5; w.xyz+=uGone.yzw*q*(.12+1.25*n*n)+vN*q*.10*n; }
    vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

// Twigs, coal and carrot: what each point is made of comes with it (colour, roughness).
const BITS_VS = /* glsl */ `${HEAD} attribute vec4 aC; attribute vec4 aP; uniform float uT; varying vec3 vP, vN, vR; varying vec4 vC;
  void main(){ float g=clamp((uT-aP.w)/.12,0.,1.); g=g<1.?1.+2.7*pow(g-1.,3.)+1.7*pow(g-1.,2.):1.; vec3 p=aP.xyz+(position-aP.xyz)*g; vR=position; vC=aC; vec4 w=modelMatrix*vec4(p,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
const BITS_FS = /* glsl */ `${HEAD}${LIGHT}${SNOW} varying vec3 vP, vN, vR; varying vec4 vC;
  void main(){ vec3 V=normalize(uCam-vP), N0=normalize(vN), al=vC.rgb; float r=vC.a, n=nz(vR.xy*31.+vR.z*17.), n2=nz(vR.yz*83.-vR.x*41.); bool wood=r>.8, root=r>.5&&r<.7;
    if(wood) al*=.72+.5*n+.35*n2; else if(root){ float g=smoothstep(.35,.9,nz(vec2(vR.z*95.,atan(vR.y-1.5,vR.x)*1.2))); al*=1.-.38*g; } else al*=1.+1.2*max(n2,0.);
    vec3 N=normalize(N0+(vec3(n,n2,nz(vR.zx*47.)))*(wood?.34:root?.10:.42)); float sh=sunAt(vP,N0); vec3 c=lit(al,N,V,vP,r,0.,1.,sh,root?.35:0.,vec3(.9,.32,.05));
    float t=smoothstep(.55,.85,N0.y+n*.25)*(wood?1.:0.); if(t>.01) c=mix(c,snowLit(vec3(.88,.92,.98),N0,V,vP,1.,sh,.4),t); gl_FragColor=vec4(fogged(c,vP),1.); }`;

// Everything that is not snow or cloth, in one mesh.
function bits() {
  const P = [], N = [], C = [], A = [], I = [], v = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), t = new THREE.Vector3();
  const tube = (L, r0, r1, c, from, born, sides = 7) => { // a bent stick through the points L
    const curve = new THREE.CatmullRomCurve3(L.map((q) => new THREE.Vector3(...q))), n = Math.max(3, Math.round(curve.getLength() / 0.045)), at = P.length / 3; u.set(0.3, 0.2, 0.9);
    for (let i = 0; i <= n; i++) { const s = i / n; curve.getPoint(s, v); curve.getTangent(s, t); w.crossVectors(t, u).normalize(); u.crossVectors(w, t).normalize(); const r = lerp(r0, r1, s) * (1 + 0.18 * Math.sin(i * 2.7 + L[0][0] * 9)); for (let k = 0; k < sides; k++) { const a = (k / sides) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), q = r * (1 + 0.14 * Math.sin(k * 2.4 + i)); P.push(v.x + (w.x * x + u.x * y) * q, v.y + (w.y * x + u.y * y) * q, v.z + (w.z * x + u.z * y) * q); N.push(w.x * x + u.x * y, w.y * x + u.y * y, w.z * x + u.z * y); C.push(...c); A.push(...from, born); if (i < n) { const o = at + i * sides, j = (k + 1) % sides; I.push(o + k, o + j, o + sides + k, o + j, o + sides + j, o + sides + k); } } }
    const e = P.length / 3; P.push(v.x + t.x * r1, v.y + t.y * r1, v.z + t.z * r1); N.push(t.x, t.y, t.z); C.push(...c); A.push(...from, born); for (let k = 0; k < sides; k++) I.push(at + n * sides + k, at + n * sides + ((k + 1) % sides), e);
  };
  const lump = (x, y, z, r, born) => { // a piece of coal
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, s = x * 91 + y * 37; const at = P.length / 3; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.22 * Math.sin(v.x * 5 + s) * Math.cos(v.y * 4 - s) + 0.12 * Math.sin(v.z * 7 + s * 2); P.push(x + v.x * r * k, y + v.y * r * k * 0.94, z + v.z * r * k * 0.7); N.push(v.x, v.y, v.z); C.push(0.022, 0.022, 0.027, 0.42); A.push(x, y, z - r, born); I.push(at + i); }
  };
  const bark = [0.115, 0.062, 0.036, 0.9], [, mid, head] = BODY, hy = head[0], hr = head[1], front = (x, y, c, r, k = 0.97) => Math.sqrt(Math.max(0, r * r - x * x - (y - c) ** 2)) * k;
  // his right arm is raised, his left one points at whoever is looking
  for (const [s, L, f] of [[-1, [[-0.26, 1.12, 0.02], [-0.42, 1.19, 0.07], [-0.52, 1.31, 0.10], [-0.60, 1.38, 0.13]], [[-0.60, 1.38, 0.13]]], [1, [[0.27, 1.10, 0.04], [0.45, 1.10, 0.12], [0.60, 1.18, 0.20], [0.72, 1.17, 0.27]], [[0.72, 1.17, 0.27]]]]) {
    tube(L, 0.023, 0.013, bark, L[0], 0.30 + (s > 0 ? 0.03 : 0)); const [x, y, z] = f[0]; for (const [a, b, c] of [[0.09, 0.07, 0.01], [0.11, 0.0, 0.05], [0.05, 0.02, 0.10]]) tube([[x - s * 0.02, y - 0.005, z - 0.005], [x + s * a * 0.6, y + b * 0.8, z + c * 0.5], [x + s * a, y + b * 1.5, z + c]], 0.011, 0.005, bark, L[0], 0.34, 5);
    tube([[L[1][0], L[1][1], L[1][2]], [L[1][0] + s * 0.03, L[1][1] + 0.08, L[1][2] - 0.02], [L[1][0] + s * 0.02, L[1][1] + 0.13, L[1][2] - 0.05]], 0.009, 0.004, bark, L[0], 0.33, 5);
  }
  // the stick, crooked at the top like the real one
  tube([[-0.66, -0.12, 0.17], [-0.645, 0.45, 0.16], [-0.665, 0.95, 0.15], [-0.64, 1.42, 0.14], [-0.67, 1.74, 0.13], [-0.60, 1.95, 0.13], [-0.49, 1.94, 0.14], [-0.47, 1.83, 0.15]], 0.027, 0.012, bark, [-0.66, 0, 0.17], 0.34, 8);
  tube([[-0.655, 1.52, 0.14], [-0.74, 1.62, 0.13], [-0.77, 1.71, 0.10]], 0.011, 0.005, bark, [-0.66, 0, 0.17], 0.36, 5);
  // face and buttons
  for (const s of [-1, 1]) lump(s * 0.093, hy + 0.055, front(s * 0.093, hy + 0.055, hy, hr), 0.034, 0.26);
  for (let i = -3; i <= 3; i++) { const x = i * 0.037, y = hy - 0.098 + i * i * 0.0070; lump(x, y, front(x, y, hy, hr, 0.985 + Math.abs(i) * 0.011), 0.0185, 0.28 + Math.abs(i) * 0.01); }
  for (let i = 0; i < 3; i++) { const y = mid[0] + 0.12 - i * 0.135; lump(0.01 * (i - 1), y, front(0, y, mid[0], mid[1], 0.985), 0.031, 0.25 + i * 0.02); }
  for (const s of [-1, 1]) { const y = hy + 0.125; tube([[s * 0.045, y - 0.012, front(0.045, y, hy, hr, 1.01)], [s * 0.09, y + 0.012, front(0.09, y, hy, hr, 1.02)], [s * 0.145, y - 0.002, front(0.145, y, hy, hr, 1.01)]], 0.009, 0.006, bark, [s * 0.09, y, 0.2], 0.29, 5); }
  const z = front(0, hy - 0.02, hy, hr) - 0.02; tube([[0, hy - 0.015, z], [0.004, hy - 0.012, z + 0.10], [0.012, hy - 0.022, z + 0.19], [0.022, hy - 0.045, z + 0.27]], 0.043, 0.008, [0.86, 0.25, 0.025, 0.6], [0, hy - 0.015, z - 0.03], 0.27, 10);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aP', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I); return g;
}

const UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), A_ = new THREE.Vector3(), M4 = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);

export class Snowman {
  constructor(engine, figure, balls) {
    this.balls = balls; this.on = null; this.hatOff = null;
    const body = figure.parts.get('Mage_Body'), wool = figure.parts.get('Mage_Scarf'), names = wool.skeleton.bones.map((b) => b.name), sj = wool.geometry.attributes.skinIndex, sw = wool.geometry.attributes.skinWeight;
    // The hat: everything that begins above the eyes and is either high up or far out.
    const hat = geometry(body, parts(body, (b) => b.hi > 1.7 || (b.out > 0.34 && b.lo > 1.47))); hat.translate(0, -1.6, 0.02);
    // The scarf: the rings lie round the neck, one end hangs down in front, the other behind.
    const all = parts(wool, () => true), g = geometry(wool, all, (v, i) => {
      let s = 0, k = 0, side = 0; for (const c of ['X', 'Y', 'Z', 'W']) { const n = names[sj['get' + c](i)], w = sw['get' + c](i); if (n.startsWith('Scarf')) { s += w; k += w * +n.slice(-1); side = n[5] === 'A' ? 1 : -1; } }
      const y = v.y;
      if (!s) { // pushed out until it lies on the snow all round, thick and even
        const a = Math.atan2(v.x, v.z), c = Math.cos(a), h = 1.290 - 0.010 * c + (y + 0.03 - 1.30 + 0.022 * c) * 0.72, w = clamp((Math.hypot(v.x, v.z) * 0.94 - 0.14) / 0.10, 0, 1.15), R = lerp(RIM(h) - 0.02, Math.max(0.314 - 3.2 * (h - 1.30) ** 2, RIM(h) + 0.026), w);
        v.set(Math.sin(a) * R, h, Math.cos(a) * R); return [0, 0];
      }
      // straight down over the balls; what was behind the mage's back is measured from the middle of the band
      const e = clamp01((1.30 - y) / 1.1), cx = side * lerp(0.075, side > 0 ? 0.47 : 0.27, e), cz = lerp(-0.27, side > 0 ? -0.72 : -0.75, e), dx = v.x - cx, dz = v.z - cz, ny = 1.275 - (1.30 - y) * 0.86, R = lerp(RIM(1.27) - 0.015, DRAPE(ny) + 0.055, smooth(0, 0.10, e)) + clamp(-dz, -0.03, 0.08), a = side > 0 ? 0.42 : Math.PI + 0.35, th = a + clamp(dx, -0.13, 0.13) / Math.max(R, 0.2);
      v.set(Math.sin(th) * R, ny + 0.03, Math.cos(th) * R); return [e * 0.9, a];
    }); smoothed(g, all.weld);
    const own = (m) => { const u = m.material.uniforms; return { uMap: u.uMap, uNor: u.uNor, uOrm: u.uOrm, uEmi: u.uEmi, uBase: u.uBase, uRM: u.uRM, uEmC: u.uEmC, uLook: { value: new THREE.Vector4(0, 0, 0, 1) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSeed: { value: 0.3 }, uGone: { value: new THREE.Vector4() }, uKind: { value: new THREE.Vector3(1, 1, 0) }, uCoat: { value: 0 }, uFly: { value: new THREE.Vector2() } }; };
    const mk = (geo, vs, fs, u, defines) => {
      const add = (scene, m) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.visible = false; o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; scene.add(o); return o; };
      const m = add(engine.main, mat({ world: 1, vs, fs, uniforms: u, defines, side: THREE.DoubleSide })), d = add(engine.shadows, mat({ vs, fs: 'void main(){}', uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } })); m.renderOrder = 1; return { m, d, u };
    };
    this.hat = mk(hat, VS, FIGURE.FS, own(body), { BUMP: 1 }); this.wrap = mk(g, VS, FIGURE.FS, own(wool), { BUMP: 1 }); this.bits = mk(bits(), BITS_VS, BITS_FS, { uT: { value: 9 } });
    this.o = [...BODY, [1.80, 0.075]].map(() => ({ x: 0, y: 0, z: 0, r: 0, q: [0, 0, 0, 1], kind: 0, seed: Math.random(), hot: 0, raw: 0 }));
  }

  show(p, v) { p.m.visible = p.d.visible = v; }
  put(p, m) { p.m.matrix.copy(m); p.m.matrixWorld.copy(m); p.d.matrix.copy(m); p.d.matrixWorld.copy(m); }

  // yaw: he faces −sin, −cos of it, like everybody who looks through the camera
  stand(x, y, z, yaw, now) { this.clear(); this.on = { x, y, z, yaw, t: now, hp: 1, lean: [0, 0, 0, 0], round: this.o.map(() => Math.random() * 6.28) }; for (const o of this.o) { o.seed = Math.random(); o.r = 0; if (!this.balls.extra.includes(o)) this.balls.extra.push(o); } return this.on; }
  // A blow along dx, dz.
  shake(dx, dz, k) { const L = this.on?.lean; if (L) { L[2] += dx * k; L[3] += dz * k; } }

  // now: the clock of the world; hp: what is left of him, 0…1
  update(now, dt, hp) {
    const s = this.on; if (this.hatOff) this.tumble(now, dt); if (!s) return;
    if (!this.balls.extra.includes(this.o[0])) for (const o of this.o) this.balls.extra.push(o);
    const t = Math.max(0, now - s.t), L = s.lean, d = Math.min(dt, 0.03); s.hp += (hp - s.hp) * (1 - Math.exp(-dt * 9));
    for (const i of [0, 1]) { L[i + 2] += (-L[i] * 150 - L[i + 2] * 7.5) * d; L[i] = clamp(L[i] + L[i + 2] * d, -0.42, 0.42); }
    const back = (T) => (T <= 0 ? 0 : T >= 1 ? 1 : 1 + 2.9 * (T - 1) ** 3 + 1.9 * (T - 1) ** 2), l = Math.hypot(L[0], L[1]); if (l > 1e-4) Q.setFromAxisAngle(A_.set(L[1] / l, 0, -L[0] / l), l); else Q.identity();
    Q.multiply(Q2.setFromAxisAngle(UP, s.yaw + Math.PI)); const worn = 1 - (1 - s.hp) * 0.16;
    [...BODY, [1.80, 0.075]].forEach(([h, r], i) => {
      const o = this.o[i], u = back((t - [0.0, 0.07, 0.14, 0.36][i]) / [0.2, 0.18, 0.17, 0.1][i]), R = r * (i < 3 ? worn : 1), x = i === 3 ? -0.485 : 0, z = i === 3 ? 0.15 : 0; A_.set(x, h - (r - R) * (i + 0.6) * 1.5, z).applyQuaternion(Q);
      o.x = s.x + A_.x; o.y = s.y + lerp(-r * 0.4, A_.y, Math.min(u, 1.1)); o.z = s.z + A_.z; o.r = R * u; const a = s.round[i] + (1 - Math.min(u, 1)) * 5; Q2.setFromAxisAngle(A_.set(0.3, 0.9, 0.2).normalize(), a).premultiply(Q); o.q = [Q2.x, Q2.y, Q2.z, Q2.w]; o.raw = 1 - Math.min(1, u);
    });
    M4.compose(A_.set(s.x, s.y, s.z), Q, ONE); this.put(this.bits, M4); this.bits.u.uT.value = t; this.show(this.bits, t > 0.2);
    const w = clamp01((t - 0.20) / 0.16), k = back(w), wide = lerp(1.7, 1, k); this.wrap.u.uFly.value.set(1 - smooth(0.30, 0.50, t), lerp(0.3, 1, w)); M4.compose(A_.set(0, (1 - k) * 0.25, 0).applyQuaternion(Q).add({ x: s.x, y: s.y, z: s.z }), Q2.copy(Q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, (1 - Math.min(k, 1)) * 5.2)), new THREE.Vector3(wide, lerp(0.3, 1, k), wide)); this.put(this.wrap, M4); this.wrap.u.uGone.value.set(0, 0, 0, 0); this.show(this.wrap, w > 0.02);
    // the hat drops on, and settles with a nod
    const f = clamp01((t - 0.27) / 0.12), nod = t > 0.39 ? Math.exp(-(t - 0.39) * 9) * Math.sin((t - 0.39) * 26) * 0.10 : 0; A_.set(0, 1.645 + (1 - f * f) * 0.75 - (BODY[2][1] * (1 - worn)) * 2 - Math.max(0, nod) * 0.12, -0.01).applyQuaternion(Q); this.at = [s.x + A_.x, s.y + A_.y, s.z + A_.z];
    this.hatQ = (this.hatQ || new THREE.Quaternion()).copy(Q).multiply(Q2.setFromEuler(new THREE.Euler(-0.10 + nod + (1 - f) * 0.5, 0.2, 0.085))); M4.compose(A_, this.hatQ, ONE); M4.setPosition(...this.at); this.put(this.hat, M4); this.hat.u.uGone.value.set(0, 0, 0, 0); this.show(this.hat, f > 0);
  }

  // He falls to pieces; whoever calls this breaks the balls. The hat flies up, turns over, and is snow before it lands.
  fall(now) {
    const s = this.on; if (!s) return null; const l = this.o.map((o) => ({ p: [o.x, o.y, o.z], r: o.r, q: o.q, seed: o.seed })); this.out(); this.on = null; this.show(this.bits, false);
    this.hatOff = { t: now, p: [...(this.at || [s.x, s.y + 1.6, s.z])], v: [(Math.random() - 0.5) * 2, 7.4, (Math.random() - 0.5) * 2], q: (this.hatQ || new THREE.Quaternion()).clone(), w: new THREE.Vector3(Math.random() - 0.5, 0.35, Math.random() - 0.5).normalize(), wrap: this.wrap.m.matrixWorld.clone(), s }; return l;
  }
  tumble(now) {
    const h = this.hatOff, t = now - h.t; if (t < -0.2 || t > 1.5) { this.hatOff = null; if (!this.on) { this.show(this.hat, false); this.show(this.wrap, false); } return; } if (this.on) { this.hatOff = null; return; }
    const T = Math.max(t, 0), y = h.p[1] + h.v[1] * T - 6.2 * T * T, k = smooth(0.55, 1.35, T); Q.setFromAxisAngle(h.w, T * 6.5).multiply(h.q); M4.compose(A_.set(h.p[0] + h.v[0] * T, y, h.p[2] + h.v[2] * T), Q, ONE); this.put(this.hat, M4); this.hat.u.uGone.value.set(k, h.v[0] * 0.3, 0.5, h.v[2] * 0.3);
    M4.copy(h.wrap); const e = M4.elements; e[13] += 2.6 * T - 4.2 * T * T; e[12] -= h.v[0] * T * 0.8; e[14] -= h.v[2] * T * 0.8; this.put(this.wrap, M4); this.wrap.u.uGone.value.set(smooth(0.2, 0.8, T), 0, 0.4, 0); this.show(this.hat, k < 0.99); this.show(this.wrap, T < 0.8);
  }
  out() { const X = this.balls.extra; for (const o of this.o) { const i = X.indexOf(o); if (i >= 0) X.splice(i, 1); } }
  clear() { this.out(); this.on = this.hatOff = null; for (const p of [this.hat, this.wrap, this.bits]) this.show(p, false); this.hat.u.uGone.value.x = this.wrap.u.uGone.value.x = 0; }
}
