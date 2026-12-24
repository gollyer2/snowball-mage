// How a snowball comes to be. None of them simply grows: each is packed in beats, layer round layer, and every kind
// has its own way of closing. Whoever holds it can let go at any moment, so every beat can also be cut short.
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { C, S } from '../render/particles.js';
import { M } from '../render/shell.js';
import { heightAt } from '../world/height.js';
import * as Folded from './foldform.js';
import { K } from './kinds.js';

// steps, one letter a beat: l a layer flies in and closes · c crushed to a point, and the hole opens · e it swallows more snow · p
// pelted until it has craters. way: how the pieces of a layer move · win: how much of a beat one piece needs · heart: what is there first.
export const PLAN = {
  snow: { kind: K.snow, steps: 'lllll', way: M.ring, win: 0.5, light: [0.9, 1.1, 1.5] },
  ice: { kind: K.ice, steps: 'llll', way: M.dart, win: 0.62, heart: K.snow, light: [0.8, 2.6, 4.2], heat: 1, hard: 1 },
  fire: { kind: K.fire, steps: 'llll', way: M.ring, win: 0.5, heart: K.ember, light: [11, 4.6, 1.2], heat: 1 },
  shock: { kind: K.shock, steps: 'llll', way: M.ring, win: 0.42, light: [7, 6, 9], heat: 1, halves: 1 },
  frostfire: { kind: K.frostfire, steps: 'llll', way: M.grow, win: 0.45, heart: K.frostfire, light: [1.2, 4.4, 11], heat: 1, hard: 1 },
  hole: { kind: K.hole, steps: 'llce', way: M.ring, win: 0.5, light: [3.4, 2.2, 8] },
  glacier: { kind: K.glacier, steps: 'llll', way: M.ring, win: 0.5, light: [0.8, 2.4, 3.6], spikes: 1 },
  zero: { kind: K.zero, steps: 'lll', way: 0, fern: 1, win: 0.5, heart: K.zero, light: [1, 3, 5], heat: 0.6, hard: 1 }, // a snowflake grows, and folds itself round the ball
  moon: { kind: K.moon, steps: 'llp', way: M.ring, win: 0.5, light: [1.6, 2, 3.4] },
  comet: { kind: K.comet, steps: 'lll', way: M.ring, win: 0.5, heart: K.ember, light: [13, 5, 1.2], heat: 1 },
  fold: { kind: K.fold, steps: 'l', way: 0, paper: 1, win: 0.6, light: [1.3, 1.25, 1.3] }, // it un-happens, and folds itself out of one sheet (foldform.js)
  time: { kind: K.time, steps: 'll', way: M.ring, win: 0.6, light: [6, 4.2, 1.6], heat: 1, ticks: 3 },
  rewind: { kind: K.time, steps: 'l', way: M.back, win: 1.2, light: [6, 4.2, 1.6], heat: 1 },
};
export const nameOf = (kind) => Object.keys(K).find((k) => K[k] === kind);
const PACE = [1, 1.08, 1.22, 1.4, 1.6];
const FIRST = 0.5; // radius of the first small ball
const pop = (u, k = 1.7) => { u = clamp01(u); return 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2; }; // a little too far, and back

export class Forge {
  constructor(game) {
    this.g = game; this.core = { q: [0, 0, 0, 1], x: 0, y: 0, z: 0, r: 0, kind: 0, seed: 0.37, hot: 0, raw: 0 };
    this.clear();
  }

  clear() {
    const { g } = this;
    for (const L of this.layers || []) g.shells?.drop(L.o); if (this.halves) g.shells.drop(this.halves); if (this.crush) g.shells.drop(this.crush);
    const X = g.balls?.extra; if (X) for (const o of [this.core, ...(this.pelts || []).map((q) => q.o)]) { const i = X.indexOf(o); if (i >= 0) X.splice(i, 1); }
    this.on = false; this.out = this.after = null; this.plan = null; this.r = this.R0 = this.t = this.k = this.f = 0; this.lift = 0; this.layers = []; this.pelts = []; this.halves = this.crush = null;
    this.fq = null; this.spring = this.springV = this.raw = this.a = this.black = this.spk = this.tremble = 0; this.full = false; this.heartR = 0; this.beats = []; this.dust = 0;
    Object.assign(this.core, { r: 0, hot: 0, raw: 0 });
  }
  get busy() { return this.on || !!this.out || !!this.after; }

  // max: how large it can become, T: how long that takes
  begin(name, max, T) {
    this.clear();
    const p = (this.plan = PLAN[name]), n = p.steps.length, grow = [...p.steps].filter((s) => s !== 'p').length, sum = PACE.slice(0, n).reduce((s, v) => s + v, 0), first = Math.min(FIRST, max * 0.6), { g } = this;
    this.on = true; this.name = name; this.kind = p.kind; this.max = max; this.core.seed = Math.random(); this.core.kind = p.heart ?? p.kind;
    let t = p.heart !== undefined ? 0.13 : 0.02, r = 0;
    this.beats = [...p.steps].map((s, i) => { const d = (T * PACE[i]) / sum; if (s !== 'p') r = grow < 2 ? max : lerp(first, max, i / (grow - 1)); const b = { s, i, t0: t - (i && (s === 'l' || s === 'e') ? d * 0.42 : 0), t1: t + d, r }; t += d; return b; });
    this.heartR = p.heart === undefined ? 0 : first * (p.heart === K.snow ? 0.56 : 0.62); this.a = Math.random() * TAU;
    if (p.paper) { this.lift = max; Folded.begin(this, T); return; }
    if (p.heart === K.ember) g.sound.play('fire_whoosh', { v: 0.45, rate: 1.4 }); else if (p.heart === K.frostfire) g.sound.play('fire_whoosh', { v: 0.45, rate: 1.7 }); else if (p.heart === K.zero) g.sound.play('freeze', { v: 0.35, rate: 1.5 }); g.sound.play('pack', { v: 0.4, rate: 1.2 });
  }

  // One frame of packing. Returns the size it would be thrown with now.
  update(dt) {
    if (!this.on) return 0;
    const { beats: B, g } = this; this.t += dt;
    for (const b of B) if (!b.begun && this.t >= b.t0) { b.begun = true; this.start(b); }
    while (this.k < B.length && this.t >= B[this.k].t1) this.finish(B[this.k++]);
    const b = B[this.k], was = B[this.k - 1], from = was ? was.r : Math.max(this.heartR, 0.28), a = was ? was.t1 : 0, k = (this.f = b ? clamp01((this.t - a) / (b.t1 - a)) : 1);
    this.r = b ? lerp(from, b.r, smooth(0.15, 1, k)) : from; this.lift = damp(this.lift || from, b ? lerp(from, b.r, smooth(0, 0.5, k)) : from, 14, dt);
    if (this.plan.paper) { this.r = this.max * lerp(0.8, 1, k); this.lift = this.max; }
    const o = g.spells.over(this.lift), w = Math.sin(g.time * 9) * 0.012 * this.r; this.x = o[0] + w; this.y = o[1] + Math.sin(g.time * 7) * 0.02 * this.r; this.z = o[2] - w;
    this.draw(dt, b, k); this.gather(dt);
    return this.r;
  }

  // ----------------------------------------------------------------------------------------- the beats

  start(b) {
    const g = this.g, p = this.plan, { i } = b, under = i ? this.beats[i - 1].r : this.heartR;
    if (p.paper) return; if (p.fern) { this.layers.push({ b, o: { fern: 1, r: b.r, f: 0 } }); g.sound.play('ice_grow', { v: 0.32 + i * 0.1, rate: 1.7 - i * 0.22 }); } else if (b.s === 'l' || b.s === 'e') {
      const eat = b.s === 'e', o = g.shells.add({ way: p.way, x: 0, y: -99, z: 0, r: eat ? b.r * 0.5 : b.r, q: [0, 0, 0, 1], kind: this.plan.steps.includes('c') ? K.snow : this.kind, seed: this.core.seed, inner: clamp((under / b.r) * 0.96, 0.05, 0.93), f: 0, floor: 0, win: p.win, k: p.way === M.back ? 4.6 : (i % 2 ? -1 : 1) * (p.halves ? 0.6 : 1), dy: 1, heat: p.heat || 0, raw: 1 });
      this.layers.push({ b, o }); if (p.way !== M.dart && p.way !== M.grow) this.dig(b.r);
      g.sound.play('pack', { v: 0.2 + i * 0.04, rate: 1.3 - i * 0.1 });
    } else if (b.s === 'c') { g.sound.play('gravity_open', { v: 0.55, rate: 1.7 }); } else if (b.s === 'p') {
      const n = 9; for (let j = 0; j < n; j++) { const y = 1 - (2 * (j + 0.5)) / n, q = Math.sqrt(1 - y * y), an = j * 2.4 + 1, a2 = an + (Math.random() - 0.5) * 1.6, d = b.r + 2 + Math.random() * 1.5; this.pelts.push({ n: [Math.cos(an) * q, y, Math.sin(an) * q], p: [Math.cos(a2) * d, 0.1, Math.sin(a2) * d], t0: b.t0 + (j / n) * (b.t1 - b.t0) * 0.62, T: (b.t1 - b.t0) * 0.36, o: { x: 0, y: -99, z: 0, r: 0.1 + Math.random() * 0.09, q: [0, 0, 0, 1], kind: K.snow, seed: Math.random() } }); }
    }
  }

  // The snow a layer is made of is missing on the ground afterwards.
  dig(r) {
    const { g } = this, pl = g.pl; if (pl.ride || pl.y - heightAt(g.world.H, pl.x, pl.z) > 1.5) return;
    for (let i = 0; i < 9; i++) { const a = Math.random() * TAU, d = 1.3 + r * 0.9 + Math.random() * 1.4; g.snow.press(2, pl.x + Math.cos(a) * d, pl.z + Math.sin(a) * d, 0.35 + r * 0.22, 0.11, 0.05); }
    for (let i = 0; i < (14 + r * 14) * g.parts.quality; i++) { const a = Math.random() * TAU, d = 1.2 + r * 0.9 + Math.random() * 1.6, x = pl.x + Math.cos(a) * d, z = pl.z + Math.sin(a) * d; g.parts.bit(g.parts.lump, C.snow, x, heightAt(g.world.H, x, z) + 0.05, z, -Math.sin(a) * 1.6, 2 + Math.random() * 3.4, Math.cos(a) * 1.6, 0.015 + Math.random() * 0.04, 1.3); }
  }

  finish(b) {
    const { g, plan: p, core } = this, L = this.layers.findIndex((q) => q.b === b), last = b.i === this.beats.length - 1;
    if (L >= 0) { g.shells.drop(this.layers[L].o); this.layers.splice(L, 1); }
    this.R0 = b.r; core.kind = p.steps.includes('c') && !this.black ? K.snow : this.kind;
    if (p.paper) { this.full = true; return; }
    if (b.s === 'p') { for (const q of this.pelts) { const i = g.balls.extra.indexOf(q.o); if (i >= 0) g.balls.extra.splice(i, 1); } this.pelts = []; }
    this.slam(b.r, b.i, last); if (last) this.full = true;
  }

  // A layer has closed: the ball gives a little, light runs along the seams, crumbs jump off.
  slam(R, i, last) {
    const { g, plan: p } = this, P_ = g.parts, { x, y, z } = this, size = clamp01(R / 2.4), c = p.light, hard = p.hard, s = g.sound;
    if (this.kind !== K.moon) this.raw = 1; this.springV -= 1.5 + i * 0.35;
    for (let j = 0; j < (8 + R * 12) * P_.quality; j++) { const a = Math.random() * TAU, e = Math.random() * 1.6 - 0.6, q = Math.cos(e), nx = Math.cos(a) * q, ny = Math.sin(e), nz = Math.sin(a) * q, v = 1 + Math.random() * 2.6; P_.bit(hard ? P_.chip : P_.lump, hard ? C.ice : C.snow, x + nx * R, y + ny * R, z + nz * R, nx * v, ny * v + 0.8, nz * v, (0.012 + Math.random() * 0.03) * (0.7 + size), 1.3); }
    if (p.heat || this.black) for (let j = 0; j < (10 + R * 8) * P_.quality; j++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, q = Math.sqrt(1 - e * e), v = 2 + Math.random() * 4; P_.dot(hard ? S.crystal : S.spark, x + Math.cos(a) * q * R, y + e * R, z + Math.sin(a) * q * R, Math.cos(a) * q * v, e * v + 1, Math.sin(a) * q * v, 0.3 + Math.random() * 0.4, hard ? 0.05 + size * 0.03 : 0.018 + size * 0.02, 0.006, c, { pull: 6 }); }
    g.fx.flash([x, y, z], [c[0] * 2.4, c[1] * 2.4, c[2] * 2.4], 6 + R * 4, 0.28);
    if (last || p.halves) g.fx.wave([x, y, z], R * 2.2, last ? 0.5 : 0.35, 0.4);
    s.play('pack', { v: 0.45 + size * 0.5, rate: 1.12 - i * 0.13 });
    if (hard || p.spikes) s.play('ice_break', { v: 0.16 + i * 0.05, rate: 1.7 - i * 0.16 }); if (p.halves) { s.play('ice_break', { v: 0.3, rate: 1.2 }); s.play('fire_whoosh', { v: 0.35, rate: 1.2 }); }
    if (this.kind === K.fire || this.kind === K.comet || this.kind === K.frostfire) s.play('fire_whoosh', { v: 0.26 + i * 0.07, rate: 1.35 - i * 0.12 });
    if (R > 1) s.play('hit_big', { v: 0.1 + size * 0.28, rate: 1.5 - size * 0.4 });
    g.camera.add(0.05 + size * 0.10 + (last ? 0.08 : 0));
  }

  // The snowball has grown too heavy for this world: it falls into itself, and a hole is left.
  open(r) {
    const { g } = this, p = [this.x, this.y, this.z]; this.black = 1; this.core.kind = K.hole; this.t1 = g.time; this.raw = 0;
    g.fx.flash(p, [22, 14, 48], 10 + r * 5, 0.4); g.fx.wave(p, 5 + r * 3, 1.1, 0.55); g.sound.play('gravity_burst', { v: 0.4, rate: 1.5 }); g.camera.add(0.22);
    for (let j = 0; j < 40 * g.parts.quality; j++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, q = Math.sqrt(1 - e * e), v = 5 + Math.random() * 7; g.parts.dot(S.streak, p[0], p[1], p[2], Math.cos(a) * q * v, e * v, Math.sin(a) * q * v, 0.35 + Math.random() * 0.3, 0.02, 0.008, [3.4, 2.4, 7], { drag: 3, pull: 0, floor: -99 }); }
  }

  // --------------------------------------------------------------------------------------- the picture

  draw(dt, b, k) {
    if (this.plan.paper) { Folded.draw(this, dt, this.full || this.shutAt >= 1 ? 1 : k); return; }
    const { g, plan: p, core } = this, X = g.balls.extra, { x, y, z } = this, fl = g.pl.y;
    this.springV += (-this.spring * 260 - this.springV * 15) * dt; this.spring += this.springV * dt; this.raw = damp(this.raw, 0, 3.4, dt);
    this.a += dt * (p.halves ? 0.55 : 2.2 - clamp(this.r, 0, 2) * 0.6);
    const s = Math.sin(this.a / 2), c = Math.cos(this.a / 2), q = p.fern ? this.facing() : p.halves ? [0, s, 0, c] : [s * 0.35, s * 0.93, s * 0.11, c], l = Math.hypot(...q); for (let i = 0; i < 4; i++) q[i] /= l;
    for (const L of this.layers) {
      const { o } = L; o.x = x; o.y = y; o.z = z; o.q = q; o.floor = fl; if (this.out) continue;
      let f = clamp01((this.t - L.b.t0) / (L.b.t1 - L.b.t0));
      if (p.ticks) { const u = f * p.ticks, n = Math.floor(u); f = Math.min(1, (n + smooth(0.45, 0.8, u - n)) / p.ticks); if (n !== L.n && n < p.ticks) { L.n = n; g.sound.play('ui_move', { v: 0.5, rate: 0.55 + n * 0.08 }); this.springV -= 0.5; } }
      o.f = p.way === M.back ? f * o.win : f;
    }
    // The heart, before the first layer has closed: a coal that catches, a flame, a handful of snow.
    let r = this.R0; if (!r && this.heartR) { const h = clamp01(this.t / 0.26); r = this.heartR * pop(h); core.hot = 1.3 - h * 0.5; } else core.hot = damp(core.hot, (this.kind === K.comet || this.kind === K.moon) && this.R0 ? 1 : 0, 6, dt);
    core.raw = this.kind === K.moon ? (b?.s === 'p' ? 1 - smooth(0.05, 0.95, k) : this.full ? 0 : 1) : Math.max(this.raw, p.heat && this.layers.length && !this.out ? smooth(0, 0.35, k) * (1 - smooth(0.6, 1, k)) * 0.9 : 0);
    core.x = x; core.y = y; core.z = z; core.q = q; core.r = r * (1 + this.spring);

    // Snowflakes stand behind the ball, larger each time, and close over it: the ice fills in between their arms.
    if (p.fern) {
      let fold = 0;
      for (const L of this.layers) { const { o } = L, e = clamp01((o.f - 0.46) / 0.54), w = (fold = e * e * (0.35 + 0.65 * e)); core.r = Math.max(core.r, lerp(r, o.r, smooth(0.45, 1, w)) * (1 + this.spring)); g.shells.ferny.push({ x, y, z, r: o.r * lerp(0.86, 1, w), q, grown: 1 - (1 - clamp01(o.f / 0.5)) ** 2.2, fold: w, light: 0.9 - 0.5 * w, spin: (1 - w) ** 2 * 1.5 * (L.b.i % 2 ? -1 : 1), flat: 0.5 }); }
      if (this.R0) g.shells.ferny.push({ x, y, z, r: core.r, q, light: 0.22 + this.raw * 1.2 });
    }

    // Crushed to a point: it shakes, violet light comes through the seams, it caves in, the hole opens.
    if (b?.s === 'c' && !this.out) {
      if (k < 0.34) { this.tremble = smooth(0, 0.34, k); core.x += (Math.random() - 0.5) * 0.05 * this.tremble * r; core.y += (Math.random() - 0.5) * 0.05 * this.tremble * r; core.hot = this.tremble * 1.6; core.raw = this.tremble; core.r *= 1 - this.tremble * 0.1; }
      else if (!this.black) { if (!this.crush) this.crush = g.shells.add({ way: M.crush, x, y, z, r: r * 0.9, q, kind: K.snow, seed: core.seed, hot: 1.6, inner: 0.05, f: 0, floor: fl, win: 0, raw: 1, heat: 1 }); const o = this.crush; o.x = x; o.y = y; o.z = z; o.q = q; o.f = clamp01((k - 0.34) / 0.3); core.r = 0; if (o.f >= 1) { g.shells.drop(o); this.crush = null; this.open(r); } }
      if (this.black) core.r = b.r * pop(clamp01((k - 0.64) / 0.3), 2.2) || 0.01;
    }
    if (this.black) { const w = b?.s === 'e' && !this.out ? lerp(this.R0, b.r, smooth(0.2, 1, k)) : b ? core.r : this.R0; core.r = w * (1 + this.spring); g.fx.lens.push({ p: [x, y, z], r: core.r * 1.02, a: clamp01((g.time - this.t1) * 5), f: 0.2, seed: core.seed * 9, bend: 0.8 }); }

    // Two halves: every beat they part, take on more, and clap together.
    if (p.halves) {
      const L = this.layers[0], f = L && !this.out ? L.o.f : 1, w = f < 1 ? Math.max(this.R0 * 0.62, 0.42) * (this.R0 ? smooth(0.05, 0.4, f) : 1) * (1 - clamp01((f - 0.7) / 0.27) ** 3) : 0;
      for (const L2 of this.layers) L2.o.apart = w;
      if (this.R0 && w > 0.004) { if (!this.halves) this.halves = g.shells.add({ way: M.lift, kind: this.kind, seed: core.seed, inner: 0.03, f: 1, win: 0, heat: 1, raw: 0 }); Object.assign(this.halves, { x, y, z, r: this.R0, q, floor: fl, apart: w, raw: core.raw }); core.r = 0; } else if (this.halves) { g.shells.drop(this.halves); this.halves = null; }
    }
    if (p.spikes && this.R0) { this.spk = Math.min(1, this.spk + dt * 1.5); g.shells.spiky.push({ x, y, z, r: Math.max(this.out ? 0 : this.lift, core.r), q, seed: core.seed, grown: this.out ? 1 : this.spk, light: this.raw }); }
    // Small snowballs that knock the craters into a moon.
    for (const m of this.pelts) {
      const f = (this.t - m.t0) / m.T, i = X.indexOf(m.o); if (f < 0) continue;
      if (f >= 1 || this.out) { if (i >= 0) { X.splice(i, 1); const n = m.n, h = [x + n[0] * r, y + n[1] * r, z + n[2] * r]; g.parts.dens = 0.5; g.parts.burst(h[0], h[1], h[2], 0.16, { dir: n, n: 0, lumps: 9, glints: 4 }); g.parts.dens = g.parts.quality; this.springV -= 0.7; g.sound.play('hit_snow', { v: 0.42, rate: 1.15 }); g.camera.add(0.04); } continue; }
      if (i < 0) X.push(m.o); const e = f ** 1.8, up = Math.sin(Math.min(1, f * 1.15) * Math.PI) * 0.9; m.o.x = lerp(g.pl.x + m.p[0], x + m.n[0] * r, e); m.o.z = lerp(g.pl.z + m.p[2], z + m.n[2] * r, e); m.o.y = lerp(fl + m.p[1], y + m.n[1] * r, Math.min(1, f * 1.1) ** 1.2) + up;
    }
    const i = X.indexOf(core); if (core.r > 0.01) { if (i < 0) X.push(core); } else if (i >= 0) X.splice(i, 1);
  }

  // Turned so that the middle of the snowflake is on the far side and its arms close towards the eye.
  facing() {
    const d = this.g.camera.dir; if (this.on || !this.fq) { let [x, y, z] = [-d[0], -d[1] * 0.4 - 0.10, -d[2]]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const w = 1 + y; this.fq = [z, 0, -x, w]; }
    return [...this.fq];
  }

  // Air and loose snow drawn in from the ground around the mage.
  gather(dt) {
    const { g } = this; if (g.stopped || g.reversed || this.plan.paper) return;
    const p = g.parts, pl = g.pl, c = this.r, k = clamp01(c / 2.2), cold = this.plan.light, n = dt * (110 + 150 * k) * p.quality * (this.full ? 0.35 : 1); this.dust += n;
    while (this.dust > 1) {
      this.dust--; const a = Math.random() * TAU, R = 1.5 + c * 0.9 + Math.random() * 1.8, x = pl.x + Math.cos(a) * R, z = pl.z + Math.sin(a) * R, y = (pl.ride ? pl.y : heightAt(g.world.H, x, z)) + 0.1, T = 0.5 + Math.random() * 0.3, tx = (this.x - x) / T, ty = (this.y - y) / T, tz = (this.z - z) / T, sw = 0.95, q = Math.random(), O = { drag: 0.1, pull: -ty * 0.7, swirl: 0, floor: -99 };
      if (q < 0.45) p.dot(S.streak, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, 0.010, 0.008, [1.7, 1.75, 1.9], O);
      else if (q < 0.78 || !this.plan.heat && !this.black) p.dot(S.flake, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, 0.045, 0.02, [1.7, 1.75, 1.9], O);
      else p.dot(this.plan.hard ? S.crystal : S.spark, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, this.plan.hard ? 0.06 : 0.016, 0.01, cold, O);
    }
  }

  // Light of its own, for the lamps of this frame.
  lamps(L) {
    if (!this.busy || !this.plan || this.after) return; const p = this.plan, c = p.light, r = Math.max(this.r, 0.3), k = (0.7 + this.raw * 1.5) * (this.layers.length ? 1 : 0.7) * (p.heat || this.black ? 1 : 0.3);
    if (p.paper) { const l = this.core.lit || 0; if (l > 0) L.push([this.x, this.y, this.z, 5 + r * 2, 0.9 * l, 0.85 * l, 0.9 * l]); return; }
    if (p.halves) { const q = this.core.q, a = 2 * Math.atan2(q[1], q[3]), w = r * 1.3, X = Math.cos(a) * w, Z = -Math.sin(a) * w; L.push([this.x + X, this.y, this.z + Z, 7 + r * 4, 1.4 * k, 4.2 * k, 7 * k]); L.push([this.x - X, this.y, this.z - Z, 7 + r * 4, 10 * k, 4 * k, k]); } else L.push([this.x, this.y, this.z, 8 + r * 4.5, c[0] * k, c[1] * k, c[2] * k]);
  }

  // --------------------------------------------------------------------------------------- letting go

  // What is still on its way is pulled in at once. r: the size it is to have.
  let(r = this.r) { this.on = false; this.out = { t: 0, r }; for (const L of this.layers) { L.f0 = L.o.f; L.r0 = L.o.r; } if (this.crush) { this.g.shells.drop(this.crush); this.crush = null; } }

  // The last moment in the hands, moving with them.
  fly(dt, x, y, z) {
    const o = this.out; if (!o) return; o.t += dt; const e = clamp01(o.t / 0.1), p = this.plan; this.x = x; this.y = y; this.z = z; this.lift = o.r;
    for (const L of this.layers) { L.o.f = lerp(L.f0, p.way === M.back ? L.o.win : 1, e * e); L.o.r = lerp(L.r0, o.r, e); }
    if (this.R0 && !o.shut) this.R0 = lerp(this.R0, o.r, e * 0.25);
    if (e >= 1 && !o.shut) { o.shut = true; const n = this.layers.length; for (const L of this.layers) this.g.shells.drop(L.o); this.layers = []; this.R0 = o.r; if (p.steps.includes('c') && !this.black) this.open(o.r); this.core.kind = this.kind; if (n) { this.raw = 1; this.springV -= 1; this.g.sound.play('pack', { v: 0.6, rate: 1.1 }); } this.full = true; }
    this.draw(dt, null, 1);
  }

  // It is a thing of the world now. Until the simulation shows it, a stand-in flies along the same way.
  gone(v, g_ = 13) { const c = this.core; this.after = { t: 0, v: [...v], g: g_ }; this.out = null; this.g.balls.heir = { p: [this.x, this.y, this.z], r: c.r || this.r, q: c.q, seed: c.seed, kind: this.kind }; }
  follow(dt) {
    const a = this.after; if (!a) return; a.t += dt; const c = this.core;
    if (!this.g.balls.heir || a.t > 0.2) { this.g.balls.heir = null; this.clear(); return; }
    c.x += a.v[0] * dt; c.y += a.v[1] * dt; c.z += a.v[2] * dt; a.v[1] -= a.g * dt; const s = { x: c.x, y: c.y, z: c.z, r: c.r, q: c.q, seed: c.seed, grown: 1 }; if (this.plan.spikes) this.g.shells.spiky.push(s); if (this.plan.fern) this.g.shells.ferny.push(s);
  }

  // Falls apart in the hands.
  crumble() {
    if (!this.busy || this.after) { this.clear(); return; }
    if (this.plan.paper) { this.g.sound.cut?.('fold_form'); this.g.windows.unfall.clear(); } const { g } = this, r = Math.max(this.plan.paper ? this.core.fold * this.max * 0.8 : this.R0, this.r * 0.7), c = this.core; if (r > 0.3) g.shells.burst([this.x, this.y, this.z], { r, q: c.q, seed: c.seed, kind: this.plan.kind === K.hole || this.plan.paper ? K.snow : this.plan.kind, k: 1.6, life: 2.4, d: [0, -1, 0] }); g.sound.play('poof', { v: 0.5 }); this.clear();
  }
}
