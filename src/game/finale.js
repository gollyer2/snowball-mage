// The last moments of the fight: winter closes over the giant, and then the mage stands before him. Where the camera and
// the mage go depends on what the fight has left of the valley, so it is worked out while the picture runs.
import { angleDelta, clamp, clamp01, TAU } from '../core/util.js';
import { heightAt, overLake } from '../world/height.js';

export class Finale {
  constructor(story) { this.s = story; this.g = story.g; }

  // Called when he lies still.
  play() {
    const { g, s } = this, b = g.boss, H = g.world.H; let best = null;
    s.later(0.8, () => { g.spells.drop(); g.input.keys.clear(); g.playing = false; g.ui.scene(true); g.near = 34; const q = this.giant(); g.camera.free = { ...q, fov: 50, speed: 1.7, T: 7, hold: !this.way(g.engine.cam.position, q.p) }; });
    // Meanwhile: from where are both seen best? While the eye is on the giant, the mage may well have walked a few steps.
    const ask = (x, z, more) => { if (!this.open(x, z)) return; const c = this.stage({ x, y: heightAt(H, x, z), z }, Math.atan2(x - b.x, z - b.z), b); if (c && (!best || c.s + more > best.s)) best = { ...c, s: c.s + more, x, z }; };
    let n = 0; const at = (f) => s.later(1.5 + n++ * 0.12, f);
    at(() => ask(g.pl.x, g.pl.z, 1)); for (let k = -4; k <= 4; k++) for (const d of [15, 19, 23]) { const a = b.yaw + k * 0.28; at(() => ask(b.x + Math.sin(a) * d, b.z + Math.cos(a) * d, -0.3 * Math.abs(k * 0.28))); }
    s.later(6.1, () => { best = best || { x: g.pl.x, z: g.pl.z, ...this.stage(g.pl, g.mage.yaw + 0.5) }; g.physics.send({ t: 'put', x: best.x, z: best.z }); g.cheer = true; });
    s.later(6.24, () => {
      const q = best, y = heightAt(H, q.x, q.z), m = g.mage, look = [q.x, y + 2.15, q.z], [x, u, z] = q.p, r = [z - q.z, q.x - x], l = Math.hypot(...r) || 1;
      m.fresh(); m.yaw = m.face = q.a - 0.5; g.near = 20; g.camera.free = { p: q.p, look, fov: 54, speed: 1.6, to: { p: [x + (q.x - x) * 0.13 - (r[0] / l) * 0.4, u + 0.1, z + (q.z - z) * 0.13 - (r[1] / l) * 0.4], look }, T: 16 };
    });
    s.later(7.2, () => g.mem.deed('boss')); s.later(10.6, () => g.ui.open('end')); s.later(14, () => g.sound.score({ title: 1 }));
  }

  // Open ground: no water, no slope, nothing that stands or lies there.
  open(x, z) {
    const { g } = this, w = g.world, H = w.H, { cur, state } = g.blocks, h = heightAt(H, x, z);
    if (overLake(x, z) || Math.hypot(x, z) > 118 || Math.hypot(heightAt(H, x + 1, z) - heightAt(H, x - 1, z), heightAt(H, x, z + 1) - heightAt(H, x, z - 1)) > 0.9) return false;
    for (let i = 0; i < state.length; i++) {
      const o = i * 3, dx = cur[o] - x, dz = cur[o + 2] - z; if (state[i] === 4 || state[i] === 5 || Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
      const s = Math.max(w.half[o], w.half[o + 1], w.half[o + 2]) || 0.5, y = cur[o + 1] - h; if (y < 4 + s && y > -1.5 && Math.hypot(dx, dz) < 1.2 + Math.min(s, 2.4)) return false;
    }
    for (const q of g.boss.fallen.values()) if (q.b && Math.hypot(q.b[0] - x, q.b[2] - z) < 1.3 + Math.max(...q.hs)) return false;
    return !this.trees(x, z, 8).some((t) => Math.hypot(t.x - x, t.z - z) < 3.4 * t.s);
  }
  // Can the eye travel from c to p without going through a wall, a tree or him? Otherwise the picture cuts.
  way(c, p) {
    const { g } = this, w = g.world, b = g.boss, dx = p[0] - c.x, dy = p[1] - c.y, dz = p[2] - c.z, l = Math.hypot(dx, dy, dz) + 0.01;
    const by = (x, z, r) => { const k = clamp01(((x - c.x) * dx + (z - c.z) * dz) / (dx * dx + dz * dz + 0.01)); return Math.hypot(c.x + dx * k - x, c.z + dz * k - z) < r; };
    return !by(b.x, b.z, 12) && g.sight.cast(c.x, c.y, c.z, dx / l, dy / l, dz / l, l, 0.6).t >= l - 0.1 && !w.trees.some((t, j) => g.blocks.state[w.firstTree + j] === 0 && by(t.x, t.z, 3.2 * t.s));
  }
  trees(x, z, r) { const { g } = this, w = g.world; return w.trees.filter((t, j) => g.blocks.state[w.firstTree + j] === 0 && Math.hypot(t.x - x, t.z - z) < r); }

  // From where he looks best once he lies there: before him, low, with nothing in between.
  giant() {
    const { g } = this, H = g.world.H, b = g.boss, c = g.engine.cam.position, near = this.trees(b.x, b.z, 30); let best = null, top = -1e9;
    for (let k = -6; k <= 6; k++) for (const d of [18, 22]) for (const up of [2.2, 4.4, 7]) {
      const a = b.yaw + k * 0.2, x = b.x + Math.sin(a) * d, z = b.z + Math.cos(a) * d, y = Math.max(heightAt(H, x, z) + 1.6, b.y + up), dx = b.x - x, dy = b.y + 4.5 - y, dz = b.z - z, l = Math.hypot(dx, dy, dz);
      let s = -0.55 * Math.abs(k * 0.2) - 0.022 * Math.hypot(x - c.x, z - c.z) - 0.09 * (y - b.y);
      if (g.sight.cast(x, y, z, dx / l, dy / l, dz / l, l - 7, 0.5).t < l - 7.2) s -= 5;
      for (const t of near) { const q = clamp01(((t.x - x) * dx + (t.z - z) * dz) / (dx * dx + dz * dz)), r = Math.hypot(t.x - x - dx * q, t.z - z - dz * q) / t.s; if (r < 3.4 && q < 0.8) s -= 4 * (1 - r / 3.4) + 1; }
      if (Math.hypot(g.pl.x - x, g.pl.z - z) < 2.5) s -= 2;
      if (s > top) { top = s; const e = d - 4.2, f = a + (k > 0 ? -0.13 : 0.13), u = b.x + Math.sin(f) * e, v = b.z + Math.cos(f) * e; best = { p: [x, y, z], look: [b.x, b.y + 4.2, b.z], to: { p: [u, Math.max(heightAt(H, u, v) + 2.6, y + 0.5), v], look: [b.x, b.y + 5.2, b.z] } }; }
    }
    return best;
  }

  // Where to stand for the last picture: low, with the mage in plain sight and the sky open behind, whatever the fight
  // has left of the ground. from: the side the mage would rather be seen from. b: who should stand behind, on the right.
  stage(q, from, b) {
    const { g } = this, H = g.world.H, near = this.trees(q.x, q.z, 10), far = b ? this.trees(b.x, b.z, 42) : []; let best = null, top = -1e9;
    for (let k = 0; k < 24; k++) for (const up of [0.75, 1.9, 3.4]) {
      const a = from + (k / 24) * TAU, x = q.x + Math.sin(a) * 5.4, z = q.z + Math.cos(a) * 5.4, y = Math.max(heightAt(H, x, z) + 0.55, q.y + up), dx = q.x - x, dy = q.y + 1.2 - y, dz = q.z - z, l = Math.hypot(dx, dy, dz);
      let s = -0.3 * Math.abs(angleDelta(from, a)) - 0.5 * up - 2 * Math.max(0, y - q.y - 3.6);
      if (b) { // he stands to the right, as large as can be, and neither trees nor walls hide him
        const ex = b.x - x, ez = b.z - z, e = Math.hypot(ex, ez), to = Math.atan2(ez * dx - ex * dz, ex * dx + ez * dz), want = clamp(8 / e, 0.16, 0.42); if (e < 11 || Math.abs(to - want) > 0.5) continue;
        let see = 0; for (const o of [-3.6, 0, 3.6]) { const px = ex - (ez / e) * o, pz = ez + (ex / e) * o, py = b.y + 5 - y, m = Math.hypot(px, py, pz); if (g.sight.cast(x, y, z, px / m, py / m, pz / m, m - 4, 0.3).t > m - 4.4) see += 1 / 3; }
        for (const t of far) { const f = ((t.x - x) * ex + (t.z - z) * ez) / e; if (f < 0.5 || f > e - 3) continue; const r = Math.abs((t.x - x) * ez - (t.z - z) * ex) / e; see *= 1 - 0.8 * clamp01((2.6 * t.s + (5 * f) / e - r) / (2.6 * t.s)); }
        s += 6 * see * Math.exp(-(((to - want) / 0.17) ** 2)) * clamp01(34 / e);
      }
      if (g.sight.cast(x, y, z, dx / l, dy / l, dz / l, l - 0.5, 0.25).t < l - 0.6) s -= 6;
      for (const u of [0.35, 0.6, 0.85]) s -= 5 * Math.max(0, heightAt(H, x + dx * u, z + dz * u) + 0.12 - y - (q.y + 0.15 - y) * u); // down to the boots
      for (const t of near) { const k = clamp01(((t.x - x) * dx + (t.z - z) * dz) / (dx * dx + dz * dz)), d = Math.hypot(t.x - x - dx * k, t.z - z - dz * k) / t.s; if (d < 3) s -= (3 + 6 * (1 - d / 3)) * (0.6 - (0.4 * ((t.x - q.x) * dx + (t.z - q.z) * dz)) / (Math.hypot(t.x - q.x, t.z - q.z) * Math.hypot(dx, dz) + 0.01)); } // no branches in front
      for (let c = -0.5; c < 0.6; c += 0.25) { let hi = -1; for (let r = 8; r < 95; r *= 1.35) hi = Math.max(hi, (heightAt(H, x + Math.sin(a + Math.PI + c) * r, z + Math.cos(a + Math.PI + c) * r) - y) / r); s -= 5 * Math.max(0, hi - 0.1); }
      if (s > top) { top = s; best = { a, p: [x, y, z], s }; }
    }
    return best;
  }
}
