// How the Worldfold Snowball comes to be: it does not gather, it un-happens. Snow leaves the mage's own old footprints, his hat and sleeves and
// the ground around him and flies back up, like a film run the wrong way; it lies in the air as one white sheet, and the sheet folds itself, six times.
import { clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { C } from '../render/particles.js';
import { heightAt } from '../world/height.js';
import { facing } from './windows.js';

export const SHEET = 0.50, SHUT = 0.955, DOWN = 0.265;  // by when (0…1) the sheet is whole, by when all is folded; how far into the folding the first leaf lies down, the others .14 apart (fold_form.mp3 knows them all)
const R = Math.random, ORDER = [0, 1, 2, 3, 4, 5], FLAT = 0.47, LEAF = [0, 2, 4, 1, 3, 5], WIDE = 1.70; // LEAF: which one is folded when · WIDE: how far the corners of the sheet reach, in radii of the ball
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const turn = (q, x, y, z) => { const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx]; };

// F: the forge that makes it
export function begin(F, T) {
  const { g } = F, { pl, snow } = g, H = g.world.H, U = g.windows.unfall, now = 0; F.uf = 0; F.T = T; F.leaf = 0; F.jobs = []; F.fq = null; F.low = F.small = undefined; F.nod = [0, 0, 0, 0]; U.fall(g);
  { const h = g.sight?.cast(pl.x, pl.y + 2, pl.z, 0, 1, 0, 4.2, 0.1, true).t ?? 9; F.max = clamp((h - 0.6) / 1.98, 0.42, F.max); for (const b of F.beats) b.r = F.max; } // under a roof it stays as small as it has to
  const { max } = F;
  g.sound.play('fold_form', { v: 1, clear: true });
  // His own way here: the last prints he left, the oldest first to go.
  const prints = [...snow.boots, ...snow.fresh].filter((b) => b[4] === 0 && b[2] < 0.3 && Math.hypot(b[0] - pl.x, b[1] - pl.z) < 24).slice(-30), hands = g.mage?.tipAt?.() || [pl.x, pl.y + 1.4, pl.z];
  prints.forEach((b, i) => { const t = 0.05 + (i / Math.max(prints.length, 1)) * T * 0.26; for (const [d, k] of [[0.10, 0.66], [0.24, 0.36], [0.40, 0]]) F.jobs.push({ t: t + d, f: () => snow.fill(b[0], b[1], 0.42, k) }); });
  const n = Math.round(1080 * clamp01(0.45 + g.parts.quality * 0.55));
  for (let i = 0; i < n; i++) {
    const a = ORDER[i % 6], s = Math.sqrt(R()) * Math.PI, x = (R() * 2 - 1) * s * 0.57, an = (a * Math.PI) / 3 + Math.PI / 6, to = [(Math.cos(an) * s - Math.sin(an) * x) * FLAT * max, -max + (R() - 0.5) * 0.05, (Math.sin(an) * s + Math.cos(an) * x) * FLAT * max];
    const due = T * SHEET * (0.30 + 0.70 * clamp01((s + Math.abs(x) * 1.1) / (Math.PI * 1.35))) * (0.94 + R() * 0.1), w = R(); let from, fly = 0.65 + R() * 0.5, size = 0.018 + R() * R() * 0.044;
    if (w < 0.42 && prints.length) { const b = prints[(R() * prints.length) | 0], q = R() * TAU, r = R() * 0.2; from = [b[0] + Math.cos(q) * r, heightAt(H, b[0], b[1]) + 0.04, b[1] + Math.sin(q) * r]; }
    else if (w < 0.56) { const q = R() * TAU, h = R(); from = [pl.x + Math.cos(q) * (0.34 - h * 0.1), pl.y + 0.8 + h * 1.15, pl.z + Math.sin(q) * (0.34 - h * 0.1)]; fly *= 0.8; size *= 0.6; }
    else if (w < 0.60) from = [hands[0] + (R() - 0.5) * 0.2, hands[1] + (R() - 0.5) * 0.2, hands[2] + (R() - 0.5) * 0.2];
    else { const q = R() * TAU, r = 1.1 + R() * R() * 7; from = [pl.x + Math.cos(q) * r, 0, pl.z + Math.sin(q) * r]; from[1] = heightAt(H, from[0], from[2]) + 0.05; }
    fly = Math.min(fly, due - 0.02); if (fly < 0.12) fly = 0.12; U.add(from, to, now + Math.max(0, due - fly), fly, size, w > 0.9 ? 1 : 0); if (w > 0.9) { const k = (U.k + 1399) % 1400; U.d[k * 12 + 8] *= 1.9; }
  }
}

// One frame of it. u: how far, 0…1; e: how fast time goes for it
export function draw(F, dt, u) {
  const { g, core } = F, { x, y, z } = F, X = g.balls.extra, c = g.engine.cam.position, R0 = F.out ? lerp(F.max, F.out.r, clamp01(F.out.t / 0.1)) : F.max;
  F.springV += (-F.spring * 240 - F.springV * 17) * dt; F.spring += F.springV * dt; F.uf += dt; F.raw = damp(F.raw, 0, 3, dt); const N = F.nod; for (const i of [0, 1]) { N[i + 2] += (-N[i] * 210 - N[i + 2] * 14) * dt; N[i] += N[i + 2] * dt; }
  for (let i = F.jobs.length - 1; i >= 0; i--) if (F.uf >= F.jobs[i].t) F.jobs.splice(i, 1)[0].f();
  // It looks at the eye, a little upwards, as if it leaned back into the hand; and it follows the eye calmly.
  const d = [c.x - x, c.y - y, c.z - z], l = Math.hypot(...d) || 1, w = [d[0] / l, d[1] / l + 0.16, d[2] / l], q = facing(w, 0.26 + (1 - smooth(0.2, SHUT, u)) * -0.9 + Math.sin(g.time * 0.35) * 0.05);
  if (!F.fq) F.fq = q; else { const k = 1 - Math.exp(-dt * 9), s = F.fq.reduce((a, v, i) => a + v * q[i], 0) < 0 ? -1 : 1; F.fq = F.fq.map((v, i) => v + (q[i] * s - v) * k); const n = Math.hypot(...F.fq); F.fq = F.fq.map((v) => v / n); }
  const fold = clamp(((u >= 1 ? Math.max(1, F.uf / F.T) : u) - SHEET * 0.96) / (SHUT - SHEET * 0.96), 0, 1.2), n = clamp(Math.floor((fold - DOWN) / 0.14 + 1), 0, 6);
  // Each leaf that comes to lie gives the whole a small push its way.
  if (n > F.leaf) { F.leaf = n; F.springV -= 0.5 + n * 0.16; { const a = (LEAF[n - 1] * Math.PI) / 3 + Math.PI / 6, p = 0.62 + n * 0.05; N[2] -= Math.sin(a) * p; N[3] += Math.cos(a) * p; } if (n === 6) { F.raw = 1; F.lit0 = F.uf; F.springV -= 0.9; g.camera.add(0.05); g.camera.punch(-0.9); } }
  const lit = F.leaf >= 6 ? smooth(0, 0.22, F.uf - (F.lit0 ?? 0)) : 0;
  // As a sheet it is wide, and the eye may be close to it, look up or look down: then it hangs lower, behind the hat, and a little smaller, so that all of
  // the folding is seen; with the last folds it comes up to its place.
  const go = F.out && g.spells.carry.on?.go, E = g.engine.cam.matrixWorld.elements, s_ = (i) => (x - c.x) * E[i] + (y - c.y) * E[i + 1] + (z - c.z) * E[i + 2], far = Math.max(0.5, -s_(8)), top = Math.tan((g.engine.cam.fov * Math.PI) / 360) * far * 0.95, high = s_(4), shut = smooth(0.52, 0.99, fold), S0 = lerp(WIDE, 1.03, shut) * R0, held = go ? 1 - smooth(0, 1, go.t / go.T) : 1; // and with the swing it goes up to where it is thrown from
  let k = lerp(clamp((top - high) / S0, 0.80, 1), 1, shut), low = Math.max(0, high + S0 * k - top); const most = lerp(1.25, 0.95, shut); if (low > most) { k = lerp(clamp(k - (low - most) / S0, 0.58, 1), 1, shut); low = clamp(high + S0 * k - top, 0, lerp(1.9, 0.95, shut)); }
  F.small = F.small === undefined ? k : damp(F.small, k, 7, dt); F.low = F.low === undefined ? low : damp(F.low, low, 7, dt); const sm = F.small, dn = F.low * held, fl = Math.hypot(E[8], E[10]) || 1, Y0 = y - E[5] * dn, over = Math.max(0, Y0 - g.pl.y - 2.25), rr = R0 * sm * lerp(0.42, 1, shut) + 0.12, ahead = Math.min(1, dn * 4) * Math.sqrt(Math.max(0, rr * rr - over * over)) * held, X0 = x - E[4] * dn - (E[8] / fl) * ahead, Z0 = z - E[6] * dn - (E[10] / fl) * ahead; // never through his hat
  // It is never quite still in the hand: it sways a little, and what lies inside is seen to be deep.
  const sway = 0.13 * smooth(1, 1.2, fold), h = [N[0] / 2 + Math.sin(g.time * 0.93) * sway, 0, N[1] / 2 + Math.cos(g.time * 0.71) * sway * 0.8, 1], hl = Math.hypot(...h), q1 = mul(F.fq, h.map((v) => v / hl));
  Object.assign(core, { x: X0, y: Y0, z: Z0, q: q1, r: R0 * sm * (1 + F.spring * 0.5), kind: F.kind, hot: 0, raw: 0, fold, grown: clamp01(u / SHEET), lit, wide: 1 + F.raw * 0.75, open: 0 });
  g.windows.unfall.update(F.uf, X0, Y0, Z0, F.fq, sm);
  const i = X.indexOf(core); if (core.r > 0.01) { if (i < 0) X.push(core); } else if (i >= 0) X.splice(i, 1);
}

// Broken off half way: what is still in the air loses its hold and drops, and the sheet tears from its edges inwards and comes down as the snow it was.
export function broken(F) {
  const { g, core } = F, W = g.windows; g.sound.cut?.('fold_form'); W.unfall.fall(g);
  if (core.r > 0.01 && core.grown > 0.02) W.torn.push({ x: core.x, y: core.y, z: core.z, q: [...core.q], r: core.r, seed: core.seed, fold: Math.min(core.fold, 1.2), grown: core.grown, lit: core.lit, g0: core.grown, t: 0, v: 0 });
}
// A place on it: leaf i, how far along it (0…PI), how far across (-1…1).
export function spot(o, i, s, u) {
  const ord = LEAF.indexOf(i), f = smooth(0, 1, clamp01((o.fold - ord * 0.14 - 0.03) / 0.235)), a = (i * Math.PI) / 3 + Math.PI / 6, x = u * s * 0.577, b = a + (u * Math.PI) / 6, n = Math.sin(s);
  const p = [(Math.cos(a) * s - Math.sin(a) * x) * FLAT, -1, (Math.sin(a) * s + Math.cos(a) * x) * FLAT], q = [Math.cos(b) * n, -Math.cos(s), Math.sin(b) * n], w = turn(o.q, ...p.map((v, k) => lerp(v, q[k], f) * o.r)); return [o.x + w[0], o.y + w[1], o.z + w[2]];
}
export function tear(g, o, dt) {
  o.t += dt; o.v += 7.5 * dt; o.y -= o.v * dt; o.lit = Math.max(0, o.lit - dt * 6); const was = o.grown; o.grown = o.g0 * (1 - smooth(0, 1, o.t / 0.46)); const n = (was - o.grown) * 210 * (0.4 + g.parts.quality * 0.6); o.n = (o.n || 0) + n;
  for (; o.n > 1; o.n--) { const p = spot(o, (R() * 6) | 0, clamp(lerp(o.grown, was, R()) * 1.35 * Math.PI, 0.05, Math.PI), R() * 1.6 - 0.8), k = R(); g.parts.bit(g.parts.lump, C.snow, p[0], p[1], p[2], (R() - 0.5) * 1.1, -o.v + (R() - 0.3) * 0.6, (R() - 0.5) * 1.1, 0.012 + k * k * 0.05, 1.8); }
  return o.grown <= 0.004;
}
