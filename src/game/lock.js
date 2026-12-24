// Whom the crosshair means. The stove is as big as a house: whoever points at him, or only just past him, means him. The
// small ones count for a little more than they are, and for more the farther off they stand.
import { heightAt } from '../world/height.js';

const MID = 0.42, SMALL = 0.45;                // the middle of a small one above its feet, and how big it is
const EDGE = [1.4, 0.55], WIDE = [0.03, 0.04]; // how far past somebody still counts: the stove, a small one; and more for every metre
const LONG = 1.7;                              // the farthest a throw looks ahead, in seconds

export class Lock {
  constructor(game) { this.g = game; this.list = []; this.res = { on: null, him: null }; }

  // The stove, once he is there to be hit.
  get stove() { const q = this.g.shadow?.body; if (q?.spheres) return q; const b = this.g.boss; return b?.on && b.hp > 0 && b.act !== 'Climb' && b.spheres ? b : null; }

  // From o along d. wall: how far away something stands in the line itself. Gives back { on whom it means, him the stove if he is
  // meant as well }, each null or { foe (0: the stove), part, c its middle, off from there to the place that is meant, r how big, v how it moves,
  // t how far off, past how far beside }.
  find(o, d, wall) {
    const g = this.g, b = this.stove, L = this.list; L.length = 0;
    const look = (x, y, z, r, k, foe, part) => {
      const dx = x - o[0], dy = y - o[1], dz = z - o[2], t = dx * d[0] + dy * d[1] + dz * d[2]; if (t < 0.6 || t > 170) return;
      const ex = d[0] * t - dx, ey = d[1] * t - dy, ez = d[2] * t - dz, m = Math.hypot(ex, ey, ez), past = (m - r) / (EDGE[k] + WIDE[k] * t); if (past > 1) return;
      const near = m < r ? t - Math.sqrt(r * r - m * m) : t;
      const u = k ? 0 : m < r ? 0.7 : (r / m) * 0.7, h = m < r && !k ? near - t : 0; // on the stove the very place is meant
      L.push({ foe, part, c: [x, y, z], off: [(ex + d[0] * h) * u, (ey + d[1] * h) * u, (ez + d[2] * h) * u], r, t: near, past: Math.max(0, past), hid: near > wall + 0.6, s: Math.max(0, past) * 14 + near * 0.02 });
    };
    if (b) { const a = b.spheres; for (let k = 0; k * 4 < a.length; k++) look(a[k * 4], a[k * 4 + 1], a[k * 4 + 2], a[k * 4 + 3], 0, 0, k); }
    for (const [id, f] of g.foes?.by || []) if (f.x !== undefined && f.last !== 4 && f.last !== 5 && f.last !== 9) look(f.x, f.y + MID, f.z, SMALL, 1, id, 0);
    const R = this.res; R.on = R.him = null; if (!L.length) return R; L.sort((p, q) => p.s - q.s); let small = null, tries = 0;
    for (const q of L) { if (q.foe ? small : R.him) continue; if (q.past > 0 || q.hid) { if (++tries > 4) break; if (!this.open(o, q)) continue; } q.v = this.pace(q); if (q.foe) small = q; else R.him = q; } // the best that can be seen
    // In front of him somebody small only counts when it stands right in the line and well before him.
    const h = R.him; R.on = small && h ? ((small.past === 0 && small.t < h.t - 4) || (h.past > 0 && small.past < h.past) ? small : h) : small || h;
    return R;
  }

  // Can the eye see it, or does a wall stand in between? What lies about or flies through the air hides nobody.
  open(o, q) {
    const x = q.c[0] + q.off[0] - o[0], y = q.c[1] + q.off[1] - o[1], z = q.c[2] + q.off[2] - o[2], l = Math.hypot(x, y, z) + 1e-3;
    return this.g.sight.cast(o[0], o[1], o[2], x / l, y / l, z / l, l, 0, true).t > l - q.r - 0.4;
  }

  // How somebody moves just now.
  pace(q) {
    const g = this.g; if (g.stopped) return [0, 0, 0]; if (!q.foe) return (this.stove || g.boss).vel.slice();
    const A = g.foes.cur, B = g.foes.prev, dt = g.cur && g.prev ? g.cur.time - g.prev.time : 0; if (!A || !B || dt < 1e-3 || dt > 0.3) return [0, 0, 0];
    let i = 0, j = 0; while (i < A.length && A[i] !== q.foe) i += 10; while (j < B.length && B[j] !== q.foe) j += 10; if (i >= A.length || j >= B.length) return [0, 0, 0];
    return [(A[i + 1] - B[j + 1]) / dt, (A[i + 2] - B[j + 2]) / dt, (A[i + 3] - B[j + 3]) / dt];
  }

  // The same one a moment later, or null when it is no more.
  now(q) {
    const g = this.g; let c;
    if (!q.foe) { const b = this.stove; if (!b) return null; const k = q.part * 4; c = [b.spheres[k], b.spheres[k + 1], b.spheres[k + 2]]; } else { const f = g.foes.by.get(q.foe); if (!f || f.last === 4 || f.last === 5 || f.last === 9) return null; c = [f.x, f.y + MID, f.z]; }
    const n = { ...q, c }; n.v = this.pace(n); return n;
  }

  // Where it is going to be when a snowball that leaves a at this speed gets there.
  meet(q, a, speed) {
    const H = this.g.world.H, { c, v, off } = q, p = [0, 0, 0]; let T = Math.min(LONG, Math.hypot(c[0] + off[0] - a[0], c[1] + off[1] - a[1], c[2] + off[2] - a[2]) / speed);
    for (let i = 0; i < 3; i++) {
      p[0] = c[0] + v[0] * T; p[2] = c[2] + v[2] * T; p[1] = c[1];
      if (q.foe) { const f = heightAt(H, c[0], c[2]), h = heightAt(H, p[0], p[2]); p[1] = Math.abs(v[1]) > 1.5 ? Math.max(h + MID, c[1] + v[1] * T - 6.5 * T * T) : h + c[1] - f; } else p[1] += v[1] * Math.min(T, 0.3);
      for (let k = 0; k < 3; k++) p[k] += off[k];
      T = Math.min(LONG, Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]) / speed);
    }
    return p;
  }

  // What a snowball has to know to find its way.
  static mark(q) { return q ? { to: q.foe || -1, part: q.part, off: q.off } : {}; }
}
