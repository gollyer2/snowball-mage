// For tools/run.mjs: what twenty cinderlings cost the processor, in front of the camera and behind it.
const g = sm, out = {}; g.input.free = true; await g.ui.start('free');
const time = async (n) => { g.running = false; await wait(200); const l = []; let t = performance.now(); g.last = t; for (let i = 0; i < 240; i++) { t += 4.2; const a = performance.now(); g.frame(t); const d = performance.now() - a; l.push(d); if (d > 12) (out.when ??= []).push(`${n} ${i} ${d.toFixed(0)}`); if (i % 4 === 3) await wait(4); } l.sort((a, b) => a - b); out[n] = { middle: +l[120].toFixed(2), slow: +l[228].toFixed(2), foes: g.foes.count }; g.running = true; };
const put = async (n, yaw) => { g.physics.send({ t: 'clearFoes' }); await T.go(1.2); g.physics.send({ t: 'put', x: -6, z: 66 }); g.camera.yaw = yaw; for (let i = 0; i < n; i++) g.physics.send({ t: 'foe', x: -13 + (i % 10) * 1.5, z: 38 - (i > 9 ? 2 : 0) }); await T.go(0.4); };
await put(0, 0); await time('nobody'); await put(20, 0); await time('in front'); await put(20, Math.PI); await time('behind');
return out;
