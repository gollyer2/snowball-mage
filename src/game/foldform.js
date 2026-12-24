// How the Worldfold Snowball comes to be: it does not gather, it un-happens. Snow leaves the mage's own old footprints, his hat and sleeves and
// the ground around him and flies back up, like a film run the wrong way; it lies in the air as one white sheet, and the sheet folds itself, six times.
import { clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { facing } from './windows.js';

export const SHEET = 0.50, SHUT = 0.955;  // by when (0…1) the sheet is whole, by when the last leaf has closed (fold_form.mp3 knows both)
const R = Math.random, ORDER = [0, 1, 2, 3, 4, 5], FLAT = 0.47;

// F: the forge that makes it
export function begin(F, T) {
  const { g, max } = F, { pl, snow } = g, H = g.world.H, U = g.windows.unfall, now = 0; F.uf = 0; F.leaf = 0; F.jobs = []; F.fq = null; U.clear();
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
  F.springV += (-F.spring * 240 - F.springV * 17) * dt; F.spring += F.springV * dt; F.uf += dt; F.raw = damp(F.raw, 0, 3, dt);
  for (let i = F.jobs.length - 1; i >= 0; i--) if (F.uf >= F.jobs[i].t) F.jobs.splice(i, 1)[0].f();
  // It looks at the eye, a little upwards, as if it leaned back into the hand; and it follows the eye calmly.
  const d = [c.x - x, c.y - y, c.z - z], l = Math.hypot(...d) || 1, w = [d[0] / l, d[1] / l + 0.16, d[2] / l], q = facing(w, 0.26 + (1 - smooth(0.2, SHUT, u)) * -0.9 + Math.sin(g.time * 0.35) * 0.05);
  if (!F.fq) F.fq = q; else { const k = 1 - Math.exp(-dt * 9), s = F.fq.reduce((a, v, i) => a + v * q[i], 0) < 0 ? -1 : 1; F.fq = F.fq.map((v, i) => v + (q[i] * s - v) * k); const n = Math.hypot(...F.fq); F.fq = F.fq.map((v) => v / n); }
  const fold = clamp01((u - SHEET * 0.96) / (SHUT - SHEET * 0.96)), n = fold >= 1 ? 6 : Math.max(0, Math.floor((fold - 0.16) / 0.14) + 1);
  if (n > F.leaf) { F.leaf = n; F.springV -= 0.35 + n * 0.12; if (n === 6) { F.raw = 1; F.lit0 = F.uf; F.springV -= 0.9; g.camera.add(0.05); g.camera.punch(-0.9); } }
  const lit = F.leaf >= 6 ? smooth(0, 0.22, F.uf - (F.lit0 ?? 0)) : 0;
  Object.assign(core, { x, y, z, q: F.fq, r: R0 * (1 + F.spring * 0.5), kind: F.kind, hot: 0, raw: 0, fold, grown: clamp01(u / SHEET), lit, wide: 1 + F.raw * 0.75, open: 0 });
  g.windows.unfall.update(F.uf, x, y, z, F.fq);
  const i = X.indexOf(core); if (core.r > 0.01) { if (i < 0) X.push(core); } else if (i >= 0) X.splice(i, 1);
}
