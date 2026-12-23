// For tools/run.mjs: takes the picture away in the middle of play, twice, and looks at what comes back.
const out = [], c = sm.canvas, gl = sm.engine.r.getContext(), x = gl.getExtension('WEBGL_lose_context');
const until = async (f, s) => { const t = performance.now(); while (!f()) { if (performance.now() - t > s * 1000) return -1; await wait(50); } return ((performance.now() - t) / 1000).toFixed(1); };
sm.input.free = true; await sm.ui.start('free'); await T.go(1);
sm.physics.send({ t: 'ball', kind: 0, r: 1.7, x: -5, y: T.G(-5, 52) + 2, z: 52, vx: 0, vy: 0, vz: -17, dmg: 1, max: 5 });
await T.go(3); await snap('lost_0');
for (let k = 1; k < 3; k++) {
  x.loseContext(); const dark = await until(() => sm.dark, 5); await wait(700); await snap(`lost_${k}_dark`);
  const t0 = sm.physics.failed; x.restoreContext(); const back = await until(() => !sm.dark, 60);
  sm.ui.open('play'); await T.go(0.6); await snap(`lost_${k}`);
  out.push({ dark, back, failed: t0, lost: gl.isContextLost(), quality: sm.engine.level, error: gl.getError(), view: sm.ui.view });
}
return out;
