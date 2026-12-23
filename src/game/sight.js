// What a straight line meets: the ground, the ice, every standing or fallen piece. Used to aim and to
// keep the camera out of walls.
import { quatRot } from '../core/util.js';
import { SHAPE } from '../world/build.js';
import { heightAt, LAKE, overLake } from '../world/height.js';
import { at, DRAG, fallAt } from './throw.js';

// Trees, snowmen and loose things standing about: no walls.
const SOFT = (s) => (s >= 32 && s < 40) || s === SHAPE.ball || s === SHAPE.crate || s === SHAPE.hat || s === SHAPE.carrot || s === SHAPE.log;

export class Sight {
  constructor(world, blocks) { this.w = world; this.b = blocks; this.hit = { t: 0, i: -1, n: [0, 1, 0] }; }

  ground(ox, oy, oz, dx, dy, dz, max) {
    const H = this.w.H;
    const f = (t) => { const x = ox + dx * t, z = oz + dz * t; let h = heightAt(H, x, z) + 0.08; if (h < LAKE.level && overLake(x, z)) h = LAKE.level; return oy + dy * t - h; };
    let t = 0, a = f(0);
    if (a < 0) return 0;
    while (t < max) {
      const s = Math.max(0.25, Math.min(6, a * 0.55)), u = Math.min(max, t + s), b = f(u);
      if (b < 0) { let lo = t, hi = u; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (f(m) < 0) hi = m; else lo = m; } return hi; }
      t = u; a = b;
      if (t >= max) break;
    }
    return max;
  }

  // walls: stop only at what still stands in a building; the rest thins out in front of the eye.
  // pad: how fat the line is.
  cast(ox, oy, oz, dx, dy, dz, max, pad = 0, walls = false) {
    const { b, w } = this, C = b.cur, R = b.rad, S = b.state, D = b.dyn, H = w.half;
    let best = this.ground(ox, oy, oz, dx, dy, dz, max), id = -1;
    for (let i = 0; i < b.n; i++) {
      const s = S[i];
      if (s === 4 || s === 6 || s === 7) continue;
      const r = R[i] + pad, x = C[i * 3] - ox, y = C[i * 3 + 1] - oy, z = C[i * 3 + 2] - oz, t = x * dx + y * dy + z * dz;
      if (t < -r || t > best + r) continue;
      if (x * x + y * y + z * z - t * t > r * r) continue;
      if (walls && (s !== 0 || R[i] < 0.34 || SOFT(w.shape[i]))) continue;
      const o = i * 16 + 12, qx = -D[o], qy = -D[o + 1], qz = -D[o + 2], qw = D[o + 3];
      let tx = 2 * (qy * -z - qz * -y), ty = 2 * (qz * -x - qx * -z), tz = 2 * (qx * -y - qy * -x);
      const px = -x + qw * tx + qy * tz - qz * ty, py = -y + qw * ty + qz * tx - qx * tz, pz = -z + qw * tz + qx * ty - qy * tx;
      tx = 2 * (qy * dz - qz * dy); ty = 2 * (qz * dx - qx * dz); tz = 2 * (qx * dy - qy * dx);
      const vx = dx + qw * tx + qy * tz - qz * ty, vy = dy + qw * ty + qz * tx - qx * tz, vz = dz + qw * tz + qx * ty - qy * tx;
      const hx = H[i * 3] + pad, hy = H[i * 3 + 1] + pad, hz = H[i * 3 + 2] + pad;
      let t0 = -1e9, t1 = 1e9;
      const slab = (p, v, h) => { if (Math.abs(v) < 1e-7) { if (Math.abs(p) > h) t1 = -1e9; return; } let a = (-h - p) / v, c = (h - p) / v; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; };
      slab(px, vx, hx); slab(py, vy, hy); slab(pz, vz, hz);
      if (t0 > t1 || t1 < 0) continue;
      const q = Math.max(t0, 0);
      if (q < best) { best = q; id = i; }
    }
    this.hit.t = best; this.hit.i = id;
    return this.hit;
  }

  // Which way the side of piece i faces at that place, in the world.
  side(i, p) {
    const o = i * 16 + 8, D = this.b.dyn, H = this.w.half, q = [D[o + 4], D[o + 5], D[o + 6], D[o + 7]], l = quatRot([-q[0], -q[1], -q[2], q[3]], p[0] - D[o], p[1] - D[o + 1], p[2] - D[o + 2]);
    let a = 0, best = -1e9; for (let k = 0; k < 3; k++) { const e = Math.abs(l[k]) - H[i * 3 + k]; if (e > best) { best = e; a = k; } }
    const n = [0, 0, 0]; n[a] = Math.sign(l[a]) || 1; return quatRot(q, n[0], n[1], n[2]);
  }

  // Where a ball of size r, thrown from p with the speed v, first touches the ground or something that stands.
  // through: it is not stopped by trees. Gives back { t, q the middle of the ball then, n which way the surface looks, wall }.
  path(p, v, r, through = false) {
    const { b, w } = this, H = w.H, o = this.hit2 || (this.hit2 = { t: 0, q: [0, 0, 0], n: [0, 1, 0], wall: false }), q = this.tmp || (this.tmp = [0, 0, 0]);
    const floor = (x, z) => { const h = heightAt(H, x, z); return h < LAKE.level && overLake(x, z) ? LAKE.level : h; };
    // the ground: the side of the ball touches a slope before its lowest point does
    const over = (t) => { at(p, v, t, q); const h = q[1] - floor(q[0], q[2]); if (h > r * 2.2 + 1) return h - r; const e = 0.6, gx = (floor(q[0] + e, q[2]) - floor(q[0] - e, q[2])) / (2 * e), gz = (floor(q[0], q[2] + e) - floor(q[0], q[2] - e)) / (2 * e); return h / Math.hypot(gx, 1, gz) - r; };
    let T = 9; for (let t = 0.05, was = 0; t < 9; t += 0.045) { if (over(t) < 0) { let lo = was, hi = t; for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (over(m) < 0) hi = m; else lo = m; } T = hi; break; } was = t; }
    o.wall = false; let id = -1;
    // everything that stands near the way, once over
    const vh = Math.hypot(v[0], v[2]), C = b.cur, R = b.rad, S = b.state, D = b.dyn, B = w.half;
    if (vh > 0.5) {
      const X = v[0] / vh, Z = v[2] / vh; at(p, v, T, q); const end = (q[0] - p[0]) * X + (q[2] - p[2]) * Z;
      for (let i = 0; i < b.n; i++) {
        const s = S[i]; if (s === 3 || s === 4 || s === 6 || s === 7 || (s === 1 && R[i] < 0.6)) continue;
        const sh = w.shape[i]; if (through && sh >= 32 && sh < 40) continue;
        const dx = C[i * 3] - p[0], dz = C[i * 3 + 2] - p[2], u = dx * X + dz * Z, g = R[i] + r; if (u < -g || u > end + g || Math.abs(dx * Z - dz * X) > g) continue;
        const t0 = Math.max(0, u / vh), tm = t0 * (1 + DRAG * 0.5 * t0), a = (g / vh) * 1.1; at(p, v, tm, q); if (Math.abs(C[i * 3 + 1] - q[1]) > g + (Math.abs(fallAt(v[1], tm)) * a)) continue;
        // close: walk along its box
        const j = i * 16 + 12, qx = -D[j], qy = -D[j + 1], qz = -D[j + 2], qw = D[j + 3], hx = B[i * 3], hy = B[i * 3 + 1], hz = B[i * 3 + 2], n = Math.max(6, Math.ceil((2 * g) / Math.max(0.2, r * 0.35)));
        for (let k = 0; k <= n; k++) {
          const t = tm - a + (2 * a * k) / n; if (t < 0) continue; if (t >= T) break; at(p, v, t, q);
          const x = q[0] - C[i * 3], y = q[1] - C[i * 3 + 1], z = q[2] - C[i * 3 + 2], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x), lx = x + qw * tx + qy * tz - qz * ty, ly = y + qw * ty + qz * tx - qx * tz, lz = z + qw * tz + qx * ty - qy * tx;
          const cx = Math.max(-hx, Math.min(hx, lx)), cy = Math.max(-hy, Math.min(hy, ly)), cz = Math.max(-hz, Math.min(hz, lz)), d = Math.hypot(lx - cx, ly - cy, lz - cz);
          if (d < r * 0.95) { T = t; id = i; const l = d || 1; o.n[0] = (lx - cx) / l; o.n[1] = (ly - cy) / l; o.n[2] = (lz - cz) / l; if (!d) { o.n[0] = 0; o.n[1] = 1; o.n[2] = 0; } break; }
        }
      }
    }
    o.t = T; at(p, v, T, o.q);
    if (id >= 0) { const j = id * 16 + 12, m = quatRot([D[j], D[j + 1], D[j + 2], D[j + 3]], o.n[0], o.n[1], o.n[2]); o.n[0] = m[0]; o.n[1] = m[1]; o.n[2] = m[2]; o.wall = true; }
    return o;
  }
}
