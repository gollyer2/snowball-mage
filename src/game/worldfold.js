// The Worldfold Snowball has landed. From here on this file has the baton: one flake, six creases, the fold, five winters, every
// moment at once, a world small enough to hold, and the valley again, cut like a paper snowflake.
//
// It hands plain time, 0…1, to whoever draws a part of it (fold.js, winters.js, windows.js), and does the rest itself: him, his
// images (render/moments.js), the snowballs that come back, the small ones, the ball over the hand, and where the eye is led.
// flows: whether what falls and flies in the picture goes on although the simulation stands still (game.js, state).
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { Flake } from '../render/flake.js';
import { Moments } from '../render/moments.js';
import { S } from '../render/particles.js';
import { floorAt, heightAt } from '../world/height.js';
import { K } from './kinds.js';
import { facing } from './windows.js';

export const BEATS = { flake: 0, land: 1.0, crease: 1.2, rise: 1.9, days: 4.0, moments: 6.6, strike: 7.75, away: 8.0, past: 8.36, note: 8.95, drop: 9.62, open: 9.85, flat: 11.41, down: 12.35, end: 13.15 };
const DAYS = [0, 0.72, 1.32, 1.8, 2.18, 2.6]; // when each of the five winters begins
const FAR = 45, HEAPS = 45, IMAGES = 6, RING = 16, KEPT = 24;
const ORDER = [K.snow, K.ice, K.glacier, K.zero, K.moon, K.hole, K.frostfire, K.shock, K.fire, K.comet, K.ember]; // the string of pearls, from white to red
const over = (a, b, t) => clamp01((t - a) / (b - a));

export class Worldfold {
  constructor(g) {
    this.g = g; this.on = false; this.t = 0; this.flows = false; this.thrown = []; this.heaps = []; this.balls = []; this.after = 0;
    this.flake = new Flake(g.engine); this.past = new Moments(g.engine, g.boss.a, IMAGES);
    this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.q0 = new THREE.Quaternion(); this.q1 = new THREE.Quaternion(); this.m = new THREE.Matrix4(); this.a1 = new THREE.Vector3(); this.a2 = new THREE.Vector3(); this.a3 = new THREE.Vector3();
  }

  // Every snowball of this fight is remembered: they all come back.
  saw(q) { if (!q || q.kind === undefined || q.kind === K.fold || this.on) return; this.thrown.push({ kind: q.kind, r: q.r || 0.2 }); if (this.thrown.length > KEPT) this.thrown.shift(); }

  begin(e) {
    const g = this.g, H = g.world.H, pl = g.pl; if (this.on || !g.cur) return;
    if (pl.down || g.reversed || (g.boss.on && g.boss.hp <= 0) || !g.playing && !g.input.free) { g.parts.burst(e.p[0], e.p[1], e.p[2], 0.8, { n: 8, lumps: 16 }); if (g.spells.cd.worldfold > 0) g.spells.cd.worldfold = 0; return; } // nobody is there to fold it, or he is falling already
    const b = g.lock.stove, him = b && Math.hypot(b.x - e.p[0], b.z - e.p[2]) < FAR ? b : null; let x = him ? him.x : e.p[0], z = him ? him.z : e.p[2];
    const R = Math.hypot(x, z); if (!him && R > 118) { x *= 118 / R; z *= 118 / R; }
    const dx = pl.x - x, dz = pl.z - z, d = Math.hypot(dx, dz); this.a = d > 0.5 ? Math.atan2(dx, dz) : g.camera.yaw; this.r = clamp(d + 16, 30, 70);
    this.x = x; this.z = z; this.y = floorAt(H, x, z); this.him = him; this.on = true; this.t = 0; this.done = {}; this.late = 0; this.hand = null; this.o = null; this.lands = 0;
    const s = Math.min(him ? 7 : 0, Math.max(0, d - 4)), c = g.engine.cam.position, l = Math.hypot(c.x - x, c.z - z) || 1; this.f = [x + ((c.x - x) / l) * s, 0, z + ((c.z - z) / l) * s]; // where the eye sees it past the mage this.f[1] = floorAt(H, this.f[0], this.f[2]);
    g.physics.send({ t: 'hush', x, z, r: this.r, sec: 24 }); g.stopped = true; g.hold = g.slowT = 0; g.fx.fall.still = true; g.camera.trauma = Math.min(g.camera.trauma, 0.15);
    if (him) { him.hold(); this.images = him.past(IMAGES, (i) => this.past.keep(i)); }
    g.fold.onLand = (i) => this.landed(i);
    g.fold.begin({ x, z, a: this.a, r: this.r }); g.winters.begin({ x, z, a: this.a });
    g.sound.play('fold_flake', { v: 1, clear: true, spread: 0 }); g.ui?.scene(true);
  }

  // Once, when time t has come.
  at(t, name, f) { if (this.t >= t && !this.done[name]) { this.done[name] = true; f(); return true; } return false; }
  say(name) { this.g.sound.play('fold_' + name, { v: 1, clear: true, spread: 0 }); }

  update(dt, L) {
    const { g } = this; this.old(dt); if (!this.on) return; if (dt <= 0) { this.pose(); return; }
    this.t += dt; const { t } = this, B = BEATS, F = g.fold, W = g.winters;
    this.flows = t > B.rise && t < B.end; this.holds = t > B.away + 0.1 && t < B.down + 0.3; // where the world is a ball, nobody walks
    g.fx.fall.still = !this.flows;
    g.sound.hush?.(t < B.open ? smooth(0, 0.35, t) : 1 - smooth(B.open + 0.4, B.flat + 0.6, t));
    this.first(t);
    this.at(B.crease, 'crease', () => this.say('crease')); if (t > B.crease && t < B.away) F.creases(over(B.crease, B.rise + 0.05, t));
    this.at(B.rise, 'rise', () => { this.say('rise'); g.camera.add(0.22); }); if (t > B.rise && t < B.away) F.shut(over(B.rise, B.days + 0.1, t));
    this.at(B.days, 'days', () => this.say('days')); if (t > B.days - 0.15 && t < B.moments + 0.3) W.run(over(B.days, B.moments, t));
    if (t > B.days) this.winters(t - B.days);
    if (t > B.moments - 0.12 && t < B.away + 0.8) W.still(over(B.moments - 0.12, B.moments + 0.25, t));
    if (t > B.moments - 0.1 && t < B.away + 0.2) this.moments(t, dt);
    this.at(B.away, 'away', () => this.say('away')); if (t > B.away && t < B.open + 0.02) this.away(t, dt);
    if (t > B.past - 0.02) W.dark(t < B.open ? over(B.past - 0.015, B.past + 0.1, t) : 1 - over(B.open, B.open + 0.5, t));
    if (t > B.open + 0.02) this.open(t, dt);
    this.pose(); this.eye(t); if (this.holds && t < B.open + 0.4) for (const o of g.balls.extra) if (o !== this.o && o === g.powers.third?.b) o.r = 0.001;
    if (this.lamp) L.push(this.lamp); if (t > B.open + 0.5) { const k = smooth(B.open + 0.5, B.open + 1.3, t) * (1 - over(B.down, B.end, t)), pl = g.pl; L.push([pl.x, pl.y + 2.6, pl.z, 8, 2.2 * k, 2 * k, 1.8 * k]); if (this.him) L.push([this.x + Math.sin(this.a) * 6, this.y + 8, this.z + Math.cos(this.a) * 6, 17, 2.4 * k, 2.4 * k, 2.6 * k]); }
    const q = this.o; if (q) { const c = g.engine.cam.position, l = Math.hypot(c.x - q.x, c.y - q.y, c.z - q.z) || 1; L.push([q.x, q.y, q.z, 7, 1.5 * this.glow, 1.9 * this.glow, 2.6 * this.glow], [q.x + ((c.x - q.x) / l) * 0.9, q.y + 0.75, q.z + ((c.z - q.z) / l) * 0.9, 3.4, 1.5, 1.8, 2.3]); }
    if (t >= B.end) this.finish();
  }

  // ------------------------------------------------------------------------------------------- one flake

  // It comes down out of nothing, swinging, slows down over the snow and lies down on it, its arms where the creases will run.
  first(t) {
    const { g, f } = this, B = BEATS; if (t > B.rise + 0.25) { this.flake.hide(); this.dim = 0; this.lamp = null; return; }
    const c = g.engine.cam.position, D = Math.hypot(c.x - f[0], c.y - f[1], c.z - f[2]), r = clamp(D * 0.082, 0.2, 2.8), k = clamp01(t / B.land), e = 1 - (1 - k) ** 1.7, h = lerp(r * 2.6 + 2.2, r * 1.02, e), W = 1 - lerp(0, 1, e) * 0.72, sw = Math.sin(k * 7.4 + 0.6) * (1 - k) ** 1.2, sx = Math.cos(this.a), sz = -Math.sin(this.a);
    const lie = smooth(B.land - 0.02, B.crease + 0.12, t), cy = g.camera.yaw, p = [f[0] + sx * sw * r * 0.7 + Math.cos(cy) * W * r * 1.5, f[1] + lerp(h, 0.05 + r * 0.02, lie), f[2] + sz * sw * r * 0.7 - Math.sin(cy) * W * r * 1.5];
    // In the air it shows its face; on the ground its arms lie on the lines.
    const n = this.a3.set(c.x - p[0], (c.y - p[1]) * 0.6 + D * 0.26, c.z - p[2]).normalize(), x = this.a1.set(sx, 0, sz), y = this.a2.crossVectors(n, x).normalize(); x.crossVectors(y, n);
    this.q0.setFromRotationMatrix(this.m.makeBasis(x, y, n)); this.q0.multiply(this.q.setFromAxisAngle(this.v.set(0, 1, 0), sw * 0.75)).multiply(this.q.setFromAxisAngle(this.v.set(0, 0, 1), Math.PI / 6 + (1 - k) * 1.5));
    x.set(Math.sin(this.a), 0, Math.cos(this.a)); n.set(0, 1, 0); y.crossVectors(n, x); this.q1.setFromRotationMatrix(this.m.makeBasis(x, y, n)); this.q0.slerp(this.q1, lie);
    const gone = smooth(B.crease + 0.15, B.rise + 0.2, t); this.flake.show(p, r * (1 + gone * 0.5), this.q0, smooth(0, 0.16, t) * (1 - gone), 0.95 + smooth(B.land - 0.05, B.land + 0.12, t) * 0.9 * (1 - gone), clamp(D / 9, 1, 2.1));
    if (t < B.crease + 0.4) g.camera.after = { p, k: 0.9 * (1 - smooth(B.crease, B.crease + 0.4, t)) };
    this.dim = 0.5 * smooth(0, 0.3, t) * (1 - smooth(B.land + 0.05, B.crease + 0.35, t)); this.lamp = [p[0], p[1] + 0.5, p[2], 11, 0.9 * (1 - gone), 1.5 * (1 - gone), 2.4 * (1 - gone)]; // the whole valley holds its breath, and a little of its light
    this.at(B.land, 'land', () => { g.snow.press(2, f[0], f[2], r * 0.5, 0.03, 0.01); for (let i = 0; i < 14; i++) { const a = Math.random() * TAU; g.parts.dot(S.crystal, f[0], f[1] + 0.1, f[2], Math.cos(a) * r, 0.5 + Math.random(), Math.sin(a) * r, 0.7 + Math.random() * 0.5, 0.05, 0.01, [2, 2.6, 3.2], { drag: 2, pull: 1.4 }); } });
  }

  // --------------------------------------------------------------------------------------- five winters

  // Every one of them presses him down a little further, quickly at first, and then the weight lies still.
  winters(u) {
    let k = 0; for (let i = 0; i < 5; i++) { const l = DAYS[i + 1] - DAYS[i], q = clamp01((u - DAYS[i] - l * 0.3) / (l * 0.55)); k += (1 - (1 - q) ** 3) / 5; }
    this.years = k; const b = this.him; if (!b) return; if (this.t < BEATS.away) b.bow(k);
    for (let i = 0; i < 5; i++) this.at(BEATS.days + DAYS[i] + (DAYS[i + 1] - DAYS[i]) * 0.3, 'w' + i, () => { this.g.camera.boom([b.x, b.y, b.z], 0.16 + i * 0.03); });
  }

  // ------------------------------------------------------------------------------- every moment at once

  // Which snowballs come back, sorted like pearls on a string. Where fewer were thrown than make a ring, plain ones fill it up.
  string() {
    const { g } = this, l = this.thrown.slice(), X = g.balls.extra; while (l.length < 14) l.push({ kind: K.snow, r: 0.2 + Math.random() * 0.5 });
    l.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.r - b.r); const n = l.length, w = g.windows.list, H = g.world.H;
    this.balls = l.map((q, i) => {
      const from = w.length ? w[Math.floor(((i + 0.5) / n) * w.length)].p : [this.x + Math.sin(this.a + i) * 15, this.y + 5, this.z + Math.cos(this.a + i) * 15], r = clamp(0.62 + 0.42 * Math.sqrt(q.r), 0.8, 1.3), o = { x: from[0], y: from[1], z: from[2], r: 0.01, q: [0, 0, 0, 1], kind: q.kind, seed: Math.random(), hot: 0.5, raw: 0 };
      X.push(o); return { o, r, from: [...from], i, wait: (i * 7 % n) / n * 0.22, u: 0, seat: (i / n) * TAU, spin: 1.5 + Math.random() * 2, ax: Math.random() * TAU };
    });
  }
  // Slot number a of the ring round him: tilted a little, turning slowly.
  slot(a, R, out) { const c = Math.sin(a), s = Math.cos(a), T = 0.30; out[0] = this.x + c * R; out[2] = this.z + s * R; out[1] = this.y + 11.6 - (c * Math.sin(this.a) + s * Math.cos(this.a)) * R * T; return out; }

  moments(t, dt) {
    const { g } = this, B = BEATS, b = this.him, u = t - B.moments, H = g.world.H;
    this.at(B.moments - 0.02, 'moments', () => { this.say('moments'); this.string(); });
    g.windows.open(over(B.moments - 0.1, B.moments + 0.45, t)); this.at(B.strike - 0.05, 'let', () => g.windows.let());
    // His own last seconds, each on the middle line of one sheet.
    if (b) for (let i = 0; i < this.images; i++) {
      const c = this.a + ((i % 2 ? -1 : 1) * (Math.floor(i / 2) + 0.5) * TAU) / 6, R = 17.5 + (i % 3) * 1.1, x = this.x + Math.sin(c) * R, z = this.z + Math.cos(c) * R, k = over(i * 0.085, i * 0.085 + 0.42, u), end = over(B.strike + 0.02, B.strike + 0.2, t);
      this.past.show(i, x, floorAt(H, x, z) - 0.05, z, c + Math.PI, 1 - (1 - k) ** 2, 1 - end, Math.exp(-u * 3 + i * 0.25) * 0.4 + smooth(B.strike - 0.05, B.strike + 0.06, t) * 1.4);
    }
    const mid = b ? b.at('Belly', 0, 2.2, 0.5) : [this.x, this.y + 1.2, this.z], hit = over(B.strike, B.strike + 0.12, t), p = this.p || (this.p = [0, 0, 0]), breath = smooth(B.strike - 0.35, B.strike, t);
    if (this.done.struck) return;
    for (const q of this.balls) {
      const { o, from } = q, k = over(q.wait, q.wait + 0.62, u), e = 1 - (1 - k) ** 2.6; q.a = q.seat + this.a + u * 0.42; this.slot(q.a, 8.4 + breath * 1.8, p);
      const up = 4 * k * (1 - k), sx = Math.cos(q.a), sz = -Math.sin(q.a); let x = lerp(from[0], p[0], e) + sx * up * 2.2, y = lerp(from[1], p[1], e) + up * 2.4, z = lerp(from[2], p[2], e) + sz * up * 2.2;
      if (hit > 0) { const h = hit * hit; x = lerp(x, mid[0], h * 0.86); y = lerp(y, mid[1], h * 0.86); z = lerp(z, mid[2], h * 0.86); }
      o.x = x; o.y = y; o.z = z; o.r = q.r * smooth(0, 0.35, k); q.u += dt * q.spin * (1 + breath * 5); const s = Math.sin(q.u / 2); o.q = [Math.sin(q.ax) * s, 0.8 * s, Math.cos(q.ax) * s, Math.cos(q.u / 2)]; const l = Math.hypot(...o.q); for (let j = 0; j < 4; j++) o.q[j] /= l; o.hot = 0.5 + breath * 0.7;
    }
    if (hit >= 1) { this.done.struck = true; this.strike(mid); }
  }
  // All of them in the same instant. One white moment, no cloud: hardly anybody sees more than that each of them has struck him.
  strike(mid) {
    const { g } = this, b = this.him, seen = new Set(); let n = 0;
    for (const { o } of this.balls) {
      const p = [o.x, o.y, o.z], d = [o.x - mid[0], 0.3, o.z - mid[2]], l = Math.hypot(...d) || 1; d.forEach((v, i) => { d[i] = v / l; });
      if (n < 6 && !seen.has(o.kind)) { seen.add(o.kind); n++; g.shells.burst(p, { r: o.r, q: o.q, seed: o.seed, kind: o.kind, k: 8, d, floor: this.y, life: 1.15, hot: 1, heat: 1.2 }); g.impacts.star(p, o.kind === K.fire || o.kind === K.comet || o.kind === K.ember ? [1, 0.45, 0.13] : [0.55, 0.85, 1], 1.7, 0.25); } else for (let i = 0; i < 7; i++) g.parts.bit(g.parts.lump, 0, p[0], p[1], p[2], d[0] * 7 + (Math.random() - 0.5) * 9, 2 + Math.random() * 7, d[2] * 7 + (Math.random() - 0.5) * 9, 0.05 + Math.random() * 0.13, 0.7);
    }
    this.sweep(); g.flash(1.1); g.camera.add(0.85); g.camera.punch(-6); g.fx.wave(mid, 60, 1.7, 0.5); if (b) b.flash = 1;
  }
  sweep() { const X = this.g.balls.extra; for (const q of this.balls) { const i = X.indexOf(q.o); if (i >= 0) X.splice(i, 1); } this.balls = []; }

  // ------------------------------------------------------------------------------- small enough to hold

  // The open hand, and the place over it.
  palm(dt) {
    const { g } = this, m = g.mage, b = m.b('HandL'), pl = g.pl, p = this.p2 || (this.p2 = [0, 0, 0]); if (b) this.v.setFromMatrixPosition(b.matrixWorld); else this.v.set(pl.x, pl.y + 1.3, pl.z);
    const s = Math.sin(m.yaw), c = Math.cos(m.yaw); p[0] = lerp(this.v.x, pl.x + s * 1.08 + c * 0.2, 0.85); p[1] = clamp(this.v.y + 0.36, pl.y + 1.12, pl.y + 1.3); p[2] = lerp(this.v.z, pl.z + c * 1.08 - s * 0.2, 0.85); // well before him, so that his face is free
    const h = this.hand; if (!h) return (this.hand = [...p]); for (let i = 0; i < 3; i++) h[i] = Math.abs(p[i] - h[i]) > 4 ? p[i] : damp(h[i], p[i], 11, dt); return h;
  }
  away(t, dt) {
    const { g } = this, B = BEATS, h = this.palm(dt), k = over(B.away, 8.72, t), pl = g.pl;
    this.at(B.away + 0.05, 'hold', () => { g.mage.act('Hand', { from: 0, len: B.drop - B.away + 0.2 }); });
    g.fold.away(k, h); if (t < B.past + 0.5) g.white = Math.max(t < B.past ? g.white : 0, 1.5 * smooth(B.past - 0.09, B.past - 0.01, t) * (1 - smooth(B.past + 0.04, B.past + 0.24, t))); // one soft white moment; behind it the eye is already somewhere else
    this.at(B.past, 'dark', () => { g.physics.send({ t: 'foldDark' }); g.shells.clear(); g.parts.clear(); g.blast.clear(); g.fx.clear(); }); // whatever was still in the air is outside of the world now
    if (t > B.past) {
      this.at(0, 'ball', () => { this.o = { x: h[0], y: h[1], z: h[2], r: 0.01, q: [0, 0, 0, 1], kind: K.fold, seed: 0.37, hot: 1, raw: 0, wide: 0.6, lit: 1 }; g.balls.extra.push(this.o); }); const o = this.o, u = t - B.past;
      o.r = 0.34 * (1 + 1.6 * Math.exp(-u * 8)); const c = g.engine.cam.position; o.q = facing([c.x - o.x, c.y - o.y + 0.2, c.z - o.z], 0.26 - (1 - smooth(-0.1, B.drop - B.past + 0.25, u)) * TAU); o.wide = lerp(0.6, 1.35, smooth(0, 0.3, u)); o.hot = 0.85 + 0.9 * Math.exp(-u * 4); this.glow = 1.2 + 3 * Math.exp(-u * 5);
      const w = over(B.drop, B.open + 0.02, t), f = this.foot || (this.foot = [0, 0, 0]); f[0] = pl.x + Math.sin(g.mage.yaw) * 0.75; f[2] = pl.z + Math.cos(g.mage.yaw) * 0.75; f[1] = Math.max(floorAt(g.world.H, f[0], f[2]), pl.y - 0.4);
      o.x = lerp(h[0], f[0], w); o.z = lerp(h[2], f[2], w); o.y = lerp(h[1] + Math.sin(u * 2.4) * 0.02, f[1] + 0.2, w * w);
      this.at(B.note, 'note', () => this.say('note'));
    }
    this.at(B.open, 'open', () => this.say('open'));
  }
  drop() { const X = this.g.balls.extra, i = X.indexOf(this.o); if (i >= 0) X.splice(i, 1); this.o = null; this.glow = 0; }

  // ---------------------------------------------------------------------------------------- it opens

  open(t) {
    const { g } = this, B = BEATS; this.at(0, 'out', () => { const o = this.o || g.pl, q = g.parts; for (let i = 0; i < 34; i++) { const a = Math.random() * TAU, v = 1.5 + Math.random() * 3.5; q.bit(q.lump, 0, o.x, o.y, o.z, Math.sin(a) * v, 1 + Math.random() * 3, Math.cos(a) * v, 0.015 + Math.random() * 0.045, 0.8); q.dot(S.crystal, o.x, o.y, o.z, Math.sin(a) * v, 0.6 + Math.random() * 2, Math.cos(a) * v, 0.9, 0.05, 0.01, [2.4, 3, 3.8], { drag: 1.6, pull: 1.5 }); } this.drop(); g.camera.punch(5); });
    const k = over(B.open, B.open + 1.56, t); if (k < 1) g.fold.back(k); else this.at(0, 'whole', () => g.fold.back(1)); g.fold.star(over(B.open + 0.5, B.flat + 0.1, t)); g.winters.end(over(B.open + 0.05, B.flat - 0.1, t));
    this.at(B.flat, 'done', () => this.free());
  }
  // One of the six sheets lies flat again.
  landed(i) {
    const { g } = this, a = this.a + (((i % 6) + 0.5) * TAU) / 6, H = g.world.H, q = g.parts; this.lands++; g.camera.add(0.26); g.camera.punch(0.8);
    for (let j = 0; j < 46 * q.quality; j++) { const w = a + (Math.random() - 0.5) * 1.05, R = this.r * (0.75 + Math.random() * 0.4), x = this.x + Math.sin(w) * R, z = this.z + Math.cos(w) * R, v = 3 + Math.random() * 6; q.bit(q.lump, 0, x, heightAt(H, x, z) + 0.1, z, -Math.sin(w) * v, 1.5 + Math.random() * 4, -Math.cos(w) * v, 0.04 + Math.random() * 0.12, 1.5); }
  }
  // The valley lies flat again. Time goes on, and only now is it told to him what these five winters have cost.
  free() { const { g } = this, b = this.him; g.physics.send({ t: 'foldEnd', far: this.r + HEAPS }); if (b && g.boss.on) b.foldEnd(); }
  finish() {
    const { g } = this; this.on = this.flows = this.holds = false; this.years = 0; this.after = 4.5;
    g.fold.back(1); g.fold.star(1); g.winters.end(1); g.fold.onLand = null; g.sound.hush?.(0); g.windows.clear(); this.past.hide(); this.flake.hide(); this.drop(); this.sweep(); this.thrown = [];
    for (const f of g.foes.pool) f.sh = undefined; g.ui?.scene(false);
  }

  // --------------------------------------------------------------- him and the small ones, where the paper is

  // Puts a figure where the folded valley has taken the place it stands on.
  carry(root, x, y, z, yaw) {
    const F = this.g.fold, o = F.at([x, y, z]), u = F.at([x, y + 1, z]), f = F.at([x + Math.sin(yaw), y, z + Math.cos(yaw)]); if (!o || !u || !f || o[0] === x && o[1] === y && o[2] === z && u[1] === y + 1) return 1;
    const Y = this.a2.set(u[0] - o[0], u[1] - o[1], u[2] - o[2]), Z = this.a3.set(f[0] - o[0], f[1] - o[1], f[2] - o[2]), s = Y.length(); if (!(s > 1e-5) || !Number.isFinite(s)) return 0; Y.multiplyScalar(1 / s); const X = this.a1.crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y);
    root.position.set(o[0], o[1], o[2]); root.quaternion.setFromRotationMatrix(this.m.makeBasis(X, Y, Z)); root.scale.setScalar(s); return s;
  }
  pose() {
    const { g, t } = this, B = BEATS, b = g.boss, gone = t > B.away + 0.5 && t < B.open + 0.1, moved = t > B.away; this.hid = this.hid || new Map();
    if ((b.on || b.still) && moved && !this.done.whole) { const s = gone ? 0 : this.carry(b.root, b.x, b.y + b.hop, b.z, b.yaw); b.a.show(s > 0.002); if (s > 0.002) b.a.settle(); }
    if (this.done.done) return; const age = smooth(0.1, 0.9, this.years || 0);
    for (const [id, f] of g.foes.by) {
      if (f.x === undefined || f.last === 4) continue; const R = Math.hypot(f.x - this.x, f.z - this.z), mine = R < this.r + HEAPS; if (t > B.rise && R > this.r || moved) { const s = gone ? 0 : this.carry(f.a.root, f.x, f.y, f.z, f.yaw); if (s <= 0.002) { f.a.root.visible = false; for (const c of f.a.shadows) c.visible = false; f.sh = false; } else f.a.settle(); }
      if (!mine) continue; const Lk = f.a.u.uLook.value; Lk.x = Math.max(Lk.x, smooth(0, 0.35, age)); if (t > B.open) { f.a.root.visible = false; }
      let h = this.heaps.find((q) => q.id === id); if (!h && age > 0.05) { const o = { x: f.x, y: f.y, z: f.z, r: 0.01, q: [0, Math.random(), 0, 1], kind: K.snow, seed: Math.random(), raw: 0.55 }; const l = Math.hypot(...o.q); o.q = o.q.map((v) => v / l); h = { id, o, p: [f.x, f.y, f.z], t: 0 }; this.heaps.push(h); g.balls.extra.push(o); }
      if (h) h.k = age;
    }
    for (const h of this.heaps) if (h.id !== undefined) { const o = h.o, r = 0.74 * (h.k || 0), y = h.p[1] + r * 0.42 - 0.2; o.r = Math.max(0.01, r); [o.x, o.y, o.z] = [h.p[0], y, h.p[2]]; const R = Math.hypot(h.p[0] - this.x, h.p[2] - this.z); if (R > this.r || moved) { if (gone) o.r = 0.001; else { const a = g.fold.at([h.p[0], y, h.p[2]]), u = g.fold.at([h.p[0], y + 1, h.p[2]]); [o.x, o.y, o.z] = a; o.r *= clamp(Math.hypot(u[0] - a[0], u[1] - a[1], u[2] - a[2]), 0, 1); } } }
  }
  // A small one that was in it is no more.
  heap(e) { const h = this.heaps.find((q) => q.id === e.i); if (h) { h.id = undefined; h.t = 0; } const p = this.g.parts; for (let i = 0; i < 8; i++) p.dot(S.crystal, e.p[0], e.p[1] + 0.5, e.p[2], (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.8, 0.05, 0.01, [1.6, 2, 2.6], { drag: 1.5, pull: 2 }); }

  // What is left of it afterwards: heaps that sink into the snow, and the years on him, which he shakes off again.
  old(dt) {
    if (this.on) return; const { g } = this, X = g.balls.extra;
    for (const h of this.heaps) { h.t += dt; const o = h.o, k = 1 - smooth(9, 14, h.t); if (h.r === undefined) { h.r = o.r; h.y = o.y; } o.r = Math.max(0.011, h.r * (0.4 + 0.6 * k)); o.y = h.y - (1 - k) * h.r * 0.9; if (h.t > 14) { const i = X.indexOf(o); if (i >= 0) X.splice(i, 1); h.dead = true; } }
    if (this.heaps.some((h) => h.dead)) this.heaps = this.heaps.filter((h) => !h.dead);
    if (this.after > 0) { this.after -= dt; const b = g.boss; if (b.on && Math.random() < dt * 12) { const p = b.at('Belly', (Math.random() - 0.5) * 5, 1 + Math.random() * 4, (Math.random() - 0.5) * 5); g.react.steam({ p, r: 1.2 }); } } else if (g.winters.age > 0 && !(g.boss.hp <= 0)) g.winters.age = Math.max(0, g.winters.age - dt * 0.16);
  }

  // ------------------------------------------------------------------------------------------- the eye

  // Looks up and opens wide while the hall closes overhead, comes back to him for his moments, and closes in on the ball in the dark.
  eye(t) {
    const { g } = this, B = BEATS, C = g.camera, pl = g.pl, d = Math.hypot(this.x - pl.x, this.z - pl.z), to = Math.atan2(pl.x - this.x, pl.z - this.z) + Math.asin(clamp(2.3 / (d + 0.1), 0, 0.5)); if (g.fly || C.free) return;
    if (t > B.rise - 0.1 && t < B.moments - 0.25) C.guide = { k: 1, pitch: 0.30, yaw: d > 5 && t > B.rise + 0.3 ? to : undefined, back: 3.2, up: 1.5, side: 1.3, fov: 80, q: 2.4 };
    else if (t >= B.moments - 0.25 && t < B.away + 0.15) C.guide = { k: 1, pitch: clamp(Math.atan2(7.2, d) - 0.05, 0, 0.45), yaw: d > 5 ? to : undefined, back: 1.8, up: 1.2, side: 1.5, fov: 76, q: 4.5 };
    if (t > B.away - 0.4 && t < B.past) C.low = (this.hand ? this.hand[1] : pl.y + 1.2) + 1.3 - 3 * (1 - smooth(B.away - 0.4, B.away + 0.15, t)); // the ground comes up to the height of the hand
    if (t < B.past) return;
    // In the dark: slowly round to where one sees the face, the open hand and what floats over it. Then up like a crane, until the
    // whole flake lies in the picture, him in the middle of it. Then back into the player's own hands.
    const u = over(B.past, B.open, t), m = g.mage.yaw, w = m + lerp(2.15, 1.02, u * (2 - u) * 0.35 + smooth(0, 1, u) * 0.65), q = this.hand || [pl.x, pl.y + 1.6, pl.z], P = [pl.x + Math.sin(w) * 3.9, pl.y + 1.55, pl.z + Math.cos(w) * 3.9], Q = [lerp(pl.x, q[0], 0.5), pl.y + 1.32, lerp(pl.z, q[2], 0.5)];
    P[1] = Math.max(P[1], heightAt(g.world.H, P[0], P[2]) + 0.6); let fov = 44;
    const c = smooth(B.open + 0.02, B.open + 1.35, t); if (c > 0) {
      const R = Math.max(d, 24) + 22, hi = 33 + (t - B.open) * 0.7, X = [this.x + Math.sin(this.a) * R, 0, this.z + Math.cos(this.a) * R]; X[1] = Math.max(Math.max(this.y, pl.y) + hi, heightAt(g.world.H, X[0], X[2]) + 9); const s = 1 - (1 - c) ** 1.6;
      P[0] = lerp(P[0], X[0], s); P[1] = lerp(P[1], X[1], c); P[2] = lerp(P[2], X[2], s); const l = smooth(0.12, 1, c); Q[0] = lerp(Q[0], lerp(this.x, X[0], 0.1), l); Q[1] = lerp(Q[1], this.y + 1.5, l); Q[2] = lerp(Q[2], lerp(this.z, X[2], 0.1), l); fov = lerp(44, 62, l);
    }
    const e = smooth(0, 0.55, over(B.down, B.end, t)) * 0.75; Q[0] = lerp(Q[0], pl.x, e); Q[1] = lerp(Q[1], pl.y + 1.2, e); Q[2] = lerp(Q[2], pl.z, e); // on the way home it keeps the mage in sight
    C.film = { p: P, look: Q, fov, k: 1 - over(B.down, B.end, t) };
  }

  clear() {
    const { g } = this, was = this.on; this.on = this.flows = this.holds = false; this.t = this.after = 0; this.done = {}; this.thrown = []; this.sweep(); this.drop(); this.dim = 0; this.lamp = null; const X = g.balls.extra; for (const h of this.heaps) { const i = X.indexOf(h.o); if (i >= 0) X.splice(i, 1); } this.heaps = []; this.years = 0;
    this.flake.hide(); this.past.hide(); g.fold.onLand = null; g.sound.hush?.(0); if (was) g.sound.unfold?.(); if (g.boss) g.boss.knee = 0; g.camera.guide = null; if (was) { g.camera.led.fill(0); g.camera.lead.fill(0); g.camera.turned = 0; g.ui?.scene(false); for (const f of g.foes.pool) f.sh = undefined; }
  }
}
