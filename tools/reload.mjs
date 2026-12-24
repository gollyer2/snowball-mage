// A world is left and taken up again: node tools/reload.mjs winter|fight|stove|pick|free|crash
//   winter: the page is closed while a house comes down. fight, stove: in the middle of the last fight, in the long winter
//   and in "Cinderbelly". pick: while the powers are still being chosen. free: a broken Free Snow. crash: the page dies.
import { open } from './page.mjs';
const what = process.argv[2] || 'winter', { page: first, errors, close } = await open({ size: [1280, 720], shots: 'shots/camp' }); let page = first;
const say = (...a) => console.log(`${what}:`, ...a);
const up = async () => { await page.waitForFunction(() => window.sm?.ui?.view === 'title', null, { timeout: 60000 }); await page.waitForTimeout(700); };
const see = () => page.evaluate(() => { const b = document.querySelector('[data-do="cont"]'); return b.style.display === 'none' ? 'nothing waiting' : b.innerText.replace(/\s+/g, ' '); });
const shot = (n) => page.screenshot({ path: `shots/camp/${what}_${n}.jpg`, type: 'jpeg', quality: 90 });
// How the world stands. hang: pieces that rest on nothing.
const look = () => page.evaluate(() => {
  const g = sm, { state, cur, pending } = g.blocks, w = g.world, go = new Set(pending), by = new Map(), key = (x, z) => `${Math.round(x / 3)} ${Math.round(z / 3)}`, l = [], list = []; let down = 0, gone = 0, sum = 0, hang = 0;
  for (let i = 0; i < w.firstExtra; i++) { const s = state[i]; if (s === 0 || s === 1 || s === 2) { const k = key(cur[i * 3], cur[i * 3 + 2]); if (!by.has(k)) by.set(k, []); by.get(k).push(i); } if (s === 1 || s === 2) { down++; sum += cur[i * 3] * 3 + cur[i * 3 + 1] * 7 + cur[i * 3 + 2]; l.push(i); } else if (s) gone++; }
  const R = (i) => Math.max(w.half[i * 3], w.half[i * 3 + 1], w.half[i * 3 + 2]);
  for (const i of l) {
    if (go.has(i)) continue; const x = cur[i * 3], y = cur[i * 3 + 1], z = cur[i * 3 + 2], r = R(i); if (y - r * 1.8 - T.G(x, z) < (Math.hypot((x - 6) / 28, (z + 20) / 22) < 1 ? 2.6 : 0.35)) continue; let on = false;
    for (let a = -1; a <= 1 && !on; a++) for (let b = -1; b <= 1 && !on; b++) for (const j of by.get(`${Math.round(x / 3) + a} ${Math.round(z / 3) + b}`) || []) if (j !== i && cur[j * 3 + 1] < y + 0.1 && Math.hypot(cur[j * 3] - x, cur[j * 3 + 1] - y, cur[j * 3 + 2] - z) < (r + R(j)) * 1.5 + 0.2) { on = true; break; }
    if (!on) { hang++; if (list.length < 4) list.push(`${i}: ${(y - T.G(x, z)).toFixed(1)} m up at ${x.toFixed(0)} ${z.toFixed(0)}, ${(r * 2).toFixed(1)} m long, state ${state[i]}, kind ${w.shape[i]}`); }
  }
  const B = g.boss, s = g.story; return { mode: s.mode, fires: g.hearths.filter((h) => h.counted || h.out).length, points: s.points, memories: g.mem.points, knows: [...g.spells.know].sort().join(' '), skills: [...g.mem.know].sort().join(' '), slots: g.spells.slots.join(' '), falls: s.falls, sec: +s.time.toFixed(1), down, gone, falling: go.size, hang, list, hp: Math.round(g.pl.hp), view: g.ui.view, boss: B.on ? `${(B.hp / 2000).toFixed(1)}% part ${B.stage + 1}, plates ${B.plates.filter((p) => p.on).length}/${B.plates.length}` : 'none' };
});
const run = (f, a) => page.evaluate(f, a);
await up(); say('first visit:', await see());
await run(() => { sm.input.free = true; });
if (what === 'winter' || what === 'crash') await run(async () => { const g = sm; await g.ui.start('long'); await T.go(1); g.story.points = 3; g.story.learn('cinder'); const h = g.hearths.find((q) => q.s.name === 'cottage'); g.physics.send({ t: 'god', on: true }); for (let k = 0; k < 9 && !(h.counted && k > 1); k++) { g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 2, z: h.z, r: 11, power: 30 }); await T.go(0.6); } const t = g.world.structs.find((q) => q.name === 'tower'); g.physics.send({ t: 'blast', x: t.x, y: T.G(t.x, t.z) + 2, z: t.z, r: 9, power: 26 }); await T.go(1.1); });
if (what === 'free') await run(async () => { const g = sm; await g.ui.start('free'); await T.go(1); g.spells.know.delete('heavy'); g.mem.know.delete('coat'); g.mem.tell(); for (const n of ['tower', 'mill', 'barn']) { const t = g.world.structs.find((q) => q.name === n); g.physics.send({ t: 'blast', x: t.x, y: T.G(t.x, t.z) + 2, z: t.z, r: 10, power: 28 }); } await T.go(1.4); });
if (what === 'pick' || what === 'stove') await run(async () => { const g = sm; await g.ui.start('boss'); await T.go(0.2); while (g.ui.view !== 'tree') await new Promise((r) => setTimeout(r, 50)); for (const k of ['hands', 'cinder', 'hail', 'shock', 'keg', 'glacier', 'hole']) g.ui.pickNode(k); g.ui.pickSkill('wind'); });
if (what === 'fight') await run(async () => { const g = sm; await g.ui.start('long'); await T.go(0.5); g.story.points = 5; for (const k of ['hands', 'cinder', 'hail']) g.story.learn(k); g.physics.send({ t: 'god', on: true }); for (const h of g.hearths) for (let k = 0; k < 14 && !h.counted; k++) { g.physics.send({ t: 'blast', x: h.x, y: T.G(h.x, h.z) + 2 + (k % 3) * 2, z: h.z, r: 12, power: 34 }); await T.go(0.35); } for (const h of g.hearths) if (!h.counted) { g.story.cold(h.s.name); await T.go(0.5); } });
if (what === 'stove') await run(() => sm.ui.open('play'));
if (what === 'fight' || what === 'stove') await run(async () => { const g = sm; for (let k = 0; k < 60 && !g.boss.fighting; k++) await T.go(0.3); g.physics.send({ t: 'god', on: true }); for (let k = 0; k < 30 && g.boss.stage < 1; k++) { g.boss.lose(20000, g.boss.at('Belly')); await T.go(0.4); } g.boss.lose(21000, g.boss.at('Belly')); await T.go(2.2); });
const was = await look(); say('left as:', JSON.stringify(was)); await shot('left');
if (what === 'crash') { await run(() => T.go(16)); const ctx = page.context(), p2 = await ctx.newPage(), url = page.url(); page.goto('chrome://crash').catch(() => {}); await p2.waitForTimeout(1200); page = p2; await page.goto(url); } else if (what === 'stove') { await run(async () => { sm.ui.press('title'); }); await page.waitForTimeout(2600); } else await page.reload();
await up(); say('on the title:', await see()); await shot('title');
await run(async (w) => { sm.input.free = true; document.querySelector(w === 'free' ? '[data-do="free"]' : '[data-do="cont"]').click(); await T.go(w === 'fight' || w === 'stove' ? 10.5 : 6); }, what);
const is = await look(); say('back as:', JSON.stringify(is)); await shot('back');
const bad = []; const same = ['mode', ...(what === 'winter' || what === 'crash' || what === 'fight' ? [] : ['points', 'memories']), 'knows', 'skills', 'slots', 'falls', ...(what === 'crash' ? [] : ['boss'])]; if (what !== 'crash') same.push('fires');
for (const k of same) if (String(was[k]) !== String(is[k])) bad.push(`${k}: ${was[k]} is now ${is[k]}`); if (is.points < was.points || is.memories < was.memories) bad.push(`points ${was.points} and ${was.memories} are now ${is.points} and ${is.memories}`); if (is.hang > was.hang + 1) bad.push(`${is.hang} pieces hang in the air`); if (what !== 'pick' && is.down + is.gone < (was.down + was.gone) * 0.97) bad.push(`only ${is.down + is.gone} of ${was.down + was.gone} pieces are down`); if (what === 'pick' && is.view !== 'tree') bad.push('the page is not open');
if (errors.length) bad.push(...errors.slice(0, 4)); say(bad.length ? `NOT THE SAME: ${bad.join('; ')}` : 'the same world'); await close(); process.exit(bad.length ? 1 : 0);
