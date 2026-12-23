// What a moving picture is made with. Runs inside the test build; every scene gets these.
const g = sm, G = T.G, ids = window.CLIP_IDS, EVERY = window.CLIP_EVERY, SIZE = window.CLIP_SIZE, said = [];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), run = (sec) => T.run(sec);
const key = (...k) => { g.input.keys.clear(); for (const q of k) g.input.keys.add(q); }, look = (y, p = -0.08) => { g.camera.yaw = y; g.camera.pitch = p; };
const J = () => { g.move.jump = 1; }, D = () => { g.move.dash = 1; }, E = () => { g.move.ride = 1; }, send = (o) => g.physics.send(o);
const ease = (t) => t * t * (3 - 2 * t), place = (n) => g.world.structs.find((s) => s.name === n);
// Looks at a point from where the camera is (called twice in a row, because the camera moves with it).
const aimOf = (x, y, z) => { const e = g.engine.cam.position, dx = x - e.x, dy = y - e.y, dz = z - e.z; look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))); };
const foe = (x, z, vy = 0) => send({ t: 'foe', x, z, vy }), ball = (kind, r, a, v, o = {}) => send({ t: 'ball', kind, r, x: a[0], y: a[1], z: a[2], vx: v[0], vy: v[1], vz: v[2], dmg: 1, ...o });
const small = (kind, r, a, v, o = {}) => send({ t: 'shot', kind, r, x: a[0], y: a[1], z: a[2], vx: v[0], vy: v[1], vz: v[2], dmg: 1, g: 5, ...o });

// Everything back in its place, and the mage somewhere. off: [right, up, forwards] keeps the mage out of the way of a picture.
async function at(x, z, yaw = 0, o = {}) {
  if (!o.keep) g.restart(); await run(0.4); key(); g.spells.drop(); g.script = null; send({ t: 'put', x, z, y: o.y }); send({ t: 'revive' }); send({ t: 'god', on: o.god ?? true }); look(yaw, o.pitch ?? -0.08); g.mage.yaw = yaw + Math.PI; g.fly = false; g.camera.mix = 0; g.camera.free = null;
  if (o.before) { await run(0.1); await o.before(); } if (o.wait !== 0) await run(o.wait ?? 0.5);
}
// A camera: {eye, look} from the ground at x and z up, {off, aim, yaw, stay} beside the mage, or a function of the seconds.
// to: where the eye has got to at the end; look2: what it looks at then.
function camera(c, sec) {
  if (!c) return null; if (typeof c === 'function') return c;
  if (c.eye) { const up = (p) => [p[0], G(p[0], p[2]) + p[1], p[2]], a = c.raw ? c.eye : up(c.eye), b = c.to ? (c.raw ? c.to : up(c.to)) : a, l = c.raw ? c.look : up(c.look), m = c.look2 ? (c.raw ? c.look2 : up(c.look2)) : l; return (t) => { const k = ease(Math.min(t / sec, 1)); return [a.map((v, i) => v + (b[i] - v) * k), l.map((v, i) => v + (m[i] - v) * k)]; }; }
  const s = { x: g.pl.x, y: g.pl.y, z: g.pl.z }, y0 = c.yaw ?? g.camera.yaw; let e = null, q = null;
  return (t) => {
    const p = c.stay ? s : g.pl, k = c.to ? ease(Math.min(t / sec, 1)) : 0, off = c.off.map((v, i) => v + ((c.to?.[i] ?? v) - v) * k), y = c.turn ? g.camera.yaw : y0, fx = -Math.sin(y), fz = -Math.cos(y), ex = p.x - fz * off[0] + fx * off[2], ez = p.z + fx * off[0] + fz * off[2], a = c.lead ?? 0;
    const E1 = [ex, Math.max((c.flat ? s.y : p.y) + off[1], G(ex, ez) + 0.3), ez], Q1 = [g.pl.x + fx * a, (c.level ? s.y : g.pl.y) + (c.aim ?? 1), g.pl.z + fz * a], f = c.soft ?? 1; e = e ? e.map((v, i) => v + (E1[i] - v) * f) : E1; q = q ? q.map((v, i) => v + (Q1[i] - v) * f) : Q1; return [e, q];
  };
}
let part = 0, name = '';
// Films a piece. todo: { second: what happens then }. slow: 2 shows it at half speed.
async function shot(sec, cam, todo = {}, fov) {
  const t0 = g.time, l = Object.entries(todo).map(([t, f]) => [+t, f]).sort((a, b) => a[0] - b[0]); g.script = () => { while (l.length && g.time - t0 >= l[0][0]) l.shift()[1](); };
  const c = camera(cam, sec); if (!c) g.fly = false; await g.film(`${name}_${'abcdef'[part++]}`, sec, Math.max(1, EVERY / (cam?.slow || 1)), c, null, fov || cam?.fov || 50, SIZE); g.script = null; if (!cam) g.fly = false;
}
// The same without pictures.
async function off(sec, todo = {}) { const t0 = g.time, l = Object.entries(todo).map(([t, f]) => [+t, f]).sort((a, b) => a[0] - b[0]); g.script = () => { while (l.length && g.time - t0 >= l[0][0]) l.shift()[1](); }; await run(sec); g.script = null; }
// The mage makes a spell and throws it: the last part of the making, then the throw.
async function make(id, o = {}) {
  const hold = o.hold ?? 1.9, sec = o.sec ?? 1.15, lead = o.lead ?? 0.78; await at(o.x ?? -20, o.z ?? 68, o.yaw ?? 0, { pitch: o.pitch ?? 0.04, wait: 0.3 });
  g.spells.slots = [id]; g.spells.pick = 0; for (const q in g.spells.cd) g.spells.cd[q] = 0; id ? g.spells.right() : g.spells.left(); await off(hold - lead);
  await shot(sec, { off: [-4.4, 1.5, 4.4], aim: 2.95, yaw: o.yaw ?? 0, stay: 1, fov: 54, ...(o.cam || {}) }, { [lead]: () => (id ? g.spells.rightUp() : g.spells.leftUp()), [lead + 0.12]: () => g.spells.carry.toss(o.power ?? 3) }); g.spells.drop?.();
}
// What stands next to a wall and can run along it (along 1) or up it (0): [x, z, yaw].
function wallAt(n, a, along) {
  const s = place(n), dx = Math.sin(a + s.yaw), dz = Math.cos(a + s.yaw), R0 = n === 'keep' ? 34 : 16, x = s.x + dx * R0, z = s.z + dz * R0, y = G(s.x + dx * 9, s.z + dz * 9) + 1.6, h = g.sight.cast(x, y, z, -dx, 0, -dz, R0, 0, true), t = h.t, far = along ? 1.5 : 3.4, back = along ? 3 : 0, k = along ? 0.86 : 0, mx = -dx * (along ? 0.5 : 1) - dz * k, mz = -dz * (along ? 0.5 : 1) + dx * k;
  return [x - dx * (t - far) + dz * back, z - dz * (t - far) - dx * back, Math.atan2(-mx, -mz)];
}
// A ball to ride, right in front of the mage, and the mage on top of it.
const mount = (r) => async () => { const p = g.pl, y = g.camera.yaw, d = r + 1.6, x = p.x - Math.sin(y) * d, z = p.z - Math.cos(y) * d; ball(0, r, [x, G(x, z) + r + 0.2, z], [0, 0, 0]); await run(0.6); E(); await run(0.9); };
const KIND = { snow: 0, ice: 1, fire: 2, shock: 3, frostfire: 4, hole: 5, moon: 6, comet: 7, ember: 8, glacier: 9, zero: 10, time: 11 };
// A ball comes in and hits [x, z]. from: where it comes from, seen from there; v: how fast.
const come = (kind, r, [x, z], o = {}) => { const y = o.y ?? G(x, z) + (o.up ?? 1.5), d = o.from || [0, 7, 11], a = [x + d[0], y + d[1], z + d[2]], L = Math.hypot(...d), v = o.v ?? 26, T0 = L / v; ball(kind, r, a, [-d[0] / T0, -d[1] / T0 + 6.5 * T0, -d[2] / T0], o.more); };
// A place to stand and look at [x, z] from: d metres away, h up, on the sunny side and with nothing but air in between.
function stand(x, z, d, h = 3, up = 3) {
  let b = null; const trees = g.world.trees;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * 6.2832, ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d; if (Math.hypot(ex, ez) > 150) continue; const ey = G(ex, ez) + h, ty = G(x, z) + up; let m = 9;
    for (let t = 0.04; t < 0.97; t += 0.04) m = Math.min(m, ey + (ty - ey) * t - G(ex + (x - ex) * t, ez + (z - ez) * t));
    for (const q of trees) { const u = ((q.x - ex) * (x - ex) + (q.z - ez) * (z - ez)) / (d * d); if (u > -0.05 && u < 0.9) m = Math.min(m, Math.hypot(q.x - ex - (x - ex) * u, q.z - ez - (z - ez) * u) - 2.4); }
    for (const s of g.world.structs) if (Math.hypot(s.x - x, s.z - z) > 6 && Math.hypot(s.x - ex, s.z - ez) < 14) m = Math.min(m, -3);
    const facing = ((x - ex) * -0.761 + (z - ez) * -0.595) / d, s = Math.min(m, 2.5) - Math.max(facing, -0.2) * 3.2; if (!b || s > b.s) b = { s, m, a, e: [ex, h, ez], c: [Math.cos(a), Math.sin(a)] };
  }
  return b;
}
// A ball flies into [x, z] past the camera, from the left (side 1) or from the right (-1).
async function strike(kind, r, [x, z], o = {}) {
  const q = o.eye ? { e: o.eye, c: [(o.eye[0] - x), (o.eye[2] - z)].map((v) => v / Math.hypot(o.eye[0] - x, o.eye[2] - z)), m: 0 } : stand(x, z, o.d ?? 20, o.h ?? 3.2), [cx, cz] = q.c, s = o.side ?? 1, sx = -cz * s, sz = cx * s; said.push(`${name} eye ${q.e.map((v) => v.toFixed(1))} clear ${q.m.toFixed(1)}`);
  const n = o.near ?? 0.45, w = Math.sqrt(1 - n * n), R = o.R ?? 15, from = [(sx * w + cx * n) * R, o.rise ?? 5, (sz * w + cz * n) * R];
  const L = o.look || [x, o.lh ?? 2.6, z], push = o.push ?? 1.6; if (o.first) await o.first(q);
  await shot(o.sec ?? 2.1, { eye: q.e, look: L, to: o.to || [q.e[0] - cx * push, q.e[1], q.e[2] - cz * push], look2: o.look2, fov: o.fov ?? 52 }, { 0.02: () => come(kind, r, [x + (o.ax ?? 0), z + (o.az ?? 0)], { from, v: o.v ?? 30, up: o.up, more: o.more }), ...(o.todo || {}) });
}
