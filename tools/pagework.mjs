// Which programs the browser builds for drawing the interface while the game is being played, when and how long each took:
//   node tools/pagework.mjs [seconds of the Long Winter]
// Chrome builds them the first time something is painted, and the picture stands still meanwhile.
import { open } from './page.mjs';
const until = +(process.argv[2] || 60);
const { page, close } = await open({ size: [1920, 1080], shots: 'shots/bot' });
const cdp = await page.context().browser().newBrowserCDPSession(), chunks = []; cdp.on('Tracing.dataCollected', (d) => chunks.push(...d.value)); const over = new Promise((ok) => cdp.once('Tracing.tracingComplete', ok));
await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', traceBufferSizeInKb: 400000, includedCategories: ['gpu.dawn', 'blink.user_timing'], excludedCategories: ['*'] } });
await page.evaluate(() => {
  const g = window.sm; g.film = async (n, sec) => { const t0 = g.time; while (g.time - t0 < sec) await new Promise((r) => setTimeout(r, 40)); return []; };
  let was = 0, told = -1; const see = (t) => { requestAnimationFrame(see); const s = g.story.time; if (g.playing && Math.floor(s * 10) !== told) { told = Math.floor(s * 10); performance.mark(`AT ${s.toFixed(1)}`); } if (was && g.playing && t - was > 25) performance.mark(`GAP ${Math.round(t - was)}`); was = t; }; requestAnimationFrame(see);
  window.T.play('long', 900).catch((e) => { window.PE = String(e); });
});
while ((await page.evaluate(() => window.sm.story.time)) < until) await new Promise((r) => setTimeout(r, 250));
const log = await page.evaluate(() => window.T.log.filter((l) => /cold|boss|fell/.test(l)).join(' | ')); await cdp.send('Tracing.end'); await over;
const at = chunks.filter((e) => e.name?.startsWith?.('AT ')).sort((a, b) => a.ts - b.ts), when = (ts) => { let r = 'before'; for (const e of at) { if (e.ts > ts) break; r = e.name.slice(3) + 's'; } return r; };
const l = chunks.filter((e) => e.name === 'CreatePipelineAsyncEvent::InitializeImpl' && e.ph === 'X').sort((a, b) => a.ts - b.ts); let sum = 0;
console.log(log); for (const e of l) { sum += e.dur; console.log(when(e.ts).padStart(7), `${(e.dur / 1000).toFixed(0)} ms`.padStart(7), e.args.label?.slice(0, 210)); }
console.log(`${l.length} programs, ${(sum / 1000).toFixed(0)} ms; waits over 25 ms:`, chunks.filter((e) => e.name?.startsWith?.('GAP ')).map((e) => `${when(e.ts)} ${e.name.slice(4)}`).join(', ') || 'none');
await close(); process.exit(0);
