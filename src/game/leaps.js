// Off the ground and back to it: jumps, the flower of ice under the second one, landings light and heavy, getting
// onto a snowball and off it again, the surge out of a ball, and what a blow does to the mage.
import { clamp01, smooth, TAU } from '../core/util.js';
import { GLOW } from '../render/blast.js';
import { Flowers } from '../render/flower.js';
import { C, P, S, SOIL, T } from '../render/particles.js';
import { heightAt, LAKE, overLake } from '../world/height.js';

const R = Math.random, r2 = (k) => (Math.random() - 0.5) * k;
const SHINE = [1.9, 2.5, 3.2], PALE = [1.7, 1.9, 2.2], COLD = [1.6, 2.8, 4.2], DUST = [0.72, 0.68, 0.62], WHITE = [0.9, 0.95, 1];

export class Leaps {
  constructor(game) {
    this.g = game; this.p = game.parts; this.fx = game.fx; this.s = game.sound; this.cam = game.camera; this.m = game.mage;
    this.flowers = new Flowers(game.engine, game.world.H);
    this.fresh();
  }
  fresh() { this.flowers.clear(); this.ramp = null; this.wound = null; this.jet = null; this.rush = 0; this.lines = 0; this.melt = 0; }

  // What lies underfoot: snow, thawed ground, ice, or boards and stone.
  under(x, y, z) { const h = heightAt(this.g.world.H, x, z); return h < LAKE.level && overLake(x, z) && y < LAKE.level + 0.4 ? 'ice' : y - h < 0.4 ? (this.g.impacts.grass(x, z) ? 'grass' : 'snow') : 'floor'; }
  // Is the mage looking where they are going (1) or backwards (-1)?
  ahead(vx, vz) { const y = this.m.yaw; return vx * Math.sin(y) + vz * Math.cos(y) < -0.2 ? -1 : 1; }

  // Snow thrown up by the feet: a crown of lumps that draw tails of powder behind them, and low fans of powder.
  // It is thrown against vx, vz.
  kick(x, y, z, vx, vz, k) {
    const { p } = this, v = Math.hypot(vx, vz), b = clamp01(v / 10), dx = v > 1 ? (vx / v) * b : 0, dz = v > 1 ? (vz / v) * b : 0, n = Math.round((12 + 14 * k) * p.quality), m = Math.round((9 + 11 * k) * p.quality);
    for (let i = 0; i < n; i++) {
      const a = ((i + R()) / n) * TAU, el = 0.75 + R() * 0.6, s = (2.6 + R() * 3.0) * (0.85 + 0.65 * k), c = Math.cos(el) * s, sz = (0.018 + R() * R() * 0.062) * (0.85 + 0.6 * k), X = Math.cos(a), Z = Math.sin(a);
      p.streak(p.lump, C.snow, x + X * 0.18, y + 0.08, z + Z * 0.18, X * c - dx * 2.2, Math.sin(el) * s, Z * c - dz * 2.2, sz, 1.3 + R(), { w: sz * 1.8, T: 0.10 + R() * 0.08, k: T.snow, a: 0.7, wob: 0.03 });
    }
    for (let i = 0; i < m; i++) {
      const a = ((i + R()) / m) * TAU, s = (1.5 + R() * 2.4) * (0.8 + 0.7 * k), X = Math.cos(a), Z = Math.sin(a);
      p.puff(P.powder, x + X * 0.16, y + 0.07, z + Z * 0.16, X * s - dx * 2.6, 0.6 + R() * (1.5 + 1.2 * k), Z * s - dz * 2.6, 0.38 + R() * 0.38, 0.09, 0.40 + 0.3 * k + R() * 0.2, { a: 0.66, drag: 2.9, pull: 2.6, floor: y });
    }
  }
  // The same where the ground has thawed: crumbs of earth, torn grass and a little dust.
  turf(x, y, z, vx, vz, k) {
    const { p } = this, v = Math.hypot(vx, vz), b = clamp01(v / 10), dx = v > 1 ? (vx / v) * b : 0, dz = v > 1 ? (vz / v) * b : 0, n = Math.round((16 + 26 * k) * p.quality), m = Math.round((5 + 8 * k) * p.quality);
    for (let i = 0; i < n; i++) { const a = ((i + R()) / n) * TAU, el = 0.8 + R() * 0.55, s = (2.0 + R() * 2.6) * (0.85 + 0.65 * k), c = Math.cos(el) * s, X = Math.cos(a), Z = Math.sin(a); p.crumb(x + X * 0.17, y + 0.07, z + Z * 0.17, X * c - dx * 2.2, Math.sin(el) * s, Z * c - dz * 2.2, (0.016 + R() * R() * 0.046) * (0.85 + 0.6 * k), 1.3 + R()); }
    for (let i = 0; i < m; i++) { const a = ((i + R()) / m) * TAU, s = (1.1 + R() * 1.8) * (0.8 + 0.7 * k), X = Math.cos(a), Z = Math.sin(a); p.puff(P.powder, x + X * 0.16, y + 0.06, z + Z * 0.16, X * s - dx * 2, 0.3 + R() * (0.7 + 0.7 * k), Z * s - dz * 2, 0.4 + R() * 0.4, 0.08, 0.32 + 0.24 * k + R() * 0.12, { c: SOIL, a: 0.26, drag: 3, pull: 1.8, floor: y }); }
  }
  // A ring of powder that is pressed out from under the mage and runs off low over the ground.
  wall(x, y, z, r, k, c, a_ = 0.66) {
    const { p } = this, n = Math.round((22 + 16 * k) * p.quality);
    for (let i = 0; i < n; i++) { const a = ((i + R()) / n) * TAU, X = Math.cos(a), Z = Math.sin(a), u = 5.2 + R() * (3 + 3.4 * k), h = R(); p.puff(P.powder, x + X * r, y + 0.05, z + Z * r, X * u, 0.4 + (1.2 + 1.3 * k) * h, Z * u, 0.34 + R() * 0.3 + 0.1 * k, 0.10, 0.36 + 0.24 * k + R() * 0.2, { c, a: a_, drag: 3.1, pull: 3.4, floor: y }); }
  }
  // The same on ice, and on boards and stone.
  chip(x, y, z, k) { const { p } = this; p.chips(x, y + 0.05, z, 5 + 9 * k, WHITE, { kind: C.ice, speed: 0.7 + k * 0.6, up: 0.5 + k * 0.5, size: 0.35 + 0.3 * k }); for (let i = 0; i < (10 + 16 * k) * p.quality; i++) { const a = R() * TAU, u = 1.5 + R() * (3 + 3 * k); p.dot(S.crystal, x, y + 0.06, z, Math.cos(a) * u, 0.6 + R() * 2.4, Math.sin(a) * u, 0.4 + R() * 0.5, 0.06, 0.015, SHINE, { drag: 1.8, pull: 6 }); } }
  dust(x, y, z, k) { const { p } = this; for (let i = 0; i < (7 + 9 * k) * p.quality; i++) { const a = R() * TAU, u = 1.2 + R() * (1.8 + 2 * k); p.puff(P.powder, x + Math.cos(a) * 0.2, y + 0.06, z + Math.sin(a) * 0.2, Math.cos(a) * u, 0.2 + R() * 0.6, Math.sin(a) * u, 0.4 + R() * 0.4, 0.08, 0.34 + 0.25 * k, { c: DUST, a: 0.3, drag: 3, pull: 1, floor: y }); } p.chips(x, y + 0.05, z, 2 + 5 * k, [0.5, 0.42, 0.34], { speed: 0.5 + 0.4 * k, up: 0.4 + 0.4 * k, size: 0.3 }); }
  // Both boots, side by side.
  feet(x, z, depth, ridge) { const y = this.m.yaw, a = Math.cos(y) * 0.13, b = -Math.sin(y) * 0.13; for (const s of [-1, 1]) this.g.snow.print(x + a * s, z + b * s, 0.24, depth, ridge, y); }
  // The air that is dragged along: thin lines beside the body.
  air(x, y, z, vx, vy, vz, n) { const { p } = this; for (let i = 0; i < n * p.quality; i++) { const a = R() * TAU, r = 0.32 + R() * 0.3; p.dot(S.streak, x + Math.cos(a) * r, y + R() * 1.5, z + Math.sin(a) * r, vx, vy * (0.7 + R() * 0.6), vz, 0.16 + R() * 0.16, 0.009, 0.004, PALE, { pull: 0, drag: 2.4, a: 0.6 }); } }
  // Flakes that have been stirred up and sink slowly.
  stir(x, y, z, r, n, up = 1) { const { p } = this; for (let i = 0; i < n * p.quality; i++) { const a = R() * TAU, u = r * (0.4 + R()); p.dot(R() < 0.75 ? S.flake : S.crystal, x + Math.cos(a) * r * 0.5, y + 0.1 + R() * 0.4, z + Math.sin(a) * r * 0.5, Math.cos(a) * u * 1.6, (0.6 + R() * 2.6) * up, Math.sin(a) * u * 1.6, 1.1 + R() * 1.4, 0.05 + R() * 0.03, 0.02, SHINE, { drag: 1.9, pull: 1.3, swirl: 2.2, floor: y }); } }

  // -------------------------------------------------------------------------------------------------- up

  jump(e) {
    if (e.off) return this.off(e);
    const { p, g, s, m } = this, [x, y, z] = e.p, [vx, vz] = e.d || [0, 0], v = Math.hypot(vx, vz), on = this.under(x, y, z);
    if (on === 'snow') { this.kick(x, y, z, vx, vz, 0.25 + clamp01(v / 13) * 0.6); if (!e.skate) this.feet(x, z, 0.17, 0.07); } else if (on === 'grass') this.turf(x, y, z, vx, vz, 0.15 + clamp01(v / 13) * 0.5); else if (on === 'ice') this.chip(x, y, z, 0.3); else this.dust(x, y, z, 0.25);
    this.air(x, y, z, vx * 0.8, 9, vz * 0.8, 14);
    m.act('JumpUp'); m.cloth?.push(0, -6, 0); this.cam.shove(0, -1.3, 0); s.play('jump', { v: 0.5 });
    if (e.skate && v > 4) { // off the end of a little ramp of ice
      this.ramp = { t: g.clock, d: [vx / v, vz / v] }; s.play('skate_push', { v: 0.5, rate: 1.1 }); m.tipBy(vx / v, vz / v, -1.2);
      for (let i = 0; i < 22 * p.quality; i++) p.dot(S.crystal, x + r2(0.5), y + 0.05, z + r2(0.5), vx * (0.3 + R() * 0.5) + r2(4), 1.5 + R() * 5, vz * (0.3 + R() * 0.5) + r2(4), 0.5 + R() * 0.5, 0.07, 0.015, SHINE, { drag: 1.4, pull: 7 });
    }
  }

  // Once more, off nothing: a flower of ice opens under the feet, bears the push and breaks.
  jump2(e) {
    const { p, g, s, m } = this, [x, y0, z] = e.p, [vx, vz] = e.d || [0, 0], v = Math.hypot(vx, vz), y = y0 - 0.03, q = p.quality;
    this.flowers.open(x, y, z, [vx, vz], 1.2, g.clock);
    this.fx.flash([x, y, z], COLD, 7, 0.28); this.fx.wave([x, y, z], 2.6, 0.55, 0.3);
    for (let i = 0; i < 20 * q; i++) { const a = R() * TAU, c = Math.cos(a), k = Math.sin(a), u = 5 + R() * 6; p.dot(S.crystal, x + c * 0.4, y + 0.03, z + k * 0.4, c * u, 0.2 + R() * 1.2, k * u, 0.35 + R() * 0.5, 0.085, 0.015, SHINE, { drag: 3.4, pull: 1.4 }); }
    this.stir(x, y - 0.1, z, 1, 18, 0.4); this.air(x, y, z, vx * 0.8, 10, vz * 0.8, 16);
    this.wound = { t: g.clock, a: R() * TAU };
    if (v > 3.5) m.flip(this.ahead(vx, vz), 0.52); else m.jumpT = 0; // straight up: a second push, no turn
    m.shake(0.5); m.cloth?.push(0, -4, 0); this.cam.punch(1.1); this.cam.shove(0, -1.5, 0);
    s.play('twirl', { v: 0.6, clear: true }); s.play('freeze', { v: 0.4, rate: 1.55, clear: true }); s.play('jump', { v: 0.35, rate: 1.22 });
  }

  // ------------------------------------------------------------------------------------------------ down

  land(e) {
    const { p, g, s, m } = this, [x, y, z] = e.p, [vx, vz] = e.d || [0, 0], v = Math.hypot(vx, vz), on = this.under(x, y, z), k = clamp01((e.v - 5) / 9.5);
    this.wound = null; if (e.v > 14.5) return this.stomp(e, on, clamp01((e.v - 14.5) / 14));
    if (on === 'snow') { this.kick(x, y, z, -vx * 0.8, -vz * 0.8, 0.1 + 0.8 * k); this.feet(x, z, 0.13 + 0.09 * k, 0.05 + 0.04 * k); if (k > 0.4) g.snow.press(2, x, z, 0.5 + 0.35 * k, 0.05 * k, 0.07 * k); } else if (on === 'grass') { this.turf(x, y, z, -vx * 0.8, -vz * 0.8, 0.1 + 0.8 * k); this.feet(x, z, 0.13 + 0.09 * k, 0.04); } else if (on === 'ice') this.chip(x, y, z, 0.6 * k); else this.dust(x, y, z, 0.7 * k);
    m.act('Land'); m.cloth?.push(0, 3 + 4 * k, 0); if (v > 4) m.tipBy(vx / v, vz / v, 0.7 + 1.1 * k); this.cam.shove(0, -(1 + 2.6 * k), 0); this.cam.add(k * 0.1);
    s.play(on === 'grass' ? 'land_turf' : 'land', { v: 0.3 + k * 0.5 }); void p;
  }

  // From high up: the ground gives way under the mage and a ring of snow runs off. At a run it ends in a roll.
  stomp(e, on, k) {
    const { p, g, s, m } = this, [x, y, z] = e.p, [vx, vz] = e.d || [0, 0], v = Math.hypot(vx, vz), I = g.impacts, at = [x, y, z];
    if (v > 4.5) { m.flip(this.ahead(vx, vz), 0.56, true); g.impacts.later(0.3, () => { const u = this.under(g.pl.x, g.pl.y, g.pl.z); if (g.pl.ground && u === 'grass') this.turf(g.pl.x, g.pl.y, g.pl.z, -g.pl.vx, -g.pl.vz, 0.7); if (u === 'snow' && g.pl.ground) { this.kick(g.pl.x, g.pl.y, g.pl.z, -g.pl.vx, -g.pl.vz, 0.6); if (g.moves.snowy(g.pl.x, g.pl.y, g.pl.z)) g.snow.cut(4, g.pl.x, g.pl.z, 0.36, 0.12, 0.10, Math.atan2(vx, vz), 0.7); } }); } else m.act('Stomp');
    if (on === 'snow') {
      I.spout([x, y + 0.1, z], 16 + 16 * k, 5 + 3.6 * k, 0.055 + 0.035 * k, { r: 0.4, el: 1.0, spread: 0.55, d: [vx * 0.05, 0, vz * 0.05] });
      I.surge([x, 0, z], { from: 0.55, R: 3.4 + 3.4 * k, h: 0.26 + 0.24 * k, T: 0.55 + 0.2 * k }); this.wall(x, y, z, 0.7 + 0.2 * k, k); this.kick(x, y, z, 0, 0, 0.1);
      if (g.moves.snowy(x, y, z)) { g.snow.cut(8, x, z, 1.05 + 0.6 * k, 0.2 + 0.1 * k, 0.17 + 0.08 * k, R() * TAU); this.feet(x, z, 0.32, 0.06); }
      m.dusty(0.42 + 0.38 * k); this.stir(x, y, z, 1.6 + k, 26 + 16 * k, 1.5);
    } else if (on === 'grass') { // clods fly up, and the turf is torn open round the feet
      this.turf(x, y, z, 0, 0, 0.9 + 0.9 * k); this.wall(x, y, z, 0.6 + 0.2 * k, k * 0.6, SOIL, 0.34);
      for (let i = 0; i < (14 + 16 * k) * p.quality; i++) { const a = R() * TAU, u = 1.6 + R() * (2.4 + 2 * k); p.crumb(x + Math.cos(a) * 0.4, y + 0.1, z + Math.sin(a) * 0.4, Math.cos(a) * u, 3 + R() * (3.4 + 2.6 * k), Math.sin(a) * u, 0.04 + R() * R() * (0.07 + 0.05 * k), 2 + R()); }
      g.snow.cut(8, x, z, 1.05 + 0.6 * k, 0.24 + 0.1 * k, 0.2 + 0.08 * k, R() * TAU); g.snow.mark(0, x, z, 0.9 + 0.5 * k, 1, 0.4); this.feet(x, z, 0.32, 0.06); this.stir(x, y, z, 1.3, 10);
    } else if (on === 'ice') {
      this.chip(x, y, z, 1); g.blast.glow([x, y + 0.02, z], { R: 2 + 1.6 * k, kind: GLOW.cracks, T: 1.6, c: [0.55, 0.85, 1], k: 1.1, grow: 0.16 }); s.play('ice_break', { v: 0.45 + 0.3 * k, rate: 0.85, clear: true }); this.stir(x, y, z, 1.4, 20);
    } else { this.dust(x, y, z, 1); this.stir(x, y, z, 1.4, 14); s.play('step_wood', { v: 0.7, rate: 0.6, clear: true }); }
    this.fx.wave([x, y + 0.25, z], 3.6 + 3.4 * k, 0.5 + 0.3 * k, 0.42); m.cloth?.push(0, 9, 0);
    s.play('stomp', { v: 0.75 + 0.35 * k, rate: 1.05 - 0.13 * k, clear: true }); this.cam.shove(0, -(5 + 4 * k), 0); this.cam.add(0.26 + 0.3 * k); g.hitch(0.045 + 0.035 * k); void at; void p;
  }

  // ---------------------------------------------------------------------------------- onto a ball, and off it

  ride(e) {
    const { g, s, m } = this, [x, y, z] = e.from || [g.pl.x, g.pl.y, g.pl.z], big = e.r > 1.45, T_ = big ? Math.min(0.42 + 0.055 * e.r, 0.72) : 0.36;
    g.stats.rides++; m.hop = { t: 0, T: T_, from: [x, y, z], up: 0.3 + 0.16 * e.r }; if (big) m.flip(1, T_); else m.act('Vault');
    const on = this.under(x, y, z); if (on === 'snow') { this.kick(x, y, z, 0, 0, 0.5); this.feet(x, z, 0.17, 0.07); } else if (on === 'grass') this.turf(x, y, z, 0, 0, 0.35); else if (on === 'ice') this.chip(x, y, z, 0.3); this.air(x, y, z, 0, 8, 0, 12);
    this.cam.tie = 4; m.cloth?.push(0, -5, 0); s.play('jump', { v: 0.5, rate: 1.05 }); if (big) s.play('twirl', { v: 0.35 });
    g.impacts.later(T_ * 0.96, () => { if (!g.pl.ride) return; const { pl } = g; this.top(pl.x, pl.y, pl.z, pl.vx, pl.vz, pl.ride, 1); m.cloth?.push(0, 4, 0); this.cam.shove(0, -2, 0); s.play('land', { v: 0.5, rate: 0.9 }); s.play('pack', { v: 0.55, rate: 0.75 }); });
  }
  // Snow that bursts off the top of a ball and runs down its sides.
  top(x, y, z, vx, vz, r, k) {
    const { p } = this, q = p.quality;
    for (let i = 0; i < 16 * k * q; i++) { const a = R() * TAU, u = 1.4 + R() * 2.4; p.puff(P.powder, x + Math.cos(a) * 0.2, y + 0.06, z + Math.sin(a) * 0.2, vx + Math.cos(a) * u, 0.3 + R() * 0.7, vz + Math.sin(a) * u, 0.35 + R() * 0.35, 0.07, 0.36, { a: 0.46, drag: 2.4, pull: 3 }); }
    for (let i = 0; i < 22 * k * q; i++) { const a = R() * TAU, u = 1 + R() * 2.6; p.bit(p.lump, C.snow, x + Math.cos(a) * 0.25, y + 0.08, z + Math.sin(a) * 0.25, vx + Math.cos(a) * u, 0.8 + R() * 2.4, vz + Math.sin(a) * u, 0.015 + R() * 0.045, 1.6 + R()); } void r;
  }

  off(e) {
    const { s, m } = this, [x, y, z] = e.p, [vx, vz] = e.d || [0, 0], v = Math.hypot(vx, vz);
    m.hop = null; this.top(x, y, z, vx * 0.6, vz * 0.6, e.off, 1.2); this.air(x, y, z, vx * 0.8, 10, vz * 0.8, 16);
    if (v > 2.5) m.flip(this.ahead(vx, vz), 0.56); else m.jumpT = 0; // straight up: a second push, no turn
    m.cloth?.push(0, -6, 0); this.cam.shove(0, -1.6, 0); s.play('jump', { v: 0.55, rate: 0.95 }); s.play('twirl', { v: 0.4 }); s.play('hit_snow', { v: 0.3, rate: 1.1 });
  }
  // Thrown off it.
  dismount() { const { m, s, g } = this; m.hop = null; m.flip(-1, 0.6); this.top(g.pl.x, g.pl.y, g.pl.z, 0, 0, 1, 1); m.cloth?.push(0, -6, 0); s.play('twirl', { v: 0.5, rate: 0.8 }); this.cam.add(0.2); }

  // A blast of snow out of the back of the ball that drives it on.
  surge(e) {
    const { p, g, s, m } = this, [x, y, z] = e.p, [dx, dz] = e.d, r = e.r, rx = -dz, rz = dx, q = p.quality, fl = heightAt(g.world.H, x, z), low = y - fl < r * 1.6, bx = x - dx * r * 0.78, by = y - r * 0.34, bz = z - dz * r * 0.78;
    for (let i = 0; i < (20 + 9 * r) * q; i++) { const sd = r2(1.5), v = 6 + R() * (8 + r * 1.6), sz = (0.03 + R() * R() * 0.11) * (0.8 + r * 0.25); p.streak(p.lump, C.snow, bx + rx * sd * r * 0.5, by + R() * r * 0.5, bz + rz * sd * r * 0.5, -dx * v + rx * sd * v * 0.42, 1.5 + R() * (3.4 + r), -dz * v + rz * sd * v * 0.42, sz, 1.8 + R() * 1.2, { w: sz * 1.5, T: 0.12 + R() * 0.1, k: T.snow, a: 0.6, wob: 0.05 }); }
    for (let i = 0; i < (22 + 8 * r) * q; i++) { const sd = r2(1.3), v = 5 + R() * (9 + r); p.puff(P.powder, bx + rx * sd * r * 0.5, by + r2(r * 0.5), bz + rz * sd * r * 0.5, -dx * v + rx * sd * v * 0.4, 0.6 + R() * 2, -dz * v + rz * sd * v * 0.4, 0.45 + R() * 0.4, 0.16 + r * 0.05, 0.7 + r * 0.28 + R() * 0.3, { a: 0.62, drag: 2.7, pull: 1.6, floor: fl }); }
    for (let i = 0; i < 20 * q; i++) { const a = R() * TAU, u = 5 + R() * 9; p.dot(S.crystal, bx, by + r * 0.3, bz, -dx * u + Math.cos(a) * 3, r2(4) + 2, -dz * u + Math.sin(a) * 3, 0.5 + R() * 0.5, 0.09, 0.02, SHINE, { drag: 1.8, pull: 3 }); }
    if (low && g.moves.snowy(x, fl, z)) { const t = Math.atan2(dx, dz), ex = x - dx * r * 1.7, ez = z - dz * r * 1.7; g.snow.cut(9, ex, ez, r * 0.62, 0.16 + r * 0.05, 0.14 + r * 0.04, t, r * 1.1); g.impacts.surge([ex, 0, ez], { from: r * 0.4, R: 1.6 + r * 1.5, h: 0.12 + r * 0.08, T: 0.5 }); }
    this.fx.wave([bx, by + r * 0.3, bz], 2.4 + r * 1.6, 0.6, 0.35); this.rush = 0.7; this.jet = { t: g.clock, d: [dx, dz], a: R() * TAU }; this.spew = 0;
    m.tipBy(dx, dz, -3.4); m.cloth?.push(-dx * 13, 3, -dz * 13); this.cam.punch(6.5); this.cam.shove(-dx * 3, 0, -dz * 3); this.cam.add(0.14);
    s.play('dash', { v: 0.9, rate: 0.82, clear: true }); s.play('hurl', { v: 0.55, rate: 1.1 }); s.play('hit_snow', { v: 0.6, rate: 0.7 });
  }

  // -------------------------------------------------------------------------------------------- struck

  hurt(e) {
    const { p, g, s, m } = this, [x, y, z] = e.p, [dx, dz] = e.dir || [0, 0], k = clamp01(e.d / 30), q = p.quality, h = y + 1.05, c = this.cam, turn = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
    if (k >= 0) g.hurtK = Math.max(g.hurtK, 0.55 + 0.45 * k); this.hit = 1; c.add(0.28 + e.d * 0.011); c.shove(dx * (3 + 5 * k), 0.8, dz * (3 + 5 * k)); c.reel(-turn * (0.5 + 0.9 * k)); if (e.d >= 8) g.hitch(0.05 + 0.03 * k);
    // The snow is knocked off the robe on the far side.
    for (let i = 0; i < (12 + 12 * k) * q; i++) { const v = 2 + R() * (5 + 5 * k); p.puff(P.powder, x + dx * 0.2 + r2(0.4), h + r2(0.9), z + dz * 0.2 + r2(0.4), dx * v + r2(2.6), 0.4 + R() * 1.8, dz * v + r2(2.6), 0.35 + R() * 0.35, 0.09, 0.42 + R() * 0.2, { a: 0.5, drag: 2.9, pull: 2.2, floor: y }); }
    for (let i = 0; i < (18 + 20 * k) * q; i++) { const v = 2 + R() * (6 + 5 * k); p.bit(p.lump, C.snow, x + dx * 0.15 + r2(0.4), h + r2(0.9), z + dz * 0.15 + r2(0.4), dx * v + r2(3), 0.8 + R() * 3, dz * v + r2(3), 0.012 + R() * 0.035, 1.4 + R()); }
    for (let i = 0; i < 12 * q; i++) { const v = 5 + R() * 8; p.dot(S.streak, x + r2(0.4), h + r2(0.8), z + r2(0.4), dx * v + r2(5), r2(4) + 1.5, dz * v + r2(5), 0.18 + R() * 0.16, 0.014, 0.005, PALE, { pull: 2, drag: 2 }); }
    if (e.tired && g.time - (this.breath ?? -99) > 45) { this.breath = g.time; g.ui?.say('Out of breath', 4.5, 'One Snow Step straight after another does not carry you through a blow'); }
    m.tipBy(dx, dz, 3 + 4.5 * k); m.shake(0.7); m.cloth?.push(dx * 11, 2.5, dz * 11); m.act('Hit');
    s.play('hurt', { v: 0.8, clear: true }); s.play('hit_snow', { v: 0.45 + 0.35 * k, rate: 0.78, clear: true });
  }

  down(e) {
    const { g, s, m } = this; s.play('down', { v: 0.9, clear: true }); m.act('Down'); m.hop = m.over = null;
    g.impacts.later(0.55, () => { // the body meets the snow
      const { pl } = g; if (!pl.down) return; const on = this.under(pl.x, pl.y, pl.z); this.cam.shove(0, -3.5, 0); s.play('land', { v: 0.7, rate: 0.8 });
      if (on === 'snow') { const a = m.yaw; this.wall(pl.x, pl.y, pl.z, 0.55, -0.5); this.kick(pl.x, pl.y, pl.z, 0, 0, 0.15); this.stir(pl.x, pl.y, pl.z, 1.3, 22); m.dusty(0.9); if (g.moves.snowy(pl.x, pl.y, pl.z)) g.snow.cut(4, pl.x, pl.z, 0.42, 0.15, 0.10, a, 0.55); } else if (on === 'grass') { this.turf(pl.x, pl.y, pl.z, 0, 0, 0.5); this.wall(pl.x, pl.y, pl.z, 0.5, -0.6, SOIL, 0.26); m.dusty(0.3); } else if (on === 'ice') this.chip(pl.x, pl.y, pl.z, 0.5); else this.dust(pl.x, pl.y, pl.z, 0.8);
    });
  }
  // On the feet again, and the snow is shaken off.
  rise() { const { g, m, s } = this; g.impacts.later(0.75, () => { if (g.pl.down) return; m.shake(1); this.stir(g.pl.x, g.pl.y + 0.9, g.pl.z, 0.9, 16, 0.7); s.play('step_snow', { v: 0.4, rate: 1.2 }); }); }

  // ------------------------------------------------------------------------------------- every picture

  update(dt) {
    const { g, p, m } = this, { pl } = g, now = g.clock, q = p.quality, off = g.stopped || g.reversed || g.paused;
    this.flowers.update(now, ([x, y, z]) => {
      this.s.play('ice_break', { p: [x, y, z], v: 0.4, rate: 1.45, ref: 16 }); this.fx.flash([x, y, z], COLD, 5, 0.18);
      for (let i = 0; i < 16 * q; i++) { const a = R() * TAU, r = 0.3 + R() * 0.8; p.dot(S.crystal, x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a) * 1.5, r2(1.5), Math.sin(a) * 1.5, 0.5 + R() * 0.7, 0.06, 0.015, SHINE, { drag: 1.4, pull: 5 }); }
    });
    if (off || dt <= 0) return;
    // The ice under the skates goes on up into the air for a moment.
    const w = this.ramp; if (w) { const a = now - w.t; if (a < -0.3 || a > 0.17 || pl.ground || pl.vy <= 0) { this.ramp = null; g.moves.ribbon.stop(); } else g.moves.ribbon.grow(pl.x, pl.y - 0.1, pl.z, w.d[0], w.d[1], 0, now, false); }
    // Two bands of fine snow wind round the body as it goes up off the flower.
    const o = this.wound; if (o) { const a = Math.max(0, now - o.t), u = a / 0.62; if (now < o.t - 0.3 || u >= 1 || pl.ground) this.wound = null; else for (const i of [0, 1]) g.blast.ribbon({ p: [pl.x, pl.y + 0.95, pl.z], v: [pl.vx * 0.9, Math.max(pl.vy, 2.5), pl.vz * 0.9], R: 0.56 + 0.12 * i + u * 0.25, ph: o.a + a * 15 + i * Math.PI, turn: 15, T: Math.min(0.34, a), w: 0.10, k: 1.7 * (1 - u) ** 0.9, c: [0.55, 0.9, 1.25] }); }
    // The blast behind the ball goes on for a moment: a tail of snow that stands up from the ground and falls over backwards.
    const j = this.jet; if (j) {
      const a = Math.max(0, now - j.t), r = pl.ride, u = a / 0.38; if (now < j.t - 0.3 || a > 0.75 || !r) this.jet = null; else {
        const cy = pl.y - r, [dx, dz] = j.d, rx = -dz, rz = dx, fl = heightAt(g.world.H, pl.x, pl.z); if (u < 1 && cy - fl < r * 1.8) this.spew += dt * (210 + 70 * r) * q * (1 - u * u);
        while (this.spew > 1) {
          this.spew--; const sd = r2(1.7), w = R(), v = (9 + r * 1.5 + R() * 8) * (1 - 0.35 * u), el = 0.28 + w * 0.75, c = Math.cos(el) * v, up = Math.sin(el) * v * 0.72, X = pl.x - dx * r * 0.8 + rx * sd * r * 0.42, Z = pl.z - dz * r * 0.8 + rz * sd * r * 0.42, Y = fl + 0.12 + R() * r * 0.25, sx = rx * sd * v * 0.34, sz = rz * sd * v * 0.34;
          if (R() < 0.55) p.puff(P.powder, X, Y, Z, -dx * c + sx, up, -dz * c + sz, 0.5 + R() * 0.5, 0.2 + r * 0.07, 0.75 + r * 0.34 + R() * 0.4, { a: 0.68, drag: 2.2, pull: 3.2, floor: fl });
          else { const s = (0.025 + R() * R() * 0.11) * (0.8 + r * 0.28); p.streak(p.lump, C.snow, X, Y, Z, -dx * c * 1.1 + sx, up * 1.25 + 1, -dz * c * 1.1 + sz, s, 1.8 + R(), { w: s * 1.6, T: 0.13 + R() * 0.1, k: T.snow, a: 0.66, wob: 0.05 }); }
        }
        // and two fans to the sides, like the water off a bow
        if (u < 1.5 && cy - fl < r * 1.8) { this.fans = (this.fans || 0) + dt * (190 + 60 * r) * q * (1 - u / 1.6); while (this.fans > 1) {
          this.fans--; const sd = R() < 0.5 ? 1 : -1, w = R(), v = 4.5 + r * 1.1 + w * 6, X = pl.x + rx * sd * r * 0.72 - dx * r * (0.2 + R() * 0.5), Z = pl.z + rz * sd * r * 0.72 - dz * r * (0.2 + R() * 0.5), up = 2.2 + w * (3.4 + r), k = 0.55 + R() * 0.3, vx = rx * sd * v + pl.vx * k, vz = rz * sd * v + pl.vz * k;
          if (R() < 0.5) p.puff(P.powder, X, fl + 0.1, Z, vx, up, vz, 0.4 + R() * 0.4, 0.13 + r * 0.04, 0.5 + r * 0.22 + R() * 0.3, { a: 0.6, drag: 2.1, pull: 5, floor: fl });
          else { const s = (0.02 + R() * R() * 0.085) * (0.8 + r * 0.25); p.streak(p.lump, C.snow, X, fl + 0.12, Z, vx, up * 1.2, vz, s, 1.6 + R(), { w: s * 1.6, T: 0.12 + R() * 0.08, k: T.snow, a: 0.6, wob: 0.04 }); }
        } }
        // the wind tears round its sides
        for (let i = 0; i < 3; i++) g.blast.ribbon({ p: [pl.x, cy, pl.z], v: [pl.vx, pl.vy, pl.vz], R: r * (1.1 + i * 0.12), ph: j.a + a * 9 * (1 - i * 0.2) + i * 2.2, turn: 6 * (1 - i * 0.2), T: Math.min(0.4, a), w: 0.05 + r * 0.03, k: 0.75 * (1 - a / 0.75), c: [0.8, 0.9, 1] });
      }
    }
    // Fast through the air, down or forwards on a surge: fine snow rushes past.
    this.rush = Math.max(0, this.rush - dt); const down = !pl.ground && !pl.ride ? Math.max(0, -pl.vy - 13) : 0, fast = down * 0.9 + (this.rush > 0 ? 22 * smooth(0, 0.4, this.rush) : 0);
    if (fast > 0.5) {
      this.lines += dt * fast * 7 * q; const cp = g.engine.cam.position, l = Math.hypot(pl.vx, pl.vy, pl.vz) + 0.01, X = pl.vx / l, Y = pl.vy / l, Z = pl.vz / l;
      while (this.lines > 1) { this.lines--; const ex = cp.x + r2(9) + X * 5 - Math.sin(this.cam.yaw) * 5, ey = cp.y + r2(6) + Y * 5, ez = cp.z + r2(9) + Z * 5 - Math.cos(this.cam.yaw) * 5; p.dot(S.streak, ex, ey, ez, -X * 7, -Y * 7, -Z * 7, 0.3, 0.008, 0.004, [1.1, 1.15, 1.25], { pull: 0, drag: 0.4, a: 0.5 }); }
      if (down > 3) this.s.loop('wind_loop', clamp01(down / 16) * 0.5, 1.05 + clamp01(down / 20) * 0.4);
    }
    // Snow on the robe melts, or sifts off while running.
    if (m.powder > 0.02) { this.melt += dt * m.powder * (g.speed > 5 ? 26 : 7) * q; while (this.melt > 1) { this.melt--; const a = R() * TAU; p.dot(S.flake, pl.x + Math.cos(a) * 0.3, pl.y + 0.6 + R() * 0.9, pl.z + Math.sin(a) * 0.3, pl.vx * 0.5 + r2(0.6), -0.2 - R() * 0.4, pl.vz * 0.5 + r2(0.6), 0.8 + R() * 0.6, 0.028, 0.012, PALE, { drag: 1.5, pull: 1.2, swirl: 1.5 }); } }
  }
}
