// The world as a sheet of paper. Everything that stands in the valley goes through one formula on its way to the eye (FOLD in
// glsl.js): six stiff sheets that rise along creases round a floor that stays flat. Only the eye is fooled: the simulation
// knows nothing of it. Here the sheets get their weight: how each of them is bent, at every moment, is written into a table.
import * as THREE from 'three';
import { clamp, clamp01, smooth, TAU } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { FOLD_COL as COL, FOLD_N as N, HEAD, LIGHT, mat, U, WORLD } from './glsl.js';
import { HEIGHT } from './terrain.js';
import './dendrite.js';

const FAR = 3000, SIX = TAU / 6, T30 = Math.tan(Math.PI / 6), RAD = Math.PI / 180;
const ORDER = [4, 2, 0, 1, 3, 5];                    // sheet 0 begins at the crease that points at the mage: the ones across from him fall flat first
const TURN = [34, 24, 48, 52, 14];                   // how far the sheets bend at each crease, degrees
const WIDE = [7, 9, 13, 34, 80];                     // and over how many metres
const BACK = 128;                                    // past the rim they lean out again, where nobody sees them
const curl = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// A heavy thing on a hinge: it starts slowly, goes a little too far and comes back.
const heave = (x) => { if (x <= 0) return 0; if (x >= 1) return 1; const p = clamp01(x / 0.86), s = Math.sin(Math.PI * clamp01((x - 0.64) / 0.36)); return curl(Math.pow(p, 1.12)) + 0.045 * s * s; };

export const SPACE = { on: false, at: null };        // for whoever sorts what is seen

export class Fold {
  constructor(g) {
    this.g = g; this.on = false; this.onLand = null; this.k = 0;
    this.tab = new Float32Array((N + 1) * COL * 4);
    const t = (this.tex = new THREE.DataTexture(this.tab, N + 1, COL, THREE.RGBAFormat, THREE.FloatType)); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; U.uFoldT.value = t;
    this.bend = Array.from({ length: 6 }, () => new Float32Array(5)); this.tilt = Array.from({ length: COL }, () => new Float32Array(5)); this.rim = new Float32Array(COL);
    SPACE.at = (x, y, z) => this.put(x, y, z); this.p = [0, 0, 0]; this.pour = new Float32Array(6); this.was = new Float32Array(6);
    this.dust = trickle(g.engine.over, g.terrain.uH, this.pour); this.gust = gusts(g.engine.over, g.terrain.uH);
  }

  // ------------------------------------------------------------------------------------------ the figure

  begin({ x, z, a, r }) {
    const H = this.g.world.H, y = heightAt(H, x, z); r = clamp(r, 24, 80);
    this.o = { x, y, z, a, r }; this.on = SPACE.on = true; this.landed = 0; this.k = 0; this.wob = 0; this.foot = null; this.pour.fill(0); this.was.fill(0); U.uStar.value.w = 0;
    // The sheets that face the sun rise first and catch all of its light; the one before it comes last and shuts it out.
    const S0 = U.uSun.value, az = Math.atan2(S0.x, S0.z), off = (i) => Math.cos(a + (i + 0.5) * SIX - az) + i * 1e-3, l = [0, 1, 2, 3, 4, 5].sort((p, q) => off(p) - off(q)); this.turn = [0, 1, 2, 3, 4, 5].map((i) => l.indexOf(i));
    this.K = (N - 1) / Math.log(FAR / r); this.dl = 1 / this.K;
    const c = (this.c = [r, r * 0.88 + 34, r * 1.2 + 70, 155 + r, 500]);
    this.u = Float32Array.from({ length: N }, (_, i) => r * Math.exp(i * this.dl));
    this.w = c.map((q, j) => this.u.map((u) => curl((u - q) / WIDE[j])));
    U.uFold.value.set(x, z, y, 1); U.uFoldA.value.set(a, r, this.K, 0); U.uFoldB.value.set(c[1], c[2], c[3], c[4]); U.uFoldC.value.set(0, 0, 0, 1e5); U.uFoldS.value.set(x, y, z, 1); U.uFoldL.value.set(0, 0, 0.01, 1);
    // Closed up once, to see where the six points of the star have to be cut.
    this.rim.fill(N); for (const b of this.bend) b.fill(1); this.build(0);
    const S = [0.62, 0.42, 0.29, 0.42], at = (col, U0) => { for (let i = 1; i < N; i++) if (this.u[i] > c[3] && this.tab[(col * (N + 1) + i) * 4] * this.u[i] < U0) return i; return N - 1; };
    const R = [0, 1, 2, 3].map((q) => at(q, r * S[q])); for (let col = 0; col < COL; col++) this.rim[col] = Math.min(R[col % 4], Math.log(1500 / r) * this.K);
    this.build(0); this.top = this.tall; for (const b of this.bend) b.fill(0); this.build(0); this.send(0);
    // Nothing may be left out by where it stands in the flat valley.
    this.loose = []; this.g.engine.main.traverse((q) => { if (q.frustumCulled) { q.frustumCulled = false; this.loose.push(q); } });
  }

  // The table: for every column round the circle and every distance from the middle the shrinking, the height, and the slope.
  build(ripple) {
    const { tab, u, w, K, dl, rim, tilt, bend } = this, r = this.o.r; let tall = 0;
    for (let q = 0; q < COL; q++) { const k = q >> 2, m = q & 3; for (let j = 0; j < 5; j++) tilt[q][j] = (m ? bend[k][j] : (bend[k][j] + bend[(k + 5) % 6][j]) / 2) * TURN[j] * RAD; }
    for (let q = 0; q < COL; q++) {
      const A = tilt[q], out = BACK * RAD * (A[2] / (TURN[2] * RAD)), cut = rim[q], o = q * (N + 1) * 4; let lu = Math.log(r), y = 0, was = 0, ru = 0, ry = 0;
      for (let i = 0; i < N; i++) {
        let t = A[0] * w[0][i] + A[1] * w[1][i] + A[2] * w[2][i] + A[3] * w[3][i] + A[4] * w[4][i];
        if (ripple) t += ripple * w[0][i] * Math.sin(i * 0.11 - this.wob) * Math.max(0, 1 - i / 150);
        const b = i - cut; if (b > 0) t -= out * curl(b / 5);
        if (i) { const h = (t + was) / 2, e = Math.exp(lu); lu += Math.cos(h) * dl; y += Math.sin(h) * dl * (e + Math.exp(lu)) / 2; }
        if (b <= 2) { ru = Math.exp(lu); ry = y; }
        was = t; const s = o + i * 4; tab[s] = Math.exp(lu) / u[i]; tab[s + 1] = y; tab[s + 2] = Math.sin(t); tab[s + 3] = Math.cos(t);
      }
      const s = o + N * 4; tab[s] = ru; tab[s + 1] = ry; tall += ry / COL;
    }
    this.tall = tall; void K;
  }

  send(closed) {
    const A = U.uFoldA.value, L = U.uFoldL.value, o = this.o; A.w = closed; U.uFoldC.value.w = Math.max(this.tall, 0.5); this.tex.needsUpdate = true;
    // The hall leans away from the mage: so the star stands before him and not over the back of his neck.
    const d = o.r - 16, lean = clamp(this.top - d - 8, 40, 76) * curl(closed); L.x = -Math.sin(o.a) * lean; L.y = -Math.cos(o.a) * lean; L.z = 1 / this.top;
  }

  creases(k) { if (!this.on) return; this.run = k <= 0 ? 0 : 2 * Math.exp(clamp01(k) * 7.1); U.uFoldC.value.x = this.run; this.lines = clamp01(k * 8); }

  shut(k) {
    if (!this.on) return; k = clamp01(k); if (k < 1) k += 0.075 * Math.sin(TAU * k); this.k = k; let sum = 0; // it lingers where the mountains come over us
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const x = (k - this.turn[i] * 0.024 - j * 0.062) / (1 - 5 * 0.024 - 4 * 0.062), v = heave(x); this.bend[i][j] = v; if (j < 3) sum += v / 18; }
    for (let i = 0; i < 6; i++) { const v = this.bend[i][1]; this.pour[i] = Math.max(this.pour[i], clamp01((v - this.was[i]) * 60)); this.was[i] = v; }
    this.wob = k * 26; this.build(0.05 * Math.sin(Math.PI * clamp01(k)) * (k < 1 ? 1 : 0)); this.send(clamp01(sum)); this.rise = k > 0 && k < 1 ? k : 0;
  }

  // The closed world falls into the point p, and past the eye on its way. out: it is a ball now, and all else is night.
  away(k, p, out) {
    if (!this.on) return; if (out) { U.uFoldS.value.w = 1e-4; U.uFoldC.value.z = 0; this.none(true); this.rise = 0; return; } const S = U.uFoldS.value; if (p) S.set(p[0], p[1], p[2], 1); const x = clamp01(k), s = Math.exp(-8.2 * Math.pow(x, 1.7)) * (1 - smooth(0.9, 1, x)); S.w = Math.max(s, 1e-4);
    const c = this.g.engine.cam.position, d = Math.hypot(c.x - S.x, c.y - S.y, c.z - S.z), near = ((this.o.r + 38) * s) / d; // the walls are at the eye when this is about one
    U.uFoldC.value.z = near > 1 ? smooth(1.9, 1.05, near) : smooth(0.74, 0.98, near); this.none(x >= 1 || near < 1); this.rise = 0;
  }

  // It is there again, half shut, in the dark; a light runs out over it from under the mage's feet (post.js, uDawn), and in that light the sheets fall flat one after another.
  back(k) {
    if (!this.on) return; const x = clamp01(k), pl = this.g.pl, S = U.uFoldS.value; if (!this.foot) { this.foot = [pl.x, heightAt(this.g.world.H, pl.x, pl.z), pl.z]; for (const q of this.bend) q.fill(0.5); }
    S.set(...this.foot, 1); this.none(false); U.uFoldC.value.z = 0;
    let sum = 0;
    for (let i = 0; i < 6; i++) {
      const L = 0.23 + 0.08 * ORDER[i], q = x / L, v = q < 1 ? 0.55 * (1 - Math.pow(q, 3)) : 0.030 * Math.exp(-(x - L) * 26) * Math.abs(Math.sin((x - L) * 42));
      for (let j = 0; j < 5; j++) this.bend[i][j] = v * (j ? Math.min(1, 0.55 + 0.45 * (1 - q)) : 1); sum += clamp01(v) / 6;
      if (q >= 1 && !(this.landed & (1 << i))) { this.landed |= 1 << i; this.land(i); }
    }
    this.build(0); this.send(sum); this.lines = 0.75 * (1 - smooth(0.3, 0.75, x)); this.rise = 0;
    if (x >= 1) this.off();
  }

  // Where the sun that comes in through the star lies now: from there it lights the hall.
  patch(c) {
    const P = U.uFoldP.value, s = U.uSun.value, o = this.o, L = U.uFoldL.value, H = this.tall; P.w = 0; if (c < 0.3 || this.gone || s.y < 0.03) return;
    let t = 0, x = L.x, y = H, z = L.y; const T = this.tab, W = (N + 1) * 4;
    for (; t < 420; t += 3) {
      x = L.x - s.x * t; z = L.y - s.z * t; y = H - 1 - s.y * t; if (y <= 1) break;
      const q = curl(y * L.z), X = x - L.x * q, Z = z - L.y * q, k = Math.floor(((Math.atan2(X, Z) - o.a) / SIX + 12) % 6), g = o.a + (k + 0.5) * SIX, u = X * Math.sin(g) + Z * Math.cos(g), A = (k * 4 + 2) * W; let i = 0; while (i < N - 1 && T[A + i * 4 + 1] < y) i += 3;
      if (t > 6 && u > T[A + i * 4] * this.u[Math.min(i, N - 1)] - 1.5) break;
    }
    P.set(o.x + x, o.y + y + 1, o.z + z, 0.05 * smooth(0.3, 1, c) * smooth(0.03, 0.2, s.y)); const S = U.uFoldS.value; if (S.w < 1) { P.x = S.x + (P.x - S.x) * S.w; P.y = S.y + (P.y - S.y) * S.w; P.z = S.z + (P.z - S.z) * S.w; }
  }

  // One sheet has fallen: a low wave of powder runs out along it.
  land(i) { const o = this.o, m = o.a + (i + 0.5) * SIX; this.gust.go(i, o); this.onLand?.(i, m); }

  // The snowflake in the ground of the valley, from the middle outwards, and the last light of the creases sinks into it.
  star(k) {
    const o = this.o, S = U.uStar.value, Q = U.uStarK.value; if (!o) return; if (k <= 0) { S.w = 0; return; }
    if (!(S.w > 0) || this.cut !== o) { this.cut = o; S.set(o.x, o.z, o.a, clamp(o.r + 9, 52, 80)); Q.set(0, 0, 1, 0); this.old = 0; }
    Q.x = clamp01(k) ** 0.8 * (S.w * 1.12 + 6); Q.z = 0.9 * (1 - smooth(0.45, 1, k));
  }

  // For a world that is left and taken up again: where the great snowflake lies, and for how long already.
  get lies() { const S = U.uStar.value; return S.w > 0 && !this.on ? [S.x, S.y, S.z, S.w, this.old || 0].map((v) => +v.toFixed(2)) : null; }
  lay(l) { if (!Array.isArray(l) || l.length < 5 || !l.every(Number.isFinite)) return; U.uStar.value.set(l[0], l[1], l[2], l[3]); U.uStarK.value.set(l[3] * 1.12 + 6, 0, 0, 0); this.old = l[4]; }

  // ---------------------------------------------------------------------------------------- odds and ends

  none(gone) { if (gone === !!this.gone) return; this.gone = gone; for (const m of WORLD) m.visible = !gone; }

  off() {
    this.on = SPACE.on = false; this.foot = null; this.none(false); this.rise = 0; this.lines = 0;
    U.uFold.value.w = 0; U.uFoldA.value.w = 0; U.uFoldC.value.set(0, 0, 0, 1e5); U.uFoldS.value.w = 1;
    for (const q of this.loose || []) q.frustumCulled = true; this.loose = null;
  }

  // Where a point of the flat valley is seen now: the same sum as fold() in glsl.js.
  put(x, y, z) {
    const o = this.o, p = this.p, S = U.uFoldS.value; let X = x, Y = y, Z = z;
    const dx = x - o.x, dz = z - o.z, k = Math.floor((((Math.atan2(dx, dz) - o.a) / SIX + 12) % 6)), g = o.a + (k + 0.5) * SIX, mx = Math.sin(g), mz = Math.cos(g), u = dx * mx + dz * mz;
    if (u > o.r) {
      const w = clamp((dx * mz - dz * mx) / (u * T30), -1, 1), c = (k + 0.5 + 0.5 * w) * 4, a = Math.floor(c) % COL, b = (a + 1) % COL, f = c - Math.floor(c), i0 = Math.min(Math.log(u / o.r) * this.K, N - 1.01), i = i0 | 0, e = i0 - i, T = this.tab, W = (N + 1) * 4;
      const v = (n) => { const A = T[a * W + i * 4 + n], B = T[a * W + i * 4 + 4 + n], C = T[b * W + i * 4 + n], D = T[b * W + i * 4 + 4 + n], l = A + (B - A) * e; return l + (C + (D - C) * e - l) * f; };
      const s = v(0), sn = v(2), cs = v(3), n = Math.hypot(sn, cs) || 1, q = Math.max(y - o.y - 22, 0), cl = U.uFoldA.value.w, h = (y - o.y - (q * q * cl) / (46 + q * cl)) * s, R = Math.max(s * u - (h * sn) / n, 0.4), up = v(1) + (h * cs) / n, L = U.uFoldL.value, le = curl(up * L.z);
      X = o.x + mx * R + (dx - mx * u) * (R / u) + L.x * le; Z = o.z + mz * R + (dz - mz * u) * (R / u) + L.y * le; Y = o.y + up;
    }
    p[0] = S.x + (X - S.x) * S.w; p[1] = S.y + (Y - S.y) * S.w; p[2] = S.z + (Z - S.z) * S.w; return p;
  }
  at(p) { return this.on ? this.put(p[0], p[1], p[2]).slice() : p; }

  clear() { this.off(); U.uStar.value.w = 0; this.pour.fill(0); this.dust.show(false); this.gust.stop(); }

  update(dt) {
    this.gust.update(dt);
    // Two minutes, and new snow has filled it.
    if (U.uStar.value.w > 0) { this.old += dt; U.uStarK.value.y = smooth(105, 150, this.old); if (this.old > 150) U.uStar.value.w = 0; }
    let any = 0; for (let i = 0; i < 6; i++) { this.pour[i] *= Math.exp(-dt * 1.5); any = Math.max(any, this.pour[i]); } this.dust.show(this.on && any > 0.02 && !this.gone);
    if (!this.on) return;
    const C = U.uFoldC.value; const c = U.uFoldA.value.w; C.y = (this.lines || 0) * (1.5 - 1.2 * smooth(0.05, 0.85, c)); this.patch(c);
  }
}

// Loose snow runs off the sheets while they rise, and falls past us in thin glittering curtains: down is still down.
function trickle(scene, uH, pour) {
  const RINGS = 3, NV = 54, NY = 16, u = { uH, uPour: { value: pour } }, path = /* glsl */ `${HEAD}${LIGHT}${HEIGHT} uniform float uPour[6];
    // The place on the crease the snow comes off: sheet s, crease j, across w (-1..1)
    vec3 edge(float s,float j,float w,float off){ float g=uFoldA.x+(s+.5)*1.04719755, U=(j<.5?uFoldA.y+6.:j<1.5?uFoldB.x+7.:uFoldB.y+8.)+off; vec2 m=vec2(sin(g),cos(g)), p=uFold.xy+m*U+vec2(m.y,-m.x)*w*U*.57735; return fold(vec3(p.x,lowAt(p)+.1,p.y)); }
    float floorAt(vec2 p){ vec2 d=p-uFold.xy; return length(d)<uFoldA.y*1.1?lowAt(p):uFold.z; }`;
  const P = [], A = [], I = [];
  for (let s = 0; s < 6; s++) for (let j = 0; j < RINGS; j++) { const o = P.length / 3; for (let y = 0; y <= NY; y++) for (let v = 0; v <= NV; v++) { P.push((v / NV) * 2 - 1, y / NY, 0); A.push(s, j); if (y < NY && v < NV) { const a = o + y * (NV + 1) + v; I.push(a, a + 1, a + NV + 1, a + 1, a + NV + 2, a + NV + 1); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(A), 2)); g.setIndex(I);
  const veil = new THREE.Mesh(g, mat({ uniforms: u, side: THREE.DoubleSide, transparent: true,
    vs: /* glsl */ `${path} attribute vec2 aS; varying vec4 vU; varying vec3 vC; varying float vA;
      void main(){ float w=position.x, len=uFoldA.y*(aS.y<.5?.577:1.); vec3 p=edge(aS.x,aS.y,w,sin(w*17.+aS.x*3.)*1.3); float H=max(p.y-floorAt(p.xz),0.), dr=H*position.y; vec2 sway=vec2(nz(vec2(w*7.+aS.x*5.,dr*.05-uTime*.5)),nz(vec2(w*7.+9.,dr*.05-uTime*.5+aS.x)))*dr*.10; p.y-=dr; p.xz+=sway;
        vU=vec4(w*len+aS.x*31.+aS.y*17.,dr,H,w); vA=uPour[int(aS.x+.5)]*(aS.y<.5?.7:1.)*smoothstep(2.,9.,H); vC=(uSunCol*starAt(p,uSun)*1.3+(skyLight(vec3(0.,1.,0.))+uSunCol*.22)*mix(1.5,.65,uFoldA.w))*vec3(.94,.98,1.05); vec4 mv=viewMatrix*vec4(p,1.); vA*=smoothstep(1.5,7.,-mv.z); gl_Position=projectionMatrix*mv; }`.replace('viewMatrix*vec4(p,1.)', 'viewMatrix *vec4(p,1.)'),
    fs: /* glsl */ `${HEAD} varying vec4 vU; varying vec3 vC; varying float vA;
      void main(){ float t=vU.y/9.+.15*sqrt(vU.y+.01), q=t-uTime, veil=nz(vec2(vU.x*.31,q*.22))*.5+.5, th=nz(vec2(vU.x*2.7+nz(vec2(vU.x*.8,q*.5))*.9,q*.45))*.55+nz(vec2(vU.x*7.3+3.,q*1.1))*.45, fine=nz(vec2(vU.x*19.,q*3.4)); float a=(smoothstep(-.10,.85,th)*.75+.16)*smoothstep(.18,.80,veil)*(.62+.38*fine); a*=smoothstep(0.,.8,vU.y+.3)*mix(1.,.16,vU.y/max(vU.z,1.))*smoothstep(1.,.86,abs(vU.w)); vec2 c=vec2(vU.x*9.,q*26.); float sp=step(.955,h21(floor(c)))*smoothstep(.5,.1,length(fract(c)-.5));
        a=min(a*.85,.62)*vA; gl_FragColor=vec4(vC*(1.+sp*5.),a); }` }));
  // and the grains that fall ahead of it, each a spark
  const N1 = 5200, R = new Float32Array(N1 * 4); let q = 77; for (let i = 0; i < R.length; i++) { q = (Math.imul(q, 1664525) + 1013904223) | 0; R[i] = (q >>> 0) / 4294967296; }
  const b = new THREE.PlaneGeometry(2, 2), f = new THREE.InstancedBufferGeometry(); f.index = b.index; f.setAttribute('position', b.attributes.position); f.setAttribute('aR', new THREE.InstancedBufferAttribute(R, 4)); f.instanceCount = N1;
  const grain = new THREE.Mesh(f, mat({ uniforms: u, transparent: true, extra: { blending: THREE.AdditiveBlending },
    vs: /* glsl */ `${path} attribute vec4 aR; varying vec2 vU; varying vec3 vC;
      void main(){ float s=floor(aR.x*6.), j=floor(fract(aR.x*37.)*3.), T=2.6, n=uTime/T+aR.y, k=fract(n), id=floor(n), w=fract(aR.z+id*.618)*2.-1., pr=uPour[int(s)]; if(pr<.03){ gl_Position=vec4(2.,2.,2.,1.); return; }
        vec3 p=edge(s,j,w,(fract(aR.w*7.)-.5)*3.); float t=k*T, dr=1.5*t+4.2*t*t*(1.-.10*t), H=p.y-floorAt(p.xz); p.y-=dr; p.xz+=(vec2(fract(aR.w*13.),fract(aR.w*29.))-.5)*dr*.16; if(dr>H||H<3.){ gl_Position=vec4(2.,2.,2.,1.); return; }
        vec4 mv=viewMatrix *vec4(p,1.); float z=-mv.z, r=max(.018+.03*aR.w,z*.00085), fl=.35+.65*pow(.5+.5*sin(uTime*(9.+14.*aR.w)+aR.y*60.),4.); mv.xy+=position.xy*r; vU=position.xy; vC=(uSunCol*starAt(p,uSun)*1.6+skyLight(vec3(0.,1.,0.))*mix(1.1,.6,uFoldA.w))*fl*pr*1.6*smoothstep(.0,.08,k)*smoothstep(1.,4.,z); gl_Position=projectionMatrix*mv; }`,
    fs: `${HEAD} varying vec2 vU; varying vec3 vC; void main(){ float r=length(vU); if(r>1.) discard; gl_FragColor=vec4(vC*(1.-r)*(1.-r),1.); }` }));
  for (const m of [veil, grain]) { m.frustumCulled = false; m.renderOrder = 6; m.visible = false; scene.add(m); }
  return { show(on) { veil.visible = grain.visible = on; } };
}

// What a sheet drives before it when it slaps down: a straight front of powder, one side of a hexagon that grows until it is lost
// among the trees. All six are one drawing.
function gusts(scene, uH) {
  const NW = 96, NP = 20, LIFE = 2.3, P = [], A = [], I = [], age = new Float32Array(6).fill(9), at = new THREE.Vector4(), u = { uH, uGust: { value: age }, uAt: { value: at } };
  for (let s = 0; s < 6; s++) { const o = P.length / 3; for (let y = 0; y <= NP; y++) for (let v = 0; v <= NW; v++) { P.push((v / NW) * 2 - 1, y / NP, 0); A.push(s); if (y < NP && v < NW) { const a = o + y * (NW + 1) + v; I.push(a, a + 1, a + NW + 1, a + 1, a + NW + 2, a + NW + 1); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(A), 1)); g.setIndex(I);
  const m = new THREE.Mesh(g, mat({ uniforms: u, side: THREE.DoubleSide, transparent: true,
    vs: /* glsl */ `${HEAD}${LIGHT}${HEIGHT} uniform float uGust[6]; uniform vec4 uAt; attribute float aS; varying vec4 vU; varying vec3 vN, vT, vS, vA;
      void main(){ float t=uGust[int(aS+.5)]; if(t>${LIFE.toFixed(1)}){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float k=t/${LIFE.toFixed(1)}, run=78.*(1.-pow(1.-k,2.)), g=uAt.z+(aS+.5)*1.04719755, w=position.x, v=position.y, b=3.14159*pow(v,.58); vec2 m=vec2(sin(g),cos(g)), n=vec2(m.y,-m.x);
        float U0=uAt.w*.8+run, c=w*U0*.57735, wide=6.+run*.17, lob=nz(vec2(c*.085+aS*7.,run*.03))*.6+nz(vec2(c*.27+aS*3.,run*.07))*.4;
        float h=(.8+5.6*smoothstep(0.,.13,k)*(1.-k*.62))*sin(b)*(1.+.6*lob+.25*nz(vec2(c*.8,v*4.-t*4.))), U=U0-(v-.10)*wide*(1.+.4*lob)+lob*wide*.5;
        vec2 p=uAt.xy+m*U+n*w*U*.57735; vec3 P=vec3(p.x,lowAt(p)+h,p.y); vN=normalize(vec3(m.x,0.,m.y)*cos(b)*1.2+vec3(0.,.55,0.)); vT=vec3(n.x,0.,n.y);
        vU=vec4(c,v,run,smoothstep(0.,.05,k)*pow(1.-k,1.1)); vS=uSunCol*sunQuick(P+vec3(0.,1.,0.)); vA=skyLight(vec3(0.,.6,0.)); vec4 mv=viewMatrix *vec4(P,1.); vU.w*=smoothstep(2.,10.,-mv.z); gl_Position=projectionMatrix*mv; }`,
    fs: /* glsl */ `${HEAD} varying vec4 vU; varying vec3 vN, vT, vS, vA;
      float puff(vec2 q){ return (nz(vec2(q.x*.23,q.y*3.1+vU.z*.09))*.52+nz(vec2(q.x*.71+4.,q.y*7.+vU.z*.21))*.31+nz(vec2(q.x*2.1,q.y*16.+vU.z*.5))*.17)*.5+.5; }
      void main(){ vec2 q=vec2(vU.x,vU.y); float d=puff(q), gx=puff(q+vec2(.8,0.))-d, gy=puff(q+vec2(0.,.05))-d; vec3 N=normalize(vN-vT*gx*3.2+vec3(0.,1.,0.)*(d-.5)*1.3+vN*gy*2.);
        float v=vU.y, a=smoothstep(.10+.55*v*v,.46+.62*v*v,d+.22)*smoothstep(0.,.07,v)*smoothstep(1.,.66,v)*.95*vU.w; if(a<.004) discard;
        float L=smoothstep(-.35,.95,dot(N,uSun)), sp=step(.985,nz(floor(vec2(vU.x*7.,v*70.+vU.z*2.))*7.3)*.5+.5); vec3 c=(vA*mix(vec3(.50,.66,.98),vec3(1.),sat(N.y*.5+.5))*(.62+.5*d)+vS*L*1.15)*vec3(.94,.97,1.02); gl_FragColor=vec4(c*(1.+sp*2.5),a); }` }));
  m.frustumCulled = false; m.renderOrder = 5; m.visible = false; scene.add(m);
  return {
    go(i, o) { at.set(o.x, o.z, o.a, o.r); age[i] = 0; m.visible = true; },
    stop() { age.fill(9); m.visible = false; },
    update(dt) { if (!m.visible) return; let any = false; for (let i = 0; i < 6; i++) { age[i] += dt; any ||= age[i] < LIFE; } m.visible = any; },
  };
}
