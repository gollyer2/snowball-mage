// Puts the valley together. Deterministic: the page and the physics worker each run it and get the
// same world, so nothing has to be sent across.
import { clamp01, fbm2, noise2, quatYPR, rng, smooth, TAU } from '../core/util.js';
import { abbey, barn, bridge, cart, cottage, fence, keep, Kit, MAT, mill, SHAPE, snowman, tower, well, woodpile } from './build.js';
import { buildHeights, floorAt, heightAt, LAKE, normalAt, overLake, SITES, streamDistance, streamX } from './height.js';

// At what height a tree breaks, in metres of a tree of size 1.
export const breakOf = (seed) => { const f = (seed * 7.7) % 1; return 0.36 + 0.95 * f ** 1.4; };
export const TREE0 = 32;           // shape ids 32.. are trees and boulders, drawn from their own meshes
export const ROCK0 = 40;
export const EXTRA = 1400;         // spare bodies for armour plates, cinderling parts, ice

export const PATHS = [
  [[-6, 84], [-7, 58], [-2, 40], [2, 24], [-4, 4], [-23, -10], [-27, -32], [-19, -56], [-6, -80], [-6, -92]],
  [[2, 24], [14, 17], [26, 14], [40, 14], [46, 16]],
  [[-24, -20], [-38, -20], [-50, -20]],
  [[44, 14], [47, -8], [47, -26], [52, -44]],
  [[2, 25], [-4, 28], [-10, 28.5]],
  [[2, 25], [7, 27], [12, 28]],
];

export function pathDistance(x, z) {
  let best = 1e9;
  for (const line of PATHS) {
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const dx = bx - ax, dz = bz - az;
      const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) best = d;
    }
  }
  return best + noise2(x * 0.22, z * 0.22, 8) * 0.55;
}

export const HEARTH_MELT = { cottage: 13, mill: 13, tower: 15, abbey: 20, keep: 25 };

export function buildWorld() {
  const H = buildHeights();
  const floor = (x, z) => floorAt(H, x, z);
  const k = new Kit();
  const S = SITES;

  cottage(k, S.cottage.x, S.cottage.h, S.cottage.z, 0.32);
  barn(k, S.barn.x, S.barn.h, S.barn.z, -0.55);
  mill(k, S.mill.x, S.mill.h, S.mill.z, 0.12);
  tower(k, S.tower.x, S.tower.h, S.tower.z, 0.9);
  abbey(k, S.abbey.x, S.abbey.h, S.abbey.z, -0.06);
  keep(k, S.keep.x, S.keep.h, S.keep.z, 0);
  bridge(k, streamX(14) - 0.3, Math.max(heightAt(H, 25.5, 14), heightAt(H, 41, 14)) - 0.75, 14, 0);
  well(k, 4.8, floor(4.8, 33), 33, 0.5);
  woodpile(k, -19.4, floor(-19.4, 26.5) - 0.05, 26.5, 1.2);
  woodpile(k, 18.8, floor(18.8, 30.5) - 0.05, 30.5, 0.3);
  cart(k, 4.6, floor(4.6, 25.5) - 0.02, 25.5, 0.8);
  cart(k, 54.4, floor(54.4, 13.2) - 0.02, 13.2, -1.9);

  const line = (...pts) => { for (let i = 0; i < pts.length - 1; i++) fence(k, ...pts[i], ...pts[i + 1], floor); };
  line([-22, 32], [-17, 34.5], [-9.5, 34.2]);
  line([-20, 38], [-17, 45], [-18, 53]);
  line([19.5, 37], [21.5, 30], [19, 23.5]);
  line([-1.5, 47], [2, 43], [8, 42.5], [15, 41]);
  line([38, 4], [43, 0.5], [51, 0.5], [55, 4]);
  line([-44, -14], [-41, -9], [-36, -8]);

  const men = [
    [-11.4, 66, 2.6, 1.15, 2], [-6.6, 63.4, 3.1, 1.3, 0], [-2.0, 65.6, 3.5, 1.02, 1],
    [-3.4, 31.2, 0.5, 1.1, 1], [7.6, 20.6, -0.6, 1.2, 2], [-17, -3, 0.9, 1.25, 0], [36, -4.6, -0.9, 1.1, 2],
    [52, 19.4, 0.2, 1.2, 1], [-36, -26, 1.2, 1.15, 1], [42, -38, 0.4, 1.3, 0], [-14, -68, 0.1, 1.35, 0], [3, -70, -0.4, 1.35, 2],
  ];
  for (const [x, z, a, s, look] of men) snowman(k, x, floor(x, z) + 0.02, z, a, s, look);

  // Trees: a wall of forest round the valley, groves inside it.
  const r = rng(4242);
  const trees = [];
  const keepOff = (x, z, m) => {
    for (const n in S) {
      const s = S[n];
      const pad = n === 'keep' ? 27 : n === 'abbey' ? 17 : n === 'start' ? 12 : s.flat + 3.5;
      if (Math.hypot(x - s.x, z - s.z) < pad + m) return true;
    }
    if (pathDistance(x, z) < 2.6 + m) return true;
    for (const p of men) if (Math.hypot(x - p[0], z - p[1]) < 3.4 + m) return true;
    if (overLake(x, z) || streamDistance(x, z) < 5.4 + m) return true;
    // The first snowball's run, straight down from the hill to the cottage.
    if (z > 26 && z < 84 && Math.abs(x - (-6 - ((82 - z) / 58) * 4)) < 10.5) return true;
    return false;
  };
  const tooClose = (x, z, d) => trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < d * d);
  let guard = 0;
  while (trees.length < 430 && guard++ < 26000) {
    const a = r() * TAU, rad = Math.sqrt(r()) * 172;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const grove = fbm2(x * 0.03, z * 0.03, 3, 77);
    const want = smooth(74, 122, rad) * 0.95 + smooth(0.12, 0.4, grove) * 0.75;
    if (r() > want || keepOff(x, z, 0.6)) continue;
    const near = rad < 105;
    if (tooClose(x, z, near ? 3.6 : 3.0)) continue;
    normalAt(H, x, z, N);
    if (N[1] < 0.72) continue;
    const s = r.range(0.72, 1.35) * (near ? 0.95 : 1.12);
    const kind = r() < 0.12 && near ? 3 : (r() * 3) | 0;
    trees.push({ x, z, y: heightAt(H, x, z) - 0.12, s, kind, yaw: r() * TAU });
  }

  const rocks = [];
  guard = 0;
  while (rocks.length < 64 && guard++ < 5000) {
    const a = r() * TAU, rad = Math.sqrt(r()) * 150;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (keepOff(x, z, 1.5) || tooClose(x, z, 2.4)) continue;
    const s = r.range(0.7, 1.5) * (r() < 0.18 ? 2.1 : 1);
    rocks.push({ x, z, y: heightAt(H, x, z) + s * 0.16, s, kind: (r() * 3) | 0, yaw: r() * TAU });
  }
  // Stones along the lake shore.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU + r.range(-0.1, 0.1);
    const x = LAKE.x + Math.cos(a) * LAKE.rx * 1.06, z = LAKE.z + Math.sin(a) * LAKE.rz * 1.09;
    if (streamDistance(x, z) < 6 || pathDistance(x, z) < 2) continue;
    const s = r.range(0.35, 0.95);
    rocks.push({ x, z, y: heightAt(H, x, z) + s * 0.1, s, kind: (r() * 3) | 0, yaw: r() * TAU });
  }

  return pack(H, k, trees, rocks);
}

const N = [0, 1, 0];

function pack(H, k, trees, rocks) {
  const nb = k.blocks.length, nt = trees.length, nr = rocks.length;
  const count = nb + nt + nr + EXTRA;
  const w = {
    H, structs: k.structs, trees, rocks, count, nBlocks: nb, firstTree: nb, firstRock: nb + nt, firstExtra: nb + nt + nr,
    rest: new Float32Array(count * 7), half: new Float32Array(count * 3),
    mat: new Uint8Array(count), shape: new Uint8Array(count), struct: new Int16Array(count).fill(-1),
    seed: new Float32Array(count), taper: new Float32Array(count), phys: new Float32Array(count).fill(1),
    cap: new Float32Array(count), tag: new Uint8Array(count), foot: new Uint8Array(count), hang: new Uint8Array(count),
  };
  k.blocks.forEach((b, i) => {
    w.rest.set([...b.p, ...b.q], i * 7);
    w.half.set(b.h, i * 3);
    w.mat[i] = b.mat; w.shape[i] = b.shape; w.struct[i] = b.s; w.seed[i] = b.seed;
    w.taper[i] = b.taper; w.phys[i] = b.phys; w.cap[i] = b.cap; w.tag[i] = b.tag;
    w.foot[i] = b.foot ? 1 : 0; w.hang[i] = b.hang ? 1 : 0;
  });
  trees.forEach((t, j) => {
    const i = nb + j, h = (t.kind === 3 ? 6.4 : 8.2) * t.s;
    w.rest.set([t.x, t.y + h / 2, t.z, ...quatYPR(t.yaw)], i * 7);
    w.half.set([0.24 * t.s, h / 2, 0.24 * t.s], i * 3);
    w.mat[i] = MAT.timber; w.shape[i] = TREE0 + t.kind; w.seed[i] = (j * 0.618) % 1;
  });
  rocks.forEach((t, j) => {
    const i = nb + nt + j;
    w.rest.set([t.x, t.y, t.z, ...quatYPR(t.yaw)], i * 7);
    w.half.set([t.s, t.s * 0.72, t.s * 0.85], i * 3);
    w.mat[i] = MAT.stone; w.shape[i] = ROCK0 + t.kind; w.seed[i] = (j * 0.381) % 1;
  });
  for (let i = w.firstExtra; i < count; i++) { w.rest.set([0, -500, 0, 0, 0, 0, 1], i * 7); w.half.set([0.2, 0.2, 0.2], i * 3); w.seed[i] = (i * 0.618) % 1; }
  snowCaps(w);
  return w;
}

// How far above a point the underside of a block is (Infinity: not above it at all).
function above(w, j, x, y, z) {
  const o = j * 7, r = w.rest, qx = -r[o + 3], qy = -r[o + 4], qz = -r[o + 5], qw = r[o + 6];
  const p = turn(x - r[o], y - r[o + 1], z - r[o + 2]), d = turn(0, 1, 0);
  let t0 = 0, t1 = 1e9;
  for (let k = 0; k < 3; k++) {
    const h = w.half[j * 3 + k];
    if (Math.abs(d[k]) < 1e-6) { if (Math.abs(p[k]) > h) return Infinity; continue; }
    const a = (-h - p[k]) / d[k], b = (h - p[k]) / d[k];
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  return t1 > t0 ? t0 : Infinity;
  function turn(a, b, c) {
    const tx = 2 * (qy * c - qz * b), ty = 2 * (qz * a - qx * c), tz = 2 * (qx * b - qy * a);
    return [a + qw * tx + qy * tz - qz * ty, b + qw * ty + qz * tx - qx * tz, c + qw * tz + qx * ty - qy * tx];
  }
}

// A ledge holds snow when it is level enough and nothing stands on it or shelters it.
function snowCaps(w) {
  const cell = 1.6, grid = new Map(), box = new Float32Array(w.nBlocks * 6);
  const key = (i, j) => i * 4096 + j;
  for (let i = 0; i < w.nBlocks; i++) {
    const [x, y, z, qx, qy, qz, qw] = w.rest.subarray(i * 7, i * 7 + 7);
    const h = w.half, a = h[i * 3], b = h[i * 3 + 1], c = h[i * 3 + 2];
    const m00 = Math.abs(1 - 2 * (qy * qy + qz * qz)), m01 = Math.abs(2 * (qx * qy - qz * qw)), m02 = Math.abs(2 * (qx * qz + qy * qw));
    const m10 = Math.abs(2 * (qx * qy + qz * qw)), m11 = Math.abs(1 - 2 * (qx * qx + qz * qz)), m12 = Math.abs(2 * (qy * qz - qx * qw));
    const m20 = Math.abs(2 * (qx * qz - qy * qw)), m21 = Math.abs(2 * (qy * qz + qx * qw)), m22 = Math.abs(1 - 2 * (qx * qx + qy * qy));
    const ex = m00 * a + m01 * b + m02 * c, ey = m10 * a + m11 * b + m12 * c, ez = m20 * a + m21 * b + m22 * c;
    box.set([x - ex, y - ey, z - ez, x + ex, y + ey, z + ez], i * 6);
    for (let gi = Math.floor((x - ex) / cell); gi <= Math.floor((x + ex) / cell); gi++) {
      for (let gj = Math.floor((z - ez) / cell); gj <= Math.floor((z + ez) / cell); gj++) {
        const kk = key(gi + 2048, gj + 2048);
        if (!grid.has(kk)) grid.set(kk, []);
        grid.get(kk).push(i);
      }
    }
  }
  const skip = new Set([MAT.glass, MAT.cloth, MAT.bell, MAT.door]);
  for (let i = 0; i < w.nBlocks; i++) {
    if (w.cap[i] === 0 || skip.has(w.mat[i])) { w.cap[i] = 0; continue; }
    const wish = w.cap[i];
    const [x, y, z, qx, qy, qz, qw] = w.rest.subarray(i * 7, i * 7 + 7);
    const upY = 1 - 2 * (qx * qx + qz * qz);
    const s = w.shape[i];
    if (s === SHAPE.shingle ? upY < 0.42 : upY < 0.96) { w.cap[i] = 0; continue; }
    const hx = w.half[i * 3], hy = w.half[i * 3 + 1], hz = w.half[i * 3 + 2];
    const ax = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qz * qw), 2 * (qx * qz - qy * qw)], az = [2 * (qx * qz + qy * qw), 2 * (qy * qz - qx * qw), 1 - 2 * (qx * qx + qy * qy)];
    let open = 0, n = 0;
    for (const u of [-0.55, 0.55]) for (const v of [-0.55, 0.55]) {
      const px = x + ax[0] * hx * u + az[0] * hz * v, py = y + ax[1] * hx * u + az[1] * hz * v + hy / upY + 0.03, pz = z + ax[2] * hx * u + az[2] * hz * v;
      n++;
      let hit = false;
      for (const j of grid.get(key(Math.floor(px / cell) + 2048, Math.floor(pz / cell) + 2048)) || []) {
        if (j === i) continue;
        const o = j * 6;
        if (px < box[o] || px > box[o + 3] || pz < box[o + 2] || pz > box[o + 5] || box[o + 4] < py) continue;
        const t = above(w, j, px, py, pz);
        if (t > 5 || (w.shape[j] === SHAPE.shingle && s === SHAPE.shingle && t < 0.3)) continue;
        hit = true; break;
      }
      if (!hit) open++;
    }
    if (open < n * 0.75) { w.cap[i] = 0; continue; }
    const wind = 0.8 + 0.45 * noise2(x * 0.35, z * 0.35, 21);
    const base = s === SHAPE.shingle ? 0.23 : s === SHAPE.beam || s === SHAPE.plank ? 0.1 : s === SHAPE.drum || s === SHAPE.crate ? 0.16 : 0.2;
    w.cap[i] = base * wind * (wish > 0 ? Math.min(1, wish + 0.1) : 1) * Math.min(1, 0.45 + Math.min(hx, hz) * 1.4);
  }
}
