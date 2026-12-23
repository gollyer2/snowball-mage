// How long the graphics card works on each part of a frame: node tools/gpu.mjs [width] [height] [level] [scenes]
import { open } from './page.mjs';
const [W = '2560', H = '1440', level = 'high', only = 'hill,yard,powder,boss'] = process.argv.slice(2);
const { page, errors, marks, close } = await open({ size: [+W, +H], shots: 'shots/bot' });
console.log('loading:', marks);
const out = await page.evaluate(async ([level, only]) => {
  const g = window.sm, T = window.T, e = g.engine, r = e.r, gl = r.getContext(), x = gl.getExtension('EXT_disjoint_timer_query_webgl2'), lines = [];
  if (!x) return ['no timer queries here'];
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  g.input.free = true; g.quality(level);
  const names = new Map([[e.shadows, 'shadow'], [e.main, 'main'], [e.soft, 'soft'], [e.over, 'over']]);
  const scenes = {
    hill: async () => { await g.ui.start('free'); await T.go(0.5); },
    yard: async () => { await g.ui.start('free'); g.physics.send({ t: 'put', x: 2, z: 38 }); g.camera.yaw = 0.35; await T.go(0.8); },
    powder: async () => { await g.ui.start('free'); g.physics.send({ t: 'put', x: -9, z: 40 }); g.camera.yaw = 0; g.camera.pitch = -0.1; await T.go(0.5); for (let i = 0; i < 5; i++) { g.react.nova({ x: -11 + i * 3, y: g.pl.y + 1, z: 26 - i }); } await T.go(0.5); },
    crowd: async () => { await g.ui.start('free'); g.physics.send({ t: 'put', x: -6, z: 66 }); g.camera.yaw = 0; for (let i = 0; i < 20; i++) g.physics.send({ t: 'foe', x: -13 + (i % 10) * 1.5, z: 54 - (i > 9 ? 2 : 0) }); await T.go(0.4); },
    boss: async () => { await T.boss('Idle', 0.2, 60, { fresh: 1, name: 'gpu', play: 1, d: 16, size: [320, 180] }); g.fly = false; await T.go(0.3); },
  };
  for (const k of only.split(',')) {
    await scenes[k](); g.running = false; await wait(300); e.auto = 1; e.force = null;
    const sum = new Map(), n = 24, draw = r.render.bind(r), all = []; let t = performance.now(), q = [], c = 0;
    r.render = (s, cam) => { const id = gl.createQuery(); gl.beginQuery(x.TIME_ELAPSED_EXT, id); draw(s, cam); gl.endQuery(x.TIME_ELAPSED_EXT); const o = r.getRenderTarget(); q.push([`${names.get(s) || s.children?.[0]?.material?.name || 'pass'} ${o ? o.width + 'x' + o.height : 'screen'} #${c++}`, id]); };
    for (let i = 0; i < n; i++) {
      q = []; c = 0; g.last = t; t += 8; g.frame(t); gl.flush();
      const mine = q; let tot = 0;
      while (!gl.getQueryParameter(mine[mine.length - 1][1], gl.QUERY_RESULT_AVAILABLE)) await wait(2);
      for (const [name, id] of mine) { const ms = gl.getQueryParameter(id, gl.QUERY_RESULT) / 1e6; tot += ms; const l = sum.get(name) || []; l.push(ms); sum.set(name, l); gl.deleteQuery(id); }
      all.push(tot);
    }
    r.render = draw; g.running = true; const loop = (tt) => { if (!g.running) return; requestAnimationFrame(loop); g.frame(tt); }; requestAnimationFrame(loop);
    const mid = (l) => l.slice().sort((a, b) => a - b)[l.length >> 1], low = (l) => Math.min(...l);
    lines.push(`${k}: inner ${e.iw}x${e.ih}, frame ${mid(all).toFixed(2)} ms (best ${low(all).toFixed(2)}), draws ${r.info.render.calls}, triangles ${(r.info.render.triangles / 1e6).toFixed(2)} M`);
    for (const [name, l] of [...sum].sort((a, b) => mid(b[1]) - mid(a[1])).slice(0, 14)) if (mid(l) > 0.04) lines.push(`   ${mid(l).toFixed(2)} (best ${low(l).toFixed(2)})  ${name}`);
  }
  return lines;
}, [level, only]);
console.log(out.join('\n')); if (errors.length) console.log('ERRORS', errors.slice(0, 3).join('\n')); await close(); process.exit(0);
