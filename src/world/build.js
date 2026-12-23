// Building kit. Everything that can break is a list of oriented boxes laid the way a mason or a
// carpenter would lay them: running bond, tied corners, lintels, rafters, purlins.
import { quatMul, quatRot, quatYPR, rng, TAU } from '../core/util.js';

export const MAT = {
  stone: 0, brick: 1, timber: 2, plank: 3, plaster: 4, roof: 5, slate: 6,
  glass: 7, iron: 8, door: 9, hay: 10, snow: 11, cloth: 12, ice: 13, bell: 14,
};
// dens: mass per cubic metre (scaled), tough: energy to knock one loose, span: how many blocks it
// can reach sideways without support, carry: load it can take per unit of footprint.
export const MATS = [
  { name: 'stone', dens: 2.0, tough: 1.0, span: 3, carry: 60 },
  { name: 'brick', dens: 1.8, tough: 0.7, span: 2, carry: 45 },
  { name: 'timber', dens: 0.75, tough: 0.9, span: 7, carry: 90 },
  { name: 'plank', dens: 0.7, tough: 0.35, span: 6, carry: 40 },
  { name: 'plaster', dens: 1.2, tough: 0.3, span: 3, carry: 24 },
  { name: 'roof', dens: 1.0, tough: 0.3, span: 6, carry: 30 },
  { name: 'slate', dens: 1.3, tough: 0.35, span: 6, carry: 30 },
  { name: 'glass', dens: 1.4, tough: 0.08, span: 3, carry: 12 },
  { name: 'iron', dens: 3.6, tough: 1.8, span: 9, carry: 200 },
  { name: 'door', dens: 0.7, tough: 0.5, span: 4, carry: 40 },
  { name: 'hay', dens: 0.3, tough: 0.2, span: 2, carry: 12 },
  { name: 'snow', dens: 0.45, tough: 0.12, span: 1, carry: 14 },
  { name: 'cloth', dens: 0.15, tough: 0.1, span: 9, carry: 4 },
  { name: 'ice', dens: 0.9, tough: 0.25, span: 3, carry: 30 },
  { name: 'bell', dens: 5.0, tough: 2.0, span: 9, carry: 400 },
];

// Which mesh draws a block. "ball" and "drum" also change the collision shape.
export const SHAPE = {
  block: 0, beam: 1, plank: 2, panel: 3, shingle: 4, window: 5, door: 6, drum: 7,
  ball: 8, crate: 9, hearth: 10, bell: 11, hat: 12, carrot: 13, sail: 14, flag: 15, wheel: 16, shard: 17, plate: 18, log: 19,
};

const GAP = 0.018;

export class Kit {
  constructor() {
    this.blocks = [];
    this.structs = [];
    this.s = null;
    this.r = rng(7);
  }

  begin(name, x, y, z, yaw = 0, info = {}) {
    this.s = { name, id: this.structs.length, x, y, z, yaw, first: this.blocks.length, count: 0, ...info };
    this.fq = quatYPR(yaw);
    this.structs.push(this.s);
    this.r = rng(1000 + this.s.id * 97);
    return this.s;
  }

  end() {
    this.s.count = this.blocks.length - this.s.first;
    return this.s;
  }

  // Centre x,y,z and full size sx,sy,sz in the building's own frame.
  put(mat, shape, x, y, z, sx, sy, sz, o = {}) {
    if (sx < 0.04 || sy < 0.03 || sz < 0.03) return null;
    const s = this.s, r = this.r;
    const p = quatRot(this.fq, x, y, z);
    const q = o.quat ? quatMul(this.fq, o.quat) : quatMul(this.fq, quatYPR(o.yaw || 0, o.pitch || 0, o.roll || 0));
    const b = {
      id: this.blocks.length, s: s.id, mat, shape,
      p: [s.x + p[0], s.y + p[1], s.z + p[2]], q,
      h: [sx / 2, sy / 2, sz / 2],
      taper: o.taper || 0, phys: o.phys || 1,
      cap: o.cap === undefined ? -1 : o.cap,
      seed: r(), tag: o.tag || 0, foot: !!o.foot, hang: !!o.hang,
    };
    this.blocks.push(b);
    return b;
  }

  // A straight wall of coursed blocks from (x0,z0) to (x1,z1).
  // in0/in1: how far the ends step back on [even, odd] courses, to tie corners.
  wall(o) {
    const { x0, z0, x1, z1, y0 = 0, h, t, mat = MAT.stone } = o;
    const L = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / L, dz = (z1 - z0) / L;
    const yaw = Math.atan2(-dz, dx);
    const n = Math.max(1, Math.round(h / o.bh)), bh = h / n;
    const holes = (o.holes || []).map((k) => ({ a: k.u - k.w / 2, b: k.u + k.w / 2, y0: k.y, y1: k.y + k.h, lintel: k.lintel !== false }));
    const in0 = o.in0 || [0, 0], in1 = o.in1 || [0, 0];
    const gableAt = o.gable; // (y) => [a, b] limits along the wall
    const r = this.r;
    for (let c = 0; c < n; c++) {
      const yb = y0 + c * bh, yt = yb + bh, par = c & 1;
      let a = in0[par], b = L - in1[par];
      if (gableAt) { const g = gableAt((yb + yt) / 2); a = Math.max(a, g[0]); b = Math.min(b, g[1]); }
      if (b - a < 0.3) continue;
      // Segments left after the openings, plus single stones forced over them.
      let segs = [[a, b]];
      const forced = [];
      for (const k of holes) {
        const ov = Math.min(yt, k.y1) - Math.max(yb, k.y0);
        if (ov > bh * 0.35) segs = cut(segs, k.a, k.b);
        else if (k.lintel && yb >= k.y1 - bh * 0.36 && yb < k.y1 + bh * 0.64) {
          const f = [Math.max(a, k.a - 0.38), Math.min(b, k.b + 0.38)];
          segs = cut(segs, f[0], f[1]);
          forced.push(f);
        }
      }
      const lay = (u0, u1) => {
        const u = (u0 + u1) / 2, jut = (r() - 0.5) * (o.rough ?? 0.035);
        this.put(mat, SHAPE.block, x0 + dx * u - dz * jut, (yb + yt) / 2, z0 + dz * u + dx * jut,
          u1 - u0 - GAP, bh - GAP, t * (0.985 - r() * 0.02), { yaw, foot: c === 0 && y0 < 0.3 });
      };
      for (const f of forced) lay(f[0], f[1]);
      for (const [s0, s1] of segs) {
        if (s1 - s0 < 0.14) continue;
        let u = s0;
        let len = o.bl * (par ? 0.55 : 1) * r.range(0.88, 1.12);
        while (u < s1 - 1e-3) {
          let e = u + len;
          if (s1 - e < o.bl * 0.42) e = s1 - u > o.bl * 1.4 ? (u + s1) / 2 : s1;
          lay(u, e);
          u = e;
          len = o.bl * r.range(0.84, 1.16);
        }
      }
    }
    return { yaw, dx, dz, L };
  }

  // Four walls with interlocked corners round a rectangle centred on (cx, cz).
  box(o) {
    const { cx = 0, cz = 0, w, d, t } = o;
    const X = w / 2 - t / 2, Z = d / 2 - t / 2, e = t / 2;
    const H = o.holes || {};
    const base = { y0: o.y0 || 0, h: o.h, t, bh: o.bh, bl: o.bl, mat: o.mat, rough: o.rough };
    const A = [-e, e], B = [e, -e];
    const mk = (x0, z0, x1, z1, inn, holes, gable) => this.wall({ ...base, x0, z0, x1, z1, in0: inn, in1: inn, holes, gable });
    mk(cx - X, cz + Z, cx + X, cz + Z, A, H.s, o.gableS);
    mk(cx + X, cz + Z, cx + X, cz - Z, B, H.e);
    mk(cx + X, cz - Z, cx - X, cz - Z, A, H.n, o.gableN);
    mk(cx - X, cz - Z, cx - X, cz + Z, B, H.w);
  }

  // A round wall. holes: [{ a, w, y, h }] with angles in radians.
  ring(o) {
    const { cx = 0, cz = 0, r: R, y0 = 0, h, t, n, mat = MAT.stone } = o;
    const nc = Math.max(1, Math.round(h / o.bh)), bh = h / nc, r = this.r;
    for (let c = 0; c < nc; c++) {
      const yb = y0 + c * bh, k = nc > 1 ? c / (nc - 1) : 0;
      const Rr = R + (o.lean || 0) * k;
      const tn = Math.tan(Math.PI / n);
      const Lm = 2 * Rr * tn - GAP, taper = (2 * t * tn) / Lm;
      for (let i = 0; i < n; i++) {
        const a = ((i + (c & 1 ? 0.5 : 0)) / n) * TAU + (o.a0 || 0);
        let skip = false;
        for (const g of o.holes || []) {
          let da = Math.abs(((a - g.a + Math.PI * 3) % TAU) - Math.PI);
          if (da < g.w / 2 && Math.min(yb + bh, g.y + g.h) - Math.max(yb, g.y) > bh * 0.4) skip = true;
        }
        if (skip || (o.skip && o.skip(i, c))) continue;
        const jut = (r() - 0.5) * 0.04;
        this.put(mat, SHAPE.block, cx + Math.cos(a) * (Rr + jut), yb + bh / 2, cz + Math.sin(a) * (Rr + jut),
          Lm, bh - GAP, t, { yaw: Math.PI / 2 - a, taper, phys: 1 - taper * 0.5, foot: c === 0 && y0 < 0.3 });
      }
    }
  }

  // Cone roof of overlapping slates on a king post.
  cone(o) {
    const { cx = 0, cz = 0, r: R, y0, h, n, rows, mat = MAT.slate } = o;
    const slope = Math.atan2(h, R), len = Math.hypot(h, R) / rows;
    for (let k = 0; k < rows; k++) {
      const f0 = k / rows, f1 = (k + 1) / rows, fm = (f0 + f1) / 2;
      const nn = k < rows - 1 ? n : Math.max(5, n >> 1);
      const rb = R * (1 - f0), rt = R * (1 - f1), rm = (rb + rt) / 2, tn = Math.tan(Math.PI / nn);
      const wm = 2 * rm * tn - 0.01;
      for (let i = 0; i < nn; i++) {
        const a = ((i + (k & 1 ? 0.5 : 0)) / nn) * TAU;
        this.put(mat, SHAPE.shingle, cx + Math.cos(a) * rm, y0 + h * fm + 0.03, cz + Math.sin(a) * rm,
          wm, 0.13, len * 1.04, { yaw: Math.PI / 2 - a, pitch: slope, taper: (2 * (rb - rt) * tn) / wm, phys: 0.8, cap: 0.7 });
      }
    }
    this.put(MAT.timber, SHAPE.beam, cx, y0 + h * 0.5, cz, 0.24, h, 0.24, {});
  }

  // Pitched roof. Ridge runs along x. w: length, d: span, eaves at y0.
  roof(o) {
    const { cx = 0, cz = 0, w, d, y0, pitch, over = 0.5, mat = MAT.roof, rafters = 1.6, endOver = 0.35 } = o;
    const rise = Math.tan(pitch) * (d / 2), ridge = y0 + rise, W = w + endOver * 2;
    const run = (d / 2 + over) / Math.cos(pitch);
    this.put(MAT.timber, SHAPE.beam, cx, ridge - 0.16, cz, W - 0.2, 0.22, 0.2, {});
    const nr = Math.max(2, Math.round(w / rafters) + 1);
    for (let i = 0; i < nr; i++) {
      const x = cx - w / 2 + 0.14 + ((w - 0.28) * i) / (nr - 1);
      for (const s of [1, -1]) {
        const m = run / 2 - 0.12;
        this.put(MAT.timber, SHAPE.beam, x, ridge - Math.sin(pitch) * m - 0.12, cz + s * Math.cos(pitch) * m, 0.16, 0.18, run - 0.24, { pitch: s * pitch, cap: 0 });
      }
      if (o.ties !== false && i % 1 === 0 && !(o.gableEnds && (i === 0 || i === nr - 1))) {
        this.put(MAT.timber, SHAPE.beam, x + 0.17, y0 + 0.1, cz, 0.16, 0.2, d - 0.3, {});
      }
    }
    const cols = Math.max(2, Math.round(W / (o.pw || 1.25))), pw = W / cols;
    const rows = Math.max(2, Math.round(run / (o.pl || 0.92))), pl = run / rows;
    for (const s of [1, -1]) {
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const m = (j + 0.5) * pl;
          const x = cx - W / 2 + (i + 0.5) * pw;
          this.put(mat, SHAPE.shingle, x, ridge - Math.sin(pitch) * m + 0.07 / Math.cos(pitch), cz + s * (Math.cos(pitch) * m + Math.sin(pitch) * 0.05),
            pw - 0.012, 0.11, pl * 1.0 - 0.01, { pitch: s * pitch, cap: 1 });
        }
      }
    }
    for (let i = 0; i < cols; i++) {
      this.put(mat, SHAPE.shingle, cx - W / 2 + (i + 0.5) * pw, ridge + 0.2, cz, pw - 0.012, 0.12, 0.42, { cap: 1 });
    }
    return { ridge, run };
  }

  // Pointed or round arch of wedge stones across an opening of width w, springing at y.
  arch(o) {
    const { cx = 0, cz = 0, y, w, t, n = 9, depth = 0.55, yaw = 0, mat = MAT.stone, rise = 0.5 } = o;
    const R = w / 2, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, a = (a0 + a1) / 2;
      const ry = R * rise * 2, rm = R + depth / 2;
      const u = -Math.cos(a) * rm, v = Math.sin(a) * (ry + depth / 2);
      const L = Math.hypot((Math.cos(a1) - Math.cos(a0)) * rm, (Math.sin(a1) - Math.sin(a0)) * (ry + depth / 2));
      const tilt = Math.atan2((Math.sin(a1) - Math.sin(a0)) * ry, -(Math.cos(a1) - Math.cos(a0)) * R);
      this.put(mat, SHAPE.block, cx + u * c, y + v, cz - u * s, L - GAP * 0.6, depth, t, { quat: quatMul(quatYPR(yaw), quatYPR(0, 0, tilt)), phys: 0.86 });
    }
  }

  merlons(x0, z0, x1, z1, y, t, step = 1.9) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(L / step)), yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      this.put(MAT.stone, SHAPE.block, x0 + (x1 - x0) * f, y + 0.42, z0 + (z1 - z0) * f, (L / n) * 0.54, 0.84, t, { yaw });
    }
  }

  floor(cx, cz, w, d, y, { beams = 1.8, board = 0.62 } = {}) {
    const nb = Math.max(2, Math.round(w / beams));
    for (let i = 0; i < nb; i++) this.put(MAT.timber, SHAPE.beam, cx - w / 2 + (w * (i + 0.5)) / nb, y - 0.13, cz, 0.24, 0.26, d, {});
    const np = Math.round(d / board), pd = d / np;
    for (let j = 0; j < np; j++) {
      for (let k = 0; k < 2; k++) {
        const split = 0.5 + ((j % 3) - 1) * 0.12, L = k ? w * (1 - split) : w * split;
        this.put(MAT.plank, SHAPE.plank, cx - w / 2 + (k ? w * split + L / 2 : L / 2), y + 0.04, cz - d / 2 + (j + 0.5) * pd, L - 0.02, 0.07, pd - 0.015, {});
      }
    }
  }
}

function cut(segs, a, b) {
  const out = [];
  for (const [s, e] of segs) {
    if (b <= s || a >= e) { out.push([s, e]); continue; }
    if (a > s) out.push([s, a]);
    if (b < e) out.push([b, e]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Buildings. Local frame: y = 0 is the levelled ground, +z is the front.
// ---------------------------------------------------------------------------------------------

export function cottage(k, x, y, z, yaw, { w = 8.4, d = 6.2, wall = 2.7, chimney = 1, name = 'cottage' } = {}) {
  const T = MAT.timber, S = SHAPE;
  k.begin(name, x, y, z, yaw, { hearth: name === 'cottage' ? 'The Cottage' : null, value: 1 });
  // Stone plinth.
  k.box({ w: w + 0.24, d: d + 0.24, t: 0.5, y0: -0.4, h: 0.86, bh: 0.43, bl: 0.95 });
  const base = 0.46, X = w / 2 - 0.12, Z = d / 2 - 0.12, P = 0.26;
  const top = base + 0.24 + wall;
  // Sills and plates.
  for (const s of [1, -1]) {
    k.put(T, S.beam, 0, base + 0.12, s * Z, w, 0.22, P, {});
    k.put(T, S.beam, 0, top + 0.13, s * Z, w + 0.3, 0.24, P, {});
    k.put(T, S.beam, s * X, base + 0.12, 0, P, 0.22, d - P * 2 - 0.02, {});
    k.put(T, S.beam, s * X, top + 0.13, 0, P, 0.24, d - P * 2 - 0.02, {});
  }
  const yb = base + 0.24, frame = (ax, len, fix, sgn, bays, special) => {
    // ax 0: wall runs along x at z = fix; ax 1: along z at x = fix.
    const n = bays.length, step = (len - P) / n;
    const at = (u) => (ax === 0 ? [u, fix] : [fix, u]);
    const sz = (a, b) => (ax === 0 ? [a, b] : [b, a]);
    const yawP = ax === 0 ? 0 : Math.PI / 2;
    for (let i = 0; i <= n; i++) {
      if (ax === 1 && (i === 0 || i === n)) continue; // corner posts belong to the long walls
      const [px, pz] = at(-len / 2 + P / 2 + i * step);
      k.put(T, S.beam, px, yb + wall / 2, pz, P, wall - 0.01, P, {});
    }
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + P / 2 + (i + 0.5) * step, bay = bays[i], iw = step - P - 0.012;
      const [px, pz] = at(u);
      if (bay === 'door') {
        k.put(MAT.door, S.door, px, yb + 1.06, pz, iw, 2.1, 0.14, { yaw: yawP + (sgn < 0 ? Math.PI : 0) });
        k.put(T, S.beam, px, yb + 2.2, pz, ...lay3(ax, iw, 0.16, P), {});
        k.put(MAT.plaster, S.panel, px, yb + 2.28 + (wall - 2.3) / 2, pz, iw, wall - 2.32, 0.18, { yaw: yawP });
        continue;
      }
      const mid = wall * 0.5;
      k.put(T, S.beam, px, yb + mid, pz, ...lay3(ax, iw, 0.18, P * 0.86), {});
      if (bay === 'window') {
        k.put(MAT.plaster, S.panel, px, yb + (mid - 0.09) / 2, pz, iw, mid - 0.11, 0.18, { yaw: yawP });
        k.put(MAT.glass, S.window, px, yb + mid + 0.09 + (wall - mid - 0.1) / 2, pz, iw, wall - mid - 0.12, 0.13, { yaw: yawP + (sgn < 0 ? Math.PI : 0) });
      } else {
        for (const [c, hh] of [[(mid - 0.09) / 2, mid - 0.11], [mid + 0.09 + (wall - mid - 0.1) / 2, wall - mid - 0.12]]) {
          k.put(MAT.plaster, S.panel, px, yb + c, pz, iw, hh, 0.18, { yaw: yawP });
        }
        if (bay === 'brace') {
          const ang = Math.atan2(mid - 0.1, iw), out = sgn * (P / 2 + 0.015);
          const dirn = i < n / 2 ? 1 : -1;
          k.put(T, S.beam, px + (ax ? out : 0), yb + (mid - 0.09) / 2, pz + (ax ? 0 : out), Math.hypot(iw, mid) * 0.9, 0.15, 0.07,
            { quat: quatMul(quatYPR(yawP), quatYPR(0, 0, ang * dirn * (ax ? -1 : 1))), phys: 0.9 });
        }
      }
    }
  };
  frame(0, w, Z, 1, w > 8 ? ['brace', 'window', 'door', 'window', 'brace'] : ['window', 'door', 'brace', 'window']);
  frame(0, w, -Z, -1, w > 8 ? ['brace', 'plain', 'window', 'plain', 'brace'] : ['brace', 'window', 'plain', 'brace']);
  frame(1, d, X, 1, ['brace', 'window', 'brace']);
  frame(1, d, -X, -1, ['brace', 'window', 'brace']);
  // Loft floor, roof, boarded gables.
  k.floor(0, 0, w - 0.6, d - 0.62, top + 0.02, { beams: 1.7, board: 0.7 });
  const pitch = 0.86, y0 = top + 0.27;
  const { ridge } = k.roof({ w, d, y0, pitch, over: 0.55, rafters: 1.65, ties: false });
  const rise = ridge - y0;
  for (const s of [1, -1]) {
    const n = 8, pw = (d - 0.35) / n;
    for (let i = 0; i < n; i++) {
      const zc = -d / 2 + 0.175 + (i + 0.5) * pw, hh = rise * (1 - (Math.abs(zc) + pw * 0.45) / (d / 2)) - 0.12;
      if (hh > 0.25) k.put(MAT.plank, S.plank, s * (w / 2 - 0.2 + 0.075), y0 + hh / 2 - 0.02, zc, hh, 0.07, pw - 0.012, { quat: quatMul(quatYPR(0, 0, Math.PI / 2), quatYPR(0)) });
    }
  }
  if (chimney) {
    const cx = -w / 2 - 0.62, H = ridge + 1.15;
    const n = Math.round((H + 0.4) / 0.36), bh = (H + 0.4) / n;
    for (let c = 0; c < n; c++) {
      const yy = -0.4 + (c + 0.5) * bh, wide = yy < 2.1 ? 1.62 : 1.02, dp = 0.96;
      if (c & 1) for (const s of [1, -1]) k.put(MAT.brick, S.block, cx, yy, (s * wide) / 4, dp, bh - 0.012, wide / 2 - 0.014, { foot: c < 2 });
      else for (const s of [1, -1]) k.put(MAT.brick, S.block, cx + (s * dp) / 4, yy, 0, dp / 2 - 0.014, bh - 0.012, wide, { foot: c < 2 });
    }
    k.put(MAT.stone, S.block, cx, H + 0.09, 0, 1.24, 0.17, 1.26, {});
    k.s.smoke = [cx, H + 0.3, 0];
  }
  if (name === 'cottage') k.put(MAT.iron, S.hearth, -w / 2 + 1.25, 0.95, 0, 1.0, 1.15, 1.0, { yaw: Math.PI / 2, tag: 1, foot: true });
  k.put(MAT.timber, S.drum, w / 2 - 1.1, 0.72, -d / 2 + 1.1, 0.62, 0.85, 0.62, { foot: true });
  k.put(MAT.plank, S.crate, w / 2 - 1.2, 0.62, d / 2 - 1.4, 0.72, 0.72, 0.72, { foot: true, yaw: 0.3 });
  return k.end();
}

const lay3 = (ax, len, h, t) => (ax === 0 ? [len, h, t] : [t, h, len]);

export function barn(k, x, y, z, yaw) {
  const S = SHAPE, T = MAT.timber, w = 9.5, d = 7, wall = 3.1;
  k.begin('barn', x, y, z, yaw, { value: 1 });
  k.box({ w: w + 0.2, d: d + 0.2, t: 0.55, y0: -0.4, h: 0.8, bh: 0.4, bl: 1.05, holes: { s: [{ u: w / 2, w: 2.9, y: 0, h: 0.6, lintel: false }] } });
  const base = 0.4, X = w / 2 - 0.15, Z = d / 2 - 0.15, P = 0.28, top = base + wall;
  const posts = (ax, len, fix, n, open = -1) => {
    for (let i = 0; i <= n; i++) {
      if (ax === 1 && (i === 0 || i === n)) continue;
      const u = -len / 2 + P / 2 + ((len - P) * i) / n;
      k.put(T, S.beam, ax ? fix : u, base + wall / 2, ax ? u : fix, P, wall - 0.01, P, {});
    }
    const sg = Math.sign(fix), bn = Math.round(wall / 0.52), bh = wall / bn;
    for (let i = 0; i < n; i++) {
      if (i === open) continue;
      const u = -len / 2 + P / 2 + ((len - P) * (i + 0.5)) / n, iw = (len - P) / n - 0.012;
      for (let b = 0; b < bn; b++) {
        k.put(MAT.plank, S.plank, ax ? fix + sg * (P / 2 + 0.05) : u, base + (b + 0.5) * bh, ax ? u : fix + sg * (P / 2 + 0.05), iw, bh - 0.014, 0.08, { yaw: ax ? Math.PI / 2 : 0 });
      }
    }
  };
  posts(0, w, Z, 3, 1);
  posts(0, w, -Z, 3);
  posts(1, d, X, 3);
  posts(1, d, -X, 3);
  for (const s of [1, -1]) {
    k.put(T, S.beam, 0, top + 0.12, s * Z, w + 0.2, 0.24, P, {});
    k.put(T, S.beam, s * X, top + 0.12, 0, P, 0.24, d - P * 2 - 0.02, {});
    k.put(MAT.door, S.door, s * 0.72, base + 1.32, Z + 0.24, 1.42, 2.62, 0.12, {});
  }
  const { ridge } = k.roof({ w, d, y0: top + 0.25, pitch: 0.78, over: 0.6, rafters: 1.9, pw: 1.35, pl: 1.0 });
  const rise = ridge - top - 0.25;
  for (const s of [1, -1]) {
    const n = 8, pw = (d - 0.3) / n;
    for (let i = 0; i < n; i++) {
      const zc = -d / 2 + 0.15 + (i + 0.5) * pw, hh = rise * (1 - (Math.abs(zc) + pw * 0.45) / (d / 2)) - 0.12;
      if (hh > 0.25) k.put(MAT.plank, S.plank, s * (w / 2 - 0.12), top + 0.25 + hh / 2, zc, hh, 0.07, pw - 0.012, { quat: quatYPR(0, 0, Math.PI / 2) });
    }
  }
  const r = k.r;
  for (let i = 0; i < 9; i++) {
    k.put(MAT.hay, S.drum, -w / 2 + 1.5 + (i % 3) * 1.12, 0.52 + Math.floor(i / 6) * 1.02, -d / 2 + 1.3 + (Math.floor(i / 3) % 2) * 1.25, 1.05, 1.0, 1.05, { foot: i < 6, yaw: r() });
  }
  return k.end();
}

export function mill(k, x, y, z, yaw) {
  const S = SHAPE, T = MAT.timber;
  k.begin('mill', x, y, z, yaw, { hearth: 'The Mill', value: 1.4 });
  const N = 8, R0 = 3.7;
  k.ring({ r: R0, y0: -0.5, h: 3.7, t: 0.85, n: 16, bh: 0.62, holes: [{ a: Math.PI / 2, w: 0.62, y: 0.0, h: 2.4 }, { a: -Math.PI / 2, w: 0.42, y: 1.2, h: 1.0 }] });
  k.put(MAT.door, S.door, 0, 1.12, R0, 1.5, 2.2, 0.16, { foot: true });
  k.put(MAT.stone, S.block, 0, 2.52, R0 + 0.02, 2.5, 0.5, 0.9, {});
  k.floor(0, 0, 5.0, 5.0, 3.36, { beams: 1.6, board: 0.8 });
  // Leaning octagon of posts and boards.
  const H = 7.4, yb = 3.22, r0 = 3.55, r1 = 2.15, rows = 8, bh = H / rows;
  const lean = Math.atan2(r0 - r1, H);
  k.ring({ r: 3.42, y0: 3.2, h: 0.26, t: 0.6, n: 8, bh: 0.26, mat: T, a0: TAU / 16 });
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU, rm = (r0 + r1) / 2 / Math.cos(Math.PI / N);
    k.put(T, S.beam, Math.cos(a) * rm, yb + 0.26 + H / 2, Math.sin(a) * rm, 0.26, H / Math.cos(lean), 0.26, { yaw: Math.PI / 2 - a, pitch: -lean });
    const b = ((i + 0.5) / N) * TAU;
    for (let j = 0; j < rows; j++) {
      const f = (j + 0.5) / rows, rr = r0 + (r1 - r0) * f, ww = 2 * rr * Math.tan(Math.PI / N) - 0.3;
      const isWin = (j === 4 && i % 2 === 0);
      k.put(isWin ? MAT.glass : MAT.plank, isWin ? S.window : S.plank, Math.cos(b) * (rr - 0.02), yb + 0.26 + (j + 0.5) * bh, Math.sin(b) * (rr - 0.02),
        isWin ? ww * 0.62 : ww, bh / Math.cos(lean) - 0.014, 0.1, { yaw: Math.PI / 2 - b, pitch: -lean });
      if (isWin) for (const s of [1, -1]) {
        k.put(MAT.plank, S.plank, Math.cos(b) * (rr - 0.02) - Math.sin(b) * s * ww * 0.41, yb + 0.26 + (j + 0.5) * bh, Math.sin(b) * (rr - 0.02) + Math.cos(b) * s * ww * 0.41,
          ww * 0.18, bh / Math.cos(lean) - 0.014, 0.1, { yaw: Math.PI / 2 - b, pitch: -lean });
      }
    }
  }
  const yt = yb + 0.26 + H;
  k.ring({ r: 2.02, y0: yt, h: 0.3, t: 0.5, n: 8, bh: 0.3, mat: T, a0: TAU / 16 });
  k.floor(0, 0, 3.0, 3.0, yt + 0.3, { beams: 1.0, board: 0.75 });
  k.cone({ r: 2.75, y0: yt + 0.32, h: 3.1, n: 12, rows: 4, mat: MAT.roof });
  // Axle and sails: one turning piece until something knocks it off.
  k.put(T, S.beam, 0, yt - 0.35, 2.25, 0.36, 0.36, 2.4, { tag: 2 });
  k.s.sails = { x: 0, y: yt - 0.35, z: 3.55, parts: [] };
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.35, L = 6.1;
    const b = k.put(T, S.sail, Math.cos(a) * (L / 2 + 0.2), yt - 0.35 + Math.sin(a) * (L / 2 + 0.2), 3.55, L, 1.55, 0.14, { quat: quatYPR(0, 0, a), tag: 3, hang: true });
    k.s.sails.parts.push(b.id);
  }
  k.put(MAT.iron, S.hearth, -1.7, 0.62, -1.2, 1.0, 1.15, 1.0, { yaw: 0.9, tag: 1, foot: true });
  for (let i = 0; i < 5; i++) k.put(MAT.hay, S.drum, 1.5 + (i % 2) * 0.86, 0.42 + (i > 3 ? 0.8 : 0), -1.4 + Math.floor(i / 2) * 0.9 * (i > 3 ? 0.4 : 1), 0.8, 0.78, 0.8, { foot: i < 4 });
  k.s.smoke = [0.9, yt + 3.2, -0.6];
  return k.end();
}

export function tower(k, x, y, z, yaw) {
  const S = SHAPE;
  k.begin('tower', x, y, z, yaw, { hearth: 'The Great Tower', value: 1.7 });
  const R = 4.3, H = 25, slit = (a, yy) => ({ a, w: 0.2, y: yy, h: 1.6 });
  const holes = [{ a: Math.PI / 2, w: 0.42, y: 0, h: 2.7 }];
  for (let i = 0; i < 9; i++) holes.push(slit((i * 2.4) % TAU, 4 + i * 2.1));
  k.ring({ r: R + 0.32, y0: -0.6, h: 1.8, t: 1.35, n: 18, bh: 0.9, holes: [holes[0]] });
  k.ring({ r: R, y0: 1.2, h: H - 1.2, t: 1.0, n: 18, bh: 0.92, holes });
  k.put(MAT.door, S.door, 0, 1.36, R - 0.1, 1.7, 2.7, 0.18, { foot: true });
  k.put(MAT.stone, S.block, 0, 3.0, R + 0.1, 2.6, 0.52, 1.1, {});
  for (const yy of [6.6, 12.2, 17.8, 23.4]) k.floor(0, 0, 5.1, 5.1, yy, { beams: 1.5, board: 0.95 });
  // Crown: corbels, ledge, merlons, roof.
  k.ring({ r: R + 0.34, y0: H, h: 0.9, t: 1.5, n: 18, bh: 0.9 });
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    k.put(MAT.stone, S.block, Math.cos(a) * (R + 0.72), H + 0.9 + 0.55, Math.sin(a) * (R + 0.72), 1.62, 1.1, 0.62, { yaw: Math.PI / 2 - a });
  }
  k.floor(0, 0, 6.2, 6.2, H + 0.95, { beams: 1.5, board: 0.95 });
  k.ring({ r: 2.5, y0: H + 1.02, h: 2.1, t: 0.6, n: 12, bh: 0.7, holes: [{ a: 0.4, w: 0.3, y: H + 1.02, h: 1.6 }] });
  k.cone({ r: 3.55, y0: H + 3.1, h: 6.2, n: 14, rows: 6 });
  k.put(MAT.iron, S.beam, 0, H + 10.2, 0, 0.09, 1.9, 0.09, {});
  k.put(MAT.cloth, S.flag, 0.85, H + 10.6, 0, 1.6, 0.85, 0.05, { hang: true });
  k.put(MAT.iron, S.hearth, 1.4, 0.62, -1.6, 1.1, 1.2, 1.1, { yaw: -0.5, tag: 1, foot: true });
  k.s.smoke = [1.2, H + 5.5, 1.2];
  return k.end();
}

export function abbey(k, x, y, z, yaw) {
  const S = SHAPE, w = 11, d = 22, h = 7.2, t = 0.95;
  k.begin('abbey', x, y, z, yaw, { hearth: 'The Abbey', value: 1.7 });
  // Long axis along z, front at +z. Nave windows are tall lancets of coloured glass.
  const lancets = [];
  for (let i = 0; i < 5; i++) lancets.push({ u: 2.9 + i * 4.05, w: 1.25, y: 1.7, h: 3.9 });
  const rise = 6.4, apex = h + rise;
  const gable = (len) => (yy) => { if (yy < h) return [-9, 99]; const f = ((yy - h) / rise) * (len / 2 + 0.5); return [f - 0.1, len - t - f + 0.1]; };
  k.box({
    w, d, t, y0: -0.6, h: h + 0.6, bh: 0.78, bl: 1.35,
    holes: { s: [{ u: (w - t) / 2, w: 2.5, y: -0.6, h: 3.9 }], n: [{ u: (w - t) / 2, w: 1.7, y: 2.4, h: 4.0 }], e: lancets, w: lancets },
  });
  for (const s of [1, -1]) {
    const zc = s * (d / 2 - t / 2);
    const holes = s > 0 ? [{ u: (w - t) / 2, w: 2.7, y: h + 0.2, h: 2.4, lintel: true }] : [{ u: (w - t) / 2, w: 1.0, y: h + 1.4, h: 1.5 }];
    k.wall({ x0: -s * (w / 2 - t / 2), z0: zc, x1: s * (w / 2 - t / 2), z1: zc, y0: h, h: rise - 0.1, t, bh: 0.78, bl: 1.3, gable: gable(w), holes });
  }
  // Glass.
  for (const s of [1, -1]) for (let i = 0; i < 5; i++) {
    const zc = s > 0 ? d / 2 - t / 2 - (2.9 + i * 4.05) : -d / 2 + t / 2 + 2.9 + i * 4.05;
    for (let j = 0; j < 3; j++) k.put(MAT.glass, S.window, s * (w / 2 - t / 2), 1.7 + 0.65 + j * 1.3, zc, 1.22, 1.28, 0.12, { yaw: s * Math.PI / 2, tag: 10 + ((i + j) % 4) });
  }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) k.put(MAT.glass, S.window, (i - 0.5) * 0.85, 2.4 + 0.5 + j * 1.0, -d / 2 + t / 2, 0.83, 0.98, 0.12, { yaw: Math.PI, tag: [12, 10, 11, 12][j] });
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) k.put(MAT.glass, S.window, (i - 1) * 0.893, h + 0.2 + 0.4 + j * 0.8, d / 2 - t / 2, 0.88, 0.785, 0.12, { tag: [10, 12, 11][(i === 1) + (j === 1)] });
  for (const s of [1, -1]) k.put(MAT.door, S.door, s * 0.62, 1.32, d / 2 - t / 2, 1.22, 3.8, 0.18, { foot: true });
  // Buttresses.
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) {
    const zc = -d / 2 + t / 2 + 4.95 + i * 4.05;
    for (let c = 0; c < 6; c++) {
      const dep = c < 3 ? 1.35 : 0.8;
      k.put(MAT.stone, S.block, s * (w / 2 + dep / 2 + 0.01), -0.6 + (c + 0.5) * 0.98, zc, dep, 0.965, 1.05, { foot: c === 0 });
    }
  }
  // Nave pillars and arches.
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) {
    const zc = -d / 2 + 4.9 + i * 4.05;
    for (let c = 0; c < 4; c++) k.put(MAT.stone, S.drum, s * 2.9, -0.2 + 0.55 + c * 1.1, zc, 0.92, 1.085, 0.92, { foot: c === 0 });
    k.put(MAT.stone, S.block, s * 2.9, 4.42, zc, 1.25, 0.4, 1.25, {});
    if (i < 3) k.arch({ cx: s * 2.9, cz: zc + 2.02, y: 4.62, w: 2.9, t: 0.8, n: 7, depth: 0.5, yaw: Math.PI / 2, rise: 0.62 });
  }
  // Roof: ridge along z, so build it in a turned frame.
  const f = k.fq;
  k.fq = quatMul(f, quatYPR(Math.PI / 2));
  k.roof({ w: d - t * 2 - 0.05, d: w - 0.2, y0: h - 0.02, pitch: Math.atan2(rise - 0.35, w / 2 - 0.1), over: 0.55, endOver: 0, rafters: 2.0, pw: 1.3, pl: 1.02, mat: MAT.slate });
  k.fq = f;
  // Bell cote on the front gable.
  const by = apex - 0.35;
  for (const s of [1, -1]) for (let c = 0; c < 3; c++) k.put(MAT.stone, S.block, s * 0.98, by + 0.35 + c * 0.72, d / 2 - t / 2, 0.62, 0.7, 0.9, {});
  k.put(MAT.stone, S.block, 0, by - 0.16, d / 2 - t / 2, 2.7, 0.32, 1.05, {});
  k.put(MAT.timber, S.beam, 0, by + 2.27, d / 2 - t / 2, 2.6, 0.24, 0.3, {});
  k.put(MAT.bell, S.bell, 0, by + 1.55, d / 2 - t / 2, 1.0, 1.15, 1.0, { tag: 4, hang: true });
  for (const s of [1, -1]) k.put(MAT.slate, S.shingle, 0, by + 2.72, d / 2 - t / 2 + s * 0.42, 2.9, 0.12, 1.15, { pitch: s * 0.75, cap: 1 });
  // Pews and altar.
  for (let i = 0; i < 6; i++) for (const s of [1, -1]) k.put(MAT.plank, S.crate, s * 1.15, 0.3, 6.2 - i * 2.0, 1.9, 0.62, 0.55, { foot: true });
  k.put(MAT.stone, S.block, 0, 0.45, -d / 2 + 3.6, 2.4, 1.1, 1.0, { foot: true });
  k.put(MAT.iron, S.hearth, 0, 0.62, -d / 2 + 6.0, 1.15, 1.25, 1.15, { tag: 1, foot: true });
  k.s.smoke = [0, apex - 0.6, -d / 2 + 6.0];
  return k.end();
}

export function keep(k, x, y, z, yaw) {
  const S = SHAPE;
  k.begin('keep', x, y, z, yaw, { hearth: 'The Keep', value: 2.6 });
  const g = [{ u: 5.9, w: 1.9, y: 0, h: 2.8 }], win = (us, y0) => us.map((u) => ({ u, w: 0.8, y: y0, h: 1.7 }));
  const W = 13, t = 1.15, H = 17;
  const cz = -6.5;
  k.box({
    cz, w: W, d: W, t, y0: -0.8, h: H + 0.8, bh: 0.89, bl: 1.5,
    holes: {
      s: [{ u: (W - t) / 2, w: 2.0, y: -0.8, h: 3.9 }, ...win([3.0, 8.9], 6.2), ...win([3.0, 5.92, 8.9], 11.4)],
      e: [...win([3.4, 8.4], 6.2), ...win([3.4, 8.4], 11.4)], w: [...win([3.4, 8.4], 6.2), ...win([3.4, 8.4], 11.4)], n: win([5.92], 11.4),
    },
  });
  k.put(MAT.door, S.door, 0, 1.2, cz + W / 2 - t / 2, 1.95, 3.8, 0.2, { foot: true });
  const glass = (gx, gy, gz, ya) => k.put(MAT.glass, S.window, gx, gy, gz, 0.78, 1.66, 0.12, { yaw: ya });
  const e = W / 2 - t / 2;
  for (const u of [3.0, 8.9]) glass(-e + u, 7.05, cz + e, 0);
  for (const u of [3.0, 5.92, 8.9]) glass(-e + u, 12.25, cz + e, 0);
  for (const yy of [7.05, 12.25]) for (const u of [3.4, 8.4]) { glass(e, yy, cz + e - u, Math.PI / 2); glass(-e, yy, cz - e + u, -Math.PI / 2); }
  for (const yy of [4.8, 10.1, 15.4]) k.floor(0, cz, W - t * 2 - 0.05, W - t * 2 - 0.05, yy, { beams: 1.8, board: 0.98 });
  // Parapet.
  const m = W / 2 + 0.12;
  for (const [x0, z0, x1, z1] of [[-m, m, m, m], [m, m, m, -m], [m, -m, -m, -m], [-m, -m, -m, m]]) {
    const L = 2 * m, n = 9;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, long = Math.abs(x1 - x0) > 1;
      k.put(MAT.stone, S.block, x0 + (x1 - x0) * f * (long ? 1 : 1), H + 0.24, cz + z0 + (z1 - z0) * f, L / n - GAP, 0.46, 1.0, { yaw: long ? 0 : Math.PI / 2, phys: 0.98 });
    }
    k.merlons(x0 * 0.99, cz + z0 * 0.99, x1 * 0.99, cz + z1 * 0.99, H + 0.48, 0.62, 2.1);
  }
  // A stair turret on the roof with the flag.
  k.ring({ cx: -3.4, cz: cz - 3.4, r: 1.75, y0: H - 1.55, h: 5.2, t: 0.6, n: 10, bh: 0.74 });
  k.cone({ cx: -3.4, cz: cz - 3.4, r: 2.6, y0: H + 3.66, h: 4.4, n: 12, rows: 4 });
  k.put(MAT.iron, S.beam, -3.4, H + 8.9, cz - 3.4, 0.09, 2.2, 0.09, {});
  k.put(MAT.cloth, S.flag, -2.45, H + 9.4, cz - 3.4, 1.8, 1.0, 0.05, { hang: true });
  // Curtain wall, gate and two gate towers.
  const cw = 17, front = 11.5, back = -15.5, ct = 0.95, ch = 5.2;
  k.wall({ x0: -cw + 2.6, z0: front, x1: -4.1, z1: front, y0: -0.8, h: ch + 0.8, t: ct, bh: 0.86, bl: 1.45 });
  k.wall({ x0: 4.1, z0: front, x1: cw - 2.6, z1: front, y0: -0.8, h: ch + 0.8, t: ct, bh: 0.86, bl: 1.45 });
  for (const s of [1, -1]) {
    k.wall({ x0: s * cw, z0: front - 2.6, x1: s * cw, z1: back, y0: -0.8, h: ch + 0.8, t: ct, bh: 0.86, bl: 1.5, in1: [-ct / 2, ct / 2] });
    k.merlons(s * cw, front - 2.8, s * cw, back, ch, 0.6, 2.2);
    k.merlons(s * 4.3, front, s * (cw - 2.7), front, ch, 0.6, 2.2);
    // Corner towers.
    k.ring({ cx: s * cw, cz: front, r: 2.35, y0: -0.8, h: 8.2, t: 0.85, n: 13, bh: 0.86, holes: [{ a: Math.PI / 2, w: 0.3, y: 4.2, h: 1.5 }] });
    k.floor(s * cw, front, 2.7, 2.7, 6.4, { beams: 1.3, board: 0.9 });
    k.cone({ cx: s * cw, cz: front, r: 3.25, y0: 7.42, h: 4.6, n: 13, rows: 4 });
    // Gate towers.
    k.ring({ cx: s * 3.05, cz: front, r: 1.5, y0: -0.8, h: 8.8, t: 0.72, n: 9, bh: 0.88 });
    k.ring({ cx: s * 3.05, cz: front, r: 1.72, y0: 8.0, h: 0.5, t: 0.95, n: 9, bh: 0.5 });
    for (let i = 0; i < 5; i++) {
      const a = ((i + 0.5) / 5) * TAU;
      k.put(MAT.stone, S.block, s * 3.05 + Math.cos(a) * 1.78, 8.9, front + Math.sin(a) * 1.78, 1.15, 0.8, 0.5, { yaw: Math.PI / 2 - a });
    }
  }
  k.wall({ x0: cw, z0: back, x1: -cw, z1: back, y0: -0.8, h: ch + 0.8, t: ct, bh: 0.86, bl: 1.5, in0: [ct / 2, -ct / 2], in1: [ct / 2, -ct / 2] });
  k.merlons(cw - 0.4, back, -cw + 0.4, back, ch, 0.6, 2.2);
  // Over the gate.
  k.put(MAT.timber, S.beam, 0, 4.2, front, 3.0, 0.5, 0.8, {});
  k.wall({ x0: -1.46, z0: front, x1: 1.46, z1: front, y0: 4.46, h: 1.72, t: 0.85, bh: 0.86, bl: 1.2 });
  for (const s of [1, -1]) k.put(MAT.door, S.door, s * 0.74, 1.6, front, 1.42, 4.6, 0.24, { foot: true });
  // Stores in the yard.
  for (let i = 0; i < 7; i++) k.put(MAT.timber, S.drum, 9.5 + (i % 3) * 0.95, 0.46 + (i > 5 ? 0.92 : 0), 6.6 - Math.floor(i / 3) * 0.95, 0.78, 0.92, 0.78, { foot: i < 6 });
  for (let i = 0; i < 6; i++) k.put(MAT.plank, S.crate, -10 + (i % 3) * 1.05, 0.48 + Math.floor(i / 3) * 0.94, 5.8, 0.92, 0.92, 0.92, { foot: i < 3, yaw: (i % 2) * 0.12 });
  k.put(MAT.iron, S.hearth, 0, 0.7, cz - 1, 1.4, 1.5, 1.4, { tag: 1, foot: true });
  k.s.smoke = [3.0, H + 0.6, cz - 1.5];
  return k.end();
}

export function bridge(k, x, y, z, yaw, span = 11, w = 3.4) {
  const S = SHAPE;
  k.begin('bridge', x, y, z, yaw, { value: 0.6 });
  // Three rows of voussoirs, deck slabs and parapets.
  const n = 13, R = span / 2, depth = 0.62, rise = 2.5;
  for (let row = 0; row < 3; row++) {
    const zc = (row - 1) * (w / 3);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, a = (a0 + a1) / 2;
      const px = -Math.cos(a) * (R + depth / 2), py = Math.sin(a) * (rise + depth / 2) - 2.0;
      const L = Math.hypot((Math.cos(a1) - Math.cos(a0)) * (R + depth / 2), (Math.sin(a1) - Math.sin(a0)) * (rise + depth / 2));
      const tilt = Math.atan2((Math.sin(a1) - Math.sin(a0)) * rise, -(Math.cos(a1) - Math.cos(a0)) * R);
      k.put(MAT.stone, S.block, px, py, zc, L - 0.012, depth, w / 3 - GAP, { roll: tilt, phys: 0.88, foot: i < 2 || i > n - 3 });
    }
  }
  const m = 9, L = span + 5.6;
  for (let i = 0; i < m; i++) {
    const f = (i + 0.5) / m, px = (f - 0.5) * L, u = px / (L / 2), yy = 1.32 - u * u * 1.15;
    const tilt = -Math.atan2(2 * u * 1.15, L / 2);
    const sl = L / m / Math.cos(tilt);
    for (const s of [1, -1]) {
      k.put(MAT.stone, S.block, px, yy, (s * w) / 4, sl - 0.015, 0.3, w / 2 - 0.015, { roll: tilt, phys: 0.97, foot: i < 2 || i > m - 3 });
      k.put(MAT.stone, S.block, px, yy + 0.52, s * (w / 2 - 0.2), sl - 0.015, 0.72, 0.36, { roll: tilt, phys: 0.96, foot: i < 2 || i > m - 3 });
    }
  }
  return k.end();
}

// look: 0 top hat, 1 bucket, 2 woolly cap.
export function snowman(k, x, y, z, yaw, s = 1, look = 0) {
  k.begin('snowman', x, y, z, yaw, { value: 0.35 });
  const S = SHAPE, r1 = 0.62 * s, r2 = 0.46 * s, r3 = 0.32 * s;
  k.put(MAT.snow, S.ball, 0, r1 * 0.82, 0, r1 * 2, r1 * 2, r1 * 2, { foot: true, cap: 0 });
  k.put(MAT.snow, S.ball, 0, r1 * 1.62 + r2 * 0.72, 0, r2 * 2, r2 * 2, r2 * 2, { cap: 0 });
  const hy = r1 * 1.62 + r2 * 1.5 + r3 * 0.72;
  k.put(MAT.snow, S.ball, 0, hy, 0, r3 * 2, r3 * 2, r3 * 2, { cap: 0, tag: 5 });
  if (look === 1) k.put(MAT.iron, S.drum, 0, hy + r3 * 1.15, 0, r3 * 1.5, r3 * 1.45, r3 * 1.5, { cap: 0, hang: true, pitch: -0.16, roll: 0.1 });
  else if (look === 2) { k.put(MAT.cloth, S.ball, 0, hy + r3 * 0.68, -r3 * 0.08, r3 * 2.02, r3 * 1.3, r3 * 2.02, { cap: 0, hang: true, tag: 1 }); k.put(MAT.snow, S.ball, 0, hy + r3 * 1.42, -r3 * 0.1, r3 * 0.62, r3 * 0.62, r3 * 0.62, { cap: 0, hang: true }); } else k.put(MAT.cloth, S.hat, 0, hy + r3 * 1.2, 0, r3 * 1.9, r3 * 1.5, r3 * 1.9, { cap: 0, hang: true });
  if (look > 0) k.put(MAT.cloth, S.drum, 0, hy - r3 * 0.86, 0, r3 * 1.95, r3 * 0.46, r3 * 1.95, { cap: 0, hang: true, tag: 1, roll: 0.09 });
  k.put(MAT.hay, S.carrot, 0, hy + r3 * 0.05, r3 * 1.42, r3 * 0.34, r3 * 0.34, r3 * 1.15, { cap: 0, hang: true });
  for (const q of [1, -1]) { const up = [0.5, 0.95, 0.12][(look + (q > 0 ? 0 : look)) % 3]; k.put(MAT.timber, S.beam, q * r2 * (0.78 + 0.78 * Math.cos(up)), r1 * 1.62 + r2 * (0.72 + 0.72 * Math.sin(up)), 0, r2 * 1.5, 0.05 * s, 0.05 * s, { roll: q * up, cap: 0, hang: true }); }
  return k.end();
}

export function fence(k, x0, z0, x1, z1, floor) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 2.1));
  const yaw = Math.atan2(-(z1 - z0), x1 - x0);
  k.begin('fence', 0, 0, 0, 0, { value: 0.2 });
  const P = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, px = x0 + (x1 - x0) * f, pz = z0 + (z1 - z0) * f, py = floor(px, pz);
    P.push([px, py, pz]);
    k.put(MAT.timber, SHAPE.beam, px, py + 0.5, pz, 0.15, 1.3, 0.15, { yaw: yaw + k.r.range(-0.1, 0.1), foot: true });
  }
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[i + 1], run = Math.hypot(b[0] - a[0], b[2] - a[2]), tilt = Math.atan2(b[1] - a[1], run);
    for (const hh of [0.48, 0.92]) {
      const nx = -Math.sin(yaw) * 0.12, nz = -Math.cos(yaw) * 0.12;
      k.put(MAT.plank, SHAPE.plank, (a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + hh, (a[2] + b[2]) / 2 + nz, (run / Math.cos(tilt)) * 0.985, 0.13, 0.07, { quat: quatMul(quatYPR(yaw), quatYPR(0, 0, tilt)) });
    }
  }
  return k.end();
}

export function well(k, x, y, z, yaw) {
  const S = SHAPE;
  k.begin('well', x, y, z, yaw, { value: 0.4 });
  k.ring({ r: 0.95, y0: -0.4, h: 1.25, t: 0.36, n: 9, bh: 0.42 });
  for (const s of [1, -1]) k.put(MAT.timber, S.beam, s * 1.02, 1.4, 0, 0.17, 2.0, 0.17, { foot: true });
  k.put(MAT.timber, S.drum, 0, 1.75, 0, 0.26, 1.7, 0.26, { roll: Math.PI / 2 });
  k.put(MAT.timber, S.beam, 0, 2.48, 0, 2.6, 0.15, 0.17, {});
  for (const s of [1, -1]) k.put(MAT.roof, S.shingle, 0, 2.5, s * 0.52, 2.75, 0.1, 1.35, { pitch: s * 0.72, cap: 1 });
  return k.end();
}

export function woodpile(k, x, y, z, yaw) {
  k.begin('woodpile', x, y, z, yaw, { value: 0.2 });
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6 - j; i++) {
    k.put(MAT.timber, SHAPE.drum, (i - (5 - j) / 2) * 0.36, 0.14 + j * 0.31, 0, 0.33, 1.7, 0.33, { pitch: Math.PI / 2, foot: j === 0 });
  }
  return k.end();
}

export function cart(k, x, y, z, yaw) {
  const S = SHAPE;
  k.begin('cart', x, y, z, yaw, { value: 0.3 });
  for (const s of [1, -1]) k.put(MAT.timber, S.wheel, s * 0.82, 0.55, 0.1, 1.15, 0.14, 1.15, { roll: Math.PI / 2, foot: true });
  k.put(MAT.timber, S.beam, 0, 0.56, 0.1, 1.45, 0.13, 0.13, {});
  k.put(MAT.plank, S.plank, 0, 0.7, 0, 1.4, 0.12, 2.5, {});
  for (const s of [1, -1]) k.put(MAT.plank, S.plank, s * 0.68, 1.0, 0, 0.07, 0.46, 2.5, {});
  for (const s of [1, -1]) k.put(MAT.plank, S.plank, 0, 1.0, s * 1.22, 1.26, 0.46, 0.07, {});
  for (let i = 0; i < 2; i++) k.put(MAT.hay, S.drum, 0, 1.12, -0.55 + i * 1.1, 0.95, 0.72, 0.95, { yaw: i });
  return k.end();
}
