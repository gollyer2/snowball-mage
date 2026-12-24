// The valley floor: one height field, shared by the page and the physics worker.
//
// Heights are control points of a cubic B-spline, so the surface is smooth everywhere and the
// page, the shader and the physics all read the same shape.
import { angleDelta, clamp, clamp01, fbm2, lerp, noise2, ridge2, smooth } from '../core/util.js';

export const GRID = 385;          // samples per side
export const HALF = 192;          // metres from the centre to the edge
export const CELL = 1;            // metres between samples
export const PLAY_RADIUS = 132;   // the stove does not go beyond this
export const STORM = { turn: 165, back: 152 }; // how far out in the white the mage is turned round, and where he comes out of it
// Towards the sun: low, ahead and to the left of where the game begins.
export const SUN = [-0.761, 0.2588, -0.595];
const SUN_AZ = Math.atan2(SUN[0], SUN[2]);
// 0 where the valley lies open to the sun, 1 where the mountains close it in.
export const wallAt = (x, z) => smooth(0.5, 0.86, Math.abs(angleDelta(SUN_AZ, Math.atan2(x, z))));
export const FALL = { z: 134 };  // where the stream comes down the southern cliff
export const LAKE = { x: 6, z: -20, rx: 27, rz: 17, level: -1.55 };

// Where things stand. y is the pad height the ground is levelled to.
export const SITES = {
  start:   { x: -6,   z: 82,   flat: 7,  r: 58, h: 15.5 },
  cottage: { x: -11,  z: 23,   flat: 8,  r: 17, h: 0.5 },
  barn:    { x: 12,   z: 33,   flat: 7,  r: 15, h: 0.9 },
  mill:    { x: 46,   z: 10,   flat: 7,  r: 26, h: 5.4 },
  tower:   { x: -52,  z: -26,  flat: 9,  r: 28, h: 4.2 },
  abbey:   { x: 52,   z: -56,  flat: 17, r: 31, h: 2.2 },
  keep:    { x: -6,   z: -92,  flat: 21, r: 56, h: 14.5 },
};

function ground(x, z) {
  const r = Math.hypot(x, z);
  let h = fbm2(x * 0.021, z * 0.021, 4, 11) * 2.5 + fbm2(x * 0.085, z * 0.085, 3, 5) * 0.42;

  // The bowl of the valley, climbing into the mountains.
  const edge = smooth(98, 205, r + fbm2(x * 0.017, z * 0.017, 3, 91) * 26);
  const wall = lerp(0.15, 1, wallAt(x, z));
  h += Math.pow(edge, 1.55) * 58 * wall;
  h += edge * ridge2(x * 0.018, z * 0.018, 5, 7) * 26 * wall;

  // Hills and levelled pads.
  for (const k in SITES) {
    const s = SITES[k];
    const d = Math.hypot(x - s.x, z - s.z);
    if (d > s.r * 1.6) continue;
    const t = smooth(s.r, s.flat, d + noise2(x * 0.09, z * 0.09, 3) * 1.4 * smooth(s.flat, s.r, d));
    h = lerp(h, s.h, t);
  }

  // The bank built up to meet the west end of the bridge.
  const bx = x - 26.5, bz = Math.abs(z - 14);
  if (bx > -25 && bx < 5 && bz < 12) h = Math.max(h, lerp(h, 5.2, smooth(-23, -2.5, bx) * smooth(11.5, 3.2, bz)));

  // The lake, and the stream that leaves it for the south-east.
  const lx = (x - LAKE.x) / LAKE.rx, lz = (z - LAKE.z) / LAKE.rz;
  const wob = 1 + fbm2(x * 0.06, z * 0.06, 2, 44) * 0.16;
  const ld = Math.sqrt(lx * lx + lz * lz) * wob;
  h = lerp(h, LAKE.level - 1.5, smooth(1.12, 0.8, ld));
  // Its spring is a fall, frozen hard, in the southern rim: a pool, a cliff, and a groove above.
  const s = streamDistance(x, z);
  if (s < 9) h = lerp(h, LAKE.level - 0.7, smooth(6.4, 2.0, s) * smooth(-34, -10, z + 20) * smooth(FALL.z + 7, FALL.z, z));
  if (z > 110) {
    const pool = Math.hypot(x - streamX(FALL.z - 5), (z - FALL.z + 5) * 1.15);
    h = lerp(h, LAKE.level - 0.7, smooth(10.5, 5.5, pool + noise2(x * 0.3, z * 0.3, 8) * 1.2) * smooth(FALL.z + 6.5, FALL.z + 1, z));
    if (z > FALL.z) h -= smooth(7, 1, s) * smooth(FALL.z + 1, FALL.z + 8, z) * smooth(FALL.z + 46, FALL.z + 20, z) * 1.5;
  }
  return h;
}

// Stream centre line: out of the lake towards the south-east, under the bridge.
export function streamX(z) {
  return 24 + (z + 14) * 0.16 + Math.sin(z * 0.075) * 5.5;
}
export function streamDistance(x, z) {
  if (z < -16) return 99;
  return Math.abs(x - streamX(z)) * 0.93;
}

export function buildHeights() {
  const H = new Float32Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) H[j * GRID + i] = ground(i * CELL - HALF, j * CELL - HALF);
  }
  return H;
}

// Cubic B-spline evaluation of the control grid.
export function heightAt(H, x, z) {
  const fx = clamp((x + HALF) / CELL, 1, GRID - 2.001);
  const fz = clamp((z + HALF) / CELL, 1, GRID - 2.001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const u2 = u * u, u3 = u2 * u, v2 = v * v, v3 = v2 * v;
  const w0 = (1 - u) ** 3 / 6, w1 = (3 * u3 - 6 * u2 + 4) / 6, w2 = (-3 * u3 + 3 * u2 + 3 * u + 1) / 6, w3 = u3 / 6;
  const q0 = (1 - v) ** 3 / 6, q1 = (3 * v3 - 6 * v2 + 4) / 6, q2 = (-3 * v3 + 3 * v2 + 3 * v + 1) / 6, q3 = v3 / 6;
  let o = (j - 1) * GRID + i - 1;
  const a = H[o] * w0 + H[o + 1] * w1 + H[o + 2] * w2 + H[o + 3] * w3; o += GRID;
  const b = H[o] * w0 + H[o + 1] * w1 + H[o + 2] * w2 + H[o + 3] * w3; o += GRID;
  const c = H[o] * w0 + H[o + 1] * w1 + H[o + 2] * w2 + H[o + 3] * w3; o += GRID;
  const d = H[o] * w0 + H[o + 1] * w1 + H[o + 2] * w2 + H[o + 3] * w3;
  return a * q0 + b * q1 + c * q2 + d * q3;
}

export function normalAt(H, x, z, out = [0, 1, 0], e = 0.6) {
  const dx = heightAt(H, x + e, z) - heightAt(H, x - e, z);
  const dz = heightAt(H, x, z + e) - heightAt(H, x, z - e);
  const nx = -dx / (2 * e), nz = -dz / (2 * e);
  const l = 1 / Math.hypot(nx, 1, nz);
  out[0] = nx * l; out[1] = l; out[2] = nz * l;
  return out;
}

export function overLake(x, z) {
  const lx = (x - LAKE.x) / LAKE.rx, lz = (z - LAKE.z) / LAKE.rz;
  return lx * lx + lz * lz < 1.35;
}

// Surface things stand on: ground, or the ice where the ground is below it.
export function floorAt(H, x, z) {
  const h = heightAt(H, x, z);
  if (h < LAKE.level && (overLake(x, z) || streamDistance(x, z) < 7)) return LAKE.level;
  return h;
}

// A piece of the ground as it is now, and putting it back: that is how a crater closes again.
export function groundAt(H, cx, cz, R) {
  const i0 = clamp(Math.floor((cx - R + HALF) / CELL), 0, GRID - 1), i1 = clamp(Math.ceil((cx + R + HALF) / CELL), 0, GRID - 1), j0 = clamp(Math.floor((cz - R + HALF) / CELL), 0, GRID - 1), j1 = clamp(Math.ceil((cz + R + HALF) / CELL), 0, GRID - 1), w = i1 - i0 + 1, d = new Float32Array(w * (j1 - j0 + 1));
  for (let j = j0; j <= j1; j++) d.set(H.subarray(j * GRID + i0, j * GRID + i1 + 1), (j - j0) * w);
  return { i0, i1, j0, j1, d };
}
export function putGround(H, g) { const w = g.i1 - g.i0 + 1; for (let j = g.j0; j <= g.j1; j++) H.set(g.d.subarray((j - g.j0) * w, (j - g.j0 + 1) * w), j * GRID + g.i0); }

// A crater: bowl with a raised lip. Returns the touched rectangle in samples.
// shape 1 is what the moon leaves: a broad floor with a peak in its middle, a wall in two steps that has slid down in a
// few places (the ways out), and a high rim that falls away outwards in tongues.
export const craterReach = (radius, shape = 0) => radius * (shape ? 2.1 : 1.75);
export function carveCrater(H, cx, cz, radius, depth, shape = 0) {
  const R = craterReach(radius, shape), floor = heightAt(H, cx, cz), low = LAKE.level + 0.16, less = shape ? Math.max(0, low - floor + depth) : 0;
  const i0 = clamp(Math.floor((cx - R + HALF) / CELL), 0, GRID - 1), i1 = clamp(Math.ceil((cx + R + HALF) / CELL), 0, GRID - 1);
  const j0 = clamp(Math.floor((cz - R + HALF) / CELL), 0, GRID - 1), j1 = clamp(Math.ceil((cz + R + HALF) / CELL), 0, GRID - 1);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = i * CELL - HALF, z = j * CELL - HALF;
      if (shape) {
        const l = Math.hypot(x - cx, z - cz) + 1e-3, u = (x - cx) / l, v = (z - cz) / l, q = (l / radius) * (1 + noise2(u * 2.1 + cx, v * 2.1 + cz, 71) * 0.13 + noise2(x * 0.23, z * 0.23, 37) * 0.07); if (q > 2.05) continue;
        const slid = smooth(0.02, 0.34, noise2(u * 1.25 + cz * 0.7, v * 1.25 - cx * 0.7, 9)), wall = lerp(0.40 * smooth(0.48, 0.63, q) + 0.05 * smooth(0.63, 0.80, q) + 0.55 * smooth(0.79, 1.0, q), smooth(0.30, 1.06, q), slid);
        const lip = (q - 1.06) / 0.17, tongue = 0.65 + 0.7 * noise2(u * 5.3 + 7, v * 5.3 - 3, 23), rim = (0.30 * Math.exp(-lip * lip) * (1 - 0.45 * slid) + 0.20 * smooth(0.92, 1.12, q) * clamp01((2.05 - q) / 0.95) ** 1.6 * tongue) * (depth + less * 1.4);
        const at = j * GRID + i, h = H[at], flat = lerp(h, floor, 0.75 * (1 - smooth(0.42, 1.0, q))), peak = depth * 0.40 * Math.exp(-((q / 0.17) ** 2)) * (0.85 + 0.4 * noise2(x * 0.6, z * 0.6, 5));
        let to = flat + (wall - 1) * depth; if (to < low) to = Math.min(h, low + noise2(x * 0.4, z * 0.4, 13) * 0.10); H[at] = to + peak + rim; continue;
      }
      const d = Math.hypot(x - cx, z - cz) / radius * (1 + noise2(x * 0.5, z * 0.5, 71) * 0.12);
      let dh = 0;
      if (d < 1) dh = -depth * (1 - d * d) ** 1.5;
      const lip = (d - 1.08) / 0.3;
      dh += depth * 0.3 * Math.exp(-lip * lip);
      const at = j * GRID + i, h = H[at], dry = LAKE.level + 0.16; let to = h + dh * clamp01((1.75 - d) * 3);
      if (to < dry && dh < 0) to = Math.min(h, dry); // dry land stays dry: no hole reaches down to the lake
      H[at] = to;
    }
  }
  return { i0, i1, j0, j1 };
}
