// Watches what happens and knows when something was worth remembering (the list is in memories.js).
import { MAT, SHAPE } from '../world/build.js';
import { heightAt } from '../world/height.js';

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const FAST = 60 / 3.6, TOWER = [-52, -26];

export class Deeds {
  constructor(game) { this.g = game; this.fresh(); }
  // Also after a rest, when half of the valley is down already: only hats that are still on a head count.
  fresh() { this.kills = this.riding = this.tick = 0; this.trees = []; this.shot = this.swing = this.leap = null; this.rolled = new Map(); this.top = this.g.pl.y; this.hats = null; }

  done(id) { this.g.mem.deed(id); }
  hear(e) { this['on_' + e.e]?.(e); if (this.shot) this.arrive(e); }

  // A big one leaves the hands at p.
  thrown(p) { this.shot = { p, t: this.g.clock }; }
  arrive(e) {
    const s = this.shot, t = this.g.clock - s.t; if (t > 14 || t < -0.5) { this.shot = null; return; }
    if (t < 0.25 || !(e.r > 0.45) || !/^(burst|boom|thump|plow|iceHop|crater|freeze|shock|bossHit)$/.test(e.e)) return;
    if (Math.hypot(e.p[0] - s.p[0], e.p[2] - s.p[2]) >= 60) this.done('far'); this.shot = null;
  }

  on_perfect() { this.done('perfect'); }
  on_hurt() { this.kills = 0; }
  on_foeDead() { if (++this.kills >= 10) this.done('ten'); }
  on_shatter(e) { if (e.i === -1) this.done('glass'); }
  on_collapse(e) { if (e.n > 30) this.done('house'); }
  on_tree() { this.felled(); }
  felled() { const t = this.g.clock; this.trees = this.trees.filter((q) => t - q < 3 && q <= t); this.trees.push(t); if (this.trees.length >= 5) this.done('timber'); }
  on_foeStuck(e) {
    let id = null, d = 1e9; for (const o of this.g.balls.map.values()) { const q = Math.abs(near([o.x, o.y, o.z], e.p) - o.r); if (o.b[13] === 1 && q < d) { d = q; id = o.id; } } if (id === null) return;
    const n = (this.rolled.get(id) || 0) + 1; this.rolled.set(id, n); if (n >= 3) this.done('roll3');
  }
  on_hit(e) { if (e.on === MAT.bell) this.done('bell'); if (e.i >= 0 && this.g.world.shape[e.i] === SHAPE.hat) this.done('hat'); }
  on_bump(e) { if (e.m === MAT.bell && e.v > 2) this.done('bell'); }
  on_returned() { this.done('back'); }
  on_trickLand(e) { if (e.n >= 3) this.done('show'); }
  on_decoyBreak(e) { if (e.n >= 3) this.done('fooled'); }
  on_plow(e) { const { pl } = this.g; if (pl.ride && e.n >= 3 && Math.hypot(e.p[0] - pl.x, e.p[2] - pl.z) < e.r + 2) this.done('through'); }
  on_hook(e) { const { pl } = this.g; this.swing = e.k === 'foe' || e.k === 'ball' || e.zip ? null : [pl.x, pl.y, pl.z]; }
  on_unhook() { const s = this.swing; this.swing = null; if (s) this.flown = { p: s, t: this.g.clock }; }
  on_jump(e) { this.leap = e.skate ? e.p : null; }
  on_land(e) {
    if (this.leap && Math.hypot(e.p[0] - this.leap[0], e.p[2] - this.leap[2]) >= 12) this.done('leap'); this.leap = null; this.fly(e.p); if (this.top - e.p[1] >= 15 && !this.g.pl.down) this.done('fall');
  }
  on_diveHit(e) { this.fly(e.p); this.leap = null; }
  // The way through the air from where the scarf took hold.
  fly(p) { const f = this.flown || (this.swing && { p: this.swing }); this.flown = null; if (f && Math.hypot(p[0] - f.p[0], p[2] - f.p[2]) >= 30) this.done('swing'); }

  // Told by the story: how many fires are out, and whether two went out one right after the other.
  fire(out, both) { this.done('fire1'); if (both) this.done('two'); if (out >= 3) this.done('half'); }

  update(dt) {
    const { g } = this, { pl } = g; if (!g.playing || g.paused) return;
    if (pl.ride && !pl.down) { this.riding += dt; if (this.riding >= 60) this.done('minute'); } else this.riding = 0;
    this.top = pl.ground || pl.ride ? pl.y : Math.max(this.top, pl.y); if (pl.ground) this.flown = null;
    this.tick += dt; if (this.tick < 0.2) return; this.tick = 0;
    if (pl.skate && g.speed >= FAST) this.done('fast');
    if (pl.ground && Math.hypot(pl.x - TOWER[0], pl.z - TOWER[1]) < 6 && pl.y - heightAt(g.world.H, pl.x, pl.z) > 9) this.done('tower');
    for (const o of g.balls.map.values()) if (o.b[13] >= 1 && o.r >= 2.5) this.done('big');
    // a hat that has left its head
    const w = g.world, st = g.blocks.state; if (!this.hats) { this.hats = []; for (let i = 0; i < w.count; i++) if (w.shape[i] === SHAPE.hat && st[i] === 0) this.hats.push(i); }
    for (const i of this.hats) if (st[i] !== 0) { this.done('hat'); this.hats = this.hats.filter((k) => st[k] === 0); break; }
  }
}
