// What there is to spend, as numbers. Points stand in a snow crystal; Memories are knitted into a piece of the scarf that
// still hangs on its needle. The same two signs stand wherever a price is named.
import { knit } from './wool.js';

const f1 = (x) => +x.toFixed(1), at = (r, i, o = 0) => { const a = ((i * 60 - 90 + o) * Math.PI) / 180; return [Math.cos(a) * r, Math.sin(a) * r]; };
const poly = (l) => `M${l.map((p) => p.map(f1).join(' ')).join('L')}z`, SIX = [0, 1, 2, 3, 4, 5];

// The crystal: six arms, and a cut stone whose sides catch the light from the upper left.
const arms = SIX.map((i) => {
  const [c, s] = at(1, i), p = (u, v) => `${f1(c * u - s * v)} ${f1(s * u + c * v)}`, [x, y] = at(1, i, 30);
  return `M${p(38, 0)}L${p(58, 0)}M${p(47, 0)}L${p(54, 7.5)}M${p(47, 0)}L${p(54, -7.5)}M${f1(x * 36)} ${f1(y * 36)}L${f1(x * 46)} ${f1(y * 46)}`;
}).join('');
const SIDE = ['#c3f0ff', '#84d3f5', '#4f9fd3', '#5fb2e2', '#98e0fd', '#edfcff'];
const sides = SIX.map((i) => `<path class="sd" d="${poly([at(43.5, i), at(43.5, i + 1), at(34.5, i + 1), at(34.5, i)])}" fill="${SIDE[i]}"/>`).join('');
// The dark sides are hatched, the way everything else here is cut.
const cuts = [1, 2, 3].map((i) => { let d = ''; for (const [r, k] of [[41.9, 0.24], [39.2, 0.15], [36.6, 0.06]]) { const a = at(r, i), b = at(r, i + 1), q = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; d += `M${q(k + (i === 1 ? 0.42 : 0.1)).map(f1).join(' ')}L${q(0.98 - k * 0.3).map(f1).join(' ')}`; } return d; }).join('');
const ARMS = `<path class="ai" d="${arms}"/><path class="aw" d="${arms}"/>`;
const STONE = `<path class="ed" d="${poly(SIX.map((i) => at(43.5, i)))}"/>${sides}<path class="ct" d="${cuts}"/><path class="pl" d="${poly(SIX.map((i) => at(34.5, i)))}"/>`;

// The piece of scarf: seven rows of eight stitches, a white stripe, and the fringe with one knot in it.
const K = knit([[0, -33], [0, -14], [0, 6], [0, 27]], 64, 8, 8.6), W = K.rows.length - 2;
const rows = (cls, l) => `<g class="rw ${cls}"><path class="l" d="${l.map((q) => q[0]).join('')}"/><path class="r" d="${l.map((q) => q[1]).join('')}"/></g>`;
const threads = [-28, -20, -12, 12, 20, 28].map((x, i) => `M${x} 27C${x - 1} 34 ${f1(x + 2 - i * 0.8)} 40 ${f1(x * 1.08)} ${46 + ((i * 5) % 4)}`).join('');
const CLOTH = `<path class="fi" d="${threads}M0 27V50"/><path class="fr2" d="${threads}"/><path class="bi" d="M-36-37H36V30H-36z"/><path class="bd" d="M-32.500-37H32.500V27H-32.500z"/>${rows('', K.rows.filter((_, i) => i !== W))}${rows('wh', [K.rows[W]])}<path class="gt" d="M-2.500 27C-2 32-1 35 0 38M2.500 27C2 32 1 35 0 38M0 41C-2 47-4 51-6 55M0 41V57M0 41C2 47 4 51 6 55"/><path class="kt" d="M-6 40c-1.200-7.500 13.200-7.500 12 0 .8 7-12.800 7-12 0z"/>`;
const NEEDLE = `<g class="ne"><path class="ni" d="M-48-37H50"/><path class="nw" d="M-48-37H50"/><circle class="nk" cx="-50" cy="-37" r="5.500"/></g>`;

const ALL = 'M0 2C-7-11-24-11-24 2S-7 15 0 2 24-11 24 2 7 15 0 2z', BOX = 'viewBox="-60 -60 120 120"', NAME = { pt: 'points', me: 'Memories' };
const number = (kind, n) => (n === Infinity ? `<path class="un8" d="${ALL}"/><path class="all8" d="${ALL}"/>` : `<text class="no${n > 9 ? ' two' : ''}" y="${(n > 9 ? 17 : 21.7) - (kind === 'pt' ? 0 : 5)}">${n}</text>`);

// The sign as one still picture, for the middle of a line.
export const token = (kind, n) => `<svg class="tk ${kind}${n === 0 ? ' nil' : ''}" ${BOX} role="img" aria-label="${n} ${NAME[kind]}">${kind === 'pt' ? ARMS + STONE : CLOTH + NEEDLE}${number(kind, n)}</svg>`;

// The sign that counts: another number, and the crystal turns on by one arm, or the scarf swings on its needle. What moves
// is a layer of its own, moved as a whole, so that the browser never has to draw it again.
const layer = (cls, inner) => `<svg class="tk ${cls}" ${BOX} aria-hidden="true">${inner}</svg>`;
export function count(e, kind, n) {
  if (e.n === n) return; const was = e.n; e.n = n; e.setAttribute('role', 'img'); e.setAttribute('aria-label', `${n} ${NAME[kind]}`); e.classList.toggle('nil', n === 0);
  if (was === undefined) { e.classList.add(kind); e.innerHTML = kind === 'pt' ? `${layer('ar', ARMS)}${layer('', STONE)}${layer('nu', '')}` : `<span class="sw">${layer('', CLOTH)}${layer('nu', '')}</span>${layer('', NEEDLE)}`; e.k = 0; }
  e.querySelector('.nu').innerHTML = number(kind, n); if (was === undefined || was === Infinity || n === Infinity) return;
  e.k += n > was ? 1 : -1; e.style.setProperty('--k', e.k); e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
}
