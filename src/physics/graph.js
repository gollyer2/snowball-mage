// How buildings hold together. Each block is linked to the ones it touches. A block stays up while a
// path of links leads to the ground, the path does not reach too far sideways, and the load coming
// down on it is less than it can carry.
import { MATS } from '../world/build.js';

const REACH = 0.055; // faces closer than this count as touching

export function axesOf(rest, i, out) {
  const o = i * 7, x = rest[o + 3], y = rest[o + 4], z = rest[o + 5], w = rest[o + 6];
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y + z * w); out[2] = 2 * (x * z - y * w);
  out[3] = 2 * (x * y - z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z + x * w);
  out[6] = 2 * (x * z + y * w); out[7] = 2 * (y * z - x * w); out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

// Separation of two boxes along the best separating axis (negative: overlap depth).
function separation(cA, A, hA, cB, B, hB) {
  const dx = cB[0] - cA[0], dy = cB[1] - cA[1], dz = cB[2] - cA[2];
  let best = -1e9;
  const test = (x, y, z) => {
    const l = Math.hypot(x, y, z);
    if (l < 1e-4) return;
    x /= l; y /= l; z /= l;
    const d = Math.abs(dx * x + dy * y + dz * z);
    const ra = hA[0] * Math.abs(A[0] * x + A[1] * y + A[2] * z) + hA[1] * Math.abs(A[3] * x + A[4] * y + A[5] * z) + hA[2] * Math.abs(A[6] * x + A[7] * y + A[8] * z);
    const rb = hB[0] * Math.abs(B[0] * x + B[1] * y + B[2] * z) + hB[1] * Math.abs(B[3] * x + B[4] * y + B[5] * z) + hB[2] * Math.abs(B[6] * x + B[7] * y + B[8] * z);
    const s = d - ra - rb;
    if (s > best) best = s;
  };
  for (let k = 0; k < 9; k += 3) { test(A[k], A[k + 1], A[k + 2]); test(B[k], B[k + 1], B[k + 2]); }
  if (best > REACH) return best;
  for (let a = 0; a < 9; a += 3) for (let b = 0; b < 9; b += 3) {
    test(A[a + 1] * B[b + 2] - A[a + 2] * B[b + 1], A[a + 2] * B[b] - A[a] * B[b + 2], A[a] * B[b + 1] - A[a + 1] * B[b]);
  }
  return best;
}

export function buildGraph(w) {
  const n = w.nBlocks, cell = 2.0;
  const R = new Float32Array(n), ax = new Float32Array(n * 9), mass = new Float32Array(w.count);
  const tmp = new Array(9);
  for (let i = 0; i < w.count; i++) {
    const a = w.half[i * 3], b = w.half[i * 3 + 1], c = w.half[i * 3 + 2];
    mass[i] = Math.max(0.02, 8 * a * b * c * MATS[w.mat[i]].dens * (w.shape[i] >= 7 && w.shape[i] <= 8 ? 0.75 : 1));
  }
  const grid = new Map();
  for (let i = 0; i < n; i++) {
    R[i] = Math.hypot(w.half[i * 3], w.half[i * 3 + 1], w.half[i * 3 + 2]);
    ax.set(axesOf(w.rest, i, tmp), i * 9);
    const x = w.rest[i * 7], y = w.rest[i * 7 + 1], z = w.rest[i * 7 + 2], r = R[i] + REACH;
    for (let a = Math.floor((x - r) / cell); a <= Math.floor((x + r) / cell); a++)
      for (let b = Math.floor((y - r) / cell); b <= Math.floor((y + r) / cell); b++)
        for (let c = Math.floor((z - r) / cell); c <= Math.floor((z + r) / cell); c++) {
          const k = (a + 512) * 1048576 + (b + 512) * 1024 + (c + 512);
          let l = grid.get(k);
          if (!l) grid.set(k, (l = []));
          l.push(i);
        }
  }
  const adj = Array.from({ length: n }, () => []);
  const seen = new Set(), overlaps = [];
  let links = 0;
  for (const l of grid.values()) {
    for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
      const i = l[a], j = l[b];
      if (w.struct[i] !== w.struct[j]) continue;
      const dx = w.rest[i * 7] - w.rest[j * 7], dy = w.rest[i * 7 + 1] - w.rest[j * 7 + 1], dz = w.rest[i * 7 + 2] - w.rest[j * 7 + 2];
      const rr = R[i] + R[j] + REACH;
      if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
      const k = i * 65536 + j;
      if (seen.has(k)) continue;
      seen.add(k);
      const s = separation(w.rest.subarray(i * 7, i * 7 + 3), ax.subarray(i * 9, i * 9 + 9), w.half.subarray(i * 3, i * 3 + 3),
        w.rest.subarray(j * 7, j * 7 + 3), ax.subarray(j * 9, j * 9 + 9), w.half.subarray(j * 3, j * 3 + 3));
      if (s < REACH) {
        adj[i].push(j); adj[j].push(i);
        links += 2;
        if (s < -0.06) overlaps.push({ a: i, b: j, d: -s });
      }
    }
  }
  // Pieces that are let into one another at rest get smaller collision shapes, so they do not burst
  // apart the moment they come loose.
  const shrink = new Float32Array(w.count).fill(0.985);
  for (const o of overlaps) for (const i of [o.a, o.b]) shrink[i] = Math.min(shrink[i], Math.max(0.62, 0.97 - o.d * 0.9));
  const g = { adj, mass, ax, R, links, overlaps, shrink, reach: new Uint8Array(n), carry: new Float32Array(n), bridged: 0 };
  for (const s of w.structs) calibrate(w, g, s);
  return g;
}

// A building is sound the way it was built: whatever reach and load it needs at rest is what its
// blocks are allowed, plus a margin. Damage is what uses the margin up.
function calibrate(w, g, s) {
  const a = s.first, b = s.first + s.count, alive = new Uint8Array(w.count).fill(1);
  g.reach.fill(250, a, b);
  g.carry.fill(1e9, a, b);
  for (let pass = 0; pass < 40; pass++) {
    const { loose } = solveSupport(w, g, s, alive);
    if (!loose.length) break;
    // Nothing touches these: tie each group to its nearest neighbour.
    for (const grp of groups(g, loose)) {
      const set = new Set(grp);
      let best = 1e9, bi = -1, bj = -1;
      for (const i of grp) for (let j = a; j < b; j++) {
        if (set.has(j)) continue;
        const dx = w.rest[i * 7] - w.rest[j * 7], dy = w.rest[i * 7 + 1] - w.rest[j * 7 + 1], dz = w.rest[i * 7 + 2] - w.rest[j * 7 + 2];
        if (Math.hypot(dx, dy, dz) > g.R[i] + g.R[j] + 1.2) continue;
        const d = separation(w.rest.subarray(i * 7, i * 7 + 3), g.ax.subarray(i * 9, i * 9 + 9), w.half.subarray(i * 3, i * 3 + 3),
          w.rest.subarray(j * 7, j * 7 + 3), g.ax.subarray(j * 9, j * 9 + 9), w.half.subarray(j * 3, j * 3 + 3));
        if (d < best) { best = d; bi = i; bj = j; }
      }
      if (bi < 0) throw new Error(`${s.name}: a piece hangs in the air, far from anything`);
      g.adj[bi].push(bj); g.adj[bj].push(bi);
      g.bridged = Math.max(g.bridged, best);
      g.bridges = (g.bridges || 0) + 1;
    }
  }
  for (let i = a; i < b; i++) {
    const m = MATS[w.mat[i]], area = Math.max(4 * w.half[i * 3] * w.half[i * 3 + 2], 1.4 * w.half[i * 3] * w.half[i * 3 + 1], 0.12);
    g.reach[i] = Math.max(m.span, side[i] + 1);
    g.carry[i] = Math.max(m.carry * area * (1 + 0.25 * w.seed[i]), load[i] * (globalThis.MARGIN || 8) + g.mass[i]);
  }
}

// Which standing blocks of a building are no longer held up.
// alive[i] is 1 while block i still stands in its place.
const cost = new Float32Array(65536), side = new Uint8Array(65536), load = new Float32Array(65536), done = new Uint8Array(65536);

export function solveSupport(w, g, s, alive, weak = 1) {
  const a = s.first, b = s.first + s.count, order = [];
  // Cheapest way down to the ground: straight down is cheap, sideways and hanging are dear.
  const heap = [];
  const push = (c, i) => {
    let k = heap.length;
    heap.push([c, i]);
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; const t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        let m = k; const l = 2 * k + 1, r = l + 1;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        const t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m;
      }
    }
    return top;
  };
  for (let i = a; i < b; i++) {
    cost[i] = 1e9; side[i] = 255; load[i] = 0; done[i] = 0;
    if (alive[i] && w.foot[i]) { cost[i] = 0; side[i] = 0; push(0, i); }
  }
  const half = w.half, rest = w.rest;
  while (heap.length) {
    const [c, i] = pop();
    if (done[i] || c > cost[i] + 1e-4) continue;
    done[i] = 1;
    order.push(i);
    const yi = rest[i * 7 + 1], ei = vExtent(g.ax, half, i);
    for (const j of g.adj[i]) {
      if (!alive[j] || done[j]) continue;
      const yj = rest[j * 7 + 1], ej = vExtent(g.ax, half, j);
      let step, sd;
      const rise = yj - yi;
      if (rise > (ei + ej) * 0.45) { step = 1 + rise * 0.1; sd = 0; }                 // j stands on i
      else if (rise > -(ei + ej) * 0.45) { step = 3; sd = side[i] + 1; }               // side by side
      else { step = 5; sd = side[i] + (w.hang[j] ? 1 : 2); }                           // j hangs from i
      if (sd > g.reach[j]) continue;
      const nc = c + step;
      if (nc < cost[j] - 1e-4) { cost[j] = nc; side[j] = sd; push(nc, j); }
    }
  }
  // Hand the weight down, dearest first.
  let worst = 0;
  const loose = [];
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    const total = load[i] + g.mass[i];
    const f = total / (g.carry[i] * weak);
    if (f > worst) worst = f;
    if (f > 1 && !w.foot[i]) loose.push(i);
    if (w.foot[i]) continue;
    let sum = 0;
    for (const j of g.adj[i]) if (alive[j] && cost[j] < cost[i]) sum += 1 / (cost[i] - cost[j]);
    if (sum > 0) for (const j of g.adj[i]) if (alive[j] && cost[j] < cost[i]) load[j] += (total / (cost[i] - cost[j])) / sum;
  }
  const crushed = loose.length;
  for (let i = a; i < b; i++) if (alive[i] && !done[i]) loose.push(i);
  return { loose, crushed, worst };
}

// Balance. Cut the building level by level: if the middle of the mass above a cut is no longer over
// what is left standing at the cut, everything above it goes over. Returns those blocks, or null.
const DIRS = Array.from({ length: 16 }, (_, k) => [Math.cos((k / 16) * Math.PI * 2), Math.sin((k / 16) * Math.PI * 2)]);
export function overbalanced(w, g, s, alive) {
  const a = s.first, b = s.first + s.count;
  let lo = 1e9, hi = -1e9;
  for (let i = a; i < b; i++) if (alive[i]) { const y = w.rest[i * 7 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
  const n = Math.floor((hi - lo) / 0.9);
  if (n < 4) return null;
  const M = new Float32Array(n), X = new Float32Array(n), Z = new Float32Array(n), S = Array.from({ length: n }, () => new Float32Array(16).fill(-1e9));
  for (let i = a; i < b; i++) {
    if (!alive[i]) continue;
    const y = w.rest[i * 7 + 1], x = w.rest[i * 7], z = w.rest[i * 7 + 2], e = vExtent(g.ax, w.half, i) + 0.3, m = g.mass[i];
    const top = Math.min(n - 1, Math.floor((y - lo) / 0.9 - 0.5));
    for (let k = 0; k <= top; k++) { M[k] += m; X[k] += m * x; Z[k] += m * z; }
    if (w.mat[i] === 7 || w.mat[i] === 12) continue; // glass and cloth hold nothing up
    const o = i * 9;
    for (let k = Math.max(0, Math.ceil((y - e - lo) / 0.9 - 0.5)); k < n && lo + (k + 0.5) * 0.9 <= y + e; k++) {
      for (let d = 0; d < 16; d++) {
        const c = DIRS[d][0], q = DIRS[d][1];
        const r = Math.abs(g.ax[o] * c + g.ax[o + 2] * q) * w.half[i * 3] + Math.abs(g.ax[o + 3] * c + g.ax[o + 5] * q) * w.half[i * 3 + 1] + Math.abs(g.ax[o + 6] * c + g.ax[o + 8] * q) * w.half[i * 3 + 2];
        const v = x * c + z * q + r;
        if (v > S[k][d]) S[k][d] = v;
      }
    }
  }
  for (let k = 0; k < n; k++) {
    if (M[k] < 3) break;
    const cx = X[k] / M[k], cz = Z[k] / M[k];
    for (let d = 0; d < 16; d++) {
      if (cx * DIRS[d][0] + cz * DIRS[d][1] > S[k][d] - 0.12) {
        const cut = lo + (k + 0.5) * 0.9, out = [];
        for (let i = a; i < b; i++) if (alive[i] && w.rest[i * 7 + 1] > cut) out.push(i);
        return { ids: out, dir: DIRS[d], y: cut };
      }
    }
  }
  return null;
}

function vExtent(ax, half, i) {
  const o = i * 9;
  return Math.abs(ax[o + 1]) * half[i * 3] + Math.abs(ax[o + 4]) * half[i * 3 + 1] + Math.abs(ax[o + 7]) * half[i * 3 + 2];
}

// Splits a set of blocks into groups that still touch each other.
export function groups(g, ids) {
  const inSet = new Set(ids), out = [];
  for (const s of ids) {
    if (!inSet.has(s)) continue;
    inSet.delete(s);
    const comp = [s];
    for (let k = 0; k < comp.length; k++) for (const j of g.adj[comp[k]]) if (inSet.has(j)) { inSet.delete(j); comp.push(j); }
    out.push(comp);
  }
  return out;
}
