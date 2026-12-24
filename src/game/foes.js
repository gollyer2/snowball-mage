// The cinderlings: small stoves with legs and bad manners. The simulation says where they are and what
// they are up to; here they get bodies, movement, a glow and a trail of sparks.
import { angleDelta, clamp, clamp01, damp, lerp, smooth } from '../core/util.js';
import { Actor } from '../render/actor.js';
import { U } from '../render/glsl.js';
import { P, S } from '../render/particles.js';
import { heightAt } from '../world/height.js';

export const MOST = 20;
const N = 10, CLIP = ['Run', 'Leap', 'Frozen', 'Dizzy', '', 'Dizzy', 'Idle', 'Run', 'Idle', 'Dizzy', 'Run', 'Frozen'];

export class Foes {
  constructor(game, gltf) {
    this.g = game; this.by = new Map(); this.count = 0;
    this.pool = Array.from({ length: MOST }, () => {
      const a = new Actor(game.engine, gltf, { clone: true, fire: 1.1, snow: 0.55, frost: 0.56 });
      a.root.rotation.order = 'YXZ';
      const play = {};
      for (const n of ['Idle', 'Run', 'Leap', 'Dizzy', 'Frozen']) { const x = a.action(n, n === 'Idle' || n === 'Run' || n === 'Dizzy'); if (x) { x.play(); x.setEffectiveWeight(0); play[n] = { a: x, w: 0 }; } }
      a.show(false);
      return { a, play, ice: game.icicles.hang('cinderling', a, { T: 0.5, thick: 1.5, long: 1.2 }), id: 0, yaw: 0, now: '', cold: 0, hot: 0, hop: 0, born: 0, k: 0 };
    });
  }

  state(m) { this.prev = this.cur || m.foes; this.cur = m.foes; }
  clear() { for (const f of this.pool) { f.a.show(false); this.g.icicles.bare(f.ice); f.sh = undefined; f.idle = false; f.late = 0; f.id = 0; } this.by.clear(); this.prev = this.cur = null; this.count = 0; }

  update(dt, lamps) {
    const g = this.g, A = this.cur, B = this.prev;
    if (!A) return;
    if (g.paused) dt = 0;
    const t = U.uAlpha.value, seen = new Set(), H = g.world.H, cam = g.engine.cam.position, pl = g.engine.planes, wait = g.stopped ? 0 : 1;
    this.count = 0; const glow = [];
    for (let i = 0; i < A.length; i += N) {
      const id = A[i]; seen.add(id);
      let f = this.by.get(id);
      if (A[i + 5] === 4) { if (f) f.a.show(false); continue; } // it lies there in pieces
      if (!f) {
        f = this.pool.find((q) => !q.id);
        if (!f) continue;
        this.by.set(id, f); f.id = id; f.now = ''; f.cold = 0; f.hot = 0; f.born = 0; f.yaw = A[i + 4]; f.last = -1; g.icicles.bare(f.ice); f.a.u.uLook.value.set(0, 0, 0, 1); f.a.u.uTint.value.set(1, 1, 1); f.a.root.scale.setScalar(1);
        for (const n in f.play) { f.play[n].w = 0; f.play[n].a.time = Math.random() * 0.4; f.play[n].a.setEffectiveWeight(0); }
      }
      let j = -1; for (let q = 0; q < B.length; q += N) if (B[q] === id) { j = q; break; }
      const far = j < 0 || Math.hypot(A[i + 1] - B[j + 1], A[i + 3] - B[j + 3]) > 3, k = far ? 1 : t, o = far ? A : B, s0 = far ? i : j;
      const x = lerp(o[s0 + 1], A[i + 1], k), y = lerp(o[s0 + 2], A[i + 2], k), z = lerp(o[s0 + 3], A[i + 3], k), st = A[i + 5], age = A[i + 6], sp = A[i + 8], stuck = st === 5, aim = st === 6, climbs = st === 7, duck = st === 8 ? smooth(0, 0.22, age) : 0, sunk = st === 9 ? lerp(far ? A[i + 9] : B[j + 9], A[i + 9], k) : 0;
      this.count++;
      f.x = x; f.y = y; f.z = z; f.born += dt;
      f.yaw += angleDelta(f.yaw, A[i + 4]) * (1 - Math.exp(-12 * dt));
      // Which movement plays.
      let want = CLIP[st]; if (st === 0 && sp < 0.6) want = 'Idle';
      if (want !== f.now) { const n = f.play[want]; if (n && want !== 'Run' && want !== 'Idle') n.a.reset(); f.now = want; } // reset, for a movement that has run to its end stands still until it is told to begin anew
      let sum = 0; for (const n in f.play) { const p = f.play[n]; p.w = damp(p.w, n === f.now ? 1 : 0, 18, dt); sum += p.w; }
      for (const n in f.play) { const p = f.play[n]; p.a.setEffectiveWeight(sum > 0 ? p.w / sum : 0); }
      f.play.Run?.a.setEffectiveTimeScale(clamp(sp / 4.4, 0.5, 2) * wait); for (const n of ['Idle', 'Dizzy', 'Leap', 'Frozen']) f.play[n]?.a.setEffectiveTimeScale(wait);
      // Behind the camera and not close enough to throw a shadow into the picture: the bones wait.
      if (f.idle) f.late = (f.late || 0) + dt; else { f.a.mixer.update(dt + (f.late || 0)); f.late = 0; }
      // Leans into turns, tumbles when thrown about.
      const R = f.a.root, gy = heightAt(H, x, z);
      R.position.set(x, stuck ? y - 0.4 : Math.max(y, gy - 0.05), z); // on its way into a black hole its own middle is what flies
      R.rotation.set(st === 1 ? -0.25 + age * 0.9 : aim ? -0.32 * smooth(0, 0.6, age) : climbs ? -0.3 : 0.16 * duck, f.yaw, st === 3 ? Math.sin(age * 14) * 0.22 : stuck ? Math.sin(age * 9) * 0.5 : Math.sin(age * 62) * 0.035 * duck);
      const U0 = f.a.u.uPull.value; if (sunk > 0) { const w = g.react.hole(x, y, z); R.rotation.x = Math.sin(age * 5) * 1.2 * sunk; R.rotation.z = age * 5.5 * sunk; if (w) { U0.set(w.p[0], w.p[1], w.p[2], Math.min(0.94, sunk * 1.1)); f.a.u.uReach.value = 2.6; } } else U0.w = 0;
      const pop = (f.born < 0.3 ? 0.4 + 0.6 * smooth(0, 0.3, f.born) : 1) * (1 - 0.72 * smooth(0.55, 1, sunk)); f.duck = damp(f.duck || 0, duck, duck ? 30 : 14, dt); R.scale.set(pop * (1 + 0.12 * f.duck), pop * (1 - 0.30 * f.duck), pop * (1 + 0.12 * f.duck)); // down on its haunches before it leaps
      const L = f.a.u.uLook.value; f.cold = damp(f.cold, st === 2 || st === 11 ? 1 : 0, st === 2 || st === 11 ? 8 : 4, dt); L.x = f.cold; if (f.last === 2 && st !== 2) g.icicles.drop(f.ice, { p: [x, y + 0.45, z], out: 0.9, floor: y - 0.03 }); // whatever hung there comes off as it shakes itself free
      if (st === 3 && f.last !== 3) f.hot = 1;
      // Glows before it spits, and before it leaps.
      f.last = st; f.hot = aim ? clamp01(age * 1.5) : duck ? duck * 0.8 : damp(f.hot, 0, 7, dt); L.z = f.hot;
      // It burns out from inside: the fire shines through every seam, whiter and whiter, and at the end it swells.
      const burns = st === 10, glass = st === 11, end = burns ? smooth(0.7, 1.75, age) : 0; L.y = burns ? (1.2 + 5.5 * end) * (0.85 + 0.15 * Math.sin(age * 41 + id)) : 0;
      if (burns) { L.z = 0.06 + 0.16 * end * end; f.a.u.uTint.value.set(3 + 7 * end, 1.0 + 1.3 * end, 0.36 - 0.1 * end); R.scale.multiplyScalar(1 + 0.13 * end * end); R.rotation.z = Math.sin(age * 23 + id) * 0.16; R.rotation.x = 0.12; } else if (glass) { L.z = 0.05 + 0.10 * Math.sin(age * 30) ** 2 * smooth(0.5, 1, age); f.a.u.uTint.value.set(0.5, 0.85, 1.5); }
      // Not drawn when nowhere near the picture.
      let out = false; for (let q = 0; q < 5; q++) if (pl[q * 4] * x + pl[q * 4 + 1] * (y + 0.5) + pl[q * 4 + 2] * z + pl[q * 4 + 3] < -1.4) out = true;
      const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      f.idle = (out && d > 24) || d > 150; f.a.show(true); f.a.root.visible = !out && d < 150;
      const sh = !f.idle && d < 70; if (sh !== f.sh) { f.sh = sh; for (const c of f.a.shadows) c.visible = sh; }
      if (!f.idle) { f.a.settle(); if (st === 2 && d < 60) g.icicles.show(f.ice, f.cold, dt * wait); }
      if (burns || glass) { if (d < 60) glow.push([d * 0.6, x, y + 0.7, z, 5, ...(glass ? [0.6, 2.2, 5] : [5 + 5 * end, 1.9 + 2.6 * end, 0.45 + 1.2 * end])]); } else
      if (!stuck && st !== 2 && st !== 9 && d < 45) glow.push([d, x + Math.sin(f.yaw) * 0.5, y + 0.45, z + Math.cos(f.yaw) * 0.5, 4.2, 2.6, 0.95, 0.24]);
      if ((burns || glass) && d < 80) { // small flames at its lid and its seams; the body stays to be seen
        f.lick = Math.min(3, (f.lick || 0) + dt * wait * (glass ? 15 : 34) * g.parts.quality);
        while (f.lick > 1) { f.lick--; const a = Math.random() * 6.283, h = Math.random(), q = 0.34 * Math.sqrt(1 - (h - 0.35) ** 2), top = burns && Math.random() < 0.34, s = top ? (burns ? 0.36 : 0.26) + Math.random() * 0.14 : (burns ? 0.2 : 0.14) + Math.random() * 0.12; if (top) g.parts.puff(P.flame, x + (Math.random() - 0.5) * 0.2, y + 0.75, z + (Math.random() - 0.5) * 0.2, 0, 1.2 + Math.random(), 0, 0.34 + Math.random() * 0.2, s, 0.16, { a: 0.95, pull: -2.4, drag: 1.6 }); else g.parts.puff(glass ? P.blue : P.flame, x + Math.cos(a) * q, y + 0.25 + h * 0.6, z + Math.sin(a) * q, Math.cos(a) * 0.5, 0.9 + Math.random() * 0.8, Math.sin(a) * 0.5, 0.26 + Math.random() * 0.22, s, 0.04, { a: 0.95, pull: -2, drag: 1.8 }); }
      }
      // Sparks from the pipe, melted dabs where it has run.
      f.hop -= dt * wait;
      if (f.hop <= 0 && d < 70) {
        f.hop = 0.09 + Math.random() * 0.1;
        if (st !== 2 && !glass) { g.parts.dot(S.spark, x, y + 0.95, z, (Math.random() - 0.5) * 1.2, 1.6 + Math.random(), (Math.random() - 0.5) * 1.2, 0.7, 0.028, 0.01, [9, 3.4, 0.8], { pull: -0.4, drag: 1.2, swirl: 1.5 }); if (Math.random() < 0.35) g.parts.puff(P.dark, x, y + 1, z, 0, 0.9, 0, 0.9, 0.07, 0.34, { a: 0.35, c: [0.2, 0.19, 0.22], pull: -0.5, drag: 1.2 }); }
        if (burns && y - gy < 0.3) g.snow.mark(3, x, z, 0.3, 0.85, 0.4); // it melts its way through the snow
        if (st === 0 && y - gy < 0.2) g.snow.print(x + (Math.random() - 0.5) * 0.4, z + (Math.random() - 0.5) * 0.4, 0.13, 0.08, 0.025, f.yaw);
      }
      if (st === 0 && sp > 1 && Math.random() < dt * 2.2) g.sound.play('cinder_hop', { p: [x, y, z], v: 0.28, rate: 1.25, spread: 0.15 });
    }
    // Every lamp is paid for by every point of the picture: only the nearest four shine on the snow.
    glow.sort((a, b) => a[0] - b[0]); for (const l of glow.slice(0, Math.min(4, 12 - lamps.length))) lamps.push(l.slice(1));
    for (const [id, f] of this.by) if (!seen.has(id)) { f.a.show(false); f.sh = undefined; f.idle = false; f.late = 0; f.id = 0; this.by.delete(id); }
  }
}
