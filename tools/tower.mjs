// What brings the tower down, and after how many stones.
import R from '@dimforge/rapier3d-simd-compat';
if (process.env.MARGIN) globalThis.MARGIN = +process.env.MARGIN;
const { Sim } = await import('../src/physics/sim.js');
await R.init();
const sim = new Sim(R), s = sim.w.structs.find((q) => q.name === 'tower');
sim.pl.god = true;
let throws = 0, gone = 0;
for (let k = 0; k < 700; k++) {
  if (k % 9 === 0) { throws++; (sim.queue = sim.queue || []).push({ t: 'shot', kind: 0, r: 0.2, x: s.x + 18, y: s.y + 3, z: s.z + 2, vx: -40, vy: 2 + Math.sin(k) * 3, vz: -3 + Math.cos(k * 3) * 3, dmg: 1 }); }
  const o = sim.step();
  for (const e of o.ev) if (e.e === 'collapse') { console.log(`margin ${process.env.MARGIN || 'default'}: throw ${throws}, ${gone} pieces gone before, ${e.n} let go at height ${(e.p[1] - s.y).toFixed(1)}`); }
  gone = sim.structState[s.id].down;
  if (gone > s.count * 0.5) break;
}
console.log(`margin ${process.env.MARGIN || 'default'}: half down after ${throws} throws; piece count ${s.count}`);
