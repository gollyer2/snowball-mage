// The moment a snowball arrives. Every kind of magic has an event of its own: it builds up, breaks loose and ends,
// and it does so in the shapes the ball was made of. Nothing here hangs about as fog: what flies are pieces, crystals,
// coals and waves of snow, and all of them come down again.
import { clamp, clamp01, lerp, smooth, TAU } from '../core/util.js';
import { CRYSTAL, FRONT, GLOW, WAVE } from '../render/blast.js';
import { C, P, S, T, WHITE } from '../render/particles.js';
import { M } from '../render/shell.js';
import { heightAt, LAKE, overLake } from '../world/height.js';
import { K } from './kinds.js';

const rnd = Math.random, r2 = (k) => (rnd() - 0.5) * k, mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const FIRE = [1, 0.45, 0.13], BLUE = [0.18, 0.5, 1], COLD = [0.55, 0.85, 1], VIOLET = [0.5, 0.35, 1], ASH = [0.09, 0.065, 0.055];

export class Impacts {
  constructor(game) { this.g = game; this.p = game.parts; this.fx = game.fx; this.b = game.blast; this.s = game.sound; this.cam = game.camera; this.reset(); }
  reset() { this.queue = []; this.runs = []; }

  // Something that happens in a while, and something that goes on for a while (f gets the share of the time that has passed).
  later(sec, f) { this.queue.push({ t: this.g.clock + sec, f }); }
  run(sec, f, end) { this.runs.push({ t: this.g.clock, T: sec, f, end }); }
  update(lamps) {
    this.burns = 0;
    const now = this.g.clock; if (this.g.reversed) { this.queue.length = this.runs.length = 0; return; }
    if (this.queue.length) { const due = this.queue.filter((q) => q.t <= now); if (due.length) { this.queue = this.queue.filter((q) => q.t > now); for (const q of due) q.f(); } }
    for (let i = this.runs.length - 1; i >= 0; i--) { const q = this.runs[i], f = (now - q.t) / q.T; if (f < -0.5 || f >= 1) { this.runs.splice(i, 1); q.end?.(); continue; } q.f(clamp01(f), lamps); }
  }

  few(k = 1) { return this.g.react.few(k); }
  floor(x, z) { const y = heightAt(this.g.world.H, x, z); return overLake(x, z) ? Math.max(y, LAKE.level) : y; }
  dry(x, z) { return !(overLake(x, z) && heightAt(this.g.world.H, x, z) < LAKE.level); }
  // Round a house with a fire in it there is grass, not snow.
  grass(x, z) { for (const { v } of this.g.hearths) if (v.z > 2 && (x - v.x) ** 2 + (z - v.y) ** 2 < (v.z - 1.7) ** 2) return true; return false; }
  near(p) { return this.g.react.near(p); }

  // -------------------------------------------------------------------------------------- what they are made of

  // The ball that ended here flies apart in its own pieces, away from what it has hit.
  pieces(p, o = {}) {
    const q = this.g.balls.ended(p, o.far ?? 4); if (!q || q.r < 0.3) return q;
    const l = Math.hypot(...q.v) || 1, fl = this.floor(p[0], p[2]), low = p[1] - fl < q.r * 1.9, d = low ? [(q.v[0] / l) * 0.5, 0.8, (q.v[2] / l) * 0.5] : [(-q.v[0] / l) * 0.75, 0.4, (-q.v[2] / l) * 0.75];
    this.g.shells.burst(p, { ...q, k: 8, d, floor: fl, ...o }); return q;
  }
  // A wave of snow that runs away from the place, and lumps flying off its crest.
  surge(p, o) { this.b.quality = 0.35 + 0.65 * this.p.quality; return this.b.wave(p, o); }
  // Lumps that shoot up in a crown and draw a line of powder behind them.
  spout(p, n, v, size, o = {}) {
    const { p: q } = this, d = o.d || [0, 0, 0]; n = Math.round(n * this.few());
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd()) / n) * TAU, el = (o.el ?? 0.95) + r2(o.spread ?? 0.5), s = v * (0.62 + 0.55 * rnd()), c = Math.cos(el) * s, sz = size * (0.45 + rnd() * rnd() * 1.3), x = Math.cos(a), z = Math.sin(a), R = o.r ?? 0.2;
      q.streak(q.lump, C.snow, p[0] + x * R, p[1] + 0.1, p[2] + z * R, x * c + d[0] * v * 0.5, Math.sin(el) * s + d[1] * v * 0.3, z * c + d[2] * v * 0.5, sz, 2.2 + rnd() * 1.8, { w: sz * (o.w ?? 1.1), T: (o.T ?? 0.16) + rnd() * 0.12, k: T.snow, a: o.a ?? 0.62, wob: 0.06 });
    }
  }
  // Burning lumps that fly in high arcs, hiss where they come down and melt their way in.
  coals(p, n, v, size, o = {}) {
    const { p: q } = this, blue = o.blue; n = Math.round(n * (0.35 + 0.65 * this.few())); const d = o.d || [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd()) / n) * TAU, el = 0.5 + rnd() * 0.85, s = v * (0.5 + 0.8 * rnd()), c = Math.cos(el) * s, sz = size * (0.55 + rnd() * 0.95), x = Math.cos(a), z = Math.sin(a);
      const at = q.streak(q.chip, C.ember, p[0] + x * 0.4, p[1] + 0.35, p[2] + z * 0.4, x * c + d[0] * v * 0.45, Math.sin(el) * s + d[1] * v * 0.2, z * c + d[2] * v * 0.45, sz, 4 + rnd() * 3, { w: sz * 1.25, T: 0.26 + rnd() * 0.24 + v * 0.006, k: blue ? T.blue : T.fire, wob: 0.14 }, blue ? [0.05, 0.075, 0.12] : ASH);
      if (at.on) this.later(at.t, () => this.hiss(at.x, at.z, sz, blue));
    }
  }
  hiss(x, z, s, blue) {
    const { p, g } = this, y = this.floor(x, z), at = [x, y + 0.08, z];
    if (this.dry(x, z)) { if (blue) g.traces.flower(x, z, 0.35 + s * 3); else { g.snow.mark(0, x, z, s * 2.6 + 0.08, 0.95, 0.5); g.snow.mark(3, x, z, s * 4 + 0.12, 0.8, 0.4); g.snow.mark(2, x + r2(0.2), z + r2(0.2), s * 2.2 + 0.08, 0.7, 0.2); } g.snow.press(5, x, z, s * 3.4 + 0.12, 0.08, 0.05, rnd() * TAU); }
    for (let i = 0; i < 2; i++) p.puff(P.steam, x, y + 0.05, z, r2(0.6), 1 + rnd() * 1.2, r2(0.6), 0.6 + rnd() * 0.5, 0.05 + s * 0.4, 0.22 + s * 1.6, { a: 0.3, pull: -0.8 });
    p.sparks(x, y + 0.1, z, 4, blue ? [1.6, 5, 12] : [11, 4.2, 1], { speed: 3.2, life: 0.6 }); this.s.play('steam', { p: at, v: 0.13 + s * 0.7, rate: 1.35, gap: 0.07, ref: 14 });
  }
  // Splinters of ice that whistle away.
  shards(p, n, v, size, o = {}) {
    const { p: q } = this, d = o.d || [0, 0, 0]; n = Math.round(n * this.few());
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, el = (o.el ?? 0.55) + r2(1.3), s = v * (0.45 + 0.85 * rnd()), c = Math.cos(el) * s, x = Math.cos(a), z = Math.sin(a), vel = [x * c + d[0] * v * 0.6, Math.sin(el) * s + d[1] * v * 0.4 + 1, z * c + d[2] * v * 0.6], L = size * (0.5 + rnd() * 1.1), l = Math.hypot(...vel);
      this.b.crystal([p[0] - (vel[0] / l) * L * 0.5, p[1] - (vel[1] / l) * L * 0.5, p[2] - (vel[2] / l) * L * 0.5], vel, L, L * (0.10 + rnd() * 0.09), { v: vel, life: 3 + rnd() * 2.5, light: 1.1, kind: o.kind || 0, spin: 1.3 });
      if (i % 2 === 0) q.streak(null, 0, p[0], p[1], p[2], vel[0], vel[1], vel[2], size, 0.55 + rnd() * 0.5, { w: 0.02 + size * 0.05, T: 0.13, k: o.line ?? T.ice, a: 0.9, wob: 0.01 });
    }
  }
  // Crystals that shoot out of the ground round a place and lean away from it.
  crown(p, r0, r1, n, L, o = {}) {
    n = Math.round(n * (0.5 + 0.5 * this.p.quality)); const a0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const q = Math.sqrt((i + 0.5) / n), d = lerp(r0, r1, q) * (0.9 + rnd() * 0.2), a = a0 + i * 2.39996 + r2(0.4), x = p[0] + Math.cos(a) * d, z = p[2] + Math.sin(a) * d, y = this.floor(x, z); if (Math.abs(y - p[1]) > 4) continue;
      const lean = (o.lean ?? 0.25) + 0.75 * q, l = L * (0.45 + 0.75 * rnd()) * (1.15 - 0.5 * q), hold = o.hold !== undefined ? o.hold + rnd() * (o.vary ?? 0.05) : 1e3, v = o.v;
      this.b.crystal([x, y - 0.12, z], [Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)], l, l * (0.10 + rnd() * 0.055), { grow: (o.grow ?? 0.14) * (0.8 + rnd() * 0.5), wait: (o.wait || 0) + (o.run ?? 0.18) * q + rnd() * 0.05, hold, life: o.life ? o.life * (0.8 + rnd() * 0.4) : hold + 3 + rnd() * 2, light: o.light ?? 1, kind: o.kind || 0, v: v ? [Math.cos(a) * v * (0.6 + rnd() * 0.7), v * (0.35 + rnd() * 0.6), Math.sin(a) * v * (0.6 + rnd() * 0.7)] : [0, 0, 0] });
    }
  }
  // Rays of light. up: none of them goes into the ground.
  rays(p, n, L, w, o = {}) { for (let i = 0; i < n; i++) { const a = ((i + rnd() * 0.8) / n) * TAU, y = o.up ? rnd() * 1.1 : r2(1.9), q = Math.sqrt(Math.max(0, 1 - Math.min(y * y, 0.98))); this.b.ray(p, [Math.cos(a) * q, y, Math.sin(a) * q], L * (0.5 + 0.8 * rnd()), w * (0.5 + rnd()), o); } }
  star(p, c, size, T_ = 0.5) { const { p: q } = this; q.dot(S.crystal, p[0], p[1], p[2], 0, 0, 0, T_, size, size * 0.1, mul(c, 1.4), { pull: 0, drag: 1, floor: -99 }); q.dot(S.glow, p[0], p[1], p[2], 0, 0, 0, T_ * 0.8, size * 0.75, size * 0.2, mul(c, 0.5), { pull: 0, drag: 1, floor: -99 }); }

  // ------------------------------------------------------------------------------------------------ snow

  // A big plain one bursts: its pieces, a crown of lumps, a wave that runs away from it.
  // One that has been hurled comes down: a crown of snow stands up round it, a wave runs out over the ground, and it rolls on through both.
  // A heavy one: the ground cracks open under it, the shock runs out through the snow in rings, and everything loose hops.
  quake(e) {
    const { p, b, g } = this, [x, , z] = e.p, r = e.r, hard = clamp01(e.v / 20), G = [x, this.floor(x, z), z], R = (4 + r * 4.4) * (0.6 + 0.4 * hard);
    b.glow(G, { R: R * 0.66, kind: GLOW.cracks, T: 1.5, c: VIOLET, k: 1.7, grow: 0.14 }); this.g.snow.press(8, x, z, R * 0.6, 0.14, 0.16, rnd() * TAU);
    for (let i = 0; i < 3; i++) this.surge(G, { from: r * 0.9, R: R * (0.75 + i * 0.4), h: (0.34 + r * 0.13) * (1 - i * 0.27), T: 0.5 + i * 0.26, kind: WAVE.snow, wait: i * 0.09 });
    // The snow jumps where the shock passes: nearer ones higher.
    const n = Math.round((9 + r * 4) * this.few()), at = [...e.p], RINGS = 7;
    for (let k = 0; k < RINGS; k++) this.later(0.03 + k * 0.055, () => {
      const f = (k + 0.5) / RINGS, d = r + (R * 1.35 - r) * f, m = Math.round(n * (0.6 + f)), v = (4.6 - 2.6 * f) * (0.7 + 0.3 * hard);
      for (let i = 0; i < m; i++) { const a = ((i + rnd()) / m) * TAU, q = d + r2(R * 0.16), X = at[0] + Math.cos(a) * q, Z = at[2] + Math.sin(a) * q; if (!this.dry(X, Z)) continue; const s = (0.05 + rnd() * rnd() * 0.17) * (1.2 - 0.4 * f); p.bit(p.lump, C.snow, X, this.floor(X, Z) + 0.05, Z, Math.cos(a) * 0.9 + r2(0.6), v * (0.6 + rnd() * 0.6), Math.sin(a) * 0.9 + r2(0.6), s, 1.6 + rnd() * 1.4, WHITE, 5); }
    });
    g.trees(G, R * 2.4); this.cam.boom(e.p, 0.22 + r * 0.12); this.fx.wave([x, G[1] + 0.4, z], R * 0.9, 0.7 + hard * 0.4, 0.4);
    this.s.play('stomp', { p: e.p, v: 0.95, rate: 0.6, ref: 42, wet: 0.4 }); this.s.play('hit_big', { p: e.p, v: 0.8, rate: 0.56, ref: 42, wet: 0.4, gap: 0.1 });
  }
  strike(e) {
    const { s } = this, [x, y, z] = e.p, r = e.r, h = clamp01((e.v - 11) / 16), l = Math.hypot(...e.d) + 1e-3, d = [e.d[0] / l, 0, e.d[1] / l];
    this.spout([x, y + 0.1, z], (16 + r * 18) * (0.45 + h), 4.5 + r * 1.8 + h * 5.5, 0.08 + r * 0.05, { r: r * 0.95, d: mul(d, 0.45) });
    this.surge([x, 0, z], { from: r * 0.8, R: r * 2.5 + 1.2 + h * 4.5, h: 0.12 + r * 0.13 + h * 0.12, T: 0.55 + r * 0.12 + h * 0.15 });
    this.g.fx.wave([x, y + r * 0.4, z], r * 2.6 + 1 + h * 4, 0.45 + h * 0.5, 0.4 + h * 0.15);
    s.play('hit_big', { p: e.p, v: clamp(0.5 + r * 0.2 + h * 0.4, 0, 1.2), rate: 0.92 - r * 0.06 - h * 0.1, ref: 34, wet: 0.3 }); this.cam.boom(e.p, 0.12 + r * 0.09 + h * 0.16);
    if (h > 0.45 && r > 1 && this.near(e.p) < 40) this.g.hitch(0.05);
  }
  snow(e) {
    const { p, s, b } = this, [x, y, z] = e.p, r = e.r, hard = clamp01(e.v / 18), ice = e.k === K.ice, fl = this.floor(x, z), low = y - fl < r * 2.1;
    const q = this.pieces(e.p, { k: 4.5 + e.v * 0.28 + r * 1.2, life: 4.2 + r * 0.5, inner: ice ? 0.2 : 0.42, heat: ice ? 1 : 0.4, cool: 0.8 }), d = q ? mul(q.v, 1 / (Math.hypot(...q.v) || 1)) : [0, 0, 0], out = low ? [d[0], 0, d[2]] : [-d[0], 0.2, -d[2]];
    if (ice) { this.iceBreaks(e, q, low); return; }
    this.spout([x, low ? fl + 0.1 : y, z], 14 + r * 20, 4.5 + r * 2.4 + hard * 5, 0.09 + r * 0.055, { r: r * 0.5, d: mul(out, 0.5 * hard) });
    p.dens = this.few(); p.burst(x, y, z, r * (0.7 + hard * 0.3), { n: 5 + r * 5, lumps: 16 + r * 20, glints: 18 + r * 12, speed: 0.95 + hard * 0.5 }); p.dens = p.quality;
    if (low) this.surge([x, 0, z], { from: r * 0.6, R: r * 3.1 + 1 + hard * 1.5, h: 0.14 + r * 0.15, T: 0.55 + r * 0.14 });
    this.g.react.puffs(10 + r * 6); this.g.traces.burst(e);
    if (r > 0.75) { s.play('hit_big', { p: e.p, v: clamp(0.45 + r * 0.3, 0, 1.1), rate: clamp(1.28 - r * 0.13, 0.75, 1.2), ref: 30, wet: 0.25 * r }); this.fx.wave(e.p, r * 3.2, 0.6 + hard * 0.5, 0.45); } else s.play('hit_snow', { p: e.p, v: 0.9, rate: 0.85 });
    this.cam.boom(e.p, 0.14 + r * 0.15 * (0.5 + hard)); if (hard > 0.5 && r > 1 && this.near(e.p) < 45) this.g.hitch(0.05); void b;
  }

  // Ice: the splash freezes in the air, stands for a moment and falls down in splinters.
  iceBreaks(e, q, low) {
    const { p, s, b } = this, [x, y, z] = e.p, r = e.r, fl = this.floor(x, z), d = q ? mul(q.v, -1 / (Math.hypot(...q.v) || 1)) : [0, 1, 0];
    this.shards(e.p, 16 + r * 20, 7 + r * 3 + e.v * 0.25, 0.28 + r * 0.24, low ? {} : { d }); this.fx.flash(e.p, mul(COLD, 9 + r * 5), 7 + r * 5, 0.5); this.star(e.p, COLD, 1.6 + r * 1.4);
    b.front(e.p, { R: r * 2.6 + 1, T: 0.3, kind: FRONT.frost, k: 0.8, from: r * 0.5 }); p.chips(x, y, z, 10 + r * 10, WHITE, { kind: C.ice, speed: 1.7, size: 1 + r * 0.4 });
    if (low) { const G = [x, fl, z]; this.crown(G, r * 0.7, r * 1.9 + 0.5, 12 + r * 9, r * 1.25 + 0.5, { hold: 2.6, vary: 0.7, v: 2.4 }); b.glow(G, { R: r * 3 + 1.4, kind: GLOW.cracks, T: 1.5, c: COLD, k: 1.3, grow: 0.22 }); this.surge(G, { from: r * 0.6, R: r * 2.8 + 1, h: 0.1 + r * 0.11, T: 0.5 + r * 0.12, kind: WAVE.ice, hot: 0.8 }); }
    else { // against a wall a star of ice stands out of it, then falls
      const u = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], a = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], l = Math.hypot(...a), t = mul(a, 1 / l), c = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]], n = Math.round((14 + r * 12) * (0.5 + 0.5 * p.quality)), G = [x - d[0] * r * 0.8, y - d[1] * r * 0.8, z - d[2] * r * 0.8];
      for (let i = 0; i < n; i++) { const w = Math.sqrt((i + 0.5) / n), h = i * 2.39996 + r2(0.4), D = w * r * 1.7, L = r * (1.7 - w * 0.7) * (0.55 + 0.7 * rnd()), ax = [0, 1, 2].map((k) => d[k] + (t[k] * Math.cos(h) + c[k] * Math.sin(h)) * (0.1 + w * 1.25)); b.crystal([0, 1, 2].map((k) => G[k] + (t[k] * Math.cos(h) + c[k] * Math.sin(h)) * D), ax, L, L * (0.10 + rnd() * 0.05), { grow: 0.1, wait: w * 0.09 + rnd() * 0.04, hold: 1.5 + rnd() * 1.1, life: 6, light: 1.2, v: [d[0] * 2 + r2(1.6), 0.6, d[2] * 2 + r2(1.6)] }); }
    }
    this.g.traces.burst(e); s.play('ice_break', { p: e.p, v: 0.8, rate: 1 - r * 0.08, wet: 0.3 }); s.play('hit_big', { p: e.p, v: clamp(0.4 + r * 0.25, 0, 1), rate: 1.1, ref: 30 }); s.play('ice_grow', { p: e.p, v: 0.35 + r * 0.1, rate: 1.3 }); this.cam.boom(e.p, 0.16 + r * 0.14); if (r > 1) this.g.hitch(0.05);
  }

  // It leaps on, and where it struck a crown of crystals shoots up.
  iceHop(e) {
    const { s, b, fx } = this, [x, y, z] = e.p, r = e.r, G = [x, y, z], up = [x, y + r * 0.5, z];
    fx.flash([x, y + 1, z], mul(COLD, 11 + r * 6), 8 + r * 5, 0.5); this.star(up, COLD, 1.4 + r, 0.35); b.front(G, { R: r * 3.6 + 2, T: 0.34, kind: FRONT.frost, k: 0.9, from: r * 0.5 });
    this.crown(G, r * 0.5, r * 2.3 + 0.8, 15 + r * 12, r * (0.72 + e.n * 0.22) + 0.45, { hold: 0.8, vary: 0.5, v: 2.6, run: 0.16, grow: 0.11, light: 1.2 });
    b.glow(G, { R: r * 4.2 + 2, kind: GLOW.frost, T: 2.6, c: COLD, k: 1.1, grow: 0.24 }); this.surge(G, { from: r * 0.6, R: r * 3.6 + 1.6, h: 0.16 + r * 0.15, T: 0.66 + r * 0.14, kind: WAVE.ice, hot: 0.9 });
    this.shards(up, 9 + r * 10, 7.5 + r * 2.6, 0.2 + r * 0.16, { d: [e.d[0] * 0.5, 0.9, e.d[1] * 0.5] }); if (this.dry(x, z)) this.g.traces.flowers(x, z, r * 2.6 + 1, 5);
    s.play('hit_big', { p: e.p, v: clamp(0.4 + r * 0.22, 0, 1), rate: 1.25, ref: 30 }); s.play('ice_grow', { p: e.p, v: 0.55 + r * 0.1, rate: 1.15 + e.n * 0.12, wet: 0.3 }); s.play('ice_break', { p: e.p, v: 0.35, rate: 1.4 }); this.cam.boom(e.p, 0.12 + r * 0.11);
  }
  // The splinters of the last leap: they fly on in a fan, stick in the snow and stand there like arrows.
  hail(e) {
    const { p, b } = this, [x, y, z] = e.p, r = e.r, a0 = Math.atan2(e.d[0], e.d[1]), n = Math.round((16 + r * 15) * (0.5 + 0.5 * p.quality));
    for (let i = 0; i < n; i++) {
      const a = a0 + r2(1) * 0.62 * (0.35 + rnd()), D = 3 + r + rnd() * (8 + r * 3), ex = x + Math.sin(a) * D, ez = z + Math.cos(a) * D, ey = this.floor(ex, ez), t = 0.05 + D / 36, L = (0.35 + 0.65 * rnd()) * (0.7 + r * 0.45), el = 0.6 + rnd() * 0.6, ax = [-Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el)];
      p.streak(null, 0, x, y, z, (ex - x) / t, (ey - y) / t + 6.5 * t, (ez - z) / t, 0.12 + r * 0.05, t, { w: 0.05 + r * 0.02, T: 0.09, k: T.ice, a: 1, wob: 0 });
      b.crystal([ex - ax[0] * L * 0.3, ey - ax[1] * L * 0.3, ez - ax[2] * L * 0.3], ax, L, L * (0.09 + rnd() * 0.05), { grow: 0.05, wait: t, hold: 2.6 + rnd() * 2.2, life: 8, light: 1.1, v: [r2(1.2), 0.8, r2(1.2)] });
      if (i % 3 === 0) this.later(t, () => { p.chips(ex, ey + 0.1, ez, 2, WHITE, { kind: C.ice, up: 1.2 }); if (this.dry(ex, ez)) this.g.traces.flower(ex, ez, 0.5 + rnd() * 0.5); this.s.play('ice_break', { p: [ex, ey, ez], v: 0.16, rate: 1.7 + rnd() * 0.5, gap: 0.04 }); });
    }
  }

  // A small icicle: a star of crystals grows out of what it has hit.
  icePrick(e, n) {
    const [x, y, z] = e.p, u = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], a = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], l = Math.hypot(...a), t = mul(a, 1 / l), c = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    for (let i = 0; i < 7; i++) { const q = (i / 7) * TAU + r2(0.5), w = i ? 0.75 + rnd() * 0.5 : 0.1, ax = [0, 1, 2].map((k) => n[k] + (t[k] * Math.cos(q) + c[k] * Math.sin(q)) * w), L = 0.28 + rnd() * 0.32; this.b.crystal([x - n[0] * 0.06, y - n[1] * 0.06, z - n[2] * 0.06], ax, L, L * 0.13, { grow: 0.09, hold: 1.1 + rnd() * 0.8, v: [n[0] * 1.2 + r2(1), 0.4, n[2] * 1.2 + r2(1)], life: 3.6, light: 1 }); }
    this.shards(e.p, 5, 7, 0.16, { d: n }); this.star(e.p, COLD, 0.8, 0.3); this.fx.flash(e.p, mul(COLD, 5), 5, 0.22);
  }

  // ------------------------------------------------------------------------------------------------ fire

  fire(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, big = clamp01(R / 9), fl = this.floor(x, z), low = y - fl < R * 0.8, dry = this.dry(x, z), at = [x, y, z], few = this.few(); if (low) p.hot(x, z, R * 0.8, R < 4 ? 1.8 : 3 + R);
    const q = this.pieces(at, { k: 6 + R * 1.25, life: 4.4 + big * 2, inner: 0.5, heat: 1.6, cool: 0.42, hot: 1 });
    fx.boom([x, y + R * 0.16, z], R * 0.72, 0, 0.62 + big * 0.14); fx.flash([x, y + 0.7, z], mul(FIRE, 12 + R * 4.5), 9 + R * 4.4, 0.55 + big * 0.35, 0.04); fx.wave(at, R * 2.5, 0.9 + big * 0.8, 0.5);
    b.front(at, { R: R * 1.75, T: 0.26 + big * 0.14, k: 1.1, kind: FRONT.fire, from: R * 0.2 }); if (R > 4) this.rays(at, 10 + R, R * 1.5, 0.16 + R * 0.05, { up: low, T: 0.28, c: [1, 0.5, 0.18], k: 1.1, from: R * 0.15 });
    this.coals([x, Math.max(y, fl + 0.2), z], 4 + R * 2.1, 5 + R * 1.5, 0.05 + R * 0.013, q && !low ? { d: mul(q.v, -1 / (Math.hypot(...q.v) || 1)) } : {});
    p.sparks(x, y, z, (16 + R * 9) * few, [12, 4.6, 1.1], { speed: 9 + R * 2.4, size: 0.04, drag: 1.3, life: 1.2 });
    if (low) {
      const G = [x, fl, z]; this.surge(G, { from: R * 0.3, R: R * 2.35 + 1.5, h: 0.12 + R * 0.075, T: 0.62 + R * 0.075, kind: WAVE.fire, hot: 1.25 }); this.spout(G, 5 + R * 3, 5 + R * 1.2, 0.05 + R * 0.014, { r: R * 0.25 });
      b.glow(G, { R: R * 0.95, kind: GLOW.coals, T: R < 4 ? 9 : 30 + R * 1.6, k: 1 }); if (R > 4) b.glow(G, { R: R * 1.75, kind: GLOW.cracks, T: 1.5, c: [1, 0.36, 0.07], k: 1.1, grow: 0.22 });
      if (dry) g.traces.scorch(x, z, R * 0.8, false); else p.chips(x, fl, z, 16, WHITE, { kind: C.ice });
    }
    g.react.puffs(12 + R * 3); s.play('explode', { p: at, v: clamp(0.35 + R * 0.1, 0.4, 1.15), rate: clamp(1.35 - R * 0.06, 0.8, 1.3), gap: 0.06, ref: 34, wet: 0.5 }); if (R > 4) s.dip(0.5);
    this.cam.boom(at, 0.16 + R * 0.06); if (this.near(at) < 70) this.cam.punch(1 + big * 7); if (R > 3.5 && this.near(at) < 60) g.hitch(0.04 + big * 0.035); g.trees(at, R * 3);
  }

  // Blue fire: it does not blow up, it takes hold. Tongues of it run out over the ground; the stones do the rest.
  blueFire(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, fl = this.floor(x, z), low = y - fl < 3.5, at = [x, y, z], q = this.pieces(at, { k: 10, life: 4.4, inner: 0.45, heat: 1.5, cool: 0.5, hot: 1 }), r = q ? q.r : 0.5, R = 3 + r * 2.2;
    fx.boom([x, y + 0.5, z], R * 0.70, 1, 0.72); fx.flash([x, y + 0.6, z], mul(BLUE, 22 + r * 12), 12 + R * 2.5, 0.8, 0.04); fx.wave(at, R * 2.4, 1.1, 0.5); b.front(at, { R: R * 1.5, T: 0.32, k: 1.1, kind: FRONT.blue, from: 0.5 });
    this.coals([x, Math.max(y, fl + 0.2), z], 8 + r * 8, 8 + r * 3, 0.06 + r * 0.02, { blue: true, d: q && !low ? mul(q.v, -1 / (Math.hypot(...q.v) || 1)) : [0, 0, 0] }); p.sparks(x, y, z, 34 * this.few(), [2, 6, 12], { speed: 12, size: 0.04, drag: 1.3, life: 1.2 });
    if (low) { const G = [x, fl, z]; const seed = rnd(), turn = rnd() * TAU; b.glow(G, { R: R * 2.1, kind: GLOW.cracks, T: 2.6, c: [0.10, 0.42, 1.2], k: 2, grow: 0.5, seed, turn }); b.glow(G, { R: R * 2.1, kind: GLOW.cracks, T: 34, c: [0.08, 0.40, 1.2], k: 0.8, grow: 0.5, seed, turn }); this.crown(G, 0.5, R * 0.85, 9 + r * 7, 0.9 + r * 0.6, { wait: 0.35, run: 0.5, grow: 0.5, hold: 99, life: 44, light: 7, lean: 0.12 }); b.glow(G, { R: R * 1.8, kind: GLOW.frost, T: 1.6, c: [0.2, 0.55, 1.2], k: 1, grow: 0.5 }); this.surge(G, { from: 0.6, R: R * 2.1, h: 0.2 + r * 0.12, T: 0.8, kind: WAVE.ice, hot: 1.4 }); this.crown(G, 0.8, R * 0.8, 10 + r * 7, 0.7 + r * 0.4, { hold: 1.5, vary: 0.6, v: 4 }); if (this.dry(x, z)) g.traces.scorch(x, z, R, true); }
    else if (y - fl < 9) this.later(1.5, () => { const G = [x, this.floor(x, z), z], c = [0.08, 0.40, 1.2]; b.glow(G, { R: R * 1.8, kind: GLOW.cracks, T: 34, c, k: 1, grow: 0.7 }); b.glow(G, { R: R * 1.7, kind: GLOW.frost, T: 1.6, c: [0.2, 0.55, 1.2], k: 1, grow: 0.6 }); this.crown(G, 0.8, R * 1.05, 10 + r * 7, 0.9 + r * 0.6, { run: 0.5, grow: 0.5, hold: 99, life: 44, light: 7, lean: 0.12 }); if (this.dry(x, z)) g.traces.scorch(x, z, R, true); }); // from a wall or a roof it runs down into the ground
    s.play('explode', { p: at, v: 0.75, rate: 1.25, gap: 0.06, ref: 34, wet: 0.5 }); s.play('freeze', { p: at, v: 0.8 }); s.play('fire_whoosh', { p: at, v: 0.6, rate: 0.8 }); this.cam.boom(at, 0.34); this.cam.punch(3); g.hitch(0.05); g.trees(at, R * 3);
  }
  // It leaps from one stone to the next.
  leap(e) { const [a, c] = [e.a, e.b], d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], t = 0.16, k = 0.12, g = 13, m = (1 - Math.exp(-k * t)) / k; this.p.tail.put(this.p.now, a[0], a[1], a[2], d[0] / m, (d[1] + g / k * t) / m - g / k + 0, d[2] / m, 0.42, 0.09, 0.2, rnd(), T.blue, 1, 1, 1, 1, k, g, 0.12, t); if (rnd() < 0.3) this.p.sparks(c[0], c[1], c[2], 2, [2, 6, 12], { speed: 3, life: 0.6 }); }

  // ----------------------------------------------------------------------------- from one small one to the next

  // Fire springs over, blue fire too; frost runs along the ground, and a trail of it stays behind.
  pass(e) {
    const { p, g, b, s, fx } = this, [x, y, z] = e.p, [X, Y, Z] = e.to, dx = X - x, dz = Z - z, l = Math.hypot(dx, dz) + 0.01, ux = dx / l, uz = dz / l, n = Math.max(2, Math.ceil(l / 0.42)), blue = e.k === K.frostfire;
    if (e.k !== K.ice) {
      const t = 0.15, k = 0.12, G = 13, m = (1 - Math.exp(-k * t)) / k; // two tongues, side by side, that meet where they come down
      for (let i = -1; i < 2; i += 2) { const o = i * 0.14; p.tail.put(p.now, x - uz * o, y + 0.12, z + ux * o, (dx + uz * o) / m, (Y - y + (G / k) * t) / m - G / k, (dz - ux * o) / m, t + 0.34, 0.22, 0.32, rnd(), blue ? T.blue : T.fire, 1, 1, 1, 1, k, G, 0.16, t); }
      for (let i = 1; i < n; i++) this.later((i / n) * t, () => { const f = i / n, a = x + dx * f + r2(0.2), c = z + dz * f + r2(0.2), h = this.floor(a, c); p.puff(blue ? P.blue : P.flame, a, h + 0.08, c, ux * 0.8, 0.8, uz * 0.8, 0.4 + rnd() * 0.25, 0.17 + rnd() * 0.10, 0.06, { a: 0.95, pull: -1.6, drag: 1.6 }); if (this.dry(a, c)) g.snow.mark(blue ? 1 : 3, a, c, 0.24 + rnd() * 0.14, 0.8, 0.4); });
      this.later(t, () => { p.sparks(X, Y, Z, 9, blue ? [2, 6, 12] : [12, 4.6, 1.1], { speed: 4.5, life: 0.7, dir: [ux * 0.5, 0.2, uz * 0.5] }); fx.flash([X, Y + 0.2, Z], mul(blue ? BLUE : FIRE, 7), 4.5, 0.3); });
      s.play('fire_whoosh', { p: e.p, v: 0.42, rate: blue ? 1.15 : 1.45, gap: 0.05, ref: 20 }); return;
    }
    for (let i = 0; i <= n; i++) this.later((i / n) * 0.15, () => {
      const f = i / n, wide = 0.55 + 0.35 * f;
      for (let q = -1; q < 2; q++) {
        const o = q * wide * (0.5 + rnd() * 0.35), a = x + dx * f - uz * o, c = z + dz * f + ux * o, h = this.floor(a, c); if (q === 0) { if (this.dry(a, c)) g.snow.mark(1, a, c, wide + 0.35, 0.85, 0.45); if (i % 3 === 1) g.traces.flower(a, c, wide * 1.1); }
        const L = (0.16 + rnd() * 0.22) * (q ? 1 : 0.7); b.crystal([a, h - 0.05, c], [ux * 0.7 - uz * q * 0.5 + r2(0.3), 1, uz * 0.7 + ux * q * 0.5 + r2(0.3)], L, L * (0.12 + rnd() * 0.06), { grow: 0.09, hold: 3.6 + rnd() * 1.4, life: 6, light: 0.9 });
      }
      const a = x + dx * f, c = z + dz * f; p.dot(S.crystal, a, this.floor(a, c) + 0.12, c, ux * 2 + r2(1), 0.9 + rnd(), uz * 2 + r2(1), 0.7, 0.09, 0.02, [1.8, 2.8, 3.4], { drag: 2, pull: 1.4 });
    });
    this.later(0.13, () => { b.glow([X, this.floor(X, Z), Z], { R: 1.7, kind: GLOW.frost, T: 0.9, c: COLD, k: 1.2, grow: 0.22 }); fx.flash([X, Y + 0.2, Z], mul(COLD, 5), 4, 0.3); s.play('ice_grow', { p: e.to, v: 0.3, rate: 1.5 + rnd() * 0.3, gap: 0.05, ref: 20 }); });
  }
  // One that has caught fire, and one that turns to glass.
  caught(e, blue) {
    const [x, y, z] = e.p; this.p.sparks(x, y, z, 10, blue ? [2, 6, 12] : [12, 4.6, 1.1], { speed: 4, life: 0.8 }); this.fx.flash([x, y + 0.2, z], mul(blue ? BLUE : FIRE, 6), 4, 0.3);
    if (blue) { const G = [x, this.floor(x, z), z]; this.b.glow(G, { R: 1.5, kind: GLOW.cracks, T: 1.6, c: [0.10, 0.42, 1.2], k: 1.6, grow: 0.3 }); this.crown(G, 0.3, 0.75, 6, 0.4, { hold: 1.1, vary: 0.3, v: 2, lean: 0.4 }); this.s.play('ice_grow', { p: e.p, v: 0.4, rate: 1.35, gap: 0.05, ref: 20 }); } else this.s.play('cinder_hop', { p: e.p, v: 0.6, rate: 1.6, gap: 0.04 });
  }
  // What goes on burning on the ground: a low wreath of small clear flames round the dark, wet place, and a few inside it. One looks over it and through it.
  patch(e) {
    const { p } = this, [x, , z] = e.p, r = e.r, s0 = rnd() * TAU, W = (a) => r * (0.88 + 0.09 * Math.sin(a * 3 + s0) + 0.05 * Math.sin(a * 7 + s0 * 3)), y = this.floor(x, z); let last = this.g.clock, n = 0;
    this.run(e.T, (f, L) => {
      const now = this.g.clock, k = smooth(0, 0.07, f) * smooth(1, 0.72, f), dt = clamp(now - last, 0, 0.05); last = now; const far = this.near([x, y, z]);
      n += dt * (14 + r * 34) * (0.5 + 0.5 * p.quality) * clamp(26 / (far + 6), 0.3, 1);
      while (n > 1) { n--; const inside = rnd() < 0.16, a = rnd() * TAU, d = inside ? Math.sqrt(rnd()) * r * 0.7 : W(a) + r2(0.16), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, s = (0.31 + rnd() * rnd() * 0.30) * (0.55 + 0.45 * k) * (inside ? 0.7 : 1); p.puff(P.flame, X, this.floor(X, Z) + 0.03, Z, r2(0.3), 0.45 + rnd() * 0.6, r2(0.3), 0.42 + rnd() * 0.28, s, s * 0.7, { a: 0.95 * k, pull: -1.2, drag: 1.6 }); if (rnd() < 0.05) p.dot(S.spark, X, this.floor(X, Z) + 0.2, Z, r2(0.8), 1.4 + rnd() * 1.4, r2(0.8), 0.9, 0.022, 0.008, [10, 3.8, 0.9], { pull: -0.8, drag: 0.9, swirl: 2 }); }
      const w = k * (0.85 + 0.15 * Math.sin(now * 19 + s0)); L.push([x, y + 0.7, z, 4 + r * 1.7, FIRE[0] * 3 * w, FIRE[1] * 3 * w, FIRE[2] * 3 * w]); this.burns = Math.max(this.burns || 0, (0.45 * k) / (1 + (far / 14) ** 1.6));
    });
  }

  // ------------------------------------------------------------------------------------------ fire and ice

  // First its cold half lets go and everything stiffens; the hot half hangs there and swells ...
  chill(e) {
    const { fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), low = y - fl < R * 0.7, G = [x, fl, z], q = g.balls.ended(e.p, 4), r = Math.max(q ? q.r : 0.2, 0.22), big = r > 0.5;
    if (big) g.shells.burst(e.p, { ...q, half: 1, k: 7 + r * 2, d: [0, 0.35, 0], floor: fl, life: 4.5, inner: 0.3, heat: 1.2 });
    fx.flash([x, y + 0.6, z], mul(COLD, 12 + R * 1.6), 8 + R * 2, 0.5); b.front(e.p, { R: R * 1.05, T: 0.42, kind: FRONT.frost, k: 1, from: r * 0.6 }); this.star(e.p, COLD, 1.5 + R * 0.25);
    const heart = big ? g.shells.add({ way: M.lift, half: 2, x, y, z, r, q: q.q, kind: K.shock, seed: q.seed, inner: 0.25, f: 1, win: 0, heat: 1, raw: 0, hot: 1, open: 0.2 }) : null, Y = low ? Math.max(y, fl + r * 1.4) : y;
    this.run(0.62, (f, L) => { const k = f * f; if (heart) { heart.y = lerp(y, Y + r * 0.7, smooth(0, 0.7, f)) + Math.sin(f * 60) * 0.02 * f; heart.x = x + Math.sin(f * 71) * 0.03 * f; heart.open = 0.2 + f * 0.8; heart.heat = 1 + k * 2.2; heart.r = r * (1 + k * 0.22); } L.push([x, y + r, z, 6 + R * (0.8 + k), FIRE[0] * (6 + 40 * k), FIRE[1] * (6 + 40 * k), FIRE[2] * (6 + 40 * k)]); }, () => { if (heart) { g.shells.drop(heart); this.heart = { ...heart }; } });
    if (low) { b.glow(G, { R: R * 1.15, kind: GLOW.frost, T: 1.3, c: COLD, k: 1.3, grow: 0.34 }); this.later(0.12, () => b.glow(G, { R: R * 1.1, kind: GLOW.cracks, T: 0.72, c: [1, 0.40, 0.08], k: 2.2, grow: 0.5 })); this.crown(G, R * 0.12, R * 0.9, 16 + R * 2.4, 0.6 + R * 0.13, { run: 0.32, hold: 0.62, vary: 0.0, v: 7 + R * 0.8, lean: 0.15, light: 1.2 }); this.surge(G, { from: 0.5, R: R * 1.1, h: 0.1 + R * 0.02, T: 0.5, kind: WAVE.ice, hot: 1 }); }
    s.play('freeze', { p: e.p, v: clamp(0.5 + R * 0.04, 0, 1), ref: 26 }); s.play('ice_grow', { p: e.p, v: 0.6, rate: 1.15 }); s.play('gravity_open', { p: e.p, v: 0.45, rate: 1.9 }); s.dip(0.45); this.cam.boom(e.p, 0.16);
  }
  // ... and then it bursts, and everything that is stiff bursts with it.
  shock(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), low = y - fl < R * 0.7, G = [x, fl, z], h = this.heart, few = this.few(1.2); this.heart = null;
    if (h) g.shells.burst([h.x, h.y, h.z], { r: h.r, q: h.q, seed: h.seed, kind: K.shock, half: 2, hot: 1, k: 13 + R * 0.5, d: [0, 0.4, 0], floor: fl, life: 4.6, inner: 0.4, heat: 2, cool: 0.45 });
    fx.boom([x, y + R * 0.12, z], R * 0.58, 0, 0.95); fx.flash([x, y + 1, z], [34, 24, 22], 12 + R * 4.4, 0.55, 0.04); fx.wave(e.p, R * 3.4, 1.7, 0.65); b.front(e.p, { R: R * 1.5, T: 0.34, kind: FRONT.fire, k: 1.2, from: R * 0.1 }); b.front(e.p, { R: R * 2.1, T: 0.46, kind: FRONT.frost, k: 1, from: R * 0.1 });
    this.rays([x, y + 0.5, z], 9, R * 1.7, 0.5, { up: low, T: 0.3, c: [1, 0.5, 0.18] }); this.rays([x, y + 0.5, z], 9, R * 1.9, 0.4, { up: low, T: 0.36, c: COLD });
    this.shards([x, y + 0.4, z], 30 + R * 5, 11 + R * 1.1, 0.34 + R * 0.05); this.shards([x, y + 0.4, z], 8 + R * 1.5, 10 + R, 0.34 + R * 0.04, { kind: CRYSTAL.ember, line: T.fire }); this.coals([x, y + 0.4, z], 6 + R * 1.3, 8 + R, 0.07 + R * 0.008);
    p.sparks(x, y, z, 50 * few, [7, 8, 10], { speed: 16 + R * 2, size: 0.045 });
    if (low) { this.surge(G, { from: R * 0.2, R: R * 2.7, h: 0.3 + R * 0.09, T: 0.9 + R * 0.05, kind: WAVE.ice, hot: 1.5 }); this.spout(G, 14 + R * 3, 8 + R * 0.9, 0.12 + R * 0.012, { r: R * 0.2 }); b.glow(G, { R: R * 1.7, kind: GLOW.cracks, T: 1.8, c: COLD, k: 1.8, grow: 0.26 }); b.glow(G, { R: R * 0.55, kind: GLOW.coals, T: 32 }); g.traces.split(x, z, R); this.crown(G, R * 0.42, R * 0.95, 9 + R * 1.3, 0.8 + R * 0.11, { wait: 0.3, run: 0.35, grow: 0.35, hold: 99, life: 46, light: 1.5, lean: 0.35 }); }
    g.react.puffs(26); s.play('explode', { p: e.p, v: 1.05, rate: 1.12, ref: 42, wet: 0.6 }); s.play('ice_break', { p: e.p, v: 0.9, rate: 0.8 }); s.play('glass', { p: e.p, v: 0.6, rate: 0.75, ref: 30 }); s.dip(0.35); this.cam.boom(e.p, 0.5 + R * 0.03); this.cam.punch(6); g.hitch(0.075); g.trees(e.p, R * 3);
  }

  // ------------------------------------------------------------------------------------------------- ice

  // Light runs through the ground first, then the spikes come up through it, the greatest last to stop.
  spikes(e) {
    const { fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), G = [x, fl, z], q = this.pieces(e.p, { k: 8, life: 4, inner: 0.2, heat: 1.1 }), r = q ? q.r : 0.3;
    b.glow(G, { R: R * 1.9, kind: GLOW.cracks, T: 2.2, c: [0.35, 0.85, 1.25], k: 2.1, grow: 0.22 }); b.glow(G, { R: R * 1.5, kind: GLOW.frost, T: 1.5, c: COLD, k: 1.2, grow: 0.36 }); b.front([x, fl + 0.3, z], { R: R * 1.25, T: 0.36, kind: FRONT.frost, k: 0.9, from: 0.4 });
    this.surge(G, { from: R * 0.25, R: R * 2.1, h: 0.16 + R * 0.05, T: 0.75, kind: WAVE.ice, hot: 1.3 }); this.crown(G, R * 0.55, R * 1.35, 16 + R * 4, 0.7 + R * 0.12, { run: 0.34, grow: 0.12, life: 23, light: 0.9 }); this.spout(G, 12 + R * 3, 6 + R * 0.9, 0.09 + R * 0.012, { r: R * 0.4 }); this.shards([x, fl + 0.5, z], 14 + R * 3, 8 + R * 0.7, 0.3 + r * 0.1);
    fx.flash([x, fl + 1.5, z], mul(COLD, 20), 8 + R * 2, 0.9); fx.wave(e.p, R * 2.2, 0.9, 0.5); this.star([x, fl + 1.2, z], COLD, 2 + R * 0.4); g.react.puffs(8);
    s.play('ice_grow', { p: e.p, v: 1, ref: 28, wet: 0.35 }); s.play('hit_big', { p: e.p, v: 0.55, rate: 1.15 }); s.play('ice_break', { p: e.p, v: 0.5, rate: 0.7, delay: 0.05 }); this.cam.boom(e.p, 0.36); this.cam.punch(4); g.hitch(0.05); g.trees(e.p, R * 2);
    g.snow.press(8, x, z, R * 1.5, 0.12, 0.16, rnd() * TAU); g.traces.freeze(x, z, R * 1.5);
  }
  // One of them comes through.
  spike(e) { const [x, y, z] = e.p, h = e.h; this.spout([x, y, z], 3 + h, 3 + h * 0.8, 0.05 + h * 0.012, { r: h * 0.12 }); this.p.chips(x, y + 0.1, z, 2, WHITE, { kind: C.ice, up: 1.4 }); this.fx.flash([x, y + h * 0.4, z], mul(COLD, 3 + h), 3 + h, 0.35); this.s.play('ice_grow', { p: e.p, v: 0.16 + h * 0.03, rate: 1.75 - h * 0.1, gap: 0.05, ref: 20 }); }

  // Deep Freeze: silence. Everything is drawn into one point; then the snowflake that closed round the ball closes round the place.
  zero(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), G = [x, fl, z], at = [x, Math.max(y, fl + 0.6), z], q = g.balls.ended(e.p, 5), r = Math.max(q ? q.r : 0.3, 0.3);
    s.dip(0.8); s.play('gravity_open', { p: at, v: 0.6, rate: 1.8 }); this.cam.punch(-7); if (this.near(at) < 90) g.slow(0.5, 0.34); b.front(at, { R: R * 0.75, T: 0.29, kind: FRONT.frost, back: true, k: 1 });
    const o = q ? g.shells.add({ way: M.crush, x: at[0], y: at[1], z: at[2], r, q: q.q, seed: q.seed, kind: K.zero, hot: 1, inner: 0.05, f: 0, floor: fl, win: 0, raw: 0 }) : null;
    for (let i = 0; i < 90 * p.quality; i++) { const a = rnd() * TAU, d = R * (0.25 + 0.6 * rnd()), h = rnd() * R * 0.4, T_ = 0.27; p.dot(rnd() < 0.6 ? S.streak : S.crystal, x + Math.cos(a) * d, fl + h, z + Math.sin(a) * d, (-Math.cos(a) * d) / T_, (at[1] - fl - h) / T_, (-Math.sin(a) * d) / T_, T_, 0.03, 0.02, [1.2, 2.2, 3.2], { pull: 0, drag: 0.02, floor: -99 }); }
    this.run(0.3, (f, L) => { if (o) o.f = f; L.push([at[0], at[1], at[2], 8 + R * 0.6, 4 + 20 * f, 7 + 34 * f, 11 + 50 * f]); }, () => { if (o) g.shells.drop(o); });
    this.later(0.29, () => {
      fx.flash(at, mul(COLD, 60), 14 + R * 2.4, 0.9, 0.05); this.star(at, COLD, 5 + R * 0.3, 0.7); this.rays(at, 12, R * 1.3, 0.35, { up: true, T: 0.5, c: COLD }); g.flash(0.12); this.cam.punch(8); this.cam.boom(at, 0.55); g.hitch(0.07); fx.wave(at, R * 2.6, 2, 0.8);
      const F = (this.flake = b.flake(G, { R: R * 0.84, T: [0.52, 1.18, 1.73] })); b.glow(G, { R: R * 1.3, kind: GLOW.frost, T: 2.4, c: COLD, k: 1.5, grow: 0.6 }); b.front(at, { R: R * 1.15, T: 0.5, kind: FRONT.frost, k: 0.9, from: 0.4 }); this.surge(G, { from: 0.8, R: R * 1.4, h: 0.25 + R * 0.02, T: 0.85, kind: WAVE.ice, hot: 1.5 });
      this.crown(G, R * 0.15, R * 0.8, 24 + R * 1.5, 0.5 + R * 0.05, { run: 0.5, hold: 1.7, vary: 0.05, v: 4, lean: 0.1 }); s.play('freeze', { p: at, v: 1, ref: 40, wet: 0.5 }); s.play('ice_grow', { p: at, v: 1, rate: 0.7, ref: 40, wet: 0.5 }); s.play('hit_big', { p: at, v: 0.5, rate: 1.3, ref: 40 });
      this.run(1.73, (f, L) => { const k = smooth(0, 0.3, f); L.push([x, fl + R * 0.4 * k, z, R * 1.5, 2.2 * k + 6 * f ** 6, 4.4 * k + 11 * f ** 6, 6.5 * k + 16 * f ** 6]); });
      this.later(1.12, () => { if (F.gone) return; const top = [x, fl + R * 0.84, z]; this.star(top, [0.8, 1, 1.2], 6 + R * 0.35, 0.8); this.rays(top, 9, R * 0.7, 0.2, { T: 0.5, c: COLD }); fx.flash(top, mul(COLD, 30), R * 2, 0.5); s.play('unlock', { p: top, v: 0.5, rate: 1.5, ref: 60, wet: 0.6 }); });
    });
    g.traces.freeze(x, z, R * 0.9); g.snow.mark(1, x, z, R * 1.05, 0.8, 0.45);
  }
  zeroEnd(e) {
    const { fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), G = [x, fl, z], F = this.flake; this.flake = null; if (F && !F.gone && Math.hypot(F.x - x, F.z - z) < 2) b.breakFlake(F);
    b.front([x, fl + R * 0.3, z], { R: R * 1.5, T: 0.5, kind: FRONT.frost, k: 1.2, from: R * 0.5 }); this.surge(G, { from: R * 0.7, R: R * 2, h: 0.3 + R * 0.035, T: 1.1, kind: WAVE.snow }); this.crown(G, R * 0.1, R * 0.95, 20 + R * 1.7, 1.5 + R * 0.15, { wait: 0.12, run: 0.25, grow: 0.4, hold: 99, life: 58, light: 2.4, lean: 0.12 }); this.shards([x, fl + R * 0.35, z], 34, 13, 0.5); fx.flash([x, fl + R * 0.4, z], mul(COLD, 34), R * 3, 0.6, 0.03); fx.wave([x, fl + R * 0.4, z], R * 3, 1.6, 0.7);
    s.play('glass', { p: e.p, v: 1, rate: 0.6, ref: 60, wet: 0.7 }); s.play('ice_break', { p: e.p, v: 1, rate: 0.6, ref: 60, wet: 0.6 }); s.play('ice_break', { p: e.p, v: 0.8, rate: 0.95, ref: 60, delay: 0.12, gap: 0 }); s.play('explode', { p: e.p, v: 0.6, rate: 0.9, ref: 50 }); this.cam.boom(e.p, 0.65); this.cam.punch(6); g.hitch(0.08); g.trees(e.p, R * 2.4); g.heat(0.7);
  }

  // --------------------------------------------------------------------------------------------- gravity

  wellEnd(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, R = e.r, fl = this.floor(x, z), G = [x, fl, z], few = this.few(1.3);
    fx.flash(e.p, mul(VIOLET, 48), 20 + R * 3, 0.55, 0.04); fx.wave(e.p, R * 3.4, 2.1, 0.75); b.front(e.p, { R: R * 1.5, T: 0.5, kind: FRONT.violet, k: 1.5, from: 0.4 }); b.front(e.p, { R: R * 2.2, T: 0.6, kind: FRONT.air, k: 0.7, from: 0.4 }); this.rays(e.p, 22, R * 1.5, 0.4, { T: 0.42, c: [0.62, 0.42, 1], k: 1.4 }); this.star(e.p, [0.8, 0.65, 1.3], 7);
    for (let i = 0; i < 30 * few; i++) { const a = rnd() * TAU, h = r2(1.8), q = Math.sqrt(1 - Math.min(h * h, 0.95)), v = 12 + rnd() * 16, sz = 0.08 + rnd() * 0.16; p.streak(p.lump, C.snow, x, y, z, Math.cos(a) * q * v, h * v + 3, Math.sin(a) * q * v, sz, 3 + rnd() * 2, { w: sz * 1.1, T: 0.22 + rnd() * 0.12, k: T.violet, wob: 0.05 }); }
    p.sparks(x, y, z, 70 * few, [6, 5, 12], { speed: 26, size: 0.045, kind: S.streak, drag: 1.6 }); this.surge(G, { from: R * 0.2, R: R * 2.7, h: 0.5 + R * 0.07, T: 1.2 + R * 0.03, kind: WAVE.violet, hot: 1.3 }); this.spout(G, 20 + R * 2, 9 + R * 0.7, 0.16, { r: R * 0.2 }); b.glow(G, { R: R * 1.3, kind: GLOW.cracks, T: 1.8, c: [0.55, 0.32, 1.3], k: 1.7, grow: 0.3 }); g.traces.burstOut(x, z, R); g.react.puffs(20);
    s.play('gravity_burst', { p: e.p, v: 1.15, ref: 48, wet: 0.7 }); s.play('explode', { p: e.p, v: 0.7, rate: 0.8, ref: 40 }); s.dip(0.25); this.cam.boom(e.p, 0.75); this.cam.punch(9); g.hitch(0.09); g.heat(1); g.trees(e.p, R * 3);
  }

  // ------------------------------------------------------------------------------------- out of the sky

  comet(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, G = [x, y, z], few = 1.2 * p.quality; p.hot(x, z, 12, 12);
    g.shells.burst([x, y + 3, z], { r: 5, q: this.skyQ || [0, 0, 0, 1], seed: 0.37, kind: K.comet, hot: 1, k: 33, d: [0, 0.7, 0], floor: y, life: 9, inner: 0.52, heat: 1.25, cool: 0.24 });
    fx.boom([x, y + 4, z], 19, 0, 1.25); this.later(0.13, () => fx.boom([x + 1.5, y + 13, z - 1.5], 14, 0, 1.75)); this.later(0.34, () => fx.boom([x - 1, y + 22, z + 1], 11, 0, 1.8)); fx.flash([x, y + 8, z], [190, 84, 26], 110, 1.5, 0.1); fx.wave(G, 80, 2.8, 1.1); b.front([x, y + 1, z], { R: 46, T: 0.8, kind: FRONT.fire, k: 1.5, from: 4 }); b.front([x, y + 1, z], { R: 84, T: 1.0, kind: FRONT.air, k: 0.9, from: 4 }); this.rays([x, y + 3, z], 26, 54, 2, { up: true, T: 0.6, c: [1, 0.55, 0.2], k: 1.5, from: 3 });
    this.surge(G, { from: 6, R: 58, h: 3.1, T: 3, kind: WAVE.fire, hot: 1.5, w: 3, n: 1100, size: 2.2 }); this.spout(G, 84, 30, 0.72, { r: 6, el: 1.0, spread: 0.6, T: 0.36, a: 0.8 }); this.coals([x, y + 1, z], 62, 34, 0.40);
    p.sparks(x, y + 2, z, 200 * few, [14, 5.4, 1.3], { speed: 42, size: 0.07, drag: 0.8, life: 2.2 }); b.glow(G, { R: 14, kind: GLOW.coals, T: 80, k: 1.25 }); b.glow(G, { R: 36, kind: GLOW.cracks, T: 2.8, c: [1, 0.36, 0.07], k: 4, grow: 0.5 }); b.glow(G, { R: 17, kind: GLOW.cracks, T: 60, c: [1, 0.20, 0.02], k: 2.2, grow: 0.5 });
    g.traces.fallen(x, y, z, 21, true); g.react.puffs(60); s.play('explode', { p: G, v: 1.3, rate: 0.62, ref: 110, wet: 1, gap: 0 }); s.play('hit_big', { p: G, v: 1.1, rate: 0.6, ref: 100, wet: 0.7 }); s.dip(0.12); this.cam.boom(G, 1.6); this.cam.punch(16); g.hitch(0.12); this.later(0.02, () => g.slow(0.4, 0.5)); g.flash(0.32); g.heat(1); g.trees(G, 60);
  }

  // The moon stands in the ground it has struck. For a breath nothing happens; then light comes out of the cracks.
  moonHit(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, r = e.r, G = [x, y, z], mid = [x, y + 0.62 * r - 1.6, z];
    const o = g.shells.add({ way: M.lift, x: mid[0], y: mid[1], z: mid[2], r, q: this.skyQ || [0, 0, 0, 1], kind: K.moon, seed: 0.37, inner: 0.45, f: 1, win: 0, heat: 0, raw: 0, hot: 0.6, open: 0 }); this.moonO = o;
    fx.flash([x, y + 8, z], [30, 38, 60], 70, 0.8, 0.05); fx.wave(G, 60, 2.6, 0.9); b.front(G, { R: 52, T: 0.75, kind: FRONT.air, k: 1, from: 9 }); this.surge(G, { from: 10, R: 40, h: 2, T: 1.5, n: 800, size: 1.7 }); this.spout(G, 70, 21, 0.55, { r: 10, el: 0.8, T: 0.3, a: 0.8 }); g.traces.fallen(x, y, z, 24, false);
    b.glow(G, { R: 40, kind: GLOW.cracks, T: 2.4, c: [0.62, 0.78, 1.25], k: 2.4, grow: 0.62 }); s.play('hit_big', { p: G, v: 1.4, rate: 0.45, ref: 130, wet: 1, gap: 0 }); s.play('collapse', { p: G, v: 1, rate: 0.75, ref: 90 }); s.dip(0.15); for (let i = 0; i < 6; i++) s.play('ice_break', { p: G, v: 0.4 + i * 0.1, rate: 0.42 + i * 0.05, ref: 90, delay: 0.12 + 0.42 * (i / 6) ** 0.8, gap: 0, wet: 0.5 });
    this.cam.boom(G, 1.6); this.cam.punch(12); g.hitch(0.12); g.trees(G, 60);
    this.run(0.7, (f, L) => { const k = f * f; o.open = smooth(0.05, 1, f) * 1.1; o.heat = 0.2 + k * 3; o.x = mid[0] + Math.sin(f * 90) * 0.06 * f; L.push([mid[0], mid[1], mid[2], 40, 10 + 60 * k, 13 + 74 * k, 20 + 110 * k]); this.cam.add(0.012); if (rnd() < 0.5) this.rays(mid, 1, r * 1.6 + 8 * k, 0.5 + k, { up: true, T: 0.35, from: r * 0.9, c: [0.75, 0.88, 1.2], k: 0.8 + k }); });
    this.g.react.puffs(20);
  }
  moonfall(e) {
    const { p, fx, b, s, g } = this, [x, y, z] = e.p, r = e.r, G = [x, y, z], o = this.moonO, mid = o ? [o.x, o.y, o.z] : [x, y + 3, z], few = 1.3 * p.quality; if (o) { g.shells.drop(o); this.moonO = null; }
    g.shells.burst(mid, { r, q: o ? o.q : [0, 0, 0, 1], seed: 0.37, kind: K.moon, hot: 0.6, k: 19, d: [0, 0.5, 0], floor: y, life: 8, inner: 0.5, heat: 3, cool: 0.6 });
    fx.flash([x, y + 8, z], [80, 98, 150], 100, 1.3, 0.08); fx.wave(G, 90, 3, 1.2); b.front(mid, { R: 58, T: 0.85, kind: FRONT.frost, k: 1.4, from: r * 0.7 }); b.front(mid, { R: 105, T: 1.2, kind: FRONT.air, k: 1, from: r }); this.rays(mid, 30, 64, 2.4, { up: true, T: 0.6, c: [0.72, 0.86, 1.2], k: 1.5, from: 3 }); this.star(mid, [0.9, 1.05, 1.4], 22, 0.6);
    this.surge(G, { from: 9, R: 76, h: 4.4, T: 3.7, w: 3.9, n: 1100, size: 2.2 }); this.spout([x, y + 1, z], 110, 32, 0.75, { r: 8, el: 0.95, spread: 0.7, T: 0.4, a: 0.85 }); for (let i = 0; i < 60 * few; i++) { const a = rnd() * TAU, v = 14 + rnd() * 20, el = 0.4 + rnd() * 0.8, L = 0.8 + rnd() * 2.2, V = [Math.cos(a) * Math.cos(el) * v, Math.sin(el) * v, Math.sin(a) * Math.cos(el) * v]; b.crystal(mid, V, L, L * 0.2, { v: V, life: 5 + rnd() * 3, kind: CRYSTAL.moon, light: 1, spin: 0.7 }); }
    g.traces.moon(x, z, 16); b.glow(G, { R: 19, kind: GLOW.cracks, T: 70, c: [0.24, 0.44, 1.05], k: 1.7, grow: 0.5 });
    p.sparks(x, y + 4, z, 120 * few, [6, 7.5, 11], { speed: 40, size: 0.06, kind: S.streak, drag: 1.2 }); g.react.puffs(60);
    s.play('explode', { p: G, v: 1.3, rate: 0.5, ref: 120, wet: 0.9, gap: 0 }); s.play('hit_big', { p: G, v: 1.3, rate: 0.5, ref: 130, wet: 1, gap: 0 }); s.play('ice_break', { p: G, v: 1, rate: 0.4, ref: 110, wet: 0.8, gap: 0 }); s.dip(0.08); this.cam.boom(G, 2.2); this.cam.punch(18); g.hitch(0.14); this.later(0.02, () => g.slow(0.35, 0.6)); g.flash(0.36); g.heat(1); g.trees(G, 90);
  }
}
