// The Worldfold Snowball has landed. From here on this file has the baton: one flake, six creases, the fold, five winters, every
// moment at once, a world small enough to hold, and the valley again, cut like a paper snowflake.
//
// It hands plain time, 0…1, to whoever draws a part of it (fold.js, winters.js, windows.js), and does the rest itself: him, his
// images (render/moments.js), the snowballs that come back, the small ones, the ball over the hand, and where the eye is led.
// flows: whether what falls and flies in the picture goes on although the simulation stands still (game.js, state).
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { Flake } from '../render/flake.js';
import { FOLD_COL, FOLD_N } from '../render/glsl.js';
import { Moments, Tracks } from '../render/moments.js';
import { U } from '../render/glsl.js';
import { S } from '../render/particles.js';
import { floorAt, heightAt } from '../world/height.js';
import { K } from './kinds.js';
import { facing } from './windows.js';

export const BEATS = { flake: 0, land: 1.0, crease: 1.2, rise: 1.9, days: 4.0, moments: 6.6, first: 7.55, turn: 9.25, strike: 10.35, away: 11.0, past: 11.36, note: 11.95, drop: 12.62, open: 12.85, flat: 14.41, down: 15.35, end: 16.15 }; // first: they strike him one by one; turn: time runs back; strike: all of them at once
const DAYS = [0, 0.72, 1.32, 1.8, 2.18, 2.6]; // when each of the five winters begins
const FAR = 45, HEAPS = 45, IMAGES = 6, SMALL = 9, RING = 14, KEPT = 24, BALL = 0.38; // BALL: the world in his hand, metres
const ORDER = [K.snow, K.ice, K.glacier, K.zero, K.moon, K.hole, K.frostfire, K.shock, K.fire, K.comet, K.ember]; // the string of pearls, from white to red
// The line each kind draws when it strikes: its own colour, deep enough to be seen against all that white.
const COLD = [0.18, 0.52, 1.1], HOT = [1.35, 0.36, 0.05], TRACK = { [K.snow]: [0.34, 0.60, 1.05], [K.ice]: COLD, [K.glacier]: COLD, [K.zero]: [0.22, 0.75, 1.15], [K.moon]: [0.50, 0.58, 0.80], [K.hole]: [0.07, 0.07, 0.24], [K.frostfire]: [0.06, 0.26, 1.2], [K.shock]: [1.25, 0.42, 0.22], [K.fire]: HOT, [K.comet]: [1.4, 0.52, 0.10], [K.ember]: HOT };
// The order in which they strike him the first time, from the lightest to the heaviest, and what is always among them, whatever was thrown.
const BLOWS = [K.snow, K.ember, K.ice, K.fire, K.shock, K.frostfire, K.glacier, K.comet, K.zero, K.hole, K.moon], ALWAYS = [K.ice, K.fire, K.shock, K.frostfire, K.glacier, K.comet, K.zero, K.hole, K.moon], BIG = { [K.moon]: 1.55, [K.hole]: 1.4, [K.comet]: 1.4, [K.zero]: 1.35 }, MORE = [K.snow, K.ember, K.frostfire, K.shock, K.fire];
const over = (a, b, t) => clamp01((t - a) / (b - a));

// The portrait in the dark: from where round him (rad, from his front to his left) · how near · how high the eye and what it looks at · how far before him the middle of the picture is.
const SHOT = { a0: 1.75, a1: 1.42, d0: 3.1, d1: 2.62, h: 1.5, y: 1.46, f: 0.42, fov: 38 };

export class Worldfold {
  constructor(g) {
    this.g = g; this.on = false; this.t = 0; this.flows = false; this.thrown = []; this.heaps = []; this.balls = []; this.after = 0; this.tip = 0.75; this.roll = 0.26; // how far its front leans up from the eye, how it is turned
    this.flake = new Flake(g.engine); this.past = new Moments(g.engine, g.boss.a, IMAGES + 1); this.small = new Moments(g.engine, g.foes.pool[0].a, SMALL, 0); this.tracks = new Tracks(g.engine); this.glass = []; this.lights = [];
    this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.q0 = new THREE.Quaternion(); this.q1 = new THREE.Quaternion(); this.m = new THREE.Matrix4(); this.a1 = new THREE.Vector3(); this.a2 = new THREE.Vector3(); this.a3 = new THREE.Vector3();
  }

  // Every snowball of this fight is remembered: they all come back.
  saw(q) { if (!q || q.kind === undefined || q.kind === K.fold || this.on) return; this.thrown.push({ kind: q.kind, r: q.r || 0.2 }); if (this.thrown.length > KEPT) this.thrown.shift(); }

  begin(e) {
    const g = this.g, H = g.world.H, pl = g.pl; if (this.on || !g.cur) return;
    if (pl.down || g.reversed || (g.boss.on && g.boss.hp <= 0) || !g.playing && !g.input.free) { g.parts.burst(e.p[0], e.p[1], e.p[2], 0.8, { n: 8, lumps: 16 }); if (g.spells.cd.worldfold > 0) g.spells.cd.worldfold = 0; return; } // nobody is there to fold it, or he is falling already
    const b = g.lock.stove || (g.boss.on && g.boss.act === 'Climb' && g.boss.spheres ? g.boss : null), him = b && Math.hypot(b.x - e.p[0], b.z - e.p[2]) < FAR ? b : null; let x = him ? him.x : e.p[0], z = him ? him.z : e.p[2];
    const R = Math.hypot(x, z); if (!him && R > 118) { x *= 118 / R; z *= 118 / R; } const D = Math.hypot(pl.x - x, pl.z - z); if (!him && D > 60) { x = pl.x + ((x - pl.x) * 60) / D; z = pl.z + ((z - pl.z) * 60) / D; } // the mage stands on the floor of it, however far he has thrown
    const dx = pl.x - x, dz = pl.z - z, d = Math.hypot(dx, dz); this.a = d > 0.5 ? Math.atan2(dx, dz) : g.camera.yaw; this.roof = this.under(pl); this.turn0 = null; this.r = clamp(d + 16, this.roof ? 44 : 30, 80);
    this.x = x; this.z = z; this.y = floorAt(H, x, z); this.him = him; this.on = true; this.t = 0; this.done = {}; this.late = 0; this.hand = null; this.o = null; this.lands = 0;
    const s = Math.min(him ? 7 : 0, Math.max(0, d - 4)), c = g.engine.cam.position, l = Math.hypot(c.x - x, c.z - z) || 1; this.f = [x + ((c.x - x) / l) * s, 0, z + ((c.z - z) / l) * s]; // where the eye sees it past the mage this.f[1] = floorAt(H, this.f[0], this.f[2]);
    g.physics.send({ t: 'hush', x, z, r: this.r, sec: 24 }); g.stopped = true; g.hold = g.slowT = 0; g.fx.fall.still = true; g.camera.trauma = Math.min(g.camera.trauma, 0.15);
    if (him) { him.hold(); this.images = him.past(IMAGES, (i) => this.past.keep(i)); }
    g.camera.free = null; g.fold.onLand = (i) => this.landed(i);
    g.fold.begin({ x, z, a: this.a, r: this.r }); g.winters.begin({ x, z, a: this.a }); this.hall = null; this.plan(); this.glass = []; this.mid = null;
    this.say('flake', BEATS.flake); g.ui?.scene(true);
  }

  // Under a roof he would miss it all: how high that reaches (0: there is none). Then the eye goes out through it and looks from there.
  under(p) {
    const s = this.g.sight, y = p.y + 1.9; if (s.cast(p.x, y, p.z, 0, 1, 0, 16, 0.1, true).i < 0) return 0; let top = y + 1;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const h = s.cast(p.x + i * 2.2, y + 26, p.z + j * 2.2, 0, -1, 0, 26, 0, true); if (h.i >= 0) top = Math.max(top, y + 26 - h.t); }
    return Math.min(top, p.y + 13);
  }

  // Once, when time t has come.
  at(t, name, f) { if (this.t >= t && !this.done[name]) { this.done[name] = true; f(); return true; } return false; }
  say(name, at) { this.g.sound.play('fold_' + name, { v: 1, clear: true, spread: 0, at }); } // at: the second of the spell it belongs to; then it halts where the picture halts (sound.js, follow)

  update(dt, L) {
    const { g } = this; this.old(dt); if (!this.on) return; if (dt <= 0) { this.pose(); return; }
    this.t += dt; const { t } = this, B = BEATS, F = g.fold, W = g.winters;
    this.flows = t > B.rise && t < B.end; this.holds = t > B.away + 0.1 && t < B.down + 0.3; // where the world is a ball, nobody walks
    g.fx.fall.still = !this.flows;
    g.sound.hush?.(t < B.open ? smooth(0, 0.35, t) : 1 - smooth(B.open + 0.4, B.flat + 0.6, t));
    this.first(t);
    this.at(B.crease, 'crease', () => this.say('crease', B.crease)); if (t > B.crease && t < B.away) F.creases(over(B.crease, B.rise + 0.05, t));
    this.at(B.rise, 'rise', () => { this.say('rise', B.rise); g.camera.add(0.22); }); if (t > B.rise && t < B.away) F.shut(over(B.rise, B.days + 0.1, t));
    this.at(B.days, 'days', () => this.say('days', B.days)); if (t > B.days - 0.15 && t < B.moments + 0.3) W.run(over(B.days, B.moments, t));
    const ago = smooth(B.turn, B.turn + 0.62, t) * (1 - smooth(B.strike - 0.34, B.strike - 0.02, t)); // when time turns the five winters run off him again, and at the blow they are all back
    if (t > B.days) this.winters(ago > 0 ? (B.moments - B.days) * (1 - 0.92 * ago) : t - B.days);
    if (t > B.moments - 0.12 && t < B.away + 0.8) { if (ago > 0) W.run(1 - 0.92 * ago); else W.still(t < B.turn ? over(B.moments - 0.12, B.moments + 0.25, t) : over(B.strike - 0.02, B.strike + 0.06, t)); }
    this.at(B.days + 0.1, 'wings', () => this.wings()); if (t > B.days + 1.2 && t < B.strike + 0.1) g.windows.open(over(B.days + 1.2, B.moments - 0.12, t));
    this.lights.length = 0; if (t > B.moments - 0.1 && t < B.past + 0.3) this.moments(t, dt); for (const l of this.lights) L.push(l);
    this.at(B.away, 'away', () => this.say('away', B.away)); if (t > B.away && t < B.open + 0.02) this.away(t, dt); this.at(B.turn, 'turn', () => { g.sound.play('rewind', { v: 1, clear: true }); g.camera.punch(5); g.fx.wave(this.him ? this.him.at('Belly', 0, 2.2, 0.5) : [this.x, this.y + 2, this.z], 70, 1.6, 0.8); });
    if (t > B.past - 0.02) W.dark(t < B.open ? over(B.past - 0.015, B.past + 0.1, t) : 1 - over(B.open, B.open + 0.5, t));
    if (t > B.open + 0.02) this.open(t, dt);
    this.pose(); this.eye(t); if (this.holds && t < B.open + 0.4) for (const o of g.balls.extra) if (o !== this.o && o === g.powers.third?.b) o.r = 0.001;
    if (this.lamp) L.push(this.lamp); if (t > B.past) this.shine(t, L);
    g.sound.follow?.(t); if (t >= B.end) this.finish();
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
    const gone = smooth(B.crease + 0.15, B.rise + 0.2, t); this.flake.show(p, r * (1 + gone * 0.5), this.q0, smooth(0.4, 0.58, t) * (1 - gone), 0.95 + smooth(B.land - 0.05, B.land + 0.12, t) * 0.9 * (1 - gone), clamp(D / 9, 1, 2.1));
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

  // Which snowballs come back: one of every kind that was thrown, then the latest of them, sorted from white to red like pearls. Where
  // fewer were thrown than make a ring, plain ones fill it up. Each has its own window, and the place on the ring that lies nearest to it.
  string() {
    const { g } = this, X = g.balls.extra, all = this.thrown.slice().reverse(), l = []; for (const q of all) if (!l.some((o) => o.kind === q.kind) && l.length < RING) l.push(q); for (const kind of ALWAYS) if (!l.some((o) => o.kind === kind)) { if (l.length >= RING) l.splice(l.findIndex((o) => !ALWAYS.includes(o.kind)), 1); l.push({ kind, r: 1 }); } for (const q of all) if (l.length < RING && !l.includes(q) && q.kind !== K.snow) l.push(q); for (let i = 0; l.length < RING; i++) l.push({ kind: MORE[i % MORE.length], r: 0.5 + Math.random() * 0.5 });
    l.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.r - b.r); const w = g.windows.list, half = RING / 2, V = this.V;
    this.balls = l.map((q, i) => { // 0 at the lower left, round over the top, the last at the lower right
      const left = i < half, j = left ? i : RING - 1 - i, o0 = w.find((o) => o.seat === (left ? 1 : -1) * (j + 1)), from = o0 ? o0.p : [V.m[0], V.m[1] + 3, V.m[2]], r = clamp(1.22 + 0.34 * Math.sqrt(q.r), 1.3, 1.66) * V.s * (BIG[q.kind] || 1.15), o = { x: from[0], y: from[1], z: from[2], r: 0.01, q: [0, 0, 0, 1], kind: q.kind, seed: Math.random(), hot: 0.6, raw: 0 };
      X.push(o); return { o, r, from: [...from], i, wait: (half - 1 - j) * 0.04, u: 0, seat: 0.46 + (i / (RING - 1)) * (TAU - 0.92), spin: 1.2 + Math.random(), ax: Math.random() * TAU, tail: [...from], c: TRACK[q.kind] || TRACK[0], p: [...from] };
    });
    // One by one, faster and faster; and when time runs back they leave him the other way round.
    [...this.balls].sort((a, b) => BLOWS.indexOf(a.o.kind) - BLOWS.indexOf(b.o.kind)).forEach((q, i) => { const n = RING - 1; q.go = BEATS.first + 1.3 * (i / n) ** 0.72; q.home = BEATS.turn + 0.03 * (n - i); });
  }
  // A place on the ring round him, open below by a little, so that he stands free in it. It stands upright before the eye, leaning back, its lower edge beside his feet and its upper one behind and over him.
  slot(a, R, out) { const V = this.hall || this.V, c = -Math.sin(a) * R, s = -Math.cos(a) * R, L = 0.44; out[0] = V.m[0] + V.r[0] * c + V.f[0] * s * L; out[2] = V.m[2] + V.r[1] * c + V.f[1] * s * L; out[1] = V.m[1] + s * 0.898; return out; }

  // Where the star will stand once the hall is shut, and from where the mage, he under the star and all that comes round him are one
  // picture. V: e the eye, f ahead, r to the right, D how far he is from it, p and fov how it looks, T half its height, m, R the ring, s how large
  plan() {
    const { g } = this, F = g.fold, o = F.o, t = F.tab, W = (FOLD_N + 1) * 4, pl = g.pl, d = Math.max(Math.hypot(pl.x - o.x, pl.z - o.z), 0.1), lean = clamp(F.top - (o.r - 16) - 8, 40, 76), S = Math.sin(o.a), C = Math.cos(o.a), b = clamp(34 - d, 7.4, 12); let top = 0.3;
    for (const q of F.bend) q.fill(1); F.build(0); for (let q = 0; q < FOLD_COL; q++) { const a = o.a + ((q >> 2) + 0.5) * (TAU / 6), u = t[q * W + FOLD_N * 4], h = t[q * W + FOLD_N * 4 + 1], v = ((q & 3) / 2 - 1) * u * 0.57735, x = -S * lean + Math.sin(a) * u + Math.cos(a) * v, z = -C * lean + Math.cos(a) * u - Math.sin(a) * v; top = Math.max(top, Math.atan2(h - 1.8, Math.max(d + b - x * S - z * C, 1))); } for (const q of F.bend) q.fill(0); F.build(0);
    let lo = 0.1, hi = 0.8; for (let i = 0; i < 20; i++) { const p = (lo + hi) / 2; if (Math.tan(top - p) > 1.62 * Math.tan(p + 0.03)) lo = p; else hi = p; }
    let T = Math.tan(lo + 0.03) / 0.51, p = lo; if (T > 0.93) { T = 0.93; p = top - Math.atan(0.83 * T); } const asp = clamp(g.engine.cam.aspect || 1.78, 1.2, 2.4), h = b * clamp(Math.tan(Math.atan(0.91 * T) - p), 0.12, 0.3), side = clamp(0.43 * b * T * asp, 0.8, Math.max(1.2, d * 0.46));
    this.V = { p, T, fov: (Math.atan(T) * 360) / Math.PI, b, h, side, d };
    // Under a roof, or with a house in the way, the eye goes up and over it, as far as it has to.
    const V = this.V; this.out = !!this.roof; this.stand(); if (!this.out && this.seen() && this.reach()) return V;
    this.out = true; V.side = 0; for (let y = this.roof ? this.roof + 2.6 - Math.max(this.y, pl.y) : h; y < 17; y += 1.8) { V.h = Math.max(h, y); V.p = p - 0.14 * clamp01((V.h - h) / 4); V.b = clamp(V.h / Math.tan(Math.max(Math.atan(T) - V.p - 0.07, 0.2)), b, Math.max(b, this.r - d - 10)); this.stand(); if (this.seen()) break; }
    return V;
  }
  // The same picture from where the mage is now.
  stand() {
    const V = this.V, pl = this.g.pl, dx = pl.x - this.x, dz = pl.z - this.z, d = Math.hypot(dx, dz); V.yaw = (d > 1.5 ? Math.atan2(dx, dz) : this.a) + Math.asin(clamp(V.side / Math.max(d, 0.1), 0, 0.5)); const s = Math.sin(V.yaw), c = Math.cos(V.yaw);
    V.f = [-s, -c]; V.r = [c, -s]; V.e = [pl.x + c * V.side + s * V.b, Math.max(this.y, pl.y) + V.h, pl.z - s * V.side + c * V.b]; V.D = Math.max((this.x - V.e[0]) * V.f[0] + (this.z - V.e[2]) * V.f[1], 9);
    V.R = clamp(0.60 * V.D * V.T, 9, 24); V.s = clamp(V.R / 11.5, 0.8, 1.9); V.m = [this.x, this.y + V.R * 0.898 + 1.5 * V.s + 0.35, this.z];
  }
  // Whether one sees him from there, and whether the eye gets there without going through a wall.
  seen() { const { e, r } = this.V, y = this.y + (this.him ? 2.6 : 1.2), n = this.him ? 3 : 1.5; let k = 0; for (const o of [-n, 0, n]) { const x = this.x + r[0] * o - e[0], z = this.z + r[1] * o - e[2], v = y - e[1], l = Math.hypot(x, v, z); if (this.g.sight.cast(e[0], e[1], e[2], x / l, v / l, z / l, l, 0, true).t > l - 3) k++; } return k > 1; }
  reach() { const e = this.V.e, pl = this.g.pl, x = e[0] - pl.x, y = e[1] - pl.y - 1.6, z = e[2] - pl.z, l = Math.hypot(x, y, z); return this.g.sight.cast(pl.x, pl.y + 1.6, pl.z, x / l, y / l, z / l, l + 0.4, 0.16, true).i < 0; }
  // A place in this picture: x and y in half pictures from the middle of the horizon, z metres ahead.
  spot(x, y, z) { const V = this.hall || this.V, X = x * V.T * clamp(this.g.engine.cam.aspect || 1.78, 1.2, 2.4) * z; return [V.e[0] + V.f[0] * z + V.r[0] * X, V.e[1] + y * V.T * z, V.e[2] + V.f[1] * z + V.r[1] * X]; }

  // The still snowballs leave the line on which they were thrown and sail out into two wings, so that the way to him is free. Where the
  // throw was short, more of them split off.
  wings() {
    const { g } = this, W = g.windows, n = W.list.length; this.stand(); const V = this.V, half = RING / 2;
    for (let i = n; i < RING; i++) { const q = n ? W.list[i % n].p : [this.x, this.y + 7, this.z]; W.add([q[0], q[1], q[2]], 0.4, undefined, true); }
    W.list.forEach((o, i) => { const left = i % 2 === 0, j = i >> 1, a = lerp(0.03, 1.04, j / (half - 1)), z = V.D * 0.80, p = this.spot((left ? -1 : 1) * 0.89 * Math.cos(a), 0.22 + 1.02 * Math.sin(a), z); o.day = left ? 0.03 + (0.44 * j) / (half - 1) : 0.97 - (0.40 * j) / (half - 1); p[1] = Math.max(p[1], floorAt(g.world.H, p[0], p[2]) + 2.4); o.seat = (left ? 1 : -1) * (j + 1); W.glide(o, p, clamp(0.074 * z * V.T, 1.45, 2.5) * (1 - 0.02 * j), 0.05 * i, 1.5, 1.2); });
  }

  moments(t, dt) {
    if (!this.hall) { this.stand(); this.hall = { ...this.V }; } // from now on everything keeps its place, wherever the mage goes
    const { g } = this, B = BEATS, b = this.him, u = t - B.moments, H = g.world.H, V = this.hall, X = this.tracks;
    this.at(B.moments - 0.09, 'moments', () => { this.string(); if (!b) this.freeze(); }); this.at(B.moments - 0.02, 'said', () => this.say('moments', B.moments - 0.02)); if (t >= B.past) { this.at(0, 'over', () => { this.sweep(); this.past.hide(); this.small.hide(); this.glass = []; X.begin(); X.end(); g.windows.clear(); }); return; }
    const mid = this.mid || (b ? b.at('Belly', 0, 2.2, 0.5) : [this.x, this.y + 1.3, this.z]), gone = Math.max(0, t - B.strike - 0.12), burst = this.done.struck ? gone + 1e-3 : 0, breath = smooth(B.strike - 0.22, B.strike, t), lit = 0.15 + 0.9 * breath;
    // His own last seconds, in a half circle behind him, one after the other, each looking at the one who struck him.
    if (b) for (let i = 0; i < this.images; i++) {
      const j = i >> 1, L = i % 2 ? 1 : -1, p = this.spot(L * [0.235, 0.46, 0.70][j], 0, Math.max(V.D, 31) + [10, 3, -5][j]), k = over(i * 0.09, i * 0.09 + 0.42, u), y = floorAt(H, p[0], p[2]) - 0.05, dx = p[0] - this.x, dz = p[2] - this.z, l = Math.hypot(dx, dz) || 1;
      this.past.show(i, p[0], y, p[2], Math.atan2(V.e[0] - p[0], V.e[2] - p[2]) - L * [0.10, 0.28, 0.42][j], 1 - (1 - k) ** 2, 1, Math.exp(-u * 3 + i * 0.25) * 0.3 + breath * 0.5 * (burst ? Math.exp(-gone * 4) : 1), burst || this.broke(i, t), burst || this.broke(i, t) ? [(dx / l) * 1.6, 0.5, (dz / l) * 1.6] : null, 0, [1.12, 1.2, 1.22][j] * clamp(V.D / 36, 1, 1.4));
      this.lights.push([p[0] - V.f[0] * 3, y + 1.5, p[2] - V.f[1] * 3, 10, 0.75 * k * lit, 1.25 * k * lit, 2 * k * lit]);
    }
    if (b && burst) this.past.show(IMAGES, b.x, b.y + b.hop, b.z, b.yaw, 1, 1, 0.5 * Math.exp(-gone * 4), burst, null, 0.16);
    this.glass.forEach((q, i) => this.small.show(i, q.x, q.y, q.z, q.yaw, 1 - (1 - over(i * 0.05, i * 0.05 + 0.35, u)) ** 2, 1, breath * 0.6, burst, burst ? q.push : null, 0, 3.3)); // the ice has grown on them for five winters: larger than they were
    if (this.done.struck) this.lights.push([mid[0], mid[1] + 1, mid[2], 46, 10 * Math.exp(-gone * 7), 13 * Math.exp(-gone * 7), 18 * Math.exp(-gone * 7)]);
    // Out of its window, on a bow to its place; there it hangs. Then all of them in the same instant.
    const hit = over(B.strike, B.strike + 0.12, t), still = smooth(0.35, 0.75, u) * (1 - smooth(B.strike - 0.3, B.strike, t)), p = this.p || (this.p = [0, 0, 0]); X.begin(); const turn = -0.34 * Math.exp(-(u + 0.1) * 2.5) - 0.045 * (1.15 - Math.min(u, 1.15)); // it turns into its place, and at the blow two of them stand left and right before his feet
    for (const q of this.balls) {
      const { o, from } = q, k = over(q.wait, q.wait + 0.42, u + 0.06); this.slot(q.seat + turn, V.R * (1 + breath * 0.07), p); const way = [lerp(from[0], p[0], 0.42) - V.f[0] * 5 * V.s, Math.max(from[1], p[1]) + 1.5, lerp(from[2], p[2], 0.42) - V.f[1] * 5 * V.s], bow = (e, j) => (1 - e) * (1 - e) * from[j] + 2 * e * (1 - e) * way[j] + e * e * p[j], e = 1 - (1 - k) ** 2.2, was = 1 - (1 - Math.max(0, k - 0.30)) ** 2.2;
      let x = bow(e, 0), y = bow(e, 1), z = bow(e, 2); const c = q.c;
      if (k > 0 && k < 1) { const m = (e + was) / 2, M = [0, 1, 2].map((j) => 2 * bow(m, j) - (bow(was, j) + [x, y, z][j]) / 2); X.add([bow(was, 0), bow(was, 1), bow(was, 2)], M, [x, y, z], q.r * 0.62 * smooth(0, 0.3, k), 0.8 * (1 - smooth(0.7, 1, k)), c); }
      if (t > q.go && t < B.strike) { // the first time: each for itself, into him and, when time turns, out of him again
        const s = [x, y, z], back = t > B.turn, w = (a) => (back ? 1 - smooth(q.home, q.home + 0.5, a) : over(q.go, q.go + 0.17, a) ** 2), at = (f) => s.map((v, j) => lerp(v, mid[j], f * 0.92)), h = w(t), l = w(t - (back ? 0.09 : 0.06)); [x, y, z] = at(h);
        if (Math.abs(h - l) > 0.004) X.add(at(l), at((h + l) / 2), [x, y, z], q.r * 0.85, 1, c);
        if (!back && h >= 1 && !q.hit) { q.hit = true; this.blow(q, mid); }
        if (q.hit && h > 0.97) q.in = true; else q.in = false;
      }
      if (hit > 0 || this.done.struck) {
        const s = [x, y, z], at = (w) => s.map((v, j) => lerp(v, mid[j], w * 0.90)), w = this.done.struck ? 1 : hit * hit, tail = clamp01((t - B.strike - 0.055) / 0.15) ** 1.4, a = at(tail), h = at(w), l = q.shown || a; q.shown = this.done.struck ? h : [...h]; [x, y, z] = h; X.add(a, a.map((v, j) => (v + l[j]) / 2), l, q.r * 0.85, 1 - smooth(0.55, 1, tail), c); // l: where the ball is drawn in this picture, one behind
      }
      if (this.done.struck) continue; o.x = x; o.y = y; o.z = z; o.r = t < B.strike && q.in ? 0.001 : q.r * smooth(0, 0.45, k); q.u += dt * q.spin * (t > B.turn && t < B.strike - 0.3 ? -3 : 1) * (1 - 0.8 * still + breath * 4); const s = Math.sin(q.u / 2); o.q = [Math.sin(q.ax) * s, 0.8 * s, Math.cos(q.ax) * s, Math.cos(q.u / 2)]; const l = Math.hypot(...o.q); for (let j = 0; j < 4; j++) o.q[j] /= l; o.hot = 0.6 + breath * 0.6;
    }
    for (const q of this.balls) if (q.lit) { const a = t - q.lit; if (a < 0.6) this.blaze(q.at, a * (this.done.struck ? 1 : 1.7), q.c.map((v) => v * 1.9 + 0.12), (this.done.struck ? 0.95 : 0.42 * (BIG[q.o.kind] || 0.85)), this.done.struck ? q.go * 9 : q.u); }
    if (this.done.struck) this.blaze(mid, gone); X.end(); if (hit >= 1 && !this.done.struck) { this.done.struck = true; this.mid = mid; this.strike(mid); }
    this.dim = this.done.struck ? 0.26 * (1 - smooth(0.02, 0.26, gone)) : 0.26 * smooth(B.strike - 0.5, B.strike - 0.05, t); // before the blow the hall holds its breath once more
  }
  // How long ago the image i of him broke, 0 as long as it is whole. When time turns the splinters find together again.
  broke(i, t) { const B = BEATS, a = B.first + 0.3 + i * 0.2; if (t < a || t >= B.strike) return 0; return t < B.turn ? t - a : (B.turn - a) * (1 - smooth(B.turn, B.turn + 0.65, t)); }
  // One of them strikes him, and each does it in its own way.
  blow(q, mid) {
    const { g } = this, H = g.impacts, { o, c } = q, kind = o.kind, cold = [K.ice, K.glacier, K.zero].includes(kind), hot = [K.fire, K.comet, K.ember, K.shock].includes(kind), n = this.balls.filter((x) => x.hit).length, k = 0.55 + (0.45 * n) / RING, s = this.hall.s, big = BIG[kind] || 1;
    const d = [q.p[0] - mid[0], 0.5, q.p[2] - mid[2]], l = Math.hypot(...d) || 1; for (let i = 0; i < 3; i++) d[i] = d[i] / l; const P = [mid[0] + d[0] * 2.2, mid[1] + (Math.random() - 0.3) * 2.4, mid[2] + d[2] * 2.2];
    q.lit = this.t; q.at = P; g.shells.burst(P, { r: q.r * 0.9, q: o.q, seed: o.seed, kind, k: 9, d, floor: this.y, life: 0.9, hot: 1, heat: 1.2 });
    H.star(P, c.map((v) => v * 1.6 + 0.15), 4.2 * s * k * big, 0.42); H.fx.flash(P, c.map((v) => v * 16 * k), 26 * big, 0.4); if (g.parts.quality > 0.4) H.shards(P, 12 * k, 11, 0.3, { d });
    H.surge([this.x, this.y, this.z], { from: 3, R: (14 + n * 1.3) * big, h: (0.5 + n * 0.05) * big, T: 0.75, n: 90, kind: hot || kind === K.frostfire ? 1 : cold ? 2 : kind === K.hole ? 3 : 0 });
    g.camera.add(0.2 + 0.25 * k * big); g.camera.punch(-1.6 * k * big); if (this.him) this.him.flash = 0.55; g.sound.play(hot ? 'explode' : cold ? 'ice_break' : 'boss_slam', { v: 0.55 + 0.35 * k, rate: 0.8 + n * 0.035, clear: true });
    if (big > 1.2) g.fx.wave(mid, 40, 0.9, 0.4);
  }
  // The light of the blow: a star with six points like the one overhead, white, right on him. It is there at once and goes out slowly.
  blaze(mid, u, c0 = [1.1, 1.5, 2.2], size = 1, roll = 0) { // c0, size, roll: each single blow has a smaller one in its own colour
    const c = this.g.engine.cam, e = c.matrixWorld.elements, V = this.hall || this.V, k = Math.exp(-u * 3.4), w = V.D * V.T * size; if (k < 0.02) return; const l = (0.72 + 0.5 * smooth(0, 0.12, u)) * w; const near = [0, 1, 2].map((i) => mid[i] + (e[12 + i] - mid[i]) * 0.16);
    for (let i = 0; i < 12; i += size < 1 ? 2 : 1) { const a = (i * TAU) / 12 + Math.PI / 2 + roll, long = i % 2 === 0 ? 1 : 0.42, L = l * long * (i === 0 ? 1.15 : 1), x = Math.cos(a) * L, y = Math.sin(a) * L, tip = [0, 1, 2].map((j) => near[j] + e[j] * x + e[4 + j] * y); this.tracks.add(tip, tip.map((v, j) => (v + near[j]) / 2), near, w * (long === 1 ? 0.052 : 0.036) * (0.5 + 0.5 * k), Math.min(1, k * 1.25), c0); }
  }
  // Without him it is the small ones who stand there, clear as glass.
  freeze() {
    const { g } = this, l = [...g.foes.by.values()].filter((f) => f.x !== undefined && f.last !== 4 && Math.hypot(f.x - this.x, f.z - this.z) < this.r).sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z)), all = []; for (const f of l) if (all.length < SMALL && !all.some((q) => Math.hypot(q.x - f.x, q.z - f.z) < 5)) all.push(f); // whoever stands too close to another stays under his snow
    this.glass = all.map((f, i) => { this.small.take(i, f.a); const dx = f.x - this.x, dz = f.z - this.z, d = Math.hypot(dx, dz) || 1; return { f, x: f.x, y: f.y, z: f.z, yaw: f.yaw, push: [(dx / d) * 1.6, 1, (dz / d) * 1.6] }; });
  }
  // All of them in the same instant: he, and every moment of him, break into large clear splinters, and time holds these in the air. Through
  // the snow under him a ring runs out. No cloud.
  strike(mid) {
    const { g } = this, b = this.him, seen = new Set(), at = [this.x, this.y, this.z]; this.say('strike'); for (const q of this.balls) { q.lit = this.t; q.at = mid; }
    if (b) this.past.take(IMAGES, b.a);
    for (const { o } of this.balls) {
      if (seen.size >= 9 || seen.has(o.kind)) continue; seen.add(o.kind); const d = [o.x - mid[0], 0.6, o.z - mid[2]], l = Math.hypot(...d) || 1; d.forEach((v, i) => { d[i] = v / l; }); g.shells.burst([o.x, o.y, o.z], { r: o.r * 0.9, q: o.q, seed: o.seed, kind: o.kind, k: 11, d, floor: this.y, life: 0.9, hot: 1, heat: 1.2 });
    }
    g.impacts.surge(at, { from: b ? 5 : 1.5, R: Math.min(this.r - 2, 42), h: 3.4, T: 1.3, n: 420, size: 1.5 }); g.sound.play('boss_slam', { v: 1, rate: 0.62, clear: true }); g.impacts.surge(at, { from: b ? 4 : 1, R: Math.min(this.r - 6, 24), h: 0.7, T: 1.3, n: 0, wait: 0.12 });
    this.sweep(true); g.flash(0.42); g.impacts.star(mid, [0.8, 1, 1.35], 12 * this.hall.s, 0.75); g.camera.add(1); g.camera.punch(-9); g.fx.wave(mid, 80, 2.4, 0.7); g.windows.shut(); if (b) b.flash = 0.8;
  }
  sweep(tracks) { const X = this.g.balls.extra; for (const q of this.balls) { const i = X.indexOf(q.o); if (i >= 0) X.splice(i, 1); } if (!tracks) this.balls = []; } // tracks: the balls are gone, the lines they drew are still there

  // ------------------------------------------------------------------------------- small enough to hold

  // The open hand, and the place over it.
  palm(dt) {
    const { g } = this, m = g.mage, b = m.b('HandL'), pl = g.pl, p = this.p2 || (this.p2 = [0, 0, 0]); if (b) this.v.setFromMatrixPosition(b.matrixWorld); else this.v.set(pl.x, pl.y + 1.3, pl.z);
    const s = Math.sin(m.yaw), c = Math.cos(m.yaw); const f = Math.max((this.v.x - pl.x) * s + (this.v.z - pl.z) * c + 0.35, 1.02); p[0] = pl.x + s * f + c * 0.14; p[1] = clamp(this.v.y + 0.3, pl.y + 1.24, pl.y + 1.34); p[2] = pl.z + c * f - s * 0.14; // right over the open mitten, and his face is free
    const h = this.hand; if (!h) return (this.hand = [...p]); for (let i = 0; i < 3; i++) h[i] = Math.abs(p[i] - h[i]) > 4 ? p[i] : damp(h[i], p[i], 11, dt); return h;
  }
  away(t, dt) {
    const { g } = this, B = BEATS, m = g.mage; if (t > B.past) { m.aimT = 0; m.face = this.a + Math.PI; if (!this.done.dark) { m.yaw = m.face; m.twist = m.pitch = 0; this.hand = null; } this.serve(1 - smooth(B.drop - 0.02, B.drop + 0.12, t)); } // behind the white he turns to the middle of the valley
    const h = this.palm(dt), pl = g.pl, out = t > B.past, f = this.foot || (this.foot = [0, 0, 0]);
    this.at(B.away + 0.05, 'hold', () => { g.mage.act('Halt', { from: 0, len: 0.9 }); }); const hd = g.mage.shot; if (hd?.name === 'Halt' && t < B.drop - 0.03) hd.t = Math.min(hd.t, 0.29); // the open hand stays under it until he lets it fall
    if (t < B.drop) g.fold.away(over(B.away, B.away + 0.72, t), h, out); if (out) g.white = 0; else this.shutEye(t); // behind the white paper the eye is already somewhere else
    this.at(B.past, 'dark', () => { g.physics.send({ t: 'foldDark' }); g.shells.clear(); g.parts.clear(); g.blast.clear(); g.fx.clear(); }); // whatever was still in the air is outside of the world now
    if (out) {
      this.at(0, 'ball', () => { this.o = { x: h[0], y: h[1], z: h[2], r: BALL, q: [0, 0, 0, 1], kind: K.fold, seed: 0.37, hot: 1, raw: 0, wide: 0.6, lit: 1 }; g.balls.extra.push(this.o); }); const o = this.o, u = t - B.past, c = g.engine.cam.position, k = over(0, B.open - B.past, u);
      // An evening passes in it while he looks: the last gold, the sun goes, the windows are lit, the moon comes over the lake.
      o.hour = lerp(0.40, 0.79, k); o.q = facing([c.x - o.x, c.y - o.y + this.tip * Math.hypot(c.x - o.x, c.z - o.z), c.z - o.z], this.roll - (1 - (1 - k) ** 2) * 0.7);
      let n = 0; for (let i = 0; i < 6; i++) n += lerp(0.4, 1, 0.5 + 0.5 * Math.sin(U.uTime.value * 1.05 + i * 0.55 + o.seed * 20)) / 6; o.wide = (lerp(0.9, 2.3, smooth(0.12, 0.5, u)) * 0.72) / n; o.lit = 1; o.hot = 0.8; // its creases breathe: here they stay open
      const w = over(B.drop, B.open - 0.02, t); const sy = Math.sin(g.mage.yaw), cy = Math.cos(g.mage.yaw); f[0] = pl.x + sy * 0.85 + cy * 0.75; f[2] = pl.z + cy * 0.85 - sy * 0.75; f[1] = Math.max(floorAt(g.world.H, f[0], f[2]), pl.y - 0.4);
      o.x = lerp(h[0], f[0], w); o.z = lerp(h[2], f[2], w); o.y = lerp(h[1] + Math.sin(u * 2.4) * 0.015, f[1] + BALL * 0.85, w * w);
      this.at(B.note, 'note', () => this.say('note')); this.iris(t);
    }
    if (t > B.drop) { g.fold.back(0); this.dawn(t); }
    this.at(B.past + 0.01, 'breath', () => this.say('breath', B.past + 0.01)); this.at(B.open - 0.03, 'light', () => this.say('light', B.open - 0.03)); this.at(B.open, 'open', () => this.say('open', B.open));
  }
  // Six leaves of white paper shut before the eye, as the sheets did over the valley: the last one sees of it is how it falls into his hand.
  shutEye(t) {
    const { g } = this, B = BEATS, u = g.engine.post.u, k = over(B.away + 0.05, B.past - 0.05, t), h = this.hand; if (k <= 0 || !h) return; const v = this.v.set(h[0], h[1], h[2]).project(g.engine.cam);
    u.uIris.value.set(clamp(v.x / 2 + 0.5, 0.2, 0.8), clamp(v.y / 2 + 0.5, 0.2, 0.8), 1.45 * (1 - k ** 1.35), 0.5 + (1 - k) * 0.9); u.uIrisK.value.set(1, 0, 1 - smooth(B.past - 0.055, B.past - 0.01, t), 1);
  }
  // The open mitten under the ball: fingers forward, the palm up, whatever the pose does with it. Where a pose stands still nobody writes the bone anew, so its own turn is kept and taken as the start.
  serve(k) {
    const m = this.g.mage, b = m.b('HandL'), f = m.b('FingersL'), h = m.b('ThumbL'); if (k <= 0 || !b || !f || !h) return;
    const w = this.wrist || (this.wrist = { was: new THREE.Quaternion(), set: new THREE.Quaternion(), m: new THREE.Matrix4(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() }), { x, y, z } = w, s = Math.sin(m.yaw), c = Math.cos(m.yaw), up = -0.1;
    if (b.quaternion.equals(w.set)) b.quaternion.copy(w.was); else w.was.copy(b.quaternion);
    x.copy(f.position).normalize(); y.copy(h.position).addScaledVector(x, -h.position.dot(x)).normalize(); z.crossVectors(x, y); this.q0.setFromRotationMatrix(w.m.makeBasis(x, y, z)).invert(); // the hand's own axes: fingers, thumb, palm
    x.set(s * Math.cos(up), Math.sin(up), c * Math.cos(up)); y.set(c, 0, -s); z.crossVectors(x, y); this.q1.setFromRotationMatrix(w.m.makeBasis(x, y, z)).multiply(this.q0);
    b.parent.getWorldQuaternion(this.q0).invert(); b.quaternion.slerp(this.q0.multiply(this.q1), k); w.set.copy(b.quaternion); b.updateMatrixWorld(true);
  }
  // The white closes like an iris with six sides, turns, and runs together into the ball: where its edge stops, the ball is.
  iris(t) {
    const { g } = this, B = BEATS, u = g.engine.post.u, I = u.uIris.value, J = u.uIrisK.value, o = this.o, c = g.engine.cam; if (!o || t > B.past + 0.47) { J.x = 0; return; }
    const v = this.v.set(o.x, o.y, o.z), D = v.distanceTo(c.position), R = o.r / Math.sqrt(Math.max(D * D - o.r * o.r, 0.01)) / Math.tan((c.fov * Math.PI) / 360) / 2; v.project(c); const k = over(B.past + 0.01, B.past + 0.36, t), e = lerp(k * k * (3 - 2 * k), 1 - (1 - k) ** 2.2, 0.55), wide = 1.9;
    I.set(v.x / 2 + 0.5, v.y / 2 + 0.5, wide * Math.pow((R * 1.02) / wide, e), 0.5 - (1 - e) * 1.15); J.set(1 - smooth(B.past + 0.345, B.past + 0.46, t), smooth(0.62, 1, k), smooth(0.02, 0.3, k), 0);
  }
  // The light that runs out from the ball: first only as far as it shines while it falls, then along the six lines over the whole valley.
  dawn(t) {
    const { g } = this, B = BEATS, u = g.engine.post.u, D = u.uDawn.value, Q = u.uDawnK.value, f = this.foot, s = t - (B.open - 0.03); if (!f || t < B.drop || t > B.flat) { Q.set(0, 0, 0, 0); return; }
    const far = s < 0 ? lerp(0.2, 1.5, over(B.drop, B.open, t)) : 1.5 + 30 * s + 1500 * s * s * s;
    D.set(f[0], f[1], f[2], far); Q.set(1 - smooth(0.62, 1.0, s), smooth(-0.05, 0.05, s) * (1 - smooth(0.45, 1.0, s)), this.a, s < 0 ? 0.01 : 1 + 70 * s + 700 * s * s);
  }
  drop() { const X = this.g.balls.extra, i = X.indexOf(this.o); if (i >= 0) X.splice(i, 1); this.o = null; this.glow = 0; }
  // Who is lit by what, from the dark on. The only light in the dark is the world in his hand, in the colour of its hour; behind him a little of the night, so that hat and cloak stand out of it.
  shine(t, L) {
    const { g } = this, B = BEATS, pl = g.pl, q = this.o, s = Math.sin(g.mage.yaw), c = Math.cos(g.mage.yaw), m = g.mage; const T = m.tint; T[0] = 0.62; T[1] = 0.56; T[2] = 0.42; m.glow = Math.min(m.glow, t < B.open + 0.6 ? 0.22 : 0.4); // his staff only glimmers
    const at = (f, l, y, r, k, C) => L.push([pl.x + s * f + c * l, pl.y + y, pl.z + c * f - s * l, r, C[0] * k, C[1] * k, C[2] * k]);
    if (q) {
      const u = t - B.past, n = smooth(0.46, 0.58, q.hour), k = 0.9 + 1.5 * Math.exp(-u * 6), C = [lerp(2.3, 0.85, n), lerp(1.75, 1.35, n), lerp(1.35, 2.3, n)], e = g.engine.cam.position, l = Math.hypot(e.x - q.x, e.y - q.y, e.z - q.z) || 1; L.push([q.x, q.y + 0.1, q.z, 5, C[0] * k * 1.7, C[1] * k * 1.7, C[2] * k * 1.7]);
      const kl = 0.95 + 1.6 * Math.exp(-u * 5); L.push([q.x + ((e.x - q.x) / l) * 1.0 + s * 0.75, q.y + 1.05, q.z + ((e.z - q.z) / l) * 1.0 + c * 0.75, 2.6, 2.0 * kl, 2.15 * kl, 2.4 * kl]); // and one that makes a round white body of it
      at(0.75, 1.25, 1.95, 3.2, 0.55, C); at(-1.3, -0.9, 2.5, 4.5, 1, [0.35, 0.75, 1.9]); at(-1.2, 1.3, 0.8, 3.5, 0.7, [0.25, 0.5, 1.4]);
    }
    if (t > B.open - 0.05) { // cold white from the snow under him, then the gold of the day that comes in
      const u = t - B.open, f = this.foot, k = smooth(-0.05, 0.06, u) * (1 - smooth(0.35, 1.1, u)), d = smooth(0.12, 0.45, u) * (1 - smooth(0.6, 1.3, u)); if (k > 0) { L.push([f[0], f[1] + 0.55, f[2], 6, 1.2 * k, 1.7 * k, 2.4 * k]); at(-1.0, 1.7, 2.1, 5, k * 0.7, [1.5, 1.9, 2.5]); } if (d > 0) at(-1.4, 1.2, 3, 6, d, [2.6, 2.0, 1.1]);
    }
    const w = smooth(B.open + 0.9, B.open + 1.5, t) * (1 - over(B.down, B.end, t)); if (w > 0 && this.him) L.push([this.x + s * -6, this.y + 8, this.z + c * -6, 17, 2.2 * w, 2.3 * w, 2.6 * w]);
  }

  dark() { this.g.mage && (this.g.mage.face = null); const u = this.g.engine.post.u; u.uIrisK.value.x = 0; u.uDawnK.value.set(0, 0, 0, 0); }

  // ---------------------------------------------------------------------------------------- it opens

  open(t) {
    const { g } = this, B = BEATS; const o = this.o; if (o) { const q = smooth(B.open, B.open + 0.16, t); o.r = BALL * (1 - q); o.y = this.foot[1] + o.r * 0.85; if (q >= 1) this.drop(); } this.dawn(t); // it goes into the snow without a sound, and becomes light
    const k = over(B.open, B.open + 1.56, t); if (k < 1) g.fold.back(k); else this.at(0, 'whole', () => g.fold.back(1)); g.fold.star(over(B.open + 0.3, B.flat + 0.1, t)); g.winters.end(over(B.open + 0.05, B.flat - 0.1, t));
    this.at(B.flat, 'done', () => this.free());
  }
  // One of the six sheets lies flat again.
  landed(i) {
    const { g } = this, a = this.a + (((i % 6) + 0.5) * TAU) / 6, H = g.world.H, q = g.parts; if (++this.lands === 6) this.say('hiss'); g.camera.add(0.26); g.camera.punch(0.8);
    for (let j = 0; j < 46 * q.quality; j++) { const w = a + (Math.random() - 0.5) * 1.05, R = this.r * (0.75 + Math.random() * 0.4), x = this.x + Math.sin(w) * R, z = this.z + Math.cos(w) * R, v = 3 + Math.random() * 6; q.bit(q.lump, 0, x, heightAt(H, x, z) + 0.1, z, -Math.sin(w) * v, 1.5 + Math.random() * 4, -Math.cos(w) * v, 0.04 + Math.random() * 0.12, 1.5); }
  }
  // The valley lies flat again. Time goes on, and only now is it told to him what these five winters have cost.
  free() { const { g } = this, b = this.him; g.physics.send({ t: 'foldEnd', far: this.r + HEAPS }); if (b && g.boss.on) b.foldEnd(); this.quake(); }
  // What five winters weigh, all at once: a wave as high as a house runs out from the middle, and the walls that stand in its way go with it.
  quake() {
    const { g } = this, H = g.impacts, at = [this.x, this.y, this.z], far = Math.min(this.r + 6, 62), V = 48;
    H.surge(at, { from: 3, R: far, h: 5.2, T: 1.7, n: 900, size: 2 }); H.surge(at, { from: 2, R: far * 0.7, h: 2.6, T: 1.5, n: 260, size: 1.4, wait: 0.16 }); H.star([at[0], at[1] + 3, at[2]], [0.8, 1, 1.35], 15, 0.7); g.fx.wave(at, 90, 2.4, 1); g.flash(0.3); g.camera.add(1); g.camera.punch(-7);
    g.sound.play('boss_slam', { v: 1, rate: 0.5, clear: true }); g.sound.play('explode', { v: 1, rate: 0.6, clear: true });
    const near = g.world.structs.filter((s) => s.count > 60).map((s) => ({ s, d: Math.hypot(s.x - at[0], s.z - at[2]) })).filter((q) => q.d < far - 4).sort((a, b) => a.d - b.d).slice(0, 3);
    for (const { s, d } of near) H.later(0.1 + d / V, () => { const y = heightAt(g.world.H, s.x, s.z), k = Math.max(d, 1); g.physics.send({ t: 'blast', x: s.x - ((s.x - at[0]) / k) * 2.5, y: y + 1.6, z: s.z - ((s.z - at[2]) / k) * 2.5, r: 8.5, power: 34 }); H.surge([s.x, y, s.z], { from: 3, R: 13, h: 1.6, T: 0.9, n: 160 }); H.spout([s.x, y + 1, s.z], 22, 11, 0.3); g.camera.add(0.4); });
  }
  finish() {
    const { g } = this; this.on = this.flows = this.holds = false; this.years = 0; this.after = 4.5; g.fx.fall.still = !!g.stopped; // and the snow falls again
    g.fold.back(1); g.fold.star(1); g.winters.end(1); g.fold.onLand = null; g.sound.hush?.(0); g.windows.clear(); this.past.hide(); this.small.hide(); this.glass = []; this.flake.hide(); this.drop(); this.dark(); this.sweep(); this.thrown = [];
    for (const f of g.foes.pool) f.sh = undefined; g.ui?.scene(false);
  }

  // --------------------------------------------------------------- him and the small ones, where the paper is

  // Puts a figure where the folded valley has taken the place it stands on.
  carry(root, x, y, z, yaw) {
    const F = this.g.fold, o = F.at([x, y, z]), u = F.at([x, y + 1, z]), f = F.at([x + Math.sin(yaw), y, z + Math.cos(yaw)]); if (!o || !u || !f) return 1; if (this.t > BEATS.drop && Math.abs(o[0] - x) + Math.abs(o[1] - y) + Math.abs(o[2] - z) + Math.abs(u[1] - y - 1) < 1e-4) { root.position.set(x, y, z); root.quaternion.setFromAxisAngle(this.a1.set(0, 1, 0), yaw); root.scale.setScalar(1); return 1; } if (o[0] === x && o[1] === y && o[2] === z && u[1] === y + 1) return 1;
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
      if (h) h.k = age; const q = this.glass.length && this.glass.find((o) => o.f === f); if (q) { f.a.root.visible = false; for (const c of f.a.shadows) c.visible = !this.done.struck; f.sh = !this.done.struck; if (h) h.k = this.done.past || t > B.past ? age : age * (1 - smooth(B.moments - 0.1, B.moments + 0.25, t)); }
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

  // Goes back, up and out wide while the hall closes overhead, until everything lies in one picture; stays there; and closes in on the ball in the dark.
  eye(t) {
    const { g } = this, B = BEATS, C = g.camera, pl = g.pl, d = Math.hypot(this.x - pl.x, this.z - pl.z); g.blocks.way = null; if (g.fly || C.free) return;
    if (this.out && t > B.rise - 0.1 && t < B.past) { // out through the roof; the mouse still turns the eye
      this.stand(); const V = this.V, o = this.turn0 || (this.turn0 = [C.yaw, C.pitch]), w = V.yaw + C.yaw - o[0], p = clamp(V.p + C.pitch - o[1], -1.3, 1.3), c = Math.cos(p);
      const e = V.e, y = Math.max(e[1], heightAt(g.world.H, e[0], e[2]) + 1); C.film = { p: [e[0], y, e[2]], look: [e[0] - Math.sin(w) * c, y + Math.sin(p), e[2] - Math.cos(w) * c], fov: V.fov, k: over(B.rise - 0.1, B.rise + 1.7, t) };
    } else if (t > B.rise - 0.1 && t < B.away + 0.15) { this.stand(); const V = this.V, far = V.b / Math.cos(V.p); C.guide = { k: 1, pitch: V.p, yaw: d > 2 ? V.yaw : undefined, back: far - C.want, up: V.h - C.up + Math.sin(V.p) * far, side: V.side - C.side, fov: V.fov, q: 1.55 }; } // one single slow movement, and then it stands
    if (t > B.rise - 0.1 && t < B.past) this.room();
    if (t > B.away - 0.4 && t < B.past) C.low = (this.hand ? this.hand[1] : pl.y + 1.2) + 1.3 - 3 * (1 - smooth(B.away - 0.4, B.away + 0.15, t)); // the ground comes up to the height of the hand
    if (t < B.past) return;
    // In the dark: near to the ball and to the face that looks at it, slowly nearer still. When it falls the eye goes back and shows his feet and the
    // snow around them; then up like a crane, until the whole flake lies in the picture, and back into the player's own hands.
    const u = over(B.past, B.open, t), m = g.mage.yaw, q = this.hand || [pl.x, pl.y + 1.3, pl.z], T = this.shotT || SHOT, w = m + lerp(T.a0, T.a1, u * (2 - u)), D = lerp(T.d0, T.d1, smooth(0, 1, u) * 0.6 + u * 0.4), P = [pl.x + Math.sin(m) * T.f + Math.sin(w) * D, pl.y + T.h, pl.z + Math.cos(m) * T.f + Math.cos(w) * D], Q = [pl.x + Math.sin(m) * T.f, pl.y + T.y, pl.z + Math.cos(m) * T.f];
    let fov = T.fov; const z = smooth(B.drop - 0.16, B.open + 0.24, t); if (z > 0) { const w2 = lerp(w, m + 2.5, z), D2 = lerp(D, 7.6, z); P[0] = pl.x + Math.sin(m) * T.f * (1 - z) + Math.sin(w2) * D2; P[2] = pl.z + Math.cos(m) * T.f * (1 - z) + Math.cos(w2) * D2; P[1] = lerp(P[1], pl.y + 2.1, z); Q[1] = lerp(Q[1], pl.y + 1.9, z); Q[0] += Math.sin(m) * z * 1.2; Q[2] += Math.cos(m) * z * 1.2; fov = lerp(fov, 60, z); } // round behind him, so that one sees the sheets fall
    P[1] = Math.max(P[1], heightAt(g.world.H, P[0], P[2]) + 0.6); void q;
    const c = smooth(B.open + 0.38, B.flat + 0.06, t); if (c > 0) {
      const A = clamp(this.r + 9, 52, 80), R = A * 1.22, hi = A * 0.97 + (t - B.open) * 0.6, az = this.clearSky(R), X = [this.x + Math.sin(az) * R, 0, this.z + Math.cos(az) * R]; X[1] = Math.max(Math.max(this.y, pl.y) + hi, heightAt(g.world.H, X[0], X[2]) + 9); const s = 1 - (1 - c) ** 1.5;
      P[0] = lerp(P[0], X[0], s); P[1] = lerp(P[1], X[1], c); P[2] = lerp(P[2], X[2], s); const l = smooth(0.12, 1, c), F = A * 0.42; Q[0] = lerp(Q[0], this.x + Math.sin(az) * F, l); Q[1] = lerp(Q[1], this.y, l); Q[2] = lerp(Q[2], this.z + Math.cos(az) * F, l); fov = lerp(fov, 62, l);
    }
    const e = smooth(0, 0.55, over(B.down, B.end, t)) * 0.75; Q[0] = lerp(Q[0], pl.x, e); Q[1] = lerp(Q[1], pl.y + 1.2, e); Q[2] = lerp(Q[2], pl.z, e); // on the way home it keeps the mage in sight
    C.film = { p: P, look: Q, fov, k: (1 - over(B.down, B.end, t)) ** 1.6 }; // it comes in softly, down to nothing
  }

  // Trees between the eye and all this step aside, before the eye gets there. In the dark they come back.
  room() { const V = this.V, { e, f, r } = V; this.g.blocks.way = { x: e[0], y: e[1], z: e[2], fx: f[0], fz: f[1], D: V.D, w: V.T * clamp(this.g.engine.cam.aspect || 1.78, 1.2, 2.4), low: Math.tan(V.p - Math.atan(V.T)), s: ((this.x - e[0]) * r[0] + (this.z - e[2]) * r[1]) / V.D }; }

  // From which side one looks down: behind him, unless a tower stands before the eye there.
  clearSky(R) {
    if (this.cs && this.cs[0] === this.x && this.cs[1] === this.a) return this.cs[2]; let best = this.a, low = 1e9;
    for (const o of [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8]) { const a = this.a + o, x = this.x + Math.sin(a) * R, z = this.z + Math.cos(a) * R; let c = Math.abs(o) * 0.9; for (const s of this.g.world.structs) if (s.count > 60) { const d = Math.hypot(s.x - x, s.z - z); c += Math.max(0, 1 - d / 58) * 5; } if (c < low) { low = c; best = a; } }
    this.cs = [this.x, this.a, best]; return best;
  }

  clear() {
    const { g } = this, was = this.on; this.on = this.flows = this.holds = false; this.t = this.after = 0; this.done = {}; this.thrown = []; this.sweep(); this.drop(); this.dark(); this.dim = 0; this.lamp = null; const X = g.balls.extra; for (const h of this.heaps) { const i = X.indexOf(h.o); if (i >= 0) X.splice(i, 1); } this.heaps = []; this.years = 0;
    this.flake.hide(); this.past.hide(); this.small.hide(); this.tracks.begin(); this.tracks.end(); this.glass = []; g.fold.onLand = null; g.sound.hush?.(0); if (was) g.sound.unfold?.(); if (g.boss) g.boss.knee = 0; if (was && g.boss?.root) { g.boss.root.scale.setScalar(1); g.boss.a.show(!!(g.boss.on || g.boss.still)); } // broken off while the world was in his hand: nobody else gives the stove its size back
    g.camera.guide = null; if (g.blocks) g.blocks.way = null; if (was) { g.camera.led.fill(0); g.camera.lead.fill(0); g.camera.turned = 0; g.ui?.scene(false); for (const f of g.foes.pool) f.sh = undefined; }
  }
}
