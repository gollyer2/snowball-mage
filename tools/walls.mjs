// Walks through the valley with one key held down and counts where the mage comes to a stop although nothing that
// stands there explains it. A stop is explained by a standing thing one can see, at least 1.2 m high, right in front.
import { floorAt, heightAt } from '../src/world/height.js';

const TALL = 1.2, FIRST = 1e6, T_FOE = 2e6, T_GROUND = 3e6;

export function walker(sim, ST, order) {
  const { R } = sim, p = () => sim.pl, probe = new R.Ball(0.12), ID = { x: 0, y: 0, z: 0, w: 1 }, stops = [];
  const n = { walks: 0, steps: 0, told: 0, metres: 0, hops: 0, broken: 0, jit: 0 };
  // Is the box of block i, as large as it is drawn, within reach of the line of sight at this height?
  const seen = (i, x, y, z) => {
    const o = i * 7, P = sim.pos, h = sim.w.half, a = x - P[o], b = y - P[o + 1], c = z - P[o + 2], qx = -P[o + 3], qy = -P[o + 4], qz = -P[o + 5], w = P[o + 6];
    const tx = 2 * (qy * c - qz * b), ty = 2 * (qz * a - qx * c), tz = 2 * (qx * b - qy * a);
    return Math.max(Math.abs(a + w * tx + qy * tz - qz * ty) - h[i * 3], Math.abs(b + w * ty + qz * tx - qx * tz) - h[i * 3 + 1], Math.abs(c + w * tz + qx * ty - qy * tx) - h[i * 3 + 2]);
  };
  const name = (g) => { const i = sim.tags.get(g); if (i === undefined) return 'nothing'; if (i >= T_GROUND) return i >= 4e6 ? 'boss' : 'ground'; if (i >= T_FOE) return 'foe'; if (i >= FIRST) return 'ball'; const w = sim.w; return `block ${i} shape ${w.shape[i]} state ${sim.st[i]} mat ${w.mat[i]} half ${[0, 1, 2].map((k) => w.half[i * 3 + k].toFixed(2)).join('/')} ${w.structs[w.struct[i]]?.name || ''}`; };
  // What stands in the way (dx, dz): cast at breast height, and at the feet for the report.
  const front = (dx, dz) => {
    const q = p(), cast = (h, side) => sim.world.castShape({ x: q.x - dz * side, y: q.y + h, z: q.z + dx * side }, ID, { x: dx, y: 0, z: dz }, probe, 0, 1.05, true, undefined, undefined, q.col);
    let tall = null, low = null; if (floorAt(sim.H, q.x + dx * 2.1, q.z + dz * 2.1) - q.y > 2.6) return { tall: 0, low }; // a cliff
    for (const side of [0, -0.3, 0.3, -0.42, 0.42]) {
      for (const h of [TALL, 1.45]) { const c = cast(h, side); if (!c) continue; const i = sim.tags.get(c.collider.handle), X = q.x - dz * side + dx * (c.time_of_impact + 0.12), Z = q.z + dx * side + dz * (c.time_of_impact + 0.12);
        if (i >= T_GROUND && i < 4e6 && heightAt(sim.H, q.x + dx * 0.8, q.z + dz * 0.8) - q.y < TALL && ![...sim.stumps.values()].some((s) => s.handle === c.collider.handle)) continue; // the slope itself is no wall
        if (i < FIRST && sim.st[i] !== ST.HELD && sim.st[i] !== ST.CHUNK && sim.st[i] !== ST.LOOSE && sim.st[i] !== ST.ICE) continue; // nothing one sees any more
        if (i < FIRST && seen(i, X, q.y + h, Z) > 0.2) continue; // bigger than what one sees
        tall = c.collider.handle; }
      for (const h of [0.2, 0.45, 0.8, 1.0]) if (!low) low = cast(h, side)?.collider.handle ?? null;
    }
    // Low, but under a roof or a beam: what is left open between the two is too low for anybody.
    if (tall === null && low !== null) { const c = sim.world.castShape({ x: q.x + dx * 0.75, y: q.y + 1.3, z: q.z + dz * 0.75 }, ID, { x: 0, y: 1, z: 0 }, probe, 0, 1.3, true, undefined, undefined, q.col); if (c) tall = c.collider.handle; }
    return { tall, low };
  };
  const put = (x, z, y) => { order({ t: 'put', x, z, y }); sim.input.mx = sim.input.mz = 0; for (let k = 0; k < 6; k++) step(); };
  const step = () => { const o = sim.step(); n.steps++; if (!Number.isFinite(sim.pl.x + sim.pl.y + sim.pl.z)) throw new Error('the mage is nowhere'); for (const e of o.ev) { if (e.e === 'hop') n.hops++; if (e.e === 'rubble') n.broken++; } return o; };
  // One walk. After an explained stop the mage turns away and goes on.
  const walk = (tag, a, sprint, sec, each, end) => {
    n.walks++; sim.input.sprint = sprint; let dx = Math.cos(a), dz = Math.sin(a), X = [], turned = 0, S = 0, late = 25;
    for (let k = 0; k < sec * 60; k++) {
      sim.input.mx = dx; sim.input.mz = dz; sim.input.yaw = Math.atan2(-dx, -dz); const q = p(), x = q.x, z = q.z; const o = step(); each?.(o);
      for (const e of o.ev) if (e.e === 'edge') { dx = -dx; dz = -dz; sim.input.turned = (sim.input.turned || 0) + 1; X = [0]; } // the view turns, the key stays down
      n.metres += Math.hypot(q.x - x, q.z - z); X.push((q.x - x) * dx + (q.z - z) * dz); if (X.length > 15) X.shift(); S = X.reduce((u, v) => u + v, 0);
      if (end?.()) return;
      if (k > late && X.length === 15 && !q.hop && S < 0.2 * 0.25 * (sprint ? 8 : 5)) {
        const f = front(dx, dz);
        if (f.tall !== null) n.told++; else stops.push({ tag, at: [q.x, q.y, q.z].map((v) => +v.toFixed(2)), dir: [+dx.toFixed(2), +dz.toFixed(2)], sprint, low: f.low === null ? 'nothing' : name(f.low), k, high: +(q.y - floorAt(sim.H, q.x, q.z)).toFixed(2), slope: +((heightAt(sim.H, q.x + dx * 0.4, q.z + dz * 0.4) - heightAt(sim.H, q.x, q.z)) / 0.4).toFixed(2) });
        if (++turned > 12) return;
        a = Math.atan2(dz, dx) + 1.9 + (turned % 3) * 0.5; dx = Math.cos(a); dz = Math.sin(a); X = []; late = k + 35; // a skater needs a moment to turn
      }
    }
    sim.input.mx = sim.input.mz = 0;
  };
  return { n, stops, put, walk, step, front, name };
}

// The scene for check-sim: group(s) to be played can be named in PART (valley, craters, rubble, doors, edge).
export function walls(sim, ST, KIND, order) {
  const t0 = performance.now(), W = walker(sim, ST, order), { n, stops, put, walk, step } = W, part = process.env.PART, on = (k) => !part || part.includes(k), G = (x, z) => heightAt(sim.H, x, z);
  const fresh = () => { sim.reset(); sim.queue = null; sim.pl.god = true; sim.input.mx = sim.input.mz = 0; }, wait = (sec) => { for (let k = 0; k < sec * 60; k++) step(); };
  const report = (name, was) => console.log(`  ${name}: ${n.walks - was[0]} walks, ${(n.metres - was[1]).toFixed(0)} m, ${n.told - was[2]} stops explained, ${stops.length - was[3]} not (${((performance.now() - was[4]) / 1000).toFixed(1)} s)`), mark = () => [n.walks, n.metres, n.told, stops.length, performance.now()];
  if (on('valley')) { const m = mark(); fresh();
    for (let k = 0; k < 150; k++) { const a = k * 2.399963, r = 8 + 118 * Math.sqrt(((k * 0.618034) % 1)), x = Math.cos(a) * r, z = Math.sin(a) * r; if (sim.world.castShape({ x, y: G(x, z) + 1.2, z }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 1, z: 0 }, new sim.R.Ball(0.7), 0, 12, true)) continue; put(x, z); walk('valley', k * 1.7, k % 2, 6); }
    report('the fresh valley', m); }
  if (on('sites')) { const m = mark(); fresh(); // right at the houses, from all sides and through the doors
    for (const s of sim.w.structs) { const N = s.count > 60 ? 12 : 4; for (let k = 0; k < N; k++) { const a = (k / N) * 6.2832 + 0.13, x = s.x + Math.cos(a) * 13, z = s.z + Math.sin(a) * 13; put(x, z); walk('at ' + s.name, a + Math.PI + ((k % 3) - 1) * 0.22, k % 2, 5); } }
    report('houses', m); }
  if (on('craters')) { const m = mark();
    for (const [kind, x, z] of [[KIND.moon, -14, 56], [KIND.comet, 20, 60], [KIND.moon, -30, 2]]) { fresh(); put(x + 60, z); order({ t: 'sky', kind, x, z, dx: 0.3, dz: -0.9, dmg: 1 }); wait(9);
      for (let k = 0; k < 16; k++) { put(x, z); walk((kind === KIND.moon ? 'moon' : 'comet') + ' crater', k * 0.3927 + 0.1, k % 2, 5); } }
    fresh(); for (let k = 0; k < 8; k++) order({ t: 'shot', kind: KIND.fire, r: 0.9, x: 10 + (k % 4) * 6, y: G(10, 62) + 12, z: 58 + (k >> 2) * 7, vx: 0, vy: -22, vz: 0, dmg: 2, big: 1 }); wait(3); for (let k = 0; k < 16; k++) { put(12 + (k % 4) * 6, 58 + (k % 3) * 4); walk('fire crater', k * 0.9, k % 2, 4); }
    report('craters', m); }
  if (on('rubble')) { const m = mark();
    for (const s of ['cottage', 'barn']) { const q = sim.w.structs.find((e) => e.name === s); if (!q) continue; fresh(); put(q.x + 40, q.z); for (let k = 0; k < 5; k++) order({ t: 'ball', kind: 0, r: 2.2, x: q.x + (k - 2) * 4, y: q.y + 4 + (k % 3) * 2, z: q.z + 18, vx: 0, vy: 0, vz: -24, max: 6 }); wait(7); sim.balls.slice().forEach((b) => sim.burst?.(b, 0, true)); wait(2);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.2832; put(q.x + Math.cos(a) * 14, q.z + Math.sin(a) * 14); walk('rubble of the ' + s, a + Math.PI + ((k % 3) - 1) * 0.15, k % 2, 5); } }
    report('rubble', m); }
  if (on('edge')) { const m = mark(); fresh(); let far = 0, turns = 0, jump = 0;
    for (let k = 0; k < 40; k++) { const a = (k / 40) * 6.2832; put(Math.cos(a) * 118, Math.sin(a) * 118); let q = null, t = 0; walk('edge', a, 1, 11, (o) => { const r = Math.hypot(sim.pl.x, sim.pl.z); far = Math.max(far, r); for (const e of o.ev) if (e.e === 'edge') { t = 1; turns++; } q = r; }); if (t && q > 150) jump++; }
    report('past the old edge', m); console.log(`    as far out as ${far.toFixed(0)} m, turned round ${turns} times, ${jump} not on the way back at the end`); }
  if (on('ride')) { const t1 = performance.now(); let lay = 0, turns = 0; // on a ball, out over the steep banks: it must not stay lying on any of them
    for (let k = 0; k < 20; k++) { fresh(); const a = k * 0.31416 + 0.1, r = [0.9, 1.6, 2.6, 4][k % 4], x = Math.cos(a) * 112, z = Math.sin(a) * 112; put(x, z); order({ t: 'ball', kind: KIND.snow, r, x, y: G(x, z) + r + 0.1, z, vx: Math.cos(a) * 7, vy: 0, vz: Math.sin(a) * 7, ride: true }); let still = 0, out = false;
      for (let q = 0; q < 1200 && !out; q++) { sim.input.mx = Math.cos(a); sim.input.mz = Math.sin(a); sim.input.sprint = 1; out = step().ev.some((e) => e.e === 'edge'); if (!sim.pl.ride) break; still = Math.hypot(sim.pl.vx, sim.pl.vz) < 0.6 ? still + 1 : 0; if (still > 60) break; }
      if (out) turns++; else { lay++; stops.push({ tag: 'riding out', low: 'ground', at: [sim.pl.x, sim.pl.y, sim.pl.z].map((v) => +v.toFixed(1)) }); } }
    console.log(`  riding out: ${turns} of 20 got as far as the storm, ${lay} did not (${((performance.now() - t1) / 1000).toFixed(1)} s)`); }
  sim.input.sprint = 0; const by = new Map(); for (const s of stops) { const k = s.tag + ' | ' + s.low; by.set(k, (by.get(k) || 0) + 1); }
  console.log(`${stops.length ? '!! ' : ''}walls: ${n.walks} walks, ${(n.metres / 1000).toFixed(1)} km, ${n.told} stops at something one sees, ${stops.length} at nothing; hopped ${n.hops} times, ${n.broken} pieces crumbled (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  if (process.env.SHOW) for (const s of stops.slice(0, +process.env.SHOW)) console.log('   ', JSON.stringify(s));
  return stops;
}
