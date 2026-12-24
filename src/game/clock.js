// A snowball that hangs over the mage and holds time still, or spins backwards and takes time with it.
import { clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { S } from '../render/particles.js';
import { heightAt } from '../world/height.js';
import { K } from './kinds.js';

const GOLD = [5, 3.2, 1.1];

export class Clock {
  constructor(game) { this.g = game; this.clear(); }
  clear() { const X = this.g.balls?.extra; if (X && this.o) for (const o of [this.o, ...this.hours.map((h) => h.o)]) { const i = X.indexOf(o); if (i >= 0) X.splice(i, 1); } this.o = null; this.hours = []; this.how = null; }

  // Takes the ball out of the hands and lets it float up.
  toss(how, forge) {
    if (!forge.core || !forge.plan) return; // the hands have been emptied in between
    this.clear(); const c = forge.core, g = this.g;
    this.how = how; this.t = 0; this.a = 0; this.on = false; this.o = { x: c.x, y: c.y, z: c.z, r: forge.plan.kind === K.time ? Math.max(c.r, 0.5) : 0.6, q: c.q, kind: K.time, seed: c.seed, hot: 0.6, raw: 0 }; g.balls.extra.push(this.o); forge.clear();
    if (how === 'stop') for (let i = 0; i < 12; i++) { const o = { x: c.x, y: c.y, z: c.z, r: 0.01, q: [0, 0, 0, 1], kind: K.snow, seed: Math.random() }; g.balls.extra.push(o); this.hours.push({ o, i, fall: -1 }); }
  }

  // Time goes on: the ball breaks.
  end() {
    if (!this.o) return; const { g, o } = this, p = [o.x, o.y, o.z];
    g.shells.burst(p, { r: o.r, q: o.q, seed: o.seed, kind: K.time, k: 7, life: 3.2, d: [0, 0.4, 0], raw: 1, cool: 0.8, floor: g.pl.y }); g.fx.flash(p, [26, 17, 6], 16, 0.5);
    for (let i = 0; i < 70 * g.parts.quality; i++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, q = Math.sqrt(1 - e * e), v = 4 + Math.random() * 9; g.parts.dot(Math.random() < 0.5 ? S.spark : S.flake, p[0], p[1], p[2], Math.cos(a) * q * v, e * v, Math.sin(a) * q * v, 0.6 + Math.random() * 0.8, 0.03, 0.01, GOLD, { drag: 2.2, pull: 3, floor: -99 }); }
    this.clear();
  }

  update(dt) {
    const { g, o } = this; if (!o) return; this.t += dt; const pl = g.pl, live = this.how === 'stop' ? g.stopped : g.reversed;
    if (live) this.on = true; else if (this.on || this.t > 1.4) { this.end(); return; }
    const y = g.camera.yaw, up = smooth(0, 0.35, this.t), r0 = this.how === 'stop' ? 0.44 : 0.62, h = 3.35 + Math.sin(this.t * 1.7) * 0.05;
    o.r = damp(o.r, r0, 6, dt); o.x = damp(o.x, pl.x, lerp(4, 12, up), dt); o.z = damp(o.z, pl.z, lerp(4, 12, up), dt); o.y = damp(o.y, pl.y + h, 9, dt); o.hot = damp(o.hot, live ? 0.55 + 0.2 * Math.sin(this.t * 5) : 1.2, 5, dt);
    this.a += dt * (this.how === 'stop' ? 0.35 : -(3 + 11 * smooth(0, 0.7, this.t))); const s = Math.sin(this.a / 2), c = Math.cos(this.a / 2); o.q = [s * 0.28, s * 0.96, 0, c];
    if (this.how === 'stop') {
      // Twelve small ones around it like the hours of a clock. Every half second one of them falls.
      const left = Math.ceil(clamp01(1 - (this.t - 0.25) / 6) * 12);
      for (const q of this.hours) {
        const b = q.o, a = (q.i / 12) * TAU, R = 0.92 * smooth(0.1, 0.42, this.t) * (1 + 0.25 * Math.sin(Math.min(1, this.t / 0.5) * Math.PI)), u = Math.sin(a) * R, v = Math.cos(a) * R;
        if (q.fall < 0) { b.r = 0.085 * smooth(0.08, 0.3, this.t); b.x = o.x + Math.cos(y) * u; b.z = o.z - Math.sin(y) * u; b.y = o.y + v; if (11 - q.i >= left) { q.fall = 0; g.sound.play('ui_move', { v: 0.4, rate: 0.6, clear: true }); } } else if (b.r > 0) { q.fall += dt; b.y -= q.fall * 13 * dt; const gy = Math.max(heightAt(g.world.H, b.x, b.z), pl.ride ? -99 : pl.y - 0.5); if (b.y < gy + 0.05) { b.r = 0; g.snow.press(2, b.x, b.z, 0.16, 0.08, 0.03); g.sound.play('hit_snow', { v: 0.2, rate: 1.4, clear: true }); } }
      }
    } else if (Math.random() < dt * 90) { // what happened flows back into it
      const a = Math.random() * TAU, e = Math.random() * 1.6 - 0.8, D = 3 + Math.random() * 5, q = Math.sqrt(1 - e * e), T = 0.4 + Math.random() * 0.25, x = Math.cos(a) * q * D, z = Math.sin(a) * q * D, w = 6; g.parts.dot(Math.random() < 0.5 ? S.streak : S.flake, o.x + x, o.y + e * D, o.z + z, -x / T - (z / D) * w, -(e * D) / T, -z / T + (x / D) * w, T, 0.03, 0.01, Math.random() < 0.4 ? GOLD : [1.6, 1.7, 2], { drag: 0.01, pull: 0, floor: -99 });
    }
  }

  lamps(L) { const { o } = this; if (o) L.push([o.x, o.y, o.z, 9, 5 * (0.6 + o.hot), 3.3 * (0.6 + o.hot), 1.2 * (0.6 + o.hot)]); }
}
