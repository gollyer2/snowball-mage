// Plays the test build in the Firefox that is installed here: no window, a profile of its own.
//   node tools/firefox.mjs PROFILE_FOLDER [boss|long|free|load|look|lost|release] [seconds]
//   node tools/firefox.mjs PROFILE_FOLDER run FILE.js     runs a script of its own in a window of 2560 by 1440, with g, T, tell, wait and rate
// "load" only times the loading; "look" takes pictures with a fir right behind the mage (shots/bot/ff_fir_*.jpg);
// "release" opens the finished build in dist/ and starts Free Snow in it.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from './page.mjs';

const [dir, mode = 'boss', sec = '120'] = process.argv.slice(2), script = mode === 'run' ? readFileSync(sec, 'utf8') : '', home = resolve(dir), t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
rmSync(home, { recursive: true, force: true }); mkdirSync(home, { recursive: true });
const prefs = { 'browser.shell.checkDefaultBrowser': false, 'app.update.enabled': false, 'app.update.auto': false, 'datareporting.policy.dataSubmissionEnabled': false, 'datareporting.healthreport.uploadEnabled': false, 'toolkit.telemetry.enabled': false, 'toolkit.telemetry.unified': false, 'browser.aboutwelcome.enabled': false, 'browser.startup.homepage_override.mstone': 'ignore', 'startup.homepage_welcome_url': '', 'termsofuse.bypassNotification': true, 'media.autoplay.default': 0, 'media.volume_scale': '0.0', 'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false, 'extensions.update.enabled': false, 'browser.safebrowsing.malware.enabled': false, 'browser.safebrowsing.phishing.enabled': false, ...(process.env.HZ ? { 'layout.frame_rate': +process.env.HZ } : {}) }; // HZ=240: a screen that asks for that many pictures a second
writeFileSync(join(home, 'user.js'), Object.entries({ ...prefs, ...JSON.parse(process.env.PREFS || '{}') }).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));

function inPage(mode, sec, script) {
  // Lines go out through a worker: they arrive even while the page itself is stuck in a call.
  const post = new Worker(URL.createObjectURL(new Blob([`onmessage = (e) => fetch(${JSON.stringify(location.origin + '/__log')}, { method: 'POST', mode: 'no-cors', body: e.data });`])));
  const tell = (...l) => post.postMessage(l.join(' ')), err = console.error;
  if (mode === 'load') {
    // Which call into the graphics system takes long, and between which marks.
    const mark = performance.mark.bind(performance), G = WebGL2RenderingContext.prototype, src = new Map(), of = new Map(), sum = {}, at = () => (performance.now() / 1000).toFixed(2);
    performance.mark = (n) => { tell('mark', n, at(), Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${(v / 1000).toFixed(2)}`).join(', ')); return mark(n); };
    for (const n of Object.getOwnPropertyNames(G)) {
      const d = Object.getOwnPropertyDescriptor(G, n); if (typeof d.value !== 'function') continue;
      const f = d.value; G[n] = function (...a) {
        if (n === 'shaderSource') src.set(a[0], a[1]); if (n === 'attachShader') of.set(a[0], a[1]);
        const slow = n === 'finish' || n === 'readPixels' || (n === 'getProgramParameter' && a[1] === 0x8B82); if (slow) tell('  >', n, at());
        const t = performance.now(), r = f.apply(this, a), ms = performance.now() - t; sum[n] = (sum[n] || 0) + ms;
        if (ms > 150) { const c = src.get(of.get(a[0])) || ''; tell('  ', n, ms.toFixed(0), 'ms at', at(), c ? c.slice(c.lastIndexOf('void main')).replace(/\s+/g, ' ').slice(0, 130) : ''); }
        return r;
      };
    }
  }
  addEventListener('error', (e) => tell('ERROR', e.message, e.filename, e.lineno, e.error?.stack || '')); addEventListener('unhandledrejection', (e) => tell('ERROR', e.reason?.stack || e.reason));
  console.error = (...l) => { tell('ERROR', ...l.map((q) => q?.stack || q)); err(...l); };
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  (async () => {
    tell(navigator.userAgent, innerWidth, innerHeight, document.visibilityState);
    if (mode === 'release') {
      const b = (n) => document.querySelector(`.page.on button[data-do="${n}"]`); while (!b('free')) await wait(100);
      tell('title after', (performance.now() / 1000).toFixed(1), 's; test hooks in it:', !!(window.sm || window.T)); await wait(1500); b('free').click(); await wait(2500);
      let n = 0, last = 0, long = 0; const t0 = performance.now(), run = (t) => { n++; if (last) long = Math.max(long, t - last); last = t; if (t - t0 < sec * 1000) requestAnimationFrame(run); }; requestAnimationFrame(run); await wait(sec * 1000 + 300);
      tell('Free Snow:', (n / sec).toFixed(0), 'pictures a second, longest wait', long.toFixed(0), 'ms;', document.getElementById('ui').innerText.replace(/\s+/g, ' ').slice(0, 90));
      // The first press of G: the loading page comes once, and the game goes on where it was (without a window there is no mouse to catch: it waits on the pause page).
      const key = (t) => dispatchEvent(new KeyboardEvent(t, { code: 'KeyG', key: 'g', bubbles: true })), page = () => document.querySelector('.page.on')?.className || 'none', t1 = performance.now(); key('keydown'); await wait(400); const first = page(); while (/load/.test(page()) && performance.now() - t1 < 60000) await wait(50);
      tell('G:', first, 'for', ((performance.now() - t1) / 1000).toFixed(1), 's, then', page()); key('keyup'); if (/shade/.test(page())) { document.querySelector('.page.on button').click(); await wait(500); }
      key('keydown'); await wait(2800); key('keyup'); await wait(400); tell('G again:', page(), ';', document.getElementById('ui').innerText.replace(/\s+/g, ' ').slice(0, 120)); tell('END'); return;
    }
    while (!(window.sm && window.T && sm.story && sm.ui.view === 'title')) await wait(200);
    const g = sm, gl = g.engine.r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info');
    tell('title after', (performance.now() / 1000).toFixed(1), 's;', performance.getEntriesByType('mark').map((m) => `${m.name} ${(m.startTime / 1000).toFixed(1)}`).join(', '), ';', x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), ';', innerWidth, innerHeight);
    if (mode === 'load') { tell('END'); return; }
    g.input.free = true;
    if (mode === 'lost') { // the graphics card drops everything in the middle of play
      await g.ui.start('free'); await wait(1500); const w = gl.getExtension('WEBGL_lose_context');
      for (let k = 0; k < 2; k++) {
        await g.shot(`ff_lost_${k}`, null, null, 60, { size: [960, 540], frames: 2 }); g.fly = false; w.loseContext(); await wait(800); const dark = g.dark, t = performance.now(); w.restoreContext(); while (g.dark && performance.now() - t < 60000) await wait(50);
        tell('picture gone:', dark, '; back after', ((performance.now() - t) / 1000).toFixed(1), 's; still lost:', gl.isContextLost(), '; quality', g.engine.level); await wait(1500);
      }
      await g.shot('ff_lost_2', null, null, 60, { size: [960, 540], frames: 2 }); tell('END'); return;
    }
    if (mode === 'look') {
      await g.ui.start('free'); await wait(1500); const l = g.world.trees.filter((t) => Math.hypot(t.x, t.z) < 100), near = (t) => l.filter((o) => Math.hypot(o.x - t.x, o.z - t.z) < 9).length; let n = 0;
      for (const k of [0, 1, 2]) { const t = l.filter((o) => o.kind === k).sort((a, b) => near(a) - near(b))[0], a = 0.7 + k * 1.3; for (const [d, turn] of [[1.3, 0], [2.2, 0.9]]) { const yaw = a + Math.PI + turn; g.story.place(t.x + Math.sin(a) * d, t.z + Math.cos(a) * d, yaw); g.camera.yaw = yaw; g.camera.pitch = -0.06; await wait(1200); await g.shot(`ff_fir_${n++}`, null, null, 60, { size: [1280, 720], frames: 2 }); g.fly = false; } }
      tell('pictures:', n); tell('END'); return;
    }
    if (mode === 'run') {
      const rate = async (name, sec, f) => { let n = 0, last = 0, long = 0, on = true; const t0 = performance.now(), run = (t) => { if (!on) return; n++; if (last) long = Math.max(long, t - last); last = t; requestAnimationFrame(run); }; requestAnimationFrame(run); f?.(); await wait(sec * 1000); on = false; tell(name, ((n * 1000) / (performance.now() - t0)).toFixed(0), 'pictures a second, longest wait', long.toFixed(0), 'ms'); };
      tell('window', innerWidth, innerHeight); await (0, eval)(`(async (g, T, tell, wait, rate) => {${script}\n})`)(g, T, tell, wait, rate); tell('END'); return;
    }
    await g.shot('ff_title', null, null, 60, { size: [1280, 720], frames: 2 }); await g.ui.start('free');
    await g.shot('ff_yard', [-24, g.pl.y + 6, 60], [6, 4, 26], 60, { size: [1280, 720], frames: 3 }); g.fly = false;
    let n = 0, sum = 0; const f = g.frame.bind(g), L = [];
    g.frame = (t) => { const a = performance.now(), k = g.engine.r.info.programs.length; f(t); const d = performance.now() - a; n++; sum += d; if (d > 45) L.push(`${g.story.time.toFixed(1)}s ${d.toFixed(0)}ms${g.engine.r.info.programs.length > k ? ' new programs' : ''}`); };
    const a0 = performance.now(), n0 = n; await wait(6000); tell('left alone:', ((n - n0) / ((performance.now() - a0) / 1000)).toFixed(0), 'pictures a second, script', (sum / n).toFixed(1), 'ms');
    n = sum = 0; let told = 0, last = 0, k = 0; const play = T.play(mode, sec); let done = 0, bad = ''; play.then(() => { done = 1; }, (e) => { done = 1; bad = String(e.stack || e); });
    while (!done) { await wait(1000); const l = T.log || []; for (; told < l.length; told++) tell(l[told]); if (performance.now() - last > 30000) { last = performance.now(); tell(`... game ${g.story.time.toFixed(0)}s, health ${g.pl.hp.toFixed(0)}, out ${g.story.out}, boss ${(g.boss.hp || 0).toFixed(0)}, sound ${g.sound.ctx?.state}`); g.canvasShot?.(); } }
    for (const l of (T.log || []).slice(told)) tell(l);
    await g.shot('ff_end', null, null, 60, { size: [1280, 720], frames: 1 });
    tell('long frames:', L.join(' | '), 'mean', (sum / n).toFixed(1)); if (bad) tell('FAILED', bad); tell('END');
  })().catch((e) => { tell('FAILED', e.stack || e); tell('END'); });
}

let end; const over = new Promise((ok) => { end = ok; });
const ask = (c) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', c]).toString(); } catch (e) { return String(e.message).slice(0, 200); } }, name = home.split(/[\\/]/).pop();
// Seconds of processor time so far, by kind of process: the clock says little while the computer is busy with other things.
const work = () => ask(`$a = Get-CimInstance Win32_Process -Filter "Name='firefox.exe'"; $m = @($a | Where-Object { $_.CommandLine -match '${name}' } | ForEach-Object { $_.ProcessId }); foreach ($i in 1..3) { $m += @($a | Where-Object { $m -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) }; ($m | Sort-Object -Unique | ForEach-Object { $q = $_; $p = Get-Process -Id $q -ErrorAction SilentlyContinue; $c = ($a | Where-Object { $_.ProcessId -eq $q }).CommandLine; $k = if ($c -match 'http') { 'main' } else { ($c -split ' ')[-1] }; if ($p.CPU -gt 0.3) { '{0} {1:N1}s' -f $k, $p.CPU } }) -join ', '`).trim();
const srv = await serve(mode === 'release' ? 'dist' : process.env.BUILD || '.test', 'shots/bot', `(${inPage})(${JSON.stringify(mode)},${+sec || 0},${JSON.stringify(script)})`, (l) => { console.log(at(), l.slice(0, 900)); if (/^(Mozilla|title after|left alone)/.test(l)) console.log(at(), 'processor time:', work()); if (l === 'END') end(); });
// A window nobody sees is put together by the processor: pages over the picture cost far more here than on a real screen.
const p = spawn('C:/Program Files/Mozilla Firefox/firefox.exe', ['-headless', '-no-remote', '-profile', home, '-width', mode === 'run' ? '2560' : '1280', '-height', mode === 'run' ? '1440' : '720', srv.url], { stdio: 'ignore' });
await Promise.race([over, new Promise((ok) => setTimeout(ok, (+process.env.LIMIT || 45 * 60) * 1000))]);
// Only the Firefox started here: the processes that were given this profile, and what they started.
const list = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='firefox.exe'\" | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json"]).toString()), mine = new Set([p.pid]);
const key = home.toLowerCase().split(/[\\/]/).pop(); for (const q of list) if ((q.CommandLine || '').toLowerCase().includes(key)) mine.add(q.ProcessId);
for (let i = 0; i < 4; i++) for (const q of list) if (mine.has(q.ParentProcessId)) mine.add(q.ProcessId);
for (const id of mine) { try { process.kill(id); } catch { /* already gone */ } }
srv.close(); await new Promise((ok) => setTimeout(ok, 1500)); try { rmSync(home, { recursive: true, force: true }); } catch { console.log('profile left at', home); }
process.exit(0);
