// How the mage's own skills look and sound, and what their keys do. What comes of them is worked out by the simulation
// (src/physics/skills.js). Here the body takes its posture, the scarf flies, and the snow answers.
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, quatRot, smooth, TAU } from '../core/util.js';
import { FRONT, GLOW, WAVE } from '../render/blast.js';
import { C, P, S, WHITE } from '../render/particles.js';
import { Rope } from '../render/rope.js';
import { M } from '../render/shell.js';
import { Snowman } from '../render/snowman.js';
import { heightAt, LAKE, overLake, STORM } from '../world/height.js';
import { K } from './kinds.js';
import { Lock } from './lock.js';

const R = Math.random, r2 = (k) => (Math.random() - 0.5) * k, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SHINE = [1.9, 2.5, 3.2], PALE = [1.7, 1.9, 2.2], COLD = [1.6, 2.8, 4.2], WARM = [4.2, 1.7, 0.45], ICE = [0.55, 0.85, 1];
const USED = { wall: 'wall', hook: 'hook', dive: 'dive', caught: 'catch', decoy: 'decoy', ballHop: 'hop', trick: 'trick' };
const FLY = 0.1, BACK = 0.28, REACH = 38; // seconds the scarf needs to get there, and to come back · how far it goes
const SHELL = 1.05, PACK = 0.2;           // the ball round the mage: how thick, how long it takes to close
const HELD = 0.125;                       // the snowball beside the shoulder
const HAND = 1.45;                        // where the simulation holds the scarf, above the feet
export const TRICKS = [null, 'Front Flip', 'Back Flip', 'Left Spin', 'Right Spin', 'Handstand'];

const X = V(), Y = V(0, 1, 0), Z = V(), U = V(), F = V(), A = V(), B = V(), D = V(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion();
const arr = (q) => [q.x, q.y, q.z, q.w];
const ball = (r, kind = 0) => ({ x: 0, y: -99, z: 0, r, q: [0, 0, 0, 1], kind, seed: R(), hot: 0, raw: 0 });

export class Powers {
  constructor(game) {
    const e = game.engine, m = game.mage;
    this.g = game; this.p = game.parts; this.fx = game.fx; this.s = game.sound; this.cam = game.camera; this.m = m; this.b = game.blast;
    const rope = () => new Rope(e, m.a, game.terrain.uH); this.rope = rope(); this.tails = [rope(), rope()]; this.man = new Snowman(e, m.a, game.balls);
    this.left = m.b('HandL'); this.right = m.b('HandR'); this.grips = [[this.left, this.right], [this.left, null]];
    // Where the hand is that carries the whole body, on the scarf and upside down on a ball.
    const hand = (clip) => {
      const q = m.play[clip], v = [V(), V()]; if (!q) return V(0, 1.9, 0); for (const h of [q.up, q.low]) { h.time = 0; h.setEffectiveWeight(1); } m.a.mixer.update(0); m.root.updateMatrixWorld(true);
      [this.left, this.right].forEach((b, i) => m.root.worldToLocal(b.getWorldPosition(v[i]))); for (const h of [q.up, q.low]) h.setEffectiveWeight(0); return v[0].y > v[1].y ? v[0] : v[1];
    };
    this.reach = hand('Swing'); this.palm = hand('Hand');
    this.ring = Array.from({ length: 10 }, () => ({ ...ball(0.18), pop: 0 }));
    this.pose = { on: false, k: 0, clip: 'Idle', q: new THREE.Quaternion(), o: V(), t: null, v: 0 };
    this.feet = [{ h: 0, down: false }, { h: 0, down: false }]; this.fresh();
  }

  fresh() {
    this.rope.hide(); for (const t of this.tails) t.hide(); this.man.clear(); this.line = this.bomb = this.held = this.mark = this.near = null; this.third = { b: ball(HELD), k: 0, go: 0, back: 0 };
    for (const o of this.ring) { o.pop = 0; this.cut(o); } this.cut(this.third.b); this.pose.k = 0; this.pose.on = false; this.tilt = 0; this.sharp = 0; this.beat = { t: 0, n: 0, k: 0, on: 0 }; this.hp = 100; this.coat = 0; this.look = 0; this.turn = 0; this.spun = 0; this.last = -1; this.inside(false); this.gear(false);
  }

  has(id) { return this.g.mem.has(id); }
  add(o) { const E = this.g.balls.extra; if (!E.includes(o)) E.push(o); }
  cut(o) { const E = this.g.balls.extra, i = E.indexOf(o); if (i >= 0) E.splice(i, 1); }
  place(b) { b.getWorldPosition(A); return [A.x, A.y, A.z]; }
  // The left hand holds one end of the scarf, or both hands hold both.
  gear(on) { const s = this.m.scarf; if (s) s.grips = this.grips[on ? 1 : 0]; }
  get lift() { return this.line ? 1e-3 : 0; }
  inside(v) { this.m.hide(v); }
  hear(e) { this['on_' + e.e]?.(e); if (USED[e.e]) this.g.ui?.did?.(USED[e.e]); }

  // -------------------------------------------------------------------------------------------- the keys

  // The scarf: taken hold of something as long as the key is down. There is always something.
  grab() {
    const { g } = this; if (!this.has('hook') || g.pl.down) return;
    const { k, id, i = -1, p: [x, y, z], n } = this.find(); g.physics.send({ t: 'hook', k, id, i, x, y, z, n }); this.grip = n; this.pulling = true;
  }
  let() { if (this.pulling) { this.pulling = false; this.g.physics.send({ t: 'unhook' }); } }
  dive() { const { g } = this; if (!this.has('dive') || g.pl.ground || g.pl.ride || g.pl.down) return; const p = g.spells.aim().p; g.physics.send({ t: 'dive', x: p[0], y: p[1], z: p[2] }); }
  leave() { const { g } = this; if (!this.has('decoy') || g.pl.down) return; if (g.pl.decoyT > 0) { g.ui?.nudge?.('The next snowman is not ready yet.'); return; } g.physics.send({ t: 'decoy', yaw: g.camera.yaw }); }
  // In the air on a ball the keys that steer it turn the mage. True: it has been taken.
  tap(k) { const { pl, clock } = this.g, since = clock - this.jumped; if (!this.has('trick') || !pl.ride || !(pl.air > 0.1 || (since > -0.1 && since < 0.2))) return false; this.g.physics.send({ t: 'trick', k }); return true; }

  // A click: throws back what has been caught, or catches what is about to hit.
  click() {
    const { g } = this; if (this.held) { this.back(); return true; }
    if (!this.has('catch') || g.pl.down) return false; const q = this.near || this.coming(); if (!q) return false;
    g.physics.send({ t: 'catch', id: q.id }); return true;
  }
  // The shot that will hit within a moment.
  coming() {
    const { pl } = this.g, mx = pl.x, my = pl.y + 0.95, mz = pl.z; let best = null, bt = 0.4;
    for (const o of this.g.balls.map.values()) {
      const b = o.b; if (b[13] !== 0 || b[14] !== 2) continue; const dx = mx - o.x, dy = my - o.y, dz = mz - o.z, vx = b[9] - pl.vx, vy = b[10] - pl.vy * 0.5, vz = b[11] - pl.vz, v2 = vx * vx + vy * vy + vz * vz + 1e-3, t = (dx * vx + dy * vy + dz * vz) / v2; if (t < -0.02 || t > bt) continue;
      if (Math.hypot(dx - vx * t, dy - vy * t, dz - vz * t) < 1.15) { bt = t; best = o; }
    }
    return best;
  }
  back() {
    const { g } = this, h = this.held, s = g.spells; this.held = null; this.cut(h.b); g.mage.act('ThrowB'); s.plainT = -9;
    const from = this.place(this.left), a = s.aim().p, w = s.arc(from, a, 50, 5); g.balls.heir = { p: from, r: 0.25, q: h.b.q, seed: h.b.seed, kind: K.fire };
    g.physics.send({ t: 'shot', kind: K.fire, r: 0.45, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg: 2.5, g: 5, pierce: 0, split: 0, seek: h.from, pay: 'back' }); g.stats.thrown++;
    this.s.play('hurl', { v: 0.6, rate: 1.2 }); this.s.play('fire_whoosh', { v: 0.7, rate: 1.1 }); this.fx.wave(from, 2, 0.6, 0.3); this.fx.flash(from, [12, 5, 1.3], 8, 0.3); this.cam.kick = 1; this.cam.punch(2.4); g.react.puffAt(from, K.fire, w);
  }
  // What the next snowball is worth: more for whoever has just stepped out of the way of something.
  edge(from) {
    if (this.sharp <= 0) return 1; this.sharp = 0; this.s.play('perfect', { v: 0.35, rate: 1.5, clear: true }); this.fx.wave(from, 2.6, 0.8, 0.35); this.fx.flash(from, COLD, 9, 0.3);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, y = this.cam.yaw, c = Math.cos(a) * 5, s = Math.sin(a) * 5; this.p.dot(S.crystal, from[0], from[1], from[2], Math.cos(y) * c, s, -Math.sin(y) * c, 0.4, 0.10, 0.02, SHINE, { pull: 0, drag: 3.4 }); } return 2;
  }
  // The snowball that waits beside the mage goes the same way.
  follow(a) { const h = this.third; if (h.k > 0.9 && !h.go) { h.go = this.g.clock + 0.09; h.to = a; } }

  // --------------------------------------------------------------------------------- what the scarf could take

  // Always something, never null. What the eye rests on, if the scarf can reach it, whatever it is; only when it rests on nothing,
  // something close beside; and else the farthest place that way. The mark on the screen asks the same, so it is never wrong.
  find() {
    const { g } = this, { pl, camera: c } = g, e = g.engine.cam.position, [dx, dy, dz] = c.dir, hx = pl.x, hy = pl.y + HAND, hz = pl.z, s0 = Math.max(0, c.dist - 0.4), ox = e.x + dx * s0, oy = e.y + dy * s0, oz = e.z + dz * s0;
    // how far the line of sight stays within reach
    const wx = ox - hx, wy = oy - hy, wz = oz - hz, b = wx * dx + wy * dy + wz * dz, q = b * b - (wx * wx + wy * wy + wz * wz) + REACH * REACH, far = q > 0 ? Math.max(0.1, Math.sqrt(q) - b) : 0.1;
    const h = g.sight.cast(ox, oy, oz, dx, dy, dz, far, 0), i = h.i; let t = h.t, best = null, near = null, ns = 0.13;
    if (t < far - 1e-3) { const p = [ox + dx * t, oy + dy * t, oz + dz * t]; best = i >= 0 ? this.piece(i, p) : { k: 'point', i: -1, p, n: this.lie(p) }; }
    // Balls, enemies and the stove are round enough: on them, or just beside them.
    const look = (x, y, z, r, wide, f) => {
      const X = x - ox, Y_ = y - oy, Z_ = z - oz, u = X * dx + Y_ * dy + Z_ * dz; if (u < 0 || Math.hypot(x - hx, y - hy, z - hz) > REACH + r) return;
      const m = Math.sqrt(Math.max(0, X * X + Y_ * Y_ + Z_ * Z_ - u * u)); if (m < r) { const v = u - Math.sqrt(r * r - m * m); if (v < t) { t = Math.max(v, 0); best = f(t); } return; }
      const s = (m - r) / (u + 1); if (s < wide && s < ns) { ns = s; near = () => f(u - 0.3 * r); }
    };
    for (const o of g.balls.map.values()) if (o.b[13] === 1 && !(pl.ride && o.id === pl.id)) look(o.x, o.y, o.z, Math.max(o.r, 0.3), 0.07, () => ({ k: 'ball', id: o.id, p: [o.x, o.y + o.r * 0.6, o.z] }));
    for (const [id, f] of g.foes?.by || []) if (f.now?.[5] !== 4 && f.x !== undefined) look(f.x, f.y + 0.45, f.z, 0.62, 0.08, () => ({ k: 'foe', id, p: [f.x, f.y + 0.5, f.z] }));
    if (g.boss?.on || g.boss?.still) for (let k = 0; k < 15; k++) { const w = g.boss.where(k); if (!w) continue; const [, c0, r] = w; look(c0[0], c0[1], c0[2], r, 0.04, (v) => { const x = ox + dx * v - c0[0], y = oy + dy * v - c0[1], z = oz + dz * v - c0[2], l = Math.min(1, r / (Math.hypot(x, y, z) || 1)); return { k: 'boss', id: k, p: [c0[0] + x * l, c0[1] + y * l, c0[2] + z * l] }; }); }
    if (best) return best;
    return near ? near() : this.beside(ox, oy, oz, dx, dy, dz) || this.under(ox, oy, oz, dx, dy, dz, far);
  }
  // A place on a piece. A tree is nothing to stand on.
  piece(i, p) { const s = this.g.world.shape[i]; return { k: 'point', i, p, n: s >= 32 && s < 40 ? [0, 0, 0] : this.g.sight.side(i, p) }; }
  // Which way the snow lies there.
  lie(p) { const H = this.g.world.H, e = 0.5, x = (heightAt(H, p[0] - e, p[2]) - heightAt(H, p[0] + e, p[2])) / (2 * e), z = (heightAt(H, p[0], p[2] - e) - heightAt(H, p[0], p[2] + e)) / (2 * e), l = Math.hypot(x, 1, z); return [x / l, 1 / l, z / l]; }
  // What stands closest to the line of sight without touching it, seen from the eye; higher up counts a little more.
  beside(ox, oy, oz, dx, dy, dz) {
    const { g } = this, { pl } = g, { cur: C, rad: R_, state: S_, n } = g.blocks, L = [], hy = pl.y + HAND, W = 0.15;
    for (let i = 0; i < n; i++) {
      const s = S_[i]; if (s === 1 || s === 2 || s === 4 || s === 6 || s === 7) continue; const x = C[i * 3] - ox, y = C[i * 3 + 1] - oy, z = C[i * 3 + 2] - oz, u = x * dx + y * dy + z * dz; if (u < 2 || u > REACH) continue;
      const m = Math.sqrt(Math.max(0, x * x + y * y + z * z - u * u)) - R_[i] * 0.6; if (m > u * W || Math.hypot(C[i * 3] - pl.x, C[i * 3 + 1] - hy, C[i * 3 + 2] - pl.z) > REACH - 0.5) continue;
      const v = m / u - clamp((C[i * 3 + 1] - hy) * 0.003, -0.02, 0.05) - (i === this.last ? 0.012 : 0); if (L.length < 4 || v < L[L.length - 1][0]) { L.push([v, i, u]); L.sort((a, b) => a[0] - b[0]); if (L.length > 4) L.pop(); }
    }
    for (const [, i, u] of L) {
      const x = C[i * 3] - ox, y = C[i * 3 + 1] - oy, z = C[i * 3 + 2] - oz, l = Math.hypot(x, y, z), h = g.sight.cast(ox, oy, oz, x / l, y / l, z / l, l + 1, 0); if (h.i < 0 || h.t > l + 0.9) continue;
      const p = [ox + (x / l) * h.t, oy + (y / l) * h.t, oz + (z / l) * h.t]; if (Math.hypot(p[0] - pl.x, p[1] - hy, p[2] - pl.z) > REACH) continue; void u; this.last = i; return this.piece(h.i, p);
    }
    return null;
  }
  // Into the sky, or farther than it goes: the farthest place that way it does reach, on whatever lies below the line of sight.
  under(ox, oy, oz, dx, dy, dz, far) {
    const { g } = this, { pl, world: w } = g, yaw = g.camera.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), hy = pl.y + HAND, flat = Math.hypot(dx, dz), L = Math.max(flat * far, 12), floor = (x, z) => { const h = heightAt(w.H, x, z) + 0.08; return h < LAKE.level && overLake(x, z) ? LAKE.level : h; };
    for (let u = 1; u > 0.03; u -= 0.05) {
      const x = pl.x + fx * L * u, z = pl.z + fz * L * u, y = floor(x, z); if (Math.hypot(x, z) > STORM.turn && u > 0.2) continue; if (Math.hypot(x - pl.x, y - hy, z - pl.z) > REACH) continue;
      const top = Math.max(y + 0.5, Math.min(oy + (dy / Math.max(flat, 0.2)) * L * u, hy + REACH)), h = g.sight.cast(x, top, z, 0, -1, 0, top - y + 0.5, 0), p = [x, top - h.t, z];
      if (h.i >= 0 && Math.hypot(x - pl.x, p[1] - hy, z - pl.z) <= REACH) return this.piece(h.i, p); return { k: 'point', i: -1, p: [x, y, z], n: this.lie([x, y, z]) };
    }
    const k = far * 0.6; return { k: 'point', i: -1, p: [ox + dx * k, oy + dy * k, oz + dz * k], n: [0, 1, 0] }; // high over everything: the air itself
  }

  // ------------------------------------------------------------------------------------ the body, and all round it

  // Before the figure moves: which way up it is, and every snowball that goes with it.
  before(dt, L) { const { g } = this; this.stance(dt); this.bombing(dt, L); this.circle(dt); const { pl } = g; if (this.man.on && !pl.decoy && g.clock - this.man.on.t > 0.4) this.man.clear(); this.man.update(g.clock, dt, clamp01(pl.decoy / 70)); }

  // The posture: a movement of its own, which way is up, which way is forward, and what stays in its place.
  stance(dt) {
    const { pl, clock } = this.g, o = this.pose, yaw = this.m.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw); let clip = null, quick = 0, th = 0; U.set(0, 1, 0); F.set(fx, 0, fz); A.set(0, 0, 0); B.set(0, 0, 0); o.t = null;
    const over = (a) => { th = a; const s = Math.sin(a), c = Math.cos(a); U.set(fx * s, c, fz * s); F.set(fx * c, -s, fz * c); };
    if (pl.down) clip = null;
    else if (pl.dive) { clip = 'Tuck'; quick = 1; over(clamp01((clock - (this.bomb?.t ?? clock)) / PACK) * 2.2); A.set(0, 0.92, 0); B.copy(A); }
    else if (pl.wall) {
      const nx = Math.sin(pl.wallA), nz = Math.cos(pl.wallA), up = pl.wall === 2; clip = 'Sprint';
      if (up) { U.set(nx * 0.8, 0.6, nz * 0.8); F.set(-nx * 0.6, 0.8, -nz * 0.6); B.set(-nx * 0.3, 0.3, -nz * 0.3); o.v = Math.abs(pl.vy); }
      else { U.set(nx * 0.68, 0.733, nz * 0.68); F.set(pl.vx, pl.vy * 0.55, pl.vz); B.set(-nx * 0.3, 0, -nz * 0.3); o.v = this.g.speed; }
    } else if (pl.hook && pl.hook !== 3 && this.line?.mode === 'on') {
      clip = 'Swing'; const b = this.line.b; U.set(b.x - pl.x, b.y - pl.y - HAND, b.z - pl.z).normalize(); if (pl.hook !== 1) U.addScaledVector(Y, 0.95).normalize(); if (pl.hook === 1) F.set(pl.vx, pl.vy, pl.vz).multiplyScalar(0.12).add(D.set(fx * 0.5, 0, fz * 0.5)); else F.set(pl.vx, pl.vy, pl.vz);
      // Pulled along the ground: stretched out flat behind the hand, close over the snow, never head first into it.
      const low = pl.hook === 2 ? clamp01((pl.y + 1.3 - b.y) / 1.2) * clamp01(2.2 - (pl.y - heightAt(this.g.world.H, pl.x, pl.z))) : 0; if (low > 0) { U.y = Math.max(U.y, 0.42 * low); U.normalize(); }
      A.copy(this.reach); B.set(0, HAND - 0.42 * low, 0);
    } else if (pl.ride && pl.trick) {
      const u = pl.trickT, e = lerp(u, smooth(0, 1, u), 0.45), k = pl.trick, up = Math.sin(Math.PI * u); quick = 1;
      if (k < 3) { clip = 'Tuck'; over((k === 1 ? 1 : -1) * TAU * e); A.set(0, 0.92, 0); B.set(0, 0.92 + 0.62 * up, 0); }
      else if (k < 5) { clip = 'Twirl'; o.t = 0.12 + 0.7 * u; const a = (k === 3 ? 1 : -1) * TAU * 2 * e, s = Math.sin(a), c = Math.cos(a); F.set(fx * c + fz * s, 0, fz * c - fx * s); U.set(F.z * 0.16 * up, 1, -F.x * 0.16 * up); B.set(0, 0.5 * up, 0); }
      else { clip = 'Hand'; const h = u < 0.3 ? smooth(0, 0.3, u) * 0.5 : u < 0.7 ? 0.5 : 0.5 + 0.5 * smooth(0.7, 1, u); over(TAU * h); }
    }
    o.on = !!clip;
    if (clip) {
      if (F.lengthSq() < 1e-6) F.set(fx, 0, fz); X.crossVectors(U, F); if (X.lengthSq() < 1e-5) X.set(fz, 0, -fx); X.normalize(); U.normalize(); Z.crossVectors(X, U); M4.makeBasis(X, U, Z); Q.setFromRotationMatrix(M4);
      if (o.k < 0.02 || quick) o.q.copy(Q); else o.q.slerp(Q, 1 - Math.exp(-dt * 15)); o.clip = clip;
      if (clip === 'Hand') { const s = (1 - Math.cos(th)) / 2; o.o.copy(this.palm).applyQuaternion(o.q).multiplyScalar(-s); o.o.y += 0.7 * Math.sin(th) ** 2 + 0.05 * s; } else o.o.copy(A).applyQuaternion(o.q).negate().add(B);
    }
    o.k = damp(o.k, clip ? 1 : 0, clip ? 20 : 13, dt); if (!clip && o.k < 0.004) o.k = 0;
    // the picture leans with the body
    const side = pl.wall === 1 ? Math.sin(pl.wallA) * Math.cos(this.cam.yaw) - Math.cos(pl.wallA) * Math.sin(this.cam.yaw) : 0; this.tilt = damp(this.tilt, side * 0.12, pl.wall ? 7 : 5, dt);
  }

  // Every frame, when the figure stands where it stands.
  update(dt, L) {
    const { g } = this, { pl } = g, now = g.clock; this.at = (this.at || 0) + dt; if (g.reversed) { this.line = null; this.rope.hide(); this.gear(false); return; }
    this.thread(dt); this.steps(); this.hand(g.portrait.on ? g.dt : dt); this.fire(dt, L); this.robe(dt); this.heart(dt, L);
    // something flies past the ears
    const v = Math.hypot(pl.vx, pl.vy, pl.vz); if ((pl.hook === 1 || pl.hook === 2 || pl.hook === 4 || pl.dive === 2) && v > 13) g.leaps.rush = Math.max(g.leaps.rush, 0.24);
    if (this.sharp > 0) { this.sharp -= dt; if (this.sharp > 0) { const [x, y, z] = this.m.tipAt(), a = now * 9; for (const i of [0, 1]) this.p.dot(S.crystal, x + Math.cos(a + i * Math.PI) * 0.16, y + r2(0.08), z + Math.sin(a + i * Math.PI) * 0.16, pl.vx * 0.9, 0.5, pl.vz * 0.9, 0.22, 0.05, 0.01, SHINE, { pull: 0, drag: 1 }); L.push([x, y, z, 6, 1.6, 2.8, 4.2]); } }
    // what a key would do right now
    this.tick = (this.tick || 0) + dt; if (this.tick > 0.03 || !this.mark) { this.tick = 0; this.mark = g.playing && !pl.hook && !pl.down && !pl.dive && this.has('hook') && !g.spells.carry.on && g.spells.charge <= 0 ? this.find() : null; }
    this.near = this.has('catch') && !this.held && !pl.down ? this.coming() : null;
  }

  // The scarf out of the hand and back.
  thread(dt) {
    const l = this.line, { g } = this, { pl } = g, now = this.at; if (!l) { // a clock of its own: the scarf flies on while time stands still
      this.rope.hide(); this.gear(false); return; }
    const h = this.place(this.left); let t = now - l.t; if (t < -0.4 || pl.dive) { this.unline(); return; } t = Math.max(t, 0);
    if (l.mode === 'out' || l.mode === 'on') { if (pl.hook) l.b.set(pl.hx, pl.hy, pl.hz); else if (t > 0.35) { this.home(l); t = 0; } }
    if (l.mode === 'out') { const u = clamp01(t / FLY), e = u ** 0.8, b = [lerp(h[0], l.b.x, e), lerp(h[1], l.b.y, e) + Math.sin(u * Math.PI) * 0.35, lerp(h[2], l.b.z, e)]; this.rope.show(h, b, { coil: 0.42 * (1 - u * 0.6), turn: t * 52, loose: 1, twist: 1.2, wide: 0.15 }); this.tip(l, b, dt); if (u >= 1) this.latch(l); return; }
    if (l.mode === 'on') {
      const a = Math.max(0, now - l.on), b = [l.b.x, l.b.y, l.b.z], d = Math.hypot(b[0] - h[0], b[1] - h[1], b[2] - h[2]), v = Math.hypot(pl.vx, pl.vy, pl.vz);
      this.rope.show(h, b, { hum: (0.03 + 0.021 * Math.min(d, 14)) * Math.exp(-a * 5.5) + clamp01(v / 25) * 0.012, beat: a * 52, sag: pl.hook === 1 ? 0.012 * d * (1 - clamp01(v / 16)) : 0, twist: 0.35 + 1.1 * Math.exp(-a * 7), tight: 1, wide: 0.165 }); this.tip(l, b, dt); l.last = b; return;
    }
    const u = t / BACK; if (u >= 1) { this.unline(); return; } const e = u * u, b = l.from; this.rope.show(h, [lerp(b[0], h[0], e), lerp(b[1], h[1], e) - Math.sin(u * Math.PI) * 0.5, lerp(b[2], h[2], e)], { coil: 0.55 * Math.sin(u * Math.PI) + 0.1, turn: 3 + t * 40, loose: 1, twist: 1.4, wide: 0.165 * (1 - 0.5 * u) });
  }
  tip(l, b, dt) { const q = l.tip; if (!q) return; const n = this.grip && l.k === 'point' && l.mode === 'on' ? this.grip : null; q.x = b[0] + (n ? n[0] * 0.05 : 0); q.y = b[1] + (n ? n[1] * 0.05 : 0); q.z = b[2] + (n ? n[2] * 0.05 : 0); if (l.mode === 'out') { this.turn += dt * 26; Q.setFromAxisAngle(A.set(0.6, 0.5, 0.62).normalize(), this.turn); q.q = arr(Q); } this.add(q); }
  unline() { const l = this.line; if (l?.tip) this.cut(l.tip); this.line = null; this.rope.hide(); this.gear(false); }
  home(l) {
    const p = l.last || [l.b.x, l.b.y, l.b.z]; if (l.tip) { this.cut(l.tip); l.tip = null; this.p.burst(p[0], p[1], p[2], 0.2, { n: 3, lumps: 9, glints: 10 }); this.s.play('hit_snow', { p, v: 0.35, rate: 1.35 }); }
    l.mode = 'back'; l.t = this.at; l.from = p;
  }
  // The snowball at its end bursts and freezes fast to whatever it has met.
  latch(l) {
    const { g } = this, now = g.clock, p = [l.b.x, l.b.y, l.b.z], n = this.grip && Math.hypot(...this.grip) > 0.5 ? this.grip : [0, 1, 0]; l.mode = 'on'; l.on = this.at;
    this.p.burst(p[0], p[1], p[2], 0.3, { n: 4, lumps: 14, glints: 14, up: 0.4 }); this.fx.wave(p, 1.5, 0.5, 0.3); this.fx.flash(p, COLD, 6, 0.3);
    if (l.k === 'point') { this.star(p, n, 11, 0.42, { hold: 1.2 }); if (l.i >= 0 && g.blocks.state[l.i] < 3) { const f = this.face(l.i, p, 0.3); g.splats.stick(now, l.i, f.p, f.n, null, 0.42, true); g.splats.stick(now, l.i, f.p, f.n, null, 0.26); g.blocks.rattle?.(l.i, p); } else if (l.i < 0 && p[1] - heightAt(g.world.H, p[0], p[2]) < 0.4) g.snow.mark(1, p[0], p[2], 1.1, 0.8, 0.45); g.trees(p, 2.4); } else this.star(p, [0, 1, 0], 9, 0.36, { hold: 0.5 });
    const f = clamp(1.2 - Math.hypot(p[0] - g.pl.x, p[2] - g.pl.z) / 60, 0.4, 1); this.s.play('freeze', { p, v: 0.7 * f, rate: 1.35, ref: 26 }); this.s.play('hit_snow', { p, v: 0.7, rate: 0.9, ref: 24 }); this.s.play('dash', { v: 0.4, rate: 1.25, clear: true });
    if (l.k !== 'foe') { const x = p[0] - g.pl.x, y = p[1] - g.pl.y, z = p[2] - g.pl.z, q = 2.2 / (Math.hypot(x, y, z) + 0.1); this.cam.shove(x * q, y * q, z * q); this.cam.punch(l.zip ? 4.5 : 2.6); this.m.cloth?.push(-x * q * 2, 1, -z * q * 2); } else { this.m.act('Sweep'); this.cam.punch(-1.6); }
  }

  // Where something of the size r lies flat on this one stone, as near to p as it can: not in a joint, and the way its face looks.
  face(i, p, r) {
    const D = this.g.blocks.dyn, C = this.g.blocks.cur, H = this.g.world.half, o = i * 16 + 12, q = [D[o], D[o + 1], D[o + 2], D[o + 3]], c = [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]], h = [H[i * 3], H[i * 3 + 1], H[i * 3 + 2]], l = quatRot([-q[0], -q[1], -q[2], q[3]], p[0] - c[0], p[1] - c[1], p[2] - c[2]);
    let k = 0, b = -9; for (const a of [0, 1, 2]) { const d = Math.abs(l[a]) - h[a]; if (d > b) { b = d; k = a; } } const n = [0, 0, 0]; n[k] = l[k] < 0 ? -1 : 1; for (const a of [0, 1, 2]) { const m = Math.max(0, h[a] - r * 0.75); l[a] = a === k ? n[k] * h[k] : clamp(l[a], -m, m); }
    const w = quatRot(q, ...l), P = [c[0] + w[0], c[1] + w[1], c[2] + w[2]], N = quatRot(q, ...n); return this.g.sight.skin(i, P, N) || { p: P, n: N };
  }

  // Crystals that stand out of a surface at p, away from it (n).
  star(p, n, m, L, o = {}) {
    const u = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], a = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], l = Math.hypot(...a) || 1, t = a.map((v) => v / l), c = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]; m = Math.max(3, Math.round(m * (0.5 + 0.5 * this.p.quality)));
    for (let i = 0; i < m; i++) { const w = Math.sqrt((i + 0.5) / m), h = i * 2.39996 + r2(0.4), k = (j) => t[j] * Math.cos(h) + c[j] * Math.sin(h), len = L * (0.6 + 0.6 * R()) * (1.15 - 0.45 * w); this.b.crystal([0, 1, 2].map((j) => p[j] + k(j) * w * L * 0.55 - n[j] * 0.03), [0, 1, 2].map((j) => n[j] + k(j) * (0.15 + w * 1.3)), len, len * (0.10 + R() * 0.05), { grow: 0.07, wait: w * 0.04, hold: (o.hold ?? 0.8) * (0.7 + 0.6 * R()), life: 5, light: 1.2, v: [n[0] * 1.4 + r2(1.4), 0.5, n[2] * 1.4 + r2(1.4)] }); }
  }

  // Each foot that meets the wall freezes a flower onto it.
  steps() {
    const { g } = this, { pl } = g, m = this.m, o = this.pose; if (!pl.wall || !o.on || o.k < 0.4) { for (const f of this.feet) { f.h = 0; f.down = false; } return; }
    B.set(0, 1, 0).applyQuaternion(m.root.quaternion);
    m.feet.forEach((f, i) => { const st = this.feet[i]; if (!f.b) return; f.b.getWorldPosition(A); const h = (A.x - m.root.position.x) * B.x + (A.y - m.root.position.y) * B.y + (A.z - m.root.position.z) * B.z - f.h; if (h < st.h - 1e-4) st.down = true; else if (st.down && h > st.h + 1e-4) { st.down = false; if (h < 0.16) this.stamp(A.x, A.y, A.z); } st.h = h; });
  }
  stamp(x, y, z) {
    const { g } = this, { pl } = g, nx = Math.sin(pl.wallA), nz = Math.cos(pl.wallA), h = g.sight.cast(x + nx * 0.5, y, z + nz * 0.5, -nx, 0, -nz, 1.4, 0); if (h.i < 0) return;
    const i = h.i, { p, n } = this.face(i, [x + nx * (0.5 - h.t), y, z + nz * (0.5 - h.t)], 0.34); g.splats.stick(g.clock, i, p, n, null, 0.36 + R() * 0.08, true); g.splats.stick(g.clock, i, p, n, null, 0.15 + R() * 0.05);
    this.star(p, n, 5, 0.24, { hold: 0.55 }); this.p.chips(p[0], p[1], p[2], 3, WHITE, { kind: C.ice, speed: 0.8, size: 0.35 });
    for (let k = 0; k < 2 * this.p.quality; k++) this.p.puff(P.powder, p[0] + nx * 0.06, p[1], p[2] + nz * 0.06, nx * (1.2 + R()) + r2(0.8), r2(1) - 0.4, nz * (1.2 + R()) + r2(0.8), 0.22 + R() * 0.14, 0.05, 0.2, { a: 0.5, drag: 3, pull: 5 }); for (let k = 0; k < 7 * this.p.quality; k++) this.p.bit(this.p.lump, C.snow, p[0] + nx * 0.05, p[1], p[2] + nz * 0.05, nx * (0.8 + R() * 1.8) + pl.vx * 0.12 + r2(1.4), R() * 1.6, nz * (0.8 + R() * 1.8) + pl.vz * 0.12 + r2(1.4), 0.008 + R() * R() * 0.022, 1 + R() * 0.6);
    g.blocks.rattle?.(i, p); this.s.play('step_ice', { p, v: 0.55, rate: 1.05, spread: 0.12, ref: 12 }); this.cam.shove(0, -0.5, 0);
  }

  // The snowball that waits beside the shoulder.
  hand(dt) {
    const h = this.third, { g } = this, { pl, camera: c } = g, now = g.clock, b = h.b; if (!this.has('third') || pl.down || this.bomb || g.mage.gone) { if (h.k > 0) { h.k = Math.max(0, h.k - dt * 8); h.go = 0; h.back = now + 0.3; if (h.k === 0) this.cut(b); b.r = HELD * h.k; } return; }
    const live = g.portrait.on, w0 = live ? g.mage.yaw + Math.PI : c.yaw, rx = Math.cos(w0), rz = -Math.sin(w0), fx = -Math.sin(w0), fz = -Math.cos(w0), a = g.time * 2.1, out = (live ? 0.74 : 0.60) + 0.03 * Math.sin(a * 0.7), in_ = live ? -0.12 : 0.24, tx = pl.x - rx * out - fx * in_, ty = pl.y + (live ? 1.02 : 1.26) + 0.06 * Math.sin(a), tz = pl.z - rz * out - fz * in_;
    if (h.x === undefined || Math.hypot(tx - h.x, ty - h.y, tz - h.z) > 4) { h.x = tx; h.y = ty; h.z = tz; } const k = 1 - Math.exp(-dt * 17); h.x += (tx - h.x) * k; h.y += (ty - h.y) * k; h.z += (tz - h.z) * k; { const X_ = h.x - tx, Y_ = h.y - ty, Z_ = h.z - tz, l = Math.hypot(X_, Y_, Z_); if (l > 0.26) { const s = 0.26 / l; h.x = tx + X_ * s; h.y = ty + Y_ * s; h.z = tz + Z_ * s; } }
    if (h.go && now >= h.go) {
      const from = [h.x, h.y, h.z], on = h.to.on && g.lock.now(h.to.on), w = g.spells.arc(from, on ? g.lock.meet(on, from, 52) : h.to.p, 52, 8); g.balls.heir = { p: from, r: 0.2, q: b.q, seed: b.seed, kind: 0 }; g.spells.fire({ t: 'shot', kind: 0, r: 0.18, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg: 0.7, g: 8, pierce: 0, split: 0, ...Lock.mark(on) });
      g.react.puffAt(from, 0, w); this.s.play('throw', { v: 0.35, rate: 1.25, spread: 0.08 }); h.go = 0; h.k = 0; h.back = now + 1.15; b.seed = R(); this.cut(b); return;
    }
    if (now < h.back - 3) h.back = now; if (now >= h.back && h.k < 1) { // snow comes together out of the air
      if (h.k === 0) this.s.play('pack', { v: 0.16, rate: 1.5 }); h.k = Math.min(1, h.k + dt * 2.7); if (R() < dt * 60) { const e = R() * TAU, u = r2(2), d = 0.55 + R() * 0.3; this.p.dot(S.flake, h.x + Math.cos(e) * d, h.y + u * 0.3, h.z + Math.sin(e) * d, pl.vx - Math.cos(e) * d * 4, pl.vy * 0.5 - u * 1.2, pl.vz - Math.sin(e) * d * 4, 0.24, 0.04, 0.02, SHINE, { pull: 0, drag: 0.2 }); }
    }
    if (h.k > 0) { b.x = h.x; b.y = h.y; b.z = h.z; const u = h.k, e = 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2; b.r = HELD * e; b.raw = 1 - u; Q.setFromAxisAngle(A.set(0.3, 0.9, 0.3).normalize(), g.time * 1.4); b.q = arr(Q); this.add(b); }
  }

  // What has been caught glows in the left hand, until it is thrown or goes out.
  fire(dt, L) {
    const h = this.held, { g } = this; if (!h) return; const a = g.clock - h.t; if (a > 7 || a < -1 || g.pl.down) { this.cut(h.b); this.held = null; if (a > 7) { const p = [h.b.x, h.b.y, h.b.z]; g.react.steam?.({ p, r: 0.35 }); } return; }
    const [x, y, z] = this.place(this.left), b = h.b, u = clamp01(a / 0.16); b.x = x; b.y = y + 0.13; b.z = z; b.r = 0.25 * (1 + 0.5 * Math.sin(u * Math.PI)) * (a > 6 ? 1 - (a - 6) * 0.6 : 1); Q.setFromAxisAngle(A.set(0.2, 0.95, 0.24).normalize(), g.time * 3); b.q = arr(Q); this.add(b); L.push([x, y + 0.2, z, 4.6, 1.7, 0.7, 0.18]);
    this.spun += dt * 26; while (this.spun > 1) { this.spun--; this.p.dot(S.spark, x + r2(0.3), y + 0.2 + r2(0.2), z + r2(0.3), g.pl.vx * 0.8 + r2(1), 1 + R() * 1.6, g.pl.vz * 0.8 + r2(1), 0.35 + R() * 0.3, 0.022, 0.006, [10, 4, 1], { drag: 1.5, pull: -1 }); }
  }

  // Snow on the robe: there as long as it would take a blow.
  // Snow Heart: warmth that comes back beats in the chest, and a little of it climbs the robe.
  heart(dt, L) {
    const { pl } = this.g, up = pl.hp - this.hp, h = this.beat; this.hp = pl.hp; if (up > 0 && up < 2 && pl.hp > 1 && this.has('heart') && !pl.down) h.on = 0.25; else h.on = Math.max(0, h.on - dt);
    h.k = damp(h.k, h.on > 0 ? 1 : 0, 4, dt); if (h.k < 0.02) { if (h.n) this.m.warm(0, 0); h.t = 0; h.n = 0; return; }
    h.t += dt / 1.05; const u = h.t % 1, k = h.k * (0.22 + Math.exp(-u * 11) + (u > 0.2 ? 0.75 * Math.exp(-(u - 0.2) * 9) : 0)), y = this.m.yaw; this.m.warm(h.k * Math.min(1, u * 14) * (1 - u) ** 1.2, u * 1.5);
    L.push([pl.x + Math.sin(y) * 0.62, pl.y + 1.15, pl.z + Math.cos(y) * 0.62, 2.7, 2.1 * k, 0.78 * k, 0.24 * k]);
    if (h.t >= h.n) { h.n = Math.floor(h.t) + 1; const n = Math.round(7 * this.p.quality) + 3; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + h.t * 2.1, r = 0.34 + R() * 0.12; this.p.dot(S.glow, pl.x + Math.cos(a) * r, pl.y + 0.55 + R() * 0.5, pl.z + Math.sin(a) * r, -Math.sin(a) * 0.7, 0.7 + R() * 0.5, Math.cos(a) * 0.7, 1.1 + R() * 0.5, 0.05, 0.012, WARM, { pull: 0, drag: 0.9 }); } }
  }
  robe(dt) {
    const { pl } = this.g, on = this.has('coat') && !pl.down, full = on && pl.coat >= 1; if (full && this.coat < 1 && on) { this.coat = 1; this.settle(); } if (!full) this.coat = 0;
    this.look = damp(this.look, full ? 1 : on ? 0.34 * clamp01(pl.coat * 1.3 - 0.3) : 0, full ? 4 : 9, dt); this.m.coat(this.look);
  }
  settle() {
    const { pl } = this.g; this.s.play('pack', { v: 0.32, rate: 1.15 }); this.s.play('ice_grow', { v: 0.16, rate: 1.7 });
    for (let i = 0; i < 46 * this.p.quality; i++) { const a = (i / 46) * TAU * 2 + r2(0.3), h = 0.2 + (i / 46) * 1.7, d = 1.1 + R() * 0.4, T_ = 0.3 + R() * 0.25; this.p.dot(i % 4 ? S.flake : S.crystal, pl.x + Math.cos(a) * d, pl.y + h, pl.z + Math.sin(a) * d, pl.vx - Math.cos(a) * (d / T_) * 0.8 - Math.sin(a) * 3, r2(1), pl.vz - Math.sin(a) * (d / T_) * 0.8 + Math.cos(a) * 3, T_, i % 4 ? 0.05 : 0.08, 0.02, SHINE, { pull: 0, drag: 0.4 }); }
  }

  // Ten snowballs round whoever rides, one more each second.
  circle(dt) {
    const { g } = this, { pl } = g, on = pl.ride && this.has('guard') && !pl.down, n = on ? Math.floor(pl.guard * 10 + 0.01) : 0; this.spin = (this.spin || 0) + dt * 1.9;
    this.ring.forEach((o, i) => {
      const w = i < n ? 1 : 0, was = o.pop; o.pop = w ? Math.min(1, o.pop + dt * 3.4) : Math.max(0, o.pop - dt * 6); if (o.pop <= 0) { if (was > 0) this.cut(o); return; } if (was === 0) { o.seed = R(); if (pl.guard < 0.995) this.s.play('pack', { v: 0.14, rate: 1.55, spread: 0.1 }); }
      const a = this.spin + (i / 10) * TAU, d = 1.02 + pl.ride * 0.22, u = o.pop, e = 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2; o.x = pl.x + Math.cos(a) * d; o.y = pl.y + 0.24 + 0.10 * Math.sin(a * 2 + this.spin * 0.7) - (1 - u) * 0.5; o.z = pl.z + Math.sin(a) * d; o.r = 0.145 * e; o.raw = 1 - u; Q.setFromAxisAngle(A.set(Math.sin(a), 0.4, -Math.cos(a)).normalize(), this.spin * 2.4 + i); o.q = arr(Q); this.add(o);
    });
  }

  // ---------------------------------------------------------------------------------------- down as a snowball

  on_dive(e) {
    const { g } = this, c = [e.p[0], e.p[1] + 0.92, e.p[2]]; this.unline(); if (this.bomb) this.unbomb(); const b = ball(SHELL); b.raw = 1;
    this.bomb = { t: g.clock, d: e.d, b, a: 0, full: false, layer: g.shells.add({ way: M.back, x: c[0], y: c[1], z: c[2], r: SHELL, q: b.q, kind: 0, seed: b.seed, inner: 0.35, f: 0, floor: c[1] - 1.6, win: 0.42, k: 4.4, dy: 0.2, heat: 0, raw: 1 }) };
    this.s.play('twirl', { v: 0.6, rate: 0.9, clear: true }); for (const [t, r] of [[0, 1.1], [0.06, 0.95], [0.12, 0.8]]) this.s.play('pack', { v: 0.6, rate: r, delay: t }); this.cam.punch(-5); this.m.cloth?.push(0, 6, 0);
    for (let i = 0; i < 60 * this.p.quality; i++) { const a = R() * TAU, u = r2(2), w = Math.sqrt(1 - u * u), d = 1.6 + R() * 1.3, T_ = 0.14 + R() * 0.07, v = d / T_; this.p.dot(i % 3 ? S.flake : S.streak, c[0] + Math.cos(a) * w * d, c[1] + u * d, c[2] + Math.sin(a) * w * d, -Math.cos(a) * w * v * 0.8, -u * v * 0.8, -Math.sin(a) * w * v * 0.8, T_, i % 3 ? 0.05 : 0.014, 0.01, i % 3 ? SHINE : PALE, { pull: 0, drag: 0 }); }
  }
  bombing(dt, L) {
    const o = this.bomb, { g } = this, { pl } = g; if (!o) return; const now = g.clock, t = now - o.t; if (t < -0.4 || t > 5 || (!pl.dive && t > 0.12)) { this.unbomb(t > 0.12); return; }
    const u = clamp01(t / PACK), b = o.b, x = pl.x, y = pl.y + 0.92, z = pl.z, sp = Math.hypot(pl.vx, pl.vy, pl.vz); o.a += dt * (4 + sp * 0.28); A.set(-o.d[2], 0, o.d[0]).normalize(); Q.setFromAxisAngle(A, -o.a); b.q = arr(Q); b.x = x; b.y = y; b.z = z; b.raw = Math.max(0, 1 - (t - PACK) * 6);
    if (!o.full) { const s = o.layer; s.x = x; s.y = y; s.z = z; s.q = b.q; s.f = u * s.win; if (u > 0.72) this.inside(true); if (u >= 1) { o.full = true; g.shells.drop(s); this.fx.wave([x, y, z], 3.4, 0.7, 0.3); this.s.play('hurl', { v: 0.7, rate: 0.95, clear: true }); this.cam.punch(9); this.p.burst(x, y, z, 0.5, { n: 4, lumps: 16, glints: 20 }); } }
    if (!o.full) return; this.add(b); g.flight.ball(b, 0, SHELL, pl.vx, pl.vy, pl.vz, sp, dt, L);
    // both ends of the scarf stream out behind it
    const go = o.go || (o.go = [pl.vx, pl.vy, pl.vz]); if (sp > 4) [pl.vx, pl.vy, pl.vz].forEach((v, i) => { go[i] = damp(go[i], v, 12, dt); }); const l = Math.hypot(...go) || 1, dx = go[0] / l, dy = go[1] / l, dz = go[2] / l, w = 3.6 * smooth(0, 0.22, t - PACK), sx = Math.cos(this.cam.yaw), sz = -Math.sin(this.cam.yaw);
    this.tails.forEach((r, i) => { const s = i ? 1 : -1, f = [x + sx * s * 0.62 - dx * 0.62, y - dy * 0.62, z + sz * s * 0.62 - dz * 0.62], q = t * 9 + i * 2.4; r.show(f, [f[0] - dx * w + sx * s * (0.5 + 0.22 * Math.sin(q)), f[1] - dy * w + 0.3 * Math.sin(q * 0.8), f[2] - dz * w + sz * s * (0.5 + 0.22 * Math.sin(q))], { coil: 0.16, turn: t * 24 + i * 2, loose: 1, twist: 0.9, wide: 0.19 }); });
  }
  unbomb(quiet) { const o = this.bomb; if (!o) return; this.bomb = null; this.cut(o.b); if (!o.full) this.g.shells.drop(o.layer); for (const r of this.tails) r.hide(); this.inside(false); if (quiet && o.full) this.g.shells.burst([o.b.x, o.b.y, o.b.z], { ...o.b, k: 4, d: [0, 0.6, 0], life: 3, floor: this.g.pl.y }); }
  on_divePunch(e) { const [x, y, z] = e.p, { p, g } = this; p.burst(x, y + 0.6, z, 1, { n: 8, lumps: 26, glints: 20, up: 1 }); this.fx.wave([x, y + 0.5, z], 5, 0.9, 0.35); this.s.play('hit_big', { p: e.p, v: 0.8, rate: 1.05, ref: 30 }); this.cam.boom(e.p, 0.3); g.hitch(0.035); }
  // The one snowball that has somebody in it.
  on_diveHit(e) {
    const { g, p, b, s, m } = this, I = g.impacts, [x, y, z] = e.p, k = e.k, fl = I.floor(x, z), low = y - fl < 0.6, G = [x, low ? fl : y, z], o = this.bomb, c = [x, y + 0.92, z], r = e.r; this.unbomb();
    g.shells.burst(c, { r: SHELL, q: o?.b.q, seed: o?.b.seed, kind: 0, k: 6 + 5 * k, d: [e.d[0] * 0.3, 0.95, e.d[1] * 0.3], life: 5, inner: 0.35, heat: 0.4, cool: 0.8, floor: G[1] });
    I.spout([x, G[1] + 0.1, z], 24 + 34 * k, 6 + 6.5 * k, 0.075 + 0.055 * k, { r: 0.9, el: 1.02, spread: 0.6 }); I.spout([x, G[1] + 0.3, z], 10 + 16 * k, 9 + 8 * k, 0.06 + 0.04 * k, { r: 0.35, el: 1.42, spread: 0.2, w: 1.5, T: 0.24 });
    if (low) {
      I.surge([x, 0, z], { from: 1, R: r * 1.12, h: 0.3 + 0.5 * k, T: 0.62 + 0.22 * k }); I.surge([x, 0, z], { from: 1.4, R: r * 1.55, h: 0.12 + 0.2 * k, T: 0.8 + 0.3 * k, kind: WAVE.ice, hot: 0.8, wait: 0.07 });
      I.crown(G, 1.7, r * 0.92, 20 + 30 * k, 0.85 + 1.0 * k, { lean: 0.42, hold: 1.5, vary: 1.1, v: 3, run: 0.24, light: 1.25 }); b.glow([x, G[1] + 0.02, z], { R: r * 0.95, kind: GLOW.cracks, T: 1.7, c: ICE, k: 1.3, grow: 0.2 }); g.traces.flowers(x, z, r * 0.9, Math.round(4 + 6 * k)); if (!e.ice) g.leaps.wall(x, y, z, 1.3, 1 + k);
    } else { g.leaps.dust(x, y, z, 1); g.leaps.wall(x, y, z, 1, 0.6); }
    if (e.ice) { g.leaps.chip(x, y, z, 1.2); s.play('ice_break', { p: e.p, v: 1, rate: 0.7, ref: 40 }); }
    b.front([x, G[1] + 0.4, z], { R: r * 1.1, T: 0.34, kind: FRONT.frost, k: 0.75, from: 1 }); I.star([x, G[1] + 0.9, z], ICE, 3 + 3.5 * k, 0.45); if (k > 0.35) I.rays([x, G[1] + 0.5, z], 9 + Math.round(8 * k), 4 + 6 * k, 0.14, { up: true, T: 0.5, c: [0.7, 0.95, 1.3], k: 0.8 });
    this.fx.wave([x, G[1] + 0.5, z], r * 1.5, 1 + k, 0.6); this.fx.flash([x, G[1] + 1.4, z], [6 + 9 * k, 10 + 13 * k, 15 + 17 * k], 10 + 8 * k, 0.55); g.react.puffs?.(14 + 20 * k); g.trees([x, y, z], r * 1.6);
    s.play('hit_big', { p: e.p, v: 0.95 + 0.25 * k, rate: 0.82 - 0.16 * k, ref: 50, wet: 0.35 }); s.play('stomp', { v: 0.9, rate: 0.85 - 0.1 * k, clear: true }); s.play('freeze', { p: e.p, v: 0.55 + 0.3 * k, rate: 0.95, ref: 34 }); s.play('ice_grow', { p: e.p, v: 0.4, rate: 0.8, delay: 0.08 }); if (k > 0.45) s.play('explode', { p: e.p, v: 0.5 * k, rate: 0.72, ref: 60, wet: 0.4 });
    this.cam.boom(c, 0.34 + 0.5 * k); this.cam.shove(0, -(7 + 5 * k), 0); this.cam.punch(6 + 5 * k); this.cam.rise(0.9 + 1.5 * k, 0.45 + 0.35 * k); g.hitch(0.07 + 0.05 * k); if (k > 0.4) g.slow(0.35, 0.35); m.act('Stomp'); m.dusty(0.95); m.cloth?.push(0, 11, 0);
  }

  // -------------------------------------------------------------------------------------------------- on walls

  on_wall(e) {
    const [x, y, z] = e.p, [nx, nz] = [e.n[0], e.n[2] ?? e.n[1]], { p } = this; this.s.play('skid', { v: 0.4, rate: 1.2 }); this.s.play('ice_grow', { p: e.p, v: 0.4, rate: 1.5 }); this.cam.shove(-nx * 2.4, 0, -nz * 2.4);
    for (let i = 0; i < 9 * p.quality; i++) p.puff(P.powder, x - nx * 0.25, y + 0.2 + R() * 0.7, z - nz * 0.25, nx * (1.6 + R() * 2.6) + r2(3), r2(3) + 0.4, nz * (1.6 + R() * 2.6) + r2(3), 0.26 + R() * 0.2, 0.06, 0.3, { a: 0.5, drag: 3, pull: 4 }); for (let i = 0; i < 26 * p.quality; i++) p.bit(p.lump, C.snow, x - nx * 0.25, y + 0.2 + R() * 0.6, z - nz * 0.25, nx * (1 + R() * 3) + r2(3), R() * 2.6, nz * (1 + R() * 3) + r2(3), 0.008 + R() * R() * 0.034, 1.2 + R());
  }
  on_wallJump(e) {
    const { g, p, m } = this, [x, y, z] = e.p, nx = e.n[0], nz = e.n[2] ?? e.n[1], at = [x - nx * 0.3, y + 0.35, z - nz * 0.3], [vx, vz] = e.d || [nx, nz];
    this.star(at, [nx, 0.12, nz], 15, 0.62, { hold: 1.1 }); const h = g.sight.cast(x + nx * 0.4, y + 0.35, z + nz * 0.4, -nx, 0, -nz, 1.6, 0); if (h.i >= 0) { const i = h.i, q = [x + nx * (0.4 - h.t), y + 0.35, z + nz * (0.4 - h.t)], f = this.face(i, q, 0.45); g.splats.stick(g.clock, i, f.p, f.n, null, 0.6, true); g.splats.stick(g.clock, i, f.p, f.n, null, 0.28); g.blocks.rattle?.(i, q); }
    this.b.front(at, { R: 1.9, T: 0.24, kind: FRONT.frost, k: 0.6, from: 0.1 }); this.fx.wave(at, 2.6, 0.7, 0.32); this.fx.flash(at, COLD, 7, 0.25); p.chips(at[0], at[1], at[2], 8, WHITE, { kind: C.ice, speed: 1.3, size: 0.5, dir: [nx, 0.3, nz] });
    for (let i = 0; i < 22 * p.quality; i++) { const a = R() * TAU, u = 2 + R() * 3.5; p.puff(P.powder, at[0], at[1], at[2], nx * (0.6 + R() * 2) - nz * Math.cos(a) * u, Math.sin(a) * u, nz * (0.6 + R() * 2) + nx * Math.cos(a) * u, 0.35 + R() * 0.35, 0.10, 0.5, { a: 0.6, drag: 3, pull: 1.8 }); }
    m.flip(g.leaps.ahead(vx, vz), 0.54); m.cloth?.push(-nx * 4, -5, -nz * 4); this.cam.punch(3.2); this.cam.shove(nx * 3, -1, nz * 3); g.leaps.air(x, y, z, vx * 0.8, 9, vz * 0.8, 16); g.leaps.rush = Math.max(g.leaps.rush, 0.3);
    this.s.play('ice_break', { p: at, v: 0.5, rate: 1.25, ref: 16 }); this.s.play('jump', { v: 0.6, rate: 0.95 }); this.s.play('twirl', { v: 0.5, rate: 1.05, clear: true });
  }
  on_wallTop(e) { const [x, y, z] = e.p, { g, p } = this; this.m.act('Vault'); this.cam.shove(0, 1.6, 0); this.s.play('land', { v: 0.45, rate: 1.1 }); this.s.play('hit_snow', { v: 0.35, rate: 1.1 }); p.burst(x, y + 0.1, z, 0.35, { n: 4, lumps: 14, glints: 10, up: 0.8 }); g.leaps.stir(x, y, z, 0.8, 12, 0.8); }

  // ------------------------------------------------------------------------------------------- the scarf as a rope

  on_hook(e) {
    const { g } = this; if (this.line?.tip) this.cut(this.line.tip); this.line = { mode: 'out', t: this.at, k: e.k, zip: e.zip, i: e.i, b: V(...e.p), tip: ball(0.18), hum: 0 }; this.gear(true); this.m.act('Catch'); this.s.play('twirl', { v: 0.55, rate: 1.3, clear: true }); this.s.play('throw', { v: 0.35, rate: 0.8 }); this.cam.punch(-1.2);
  }
  on_unhook(e) {
    const { g, m } = this, l = this.line, v = Math.hypot(...e.v); if (l) this.home(l); this.s.play('twirl', { v: 0.4, rate: 1.1, clear: true }); if (e.k === 'foe' || e.k === 'ball' || g.pl.down) return;
    if (e.slide) { const [x, y, z] = e.p; this.cam.punch(2.6); g.leaps.stir(x, y, z, 0.8, 11, 0.7); this.s.play('land', { v: 0.4, rate: 1.2 }); return; } // out of it standing, on the edge of an ice skate
    if (v > 7 && (!e.zip || e.v[1] > 3)) { // a somersault needs air under it: who is set down on a roof stands
      m.flip(e.zip ? 1 : g.leaps.ahead(e.v[0], e.v[2]), e.zip ? 0.5 : 0.62); this.cam.punch(3.4); g.leaps.air(...e.p, e.v[0] * 0.8, Math.max(e.v[1], 4), e.v[2] * 0.8, 14); this.s.play('jump', { v: 0.45, rate: 1.1 }); }
    if (e.zip) { const [x, y, z] = e.p; g.leaps.stir(x, y, z, 0.8, 8, 0.7); } // at the feet, not over the mage
  }
  on_hooked(e) { const [x, y, z] = e.p, { g, p } = this; p.burst(x, y, z, 0.4, { n: 5, lumps: 18, glints: 18 }); this.fx.wave(e.p, 2.2, 0.6, 0.3); this.star(e.p, [0, 1, 0], 9, 0.36, { hold: 0.12 }); this.s.play('hit_snow', { p: e.p, v: 0.9, rate: 0.8 }); this.s.play('catch', { v: 0.5, rate: 0.85, clear: true }); this.cam.add(0.14); g.hitch(0.045); }

  // ------------------------------------------------------------------------------------------- a snowman to be taken for

  on_decoy(e) {
    const { g, p } = this, I = g.impacts, [x, y, z] = e.p, fl = I.floor(x, z), low = y - fl < 0.5; this.man.stand(x, y, z, e.yaw, g.clock); this.s.play('decoy', { p: e.p, v: 0.9, ref: 20 }); this.m.act('Sweep');
    // each of the balls is packed out of the snow round about
    for (const [i, h, r] of [[0, 0.42, 0.5], [1, 1.02, 0.365], [2, 1.5, 0.285]]) { const o = this.man.o[i], s = g.shells.add({ way: M.ring, x, y: y + h, z, r, q: o.q, kind: 0, seed: o.seed, inner: 0.45, f: 0, floor: y, win: 0.5, k: i % 2 ? -1 : 1, dy: 1, heat: 0, raw: 1 }); I.run(0.24 + i * 0.05, (f) => { s.f = clamp01(f * 1.02); s.x = o.x || x; s.z = o.z || z; s.q = o.q; }, () => g.shells.drop(s)); }
    if (low) { g.leaps.wall(x, y, z, 0.5, 0.2); I.surge([x, 0, z], { from: 0.4, R: 2.6, h: 0.16, T: 0.45 }); if (I.dry(x, z)) g.snow.press(2, x, z, 0.75, 0.09, 0.06); } g.leaps.stir(x, y, z, 1, 26, 1.2); this.fx.wave([x, y + 0.8, z], 2.8, 0.5, 0.35); this.fx.flash([x, y + 1, z], COLD, 6, 0.3); this.cam.add(0.05); void p;
  }
  on_decoyHit(e) { const [x, y, z] = e.p, [dx, dz] = e.d, { p } = this; this.man.shake(dx, dz, 2.6); p.burst(x + r2(0.3) - dx * 0.3, y + 0.8 + r2(0.6), z + r2(0.3) - dz * 0.3, 0.32, { n: 4, lumps: 16, glints: 8, dir: [dx, 0.2, dz] }); this.s.play('hit_snow', { p: e.p, v: 0.75, rate: 0.85 }); }
  on_decoyBreak(e) {
    const { g, p, b, s } = this, I = g.impacts, [x, y, z] = e.p, fl = I.floor(x, z), low = y - fl < 0.6, G = [x, low ? fl : y, z], mid = [x, y + 0.9, z], l = this.man.fall(g.clock);
    for (const q of (l || []).slice(0, 3)) g.shells.burst(q.p, { r: q.r, q: q.q, seed: q.seed, kind: 0, k: 5.5, d: [0, 0.8, 0], life: 4.5, inner: 0.3, heat: 0.4, cool: 0.8, floor: G[1] });
    p.burst(x, y + 0.9, z, 0.9, { n: 9, lumps: 30, glints: 40, up: 0.6 }); I.shards(mid, 26, 9, 0.42); b.front(mid, { R: 6.4, T: 0.34, kind: FRONT.frost, k: 1, from: 0.5 }); I.star(mid, ICE, 4.6, 0.5); I.rays(mid, 12, 6, 0.13, { up: true, T: 0.45, c: [0.7, 0.95, 1.3], k: 0.8 });
    if (low) { I.crown(G, 0.8, 5.6, 46, 1.25, { lean: 0.3, hold: 2.4, vary: 1.1, v: 2.6, run: 0.24, light: 1.25 }); I.surge(G, { from: 0.6, R: 7.4, h: 0.34, T: 0.75, kind: WAVE.ice, hot: 0.9 }); b.glow(G, { R: 6, kind: GLOW.cracks, T: 1.6, c: ICE, k: 1.2, grow: 0.22 }); g.traces.flowers(x, z, 5.6, 9); }
    this.fx.wave(mid, 9, 1.2, 0.55); this.fx.flash(mid, [8, 14, 21], 14, 0.55); this.cam.boom(e.p, 0.42); g.hitch(0.05); s.play('ice_break', { p: e.p, v: 1, rate: 0.85, ref: 40, wet: 0.35 }); s.play('freeze', { p: e.p, v: 0.9, ref: 40 }); s.play('hit_big', { p: e.p, v: 0.7, rate: 1.1, ref: 36 }); s.play('poof', { p: e.p, v: 0.6 }); g.trees(e.p, 8);
  }

  // ----------------------------------------------------------------------------------------- the robe, and the hands

  // The snow breaks in place of the mage.
  on_coat(e) {
    const { g, p, m, s } = this, I = g.impacts, [x, y, z] = e.p, fl = I.floor(x, z), low = y - fl < 0.6, mid = [x, y + 1, z], [dx, dz] = e.d; this.coat = 0; this.look = 0; m.coat(0); m.white = 0; m.powder = 0;
    for (let i = 0; i < 54 * p.quality; i++) { const a = R() * TAU, h = R(), u = 3.5 + R() * 6, X_ = Math.cos(a), Z_ = Math.sin(a); p.bit(i % 3 ? p.lump : p.chip, i % 3 ? C.snow : C.ice, x + X_ * 0.3, y + 0.3 + h * 1.3, z + Z_ * 0.3, X_ * u, 1 + R() * 3.5, Z_ * u, 0.018 + R() * R() * 0.06, 1.8 + R(), i % 3 ? undefined : WHITE); }
    for (let i = 0; i < 26 * p.quality; i++) { const a = (i / 26) * TAU, u = 5 + R() * 3; p.puff(P.powder, x + Math.cos(a) * 0.35, y + 0.3 + R() * 1.2, z + Math.sin(a) * 0.35, Math.cos(a) * u, 0.4 + R(), Math.sin(a) * u, 0.32 + R() * 0.25, 0.12, 0.5, { a: 0.55, drag: 3.4, pull: 1.6 }); }
    this.b.front(mid, { R: 3.6, T: 0.26, kind: FRONT.frost, k: 0.7, from: 0.4 }); if (low) { I.crown([x, fl, z], 1.1, 3.3, 22, 0.8, { lean: 0.5, hold: 1.5, vary: 0.7, v: 2.6, run: 0.12, light: 1.25 }); I.surge([x, 0, z], { from: 0.6, R: 4, h: 0.2, T: 0.5, kind: WAVE.ice, hot: 0.8 }); g.traces.flowers(x, z, 3, 5); }
    this.fx.wave(mid, 4.6, 1, 0.4); this.fx.flash(mid, [2.2, 4, 6.5], 7, 0.3); this.cam.add(0.3); this.cam.shove(dx * 3, 0.6, dz * 3); m.tipBy(dx, dz, 2.6); m.cloth?.push(dx * 7, 3, dz * 7); g.hitch(0.06); s.play('ice_break', { v: 0.9, rate: 1, clear: true }); s.play('hit_snow', { v: 0.7, rate: 0.75 }); s.play('freeze', { v: 0.6, rate: 1.15 });
  }

  on_caught(e) {
    const { g, m, p } = this, l = Math.hypot(...e.v) || 1, d = [e.v[0] / l, e.v[1] / l, e.v[2] / l], h = this.place(this.left); if (this.held) this.cut(this.held.b); this.held = { t: g.clock, from: e.from, b: ball(0.25, K.fire) }; m.act('Catch'); g.slow(0.28, 0.42);
    this.fx.flash(h, [6, 2.7, 0.8], 7, 0.35); this.fx.wave(h, 2.6, 0.9, 0.35); p.sparks(...h, 26, [11, 4.6, 1.1], { speed: 7, size: 0.04, life: 0.6 }); for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU, y = this.cam.yaw, c = Math.cos(a) * 4.2, s = Math.sin(a) * 4.2; p.dot(S.crystal, h[0], h[1], h[2], Math.cos(y) * c, s, -Math.sin(y) * c, 0.4, 0.10, 0.02, SHINE, { pull: 0, drag: 3 }); }
    this.s.play('catch', { v: 0.95, clear: true }); this.s.play('fire_whoosh', { v: 0.4, rate: 0.8 }); this.s.dip(0.3); this.cam.punch(-3.4); this.cam.shove(d[0] * 3, 0, d[2] * 3); m.tipBy(d[0], d[2], 1.6); m.cloth?.push(d[0] * 8, 1, d[2] * 8); m.shake(0.4);
  }
  on_returned(e) { const { g, p } = this; p.sparks(...e.p, 40, [12, 5, 1.2], { speed: 10, size: 0.045, life: 0.8 }); g.impacts.star(e.p, [1.3, 0.7, 0.3], 4, 0.4); this.fx.wave(e.p, 4, 1, 0.4); this.fx.flash(e.p, [16, 7, 2], 11, 0.4); this.s.play('explode', { p: e.p, v: 0.5, rate: 1.25, ref: 30 }); this.cam.boom(e.p, 0.25); }

  // ---------------------------------------------------------------------------------------------- on the ball

  on_ballHop(e) {
    const { g, m } = this, I = g.impacts, [x, y, z] = e.p, r = e.r, [vx, vz] = e.d, v = Math.hypot(vx, vz) + 1e-3, dry = I.dry(x, z);
    I.spout([x, y + 0.1, z], 12 + r * 9, 4.4 + r * 1.5, 0.05 + r * 0.03, { r: r * 0.7, el: 0.75, spread: 0.6, d: [vx * 0.03, 0, vz * 0.03] }); I.surge([x, 0, z], { from: r * 0.5, R: 1.8 + r * 2.1, h: 0.12 + r * 0.08, T: 0.5 }); g.leaps.wall(x, y, z, r * 0.6, 0.3 + r * 0.25);
    if (dry) { g.snow.press(2, x, z, r * 0.85, 0.08 + r * 0.03, 0.07 + r * 0.02); } this.fx.wave([x, y + 0.3, z], 2.6 + r * 1.4, 0.6, 0.35); m.tipBy(vx / v, vz / v, -1.4); m.cloth?.push(0, -7, 0); this.cam.punch(3); this.cam.shove(0, -2.6, 0); this.cam.tie = 9;
    this.s.play('jump', { v: 0.6, rate: 0.85 }); this.s.play('stomp', { v: 0.42, rate: 1.25 }); this.s.play('hit_snow', { v: 0.6, rate: 0.7 }); this.jumped = g.clock;
  }
  on_trick(e) { this.s.play('twirl', { v: 0.45, rate: 0.95 + e.k * 0.05, clear: true }); this.m.cloth?.push(0, 3, 0); }
  // Each one that has been finished rings a little higher than the last.
  on_tricked(e) {
    const { g, p } = this, { pl } = g, n = e.n, c = [pl.x, pl.y + 0.9, pl.z]; this.s.play('trick' + Math.min(4, n), { v: 0.6, clear: true }); this.fx.flash(c, COLD, 6, 0.25); this.fx.wave(c, 2 + n * 0.4, 0.45, 0.3); g.ui?.trick?.(TRICKS[e.k], n);
    for (let i = 0; i < (20 + n * 8) * p.quality; i++) { const a = R() * TAU, u = 3 + R() * 2.5 + n * 0.5; p.dot(i % 3 ? S.flake : S.crystal, c[0], c[1], c[2], pl.vx * 0.8 + Math.cos(a) * u, pl.vy * 0.6 + r2(3), pl.vz * 0.8 + Math.sin(a) * u, 0.5 + R() * 0.4, i % 3 ? 0.05 : 0.10, 0.02, SHINE, { drag: 2.4, pull: 1.5, swirl: 2 }); }
  }
  on_trickLand(e) {
    const { g } = this, I = g.impacts, [x, y, z] = e.p, r = e.r, n = Math.min(e.n, 5), k = n / 5, fl = I.floor(x, z), low = y - r - fl < 0.6;
    if (low) { I.spout([x, fl + 0.1, z], 16 + r * 8 + n * 5, 5.4 + r * 1.4 + n * 0.8, 0.07 + r * 0.035, { r: r * 0.9, el: 0.95, spread: 0.6 }); I.surge([x, 0, z], { from: r * 0.7, R: r * 2.4 + 1.6 + n * 0.8, h: 0.18 + r * 0.1 + k * 0.18, T: 0.6 + k * 0.15 }); I.surge([x, 0, z], { from: r * 0.8, R: r * 3.2 + 1.6 + n, h: 0.1 + k * 0.1, T: 0.8, kind: WAVE.ice, hot: 0.8, wait: 0.06 }); if (n >= 2) I.crown([x, fl, z], r * 1.15, r * 2 + n * 0.45, 9 + n * 5, 0.5 + 0.16 * n, { lean: 0.5, hold: 0.9, vary: 0.6, v: 3, run: 0.14, light: 1.2 }); }
    this.fx.wave([x, y - r * 0.4, z], r * 2.4 + 2 + n, 0.8 + k * 0.6, 0.45); this.s.play('hit_big', { v: 0.5 + 0.35 * k, rate: 0.95 - 0.12 * k }); this.s.play('trick4', { v: 0.5, rate: 1 + 0.06 * n, delay: 0.05, clear: true }); this.s.play('dash', { v: 0.45, rate: 0.95 }); this.cam.boom(e.p, 0.18 + 0.2 * k); this.cam.punch(4 + n); this.cam.shove(0, -(3 + n), 0); g.leaps.rush = Math.max(g.leaps.rush, 0.45); g.hitch(0.03 + 0.03 * k); this.m.act('Stomp'); g.ui?.trick?.(null, e.n);
  }
  on_trickFail(e) { const { m, g } = this; m.flip(1, 0.7); this.s.play('hurt', { v: 0.4, rate: 1.2 }); this.s.play('hit_snow', { v: 0.7, rate: 0.75 }); this.cam.add(0.3); this.cam.reel(r2(3)); g.ui?.trick?.(null, 0); g.leaps.top(...e.p, 0, 0, 1, 1.2); }
  // They leave their circle, each for somebody.
  on_guard(e) {
    const { g, p } = this, I = g.impacts, l = this.ring.filter((o) => o.pop > 0.3); this.s.play('hurl', { v: 0.6, rate: 1.25, clear: true }); this.s.play('throw', { v: 0.5 }); this.fx.wave([g.pl.x, g.pl.y + 0.8, g.pl.z], e.r + 4.4, 0.9, 0.4); this.cam.punch(2);
    l.forEach((o, i) => {
      const to = e.at[i % e.at.length], a = [o.x, o.y, o.z], b = { ...ball(0.17), q: o.q, seed: o.seed }; o.pop = 0; this.cut(o); const far = Math.hypot(to[0] - a[0], to[1] - a[1], to[2] - a[2]), t = clamp(far / 34, 0.06, 0.2);
      I.run(t, (f) => { b.x = lerp(a[0], to[0], f); b.y = lerp(a[1], to[1], f) + Math.sin(f * Math.PI) * far * 0.07; b.z = lerp(a[2], to[2], f); this.add(b); }, () => { this.cut(b); p.burst(to[0], to[1], to[2], 0.28, { n: 3, lumps: 10, glints: 12 }); if (i < e.at.length) { I.star(to, ICE, 1.6, 0.3); this.star(to, [0, 1, 0], 6, 0.3, { hold: 0.1 }); } this.s.play('hit_snow', { p: to, v: 0.6, spread: 0.12 }); });
    });
  }
}
