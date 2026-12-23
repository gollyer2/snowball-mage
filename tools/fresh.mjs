// Which drawing programs are first built while playing, not while loading: node tools/fresh.mjs [boss|long|free] [seconds]
import { open } from './page.mjs';
const [mode = 'boss', sec = '3'] = process.argv.slice(2);
const { page, marks, errors, close } = await open({ size: [640, 360], shots: 'shots/bot' });
console.log('loading:', marks);
console.log(JSON.stringify(await page.evaluate(async ([mode, sec]) => {
  const g = window.sm, r = g.engine.r, gl = r.getContext(), src = (p) => gl.getAttachedShaders(p.program).map((s) => gl.getShaderSource(s)), old = new Map(r.info.programs.map((p) => [p.id, src(p)])), out = [];
  g.input.free = true; await g.ui.start(mode);
  const f = g.frame.bind(g); g.frame = (t) => { f(t); for (const p of r.info.programs) if (!old.has(p.id)) { const s = src(p); old.set(p.id, s); const twin = [...old.entries()].filter(([i, q]) => i !== p.id && q[1].slice(q[1].lastIndexOf('void main')) === s[1].slice(s[1].lastIndexOf('void main'))).map(([i]) => i); out.push({ at: +g.story.time.toFixed(2), id: p.id, twin, vs: s[0].slice(s[0].lastIndexOf('void main')).slice(0, 200), fs: s[1].slice(s[1].lastIndexOf('void main')).slice(0, 200), head: s[1].slice(0, 700) }); } };
  await g.film('x_f', +sec, 9999, null, null, 60, [320, 180]); g.frame = f; return out;
}, [mode, sec]), null, 1));
for (const e of errors) console.log('ERROR', e);
await close(); process.exit(0);
