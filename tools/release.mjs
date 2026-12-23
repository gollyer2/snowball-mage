// Plays the finished build the way itch.io shows it: unpacked from the zip, in a frame, from another address, with real
// clicks and keys, and with file names that have to match to the letter.
//   node tools/release.mjs [release/snowball-mage.zip | dist] [width] [height]
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const [src = 'release/snowball-mage.zip', W = '1280', H = '720'] = process.argv.slice(2), out = 'shots/release';
const TYPES = { '.html': 'text/html', '.webm': 'video/webm', '.js': 'application/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.txt': 'text/plain' };
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let dir = src;
if (src.endsWith('.zip')) { dir = join(out, 'unpacked'); mkdirSync(dir); execFileSync('python', ['-c', 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', src, dir]); }
const files = new Set(), walk = (d, p) => { for (const n of readdirSync(d)) { const f = join(d, n), q = `${p}/${n}`; if (statSync(f).isDirectory()) walk(f, q); else files.add(q); } }; walk(dir, '');
const bytes = [...files].reduce((s, f) => s + statSync(join(dir, f)).size, 0);
console.log(`${files.size} files, ${(bytes / 1048576).toFixed(1)} MB unpacked, index.html at the top: ${files.has('/index.html')}`);

const missing = [], asked = new Set(), ROOT = '/html/7654321';
const game = createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = u.startsWith(ROOT) ? u.slice(ROOT.length) : '';
  if (!files.has(f)) { if (!u.endsWith('favicon.ico')) missing.push(u); res.writeHead(404); res.end(); return; }
  asked.add(f); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(join(dir, f)));
});
await new Promise((ok) => game.listen(0, '127.0.0.1', ok));
const frame = `http://127.0.0.1:${game.address().port}${ROOT}/index.html`;
const shop = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><body style="margin:0;background:#222"><button id="run" style="font-size:30px">Run game</button><script>document.getElementById('run').onclick=(e)=>{e.target.remove();const f=document.createElement('iframe');f.src=${JSON.stringify(frame)};f.allow='autoplay; fullscreen *; geolocation; microphone; camera; midi; monetization; xr-spatial-tracking; gamepad; gyroscope; accelerometer; xr; cross-origin-isolated; web-share';f.allowFullscreen=true;f.scrolling='no';f.style='border:0;width:${W}px;height:${H}px;display:block';document.body.append(f)}</script>`); });
await new Promise((ok) => shop.listen(0, 'localhost', ok));

const base = join(process.env.LOCALAPPDATA, 'ms-playwright'), rev = readdirSync(base).filter((n) => /^chromium-\d+$/.test(n)).sort().pop();
const bro = await chromium.launch({ executablePath: join(base, rev, 'chrome-win64', 'chrome.exe'), headless: true, args: ['--headless=new', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'] });
const page = await bro.newPage({ viewport: { width: +W, height: +H } }), errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 600)));
const t0 = Date.now(), say = (...l) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...l), wait = (ms) => page.waitForTimeout(ms);
let k = 0; const pic = (n) => page.screenshot({ path: `${out}/${String(k++).padStart(2, '0')}_${n}.jpg`, type: 'jpeg', quality: 88 });
await page.goto(`http://localhost:${shop.address().port}/`); await page.click('#run');
let f; while (!(f = page.frames().find((q) => q.url().startsWith(frame)))) await wait(50);
await f.waitForSelector('button[data-do="long"]', { state: 'visible', timeout: 120000 }); say('title is up'); await wait(1500); await pic('title');
const state = () => f.evaluate(() => ({ held: !!document.pointerLockElement, view: [...document.querySelectorAll('#ui > *')].filter((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.1).map((e) => e.className).join(','), text: document.getElementById('ui').innerText.replace(/\s+/g, ' ').slice(0, 160), dev: !!(window.sm || window.T) }));
const cx = +W / 2, cy = +H / 2;
await f.click('button[data-do="free"]'); await wait(2500); say('Free Snow:', JSON.stringify(await state())); await pic('free');
await page.mouse.move(cx, cy); await page.mouse.move(cx + 60, cy + 10, { steps: 6 }); await wait(300);
await page.mouse.down(); await wait(1500); await pic('gather'); await page.mouse.up(); await wait(900); await pic('carried');
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -100); await wait(60); } await pic('wound'); await wait(700); await pic('hurled'); await wait(900);
await page.keyboard.down('KeyW'); await wait(900); await page.keyboard.press('Space'); await wait(250); await page.keyboard.press('Space'); await wait(500); await page.keyboard.up('KeyW'); await pic('moved');
await page.keyboard.press('Digit1'); await page.keyboard.down('KeyQ'); await wait(500); await page.keyboard.up('KeyQ'); await wait(900); await pic('spell');
await page.keyboard.press('Tab'); await wait(1200); say('Tab:', JSON.stringify(await state())); await pic('tree'); await page.keyboard.press('Tab'); await wait(700);
// The menus: one marker, for the keys and for the mouse.
const marker = () => f.evaluate(() => [...document.querySelectorAll('.page.on .menu button')].filter((b) => b.matches('.at')).map((b) => b.firstChild.textContent).join(' + ')), bad = [];
const expect = (what, is, should) => { say(`${what}: ${is}`); if (is !== should) bad.push(`${what} should be ${should}, is ${is}`); };
await page.keyboard.press('KeyP'); await wait(900); say('P:', JSON.stringify(await state())); await pic('pause'); expect('marker after P', await marker(), 'Back to the snow');
await page.keyboard.press('ArrowDown'); await wait(200); expect('marker after the down key', await marker(), 'Snowballs');
await f.hover('button[data-do="help"]:visible'); await wait(300); expect('marker after the mouse', await marker(), 'How to play');
await f.click('button[data-do="settings"]:visible'); await wait(700); await pic('settings'); await f.click('button[data-do="back"]:visible'); await wait(400);
await f.click('button[data-do="resume"]:visible'); await wait(1600); expect('held again', String((await state()).held), 'true');
await page.keyboard.press('Backspace'); await wait(2500); await pic('reset');
// Back to the title, then the two other ways to play.
await page.keyboard.press('KeyP'); await wait(600); await f.click('button[data-do="title"]:visible'); await wait(2600); await pic('title');
await f.click('button[data-do="long"]:visible'); await wait(3500); say('The Long Winter:', JSON.stringify(await state())); await pic('long');
await page.keyboard.press('KeyP'); await wait(600); await f.click('button[data-do="title"]:visible'); await wait(2600);
await f.click('button[data-do="bossrun"]:visible'); await wait(2500); say('Cinderbelly:', JSON.stringify(await state())); await page.mouse.move(cx + 5, cy); await page.keyboard.press('Enter'); await page.keyboard.press('Tab'); await wait(9000); await pic('boss'); say('later:', JSON.stringify(await state()));
say('never asked for:', [...files].filter((q) => !asked.has(q)).join(' ') || 'nothing'); say('missing:', missing.join(' ') || 'nothing'); say('errors:', errors.filter((e) => !/Unrecognized feature|Allow attribute/.test(e)).join(' | ') || 'none'); for (const b of bad) say('WRONG:', b);
await bro.close(); game.close(); shop.close(); process.exit(missing.length || bad.length || errors.some((e) => !e.startsWith('warning')) ? 1 : 0);
