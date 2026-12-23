// Runs a piece of code in the hidden test browser: node tools/run.mjs code.js [width height] [folder for the pictures]
// In it: sm (the game), T (the test scenes), wait(ms), snap(name) for a picture with the interface.
import { mkdirSync, readFileSync } from 'node:fs';
import { open } from './page.mjs';
const [file, w = '1920', h = '1080', shots = 'shots/press'] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const { page, marks, errors, close } = await open({ size: [+w, +h], shots });
console.log('loading:', marks);
await page.exposeFunction('snap', async (name) => { await page.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 95 }); return name; });
await page.evaluate(() => { window.wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); });
try { console.log(JSON.stringify(await page.evaluate(`(async()=>{${readFileSync(file, 'utf8')}\n})()`), null, 1)); } catch (e) { console.log('FAILED', String(e.stack || e).slice(0, 1500)); }
for (const e of errors) console.log('ERROR', e);
await close(); process.exit(0);
