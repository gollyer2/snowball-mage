// What a big snowball does to the world it flies over. Nothing of it may come between the ball and the eye: all of it
// happens on the snow below, out at its rim, or falls away underneath.
import { clamp, clamp01, smooth, TAU } from '../core/util.js';
import { GLOW } from '../render/blast.js';
import { U } from '../render/glsl.js';
import { C, P, S, T, WHITE } from '../render/particles.js';
import { K } from './kinds.js';

const rnd = Math.random, r2 = (k) => (rnd() - 0.5) * k, COLD = [0.55, 0.85, 1], ASH = [0.09, 0.065, 0.055];
// How often something is due that comes once in so many metres.
const due = (o, key, way, step) => { const v = (o[key] ?? rnd() * step) + way, n = Math.min(6, Math.floor(v / step)); o[key] = n === 6 ? 0 : v - n * step; return n; };

export class Flight {
  constructor(game) { this.g = game; this.p = game.parts; this.wind = 0; }

  // Every frame, for every ball in the air. True: it has brought lights of its own.
  ball(o, kind, r, vx, vy, vz, sp, dt, lamps) {
    if (r < 0.4 || sp < 3) return false; if (kind === K.fold) return this.fold(o, r, vx, vy, vz, sp, dt);
    const { g, p } = this, I = g.impacts, { x, y, z } = o, gy = I.floor(x, z), h = y - r - gy, way = sp * dt, hv = Math.hypot(vx, vz) || 1e-3, ux = vx / hv, uz = vz / hv, dry = I.dry(x, z), cam = g.engine.cam.position, dc = Math.hypot(x - cam.x, y - cam.y, z - cam.z), few = clamp(40 / (dc + 10), 0.3, 1) * p.quality;
    if (!(g.clock - (o.seen ?? -9) < 0.1 && g.clock >= o.seen)) o.rose = g.clock; o.seen = g.clock; const age = g.clock - o.rose;
    this.wind = Math.max(this.wind, clamp01(r / 2.2) * clamp01((sp - 5) / 20) / (1 + (dc / 13) ** 1.7));

    // Low over the ground it tears the snow open: two sheets of it to the left and to the right, and a trough where it went.
    const near = 1 - smooth(r * 0.5 + 0.4, r * 2.4 + 2.4, h);
    if (near > 0.05 && I.grass(x, z)) { // blades of grass and crumbs of earth
      for (let n = due(o, 'w1', way, (0.26 + r * 0.05) / few); n > 0; n--) for (const s of [-1, 1]) {
        const f = rnd() * dt, w = r * (0.35 + rnd() * 0.6), out = (1.6 + rnd() * 2.6 + r) * near, X = x - vx * f - uz * w * s, Z = z - vz * f + ux * w * s;
        p.crumb(X, I.floor(X, Z) + 0.07, Z, -uz * s * out + vx * 0.2, (1.2 + rnd() * 3.4 + r * 0.5) * near, ux * s * out + vz * 0.2, (0.018 + rnd() * rnd() * 0.05) * (1 + r * 0.35), 1.6);
      }
    } else if (near > 0.05 && dry) {
      for (let n = due(o, 'w1', way, (0.2 + r * 0.05) / few); n > 0; n--) for (const s of [-1, 1]) {
        const f = rnd() * dt, w = r * (0.45 + rnd() * 0.5), X = x - vx * f - uz * w * s, Z = z - vz * f + ux * w * s, Y = I.floor(X, Z), out = (2.4 + rnd() * 3.2 + r * 1.5) * near;
        p.bit(p.lump, C.snow, X, Y + 0.08, Z, -uz * s * out + vx * 0.22, (1.4 + rnd() * 3 + r * 0.5) * near, ux * s * out + vz * 0.22, (0.025 + rnd() * rnd() * 0.10) * (1 + r * 0.5), 1.5);
        if (rnd() < 0.55) p.puff(P.powder, X - uz * s * 0.4, Y + 0.12, Z + ux * s * 0.4, -uz * s * out * 1.2 + vx * 0.08, 0.6 + near, ux * s * out * 1.2 + vz * 0.08, 0.4 + rnd() * 0.3, 0.12 + r * 0.06, 0.4 + r * 0.26, { a: 0.42 * near, drag: 2.2, pull: 3.4 });
      }
      for (let n = due(o, 'w2', way, r * 0.55); n > 0; n--) g.snow.press(1, x, z, r * (0.55 + 0.4 * near), 0.1 * near, 0.07 * near, Math.atan2(ux, uz));
    }
    // The trees it passes lose their snow.
    if (r > 0.75 && sp > 8 && h < 11 && Math.abs(g.clock - (o.tw ?? -9)) > 0.1) { o.tw = g.clock; g.trees([x, y, z], r * (kind === K.hole ? 2.6 : 1.4) + 2.4); }

    if (kind === K.snow) {
      for (let n = due(o, 'k', way, 0.34 / few); n > 0; n--) this.crumb(o, r, vx, vy, vz);
      const fast = smooth(24, 42, sp); if (fast > 0) { o.ph = (o.ph || 0) + dt * 5; for (let i = 0; i < 3; i++) g.blast.ribbon({ p: [x, y, z], v: [vx, vy, vz], R: r * (1.12 + i * 0.13), ph: o.ph * (1 - i * 0.2) + i * 2.4, turn: 5 * (1 - i * 0.2), T: Math.min(0.42, age), w: 0.05 + r * 0.03, k: 0.4 * fast, c: [0.8, 0.9, 1] }); }
    }
    else if (kind === K.fire || kind === K.ember) for (let n = due(o, 'k', way, (1.2 + r * 0.3) / few); n > 0; n--) this.drip(o, r, vx, vy, vz);
    else if (kind === K.ice) { this.prism(o, r, 1); if (dry && h < 9) for (let n = due(o, 'k', way, 3.4); n > 0; n--) g.traces.flower(x + r2(r), z + r2(r), 0.5 + rnd() * 0.5 + r * 0.25); }
    else if (kind === K.glacier) { this.prism(o, r, 0.6); for (let n = due(o, 'k', way, 1.5 + r * 0.2); n > 0; n--) this.icicle(o, r, vx, vy, vz); }
    else if (kind === K.zero) this.freeze(o, r, vx, vy, vz, way, h, few);
    else if (kind === K.hole) this.pull(o, r, vx, vy, vz, dt, h, few);
    else if (kind === K.shock) { this.helix(o, r, vx, vy, vz, sp, dt, lamps, age); return true; } else if (kind === K.frostfire) this.wisps(o, r, vx, vy, vz, dt, age);
    return false;
  }

  // The folded world flies without a sound and takes nothing along. Every few metres one moment of its flight stays behind and hangs there; only
  // the loose snow under it lifts a little and bows towards it as it goes by.
  fold(o, r, vx, vy, vz, sp, dt) {
    const { g, p } = this, I = g.impacts, { x, y, z } = o, way = sp * dt, W = g.windows; o.gone = (o.gone ?? -r * 1.6) + way; const step = 3.1 + W.list.length * 0.16;
    if (o.gone >= step) { o.gone -= step; W.add([x - (vx / sp) * o.gone, y - (vy / sp) * o.gone, z - (vz / sp) * o.gone], r * 0.62, o.q); }
    const gy = I.floor(x, z), h = y - r - gy; if (h > 7) return true; const near = 1 - smooth(1, 7, h);
    for (let n = due(o, 'k', way, 0.16 / p.quality); n > 0; n--) { const a = rnd() * TAU, w = r * (0.3 + rnd() * 1.5), X = x + Math.cos(a) * w, Z = z + Math.sin(a) * w; if (!I.dry(X, Z)) continue; p.dot(S.flake, X, I.floor(X, Z) + 0.04, Z, (x - X) * 0.35 + vx * 0.10, 0.5 + rnd() * 1.1 * near, (z - Z) * 0.35 + vz * 0.10, 0.7 + rnd() * 0.6, 0.035, 0.012, [1.5, 1.6, 1.8], { pull: 1.6, drag: 1.4, swirl: 0.3 }); }
    if (r > 0.75 && h < 9 && Math.abs(g.clock - (o.tw ?? -9)) > 0.1) { o.tw = g.clock; g.trees([x, y, z], r + 1.6); }
    return true;
  }

  // Crumbs that come off its lower half and leave a line of dents.
  crumb(o, r, vx, vy, vz) {
    const { p, g } = this, a = rnd() * TAU, w = r * (0.5 + rnd() * 0.5), sz = (0.02 + rnd() * rnd() * 0.075) * (0.8 + r * 0.45), X = o.x + Math.cos(a) * w, Z = o.z + Math.sin(a) * w;
    const t = p.bit(p.lump, C.snow, X, o.y - Math.sqrt(Math.max(r * r - w * w, 0)) * 0.9, Z, vx * 0.5 + Math.cos(a) * 1.4, vy * 0.4 - 0.4, vz * 0.5 + Math.sin(a) * 1.4, sz, 2.6);
    if (sz > 0.06 && t < 2.4) g.impacts.later(t, () => { const q = [X + (vx * 0.5 + Math.cos(a) * 1.4) * t, Z + (vz * 0.5 + Math.sin(a) * 1.4) * t]; if (g.impacts.dry(...q)) g.snow.press(5, q[0], q[1], sz * 4 + 0.06, 0.07, 0.04, rnd() * TAU); });
  }

  // Fire: drops of it, that hiss when they reach the snow.
  drip(o, r, vx, vy, vz) {
    const { p } = this, I = this.g.impacts, a = rnd() * TAU, c = Math.cos(a), s = Math.sin(a), sz = (0.05 + rnd() * 0.07) * (0.75 + r * 0.35);
    const at = p.streak(p.chip, C.ember, o.x + c * r * 0.6, o.y - r * 0.82, o.z + s * r * 0.6, vx * 0.52 + c * 1.8, Math.min(vy * 0.4, 1) - 0.6, vz * 0.52 + s * 1.8, sz, 4, { w: sz * 1.3, T: 0.2, k: T.fire, wob: 0.1 }, ASH);
    if (at.on) I.later(at.t, () => I.hiss(at.x, at.z, sz));
  }

  // Clear ice: the sun goes through it and throws threads of light round its shadow, which turn as the ball turns.
  prism(o, r, k) {
    const s = U.uSun.value, H = this.g.impacts; for (let t = 4; t < 130; t += 6) if (H.floor(o.x + s.x * t, o.z + s.z * t) > o.y + s.y * t) return;
    let t = r; for (; t < 90; t += 0.8) if (o.y - s.y * t < H.floor(o.x - s.x * t, o.z - s.z * t)) break;
    if (t < 88) this.g.blast.spots.push({ at: [o.x - s.x * t, 0, o.z - s.z * t], x: o.x, y: o.y, z: o.z, r, q: o.q, seed: o.seed, R: Math.min(28, (r * 1.95) / s.y), k: (k * 1.15) / (1 + t * 0.012) });
  }

  // The ball of ice spikes loses some of them. They come down before it and stand in the snow like arrows.
  icicle(o, r, vx, vy, vz) {
    const { g } = this, I = g.impacts, b = g.blast, a = rnd() * TAU, w = r * (0.4 + rnd() * 0.7), X = o.x + Math.cos(a) * w, Y = o.y - r * 0.7, Z = o.z + Math.sin(a) * w, v = [vx * 0.5 + Math.cos(a) * 2, Math.min(vy * 0.3, 0) - 1.5, vz * 0.5 + Math.sin(a) * 2], L = (0.8 + rnd() * 0.9) * (0.7 + r * 0.4);
    let t = 0.03; while (t < 3 && Y + v[1] * t - 6.5 * t * t > I.floor(X + v[0] * t, Z + v[2] * t)) t += 0.03;
    const e = [X + v[0] * t, 0, Z + v[2] * t], V = [v[0], v[1] - 13 * t, v[2]], l = Math.hypot(...V), n = [-V[0] / l, -V[1] / l, -V[2] / l]; e[1] = I.floor(e[0], e[2]); if (t < 0.1) return;
    b.crystal([X, Y, Z], [-n[0], -n[1] * 0.8, -n[2]], L, L * 0.13, { v, life: t, light: 0.9, spin: 0 }); if (!I.dry(e[0], e[2])) return;
    b.crystal([e[0] - n[0] * L * 0.3, e[1] - n[1] * L * 0.3, e[2] - n[2] * L * 0.3], n, L, L * 0.13, { grow: 0.03, wait: t, hold: 2.6 + rnd() * 2.4, life: 8, light: 0.9, v: [r2(1), 0.8, r2(1)] });
    I.later(t, () => { this.p.chips(e[0], e[1] + 0.1, e[2], 3, WHITE, { kind: C.ice, up: 1.6 }); g.traces.flower(e[0], e[2], 0.4 + L * 0.5); g.sound.play('ice_break', { p: e, v: 0.14, rate: 1.6 + rnd() * 0.5, gap: 0.05 }); });
  }

  // Deep frost: the air it leaves stands still, and a frozen road with crystals on it grows underneath.
  freeze(o, r, vx, vy, vz, way, h, few) {
    const { p, g } = this, I = g.impacts, l = Math.hypot(vx, vz) || 1, nx = -vz / l, nz = vx / l, wait = Math.max(h, 0) / 26;
    for (let n = due(o, 'k', way, 0.24 / few); n > 0; n--) { const a = rnd() * TAU, R = r * (1.04 + rnd() * 0.75), c = Math.cos(a) * R; p.dot(S.crystal, o.x + nx * c - vx * rnd() * 0.02, o.y + Math.sin(a) * R, o.z + nz * c - vz * rnd() * 0.02, r2(0.3), 0, r2(0.3), 1.2 + rnd() * 1.3, 0.05 + rnd() * rnd() * (0.12 + r * 0.05), 0.01, [1.5, 2.8, 4.1], { pull: 0.35, drag: 3, floor: -99 }); }
    if (h > 26) return;
    for (let n = due(o, 'k2', way, 0.46); n > 0; n--) {
      const c = r2(2) * (0.35 + rnd() * 0.65), w = r * 0.95 * c, x = o.x + nx * w, z = o.z + nz * w; if (!I.dry(x, z)) continue;
      I.later(wait, () => { const y = I.floor(x, z), k = (0.4 + rnd() * rnd() * 1.5) * (0.65 + r * 0.34) * (1.2 - Math.abs(c) * 0.6); g.blast.crystal([x, y - 0.08, z], [nx * c * 0.6 + r2(0.3), 1, nz * c * 0.6 + r2(0.3)], k, k * (0.1 + rnd() * 0.05), { grow: 0.16, hold: 1.8 + rnd() * 1.4, life: 6, light: 1.1, v: [r2(1.5), 1 + rnd(), r2(1.5)] }); if (rnd() < 0.45) g.traces.flower(x, z, 0.7 + r * 0.4); if (rnd() < 0.3) g.sound.play('ice_grow', { p: [x, y, z], v: 0.18, rate: 1.7 + rnd() * 0.4, gap: 0.12 }); });
    }
    for (let n = due(o, 'k3', way, 2.4 + r * 0.4); n > 0; n--) g.blast.glow([o.x, 0, o.z], { R: r * 1.25 + 1.2, kind: GLOW.frost, T: 1.1, c: COLD, k: 0.55, grow: 0.25, wait });
  }

  // The hole: the snow under it falls upwards, into it.
  pull(o, r, vx, vy, vz, dt, h, few) {
    const { p, g } = this, I = g.impacts; if (h > 15) return; const k = 1 - smooth(5, 15, h);
    for (let n = due(o, 'k', dt * (70 + r * 70) * few * k, 1); n > 0; n--) {
      const T_ = 0.4 + rnd() * 0.3 + h * 0.02, a = rnd() * TAU, R = Math.sqrt(rnd()) * (r * 2.3 + 1.6), X = o.x + vx * T_ * 0.6 + Math.cos(a) * R, Z = o.z + vz * T_ * 0.6 + Math.sin(a) * R, Y = I.floor(X, Z) + 0.05; if (!I.dry(X, Z)) continue;
      p.bit(p.lump, C.snow, X, Y, Z, ((o.x + vx * T_ - X) / T_) * 1.03, (o.y + vy * T_ - 6.5 * T_ * T_ - Y) / T_ + 6.7 * T_, ((o.z + vz * T_ - Z) / T_) * 1.03, (0.03 + rnd() * rnd() * rnd() * 0.26) * (0.7 + r * 0.3), T_ * 0.97);
      if (rnd() < 0.24) g.snow.press(5, X, Z, 0.35 + rnd() * 0.5, 0.09, 0.03, rnd() * TAU);
    }
  }

  // Which ways are left and up for something that flies.
  across(vx, vy, vz, sp) { const l = Math.hypot(vx, vz) || 1, ax = -vz / l, az = vx / l, dx = vx / sp, dy = vy / sp, dz = vz / sp; return [ax, 0, az, -az * dy, az * dx - ax * dz, ax * dy]; }

  // Fire and ice wind round each other, and so does their light on the snow.
  helix(o, r, vx, vy, vz, sp, dt, lamps, age) {
    const { p, g } = this, q = this.across(vx, vy, vz, sp), w = 7.5, R = r * 1.2 + 0.1; o.ph = (o.ph || 0) + dt * w;
    for (const s of [0, 1]) {
      const a = o.ph + s * Math.PI, d = [0, 1, 2].map((i) => q[i] * Math.cos(a) + q[i + 3] * Math.sin(a)), c = s ? [0.35, 1.05, 2.1] : [2.3, 0.72, 0.12], k = 2.4 + r * 3;
      g.blast.ribbon({ p: [o.x, o.y, o.z], v: [vx, vy, vz], R, ph: a, turn: w, T: Math.min(0.95, age), w: 0.10 + r * 0.075, k: 1.5, c });
      g.blast.ribbon({ p: [o.x, o.y, o.z], v: [vx, vy, vz], R: R * 1.07, ph: a - 0.32, turn: w, T: Math.min(0.6, age), w: 0.05 + r * 0.03, k: 0.8, c });
      lamps.push([o.x + d[0] * (R + 0.4), o.y + d[1] * (R + 0.4), o.z + d[2] * (R + 0.4), 7 + r * 5, ...(s ? [0.4 * k, 1.1 * k, 2 * k] : [1.6 * k, 0.55 * k, 0.12 * k])]);
      for (let n = due(o, 'k' + s, dt * 34 * p.quality, 1); n > 0; n--) p.dot(s ? S.crystal : S.spark, o.x + d[0] * R, o.y + d[1] * R, o.z + d[2] * R, vx * 0.15 + d[0] * 1.4 + r2(1.6), vy * 0.15 + d[1] * 1.4 + r2(1.6), vz * 0.15 + d[2] * 1.4 + r2(1.6), 0.6 + rnd() * 0.6, s ? 0.10 + r * 0.02 : 0.03 + r * 0.006, 0.01, s ? [1.6, 3, 4.4] : [11, 4.2, 1], { pull: 5, drag: 0.8 });
    }
  }

  // Three small lights circle the cold fire. They are what leaps from wall to wall when it lands.
  wisps(o, r, vx, vy, vz, dt, age) {
    const { p, g } = this, q = this.across(vx, vy, vz, Math.hypot(vx, vy, vz)), w = 8.5, R = r * 1.3 + 0.18; o.ph = (o.ph || 0) + dt * w; const n = due(o, 'k', dt * 60, 1);
    for (let i = 0; i < 3; i++) {
      const a = o.ph + (i * TAU) / 3, d = [0, 1, 2].map((j) => q[j] * Math.cos(a) + q[j + 3] * Math.sin(a));
      g.blast.ribbon({ p: [o.x, o.y, o.z], v: [vx, vy, vz], R, ph: a, turn: w, T: Math.min(0.42, age), w: 0.12 + r * 0.07, k: 1.6, c: [0.22, 0.95, 2.6] });
      for (let j = 0; j < n; j++) p.dot(S.glow, o.x + d[0] * R, o.y + d[1] * R, o.z + d[2] * R, vx, vy, vz, 0.05, 0.22 + r * 0.08, 0.16, [2, 4.6, 9], { pull: 13, drag: 0.01, floor: -99 });
    }
  }
}
