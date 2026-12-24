// Plays scenes in the simulation without a browser and measures what happened and how long it took.
// node tools/check-sim.mjs [scene ...]        SIM=../src/physics/other.js plays another version of it
import R from '@dimforge/rapier3d-simd-compat';
import { aim as throwAt, at as wayAt, REACH, SPEED } from '../src/game/throw.js';
import { floorAt, heightAt } from '../src/world/height.js';
import { MAT } from '../src/world/build.js';
import { walls } from './walls.mjs';

const { KIND, Sim, ST } = await import(process.env.SIM || '../src/physics/sim.js');

const MATN = Object.fromEntries(Object.entries(MAT).map(([k, v]) => [v, k]));
if (process.env.MARGIN) globalThis.MARGIN = +process.env.MARGIN;
await R.init();
const t0 = performance.now();
const sim = new Sim(R);
console.log(`built in ${(performance.now() - t0).toFixed(0)} ms, ${sim.world.colliders.len()} colliders`);
// This machine is often busy. A fixed piece of arithmetic, timed between the steps, tells how much
// slower than a free core we are running; times are divided by that.
let sink = 0;
const ref = () => { const a = performance.now(); for (let i = 0; i < 2e5; i++) sink += Math.sqrt(i); return performance.now() - a; };
const REF = 0.26; // ms on a free core of this machine
const at = (n) => sim.w.structs.find((s) => s.name === n);
// A start in the open air: at least r and a bit above the ground.
Object.assign(sim.input, { ex: 0, ez: 400, fx: 0, fz: 1 }); // somebody far away who looks elsewhere
const free = (x, y, z, r) => { let g = -1e9; for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) g = Math.max(g, heightAt(sim.H, x + a, z + b)); return { x, y: Math.max(y, g + r + 0.4), z }; };
const aim = (a, b, v) => { const d = [b[0] - a.x, b[1] - a.y, b[2] - a.z], l = Math.hypot(...d); return { ...a, vx: (d[0] / l) * v, vy: (d[1] / l) * v, vz: (d[2] / l) * v }; };

function run(sec, each) {
  const n = Math.round(sec * 60), T = [], ev = {};
  let bytes = 0, maxLoose = 0, maxChunks = 0, busy = 0, cpu = 0;
  for (let k = 0; k < n; k++) {
    if (each) each(k);
    const a = performance.now();
    const c0 = process.threadCpuUsage(), o = sim.step(), c1 = process.threadCpuUsage(); cpu += c1.user - c0.user + c1.system - c0.system;
    T.push(performance.now() - a);
    busy += ref();
    bytes += o.blocks.byteLength;
    maxLoose = Math.max(maxLoose, o.loose); maxChunks = Math.max(maxChunks, o.chunks);
    for (const e of o.ev) ev[e.e] = (ev[e.e] || 0) + 1;
    for (let i = 0; i < o.blocks.length; i++) if (!Number.isFinite(o.blocks[i])) throw new Error('not a number in the blocks at step ' + k);
  }
  const slow = Math.max(1, busy / n / REF);
  const s = T.map((v) => v / slow).sort((a, b) => a - b);
  return { slow, cpu: cpu / n / 1000, mean: s.reduce((a, b) => a + b, 0) / n, p95: s[(n * 0.95) | 0], max: s[n - 1], ev, kb: bytes / n / 1024, maxLoose, maxChunks };
}
const show = (name, r) => console.log(`${name.padEnd(26)} cpu ${r.cpu.toFixed(2)} mean ${r.mean.toFixed(1)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(1)} ms (machine ${r.slow.toFixed(0)}x busy) | loose ${r.maxLoose} chunks ${r.maxChunks} | ${r.kb.toFixed(0)} KB/step | ${Object.entries(r.ev).map(([k, v]) => k + ' ' + v).join(', ')}`);
const down = (n) => { const s = at(n), q = sim.structState[s.id]; return `${n}: ${q.down}/${q.total} down${q.out ? ', hearth out' : ''}`; };
const order = (c) => { (sim.queue = sim.queue || []).push(c); };

const scenes = {
  walls() { walls(sim, ST, KIND, order); }, // no invisible wall anywhere
  ride() { // on a big one, down the hill and into the cottage
    for (const [x, z, r0] of [[-2, 58, 2.3], [-6, 82, 1.2]]) {
      sim.reset(); order({ t: 'put', x, z }); run(0.3);
      const y = heightAt(sim.H, x, z); order({ t: 'ball', kind: 0, r: r0, x, y: y + r0 + 0.05, z: z - 0.2, vx: 0, vy: 0, vz: -7, ride: true });
      sim.input.mz = -1; const log = []; let off = 0;
      const R0 = run(9, (k) => { const b = sim.balls[0]; if (b && k % 15 === 0 && log.length < 40) log.push(`${b.x.toFixed(0)},${b.z.toFixed(0)} r${b.r.toFixed(1)} v${Math.hypot(b.vx, b.vz).toFixed(0)}${sim.pl.ride ? '' : ' OFF'}`); if (!sim.pl.ride && k > 5 && !off) off = k / 60; });
      sim.input.mz = 0; show(`ride from ${x},${z}`, R0); console.log('  off after', off, 's |', log.join(' | '), '\n  ' + down('cottage'));
    }
  },
  stuck() { // a cinderling caught in a rolling ball is hurt by everything that can hurt one
    for (const [name, hit] of [['blow', (f) => sim.hurtFoe(f, 5, 1, 0)], ['cold blow', (f) => sim.hurtFoe(f, 5, 1, 0, true)], ['frost', (f) => sim.freezeFoe(f, 3)], ['hard blow', (f) => sim.hurtFoe(f, 500, 1, 0)]]) {
      sim.reset(); order({ t: 'put', x: -6, z: 82 }); run(0.1);
      const y = heightAt(sim.H, -6, 70);
      order({ t: 'ball', kind: 0, r: 1.4, x: -6, y: y + 2, z: 70, vx: 0, vy: 0, vz: -4 }); order({ t: 'foe', x: -6, y: y + 1, z: 66 }); run(0.05);
      const f = sim.foes[0], b = sim.balls[0]; if (!f || !b) { console.log('!! no cinderling or ball'); return; }
      sim.stickFoe(f, b); run(0.1); hit(f); const was = f.state; run(3);
      console.log(`stuck, then ${name}: ${was}, after 3 s ${f.state}, ${sim.foes.length} left, body ${!!f.body}`);
    }
  },
  throws() { // the five strengths: does it fly as far as it should, and exactly where the line says?
    const out = [];
    for (const [x, z, dx, dz] of [[-20, 68, -0.8, 0.6], [6, -20, 0, -1], [-30, 78, 0.9, 0.45]]) for (let n = 1; n <= 5; n++) for (const r of [0.8, 2.4]) {
      sim.reset(); order({ t: 'put', x, z }); run(0.1); const y = heightAt(sim.H, x, z), p = [x, y + 2.2 + r, z], w = throwAt(p, [x + dx * 300, y, z + dz * 300], SPEED[n - 1]).v;
      order({ t: 'ball', kind: 0, r, x: p[0], y: p[1], z: p[2], vx: w[0], vy: w[1], vz: w[2], dmg: 1, hurled: n }); let t = 0, err = 0, b = null, end = '';
      for (let k = 0; k < 330 && !end; k++) { sim.ev.length = 0; sim.step(); t += 1 / 60; b = sim.balls[sim.balls.length - 1]; if (!b) { end = 'gone'; break; } const e = sim.ev.find((q) => (q.e === 'thump' || q.e === 'plow' || q.e === 'burst') && Math.hypot(q.p[0] - b.x, q.p[2] - b.z) < 6 + r); if (e) { end = `${e.e} v ${e.v.toFixed(0)}`; break; } const tr = b.body.translation(), q = wayAt(p, w, t); err = Math.max(err, Math.hypot(tr.x - q[0], tr.y - q[1], tr.z - q[2])); }
      out.push({ n, r, d: Math.hypot(b.x - x, b.z - z), end, err, t });
    }
    for (const o of out) console.log(`  ${o.n} (${REACH[o.n - 1]} m) size ${o.r}: ${o.d.toFixed(0)} m in ${o.t.toFixed(1)} s, ${o.end}, away from the line ${(o.err * 100).toFixed(1)} cm`);
  },
  stumps() { // what trees, a comet and the moon leave, and that time takes it back
    const w = sim.w, count = () => { let down = 0; for (let i = w.firstTree; i < w.firstRock; i++) if (sim.st[i] !== ST.HELD) down++; let used = 0; for (let i = w.firstExtra; i < w.count; i++) if (sim.st[i] !== ST.SPARE) used++; return { down, stumps: sim.stumps.size, used, free: sim.freeSpare.length, twice: sim.freeSpare.length - new Set(sim.freeSpare).size, loose: sim.loose.length, colliders: sim.world.colliders.len() }; };
    const ok = (name, q) => { if (q.used + q.free !== w.count - w.firstExtra || q.twice) console.log('!! ' + name + ': spare pieces do not add up'); console.log(`  ${name}: ` + JSON.stringify(q)); return q; };
    order({ t: 'put', x: 20, z: -60 }); run(0.2); const c0 = ok('before', count());
    const t = w.trees.filter((q) => Math.hypot(q.x - 56, q.z + 17) < 22).sort((a, b) => b.s - a.s)[0], y = t.y;
    order({ t: 'ball', kind: 0, r: 1.3, x: t.x - 7, y: y + 2.2, z: t.z + 2, vx: 26, vy: 0, vz: -7.4, dmg: 1.4 }); show('a ball through a tree', run(2.5)); const a = ok('one tree down', count()); if (!a.down || a.stumps !== a.down) console.log('!! a tree without a stump');
    order({ t: 'zero', x: 56, y: 1, z: -17, r: 2.2, dmg: 1 }); order({ t: 'ball', kind: 10, r: 2.2, x: 56, y: 9, z: -17, vx: 0, vy: -14, vz: 0, dmg: 1 }); show('a grove freezes', run(4.5)); ok('frozen and burst', count());
    order({ t: 'sky', kind: 7, x: 56, z: -17, dx: 0.3, dz: -0.95, dmg: 1 }); show('a comet on it', run(5)); ok('after the comet', count());
    order({ t: 'rewind' }); const r = run(4.5); show('time runs back', r); ok('taken back', count());
    order({ t: 'sky', kind: 6, x: -20, z: 68, dx: 0.3, dz: -0.95, dmg: 1 }); order({ t: 'sky', kind: 6, x: -20, z: 60, dx: 0.3, dz: -0.95, dmg: 1 }); show('two moons', run(9)); ok('after the moons', count()); for (let k = 0; k < 4; k++) { order({ t: 'sky', kind: 7, x: -20 + k * 3, z: 64, dx: 0.3, dz: -0.95, dmg: 1 }); run(1); } show('four comets', run(6)); const e = ok('at the end', count()); if (sim.boulders.length > 26) console.log('!! too many boulders'); for (const i of sim.boulders) if (sim.st[i] === ST.LOOSE && sim.pos[i * 7 + 1] < heightAt(sim.H, sim.pos[i * 7], sim.pos[i * 7 + 2]) - 1.5) console.log('!! a boulder has fallen through the ground');
  },
  still() {
    const r = run(3);
    show('nothing happens', r);
    if (r.maxLoose) console.log('  !! things fell by themselves');
    const p = sim.pl;
    console.log(`  mage at ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)}, ground ${heightAt(sim.H, p.x, p.z).toFixed(2)}, standing ${p.ground}`);
  },
  walk() {
    sim.input.mz = -1; sim.input.sprint = 1;
    const p = sim.pl, z0 = p.z, r = run(5, (k) => { if (k === 60) sim.input.jump = 1; if (k === 80) sim.input.jump = 1; });
    sim.input.mz = 0; sim.input.sprint = 0;
    show('sprint down the hill', r);
    console.log(`  covered ${(z0 - p.z).toFixed(1)} m, height over ground ${(p.y - heightAt(sim.H, p.x, p.z)).toFixed(2)}`);
  },
  shift() { // the snow step, on the ground and in the air, through somebody, at the last moment; then skating
    const p = sim.pl, I = sim.input, put = (x, z) => { sim.reset(); order({ t: 'put', x, z }); run(0.3); }, q = () => sim.pl, far = (a) => Math.hypot(q().x - a.x, q().z - a.z).toFixed(1), v = () => Math.hypot(q().vx, q().vz).toFixed(1);
    void p;
    for (const [n, x, z, mx, mz, air] of [['down the hill', -6, 82, 0, -1, 0], ['up the hill', -6, 60, 0, 1, 0], ['across', -6, 74, 1, 0, 0], ['in the air', -6, 82, 0, -1, 1]]) {
      put(x, z); I.mx = mx; I.mz = mz; I.sprint = 0;
      if (air) { I.jump = 1; run(0.35); }
      const a = { x: q().x, z: q().z, y: q().y }; I.dash = 1; const r = run(0.25), d = far(a), e = v(); I.mx = I.mz = 0; run(0.5);
      console.log(`step ${n}: ${d} m in 0.25 s, height ${(q().y - a.y).toFixed(1)}, then ${e} m/s | ${Object.entries(r.ev).map(([k, w]) => k + ' ' + w).join(', ')} | over ground ${(q().y - heightAt(sim.H, q().x, q().z)).toFixed(2)}`);
    }
    put(-6, 82); order({ t: 'foe', x: -6, z: 78 }); order({ t: 'foe', x: -4.9, z: 76.5 }); run(0.1); I.mz = -1; I.dash = 1; let r = run(0.3); I.mz = 0; console.log('through two:', sim.foes.map((f) => f.state).join(' '), JSON.stringify(r.ev), 'warmth', q().hp);
    for (const t of [0.15, 0.3, 0.5, 0.9]) { put(-6, 82); const y = q().y + 0.9; order({ t: 'shot', kind: KIND.ember, r: 0.24, coal: 1, own: 2, life: 3, g: 0, x: -6 + 18 * t, y, z: 82, vx: -18, vy: 0, vz: 0 }); run(0.02); I.mz = -1; I.dash = 1; r = run(0.3); I.mz = 0; console.log(`a shot ${t} s away:`, r.ev.perfect ? 'last moment' : 'early', 'warmth', q().hp); }
    put(-6, 82); I.mz = -1; I.sprint = 1; const top = []; run(4, (k) => { if (k % 20 === 0) top.push(v()); }); console.log('skating down the hill, m/s:', top.join(' '));
    let b = []; for (const [x, z, d] of [[-22, 72, -1], [-30, 66, -1], [10, 78, 1], [-60, 40, 1], [0, 70, 1], [20, -20, -1]]) { put(x, z); I.mz = 0; I.mx = d; I.sprint = 1; b = []; run(1.5, (k) => { if (k % 15 === 0) b.push(+v()); }); if (Math.min(...b.slice(2)) > 7.5) { console.log(`across from ${x} ${z}:`, b.join(' ')); break; } } // somewhere with nothing in the way
    const c = { x: q().x, z: q().z }; I.mx = 0; I.mz = -1; let k90 = 0; run(1, (k) => { if (!k90 && Math.abs(q().vx) < 1) k90 = k; }); console.log(`a turn of 90 degrees: ${(k90 / 60).toFixed(2)} s, ${far(c)} m away after 1 s`);
    I.mz = 1; let stop = 0; const s0 = { x: q().x, z: q().z }; let sd = 0; r = run(1, (k) => { if (!stop && q().vz > 0) { stop = k; sd = far(s0); } }); console.log(`turning back: stands after ${(stop / 60).toFixed(2)} s and ${sd} m`, JSON.stringify(r.ev));
    I.mz = 1; run(0.8); const s1 = v(); I.jump = 1; run(0.05); I.mz = 1; run(0.4); console.log(`jump off the skates: ${s1} -> ${v()} m/s in the air`); run(1); I.sprint = 0; I.mz = 0; const s2 = { x: q().x, z: q().z }; const s3 = v(); r = run(1); console.log(`let go at ${s3}: ${far(s2)} m further`, JSON.stringify(r.ev));
    I.mx = I.mz = I.sprint = 0;
  },
  leaps() { // a surge on the ball: how fast, how soon again; a fall from high up among rubble and enemies
    const p = () => sim.pl, I = sim.input, v = () => { const b = sim.balls[0]; return b ? Math.hypot(b.vx, b.vz) : 0; };
    for (const r0 of [0.9, 1.6, 2.6]) {
      sim.reset(); order({ t: 'put', x: -6, z: 74 }); run(0.2); order({ t: 'ball', kind: 0, r: r0, x: -6, y: heightAt(sim.H, -6, 74) + r0 + 0.1, z: 74, vx: 0, vy: 0, vz: 0, ride: true }); run(0.6);
      I.mx = 1; I.mz = 0; run(0.5); const a = v(); I.dash = 1; const r = run(0.05), b = v(); let n = 0; const e = run(1.4, () => { I.dash = 1; n++; }), late = run(0.4, () => { I.dash = 1; }); const c = v(); I.mx = 0;
      console.log(`surge on ${r0} m: ${a.toFixed(1)} -> ${b.toFixed(1)} m/s, again too early ${e.ev.surge || 0}, again after the pause ${late.ev.surge || 0}, ${c.toFixed(1)} m/s after it, still riding ${!!p().ride}`, JSON.stringify(r.ev), 'steps left', p().dashes);
    }
    for (const h of [2, 5, 9, 16, 30]) {
      sim.reset(); const x = -20, z = 68, y = heightAt(sim.H, x, z); order({ t: 'put', x, z, y: y + h }); for (let k = 0; k < 4; k++) order({ t: 'foe', x: x + Math.cos(k * 1.57) * 1.7, z: z + Math.sin(k * 1.57) * 1.7 }); const f0 = []; let hit = 0, most = 0;
      const r = run(3.2, (k) => { if (k === 1) for (const f of sim.foes) f0.push(f); if (!hit && k > 5 && p().ground) hit = k; if (hit && k - hit < 20) for (const f of sim.foes) most = Math.max(most, Math.hypot(f.vx || 0, f.vz || 0, f.body ? Math.hypot(f.body.linvel().x, f.body.linvel().z) : 0)); });
      console.log(`a fall of ${h} m: lands after ${(hit / 60).toFixed(2)} s, over ground ${(p().y - heightAt(sim.H, p().x, p().z)).toFixed(2)}, the four around it move at up to ${most.toFixed(1)} m/s`, JSON.stringify(r.ev));
    }
  },
  wall() { // along the walls of every house and straight up, with and without eaves; off them again
    const p = () => sim.pl, I = sim.input, K = sim.skills;
    for (const n of ['cottage', 'barn', 'mill', 'tower', 'abbey', 'keep']) {
      const s = at(n); for (const [name, along] of [['along', 1], ['up', 0]]) for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        sim.reset(); sim.pl.god = true; run(0.1); Object.assign(sim.pl.up, { wall: 1 }); const dx = Math.sin(a + s.yaw), dz = Math.cos(a + s.yaw); let x = s.x + dx * 26, z = s.z + dz * 26;
        const h = sim.world.castRay(new R.Ray({ x, y: heightAt(sim.H, s.x + dx * 9, s.z + dz * 9) + 1.6, z }, { x: -dx, y: 0, z: -dz }), 30, true, undefined, ((16 << 16) | 2) >>> 0); if (!h) { console.log(`${n} ${name} ${a.toFixed(1)}: no wall`); continue; }
        const far = along ? 1.5 : 3.4, back = along ? 3 : 0; x -= dx * (h.timeOfImpact - far) - dz * back; z -= dz * (h.timeOfImpact - far) + dx * back; order({ t: 'put', x, z }); run(0.3); const y0 = p().y; let on = 0, top = y0, k0 = 0, len = 0, x0 = 0, z0 = 0, jumped = 0;
        const r = run(3.4, (k) => { const t = k / 60, side = along ? 0.86 : 0; I.sprint = 1; I.mx = -dx * (along ? 0.5 : 1) + -dz * side; I.mz = -dz * (along ? 0.5 : 1) + dx * side; if (k === (along ? 6 : 12)) I.jump = 1; if (K.wall) { if (!on) { x0 = p().x; z0 = p().z; k0 = k; } on++; len = Math.hypot(p().x - x0, p().z - z0); } if (p().air > 0) top = Math.max(top, p().y); if (along && on === 40 && !jumped) { jumped = 1; I.jump = 1; } });
        I.mx = I.mz = I.sprint = 0; console.log(`${n.padEnd(8)} ${name.padEnd(5)} ${a.toFixed(1).padStart(4)}: on it ${(on / 60).toFixed(2)} s, ${len.toFixed(1)} m along, up to ${(top - y0).toFixed(1)} m, ends ${(p().y - y0).toFixed(1)} m up`, ['wall', 'wallTop', 'wallJump', 'wallOff', 'land'].map((e) => `${e} ${r.ev[e] || 0}`).join(' '));
      }
    }
  },
  grab() { // the scarf on two hundred places of the ground, near and far, from the ground and out of the air: he has to get there, low and unhurt
    const p = () => sim.pl, I = sim.input, K = sim.skills; let seed = +process.env.SEED || 7; const go = (n, f) => { for (let k = 0; k < n; k++) { if (f && f(k)) break; sim.step(); } }, rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), N = +process.env.N || 200, bad = [], sum = { t: 0, v: 0, high: 0 }; let n = 0, tries = 0;
    sim.reset(); Object.assign(sim.pl.up, { hook: 1 });
    while (n < N && tries++ < 4000) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 112, x = Math.cos(a) * r, z = Math.sin(a) * r, air = rnd() < 0.4 ? 2 + rnd() * 22 : 0, b = rnd() * 6.283, d = 1.5 + rnd() * 34, tx = x + Math.cos(b) * d, tz = z + Math.sin(b) * d; if (Math.hypot(tx, tz) > 128) continue;
      const y = floorAt(sim.H, x, z) + 0.05 + air, ty = floorAt(sim.H, tx, tz) + 0.08, eye = [x, y + 1.8, z], w = [tx - eye[0], ty - eye[1], tz - eye[2]], l = Math.hypot(...w); if (l > 38) continue;
      const u = w.map((v) => v / l), h = sim.world.castRay(new R.Ray({ x: eye[0], y: eye[1], z: eye[2] }, { x: u[0], y: u[1], z: u[2] }), l - 0.4, true, undefined, ((16 << 16) | (1 | 2 | 128 | 256)) >>> 0); if (h) continue; // not to be seen from there
      if (sim.world.intersectionWithShape({ x, y: y + 1, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(0.9), undefined, ((16 << 16) | (2 | 128 | 256)) >>> 0)) continue;
      order({ t: 'put', x, z, y }); go(3); p().vx = p().vy = p().vz = 0; const from = p().y, tap = rnd() < 0.3; n++; order({ t: 'hook', k: 'point', i: -1, x: tx, y: ty, z: tz, n: [0, 1, 0] }); let near = 99, at0 = 0, v = 0, high = -9, hit = 0, sank = 0;
      go(150, (k) => { if (tap && k === 5) order({ t: 'unhook' }); const q = p(), f = floorAt(sim.H, q.x, q.z), m = Math.hypot(q.x - tx, q.y - ty, q.z - tz); if (!at0) { near = Math.min(near, m); high = Math.max(high, q.y - Math.max(from, ty, f)); if (k > 3 && !K.hook) { at0 = k / 60; v = Math.hypot(q.vx, q.vz); hit = q.vy; } } sank = Math.min(sank, q.y - f); return at0 && k / 60 > at0 + 0.15; });
      sum.t += at0; sum.v += v; sum.high = Math.max(sum.high, high); if (near > 3 || !at0 || sank < -0.45 || high > 3.2 || hit < -14) bad.push(`(${x.toFixed(1)} ${air.toFixed(1)} ${z.toFixed(1)}) to ${tx.toFixed(1)} ${tz.toFixed(1)}, ${d.toFixed(0)} m: nearest ${near.toFixed(1)}, after ${at0.toFixed(2)} s, ${high.toFixed(1)} m up, ${v.toFixed(0)} m/s, down ${hit.toFixed(0)}, sank ${sank.toFixed(2)}`);
    }
    console.log(`${bad.length ? '!! ' : ''}the scarf on the ground: ${n - bad.length} of ${n} get there, ${(sum.t / n).toFixed(2)} s on the way, ${(sum.v / n).toFixed(1)} m/s on arrival, never more than ${sum.high.toFixed(1)} m up`); for (const b of bad.slice(0, 12)) console.log('  ' + b);
  },
  scarf() { // swinging, pulled along, on to a ball in the air, and somebody at the other end
    const p = () => sim.pl, I = sim.input, K = sim.skills, up = () => Object.assign(sim.pl.up, { hook: 1, dive: 1 });
    for (const [x, z, h, d, name] of [[-20, 68, 11, 12, 'high, near'], [-20, 68, 9, 20, 'far'], [-20, 68, 20, 9, 'steep'], [-20, 68, 0.4, 18, 'on the ground'], [-20, 68, 6, 6, 'low, near']]) {
      sim.reset(); up(); order({ t: 'put', x, z }); run(0.3); const y0 = p().y, at0 = { x: x + d, y: y0 + h, z }; order({ t: 'hook', k: 'point', ...at0 }); let top = y0, vm = 0, off = 0;
      const r = run(2.4, (k) => { I.mx = 1; top = Math.max(top, p().y); vm = Math.max(vm, Math.hypot(p().vx, p().vy, p().vz)); if (!off && k > 8 && !K.hook) off = k / 60; if (k === 66) order({ t: 'unhook' }); }); I.mx = 0;
      console.log(`${name}: ${off ? 'let go after ' + off.toFixed(2) + ' s' : 'still holding'}, up to ${(top - y0).toFixed(1)} m, ${vm.toFixed(1)} m/s at most, ${Math.hypot(p().x - x, p().z - z).toFixed(1)} m further`, JSON.stringify(r.ev));
    }
    sim.reset(); up(); order({ t: 'put', x: -20, z: 68 }); order({ t: 'foe', x: -4, z: 66 }); run(0.5); order({ t: 'hook', k: 'foe', id: sim.foes[0].id, x: sim.foes[0].x, y: sim.foes[0].y, z: sim.foes[0].z }); let near = 99, st = ''; const r1 = run(1.2, () => { const f = sim.foes[0]; if (f) { near = Math.min(near, Math.hypot(f.x - p().x, f.z - p().z)); st = f.state; } }); console.log(`a cinderling: pulled to ${near.toFixed(1)} m, ${st}, health ${p().hp}`, JSON.stringify(r1.ev));
    sim.reset(); up(); order({ t: 'put', x: -20, z: 68 }); run(0.2); order({ t: 'ball', kind: 0, r: 1.5, x: -20, y: p().y + 4, z: 64, vx: 6, vy: 9, vz: -20, hurled: 3 }); run(0.3); order({ t: 'hook', k: 'ball', id: sim.balls[0].id, x: 0, y: 0, z: 0 }); let when = 0, high = 0; const r2 = run(2, (k) => { if (!when && p().ride) { when = k / 60; high = p().y - heightAt(sim.H, p().x, p().z); } }); console.log(`a ball in flight: on it after ${when.toFixed(2)} s, ${high.toFixed(1)} m up, still on it ${!!p().ride}`, JSON.stringify(r2.ev));
    for (const [x, z, h, name] of [[-20, 68, 4, 'jump'], [-20, 68, 10, 'high'], [-20, 68, 24, 'very high'], [at('cottage').x, at('cottage').z, 16, 'cottage roof'], [at('barn').x, at('barn').z, 20, 'barn roof']]) {
      sim.reset(); up(); const y0 = heightAt(sim.H, x, z); order({ t: 'put', x, z, y: y0 + h }); run(0.05); for (let k = 0; k < 6; k++) order({ t: 'foe', x: x + Math.cos(k) * (1.5 + k * 0.8), z: z + Math.sin(k) * (1.5 + k * 0.8) }); order({ t: 'dive', x: x + 0.5, y: y0, z }); let hit = 0; const r = run(1.6, (k) => { if (!hit && k > 12 && !K.dive) hit = k / 60; });
      console.log(`dive, ${name}: down after ${hit.toFixed(2)} s, ends ${(p().y - y0).toFixed(1)} m over the old ground, ${sim.foes.filter((f) => f.state !== 'dead').length} of 6 left, loose ${sim.loose.length}`, JSON.stringify(r.ev));
    }
  },
  robe() { // a coat for one blow, a snowman for the crowd, a coal out of the air and back
    const p = () => sim.pl, K = sim.skills;
    sim.pl.god = false; Object.assign(sim.pl.up, { coat: 1, decoy: 1, catch: 1, heal: 0 }); order({ t: 'put', x: -20, z: 68 }); for (let k = 0; k < 3; k++) order({ t: 'foe', x: -20 + Math.cos(k * 2) * 2, z: 68 + Math.sin(k * 2) * 2 }); run(0.2); order({ t: 'hurt', d: 20, dx: 1, dz: 0, force: 7 }); let r = run(0.1); console.log(`coat: health ${p().hp}, frozen ${sim.foes.filter((f) => f.state === 'frozen').length} of 3`, JSON.stringify(r.ev)); run(1); order({ t: 'clearFoes' }); order({ t: 'hurt', d: 20, dx: 1, dz: 0, force: 7 }); run(0.1); const h1 = p().hp; run(9.2); order({ t: 'hurt', d: 20, dx: 1, dz: 0, force: 7 }); run(0.1); console.log(`  the next blow lands (${h1.toFixed(0)}), ten seconds later it holds again: ${p().hp.toFixed(0)}`);
    sim.reset(); Object.assign(sim.pl.up, { decoy: 1 }); order({ t: 'put', x: -20, z: 68 }); run(0.2); order({ t: 'decoy', yaw: 0 }); run(0.5); for (let k = 0; k < 8; k++) order({ t: 'foe', x: -20 + Math.cos(k * 0.785) * 12, z: 66 + Math.sin(k * 0.785) * 12 }); let left = 0, seen = []; r = run(9, (k) => { if (k < 90) { sim.input.mx = 1; } else sim.input.mx = 0; if (K.decoy) left = k / 60; if (k % 60 === 0) seen.push(K.decoy ? K.decoy.hp : '-'); }); console.log(`decoy: stood ${left.toFixed(1)} s, its health each second ${seen.join(' ')}, mine ${p().hp.toFixed(0)}, ${sim.foes.map((f) => f.state).join(' ')}`, JSON.stringify(r.ev));
    sim.reset(); Object.assign(sim.pl.up, { catch: 1 }); order({ t: 'put', x: -20, z: 68 }); order({ t: 'foe', x: -36, z: 68 }); run(0.3); const f = sim.foes[0]; order({ t: 'shot', kind: KIND.ember, r: 0.24, coal: 1, own: 2, from: f.id, life: 3, g: 0, x: -30, y: p().y + 0.9, z: 68, vx: 18, vy: 0, vz: 0 }); run(0.3); order({ t: 'catch', id: sim.shots[0]?.id }); r = run(0.1); console.log(`catch: health ${p().hp}, shots left ${sim.shots.length}`, JSON.stringify(r.ev));
    order({ t: 'shot', kind: KIND.fire, r: 0.45, dmg: 2.5, seek: f.id, x: p().x - 0.5, y: p().y + 1.4, z: p().z, vx: -26, vy: 10, vz: 26, g: 9 }); r = run(1.2); console.log(`  thrown back, badly aimed: ${f.state}`, JSON.stringify(r.ev));
    for (const curve of [0, 1]) { let n = 0; for (let k = 0; k < 12; k++) { sim.reset(); sim.hard = { ...sim.hard, dodge: 0 }; Object.assign(sim.pl.up, { curve }); order({ t: 'put', x: -20, z: 68 }); const a = k * 0.52; order({ t: 'foe', x: -20 + Math.cos(a) * 16, z: 68 + Math.sin(a) * 16 }); run(0.15); const q = sim.foes[0], w = [q.x - p().x, q.y + 0.4 - p().y - 1.4, q.z - p().z], l = Math.hypot(...w), m = 2.1 / l; order({ t: 'shot', kind: 0, r: 0.2, x: p().x, y: p().y + 1.4, z: p().z, vx: (w[0] / l - (w[2] / l) * m) * 44, vy: (w[1] / l) * 44 + 1.6, vz: (w[2] / l + (w[0] / l) * m) * 44, g: 9 }); if (run(0.7).ev.foeHit || q.state === 'dead') n++; } console.log(`thrown 2 m beside it, curveball ${curve ? 'on' : 'off'}: ${n} of 12 hit`); }
  },
  rider() { // the ball jumps, the mage turns on it, and what comes too close is swept away
    const p = () => sim.pl, I = sim.input, b = () => sim.balls[0];
    for (const r0 of [0.9, 1.6, 2.6]) for (const tricks of [0, 1, 2, 4]) {
      sim.reset(); Object.assign(sim.pl.up, { hop: 1, trick: 1 }); order({ t: 'put', x: -6, z: 74 }); run(0.2); order({ t: 'ball', kind: 0, r: r0, x: -6, y: heightAt(sim.H, -6, 74) + r0 + 0.1, z: 74, ride: true }); run(0.6); I.mx = 1; run(0.8); const r1 = b().r, v1 = Math.hypot(b().vx, b().vz); let high = 0, air = 0, late = 0; I.jump = 1;
      const r = run(2.7, (k) => { if (!b()) return; if (k > 1 && b().air > 0) { air++; high = Math.max(high, b().y - b().r - heightAt(sim.H, b().x, b().z)); } if (tricks < 4 ? k >= 10 && k < 10 + tricks * 30 && (k - 10) % 30 === 0 : k % 8 === 0) order({ t: 'trick', k: 1 }); }); I.mx = 0;
      console.log(`${r0} m, tricks asked ${tricks === 4 ? 'without end' : tricks}: ${high.toFixed(1)} m high, ${(air / 60).toFixed(2)} s in the air, ball ${r1.toFixed(2)} -> ${b() ? b().r.toFixed(2) : '-'} m, ${v1.toFixed(1)} -> ${b() ? Math.hypot(b().vx, b().vz).toFixed(1) : '-'} m/s, still on it ${!!p().ride}`, ['ballHop', 'trick', 'tricked', 'trickLand', 'trickFail', 'dismount', 'thump'].map((e) => `${e} ${r.ev[e] || 0}`).join(' '));
    }
    for (const guard of [0, 1]) { sim.reset(); sim.pl.god = false; Object.assign(sim.pl.up, { guard }); order({ t: 'put', x: -6, z: 70 }); run(0.1); order({ t: 'ball', kind: 0, r: 2, x: -6, y: heightAt(sim.H, -6, 70) + 2.1, z: 70, ride: true }); for (let k = 0; k < 8; k++) order({ t: 'foe', x: -6 + Math.cos(k * 0.785) * 13, z: 70 + Math.sin(k * 0.785) * 13 }); let off = 0; const r = run(14, (k) => { if (!sim.pl.ride && !off && k > 5) off = k / 60; }); console.log(`sitting still with eight about, shield ${guard ? 'on' : 'off'}: off after ${off.toFixed(1)} s, health ${p().hp.toFixed(0)}, climbed ${r.ev.foeClimb || 0}, swept off ${r.ev.guard || 0}, left ${sim.foes.length}`); }
  },
  ground() {
    let worst = 0;
    for (let k = 0; k < 400; k++) {
      const x = Math.sin(k * 12.9) * 120, z = Math.cos(k * 7.1) * 120;
      const h = sim.world.castRay(new R.Ray({ x, y: 200, z }, { x: 0, y: -1, z: 0 }), 400, true, undefined, ((1 << 16) | 1) >>> 0);
      if (!h) { console.log('  no ground at', x, z); continue; }
      worst = Math.max(worst, Math.abs(200 - h.timeOfImpact - Math.max(heightAt(sim.H, x, z), -1.55)));
    }
    console.log(`ground collider is within ${worst.toFixed(3)} m of the drawn ground (or the ice over it)`);
  },
  firstroll() {
    order({ t: 'ball', kind: 0, r: 0.8, x: -6, y: 17.5, z: 78, vx: -1.2, vy: 1, vz: -11 });
    let log = [];
    const r = run(9, (k) => { const b = sim.balls[0]; if (b && k % 60 === 0) log.push(`${b.x.toFixed(0)},${b.z.toFixed(0)} r${b.r.toFixed(1)} v${Math.hypot(b.vx, b.vz).toFixed(0)}`); });
    show('first ball down the hill', r);
    console.log('  ' + log.join(' | '), '\n  ' + down('cottage'));
  },
  smash() {
    // A big ball straight at the cottage's front: it should go through, not bounce.
    const s = at('cottage');
    for (const R0 of (process.env.R0 || '1.2 2 3').split(' ').map(Number)) {
      sim.reset(); sim.queue = null; run(0.2);
      order({ t: 'ball', kind: 0, r: R0, max: 6, ...aim(free(s.x + 1, s.y + R0, s.z + 17, R0), [s.x + 1, s.y + R0 + 0.4, s.z], 18) });
      const log = [];
      const r = run(4, (k) => { const b = sim.balls[0]; if (b && k % 20 === 0) log.push(`${(b.z - s.z).toFixed(0)}:${Math.hypot(b.vx, b.vz).toFixed(0)}`); });
      show('ball r ' + R0 + ' at the cottage', r);
      console.log('  distance:speed ' + log.join(' ') + '\n  ' + down('cottage'));
    }
  },
  taps() {
    const s = at('tower');
    let fell = 0;
    const r = run(12, (k) => { if (k % 9 === 0 && !fell) order({ t: 'shot', kind: 0, r: 0.2, x: s.x + 18, y: s.y + 3, z: s.z + 2, vx: -40, vy: 2 + Math.sin(k) * 3, vz: -3 + Math.cos(k * 3) * 3, dmg: 1 }); if (!fell && sim.structState[s.id].down > s.count * 0.5) fell = k / 9; });
    show('small throws at the tower', r);
    console.log('  ' + down('tower') + `, came down after ${fell.toFixed(0)} throws`);
  },
  topple() {
    const s = at('tower');
    for (let k = 0; k < 3; k++) order({ t: 'ball', kind: 0, r: 1.8, x: s.x + 22, y: s.y + 2.5, z: s.z + (k - 1) * 2.5, vx: -21, vy: 2, vz: 0 });
    let first = 0;
    const r = run(9, (k) => { if (!first && sim.structState[s.id].down > s.count * 0.7) first = k / 60; });
    show('three big ones at the tower', r);
    console.log('  ' + down('tower') + `, mostly down after ${first.toFixed(1)} s`);
  },
  comet() {
    const s = at('keep');
    order({ t: 'sky', kind: KIND.comet, x: s.x, z: s.z - 4 });
    const r = run(8);
    show('comet on the keep', r);
    console.log('  ' + down('keep'));
  },
  moon() {
    const s = at('abbey');
    order({ t: 'sky', kind: KIND.moon, x: s.x, z: s.z });
    const r = run(9);
    show('moon on the abbey', r);
    console.log('  ' + down('abbey'));
  },
  frost() {
    const s = at('mill');
    order({ t: 'zero', x: s.x, y: s.y + 4, z: s.z, r: 14 });
    run(0.5);
    order({ t: 'shot', kind: 0, r: 0.25, x: s.x, y: s.y + 2, z: s.z + 14, vx: 0, vy: 1, vz: -40, dmg: 2 });
    const r = run(5);
    show('freeze the mill, one tap', r);
    console.log('  ' + down('mill'));
  },
  well() {
    const s = at('barn');
    order({ t: 'shot', kind: KIND.hole, r: 0.5, dmg: 1, ...aim(free(s.x - 2, s.y + 3, s.z + 14, 0.5), [s.x, s.y + 3, s.z], 30) });
    const r = run(7);
    show('snowhole at the barn', r);
    console.log('  ' + down('barn'));
  },
  fire() {
    const s = at('barn');
    order({ t: 'ball', kind: KIND.fire, r: 0.9, ...aim(free(s.x - 2, s.y + 4, s.z + 14, 0.9), [s.x, s.y + 3, s.z], 24) });
    const r = run(8);
    show('cinderball at the barn', r);
    console.log('  ' + down('barn'));
  },
  merges() {
    const s = at('cottage');
    order({ t: 'shot', kind: KIND.shock, r: 0.4, dmg: 1, ...aim(free(s.x + 1, s.y + 2, s.z + 14, 0.4), [s.x + 1, s.y + 2, s.z], 34) });
    const a = run(3);
    show('thermal shock', a);
    console.log('  ' + down('cottage'));
    const m = at('mill');
    order({ t: 'shot', kind: KIND.frostfire, r: 0.4, dmg: 1, ...aim(free(m.x, m.y + 2, m.z + 14, 0.4), [m.x, m.y + 3, m.z], 34) });
    const b = run(6);
    show('frostfire', b);
    console.log('  ' + down('mill'));
  },
  glacier() {
    const s = at('cottage');
    order({ t: 'shot', kind: KIND.glacier, r: 0.5, dmg: 1, ...aim(free(s.x + 1, s.y + 2, s.z + 14, 0.5), [s.x + 1, s.y + 1.5, s.z], 30) });
    let where = '';
    const r = run(4, () => { for (const e of sim.ev || []) if (e.e === 'glacier') where = e.p.map((v) => v.toFixed(1)).join(' '); });
    console.log('  came up at', where, 'cottage at', s.x, s.y.toFixed(1), s.z);
    show('glacier under the cottage', r);
    console.log('  ' + down('cottage'), 'spikes', sim.st.filter((q) => q === ST.ICE).length);
  },
  time() {
    const s = at('cottage');
    order({ t: 'ball', kind: 0, r: 1.6, ...aim(free(s.x + 1, s.y + 2, s.z + 15, 1.6), [s.x + 1, s.y + 2, s.z], 20) });
    run(1.4);
    order({ t: 'stop', sec: 3 });
    const a = run(2.5, (k) => { if (k % 5 === 0) order({ t: 'shot', kind: 0, r: 0.3, x: s.x + 8, y: s.y + 2, z: s.z + 12, vx: -20, vy: 0, vz: -30, dmg: 1.5 }); });
    show('time held', a);
    const hung = sim.shots.length;
    const b = run(3);
    show('time let go', b);
    console.log(`  ${hung} balls hung in the air; ` + down('cottage'));
    order({ t: 'rewind', sec: 8 });
    const c = run(3);
    show('rewind', c);
    console.log('  ' + down('cottage'), 'loose', sim.loose.length, 'gone', sim.st.slice(0, sim.w.nBlocks).filter((q) => q === ST.GONE).length);
  },
  held() { // time held: what flies may never jump in the picture, and afterwards it lands where it would have landed
    const x0 = -6, z0 = 82, y0 = heightAt(sim.H, x0, z0) + 2, W = (v, up) => ({ vx: 0.35 * v, vy: up, vz: -0.94 * v });
    const kinds = [['small', (w) => ({ t: 'shot', kind: 0, r: 0.25, x: x0, y: y0, z: z0, ...w, g: 9 })], ['icicle', (w) => ({ t: 'shot', kind: 1, r: 0.2, x: x0, y: y0, z: z0, ...w, g: 4 })], ['big snow', (w) => ({ t: 'ball', kind: 0, r: 1.2, x: x0, y: y0 + 1, z: z0, ...w, hurled: 3 })], ['big fire', (w) => ({ t: 'ball', kind: 2, r: 0.9, x: x0, y: y0 + 1, z: z0, ...w, hurled: 3 })], ['black hole', (w) => ({ t: 'ball', kind: 5, r: 0.9, x: x0, y: y0 + 1, z: z0, ...w, hurled: 3 })]];
    for (const [name, make] of kinds) {
      const line = [];
      // when: the throw, stop: when time stops, go: when it goes on again, in steps
      for (const [how, when, stop, go] of [['free', 5, 0, 0], ['held in flight', 5, 20, 90], ['thrown while held', 40, 10, 130]]) {
        sim.reset(); sim.pl.god = true; order({ t: 'put', x: x0, z: z0 + 3 }); run(0.2); let id = 0, was = null, jump = 0, jt = 0, last = null, end = null, flew = 0, hung = 0;
        for (let k = 0; k < 420 && !end; k++) {
          if (k === when) order(make(W(24, 7))); if (stop && k === stop) order({ t: 'stop', sec: 9 }); if (go && k === go) order({ t: 'go' });
          const o = sim.step(), B = o.balls; let q = null; for (let j = 0; j < B.length; j += 16) if (id ? B[j] === id : k >= when) { q = B.subarray(j, j + 16); id = B[j]; break; }
          if (q && was) { const d = Math.hypot(q[1] - was[1], q[2] - was[2], q[3] - was[3]), sp = Math.max(Math.hypot(q[9], q[10], q[11]), Math.hypot(was[9], was[10], was[11])), e = d / (sp / 60 + 0.03); if (e > jump) { jump = e; jt = k; } if (d > 1e-3) flew++; else hung++; }
          if (q) { last = [q[1], q[2], q[3]]; if (q[13] && !q[14] === false && q[2] - heightAt(sim.H, q[1], q[3]) < q[8] + 0.12) end = last; } else if (id) end = last; was = q && q.slice();
        }
        line.push(`${how}: ${end ? end.map((v) => v.toFixed(1)).join(' ') : 'never came down'}, moved ${flew} steps, hung ${hung}, biggest step ${jump.toFixed(2)}x its speed (step ${jt})`);
      }
      console.log('  ' + name.padEnd(11) + line.join('\n             '));
    }
  },
  onball() { // riding is no armour: eight cinderlings against somebody who sits still, rolls in circles, or swerves
    for (const [name, steer] of [['sits', () => [0, 0]], ['circles', (t) => [Math.cos(t * 0.8), Math.sin(t * 0.8)]], ['swerves', (t) => (t % 1.6 < 0.8 ? [1, 0.25] : [-1, 0.25])]]) for (const r0 of [1.2, 2.8]) {
      sim.reset(); sim.pl.god = false; order({ t: 'put', x: -6, z: 70 }); run(0.1);
      order({ t: 'ball', kind: 0, r: r0, x: -6, y: heightAt(sim.H, -6, 70) + r0 + 0.1, z: 70, ride: true });
      for (let k = 0; k < 8; k++) order({ t: 'foe', x: -6 + Math.cos(k * 0.785) * 13, z: 70 + Math.sin(k * 0.785) * 13 });
      let off = 0, gone = 0, last = r0, log = [];
      const b0 = () => sim.balls[0], R0 = run(14, (k) => { const [x, z] = steer(k / 60); sim.input.mx = x; sim.input.mz = z; const b = b0(); if (b) last = b.r; else if (!gone && k > 5) gone = k / 60; if (!sim.pl.ride && !off && k > 5) off = k / 60; if (k % 120 === 0) log.push(`${sim.pl.hp.toFixed(0)}/${b ? b.r.toFixed(1) : '-'}`); });
      sim.input.mx = sim.input.mz = 0; const e = R0.ev;
      console.log(`${name}, ball ${r0}: health/ball every 2 s ${log.join(' ')} | off after ${off.toFixed(1)} s, ball gone ${gone.toFixed(1)} s, climbed ${e.foeClimb || 0}, spat ${e.foeSpit || 0}, hurt ${e.hurt || 0}, rolled up ${e.foeStuck || 0}`);
    }
  },
  debris() { const max0 = sim.maxLoose; // nothing that can be seen may be without a body
    const s = at('cottage');
    for (let k = 0; k < 3; k++) order({ t: 'ball', kind: 0, r: 2, x: s.x + (k - 1) * 4, y: s.y + 4, z: s.z + 17, vx: 0, vy: 0, vz: -20, max: 6 });
    const bad = () => { let n = 0; for (let i = 0; i < sim.n; i++) { const st = sim.st[i]; if ((st === ST.LOOSE && !sim.body[i]) || (!sim.back && st === ST.GHOST)) n++; } return n; };
    const seen = []; for (const sec of [5, 9]) { run(3); order({ t: 'max', n: 40 }); const was = sim.loose.length; let k = 0; while (k++ < 80 && sim.loose.length > was - 20) run(0.1); const n = was - sim.loose.length; order({ t: 'rewind', sec }); run(6); order({ t: 'max', n: 900 }); seen.push(`${n} taken away, then ${bad()} without a body`); order({ t: 'blast', x: s.x, y: s.y + 2, z: s.z, r: 9, power: 9 }); }
    sim.maxLoose = max0; console.log((bad() ? '!! ' : '') + 'rewound twice: ' + seen.join('; '));
  },
  deep() { // nothing may lie stuck in the ground: rubble, then craters and a moon right beside it, then another round
    // As one sees it: the whole piece under the snow line, not its body under the ground of the physics (sim.deep).
    const shown = (i) => { const F = sim.fit, o = i * 3, was = F.slice(o, o + 3), k = sim.w.shape[i] >= 40 ? 0.62 : 0.95; for (let e = 0; e < 3; e++) F[o + e] = sim.w.half[o + e] * k; sim.sheet = (x, z) => floorAt(sim.H, x, z); const d = sim.deep(i); delete sim.sheet; F.set(was, o); return d; };
    const look = (name) => { const l = sim.loose.filter((i) => sim.restT[i] > 0.2 || sim.body[i].isSleeping()), d = l.map((i) => [shown(i), i]).sort((a, b) => b[0] - a[0]), n = (v) => d.filter((q) => q[0] > v).length, big = d.filter(([, i]) => sim.big[i] > 0.4);
      console.log(`  ${name}: ${l.length} at rest of ${sim.loose.length}; deeper than 0.15 m ${n(0.15)}, 0.25 ${n(0.25)}, 0.4 ${n(0.4)}, 0.6 ${n(0.6)}; the large ones over 0.25: ${big.filter((q) => q[0] > 0.25).length} of ${big.length}; whole slabs in it ${sim.chunks.filter((c) => !c.dead && c.still > 0.3 && c.ids.some((i) => shown(i) > 0.4)).length}; worst ${d.slice(0, 5).map(([v, i]) => `${v.toFixed(2)} (${MATN[sim.w.mat[i]]}, ${(sim.big[i] * 2).toFixed(1)} m, shape ${sim.w.shape[i]})`).join(', ')}`); };
    for (const n of ['cottage', 'abbey', 'keep']) {
      const s = at(n); if (!s) continue; sim.reset(); order({ t: 'put', x: s.x + 60, z: s.z }); run(0.1);
      for (let k = 0; k < 5; k++) order({ t: 'ball', kind: 0, r: 2.2, x: s.x + (k - 2) * 4, y: s.y + 4 + (k % 3) * 3, z: s.z + 20, vx: 0, vy: 0, vz: -26, max: 6 });
      run(9); look(n + ', thrown at'); for (let k = 0; k < 6; k++) order({ t: 'shot', kind: 2, r: 0.7, x: s.x + (k - 2.5) * 4, y: s.y + 12, z: s.z + 10 + (k % 2) * 5, vx: 0, vy: -20, vz: -4, dmg: 2 }); run(7); look(n + ', craters beside it');
      order({ t: 'sky', kind: 6, x: s.x + 4, z: s.z + 13, dx: 0.3, dz: -0.9, dmg: 1 }); run(12); look(n + ', the moon on it');
    }
  },
  foes() {
    for (let k = 0; k < 12; k++) order({ t: 'foe', x: -6 + Math.cos(k) * 12, z: 82 + Math.sin(k) * 12 });
    const r = run(6);
    show('twelve cinderlings', r);
    console.log(`  mage health ${sim.pl.hp.toFixed(0)}, ` + sim.foes.map((f) => f.state).join(' '));
  },
  elements() { // what one ball of each does to eight and to fourteen of them, and that nothing burns or panics for ever
    for (const [name, kind, then] of [['fire', KIND.fire], ['ice, then a tap', KIND.ice, 1], ['fire and ice', KIND.shock], ['frostfire', KIND.frostfire]]) for (const n of [8, 14]) {
      sim.reset(); const x = -20, z = 49, y = heightAt(sim.H, x, z); order({ t: 'put', x, z: 68 }); run(0.1); order({ t: 'clearFoes' });
      for (let i = 0; i < n; i++) { const a = i * 2.4, r = 1 + Math.sqrt(i) * 1.1; order({ t: 'foe', x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }); }
      run(0.4); const alive = () => sim.foes.filter((f) => f.state !== 'dead'); order({ t: 'ball', kind, r: 1.5, x, y: y + 7, z: z + 6, vx: 0, vy: -20, vz: -20, dmg: 1, hurled: 3 }); let odd = 0; const each = () => { for (const f of alive()) if (f.doom) odd = Math.max(odd, f.t); };
      run(1.8, each); const f = then && alive().find((q) => q.state === 'frozen'); if (f) order({ t: 'shot', kind: 0, r: 0.2, x: f.x, y: f.y + 4, z: f.z, vx: 0, vy: -40, vz: 0 });
      run(6, each); const left = alive(), stuck = left.filter((q) => q.doom).length + sim.patches.length;
      console.log(`${name}: ${n - left.length} of ${n}, longest burning ${odd.toFixed(1)} s, left burning ${stuck}${n - left.length < n * 0.7 || stuck ? '   <-- wrong' : ''}`);
    }
    sim.reset(); order({ t: 'put', x: -20, z: 68 }); for (let i = 0; i < 8; i++) order({ t: 'foe', x: -23 + i, z: 49 }); run(0.4); order({ t: 'ball', kind: KIND.fire, r: 1.5, x: -20, y: heightAt(sim.H, -20, 49) + 4, z: 50, vx: 0, vy: -20, vz: -4, dmg: 1 });
    run(1); order({ t: 'rewind' }); run(6); console.log(`time runs back over the fire: patches ${sim.patches.length}, burning ${sim.foes.filter((f) => f.state !== 'dead' && f.doom).length}, standing ${sim.foes.filter((f) => f.state !== 'dead').length}`);
  },
  avalanche() {
    order({ t: 'avalanche', x: -10, z: 40, dx: -0.3, dz: -0.95, dmg: 1 });
    const r = run(7);
    show('avalanche', r);
    console.log('  ' + down('cottage'));
  },
};
const pick = process.argv.slice(2);
for (const n of pick.length ? pick : Object.keys(scenes)) { sim.reset(); sim.queue = null; sim.pl.god = n !== 'foes'; run(0.2); scenes[n](); }
