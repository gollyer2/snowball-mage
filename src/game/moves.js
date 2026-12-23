// What the mage's own movements do to the world: the snow step, the skates, jumps and landings. The
// simulation says that something has happened, this shows it.
import { clamp01, damp, lerp, TAU } from '../core/util.js';
import { C, P, S } from '../render/particles.js';
import { Blades, Ghosts, Ribbon, Streaks } from '../render/step.js';
import { heightAt, LAKE, overLake } from '../world/height.js';

const R = Math.random, r2 = (k) => (Math.random() - 0.5) * k;
const SHINE = [1.9, 2.5, 3.2], PALE = [1.7, 1.9, 2.2];

export class Moves {
  constructor(game) {
    const e = game.engine, a = game.mage.a;
    this.g = game; this.p = game.parts; this.fx = game.fx; this.s = game.sound; this.cam = game.camera;
    this.ghosts = new Ghosts(e, a); this.streaks = new Streaks(e); this.ribbon = new Ribbon(e, game.world.H); this.blades = new Blades(e, a);
    this.fresh();
  }

  fresh() { this.ghosts.clear(); this.streaks.clear(); this.ribbon.clear(); this.blades.set(0); this.at = null; this.way = 0; this.far = 0; this.push = 0; this.spray = 0; this.tail = 0; this.seen = new Map(); }

  // Does this place take a mark: open snow, no floor and no ice underfoot?
  snowy(x, y, z) { const h = heightAt(this.g.world.H, x, z); return y - h < 0.4 && !(h < LAKE.level && overLake(x, z)); }
  // On the lake itself?
  icy(x, y, z) { return overLake(x, z) && heightAt(this.g.world.H, x, z) < LAKE.level && Math.abs(y - LAKE.level) < 0.35; }

  // ---------------------------------------------------------------------------------------- the snow step

  dash(e) {
    const { p, g } = this, [x, y, z] = e.p, [dx, dz] = e.d, q = p.quality, rx = -dz, rz = dx, low = !e.air, M = g.mage;
    const f = g.camera, part = clamp01((-Math.sin(f.yaw) * dx - Math.cos(f.yaw) * dz - 0.55) / 0.3); // 1: straight ahead, and the eye will come through here
    this.ghosts.leave(x, y, z, e.d, g.world.H, g.clock, lerp(0.46, 0.085, part), part);
    this.streaks.begin(x, y, z, e.air, g.clock);
    this.from = [x, y, z]; this.fromT = g.clock; this.at = [x, y, z]; this.dir = [dx, dz]; this.air = e.air; this.way = 0; this.cutAt = [x, z];
    // The body goes to pieces: powder and flakes from all over it, torn along.
    for (let i = 0; i < 20 * q; i++) { const h = R() * 1.7, w = 0.32 - 0.1 * h, v = 5 + R() * 15; p.puff(P.powder, x + r2(w * 2), y + h, z + r2(w * 2), dx * v + r2(2.4), r2(1.6) + 0.5, dz * v + r2(2.4), 0.28 + R() * 0.3, 0.10 + R() * 0.08, 0.40 + R() * 0.3, { a: 0.5, drag: 3.4, pull: 0.3, floor: y }); }
    for (let i = 0; i < 46 * q; i++) { const h = R() * 1.8, v = 7 + R() * 20, a = R() * TAU; p.dot(i % 3 ? S.flake : S.streak, x + r2(0.7), y + h, z + r2(0.7), dx * v + Math.cos(a) * 2, r2(3) + 1, dz * v + Math.sin(a) * 2, 0.35 + R() * 0.55, i % 3 ? 0.04 + R() * 0.03 : 0.012, 0.012, i % 3 ? SHINE : PALE, { pull: 1.5, drag: 1.9, swirl: 2, floor: y }); }
    if (low) { // and the ground is kicked away behind
      for (let i = 0; i < 16 * q; i++) { const v = 2 + R() * 6, s = r2(1.7); p.puff(P.powder, x - dx * 0.2, y + 0.12, z - dz * 0.2, -dx * v + rx * s * v * 0.5, 0.8 + R() * 2.8, -dz * v + rz * s * v * 0.5, 0.5 + R() * 0.5, 0.14, 0.6 + R() * 0.4, { a: 0.7, drag: 2.6, pull: 2 }); }
      for (let i = 0; i < 22 * q; i++) { const v = 2 + R() * 6, s = r2(1.8); p.bit(p.lump, C.snow, x, y + 0.12, z, -dx * v + rx * s * v * 0.6, 1.5 + R() * 4.4, -dz * v + rz * s * v * 0.6, 0.02 + R() * 0.055, 1.4 + R()); }
      if (this.snowy(x, y, z)) g.snow.cut(5, x - dx * 0.35, z - dz * 0.35, 0.62, 0.15, 0.12, Math.atan2(-dx, -dz), 0.2);
    } else for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU, c = Math.cos(a), s = Math.sin(a); p.dot(S.crystal, x + rx * c * 0.4, y + 0.9 + s * 0.4, z + rz * c * 0.4, rx * c * 5 - dx * 3, s * 5, rz * c * 5 - dz * 3, 0.5, 0.09, 0.02, SHINE, { pull: 0.5, drag: 3 }); }
    this.fx.flash([x, y + 1, z], [1.6, 2.8, 4.2], 6, 0.25);
    this.s.play('step_out', { v: 0.75, clear: true }); this.s.play('freeze', { p: e.p, v: 0.18, rate: 1.7 });
    this.cam.kick -= 0.7; this.ribbon.stop(); M.vanish(e.d, e.air);
  }

  dashEnd(e) {
    const { p, g } = this, [x, y, z] = e.p, [dx, dz] = e.d, q = p.quality, rx = -dz, rz = dx;
    if (this.at) this.along(x, y, z); this.streaks.end(); this.at = null;
    // The snow comes back out of the air and is spun into a body.
    for (let i = 0; i < 14 * q; i++) { const a = R() * TAU, c = Math.cos(a), s = Math.sin(a), r = 0.6 + R() * 0.25, v = 2.2 + R() * 3; p.puff(P.powder, x + c * r, y + 0.06, z + s * r, -s * v * 0.8 + c * v + dx * 3, 0.15 + R() * 0.35, c * v * 0.8 + s * v + dz * 3, 0.26 + R() * 0.26, 0.09, 0.30 + R() * 0.14, { a: 0.42, drag: 3.4, pull: 0.8, floor: y }); }
    for (let i = 0; i < 30 * q; i++) { const a = R() * TAU, c = Math.cos(a), s = Math.sin(a), r = 0.55 + R() * 0.45, h = R() * 1.9, v = 9 + R() * 5; p.dot(S.streak, x + c * r, y + h, z + s * r, -s * v + dx * 7, 1.2 + R(), c * v + dz * 7, 0.16 + R() * 0.16, 0.013, 0.005, PALE, { pull: 0, drag: 3.2 }); }
    for (let i = 0; i < 34 * q; i++) { const a = R() * TAU, c = Math.cos(a), s = Math.sin(a), r = 0.45 + R() * 0.3, v = 4 + R() * 4; p.dot(R() < 0.7 ? S.flake : S.crystal, x + c * r, y + R() * 1.9, z + s * r, -s * v + c * 1.4 + dx * 6, R() * 2.4, c * v + s * 1.4 + dz * 6, 0.5 + R() * 0.6, 0.05, 0.02, SHINE, { pull: 1.6, drag: 2.2, swirl: 1.5, floor: y }); }
    if (!e.air) {
      for (let i = 0; i < 12 * q; i++) { const s = (i & 1 ? 1 : -1) * (0.5 + R() * 0.7), v = 2 + R() * 6; p.puff(P.powder, x + rx * s * 0.4 + dx * 0.4, y + 0.08, z + rz * s * 0.4 + dz * 0.4, dx * v + rx * s * v * 0.6, 0.4 + R() * 1.2, dz * v + rz * s * v * 0.6, 0.35 + R() * 0.35, 0.08, 0.34 + R() * 0.2, { a: 0.5, drag: 2.9, pull: 2.2 }); }
      for (let i = 0; i < 26 * q; i++) { const s = r2(2.2), v = 3 + R() * 5; p.bit(p.lump, C.snow, x, y + 0.12, z, dx * v + rx * s * v * 0.6, 1.4 + R() * 3.2, dz * v + rz * s * v * 0.6, 0.018 + R() * 0.045, 1.3 + R()); }
      if (this.snowy(x, y, z)) { g.snow.cut(6, x, z, 0.92, 0.14, 0.13); g.snow.frost(x, z, 1.25, 0.8); }
    }
    this.s.play('step_in', { v: 0.6, clear: true }); g.mage.appear(e.d, e.air);
  }

  // Between two pictures of the step: the groove, the wake on both sides, and what whirls about in the streak.
  along(x, y, z) {
    const { p, g } = this, a = this.at, ex = x - a[0], ey = y - a[1], ez = z - a[2], L = Math.hypot(ex, ey, ez); if (L < 0.02 || L > 4) { this.at = [x, y, z]; return; }
    const [dx, dz] = this.dir, rx = -dz, rz = dx, q = p.quality * (this.way > 5 ? 0.45 : 1), n = Math.max(1, Math.round(L / 0.1)); // thinner towards the end, where the mage comes out
    for (let i = 0; i < n; i++) {
      const f = (i + R()) / n, X = a[0] + ex * f, Y = a[1] + ey * f, Z = a[2] + ez * f, w = this.way + L * f, an = w * 1.9 + (i & 1 ? Math.PI : 0), c = Math.cos(an), s = Math.sin(an), r = this.air ? 0.72 : 0.52;
      if (R() < q * 0.3) p.puff(P.powder, X + rx * c * r, Y + 0.92 + s * r, Z + rz * c * r, rx * -s * 2.4 + dx * 7, c * 2.4, rz * -s * 2.4 + dz * 7, 0.32 + R() * 0.3, 0.13, 0.42 + R() * 0.2, { a: this.air ? 0.5 : 0.42, drag: 3.6, pull: 0, floor: Y });
      if (R() < q) p.dot(S.streak, X + rx * c * r * 1.2, Y + 0.95 + s * r * 1.2, Z + rz * c * r * 1.2, dx * (14 + R() * 12), r2(2), dz * (14 + R() * 12), 0.22 + R() * 0.2, 0.011, 0.005, PALE, { pull: 0, drag: 2 });
      if (i % 2 === 0 && R() < q) p.dot(S.flake, X + r2(1.2), Y + 0.2 + R() * 1.7, Z + r2(1.2), dx * 6 + r2(3), r2(2) + 0.6, dz * 6 + r2(3), 0.6 + R() * 0.6, 0.045, 0.02, SHINE, { pull: 1.4, drag: 2.4, swirl: 2, floor: Y });
      if (!this.air) { const sd = i & 1 ? 1 : -1, v = 2.6 + R() * 3.2; if (R() < 0.7 * q) p.puff(P.powder, X + rx * sd * 0.3, Y + 0.08, Z + rz * sd * 0.3, rx * sd * v + dx * 2, 0.5 + R() * 1.3, rz * sd * v + dz * 2, 0.35 + R() * 0.35, 0.08, 0.34 + R() * 0.24, { a: 0.5, drag: 2.8, pull: 2.8 }); if (R() < q) p.bit(p.lump, C.snow, X + rx * sd * 0.25, Y + 0.12, Z + rz * sd * 0.25, rx * sd * v + dx * 3, 1.4 + R() * 3, rz * sd * v + dz * 3, 0.016 + R() * 0.045, 1.3 + R()); }
    }
    this.way += L; this.at = [x, y, z]; this.streaks.add(x, y, z, g.clock);
    if (!this.air) { const c = this.cutAt, l = Math.hypot(x - c[0], z - c[1]); if (l > 0.45 || !this.g.pl.dash) { const mx = (x + c[0]) / 2, mz = (z + c[1]) / 2; if (this.snowy(mx, y, mz)) { const t = Math.atan2(x - c[0], z - c[1]); g.snow.cut(4, mx, mz, 0.30, 0.17, 0.13, t, l / 2); g.snow.stroke(1, mx, mz, 0.62, 0.55, t, l / 2, 0.1); } this.cutAt = [x, z]; } }
  }

  stepFreeze(e) {
    const { p } = this, [x, y, z] = e.p;
    p.chips(x, y + 0.4, z, 12, [0.9, 0.95, 1], { kind: C.ice, speed: 1.1, up: 1, size: 0.7 }); this.fx.flash([x, y + 0.6, z], [4, 7, 9], 6, 0.35); this.fx.wave([x, y + 0.5, z], 2.4, 0.7, 0.3);
    for (let i = 0; i < 18 * p.quality; i++) { const a = R() * TAU; p.dot(S.crystal, x + Math.cos(a) * 0.4, y + R() * 1.1, z + Math.sin(a) * 0.4, Math.cos(a) * 3, 1 + R() * 2, Math.sin(a) * 3, 0.7 + R() * 0.5, 0.1, 0.02, SHINE, { drag: 2, pull: 1.5 }); }
    if (this.snowy(x, y, z)) { this.g.snow.frost(x, z, 1.5, 1); this.g.snow.cut(7, x, z, 1.1, 0.05, 0.07); }
    this.s.play('freeze', { p: e.p, v: 0.65, rate: 1.25, gap: 0.05 }); this.cam.add(0.12);
  }

  // Away at the very last moment: the world holds its breath.
  perfect(e) {
    const { p, g } = this, [x, y, z] = e.p;
    const more = g.mem.has('hush'); g.slow(0.16, more ? 2.1 : 1.05); if (more) g.powers.sharp = 5; this.hush = 1; this.s.play('perfect', { v: 0.9, clear: true }); this.s.dip(0.45);
    this.fx.wave([x, y + 1, z], 11, 1.5, 0.75); this.fx.flash([x, y + 1.2, z], [5, 8, 11], 12, 0.5);
    for (let i = 0; i < 44; i++) { const a = (i / 44) * TAU, c = Math.cos(a), s = Math.sin(a); p.dot(i & 1 ? S.crystal : S.flake, x + c * 0.7, y + 0.9 + r2(0.9), z + s * 0.7, c * (6 + R() * 5), r2(3) + 1, s * (6 + R() * 5), 0.9 + R() * 0.7, i & 1 ? 0.13 : 0.07, 0.02, SHINE, { drag: 2.6, pull: 0.4, swirl: 2 }); }
    if (this.snowy(x, y, z)) g.snow.frost(x, z, 2.1, 1);
    g.stats.perfect = (g.stats.perfect || 0) + 1; this.cam.add(0.1);
  }

  // ------------------------------------------------------------------------------------------- on skates

  skid(e) {
    const { p, g } = this, [x, y, z] = e.p, [dx, dz] = e.d, rx = -dz, rz = dx, k = clamp01((e.v - 5) / 11) * (e.hard ? 1 : 0.7), n = (12 + 26 * k) * p.quality, sd = (this.lastTurn || 1) > 0 ? 1 : -1;
    // A sheet of snow off the edges, up and forwards.
    for (let i = 0; i < n; i++) { const s = r2(1), v = e.v * (0.35 + R() * 0.55), u = R(); p.puff(P.powder, x + dx * 0.55 + rx * s * 0.8, y + 0.06, z + dz * 0.55 + rz * s * 0.8, dx * (2 + v * (0.6 + u * 0.8)) + rx * (s * 4.4 + sd * 0.8), (0.4 + 4.2 * k * u) * (0.6 + R() * 0.4), dz * (2 + v * (0.6 + u * 0.8)) + rz * (s * 4.4 + sd * 0.8), 0.4 + R() * 0.4, 0.06, 0.26 + R() * 0.3 * (0.5 + k), { a: 0.5, drag: 1.3, pull: 6.5 }); }
    for (let i = 0; i < n * 3.4; i++) { const s = r2(1), v = e.v * (0.35 + R() * 0.85); p.bit(p.lump, C.snow, x + dx * 0.25 + rx * s * 0.8, y + 0.1, z + dz * 0.25 + rz * s * 0.8, dx * v + rx * s * 3.4, 0.8 + R() * 6 * k, dz * v + rz * s * 3.4, 0.010 + R() * R() * 0.05, 1.5 + R()); }
    for (let i = 0; i < n * 0.4; i++) p.dot(S.crystal, x + dx * 0.3, y + 0.15, z + dz * 0.3, dx * e.v * R() + r2(3), 1 + R() * 5, dz * e.v * R() + r2(3), 0.6 + R() * 0.6, 0.06, 0.02, SHINE, { drag: 1.5, pull: 5 });
    const L = 0.35 + e.v * 0.05, t = Math.atan2(dx, dz); if (this.snowy(x, y, z)) for (const s of [-0.24, 0.05, 0.3]) { const X = x + rx * s + dx * L * 0.7, Z = z + rz * s + dz * L * 0.7; g.snow.cut(4, X, Z, 0.17, 0.12, 0.10, t + r2(0.1), L * (0.8 + R() * 0.4)); }
    this.s.play('skid', { v: 0.35 + k * 0.5, clear: true }); this.cam.add(0.05 + k * 0.12); this.ribbon.stop(); if (e.hard || e.v > 8) g.mage.act('Skid');
  }

  // Every picture, after the mage has been placed. dt: the time that has passed for the world.
  update(dt) {
    const { g, p } = this, { pl } = g, now = g.clock, still = g.stopped || g.reversed, M = g.mage, v = g.speed, H = g.world.H;
    this.hush = damp(this.hush || 0, g.slowT > 0.3 && this.hush > 0.5 ? 1 : 0, 5, g.dt);
    if (pl.dash && this.at) this.along(pl.x, pl.y, pl.z);
    // The one that was left behind bursts.
    this.ghosts.update(now, g.engine.cam.position, (q, d) => {
      const [x, y, z] = q, n = this.near(q);
      for (let i = 0; i < 16 * p.quality; i++) { const a = R() * TAU, u = 1 + R() * 3; p.puff(P.mist, x + Math.cos(a) * 0.2, y + 0.2 + R() * 1.4, z + Math.sin(a) * 0.2, Math.cos(a) * u + d[0] * 2, r2(1.4) + 0.4, Math.sin(a) * u + d[1] * 2, 0.6 + R() * 0.6, 0.16, 0.65, { c: [0.82, 0.93, 1], a: 0.34, drag: 2.6, pull: 0.3 }); }
      for (let i = 0; i < 42 * p.quality; i++) { const a = R() * TAU, u = 1.5 + R() * 5; p.dot(S.crystal, x + r2(0.5), y + R() * 1.8, z + r2(0.5), Math.cos(a) * u + d[0] * 3, 0.5 + R() * 4, Math.sin(a) * u + d[1] * 3, 0.5 + R() * 0.9, 0.07, 0.015, SHINE, { drag: 1.3, pull: 6 }); }
      p.chips(x, y + 0.9, z, 12, [0.9, 0.95, 1], { kind: C.ice, speed: 0.8, up: 0.8, size: 0.4, dir: [d[0] * 0.5, 0, d[1] * 0.5] });
      this.fx.flash([x, y + 1, z], [2.4, 4, 5.4], 6, 0.22); if (n < 14) this.fx.wave([x, y + 1, z], 1.8, 0.5, 0.25); this.s.play('ghost_break', { p: q, v: 0.7, ref: 18, wet: 0.2 });
      if (this.snowy(x, y, z)) g.snow.frost(x, z, 1.1, 0.7);
    });
    this.streaks.update(now);

    // Skating: ice under the feet, spray off the outer edge, a push with every stride.
    const on = pl.skate && pl.ground && !pl.ride && !pl.down && !pl.dash, flat = pl.y - heightAt(H, pl.x, pl.z) < 0.35;
    if (on && dt > 0 && !still) {
      const dx = pl.vx / (v + 1e-3), dz = pl.vz / (v + 1e-3), rx = -dz, rz = dx, c = pl.carve, hard = Math.abs(c), q = p.quality, snow = this.snowy(pl.x, pl.y, pl.z); if (hard > 0.4) this.lastTurn = c;
      if (!pl.ice) this.ribbon.grow(pl.x, pl.y, pl.z, dx, dz, c, now, flat); else this.ribbon.stop();
      this.far += v * dt; const lake = !snow && this.icy(pl.x, pl.y, pl.z);
      if (lake) this.score(pl.x, pl.z, dx, dz, c); else this.scored = null;
      if (this.far > 0.5) { this.far %= 0.5; if (snow) { const t = Math.atan2(dx, dz); g.snow.stroke(1, pl.x, pl.z, 0.62, 0.62, t, 0.3, 0.15); g.snow.cut(4, pl.x, pl.z, 0.34, 0.05, 0.05, t, 0.27); } }
      // the edge throws snow outwards, the more the harder the turn
      this.spray += dt * (v * 1.1 + hard * v * 1.25) * q; const out = c > 0 ? -1 : 1, bite = clamp01(hard / 4);
      while (this.spray > 1) {
        this.spray--; const sd = hard > 0.8 ? out : R() < 0.5 ? 1 : -1, b = R() * 0.7, X = pl.x + rx * sd * 0.34 - dx * b, Z = pl.z + rz * sd * 0.34 - dz * b, Y = pl.y + 0.12, e = R() ** 0.7, u = 0.4 + e * (1.6 + bite * 7.5), up = u * (0.34 + R() * 0.24) + 0.3, f = 0.55 - e * 0.25;
        if (R() < 0.6 + bite * 0.3) p.puff(P.powder, X, Y, Z, rx * sd * u + pl.vx * f, up, rz * sd * u + pl.vz * f, 0.3 + R() * 0.3 + bite * 0.2, 0.045 + bite * 0.03, 0.18 + bite * 0.26 + R() * 0.12, { a: 0.42 + bite * 0.1, drag: 1.7, pull: 4.4 });
        for (let k = 0; k < 1 + bite * 2; k++) p.bit(p.lump, C.snow, X, Y, Z, rx * sd * u * (0.9 + R() * 0.5) + pl.vx * f, up * (1 + R() * 0.7) + 0.5, rz * sd * u * (0.9 + R() * 0.5) + pl.vz * f, 0.010 + R() * (0.014 + bite * 0.022), 1.2);
        if (R() < 0.35 + bite * 0.4) p.dot(S.crystal, X, Y, Z, rx * sd * u + pl.vx * 0.4, 1 + R() * 2, rz * sd * u + pl.vz * 0.4, 0.5 + R() * 0.4, 0.05, 0.015, SHINE, { drag: 1.6, pull: 5 });
      }
      // fine snow rushing past when it gets fast
      if (v > 10) { this.tail += dt * (v - 9) * 7 * q; const cp = g.engine.cam.position; while (this.tail > 1) { this.tail--; const a = R() * TAU, r = 1.6 + R() * 3.4, f = 4 + R() * 10; p.dot(S.streak, cp.x + dx * f + rx * Math.cos(a) * r, cp.y + Math.sin(a) * r * 0.7, cp.z + dz * f + rz * Math.cos(a) * r, -dx * 5, r2(0.6), -dz * 5, 0.35, 0.007, 0.004, [1.1, 1.15, 1.25], { pull: 0, drag: 0.4, a: 0.5 }); } }
      this.s.loop('skate_loop', clamp01((v - 1) / 11) * (0.55 + bite * 0.6), 0.8 + clamp01(v / 18) * 0.35 + bite * 0.12);
    } else { this.scored = null; if (this.ribbon.on && !g.leaps?.ramp) this.ribbon.stop(); }
    this.ribbon.update(now, (q) => { // the far end crumbles
      if (R() < 0.75) p.dot(S.crystal, q[0] + r2(0.6), q[1] + 0.05, q[2] + r2(0.6), r2(0.8), 0.5 + R(), r2(0.8), 0.6 + R() * 0.6, 0.055, 0.015, SHINE, { drag: 1.2, pull: 1.5, swirl: 1 });
      if (R() < 0.35) p.bit(p.chip, C.ice, q[0] + r2(0.5), q[1] + 0.06, q[2] + r2(0.5), r2(0.8), 0.6 + R(), r2(0.8), 0.02 + R() * 0.03, 1);
      if (R() < 0.3) p.puff(P.mist, q[0], q[1] + 0.05, q[2], r2(0.5), 0.3, r2(0.5), 0.8, 0.12, 0.45, { c: [0.8, 0.92, 1], a: 0.22, pull: 0.2 });
    });
    const ice = this.blades.k, want = pl.skate && !pl.down && !pl.ride ? 1 : 0;
    if (want && ice < 0.02 && dt > 0) { this.s.play('freeze', { v: 0.22, rate: 1.9, clear: true }); for (const f of M.feet) if (f.b) { const w = f.b.getWorldPosition(M.v); for (let i = 0; i < 8; i++) p.dot(S.crystal, w.x + r2(0.2), w.y, w.z + r2(0.3), pl.vx * 0.7 + r2(1.5), R() * 1.5, pl.vz * 0.7 + r2(1.5), 0.4, 0.05, 0.01, SHINE, { drag: 2, pull: 3 }); } }
    this.blades.set(damp(ice, want, want ? 13 : 7, dt));
  }

  // Both blades cut fine white lines into the lake; the harder the turn, the deeper the outer one, and the more ice it crushes.
  score(x, z, dx, dz, c) {
    const o = this.scored; if (!o) { this.scored = [x, z]; return; } const ex = x - o[0], ez = z - o[1], l = Math.hypot(ex, ez); if (l < 0.22) return; this.scored = [x, z]; if (l > 1.6) return;
    const t = Math.atan2(ex, ez), mx = (x + o[0]) / 2, mz = (z + o[1]) / 2, rx = -ez / l, rz = ex / l, b = clamp01(Math.abs(c) / 4), out = c > 0 ? -1 : 1;
    for (const s of [-1, 1]) { const k = s === out ? b : 0; this.g.snow.cut(4, mx + rx * s * 0.13, mz + rz * s * 0.13, 0.030 + k * 0.045, 0.55 + 0.4 * k, 0.12 + k * 1.1, t, l * 0.52); }
  }

  // A foot pushes off: called by the mage's stride. s: -1 left, 1 right
  stride(s) {
    const { g, p } = this, { pl } = g, v = g.speed; if (v < 2 || !pl.ground) return;
    const dx = pl.vx / v, dz = pl.vz / v, rx = -dz, rz = dx, X = pl.x + rx * s * 0.42 - dx * 0.35, Z = pl.z + rz * s * 0.42 - dz * 0.35, k = clamp01(v / 13);
    for (let i = 0; i < 6 * p.quality; i++) { const u = 0.6 + R() * 4.2; p.puff(P.powder, X, pl.y + 0.08, Z, rx * s * u + pl.vx * 0.3, 0.3 + u * (0.2 + R() * 0.25), rz * s * u + pl.vz * 0.3, 0.3 + R() * 0.28, 0.05, 0.20 + R() * 0.14, { a: 0.48, drag: 2, pull: 3.6 }); }
    for (let i = 0; i < 12 * p.quality; i++) p.bit(p.lump, C.snow, X, pl.y + 0.12, Z, rx * s * (1 + R() * 3) + pl.vx * 0.3, 1 + R() * 2.4, rz * s * (1 + R() * 3) + pl.vz * 0.3, 0.014 + R() * 0.03, 1.2);
    if (this.snowy(X, pl.y, Z)) g.snow.cut(4, X, Z, 0.10, 0.10, 0.09, Math.atan2(dx, dz) + s * -0.42, 0.42);
    else if (this.icy(X, pl.y, Z)) { // the blade that pushes leaves a long scratch outwards, and ice dust flies from its end
      const t = Math.atan2(dx, dz), L = 0.55 + k * 0.5; for (let j = 0; j < 4; j++) { const f = j / 3, a = t - s * (0.16 + f * 0.42), q = (f - 0.5) * L * 1.7; g.snow.cut(4, X + rx * s * (0.05 + f * f * 0.42) + dx * q, Z + rz * s * (0.05 + f * f * 0.42) + dz * q, 0.036 + f * 0.030, 0.9, 0.25 + f * 0.9, a, L * 0.30); }
    }
    this.s.play('skate_push', { v: 0.2 + k * 0.25, clear: true });
  }

  near(p) { const c = this.g.engine.cam.position; return Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); }
}
