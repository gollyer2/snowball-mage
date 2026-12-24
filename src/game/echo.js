// Echo Snowballs. What the mage did a second ago, a double made of amber does once more, right beside: it packs the same
// snowball and throws it at the same place. The last second is written down all the time, bones and all.
import { clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { S } from '../render/particles.js';
import { Twin } from '../render/twin.js';
import { floorAt } from '../world/height.js';
import { Forge } from './forge.js';

export const LATE = 0.95;          // how long ago
const STEP = 1 / 75, SLOTS = 110;  // how often it is written down · how many moments are kept
const MAKE = 0.68, SHUT = 0.09;    // how long before its throw the second snowball begins · by when it is closed
const GOLD = [5, 3.1, 1], HOT = [5.5, 2.9, 0.7], R = Math.random, r2 = (k) => (Math.random() - 0.5) * k;

export class Echo {
  constructor(game) {
    const g = (this.g = game);
    this.sk = g.mage.a.meshes.find((m) => m.isSkinnedMesh).skeleton; this.twin = new Twin(g.engine, g.mage.a, g.moves.ghosts.geo);
    this.book = Array.from({ length: SLOTS }, () => ({ t: 0, m: new Float32Array(this.twin.size), p: [0, 0, 0], tip: [0, 0, 0], b: [0, 0, 0, 0], ride: 0, hid: false }));
    this.was = { t: -1, p: [0, 0, 0], b: [0, 0, 0, 0], ride: 0, hid: false };
    // The double. Snowballs build themselves over its head as they do over the mage's, only more quietly.
    this.pl = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ride: 0, ground: 1 }; this.ball = [0, 0, 0, 0]; this.off = [0, 0, 0]; this.list = [];
    const own = (value) => ({ value }), at = () => [this.pl.x, this.pl.y + 2, this.pl.z];
    this.forge = new Forge(Object.create(g, { pl: own(this.pl), spells: own({ over: (r) => this.over(r) }), sound: own({ play: (n, o = {}) => g.sound.play(n, { ...o, v: (o.v ?? 1) * 0.38, p: at(), ref: 12 }) }), camera: own({ add() {}, punch() {}, get dir() { return g.camera.dir; } }) }));
    this.clear();
  }

  clear() {
    for (const q of this.list) this.cut(q.o); this.list.length = 0; this.n = 0; this.k = 0; this.last = -9; this.was.t = -1; this.cur = this.f0 = null; this.back = false; this.side = 0; this.shift = this.fore = 0; this.light = 0; this.solid = 1; this.until = -9;
    this.forge.clear(); this.twin.hide();
  }
  cut(o) { const E = this.g.balls?.extra, i = o && E ? E.indexOf(o) : -1; if (i >= 0) E.splice(i, 1); }

  // Something has just been thrown: { kind, r, at: where it left, go(at, forge): throws it again }, and form, the way it
  // is packed, for one out of both hands; ring, how fast it was going round the mage, for one of a storm.
  add(o) { if (o.form === 'fold') return; const { pl, clock } = this.g; // there is only one valley to fold
    o.t = clock + LATE; o.p = [pl.x, pl.y, pl.z]; o.o = null; this.list.push(o); }

  // The last picture of the mage: its bones are still there, the rest was noted when it was drawn.
  write() {
    const { g, was: w } = this, F = g.spells.forge, { pl } = g;
    if (w.t >= 0 && w.t - this.last >= STEP) {
      const s = this.book[this.n++ % SLOTS], tip = g.mage.tipAt(); s.t = this.last = w.t; s.m.set(this.sk.boneMatrices); s.ride = w.ride; s.hid = w.hid;
      for (let i = 0; i < 3; i++) { s.p[i] = w.p[i]; s.tip[i] = tip[i]; } for (let i = 0; i < 4; i++) s.b[i] = w.b[i];
    }
    w.t = g.clock; w.p[0] = pl.x; w.p[1] = pl.y; w.p[2] = pl.z; w.ride = pl.ride; w.hid = !!g.mage.hid || !!g.mage.gone; const on = F.busy && !F.after; w.b[0] = F.x || 0; w.b[1] = F.y || 0; w.b[2] = F.z || 0; w.b[3] = on ? F.lift : 0;
  }

  // The two moments on either side of t, and how far between them.
  find(t) {
    let a = null, b = null; for (let i = this.n - 1, e = Math.max(0, this.n - SLOTS); i >= e; i--) { const s = this.book[i % SLOTS]; if (s.t <= t) { a = s; break; } b = s; }
    a = a || b; b = b || a; if (!a) return null; let k = b.t > a.t ? clamp01((t - a.t) / (b.t - a.t)) : 0;
    if (Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > 2) k = Math.round(k); return { a, b, k }; // a leap through the snow has no way in between
  }

  // How much room the eye should leave for what is over its head.
  get room() { const o = this.cur || this.list.find((q) => q.form); return o ? o.r * 0.9 : 0; }

  // Where a snowball of this size hangs over the double.
  over(r) { const b = this.ball; return b[3] ? [b[0], b[1] - (b[3] - r) * 0.98, b[2]] : [this.pl.x, this.pl.y + 2.45 + r * 0.98, this.pl.z]; }

  // ----------------------------------------------------------------------------------------- every frame

  update(dt, L) {
    const { g, list: l } = this, now = g.clock;
    if (!g.spells.know.has('echo')) { if (this.n || l.length) this.clear(); return; }
    if (now < this.last - 0.3 && !this.back) { // time runs back past it: so does the double, and goes
      if (this.k <= 0) this.clear(); else { this.back = true; for (const o of this.list) this.cut(o.o); this.list.length = 0; this.cur = null; this.forge.crumble(); g.sound.play('poof', { p: [this.pl.x, this.pl.y + 1, this.pl.z], v: 0.3, rate: 1.3, gap: 0.3 }); }
    }
    this.write(); this.forge.follow(dt);
    const on = !this.back && (l.length > 0 || now < this.until); if (!on && this.k <= 0) { this.side = this.shift = 0; return; }
    const f = this.find(now - LATE) || this.f0; if (!f) return; this.f0 = f;
    const fresh = this.k <= 0; this.k = on ? Math.min(1, this.k + dt / 0.3) : Math.max(0, this.k - dt / 0.42);
    if (!on && this.k <= 0) { this.twin.hide(); if (this.back) this.clear(); return; }
    if (fresh) { g.sound.play('rewind', { v: 0.22, rate: 2, p: [g.pl.x, g.pl.y + 1, g.pl.z], ref: 10, gap: 0.6 }); g.fx.flash([g.pl.x, g.pl.y + 1.2, g.pl.z], [7, 4.4, 1.4], 5, 0.3); }

    this.stand(f, fresh, dt);
    const { pl, off } = this, big = this.throw(f, dt, now), there = lerp(0.1, 0.84, this.k), e = g.engine.cam.position, near = Math.hypot(e.x - pl.x, e.y - pl.y - 1, e.z - pl.z);
    this.light = damp(this.light, 0, 7, dt); this.solid = damp(this.solid, f.b.hid ? 0 : 1, 16, dt); this.twin.show(f.a.m, f.b.m, f.k, off, there, this.solid * smooth(2, 3.7, near), this.light);
    const k = this.k * (0.8 + this.light); L.push([pl.x, pl.y + 1.3, pl.z, 5, 1.5 * k, 0.8 * k, 0.16 * k]); if (big) this.forge.lamps(L);
    this.dust(dt, there, on);
  }

  // Beside the mage, as the eye sees it: never in front of what is being thrown, never between the eye and the mage.
  stand(f, fresh, dt) {
    const { g, pl: q, off } = this, { pl } = g, { a, b, k } = f, y = g.camera.yaw, rx = Math.cos(y), rz = -Math.sin(y), fx = rz, fz = -rx, P = [lerp(a.p[0], b.p[0], k), lerp(a.p[1], b.p[1], k), lerp(a.p[2], b.p[2], k)];
    const next = this.cur || this.list.find((o) => o.form), D = pl.ride ? Math.min(0.85, pl.ride * 0.55) : 1.15 + (next ? next.r * 0.8 : 0), X = pl.ride ? [pl.x, pl.y, pl.z] : P, u = (X[0] - pl.x) * rx + (X[2] - pl.z) * rz, v = pl.vx * rx + pl.vz * rz;
    if (fresh) { const room = (s) => g.sight.cast(pl.x, pl.y + 1.1, pl.z, rx * s, 0, rz * s, D + 0.8, 0.1).t; this.side = room(-1) + 0.4 >= room(1) ? -1 : 1; this.shift = 0; this.fore = pl.ride ? 0 : Math.max(0, -0.2 - (X[0] - pl.x) * fx - (X[2] - pl.z) * fz); } else if (Math.abs(v) > 3 && !pl.ride) this.side = v > 0 ? -1 : 1;
    this.shift = damp(this.shift, this.side * Math.max(0, D - this.side * u), 7.5, dt);
    this.fore = damp(this.fore, pl.ride ? 0 : Math.max(0, -0.2 - (X[0] - pl.x) * fx - (X[2] - pl.z) * fz), 14, dt);
    const x = X[0] + rx * this.shift + fx * this.fore, z = X[2] + rz * this.shift + fz * this.fore, H = g.world.H, g0 = floorAt(H, X[0], X[2]); let h = X[1];
    if (pl.ride) { const d = Math.min(Math.abs(this.shift), pl.ride * 0.9); h += Math.sqrt(pl.ride * pl.ride - d * d) - pl.ride; } else if (h - g0 < 0.6) h += floorAt(H, x, z) - g0;
    off[0] = x - P[0]; off[1] = h - P[1]; off[2] = z - P[2]; q.x = x; q.y = h; q.z = z; q.ride = b.ride; const B = this.ball; B[3] = 0;
    if (a.b[3] && b.b[3]) for (let i = 0; i < 4; i++) B[i] = lerp(a.b[i], b.b[i], k) + (i < 3 ? off[i] : 0); else if (this.cur) { for (let i = 0; i < 3; i++) B[i] = this.cur.at[i] - this.cur.p[i] + [x, h, z][i]; B[3] = this.cur.r; }
    this.tip = [0, 1, 2].map((i) => lerp(a.tip[i], b.tip[i], k) + off[i]);
  }

  // Whatever is due. Small ones grow in its hand; a big one is packed anew, layer by layer, in the time that is left.
  throw(f, dt, now) {
    const { g, list: l, forge: F } = this, { pl } = this; let big = false;
    for (let i = 0; i < l.length; i++) {
      const o = l[i], rest = o.t - now;
      if (o.form) {
        big = true; if (this.cur !== o) { if (this.cur || rest > MAKE) continue; this.cur = o; this.stand(f, false, 0); F.follow(1); F.begin(o.form, o.r, Math.max(0.2, rest - SHUT)); }
        if (rest > SHUT) F.update(dt); else { if (F.on) F.let(o.r); F.fly(dt, this.ball[0], this.ball[1], this.ball[2]); }
        if (rest > 0) continue; const at = [this.ball[0], this.ball[1], this.ball[2]]; l.splice(i--, 1); this.cur = null; o.go(at, F); this.thrown(at, o.r);
      } else {
        const T = o.ring ? 0.46 : 0.2, at = this.tip.slice();
        if (o.ring) { const w = -o.ring * Math.max(0, rest), c = Math.cos(w), s = Math.sin(w), x = o.at[0] - o.p[0], z = o.at[2] - o.p[2]; at[0] = pl.x + x * c - z * s; at[1] = pl.y + o.at[1] - o.p[1]; at[2] = pl.z + x * s + z * c; }
        if (rest > 0) { if (rest < T) { if (!o.o) g.balls.extra.push((o.o = { x: 0, y: 0, z: 0, r: 0.01, q: [0, 0, 0, 1], kind: o.kind, seed: R(), hot: 0, raw: 1 })); const e = 1 - rest / T; Object.assign(o.o, { x: at[0], y: at[1], z: at[2], r: o.r * smooth(0, 0.7, e), raw: 1 - e }); } continue; }
        l.splice(i--, 1); this.cut(o.o); if (o.o) g.balls.heir = { p: at, r: o.r, q: o.o.q, seed: o.o.seed, kind: o.kind }; o.go(at, null); this.thrown(at, o.r);
      }
    }
    return big;
  }

  // Off it goes: a little gold where it left, nothing that flies along.
  thrown(at, r) {
    const { g } = this, n = (6 + r * 16) * g.parts.quality; this.light = Math.max(this.light, r > 0.45 ? 1 : 0.6); this.until = g.clock + 0.32;
    g.sound.play('throw', { p: at, v: 0.45, rate: r > 0.45 ? 0.66 : 0.86, gap: 0.03 }); if (r > 0.45) { g.sound.play('hurl', { p: at, v: 0.4, rate: 0.9 }); g.fx.wave(at, 2 + r * 1.6, 0.45, 0.35); } g.fx.flash(at, [GOLD[0] * (0.6 + r), GOLD[1] * (0.6 + r), GOLD[2] * (0.6 + r)], 4 + r * 2, 0.2);
    for (let i = 0; i < n; i++) { const a = R() * TAU, e = R() * 2 - 1, q = Math.sqrt(1 - e * e), v = 1.5 + R() * (2 + r * 2); g.parts.dot(S.spark, at[0] + Math.cos(a) * q * r, at[1] + e * r, at[2] + Math.sin(a) * q * r, Math.cos(a) * q * v, e * v, Math.sin(a) * q * v, 0.3 + R() * 0.35, 0.02, 0.006, GOLD, { drag: 2.5, pull: 1, floor: -99 }); }
  }

  // Gold rises from it as long as it stands there. When it goes, all of that flows back into the mage.
  dust(dt, there, on) {
    const { g, pl: q } = this, P = g.parts, m = g.pl, top = Math.max(0, Math.min(2.1, (there * 1.55 - 0.24) / 0.4)), go = !on; if (dt <= 0) return;
    this.rest = (this.rest || 0) + dt * P.quality * (go ? 300 : this.k < 1 ? 190 : 34);
    for (; this.rest > 1; this.rest--) {
      const a = R() * TAU, d = 0.12 + R() * 0.32, h = go || this.k < 1 ? Math.max(0.05, top + r2(0.25)) : R() * 1.9, x = q.x + Math.cos(a) * d, y = q.y + h, z = q.z + Math.sin(a) * d;
      if (go) { const T = 0.3 + R() * 0.3, sw = r2(2.4); P.dot(R() < 0.6 ? S.spark : S.flake, x, y, z, (m.x - x) / T + Math.cos(a) * sw + m.vx, (m.y + 1.15 - y) / T, (m.z - z) / T + Math.sin(a) * sw + m.vz, T, 0.016, 0.006, HOT, { drag: 0.01, pull: 0, floor: -99 }); } else P.dot(R() < 0.7 ? S.spark : S.flake, x, y, z, Math.cos(a) * 0.35 + r2(0.3), 0.5 + R() * 0.9, Math.sin(a) * 0.35 + r2(0.3), 0.5 + R() * 0.5, 0.02, 0.006, GOLD, { drag: 0.8, pull: -0.6, floor: -99 });
    }
  }
}
