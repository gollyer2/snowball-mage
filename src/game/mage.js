// The mage: which movement plays when, how the body turns towards the aim while the legs run, the cloak
// and scarves, footprints, breath, and the light at the tip of the staff.
import * as THREE from 'three';
import { angleDelta, clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { Actor } from '../render/actor.js';
import { Cloth } from '../render/cloth.js';
import { U } from '../render/glsl.js';
import { P, SOIL } from '../render/particles.js';
import { heightAt, LAKE, overLake } from '../world/height.js';
import { K, TINT } from './kinds.js';
import { NODES } from './spells.js';

const LOW = /^(Root|Hips|Thigh|Shin|Foot|Toe)/;
const LOOPS = { Idle: 1, Walk: 1, Run: 1, Sprint: 1, Fall: 1, Ride: 1, Glide: 1, Charge: 1, Cheer: 1, Skate: 1, Dive: 1, Swing: 1, Carry: 1, Wind: 1, Tuck: 1, Hand: 1 };
const GAIT = [['Idle', 0], ['Walk', 1.6], ['Run', 5.2], ['Sprint', 9]];
// How a short movement comes and goes, whether it takes the legs with it, and whether it may do so in the air (air) or on a ball (ride).
const SHORT = {
  ThrowA: { in: 0.03, out: 0.2, legs: 0 }, ThrowB: { in: 0.03, out: 0.2, legs: 0 }, ThrowC: { in: 0.03, out: 0.2, legs: 0 },
  BigThrow: { in: 0.02, out: 0.25, legs: 0.5 }, Slam: { in: 0.05, out: 0.25, legs: 0.8 }, Hit: { in: 0.03, out: 0.15, legs: 0.6 }, Dash: { in: 0.03, out: 0.12, legs: 1 }, Land: { in: 0.02, out: 0.14, legs: 1 },
  Whirl: { in: 0.01, out: 0.22, legs: 1, air: 1 }, Skid: { in: 0.05, out: 0.2, legs: 1 }, Twirl: { in: 0.04, out: 0.16, legs: 1, air: 1 }, Tuck: { in: 0.07, out: 0.15, legs: 1, air: 1, ride: 1 }, Stomp: { in: 0.02, out: 0.26, legs: 1 }, Vault: { in: 0.03, out: 0.14, legs: 1, air: 1, ride: 1 },
  Hurl: { in: 0.02, out: 0.24, legs: 0.7 }, Summon: { in: 0.08, out: 0.25, legs: 0.7 }, Halt: { in: 0.06, out: 0.2, legs: 0.7 }, Unwind: { in: 0.08, out: 0.25, legs: 0.7 }, Sweep: { in: 0.06, out: 0.22, legs: 0.5 }, Catch: { in: 0.03, out: 0.18, legs: 0 },
};
const SELF = new Set(['Land', 'Hit', 'Dash', 'Whirl', 'Skid', 'Twirl', 'Stomp', 'Vault', 'Tuck']); // these turn nobody towards the aim
const ARMS = { gravity: [1.2, 0.5, 2.6], time: [2.0, 1.5, 0.5], fire: TINT[K.fire], ice: TINT[K.ice], mix: TINT[K.shock] };

export class Mage {
  constructor(game, gltf, cut) { // cut: another figure on the same bones
    this.g = game;
    const a = (this.a = cut || new Actor(game.engine, gltf, { bump: 1, coat: true }));
    this.root = a.root; this.root.rotation.order = 'YXZ';
    const B = (this.b = (n) => a.bones.get(n));
    this.tip = B('StaffTip') || B('Staff') || B('HandR');
    // Every movement in two halves: legs and hips, and all above.
    this.play = {};
    for (const [n, c] of a.clips) {
      const half = (low) => { const k = new THREE.AnimationClip(n + (low ? '_low' : '_up'), c.duration, c.tracks.filter((t) => LOW.test(t.name) === low)); const x = a.mixer.clipAction(k); x.play(); x.paused = true; x.setEffectiveWeight(0); return x; };
      this.play[n] = { up: half(false), low: half(true), len: c.duration, t: 0, w: 0 };
    }
    this.base = { Idle: 1 }; this.phase = 0; this.stand = 0;
    this.shot = null; this.last = null; this.hold = 0; this.holdT = 0; this.jumpT = 9; this.up = 0;
    this.yaw = 0; this.twist = 0; this.pitch = 0; this.aimT = 0; this.back = 1; this.leanX = 0; this.leanZ = 0;
    this.feet = ['L', 'R'].map((s) => ({ b: B('Foot' + s), up: false, h: 0.1 }));
    this.face = null; // where to look while the camera is somewhere else
    this.clean = {}; // the bones that are turned by hand, as the movement alone would have them
    this.spin = 0; this.raise = 0; this.roll = 0; this.gone = null;
    this.over = null; this.hop = null; this.sway = [0, 0, 0, 0]; this.powder = 0; // head over heels · up onto a ball · bent by a push (x, z and their speeds) · snow on the robe
    this.breath = 0; this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion();
    this.tint = [...TINT[0]]; this.glow = 0.4;
    a.mixer.update(0);
    this.root.updateMatrixWorld(true);
    for (const f of this.feet) if (f.b) f.h = f.b.getWorldPosition(this.v).y;
    this.cloth = this.sew(a.bones);
  }

  sew(bones) {
    const chain = (n, k) => { const l = []; for (let i = 0; i < k; i++) { const b = bones.get(`${n}_${i}`); if (!b) return null; l.push(b); } return l; };
    const many = (n, m, k) => { const l = []; for (let i = 0; i < m; i++) { const c = chain(n + i, k); if (c) l.push(c); } return l; };
    const S = [], add = (name, chains, o) => { chains = chains.filter(Boolean); if (chains.length) S.push({ name, chains, parent: chains[0][0].parent, ...o }); };
    add('cloak', many('Cloak', 7, 5), { hold: [0.12, 0.004], weight: 1.15, air: 2.2, wide: true, thick: 0.035, follow: 0.75, felt: 5 });
    add('skirt', many('Skirt', 8, 2), { hold: [0.2, 0.05], weight: 1, air: 1.4, wide: true, ring: true, thick: 0.02, follow: 0.5, felt: 5 });
    add('scarf', [chain('ScarfA', 8), chain('ScarfB', 8)], { hold: [0.05, 0.0008], weight: 0.7, air: 3.6, thick: 0.05, over: 'cloak', follow: 0.5, felt: 8, grips: [bones.get('HandL'), bones.get('HandR')], at: 6 });
    add('hat', [chain('Hat', 4)], { hold: [0.3, 0.08], weight: 0.5, air: 1.2, thick: 0.02 });
    if (!S.length) return null;
    const c = new Cloth(S); this.scarf = c.sets.find((s) => s.name === 'scarf');
    return c;
  }

  // Head over heels round the hips. way: 1 forwards, -1 backwards; low: along the ground
  flip(way, T, low = false) { this.over = { t: 0, T, way, low }; this.act('Tuck', { len: T }); }
  // Bent along x, z by a push, in radians per second; the body springs back.
  tipBy(x, z, k) { this.sway[2] += x * k; this.sway[3] += z * k; }
  // Snow on the hat and the shoulders, and off again.
  dusty(k) { this.powder = Math.max(this.powder, k); }
  shake(k) {
    const w = this.powder * k; if (w < 0.08) return; this.powder -= w; const p = this.g.parts, { pl } = this.g;
    for (let i = 0; i < 26 * w * p.quality; i++) { const a = Math.random() * TAU, u = 1 + Math.random() * 2, h = 0.7 + Math.random() * 1.1; p.puff(P.powder, pl.x + Math.cos(a) * 0.25, pl.y + h, pl.z + Math.sin(a) * 0.25, pl.vx * 0.4 + Math.cos(a) * u, 0.3 + Math.random(), pl.vz * 0.4 + Math.sin(a) * u, 0.4 + Math.random() * 0.3, 0.06, 0.28, { a: 0.4, drag: 3, pull: 2 }); }
  }

  // Starts a short movement. Jumping, falling and lying down follow from what the body does. o: { from: where in it to begin, len: how long }
  act(name, sec) {
    if (name === 'JumpUp') { this.jumpT = 0; return; }
    if (name === 'Down') return;
    if (name === 'Charge') { this.holdT = sec || 0.6; return; }
    if (!this.play[name]) return;
    if (name === 'Land' && (this.g.speed > 4 || this.over)) return;
    this.last = this.shot; this.shot = { name, t: sec?.from || 0, e: 0, len: sec?.len, from: sec?.from || 0, ...SHORT[name] };
    if (!SELF.has(name)) this.aimT = 0.9;
  }

  fresh() { this.gone = this.over = this.hop = null; this.spin = this.raise = this.roll = this.powder = 0; this.sway.fill(0); this.shot = this.last = null; this.veil(0); }

  // Apart into powder, and whole again with a turn. d: the way, on the ground.
  vanish(d) { this.gone = { t: 0, d, back: -1 }; this.shot = this.last = this.over = this.hop = null; this.powder = 0; }
  appear(d) {
    const q = this.gone || (this.gone = { t: 0.2, d, back: -1 }); q.back = q.t; q.d = d; this.yaw = Math.atan2(d[0], d[1]); this.act('Dash'); // out of the powder at a run, straight ahead
    this.cloth?.push(-d[0] * 9, 2.5, -d[1] * 9);
  }
  // k: how much of the body is powder
  veil(k, d) {
    const u = this.a.u.uGone.value, show = k < 0.985;
    if (d) u.set(k, -d[0] * 1.15, 0.05, -d[1] * 1.15); else u.x = k;
    for (const m of this.a.meshes) m.visible = show; for (const c of this.a.shadows) c.visible = this.a.on && k < 0.5;
  }

  // Out of sight, inside something.
  // Snow on the robe, 0…1.
  warm(k, r) { for (const n of ['Mage_Body', 'Mage_Cloak', 'Mage_Scarf']) this.a.parts.get(n)?.material.uniforms.uWarm?.value.set(k, r); }
  coat(k) { if (k === this.coated) return; this.coated = k; for (const n of ['Mage_Body', 'Mage_Cloak', 'Mage_Scarf']) { const u = this.a.parts.get(n)?.material.uniforms.uCoat; if (u) u.value = n === 'Mage_Scarf' ? k * 0.55 : k; } }
  hide(v) { if (v === !!this.hid) return; this.hid = v; for (const m of this.a.meshes) m.visible = !v; for (const c of this.a.shadows) c.visible = this.a.on && !v; }

  tipAt() { this.v.setFromMatrixPosition(this.tip.matrixWorld); return [this.v.x, this.v.y, this.v.z]; }

  update(dt, lamps) {
    const g = this.g, { pl, spells: s } = g, a = this.a, cam = g.camera, view = cam.yaw + Math.PI, live = g.portrait.on, still = g.paused && !live; // the picture on the mage's own page goes on moving
    if (still) dt = 0;
    const v = live ? 0 : g.speed, W0 = g.powers?.pose, own_ = W0?.on ? W0 : null, moving = v > 0.4 && !pl.ride, air = !pl.ground && pl.air > 0.09 && !pl.ride;
    this.jumpT += dt; this.aimT = Math.max(0, this.aimT - dt); this.holdT = Math.max(0, this.holdT - dt);
    const own = s.carry.on, charging = !own && (s.charge > 0 || this.holdT > 0 || (s.holding && s.held > 0.2)), wound = own && own.step > 0;
    if (charging || own) this.aimT = 0.6;

    // --- which way the hips and the chest look
    const aim = this.aimT > 0 || g.menu === 'face';
    let want = this.yaw, dir = 1;
    if (live) want = this.face; else if (moving) {
      // Slow, or pressed against something, the speed points anywhere: then he looks where he is being sent.
      const mv = g.move, way = v < 2.2 ? (mv.mx || mv.mz ? Math.atan2(mv.mx, mv.mz) : this.yaw + (this.back < 0 ? Math.PI : 0)) : Math.atan2(pl.vx, pl.vz), d = angleDelta(view, way);
      if (aim) { if (Math.abs(d) > (this.back < 0 ? 1.55 : 1.9)) dir = -1; want = view + clamp(dir < 0 ? angleDelta(Math.PI, d) : d, -0.95, 0.95); } else want = way; // sideways the hips turn only half, the chest stays on the aim
    } else if (aim || pl.ride) want = pl.ride && v > 2 && !aim ? Math.atan2(pl.vx, pl.vz) : view; else if (this.face != null) want = this.face; else if (Math.abs(angleDelta(this.yaw, view)) > 1.25) want = view;
    this.back = dir;
    const wasYaw = this.yaw;
    // While he aims the hips always come round by the front, never through his back; and nobody turns faster than a body can.
    const off = angleDelta(view, this.yaw), turn = aim && !live && !pl.ride ? angleDelta(view, want) - off : angleDelta(this.yaw, want), most = 15 * dt;
    this.yaw += clamp(turn * (1 - Math.exp(-dt * (moving ? 13 : 9))), -most, most);
    const rate = dt > 0 ? clamp(angleDelta(wasYaw, this.yaw) / dt, -8, 8) : 0;
    const to = angleDelta(this.yaw, view), ease = 1 - smooth(1.5, 2.6, Math.abs(to)); // straight behind him there is no left or right: the chest lets go before it would have to whip round
    const tw = live ? 0 : (aim ? clamp(to, -1.05, 1.05) : clamp(to, -0.7, 0.7) * (moving ? 0.25 : 0.45)) * ease;
    this.twist = damp(this.twist, tw, 14, dt); this.pitch = damp(this.pitch, aim ? clamp(cam.pitch, -0.8, 0.8) : 0, 12, dt);
    const skate = pl.skate && !pl.ride && !pl.down;
    this.leanZ = damp(this.leanZ, skate ? clamp(pl.carve * 0.115 * clamp01(v / 9), -0.62, 0.62) : moving ? clamp(-rate * 0.05 * clamp01(v / 6), -0.22, 0.22) : 0, skate ? 11 : 8, dt);
    this.roll = damp(this.roll, skate ? clamp(-pl.carve * 0.016, -0.07, 0.07) : 0, 5, dt); this.spin = Math.abs(this.spin) < 0.004 ? 0 : damp(this.spin, 0, 8.5, dt);
    this.raise = damp(this.raise, skate ? (pl.ice ? 0.05 : pl.y - heightAt(g.world.H, pl.x, pl.z) < 0.35 ? 0.185 : 0.11) : 0, skate ? 16 : 11, dt);

    // --- the slow layer: standing, running, falling
    const T = {};
    if (pl.down) T.Down = 1;
    else if (own_) T[own_.clip] = 1;
    else if (this.up > 0) T.GetUp = 1;
    else if (g.cheer) T.Cheer = 1;
    else if (pl.ride) T.Ride = 1;
    else if (pl.glide) T.Glide = 1;
    else if (air) { if (this.jumpT < 0.34 && pl.vy > 0) T.JumpUp = 1; else T.Fall = 1; } else if (skate) T.Skate = 1; else {
      let i = 0; while (i < 2 && v > GAIT[i + 1][1]) i++;
      const k = clamp01((v - GAIT[i][1]) / (GAIT[i + 1][1] - GAIT[i][1])); T[GAIT[i][0]] = 1 - k; T[GAIT[i + 1][0]] = k;
    }
    if (pl.down) { this.wasDown = true; } else if (this.wasDown) { this.wasDown = false; this.up = this.play.GetUp?.len || 0; g.leaps?.rise(); } this.up = Math.max(0, this.up - dt);
    let sum = 0;
    for (const n in this.play) { const p = this.play[n], q = T[n] || 0; p.w = damp(p.w, q, q > p.w ? 16 : 13, dt); if (p.w < 0.004 && !q) p.w = 0; sum += p.w; }
    if (sum < 1e-3) { this.play.Idle.w = sum = 1; }

    // --- time in each: feet keep step with the ground
    let stride = 0, sw = 0;
    for (const [n, sp] of GAIT) if (sp && this.play[n]) { const p = this.play[n]; stride += p.w * p.len * sp; sw += p.w; }
    if (sw > 0.01) this.phase = (this.phase + (dt * (own_ ? Math.max(own_.v, 3) : Math.max(v, 0.7) * dir)) / (stride / sw) + 1) % 1;
    for (const n in this.play) {
      const p = this.play[n];
      if (own_?.t != null && n === own_.clip) p.t = own_.t * p.len;
      else if (n === 'Walk' || n === 'Run' || n === 'Sprint') p.t = this.phase * p.len;
      else if (n === 'Ride') p.t = (p.t + dt * clamp(v / 9, 0.35, 2.2)) % p.len;
      else if (n === 'Skate') { const was = p.t / p.len; p.t = (p.t + dt * (g.move.mx || g.move.mz ? clamp(v / 12, 0.6, 1.25) : 0.35)) % p.len; const now = p.t / p.len; if (T.Skate) { if (was < 0.2 && now >= 0.2) g.moves?.stride(1); if (was < 0.7 && now >= 0.7) g.moves?.stride(-1); } }
      else if (LOOPS[n]) p.t = (p.t + dt) % p.len;
      else if (T[n]) p.t = Math.min(p.len - 1e-3, p.w < 0.05 && n !== 'Down' && n !== 'GetUp' ? 0 : p.t + dt); else if (!SHORT[n] && p.w === 0) p.t = 0;
    }

    // --- the quick layer: throws and blows
    const step = (q) => { if (!q) return null; q.t += dt; const L = q.len ?? this.play[q.name].len; q.e = Math.min(smooth(0, q.in, q.t - (q.from || 0)), 1 - smooth(L - q.out, L, q.t)); return q.t >= L ? null : q; };
    this.shot = step(this.shot); if (this.last) { this.last.fade = (this.last.fade ?? 1) - dt * 14; this.last = this.last.fade > 0 ? step(this.last) : null; if (this.last) this.last.e *= this.last.fade; }
    this.hold = damp(this.hold, charging && !this.shot && !pl.down ? 1 : 0, charging ? 13 : 9, dt); const free = own && !pl.down && this.shot?.name !== 'Hurl';
    this.bear = damp(this.bear || 0, free ? 1 : 0, free ? 9 : 12, dt); this.wound = damp(this.wound || 0, wound && free ? 0.55 + own.step * 0.09 : 0, wound ? 21 : 12, dt);
    const calm = skate ? 0 : 1 - smooth(0.6, 3, v), may = (q) => (pl.down || own_ ? 0 : pl.ride ? q?.ride || 0 : air ? q?.air || 0 : 1);
    const layer = [[this.shot?.name, this.shot?.e || 0, this.shot?.legs || 0, may(this.shot)], [this.last?.name, this.last?.e || 0, this.last?.legs || 0, may(this.last)], ['Wind', this.wound, 0.25, may()], ['Carry', this.bear, 0, may()], ['Charge', this.hold, 0, may()]];
    const W = {}; for (const n in this.play) W[n] = [0, 0];
    let ru = 1, rl = 1;
    for (const [n, e, legs, feet] of layer) if (n && W[n] && e > 0) { const k = e * Math.max(legs, calm) * feet; W[n][0] += ru * e; ru *= 1 - e; W[n][1] += rl * k; rl *= 1 - k; }
    for (const n in this.play) {
      const p = this.play[n], q = this.shot?.name === n ? this.shot : this.last?.name === n ? this.last : null, t = q ? (LOOPS[n] ? q.t % p.len : Math.min(q.t, p.len - 1e-3)) : p.t;
      p.up.time = p.low.time = t; p.up.setEffectiveWeight(W[n][0] + (ru * p.w) / sum); p.low.setEffectiveWeight(W[n][1] + (rl * p.w) / sum);
    }
    for (const n of BENT) { const b = this.b(n), q = this.clean[n]; if (b && q) b.quaternion.copy(q); } // three.js writes a bone only when its movement has changed: where a pose stands still, the last picture's bend would stay in it and be added again, and he would turn for ever
    a.mixer.update(0); for (const n of BENT) { const b = this.b(n); if (b) (this.clean[n] = this.clean[n] || new THREE.Quaternion()).copy(b.quaternion); }

    // --- place, lean, and the turn of the chest towards the aim
    const R = this.root; let px = pl.x, py = pl.y + this.raise, pz = pl.z, ax = 0;
    if (this.hop) { // up first and then in, so that the way leads round the ball
      const q = this.hop, u = (q.t += dt) / q.T; if (u >= 1 || (!pl.ride && q.t > 0.12)) this.hop = null; else { const h = u ** 1.8, w = 1 - (1 - u) ** 2.2; px = lerp(q.from[0], px, h); pz = lerp(q.from[2], pz, h); py = lerp(q.from[1], py, w) + 4 * u * (1 - u) * q.up; }
    }
    if (this.over) { // round the hips; along the ground they come down low
      const q = this.over, u = (q.t += dt) / q.T; if (u >= 1) this.over = null; else { ax = q.way * TAU * lerp(u, smooth(0, 1, u), 0.6); const h = 0.86, c = q.low ? h - 0.36 * Math.abs(Math.sin(ax)) - 0.14 * Math.sin(ax / 2) ** 2 : h; py += c - h * Math.cos(ax); px -= h * Math.sin(ax) * Math.sin(this.yaw); pz -= h * Math.sin(ax) * Math.cos(this.yaw); }
    }
    R.position.set(px, py, pz); R.rotation.set(ax, this.yaw + this.spin, this.leanZ);
    const E = this.sway, d1 = Math.min(dt, 0.04), lx = pl.ride ? g.move.mx * 0.13 : 0, lz = pl.ride ? g.move.mz * 0.13 : 0; // a rider leans into it
    for (const i of [0, 1]) { E[i + 2] += ((i ? lz : lx) - E[i]) * 120 * d1 - E[i + 2] * 12.5 * d1; E[i] = clamp(E[i] + E[i + 2] * d1, -0.6, 0.6); }
    const el = Math.hypot(E[0], E[1]); if (el > 0.003 && !pl.down) R.quaternion.premultiply(TMP.setFromAxisAngle(this.v.set(E[1] / el, 0, -E[0] / el), el));
    if (this.gone) { const q = this.gone; q.t += dt; if (q.back < 0 && q.t > 0.5) q.back = q.t; const k = Math.min(smooth(0, 0.075, q.t), q.back < 0 ? 1 : 1 - smooth(0.0, 0.15, q.t - q.back)); if (q.back >= 0 && q.t - q.back > 0.15) { this.gone = null; this.veil(0); } else this.veil(k, q.d); }
    if (W0?.k > 0.002 && !pl.down) { R.position.lerp(this.v.set(pl.x, pl.y, pl.z).add(W0.o), W0.k); R.quaternion.slerp(W0.q, W0.k); } // a skill has the body
    R.updateMatrixWorld(true);
    const bend = (n, k, p) => { const b = this.b(n); if (!b) return; b.parent.getWorldQuaternion(this.q).invert(); const ry = this.twist * k * (1 - clamp01(Math.abs(this.spin))) * (this.over ? 0 : 1), x = Math.cos(view), z = -Math.sin(view); this.q2.setFromAxisAngle(this.v.set(0, 1, 0), ry); if (p) this.q2.premultiply(TMP.setFromAxisAngle(this.v.set(x, 0, z), this.pitch * p)); b.quaternion.premultiply(TMP.copy(this.q).multiply(this.q2).multiply(this.q.invert())); b.updateMatrixWorld(true); };
    if (!pl.down && !this.over && !(W0?.k > 0.5)) { bend('Spine', 0.36, 0.25); bend('Chest', 0.4, 0.4); bend('Head', 0.24, 0.12); }

    // --- cloth
    if (this.cloth) {
      const at = (n) => { const b = this.b(n); return b ? this.v.setFromMatrixPosition(b.matrixWorld) : this.v.set(pl.x, pl.y, pl.z); };
      const cap = (n1, n2, r, dy = 0) => { const x = at(n1), l = [x.x, x.y + dy, x.z]; const y = at(n2); return [...l, y.x, y.y, y.z, r]; };
      const caps = [cap('Hips', 'Chest', 0.27, -0.08), cap('ThighL', 'ShinL', 0.15), cap('ThighR', 'ShinR', 0.15), cap('ShinL', 'FootL', 0.15), cap('ShinR', 'FootR', 0.15)];
      const w = U.uWind.value, H = g.world.H, base = pl.y + this.raise - 0.02;
      this.wind = this.wind || new THREE.Vector3(); this.wind.set(w.x * 1.5, 0, w.z * 1.5);
      if (g.stopped) this.wind.set(0, 0, 0);
      const ground = pl.ground && !pl.ride ? (x, z) => Math.min(base, heightAt(H, x, z)) : () => pl.y - 3;
      if (this.scarf) { const h = at('Head'); this.scarf.brim = this.scarf.grip > 0.05 ? [h.x, h.y + 0.42, h.z, 0.6, 0.18] : null; }
      this.cloth.update(dt, this.wind, caps, ground, { scarf: pl.glide ? 26 : g.powers?.lift || 0 }, g.time);
    }
    a.settle();
    const cd = cam.free || g.fly ? 9 : cam.dist; a.u.uLook.value.w = damp(a.u.uLook.value.w, smooth(0.75, 1.5, cd), 12, dt || 0.016);
    a.u.uLook.value.x = damp(a.u.uLook.value.x, pl.ice ? 0.07 : 0, 5, dt); a.u.uLook.value.z = g.leaps ? (g.leaps.hit = Math.max(0, (g.leaps.hit || 0) - dt * 9)) * 0.55 : 0;
    this.powder = Math.max(0, this.powder - dt * (v > 5 ? 0.16 : 0.07)); this.white = damp(this.white || 0, this.powder, 7, dt); for (const m of a.meshes) { const u = m.material.uniforms.uKind; if (u) u.value.z = this.white < 0.02 ? 0 : this.white * 0.8; }

    // --- prints and steps
    const H = g.world.H;
    if (pl.ground && !pl.ride && !pl.down && !skate && !this.gone && !this.over && this.raise < 0.05 && dt > 0) for (const f of this.feet) {
      if (!f.b) continue;
      this.v.setFromMatrixPosition(f.b.matrixWorld);
      const gy = heightAt(H, this.v.x, this.v.z), h = this.v.y - Math.max(pl.y, 0 * gy) - f.h;
      if (h > 0.075) f.up = true;
      else if (f.up && h < 0.03) {
        f.up = false;
        const ice = overLake(this.v.x, this.v.z) && gy < LAKE.level, on = pl.y - Math.max(gy, -1.55) > 0.45, k = clamp01(v / 9);
        if (!ice && !on) { g.snow.print(this.v.x + Math.sin(this.yaw) * 0.07, this.v.z + Math.cos(this.yaw) * 0.07, 0.22, 0.12 + (own ? 0.05 + own.heavy * 0.07 : 0), 0.04, this.yaw); if (own && own.heavy > 0.35) g.camera.add(own.heavy * 0.05); const lawn = g.impacts.grass(this.v.x, this.v.z); this.lawn = lawn; if (v > 4 && lawn) { for (let i = 0; i < 3 + k * 5; i++) g.parts.crumb(this.v.x, gy + 0.06, this.v.z, -pl.vx * 0.18 + (Math.random() - 0.5) * 1.8, 1.2 + Math.random() * 2, -pl.vz * 0.18 + (Math.random() - 0.5) * 1.8, 0.014 + Math.random() * Math.random() * 0.035, 1.2); g.parts.puff(P.powder, this.v.x, gy + 0.06, this.v.z, -pl.vx * 0.1, 0.45, -pl.vz * 0.1, 0.45 + Math.random() * 0.25, 0.06, 0.30, { c: SOIL, a: 0.26, drag: 2.6, pull: 1.4 }); } else if (v > 4) for (let i = 0; i < 2 + k * 3; i++) g.parts.puff(P.powder, this.v.x, gy + 0.06, this.v.z, -pl.vx * 0.12 + (Math.random() - 0.5), 0.5 + Math.random() * 0.8, -pl.vz * 0.12 + (Math.random() - 0.5), 0.4 + Math.random() * 0.3, 0.05, 0.26, { a: 0.42, drag: 2.4, pull: 2 }); }
        g.sound.play(ice ? 'step_ice' : on ? 'step_wood' : this.lawn ? 'step_turf' : 'step_snow', { v: 0.13 + k * 0.17 + (own ? 0.05 + own.heavy * 0.12 : 0), rate: own ? 1 - own.heavy * 0.14 : 1, spread: 0.08, clear: true });
      }
    } else for (const f of this.feet) f.up = true;

    // --- breath and staff light
    this.breath += dt * (0.32 + clamp01(v / 9) * 0.5);
    if (this.breath > 1 && !g.paused && !g.stopped) { this.breath = 0; const h = this.b('Head'); if (h && v < 5.5 && !air) { this.v.setFromMatrixPosition(h.matrixWorld); const y = this.yaw + this.twist, x = this.v.x + Math.sin(y) * 0.3, z = this.v.z + Math.cos(y) * 0.3; for (let i = 0; i < 3; i++) g.parts.puff(P.mist, x, this.v.y + 0.12, z, Math.sin(y) * (0.6 + i * 0.2) + pl.vx * 0.7, 0.16, Math.cos(y) * (0.6 + i * 0.2) + pl.vz * 0.7, 1.1 + i * 0.2, 0.05, 0.32, { a: 0.2, drag: 1.6, pull: -0.2 }); } }
    const plain = own ? !own.id : s.holding === 'left' || (s.release > 0 && !s.kind) || g.time - s.plainT < 0.7, id = own ? own.id : s.holding === 'right' ? s.casting : plain ? null : s.spell, node = id && NODES[id], tint = node && s.cd[id] <= 0 ? (node.kind !== undefined ? TINT[node.kind] : ARMS[node.arm]) || TINT[0] : TINT[0];
    for (let i = 0; i < 3; i++) this.tint[i] = damp(this.tint[i], tint[i], 5, dt);
    this.glow = damp(this.glow, 0.45 + (this.shot && /Throw|Slam/.test(this.shot.name) ? 1.6 * (1 - this.shot.t * 2.4) : 0) + (charging ? 0.5 : own ? 0.35 + own.step * 0.22 : 0), 14, dt);
    if (a.crystalTint) a.crystalTint.value.set(...this.tint).multiplyScalar(0.7 + this.glow * 0.8);
    a.u.uLook.value.y = 0;
    const [x, y, z] = this.tipAt();
    if (a.on) lamps.push([x, y, z, 5.5, this.tint[0] * this.glow, this.tint[1] * this.glow, this.tint[2] * this.glow]);
  }
}
const TMP = new THREE.Quaternion();
const BENT = ['Spine', 'Chest', 'Head'];
