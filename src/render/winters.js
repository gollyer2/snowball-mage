// Five winters in three seconds: sun, moon and stars, thaw, green, gold and new snow, and what all of that does to iron.
// Whoever has the baton says where in time we are (run, still, dark, end); once in every picture update() puts sun, sky and
// season there. The light that was there before is kept, and goes back in exactly as it was: also if the story has changed it
// in the meantime.
//   ball: where the only light hangs while the world is folded up, [x, y, z]; without it: before the mage's hand
//   ice(dt, off): the boss calls it once his bones stand, for the icicles that grow on him by winters
import * as THREE from 'three';
import { clamp, clamp01, lerp, smooth } from '../core/util.js';
import { MAT } from '../world/build.js';
import { HEAD, LIGHT, mat, U } from './glsl.js';
import { setMood } from './sky.js';

const EDGE = [0, 0.277, 0.508, 0.692, 0.838, 1];   // where in k a new day breaks
const NOON = 0.28, DUSK = 0.56, YEARS = 5.76;       // parts of a day; and the year goes on until the snow has come up to the star
// The half light in the closed hall, as the eye gets it: by day, by night; and what golden or green walls make of it.
const HALF = [0.42, 0.74, 1.30], DEEP = [0.40, 0.76, 1.72], GOLD = [1.05, 1.02, 0.92], GREEN = [0.92, 1.04, 0.92];
const lum = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722, WHITE = 1;
// How much light the ground gives back at a time of its year: snow, grass, gold, snow.
const gives = (y) => { if (y <= 0 || y >= 5) return WHITE; const f = y % 1; return lerp(lerp(lerp(WHITE, 0.48, smooth(0.06, 0.16, f)), 0.69, smooth(0.46, 0.6, f)), WHITE, smooth(0.8, 0.87, f)); };
// What the light is like in the course of a day.
const DAY = [[0, 'dawn'], [0.06, 'dawn'], [0.15, 'day'], [0.38, 'day'], [0.475, 'late'], [0.56, 'dusk'], [0.66, 'blue'], [0.88, 'blue'], [0.96, 'dawn'], [1, 'dawn']];
const COLORS = ['uSunCol', 'uZen', 'uBounce', 'uGlow', 'uFogCol', 'uFogSun', 'uSkyA', 'uSkyB', 'uSkyC', 'uSkyW', 'uCloudLit', 'uCloudDark'];
const N = COLORS.length * 3 + 8; // colours, sun, density of the haze, mood
const read = (o) => { let i = 0; for (const k of COLORS) { const c = U[k].value; o[i++] = c.r; o[i++] = c.g; o[i++] = c.b; } const s = U.uSun.value, m = U.uMood.value; o[i++] = s.x; o[i++] = s.y; o[i++] = s.z; o[i++] = U.uFog.value.x; o[i++] = m.x; o[i++] = m.y; o[i++] = m.z; o[i++] = m.w; return o; };
const write = (o) => { let i = 0; for (const k of COLORS) { U[k].value.setRGB(o[i], o[i + 1], o[i + 2]); i += 3; } U.uSun.value.set(o[i], o[i + 1], o[i + 2]); U.uFog.value.x = o[i + 3]; U.uMood.value.set(o[i + 4], o[i + 5], o[i + 6], o[i + 7]); };
const SUNAT = COLORS.length * 3, SUNLIT = 0.66, MOONLIT = 0.42;

export class Winters {
  constructor(g) {
    this.g = g; this.on = false; this.age = 0; this.ball = null;
    this.base = new Float64Array(N); this.mine = new Float64Array(N); this.from = new Float64Array(N); this.to = new Float64Array(N); this.now = new Float64Array(N);
    this.lit = []; this.side = new THREE.Vector3(1, 0, 0); this.tilt = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.near = 20; this.sees = null; this.dt = 0; this.noonly = 1; this.air = air(g.engine.over);
  }

  begin(o) {
    if (this.on) this.clear(); this.sees = null; this.noonly = 1;
    this.o = o; this.on = true; this.mode = this.want = ''; this.k = 0; this.age = 0; this.late = 0; this.ball = null; read(this.base); this.mine.set(this.base);
    // The sun comes up on the right hand of the one who looks at the middle, and goes down on his left.
    const a = o.a ?? 0; this.side.set(Math.cos(a), 0, -Math.sin(a)); this.tilt.set(Math.sin(a), 0, Math.cos(a));
    this.near = clamp(Math.hypot(this.g.pl.x - o.x, this.g.pl.z - o.z), 0, 46); this.air.at(o.x + this.tilt.x * this.near * 0.6, this.g.fold?.o?.y ?? 0, o.z + this.tilt.z * this.near * 0.6);
    U.uFoldG?.value.setRGB(0.235, 0.25, 0.29); U.uAxis.value.set(this.tilt.x, 0.1, this.tilt.z).normalize(); U.uYear.value.set(0, 0, o.x, o.z); U.uNight.value.set(0, 0, 0, 0);
    this.windows();
  }
  run(k) { this.go('run', k); }
  still(k) { this.go('still', k); }
  dark(k) { this.go('dark', k); }
  end(k) { this.go('end', k); }
  go(m, k) { if (this.on && this.mode !== 'back') { this.want = m; this.k = clamp01(k); } } // whoever speaks last in a picture is heard
  turn(m) { if (m === this.mode) return; this.mode = m; this.from.set(this.mine); this.night0 = U.uNight.value.clone(); this.age0 = this.age; this.year0 = U.uYear.value.y; }

  clear() { if (this.on) { write(this.base); this.out(); } this.on = false; this.age = this.late = 0; U.uAge.value = 0; if (this.beard) this.g.icicles.bare(this.beard); }
  out() { this.air.show(false); U.uYear.value.x = 0; U.uNight.value.set(0, 0, 0, 0); this.blinds(); this.ball = null; }

  // Every window that is still in its wall gets a lamp of its own for the nights, whether the hearth in the house burns or not.
  windows() {
    const b = this.g.blocks, w = this.g.world; if (!b) return; this.lit.length = 0;
    for (let i = 0; i < w.nBlocks; i++) if (w.mat[i] === MAT.glass && b.state[i] === 0) { b.fix[i * 16 + 12] = -1 - Math.max(0, b.fix[i * 16 + 12]); this.lit.push(i); }
    b.fixDirty = true;
    // And one light each before the houses, for the snow around them.
    this.homes = w.structs.filter((s, j) => this.lit.some((i) => w.struct[i] === j)).map((s) => [s.x, 0, s.z]);
  }
  blinds() { const b = this.g.blocks; if (!b) return; for (const i of this.lit) { const o = i * 16 + 12; if (b.fix[o] < -0.5) b.fix[o] = -1 - b.fix[o]; } this.lit.length = 0; b.fixDirty = true; }

  // Which day it is and how far on, 0…5. The fifth one runs up to noon and stops there.
  // The first begins at noon, for so the light stands when the star has closed.
  day(k) { let i = 0; while (i < 4 && k >= EDGE[i + 1]) i++; const f = (k - EDGE[i]) / (EDGE[i + 1] - EDGE[i]); return i < 4 ? i + (i ? f : NOON + (1 - NOON) * f) : 4 + NOON * (1 - (1 - f) ** 2.6); }
  // By night the walls stand green, in the morning golden. The last snow (still) runs up to the star when the sun has come to rest.
  year(k) { let i = 0; while (i < 4 && k >= EDGE[i + 1]) i++; const f = (k - EDGE[i]) / (EDGE[i + 1] - EDGE[i]); return i < 4 ? i + f + 0.01 : 4.01 + 1.12 * f; }

  // Inside the folded valley it is half dark, ice blue: whatever light there is has come in through the star. night: 0 by day, 1 by
  // night. All numbers are what reaches the eye, so that neither day nor night nor their exposure makes the picture jump.
  shut() { return (U.uFold?.value.w || 0) * (U.uFoldA?.value.w || 0); }
  hall(o, night, sun, up = 1) {
    const c = smooth(0.04, 0.72, this.shut()); if (c <= 0) return; const e = o[SUNAT + 4], y = U.uYear.value; for (const i of [0, 9]) o[i + 1] = lerp(o[i + 1], Math.max(o[i + 1], o[i] * 0.76), c); // red light and blue shade would make lilac: so the low sun is gold
    const l = lum(o[0], o[1], o[2]), f = y.x > 0 ? (y.y + 0.66) % 1 : 0, g = smooth(0.42, 0.58, f) * (1 - smooth(0.80, 0.92, f)), n = smooth(0.10, 0.22, f) * (1 - smooth(0.42, 0.58, f));
    for (const i of [3, 6]) for (let j = 0; j < 3; j++) o[i + j] = lerp(o[i + j], (lerp(HALF[j], DEEP[j], night) * (i === 3 ? 1 : 0.62) * (1 + (GOLD[j] - 1) * g + (GREEN[j] - 1) * n)) / e, c);
    for (let j = 0; j < 3; j++) { o[j] *= lerp(1, (sun * up) / Math.max(l * e, 1e-4), c); o[9 + j] *= 1 + 0.4 * c; }
    // The eye follows what the seasons do to the brightness of the whole picture, but it takes its time: no front may flash.
    const Y = y.x > 0 ? y.y : 0, P = Math.log((0.08 * gives(Y - 0.11) + 0.79 * gives(Y - 0.25) + 0.13 * gives(Y - 0.38)) * lerp(1, 1.07, night) + 0.49 * this.noonly), P0 = Math.log(1.49); // measured, from where the player stands
    this.sees = this.sees === null ? P : this.sees + (P * 0.5 + P0 * 0.5 - this.sees) * (1 - Math.exp(-this.dt / 0.20)); const k = Math.exp(clamp(this.sees - P, -0.9, 0.9) * c); for (let j = 0; j < 12; j++) o[j] *= k;
  }

  // Up on one side, down on the other, and in the middle of its way, a little longer than anywhere else, right in the star: then
  // both of them stand in the light that falls through it. (In the open valley: right over our heads.)
  arc(o, t) {
    const c = Math.cos(t), s = Math.max(Math.sin(t), 0.05), q = 0.085 * s, F = this.g.fold, h = F?.on ? smooth(0.12, 0.9, this.shut()) : 0; let x = this.side.x * c + this.tilt.x * q, y = s, z = this.side.z * c + this.tilt.z * q;
    if (h > 0) { const n = this.noon(); x = lerp(x, this.side.x * c + n.x * s, h); y = lerp(y, n.y * s, h); z = lerp(z, this.side.z * c + n.z * s, h); }
    const l = Math.hypot(x, y, z); o[SUNAT] = x / l; o[SUNAT + 1] = y / l; o[SUNAT + 2] = z / l;
  }
  // From a place between the two of them up to the star.
  noon() { const F = this.g.fold, d = F.o.r - 16, lean = clamp(F.top - d - 8, 40, 76) + this.near * 0.40; return this.up.set(-this.tilt.x * lean, F.top, -this.tilt.z * lean).normalize(); }
  mood(o, a, b, t) { read(this.now); setMood(a, b, t); read(o); write(this.now); }

  update(dt, L) {
    this.dt = dt;
    if (!this.on) { if (this.age > 0) this.thaw(dt); U.uAge.value = this.age; return; }
    // Whoever has changed the light since the last picture has changed what will be there afterwards.
    read(this.now); for (let i = 0; i < N; i++) if (this.now[i] !== this.mine[i]) { this.base.set(this.now); break; }
    this.turn(this.want); const { mode, k, to, from, base, mine } = this, Y = U.uYear.value, Q = U.uNight.value; this.air.show(this.shut() > 0.5 && mode !== 'dark' && mode !== 'end' && mode !== 'back');
    if (!mode) { // nothing has begun yet: only the sheets rise, and the sun comes to where the star will be
      this.mood(to, 'day', 'day', 0); this.hall(to, 0, SUNLIT); this.arc(to, Math.PI / 2); const w = smooth(0.05, 0.8, this.shut()); for (let j = 0; j < N; j++) to[j] = lerp(base[j], to[j], w);
      const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]) || 1; for (let j = 0; j < 3; j++) to[SUNAT + j] /= l;
      const low = lerp(1, SUNLIT, smooth(0, 0.3, this.shut())) / Math.max((to[0] * 0.2126 + to[1] * 0.7152 + to[2] * 0.0722) * to[SUNAT + 4] * to[SUNAT + 1], 1e-3); if (low < 1 && this.shut() > 0) for (let j = 0; j < 3; j++) to[j] *= low; // the higher it climbs, the weaker it gets: the snow must not burn out
      write(to); read(mine); return;
    }
    // The morning stays until all is told; then, slowly, the light comes back that was there before.
    if (mode === 'back') {
      const w = smooth(3.8, 9.5, this.late += dt); this.thaw(dt); U.uAge.value = this.age; if (w >= 1) { write(base); this.on = false; return; }
      for (let j = 0; j < N; j++) to[j] = lerp(from[j], base[j], w); const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]) || 1; for (let j = 0; j < 3; j++) to[SUNAT + j] /= l; write(to); read(mine); return;
    }
    if (mode === 'run') {
      const D = this.day(k), p = D - Math.floor(D); let i = 0; while (i < DAY.length - 2 && p >= DAY[i + 1][0]) i++;
      this.mood(to, DAY[i][1], DAY[i + 1][1], smooth(DAY[i][0], DAY[i + 1][0], p));
      const sun = p < DUSK, v = 2 * (sun ? p / DUSK : (p - DUSK) / (1 - DUSK)) - 1, t = (Math.PI / 2) * (1 + 0.36 * v + 0.64 * v * v * v), h = Math.sin(t), up = smooth(0.0, sun ? 0.34 : 0.6, h), air = 1 + 0.55 * (1 - up); this.arc(to, t);
      // Where the one goes down and the other comes up neither of them gives any light.
      for (let j = 0; j < 3; j++) { to[j] *= up; to[3 + j] *= air; to[6 + j] *= air; to[9 + j] *= up; to[15 + j] = lerp(to[12 + j], to[15 + j], up); to[27 + j] *= 0.25 + 0.75 * up; }
      to[SUNAT + 5] = sun ? 0 : smooth(0.02, 0.3, h);
      const dusk = smooth(0.46, 0.60, p) * (1 - smooth(0.90, 1, p)), w = smooth(0, 0.07, k);
      Y.y = this.year(k); this.noonly = sun ? Math.exp(-v * v * 8) : 0; this.hall(to, smooth(0.46, 0.66, p) * (1 - smooth(0.88, 1, p)), sun ? SUNLIT : MOONLIT, up); Q.x = dusk; Q.y = 0.22; Q.z = D * Math.PI * 2 * 0.62; Q.w = 0; Y.x = Math.max(0.01, smooth(0, 0.06, k));
      if (w < 1) { for (let j = 0; j < N; j++) to[j] = lerp(from[j], to[j], w); const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]) || 1; for (let j = 0; j < 3; j++) to[SUNAT + j] /= l; }
      this.age = Math.max(this.age, smooth(0, 1, k * 0.35 + 0.65 * (Math.floor(Math.min(D, 4.0)) + smooth(0.45, 0.95, p)) / 4.6));
    } else {
      this.mood(to, mode === 'still' ? 'noon' : mode === 'dark' ? 'void' : 'morning', mode === 'still' ? 'noon' : mode === 'dark' ? 'void' : 'morning', 0);
      let t = smooth(0, 1, k); this.arc(to, Math.PI / 2);
      if (mode === 'still') { this.noonly = 1; Y.x = 1; Y.y = lerp(this.year0, YEARS, 1 - (1 - k) ** 1.6); this.hall(to, 0, SUNLIT); this.age = Math.max(this.age0, k); Q.x = lerp(this.night0.x, 0, t); }
      if (mode === 'dark') { t = smooth(0, 0.16, k); Y.x = 0; this.age = 1; Q.x = 0; Q.w = t; Q.y = 0.0; Q.z = 1.3; for (let j = 0; j < 3; j++) { to[SUNAT + j] = from[SUNAT + j]; to[15 + j] = from[15 + j] = 0; } this.lamp(L, t); } // and no shaft of light: there is no air, and nothing for it to end on
      if (mode === 'end') { // out of the night into a clear cold morning, and there it stays as long as he is looked at from above
        Y.x = 0; Q.w = lerp(this.night0.w, 0, smooth(0, 0.35, k)); t = smooth(0, 0.3, k);
        // The sun stands low and to one side of the arm on which he stands, on the side where it was before: so it draws every edge that is cut into the snow.
        const sun = this.low(this.o);
        for (let j = 0; j < 3; j++) to[SUNAT + j] = sun[j]; if (this.night0.w > 0.5) for (let j = 0; j < 3; j++) from[SUNAT + j] = sun[j]; else for (let j = 0; j < 3; j++) to[SUNAT + j] = lerp(from[SUNAT + j], sun[j], smooth(0, 1, k));
        if (k < 0.3 && this.night0.w > 0.5) this.lamp(L, 1 - k / 0.3);
      }
      if (t < 1) for (let j = 0; j < N; j++) if (mode !== 'end' || j < SUNAT || j > SUNAT + 2) to[j] = lerp(from[j], to[j], t);
      const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]); for (let j = 0; j < 3; j++) to[SUNAT + j] /= l;
    }
    if (mode === 'end' && k >= 1) { this.out(); this.mode = this.want = 'back'; this.late = 0; this.wait = 3; from.set(to); }
    write(to); read(mine); this.homesLit(L, Q.x); U.uAge.value = this.age;
  }

  // Where the low sun of that morning has to stand so that no mountain keeps it from the snowflake.
  low(o) {
    if (this.lowFor === o) return this.lowSun; this.lowFor = o; const H = this.g.world.H, at = (x, z) => H[Math.min(384, Math.max(0, Math.round(z) + 192)) * 385 + Math.min(384, Math.max(0, Math.round(x) + 192))], a = o.a ?? 0, L = Math.min(80, Math.max(52, (o.r || 42) + 9)); let top = -1e9;
    for (const h of [0.42, 0.5, 0.6]) for (const s of [1.15, -1.15, 0.8, -0.8, 1.5, -1.5, 1.9, -1.9]) {
      const z = a + Math.PI + s, d = [Math.sin(z) * Math.cos(h), Math.sin(h), Math.cos(z) * Math.cos(h)]; let lit = 0;
      for (let i = 0; i < 6; i++) for (const f of [0.2, 0.5, 0.75, 0.97]) { const b = a + (i * Math.PI) / 3, x = o.x + Math.sin(b) * L * f, y = o.z + Math.cos(b) * L * f, g = at(x, y) + 1; let ok = 1; for (let t = 6; t < 230; t += 6) if (at(x + d[0] * t, y + d[2] * t) > g + d[1] * t) { ok = 0; break; } lit += ok; }
      const k = lit - (h - 0.42) * 14 - Math.abs(Math.abs(s) - 1.15) * 2; if (k > top) { top = k; this.lowSun = d; }
    }
    return this.lowSun;
  }
  // The small world in front of his hand is the only light there is.
  lamp(L, k) { if (this.g.worldfold?.on) return; const p = this.g.pl, y = this.g.camera.yaw, b = this.ball || [p.x - Math.sin(y) * 0.9, p.y + 1.45, p.z - Math.cos(y) * 0.9]; L.push([b[0], b[1], b[2], 9, 1.5 * k, 1.75 * k, 2.3 * k]); }
  homesLit(L, n) {
    if (n < 0.05) return; // Those on the far side come first: folded up they hang over him like stars.
    const p = this.g.pl, o = this.o, c = (U.uFold?.value.w || 0) * (U.uFoldA?.value.w || 0), x = lerp(p.x, o.x * 2 - p.x, c), z = lerp(p.z, o.z * 2 - p.z, c); this.homes.sort((a, b) => Math.hypot(a[0] - x, a[2] - z) - Math.hypot(b[0] - x, b[2] - z));
    for (let i = 0; i < 7 && i < this.homes.length && L.length < 12; i++) { const h = this.homes[i], q = smooth(0.1 + 0.15 * (i % 3), 0.6 + 0.15 * (i % 3), n); if (q > 0) L.push([h[0], this.g.engine ? this.ground(h) + 2.6 + 5 * c : 3, h[2], 20 + 6 * c, (9 + 70 * c) * q, (4.3 + 30 * c) * q, (1.3 + 7 * c) * q]); }
  }
  ground(h) { const H = this.g.world.H, i = Math.round(h[0]) + 192, j = Math.round(h[2]) + 192; return H[j * 385 + i] || 0; }

  // -------------------------------------------------------------------------------- what is left of it on him

  // It takes ten seconds until the last trace of it is gone.
  thaw(dt) { if ((this.wait -= dt) > 0) return; this.age = Math.max(0, this.age - dt / 9); }
  ice(dt, off) {
    const g = this.g, I = g.icicles; if (!g.boss) return; if (!this.beard) { if (this.age <= 0) return; this.beard = I.hang('dead', g.boss.a, { T: 0.6, thick: 1.0, long: 2.1 }); this.beard.kit = this.beard.kit.filter((c) => c.s < 0.52).map((c) => ({ ...c, from: 0.34 + c.s * 0.8, L: c.L * (0.55 + 0.9 * ((c.s * 7.3) % 1)) })); }
    if (this.age <= 0 && !this.beard.any) return;
    if (this.late && this.age < 0.75 && this.beard.any && dt > 0) I.drop(this.beard, { share: dt * 0.9, wait: 0.3 });
    I.show(this.beard, !this.late ? this.age : Math.max(0.3, this.age), dt, off);
  }
}

// What is in the air of the hall: snow crystals that glint only where the column of light is, and, as long as the floor lies in
// autumn, some leaves. All of it stands where it is and only sinks: when the light swings through, it is the light that moves.
function air(scene) {
  let q = 41; const rnd = () => { q = (Math.imul(q, 1664525) + 1013904223) | 0; return (q >>> 0) / 4294967296; }, u = { uMid: { value: new THREE.Vector3() } };
  const many = (n) => { const b = new THREE.PlaneGeometry(2, 2), f = new THREE.InstancedBufferGeometry(); f.index = b.index; f.setAttribute('position', b.attributes.position); f.setAttribute('aR', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, rnd), 4)); f.instanceCount = n; return f; };
  const glint = new THREE.Mesh(many(1500), mat({ uniforms: u, transparent: true, extra: { blending: THREE.AdditiveBlending },
    vs: /* glsl */ `${HEAD} attribute vec4 aR; uniform vec3 uMid; varying vec2 vU; varying vec3 vC;
      void main(){ float t=uTime*(.35+.5*aR.w); vec3 p=vec3((aR.x-.5)*62.+sin(t+aR.y*40.)*.5,fract(aR.y-uTime*.017*(.6+.8*aR.w))*44.-1.,(aR.z-.5)*62.+cos(t*.8+aR.w*30.)*.5)+uMid; float li=starAt(p,uSun)*uFold.w*smoothstep(.6,.95,uFoldA.w); vec4 mv=viewMatrix *vec4(p,1.); float z=-mv.z; if(li<.01||z<1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float s=pow(.5+.5*sin(uTime*(3.+7.*aR.w)+aR.x*90.),14.), r=max(.020+.026*aR.z,z*.0013)*(1.+1.6*s); mv.xy+=position.xy*r; vU=position.xy; vC=uSunCol*li*(.45+5.*s)*smoothstep(1.5,6.,z); gl_Position=projectionMatrix*mv; }`,
    fs: `${HEAD} varying vec2 vU; varying vec3 vC; void main(){ float r=length(vU); if(r>1.) discard; float a=atan(vU.y,vU.x), k=(1.-r)*(1.-r); gl_FragColor=vec4(vC*(k*k*1.4+k*.55*pow(abs(cos(a*3.)),18.)),1.); }` }));
  const leaf = new THREE.Mesh(many(190), mat({ uniforms: u, side: THREE.DoubleSide,
    vs: /* glsl */ `${HEAD}${LIGHT} attribute vec4 aR; uniform vec3 uMid; varying vec2 vU; varying vec3 vC;
      void main(){ float t=uTime*(.8+.5*aR.w)+aR.x*50.; vec3 p=vec3((aR.x-.5)*58.+sin(t*1.3)*1.6,fract(aR.y-uTime*.085*(.7+.6*aR.w))*20.,(aR.z-.5)*58.+cos(t)*1.6)+uMid; float g=smoothstep(.15,.6,season(p.xz,.03).z)*step(.001,uYear.x)*smoothstep(0.,1.2,p.y-uMid.y); if(g<.02){ gl_Position=vec4(2.,2.,2.,1.); return; }
        vec3 a=normalize(vec3(cos(t*2.1),sin(t*1.7)*.8,sin(t*2.1))), b=normalize(cross(a,vec3(sin(t),.6,cos(t*.7)))); p+=(a*position.x*.55+b*position.y)*(.15+.13*aR.w)*g; vU=position.xy; vC=mix(vec3(.80,.20,.025),vec3(1.05,.56,.07),aR.y)*(skyLight(vec3(0.,1.,0.))*1.6+uSunCol*starAt(p,uSun)*.8); gl_Position=projectionMatrix*viewMatrix *vec4(p,1.); }`,
    fs: `${HEAD} varying vec2 vU; varying vec3 vC; void main(){ float y=vU.y; if(abs(vU.x)>(1.-y*y)*(.72-.28*y)) discard; gl_FragColor=vec4(vC*(1.-.35*smoothstep(.10,.0,abs(vU.x))),1.); }` }));
  for (const m of [glint, leaf]) { m.frustumCulled = false; m.renderOrder = 6; m.visible = false; scene.add(m); }
  return { at(x, y, z) { u.uMid.value.set(x, y, z); }, show(on) { glint.visible = leaf.visible = on; } };
}
