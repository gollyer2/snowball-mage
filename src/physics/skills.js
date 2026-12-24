// What the mage has remembered, as far as bodies are concerned: running along walls, the scarf as a rope, coming down
// as a snowball, a snowman to be mistaken for, a coat that takes a blow, and all that can be done on top of a ball.
import { clamp, clamp01, lerp } from '../core/util.js';
import { floorAt, LAKE, STORM } from '../world/height.js';
import { ALL, B, DT, grp, T_DECOY } from './tags.js';

const ID = { x: 0, y: 0, z: 0, w: 1 };
const WALLS = grp(B.player, B.held | B.chunk);
const FOOT = B.ground | B.held | B.foe | B.boss | B.chunk | B.tree | B.loose;
const HOLD = 1.6;                                  // seconds a wall carries
export const TRICK = 0.5;                          // seconds the first trick of a jump takes; each one after it is quicker, so three fit into a good jump
const trickTime = (n) => TRICK * Math.max(0.62, 1 - 0.14 * n);
const HAND = 1.45;                                 // height of the hand that holds the scarf

const NONE = [0, 0, 0];

export class Skills {
  constructor(sim) { this.s = sim; this.probe = new sim.R.Ball(0.2); this.head = new sim.R.Ball(0.28); this.reset(); }

  reset() {
    this.wall = null; this.wallN = null; this.wallT = 0; this.wallNo = -9; this.hook = null; this.slide = null; this.dive = null; this.top = -1e9;
    this.rode = false; this.coat = 1; this.decoy = null; this.decoyT = 0; this.guard = 1; this.trick = null; this.early = []; this.tapped = -9;
  }

  // -------------------------------------------------------------------------------------------- orders

  order(c) {
    const { s } = this, p = s.pl;
    switch (c.t) {
      case 'hook': if (p.up.hook && !p.down) this.grab(c); return true;
      case 'unhook': this.loose(); return true;
      case 'dive': this.drop(c); return true;
      case 'decoy': if (p.up.decoy && this.decoyT <= 0 && !p.down) this.leave(c.yaw || 0); return true;
      case 'catch': this.caught(c.id); return true;
      case 'trick': if (p.up.trick && p.ride && !p.ride.dead && (p.ride.air > 0.12 || p.ride.leapt)) this.turn(c.k); return true;
      default: return false;
    }
  }

  // ------------------------------------------------------------------------------------- once every step

  step() {
    const { s } = this, p = s.pl, on = !!p.ride && !p.ride.dead;
    if (on !== this.rode) { this.rode = on; p.col.setCollisionGroups(grp(B.player, on ? FOOT : FOOT | B.ball)); } // the rider does not hold down what carries them
    if (p.up.coat) this.coat = Math.min(1, this.coat + DT / (s.boss ? 22 : 10));
    if (p.up.guard) this.guard = Math.min(1, this.guard + DT / 9);
    this.decoyT = Math.max(0, this.decoyT - DT);
    if (p.ground || p.ride) { this.top = p.y; if (p.ground) { this.wallT = 0; this.wallN = null; } } else this.top = Math.max(this.top, p.y);
    if (this.decoy) this.stand();
    if (this.hook?.k === 'foe') this.reel();
    if (p.ride && !p.ride.dead) { this.shield(p.ride); this.spin(p.ride); } else { this.trick = null; this.early = []; }
    if (p.down) { this.wall = null; this.dive = null; this.letGo(); }
  }

  // Moves the mage where legs do not: true when one of these has the say.
  move(i, mx, mz, l) {
    const { s } = this, p = s.pl;
    if (p.dash > 0 || p.down) { if (this.wall) this.off(); if (this.dive) this.dive = null; this.slide = null; if (this.hook && this.hook.k !== 'foe' && (p.down || !this.hook.late)) this.letGo(); return false; }
    if (this.hook) this.hook.late = false;
    if (this.dive) return this.fall(i);
    if (this.hook && this.hook.k !== 'foe') return this.swing(i, mx, mz, l);
    if (this.slide && this.slip(i, mx, mz, l)) return true;
    if (p.up.wall) return this.run(i, mx, mz, l);
    return false;
  }

  // --------------------------------------------------------------------------------------- along a wall

  feel(dx, dz, h, reach) {
    const p = this.s.pl, q = this.s.world.castShape({ x: p.x, y: p.y + h, z: p.z }, ID, { x: dx, y: 0, z: dz }, this.probe, 0, reach, true, undefined, WALLS);
    if (!q || Math.abs(q.normal1.y) > 0.45) return null;
    let x = q.normal1.x, z = q.normal1.z; const e = Math.hypot(x, z) || 1; x /= e; z /= e;
    if (x * dx + z * dz > 0) { x = -x; z = -z; }
    return { x, z, d: q.time_of_impact, tag: this.s.tags.get(q.collider.handle) };
  }

  // The wall within reach: where the keys push, then to both sides of the way.
  beside(mx, mz, l) {
    const p = this.s.pl, v = Math.hypot(p.vx, p.vz), L = [];
    if (l > 0.1) L.push([mx / l, mz / l]);
    if (v > 1.5) { const x = p.vx / v, z = p.vz / v; L.push([-z, x], [z, -x], [x, z]); }
    let best = null; for (const [x, z] of L) { const q = this.feel(x, z, 0.95, 0.46); if (q && (!best || q.d < best.d - 0.02)) best = q; }
    return best;
  }

  run(i, mx, mz, l) {
    const { s } = this, p = s.pl;
    if (this.wall) return this.along(i, mx, mz, l);
    if (p.ground || p.air < 0.07 || l < 0.1 || p.glide || i.carry > 0.8 || this.wallT >= HOLD) return false;
    const q = this.beside(mx, mz, l); if (!q) return false;
    const same = this.wallN && this.wallN.x * q.x + this.wallN.z * q.z > 0.7;
    if (same && s.time - this.wallNo < 0.5) return false;
    const x = mx / l, z = mz / l, into = -(x * q.x + z * q.z); if (into < -0.2) return false;
    if (!same) this.wallT = 0;
    const tx = -q.z, tz = q.x, way = p.vx * tx + p.vz * tz + (x * tx + z * tz) * 4, side = way >= 0 ? 1 : -1, up = into > 0.86 && Math.abs(p.vx * tx + p.vz * tz) < 7;
    if (!up && Math.abs(way) < 4.5) return false;
    if (up && p.vy < -13) return false; // too late to find a hold
    this.wall = { n: q, side, up, t: 0, lost: 0, s: Math.max(8.5, Math.abs(p.vx * tx + p.vz * tz)), out: 0 }; this.wallN = q;
    p.vy = up ? Math.max(p.vy, 8.2) : clamp(p.vy, 3.4, 5.6); p.jumps = 1; p.dashes = p.up.dashes;
    s.ev.push({ e: 'wall', p: [p.x, p.y, p.z], n: [q.x, 0, q.z], up: up ? 1 : 0, d: [tx * side, tz * side], v: this.wall.s });
    return this.along(i, mx, mz, l);
  }

  along(i, mx, mz, l) {
    const { s } = this, p = s.pl, w = this.wall; w.t += DT; this.wallT += DT;
    if (i.jump) { // off it, with the whole leg
      i.jump = 0; const n = w.n, tx = -n.z * w.side, tz = n.x * w.side, k = w.up ? 0 : w.s * 0.86;
      let ox = n.x * 8, oz = n.z * 8; if (l > 0.1 && mx * n.x + mz * n.z > 0) { ox = lerp(ox, (mx / l) * 9, 0.5); oz = lerp(oz, (mz / l) * 9, 0.5); }
      p.vx = tx * k + ox; p.vz = tz * k + oz; p.vy = 9.6; p.jumps = 1; p.air = 0.13; this.wallNo = s.time; this.wall = null;
      s.ev.push({ e: 'wallJump', p: [p.x, p.y, p.z], n: [n.x, 0, n.z], d: [p.vx, p.vz] }); this.top = p.y; return true;
    }
    if (p.ground) { this.off(); return false; }
    // the next piece of the same wall may stand a little differently
    const q = this.feel(-w.n.x, -w.n.z, 0.95, 0.75), low = q ? null : this.feel(-w.n.x, -w.n.z, 0.15, 0.75);
    if (q) { const x = lerp(w.n.x, q.x, 0.35), z = lerp(w.n.z, q.z, 0.35), e = Math.hypot(x, z) || 1; w.n.x = x / e; w.n.z = z / e; w.lost = 0; w.tag = q.tag; } else if (!low) w.lost += DT;
    const n = w.n, tx = -n.z * w.side, tz = n.x * w.side;
    if (w.up) return this.climb(i, mx, mz, l, q, low);
    if (w.lost > 0.13 || this.wallT > HOLD || l < 0.1 || (mx * n.x + mz * n.z) / l > 0.55) { this.off(); return false; }
    const top = (i.sprint ? 13.5 : 11) * p.up.speed; w.s += w.s < top ? Math.min(24 * DT, top - w.s) : -2.5 * DT;
    p.vx = tx * w.s - n.x * 2.2; p.vz = tz * w.s - n.z * 2.2; p.vy -= 5.6 * DT; p.dashes = p.up.dashes; p.air = Math.max(p.air, 0.2);
    return true;
  }

  // Straight up. Where the roof stands out over the wall: out from under it, and round its edge.
  climb(i, mx, mz, l, q, low) {
    const { s } = this, p = s.pl, w = this.wall, n = w.n;
    if (w.over) {
      w.over -= DT; const k = 1 - clamp01(w.over / 0.36); p.vx = -n.x * 7.5 * k; p.vz = -n.z * 7.5 * k; p.vy -= 13 * DT;
      if (w.over <= 0) this.off(); return true;
    }
    if (l < 0.1 || -(mx * n.x + mz * n.z) / l < 0.4) { this.off(); return false; }
    const head = s.world.castShape({ x: p.x, y: p.y + 1.2, z: p.z }, ID, { x: 0, y: 1, z: 0 }, this.head, 0, 0.55, true, undefined, WALLS);
    if (head && w.out < 0.42) { w.out += DT; p.vx = n.x * 5.2; p.vz = n.z * 5.2; p.vy = 1.2; return true; }
    if (w.out > 0 && !head) { w.over = 0.36; p.vy = 9.2; p.vx = p.vz = 0; s.ev.push({ e: 'wallTop', p: [p.x, p.y, p.z], n: [n.x, 0, n.z], out: 1 }); return true; }
    if (!q && !low) { w.over = 0.3; p.vy = 5.2; s.ev.push({ e: 'wallTop', p: [p.x, p.y, p.z], n: [n.x, 0, n.z], out: 0 }); return true; }
    const T = 0.82; if (w.t > T || head) { this.wallT = HOLD; this.off(); p.vx = n.x * 2.5; p.vz = n.z * 2.5; return true; }
    p.vy = lerp(9.4, 5.2, w.t / T); p.vx = -n.x * 2.4; p.vz = -n.z * 2.4; p.air = Math.max(p.air, 0.2); return true;
  }

  off() { const p = this.s.pl; this.wallNo = this.s.time; this.wall = null; this.s.ev.push({ e: 'wallOff', p: [p.x, p.y, p.z] }); }

  // ----------------------------------------------------------------------------------- the scarf as rope

  // c: { k: 'point' | 'foe' | 'ball' | 'boss', id, i (block it holds on to), x, y, z, n (which way it looks there) }
  // Whatever it was meant for may be gone by now: then it is the place that counts. It never takes hold of nothing.
  grab(c) {
    const { s } = this, p = s.pl; this.hook = null; this.slide = null;
    const h = { k: c.k, t: 0, x: c.x, y: c.y, z: c.z, id: c.id, i: c.i ?? -1, slack: 0, overs: 0, up: 0, tall: 0, back: 0 };
    if (h.k === 'foe') {
      const f = s.foes.find((q) => q.id === c.id && q.body); if (f) { h.x = f.x; h.y = f.y + 0.5; h.z = f.z; }
      if (!f || s.stopT > 0) this.place(h); // nothing can be pulled while time stands still: the mage goes there instead
      else { if (f.state === 'climb') s.letLoose(f, 2); h.o = f; if (f.state !== 'frozen') { f.state = 'dizzy'; f.t = -1.2; } }
    }
    if (h.k !== 'foe') {
      if (h.k === 'ball') { h.o = s.balls.find((q) => q.id === c.id && !q.dead); if (!h.o || h.o === p.ride) this.place(h); else this.anchor(h); }
      if (h.k === 'boss') { if (!s.boss) this.place(h); else { const a = s.boss.p, k = (h.part = c.id) * 4; h.ox = c.x - a[k]; h.oy = c.y - a[k + 1]; h.oz = c.z - a[k + 2]; } }
      if (h.i >= 0) { h.st = s.st[h.i]; const o = h.i * 7; h.ox = c.x - s.pos[o]; h.oy = c.y - s.pos[o + 1]; h.oz = c.z - s.pos[o + 2]; h.at = [c.x, c.y, c.z]; }
      if (p.ride) { p.ride.born = s.time; p.ride = null; p.vy = 6; s.ev.push({ e: 'dismount' }); }
      const dx = h.x - p.x, dy = h.y - p.y - HAND, dz = h.z - p.z, d = Math.hypot(dx, dy, dz) + 0.01, e = Math.asin(clamp(dy / d, -1, 1)); h.len = h.d0 = d;
      h.snow = h.k === 'point' && h.i < 0 && h.y < floorAt(s.H, h.x, h.z) + 0.7;            // the ground itself
      h.top = h.snow || (h.k === 'point' && h.i >= 0 && (c.n?.[1] ?? 0) > 0.45);             // something to stand on
      // High up on a wall or in a tree it is a swing. Everything else: straight there; and what is close by, with one hop.
      h.hop = h.k !== 'ball' && Math.hypot(dx, h.y - p.y - (h.top ? 0 : 0.8), dz) < 3.3 && dy < 1.6; h.zip = h.hop || h.top || h.k === 'ball' || e < 0.2 || e > 1.0 || dy < 3;
      if (p.ground) { p.vy = Math.max(p.vy, h.snow ? 1.2 : h.zip ? 3 : 7.5); p.ground = false; p.air = 0.13; }
      h.late = p.dash > 0; this.wall = null; this.dive = null; // out of a snow step: when that is over
    }
    this.hook = h; s.ev.push({ e: 'hook', p: [h.x, h.y, h.z], k: h.k, zip: h.zip ? 1 : 0, i: h.i });
  }
  // From now on it is a place, and nothing that could get lost.
  place(h) { h.k = 'point'; h.i = -1; h.o = null; }

  letGo(hop, slide) {
    const { s } = this, h = this.hook, p = s.pl; if (!h) return; this.hook = null;
    if (h.k !== 'foe' && !p.ride && !p.down) { p.jumps = 1; const v = Math.hypot(p.vx, p.vz); if (!hop && !h.zip) { const k = v > 1 ? Math.min(1.12, 27 / v) : 1; p.vx *= k; p.vz *= k; if (p.vy > -4) p.vy = Math.min(p.vy + 3, 13); } else if (v > 23) { p.vx *= 23 / v; p.vz *= 23 / v; } }
    this.top = p.y; s.ev.push({ e: 'unhook', p: [p.x, p.y, p.z], v: [p.vx, p.vy, p.vz], k: h.k, zip: h.zip ? 1 : 0, slide: slide ? 1 : 0 });
  }
  // The key is up, sooner or later: a pull still gets the mage there, one press, one pull. Only out of a swing he lets go of himself.
  loose() { const h = this.hook; if (!h) return; if (h.k === 'foe' || h.zip || h.t < 0.62) h.tap = true; else this.letGo(); }

  // Where it holds on now. What breaks, flies off or vanishes leaves its place behind.
  anchor(h) {
    const { s } = this;
    if (h.k === 'ball') { const b = h.o; if (b.dead) return this.place(h); h.x = b.x; h.y = b.y + b.r * 0.6; h.z = b.z; return; }
    if (h.k === 'boss') { if (!s.boss) return this.place(h); const a = s.boss.p, k = h.part * 4; h.x = a[k] + h.ox; h.y = a[k + 1] + h.oy; h.z = a[k + 2] + h.oz; return; }
    if (h.i < 0) return;
    const o = h.i * 7, x = s.pos[o] + h.ox, y = s.pos[o + 1] + h.oy, z = s.pos[o + 2] + h.oz, a = h.at;
    if ((s.st[h.i] !== h.st && s.st[h.i] !== 2) || !(Math.hypot(x - a[0], y - a[1], z - a[2]) < 3)) return this.place(h);
    h.x = x; h.y = y; h.z = z;
  }

  swing(i, mx, mz, l) {
    const { s } = this, p = s.pl, h = this.hook; h.t += DT; this.anchor(h);
    const hand = p.y + HAND, dx = h.x - p.x, dy = h.y - hand, dz = h.z - p.z, d = Math.hypot(dx, dy, dz) + 1e-3;
    if (i.jump) { i.jump = 0; p.vy = Math.max(p.vy, 0) * 0.6 + 8.9; this.letGo(true); s.ev.push({ e: 'jump2', p: [p.x, p.y, p.z], d: [p.vx, p.vz] }); return true; }
    if (h.hop) return this.hopTo(h, l);
    if (h.t < 0.1) { p.vy -= 12 * DT; return true; } // it is still on its way
    if (h.k === 'ball') {
      const near = h.o.r + 1.3, v = 28, a = 0.3;
      if (d < near || h.t > 1.7 || h.slack > 5) {
        if (d < near + 3) { const b = h.o; this.hook = null; p.ride = b; b.still = 0; b.wave = false; s.ev.push({ e: 'ride', r: b.r, from: [p.x, p.y, p.z] }, { e: 'unhook', p: [p.x, p.y, p.z], v: [0, 0, 0], k: 'ball', zip: 1 }); return true; }
        const f = Math.hypot(dx, dz) + 0.1; p.vx = (dx / f) * 6.5; p.vz = (dz / f) * 6.5; p.vy = 8.2; this.letGo(true); return true;
      }
      const b = h.o, k = s.stopT > 0 ? 0 : 1; p.vx = lerp(p.vx, (dx / d) * v + k * (b.vx || 0), a); p.vy = lerp(p.vy, (dy / d) * v + 1.5 + k * (b.vy || 0), a); p.vz = lerp(p.vz, (dz / d) * v + k * (b.vz || 0), a);
      p.air = Math.max(p.air, 0.2); return true;
    }
    if (h.zip) return this.pull(h, d);
    if (h.tap && h.t > 0.62) { this.letGo(); return false; }
    if (h.slack > 7) { h.slack = 0; h.zip = true; return this.pull(h, d); } // a ceiling in between: round it, instead of hanging there
    // A weight on a rope that is hauled in, hard at first.
    if (h.t > 0.35 && (p.ground || p.y + 1 > h.y)) { this.letGo(); return false; }
    h.len = Math.max(2.6, Math.min(h.len, d + 0.3) - (h.t < 0.45 ? 11 : 2.6) * DT);
    // it does not let the feet touch the ground: hauled in, and lifted over it
    const low = p.y - floorAt(s.H, p.x, p.z); if (low < 2.2 && p.vy < 3) { const k = clamp01((2.2 - low) / 1.6); h.len = Math.max(2.6, h.len - 14 * k * DT); p.vy += 46 * k * DT; }
    p.vy -= 19 * DT; if (l > 0.1) { p.vx += mx * 13 * DT; p.vz += mz * 13 * DT; } else if (h.t < 0.5) { const f = Math.hypot(dx, dz) + 0.1; p.vx += (dx / f) * 10 * DT; p.vz += (dz / f) * 10 * DT; }
    const x = p.x + p.vx * DT - h.x, y = hand + p.vy * DT - h.y, z = p.z + p.vz * DT - h.z, e = Math.hypot(x, y, z);
    if (e > h.len) { const k = h.len / e; p.vx = (h.x + x * k - p.x) / DT; p.vy = (h.y + y * k - hand) / DT; p.vz = (h.z + z * k - p.z) / DT; }
    const v = Math.hypot(p.vx, p.vy, p.vz); if (v > 27) { const k = 27 / v; p.vx *= k; p.vy *= k; p.vz *= k; }
    p.air = Math.max(p.air, 0.2); return true;
  }

  // What is within a few steps: one quick light leap that comes down exactly there.
  hopTo(h, l) {
    const { s } = this, p = s.pl, G = 25; if (h.t < 0.06) { p.vy = Math.max(p.vy, 0); return true; }
    if (!h.go) {
      const f = Math.hypot(h.x - p.x, h.z - p.z) + 1e-3, short = h.top ? 0 : 0.55, k = Math.max(0, f - short) / f, x = (h.x - p.x) * k, z = (h.z - p.z) * k, y = Math.max(h.top ? h.y + 0.08 : h.y - 1.2, floorAt(s.H, p.x + x, p.z + z)) - p.y; h.T = clamp(0.2 + 0.045 * f + 0.05 * Math.max(0, y), 0.24, 0.42); h.go = h.t;
      p.vx = x / h.T; p.vz = z / h.T; p.vy = y / h.T + 0.5 * G * h.T;
    } else p.vy -= G * DT;
    p.air = Math.max(p.air, 0.2); const t = h.t - h.go; if (t < h.T && !(t > 0.12 && p.ground)) return true;
    p.vy = Math.min(p.vy, 4); if (l < 0.1) { p.vx *= 0.55; p.vz *= 0.55; } this.letGo(true); return true;
  }

  // Hauled straight there, fast, and low over the snow: he comes in flat, never into the ground, and is let go at full speed.
  pull(h, d) {
    const { s } = this, p = s.pl, H = s.H, dx = h.x - p.x, dz = h.z - p.z, f = Math.hypot(dx, dz) + 1e-3, v = clamp(18 + h.d0 * 0.5, 21, 35), ux = dx / f, uz = dz / f, fl = floorAt(H, p.x, p.z);
    if (!h.way) { h.way = [ux, uz]; h.near = 1e9; } if (d < h.near - 0.25 || h.up > 0 || h.round || h.back > 0) { h.near = d; h.nearT = h.t; } // gets no nearer: that is near enough
    const past = dx * h.way[0] + dz * h.way[1] < 0.3 && f < 4;
    // the feet, not the hand, get to what can be stood on; to a wall it is the hand
    const ty = h.top ? Math.max(h.y, floorAt(H, h.x, h.z)) + 0.12 : Math.max(h.y - HAND, floorAt(H, h.x, h.z) + 0.15), dy = ty - p.y, rim = Math.hypot(p.x, p.z) > STORM.turn - 0.5 && p.x * ux + p.z * uz > 0;
    const there = h.top ? (f < 1.5 || past) && Math.abs(dy) < 1.1 : d < 1.7 || (f < 1.45 && Math.abs(dy) < 1.2) || (h.slack > 2 && f < 2.6 && Math.abs(dy) < 1.6);
    if (there || rim || h.overs > 5 || h.t - h.nearT > 0.6 || h.t > 0.7 + (h.d0 / v) * 1.6 + h.overs * 0.2 + h.tall) {
      if (h.top && there) { const m = Math.hypot(p.vx, p.vz), q = h.snow ? clamp(m, 7, 21) : Math.min(m, 8), [wx, wz] = m > 4 ? [p.vx / m, p.vz / m] : h.way; if (f > 1 || m > 4) { p.vx = wx * q; p.vz = wz * q; } p.vy = Math.min(p.vy, 0); this.slide = h.snow && q > 7.5 ? { t: 0, off: 0 } : null; this.letGo(true, !!this.slide); return true; }
      const low = h.y - p.y < 1.3, q = f < 0.35 ? 0 : low ? 11 : 6.5; p.vx = ux * q; p.vz = uz * q; p.vy = low ? 6.2 : 8.2; this.letGo(true); return true;
    }
    p.air = Math.max(p.air, 0.2);
    // Something stands in the way: round it where there is room, else up along it, and out from under what juts out.
    if (h.slack > 3 || (h.t - h.nearT > 0.28 && !h.round && h.up <= 0 && h.back <= 0)) { h.slack = 0; h.overs++; h.nearT = h.t; h.round = null; if (h.up > 0) { h.up = 0; h.back = 0.14; } else if (h.overs === (dy > 1.2 ? 2 : 1) && (h.round = this.gap(ux, uz, h))) h.aside = clamp(h.round[2] / 20, 0.1, 0.3); else h.up = 0.2; }
    if (h.round) { h.aside -= DT; p.vx = h.round[0] * 20; p.vz = h.round[1] * 20; p.vy = lerp(p.vy, clamp((fl + 0.35 - p.y) * 9, -1, 9), 0.4); if (h.aside <= 0) h.round = null; return true; }
    if (h.back > 0) { h.back -= DT; p.vx = -ux * 7; p.vz = -uz * 7; p.vy = lerp(p.vy, -1, 0.3); if (h.back <= 0) h.up = 0.24; return true; }
    if (h.up > 0) { // to the very top of it, however high
      h.up -= DT; p.vx = ux * 4; p.vz = uz * 4; p.vy = 13; if (h.up < 0.04 && h.tall < 1.1 && s.world.castRay(new s.R.Ray({ x: p.x, y: p.y + 0.4, z: p.z }, { x: ux, y: 0, z: uz }), 1.3, true, undefined, WALLS)) { h.up += 0.08; h.tall += 0.08; } return true;
    }
    let y; if (h.top) y = clamp(dy / Math.max(0.12, (f - 4.5) / v), -v, v); else { const q = Math.hypot(f, dy); y = (dy / q) * v + 1; }
    // Over every rise of the ground before it comes, down with every slope, and over a fence without losing a step.
    const m = Math.max(Math.hypot(p.vx, p.vz), v * 0.4); let up = p.y < fl + 0.12 ? 1.5 : -99; for (const k of [0.07, 0.13, 0.2]) { const t = Math.min(m * k, f); up = Math.max(up, (floorAt(H, p.x + ux * t, p.z + uz * t) + 0.32 - p.y) / k); }
    if (f > 3) { const far = Math.min(m * 0.2, f - 1.5) + 0.5, bar = (e) => s.world.castRay(new s.R.Ray({ x: p.x, y: p.y + e, z: p.z }, { x: ux, y: 0, z: uz }), far, true, undefined, WALLS); if (bar(0.3) || bar(0.9)) { if (!bar(2.1)) up = Math.max(up, 9.5); } }
    y = clamp(Math.max(y, up), -v, v);
    const a = 0.32, w = Math.min(Math.sqrt(Math.max(v * v - y * y, v * v * (up > -90 && y === up ? 0.5 : 0.08))), f / 0.045);
    p.vx = lerp(p.vx, ux * w, a); p.vz = lerp(p.vz, uz * w, a);
    p.vy = lerp(p.vy, y, p.vy < 0 && y > p.vy ? 0.5 : a); return true;
  }

  // A way past what is straight ahead, as little out of the way as can be and always to the same side: [x, z, how far it is free]. Null: none.
  gap(ux, uz, h) {
    const { s } = this, p = s.pl, m = grp(B.player, B.held | B.chunk | B.boss | B.tree | B.ground), at = { x: p.x, y: p.y + 1, z: p.z }; let best = null, bs = 1.6;
    for (const a of [0.6, 1, 1.4, 1.75]) for (const e of h.hand ? [h.hand] : [1, -1]) { const c = Math.cos(a), q = Math.sin(a) * e, x = ux * c - uz * q, z = ux * q + uz * c, t = s.world.castShape(at, ID, { x, y: 0, z }, this.head, 0, 5, true, undefined, m), l = t ? t.time_of_impact - 0.35 : 5; if (l > bs) { bs = l + 0.9; best = [x, z, l, e]; } }
    if (best) h.hand = best[3]; return best;
  }

  // Let go of low over the snow, he slides on standing, as on skates: steered a little, and the keys take over whenever they want to.
  slip(i, mx, mz, l) {
    const p = this.s.pl, o = this.slide, v = Math.hypot(p.vx, p.vz); o.t += DT; o.off = p.ground ? 0 : o.off + 1;
    if (i.jump || p.ride || v < 7 || o.t > 1.2 || o.off > 7 || (p.ground && i.sprint && l > 0.1)) { this.slide = null; return false; }
    let x = p.vx / v, z = p.vz / v, along = 0; if (l > 0.1) { const wx = mx / l, wz = mz / l, dot = x * wx + z * wz, a = clamp(Math.atan2(x * wz - z * wx, dot), -3.2 * DT, 3.2 * DT), c = Math.cos(a), q = Math.sin(a), k = x; x = k * c - z * q; z = k * q + z * c; along = clamp01(dot); }
    const w = v - lerp(24, 10, along) * DT; p.vx = x * w; p.vz = z * w; p.vy = p.ground || p.y - floorAt(this.s.H, p.x, p.z) < 0.7 ? -2 - v * 0.55 : p.vy - 27 * DT; p.skate = true; return true;
  }

  // A cinderling at the end of it, on its way to the mage's feet.
  reel() {
    const { s } = this, h = this.hook, f = h.o, p = s.pl; h.t += DT;
    if (!f.body || f.state === 'dead' || h.t > 1.5) { this.letGo(); return; }
    h.x = f.x; h.y = f.y + 0.5; h.z = f.z; if (h.t < 0.1) return;
    const dx = p.x - f.x, dy = p.y + 0.4 - f.y, dz = p.z - f.z, d = Math.hypot(dx, dy, dz) + 0.01;
    if (d < 2.4) { f.body.setLinvel({ x: 0, y: 3.4, z: 0 }, true); if (f.state !== 'frozen') { f.state = 'dizzy'; f.t = -1.3; } s.ev.push({ e: 'hooked', p: [f.x, f.y + 0.5, f.z] }); this.letGo(); return; }
    f.body.setLinvel({ x: (dx / d) * 25, y: (dy / d) * 25 + 2.5, z: (dz / d) * 25 }, true);
  }

  // ------------------------------------------------------------------------------------ down as a snowball

  drop(c) {
    const { s } = this, p = s.pl; if (!p.up.dive || p.ground || p.ride || p.down || p.dash > 0 || this.dive) return;
    if (p.y - floorAt(s.H, p.x, p.z) < 1.4) return;
    this.wall = null; this.letGo(true); const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
    // never flatter than half the way down
    const f = Math.hypot(dx, dz) + 1e-3, a = clamp(Math.atan2(-dy, f), 0.72, 1.5); this.dive = { t: 0, x: (dx / f) * Math.cos(a), y: -Math.sin(a), z: (dz / f) * Math.cos(a), from: this.top, punch: 0 };
    s.ev.push({ e: 'dive', p: [p.x, p.y, p.z], d: [this.dive.x, this.dive.y, this.dive.z] });
  }

  fall(i) {
    const { s } = this, p = s.pl, d = this.dive; d.t += DT; i.jump = 0; p.inv = Math.max(p.inv, 0.12); p.air = Math.max(p.air, 0.2);
    if (d.t < 0.17) { p.vx *= 0.84; p.vz *= 0.84; p.vy = lerp(p.vy, 3.2, 0.3); d.from = Math.max(d.from, p.y); return true; }
    const v = Math.min(50, 18 + (d.t - 0.17) * 300); d.go = true; p.vx = d.x * v; p.vy = d.y * v; p.vz = d.z * v; d.v = v; if (d.t > 3.5) this.dive = null; return true;
  }

  // After the body has moved: m is how far it got.
  moved(m) {
    const { s } = this, p = s.pl;
    if (this.hook && this.hook.k !== 'foe') { const v = Math.hypot(p.vx, p.vy, p.vz) * DT; this.hook.slack = this.hook.t > 0.2 && Math.hypot(m.x, m.y, m.z) < v * 0.3 && (this.hook.zip || v > 2 * DT) ? this.hook.slack + 1 : 0; }
    const d = this.dive; if (!d?.go) return false;
    const want = d.v * DT, got = Math.hypot(m.x, m.y, m.z), ground = p.y < floorAt(s.H, p.x, p.z) + 0.45;
    if (got > want * 0.72 && !ground) return false;
    const h = Math.max(1, d.from - p.y);
    if (!ground && d.punch < 4) { // a roof is no reason to stop
      d.punch++; const n = s.blast(p.x + d.x * 0.6, p.y + 0.2, p.z + d.z * 0.6, 2.7, 5 + h * 0.35, { dir: [d.x * 0.5, -0.6, d.z * 0.5], noFoes: true, boss: 0, dust: true });
      s.ev.push({ e: 'divePunch', p: [p.x, p.y, p.z], n });
      if (n > 0) return false;
    }
    this.dive = null; const k = clamp01((h - 1.5) / 15), R = 4.2 + 5.2 * k, at = [p.x, p.y, p.z]; p.vx = p.vz = p.vy = 0; p.inv = Math.max(p.inv, 0.7); this.top = p.y;
    s.ev.push({ e: 'diveHit', p: at, r: R, h, k, d: [d.x, d.z], ice: p.y < LAKE.level + 0.4 ? 1 : 0 });
    s.blast(p.x, p.y + 0.5, p.z, R, 3.6 + 7 * k, { up: 1.05, dust: true, freeze: true, crater: ground ? 2.2 + 3.2 * k : 0, depth: 0.4 + 1.05 * k });
    for (const f of s.foes) { const x = f.x - p.x, z = f.z - p.z, q = Math.hypot(x, z); if (f.body && q > 0.1 && q < R * 1.5 && f.state !== 'climb') f.body.setLinvel({ x: (x / q) * (8 + 6 * k), y: 5 + 4 * k, z: (z / q) * (8 + 6 * k) }, true); }
    return true;
  }

  // ------------------------------------------------------------------------------------ a snowman, mistaken

  leave(yaw) {
    const { s } = this, p = s.pl, { R } = s, v = Math.hypot(p.vx, p.vz), c = Math.cos(yaw), n = Math.sin(yaw), a = v > 2.5 ? [(-p.vx / v) * 0.45 - c * 0.89, (-p.vz / v) * 0.45 + n * 0.89] : [-n * 0.62 - c * 0.78, -c * 0.62 + n * 0.78]; { const l = Math.hypot(a[0], a[1]) || 1; a[0] /= l; a[1] /= l; }
    // Always to the left, where the one who made it sees it: behind a runner, in front of someone who stands. Somewhere else where there is no room.
    const free = (x, z) => !s.world.castShape({ x: p.x, y: p.y + 0.9, z: p.z }, ID, { x, y: 0, z }, new R.Ball(0.45), 0, 1.5, true, undefined, grp(B.player, B.held | B.chunk | B.tree | B.ball));
    let d = a; for (const q of [a, [-a[1], a[0]], [a[1], -a[0]], [-a[0], -a[1]]]) if (free(q[0], q[1])) { d = q; break; }
    if (this.decoy) this.gone();
    const x = p.x + d[0] * 1.6, z = p.z + d[1] * 1.6, y = Math.max(p.y, floorAt(s.H, x, z)) + 0.05;
    const body = s.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + 0.86, z).lockRotations().setLinearDamping(1.5));
    const col = s.world.createCollider(R.ColliderDesc.capsule(0.4, 0.46).setDensity(3).setFriction(1).setCollisionGroups(grp(B.player, ALL & ~B.player & ~B.small)), body);
    s.tags.set(col.handle, T_DECOY);
    this.decoy = { body, col, x, y, z, yaw: v > 2.5 ? Math.atan2(-p.vx, -p.vz) : yaw, hp: 70, t: 0 }; this.decoyT = 14;
    s.ev.push({ e: 'decoy', p: [x, y, z], yaw: this.decoy.yaw });
  }

  stand() {
    const { s } = this, d = this.decoy, t = d.body.translation(s.q3); d.t += DT; d.x = t.x; d.y = t.y - 0.86; d.z = t.z;
    if (d.y < -25) { this.gone(); return; }
    if (d.t > 12) { this.break(); return; }
    for (const b of s.balls) if (!b.dead && b.r > 0.7 && Math.hypot(b.x - d.x, b.z - d.z) < b.r + 0.6 && Math.abs(b.y - d.y - 0.9) < b.r + 0.9) { this.break(); return; }
  }

  hit(n, dx = 0, dz = 0) {
    const { s } = this, d = this.decoy; if (!d || d.t < 0.25 || s.time < (d.inv || 0)) return; d.inv = s.time + 0.45; d.hp -= n;
    s.ev.push({ e: 'decoyHit', p: [d.x, d.y, d.z], hp: d.hp, d: [dx, dz] }); if (d.hp <= 0) s.fuses.push({ t: s.time, f: () => { if (this.decoy === d) this.break(); } });
  }

  // It was a snowball all along.
  break() {
    const { s } = this, d = this.decoy; this.gone(); let n = 0;
    for (const f of s.foes) { if (!f.body && f.state !== 'climb') continue; const x = f.x - d.x, z = f.z - d.z, q = Math.hypot(x, z); if (q > 6.2 || Math.abs(f.y - d.y) > 4) continue; s.freezeFoe(f, 3.6); if (f.state === 'frozen') { n++; f.body.setLinvel({ x: (x / (q + 0.1)) * 3, y: 2.5, z: (z / (q + 0.1)) * 3 }, true); } }
    s.blast(d.x, d.y + 0.8, d.z, 4.2, 2.4, { freeze: true, up: 0.8, noFoes: true });
    s.ev.push({ e: 'decoyBreak', p: [d.x, d.y, d.z], n, yaw: d.yaw });
  }
  gone() { const d = this.decoy, { s } = this; if (!d) return; s.tags.delete(d.col.handle); s.world.removeRigidBody(d.body); this.decoy = null; }

  // Whom a cinderling goes for.
  lure(f) { const d = this.decoy, p = this.s.pl; if (!d || d.t < 0.35) return p; const a = Math.hypot(d.x - f.x, d.z - f.z), b = Math.hypot(p.x - f.x, p.z - f.z); return a < 34 && a < b * 2.2 + 8 ? d : p; }

  // -------------------------------------------------------------------------------- what a blow meets first

  coated(dx, dz) {
    const { s } = this, p = s.pl; if (!p.up.coat || this.coat < 1) return false;
    this.coat = 0; p.inv = 0.8; let n = 0;
    for (const f of s.foes) { if (!f.body && f.state !== 'climb') continue; const x = f.x - p.x, z = f.z - p.z, q = Math.hypot(x, z); if (q > 3.4 || Math.abs(f.y - p.y) > 2.5) continue; s.freezeFoe(f, 2.2); if (f.state === 'frozen') { n++; f.body.setLinvel({ x: (x / (q + 0.1)) * 5, y: 3, z: (z / (q + 0.1)) * 5 }, true); } }
    s.ev.push({ e: 'coat', p: [p.x, p.y, p.z], d: [dx, dz], n }); return true;
  }

  // Out of the air with it, a moment before it hits.
  caught(id) {
    const { s } = this, p = s.pl, k = s.shots.findIndex((q) => q.id === id && q.own === 2); if (!p.up.catch || k < 0) return;
    const q = s.shots[k]; s.shots[k] = s.shots[s.shots.length - 1]; s.shots.pop(); p.inv = Math.max(p.inv, 0.45);
    s.ev.push({ e: 'caught', p: [q.x, q.y, q.z], v: [q.vx, q.vy, q.vz], r: q.r, from: q.from ?? -1, coal: q.coal || 0 });
  }

  // -------------------------------------------------------------------------------------------- on the ball

  // Space on a ball: it leaps, with whoever stands on it. In the air: off. Returns true when the ball has taken the jump.
  leap(b) {
    const { s } = this, p = s.pl; if (!p.up.hop) return false;
    const v = b.body.linvel(s.v3); if (b.air > 0.1 && !(Math.abs(v.y) < 0.8 && b.air > 0.3)) return false;
    const u = 8.6 + b.r * 0.5; b.body.setLinvel({ x: v.x, y: Math.max(v.y, 0) * 0.4 + u, z: v.z }, true); b.air = 0.02; b.leapt = true; b.flips = 0; this.trick = null; this.early = [];
    s.ev.push({ e: 'ballHop', p: [b.x, b.y - b.r, b.z], r: b.r, d: [v.x, v.z] }); return true;
  }

  // Tapped in the air. Two keys at once are one trick; whatever is tapped at the jump itself or while the mage still turns waits its turn, up to two of them.
  turn(k) {
    const t = this.trick, now = this.s.time; if (Math.abs(now - this.tapped) < 0.045) return; this.tapped = now;
    if (!t && !this.early.length && this.s.pl.ride.air > 0.12) { this.begin(k, []); return; }
    const q = t ? t.q : this.early; if (q.length < 2) q.push(k);
  }
  begin(k, q) {
    this.trick = { k, t: 0, T: trickTime(this.s.pl.ride?.flips || 0), q }; this.s.ev.push({ e: 'trick', k });
  }

  spin(b) {
    if (this.early.length) { const q = this.early; if (b.air > 0.12) { this.early = []; this.begin(q.shift(), q); } else if (Math.abs(this.s.time - this.tapped) > 0.3) this.early = []; }
    const t = this.trick; if (!t) return; t.t += DT; if (t.t < t.T) return;
    b.flips = (b.flips || 0) + 1; this.s.ev.push({ e: 'tricked', k: t.k, n: b.flips }); this.trick = null; if (t.q.length) this.begin(t.q.shift(), t.q);
  }

  // The ball is down again with the mage on it.
  landed(b, v) {
    const { s } = this, p = s.pl, t = this.trick, n = (b.flips || 0) + (t && t.t > t.T * 0.72 ? 1 : 0), bad = t && t.t <= t.T * 0.72; b.flips = 0; this.trick = null; this.early = [];
    if (b.leapt) { const k = clamp01(v / 16); s.blast(b.x, b.y - b.r + 0.3, b.z, b.r * 1.7 + 1.2, (0.5 + b.r * 0.55) * (0.5 + k), { up: 1.2, boss: 0 }); }
    b.leapt = false; if (!t && !n) return;
    if (bad) { p.ride = null; p.vx = b.vx * 0.8 + (s.r() - 0.5) * 3; p.vz = b.vz * 0.8 + (s.r() - 0.5) * 3; p.lift = 6.5; b.born = s.time; s.ev.push({ e: 'trickFail', p: [p.x, p.y, p.z] }); return; }
    const w = b.body.linvel(s.v3), q = Math.hypot(w.x, w.z) + 0.01, i = s.input, l = Math.hypot(i.mx, i.mz), x = l > 0.1 ? i.mx / l : w.x / q, z = l > 0.1 ? i.mz / l : w.z / q, up = 3.4 * Math.min(n, 5);
    b.body.setLinvel({ x: w.x + x * up, y: w.y, z: w.z + z * up }, true);
    if (b.r < b.max + 0.6) { b.r += 0.11 * n; b.col.setRadius(b.r); const c = b.body.translation(s.q3); b.body.setTranslation({ x: c.x, y: c.y + 0.11 * n, z: c.z }, true); }
    s.ev.push({ e: 'trickLand', p: [b.x, b.y, b.z], r: b.r, n });
  }

  // Snowballs that go round the rider, until something comes too close.
  shield(b) {
    const { s } = this, p = s.pl; if (!p.up.guard || this.guard < 1) return; const at = [];
    for (const f of s.foes) if (f.state === 'climb' && f.on === b && f.t > 0.18) at.push([f.x, f.y + 0.4, f.z]);
    for (const q of s.shots) if (q.own === 2) { const x = b.x - q.x, y = b.y - q.y, z = b.z - q.z, d = Math.hypot(x, y, z); if (d < b.r + 4 && x * q.vx + y * q.vy + z * q.vz > 0) at.push([q.x, q.y, q.z]); }
    if (!at.length) return; this.guard = 0; let n = 0;
    for (const f of s.foes.slice()) { const d = Math.hypot(f.x - b.x, f.y + 0.4 - b.y, f.z - b.z); if (!f.body || d > b.r + 4.2) continue; if (f.state === 'climb') s.letLoose(f, 12); s.hurtFoe(f, 12, (f.x - b.x) / (d + 0.1), (f.z - b.z) / (d + 0.1)); if (f.state !== 'dead') s.freezeFoe(f, 2); n++; }
    for (let k = s.shots.length - 1; k >= 0; k--) { const q = s.shots[k]; if (q.own === 2 && Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z) < b.r + 6.5) { at.push([q.x, q.y, q.z]); s.shots.splice(k, 1); s.ev.push({ e: 'melt', p: [q.x, q.y, q.z], r: 0.5 }); } }
    s.ev.push({ e: 'guard', p: [b.x, b.y, b.z], r: b.r, at: at.slice(0, 10), n });
  }

  // ---------------------------------------------------------------------------------- snowballs that bend

  // What a snowball flying from (x, y, z) that way would only just miss.
  almost(x, y, z, vx, vy, vz, wide, skip) {
    const { s } = this, v = Math.hypot(vx, vy, vz) + 1e-3, ux = vx / v, uy = vy / v, uz = vz / v; let best = null, bs = 1e9;
    const look = (ax, ay, az, r) => { const dx = ax - x, dy = ay - y, dz = az - z, t = dx * ux + dy * uy + dz * uz; if (t < 0.8 || t > 28) return; const m = Math.max(0, Math.hypot(dx - ux * t, dy - uy * t, dz - uz * t) - r); if (m > Math.min(wide, 0.7 + t * 0.3)) return; const q = t + m * 4; if (q < bs) { bs = q; best = [ax, ay, az]; } };
    for (const f of s.foes) if (f.body && f.state !== 'dead' && f !== skip) look(f.x, f.y + 0.42, f.z, 0.2);
    if (s.boss) { const a = s.boss.p; for (let k = 0; k < a.length; k += 4) look(a[k], a[k + 1], a[k + 2], a[k + 3] * 0.8); }
    return best;
  }

  // Where whoever a snowball is meant for is going to be when it gets there: [x, y, z, seconds, how big]. sp: how fast it comes nearer; flat:
  // measured along the ground. Null when they are gone, or have just hopped out of its way.
  meant(q, sp, flat) {
    const { s } = this; if (q.to === undefined || sp < 1) return null; const o = q.off || NONE, k = s.stopT > 0 ? 0 : 1; let x, y, z, r, vx, vy = 0, vz, up = false;
    if (q.to < 0) { const b = s.boss; if (!b) return null; const i = (q.part || 0) * 4; [x, y, z, r] = b.p.slice(i, i + 4); vx = (b.vx || 0) * k; vz = (b.vz || 0) * k; } else {
      const f = s.foes.find((e) => e.id === q.to); if (!f || !f.body || f.state === 'dead' || (f.saw === q.id && f.slip > s.time && !s.pl.up.curve)) return null;
      const v = f.body.linvel(); x = f.x; y = f.y + 0.42; z = f.z; r = 0.4; vx = v.x * k; vz = v.z * k; up = Math.abs(v.y) > 1.5; vy = up ? v.y * k : 0;
    }
    x += o[0]; y += o[1]; z += o[2]; let T = 0; for (let i = 0; i < 2; i++) T = Math.min(1.6, Math.hypot(x + vx * T - q.x, flat ? 0 : y - q.y, z + vz * T - q.z) / sp);
    return [x + vx * T, y + (up ? vy * T - 6.5 * T * T * k : 0), z + vz * T, T, r];
  }

  // Turns the way of a small one by no more than so much.
  bend(q, dt = DT) {
    const { s } = this, c1 = s.pl.up.curve; let to = null, w = 5.4;
    if (q.seek !== undefined) { w = 7; if (q.seek < 0) { if (s.boss) { const a = s.boss.p; let b = 1e9; for (let k = 0; k < a.length; k += 4) { const d = Math.hypot(a[k] - q.x, a[k + 1] - q.y, a[k + 2] - q.z); if (d < b) { b = d; to = [a[k], a[k + 1], a[k + 2]]; } } } } else { const f = s.foes.find((o) => o.id === q.seek && o.body); if (f) to = [f.x, f.y + 0.42, f.z]; } }
    if (!to) { const m = this.meant(q, Math.hypot(q.vx, q.vy, q.vz), false); if (m) { w = c1 || q.to < 0 ? 7 : 2.8; to = [m[0], m[1] + 0.5 * q.g * m[3] * m[3], m[2]]; } }
    if (!to) { if (!c1) return; to = this.almost(q.x, q.y, q.z, q.vx, q.vy, q.vz, 4.6); }
    if (!to) return;
    const v = Math.hypot(q.vx, q.vy, q.vz) + 1e-3, dx = to[0] - q.x, dy = to[1] - q.y, dz = to[2] - q.z, d = Math.hypot(dx, dy, dz) + 1e-3, c = clamp((q.vx * dx + q.vy * dy + q.vz * dz) / (v * d), -1, 1), a = Math.acos(c); if (a < 1e-3) return;
    if (a > 1 && !c1 && q.seek === undefined) { q.to = undefined; return; } // gone past
    const k = Math.min(1, (w * dt) / a), x = lerp(q.vx / v, dx / d, k), y = lerp(q.vy / v, dy / d, k), z = lerp(q.vz / v, dz / d, k), e = v / (Math.hypot(x, y, z) || 1); q.vx = x * e; q.vy = y * e; q.vz = z * e;
  }

  // The same for a big one, which has more of a mind of its own.
  lean(b, v) {
    const { s } = this, c1 = s.pl.up.curve; if (!b.hurled || b.wave || b.air < 0.05 || (!c1 && b.to === undefined)) return;
    const f = Math.hypot(v.x, v.z); if (f < 6) return; const x = v.x / f, z = v.z / f; let a = 0, up = 0, w = 1e9; const G2 = b.kind === 5 ? 0.75 : b.kind === 12 ? 0.45 : 6.5, him = b.to < 0, most = him ? 60 : c1 ? 32 : 17; // the stove is hard to miss
    // How far beside its way somebody stands, how far above or below, and how soon it gets there. One even curve takes it to them.
    const see = (X, Y, Z, r) => {
      const dx = X - b.x, dz = Z - b.z, t = dx * x + dz * z, m = dz * x - dx * z, T = t / f, q = t + Math.abs(m) * 3; if (t < 1.2 || t > (him ? 80 : 36) || q > w || Math.abs(m) - r > (him ? 3 + b.r + t * 0.6 : Math.min(4 + b.r, 1 + t * 0.42))) return;
      const h = Y + b.r * 0.35 - (b.y + v.y * T - G2 * T * T); if (Math.abs(h) > 3 + b.r + r + (him ? 9 : 0)) return; w = q; a = Math.abs(m) < r + b.r * 0.4 ? 0 : clamp((2.3 * m) / (T * T), -most, most); up = Math.abs(h) < r + b.r * 0.4 ? 0 : clamp((2.3 * h) / (T * T), -most, most * 0.5);
    };
    const m = this.meant(b, f, true); if (m) see(m[0], m[1], m[2], m[4] * 0.3);
    else if (c1) {
      for (const q of s.foes) if (q.body && q.state !== 'dead') see(q.x, q.y + 0.42, q.z, 0.2);
      if (s.boss) { const p = s.boss.p; for (let k = 0; k < p.length; k += 4) see(p[k], p[k + 1], p[k + 2], p[k + 3] * 0.8); }
    }
    if (!a && !up) return; v.x += -z * a * DT; v.z += x * a * DT; v.y += up * DT; const k = f / (Math.hypot(v.x, v.z) || 1); v.x *= k; v.z *= k; b.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  // What the picture has to know: 19 … 35 of the player's numbers.
  pack() {
    const w = this.wall, h = this.hook, d = this.dive, c = this.decoy, t = this.trick;
    return [w ? (w.up ? 2 : 1) : 0, w ? Math.atan2(w.n.x, w.n.z) : 0, h ? (h.k === 'foe' ? 3 : h.k === 'ball' ? 4 : h.zip ? 2 : 1) : 0, h ? h.x : 0, h ? h.y : 0, h ? h.z : 0, d ? (d.go ? 2 : 1) : 0,
      this.coat, this.decoyT / 14, this.guard, t ? t.k : 0, t ? clamp01(t.t / t.T) : 0, c ? Math.max(1, c.hp) : 0, c ? c.x : 0, c ? c.y : 0, c ? c.z : 0, c ? c.yaw : 0];
  }
}
