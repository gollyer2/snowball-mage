import { buildWorld } from '../src/world/layout.js';
import { SHAPE, MAT } from '../src/world/build.js';
const w = buildWorld();
for (const s of w.structs.filter((s) => ['barn', 'cottage', 'abbey', 'mill'].includes(s.name))) {
  const rows = new Map();
  for (let i = s.first; i < s.first + s.count; i++) {
    if (w.shape[i] !== SHAPE.shingle) continue;
    const o = i * 7, q = w.rest, up = 1 - 2 * (q[o + 3] ** 2 + q[o + 5] ** 2);
    const k = `${(q[o + 1]).toFixed(1)}`;
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push((w.cap[i] > 0 ? w.cap[i].toFixed(2) : '----') + (up < 0.42 ? '!' : ''));
  }
  console.log(s.name); for (const [k, r] of [...rows].sort((a, b) => b[0] - a[0]).slice(0, 14)) console.log('  y', k, r.slice(0, 16).join(' '));
}
