// The mage's own picture. Behind the page with the skills the world stands still and falls into the dark, and only the
// mage is left, turned towards you, the scarf still in the wind.
import { angleDelta, clamp01, damp, TAU } from '../core/util.js';
import { heightAt, SUN } from '../world/height.js';

// The page is drawn in units of its own: 1040 wide and 960 high, in the left 72 hundredths of the window, or in what the
// card on the right leaves of it when the window is narrow. The style sheet says the same (--pw).
export const PAGE = { w: 1040, h: 960, get wide() { const W = innerWidth, u = Math.max(11, Math.min(25, innerHeight * 0.0112 + W * 0.0028)); return Math.min(0.72 * W, W - Math.min(0.28 * W, 27.5 * u) - 4.6 * u); } };
const TALL = 2.34, UNITS = 452, FOV = 40, LOW = 14; // the mage's height in metres and on the page; how far below its middle

export class Portrait {
  constructor(game) { this.g = game; this.on = false; this.k = 0; this.a = 0; this.D = 6; this.t = 0; }

  open() { const g = this.g; if (this.on) return; this.on = true; g.mage.over = g.mage.hop = null; this.a = this.side(); g.mage.face = this.a; this.t = 0; this.update(0); }
  close() { const g = this.g; if (!this.on) return; this.on = false; g.mage.face = null; g.camera.free = null; g.camera.quick = 13; }

  // From where the mage is seen best: the sun on one cheek and nothing in between.
  side() {
    const g = this.g, q = g.pl, H = g.world.H, sun = Math.atan2(SUN[0], SUN[2]), w = g.world, near = w.trees.filter((t, j) => g.blocks.state[w.firstTree + j] === 0 && Math.hypot(t.x - q.x, t.z - q.z) < 9);
    let best = sun + 0.75, top = -1e9;
    for (let i = 0; i < 28; i++) {
      const a = sun + 0.75 + (i / 28) * TAU, x = Math.sin(a), z = Math.cos(a), D = 6.5;
      let s = -0.7 * Math.min(Math.abs(angleDelta(sun + 0.75, a)), Math.abs(angleDelta(sun - 0.75, a)));
      s -= 5 * clamp01(1 - g.sight.cast(q.x + x * 0.4, q.y + 1.3, q.z + z * 0.4, x, 0, z, D, 0.3).t / D);
      for (const u of [0.3, 0.5, 0.7, 0.9]) s -= 4 * Math.max(0, heightAt(H, q.x + x * D * u, q.z + z * D * u) - q.y - 0.15 - 0.7 * u);
      for (const t of near) { const k = clamp01(((t.x - q.x) * x + (t.z - q.z) * z) / D), d = Math.hypot(q.x + x * D * k - t.x, q.z + z * D * k - t.z) / t.s; if (d < 2.4) s -= 3 * (1 - d / 2.4); }
      if (s > top) { top = s; best = a; }
    }
    return best;
  }

  update(dt) {
    const g = this.g; this.k = damp(this.k, this.on ? 1 : 0, this.on ? 6 : 16, dt); this.t += dt;
    const u = g.engine.post.u; u.uStage.value.set(this.k < 0.004 ? 0 : this.k, g.pl.x, g.pl.y, g.pl.z);
    if (!this.on) return;
    const q = g.pl, W = innerWidth, H = innerHeight, unit = Math.min(PAGE.wide / PAGE.w, H / PAGE.h), m = TALL / UNITS / unit; // metres in one pixel, where the mage stands
    const D = (this.D = (H * m) / 2 / Math.tan((FOV * Math.PI) / 360)), x = Math.sin(this.a), z = Math.cos(this.a), off = ((W - PAGE.wide) / 2) * m, y = q.y + TALL / 2 + LOW * unit * m;
    const px = q.x + z * off, pz = q.z - x * off, ey = Math.max(y + 0.22, heightAt(g.world.H, px + x * D, pz + z * D) + 0.4);
    g.camera.free = { p: [px + x * D, ey, pz + z * D], look: [px, y, pz], fov: FOV, speed: 7 };
  }

  // Light of its own, wherever the mage happens to stand: warm from one side, cold along the edges.
  light(L) {
    const k = this.k; if (k < 0.02 || !this.on) return; const q = this.g.pl, x = Math.sin(this.a), z = Math.cos(this.a);
    const lamp = (f, s, h, r, c) => L.push([q.x + x * f + z * s, q.y + h, q.z + z * f - x * s, r, c[0] * k, c[1] * k, c[2] * k]);
    lamp(2.3, -1.6, 2.5, 7, [1.5, 1.22, 0.92]); lamp(-1.5, 1.5, 2.3, 6, [0.9, 1.5, 2.9]); lamp(-1.4, -1.6, 1.2, 5, [0.5, 0.7, 1.7]);
  }
}
