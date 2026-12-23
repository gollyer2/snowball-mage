// Every piece of the valley's buildings as the game lays them, for check renders: node blender/kit_dump.mjs
import { writeFileSync } from 'node:fs';
import * as B from '../src/world/build.js';
const k = new B.Kit();
const out = {};
const all = { cottage: () => B.cottage(k, 0, 0, 0, 0), tower: () => B.tower(k, 0, 0, 0, 0), well: () => B.well(k, 0, 0, 0, 0), snowman: () => B.snowman(k, 0, 0, 0, 0), barn: () => B.barn(k, 0, 0, 0, 0), keep: () => B.keep(k, 0, 0, 0, 0), cart: () => B.cart(k, 0, 0, 0, 0), woodpile: () => B.woodpile(k, 0, 0, 0, 0) };
for (const [n, f] of Object.entries(all)) { const a = k.blocks.length; f(); out[n] = k.blocks.slice(a).map((b) => ({ m: b.mat, s: b.shape, p: b.p, q: b.q, h: b.h, taper: b.taper, seed: b.seed, tag: b.tag, cap: b.cap })); }
writeFileSync('shots/kit/_blocks.json', JSON.stringify(out));
console.log(Object.entries(out).map(([n, b]) => n + ' ' + b.length).join(', '));
