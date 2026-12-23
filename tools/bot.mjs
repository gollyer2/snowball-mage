// Lets the test player play the game: node tools/bot.mjs long|boss seconds [real] [0|1|2 how hard]
// HUMAN=1: it sees signs late, misses some, aims a little off and hesitates, as a person does.
// Without 'real' the game is stepped picture by picture and waits for the physics; with it, everything runs against
// the clock as it does for a person, and the waits between pictures and the time lost to physics are written down.
import { open } from './page.mjs';
const [mode = 'long', sec = '600', real, hard = '1'] = process.argv.slice(2).map((a) => (a === '-' ? '' : a)), t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
const { page, errors, marks, close } = await open({ size: real ? [1920, 1080] : [640, 360], shots: 'shots/bot' });
console.log(at(), 'loaded', await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'), x = c.getExtension('WEBGL_debug_renderer_info'); return x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; }));
console.log('loading:', marks);
await page.evaluate((n) => { window.sm.ui.set.hard = n; }, +hard);
await page.evaluate(([m, s, h]) => { const g = window.sm, f = g.frame.bind(g); window.L = []; g.frame = (t) => { const a = performance.now(), n = g.engine.r.info.programs.length; f(t); const d = performance.now() - a; if (d > 45) window.L.push(`${g.story.time.toFixed(1)}s ${d.toFixed(0)}ms${g.engine.r.info.programs.length > n ? ' new programs ' + (g.engine.r.info.programs.length - n) : ''}`); window.F = (window.F || 0) + d; window.FN = (window.FN || 0) + 1; }; window.PP = window.T.play(m, s, { human: h }).then(() => { window.OK = 1; }, (e) => { window.OK = 2; window.PE = String(e.stack || e); }); }, [mode, +sec, +(process.env.HUMAN || 0)]);
if (real) await page.evaluate(() => {
  const g = window.sm, P = g.physics, up = P.update.bind(P), S = (window.PACE = { n: 0, gaps: [], hist: [0, 0, 0, 0, 0], sec: [], want: 0, got: 0, t: 0 });
  g.film = async (name, sec) => { const t0 = g.time; while (g.time - t0 < sec) await new Promise((r) => setTimeout(r, 40)); return []; };
  P.update = (dt, m) => { const c = P.clock, a = up(dt, m); S.want += dt * 60; S.got += P.clock - c; S.t += dt; if (S.t >= 1) { S.sec.push([g.story.time.toFixed(0), +(S.got / S.want).toFixed(2)]); S.want = S.got = S.t = 0; } return a; };
  let was = 0; const see = (t) => { requestAnimationFrame(see); if (was && g.playing) { const w = t - was; S.n++; S.hist[w < 20 ? 0 : w < 28 ? 1 : w < 40 ? 2 : w < 60 ? 3 : 4]++; if (w >= 40) S.gaps.push([g.story.time.toFixed(1), `${Math.round(w)} (${new Date(performance.timeOrigin + t).toTimeString().slice(0, 8)})`]); } was = t; }; requestAnimationFrame(see);
  // What the page itself was busy with, when it was.
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (g.playing) (S.busy = S.busy || []).push(`${g.story.time.toFixed(1)}s ${Math.round(e.duration)} ms, blocked ${Math.round(e.blockingDuration)}, ${e.scripts.map((q) => `${q.invoker} ${q.sourceFunctionName} ${Math.round(q.duration)}`).join(' + ')}`); }).observe({ type: 'long-animation-frame' }); } catch { /* not every browser has it */ }
});
let n = 0, last = 0, k = 0;
for (;;) {
  await new Promise((r) => setTimeout(r, 2500));
  const s = await page.evaluate(() => ({ l: window.T.log.slice(), ok: window.OK, e: window.PE, t: window.sm.story.time, hp: window.sm.pl.hp, p: [window.sm.pl.x, window.sm.pl.z].map((v) => +v.toFixed(0)), out: window.sm.story.out, w: window.T.why }));
  for (; n < s.l.length; n++) console.log(at(), s.l[n]);
  while (errors.length) console.log('ERROR', errors.shift());
  if (Date.now() - last > 30000) { last = Date.now(); console.log(at(), `… game ${s.t.toFixed(0)}s, at ${s.p}, health ${s.hp.toFixed(0)}, out ${s.out}, ${s.w}`); await page.screenshot({ path: `shots/bot/${mode}_${String(k++).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 80 }); }
  if (s.ok) { if (real) console.log(await page.evaluate(() => { const S = window.PACE, low = S.sec.filter((q) => q[1] < 0.95); return `pictures ${S.n}, waits under 20/28/40/60/more ms: ${S.hist.join(' / ')}; over 40 ms: ${S.gaps.map((q) => q.join('s ')).join(', ')}\nbusy page: ${(S.busy || []).join(' | ') || 'never'}\nphysics behind the clock in ${low.length} of ${S.sec.length} seconds: ${low.map((q) => `${q[0]}s ${q[1]}`).join(', ')}`; })); console.log('long frames:', (await page.evaluate(() => window.L)).join(' | '), 'mean', await page.evaluate(() => (window.F / window.FN).toFixed(1))); if (s.e) console.log('FAILED', s.e); break; }
}
await close(); process.exit(0);
