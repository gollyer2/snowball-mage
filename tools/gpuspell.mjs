// How long the graphics card needs for each picture while a spell is thrown, flies and lands, seen by the player:
// node tools/gpuspell.mjs [width] [height] [level] [spells] [echo] · prints the slowest pictures and when they were
import { open } from './page.mjs';
const [W = '2560', H = '1440', level = 'high', only = 'cinder,comet,moon', echo = ''] = process.argv.slice(2);
const { page, errors, close } = await open({ size: [+W, +H], shots: 'shots/bot' });
const out = await page.evaluate(async ([level, only, size, echo]) => {
  const g = window.sm, T = window.T, e = g.engine, r = e.r, gl = r.getContext(), x = gl.getExtension('EXT_disjoint_timer_query_webgl2'), lines = [], wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  if (!x) return ['no timer queries here'];
  g.input.free = true; g.quality(level); if (echo) g.spells.know.add('echo');
  const names = new Map([[e.shadows, 'shadow'], [e.main, 'main'], [e.soft, 'soft'], [e.over, 'over']]), draw = r.render.bind(r), frame = g.frame.bind(g);
  for (const id of only.split(',')) {
    const frames = []; let now = null;
    r.render = (s, cam) => { if (!now) return draw(s, cam); const q = gl.createQuery(); gl.beginQuery(x.TIME_ELAPSED_EXT, q); draw(s, cam); gl.endQuery(x.TIME_ELAPSED_EXT); const t = r.getRenderTarget(); now.q.push([(names.get(s) || 'pass') + ' ' + (t ? t.width : 'screen') + ' #' + now.q.length, q]); };
    g.frame = (t) => { now = { t: g.time, q: [] }; frames.push(now); const c = performance.now(); frame(t); now.cpu = performance.now() - c; now = null; };
    await T.cast(id, 6.2, 9999, [-66, 12, 5.236], id === 'comet' || id === 'moon' ? 0.02 : -0.06, id === 'flurry' || id === 'avalanche' ? 0.1 : 1.9, size);
    g.frame = frame; r.render = draw; await wait(400);
    const t0 = frames[0].t, all = [];
    for (const f of frames) { let s = 0; const l = []; for (const [n, q] of f.q) { for (let i = 0; i < 200 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); i++) await wait(1); const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; s += ms; l.push([n, ms]); gl.deleteQuery(q); } all.push({ t: f.t - t0, ms: s, l, cpu: f.cpu }); }
    const srt = all.slice().sort((a, b) => b.ms - a.ms), mid = all.map((f) => f.ms).sort((a, b) => a - b), cpu = all.map((f) => f.cpu).sort((a, b) => a - b), top = srt[Math.floor(all.length * 0.03)];
    lines.push(`${id}: ${all.length} pictures, middle ${mid[mid.length >> 1].toFixed(1)} ms, slow 5% ${mid[Math.floor(mid.length * 0.95)].toFixed(1)}, slowest ${srt[0].ms.toFixed(1)} at ${srt[0].t.toFixed(1)} s | processor middle ${cpu[cpu.length >> 1].toFixed(1)}, slow 5% ${cpu[Math.floor(cpu.length * 0.95)].toFixed(1)}, slowest ${cpu[cpu.length - 1].toFixed(1)}`);
    lines.push('   at ' + top.t.toFixed(2) + ' s: ' + top.l.sort((a, b) => b[1] - a[1]).slice(0, 7).map(([n, m]) => `${n} ${m.toFixed(2)}`).join(', '));
  }
  return lines;
}, [level, only, [+W, +H], echo]);
console.log(out.join('\n')); if (errors.length) console.log('ERRORS', errors.slice(0, 3).join('\n')); await close(); process.exit(0);
