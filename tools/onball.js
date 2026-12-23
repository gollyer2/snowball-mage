// For tools/run.mjs: cinderlings against a ball, and footprints, from close by.
const g = sm; g.input.free = true; await g.ui.start('free'); await T.go(0.3); g.ui.said = 0.01;
const x = -6, z = 66, y = T.G(x, z), film = [];
g.physics.send({ t: 'god', on: false }); g.physics.send({ t: 'ball', kind: 0, r: 2.3, x, y: y + 2.4, z, vx: 0, vy: 0, vz: 0, ride: true });
for (let k = 0; k < 6; k++) g.physics.send({ t: 'foe', x: x + Math.cos(k * 1.05) * 9, z: z + Math.sin(k * 1.05) * 9 });
g.camera.yaw = 0.5;
for (let k = 0; k < 6; k++) { await T.go(0.55); await snap(`onball_${k}`); film.push([g.pl.hp, g.foes.cur ? [...g.foes.cur].filter((_, i) => i % 10 === 5).join('') : '']); }
g.physics.send({ t: 'clearFoes' }); g.physics.send({ t: 'put', x: 4, z: 84 }); g.physics.send({ t: 'revive' }); g.camera.yaw = 0; g.camera.pitch = -0.45; await T.go(0.6);
g.input.keys.add('KeyW'); await T.go(1.6); g.input.keys.clear(); g.camera.yaw = Math.PI; g.camera.pitch = -0.5; await T.go(1.2); await snap('prints');
return film;
