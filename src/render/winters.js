// Five winters in three seconds: sun, moon and stars, thaw, green, gold and new snow, and what all of that does to iron.
// Whoever has the baton says where in time we are (run, still, dark, end); once in every picture update() puts sun, sky and
// season there. The light that was there before is kept, and goes back in exactly as it was: also if the story has changed it
// in the meantime.
//   ball: where the only light hangs while the world is folded up, [x, y, z]; without it: before the mage's hand
//   ice(dt, off): the boss calls it once his bones stand, for the icicles that grow on him by winters
import * as THREE from 'three';
import { clamp01, lerp, smooth } from '../core/util.js';
import { MAT } from '../world/build.js';
import { U } from './glsl.js';
import { setMood } from './sky.js';

const EDGE = [0, 0.277, 0.508, 0.692, 0.838, 1];   // where in k a new day breaks
const NOON = 0.28, DUSK = 0.56, YEARS = 5.65;       // parts of a day; and the year goes on until the snow has come to the last peak
// What the light is like in the course of a day.
const DAY = [[0, 'dawn'], [0.06, 'dawn'], [0.15, 'day'], [0.38, 'day'], [0.475, 'late'], [0.56, 'dusk'], [0.66, 'blue'], [0.88, 'blue'], [0.96, 'dawn'], [1, 'dawn']];
const COLORS = ['uSunCol', 'uZen', 'uBounce', 'uGlow', 'uFogCol', 'uFogSun', 'uSkyA', 'uSkyB', 'uSkyC', 'uSkyW', 'uCloudLit', 'uCloudDark'];
const N = COLORS.length * 3 + 8; // colours, sun, density of the haze, mood
const read = (o) => { let i = 0; for (const k of COLORS) { const c = U[k].value; o[i++] = c.r; o[i++] = c.g; o[i++] = c.b; } const s = U.uSun.value, m = U.uMood.value; o[i++] = s.x; o[i++] = s.y; o[i++] = s.z; o[i++] = U.uFog.value.x; o[i++] = m.x; o[i++] = m.y; o[i++] = m.z; o[i++] = m.w; return o; };
const write = (o) => { let i = 0; for (const k of COLORS) { U[k].value.setRGB(o[i], o[i + 1], o[i + 2]); i += 3; } U.uSun.value.set(o[i], o[i + 1], o[i + 2]); U.uFog.value.x = o[i + 3]; U.uMood.value.set(o[i + 4], o[i + 5], o[i + 6], o[i + 7]); };
const SUNAT = COLORS.length * 3;

export class Winters {
  constructor(g) {
    this.g = g; this.on = false; this.age = 0; this.ball = null;
    this.base = new Float64Array(N); this.mine = new Float64Array(N); this.from = new Float64Array(N); this.to = new Float64Array(N); this.now = new Float64Array(N);
    this.lit = []; this.side = new THREE.Vector3(1, 0, 0); this.tilt = new THREE.Vector3();
  }

  begin(o) {
    if (this.on) this.clear();
    this.o = o; this.on = true; this.mode = this.want = ''; this.k = 0; this.age = 0; this.late = 0; this.ball = null; read(this.base); this.mine.set(this.base);
    // The sun comes up on the right hand of the one who looks at the middle, and goes down on his left.
    const a = o.a ?? 0; this.side.set(Math.cos(a), 0, -Math.sin(a)); this.tilt.set(Math.sin(a), 0, Math.cos(a));
    U.uFoldG?.value.setRGB(0.235, 0.25, 0.29); U.uAxis.value.set(this.tilt.x, 0.1, this.tilt.z).normalize(); U.uYear.value.set(0, 0, o.x, o.z); U.uNight.value.set(0, 0, 0, 0);
    this.windows();
  }
  run(k) { this.go('run', k); }
  still(k) { this.go('still', k); }
  dark(k) { this.go('dark', k); }
  end(k) { this.go('end', k); }
  go(m, k) { if (this.on && this.mode !== 'back') { this.want = m; this.k = clamp01(k); } } // whoever speaks last in a picture is heard
  turn(m) { if (m === this.mode) return; this.mode = m; this.from.set(this.mine); this.night0 = U.uNight.value.clone(); this.age0 = this.age; }

  clear() { if (this.on) { write(this.base); this.out(); } this.on = false; this.age = this.late = 0; U.uAge.value = 0; if (this.beard) this.g.icicles.bare(this.beard); }
  out() { U.uYear.value.x = 0; U.uNight.value.set(0, 0, 0, 0); this.blinds(); this.ball = null; }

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
  day(k) { let i = 0; while (i < 4 && k >= EDGE[i + 1]) i++; const f = (k - EDGE[i]) / (EDGE[i + 1] - EDGE[i]); return i < 4 ? i + f : 4 + NOON * (1 - (1 - f) ** 2.6); }
  year(k) { let i = 0; while (i < 4 && k >= EDGE[i + 1]) i++; const f = (k - EDGE[i]) / (EDGE[i + 1] - EDGE[i]); return (YEARS / 5) * (i + (i < 4 ? f : 1 - (1 - f) ** 1.5)); }

  // Inside the folded valley the only light is what comes in through the star, and then goes to and fro between six walls of
  // snow: by day the whole hall is bright, in the colour of the hour. a: more of the sky's, b: how much of the sun's.
  hall(o, a, b) {
    const c = (U.uFold?.value.w || 0) * (U.uFoldA?.value.w || 0), q = 0.65 * c * (o[SUNAT + 5] > 0 ? 0 : 1); if (c <= 0) return;
    for (const i of [3, 6]) { const l = o[i] * 0.3 + o[i + 1] * 0.5 + o[i + 2] * 0.2; for (let j = 0; j < 3; j++) o[i + j] = lerp(o[i + j], l * [1.0, 1.05, 1.12][j], q) * (1 + a * c) + o[j] * b * c; }
    for (let j = 9; j < 12; j++) o[j] *= 1 + (a + 1.4) * c; // from the side of the sun it is brightest: that draws every hollow
  }

  // Up on one side, right over our heads, down on the other.
  arc(o, t) { const c = Math.cos(t), s = Math.max(Math.sin(t), 0.05), q = 0.085 * s, x = this.side.x * c + this.tilt.x * q, z = this.side.z * c + this.tilt.z * q, l = Math.hypot(x, s, z); o[SUNAT] = x / l; o[SUNAT + 1] = s / l; o[SUNAT + 2] = z / l; }
  mood(o, a, b, t) { read(this.now); setMood(a, b, t); read(o); write(this.now); }

  update(dt, L) {
    if (!this.on) { if (this.age > 0) this.thaw(dt); U.uAge.value = this.age; return; }
    // Whoever has changed the light since the last picture has changed what will be there afterwards.
    read(this.now); for (let i = 0; i < N; i++) if (this.now[i] !== this.mine[i]) { this.base.set(this.now); break; }
    this.turn(this.want); const { mode, k, to, from, base, mine } = this, Y = U.uYear.value, Q = U.uNight.value; if (!mode) { this.mood(to, 'day', 'day', 0); this.hall(to, 3.2, 0.50); const w = smooth(0.05, 0.8, (U.uFold?.value.w || 0) * (U.uFoldA?.value.w || 0)); for (let j = 0; j < N; j++) to[j] = j >= SUNAT && j < SUNAT + 3 ? base[j] : lerp(base[j], to[j], w); write(to); read(mine); return; } // nothing has begun yet: only the sheets rise
    // The morning stays until all is told; then, slowly, the light comes back that was there before.
    if (mode === 'back') {
      const w = smooth(3.8, 9.5, this.late += dt); this.thaw(dt); U.uAge.value = this.age; if (w >= 1) { write(base); this.on = false; return; }
      for (let j = 0; j < N; j++) to[j] = lerp(from[j], base[j], w); const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]) || 1; for (let j = 0; j < 3; j++) to[SUNAT + j] /= l; write(to); read(mine); return;
    }
    if (mode === 'run') {
      const D = this.day(k), p = D - Math.floor(D); let i = 0; while (i < DAY.length - 2 && p >= DAY[i + 1][0]) i++;
      this.mood(to, DAY[i][1], DAY[i + 1][1], smooth(DAY[i][0], DAY[i + 1][0], p));
      const sun = p < DUSK, t = Math.PI * (sun ? p / DUSK : (p - DUSK) / (1 - DUSK)), h = Math.sin(t), up = smooth(0.0, sun ? 0.34 : 0.6, h), air = 1 + 0.55 * (1 - up); this.arc(to, t);
      // Where the one goes down and the other comes up neither of them gives any light.
      for (let j = 0; j < 3; j++) { to[j] *= up; to[3 + j] *= air; to[6 + j] *= air; to[9 + j] *= up; to[15 + j] = lerp(to[12 + j], to[15 + j], up); to[27 + j] *= 0.25 + 0.75 * up; }
      to[SUNAT + 5] = sun ? 0 : smooth(0.02, 0.3, h);
      const dusk = smooth(0.46, 0.60, p) * (1 - smooth(0.90, 1, p)), w = smooth(0, 0.07, k);
      this.hall(to, sun ? 1.6 + 3.1 * up : 2.6, sun ? 0.60 * up : 0.28 * up);
      Y.y = this.year(k); Q.x = dusk; Q.y = 0.22; Q.z = D * Math.PI * 2 * 0.62; Q.w = 0; Y.x = Math.max(0.01, smooth(0, 0.06, k)); 
      if (w < 1) { const f = w < 0.5 ? 1 - w * 2 : 0; for (let j = 0; j < N; j++) if (j < SUNAT || j > SUNAT + 2) to[j] = lerp(from[j], to[j], w); for (let j = 0; j < 3; j++) { if (w < 0.5) { to[j] = from[j] * f; to[SUNAT + j] = from[SUNAT + j]; } else to[j] *= w * 2 - 1; } }
      this.age = Math.max(this.age, smooth(0, 1, k * 0.35 + 0.65 * (Math.floor(Math.min(D, 4.0)) + smooth(0.45, 0.95, p)) / 4.6));
    } else {
      this.mood(to, mode === 'still' ? 'noon' : mode === 'dark' ? 'void' : 'morning', mode === 'still' ? 'noon' : mode === 'dark' ? 'void' : 'morning', 0);
      let t = smooth(0, 1, k); this.arc(to, Math.PI * lerp(0.5, 0.34, t));
      if (mode === 'still') { this.hall(to, 4.0, 0.56); Y.x = 1; Y.y = YEARS; this.age = Math.max(this.age0, k); Q.x = lerp(this.night0.x, 0, t); }
      if (mode === 'dark') { t = smooth(0, 0.16, k); Y.x = 0; this.age = 1; Q.x = 0; Q.w = t; Q.y = 0.0; Q.z = 1.3; for (let j = 0; j < 3; j++) to[SUNAT + j] = from[SUNAT + j]; this.lamp(L, t); }
      if (mode === 'end') { // out of the night into a clear cold morning, and there it stays as long as he is looked at from above
        Y.x = 0; Q.w = lerp(this.night0.w, 0, smooth(0, 0.35, k)); t = smooth(0, 0.3, k);
        for (let j = 0; j < 3; j++) to[SUNAT + j] = base[SUNAT + j]; if (this.night0.w > 0.5) for (let j = 0; j < 3; j++) from[SUNAT + j] = base[SUNAT + j]; else for (let j = 0; j < 3; j++) to[SUNAT + j] = lerp(from[SUNAT + j], base[SUNAT + j], smooth(0, 1, k));
        if (k < 0.3 && this.night0.w > 0.5) this.lamp(L, 1 - k / 0.3);
      }
      if (t < 1) for (let j = 0; j < N; j++) if (mode !== 'end' || j < SUNAT || j > SUNAT + 2) to[j] = lerp(from[j], to[j], t);
      const l = Math.hypot(to[SUNAT], to[SUNAT + 1], to[SUNAT + 2]); for (let j = 0; j < 3; j++) to[SUNAT + j] /= l;
    }
    if (mode === 'end' && k >= 1) { this.out(); this.mode = this.want = 'back'; this.late = 0; this.wait = 3; from.set(to); }
    write(to); read(mine); this.homesLit(L, Q.x); U.uAge.value = this.age;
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
