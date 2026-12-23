// Checks the valley without a browser: overlaps between pieces, and anything left floating.
import { buildWorld } from '../src/world/layout.js';
import { buildGraph, overbalanced, solveSupport } from '../src/physics/graph.js';
import { MATS } from '../src/world/build.js';

const t0 = performance.now();
const w = buildWorld();
const t1 = performance.now();
const g = buildGraph(w);
const t2 = performance.now();
console.log(`world ${(t1 - t0).toFixed(0)} ms, graph ${(t2 - t1).toFixed(0)} ms, blocks ${w.nBlocks}, trees ${w.trees.length}, rocks ${w.rocks.length}, links ${g.links / 2}`);

const alive = new Uint8Array(w.count).fill(1);
let bad = 0;
for (const s of w.structs) {
  const res = solveSupport(w, g, s, alive);
  const caps = Array.from({ length: s.count }, (_, i) => w.cap[s.first + i]).filter((c) => c > 0).length;
  const over = g.overlaps.filter((o) => w.struct[o.a] === s.id);
  const tip = overbalanced(w, g, s, alive);
  if (tip) { bad++; console.log(`${s.name} overbalances at rest: ${tip.ids.length} blocks above ${tip.y.toFixed(1)}`); }
  if (['fence', 'snowman'].includes(s.name) && !res.loose.length) continue;
  const kinds = {};
  for (const i of res.loose) { const n = MATS[w.mat[i]].name + ':' + w.shape[i]; kinds[n] = (kinds[n] || 0) + 1; }
  bad += res.loose.length;
  console.log(`${s.name.padEnd(9)} n=${String(s.count).padStart(4)} caps=${String(caps).padStart(4)} loose=${res.loose.length} worstLoad=${res.worst.toFixed(2)} overlaps=${over.length}`,
    res.loose.length ? JSON.stringify(kinds) : '', over.length ? 'deepest ' + Math.max(...over.map((o) => o.d)).toFixed(3) : '');
}
const worst = [...g.overlaps].sort((p, q) => q.d - p.d).filter((o, k, l) => k < 400);
const kinds = {};
for (const o of worst) { const n = [o.a, o.b].map((i) => MATS[w.mat[i]].name + ':' + w.shape[i]).sort().join(' x ') + ' @' + w.structs[w.struct[o.a]].name; kinds[n] = kinds[n] || [0, 0]; kinds[n][0]++; kinds[n][1] = Math.max(kinds[n][1], o.d); }
console.log('deepest overlaps', Object.entries(kinds).sort((p, q) => q[1][1] - p[1][1]).slice(0, 26).map(([n, v]) => `${n}: ${v[0]} (${v[1].toFixed(2)})`).join('\n  '));
console.log(`tied to a neighbour: ${g.bridges || 0}, widest gap ${g.bridged.toFixed(2)} m`);
console.log(bad ? `FLOATING PIECES: ${bad}` : 'every piece is held up');
