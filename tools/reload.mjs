// A long winter, the page closed in the middle of it and opened again: node tools/reload.mjs
import { open } from './page.mjs';
const { page, errors, close } = await open({ size: [1280, 720], shots: 'shots/camp' });
const up = () => page.waitForFunction(() => window.sm?.ui?.view === 'title', null, { timeout: 60000 }), see = () => page.evaluate(() => { const b = document.querySelector('[data-do="cont"]'); return b.style.display === 'none' ? 'no winter waiting' : b.innerText.replace(/\s+/g, ' '); });
await up(); console.log('first visit:', await see());
await page.evaluate(async () => { const g = sm; g.input.free = true; await g.ui.start('long'); await T.go(1); const h = g.hearths.find((q) => q.s.name === 'cottage'); g.physics.send({ t: 'god', on: true }); for (let k = 0; k < 9 && !h.counted; k++) { g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 2, z: h.z, r: 11, power: 30 }); await T.go(0.7); } });
const was = await page.evaluate(() => [sm.story.out, sm.story.earned, sm.story.points]); await page.reload(); await up(); await page.waitForTimeout(800); console.log('after the reload:', await see()); await page.screenshot({ path: 'shots/camp/reload.jpg', type: 'jpeg', quality: 90 });
await page.evaluate(async () => { sm.input.free = true; document.querySelector('[data-do="cont"]').click(); await new Promise((r) => setTimeout(r, 3000)); });
console.log('fires out, earned, points before:', was, 'after:', await page.evaluate(() => [sm.story.out, sm.story.earned, sm.story.points]), 'lying loose:', await page.evaluate(() => sm.cur.loose));
if (errors.length) console.log('ERRORS', errors.slice(0, 5)); await close(); process.exit(0);
