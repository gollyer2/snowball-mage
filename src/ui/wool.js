// The page of the mage: five bands knitted out of the scarf, fifteen stitched patches, and a fringe with a knot for
// every memory. None of it is a picture file: wool and thread are drawn stitch by stitch.
import { ARMS, DEEDS, LINE, SKILLS } from '../game/memories.js';
import { PAGE } from '../game/portrait.js';
import { icon } from './icons.js';

export const THREAD = { hands: '#ffd9a0', scarf: '#ff8d80', feet: '#9fe6ff', robe: '#b9a2ff', rider: '#f4f6ff' };
// Where each band leaves the mage, and where its patches lie. The middle of the mage is the middle of the page.
const WAY = {
  hands: [[-111, 58], [-224, -34], [-326, -138], [-400, -260]],
  scarf: [[34, 6], [204, -58], [322, -150], [408, -268]],
  feet: [[-34, 226], [-196, 200], [-336, 142], [-456, 40]],
  robe: [[104, 158], [226, 152], [356, 106], [470, 6]],
  rider: [[14, 246], [-64, 356], [82, 402], [230, 362]],
};
const NAME = { hands: [-400, -334], scarf: [408, -342], feet: [-456, -34], robe: [470, -68], rider: [346, 372] };
const SIZE = [40, 40, 47];
const inner = (n) => icon(n).replace(/^<svg[^>]*>|<\/svg>$/g, '');
const f1 = (x) => x.toFixed(1);

const cubic = (P, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]]; };
// Rows of stitches along the curve P, `wide` across: each row is its light half and its shaded half.
export function knit(P, wide = 26, across = 4, row = 8.4, from = 0, to = 0) {
  const N = 90, L = [0], Q = [P[0]]; for (let i = 1; i <= N; i++) { const q = cubic(P, i / N); L.push(L[i - 1] + Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1])); Q.push(q); }
  const at = (s) => { let i = 1; while (i < N && L[i] < s) i++; const k = (s - L[i - 1]) / (L[i] - L[i - 1] || 1), a = Q[i - 1], b = Q[i], x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [a[0] + x * k, a[1] + y * k, x / l, y / l]; };
  const free = Math.max(row, L[N] - from - to), n = Math.max(1, Math.round(free / row)), h = free / n, w = wide / across, rows = [];
  for (let i = 0; i < n; i++) {
    const [x, y, c, s] = at(from + (i + 0.5) * h), p = (o, a) => `${f1(x - s * o + c * a)} ${f1(y + c * o + s * a)}`; let l = '', r = '';
    for (let j = 0; j < across; j++) { const o = (j + 0.5 - across / 2) * w; l += `M${p(o - w * 0.41, -h * 0.55)}L${p(o - w * 0.12, h * 0.17)}`; r += `M${p(o + w * 0.41, -h * 0.55)}L${p(o + w * 0.12, h * 0.17)}`; }
    rows.push([l, r]);
  }
  return { rows, at, from, h, line: `M${P[0].map(f1).join(' ')}C${P[1].map(f1).join(' ')} ${P[2].map(f1).join(' ')} ${P[3].map(f1).join(' ')}`, end: at(L[N]) };
}
// A piece of the way between two points, swinging a little like something light in the wind.
function piece(W, i, sway) {
  const a = W[i], b = W[i + 1], p = W[i - 1] || a, q = W[i + 2] || b, l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], dir = (u, v) => { const x = v[0] - u[0], y = v[1] - u[1], m = Math.hypot(x, y); return [x / m, y / m]; }, A = dir(p, b), B = dir(a, q), k = l * 0.36;
  return [a, [a[0] + A[0] * k + n[0] * sway, a[1] + A[1] * k + n[1] * sway], [b[0] - B[0] * k - n[0] * sway, b[1] - B[1] * k - n[1] * sway], b];
}

// The edge of a patch, sewn over all the way round.
const rim = (r, n = Math.round(r * 1.15)) => { let d = ''; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = a + 0.11, p = (q, t) => `${f1(Math.cos(t) * q)} ${f1(Math.sin(t) * q)}`; d += `M${p(r - 5.5, a)}L${p(r + 3.5, b)}`; } return d; };
const DEFS = '<defs><pattern id="twill" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="5" height="2.2" fill="#0b1030" opacity=".17"/><rect y="2.200" width="5" height="1.1" fill="#fff" opacity=".10"/></pattern><pattern id="satin" width="2.700" height="2.700" patternUnits="userSpaceOnUse" patternTransform="rotate(-34)"><rect width="2.700" height="1" fill="#0b1030" opacity=".30"/><rect y="1.300" width="2.700" height=".8" fill="#fff" opacity=".26"/></pattern></defs>';

// Something at a place of the page: x and y are units of it, counted from the middle of the mage (--m in the style sheet).
const put = (x, y) => `--x:${x};--y:${y}`;
export const ring = (id, x, y, c, shape) => `<svg class="call put" data-for="${id}" style="${put(x, y)};--c:${c}" viewBox="-60 -60 120 120">${shape}</svg>`;

// The patches, each a small picture of its own, so that nothing else has to be drawn again when one of them moves.
export function mageHtml() {
  let marks = '', rings = '';
  for (const arm in WAY) {
    const [nx, ny] = NAME[arm]; marks += `<b class="limb put" style="${put(nx, ny)};--c:${THREAD[arm]}">${ARMS[arm]}</b>`;
    LINE[arm].forEach((id, i) => {
      const [x, y] = WAY[arm][i + 1], r = SIZE[i], S = (r * 1.2) / 64, sign = (cls) => `<svg x="${f1(-32 * S)}" y="${f1(-32 * S)}" width="${f1(64 * S)}" height="${f1(64 * S)}" viewBox="0 0 64 64" class="${cls}">${inner(id)}</svg>`;
      rings += ring(id, x, y, THREAD[arm], `<circle r="${r + 3}"/>`);
      marks += `<svg class="sk put" data-id="${id}" style="${put(x, y)};--c:${THREAD[arm]}${arm === 'rider' ? ';--w:#d8402f' : ''}" viewBox="-60 -60 120 120"><g class="sc"><circle class="cl" r="${r}"/><circle class="tw" r="${r}"/><path class="rim" d="${rim(r)}"/><circle class="run" r="${r - 10}"/>${sign('ic')}${sign('sat')}</g><text class="nm" y="${r + 22}">${SKILLS[id].name}</text></svg>`;
    });
  }
  const needle = '<path class="o" d="M0 17L0-33"/><circle class="o" cy="-34" r="3.6"/><path d="M0 17L0-33"/><circle cy="-34" r="3.6"/>';
  return `<svg class="defs" width="0" height="0">${DEFS}</svg><canvas class="wool"></canvas>${rings}${marks}<svg class="needles" viewBox="-50 -50 100 100"><g class="n1">${needle}</g><g class="n2">${needle}</g></svg>`;
}

// The bands themselves. They are painted once and then left alone; only a new one grows, row by row.
const ROW = 0.042; // seconds for one row
export class Wool {
  constructor(page) {
    this.c = page.querySelector('.wool'); this.x = this.c.getContext('2d'); this.needles = page.querySelector('.needles'); this.has = new Set(); this.can = new Set(); this.now = null; this.size = ''; this.list = [];
    for (const arm in WAY) LINE[arm].forEach((id, i) => {
      const K = knit(piece(WAY[arm], i, (i % 2 ? -1 : 1) * 15), 27, 4, 8.4, i ? SIZE[i - 1] - 10 : 0, SIZE[i] - 10), [x, y] = WAY[arm][i + 1], n = K.rows.length;
      const b = { id, c: THREAD[arm], K, line: new Path2D(K.line), rows: K.rows.map(([l, r], j) => [new Path2D(l), new Path2D(r), n > 7 && [0, 1, 3, 4].includes(j - Math.floor(n / 2) + 2)]) };
      if (i === 2) { const [, , c, s] = K.end, r = SIZE[i]; let d = ''; for (let j = -3; j <= 3; j++) { const o = j * 3.9, q = (u, v) => `${f1(x - s * u + c * v)} ${f1(y + c * u + s * v)}`; d += `M${q(o, r - 6)}C${q(o * 1.05, r + 8)} ${q(o * 1.25 + (j % 2 ? 2 : -2), r + 14)} ${q(o * 1.45, r + 24 - Math.abs(j) * 1.5)}`; } b.fringe = new Path2D(d); }
      this.list.push(b);
    });
  }
  // has, can: which skills are known, and which could be learned next.
  set(has, can) { this.has = new Set(this.list.filter((b) => has(b.id)).map((b) => b.id)); this.can = new Set(this.list.filter((b) => can(b.id)).map((b) => b.id)); if (this.now && !this.has.has(this.now.b.id)) this.now = null; this.paint(); }
  grow(id) { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; this.now = { b: this.list.find((b) => b.id === id), t: -0.12, k: 0 }; this.paint(); }
  paint() {
    const { c, x } = this, W = PAGE.part * innerWidth, H = innerHeight, d = devicePixelRatio || 1, w = Math.round(W * d), h = Math.round(H * d), m = Math.min(w / PAGE.w, h / PAGE.h);
    this.size = `${innerWidth} ${innerHeight} ${d}`; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } this.m = m / d;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); x.setTransform(m, 0, 0, m, w / 2, h / 2); x.lineCap = 'round';
    for (const b of this.list) if (!this.has.has(b.id) || this.now?.b === b) { x.globalAlpha = this.can.has(b.id) || this.now?.b === b ? 0.95 : 0.4; x.strokeStyle = b.c; x.lineWidth = 3.2; x.setLineDash([9, 8.5]); x.stroke(b.line); }
    x.globalAlpha = 1; for (const b of this.list) if (this.has.has(b.id) && this.now?.b !== b) this.band(b, b.rows.length);
  }
  band(b, k) {
    const { x } = this, all = k >= b.rows.length, line = (c, w) => { x.strokeStyle = c; x.lineWidth = w; x.stroke(b.line); };
    x.lineCap = 'butt'; x.setLineDash(all ? [] : [b.K.from + k * b.K.h, 1e4]); line('#0a0f2c', 33); line('#74190f', 28.5); x.setLineDash([]); x.lineCap = 'round'; x.lineWidth = 3;
    for (let i = 0; i < k; i++) { const [l, r, w] = b.rows[i]; x.strokeStyle = w ? '#fcfdff' : '#ec5a45'; x.stroke(l); x.strokeStyle = w ? '#bfcaec' : '#c33726'; x.stroke(r); }
    if (all && b.fringe) { x.strokeStyle = '#d8402f'; x.lineWidth = 2.7; x.stroke(b.fringe); }
  }
  // While the page is open. Says when a needle clicks.
  tick(dt) {
    if (this.size !== `${innerWidth} ${innerHeight} ${devicePixelRatio || 1}`) this.paint();
    const o = this.now; if (!o) return false; o.t += Math.min(dt, 0.05); const n = o.b.rows.length, k = Math.min(n, Math.floor(o.t / ROW)), N = this.needles, click = k > o.k && (k >> 2) !== (o.k >> 2);
    if (k > o.k) { this.band(o.b, k); o.k = k; }
    if (k >= n) { this.now = null; N.classList.remove('on'); return false; }
    const [x, y, c, s] = o.b.K.at(o.b.K.from + Math.max(0, o.t / ROW) * o.b.K.h); N.classList.add('on'); N.style.transform = `translate(${(x * this.m).toFixed(1)}px,${(y * this.m).toFixed(1)}px) rotate(${Math.atan2(s, c).toFixed(3)}rad)`; return click;
  }
}

// The end of the scarf with its fringe: one thread for each memory, and a knot in it once it is yours.
const KNOT = '<path class="kt" d="M-6.200 27.500c-1.200-8 13.600-8 12.400 0 .8 7.500-13.200 7.500-12.400 0z"/><path class="kc" d="M-4.500 24.500c3 2.200 6.600 2.200 9 .6M-4.800 29.500c3 1.800 7 1.600 9.400-.6"/>';
export function fringeSvg() {
  const W = 520, y = 17, K = knit([[0, y], [W / 3, y], [(W * 2) / 3, y], [W, y]], 30, 4, 8.4), ids = Object.keys(DEEDS), dx = (W - 16) / ids.length, n = K.rows.length;
  const pick = (f) => K.rows.filter((_, i) => f(i)), white = (i) => [4, 5, 7, 8].includes(i) || [4, 5, 7, 8].includes(n - 1 - i);
  const part = (cls, l) => `<g class="rw ${cls}"><path class="l" d="${l.map((q) => q[0]).join('')}"/><path class="r" d="${l.map((q) => q[1]).join('')}"/></g>`;
  let s = `<path class="bed0" d="${K.line}" style="stroke-width:37"/><path class="bed" d="${K.line}" style="stroke-width:32"/>${part('', pick((i) => !white(i)))}${part('wh', pick(white))}`;
  ids.forEach((id, i) => {
    const x = 8 + dx * (i + 0.5), a = ((i * 37) % 11) / 5.5 - 1, b = ((i * 53) % 13) / 6.5 - 1;
    s += `<g class="fr" data-d="${id}" transform="translate(${f1(x)} 34)"><rect x="${f1(-dx / 2)}" y="-34" width="${f1(dx)}" height="112" fill="transparent"/><g class="lo"><path d="M-2.500-3C${f1(-3 + a)} 16 ${f1(1 + b * 2)} 32 ${f1(-3.500 + a * 2)} ${f1(58 + b * 4)}M2.500-3C${f1(3 + b)} 18 ${f1(-1 + a * 2)} 36 ${f1(3 + b * 2)} ${f1(61 + a * 4)}"/></g><g class="hi"><path d="M-2-3C-2 8-1 16 0 24M2-3C2 8 1 16 0 24M0 30C-3 40 ${f1(-5 + a)} 50 ${f1(-6 + a * 2)} 60M0 30C0 42 ${f1(b)} 50 ${f1(b * 2)} 63M0 30C3 40 ${f1(5 + b)} 50 ${f1(6 + b * 2)} 59"/>${KNOT}</g></g>`;
  });
  return `<svg class="fringe" viewBox="0 0 ${W} 104">${s}</svg>`;
}

// A piece of the scarf that comes in from the edge of the screen, with one knot in its fringe.
export function endSvg() {
  const W = 700, y = 37, K = knit([[34, y], [W * 0.35, y], [W * 0.7, y], [W, y]], 58, 8, 9.2), white = (i) => [3, 4, 5, 8, 9, 10].includes(i), part = (cls, l) => `<g class="rw ${cls}"><path class="l" d="${l.map((q) => q[0]).join('')}"/><path class="r" d="${l.map((q) => q[1]).join('')}"/></g>`;
  let d = ''; for (let j = -5; j <= 5; j++) if (j) d += `M36 ${f1(y + j * 5.200)}C22 ${f1(y + j * 5.500)} 12 ${f1(y + j * 5.800 + (j % 2 ? 3 : -3))} ${f1(1 + Math.abs(j))} ${f1(y + j * 6.300)}`;
  return `<svg class="end" viewBox="0 0 ${W} 74" preserveAspectRatio="xMinYMid slice"><path class="frg" d="${d}"/><path class="bed0" d="${K.line}" style="stroke-width:68"/><path class="bed" d="${K.line}" style="stroke-width:62"/>${part('', K.rows.filter((_, i) => !white(i)))}${part('wh', K.rows.filter((_, i) => white(i)))}<g class="fr has" transform="translate(37 ${y}) rotate(90) scale(1.15)"><g class="hi"><path d="M-2-3C-2 8-1 16 0 24M2-3C2 8 1 16 0 24M0 30C-3 36 -5 40 -6 46M0 30C0 38 0 42 0 48M0 30C3 36 5 40 6 45"/>${KNOT}</g></g></svg>`;
}
