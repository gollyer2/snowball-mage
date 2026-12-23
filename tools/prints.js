// For tools/run.mjs: footprints of a walk and of a run, from above and from behind.
const g = sm; g.input.free = true; await g.ui.start('free'); await T.go(0.3); g.ui.said = 0.01; const out = [], press = g.snow.press.bind(g.snow); let n = 0; g.snow.press = (k, ...a) => { if (!k) n++; press(k, ...a); };
for (const [name, x, keys] of [['walk', 4, ['KeyW']], ['run', 9, ['KeyW', 'ShiftLeft']]]) {
  n = 0; g.physics.send({ t: 'put', x, z: 88 }); g.camera.yaw = 0; g.camera.pitch = -0.2; await T.go(0.5); const z0 = g.pl.z; for (const k of keys) g.input.keys.add(k); await T.go(2); g.input.keys.clear(); await T.go(0.6);
  const p = g.pl, y = p.y; await g.shot(`prints_${name}_near`, [p.x - 1.2, y + 1.7, p.z + 1], [p.x, y, p.z + 3], 50, { size: [960, 540], frames: 2 }); await g.shot(`prints_${name}_far`, [p.x + 3, y + 3, p.z - 2.5], [p.x, y, p.z + 5], 60, { size: [960, 540], frames: 2 }); g.fly = false;
  out.push([name, n, (z0 - p.z).toFixed(1)]);
}
return out;
