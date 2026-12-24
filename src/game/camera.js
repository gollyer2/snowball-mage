// The eye behind the mage: over the right shoulder, further back for bigger snowballs, never inside a
// wall, shaken only by things that deserve it.
import * as THREE from 'three';
import { angleDelta, clamp, damp, lerp, smooth } from '../core/util.js';
import { heightAt } from '../world/height.js';

export class Camera {
  constructor(cam, sight, H) {
    this.cam = cam; this.sight = sight; this.H = H;
    this.yaw = 0; this.pitch = -0.1;
    this.x = 0; this.y = 0; this.z = 0;      // what it looks past, smoothed
    this.dist = 4.6; this.want = 4.6; this.side = 0.72; this.up = 1.62;
    this.fov = 60; this.wide = 0; this.wideV = 0; this.high = 0; this.highTo = 0; this.highT = 0; this.kick = 0; this.trauma = 0; this.t = 0; this.shake = 1; this.give = [0, 0, 0, 0, 0, 0]; this.reeling = [0, 0]; // pushed: place and speed; tilted: angle and speed
    this.after = null; this.near = 0;        // a throw that goes far: { p, k } told anew every frame; the view narrows towards it
    this.heaven = null; this.tilt = 0;       // something great in the sky, told anew every frame: [x, y, z]
    this.free = null;                        // a scripted view: { p, look, fov, to: { p, look }, T: seconds until it is there }
    this.mix = 0; this.baseFov = 60; this.clear = 4.6; this.lift = 0;
    this.v = new THREE.Vector3(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.m = new THREE.Matrix4();
    this.dir = [0, 0, -1];
    this.guide = null; this.hand = 0; this.turned = 0; this.led = [0, 0, 0, 0, 0, 0]; this.lead = [0, 0, 0, 0, 0, 0]; // led by what happens while the mouse rests, told anew every frame: { k, pitch, yaw, back, up, side, fov, q }
  }

  turn(dx, dy, sens) {
    if (Math.abs(dx) + Math.abs(dy) > 1.5) this.take();
    const k = 0.0021 * sens * (this.fov / 60) * (1 - 0.24 * this.near);
    this.yaw -= dx * k;
    this.pitch = clamp(this.pitch - dy * k, -1.35, 1.15);
  }

  // The mouse has been moved: the player has the say, from exactly where the eye looks now.
  take() { this.hand = 1.5; const L = this.led, G = this.lead; if (Math.abs(L[0]) + Math.abs(L[1]) > 1e-4) { this.pitch = clamp(this.pitch + L[0], -1.35, 1.15); this.yaw += L[1]; L[0] = L[1] = G[0] = G[1] = this.turned = 0; } }
  // Eased twice, so that it neither starts nor ends with a jerk.
  follows(dt) {
    const o = this.guide, L = this.led, G = this.lead; this.guide = null; this.hand = Math.max(0, this.hand - dt); const k = o && !(this.hand > 0) ? o.k ?? 1 : 0, q = k > 0 ? o.q || 3 : 3.4;
    const T = k > 0 ? [o.pitch === undefined ? 0 : (o.pitch - this.pitch) * k, o.yaw === undefined ? 0 : angleDelta(this.yaw, o.yaw) * k, (o.back || 0) * k, (o.up || 0) * k, (o.side || 0) * k, o.fov ? (o.fov - this.fov) * k : 0] : NONE;
    for (let i = 0; i < 6; i++) { G[i] = damp(G[i], T[i], q, dt); L[i] = damp(L[i], G[i], q * 1.6, dt); if (!k && Math.abs(L[i]) < 1e-4 && Math.abs(G[i]) < 1e-4) L[i] = G[i] = 0; }
    this.turned = L[1];
  }

  // What is not a number is not let in: it would stay in every later picture.
  add(t) { if (t > 0) this.trauma = Math.min(1, this.trauma + t); }
  // A shake that fades with distance.
  boom(p, k) { const d = Math.hypot(p[0] - this.cam.position.x, p[1] - this.cam.position.y, p[2] - this.cam.position.z); this.add(k * clamp(1.15 - d / (18 + k * 60), 0, 1)); }

  // A push on the eye itself, in metres per second, and one that tilts it: both swing back.
  shove(x, y, z) { if (!Number.isFinite(x + y + z)) return; const k = Math.min(1, this.shake + 0.3), G = this.give; G[3] += x * k; G[4] += y * k; G[5] += z * k; }
  reel(k) { if (Number.isFinite(k)) this.reeling[1] += k * Math.min(1, this.shake + 0.1); }

  // The view springs open (or shut) for a moment. rise: the eye goes up for a while to see over something.
  punch(deg) { if (Number.isFinite(deg)) this.wideV += deg * 26 * Math.max(0.25, Math.min(1, this.shake + 0.25)); }
  rise(m, sec) { this.highTo = m; this.highT = sec; }

  snap(p) { this.x = p.x; this.y = p.y; this.z = p.z; }

  // Everything the eye remembers, as it is at the start.
  rest() {
    this.dist = this.want = this.clear = 4.6; this.side = 0.72; this.up = 1.62; this.tie = 40; this.keep = 14; this.fov = 60;
    this.wide = this.wideV = this.high = this.highTo = this.highT = this.kick = this.trauma = this.near = this.tilt = this.lift = this.mix = 0;
    this.give.fill(0); this.reeling.fill(0); this.led.fill(0); this.lead.fill(0); this.turned = 0; this.guide = null; this.after = this.heaven = null;
  }
  // The eye is somewhere, and looks somewhere. If one number is broken it starts anew behind the mage instead of keeping it.
  sane(f) {
    const c = this.cam, p = c.position, q = c.quaternion, o = this.ok || (this.ok = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
    if (Number.isFinite(p.x + p.y + p.z + q.x + q.y + q.z + q.w + c.fov + this.x + this.y + this.z + this.yaw + this.pitch + this.trauma + this.wideV + this.give[3] + this.reeling[1])) { o.x = this.x; o.y = this.y; o.z = this.z; o.yaw = this.yaw; o.pitch = this.pitch; return true; }
    console.error('the eye had lost its place'); this.rest(); this.free = this.last = null;
    this.x = Number.isFinite(f.x) ? f.x : o.x; this.y = Number.isFinite(f.y) ? f.y : o.y; this.z = Number.isFinite(f.z) ? f.z : o.z; if (!Number.isFinite(this.yaw)) this.yaw = o.yaw; if (!Number.isFinite(this.pitch)) this.pitch = o.pitch;
    return false;
  }

  // f: { x, y, z, ride radius, charge radius, speed, sprint, down }
  update(dt, f) {
    this.follow(dt, f);
    if (!this.sane(f)) this.follow(0, { x: this.x, y: this.y, z: this.z, ride: 0, charge: 0, speed: 0 });
  }
  follow(dt, f) { this.own(dt, f); const o = this.film; this.film = null; if (!o || !(o.k > 0) || this.free) return; const c = this.cam, p = c.position, k = o.k * o.k * (3 - 2 * o.k); this.m.lookAt(this.v.set(...o.p), new THREE.Vector3(...o.look), UP); this.q2.setFromRotationMatrix(this.m); p.set(lerp(p.x, o.p[0], k), lerp(p.y, o.p[1], k), lerp(p.z, o.p[2], k)); c.quaternion.slerp(this.q2, k); c.fov = lerp(c.fov, o.fov, k); } // film: { p, look, fov, k } told anew every frame by whoever has the picture to himself
  own(dt, f) {
    this.t += dt; this.follows(dt); const led = this.led;
    const big = Math.max(f.ride, 0), grow = f.charge;
    const wide = this.far ? 1 : 0;
    const back = (f.ride ? 5.4 + big * 2.75 : 4.6 + grow * 2.75) * (1 + wide * 0.75), up = (f.ride ? 1.9 + big * 0.62 : 1.62 + grow * 0.46) + wide * 0.45, side = (f.ride ? 0.2 : 0.74 + grow * 0.98 + wide * 0.3) + (f.aside || 0);
    const go = grow > 0 ? 6.5 : 4; // the whole ball stays in sight while it grows
    this.want = damp(this.want, back + (f.down ? 1.6 : 0) + (f.keep > 30 ? 1.3 : f.keep ? 0.8 : 0), go, dt); this.up = damp(this.up, up + (f.pull ? 0.42 : 0), go, dt); this.side = damp(this.side, side + (f.pull ? 1.05 : 0), f.pull ? 7 : 4, dt);
    // Level movement is followed at once; steps and landings are smoothed. A snow step runs ahead of the eye for a moment.
    this.tie = f.dash ? 15 : damp(this.tie ?? 40, 40, 7, dt);
    this.x = damp(this.x, f.x, this.tie, dt); this.z = damp(this.z, f.z, this.tie, dt);
    this.y = Math.abs(f.y - this.y) > 6 ? f.y : damp(this.y, f.y, (this.keep = damp(this.keep ?? 14, f.keep || (f.ride ? 9 : 14), 9, dt)), dt);
    // When something great falls out of the sky ahead, the view lifts just far enough to show it and follows it down.
    let lifted = 0; const w = this.heaven, eye = this.cam.position; this.heaven = null;
    if (w) { const ex = w[0] - eye.x, ez = w[2] - eye.z, off = Math.abs(angleDelta(Math.atan2(-ex, -ez), this.yaw)); lifted = clamp(Math.atan2(w[1] - eye.y, Math.hypot(ex, ez)) - this.pitch - this.fov * 0.0056, 0, 0.32) * smooth(0.95, 0.55, off); }
    this.tilt = damp(this.tilt, lifted, lifted > this.tilt ? 3 : 5, dt); const pitch = clamp(this.pitch + this.tilt + led[0], -1.4, 1.2), yaw = this.yaw + led[1];
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const dx = -sy * cp, dy = sp, dz = -cy * cp;
    this.dir = [dx, dy, dz];
    // First sideways from the head, then back.
    const hx = this.x, hz = this.z, over = this.y + this.up, hy = over + (led[3] > 0.02 ? Math.min(led[3], Math.max(0, this.sight.cast(hx, over, hz, 0, 1, 0, led[3] + 0.4, 0.16, true).t - 0.4)) : led[3]); // not through a roof
    let sd = this.side + led[4]; const far = Math.max(1.6, this.want + led[2]);
    const s = this.sight.cast(hx, hy, hz, cy, 0, -sy, sd + 0.3, 0.12, true);
    sd = Math.min(sd, Math.max(0, s.t - 0.3));
    const px = hx + cy * sd, pz = hz - sy * sd;
    // Looking up from below: come closer instead of diving underground.
    const h = this.sight.cast(px, hy, pz, -dx, -dy, -dz, far + 0.35, 0.16, true);
    const room = Math.max(Math.min(2.3, far), h.t - 0.35); // closer than that, walls thin out instead
    this.clear = room < this.clear ? damp(this.clear, room, 26, dt) : damp(this.clear, room, 3.2, dt);
    this.dist = Math.min(far, this.clear);
    let x = px - dx * this.dist, y = hy - dy * this.dist, z = pz - dz * this.dist;
    const G = this.give, d1 = Math.min(dt, 0.03); for (const i of [0, 1, 2]) { G[i + 3] += (-G[i] * 230 - G[i + 3] * 20) * d1; G[i] = clamp(G[i] + G[i + 3] * d1, -0.6, 0.6); } x += G[0]; y += G[1]; z += G[2];
    const W = this.reeling; W[1] += (-W[0] * 150 - W[1] * 15) * d1; W[0] = clamp(W[0] + W[1] * d1, -0.2, 0.2);
    const g = heightAt(this.H, x, z) + 0.38;
    if (y < g) y = g; if (this.low !== undefined) { y = Math.max(y, this.low); this.low = undefined; } // told anew every frame: no lower than this
    // High enough to see the mage's feet over whatever rises in between.
    let lift = 0;
    for (let u = 0.2; u < 0.85; u += 0.15) lift = Math.max(lift, (heightAt(this.H, lerp(x, f.x, u), lerp(z, f.z, u)) + 0.14 - (f.y + 0.2) * u) / (1 - u) - y);
    this.lift = damp(this.lift, clamp(lift, 0, 3), 7, dt); y += this.lift;
    this.highT -= dt; this.high = damp(this.high, this.highT > 0 ? this.highTo : 0, this.highT > 0 ? 5.5 : 2.2, dt); y += this.high; x -= dx * this.high * 0.35; z -= dz * this.high * 0.35;
    // Shake.
    this.trauma = Math.max(0, this.trauma - dt * 1.35);
    const a = this.trauma * this.trauma * this.shake, T = this.t;
    const n = (k, b) => Math.sin(T * k + b) * 0.6 + Math.sin(T * k * 2.13 + b * 1.7) * 0.4;
    x += n(31, 1) * a * 0.32; y += n(27, 2) * a * 0.32; z += n(29, 3) * a * 0.32;
    this.kick = damp(this.kick, 0, 9, dt); this.wideV += (-this.wide * 190 - this.wideV * 20) * Math.min(dt, 0.03); this.wide = clamp(this.wide + this.wideV * Math.min(dt, 0.03), -12, 22);
    this.fov = damp(this.fov, this.baseFov + (f.skate ? clamp((f.speed - 6) * 1.1, 0, 11) : f.sprint ? 6 : 0) + (f.ride ? clamp(f.speed * 0.45, 0, 11) : 0) - (grow > 0 ? 3 : 0) + (f.dash ? 15 : 0), f.dash ? 13 : 6, dt);
    let close = 0; const q = this.after; this.after = null;
    if (q) { const ex = q.p[0] - eye.x, ey = q.p[1] - eye.y, ez = q.p[2] - eye.z, l = Math.hypot(ex, ey, ez) + 1e-3; close = q.k * smooth(0.90, 0.965, (ex * dx + ey * dy + ez * dz) / l); }
    this.near = damp(this.near, close, close > this.near ? 1.9 : 3.4, dt);
    const c = this.cam;
    c.position.set(x, y, z);
    this.e.set(pitch - this.high * 0.035 + this.kick * 0.03 + n(23, 5) * a * 0.03, yaw + n(21, 7) * a * 0.03, n(19, 9) * a * 0.045 + (f.lean || 0) + W[0]);
    c.quaternion.setFromEuler(this.e);
    c.fov = (this.fov + this.wide + led[5]) * (1 - 0.24 * this.near);
    if (this.free || this.mix > 0.001) {
      this.mix = damp(this.mix, this.free ? 1 : 0, this.free?.speed || this.quick || 3, dt); if (this.mix < 0.002 && !this.free) this.quick = 0;
      const v = this.free || this.last;
      if (v) {
        this.last = v; let { p, look } = v;
        if (v.to) { v.t = Math.min(v.T, (v.t || 0) + dt); const q = smooth(0, 1, v.t / v.T), go = (w, i) => lerp(v.p[i], w, q), see = (w, i) => lerp(v.look[i], w, q); p = v.to.p.map(go); look = v.to.look.map(see); } // it travels to another place while it looks
        const k = this.mix * this.mix * (3 - 2 * this.mix);
        this.m.lookAt(this.v.set(...p), new THREE.Vector3(...look), UP);
        this.q2.setFromRotationMatrix(this.m);
        const u = v.hold ? 1 : k;
        c.position.set(lerp(x, p[0], u) + n(31, 1) * a * 0.3, lerp(y, p[1], u) + n(27, 2) * a * 0.3, lerp(z, p[2], u) + n(29, 3) * a * 0.3);
        c.quaternion.slerp(this.q2, u);
        c.fov = lerp(this.fov, v.fov || 55, u);
      }
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0), NONE = [0, 0, 0, 0, 0, 0];
