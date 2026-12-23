// How strong everything is, for the cards (src/ui/facts.js): node tools/strength.mjs walls|foes cinder,hail
//   walls: how much of each building one throw brings down, from sides where it really hits. foes: how many of fourteen it beats.
import R from '@dimforge/rapier3d-simd-compat';
import { aim as throwAt, SPEED } from '../src/game/throw.js';
import { KIND, Sim } from '../src/physics/sim.js';
import { heightAt } from '../src/world/height.js';

const [what = 'walls', list = 'plain'] = process.argv.slice(2), SIDES = { cottage: [0, 3, 9], mill: [2], abbey: [3, 10], keep: [0] }; // twelfths of a turn
await R.init(); const sim = new Sim(R), at = (n) => sim.w.structs.find((s) => s.name === n), G = (x, z) => heightAt(sim.H, x, z);
const order = (c) => { (sim.queue = sim.queue || []).push(c); }, run = (sec) => { for (let i = 0; i < sec * 60; i++) sim.step(); };
const down = (n) => { const q = sim.structState[at(n).id]; return Math.round((100 * q.down) / q.total); }, alive = () => sim.foes.filter((f) => f.state !== 'dead').length;

function send(id, from, to) {
  const y0 = G(...from), a = [from[0], y0 + 4.2, from[1]], d = [to[0] - from[0], to[2] - from[1]], l = Math.hypot(...d);
  if (id === 'avalanche') { order({ t: 'avalanche', x: from[0], z: from[1], dx: d[0] / l, dz: d[1] / l, dmg: 1.2 }); return; }
  if (id === 'comet' || id === 'moon') { order({ t: 'sky', kind: KIND[id], x: to[0], z: to[2], dx: d[0] / l, dz: d[1] / l, dmg: 1 }); return; }
  if (id === 'flurry') {
    for (let i = 0; i < 20; i++) {
      const b = [from[0] + (i % 5) - 2, y0 + 1.5 + (i % 3), from[1]], q = [to[0] + ((i % 4) - 1.5) * 0.8, to[1] + ((i % 3) - 1) * 0.5, to[2]], v = [q[0] - b[0], q[1] - b[1], q[2] - b[2]], L = Math.hypot(...v), k = 46 / L;
      order({ t: 'shot', kind: 0, r: 0.24, x: b[0], y: b[1], z: b[2], vx: v[0] * k, vy: v[1] * k + (9 * L) / 92, vz: v[2] * k, dmg: 1, g: 9 }); run(0.05);
    }
    return;
  }
  const kind = { plain: 0, hands: 0, heavy: 0, keg: KIND.fire, cinder: KIND.fire, hail: KIND.ice }[id] ?? KIND[id], v = throwAt(a, to, SPEED[2]).v;
  order({ t: 'ball', kind, r: id === 'hands' ? 2.3 : id === 'plain' || id === 'heavy' ? 1.5 : 1.35, x: a[0], y: a[1], z: a[2], vx: v[0], vy: v[1], vz: v[2], dmg: 1, hurled: 3, heavy: id === 'heavy', split: id === 'keg' ? 6 : 0 });
}

for (const id of list.split(',')) {
  const o = [];
  if (what === 'walls') for (const n in SIDES) o.push(`${n} ${SIDES[n].map((k) => {
    const s = at(n), a = (k / 12) * 6.283, f = [s.x + Math.sin(a) * 30, s.z + Math.cos(a) * 30];
    sim.reset(); order({ t: 'put', x: f[0], z: f[1] }); order({ t: 'god', on: true }); run(0.2); send(id, f, [s.x, G(s.x, s.z) + 2.4, s.z]); run(7); return down(n);
  }).join('/')}%`);
  else for (let q = 0; q < 3; q++) {
    sim.reset(); order({ t: 'put', x: -20, z: 68 }); order({ t: 'god', on: true }); run(0.1); order({ t: 'clearFoes' });
    for (let i = 0; i < 14; i++) { const a = i * 2.4 + q, r = 1 + Math.sqrt(i) * 1.1; order({ t: 'foe', x: -20 + Math.cos(a) * r, z: 49 + Math.sin(a) * r }); }
    run(0.5); const n = alive(); send(id, [-20, 68], [-20, G(-20, 49) + 0.5, 49]); run(5); o.push(`${n - alive()} of ${n}, ${sim.foes.filter((f) => f.state === 'stuck').length} rolled up`);
  }
  console.log(id.padEnd(10), o.join('   '));
}
