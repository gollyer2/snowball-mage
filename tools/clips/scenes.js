// One scene for every spell and every skill: what the picture on its card shows. Three seconds or so, then from the start again.
const COTTAGE = [-11, 23], BARN = [12, 33], MILL = [46, 10], TOWER = [-52, -26], ABBEY = [52, -56], KEEP = [-6, -92], HILL = [-20, 68];
// The flattest open place for the fold: [middle x, z, mage x, z].
const field = () => { const l = g.story.look(); let b = null; for (const [x, z] of l) for (let a = 0; a < 6.2; a += 0.785) { const d = 26, X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d; if (!l.some((q) => Math.hypot(q[0] - X, q[1] - Z) < 5)) continue; let s = Math.abs(G(x, z) - G(X, Z)) * 0.3; for (let i = 0; i <= 14; i++) { const k = i / 14; s = Math.max(s, Math.abs(G(x + (X - x) * k, z + (Z - z) * k) - (G(x, z) * (1 - k) + G(X, Z) * k))); } for (const t of g.world.trees) if (Math.hypot(t.x - (x + X) / 2, t.z - (z + Z) / 2) < 16) s += 2; if (!b || s < b[0]) b = [s, x, z, X, Z]; } return b.slice(1); };
const LIT = -0.668, BARN_EYE = [-1, 3.2, 20], WEST = [-27, 6.5, -2.42]; // side on to the sun · the bright side of the barn · from here the cottage stands in the light
const drop = (n) => { for (const q in g.spells.cd) g.spells.cd[q] = 0; g.spells.slots = [n]; g.spells.pick = 0; }, cast = (id) => { drop(id); g.spells.right(); };
const foes = () => [...g.foes.by.values()], throwAt = (x, y, z) => { aimOf(x, y, z); g.spells.left(); g.spells.leftUp(); };
const SCENES = {
  // ---------------------------------------------------------------------------------------------- snowballs
  hands: async () => { await make(null, { hold: 2.6, lead: 1.35, sec: 1.75, cam: { off: [-6.6, 2.0, 7.2], aim: 4.5, fov: 56 } }); await strike(KIND.snow, 2.9, BARN, { eye: BARN_EYE, sec: 1.8 }); },
  flurry: async () => { await at(...WEST); const [x, z] = COTTAGE; aimOf(x, G(x, z) + 2.6, z); await run(0.2); aimOf(x, G(x, z) + 2.6, z); await shot(3.2, { off: [2.3, 1.7, -4.4], aim: 2.4, stay: 1, fov: 56, to: [1.9, 2.0, -3.4] }, { 0.02: () => cast('flurry') }); },
  avalanche: async () => { const [x, z] = HILL; await at(x, z, 0, { before: async () => { for (let i = 0; i < 9; i++) foe(x - 8 + i * 2, z - 15 - (i % 3) * 2); } }); const y = G(x, z); await shot(3.4, { raw: 1, eye: [x - 13, y + 5.5, z - 17], look: [x, y + 1.5, z - 2], to: [x - 13, y + 5.5, z - 15], look2: [x + 1, y - 0.5, z - 12], fov: 58 }, { 0.02: () => cast('avalanche') }); },
  hail: async () => { await make('hail'); await strike(KIND.ice, 1.5, BARN, { eye: BARN_EYE, sec: 2.1, near: 0.15, v: 34 }); },
  glacier: async () => { await make('glacier'); await strike(KIND.glacier, 1.4, COTTAGE, { d: 18, sec: 2.2 }); },
  zero: async () => { await make('zero'); await strike(KIND.zero, 1.4, MILL, { eye: [21, 3.2, 5.5], sec: 3.1, lh: 5.5, todo: { 2.0: () => small(KIND.snow, 0.3, [MILL[0], G(...MILL) + 14, MILL[1]], [0, -30, 0]) } }); },
  cinder: async () => { await make('cinder'); await strike(KIND.fire, 1.5, BARN, { eye: BARN_EYE, sec: 2.2 }); },
  keg: async () => { await make('cinder', { sec: 0.95, lead: 0.6 }); await strike(KIND.fire, 1.5, COTTAGE, { d: 21, sec: 2.6, R: 11, more: { split: 6 } }); },
  comet: async () => { await make('comet', { pitch: 0.12 }); const [x, z] = TOWER; send({ t: 'sky', kind: 7, x, z, dx: -0.74, dz: 0.67, dmg: 1 }); await run(0.75); await shot(2.7, { eye: [x + 31, 3.4, z - 28], look: [x, 8, z], to: [x + 28, 3.4, z - 25.5], fov: 62 }); },
  shock: async () => { await make('shock'); await strike(KIND.shock, 1.5, COTTAGE, { d: 18, sec: 2.4 }); },
  frostfire: async () => { await make('frostfire'); await strike(KIND.frostfire, 1.5, TOWER, { d: 20, sec: 2.8, lh: 4.5, up: 3 }); },
  hole: async () => { await make('hole'); await strike(KIND.hole, 1.4, COTTAGE, { d: 21, sec: 3.4, R: 9, up: 3.4, v: 24 }); },
  heavy: async () => { const [x, z] = HILL; await at(x + 40, z, 0, { before: async () => { for (let i = 0; i < 9; i++) foe(x - 7 + (i % 3) * 5.5 + (i > 5 ? 2 : 0), z - 5 + Math.floor(i / 3) * 4.5); } }); const y = G(x, z), c = Math.cos(LIT), s = Math.sin(LIT); await shot(2.6, { eye: [x - 11.5, 3.4, z - 9], look: [x, 1.4, z], to: [x - 10.6, 3.2, z - 8.3], fov: 60 }, { 0.02: () => ball(0, 2.4, [x - s * 7, y + 17, z - c * 7], [s * 7, -20, c * 7], { heavy: 1, hurled: 3 }) }); },
  moon: async () => { await make('moon', { pitch: 0.12 }); const [x, z] = ABBEY, q = stand(x, z, 38, 3.4, 10); said.push('moon eye ' + q.e.map((v) => v.toFixed(0)) + ' clear ' + q.m.toFixed(1)); send({ t: 'sky', kind: 6, x, z, dx: -q.c[0] * 0.5 - q.c[1] * 0.85, dz: -q.c[1] * 0.5 + q.c[0] * 0.85, dmg: 1 }); await run(1.9); await shot(3.4, { eye: q.e, look: [x, 10, z], fov: 64 }); },
  worldfold: async () => {
    // What the player himself sees, faster than it is: the eye is led in there.
    const eyes = async (sec, slow) => { g.fly = false; await g.film(`${name}_${'abcdef'[part++]}`, sec, Math.max(1, EVERY / slow), null, null, 60, SIZE); g.fly = false; };
    // One sheet folds itself into a ball; the valley does the same, up to a star of sky; and when it is open again it has been cut like a paper snowflake.
    const [bx, bz, mx, mz] = field(), W = g.worldfold, till = async (t) => { let n = 0; while (W.on && W.t < t && n++ < 300) await run(Math.min(0.25, Math.max(0.02, t - W.t))); }; g.spells.know.add('worldfold');
    await at(-20, 68, 0, { pitch: 0.04, wait: 0.3 }); cast('worldfold'); await off(0.98); await shot(1.3, { off: [-3.5, 1.7, 4.7], aim: 2.95, yaw: 0, stay: 1, fov: 57 }); g.spells.drop();
    await at(mx, mz, Math.atan2(mx - bx, mz - bz), { pitch: 0.02, wait: 0.4 }); g.react.fold({ p: [bx, G(bx, bz) + 1.5, bz], r: 1 }); await till(2.3); await eyes(1.7, 2 / 3); await eyes(2.1, 0.5); said.push('hall ' + W.t.toFixed(2) + ' at ' + [bx, bz, mx, mz].map((v) => v.toFixed(0)));
    await till(11.65); { const y = G(bx, bz), a = W.a, e = (d, h) => [bx + Math.sin(a) * d, y + h, bz + Math.cos(a) * d]; await shot(1.1, { raw: 1, eye: e(46, 84), look: [bx, y, bz], to: e(40, 74), fov: 60 }); } said.push('above ' + W.t.toFixed(2)); W.clear();
  },
  breath: async () => {
    const [x, z] = HILL, fx = -Math.sin(LIT), fz = -Math.cos(LIT); await at(x, z, LIT, { before: async () => { for (let i = 0; i < 5; i++) foe(x + fx * (10 + (i % 2) * 1.4) - fz * (i - 2) * 1.2, z + fz * (10 + (i % 2) * 1.4) + fx * (i - 2) * 1.2); await run(0.4); } });
    const hit = (i) => () => { const f = foes()[i % foes().length]; if (f) throwAt(f.x, f.y + 0.6, f.z); }, side = { off: [-7.2, 1.35, 3.0], lead: 3.0, aim: 1.6, stay: 1, fov: 55 };
    await shot(3.5, side, { 0.02: () => cast('breath'), 0.85: hit(0), 1.1: hit(1), 1.35: hit(2), 1.6: hit(3), 1.85: hit(4), 2.45: () => send({ t: 'go' }) });
  },
  rewind: async () => {
    const [x, z] = COTTAGE; await at(-14, 52, 0); for (let k = 0; k < 3; k++) { send({ t: 'blast', x, y: G(x, z) + 2, z, r: 9, power: 30 }); await run(0.6); } await run(1.4);
    await shot(1.0, { off: [-3.6, 1.3, 3.8], aim: 2.4, stay: 1, fov: 52 }, { 0.02: () => cast('rewind') }); const q = stand(x, z, 19, 3); await shot(2.6, { eye: q.e, look: [x, 2.8, z], fov: 52 });
  },
  echo: async () => {
    const [x, z] = HILL; await at(x, z, 0, { pitch: 0.03 }); g.spells.know.add('echo'); const y = g.pl.y, [bx, bz] = BARN; drop('cinder'); g.spells.right(); await off(1.0);
    await shot(1.75, (t) => [[x - 2.1 + t * 0.25, y + 1.5, z - 7.0 + t * 0.5], [x - 1.0, y + 2.6, z]], { 0.1: () => g.spells.rightUp(), 0.2: () => g.spells.carry.toss(3) }, 56); g.spells.know.delete('echo');
    await strike(KIND.fire, 1.2, BARN, { eye: BARN_EYE, sec: 2.4, ax: 1.5, todo: { 0.62: () => come(KIND.fire, 1.2, [bx - 2.5, bz + 1], { from: [4.7, 5, -14.2], v: 30 }) } });
  },
  // ------------------------------------------------------------------------------------------------- the mage
  wind: async () => { await at(-60, 8, -1.2); await shot(2.1, { off: [-4.6, 1.3, 1.2], aim: 0.95, soft: 0.2, fov: 54 }, { 0: () => key('KeyW'), 0.4: D, 0.9: D, 1.6: () => key() }); },
  wall: async () => { const [x, z, y] = wallAt('tower', Math.PI, 1); await at(x, z, y, { wait: 0.3 }); await shot(2.6, { off: [-5.0, 1.3, 1.3], aim: 1.0, soft: 0.3, fov: 58 }, { 0: () => key('KeyW', 'ShiftLeft'), 0.1: J }); },
  hush: async () => {
    await at(...WEST, { god: false, wait: 2.4 }); const fx = -Math.sin(WEST[2]), fz = -Math.cos(WEST[2]), p0 = [g.pl.x, g.pl.z]; foe(p0[0] + fx * 13, p0[1] + fz * 13); await run(0.35);
    await shot(3.2, { off: [-2.4, 1.8, -5.2], lead: 1.6, aim: 1.0, stay: 1, soft: 0.1, fov: 58 }, {
      0.1: () => { const p = g.pl; small(KIND.ember, 0.24, [p.x + fx * 6.4, p.y + 0.9, p.z + fz * 6.4], [-fx * 18, 0, -fz * 18], { coal: 1, own: 2, life: 3, g: 0 }); }, 0.3: () => { key('KeyA'); D(); }, 0.55: () => key(), 1.1: () => { const f = foes()[0]; if (f) aimOf(f.x, f.y + 0.5, f.z); }, 1.3: () => { const f = foes()[0]; if (f) throwAt(f.x, f.y + 0.5, f.z); } });
  },
  scarf: async () => { const [x, z] = HILL; await at(x, z, LIT, { y: G(x, z) + 15, wait: 0 }); await shot(2.8, { off: [-3.3, 0.35, 2.3], aim: 1.0, fov: 56 }, { 0: () => key('KeyW', 'Space') }); },
  hook: async () => {
    const f = g.powers.find, [tx, tz] = TOWER; await at(tx - 10.5, tz + 15, -0.12, { wait: 0.3 }); const a = [g.pl.x, g.pl.y + 1.45, g.pl.z], to = [tx - 3.5, G(tx, tz) + 13.6, tz + 0.5], d = to.map((v, i) => v - a[i]), L = Math.hypot(...d), u = d.map((v) => v / L), h = g.sight.cast(...a, ...u, L + 6, 0.02), p = a.map((v, i) => v + u[i] * h.t), n = g.sight.side(h.i, p); said.push('hook ' + h.i + ' ' + h.t.toFixed(1)); const got = { k: 'point', i: h.i, p, n: [...n] }; g.powers.find = () => got;
    await shot(2.7, { off: [-6.2, 0.4, 1.9], aim: 1.5, yaw: 0, soft: 0.3, fov: 62 }, { 0: () => key('KeyW', 'ShiftLeft'), 0.3: J, 0.45: () => g.powers.grab(), 1.65: () => g.powers.let() }); g.powers.find = f;
  },
  dive: async () => { const [x, z] = HILL; await at(x, z, LIT, { y: G(x, z) + 14, wait: 0, before: async () => { for (let i = 0; i < 6; i++) foe(x - 1 + (i % 3) * 2.6, z - 5 + (i > 2 ? 3 : 0)); } }); await shot(2.4, { off: [-7.2, 1.2, 1.5], aim: 1.0, fov: 60, soft: 0.6 }, { 0.12: () => g.powers.dive() }); },
  catch: async () => {
    const [x, z] = HILL, fx = -Math.sin(LIT), fz = -Math.cos(LIT); await at(x, z, LIT, { god: false, wait: 1.1 }); foe(x + fx * 16, z + fz * 16); await run(0.5);
    await shot(2.6, { off: [-6.4, 1.2, 2.9], lead: 2.7, aim: 1.2, stay: 1, fov: 58 }, { 0.1: () => { const p = g.pl; small(KIND.ember, 0.24, [p.x + fx * 7, p.y + 0.9, p.z + fz * 7], [-fx * 18, 0, -fz * 18], { coal: 1, own: 2, life: 3, g: 0 }); }, 0.38: () => g.powers.click(), 0.9: () => { const f = foes()[0]; if (f) aimOf(f.x, f.y + 0.5, f.z); }, 1.0: () => g.powers.click() });
  },
  third: async () => {
    const [x, z] = HILL, fx = -Math.sin(LIT), fz = -Math.cos(LIT), go = () => { g.spells.left(); g.spells.leftUp(); }; await at(x, z, LIT, { pitch: 0.02 }); await run(0.8);
    await shot(1.7, { off: [-2.6, 1.35, 1.9], lead: 0.35, aim: 1.25, stay: 1, fov: 48 }, { 0.75: go }); await run(1.2);
    await at(...WEST); aimOf(COTTAGE[0], G(...COTTAGE) + 2.4, COTTAGE[1]); await run(0.8); aimOf(COTTAGE[0], G(...COTTAGE) + 2.4, COTTAGE[1]); await shot(1.6, { off: [0.9, 1.45, -2.6], aim: 1.45, stay: 1, fov: 52 }, { 0.35: go }); void fx; void fz;
  },
  curve: async () => {
    // At half speed. The ring on the snow is where it was thrown to; the ball has other plans. (They are frozen so that they stay.)
    const [x, z] = [-19.5, 13.5], y = 0.72, fx = -Math.sin(y), fz = -Math.cos(y), rx = -fz, rz = fx, T0 = [x + fx * 17, z + fz * 17], W = 4.4, to = [T0[0] + rx * W - fx * 2.5, 0, T0[1] + rz * W - fz * 2.5], has = g.powers.has; to[1] = G(to[0], to[2]) + 0.1;
    await at(x, z, y, { before: async () => { for (let i = 0; i < 6; i++) { const u = ((i % 3) - 1) * 1.0, w = i > 2 ? 1.3 : 0; foe(T0[0] + rx * u + fx * w, T0[1] + rz * u + fz * w); } await run(0.62); send({ t: 'blast', x: T0[0], y: G(...T0) + 0.4, z: T0[1], r: 9, power: 0.01, freeze: true, up: 0 }); }, wait: 0.2 });
    g.powers.has = (k) => k !== 'third' && has.call(g.powers, k); g.spells.aim = () => ({ p: to, t: 17, far: false, dir: g.camera.dir }); g.spells.left(); await off(0.62); g.spells.leftUp(); await run(0.2);
    await shot(1.75, { eye: [T0[0] + fx * 4.2 + rx * 1.2, 3.1, T0[1] + fz * 4.2 + rz * 1.2], look: [T0[0] - fx * 5 + rx * 1.7, 0.9, T0[1] - fz * 5 + rz * 1.7], fov: 60, slow: 2 }, { 0.32: () => g.spells.carry.toss(2) }); delete g.spells.aim; g.powers.has = has;
  },
  heart: async () => { const [x, z] = HILL; await at(x, z, 0, { god: false, wait: 2.4 }); send({ t: 'hurt', d: 5, dx: -0.4, dz: -1, force: 0 }); await run(1.2); send({ t: 'hurt', d: 45, dx: -0.4, dz: -1, force: 2 }); await run(6.4); const y = g.mage.yaw + Math.PI; said.push('hp ' + g.pl.hp.toFixed(0) + ' faces ' + y.toFixed(2)); await shot(3.15, { off: [-1.7, 1.2, 2.6], aim: 1.15, stay: 1, fov: 42, to: [-1.5, 1.2, 2.3] }); },
  coat: async () => { const [x, z] = HILL; await at(x, z, 0, { god: false, wait: 2.4, before: async () => { await run(8); } }); for (let i = 0; i < 5; i++) foe(x - 4 + i * 2, z - 7 - (i % 2)); await run(0.7); await shot(2.8, { off: [-3.2, 1.3, 2.9], aim: 0.95, stay: 1, fov: 52 }, {}); },
  decoy: async () => {
    const [x, z] = HILL; await at(x, z, 0); await shot(1.1, { off: [-3.0, 1.4, 3.6], aim: 0.9, stay: 1, fov: 46 }, { 0.05: () => g.powers.leave() });
    // He has taken a good deal by the time they get to him, and the mage is somewhere else.
    const q = [g.pl.dx, g.pl.dy, g.pl.dz], spit = (i) => () => { const a = -0.8 + i * 0.3, px = q[0] - Math.sin(a) * 5, pz = q[2] - Math.cos(a) * 5; small(KIND.ember, 0.2, [px, q[1] + 1.1, pz], [Math.sin(a) * 20, 0, Math.cos(a) * 20], { coal: 1, own: 2, life: 2, g: 0 }); }; send({ t: 'put', x: x + 12, z: z + 12 });
    await off(3.4, { 0.3: spit(0), 0.8: spit(1), 1.3: spit(2), 1.8: spit(3), 2.3: spit(4), 2.31: () => { for (let i = 0; i < 6; i++) foe(q[0] - 5 + i * 2, q[2] - 6.5 - (i % 2)); }, 2.8: spit(5) }); said.push('decoy ' + g.pl.decoy);
    await shot(2.5, { eye: [q[0] - 5.4, 1.6, q[2] - 3.6], look: [q[0] + 0.3, 1.0, q[2] - 0.6], fov: 54 }); said.push('decoy ' + g.pl.decoy);
  },
  hop: async () => { await at(-60, 8, -1.2, { before: mount(1.5) }); await shot(2.4, { off: [-6.4, 0.6, 1.4], aim: -0.4, soft: 0.4, fov: 58 }, { 0: () => key('KeyW'), 0.45: J }); },
  trick: async () => { await at(-60, 8, -1.2, { before: mount(1.3) }); await shot(2.7, { off: [-5.6, 1.4, 1.6], aim: 0.5, fov: 58 }, { 0: () => key('KeyW'), 0.3: J, 0.48: () => g.powers.tap(1), 0.92: () => g.powers.tap(3), 1.36: () => g.powers.tap(2) }); },
  guard: async () => { await at(-60, 8, -1.2, { before: async () => { await mount(1.3)(); await run(10.2); } }); const p = g.pl; for (let i = 0; i < 6; i++) { const a = i * 1.05; foe(p.x + Math.cos(a) * 7, p.z + Math.sin(a) * 7); } await shot(3.0, { off: [-4.6, 1.8, 4.6], aim: 0.2, stay: 1, fov: 56 }, {}); },
};
