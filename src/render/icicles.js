// Icicles on whoever freezes over. They hang from every edge from which water would drip (tools/icicles.mjs has looked for
// those), grow once the frost has got that far, move with the iron they hang on, and come off when it is shaken or warms up.
// All of them, on all figures and on their way down, are one mesh.
import * as THREE from 'three';
import { clamp01, smooth } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { HEAD, ICE, LIGHT, mat } from './glsl.js';
import LIST from './icicles.json';
import { C, P } from './particles.js';

const HANG = 900, FALL = 420, G = 13; // most of them hanging and falling at once, and how fast things fall

const VS = /* glsl */ `${HEAD}
  attribute vec4 a0, a1, a2; // a0 where it hangs, half its thickness · a1 which way, how long · a2 a number of its own, 1 once it has come off
  varying vec3 vP, vN; varying vec4 vS;
  float wide(float t, float n, float s){ float u=t*n; return (pow(max(1.-t,0.),.98)*(1.+.10*sin(u*1.5+s)+.06*sin(u*3.7+s*2.3))+.42*exp(-u*.8))*sqrt(clamp((u+.02)*1.6,0.,1.)); } // round at the root, where it sits in the iron
  void main(){
    vec3 d=normalize(a1.xyz), a=normalize(cross(d,abs(d.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.))), b=cross(d,a), o=a*position.x+b*position.z;
    float t=position.y, L=a1.w, w=a0.w, n=L/w, s=a2.x*19., e=.012, r=wide(t,n,s), m=max(w,distance(a0.xyz,uCam)*.00042)/w; // never thinner than the picture can show
    vec3 lean=(a*sin(s)+b*cos(s*1.7))*L*.05; vec3 p=a0.xyz+d*(t*L-w*.9)+lean*t*t+o*r*w*m;
    vN=normalize(o-d*clamp((wide(t+e,n,s)-r)/(e*n),-1.6,1.6)*1.5); vP=p; vS=vec4(t,w*r,s,a2.y>.5?-n:n);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); vec4 q=projectionMatrix*viewMatrix*vec4(p+normalize(uCam-p)*w*1.1*(1.-a2.y)*(1.-smoothstep(1.,6.,t*n)),1.); gl_Position.z=q.z/q.w*gl_Position.w; }`; // the root lies on the iron rather than in it

const FS = /* glsl */ `${HEAD}${LIGHT}${ICE}
  varying vec3 vP, vN; varying vec4 vS;
  void main(){
    // Long threads of air run down through it, and rings go round it where it grew drop by drop.
    vec3 V=normalize(uCam-vP), N=normalize(vN); float an=atan(vN.z,vN.x), u=vS.x*abs(vS.w), up=vS.w<0.?1.:smoothstep(.3,3.6,u); vec4 n=nz4(vec2(u*.55+vS.z,vS.z*3.+an*1.3)); N=normalize(N+n.xyz*vec3(.13,.05,.13));
    float sh=sunAt(vP,N), nv=sat(dot(N,V)), way=clamp(vS.y*3.4,.10,1.1), ring=.5+.5*sin(u*2.1+vS.z+n.w*1.6);
    vec3 day=skyLight(vec3(0.,1.,0.))*.55+uSunCol*(.10+.30*sh), c=iceLit(N,V,vP,way,.05,0.,smoothstep(3.,.0,u+n.y)*.6,sh);
    float line=smoothstep(.10,.75,nz(vec2(an*2.3+vS.z*5.,u*.12+vS.z)))*smoothstep(.45,.9,nv), rim=pow(1.-nv,1.7), root=smoothstep(5.,1.,u); vec3 hot=uSunCol*sh*pow(sat(dot(reflect(-V,N),uSun)),40.)*1.8;
    c=c*mix(vec3(.62,.80,.95),vec3(1.),rim)+vec3(.78,.91,1.)*day*(line*.34+rim*.66+.05*ring+root*.20)+hot;
    // One sees through it, except along its edges and where air is shut in. At the root it runs out into the ice it grew from.
    float a=clamp(.24+rim*.80+line*.34+root*.30+.14*vS.x+dot(hot,vec3(.4)),0.,.97)*up; gl_FragColor=vec4(fogged(c,vP),a); }`;

// One icicle, one long and one thick: a tapering round stick with its root at 0 and its tip at 1.
const stick = (sides, rings) => {
  const g = new THREE.InstancedBufferGeometry(), pos = [], ix = [];
  for (let j = 0; j <= rings; j++) for (let i = 0; i < sides; i++) { const a = (i / sides) * Math.PI * 2, t = (j / rings) ** 1.25; pos.push(Math.cos(a), t, Math.sin(a)); }
  for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const a = j * sides + i, b = j * sides + ((i + 1) % sides); ix.push(a, a + sides, b, b, a + sides, b + sides); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); return g;
};

export class Icicles {
  constructor(engine, H, parts, sound) {
    this.H = H; this.p = parts; this.s = sound; this.n = 0; this.now = 0;
    const g = (this.g = stick(8, 9)), N = HANG + FALL; this.at = ['a0', 'a1', 'a2'].map((k, i) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * (i < 2 ? 4 : 2)), i < 2 ? 4 : 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
    g.instanceCount = 0; this.m = new THREE.Mesh(g, mat({ world: 1, vs: VS, fs: FS, uniforms: {}, transparent: true, depthWrite: true })); this.m.frustumCulled = false; engine.main.add(this.m);
    this.loose = Array.from({ length: FALL }, () => ({ t0: 1e9 })); this.k = 0; this.kits = new Map(); this.v = new THREE.Vector3(); this.q = new THREE.Vector3(); this.mt = new THREE.Matrix4();
  }

  // Where they hang on one kind of figure: worked out once, shared by all of that kind.
  kit(name, actor) {
    let k = this.kits.get(name); if (k) return k;
    k = []; for (const part in LIST[name]) {
      const me = actor.parts.get(part); if (!me) continue; const pos = me.geometry.attributes.position, si = me.geometry.attributes.skinIndex, sw = me.geometry.attributes.skinWeight;
      for (const [i, x, y, z, L, w] of LIST[name][part]) {
        const at = new THREE.Vector3().fromBufferAttribute(pos, i), to = new THREE.Vector3(x, y, z), b = []; if (me.isSkinnedMesh) { at.applyMatrix4(me.bindMatrix); to.transformDirection(me.bindMatrix); for (const c of ['X', 'Y', 'Z', 'W']) { const q = sw['get' + c](i); if (q > 0.01) b.push([si['get' + c](i), q]); } }
        k.push({ part, at, to, b, L, w, s: Math.random(), from: 0.34 + Math.random() * 0.34 });
      }
    }
    this.kits.set(name, k); return k;
  }

  // One figure's own: how far each has grown. o: { T seconds to grow, thick, long }
  hang(name, actor, o = {}) { const kit = this.kit(name, actor); return { a: actor, kit, o: { T: 1, thick: 1, long: 1, ...o }, grown: new Float32Array(kit.length), p: new Float32Array(kit.length * 6), any: false, bones: new Map(), id: 0 }; }
  bare(h) { h.grown.fill(0); h.any = false; }

  // Every frame, once the bones stand: frost 0…1. They are only drawn when this has been called.
  show(h, frost, dt, skip) {
    if (frost < 0.3 && !h.any) return;
    const { kit, grown, o, a } = h, [A, B, D] = this.at.map((x) => x.array); let any = false; h.id++;
    for (let i = 0; i < kit.length; i++) {
      const c = kit[i], g = (grown[i] = frost > c.from ? Math.min(1, grown[i] + dt / o.T) : frost < c.from - 0.22 ? Math.max(0, grown[i] - dt / (o.T * 0.5)) : grown[i]); if (g <= 0) { if (g < 0) any = true; continue; } any = true;
      const me = a.parts.get(c.part); if (!me.visible || skip?.(c.part)) { grown[i] = 0; continue; }
      const p = this.v.set(0, 0, 0), d = this.q.set(0, 0, 0), e = me.isSkinnedMesh ? null : me.matrixWorld.elements;
      if (e) { const { x, y, z } = c.at, t = c.to; p.set(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); d.set(e[0] * t.x + e[4] * t.y + e[8] * t.z, e[1] * t.x + e[5] * t.y + e[9] * t.z, e[2] * t.x + e[6] * t.y + e[10] * t.z); }
      else for (const [k, w] of c.b) { const m = this.bone(h, me, k), { x, y, z } = c.at, t = c.to; p.x += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); p.y += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); p.z += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); d.x += w * (m[0] * t.x + m[4] * t.y + m[8] * t.z); d.y += w * (m[1] * t.x + m[5] * t.y + m[9] * t.z); d.z += w * (m[2] * t.x + m[6] * t.y + m[10] * t.z); }
      const l = d.length() || 1; d.divideScalar(l); const P0 = h.p, j = i * 6; P0[j] = p.x; P0[j + 1] = p.y; P0[j + 2] = p.z; P0[j + 3] = d.x; P0[j + 4] = d.y; P0[j + 5] = d.z;
      if (this.n >= HANG) continue; const n = this.n++, f = smooth(0, 1, g); A[n * 4] = p.x; A[n * 4 + 1] = p.y; A[n * 4 + 2] = p.z; A[n * 4 + 3] = c.w * o.thick * l * (0.35 + 0.65 * f); B[n * 4] = d.x; B[n * 4 + 1] = d.y; B[n * 4 + 2] = d.z; B[n * 4 + 3] = c.L * o.long * l * Math.max(0.05, f); D[n * 2] = c.s; D[n * 2 + 1] = 0;
    }
    h.any = any;
  }
  // Where a bone takes what hangs on it: worked out once in a picture.
  bone(h, me, k) { let b = h.bones.get(k); if (!b) h.bones.set(k, (b = { m: new THREE.Matrix4(), id: 0 })); if (b.id !== h.id) { b.id = h.id; b.m.multiplyMatrices(me.skeleton.bones[k].matrixWorld, me.skeleton.boneInverses[k]); } return b.m.elements; }

  // Shakes some off. o: { p, r only around here, share 0…1, part, push [x, y, z] m/s, out m/s away from p, wait seconds, floor, loud }
  drop(h, o = {}) {
    if (!h.any) return 0; let n = 0; const { kit, grown } = h, share = o.share ?? 1;
    for (let i = 0; i < kit.length; i++) {
      if (grown[i] < 0.25 || (o.part && kit[i].part !== o.part) || Math.random() > share) continue; const j = i * 6, [x, y, z] = [h.p[j], h.p[j + 1], h.p[j + 2]], dx = o.p ? x - o.p[0] : 0, dy = o.p ? y - o.p[1] : 0, dz = o.p ? z - o.p[2] : 0, l = Math.hypot(dx, dy, dz) || 1; if (o.r && l > o.r) continue;
      const c = kit[i], f = smooth(0, 1, grown[i]), q = this.loose[this.k++ % FALL], v = o.out ? (o.out * (0.5 + Math.random())) / l : 0; grown[i] = -1 - Math.random() * 1.5; n++; // it takes a while until water runs there again
      q.t0 = this.now + Math.random() * (o.wait ?? 0.12); q.p = [x, y, z]; q.d = [h.p[j + 3], h.p[j + 4], h.p[j + 5]]; q.v = [dx * v + (o.push?.[0] || 0) + (Math.random() - 0.5) * 0.8, dy * v * 0.6 + (o.push?.[1] || 0), dz * v + (o.push?.[2] || 0) + (Math.random() - 0.5) * 0.8]; q.w = c.w * h.o.thick; q.L = c.L * h.o.long * f; q.s = c.s; q.done = false; q.floor = o.floor; q.loud = o.loud ?? 1;
      const a = Math.random() * 6.283; q.ax = [Math.cos(a), 0, Math.sin(a)]; q.sp = (Math.random() - 0.5) * (o.out ? 9 : 2.4) / Math.max(0.5, q.L * 2); q.T = this.land(q);
    }
    return n;
  }
  // When it comes down.
  land(q) { for (let t = 0.04; t < 3; t += 0.04) { const x = q.p[0] + q.v[0] * t, z = q.p[2] + q.v[2] * t, y = q.p[1] + q.v[1] * t - 0.5 * G * t * t; if (y - q.L * 0.8 < Math.max(q.floor ?? -1e9, heightAt(this.H, x, z))) return t; } return 3; }

  clear() { for (const q of this.loose) { q.t0 = 1e9; q.done = true; } this.n = 0; }
  after(now) { for (const q of this.loose) if (q.t0 > now) { q.t0 = 1e9; q.done = true; } } // the time in which they came off has never been

  // Once in every picture, after everybody has shown his own. now: the clock of the world, which may run backwards.
  update(now) {
    this.now = now; const [A, B, D] = this.at.map((x) => x.array); let loud = 0;
    for (const q of this.loose) {
      const t = now - q.t0; if (q.done && t > q.T) continue; if (t < 0) { if (q.t0 - now < 1 && this.n < HANG + FALL) this.put(A, B, D, q, 0); continue; }
      if (t > q.T) { q.done = true; this.burst(q, loud++); continue; }
      q.done = false; if (this.n < HANG + FALL) this.put(A, B, D, q, t);
    }
    const g = this.g; g.instanceCount = this.n; this.m.visible = this.n > 0; if (this.n) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    this.count = this.n; this.n = 0;
  }
  put(A, B, D, q, t) {
    const n = this.n++, a = q.sp * t, c = Math.cos(a), s = Math.sin(a), [x, y, z] = q.d, [u, v, w] = q.ax, k = (u * x + v * y + w * z) * (1 - c);
    A[n * 4] = q.p[0] + q.v[0] * t; A[n * 4 + 1] = q.p[1] + q.v[1] * t - 0.5 * G * t * t; A[n * 4 + 2] = q.p[2] + q.v[2] * t; A[n * 4 + 3] = q.w;
    B[n * 4] = x * c + (v * z - w * y) * s + u * k; B[n * 4 + 1] = y * c + (w * x - u * z) * s + v * k; B[n * 4 + 2] = z * c + (u * y - v * x) * s + w * k; B[n * 4 + 3] = q.L; D[n * 2] = q.s; D[n * 2 + 1] = 1;
  }
  // It breaks where it lands: splinters, a breath of white, and for the big ones a sound.
  burst(q, k) {
    const t = q.T, x = q.p[0] + q.v[0] * t, z = q.p[2] + q.v[2] * t, y = Math.max(q.floor ?? -1e9, heightAt(this.H, x, z)) + 0.06, big = q.L > 0.3, n = big ? 3 + Math.min(6, q.L * 5) : Math.random() < 0.6 ? 1 : 2, p = this.p;
    for (let i = 0; i < n; i++) p.bit(p.chip, C.ice, x + (Math.random() - 0.5) * q.L * 0.4, y + Math.random() * q.L * 0.5, z + (Math.random() - 0.5) * q.L * 0.4, (Math.random() - 0.5) * (big ? 5 : 1.6), (big ? 1.4 : 0.6) + Math.random() * (big ? 2.6 : 1), (Math.random() - 0.5) * (big ? 5 : 1.6), Math.max(0.018, q.w * (0.6 + Math.random() * 0.9)), 1.4 + Math.random() * 1.8);
    if (big) p.puff(P.mist, x, y + 0.1, z, 0, 0.5, 0, 0.7, 0.12, 0.35 + q.L * 0.5, { c: [0.84, 0.93, 1], a: 0.36, pull: 0.4 });
    if (big && k < 3) this.s.play('glass', { p: [x, y, z], v: 0.22 * q.loud, rate: 1.25 - Math.min(0.5, q.L * 0.3) + Math.random() * 0.2, gap: 0.05, ref: 22 });
  }
}
