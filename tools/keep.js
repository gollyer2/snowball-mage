// For tools/run.mjs: a winter is left with a house down, and taken up again; the valley has to look the same.
const g = sm, st = g.story, out = {}; localStorage.removeItem('snowball-mage.winter'); g.input.free = true; await g.ui.start('long'); await T.go(0.6);
g.physics.send({ t: 'god', on: true });
const h = g.hearths.find((q) => q.s.name === 'cottage'); g.physics.send({ t: 'put', x: h.x + 14, z: h.z + 16 }); await T.go(0.3);
for (let k = 0; k < 8 && !h.counted; k++) { g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 2, z: h.z, r: 11, power: 26, crater: 4 }); await T.go(0.7); }
g.physics.send({ t: 'clearFoes' }); await T.go(4); while (st.points && ['hands', 'cinder', 'hail', 'shock', 'glacier'].some((k) => st.learn(k)));
g.camera.yaw = 0.7; g.camera.pitch = -0.1; await T.go(5);
const N = g.world.firstExtra, look = () => ({ loose: g.cur.loose, state: [...g.blocks.state.subarray(0, N)], pos: Array.from(g.blocks.cur.subarray(0, N * 3)), H: Array.from(g.world.H), pl: [g.pl.x, g.pl.y, g.pl.z], story: [st.out, st.points, st.earned, st.flakes, st.falls, Math.round(st.time)], know: [...g.spells.know].join(), slots: g.spells.slots.join() });
const a = look(); await snap('keep_a'); const t0 = performance.now(); st.keep(); out.ms = (performance.now() - t0).toFixed(1); out.kb = Math.round(localStorage.getItem('snowball-mage.winter').length / 1024);
await st.title(); g.ui.open('title'); await T.go(0.4); await wait(200); await snap('keep_title');
g.ui.press('long'); await wait(150); await snap('keep_sure'); g.ui.press('cont'); await wait(300); g.ui.said = 0.01; await T.go(0.3); const c = look(); await T.go(3.1); g.physics.send({ t: 'clearFoes' }); await T.go(1); await snap('keep_b');
const cmp = (b) => { let far = 0, moved = 0, other = 0; for (let i = 0; i < N; i++) { const da = a.state[i] === 4 || a.state[i] === 3 || a.state[i] === 5, db = b.state[i] === 4 || b.state[i] === 5; if ((a.state[i] === 0) !== (b.state[i] === 0) || da !== db) other++; else if (!da) { const d = Math.hypot(a.pos[i * 3] - b.pos[i * 3], a.pos[i * 3 + 1] - b.pos[i * 3 + 1], a.pos[i * 3 + 2] - b.pos[i * 3 + 2]); far = Math.max(far, d); if (d > 0.1) { moved++; if (d > 1) list.push([i, a.state[i], g.world.shape[i], a.pos.slice(i * 3, i * 3 + 3).map((v) => +v.toFixed(1)).join(' '), d.toFixed(1)].join('|')); } } } return { fell: a.state.filter((s) => s).length, differ: other, moved, farthest: far.toFixed(2), list: list.slice(0, 12) }; }, list = [], b = look();
out.soon = cmp(c); list.length = 0; out.pieces = cmp(b); out.ground = a.H.reduce((m, v, i) => Math.max(m, Math.abs(v - b.H[i])), 0).toFixed(4);
for (const k of ['loose', 'pl', 'story', 'know', 'slots']) out[k] = [a[k], b[k]];
out.fire = [h.out, h.counted, h.v.z]; g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 1, z: h.z, r: 8, power: 40 }); await T.go(1.2); await snap('keep_c'); out.after = g.cur.loose;
return out;
