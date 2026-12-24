// Opens the test build of the game in a browser of its own, without a window, on the graphics card.
//   NODE_ENV=development npx vite build --mode development --outDir .test     makes that build
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const TYPES = { '.html': 'text/html', '.webm': 'video/webm', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };

// extra: a script put into the page; hear: gets every line the page sends to /__log
export function serve(dir = '.test', shots = 'shots/bot', extra = '', hear = null) {
  mkdirSync(shots, { recursive: true });
  return new Promise((ok) => {
    const s = createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/__shot') { const l = []; req.on('data', (d) => l.push(d)); req.on('end', () => { writeFileSync(join(shots, (u.searchParams.get('name') || 'shot').replace(/[^\w-]/g, '') + '.jpg'), Buffer.concat(l)); res.end('ok'); }); return; }
      if (u.pathname === '/__log') { const l = []; req.on('data', (d) => l.push(d)); req.on('end', () => { hear?.(Buffer.concat(l).toString()); res.end('ok'); }); return; }
      const f = join(dir, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname).replace(/\.\./g, ''));
      if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(extra && f.endsWith('index.html') ? readFileSync(f, 'utf8').replace('</body>', () => `<script>${extra}</script></body>`) : readFileSync(f));
    }).listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
  });
}

// ARGS="--flag --other" hands the browser more flags. BUILD=folder plays another build than .test, so that a long test can go on while .test is built anew.
export async function open({ size = [1280, 720], dir = process.env.BUILD || '.test', shots, args = [] } = {}) {
  const base = join(process.env.LOCALAPPDATA, 'ms-playwright'), rev = readdirSync(base).filter((n) => /^chromium-\d+$/.test(n)).sort().pop();
  const srv = await serve(dir, shots), bro = await chromium.launch({ executablePath: join(base, rev, 'chrome-win64', 'chrome.exe'), headless: true, args: [...args, ...(process.env.ARGS || '').split(' ').filter(Boolean), '--headless=new', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const page = await (await bro.newContext({ viewport: { width: size[0], height: size[1] } })).newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)); });
  page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 900)));
  await page.goto(srv.url);
  await page.waitForFunction(() => window.sm && window.T && window.sm.story && window.sm.ui.view === 'title', null, { timeout: 420000 });
  // How much work loading was, whatever else the computer is doing: seconds of processor time per kind of process.
  const cdp = await bro.newBrowserCDPSession(), work = async () => { const l = {}; for (const p of (await cdp.send('SystemInfo.getProcessInfo')).processInfo) l[p.type] = (l[p.type] || 0) + p.cpuTime; return l; }, spent = await work();
  const marks = await page.evaluate(() => { const l = performance.getEntriesByType('mark').map((m) => `${m.name} ${(m.startTime / 1000).toFixed(1)}`); l.push(`title ${(performance.now() / 1000).toFixed(1)}`, `programs ${window.sm.engine.r.info.programs.length}`); return l.join(', '); });
  const sum = Object.entries(spent).filter(([, v]) => v > 0.5).map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(', ');
  return { page, errors, work, marks: `${marks}; processor time: ${sum}`, close: async () => { await bro.close(); srv.close(); } };
}
