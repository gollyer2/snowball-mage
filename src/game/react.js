// What the world does back. Every event of the simulation becomes powder, chips, light, sound and
// shaking here; everything that goes on for a while (rolling, burning, pulling) is kept up here too.
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { C, P, S, SOIL, WHITE } from '../render/particles.js';
import { GLOW } from '../render/blast.js';
import { U } from '../render/glsl.js';
import { carveCrater, craterReach, floorAt, groundAt, heightAt, LAKE, overLake, putGround } from '../world/height.js';
import { breakOf } from '../world/layout.js';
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
    this.burning = new Map(); this.dug = []; this.sky = []; this.wells = []; this.room = 200; this.cold = 0; this.back = 0; this.roll = 0; this.walls = []; this.trail = new Map(); this.falling = new Map(); this.novas = []; this.t = 0; this.chim = 0; this.haze = 0;
  }

  // A share of what may still be thrown into the air this moment, so that a falling tower does not
  // bury the picture.
  few(k = 1) { return this.p.quality * clamp(this.room / 110, 0.12, 1) * k; }
  puffs(n) { this.room -= n; }
  floor(p) { return heightAt(this.g.world.H, p[0], p[2]); }
  near(p) { const c = this.g.engine.cam.position; return Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); }

  handle(list) { const { powers, deeds } = this.g; for (const e of list) { this[e.e]?.(e); powers?.hear(e); deeds?.hear(e); } }

  // --------------------------------------------------------------------------------------- impacts

  hit(e) {
    const { p, s } = this, [x, y, z] = e.p, n = e.n || [0, 1, 0], gy = this.floor(e.p), low = y - gy < 0.7 + e.r;
    if (e.on === -3) return;
    p.dens = this.few();
    const d = n;
    if (e.k === K.ice) {
      this.g.impacts.icePrick(e, d); p.chips(x, y, z, 5, WHITE, { kind: C.ice, speed: 1.2, size: 0.8 }); p.burst(x, y, z, 0.22, { n: 3, lumps: 2, glints: 12, dir: d });
      s.play('ice_break', { p: e.p, v: 0.5, rate: 1.15 });
      if (e.on >= 0 && STUFF[e.on]) this.chipsOf(e.on, e.p, 4, d);
      if (e.on < 0) this.snow.mark(1, x, z, 1.1, 0.6);
    } else {
      p.burst(x, y, z, 0.32 + e.r * 1.5, { dir: d, n: 11, lumps: 8, glints: 9 });
      this.puffs(11);
      s.play('hit_snow', { p: e.p, v: 0.85, ref: 20 });
      if (e.on >= 0 && STUFF[e.on]) { this.chipsOf(e.on, e.p, 6, d); s.play(STUFF[e.on][2], { p: e.p, v: 0.6, ref: 18 }); }
    }
    p.dens = p.quality;
    this.g.traces.small(e);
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

  burst(e) { this.g.impacts.snow(e); }
  iceHop(e) { this.g.impacts.iceHop(e); }
  hail(e) { this.g.impacts.hail(e); }

  thump(e) {
    const { p, s } = this, [x, y, z] = e.p, k = clamp01(e.v / 18), ice = overLake(x, z) && y < LAKE.level + 0.3;
    p.dens = this.few();
    p.ring_(x, y, z, e.r * (0.7 + k * 0.6), { speed: 0.5 + k * 0.7 }); p.burst(x, y + 0.2, z, e.r * 0.55 * (0.6 + k), { up: 1.2, lumps: 10 + e.r * 12 });
    this.puffs(16 + e.r * 9); p.dens = p.quality;
    if (e.v > 13 && e.r > 0.6 && !ice && e.k !== K.ice) this.g.impacts.strike(e); if (e.h && e.r > 0.8 && e.v > 8 && !ice) this.g.impacts.quake(e);
    if (!ice) this.g.traces.thump(e); else p.chips(x, y, z, 14, WHITE, { kind: C.ice });
    s.play(e.r > 0.7 ? 'hit_big' : 'hit_snow', { p: e.p, v: clamp(0.25 + e.r * 0.25, 0.2, 1) * (0.4 + k * 0.7), rate: 1.2 - e.r * 0.1, ref: 24, wet: 0.2 });
    this.cam.boom(e.p, (0.08 + e.r * 0.11) * (0.5 + k));
  }

  plow(e) {
    const { p } = this, [x, y, z] = e.p, k = clamp01(e.v / 20), big = clamp01(e.r / 2.5);
    if (this.t - (this.lastPlow || -1) < 0.03) return;
    if (this.t - (this.lastPlow || -1) > 0.6 && e.r > 0.9 && this.near(e.p) < 50) { this.g.hitch(0.03 + big * 0.045); this.fx.wave(e.p, e.r * 3, 0.7, 0.4); this.s.play('hit_big', { p: e.p, v: 0.5 + big * 0.5, rate: 1.1 - big * 0.2, ref: 26, wet: 0.3 }); }
    this.lastPlow = this.t;
    this.g.traces.plow(e); p.dens = this.few(0.8); p.burst(x, y, z, 0.35 + e.r * 0.42, { n: 5 + e.r * 5, lumps: 6 + e.r * 6, speed: 1 + k * 0.4 }); this.puffs(8 + e.r * 5); p.dens = p.quality;
    this.cam.boom(e.p, 0.05 + big * 0.13 * (0.4 + k));
  }

  stick(e) { this.s.play((STUFF[e.m] || STUFF[0])[2], { p: e.p, v: 0.25, rate: 0.8 }); }

  bump(e) {
    const m = STUFF[e.m] || STUFF[0], size = clamp(Math.cbrt(e.s || 0.3), 0.15, 1.6), k = clamp01((e.v - 2) / 12), [x, y, z] = e.p, g = this.floor(e.p), low = y - g < size * 1.2 + 0.3;
    if (e.m === 14) this.s.play('bell', { p: e.p, v: 0.9, rate: 0.9, gap: 0.5, ref: 40, wet: 0.5 });
    else this.s.play(m[2], { p: e.p, v: (0.16 + k * 0.7) * clamp(size, 0.4, 1.3), rate: clamp(1.32 - size * 0.34, 0.7, 1.35), spread: 0.12 });
    if (e.v > 4 && this.room > 0) {
      const c = low ? mix(m[1], WHITE, 0.65) : m[1];
      if (Math.random() < 0.4 + k) this.p.puff(P.powder, x, y, z, (Math.random() - 0.5) * 3 * k, 0.4 + k, (Math.random() - 0.5) * 3 * k, 0.4 + size * 0.4, size * 0.25, size * (0.6 + k * 0.5), { c, a: 0.25 + k * 0.25, drag: 3, pull: 2 });
      this.puffs(3);
      if (low && size > 0.4) for (let i = 0; i < 3; i++) this.p.bit(this.p.lump, C.snow, x, y, z, (Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5, 0.05 + Math.random() * 0.08, 2);
      if (e.m === 8) this.p.sparks(x, y, z, 5 * k, [6, 3, 1], { speed: 6 });
    }
    if (low && e.v > 3 && !overLake(x, z)) this.snow.press(3, x, z, size * 0.75, 0.05 + k * 0.05, 0.06 * k, Math.random() * 3);
    if (size > 0.8) this.cam.boom(e.p, 0.05 * k * size);
  }

  crack(e) {
    const m = STUFF[e.m] || STUFF[0], [x, y, z] = e.p, big = clamp01(Math.sqrt(e.n) / 16), k = clamp01(e.v / 14), g = this.floor(e.p), low = y - g < 2;
    const a = this.few(), n = Math.round((2 + big * 8) * (0.4 + k) * a), R = 0.4 + big * 2.2, c = low ? mix(m[1], WHITE, 0.45) : m[1];
    for (let i = 0; i < n; i++) { const q = Math.random() * TAU, sp = (1.5 + Math.random() * 5) * (0.5 + k) * (0.7 + big * 0.7); this.p.puff(P.powder, x + Math.cos(q) * R * 0.5, y + 0.2 + Math.random() * R * 0.5, z + Math.sin(q) * R * 0.5, Math.cos(q) * sp, 0.3 + Math.random() * 1.6, Math.sin(q) * sp, 0.6 + big * 0.9 + Math.random() * 0.4, 0.3 + big * 0.35, 0.7 + big * 1.6, { c, a: 0.34 + big * 0.2, drag: 2.2, pull: 1.6, swirl: 1 }); }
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
    for (let i = 0; i < 16; i++) { const a = Math.random() * TAU, r = Math.random() * 2.2; q.puff(P.steam, h.x + Math.cos(a) * r, y + 0.6 + Math.random() * 1.5, h.z + Math.sin(a) * r, Math.cos(a) * 2.2 * Math.random(), 5 + Math.random() * 9, Math.sin(a) * 2.2 * Math.random(), 1.9 + Math.random() * 1.2, 0.8, 3.1, { a: 0.4, drag: 1.1, pull: -0.6, swirl: 1.2 }); }
    this.novas.push({ x: h.x, y, z: h.z, t: g.clock, R: h.r + 7, T: 2.2 });
    this.fx.wave(p, 26, 1.4, 0.8); this.fx.flash(p, mul(COLD, 7), 22, 0.7); this.cam.boom(p, 0.55);
    if (this.near(p) < 70) g.slow(0.3, 0.55);
  }

  broke(e) { this.fx.flakes.drop(e.p, e.pay * 0.5, Math.ceil(Math.sqrt(e.pay) * 1.3)); this.g.stats.broken += e.n; this.g.heat(clamp01(e.n / 60) * 0.5); }

  shatter(e) {
    if (e.h[1] > e.h[0] * 8 && e.m === 2) this.treeBurst(e);
    const m = e.m, [x, y, z] = e.p, h = e.h, size = Math.cbrt(h[0] * h[1] * h[2]) * 2, a = this.few(), ice = m !== 11;
    const n = clamp(2 + size * 7, 2, 12) * a;
    for (let i = 0; i < n; i++) { const o = [(Math.random() * 2 - 1) * h[0], (Math.random() * 2 - 1) * h[1], (Math.random() * 2 - 1) * h[2]], sp = 1.4 + Math.random() * 3.6; this.p.bit(ice ? this.p.chip : this.p.lump, ice ? C.ice : C.snow, x + o[0], y + o[1], z + o[2], (o[0] / (size + 0.1)) * sp * 2 + (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 3.4, (o[2] / (size + 0.1)) * sp * 2 + (Math.random() - 0.5) * 2.4, 0.05 + Math.random() * 0.13 * (0.6 + size), 1.8 + Math.random() * 1.6); }
    for (let i = 0; i < 3 * a; i++) this.p.dot(S.crystal, x, y, z, (Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6, 0.5 + Math.random(), 0.09, 0.02, [2.2, 2.8, 3.2], { drag: 1.4, pull: 3, swirl: 2 });
    if (this.room > 0) { this.p.puff(P.mist, x, y, z, 0, 0.5, 0, 0.8 + size * 0.5, size * 0.35, size * 1.1, { c: [0.82, 0.92, 1], a: 0.42, pull: 0.3 }); this.puffs(1.5); }
    if (m === 7) this.s.play('glass', { p: e.p, v: 0.5, ref: 16 }); else this.s.play(m === 11 ? 'hit_snow' : 'ice_break', { p: e.p, v: 0.24 + size * 0.22, rate: clamp(1.35 - size * 0.3, 0.75, 1.3), gap: 0.035, ref: 20 });
    if (size > 0.7) this.cam.boom(e.p, 0.05);
  }

  // A whole tree of ice bursts from top to bottom.
  treeBurst(e) {
    const [x, y, z] = e.p, h = e.h[1], q = e.q, n = this.few(), up = [2 * (q[0] * q[1] - q[3] * q[2]), 1 - 2 * (q[0] ** 2 + q[2] ** 2), 2 * (q[1] * q[2] + q[3] * q[0])], b = this.g.blast;
    for (let k = 0; k < 34 * n; k++) { const f = Math.random() ** 1.3 * 1.8 - 0.8, wide = (1 - f) * h * 0.17 + 0.15, a = Math.random() * TAU, d = Math.sqrt(Math.random()) * wide, X = x + up[0] * h * f + Math.cos(a) * d, Y = y + up[1] * h * f, Z = z + up[2] * h * f + Math.sin(a) * d, v = 1.5 + Math.random() * 4;
      if (k % 3 === 0) { const L = 0.25 + Math.random() * 0.75; b.crystal([X, Y, Z], [Math.cos(a) * L, (Math.random() - 0.3) * L, Math.sin(a) * L], L, L * 0.13, { v: [Math.cos(a) * v, 1 + Math.random() * 3, Math.sin(a) * v], life: 4 + Math.random() * 3, light: 0.6 }); }
      else this.p.bit(this.p.chip, C.chip, X, Y, Z, Math.cos(a) * v, 0.5 + Math.random() * 3, Math.sin(a) * v, 0.05 + Math.random() * 0.16, 3 + Math.random() * 2, Math.random() < 0.6 ? [0.20, 0.36, 0.34] : [0.62, 0.80, 0.90]);
      if (k % 6 === 0) this.p.puff(P.mist, X, Y, Z, Math.cos(a) * 1.5, 0.4, Math.sin(a) * 1.5, 0.9 + Math.random() * 0.6, 0.3, 1.2 + wide * 0.4, { c: [0.82, 0.92, 1], a: 0.4, pull: 0.6 }); }
    this.s.play('glass', { p: e.p, v: 0.8, rate: 0.75, ref: 30, gap: 0.05 }); this.s.play('ice_break', { p: e.p, v: 0.8, rate: 0.7, ref: 30, gap: 0.05 }); this.cam.boom(e.p, 0.2);
  }

  crumble(e) {
    const m = STUFF[e.m] || STUFF[0], [x, y, z] = e.p, h = e.h, size = Math.cbrt(h[0] * h[1] * h[2]) * 2, a = this.few();
    this.p.chips(x, y, z, (3 + size * 5) * a, m[0], { speed: 0.8, size: 0.8 + size * 0.4 });
    if (this.room > 0) { this.p.puff(P.powder, x, y, z, (Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2, 0.5 + size * 0.5, size * 0.3, size * 0.9, { c: m[1], a: 0.34, pull: 1.5 }); this.puffs(1); }
    this.s.play(m[3], { p: e.p, v: 0.3, rate: 1.1 });
  }

  ash(e) {
    const [x, y, z] = e.p, a = this.few();
    this.p.sparks(x, y, z, 7 * a, [7, 2.6, 0.6], { speed: 3, pull: -1.2, drag: 1.2, swirl: 3, life: 1.8 });
    for (let i = 0; i < 2; i++) this.p.puff(P.dark, x, y, z, (Math.random() - 0.5), 1.2, (Math.random() - 0.5), 1.8, 0.3, 1.3, { c: [0.10, 0.09, 0.10], a: 0.5, pull: -0.8 });
    this.puffs(2); this.burning.delete(e.i);
  }

  // --------------------------------------------------------------------------------------- fire, ice

  boom(e) { const i = this.g.impacts; if (e.k === K.comet) { this.dropSky(K.comet); i.comet(e); } else if (e.k === K.frostfire) i.blueFire(e); else i.fire(e); }

  steam(e) {
    if (this.room < 10) return;
    const [x, y, z] = e.p;
    for (let i = 0; i < 2; i++) this.p.puff(P.steam, x, y, z, (Math.random() - 0.5) * 2, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.2 + Math.random(), 0.2, 0.9 + e.r * 0.5, { a: 0.5, pull: -0.9 });
    this.puffs(2); this.s.play('steam', { p: e.p, v: 0.28, gap: 0.12 });
  }

  freeze(e) {
    const [x, y, z] = e.p, R = e.r, a = this.few(), g = this.floor(e.p);
    this.fx.flash([x, y + 0.5, z], mul(COLD, 7 + R * 0.8), 5 + R * 1.5, 0.6);
    if (y - g < R) this.g.blast.glow([x, g, z], { R: R * 1.1, kind: GLOW.frost, T: 0.9 + R * 0.04, c: COLD, k: 1.1, grow: 0.3 });
    for (let i = 0; i < (14 + R * 7) * a; i++) { const q = Math.random() * TAU, d = Math.random() * R; this.p.dot(S.crystal, x + Math.cos(q) * d, g + Math.random() * R * 0.5, z + Math.sin(q) * d, 0, 0.6 + Math.random(), 0, 0.8 + Math.random() * 1.4, 0.10, 0.03, [1.8, 2.8, 3.4], { drag: 1, pull: -0.3, swirl: 3 }); }
    if (y - g < R) { this.snow.mark(1, x, z, R * 1.1, 0.8, 0.45); this.g.traces.freeze(x, z, R); }
    this.s.play('freeze', { p: e.p, v: clamp(0.4 + R * 0.04, 0, 1), ref: 24, gap: 0.15 });
  }

  // The frost runs outwards from the mage.
  nova(pl) { this.g.blast.glow([pl.x, pl.y, pl.z], { R: 20, kind: GLOW.frost, T: 1.6, c: COLD, k: 1.4, grow: 0.5 }); this.novas.push({ x: pl.x, y: pl.y, z: pl.z, t: this.g.clock, R: 19 }); this.fx.wave([pl.x, pl.y + 0.6, pl.z], 24, 1.6, 0.9); this.cam.add(0.4); this.s.play('ice_grow', { v: 0.8, rate: 0.8 }); this.s.play('hit_big', { v: 0.6, rate: 0.9, wet: 0.5 }); this.s.dip(0.35); }

  chill(e) { this.g.impacts.chill(e); }
  shock(e) { this.g.impacts.shock(e); }
  leap(e) { this.g.impacts.leap(e); }
  foePass(e) { this.g.impacts.pass(e); }
  foeBurn(e) { this.g.impacts.caught(e, false); }
  foeGlass(e) { this.g.impacts.caught(e, true); }
  patch(e) { this.g.impacts.patch(e); }

  glacier(e) { this.g.impacts.spikes(e); }
  spike(e) { this.g.impacts.spike(e); }
  fold(e) { this.g.worldfold.begin(e); }
  // Time goes on after the fold: without a sound and without a wave, for the valley opening is both.
  unfolded() { this.g.stopped = false; this.fx.fall.still = false; }
  // A small one that has sat through five winters: a heap of snow, and nothing under it any more.
  foeSnowed(e) { this.g.story?.foeDown(e); this.g.worldfold.heap(e); }
  zero(e) { this.g.impacts.zero(e); this.g.boss?.chilled(e); }
  zeroEnd(e) { this.g.impacts.zeroEnd(e); }

  // ------------------------------------------------------------------------------------ gravity, sky

  well(e) {
    const h = this.fx.hole(e.p, e.r, e.life); this.wells.push({ id: e.id, p: e.p, r: e.r, t: this.g.clock, life: e.life, h, n: 0 });
    this.s.play('gravity_open', { p: e.p, v: 1, ref: 40, wet: 0.3 }); this.s.dip(0.4); this.cam.boom(e.p, 0.2);
    this.g.traces.whirl(e.p[0], e.p[2], e.r * 0.95, e.life);
  }
  wellEnd(e) { this.wells = this.wells.filter((w) => w.id !== e.id); this.g.impacts.wellEnd(e); this.g.boss?.freed(e); }
  // The open hole nearest to a place.
  hole(x, y, z) { let b = null, d = 1e9; for (const w of this.wells) { const l = Math.hypot(w.p[0] - x, w.p[1] - y, w.p[2] - z); if (l < d) { d = l; b = w; } } return b; }
  // It has caught the stove, and stays open for as long as it holds him: it grows on as it did, only more slowly.
  trap(e) {
    const w = this.wells.find((q) => q.id === e.id), on = (q, now) => { const f = clamp01((now - q.t) / q.life); q.life = e.sec / Math.max(0.04, 1 - f); q.t = now - f * q.life; };
    if (w) { on(w, this.g.clock); on(w.h, this.fx.now ?? this.g.clock); }
    this.g.boss?.trap(e);
  }
  skyNear(e) { this.g.boss?.shadowed(e.sec); }
  bossCrash(e) { this.g.boss?.crash(e); }
  foePulled(e) { this.s.play('cinder_hop', { p: e.p, v: 0.6, rate: 1.7, gap: 0.03 }); this.p.sparks(e.p[0], e.p[1], e.p[2], 8, [10, 4, 1], { speed: 3 }); }
  // Swallowed: nothing is left of it but a spark or two, and the hole is a little larger for a moment.
  gone(e) {
    const [x, y, z] = e.into, w = this.hole(x, y, z), R = w ? 0.9 + w.r * 0.1 : 1.4; if (w) w.h.gulp = this.fx.now ?? this.g.clock;
    for (let i = 0; i < 14 * this.few(); i++) { const a = Math.random() * TAU, u = Math.random() * 2 - 1, c = Math.sqrt(1 - u * u), r = R * (1.6 + Math.random()), X = Math.cos(a) * c * r, Y = u * r, Z = Math.sin(a) * c * r, T = 0.16 + Math.random() * 0.16; this.p.dot(S.streak, x + X, y + Y, z + Z, -X / T + Z * 3, -Y / T, -Z / T - X * 3, T, 0.05, 0.02, [9, 4, 1.4], { drag: 0, pull: 0, floor: -99 }); }
    this.fx.flash([x, y, z], mul(VIOLET, 9), 7 + R * 3, 0.25); this.s.play('cinder_die', { p: e.into, v: 0.5, rate: 1.9, gap: 0.04 }); this.s.play('gravity_open', { p: e.into, v: 0.32, rate: 1.9, gap: 0.05 }); this.cam.boom(e.into, 0.12);
  }

  skyfall(e) {
    const q = { ...e, t: this.g.clock, o: { q: [0, 0, 0, 1], kind: e.k, r: 0.01, x: 0, y: 500, z: 0, seed: 0.37, hot: 0 } };
    this.sky.push(q); this.g.balls.extra.push(q.o);
    if (e.k === K.comet) this.s.play('comet', { p: e.p, v: 1, rate: this.cometLen() / e.life, spread: 0, ref: 90 }); else { this.s.play('gravity_open', { v: 0.7, rate: 0.6 }); this.s.play('boss_step', { v: 0.4, rate: 0.5, delay: 0.7 }); }
    this.s.dip(0.3);
  }
  // It goes along with whom it is meant for.
  skyAt(e) { const q = this.sky.find((o) => o.id === e.id); if (q) q.goal = e.p; }
  cometLen() { const b = this.s.buf.get('comet'); return b ? b.b.duration - b.at : 4; }
  dropSky(k) { const i = this.sky.findIndex((q) => q.k === k); if (i < 0) return; this.g.impacts.skyQ = this.sky[i].o.q.slice(); const j = this.g.balls.extra.indexOf(this.sky[i].o); if (j >= 0) this.g.balls.extra.splice(j, 1); this.sky.splice(i, 1); }

  moonHit(e) { this.dropSky(K.moon); this.g.impacts.moonHit(e); }
  moonfall(e) { this.g.impacts.moonfall(e); }

  // Far things from the sky are shown nearer and smaller by the same amount, so that they pass in
  // front of the mountains and never through them.
  fore(o, c) { const x = o.x - c.x, y = o.y - c.y, z = o.z - c.z, k = Math.min(1, 125 / Math.hypot(x, y, z)); o.x = c.x + x * k; o.y = c.y + y * k; o.z = c.z + z * k; o.r *= k; }

  avalanche(e) {
    this.walls.push({ t: this.g.clock, x: e.p[0], z: e.p[2], d: e.d }); this.s.play('hit_big', { v: 0.9, rate: 0.7, wet: 0.7 }); this.s.play('collapse', { v: 0.6, rate: 1.25 }); this.s.dip(0.3); this.cam.add(0.55); this.cam.rise(5.2, 1.9);
  }

  crater(e) {
    const [x, z] = e.p, H = this.g.world.H; this.dug.push(groundAt(H, x, z, craterReach(e.r, e.s) + 1)); if (this.dug.length > 40) this.dug.shift();
    this.g.pits.push([+x.toFixed(2), +z.toFixed(2), +e.r.toFixed(2), +e.d.toFixed(3), e.s || 0]); carveCrater(H, x, z, +e.r.toFixed(2), +e.d.toFixed(3), e.s); this.g.terrain.touched(); this.g.stumps.ground(); this.g.splats.dug(this.g.clock, x, z, e.r * (e.hot ? 1.8 : 1.4));
    this.snow.press(e.hot ? 0 : 5, x, z, e.r * (e.hot ? 1.5 : 1.3), 0.13, e.hot ? 0.02 : 0.12 + Math.min(e.r, 9) * 0.035, Math.random() * TAU, 0); // fire leaves no heaps, it melts them
    const y = heightAt(H, x, z), a = this.few();
    for (let i = 0; i < clamp(e.r * 9, 6, 60) * a; i++) { const q = Math.random() * TAU, v = 1.5 + Math.random() * e.r * 1.6; this.p.bit(this.p.lump, C.snow, x + Math.cos(q) * e.r * 0.4, y + 0.3, z + Math.sin(q) * e.r * 0.4, Math.cos(q) * v, 2.5 + Math.random() * e.r * 1.5, Math.sin(q) * v, 0.07 + Math.random() * 0.06 * (2 + e.r), 2.4); }
  }
  // Time runs back over the moment it was made: the ground closes, and the snow on it is as it was.
  uncrater(e) { const h = this.dug.pop(); if (!h) return; putGround(this.g.world.H, h); this.g.pits.pop(); this.g.terrain.touched(); this.g.stumps.ground(); this.snow.refill(e.p[0], e.p[1], e.r * (e.s ? 3.4 : 2.1)); this.fx.wave([e.p[0], heightAt(this.g.world.H, ...e.p) + 0.5, e.p[1]], e.r * 2.5, 0.6, 0.35); }
  icecrack(e) { this.p.chips(e.p[0], e.p[1], e.p[2], 20, WHITE, { kind: C.ice, speed: 1.6, up: 1.4 }); this.snow.mark(1, e.p[0], e.p[2], e.r * 1.4, 0.9, 0.2); this.s.play('ice_break', { p: e.p, v: 0.8, rate: 0.6, wet: 0.4 }); }

  // ---------------------------------------------------------------------------------------------- time

  timeStop(e) { this.s.play('time_stop', { v: 1, clear: true, spread: 0 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 60, 2.4, 1.1); this.cam.add(0.2); this.g.stopped = true; this.fx.fall.still = true; }
  timeGo() { this.s.play('time_go', { v: 1, clear: true, spread: 0 }); const p = this.g.pl; this.fx.wave([p.x, p.y + 1, p.z], 60, 2.2, 0.8); this.g.stopped = false; this.fx.fall.still = false; this.cam.add(0.25); }
  rewind(e) { this.s.play('rewind', { v: 1, clear: true, spread: 0, rate: 1.25 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 60, 1.8, 1.2); this.g.reversed = true; this.wells = []; this.burning.clear(); while (this.sky.length) this.dropSky(this.sky[0].k); }
  rewound(e) {
    const { g } = this, c = g.clock; this.snowBack(c); g.splats.back(c); for (const q of [g.blast, g.shells, g.icicles, g.leaps.flowers, g.moves.ghosts, g.moves.streaks, g.moves.ribbon]) q.after(c); g.impacts.reset();
    g.reversed = false; this.p.after(c); this.s.play('time_go', { v: 0.7, clear: true, spread: 0 }); this.fx.wave([e.p[0], e.p[1] + 1, e.p[2]], 40, 1.4, 0.8);
  }
  join(e) { const m = STUFF[e.m] || STUFF[0]; this.s.play(m[2], { p: e.p, v: 0.35, rate: 1.5, gap: 0.02 }); this.fx.flash(e.p, [2.2, 3, 4], 3, 0.25); }

  // ------------------------------------------------------------------------------------------ the mage

  jump(e) { this.g.leaps.jump(e); }
  jump2(e) { this.g.leaps.jump2(e); }
  land(e) { this.g.leaps.land(e); }
  dash(e) { this.g.moves.dash(e); }
  dashEnd(e) { this.g.moves.dashEnd(e); }
  stepFreeze(e) { this.g.moves.stepFreeze(e); }
  perfect(e) { this.g.moves.perfect(e); }
  skid(e) { this.g.moves.skid(e); }
  ride(e) { this.g.leaps.ride(e); }
  dismount() { this.g.leaps.dismount(); }
  surge(e) { this.g.stats.surged = (this.g.stats.surged || 0) + 1; this.g.leaps.surge(e); }
  hurt(e) { this.g.leaps.hurt(e); }
  down(e) { this.g.leaps.down(e); this.g.story?.down(); }
  edge(e) { this.g.storm?.around(e); }

  // --------------------------------------------------------------------------------------- cinderlings

  foe(e) { const [x, y, z] = e.p; this.fx.boom([x, y + 0.3, z], 1.2, 0, 0.7); this.p.sparks(x, y, z, 14, [10, 4, 1], { speed: 6 }); this.s.play('cinder_hop', { p: e.p, v: 0.7 }); this.snow.soot(x, z, 1.5, 0.75, 0.3); }
  foeLeap(e) { this.s.play('cinder_hop', { p: e.p, v: 0.7, rate: 1.15 }); }
  foeCrouch(e) { this.s.play('cinder_hop', { p: e.p, v: 0.5, rate: 0.55 }); this.p.sparks(e.p[0], e.p[1] + 0.9, e.p[2], 7, [10, 4, 1], { speed: 3.4 }); }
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
  // It breaks into its own pieces. Frozen ones go like glass; out of the others flies what burned in them.
  foeDead(e) {
    const g = this.g, f = g.foes?.by.get(e.i), p = f ? [f.x, f.y, f.z] : [e.p[0], e.p[1] - 0.4, e.p[2]], [x, , z] = p, y = p[1] + 0.42, n = this.few(), q = this.p, [dx, dz, d] = e.d || [0, 0, 0], k = clamp(0.75 + d / 60, 0.8, 1.7), l = Math.hypot(dx, dz) || 1, D = d ? [dx / l, dz / l] : [0, 0], rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
    g.story?.foeDown(e); if (p[1] < -20) return; if (e.into) { this.gone(e); return; }
    g.wrecks.fall(p, f ? f.yaw : e.yaw || 0, { cold: e.cold, push: D, k, v: e.v });
    if (e.cold) {
      if (f) g.icicles.drop(f.ice, { p: [x, y, z], out: 4.5 * k, push: [D[0] * 2, 1.6, D[1] * 2], floor: p[1] - 0.05, wait: 0.02 });
      for (let i = 0; i < 9 * n; i++) { const a = Math.random() * TAU, u = Math.random() * 1.1 - 0.1, c = Math.cos(u), v = (2.6 + Math.random() * 3.4) * k, L = 0.10 + Math.random() * 0.22; g.blast.crystal([x + Math.cos(a) * c * 0.22, y + Math.sin(u) * 0.24, z + Math.sin(a) * c * 0.22], [Math.cos(a) * c * L, Math.sin(u) * L, Math.sin(a) * c * L], L, 0.018 + Math.random() * 0.022, { v: [Math.cos(a) * c * v + D[0] * 2, Math.sin(u) * v + 1.8, Math.sin(a) * c * v + D[1] * 2], life: 1.5 + Math.random() * 2 }); }
      for (let i = 0; i < 14 * n; i++) q.bit(q.chip, C.ice, x + rnd(0.24), y + rnd(0.26), z + rnd(0.24), rnd(3.6) + D[0] * 2, 0.8 + Math.random() * 3.6, rnd(3.6) + D[1] * 2, 0.02 + Math.random() * 0.055, 1.8 + Math.random() * 1.6);
      for (let i = 0; i < 12 * n; i++) q.dot(S.crystal, x, y, z, rnd(3.4), 0.6 + Math.random() * 3.6, rnd(3.4), 0.6 + Math.random(), 0.075, 0.02, [2.2, 2.8, 3.2], { drag: 1.5, pull: 2.6, swirl: 2 });
      if (this.room > 0) { for (let i = 0; i < 3; i++) q.puff(P.mist, x, y, z, rnd(2.2) + D[0], 0.4 + Math.random(), rnd(2.2) + D[1], 0.55 + Math.random() * 0.3, 0.16, 0.95, { c: [0.82, 0.92, 1], a: 0.42, drag: 3, pull: 0.3 }); this.puffs(3); }
      this.fx.flash([x, y, z], mul(COLD, 5), 5, 0.22); if (y - heightAt(this.g.world.H, x, z) < 1.4) this.snow.mark(1, x, z, 1.1, 0.7, 0.45);
      this.s.play('ice_break', { p: [x, y, z], v: 0.95, rate: 1.05, ref: 22, gap: 0.03 }); this.s.play('glass', { p: [x, y, z], v: 0.7, rate: 0.95, ref: 22, gap: 0.03 }); this.s.play('metal', { p: [x, y, z], v: 0.3, rate: 1.7, gap: 0.05 });
      if (this.near(p) < 22 && Math.abs(g.time - (this.broke1 ?? -9)) > 0.4) { this.broke1 = g.time; this.cam.boom(p, 0.12); g.hitch(0.03); } // when a whole crowd goes, the first one is felt, the rest is seen
      return;
    }
    // The fire that lived in it: a burst, coals that melt their way into the snow, a last wisp of smoke.
    q.sparks(x, y, z, 26 * n, [10, 4.2, 1.1], { speed: 7.5 * k, size: 0.04, dir: [D[0] * 0.5, 0.25, D[1] * 0.5] });
    for (let i = 0; i < 7 * n; i++) q.bit(q.chip, C.ember, x + rnd(0.14), y + rnd(0.14), z + rnd(0.14), rnd(2.8) + D[0] * 2.4 * k, 1.6 + Math.random() * 3.2, rnd(2.8) + D[1] * 2.4 * k, 0.025 + Math.random() * 0.045, 2.6 + Math.random() * 2.4);
    if (this.room > 0) { for (let i = 0; i < 5; i++) q.puff(P.flame, x + rnd(0.1), y, z + rnd(0.1), rnd(1.6) + D[0] * 1.4, 0.8 + Math.random() * 2.2, rnd(1.6) + D[1] * 1.4, 0.18 + Math.random() * 0.16, 0.14, 0.52, { a: 0.8, drag: 2.4 }); for (let i = 0; i < 3; i++) q.puff(P.dark, x, y + 0.1, z, rnd(0.6), 1.2 + Math.random() * 1.2, rnd(0.6), 1.1 + Math.random() * 0.5, 0.16, 0.8, { c: [0.13, 0.12, 0.13], a: 0.34, pull: -1.1, drag: 1.2, swirl: 1 }); this.puffs(6); }
    this.fx.flash([x, y, z], mul(FIRE, 6), 7, 0.28); if (y - heightAt(this.g.world.H, x, z) < 1.4) { this.snow.soot(x + D[0] * 0.3, z + D[1] * 0.3, 0.95 + k * 0.35, 0.72, 0.3); this.snow.mark(3, x, z, 0.42, 0.8, 0.3); }
    this.s.play('cinder_die', { p: [x, y, z], v: 0.9, gap: 0.03 }); this.s.play('metal', { p: [x, y, z], v: 0.75, rate: 0.8, gap: 0.03 }); if (this.near(p) < 22) this.cam.boom(p, 0.1);
  }
  bossHit(e) { if (this.g.shadow?.on) { this.g.shadow.hit(e); return; } this.g.traces.boss(e, this.g.boss?.where(e.part)); this.g.boss?.hit(e); }
  tree() {}
  stumpGone(e) { const s = this.g.stumps.crush(e.i); if (s) { this.splinters(e.p[0], e.p[1] + 0.4, e.p[2], 22, 1.2, s.burnt); this.s.play('wood_break', { p: e.p, v: 0.45, rate: 1.3 }); } }
  splinters(x, y, z, n, v, burnt) {
    for (let k = 0; k < n * this.few(); k++) { const a = Math.random() * TAU, s = (1.2 + Math.random() * 3.6) * v, c = burnt ? [0.04, 0.035, 0.035] : Math.random() < 0.35 ? [0.13, 0.085, 0.06] : [0.62, 0.43, 0.25]; this.p.bit(this.p.chip, C.chip, x + Math.cos(a) * 0.2, y + (Math.random() - 0.5) * 0.3, z + Math.sin(a) * 0.2, Math.cos(a) * s, 1 + Math.random() * 4.5 * v, Math.sin(a) * s, 0.025 + Math.random() * Math.random() * 0.13, 3.5, c); }
  }

  // A tree breaks off. It is watched until it comes down.
  treeDown(i) { this.g.deeds?.felled();
    const g = this.g, w = g.world, t = w.trees[i - w.firstTree]; if (this.falling.has(i) || !g.playing) return; this.falling.set(i, g.clock); if (this.falling.size > 14) return;
    const h = breakOf(w.seed[i]) * t.s, p = [t.x, t.y + h, t.z]; this.s.play('wood_break', { p, v: 0.9, rate: 0.72 + Math.random() * 0.2, ref: 28, gap: 0.05 }); this.dropSnow(i, 1); this.splinters(...p, 26, 1, g.blocks.fix[i * 16 + 10] > 0.3);
    this.p.burst(t.x, t.y + 0.3, t.z, 0.5, { n: 6, lumps: 7, up: 0.8 }); this.cam.boom(p, 0.12);
  }
  // It hits the ground with its whole length: snow flies up on both sides of it.
  treesFall(now) {
    const g = this.g, w = g.world, d = g.blocks.dyn;
    for (const [i, t0] of this.falling) {
      if (g.blocks.state[i] !== 1 || now - t0 > 7 || now < t0 - 1) { this.falling.delete(i); continue; }
      const o = i * 16, qx = d[o + 12], qy = d[o + 13], qz = d[o + 14], qw = d[o + 15], uy = 1 - 2 * (qx * qx + qz * qz); if (uy > 0.3) continue;
      const ux = 2 * (qx * qy - qw * qz), uz = 2 * (qy * qz + qw * qx), h = w.half[i * 3 + 1], x = d[o + 8], y = d[o + 9], z = d[o + 10], top = y + uy * h - heightAt(w.H, x + ux * h, z + uz * h); if (top > h * 0.32) continue;
      this.falling.delete(i); const l = Math.hypot(ux, uz) || 1, nx = -uz / l, nz = ux / l, few = this.few();
      for (let k = 0; k < 9; k++) { const f = -0.8 + k * 0.21, X = x + ux * h * f, Z = z + uz * h * f, Y = heightAt(w.H, X, Z), wide = (1 - k / 9) * h * 0.26 + 0.3; if (y + uy * h * f - Y > 1.6) continue;
        for (const s of [-1, 1]) { if (Math.random() < few) this.p.puff(P.powder, X + nx * s * wide, Y + 0.2, Z + nz * s * wide, nx * s * (2 + Math.random() * 2.5), 0.9 + Math.random() * 1.2, nz * s * (2 + Math.random() * 2.5), 1.1 + Math.random() * 0.8, 0.35, 1.3 + wide, { a: 0.7, drag: 2.4, pull: 1.6 });
          for (let n = 0; n < 3 * few; n++) this.p.bit(this.p.lump, C.snow, X + nx * s * wide, Y + 0.15, Z + nz * s * wide, nx * s * (1.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 2, 1.5 + Math.random() * 3, nz * s * (1.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 2, 0.04 + Math.random() * 0.1, 2.4); }
        g.snow.press(1, X, Z, wide * 1.15, 0.10, 0.08, Math.random() * TAU); }
      const p = [x, y, z]; this.s.play('hit_big', { p, v: 0.55, rate: 0.7, ref: 20, gap: 0.08 }); this.s.play('wood', { p, v: 0.7, rate: 0.55, gap: 0.08 }); this.cam.boom(p, 0.22 + h * 0.02);
    }
  }

  // The snow on a tree comes down in one go.
  dropSnow(i, k = 1) {
    const b = this.g.blocks, w = this.g.world, o = i * 3, x = b.cur[o], y = b.cur[o + 1], z = b.cur[o + 2], h = w.half[i * 3 + 1], s = (this.shed = this.shed || new Map());
    if (s.has(i)) return;
    s.set(i, this.g.clock); b.shake(i, this.g.clock, 0);
    for (let q = 0; q < 4 * k * this.few(); q++) { const f = Math.random(), a = Math.random() * TAU, r = (1 - f) * h * 0.42; this.p.puff(P.powder, x + Math.cos(a) * r, y - h + (0.25 + f * 0.7) * h * 2, z + Math.sin(a) * r, Math.cos(a) * 0.8, -0.5, Math.sin(a) * 0.8, 1.8 + Math.random(), 0.4, 1.4, { a: 0.7, drag: 1.2, pull: 2.6 }); }
    for (let q = 0; q < 22 * k * this.few(); q++) { const f = Math.random(), a = Math.random() * TAU, r = (1 - f) * h * 0.4; this.p.bit(this.p.lump, C.snow, x + Math.cos(a) * r, y - h + (0.25 + f * 0.7) * h * 2, z + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), 0.08 + Math.random() * 0.12, 3); }
    this.puffs(9);
  }

  // Time runs backwards past the moment it came down: it lies on the branches again.
  snowBack(now) { if (this.shed) for (const [i, t] of this.shed) if (t > now) { this.shed.delete(i); this.g.blocks.shake(i, -9, 1); } }

  // What a ball loses on its way: from its rim outwards, never between it and the eye.
  shed_(o, kind, r, vx, vy, vz, sp, dt, n) {
    const { p } = this, ux = vx / sp, uy = vy / sp, uz = vz / sp, l = Math.hypot(ux, uz) || 1, ax = -uz / l, az = ux / l, bx = -uy * az, by = uz * -ax + ux * az, bz = uy * ax;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, c = Math.cos(a), q = Math.sin(a), nx = ax * c + bx * q, ny = by * q, nz = az * c + bz * q, f = Math.random() * dt, R = r * (0.85 + Math.random() * 0.2), w = 0.8 + Math.random() * 1.8 + r * 0.8;
      const x = o.x - vx * f + nx * R, y = o.y - vy * f + ny * R, z = o.z - vz * f + nz * R, X = vx * 0.3 + nx * w, Y = vy * 0.3 + ny * w, Z = vz * 0.3 + nz * w;
      if (kind === K.fire || kind === K.ember) p.dot(S.spark, x, y, z, X, Y, Z, 0.35 + Math.random() * 0.4, 0.016 + r * 0.008, 0.006, [11, 4.2, 1], { pull: 9 });
      else if (kind === K.frostfire) p.dot(S.spark, x, y, z, X, Y, Z, 0.35 + Math.random() * 0.4, 0.016 + r * 0.008, 0.006, [1.6, 5, 12], { pull: 7 });
      else if (kind === K.ice || kind === K.glacier) p.dot(S.crystal, x, y, z, X, Y, Z, 0.4 + Math.random() * 0.4, 0.05 + r * 0.03, 0.015, [1.6, 2.6, 3.4], { pull: 8 });
      else if (kind === K.shock) { if (Math.random() < 0.5) p.dot(S.spark, x, y, z, X, Y, Z, 0.4, 0.018 + r * 0.008, 0.006, [11, 4.2, 1], { pull: 9 }); else p.dot(S.crystal, x, y, z, X, Y, Z, 0.45, 0.05 + r * 0.03, 0.015, [1.6, 2.6, 3.4], { pull: 8 }); }
      else if (kind === K.hole) { const D = r * (2.2 + Math.random() * 1.6), T = 0.3 + Math.random() * 0.15; p.dot(S.streak, o.x + nx * D, o.y + ny * D, o.z + nz * D, vx - (nx * D) / T + bx * c * 5, vy - (ny * D) / T, vz - (nz * D) / T + bz * c * 5, T, 0.014, 0.006, [1.7, 1.5, 2.6], { pull: 0, drag: 0.01, floor: -99 }); }
      else if (r > 0.45) p.bit(p.lump, C.snow, x, y, z, X, Y, Z, (0.015 + Math.random() * 0.035) * (1 + r * 0.5), 1.4);
      else if (Math.random() < 0.5) p.dot(S.flake, x, y, z, X, Y, Z, 0.5, 0.022, 0.012, [1.5, 1.5, 1.5], { pull: 6 });
    }
  }

  // Hurled into the sky: it climbs faster and faster until it is a star, and the star goes out.
  climb(q, dt) {
    const { p } = this, { o } = q, hot = q.id === 'comet', c = hot ? [13, 6, 1.8] : [5, 6, 10]; q.t += dt; const t = q.t, h = 14 * t + 85 * t * t, v = 14 + 170 * t;
    o.x = q.from[0] + q.d[0] * h * 0.10; o.y = q.from[1] + h; o.z = q.from[2] + q.d[1] * h * 0.10; o.hot = 1;
    for (let i = 0; i < 260 * dt * p.quality; i++) { const a = Math.random() * TAU, f = Math.random() * dt, w = 0.4 + Math.random() * 1.6; p.dot(Math.random() < 0.5 ? S.streak : hot ? S.spark : S.flake, o.x + Math.cos(a) * o.r * 0.8, o.y - o.r * 0.6 - v * f, o.z + Math.sin(a) * o.r * 0.8, Math.cos(a) * w, v * (0.1 + Math.random() * 0.25), Math.sin(a) * w, 0.5 + Math.random() * 0.5, 0.035, 0.01, c, { drag: 1.5, pull: 5, floor: -99 }); }
    if (t < 0.8) return true;
    p.dot(S.crystal, o.x, o.y, o.z, 0, 0, 0, 0.7, 5.5, 0.2, mul(c, 1.6), { pull: 0, drag: 1, floor: -99 }); p.dot(S.glow, o.x, o.y, o.z, 0, 0, 0, 0.55, 4.5, 1, mul(c, 0.6), { pull: 0, drag: 1, floor: -99 });
    for (let i = 0; i < 46 * p.quality; i++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, w = Math.sqrt(1 - e * e), s = 10 + Math.random() * 22; p.dot(S.streak, o.x, o.y, o.z, Math.cos(a) * w * s, e * s, Math.sin(a) * w * s, 0.6 + Math.random() * 0.5, 0.09, 0.02, c, { drag: 2.4, pull: 6, floor: -99 }); }
    this.fx.flash([o.x, o.y, o.z], mul(c, 14), 90, 0.6); this.s.play('unlock', { v: 0.35, rate: hot ? 0.8 : 0.6 }); this.cam.add(0.12); return false;
  }

  // The ball that starts an avalanche is smashed into the ground.
  smash(at, r, ball, d) {
    const [x, y, z] = at, g = this.floor(at), { p } = this;
    this.g.shells.burst(at, { r, q: ball.q, seed: ball.seed, kind: K.snow, k: 8, d: [d[0] * 0.5, 0.8, d[1] * 0.5], life: 3.4, floor: g }); p.dens = this.few(); p.burst(x, y, z, r * 0.8, { n: 6, lumps: 30, glints: 14, dir: [d[0] * 0.5, 0.8, d[1] * 0.5] }); p.dens = p.quality;
    this.g.traces.burst({ p: [x, g + 0.2, z], r: r * 1.3, v: 14, d: [d[0], 0, d[1]], k: 0 }); this.fx.wave([x, g + 0.4, z], 16, 1.5, 0.6); this.cam.add(0.5); this.g.hitch(0.06); this.s.play('hit_big', { v: 1, rate: 0.75, wet: 0.5 });
  }

  // A snowball leaves the staff: light and a few crumbs, nothing that hides it.
  puffAt(p, kind, v, r = 0.2) {
    const l = Math.hypot(...v) || 1, c = kind === K.fire ? FIRE : kind === K.hole ? VIOLET : COLD, n = r > 0.45 ? 5 + r * 4 : 3;
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, w = 1 + Math.random() * 2 * (0.6 + r); this.p.bit(this.p.lump, C.snow, p[0] + Math.cos(a) * r, p[1] - r * 0.5 * Math.random(), p[2] + Math.sin(a) * r, Math.cos(a) * w + (v[0] / l) * 2, Math.random() * 1.6, Math.sin(a) * w + (v[2] / l) * 2, 0.012 + Math.random() * 0.03 * (0.6 + r), 1.2); }
    this.fx.flash(p, mul(c, kind ? 7 : 2.4), 4 + r * 2, 0.16);
  }

  look(L) { for (let k = 0; k < L.length; k += 6) { const i = L[k], h = L[k + 2]; if (h > 0.5) this.burning.set(i, { heat: h, n: Math.random() }); else this.burning.delete(i); } }

  // ------------------------------------------------------------------------------------ what goes on

  update(dt, lamps) {
    const { g, p, s } = this, cam = g.engine.cam.position, clock = g.clock, still = g.stopped || g.reversed;
    this.t += dt; if (g.reversed) this.snowBack(clock); this.room = Math.min(260, this.room + dt * 420);
    this.cold = damp(this.cold, g.stopped && !g.worldfold.on ? 1 : (g.moves?.hush || 0) * 0.45, 7, dt); this.back = damp(this.back, g.reversed ? 1 : 0, 6, dt);
    const u = g.engine.post.u; u.uCold.value = this.cold; u.uRewind.value = this.back; s.cold = Math.max(this.cold, this.back * 0.5);
    let roll = 0, rollR = 1, rollP = 0, slide = 0, fire = 0;

    for (const o of g.balls.map.values()) {
      const a = o.b, kind = a[12], st = a[13], r = o.r, vx = a[9], vy = a[10], vz = a[11], sp = Math.hypot(vx, vy, vz), dc = Math.hypot(o.x - cam.x, o.y - cam.y, o.z - cam.z);
      const hung = st === 0 && a[15] > 0.05;
      if (kind === K.fire || kind === K.ember) lamps.push([o.x, o.y, o.z, 8 + r * 7, 1.1 * (4 + r * 5), 0.40 * (4 + r * 5), 0.09 * (4 + r * 5)]);
      else if (kind === K.shock && st !== 0) lamps.push([o.x, o.y, o.z, 7 + r * 5, 5, 4.6, 6]);
      else if (kind === K.frostfire) lamps.push([o.x, o.y, o.z, 8 + r * 6, 1.4, 4.4, 9.5]);
      else if (kind === K.hole) lamps.push([o.x, o.y, o.z, 8, 3.4, 2, 7]);
      else if (kind === K.ice) lamps.push([o.x, o.y, o.z, 5, 1, 2.2, 3]);
      if (kind === K.glacier) g.shells.spiky.push({ x: o.x, y: o.y, z: o.z, r, q: o.q, seed: o.seed, grown: 1, light: 0.22 }); else if (kind === K.zero) g.shells.ferny.push({ x: o.x, y: o.y, z: o.z, r, q: o.q, light: 0.3 }); else if (kind === K.hole) this.fx.lens.push({ p: [o.x, o.y, o.z], r: r * 1.02, a: 1, f: 0.2, seed: o.seed * 9, bend: 0.8 });
      if (hung && !still) continue;
      if (still) { o.trail = clock; continue; }
      o.dist += sp * dt;
      const flies = st === 1 && !a[14];
      if (st === 0 || flies) { // in the air: nothing may hide the ball, only small solid things leave its rim and fall
        const step = 0.62 + dc * 0.012, n = Math.min(4, Math.floor(o.dist / step)); if (n > 0) { o.dist -= n * step; if (sp > 1 && kind !== K.fold) this.shed_(o, kind, r, vx, vy, vz, sp, dt, n); }
        if (flies) { this.trail.delete(o.id); if (!g.flight.ball(o, kind, r, vx, vy, vz, sp, dt, lamps) && kind === K.shock) lamps.push([o.x, o.y, o.z, 7 + r * 5, 5, 4.6, 6]); }
        continue;
      }
      // on the ground: a furrow, and snow thrown up on both sides
      const touch = a[14] > 0, gy = heightAt(g.world.H, o.x, o.z), ice = gy < LAKE.level && overLake(o.x, o.z), hv = Math.hypot(vx, vz);
      const step = Math.max(0.16, r * 0.3);
      if (touch && !ice) {
        const w = this.trail.get(o.id) || { x: o.x, z: o.z }; let dx = o.x - w.x, dz = o.z - w.z, d = Math.hypot(dx, dz);
        if (d > 6) { w.x = o.x; w.z = o.z; d = 0; }
        while (d > step) { w.x += (dx / d) * step; w.z += (dz / d) * step; this.g.traces.furrow(kind, w.x - (dx / d) * step * 0.5, w.z - (dz / d) * step * 0.5, dx, dz, r, step); dx = o.x - w.x; dz = o.z - w.z; d = Math.hypot(dx, dz); }
        this.trail.set(o.id, w);
      } else this.trail.delete(o.id);
      if (touch && hv > 2.5 && this.room > 0) {
        const lawn = !ice && g.impacts.grass(o.x, o.z);
        o.spray = (o.spray || 0) + dt * hv * (0.8 + r * 0.9) * (ice ? 0.3 : 1) * p.quality;
        while (o.spray > 1) {
          o.spray--;
          const side = Math.random() < 0.5 ? -1 : 1, nx = -vz / hv, nz = vx / hv, w = r * (0.35 + Math.random() * 0.4) * side, back = -r * (0.1 + Math.random() * 0.5), x = o.x + nx * w + (vx / hv) * back, z = o.z + nz * w + (vz / hv) * back;
          if (lawn && Math.random() < 0.78) { p.crumb(x, gy + 0.1, z, nx * side * (1 + Math.random() * 2.8) + vx * 0.3, 1.2 + Math.random() * hv * 0.2, nz * side * (1 + Math.random() * 2.8) + vz * 0.3, (0.018 + Math.random() * Math.random() * 0.06) * (1 + r * 0.5), 1.6); if (Math.random() < 0.14) p.puff(P.powder, x, gy + 0.08, z, nx * side * 1.6 + vx * 0.1, 0.4, nz * side * 1.6 + vz * 0.1, 0.4 + Math.random() * 0.3, 0.1, 0.3 + r * 0.16, { c: SOIL, a: 0.24, drag: 2.8, pull: 2 }); continue; }
          if (Math.random() < 0.28) { p.puff(P.powder, x + nx * side * r * 0.3, gy + 0.08, z + nz * side * r * 0.3, nx * side * (1.6 + Math.random() * hv * 0.2) + vx * 0.12, 0.5 + Math.random() * hv * 0.05, nz * side * (1.6 + Math.random() * hv * 0.2) + vz * 0.12, 0.3 + Math.random() * 0.25, 0.08 + r * 0.06, 0.22 + r * 0.2, { a: 0.55, drag: 2.6, pull: 4 }); this.room--; }
          p.bit(p.lump, C.snow, x, gy + 0.15, z, nx * side * (1 + Math.random() * 3.4) + vx * 0.35, 1.3 + Math.random() * hv * 0.22, nz * side * (1 + Math.random() * 3.4) + vz * 0.35, (0.02 + Math.random() * Math.random() * 0.07) * (1 + r * 0.8), 1.6);
        }
      }
      if ((kind === K.fire || kind === K.frostfire) && touch && Math.random() < dt * (6 + hv * 2)) this.shed_(o, kind, r, vx, 0, vz, Math.max(hv, 0.1), dt, 1);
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

    if (this.falling.size) this.treesFall(clock);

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
        if (Math.random() < 0.10) p.puff(P.powder, x, y, z, vx - vz * t, vy, vz + vx * t, life * 0.9, 0.35, 0.10, { a: 0.4, drag: 0.02, pull: 0, swirl: 0, floor: -99 }); else p.dot(S.streak, x, y, z, vx - vz * t, vy, vz + vx * t, life * 0.9, 0.03, 0.02, [1.6, 1.4, 2.6], { drag: 0.02, pull: 0, floor: -99 });
      }
    }

    // Moon and comet on their way.
    for (const q of this.sky) {
      if (q.goal && !still) for (let i = 0; i < 3; i++) q.p[i] = damp(q.p[i], q.goal[i], 16, dt);
      const f = clamp01((clock - q.t) / q.life), o = q.o; this.cam.heaven = [o.x, o.y + o.r * 0.5, o.z];
      if (q.k === K.moon) {
        const e = f * f * f, b = 1 - e; o.x = q.p[0] + q.d[0] * 300 * b; o.z = q.p[2] + q.d[1] * 300 * b; o.y = q.p[1] + lerp(176, q.r * 0.62, e); o.r = q.r * smooth(0, 0.06, f) * lerp(3.4, 1, e); this.fore(o, cam);
        const a = 0.7 - f * 0.9; o.q = [Math.sin(a / 2) * 0.6, Math.sin(a / 2) * 0.8, 0, Math.cos(a / 2)]; o.hot = 1.1 - e * 0.5; o.kind = K.moon;
        lamps.push([o.x, o.y, o.z, 60 + q.r * 5, 18 * f, 23 * f, 36 * f]); this.cam.add(dt * f * f * 1.6); s.loop('well_loop', f * 0.8, 0.5 + f * 0.4); this.shade = f;
        if (!still && f > 0.25) { const n = dt * 90 * f * p.quality; for (let i = 0; i < n; i++) { const an = Math.random() * TAU, d = Math.sqrt(Math.random()) * 19, x = q.p[0] + Math.cos(an) * d, z = q.p[2] + Math.sin(an) * d; p.dot(S.flake, x, heightAt(g.world.H, x, z) + 0.1, z, 0, 1 + f * 5, 0, 1.4, 0.05, 0.03, [1.7, 1.9, 2.4], { pull: -2 * f, drag: 0.4, swirl: 2 }); } }
      } else {
        const b = 1 - f; o.x = q.p[0] + q.d[0] * 122 * b - q.d[1] * 88 * b; o.z = q.p[2] + q.d[1] * 122 * b + q.d[0] * 88 * b; o.y = q.p[1] + 104 * b + q.r * 0.4; o.r = q.r * smooth(0, 0.1, f); o.kind = K.comet;
        const a = this.t * 5; o.q = [Math.sin(a / 2) * 0.7, 0, Math.sin(a / 2) * 0.7, Math.cos(a / 2)]; lamps.push([o.x, o.y, o.z, 70, 130, 60, 18]); this.cam.add(dt * f * 1.5);
        const v = [-q.d[0] * 122 + q.d[1] * 88, -104, -q.d[1] * 122 - q.d[0] * 88], l = Math.hypot(...v), n = still ? 0 : dt * 110 * p.quality;
        g.blast.tail({ x: o.x, y: o.y, z: o.z, r: o.r, d: [-v[0] / l, -v[1] / l, -v[2] / l], L: 90 * smooth(0, 0.3, f), k: 1 });
        for (let i = 0; i < n; i++) { const k = Math.random() * dt, a = Math.random() * TAU, h = Math.random() * 2 - 1, w = Math.sqrt(1 - h * h), e = [Math.cos(a) * w, h, Math.sin(a) * w]; p.dot(Math.random() < 0.6 ? S.spark : S.streak, o.x - (v[0] / q.life) * k + e[0] * o.r, o.y - (v[1] / q.life) * k + e[1] * o.r, o.z - (v[2] / q.life) * k + e[2] * o.r, (v[0] / q.life) * 0.35 + e[0] * 9, (v[1] / q.life) * 0.35 + e[1] * 9, (v[2] / q.life) * 0.35 + e[2] * 9, 0.6 + Math.random() * 0.6, 0.05, 0.01, [12, 4.6, 1.1], { pull: 7, drag: 0.9, floor: -99 }); }
      }
    }
    if (!this.sky.some((q) => q.k === K.moon)) this.shade = damp(this.shade || 0, 0, 3, dt);

    // The wall of snow.
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i], t = clock - w.t;
      if (t > 4.2 || t < 0) { this.walls.splice(i, 1); continue; }
      const front = -7 + t * 17, k = smooth(4.2, 2.4, t); slide = Math.max(slide, k); this.cam.add(dt * 0.9 * k);
      if (still) continue;
      const n = dt * 150 * k * p.quality;
      for (let q = 0; q < n; q++) {
        const sx = (Math.random() - 0.5) * 21, b = front - Math.random() * 7, x = w.x + w.d[0] * b - w.d[1] * sx, z = w.z + w.d[1] * b + w.d[0] * sx, y = heightAt(g.world.H, x, z), v = 9 + Math.random() * 8;
        if (Math.random() < 0.16) p.puff(P.powder, x, y + 0.2, z, w.d[0] * v, 0.8 + Math.random() * 1.4, w.d[1] * v, 0.45 + Math.random() * 0.4, 0.4, 1.1 + Math.random() * 0.7, { a: 0.6, drag: 1.6, pull: 3 });
        if (Math.random() < 0.24) this.snow.press(5, x, z, 0.7 + Math.random() * 0.7, 0.10, 0.12, Math.atan2(w.d[0], w.d[1]), 0.8); if (Math.random() < 0.04) this.g.traces.spray([x, y + 0.4 + Math.random() * 2, z], 1.6, 1, [w.d[0], 0, w.d[1]], { along: 2.4 });
        if (Math.random() < 0.7) p.bit(p.lump, C.snow, x, y + 0.4, z, w.d[0] * v * 1.4 + (Math.random() - 0.5) * 5, 2 + Math.random() * 6, w.d[1] * v * 1.4 + (Math.random() - 0.5) * 5, 0.04 + Math.random() * Math.random() * 0.24, 1.8);
      }
    }

    // Winter coming back round a fire that has gone out.
    for (const h of g.hearths) if (h.out && h.t0 !== undefined) h.v.z = h.r * (1 - smooth(0, 1, (clock - h.t0) / 2.4));

    // Frost running out over the ground.
    for (let i = this.novas.length - 1; i >= 0; i--) { const n = this.novas[i], t = (clock - n.t) / (n.T || 0.5), r = Math.min(1, t) * n.R; if (t > 1.05 || t < 0) { this.novas.splice(i, 1); continue; } for (let q = 0; q < 9 * p.quality; q++) { const a = Math.random() * TAU, x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r, y = heightAt(g.world.H, x, z); if (q % 3 === 0) this.g.blast.crystal([x, y - 0.05, z], [Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7], 0.3 + Math.random() * 0.5, 0.05, { grow: 0.1, life: 2.2 + Math.random(), light: 1 }); p.bit(p.chip, C.ice, x, y + 0.2, z, Math.cos(a) * 5, 2 + Math.random() * 4, Math.sin(a) * 5, 0.05 + Math.random() * 0.1, 1.6); } }

    // What is being packed overhead, and what hangs there.
    const F = g.spells.forge, c = F.on ? F.r : 0; if (c > 0) s.loop('charge_loop', 0.3 + clamp01(c / 2.2) * 0.45, 0.85 + clamp01(c / 2.2) * 0.5);
    F.lamps(lamps); g.spells.clock.lamps(lamps);

    // Drift: thin veils of snow blown along the ground.
    if (!still) {
      this.haze += dt * 3.2 * p.quality;
      while (this.haze > 1) { this.haze--; const a = Math.random() * TAU, d = 6 + Math.random() * 34, x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d, W = U.uWind.value; if (Math.hypot(x, z) < 185) p.puff(P.mist, x, floorAt(g.world.H, x, z) + 0.25, z, W.x * 3.4, 0.1, W.z * 3.4, 3.2 + Math.random() * 2, 0.7, 2.2, { a: 0.13, drag: 0.12, pull: 0, swirl: 1 }); }
      // Chimneys of the houses that are still warm.
      this.chim += dt * 2.6;
      while (this.chim > 1) { this.chim--; for (const h of g.hearths) if (!h.out && h.top) { const [x, y, z] = h.top, d = Math.hypot(x - cam.x, z - cam.z); if (d < 190) p.puff(P.smoke, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, 0.4, 1.9, 0.2, 5 + Math.random() * 3, 0.45, 2.5 + Math.random() * 1.2, { c: [0.74, 0.72, 0.77], a: 0.32, drag: 0.5, pull: -0.45, swirl: 1.6, floor: -99 }); } }
    }
    s.loop('roll_loop', roll * 1.05, rollR, rollP); s.loop('fire_loop', Math.max(fire, g.impacts.burns || 0), 1); s.loop('slide_loop', slide * 0.9, 0.8);
    s.loop('wind_loop', 0.16 + clamp01((cam.y - 8) / 40) * 0.2 + clamp01(g.speed / 26) * 0.28 + g.flight.wind * 0.8, 0.9 + clamp01(g.speed / 30) * 0.35 + g.flight.wind * 0.25); g.flight.wind = 0;
  }
}
const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
