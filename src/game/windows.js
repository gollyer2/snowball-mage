// What the Worldfold Snowball leaves behind in the air: every moment of its flight, hanging still, each with its own hour of the day.
// When all moments come together they open like paper flowers, and one looks through each of them into the valley of that hour.
import { clamp01, damp, lerp, smooth } from '../core/util.js';
import { Paper } from '../render/paper.js';
import { Unfall } from '../render/unfall.js';
import { tear } from './foldform.js';
import { K } from './kinds.js';

const MOST = 14, FALL = 7;
// The turn that brings the front of the ball (its +y) to look along d, rolled by a.
export const facing = (d, a = 0) => { const l = Math.hypot(...d) || 1, x = d[0] / l, y = d[1] / l, z = d[2] / l; let q = y < -0.9999 ? [1, 0, 0, 0] : [z, 0, -x, 1 + y]; const n = Math.hypot(...q); q = q.map((v) => v / n); const s = Math.sin(a / 2), c = Math.cos(a / 2); return [q[0] * c - q[2] * s, q[1] * c + q[3] * s, q[2] * c + q[0] * s, q[3] * c - q[1] * s]; };

export class Windows {
  constructor(g) {
    this.g = g; this.list = []; this.k = 0; this.falls = []; this.torn = []; this.fly = this.last = null; this.idle = 0; this.paper = g.balls.paper = new Paper(g.engine, g.vol, g.world); this.unfall = new Unfall(g.engine);
    g.balls.stills = (P) => this.draw(P);
  }

  // p: where · r: how big · q: how it is turned (without it, it looks at the eye). Set list[i].dir to turn one of them towards something when it opens.
  // still: without a sound, for those that split off from another one.
  add(p, r, q, still) {
    if (this.list.length >= MOST) return null; const { g } = this, c = g.engine.cam.position, n = this.list.length, o = { p: [...p], r, q: q || facing([c.x - p[0], c.y - p[1], c.z - p[2]], n * 0.35), t: g.clock, hour: (0.015 + n * 0.0745) % 1, seed: (n * 0.618 + 0.2) % 1, open: 0, dir: null, n, big: 0.05 };
    this.list.push(o); if (!still) g.sound.play('fold_leave', { p, v: 1, ref: 14, gap: 0.03 }); return o;
  }

  open(k) { this.k = clamp01(k); }
  // One of them sails to another place, slowly, on a wide bow, and grows or shrinks on its way. wait, sec: seconds
  glide(o, to, r, wait, sec, bow = 0) { o.go = { from: [...o.p], to, r0: o.r, r, t: -wait, sec, bow, h0: o.hour, h: (o.day ?? o.hour) + (o.day < o.hour ? 1 : 0) }; }
  sail(dt) { for (const o of this.list) { const q = o.go; if (!q || q.t >= q.sec) continue; q.t += dt; const u = clamp01(q.t / q.sec), e = u * u * u * (u * (u * 6 - 15) + 10); for (let i = 0; i < 3; i++) o.p[i] = lerp(q.from[i], q.to[i], e); o.p[1] += Math.sin(e * Math.PI) * q.bow; o.r = lerp(q.r0, q.r, e); o.hour = lerp(q.h0, q.h, e) % 1; } } // and time runs in it until it has found its hour
  // In the great blow they do not fall any more: they fold shut and are gone, all at once.
  shut() { for (const o of this.list) this.falls.push({ ...o, k: o.open, t: 0, v: 0, wait: 9, quick: true }); this.list.length = 0; this.k = 0; }
  // They close, lose their hold on the air and come down as the ordinary snow they are made of.
  let() { for (const o of this.list) this.falls.push({ ...o, k: o.open, t: 0, v: 0, wait: o.n * 0.045 }); this.list.length = 0; this.k = 0; }
  clear() { this.list.length = this.falls.length = this.torn.length = 0; this.k = 0; this.fly = this.last = null; this.idle = 0; this.unfall.clear(); }

  update(dt, L) {
    const { g } = this, H = g.impacts, now = g.clock, n = this.list.length;
    for (let i = this.torn.length - 1; i >= 0; i--) if (tear(g, this.torn[i], dt)) this.torn.splice(i, 1);
    // As long as the ball is in the air none of them may stand in front of it: there they stay as small as a pearl, and grow when it has gone on.
    const e = g.engine.cam.position; let fly = null; for (const b of g.balls.map.values()) if (b.b[12] === K.fold && b.x !== undefined) fly = b;
    this.sail(dt); const l = this.list, eye = l.map((o) => { const a = [o.p[0] - e.x, o.p[1] - e.y, o.p[2] - e.z], d = Math.hypot(...a) || 1; return [a[0] / d, a[1] / d, a[2] / d, d]; }), apart = (i, j) => (eye[i] && eye[j] ? Math.acos(Math.min(1, eye[i][0] * eye[j][0] + eye[i][1] * eye[j][1] + eye[i][2] * eye[j][2])) : 9);
    // Where it touches, it does not burst: it opens into the sheet it was folded from, and all of the sheet but one flake is gone.
    if (fly) this.fly = { p: [fly.x, fly.y, fly.z], r: fly.r, q: fly.q, seed: fly.seed }; else if (this.fly) { this.last = { ...this.fly, t: 0 }; this.fly = null; } if (this.last && (this.last.t += dt) > 0.62) this.last = null;
    // And if nothing comes of it, what hangs in the air comes down after a moment.
    this.idle = fly || this.last || !l.length || g.worldfold?.on ? 0 : this.idle + dt; if (this.idle > 1) { this.idle = 0; this.let(); return; }
    for (const o of l) {
      const i = l.indexOf(o); let to = clamp01(Math.max(0.12, (Math.min(apart(i, i - 1), apart(i, i + 1)) * (0.52 + this.k * 0.5) * eye[i][3]) / o.r)); // and seen along the string none of them stands in another
      if (fly) { const a = [o.p[0] - e.x, o.p[1] - e.y, o.p[2] - e.z], b = [fly.x - e.x, fly.y - e.y, fly.z - e.z], la = Math.hypot(...a), lb = Math.hypot(...b), s = Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb))), free = s - (fly.r / lb) * 1.08; if (la < lb) to = Math.min(to, clamp01(Math.max(0, (free * la) / o.r))); }
      o.big = damp(o.big, to, to < o.big ? 22 : 5 + 4 / (1 + o.n * 0.4), dt);
    }
    for (const o of this.list) { const u = clamp01((this.k * (1 + 0.4) - (0.4 * o.n) / Math.max(n - 1, 1))); o.open = smooth(0, 1, u); if (o.open > 0.02 && n < 9) { const c = o.hour > 0.5 ? [0.5, 0.8, 1.8] : [2.6, 1.9, 1.2]; L.push([o.p[0], o.p[1], o.p[2], 5, c[0] * o.open, c[1] * o.open, c[2] * o.open]); } }
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const o = this.falls[i]; o.t += dt; o.k = damp(o.k, 0, o.quick ? 22 : 9, dt); if (o.quick) { o.big = damp(o.big, 0, 13, dt); if (o.t > 0.45) this.falls.splice(i, 1); continue; } if (o.t < o.wait + 0.18) continue; o.v += FALL * dt; o.p[1] -= o.v * dt;
      if (o.t > o.wait + 0.5 || o.p[1] - o.r < H.floor(o.p[0], o.p[2])) { this.falls.splice(i, 1); g.shells.burst(o.p, { r: o.r, q: o.q, seed: o.seed, kind: K.snow, k: 1.1, life: 2.6, d: [0, -1, 0], heat: 0, floor: H.floor(o.p[0], o.p[2]) }); g.parts.burst(o.p[0], o.p[1], o.p[2], o.r * 0.5, { n: 0, lumps: 10, glints: 6 }); g.sound.play('poof', { p: o.p, v: 0.22, rate: 1.4, gap: 0.04 }); }
    }
  }

  draw(P) {
    const { g } = this, c = g.engine.cam.position, now = g.clock;
    for (const o of this.list) {
      if (o.big < 0.04) continue;
      const d = o.dir || [c.x - o.p[0], c.y - o.p[1], c.z - o.p[2]], w = o.open; let q = o.q; if (w > 0) { const f = facing(d, o.n * 0.35), s = q[0] * f[0] + q[1] * f[1] + q[2] * f[2] + q[3] * f[3] < 0 ? -1 : 1; q = q.map((v, i) => v * s * (1 - w) + f[i] * w); const l = Math.hypot(...q); q = q.map((v) => v / l); }
      P.add(o.p[0], o.p[1], o.p[2], o.r * o.big, q, { seed: o.seed, hour: o.hour, open: w, wide: 1.25 });
    }
    const s = this.last; if (s && s.q) {
      const k = 1 - smooth(0, 0.24, s.t), e = smooth(0.2, 0.62, s.t), F = g.worldfold?.on ? g.worldfold.flake.u.uAt.value : null, to = F ? [F.x, F.y, F.z] : s.p, m = e * e, f = facing([c.x - s.p[0], c.y - s.p[1], c.z - s.p[2]], 0), a = smooth(0, 0.3, s.t), h = s.q[0] * f[0] + s.q[1] * f[1] + s.q[2] * f[2] + s.q[3] * f[3] < 0 ? -1 : 1; let q = s.q.map((v, i) => v * h * (1 - a) + f[i] * a); const l = Math.hypot(...q); q = q.map((v) => v / l);
      P.add(lerp(s.p[0], to[0], m), lerp(s.p[1], to[1], m), lerp(s.p[2], to[2], m), lerp(s.r, F ? F.w : 0.1, e), q, { seed: s.seed, fold: k * 1.2, grown: 1 - 0.60 * smooth(0.16, 0.42, s.t) - 0.40 * smooth(0.42, 0.60, s.t), lit: k, wide: k });
    }
    for (const o of this.torn) P.add(o.x, o.y, o.z, o.r, o.q, { seed: o.seed, fold: o.fold, grown: o.grown, lit: o.lit });
    for (const o of this.falls) if (!o.quick || o.big > 0.3) P.add(o.p[0], o.p[1], o.p[2], o.r * o.big, o.q, { seed: o.seed, hour: o.hour, open: o.k, wide: 1.25 * (1 - smooth(0, 0.18, o.t - o.wait)), lit: 1 - smooth(0.05, 0.25, o.t - o.wait) });
  }
}
