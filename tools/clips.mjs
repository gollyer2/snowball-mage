// Films the moving pictures on the cards from the game itself: node tools/clips.mjs cinder,hail [draft]
//   draft: small, every sixth picture, and one sheet to look at (shots/clips/sheet_….jpg). Otherwise public/clips/….webm
// The scenes are in tools/clips/scenes.js, what they are made with in tools/clips/kit.js.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { open } from './page.mjs';
const [list = '', how = ''] = process.argv.slice(2), draft = how === 'draft', dir = `shots/clips/${process.pid}`, W = 640, H = 360;
mkdirSync(dir, { recursive: true }); mkdirSync('public/clips', { recursive: true });
const { page, errors, close } = await open({ size: [1280, 720], shots: dir }), want = list.split(',').filter(Boolean);
await page.evaluate(([l, e, s]) => { window.CLIP_IDS = l; window.CLIP_EVERY = e; window.CLIP_SIZE = s; }, [want, draft ? 6 : 2, draft ? [480, 270] : [1280, 720]]);
const code = readFileSync('tools/clips/kit.js', 'utf8') + '\n' + readFileSync('tools/clips/scenes.js', 'utf8') + `
while (!g.running) await wait(60); g.input.free = true; await g.ui.start('free'); g.ui.said = 0.01; g.ui.seen.off = true; await wait(100);
for (const id of ids) { if (!SCENES[id]) { said.push('no scene for ' + id); continue; } name = id; part = 0; g.mem.all(); const t0 = performance.now(); try { await SCENES[id](); } catch (e) { said.push(id + ' ' + String(e.stack || e).slice(0, 400)); } said.push(id + ' ' + ((performance.now() - t0) / 1000).toFixed(0) + ' s'); }
return said;`;
try { console.log((await page.evaluate(`(async()=>{${code}\n})()`)).join(', ')); } catch (e) { console.log('FAILED', String(e.stack || e).slice(0, 900)); }
for (const e of errors) console.log('ERROR', e); await close();
const py = process.env.PYTHON || 'python', pics = readdirSync(dir).filter((f) => f.endsWith('.jpg'));
for (const id of want) {
  const own = pics.filter((f) => new RegExp(`^${id}_[a-f]_\\d+\\.jpg$`).test(f)).sort((a, b) => { const p = (s) => { const m = /_([a-f])_(\d+)\.jpg$/.exec(s); return m[1].charCodeAt(0) * 1000 + +m[2]; }; return p(a) - p(b); }); if (!own.length) continue;
  if (draft) execFileSync(py, ['tools/clips/sheet.py', `shots/clips/sheet_${id}.jpg`, dir, ...own]);
  else { execFileSync(py, ['tools/clips/encode.py', `public/clips/${id}.webm`, dir, String(W), String(H), ...own], { maxBuffer: 1 << 26 }); console.log(id, own.length, 'pictures', (statSync(`public/clips/${id}.webm`).size / 1024).toFixed(0), 'KB'); }
}
rmSync(dir, { recursive: true, force: true }); process.exit(0);
