// What the great wave of the last blow does to the village: it runs outwards from the middle and takes with it whatever it
// reaches, nearest first. Every building is cut into rooms, and each room is blown out from its inner side at the very moment
// the wave is there: walls outwards, roofs upwards and a breath later. Round the mage it parts.
import { clamp01, lerp } from '../core/util.js';
import { heightAt } from '../world/height.js';

const ROOM = 5.6, HIGH = 5.2;   // metres, how big one of these pieces is: across, and upwards
const CLIMB = 34;               // m/s, how fast it goes up a wall
const CALM = 7.5, LANE = 5;     // round the mage it is weaker, and nothing flies along the lane he stands in
const CORE = 4.7;               // m, the heart of a room bursts into ice at once; only what is round it flies, or the simulation could not keep up

export function ruin(g, at, R, V, from = 0) {
  const W = g.world, H = g.impacts, st = g.blocks.state, P = W.rest, me = g.pl, l = [];

  // What still stands, room by room.
  for (const s of W.structs) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9; const rooms = new Map(), own = [];
    for (let i = s.first; i < s.first + s.count; i++) if (st[i] === 0) { const o = i * 7; own.push(o); x0 = Math.min(x0, P[o]); x1 = Math.max(x1, P[o]); z0 = Math.min(z0, P[o + 2]); z1 = Math.max(z1, P[o + 2]); y0 = Math.min(y0, P[o + 1]); }
    if (!own.length) continue;
    const nx = Math.max(1, Math.round((x1 - x0) / ROOM)), nz = Math.max(1, Math.round((z1 - z0) / ROOM)), big = s.count > 60;
    for (const o of own) {
      const a = Math.min(nx - 1, Math.floor(((P[o] - x0) / (x1 - x0 + 0.01)) * nx)), b = Math.min(nz - 1, Math.floor(((P[o + 2] - z0) / (z1 - z0 + 0.01)) * nz)), c = Math.floor((P[o + 1] - y0) / HIGH), k = a + b * 50 + c * 2500;
      const q = rooms.get(k) || { x: 0, y: 0, z: 0, n: 0, up: c, big }; q.x += P[o]; q.y += P[o + 1]; q.z += P[o + 2]; q.n++; rooms.set(k, q);
    }
    for (const q of rooms.values()) { q.x /= q.n; q.y /= q.n; q.z /= q.n; if (q.n > 3 || !big) l.push(q); }
  }
  // The trees, those close together at one blow.
  W.trees.forEach((t, j) => {
    if (st[W.firstTree + j] !== 0) return;
    const q = l.find((q) => q.tree && Math.hypot(q.x - t.x, q.z - t.z) < 3.5); if (q) { q.n++; return; }
    l.push({ x: t.x, y: t.y + 3.4 * t.s, z: t.z, n: 1, up: 0, tree: true });
  });

  for (const q of l) { q.d = Math.hypot(q.x - at[0], q.z - at[2]); }
  const due = l.filter((q) => q.d < R).sort((a, b) => a.d - b.d); let homes = 0; const seen = [];
  for (const q of due) {
    const d = Math.max(q.d, 0.5), ux = (q.x - at[0]) / d, uz = (q.z - at[2]) / d;
    H.later(Math.max(0, d - from) / V + (q.up * HIGH) / CLIMB, () => {
      // Away from the middle, and past the mage on the side it is on.
      let dx = ux, dz = uz; const mx = me.x - q.x, mz = me.z - q.z, near = Math.hypot(mx, mz), along = mx * ux + mz * uz, side = mx * uz - mz * ux;
      if (along > -2 && along < 34 && Math.abs(side) < LANE) { const k = (side > 0 ? -1 : 1) * 1.5 * (1 - Math.abs(side) / LANE); dx += uz * k; dz -= ux * k; const n = Math.hypot(dx, dz); dx /= n; dz /= n; }
      const calm = lerp(0.35, 1, clamp01((near - 3) / (CALM - 3))), far = lerp(1, 0.72, d / R);
      if (q.tree) { if (near > 3) g.physics.send({ t: 'blast', x: q.x - ux * 2, y: q.y - 1.6, z: q.z - uz * 2, r: 6.5, power: 13 * calm, dir: [dx * 0.9, 0.42, dz * 0.9], max: 4, up: 0.3, noFoes: true, boss: 0 }); return; }
      const lift = q.up ? 0.62 : 0.4, back = q.big ? 2.4 : 1.2, dir = [dx * 0.85, lift, dz * 0.85];
      if (q.big) g.physics.send({ t: 'blast', x: q.x - ux * 0.8, y: q.y - 0.3, z: q.z - uz * 0.8, r: CORE, power: 6, freeze: true, noFoes: true, boss: 0 });
      g.physics.send({ t: 'blast', x: q.x - ux * back, y: q.y - (q.up ? 2.2 : 1.1), z: q.z - uz * back, r: q.big ? 9.5 : 4.4, power: (q.big ? 20 : 9) * calm * far, dir, max: q.big ? 26 : Math.ceil(q.n * 0.5), up: 0.35, dust: q.big, noFoes: true, boss: 0 });
      if (q.up === 0 && q.big && near > 3) H.spout([q.x - ux * 2, heightAt(W.H, q.x, q.z) + 0.6, q.z - uz * 2], 9, 13, 0.26, { d: [ux * 1.2, 0.3, uz * 1.2] });
    });
    // The first room of every house: the ground jumps, and the two nearest throw up a wave of their own.
    if (q.big && !seen.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 13)) {
      seen.push(q); const n = homes++;
      H.later(Math.max(0, d - from) / V, () => { g.camera.add(lerp(0.4, 0.2, clamp01(d / R))); if (n < 2) H.surge([q.x, heightAt(W.H, q.x, q.z), q.z], { from: 3, R: 13, h: 1.7, T: 0.9, n: 150 }); });
    }
  }
  return due.length;
}
