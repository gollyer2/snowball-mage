// What the world does back. Every event of the simulation becomes powder, chips, light, sound and
// shaking here; everything that goes on for a while (rolling, burning, pulling) is kept up here too.
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { C, P, S, WHITE } from '../render/particles.js';
import { U } from '../render/glsl.js';
import { carveCrater, floorAt, heightAt, LAKE, overLake } from '../world/height.js';
import { K } from './spells.js';

// For each material: colour of chips, colour of dust, the sound of a knock, the sound of breaking.
const STUFF = [
  [[0.36, 0.35, 0.40], [0.62, 0.62, 0.69], 'stone', 'stone'], [[0.40, 0.16, 0.10], [0.66, 0.49, 0.43], 'stone', 'stone'], [[0.22, 0.125, 0.065], [0.56, 0.47, 0.41], 'wood', 'wood_break'],
  [[0.29, 0.17, 0.095], [0.56, 0.47, 0.41], 'wood', 'wood_break'], [[0.66, 0.62, 0.54], [0.80, 0.77, 0.72], 'stone', 'tile'], [[0.46, 0.17, 0.09], [0.66, 0.47, 0.40], 'tile', 'tile'],
  [[0.20, 0.22, 0.30], [0.52, 0.54, 0.62], 'tile', 'tile'], [[0.60, 0.78, 0.86], WHITE, 'glass', 'glass'], [[0.10, 0.10, 0.12], [0.42, 0.42, 0.47], 'metal', 'metal'],
  [[0.27, 0.15, 0.08], [0.56, 0.47, 0.41], 'wood', 'wood_break'], [[0.55, 0.41, 0.16], [0.72, 0.62, 0.42], 'hit_snow', 'hit_snow'], [WHITE, WHITE, 'hit_snow', 'hit_snow'],
  [[0.45, 0.12, 0.09], WHITE, 'hit_snow', 'hit_snow'], [[0.55, 0.80, 0.92], WHITE, 'ice_break', 'ice_break'], [[0.46, 0.31, 0.11], [0.6, 0.5, 0.4], 'bell', 'bell'],
];
const FIRE = [1, 0.45, 0.13], BLUE = [0.18, 0.5, 1], COLD = [0.55, 0.85, 1], VIOLET = [0.5, 0.35, 1];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export class React {
  constructor(game) {
    this.g = game; this.p = game.parts; this.fx = game.fx; this.snow = game.snow; this.cam = game.camera; this.s = game.sound;
    this.reset();
  }

  reset() {
    this.burning = new Map(); this.sky = []; this.wells = []; this.room = 200; this.cold = 0; this.back = 0; this.roll = 0; this.walls = []; this.trail = new Map(); this.novas = []; this.t = 0; this.chim = 0; this.haze = 0;
  }

  // A share of what may still be thrown into the air this moment, so that a falling tower does not
  // bury the picture.
  few(k = 1) { return this.p.quality * clamp(this.room / 110, 0.12, 1) * k; }
  puffs(n) { this.room -= n; }
  floor(p) { return heightAt(this.g.world.H, p[0], p[2]); }
  near(p) { const c = this.g.engine.cam.position; return Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); }

  handle(list) { for (const e of list) this[e.e]?.(e); }

  // --------------------------------------------------------------------------------------- impacts

  hit(e) {
    const { p, s } = this, [x, y, z] = e.p, n = e.n || [0, 1, 0], gy = this.floor(e.p), low = y - gy < 0.7 + e.r;
    if (e.on === -3) return;
    p.dens = this.few();
    const V = e.v || 30, d = V > 1 ? n : n;
    if (e.k === K.ice) {
      p.chips(x, y, z, 7, WHITE, { kind: C.ice, speed: 1.2, size: 0.8 }); p.burst(x, y, z, 0.28, { lumps: 2, glints: 12, dir: d }); this.fx.flash(e.p, mul(COLD, 5), 5, 0.22);
      s.play('ice_break', { p: e.p, v: 0.5, rate: 1.15 });
      if (e.on >= 0 && STUFF[e.on]) this.chipsOf(e.on, e.p, 4, d);
      if (e.on < 0) this.snow.mark(1, x, z, 1.5, 0.9);
    } else {
      p.burst(x, y, z, 0.32 + e.r * 1.5, { dir: d, n: 11, lumps: 8, glints: 9 });
      this.puffs(11);
      s.play('hit_snow', { p: e.p, v: 0.85, ref: 20 });
      if (e.on >= 0 && STUFF[e.on]) { this.chipsOf(e.on, e.p, 6, d); s.play(STUFF[e.on][2], { p: e.p, v: 0.6, ref: 18 }); }
    }
    p.dens = p.quality;
    if (low) this.snow.press(2, x, z, 0.42 + e.r * 1.3, 0.07, 0.05);
    this.cam.boom(e.p, 0.12);
    if (this.near(e.p) < 26) this.fx.wave(e.p, 0.9 + e.r, 0.35, 0.28);
    if (e.i >= 0) this.g.blocks.rattle?.(e.i, e.p);
  }

  chipsOf(m, p, n, d) {
    const [c] = STUFF[m] || STUFF[0], o = { dir: d };
    if (m === 7 || m === 13) this.p.chips(p[0], p[1], p[2], n, WHITE, { ...o, kind: C.ice, size: 0.7 });
    else if (m === 8 || m === 14) this.p.sparks(p[0], p[1], p[2], n * 2, [6, 3.2, 1.1], { ...o, speed: 7 });
    else if (m === 11) this.p.burst(p[0], p[1], p[2], 0.3, { n: 3 });
    else this.p.chips(p[0], p[1], p[2], n, c, o);
  }

  burst(e) {
    const { p, s } = this, [x, y, z] = e.p, r = e.r, hard = clamp01(e.v / 18);
    p.dens = this.few();
    const cold = e.k === K.ice;
    p.burst(x, y, z, r * (0.85 + hard * 0.35), { n: 16 + r * 15, lumps: 22 + r * 24, glints: 16 + r * 10, speed: 0.9 + hard * 0.5 });
    this.puffs(18 + r * 15);
    if (cold) p.chips(x, y, z, 14 + r * 14, WHITE, { kind: C.ice, speed: 1.6, size: 1 + r * 0.5 });
    const g = this.floor(e.p);
    if (y - g < r * 2.2) { p.ring_(x, g, z, r * 1.25, { speed: 0.8 + hard * 0.5 }); this.puffs(14 + r * 5); this.snow.press(2, x, z, r * 1.5, 0.12, 0.12); }
    p.dens = p.quality;
    if (r > 0.75) { s.play('hit_big', { p: e.p, v: clamp(0.45 + r * 0.3, 0, 1.1), rate: clamp(1.28 - r * 0.13, 0.75, 1.2), ref: 30, wet: 0.25 * r }); this.fx.wave(e.p, r * 3.2, 0.6 + hard * 0.5, 0.45); } else s.play('hit_snow', { p: e.p, v: 0.9, rate: 0.85 });
    this.cam.boom(e.p, 0.14 + r * 0.13 * (0.5 + hard));
    if (hard > 0.5 && r > 1 && this.near(e.p) < 45) this.g.hitch(0.045);
  }

  thump(e) {
    const { p, s } = this, [x, y, z] = e.p, k = clamp01(e.v / 18), ice = overLake(x, z) && y < LAKE.level + 0.3;
    p.dens = this.few();
    p.ring_(x, y, z, e.r * (0.7 + k * 0.6), { speed: 0.5 + k * 0.7 }); p.burst(x, y + 0.2, z, e.r * 0.55 * (0.6 + k), { up: 1.2, lumps: 10 + e.r * 12 });
    this.puffs(16 + e.r * 9); p.dens = p.quality;
    if (!ice) this.snow.press(2, x, z, e.r * 1.35, 0.13, 0.13); else p.chips(x, y, z, 14, WHITE, { kind: C.ice });
    s.play(e.r > 0.7 ? 'hit_big' : 'hit_snow', { p: e.p, v: clamp(0.25 + e.r * 0.25, 0.2, 1) * (0.4 + k * 0.7), rate: 1.2 - e.r * 0.1, ref: 24, wet: 0.2 });
    this.cam.boom(e.p, (0.08 + e.r * 0.11) * (0.5 + k));
  }

  plow(e) {
    const { p } = this, [x, y, z] = e.p, k = clamp01(e.v / 20), big = clamp01(e.r / 2.5);
    if (this.t - (this.lastPlow || -1) < 0.03) return;
    if (this.t - (this.lastPlow || -1) > 0.6 && e.r > 0.9 && this.near(e.p) < 50) { this.g.hitch(0.03 + big * 0.045); this.fx.wave(e.p, e.r * 3, 0.7, 0.4); this.s.play('hit_big', { p: e.p, v: 0.5 + big * 0.5, rate: 1.1 - big * 0.2, ref: 26, wet: 0.3 }); }
    this.lastPlow = this.t;
    p.dens = this.few(0.8); p.burst(x, y, z, 0.35 + e.r * 0.42, { n: 5 + e.r * 5, lumps: 6 + e.r * 6, speed: 1 + k * 0.4 }); this.puffs(8 + e.r * 5); p.dens = p.quality;
    this.cam.boom(e.p, 0.05 + big * 0.13 * (0.4 + k));
  }

  stick(e) { this.s.play((STUFF[e.m] || STUFF[0])[2], { p: e.p, v: 0.25, rate: 0.8 }); }

  bump(e) {
    const m = STUFF[e.m] || STUFF[0], size = clamp(Math.cbrt(e.s || 0.3), 0.15, 1.6), k = clamp01((e.v - 2) / 12), [x, y, z] = e.p, g = this.floor(e.p), low = y - g < size * 1.2 + 0.3;
    if (e.m === 14) this.s.play('bell', { p: e.p, v: 0.9, rate: 0.9, gap: 0.5, ref: 40, wet: 0.5 });
    else this.s.play(m[2], { p: e.p, v: (0.16 + k * 0.7) * clamp(size, 0.4, 1.3), rate: clamp(1.32 - size * 0.34, 0.7, 1.35), spread: 0.12 });
    if (e.v > 4 && this.room > 0) {
      const c = low ? mix(m[1], WHITE, 0.65) : m[1];
      for (let i = 0; i < 1 + k * 2; i++) this.p.puff(P.powder, x, y, z, (Math.random() - 0.5) * 3 * k, 0.6 + k * 1.5, (Math.random() - 0.5) * 3 * k, 0.8 + size, size * 0.35, size * (0.9 + k), { c, a: 0.35 + k * 0.4, drag: 2.4, pull: 0.5 });
      this.puffs(3);
      if (low && size > 0.4) for (let i = 0; i < 3; i++) this.p.bit(this.p.lump, C.snow, x, y, z, (Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5, 0.05 + Math.random() * 0.08, 2);
      if (e.m === 8) this.p.sparks(x, y, z, 5 * k, [6, 3, 1], { speed: 6 });
    }
    if (low && e.v > 3 && !overLake(x, z)) this.snow.press(3, x, z, size * 0.75, 0.05 + k * 0.05, 0.06 * k, Math.random() * 3);
    if (size > 0.8) this.cam.boom(e.p, 0.05 * k * size);
  }

  crack(e) {
    const m = STUFF[e.m] || STUFF[0], [x, y, z] = e.p, big = clamp01(Math.sqrt(e.n) / 16), k = clamp01(e.v / 14), g = this.floor(e.p), low = y - g < 2;
    const a = this.few(), n = Math.round((3 + big * 16) * (0.4 + k) * a), R = 0.4 + big * 2.2, c = low ? mix(m[1], WHITE, 0.45) : m[1];
    for (let i = 0; i < n; i++) { const q = Math.random() * TAU, sp = (1.5 + Math.random() * 5) * (0.5 + k) * (0.7 + big * 0.7); this.p.puff(P.powder, x + Math.cos(q) * R * 0.5, y + 0.2 + Math.random() * R * 0.5, z + Math.sin(q) * R * 0.5, Math.cos(q) * sp, 0.5 + Math.random() * 2.4, Math.sin(q) * sp, 1.4 + big * 2.2 + Math.random(), 0.35 + big * 0.5, 1 + big * 2.4, { c, a: 0.5 + big * 0.3, drag: 1.8, pull: 0.15, swirl: 1.5 }); }
    this.puffs(n);
    this.p.chips(x, y, z, (4 + big * 12) * a, m[0], { speed: 1 + k, size: 1 + big * 0.5 });
    this.s.play(m[3], { p: e.p, v: 0.4 + big * 0.5, rate: 1.1 - big * 0.35, ref: 22, wet: big * 0.4 });
    if (big > 0.45 && k > 0.35) this.s.play('hit_big', { p: e.p, v: big * 0.8, rate: 0.8, gap: 0.16, ref: 34, wet: 0.4 });
    this.cam.boom(e.p, 0.06 + big * 0.42 * k);
  }

  collapse(e) {
    const big = clamp01(Math.sqrt(e.n) / 22), gap = this.t - (this.lastFall || -9);
    if (gap > 0.7 || big > (this.lastBig || 0) + 0.2) { this.s.play('collapse', { p: e.p, v: 0.45 + big * 0.6, rate: 1.18 - big * 0.3, gap: 0.25, ref: 42, wet: 0.45 }); this.lastFall = this.t; this.lastBig = big; if (big > 0.3) this.s.dip(0.55); }
    this.cam.boom(e.p, 0.05 + big * 0.2);
    this.g.heat(big);
  }

  // A fire goes out: one breath of steam, a ring of frost, and winter comes back over the bare ground.
  hearthOut(e) {
    const g = this.g, st = g.world.structs[e.s], h = g.hearths.find((q) => q.s === st);
    if (!h || h.out) return;
    h.out = true; h.t0 = g.clock;
    const y = heightAt(g.world.H, h.x, h.z), p = [h.x, y + 1.2, h.z], q = this.p;
    this.s.play('hearth_out', { p, v: 1.1, ref: 90, wet: 0.5 }); this.s.play('steam', { p, v: 0.9, rate: 0.75, ref: 70 }); this.s.play('ice_grow', { v: 0.5, rate: 0.7, delay: 0.25 }); this.s.dip(0.3);
    for (let i = 0; i < 34; i++) { const a = Math.random() * TAU, r = Math.random() * 2.2; q.puff(P.steam, h.x + Math.cos(a) * r, y + 0.6 + Math.random() * 1.5, h.z + Math.sin(a) * r, Math.cos(a) * 2.2 * Math.random(), 5 + Math.random() * 9, Math.sin(a) * 2.2 * Math.random(), 2.6 + Math.random() * 1.6, 1.1, 4.4, { a: 0.75, drag: 1.1, pull: -0.6, swirl: 1.2 }); }
    this.novas.push({ x: h.x, y, z: h.z, t: g.clock, R: h.r + 7, T: 2.2 });
    this.fx.wave(p, 26, 1.4, 0.8); this.fx.flash(p, mul(COLD, 7), 22, 0.7); this.cam.boom(p, 0.55);
    if (this.near(p) < 70) g.slow(0.3, 0.55);
  }

  broke(e) { this.fx.flakes.drop(e.p, e.pay * 0.5, Math.ceil(Math.sqrt(e.pay) * 1.3)); this.g.stats.broken += e.n; this.g.heat(clamp01(e.n / 60) * 0.5); }

  shatter(e) {
    const m = e.m, [x, y, z] = e.p, h = e.h, size = Math.cbrt(h[0] * h[1] * h[2]) * 2, a = this.few(), ice = m !== 11;
    const n = clamp(2 + size * 7, 2, 12) * a;
    for (let i = 0; i < n; i++) { const o = [(Math.random() * 2 - 1) * h[0], (Math.random() * 2 - 1) * h[1], (Math.random() * 2 - 1) * h[2]], sp = 1.4 + Math.random() * 3.6; this.p.bit(ice ? this.p.chip : this.p.lump, ice ? C.ice : C.snow, x + o[0], y + o[1], z + o[2], (o[0] / (size + 0.1)) * sp * 2 + (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 3.4, (o[2] / (size + 0.1)) * sp * 2 + (Math.random() - 0.5) * 2.4, 0.05 + Math.random() * 0.13 * (0.6 + size), 1.8 + Math.random() * 1.6); }
    for (let i = 0; i < 3 * a; i++) this.p.dot(S.crystal, x, y, z, (Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6, 0.5 + Math.random(), 0.09, 0.02, [2.2, 2.8, 3.2], { drag: 1.4, pull: 3, swirl: 2 });
    if (this.room > 0) { this.p.puff(P.mist, x, y, z, 0, 0.5, 0, 0.8 + size * 0.5, size * 0.35, size * 1.1, { c: [0.82, 0.92, 1], a: 0.42, pull: 0.3 }); this.puffs(1.5); }
    if (m === 7) this.s.play('glass', { p: e.p, v: 0.5, ref: 16 }); else this.s.play(m === 11 ? 'hit_snow' : 'ice_break', { p: e.p, v: 0.24 + size * 0.22, rate: clamp(1.35 - size * 0.3, 0.75, 1.3), gap: 0.035, ref: 20 });
    if (size > 0.7) this.cam.boom(e.p, 0.05);
  }

  crumble(e) {
    const m = STUFF[e.m] || STUFF[0], [x, y, z] = e.p, h = e.h, size = Math.cbrt(h[0] * h[1] * h[2]) * 2, a = this.few();
    this.p.chips(x, y, z, (3 + size * 5) * a, m[0], { speed: 0.8, size: 0.8 + size * 0.4 });
    if (this.room > 0) { for (let i = 0; i < 2; i++) this.p.puff(P.powder, x, y, z, (Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2, 1 + size, size * 0.4, size * 1.3, { c: m[1], a: 0.55 }); this.puffs(2); }
    this.s.play(m[3], { p: e.p, v: 0.3, rate: 1.1 });
  }

  ash(e) {
    const [x, y, z] = e.p, a = this.few();
    this.p.sparks(x, y, z, 7 * a, [7, 2.6, 0.6], { speed: 3, pull: -1.2, drag: 1.2, swirl: 3, life: 1.8 });
    for (let i = 0; i < 2; i++) this.p.puff(P.dark, x, y, z, (Math.random() - 0.5), 1.2, (Math.random() - 0.5), 1.8, 0.3, 1.3, { c: [0.10, 0.09, 0.10], a: 0.5, pull: -0.8 });
    this.puffs(2); this.burning.delete(e.i);
  }

  // --------------------------------------------------------------------------------------- fire, ice

  boom(e) {
    const { p, fx, s } = this, [x, y, z] = e.p, R = e.r, g = this.floor(e.p), low = y - g < R * 0.8, a = this.few(1.2);
    if (e.k === K.comet) { this.cometLands(e); return; }
    const blue = e.k === K.frostfire, big = clamp01(R / 9);
    fx.boom([x, y + R * 0.12, z], R * (blue ? 1.1 : 0.86), blue ? 1 : 0, 1.0 + big * 0.9);
    fx.flash([x, y + 0.6, z], mul(blue ? BLUE : FIRE, 11 + R * 4), 9 + R * 4.2, 0.6 + big * 0.35, 0.03);
    fx.wave(e.p, R * 2.4, 0.9 + big * 0.7, 0.5);
    p.sparks(x, y, z, (24 + R * 10) * a, blue ? [2, 6, 12] : [12, 4.6, 1.1], { speed: 9 + R * 2.6, size: 0.045, drag: 1.3, life: 1.3 });
    if (!blue) for (let i = 0; i < (5 + R * 1.6) * a; i++) { const q = Math.random() * TAU, v = 1 + Math.random() * R * 0.8; p.puff(P.dark, x + Math.cos(q) * R * 0.25, y + R * 0.2, z + Math.sin(q) * R * 0.25, Math.cos(q) * v, 1.6 + Math.random() * R * 0.6, Math.sin(q) * v, 2.2 + Math.random() * 2 + big, 0.35 * R * 0.5, R * (0.42 + Math.random() * 0.25), { c: [0.13, 0.115, 0.125], a: 0.62, drag: 1.7, pull: -0.5, swirl: 1.6 }); }
    if (low) {
      p.dens = a; p.ring_(x, g, z, R * 0.55, { speed: 1.1, n: 12 + R * 5 }); p.dens = p.quality;
      for (let i = 0; i < (10 + R * 7) * a; i++) { const q = Math.random() * TAU, v = 2 + Math.random() * R * 1.4; p.bit(p.lump, C.snow, x, g + 0.2, z, Math.cos(q) * v, 3 + Math.random() * R * 1.7, Math.sin(q) * v, 0.06 + Math.random() * 0.17, 2 + Math.random() * 1.6); }
      this.snow.mark(blue ? 1 : 2, x, z, R * (blue ? 1.2 : 0.95), 0.95, 0.35); if (!blue) this.snow.mark(3, x, z, R * 1.1, 0.7);
      this.snow.press(2, x, z, R * 0.8, 0.12, 0.13);
    }
    this.puffs(20 + R * 6);
    s.play('explode', { p: e.p, v: clamp(0.35 + R * 0.1, 0.4, 1.15), rate: clamp(1.35 - R * 0.06, 0.8, 1.3), gap: 0.06, ref: 34, wet: 0.5 });
    if (blue) s.play('freeze', { p: e.p, v: 0.7 });
    if (R > 4) s.dip(0.5);
    this.cam.boom(e.p, 0.16 + R * 0.055);
    if (R > 3.5 && this.near(e.p) < 60) this.g.hitch(0.04 + big * 0.03);
    this.g.trees?.(e.p, R * 3);
  }

  steam(e) {
    if (this.room < 10) return;
    const [x, y, z] = e.p;
    for (let i = 0; i < 2; i++) this.p.puff(P.steam, x, y, z, (Math.random() - 0.5) * 2, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.2 + Math.random(), 0.2, 0.9 + e.r * 0.5, { a: 0.5, pull: -0.9 });
    this.puffs(2); this.s.play('steam', { p: e.p, v: 0.28, gap: 0.12 });
  }

  freeze(e) {
    const [x, y, z] = e.p, R = e.r, a = this.few(), g = this.floor(e.p);
    this.fx.flash([x, y + 0.5, z], mul(COLD, 7 + R * 0.8), 5 + R * 1.5, 0.6);
    for (let i = 0; i < (6 + R * 3) * a; i++) { const q = Math.random() * TAU, d = Math.sqrt(Math.random()) * R, f = d / R; this.p.puff(P.mist, x + Math.cos(q) * d, g + 0.3, z + Math.sin(q) * d, Math.cos(q) * 1.5, 0.4 + Math.random(), Math.sin(q) * 1.5, 1.4 + Math.random() * 1.4, 0.4, 1.2 + R * 0.09, { c: [0.72, 0.90, 1], a: 0.34 * (1 - f * 0.4), pull: 0.1, drag: 1.4 }); }
    for (let i = 0; i < (14 + R * 7) * a; i++) { const q = Math.random() * TAU, d = Math.random() * R; this.p.dot(S.crystal, x + Math.cos(q) * d, g + Math.random() * R * 0.5, z + Math.sin(q) * d, 0, 0.6 + Math.random(), 0, 0.8 + Math.random() * 1.4, 0.10, 0.03, [1.8, 2.8, 3.4], { drag: 1, pull: -0.3, swirl: 3 }); }
    this.puffs(6 + R * 2);
    if (y - g < R) this.snow.mark(1, x, z, R * 1.1, 1, 0.55);
    this.s.play('freeze', { p: e.p, v: clamp(0.4 + R * 0.04, 0, 1), ref: 24, gap: 0.15 });
  }

  // The frost runs outwards from the mage.
  nova(pl) { this.novas.push({ x: pl.x, y: pl.y, z: pl.z, t: this.g.clock, R: 19 }); this.fx.wave([pl.x, pl.y + 0.6, pl.z], 24, 1.6, 0.9); this.cam.add(0.4); this.s.play('ice_grow', { v: 0.8, rate: 0.8 }); this.s.play('hit_big', { v: 0.6, rate: 0.9, wet: 0.5 }); this.s.dip(0.35); }

  shock(e) {
    const { p, fx } = this, [x, y, z] = e.p, R = e.r, g = this.floor(e.p), a = this.few(1.3);
    fx.boom([x, y + R * 0.15, z], R * 1.02, 2, 1.7); fx.flash([x, y + 1, z], [17, 20, 27], 12 + R * 4, 0.5, 0.04); fx.wave(e.p, R * 3.4, 1.7, 0.65);
    p.dens = a; p.ring_(x, g, z, R * 0.8, { kind: P.steam, speed: 1.7, n: 26 + R * 5 }); p.dens = p.quality;
    p.sparks(x, y, z, 70 * a, [7, 8, 10], { speed: 16 + R * 2, size: 0.05 }); p.chips(x, y, z, 26 * a, WHITE, { kind: C.ice, speed: 3.4, up: 1.8, size: 1.5 });
    this.snow.mark(3, x, z, R, 0.7); this.snow.press(2, x, z, R * 0.8, 0.12, 0.13); this.puffs(40);
    this.s.play('explode', { p: e.p, v: 1.05, rate: 1.12, ref: 42, wet: 0.6 }); this.s.play('steam', { p: e.p, v: 0.9, ref: 30 }); this.s.play('ice_break', { p: e.p, v: 0.8, rate: 0.8 }); this.s.dip(0.35);
    this.cam.boom(e.p, 0.5 + R * 0.03); this.g.hitch(0.075);
  }

  glacier(e) {
    const [x, y, z] = e.p, R = e.r, a = this.few(1.2), g = this.floor(e.p);
    this.p.dens = a; this.p.burst(x, g + 0.3, z, R * 0.32, { up: 1.6, lumps: 34, glints: 30 }); this.p.ring_(x, g, z, R * 0.6, { speed: 0.9 }); this.p.dens = this.p.quality;
    this.p.chips(x, g + 0.4, z, 24 * a, WHITE, { kind: C.ice, speed: 1.8, up: 1.7, size: 1.3 }); this.puffs(26);
    this.s.play('ice_grow', { p: e.p, v: 1, ref: 28, wet: 0.35 }); this.s.play('hit_big', { p: e.p, v: 0.55, rate: 1.15 });
    this.fx.flash([x, y + 1.5, z], mul(COLD, 20), 8 + R * 2, 0.8); this.fx.wave(e.p, R * 2, 0.8, 0.5); this.cam.boom(e.p, 0.34);
  }

  // ------------------------------------------------------------------------------------ gravity, sky

  well(e) {
    const h = this.fx.hole(e.p, e.r, e.life); this.wells.push({ p: e.p, r: e.r, t: this.g.clock, life: e.life, h, n: 0 });
    this.s.play('gravity_open', { p: e.p, v: 1, ref: 40, wet: 0.3 }); this.s.dip(0.4); this.cam.boom(e.p, 0.2);
  }
  wellEnd(e) {
    const { p, fx } = this, [x, y, z] = e.p, R = e.r, g = this.floor(e.p), a = this.few(1.3);
    this.wells = this.wells.filter((w) => w.p[0] !== x);
    fx.flash(e.p, mul(VIOLET, 48), 20 + R * 3, 0.55, 0.04); fx.boom(e.p, R * 0.55, 2, 0.9); fx.wave(e.p, R * 3.4, 2.1, 0.75);
    p.sparks(x, y, z, 110 * a, [6, 5, 12], { speed: 26, size: 0.05, kind: S.streak, drag: 1.6 }); p.dens = a; p.ring_(x, g, z, R * 0.7, { speed: 1.6, n: 44 }); p.dens = p.quality; this.puffs(44);
    this.s.play('gravity_burst', { p: e.p, v: 1.15, ref: 48, wet: 0.7 }); this.s.play('explode', { p: e.p, v: 0.7, rate: 0.8, ref: 40 }); this.s.dip(0.25);
    this.cam.boom(e.p, 0.75); this.g.hitch(0.09); this.g.heat(1);
  }

  skyfall(e) {
    const q = { ...e, t: this.g.clock, o: { q: [0, 0, 0, 1], kind: e.k, r: 0.01, x: 0, y: 500, z: 0, seed: 0.37, hot: 0 } };
    this.sky.push(q); this.g.balls.extra.push(q.o);
    if (e.k === K.comet) this.s.play('comet', { p: e.p, v: 1, rate: this.cometLen() / e.life, spread: 0, ref: 90 }); else { this.s.play('gravity_open', { v: 0.7, rate: 0.6 }); this.s.play('boss_step', { v: 0.4, rate: 0.5, delay: 0.7 }); }
    this.s.dip(0.3);
  }
  cometLen() { const b = this.s.buf.get('comet'); return b ? b.b.duration - b.at : 4; }
  dropSky(k) { const i = this.sky.findIndex((q) => q.k === k); if (i < 0) return; const j = this.g.balls.extra.indexOf(this.sky[i].o); if (j >= 0) this.g.balls.extra.splice(j, 1); this.sky.splice(i, 1); }

  cometLands(e) {
    this.dropSky(K.comet);
    const { p, fx } = this, [x, y, z] = e.p, a = 1.2 * p.quality;
    fx.boom([x, y + 3, z], 13, 0, 2.6); fx.boom([x + 2, y + 9, z - 2], 9, 0, 3.0); fx.flash([x, y + 6, z], [190, 84, 26], 90, 1.3, 0.1); fx.wave(e.p, 60, 2.6, 1.0);
    p.sparks(x, y + 2, z, 260 * a, [14, 5.4, 1.3], { speed: 34, size: 0.07, drag: 0.9, life: 2.2 }); p.dens = a; p.ring_(x, y, z, 11, { speed: 1.9, n: 74 }); p.dens = p.quality;
    for (let i = 0; i < 26 * a; i++) { const q = Math.random() * TAU, v = 2 + Math.random() * 9; p.puff(P.dark, x + Math.cos(q) * 3, y + 2, z + Math.sin(q) * 3, Math.cos(q) * v, 4 + Math.random() * 9, Math.sin(q) * v, 3.5 + Math.random() * 3, 2, 5 + Math.random() * 3, { c: [0.12, 0.105, 0.115], a: 0.7, drag: 1.1, pull: -0.6, swirl: 2 }); }
    for (let i = 0; i < 90 * a; i++) { const q = Math.random() * TAU, v = 5 + Math.random() * 15; p.bit(p.lump, C.snow, x, y + 0.5, z, Math.cos(q) * v, 6 + Math.random() * 15, Math.sin(q) * v, 0.12 + Math.random() * 0.34, 3 + Math.random() * 2); }
    this.snow.mark(2, x, z, 15, 1, 0.3); this.snow.mark(3, x, z, 17, 0.8); this.puffs(120);
    this.s.play('explode', { p: e.p, v: 1.3, rate: 0.62, ref: 110, wet: 1, gap: 0 }); this.s.play('hit_big', { p: e.p, v: 1.1, rate: 0.6, ref: 100, wet: 0.7 }); this.s.dip(0.12);
    this.cam.boom(e.p, 1.6); this.g.hitch(0.12); this.g.flash(0.32); this.g.heat(1); this.g.trees?.(e.p, 60);
  }

  moonfall(e) {
    this.dropSky(K.moon);
    const { p, fx } = this, [x, y, z] = e.p, a = 1.3 * p.quality;
    fx.flash([x, y + 8, z], [46, 56, 86], 90, 1.4, 0.1); fx.wave(e.p, 80, 3, 1.2); fx.boom([x, y + 4, z], 17, 2, 2.8);
    p.dens = a; p.ring_(x, y, z, 14, { speed: 2.2, n: 96 }); p.burst(x, y + 2, z, 5, { n: 60, lumps: 110, glints: 90, speed: 1.4 }); p.dens = p.quality;
    for (let i = 0; i < 26 * a; i++) { const q = (i / 26) * TAU, v = 15 + Math.random() * 9; p.puff(P.powder, x + Math.cos(q) * 7, y + 1, z + Math.sin(q) * 7, Math.cos(q) * v, 1.5 + Math.random() * 3, Math.sin(q) * v, 3.6 + Math.random() * 2, 2.4, 6.5, { a: 0.85, drag: 0.95, pull: 0.2 }); }
    this.puffs(180);
    this.s.play('hit_big', { p: e.p, v: 1.4, rate: 0.45, ref: 130, wet: 1, gap: 0 }); this.s.play('explode', { p: e.p, v: 1.1, rate: 0.5, ref: 110, wet: 0.8, gap: 0 }); this.s.play('collapse', { p: e.p, v: 1, rate: 0.75, ref: 90 }); this.s.dip(0.08);
    this.cam.boom(e.p, 2.2); this.g.hitch(0.16); this.g.flash(0.42); this.g.heat(1); this.g.trees?.(e.p, 90);
  }

  // Far things from the sky are shown nearer and smaller by the same amount, so that they pass in
  // front of the mountains and never through them.
  fore(o, c) { const x = o.x - c.x, y = o.y - c.y, z = o.z - c.z, k = Math.min(1, 125 / Math.hypot(x, y, z)); o.x = c.x + x * k; o.y = c.y + y * k; o.z = c.z + z * k; o.r *= k; }

  avalanche(e) {
    this.walls.push({ t: this.g.clock, x: e.p[0], z: e.p[2], d: e.d }); this.s.play('hit_big', { v: 0.9, rate: 0.7, wet: 0.7 }); this.s.play('collapse', { v: 0.6, rate: 1.25 }); this.s.dip(0.3); this.cam.add(0.55);
  }

  crater(e) {
    const [x, z] = e.p, H = this.g.world.H;
    this.g.pits.push([+x.toFixed(2), +z.toFixed(2), +e.r.toFixed(2), +e.d.toFixed(3)]); carveCrater(H, x, z, +e.r.toFixed(2), +e.d.toFixed(3), 1); this.g.terrain.touched();
    this.snow.press(2, x, z, e.r * 1.05, 0.13, 0.16);
    const y = heightAt(H, x, z), a = this.few();
    for (let i = 0; i < clamp(e.r * 9, 6, 60) * a; i++) { const q = Math.random() * TAU, v = 1.5 + Math.random() * e.r * 1.6; this.p.bit(this.p.lump, C.snow, x + Math.cos(q) * e.r * 0.4, y + 0.3, z + Math.sin(q) * e.r * 0.4, Math.cos(q) * v, 2.5 + Math.random() * e.r * 1.5, Math.sin(q) * v, 0.07 + Math.random() * 0.06 * (2 + e.r), 2.4); }
  }
  icecrack(e) { this.p.chips(e.p[0], e.p[1], e.p[2], 20, WHITE, { kind: C.ice, speed: 1.6, up: 1.4 }); this.snow.mark(1, e.p[0], e.p[2], e.r * 1.4, 0.9, 0.2); this.s.play('ice_break', { p: e.p, v: 0.8, rate: 0.6, wet: 0.4 }); }

  // ---------------------------------------------------------------------------------------------- time

  timeStop(e) { this.s.play('time_stop', { v: 1, clear: true, spread: 0 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 60, 2.4, 1.1); this.cam.add(0.2); this.g.stopped = true; this.fx.fall.still = true; }
  timeGo() { this.s.play('time_go', { v: 1, clear: true, spread: 0 }); const p = this.g.pl; this.fx.wave([p.x, p.y + 1, p.z], 60, 2.2, 0.8); this.g.stopped = false; this.fx.fall.still = false; this.cam.add(0.25); }
  rewind(e) { this.s.play('rewind', { v: 1, clear: true, spread: 0, rate: 1.25 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 60, 1.8, 1.2); this.g.reversed = true; this.burning.clear(); }
  rewound(e) { this.g.reversed = false; this.p.after(this.g.clock); this.s.play('time_go', { v: 0.7, clear: true, spread: 0 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 40, 1.4, 0.8); }
  join(e) { const m = STUFF[e.m] || STUFF[0]; this.s.play(m[2], { p: e.p, v: 0.35, rate: 1.5, gap: 0.02 }); this.fx.flash(e.p, [2.2, 3, 4], 3, 0.25); }

  // ------------------------------------------------------------------------------------------ the mage

  jump(e) { this.p.dens = 0.8; this.p.burst(e.p[0], e.p[1] + 0.05, e.p[2], 0.22, { n: 5, up: 0.4, lumps: 4 }); this.p.dens = this.p.quality; this.s.play('jump', { v: 0.45 }); this.g.mage?.act('JumpUp'); }
  jump2(e) { this.p.ring_(e.p[0], e.p[1], e.p[2], 0.5, { n: 12, speed: 0.9 }); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; this.p.dot(S.flake, e.p[0], e.p[1], e.p[2], Math.cos(a) * 3, 0.5, Math.sin(a) * 3, 0.8, 0.08, 0.04, [2, 2.4, 3], { pull: 2, drag: 2, swirl: 1 }); } this.s.play('jump', { v: 0.45, rate: 1.25 }); this.g.mage?.act('JumpUp'); }
  land(e) { const k = clamp01((e.v - 5) / 18); this.p.dens = 0.9; this.p.ring_(e.p[0], e.p[1], e.p[2], 0.4 + k, { n: 9 + k * 14, speed: 0.6 + k * 0.5 }); this.p.dens = this.p.quality; this.snow.press(2, e.p[0], e.p[2], 0.55 + k * 0.6, 0.08 + k * 0.05, 0.06 + k * 0.06); this.s.play('land', { v: 0.3 + k * 0.6 }); this.cam.add(k * 0.28); this.g.mage?.act('Land'); }
  dash(e) { const [x, y, z] = e.p; // a low plume out of the snow, never in front of the eyes
    for (let i = 0; i < 11; i++) { const v = 1 + Math.random() * 6, r = () => Math.random() - 0.5; this.p.puff(P.powder, x + r() * 0.5, y + 0.06, z + r() * 0.5, e.d[0] * v + r() * 2.2, 0.15 + Math.random() * 0.45, e.d[1] * v + r() * 2.2, 0.4 + Math.random() * 0.35, 0.12, 0.42, { a: 0.55, drag: 3.2, pull: 0.2 }); }
    this.p.burst(x, y + 0.1, z, 0.12, { n: 0, lumps: 7, dir: [e.d[0], 0.4, e.d[1]] });
    for (let i = 0; i < 9; i++) { const v = 5 + Math.random() * 6, r = () => Math.random() - 0.5; this.p.dot(S.flake, x + r() * 0.8, y + 0.3 + Math.random() * 1.3, z + r() * 0.8, e.d[0] * v, r(), e.d[1] * v, 0.35 + Math.random() * 0.3, 0.05, 0.02, [1.8, 2.3, 3], { pull: 1, drag: 1.6 }); } this.s.play('dash', { v: 0.55 }); this.g.mage?.act('Dash'); }
  ride(e) { this.s.play('pack', { v: 0.6, rate: 0.8 }); this.s.play('jump', { v: 0.3 }); this.g.stats.rides++; void e; }
  hurt(e) { this.s.play('hurt', { v: 0.8, clear: true }); this.g.hurtK = 1; this.cam.add(0.35 + e.d * 0.012); this.p.burst(e.p[0], e.p[1] + 1, e.p[2], 0.35, { n: 5 }); this.g.mage?.act('Hit'); }
  down() { this.s.play('down', { v: 0.9, clear: true }); this.g.mage?.act('Down'); this.g.story?.down(); }
  edge() { this.g.ui?.nudge('The mountains are too steep here.'); }

  // --------------------------------------------------------------------------------------- cinderlings

  foe(e) { const [x, y, z] = e.p; this.fx.boom([x, y + 0.3, z], 1.2, 0, 0.7); this.p.sparks(x, y, z, 14, [10, 4, 1], { speed: 6 }); this.s.play('cinder_hop', { p: e.p, v: 0.7 }); this.snow.mark(2, x, z, 1.2, 0.8); }
  foeLeap(e) { this.s.play('cinder_hop', { p: e.p, v: 0.7, rate: 1.15 }); }
  foeClimb(e) { this.s.play('cinder_hop', { p: e.p, v: 0.9, rate: 0.8 }); this.g.ui?.climbed(); }
  foeAim(e) { this.s.play('cinder_hop', { p: e.p, v: 0.55, rate: 0.62 }); }
  foeSpit(e) { this.s.play('boss_spit', { p: e.p, v: 0.4, rate: 1.7 }); this.p.sparks(e.p[0], e.p[1], e.p[2], 8, [10, 4, 1], { speed: 5 }); }
  melt(e) {
    const [x, y, z] = e.p;
    for (let i = 0; i < 1 + e.r * 2; i++) this.p.puff(P.steam, x, y, z, (Math.random() - 0.5) * 1.6, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 0.6, 0.15, 0.4 + e.r * 0.55, { a: 0.3, pull: -0.9 });
    if (e.r > 0.35) this.p.sparks(x, y, z, 6, [9, 4, 1.2], { speed: 4 }); this.s.play('steam', { p: e.p, v: 0.2 + e.r * 0.2, gap: 0.16 });
  }
  foeHit(e) { this.s.play('metal', { p: e.p, v: 0.7, rate: 1.3 }); this.p.sparks(e.p[0], e.p[1], e.p[2], 9, [9, 4, 1.2], { speed: 7 }); }
  foeStuck(e) { this.s.play('cinder_die', { p: e.p, v: 0.7, rate: 1.2 }); this.steam({ p: e.p, r: 0.6 }); }
  foeDead(e) {
    const [x, y, z] = e.p; this.s.play('cinder_die', { p: e.p, v: 0.9 });
    this.p.sparks(x, y, z, 16, [9, 4, 1.2], { speed: 7 }); this.p.chips(x, y, z, 7, [0.08, 0.08, 0.1], { speed: 1.4, size: 1 });
    for (let i = 0; i < 4; i++) this.p.puff(P.steam, x, y, z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.4, 0.25, 1, { a: 0.6, pull: -0.7 });
    this.fx.flash(e.p, mul(FIRE, 9), 6, 0.3); this.g.story?.foeDown(e);
  }
  bossHit(e) { this.g.boss?.hit(e); }
  tree(e) { this.s.play('wood_break', { p: e.p, v: 0.9, rate: 0.8, ref: 28 }); this.dropSnow(e.i, 1); }

  // The snow on a tree comes down in one go.
  dropSnow(i, k = 1) {
    const b = this.g.blocks, w = this.g.world, o = i * 3, x = b.cur[o], y = b.cur[o + 1], z = b.cur[o + 2], h = w.half[i * 3 + 1], s = (this.shed = this.shed || new Set());
    if (s.has(i)) return;
    s.add(i); b.shake(i, this.g.clock, 0);
    for (let q = 0; q < 9 * k * this.few(); q++) { const f = Math.random(), a = Math.random() * TAU, r = (1 - f) * h * 0.42; this.p.puff(P.powder, x + Math.cos(a) * r, y - h + (0.25 + f * 0.7) * h * 2, z + Math.sin(a) * r, Math.cos(a) * 0.8, -0.5, Math.sin(a) * 0.8, 1.8 + Math.random(), 0.4, 1.4, { a: 0.7, drag: 1.2, pull: 2.6 }); }
    for (let q = 0; q < 12 * k; q++) { const f = Math.random(), a = Math.random() * TAU, r = (1 - f) * h * 0.4; this.p.bit(this.p.lump, C.snow, x + Math.cos(a) * r, y - h + (0.25 + f * 0.7) * h * 2, z + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), 0.08 + Math.random() * 0.12, 3); }
    this.puffs(9);
  }

  // A small snowball leaves the staff.
  puffAt(p, kind, v, r = 0.2) {
    const l = Math.hypot(...v), d = [v[0] / l, v[1] / l, v[2] / l], c = kind === K.fire ? FIRE : kind === K.hole ? VIOLET : COLD;
    const big = r > 0.45 ? 1 : 0;
    this.p.dens = 0.9; this.p.burst(p[0], p[1], p[2], big ? 0.05 + r * 0.32 : 0.02, { n: big ? 3 + r * 5 : 3, lumps: 3 + r * 4, glints: 6, dir: d, speed: 1.1, life: big ? 0.55 + r * 0.25 : 0.34 }); this.p.dens = this.p.quality;
    this.fx.flash(p, mul(c, kind ? 7 : 2.4), 4 + r * 2, 0.16);
  }
  ghost(c) { const p = [c.x, c.y, c.z]; this.fx.wave(p, 2, 0.7, 0.4); this.fx.flash(p, [2, 4, 7], 5, 0.3); this.s.play('throw', { p, v: 0.4, rate: 0.8 }); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; this.p.dot(S.glow, p[0], p[1], p[2], Math.cos(a) * 3, Math.sin(a) * 3, 0, 0.5, 0.1, 0.02, [0.7, 1.4, 2.4], { pull: 0, drag: 3 }); } }

  look(L) { for (let k = 0; k < L.length; k += 6) { const i = L[k], h = L[k + 2]; if (h > 0.5) this.burning.set(i, { heat: h, n: Math.random() }); else this.burning.delete(i); } }

  // ------------------------------------------------------------------------------------ what goes on

  update(dt, lamps) {
    const { g, p, s } = this, cam = g.engine.cam.position, clock = g.clock, still = g.stopped || g.reversed;
    this.t += dt; this.room = Math.min(260, this.room + dt * 420);
    this.cold = damp(this.cold, g.stopped ? 1 : 0, 7, dt); this.back = damp(this.back, g.reversed ? 1 : 0, 6, dt);
    const u = g.engine.post.u; u.uCold.value = this.cold; u.uRewind.value = this.back; s.cold = Math.max(this.cold, this.back * 0.5);
    let roll = 0, rollR = 1, rollP = 0, slide = 0, fire = 0;

    for (const o of g.balls.map.values()) {
      const a = o.b, kind = a[12], st = a[13], r = o.r, vx = a[9], vy = a[10], vz = a[11], sp = Math.hypot(vx, vy, vz), dc = Math.hypot(o.x - cam.x, o.y - cam.y, o.z - cam.z);
      const hung = st === 0 && a[15] > 0.05;
      if (kind === K.fire || kind === K.ember) lamps.push([o.x, o.y, o.z, 8 + r * 7, FIRE[0] * (5 + r * 9), FIRE[1] * (5 + r * 9), FIRE[2] * (5 + r * 9)]);
      else if (kind === K.shock) lamps.push([o.x, o.y, o.z, 7 + r * 5, 5, 4.6, 6]);
      else if (kind === K.frostfire) lamps.push([o.x, o.y, o.z, 8 + r * 6, 1.4, 4.4, 9.5]);
      else if (kind === K.hole) lamps.push([o.x, o.y, o.z, 8, 3.4, 2, 7]);
      else if (kind === K.ice) lamps.push([o.x, o.y, o.z, 5, 1, 2.2, 3]);
      if (hung && !still) continue;
      if (still) { o.trail = clock; continue; }
      o.dist += sp * dt;
      if (st === 0) { // in the air: a tail
        const step = 0.62 + dc * 0.012, n = Math.min(5, Math.floor(o.dist / step)); if (n > 0) o.dist -= n * step;
        for (let i = 0; i < n; i++) {
          const f = (i + Math.random()) / n, x = o.x - vx * dt * f, y = o.y - vy * dt * f, z = o.z - vz * dt * f, j = () => (Math.random() - 0.5) * 0.9;
          if (kind === K.fire || kind === K.ember) { p.puff(P.flame, x, y, z, vx * 0.12 + j(), vy * 0.12 + 0.4, vz * 0.12 + j(), 0.32 + Math.random() * 0.2, r * 1.3, r * 0.5, { c: [1, 1, 1], a: 0.9, pull: -1.5 }); if (Math.random() < 0.5) { p.puff(P.dark, x, y, z, j(), 0.4, j(), 0.9 + Math.random() * 0.6, r * 0.7, r * 2.6, { c: [0.16, 0.14, 0.15], a: 0.3, pull: -0.5 }); p.dot(S.spark, x, y, z, vx * 0.2 + j() * 3, j() * 3, vz * 0.2 + j() * 3, 0.6, 0.03, 0.01, [9, 3.6, 0.9], { pull: 4 }); } }
          else if (kind === K.frostfire) p.puff(P.blue, x, y, z, vx * 0.12 + j(), vy * 0.12 + 0.4, vz * 0.12 + j(), 0.36, r * 1.3, r * 0.5, { c: [1, 1, 1], a: 0.9, pull: -1.5 });
          else if (kind === K.ice) { p.dot(S.crystal, x, y, z, j(), j(), j(), 0.5 + Math.random() * 0.4, 0.09, 0.02, [1.6, 2.6, 3.4], { pull: 0.5 }); p.puff(P.mist, x, y, z, j() * 0.4, 0, j() * 0.4, 0.6, r * 0.5, r * 1.8, { c: [0.75, 0.92, 1], a: 0.3, pull: 0.2 }); }
          else if (kind === K.shock) { p.puff(P.flame, x, y, z, j(), 0.4, j(), 0.28, r, r * 0.4, { c: [1, 1, 1], a: 0.7, pull: -1 }); p.dot(S.crystal, x, y, z, j(), j(), j(), 0.5, 0.09, 0.02, [1.6, 2.6, 3.4], { pull: 0.5 }); }
          else if (kind === K.hole) p.dot(S.glow, x, y, z, j(), j(), j(), 0.5, 0.16, 0.02, [1.6, 0.9, 3.6], { pull: 0 });
          else { p.puff(P.powder, x, y, z, vx * 0.1 + j() * 0.5, 0.1, vz * 0.1 + j() * 0.5, 0.42 + Math.random() * 0.3, r * 0.45, r * 1.7, { a: 0.42, pull: 0.8 }); if (Math.random() < 0.35) p.dot(S.flake, x, y, z, j(), j(), j(), 0.7, 0.028, 0.02, [1.5, 1.5, 1.5], { pull: 2, swirl: 1 }); }
        }
        this.room -= n * 0.6;
        continue;
      }
      // on the ground: a furrow, and snow thrown up on both sides
      const touch = a[14] > 0, gy = heightAt(g.world.H, o.x, o.z), ice = gy < LAKE.level && overLake(o.x, o.z), hv = Math.hypot(vx, vz);
      const step = Math.max(0.12, r * 0.2);
      if (touch && !ice) {
        const w = this.trail.get(o.id) || { x: o.x, z: o.z }; let dx = o.x - w.x, dz = o.z - w.z, d = Math.hypot(dx, dz);
        if (d > 6) { w.x = o.x; w.z = o.z; d = 0; }
        while (d > step) { w.x += (dx / d) * step; w.z += (dz / d) * step; const cut = Math.min(r * 0.62 + 0.1, 2.6); this.snow.press(1, w.x, w.z, cut, 0.11, 0.05 + Math.min(r, 2) * 0.03); if (kind === K.fire) this.snow.mark(0, w.x, w.z, cut * 0.9, 0.7); else if (kind === K.ice) this.snow.mark(1, w.x, w.z, cut, 0.8); dx = o.x - w.x; dz = o.z - w.z; d = Math.hypot(dx, dz); }
        this.trail.set(o.id, w);
      } else this.trail.delete(o.id);
      if (touch && hv > 2.5 && this.room > 0) {
        o.spray = (o.spray || 0) + dt * hv * (0.8 + r * 0.9) * (ice ? 0.3 : 1) * p.quality;
        while (o.spray > 1) {
          o.spray--;
          const side = Math.random() < 0.5 ? -1 : 1, nx = -vz / hv, nz = vx / hv, w = r * (0.35 + Math.random() * 0.4) * side, back = -r * (0.1 + Math.random() * 0.5), x = o.x + nx * w + (vx / hv) * back, z = o.z + nz * w + (vz / hv) * back;
          p.puff(P.powder, x, gy + 0.12, z, nx * side * (0.8 + Math.random() * hv * 0.16) + vx * 0.22, 0.7 + Math.random() * hv * 0.17, nz * side * (0.8 + Math.random() * hv * 0.16) + vz * 0.22, 0.8 + Math.random() * 0.7 + r * 0.2, 0.12 + r * 0.16, 0.5 + r * 0.55, { a: 0.62, drag: 1.9, pull: 1.6 }); this.room--;
          if (Math.random() < 0.6) p.bit(p.lump, C.snow, x, gy + 0.15, z, nx * side * (1 + Math.random() * 3) + vx * 0.35, 1.4 + Math.random() * hv * 0.24, nz * side * (1 + Math.random() * 3) + vz * 0.35, 0.03 + Math.random() * 0.05 * (1 + r), 1.8);
        }
      }
      if (kind === K.fire || kind === K.frostfire) for (let i = 0; i < 1 + r * 2; i++) if (Math.random() < dt * 40) { const an = Math.random() * TAU, e = Math.random() * 2 - 1, c = Math.sqrt(1 - e * e); p.puff(kind === K.fire ? P.flame : P.blue, o.x + Math.cos(an) * c * r, o.y + e * r, o.z + Math.sin(an) * c * r, vx * 0.5, 1.2, vz * 0.5, 0.45, r * 0.6, r * 0.25, { c: [1, 1, 1], a: 0.9, pull: -2.5 }); }
      if (touch) { const l = clamp01(hv / 14) * clamp(r * 0.55, 0.15, 1.15) / (1 + (dc / 24) ** 1.6); if (l > roll) { roll = l; rollR = clamp(1.32 - r * 0.13, 0.72, 1.3) * (0.82 + clamp01(hv / 18) * 0.3); rollP = 0; } }
      if (st === 2) this.cam.add(dt * clamp01(hv / 22) * clamp(r / 4, 0.1, 0.8) * 0.9);
    }
    if (this.trail.size > 60) for (const id of this.trail.keys()) if (!g.balls.map.has(id)) this.trail.delete(id);

    // Burning beams.
    if (this.burning.size) {
      const near = [], b = g.blocks, w = g.world;
      for (const [i, f] of this.burning) {
        const x = b.cur[i * 3], y = b.cur[i * 3 + 1], z = b.cur[i * 3 + 2], d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
        if (b.state[i] === 4) { this.burning.delete(i); continue; }
        near.push([d, i, x, y, z, f]);
        if (still) continue;
        const h = [w.half[i * 3], w.half[i * 3 + 1], w.half[i * 3 + 2]], tree = w.shape[i] >= 32, big = tree ? 1.1 : Math.min(1.1, 0.28 + Math.cbrt(h[0] * h[1] * h[2]) * 1.1);
        f.n += dt * (tree ? 26 : 6 + big * 9) * p.quality * clamp(30 / (d + 12), 0.25, 1.3) * clamp(60 / this.burning.size, 0.35, 1);
        while (f.n > 1) {
          f.n--;
          const ox = (Math.random() * 2 - 1) * h[0] * (tree ? 0.4 : 1), oy = (Math.random() * 2 - 1) * h[1], oz = (Math.random() * 2 - 1) * h[2] * (tree ? 0.4 : 1);
          p.puff(f.heat > 1.5 ? P.blue : P.flame, x + ox, y + oy, z + oz, (Math.random() - 0.5) * 0.7, 1 + Math.random() * 1.6, (Math.random() - 0.5) * 0.7, 0.55 + Math.random() * 0.4, 0.16 + big * 0.42, 0.1, { c: [1, 1, 1], a: 0.95, pull: -2.4, drag: 1.6, floor: -99 });
          if (Math.random() < 0.22) p.puff(P.dark, x + ox, y + oy + 0.8, z + oz, (Math.random() - 0.5), 1.8 + Math.random(), (Math.random() - 0.5), 2.2 + Math.random() * 1.5, 0.35, 1.3 + big, { c: f.heat > 1.5 ? [0.28, 0.33, 0.42] : [0.11, 0.10, 0.11], a: 0.42, pull: -1.3, drag: 1, swirl: 2, floor: -99 });
          if (Math.random() < 0.3) p.dot(S.spark, x + ox, y + oy, z + oz, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2, 1 + Math.random(), 0.026, 0.01, f.heat > 1.5 ? [2, 5, 10] : [9, 3.4, 0.8], { pull: -1.6, drag: 0.8, swirl: 4, floor: -99 });
        }
      }
      near.sort((q, r) => q[0] - r[0]);
      const used = [];
      for (const [d, , x, y, z, f] of near) {
        if (used.length >= 5) break;
        if (used.some((q) => Math.hypot(q[0] - x, q[1] - y, q[2] - z) < 3.4)) continue;
        used.push([x, y, z]); const k = 0.8 + 0.2 * Math.sin(this.t * 17 + x * 3) + 0.12 * Math.sin(this.t * 31 + z), c = f.heat > 1.5 ? BLUE : FIRE;
        lamps.push([x, y + 0.6, z, 12, c[0] * 9 * k, c[1] * 9 * k, c[2] * 9 * k]);
        fire = Math.max(fire, clamp01(near.length / 8 + 0.3) / (1 + (d / 14) ** 1.6));
      }
    }

    // What the hole pulls in.
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const w = this.wells[i], f = (clock - w.t) / w.life;
      if (f > 1.1 || f < -0.01) { this.wells.splice(i, 1); continue; }
      lamps.push([w.p[0], w.p[1], w.p[2], 14 + w.r, VIOLET[0] * (6 + 16 * f), VIOLET[1] * (6 + 16 * f), VIOLET[2] * (6 + 16 * f)]);
      s.loop('well_loop', clamp01(1.1 - f * 0.1) / (1 + (this.near(w.p) / 34) ** 1.6), 0.8 + f * 0.7);
      this.cam.boom(w.p, dt * (1.1 + f * 2.2));
      if (still) continue;
      w.n += dt * 110 * p.quality;
      while (w.n > 1) {
        w.n--;
        const a = Math.random() * TAU, R = w.r * (0.55 + Math.random() * 0.6), life = 0.7 + Math.random() * 0.5, x = w.p[0] + Math.cos(a) * R, z = w.p[2] + Math.sin(a) * R, y0 = heightAt(g.world.H, x, z) + 0.2, y = Math.random() < 0.6 ? y0 : w.p[1] + (Math.random() - 0.5) * R, vx = (w.p[0] - x) / life, vy = (w.p[1] - y) / life, vz = (w.p[2] - z) / life, t = 0.55;
        if (Math.random() < 0.35) p.puff(P.powder, x, y, z, vx - vz * t, vy, vz + vx * t, life * 0.9, 0.5, 0.18, { a: 0.55, drag: 0.02, pull: 0, swirl: 0, floor: -99 }); else p.dot(S.streak, x, y, z, vx - vz * t, vy, vz + vx * t, life * 0.9, 0.03, 0.02, [1.6, 1.4, 2.6], { drag: 0.02, pull: 0, floor: -99 });
      }
      if (this.t - (w.press || -1) > 0.12) { w.press = this.t; const a = Math.random() * TAU, d = Math.random() * w.r * 0.8; this.snow.press(2, w.p[0] + Math.cos(a) * d, w.p[2] + Math.sin(a) * d, 0.8 + Math.random(), 0.12, 0.02); }
    }

    // Moon and comet on their way.
    for (const q of this.sky) {
      const f = clamp01((clock - q.t) / q.life), o = q.o;
      if (q.k === K.moon) {
        const e = f * f * f, b = 1 - e; o.x = q.p[0] + q.d[0] * 300 * b; o.z = q.p[2] + q.d[1] * 300 * b; o.y = q.p[1] + lerp(176, q.r * 0.62, e); o.r = q.r * smooth(0, 0.06, f) * lerp(3.4, 1, e); this.fore(o, cam);
        const a = 0.7 - f * 0.9; o.q = [Math.sin(a / 2) * 0.6, Math.sin(a / 2) * 0.8, 0, Math.cos(a / 2)]; o.hot = 1.1 - e * 0.5; o.kind = K.moon;
        lamps.push([o.x, o.y, o.z, 60 + q.r * 5, 18 * f, 23 * f, 36 * f]); this.cam.add(dt * f * f * 1.6); s.loop('well_loop', f * 0.8, 0.5 + f * 0.4); this.shade = f;
        if (!still && f > 0.25) { const n = dt * 90 * f * p.quality; for (let i = 0; i < n; i++) { const an = Math.random() * TAU, d = Math.sqrt(Math.random()) * 19, x = q.p[0] + Math.cos(an) * d, z = q.p[2] + Math.sin(an) * d; p.dot(S.flake, x, heightAt(g.world.H, x, z) + 0.1, z, 0, 1 + f * 5, 0, 1.4, 0.05, 0.03, [1.7, 1.9, 2.4], { pull: -2 * f, drag: 0.4, swirl: 2 }); if (Math.random() < 0.14) p.puff(P.powder, x, heightAt(g.world.H, x, z) + 0.2, z, 0, 0.8 + f * 3, 0, 1.6, 0.4, 1.4, { a: 0.4, pull: -1 }); } }
      } else {
        const b = 1 - f; o.x = q.p[0] + q.d[0] * 150 * b - q.d[1] * 62 * b; o.z = q.p[2] + q.d[1] * 150 * b + q.d[0] * 62 * b; o.y = q.p[1] + 92 * b + 1.5; o.r = q.r * smooth(0, 0.1, f); o.kind = K.comet;
        const a = this.t * 5; o.q = [Math.sin(a / 2) * 0.7, 0, Math.sin(a / 2) * 0.7, Math.cos(a / 2)]; lamps.push([o.x, o.y, o.z, 70, 130, 60, 18]); this.cam.add(dt * f * 1.5);
        if (!still) { const vx = (-q.d[0] * 150 + q.d[1] * 62) / q.life, vz = (-q.d[1] * 150 - q.d[0] * 62) / q.life, vy = -92 / q.life, n = dt * 150 * p.quality; for (let i = 0; i < n; i++) { const k = Math.random() * dt, x = o.x - vx * k, y = o.y - vy * k, z = o.z - vz * k, j = () => (Math.random() - 0.5) * 7; p.puff(P.flame, x, y, z, vx * 0.35 + j(), vy * 0.35, vz * 0.35 + j(), 0.5 + Math.random() * 0.35, q.r * 1.5, q.r * 0.5, { c: [1.2, 1.1, 1], a: 1, pull: -3, floor: -99 }); if (Math.random() < 0.4) p.puff(P.dark, x, y, z, j(), 0, j(), 2.4 + Math.random() * 1.5, q.r * 0.8, q.r * 2.6, { c: [0.15, 0.13, 0.14], a: 0.55, pull: -0.3, floor: -99 }); if (Math.random() < 0.5) p.dot(S.streak, x, y, z, vx * 0.4 + j() * 2, vy * 0.4 + j() * 2, vz * 0.4 + j() * 2, 0.9, 0.05, 0.01, [12, 4.6, 1.1], { pull: 3, floor: -99 }); } }
      }
    }
    if (!this.sky.some((q) => q.k === K.moon)) this.shade = damp(this.shade || 0, 0, 3, dt);

    // The wall of snow.
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i], t = clock - w.t;
      if (t > 4.2 || t < 0) { this.walls.splice(i, 1); continue; }
      const front = -7 + t * 17, k = smooth(4.2, 2.4, t); slide = Math.max(slide, k); this.cam.add(dt * 0.9 * k);
      if (still) continue;
      const n = dt * 120 * k * p.quality;
      for (let q = 0; q < n; q++) { const sx = (Math.random() - 0.5) * 21, b = front - Math.random() * 7, x = w.x + w.d[0] * b - w.d[1] * sx, z = w.z + w.d[1] * b + w.d[0] * sx, y = heightAt(g.world.H, x, z), v = 9 + Math.random() * 8; p.puff(P.powder, x, y + 0.3, z, w.d[0] * v, 1.2 + Math.random() * 3.4, w.d[1] * v, 1.3 + Math.random() * 1.1, 0.7, 2.2 + Math.random() * 1.6, { a: 0.75, drag: 1.3, pull: 1 }); if (Math.random() < 0.3) this.snow.press(1, x, z, 0.7 + Math.random() * 0.7, 0.09, 0.05); if (Math.random() < 0.4) p.bit(p.lump, C.snow, x, y + 0.4, z, w.d[0] * v * 1.4 + (Math.random() - 0.5) * 5, 2 + Math.random() * 5, w.d[1] * v * 1.4 + (Math.random() - 0.5) * 5, 0.05 + Math.random() * 0.13, 1.8); }
      // Behind the front the powder stands up like a wall.
      w.n = (w.n || 0) + dt * 46 * k * p.quality;
      while (w.n > 1) { w.n--; const sx = (Math.random() - 0.5) * 20, b = front - 1 - Math.random() * 9, x = w.x + w.d[0] * b - w.d[1] * sx, z = w.z + w.d[1] * b + w.d[0] * sx, v = 11 + Math.random() * 6; p.puff(P.powder, x, heightAt(g.world.H, x, z) + 0.9, z, w.d[0] * v, 2 + Math.random() * 3, w.d[1] * v, 1.9 + Math.random() * 1.3, 1.5, 4.6 + Math.random() * 2, { a: 0.6, drag: 0.75, pull: 0.5, swirl: 1.4 }); }
    }

    // Winter coming back round a fire that has gone out.
    for (const h of g.hearths) if (h.out && h.t0 !== undefined) h.v.z = h.r * (1 - smooth(0, 1, (clock - h.t0) / 2.4));

    // Frost running out over the ground.
    for (let i = this.novas.length - 1; i >= 0; i--) { const n = this.novas[i], t = (clock - n.t) / (n.T || 0.5), r = Math.min(1, t) * n.R; if (t > 1.05 || t < 0) { this.novas.splice(i, 1); continue; } for (let q = 0; q < 9 * p.quality; q++) { const a = Math.random() * TAU, x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r, y = heightAt(g.world.H, x, z); p.puff(P.mist, x, y + 0.4, z, Math.cos(a) * 9, 1.4, Math.sin(a) * 9, 1.1, 0.5, 1.9, { c: [0.72, 0.9, 1], a: 0.6, drag: 2.4 }); p.bit(p.chip, C.ice, x, y + 0.2, z, Math.cos(a) * 5, 2 + Math.random() * 4, Math.sin(a) * 5, 0.05 + Math.random() * 0.1, 1.6); } }

    // Snow gathering overhead.
    const c = g.spells.charge;
    if (c > 0) {
      const o = g.spells.over_, k = clamp01(c / 2.2), pl = g.pl, n = dt * (150 + 190 * k) * p.quality;
      s.loop('charge_loop', 0.35 + k * 0.45, 0.85 + k * 0.5);
      if (!still && o) for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, R = 1.5 + c * 0.9 + Math.random() * 1.8, x = pl.x + Math.cos(a) * R, z = pl.z + Math.sin(a) * R, y = heightAt(g.world.H, x, z) + 0.1, T = 0.55 + Math.random() * 0.3, tx = (o.x - x) / T, ty = (o.y - y) / T, tz = (o.z - z) / T, sw = 0.95;
        const q = Math.random(), O = { drag: 0.1, pull: -ty * 0.7, swirl: 0, floor: -99 };
        if (q < 0.13 && R > 1.6 + c) p.puff(P.mist, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, 0.30 + c * 0.13, 0.10 + c * 0.04, { ...O, a: 0.26 });
        else if (q < 0.5) p.dot(S.streak, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, 0.010, 0.008, [1.7, 1.75, 1.9], O);
                else p.dot(S.glow, x, y, z, tx - tz * sw, ty * 0.75, tz + tx * sw, T, 0.05, 0.03, [1.5, 1.55, 1.7], O);
      }
      this.dig = (this.dig || 0) + dt; if (this.dig > 0.1) { this.dig = 0; const a = Math.random() * TAU, d = 0.8 + Math.random() * (1 + c); this.snow.press(2, pl.x + Math.cos(a) * d, pl.z + Math.sin(a) * d, 0.5 + c * 0.25, 0.10, 0.03); }
      if (g.spells.kind === K.fire) lamps.push([o.x, o.y, o.z, 9 + c * 4, 9, 4, 1.2]); else if (g.spells.kind) lamps.push([o.x, o.y, o.z, 9 + c * 4, 2, 4, 6]);
    }

    // Drift: thin veils of snow blown along the ground.
    if (!still) {
      this.haze += dt * 3.2 * p.quality;
      while (this.haze > 1) { this.haze--; const a = Math.random() * TAU, d = 6 + Math.random() * 34, x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d, W = U.uWind.value; if (Math.hypot(x, z) < 185) p.puff(P.mist, x, floorAt(g.world.H, x, z) + 0.25, z, W.x * 3.4, 0.1, W.z * 3.4, 3.2 + Math.random() * 2, 0.7, 2.2, { a: 0.13, drag: 0.12, pull: 0, swirl: 1 }); }
      // Chimneys of the houses that are still warm.
      this.chim += dt * 2.6;
      while (this.chim > 1) { this.chim--; for (const h of g.hearths) if (!h.out && h.top) { const [x, y, z] = h.top, d = Math.hypot(x - cam.x, z - cam.z); if (d < 190) p.puff(P.smoke, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, 0.4, 1.9, 0.2, 5 + Math.random() * 3, 0.45, 2.5 + Math.random() * 1.2, { c: [0.74, 0.72, 0.77], a: 0.32, drag: 0.5, pull: -0.45, swirl: 1.6, floor: -99 }); } }
    }
    s.loop('roll_loop', roll * 1.05, rollR, rollP); s.loop('fire_loop', fire, 1); s.loop('slide_loop', slide * 0.9, 0.8);
    s.loop('wind_loop', 0.16 + clamp01((cam.y - 8) / 40) * 0.2 + clamp01(g.speed / 26) * 0.28, 0.9 + clamp01(g.speed / 30) * 0.35);
  }
}
const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
