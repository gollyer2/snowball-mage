// The big snowball over the head. It is carried about, wound up with the wheel, notch by notch, and hurled.
import { clamp01, damp, lerp, TAU } from '../core/util.js';
import { C, S } from '../render/particles.js';
import { floorAt, heightAt } from '../world/height.js';
import { K, TINT } from './kinds.js';
import { Lock } from './lock.js';
import { NODES } from './spells.js';
import { aim, at, fallOf, fastOf } from './throw.js';

const R = Math.random, r2 = (k) => (Math.random() - 0.5) * k;
const REST = 0.2, FULL = 0.07, CLICK = 3; // how long the wheel has to stand still · the same at full strength · what a click is worth, unless it is meant for the stove
const PALE = [1.7, 1.85, 2.1], SHINE = [1.9, 2.5, 3.2];

export class Carry {
  constructor(game, spells) { this.g = game; this.s = spells; this.on = null; this.line = 0; this.p = [0, 0, 0]; this.v = [0, 0, 0]; this.chase = null; }

  get r() { return this.on ? this.on.r : 0; }
  get step() { return this.on ? this.on.step : 0; }

  // The hands let go; the snowball stays where it is.
  take(kind, id, r) {
    const { g } = this, F = this.s.forge; r = Math.max(r, 0.5); F.let(r); F.springV += 1.6;
    this.on = { kind, id, r, t: 0, step: 0, wait: 0, k: 0, dust: 0, go: null, heavy: clamp01((r - 0.5) / 2.4) };
    this.p = [F.x, F.y, F.z]; this.v = [g.pl.vx, 0, g.pl.vz]; this.at = null;
    g.sound.play('catch', { v: 0.4, rate: 0.8 - this.on.heavy * 0.15 }); g.sound.play('ui_move', { v: 0.3, rate: 0.7, clear: true }); g.fx.wave(this.p, r * 1.9, 0.3, 0.4);
  }

  // d: +1 a notch harder, −1 one softer
  wheel(d) {
    const o = this.on; if (!o || o.go) return;
    if (d > 0) { if (o.step < 5) { o.step = Math.max(o.step + 1, this.strong); this.notch(o); } o.wait = o.step >= 5 ? FULL : REST; } else if (o.step > 0) { o.step--; o.wait = REST; this.g.sound.play('ui_back', { v: 0.25, rate: 0.8, clear: true }); this.g.ui?.gauge(o.step, -1); } else this.away();
  }
  // Without a wheel: a click, or somebody who knows how strong it has to be.
  toss(step = CLICK) { const o = this.on; if (!o || o.go) return false; step = Math.max(step, this.strong); if (o.step < step) { o.step = step; this.notch(o); } o.wait = 0.1; return true; }

  // Whatever is meant for the stove goes with full strength, 5, straight away.
  get strong() { const q = this.s.aim(true).on; return q && !q.foe ? 5 : 0; }

  // One notch: the snowball is drawn back, pulls the air in, and light runs along its seams.
  notch(o) {
    const { g } = this, F = this.s.forge, n = o.step, p = this.p;
    F.springV -= 1.1 + n * 0.35; F.raw = Math.max(F.raw, 0.35 + n * 0.14); this.pull(o, 10 + n * 8, 1);
    g.sound.play('wind' + n, { v: 0.5 + n * 0.07, rate: 1.06 - o.heavy * 0.14, clear: true }); if (o.kind !== K.fold) g.fx.wave(p, o.r * 1.5 + 0.6 + n * 0.25, 0.22 + n * 0.09, 0.26);
    g.camera.punch(-0.7 - n * 0.35); g.camera.add(0.02 + n * 0.018); g.ui?.gauge(n, 1);
    if (n >= 4) for (let i = 0; i < 9; i++) { const a = R() * TAU, d = 0.8 + R() * 1.8, x = g.pl.x + Math.cos(a) * d, z = g.pl.z + Math.sin(a) * d; g.parts.bit(g.parts.lump, C.snow, x, floorAt(g.world.H, x, z) + 0.05, z, -Math.cos(a) * 1.2, 2.4 + R() * 3, -Math.sin(a) * 1.2, 0.012 + R() * 0.03, 1.2); }
  }

  // Air and loose snow rush into it from all sides, never from where the eye is.
  pull(o, n, hard) {
    if (o.kind === K.fold) return; // the folded world is drawn back without a breath of air
    const { g } = this, q = g.parts, [x, y, z] = this.p, e = g.engine.cam.position, ex = e.x - x, ey = e.y - y, ez = e.z - z, l = Math.hypot(ex, ey, ez) + 1e-3;
    for (let i = 0; i < n * q.quality; i++) {
      const a = R() * TAU, u = R() * 2 - 1, w = Math.sqrt(1 - u * u), dx = Math.cos(a) * w, dy = u, dz = Math.sin(a) * w; if ((dx * ex + dy * ey + dz * ez) / l > 0.35) continue;
      const d = o.r + 1.6 + R() * (2.4 + o.step * 0.5), T = 0.17 + R() * 0.12 - hard * 0.03, v = (d - o.r * 0.9) / T, sw = 0.35;
      q.dot(i % 4 ? S.streak : S.flake, x + dx * d, y + dy * d, z + dz * d, -dx * v - dz * v * sw, -dy * v, -dz * v + dx * v * sw, T, i % 4 ? 0.012 : 0.04, i % 4 ? 0.005 : 0.015, i % 4 ? PALE : SHINE, { drag: 0.1, pull: 0, swirl: 0, floor: -99 });
    }
  }

  // Put away: it falls apart over the hands, and nothing is spent.
  away() { if (!this.on) return; this.on = null; this.s.forge.crumble(); this.g.ui?.gauge(0, 0); }

  // Into the swing.
  release() {
    const o = this.on, { g } = this, n = o.step;
    o.go = { t: 0, T: 0.15, from: [...this.p] }; g.mage?.act('Hurl'); this.s.release = 0.5;
    g.sound.play('hurl', { v: 0.42 + n * 0.12, rate: 1.16 - n * 0.045 - o.heavy * 0.12 }); g.sound.play('throw', { v: 0.55, rate: 0.72 });
  }

  // Where it leaves the hands, r: its size.
  leaves(r) { const y = this.g.camera.yaw, f = 0.75 + r * 0.55, q = this.s.over(r); return [q[0] - Math.sin(y) * f, q[1] - 0.25, q[2] - Math.cos(y) * f]; }
  // How it leaves with n notches. a: what the eye rests on. Somebody who stands too far off for that is worth another notch.
  way(from, r, n, kind = 0, a = this.s.aim(true)) {
    const g = this.g, on = a.on, fall = fallOf(kind); let w;
    for (let k = n; k <= 5; k++) { const v = fastOf(kind, k), p = on ? g.lock.meet(on, from, v * 0.93) : [a.p[0], a.p[1] + r * 0.4, a.p[2]]; w = aim(from, p, v, g.camera.pitch, a.far, fall); if (w.hit || !on) break; }
    w.on = on; return w;
  }

  fly(o) {
    const { g, s } = this, { r, kind, id, step } = o, from = [...this.p], a = s.aim(true), w = this.way(from, r, step, kind, a).v, hands = s.know.has('hands'), fall = fallOf(kind); this.on = null;
    if (id) s.spend(id); g.deeds?.thrown(from); g.powers?.follow(a);
    const c = { t: 'ball', kind, r, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg: g.powers?.edge(from) || 1, hurled: step, heavy: s.know.has('heavy'), split: kind === K.fire && s.know.has('keg') ? 6 : 0, max: hands ? 6.5 : 5, ...Lock.mark(a.on) };
    s.fire(c, { form: id ? NODES[id].form : 'snow', kind, r, at: from, go: (p, F) => { const v = this.way(p, r, step, kind, { ...a, on: a.on && g.lock.now(a.on) }).v; g.physics.send({ ...c, x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2] }); F.gone(v); g.react.puffAt(p, kind, v, r); } });
    // Going far: the eye follows it to where it comes down.
    const h = g.sight.path(from, w, r, kind === K.snow && r > 0.85, fall, a.on), far = Math.hypot(h.q[0] - from[0], h.q[2] - from[2]); this.chase = step > 2 && far > 42 ? { from, w, fall, t: 0, T: h.t, q: [...h.q], k: clamp01((far - 42) / 50) } : null;
    s.forge.gone(w); g.react.puffAt(from, kind, w, r); g.stats.hurled = (g.stats.hurled || 0) + 1; this.blow(from, w, r, step, kind);
  }

  // What the throw does to the place it came from. All of it stays behind: the snowball flies out through the middle.
  blow(p, w, r, n, kind) {
    if (kind === K.fold) { this.g.camera.punch(1.8); this.g.camera.kick = Math.min(1.2, this.g.camera.kick + 0.35); return; } // it only leaves
    const { g } = this, q = g.parts, k = n / 5, l = Math.hypot(...w), d = [w[0] / l, w[1] / l, w[2] / l], h = Math.hypot(w[0], w[2]) + 1e-3, fx = w[0] / h, fz = w[2] / h, sx = -fz, sz = fx, ux = d[1] * sz, uy = d[2] * sx - d[0] * sz, uz = -d[1] * sx, pl = g.pl, H = g.world.H;
    g.camera.punch(1.6 + n * 1.15); g.camera.add(0.08 + k * 0.22 + r * 0.03); g.camera.kick = Math.min(1.4, g.camera.kick + 0.3 + k * 0.7);
    g.fx.wave(p, 2.4 + r + n * 1.1, 0.4 + k * 0.75, 0.3 + k * 0.2); const c = TINT[kind] || TINT[0]; g.fx.flash(p, [c[0] * 2.2 * k + 0.6, c[1] * 2.2 * k + 0.7, c[2] * 2.2 * k + 0.8], 5 + r * 2 + n, 0.22);
    // a ring of glitter opens round the way it took
    const m = (16 + n * 14) * q.quality; for (let i = 0; i < m; i++) { const a = (i / m) * TAU + r2(0.2), cx = Math.cos(a), cy = Math.sin(a), X = sx * cx + ux * cy, Y = uy * cy, Z = sz * cx + uz * cy, v = 2.4 + n * 1.5 + R() * (1 + n); q.dot(i % 3 ? S.flake : S.crystal, p[0] + X * r * 1.05, p[1] + Y * r * 1.05, p[2] + Z * r * 1.05, X * v + d[0] * 2, Y * v + d[1] * 2, Z * v + d[2] * 2, 0.35 + R() * 0.4 + k * 0.2, i % 3 ? 0.045 : 0.08, 0.012, SHINE, { drag: 2.4, pull: 1.2, swirl: 1.5, floor: pl.y }); }
    for (let i = 0; i < (6 + n * 6) * q.quality; i++) { const a = R() * TAU, cx = Math.cos(a), cy = Math.sin(a), e = r * (1.15 + R() * 0.5), v = 6 + n * 4 + R() * 6; q.dot(S.streak, p[0] + (sx * cx + ux * cy) * e - d[0], p[1] + uy * cy * e - d[1], p[2] + (sz * cx + uz * cy) * e - d[2], d[0] * v, d[1] * v, d[2] * v, 0.16 + R() * 0.14, 0.012, 0.004, PALE, { drag: 2, pull: 0, floor: -99 }); }
    if (!pl.ground || pl.ride || pl.y - heightAt(H, pl.x, pl.z) > 0.5) return;
    // The ground gets the kick: snow off to both sides, a hollow under the feet, and furrows torn by the wind of it.
    for (let i = 0; i < (10 + n * 9) * q.quality; i++) { const sd = i & 1 ? 1 : -1, v = 1.5 + R() * (2 + n * 1.3), a = 0.35 + R() * 0.75; q.bit(q.lump, C.snow, pl.x + sx * sd * 0.35, pl.y + 0.08, pl.z + sz * sd * 0.35, (sx * sd * a + fx * (0.2 + R() * 0.8)) * v, 1 + R() * (1.6 + n * 0.6), (sz * sd * a + fz * (0.2 + R() * 0.8)) * v, 0.012 + R() * 0.045, 1.3); }
    if (n >= 2) g.snow.press(2, pl.x, pl.z, 0.75 + n * 0.17, 0.05 + n * 0.018, 0.05 + n * 0.012);
    if (n >= 3) for (const sd of [-1, 1]) for (let j = 0; j < n - 1; j++) { const a = sd * (0.22 + j * 0.13 + R() * 0.06), dx = fx * Math.cos(a) + sx * Math.sin(a), dz = fz * Math.cos(a) + sz * Math.sin(a), L = 0.5 + R() * 0.35 + n * 0.12 - j * 0.12, e = 1.0 + R() * 0.4 + L; g.snow.cut(4, pl.x + dx * e, pl.z + dz * e, 0.13 + R() * 0.07, 0.06 + n * 0.014, 0.05, Math.atan2(dx, dz), L); }
    if (n >= 4) g.trees([pl.x, pl.y + 1, pl.z], 3 + n);
  }

  update(dt) {
    const { g } = this, o = this.on, L = g.aimLine, c = this.chase;
    if (c) { c.t += dt * g.rate; if (c.t > c.T + 0.9 || o || g.pl.ride) this.chase = null; else g.camera.after = { p: c.t > c.T ? c.q : at(c.from, c.w, c.t, undefined, c.fall), k: c.k }; }
    if (!o) { this.line = 0; L?.hide(); this.mark = null; return; }
    const { pl } = g, F = this.s.forge, y = g.camera.yaw, fx = -Math.sin(y), fz = -Math.cos(y), r = o.r; o.t += dt;
    o.k = damp(o.k, o.go ? 1 : o.step ? 0.35 + o.step * 0.13 : 0, o.step ? 17 : 8, dt);
    if (o.go) {
      const G = o.go; G.t += dt; const u = clamp01(G.t / G.T), to = this.leaves(r), e = u ** (1.7 + o.step * 0.22), up = Math.sin(u * Math.PI) * 0.16;
      for (let i = 0; i < 3; i++) this.p[i] = lerp(G.from[i], to[i], e); this.p[1] += up;
      F.fly(dt, ...this.p); if (u >= 1) this.fly(o);
    } else {
      // It hangs over the hands as something that weighs a great deal: it comes along late, dips when the mage lands, and swings out.
      const q = this.s.over(r), back = o.k * (0.55 + r * 0.22), T = [q[0] - fx * back, q[1] - o.k * 0.2 + Math.sin(o.t * 2.1) * 0.03 * (1 + o.heavy), q[2] - fz * back], w = lerp(17, 9.5, o.heavy), V = [pl.vx * 0.72, 0, pl.vz * 0.72], P0 = this.p, v = this.v;
      if (Math.hypot(T[0] - P0[0], T[1] - P0[1], T[2] - P0[2]) > 9) for (let i = 0; i < 3; i++) { P0[i] = T[i]; v[i] = 0; }
      for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) { v[i] += ((T[i] - P0[i]) * w * w - (v[i] - V[i]) * 2 * w * (i === 1 ? 0.5 : 0.8)) * dt * 0.5; P0[i] += v[i] * dt * 0.5; }
      const h = Math.hypot(P0[0] - T[0], P0[2] - T[2]), far = 1.7; if (h > far) { P0[0] = T[0] + ((P0[0] - T[0]) * far) / h; P0[2] = T[2] + ((P0[2] - T[2]) * far) / h; }
      const low = pl.y + 2.08 + r * 0.98; if (P0[1] < low) { P0[1] = low; v[1] = Math.max(v[1], 0); }
      const s = o.step * 0.007, X = P0[0] + r2(s), Y = P0[1] + r2(s), Z = P0[2] + r2(s); F.fly(dt, X, Y, Z);
      if (o.step) { o.dust += dt * (30 + o.step * 26); const n = Math.floor(o.dust); o.dust -= n; if (n) this.pull(o, n, 0); o.wait -= dt; if (o.wait <= 0) this.release(); }
    }
    this.look(dt);
  }

  // The line and the ring: where a click would throw it, or what the wheel has made of it so far.
  look(dt) {
    const { g } = this, o = this.on, L = g.aimLine; if (!o) { L?.hide(); this.mark = null; return; }
    const n = o.step || Math.max(CLICK, this.strong), from = this.leaves(o.r), w = this.way(from, o.r, n, o.kind), hit = g.sight.path(from, w.v, o.r, o.kind === K.snow && o.r > 0.85, fallOf(o.kind), w.on), c = TINT[o.kind] || TINT[0];
    this.line = damp(this.line, o.go ? 0 : o.step ? 1 : 0.5, 14, dt); this.land = [hit.q[0] - from[0], hit.q[2] - from[2]];
    L?.show(from, w.v, hit, o.r, c, o.step / 5, this.line, fallOf(o.kind));
    const d = Math.hypot(hit.q[0] - g.pl.x, hit.q[2] - g.pl.z); this.mark = hit.wall || hit.air || o.go ? null : { k: 'land', x: hit.q[0], z: hit.q[2], r: Math.max(o.r * 1.3 + 0.25, d * 0.02), f: -1, c: [c[0] * (0.6 + this.line * 0.5), c[1] * (0.6 + this.line * 0.5), c[2] * (0.6 + this.line * 0.5)] };
  }
}
