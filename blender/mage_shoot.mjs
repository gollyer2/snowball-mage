// Runs mage_view.html in a hidden browser of its own and saves pictures.
// node mage_shoot.mjs jobs.json     jobs: [{ load: 'mage' }, { out: 'path.jpg', eye, look, fov, size, clip, t, mood, yaw, hide }, ...]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const HOME = 'D:/snowball-mage/shots/mage/work/tmp/chrome';
mkdirSync(HOME, { recursive: true });
const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const URL_ = process.argv[3] || 'http://127.0.0.1:5187/blender/mage_view.html';
const p = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${HOME}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1000,1000', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let ws;
let send0;
const stop = async () => { // ask the browser to close itself with all its helpers; only then make sure
  try { if (send0) await Promise.race([send0('Browser.close'), new Promise((r) => setTimeout(r, 3000))]); } catch {}
  await new Promise((r) => { if (p.exitCode !== null) return r(); p.on('exit', r); setTimeout(r, 4000); });
  try { ws?.close(); } catch {}
  if (p.exitCode === null) p.kill();
  p.stderr.destroy();
};
const guard = setTimeout(async () => { console.log('took too long'); await stop(); process.exit(1); }, +(process.env.LIMIT || 150) * 1000);
try {
  const at = await new Promise((ok, no) => { let s = ''; p.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/[^\s]+/); if (m) ok(m[0]); }); p.on('exit', () => no(new Error('browser gone: ' + s.slice(-400)))); });
  const port = new URL(at).port;
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const wait = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.log('page:', m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 600)); else if (m.method === 'Runtime.exceptionThrown') console.log('page threw:', (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 600)); };
  const send = (method, params = {}) => new Promise((ok) => { wait.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
  send0 = send;
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.WebSocket=class{constructor(){this.readyState=0}addEventListener(){}removeEventListener(){}send(){}close(){}};' }); // no live reload in the middle of a picture
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 240 && !(await run('window.ready===true').catch(() => false)); i++) await new Promise((r) => setTimeout(r, 250));
  console.log('gpu:', await run('(()=>{const g=view.engine.r.getContext(),e=g.getExtension("WEBGL_debug_renderer_info");return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):"?"})()'));
  for (const j of jobs) {
    if (j.load) { console.log(j.load, await run(`view.load(${JSON.stringify(j.load)}, ${JSON.stringify(j.opt || {})})`)); continue; }
    if (j.run) { console.log(await run(j.run)); continue; }
    const d = await run(`view.${j.at ? 'film' : 'shot'}(${JSON.stringify(j)})`);
    writeFileSync(j.out, Buffer.from(d.split(',')[1], 'base64')); console.log(j.out);
  }
} catch (e) { console.log('failed:', e.message); process.exitCode = 1; } finally { clearTimeout(guard); await stop(); process.exit(process.exitCode || 0); }
