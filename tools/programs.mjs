// Which drawing programs take the driver longest to build: node tools/programs.mjs
import { open } from './page.mjs';
const { page, marks, close, work } = await open({ size: [640, 360], shots: 'shots/bot', args: ['--disable-gpu-program-cache', '--disable-gpu-shader-disk-cache'] });
console.log('loading:', marks);
const n = await page.evaluate(() => {
  const g = window.sm, r = g.engine.r, gl = r.getContext(); g.running = false;
  window.S = r.info.programs.map((p) => ({ v: gl.getShaderSource(p.vertexShader), f: gl.getShaderSource(p.fragmentShader), n: p.name }));
  const c = document.createElement('canvas'); window.G = c.getContext('webgl2', { powerPreference: 'high-performance' }); window.G.getExtension('EXT_color_buffer_float');
  return window.S.length;
});
const l = [];
for (let i = 0; i < n; i++) {
  const a = await work();
  const s = await page.evaluate((i) => {
    const gl = window.G, q = window.S[i], sh = (t, x) => { const s = gl.createShader(t); gl.shaderSource(s, x); gl.compileShader(s); return s; }, p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, q.v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, q.f)); gl.linkProgram(p); const ok = gl.getProgramParameter(p, gl.LINK_STATUS);
    const m = q.f.slice(q.f.lastIndexOf('void main')).replace(/\s+/g, ' ').slice(0, 150);
    return { ok, m, v: q.v.length, f: q.f.length };
  }, i);
  const b = await work(); l.push([b.GPU - a.GPU, s]);
}
l.sort((a, b) => b[0] - a[0]); let sum = 0; for (const [t] of l) sum += t;
console.log(`all ${sum.toFixed(1)} s`); for (const [t, s] of l.slice(0, 26)) console.log(`${t.toFixed(2)} s ${s.ok ? '' : 'FAILED '} vs ${s.v} fs ${s.f}  ${s.m}`);
await close(); process.exit(0);
