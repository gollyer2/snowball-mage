// For tools/run.mjs: a fall in the long winter, before and after the first fire has gone out.
const g = sm, st = g.story, out = []; g.input.free = true; await g.ui.start('long'); await T.go(1);
const fall = async (n) => {
  g.physics.send({ t: 'clearFoes' }); g.physics.send({ t: 'god', on: false }); await T.go(2.1);
  g.physics.send({ t: 'hurt', d: 500, dx: 1, dz: 0, force: 3 }); await T.go(3.2); await snap(n);
  const c = g.blocks.cur, w = g.world; let low = 99; for (let i = 0; i < w.firstExtra; i++) if (g.blocks.state[i] !== 4 && g.blocks.state[i] !== 5) low = Math.min(low, Math.hypot(c[i * 3] - g.pl.x, c[i * 3 + 1] - g.pl.y - 1, c[i * 3 + 2] - g.pl.z));
  out.push([n, 'at', g.pl.x.toFixed(1), g.pl.z.toFixed(1), 'health', g.pl.hp, 'down', g.pl.down, 'nearest piece', low.toFixed(2), 'camera to mage', Math.hypot(g.engine.cam.position.x - g.pl.x, g.engine.cam.position.z - g.pl.z).toFixed(1)]);
};
g.physics.send({ t: 'put', x: 20, z: 60 }); await fall('camp_0');
const h = g.hearths.find((q) => q.s.name === 'cottage'); g.physics.send({ t: 'put', x: h.x + 7, z: h.z + 9 }); await T.go(0.4);
for (let k = 0; k < 8 && !h.counted; k++) { g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 2, z: h.z, r: 11, power: 60, kind: 0, vmin: 6 }); await T.go(0.7); }
await T.go(1.3); out.push(['cottage cold', h.counted, 'reward in the air', g.fx.flakes.list.length, g.fx.flakes.list.every((f) => isFinite(f.x + f.y + f.z))]); g.physics.send({ t: 'put', x: -30, z: -60 }); await fall('camp_1');
return out;
