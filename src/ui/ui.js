// Everything drawn over the picture: what to do, how you are, the snowflake, the menus.
import './style.css';
import { clamp, clamp01 } from '../core/util.js';
import { LIFE } from '../game/boss.js';
import { HARD } from '../game/hard.js';
import { LATE_AT, NODES } from '../game/spells.js';
import { priceOf } from '../game/story.js';
import { icon, edged, mouse } from './icons.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const COLOR = { snow: '#f4f6ff', ice: '#8fdcff', fire: '#ff9a4f', mix: '#e3a8d8', gravity: '#b9a2ff', time: '#ffe190', mage: '#ff8d80' };
const ACCENT = { ice: '#d8f6ff', fire: '#ff7a2a', mix: '#ff8a3c', gravity: '#8a6cff', time: '#ffb83c' };
const LOW = { cinder: 1, keg: 1, comet: 1, shock: 1 };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', '['];
const FIRES = ['cottage', 'mill', 'tower', 'abbey', 'keep'];
const ARM = { snow: -90, ice: -30, mix: 0, fire: 30, gravity: 90, time: 150, mage: 210 }, OUT = { 1: 150, 2: 262, 3: 374 }, MIX = { 1: 236, 2: 356 };
const LABEL = { snow: 'Snow', ice: 'Ice', fire: 'Fire', gravity: 'Gravity', time: 'Time', mage: 'Mage' };
const HEX = 'M50 3L92 27 92 77 50 101 8 77 8 27z';
const at = (id) => { const n = NODES[id], a = (ARM[n.arm] * Math.PI) / 180, r = n.arm === 'mix' ? MIX[n.tier] : OUT[n.tier]; return [Math.cos(a) * r, Math.sin(a) * r]; };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const slot = (id, key) => { const n = NODES[id]; return `<div class="slot" data-s="${id}" style="--c:${COLOR[n.arm]};--a:${ACCENT[n.arm] || '#fff'}"><svg class="hex" viewBox="0 0 100 104"><path class="in" d="${HEX}"/><path class="rim" d="${HEX}"/></svg>${icon(id)}<div class="cd"></div><span class="n edge">${key}</span></div>`; };

export class Ui {
  constructor(root, game) {
    this.g = game; this.root = root; this.view = 'load'; this.said = 0; this.hintT = 0; this.seen = {}; this.sentAt = {}; this.last = {};
    this.set = Object.assign({ quality: 'high', all: 0.9, music: 0.55, sens: 1, shake: 1, flash: 1, invert: false, hard: 1 }, read());
    this.build();
  }

  // ------------------------------------------------------------------------------------------- building

  build() {
    const r = this.root; r.textContent = '';
    this.hud = el('div', 'hud off');
    const ticks = Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3 - Math.PI / 2, c = Math.cos(a), s = Math.sin(a); return `M${(50 + c * 11).toFixed(1)} ${(50 + s * 11).toFixed(1)}L${(50 + c * 21).toFixed(1)} ${(50 + s * 21).toFixed(1)}`; }).join('');
    this.hud.innerHTML = `
      <svg class="aim" viewBox="0 0 100 100"><g class="tk" style="transform-origin:50px 50px"><path class="o" d="${ticks}"/><path class="t" d="${ticks}"/></g><circle cx="50" cy="50" r="2.6" fill="#f4f6ff" stroke="#131a38" stroke-width="1.6"/><circle class="cb" cx="50" cy="50" r="36" pathLength="100" stroke-dasharray="0 200" transform="rotate(-90 50 50)"/><circle class="c" cx="50" cy="50" r="36" pathLength="100" stroke-dasharray="0 200" transform="rotate(-90 50 50)"/><g class="ga"><path class="ga0" d="M15.07 81.45A47 47 0 0 1 3.35 44.27"/><path class="ga0" d="M4.20 39.43A47 47 0 0 1 27.93 8.50"/><path class="ga0" d="M32.39 6.42A47 47 0 0 1 71.34 8.12"/><path class="ga0" d="M75.60 10.58A47 47 0 0 1 96.54 43.46"/><path class="ga0" d="M96.97 48.36A47 47 0 0 1 82.05 84.37"/><path class="ga1" d="M15.07 81.45A47 47 0 0 1 3.35 44.27"/><path class="ga1" d="M4.20 39.43A47 47 0 0 1 27.93 8.50"/><path class="ga1" d="M32.39 6.42A47 47 0 0 1 71.34 8.12"/><path class="ga1" d="M75.60 10.58A47 47 0 0 1 96.54 43.46"/><path class="ga1" d="M96.97 48.36A47 47 0 0 1 82.05 84.37"/></g></svg>
      <div class="marks"></div>
      <div class="top"><div class="fires">${FIRES.map((f) => `<i class="lit">${edged(f)}</i>`).join('')}</div><div class="goal edge"></div>
        <div class="boss"><b class="big edge">Old Cinderbelly</b><div class="bar">${BAR}</div></div></div>
      <div class="say"><div class="big edge"></div><p class="edge"></p></div>
      <div class="hint edge"></div>
      <div class="low"><div class="health">${edged('heart')}<div class="dashes"><i>${edged('wind')}</i><i>${edged('wind')}</i></div><div class="bar">${BAR}</div></div>
        <div class="spell big edge"></div><div class="slots"></div>
        <div class="meter"><div class="pts edge"></div><svg viewBox="0 0 100 100"><circle class="r0" cx="50" cy="50" r="42"/><circle class="r1" cx="50" cy="50" r="42"/><circle class="r2" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="0 200"/></svg>${icon('flake')}</div></div>`;
    r.append(this.hud);
    const q = (s) => this.hud.querySelector(s);
    this.e = { ring: q('.aim .c'), ringb: q('.aim .cb'), ticks: q('.tk'), gauge: q('.ga'), notch: [...this.hud.querySelectorAll('.ga1')], marks: q('.marks'), fires: q('.fires'), fire: [...this.hud.querySelectorAll('.fires i')], goal: q('.goal'), boss: q('.top .boss'), bossBar: q('.top .boss .bar'), say: q('.say'), sayB: q('.say .big'), sayP: q('.say p'), hint: q('.hint'), health: q('.health'), hpBar: q('.health .bar'), dash: [...this.hud.querySelectorAll('.dashes i')], spell: q('.spell'), slots: q('.slots'), meter: q('.meter'), meterR: q('.meter .r2'), pts: q('.meter .pts') };
    this.e.hpBar.style.setProperty('--b', 'var(--red)'); this.e.bossBar.style.setProperty('--b', 'var(--ember)');
    this.pages = {};
    const pickHard = HARD.map((h, i) => `<button data-do="h-${i}">${h.name}</button>`).join('');
    const page = (n, cls, html) => { const p = el('div', `page ${cls}`, html); r.append(p); this.pages[n] = p; return p; };
    page('load', 'load', `<div class="col">${LOGO}<div class="track"><svg viewBox="0 0 520 80"><path d="M4 60C80 40 140 66 220 58S380 36 516 60" fill="none" stroke="#2c3b78" stroke-width="7" stroke-linecap="round"/><path class="tr" d="M4 60C80 40 140 66 220 58S380 36 516 60" fill="none" stroke="#f4f6ff" stroke-width="7" stroke-linecap="round" pathLength="100" stroke-dasharray="0 200"/><g class="bl"><circle r="13" fill="#f4f6ff" stroke="#131b3c" stroke-width="3"/><path d="M-6-4l4-3M4 5l4-3M-3 7l3 1" stroke="#8fa4dc" stroke-width="2.6" stroke-linecap="round"/></g></svg></div></div>`);
    page('title', 'shade', `<div class="col">${LOGO}<p class="sub">You only ever learned one spell. You learned it very, very well.</p><div class="how"><div class="pick3">${pickHard}</div><small></small></div><div class="menu">
      <button data-do="cont" style="display:none">Go on<small></small></button>
      <button data-do="long">The Long Winter<small>Put out five fires, grow your snowflake, face the stove. About ten minutes.</small></button>
      <button data-do="free">Free Snow<small>Every spell unlocked and a whole valley to knock over.</small></button>
      <button data-do="bossrun">Cinderbelly<small>Pick twelve powers and go straight to the boss.</small></button>
      <button data-do="help">How to play</button><button data-do="settings">Settings</button></div></div><div class="note"></div>`);
    page('pause', 'shade', `<div class="col"><h2>Paused</h2><div class="menu"><button data-do="resume">Back to the snow</button><button data-do="tree">Snowflake</button><button data-do="help">How to play</button><button data-do="settings">Settings</button><button data-do="title">Leave to the title</button></div></div>`);
    page('help', 'shade', `<div class="col"><h2>How to play</h2><div class="list">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>Move. <kbd>Shift</kbd> dashes, hold it to run. <kbd>F</kbd> dashes too.</span>
      <span>${mouse('left')}</span><span>Throw a snowball. Hold to pack a big one. Let go, and it stays over your head.</span>
      <span>${mouse('wheel')}</span><span>Wind up and hurl the big one. The more you turn, the further it flies. Turn back to put it away. A click throws it too.</span>
      <span>${mouse('right')} or <kbd>Q</kbd></span><span>Pack the chosen spell the same way. Those from the sky fly up when you let go.</span>
      <span><kbd>1</kbd> to <kbd>9</kbd> or the wheel</span><span>Choose a spell, while your hands are empty.</span>
      <span><kbd>Space</kbd></span><span>Jump, and jump again in the air.</span>
      <span><kbd>E</kbd></span><span>Climb onto a big snowball and steer it. The one over your head is put down first. <kbd>Shift</kbd> up there makes it surge forward.</span>
      <span><kbd>Tab</kbd></span><span>Open your snowflake and spend points on it.</span>
      <span><kbd>V</kbd></span><span>View from further back.</span>
      <span><kbd>R</kbd></span><span>Put the valley back, in Free Snow.</span>
      <span><kbd>Esc</kbd> <kbd>M</kbd></span><span>Pause. Sound on and off.</span></div><div class="menu"><button data-do="back">Back</button></div></div>`);
    page('settings', 'shade', `<div class="col"><h2>Settings</h2><div class="set">
      <span>How hard</span><span class="pick3">${pickHard}</span>
      <span>Picture</span><span class="pick3">${['low', 'medium', 'high'].map((k) => `<button data-do="q-${k}">${{ low: 'Fast', medium: 'Fine', high: 'Best' }[k]}</button>`).join('')}</span>
      <label for="s-all">Sound</label><input id="s-all" data-set="all" type="range" min="0" max="1" step=".05">
      <label for="s-music">Music</label><input id="s-music" data-set="music" type="range" min="0" max="1" step=".05">
      <label for="s-sens">Mouse speed</label><input id="s-sens" data-set="sens" type="range" min=".2" max="3" step=".05">
      <span>Up and down</span><span class="pick3"><button data-do="i-0">Normal</button><button data-do="i-1">Reversed</button></span>
      <label for="s-shake">Camera shake</label><input id="s-shake" data-set="shake" type="range" min="0" max="1" step=".05">
      <label for="s-flash">Bright flashes</label><input id="s-flash" data-set="flash" type="range" min="0" max="1" step=".05"></div><div class="menu"><button data-do="back">Back</button></div></div>`);
    page('end', 'shade', `<div class="col"><h2>Winter stays</h2><div class="stats"></div><div class="menu"><button data-do="stay">Stay in the snow<small>Every spell unlocked, and all the time in the world.</small></button><button data-do="title">Back to the title</button></div></div>`);
    page('tree', 'tree', `<svg viewBox="-520 -480 1040 960" preserveAspectRatio="xMidYMid meet">${this.flakeSvg()}</svg><div class="pts2"></div><div class="side"></div><div class="foot"><kbd>Tab</kbd> back to the snow</div>`);
    this.nodes = {}; for (const n of this.pages.tree.querySelectorAll('.nd')) this.nodes[n.dataset.id] = n;
    this.cur = el('div', 'cur', '<svg viewBox="0 0 40 40" width="100%" height="100%" style="overflow:visible"><path d="M4 3l25 11-10 4-4 11z" fill="#f4f6ff" stroke="#131a38" stroke-width="2.6" stroke-linejoin="round"/></svg>'); r.append(this.cur); this.cx = innerWidth / 2; this.cy = innerHeight / 2;
    this.veil = el('div', 'veil'); r.append(this.veil);
    r.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !this.g.input.locked) this.press(b.dataset.do); const n = e.target.closest('.nd'); if (n && !this.g.input.locked) this.pickNode(n.dataset.id); });
    r.addEventListener('pointermove', (e) => { if (e.buttons || (!e.movementX && !e.movementY)) return; const b = e.target.closest('.menu button'); if (b) this.choose(b); });
    r.addEventListener('pointerover', (e) => { const n = e.target.closest('.nd'); if (n && !this.g.input.locked) this.look(n.dataset.id); });
    r.addEventListener('input', (e) => { const k = e.target.dataset?.set; if (!k) return; this.set[k] = +e.target.value; this.fill(e.target); this.apply(); write(this.set); });
    addEventListener('mousemove', (e) => { if (this.view !== 'tree' || !this.g.input.locked) return; this.cx = clamp(this.cx + e.movementX, 0, innerWidth - 2); this.cy = clamp(this.cy + e.movementY, 0, innerHeight - 2); this.cur.style.transform = `translate(${this.cx}px,${this.cy}px)`; const n = document.elementFromPoint(this.cx, this.cy)?.closest?.('.nd'); if (n) this.look(n.dataset.id); });
    addEventListener('mousedown', (e) => { if (this.view === 'tree' && this.g.input.locked && e.button === 0) { const n = document.elementFromPoint(this.cx, this.cy)?.closest?.('.nd'); if (n) this.pickNode(n.dataset.id); } });
    for (const i of r.querySelectorAll('input[type=range]')) { i.value = this.set[i.dataset.set]; this.fill(i); }
    this.pages.load.classList.add('on');
  }

  flakeSvg() {
    let s = '<g stroke="#31437f" stroke-width="2" fill="none" opacity=".55">';
    for (const r of [96, 206, 318, 430]) { let d = ''; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + Math.PI / 2; d += `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`; } s += `<path d="${d}z"/>`; }
    s += '</g>';
    const line = (id, d, arm, cls) => `<path class="${cls}" ${cls === 'armon' ? `data-for="${id}" pathLength="1"` : ''} style="--c:${COLOR[arm]}" d="${d}"/>`;
    let under = '', over = '';
    for (const id in NODES) {
      const n = NODES[id], [x, y] = at(id); let d;
      if (n.arm === 'mix') d = n.need.map((q) => { const [a, b] = at(q); return `M${a} ${b}Q${(a + x) / 2 + (n.tier === 1 ? 18 : 40)} ${(b + y) / 2} ${x} ${y}`; }).join('');
      else { const a = (ARM[n.arm] * Math.PI) / 180, r0 = n.tier === 1 ? 26 : OUT[n.tier - 1], r1 = OUT[n.tier], c = Math.cos(a), q = Math.sin(a), m = r1 - 56, tw = (g, l) => { const b = a + g; return `M${c * m} ${q * m}l${Math.cos(b) * l} ${Math.sin(b) * l}`; }; d = `M${c * r0} ${q * r0}L${x} ${y}${n.tier < 3 ? '' : ''}${tw(1.05, 44)}${tw(-1.05, 44)}`; if (n.tier === 3) { const t = r1 + 56; d += `M${x} ${y}L${c * t} ${q * t}`; } }
      under += line(id, d, n.arm, 'arm'); over += line(id, d, n.arm, 'armon');
    }
    s += under + over;
    s += `<g style="color:#f4f6ff" transform="translate(-34 -34)"><svg width="68" height="68" viewBox="0 0 64 64" class="ic">${icon('snow').replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg></g>`;
    for (const id in NODES) {
      const n = NODES[id], [x, y] = at(id), c = COLOR[n.arm], inner = icon(id).replace(/^<svg[^>]*>|<\/svg>$/g, ''), S = 0.86;
      s += `<g class="nd" data-id="${id}" style="--c:${c}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><path class="h1" d="M0-49L42-25 42 25 0 49-42 25-42-25z"/><g class="sc"><path class="h0" d="M0-46L40-23.500 41 23 0 46.500-40 23-40.500-23z"/><svg x="${-32 * S}" y="${-32 * S}" width="${64 * S}" height="${64 * S}" viewBox="0 0 64 64" class="ic" style="--a:${ACCENT[n.arm] || c}">${inner}</svg></g></g>`;
    }
    for (const k in LABEL) { const a = (ARM[k] * Math.PI) / 180, c = Math.cos(a), q = Math.sin(a), r = Math.abs(c) < 0.1 ? 446 : 470; const shift = Math.abs(c) < 0.1 ? [62, q * 374 + 11] : [c * r, q * r]; s += `<text class="lab" data-arm="${k}" style="--c:${COLOR[k]}${Math.abs(c) < 0.1 ? ';text-anchor:start' : ''}" x="${shift[0].toFixed(0)}" y="${shift[1].toFixed(0)}" >${LABEL[k]}</text>`; }
    return s;
  }

  // --------------------------------------------------------------------------------------- opening, closing

  load(k) { const p = this.pages.load, t = p.querySelector('.tr'), L = 100 * k; t.setAttribute('stroke-dasharray', `${L} 200`); const a = t.getPointAtLength(t.getTotalLength() * k); p.querySelector('.bl').setAttribute('transform', `translate(${a.x} ${a.y - 15}) rotate(${k * 900}) scale(${0.75 + k * 0.75})`); }

  // Every part of the interface once, hardly there at all, before the title opens. Browsers prepare for a kind of shadow
  // or letter the first time they draw it, and the picture would stand still for that in the middle of a fight.
  async warm() {
    const h = this.hud.cloneNode(true), q = (s) => h.querySelector(s), abc = 'Snowball Mage 0123456789', rim = el('div', 'page on rim'), l = [h, rim];
    h.classList.remove('off'); for (const s of ['.say', '.hint', '.boss']) q(s).classList.add('on');
    for (const s of ['.say .big', '.say p', '.goal', '.spell']) q(s).textContent = abc;
    q('.hint').innerHTML = `${abc} <kbd>Tab</kbd> ${mouse('left')} ${mouse('right')}`; q('.meter').classList.add('has'); q('.meter .pts').innerHTML = `${abc}<br><kbd>Tab</kbd>`; q('.meter .r2').setAttribute('stroke-dasharray', '40 200');
    h.querySelectorAll('.fires i').forEach((i, k) => { i.className = k % 2 ? 'out' : 'lit'; });
    q('.slots').innerHTML = Object.keys(NODES).map((id, i) => slot(id, i % 10)).join(''); [...q('.slots').children].forEach((d, i) => { d.classList.toggle('pick', i === 1); d.querySelector('.cd').style.setProperty('--p', i % 3 ? 0.4 : 0); });
    q('.marks').innerHTML = `<i class="edge" style="transform:translate(40vw,40vh)">${edged('flame')}<span>25 m</span></i>`;
    // The same shadows cut off by the edge of the screen, in all sizes: browsers draw those another way.
    rim.innerHTML = [0.95, 1.12, 1.35, 1.6, 1.9, 2.15, 2.6, 3.2, 4, 5].map((k, i) => `<div style="position:absolute;top:${i * 10}%;left:-.4em;font-size:calc(var(--u) * ${k})"><span class="edge">${abc}</span></div>`).join('');
    for (const n of ['tree', 'pause', 'end', 'help']) { const p = this.pages[n].cloneNode(true); p.classList.add('on'); l.push(p); }
    for (const e of l) { e.classList.add('warm'); this.root.append(e); }
    // And small changes to them, which are painted by halves: a bar that goes down, a fire that goes out, a new word.
    const all = (m, f) => { for (const e of l) e.querySelectorAll(m).forEach(f); };
    for (let i = 0; i < 8; i++) {
      await new Promise((ok) => { requestAnimationFrame(ok); setTimeout(ok, 200); });
      all('.bar', (e) => bar(e, 0.9 - i * 0.11, 0.95 - i * 0.07)); all('.fires i', (e, k) => { e.className = (k + i) % 2 ? 'out' : 'lit'; }); all('.meter .r2', (e) => e.setAttribute('stroke-dasharray', `${i * 9} 200`));
      if (i % 2) all('.say p, .goal, .spell, .rim span', (e) => { e.textContent = `${abc} ${i}`; }); all('.meter', (e) => { e.style.transform = `scale(${1 + i * 0.03})`; });
    }
    for (const e of l) e.remove();
  }

  // Something this browser cannot do.
  broken(e) { const gl = !document.createElement('canvas').getContext('webgl2'); this.pages.load.querySelector('.track').outerHTML = `<p class="sub">${gl ? 'This browser has no WebGL 2, which the snow is made of. A current Firefox, Chrome, Edge or Safari has it.' : 'Something went wrong while loading. Reloading the page usually helps.'}</p>`; void e; }

  // The graphics card has dropped the picture. late: it is not coming back by itself.
  lost(on, late) {
    let p = this.gone;
    if (!on) { p?.remove(); this.gone = null; if (this.view === 'play') this.open('pause'); return; }
    if (!p) { p = this.gone = el('div', 'page load on'); this.root.append(p); }
    p.innerHTML = late ? '<div class="col"><p class="sub">The graphics card is out of room. Closing other heavy programs helps.</p><div class="menu"><button class="at">Load the page again</button></div></div>' : '<div class="col"><p class="sub">The graphics card dropped the picture. Painting it again.</p></div>';
    const b = p.querySelector('button'); if (b) b.onclick = () => location.reload();
  }

  open(v) {
    const g = this.g, was = this.view; this.view = v; this.choose(null);
    for (const k in this.pages) this.pages[k].classList.toggle('on', k === v);
    this.hud.classList.toggle('off', v !== 'play');
    g.input.active = v === 'play' || v === 'tree';
    if (v === 'play') { g.paused = false; g.playing = true; g.input.lock(); } else if (v !== 'title' && v !== 'load') { g.playing = false; g.paused = v !== 'end'; g.spells.drop(); g.input.keys.clear(); }
    if (v !== 'play' && v !== 'tree') g.input.unlock();
    this.cur.classList.toggle('on', v === 'tree' && g.input.locked);
    if (v === 'tree') { this.showTree(); this.cx = innerWidth * 0.36; this.cy = innerHeight * 0.5; this.cur.style.transform = `translate(${this.cx}px,${this.cy}px)`; this.seen.tab = true; }
    if (v === 'end') this.ending();
    if (v === 'title') { this.left(); this.mark(); }
    if (v === 'settings' || v === 'help') this.from = was === 'settings' || was === 'help' ? this.from : was;
    if (v === 'settings') this.mark();
    const first = [...(this.pages[v]?.querySelectorAll('.menu button') || [])].find((b) => b.style.display !== 'none'); if (first && this.byKey) this.choose(first, true);
  }
  note() { const b = this.g.story.best, k = ['0', '', '2'][this.set.hard], n = HARD[this.set.hard].name; return [b['long' + k] && `Best winter as ${n} ${clock(b['long' + k])}`, b['boss' + k] && `Best Cinderbelly as ${n} ${clock(b['boss' + k])}`].filter(Boolean).join('   '); }
  // A winter that was left waits at the top of the title.
  left() {
    const w = (this.winter = this.g.story.saved()), P = this.pages.title, a = P.querySelector('[data-do="cont"]'), b = P.querySelector('[data-do="long"] small');
    a.style.display = w ? '' : 'none'; this.sure = false; this.longText ??= b.textContent; b.textContent = this.longText;
    if (w) { const n = w.out.length; a.querySelector('small').textContent = `The Long Winter, ${n ? `${['', 'one fire', 'two fires', 'three fires', 'four fires', 'all five fires'][n]} out, ` : ''}${clock(w.time)} in`; }
  }
  // One marker for the whole menu: it goes where the mouse or the keys went last.
  choose(b, quiet) {
    if (b === this.hov) return; this.hov?.classList.remove('at'); this.hov = b; if (!b) { document.activeElement?.blur?.(); return; }
    b.classList.add('at'); b.focus({ preventScroll: true }); if (!quiet) this.g.sound.play('ui_move', { v: 0.25, clear: true });
  }

  press(what) {
    const g = this.g; g.sound.wake();
    if (what.startsWith('h-')) { this.set.hard = +what.slice(2); g.sound.play('ui_ok', { v: 0.4, clear: true }); this.mark(); write(this.set); g.story.tell(); if (g.story.mode !== 'title') g.story.easiest = Math.min(g.story.easiest, this.set.hard); return; }
    if (what.startsWith('q-') || what.startsWith('i-')) { const q = what[0] === 'q'; if (q) this.set.quality = what.slice(2); else this.set.invert = what === 'i-1'; g.sound.play('ui_ok', { v: 0.4, clear: true }); this.mark(); write(this.set); this.apply(q); return; }
    g.sound.play(what === 'back' || what === 'title' ? 'ui_back' : 'ui_ok', { v: 0.5, clear: true });
    if (what === 'cont') { if (this.winter) this.start('long', this.winter); return; }
    if (what === 'long' && this.winter && !this.sure) { this.sure = true; this.pages.title.querySelector('[data-do="long"] small').textContent = 'This starts over, and the winter you left is gone. Press again to do it.'; return; }
    if (what === 'long' || what === 'free') { this.start(what); return; }
    if (what === 'bossrun') { this.start('boss'); return; }
    if (what === 'resume') { this.open('play'); return; }
    if (what === 'back') { this.open(this.from || 'title'); return; }
    if (what === 'stay') { g.story.stay(); return; }
    if (what === 'title') { this.fade(1, 0.35); setTimeout(async () => { await g.story.title(); this.open('title'); this.fade(0, 0.6); }, 380); return; }
    this.open(what);
  }
  async start(mode, left) { const g = this.g; g.input.active = true; g.input.lock(); this.starting = true; await g.story.begin(mode, left); this.starting = false; }

  // The story says that play has begun.
  begin(mode) {
    this.mode = mode; this.open('play'); this.boss(false); this.fires(); this.slots(); this.hintNow = null; this.hintT = 0; this.seen = mode === 'long' ? { t0: this.g.time } : { ...ALL };
    this.e.fires.style.display = mode === 'long' ? '' : 'none'; this.e.meter.style.display = mode === 'free' ? 'none' : ''; this.marks(true);
  }

  // Keys while something of ours is open; true when used up.
  key(k, e) {
    const g = this.g; this.byKey = true; setTimeout(() => { this.byKey = false; }, 60);
    if (this.view === 'load') return true;
    if (k === 'Tab') {
      e?.preventDefault?.();
      if (this.view === 'play' && !g.pl.down) { this.open('tree'); g.sound.play('ui_ok', { v: 0.4, clear: true }); return true; }
      if (this.view === 'tree') { this.open('play'); g.sound.play('ui_back', { v: 0.4, clear: true }); return true; }
      return true;
    }
    if (k === 'Escape' || k === 'KeyP') {
      if (this.view === 'play') this.open('pause'); else if (this.view === 'tree') this.open('play'); else if (this.view === 'pause') this.open('play'); else if (this.view === 'settings' || this.view === 'help') this.open(this.from || 'title');
      return true;
    }
    if (this.view === 'play') {
      if (!g.input.locked) g.input.lock(); // browsers refuse the pointer for a moment after Esc
      if (k === 'KeyR' && g.story.mode === 'free') { this.reset(); return true; }
      if (k === 'KeyV') { g.camera.far = !g.camera.far; return true; }
      return false;
    }
    if (['ArrowDown', 'ArrowUp', 'KeyS', 'KeyW'].includes(k) && this.pages[this.view]) { const b = [...this.pages[this.view].querySelectorAll('.menu button')].filter((q) => q.style.display !== 'none'), i = b.indexOf(this.hov), d = k === 'ArrowDown' || k === 'KeyS' ? 1 : -1, n = i < 0 && d < 0 ? b.length - 1 : (i + d + b.length) % b.length; if (b.length && !(document.activeElement instanceof HTMLInputElement)) this.choose(b[n]); }
    return true;
  }
  async reset() { const g = this.g; if (this.busy) return; this.busy = true; this.fade(1, 0.2); g.sound.play('rewind', { v: 0.4, rate: 1.5 }); await new Promise((ok) => setTimeout(ok, 230)); const p = { x: g.pl.x, z: g.pl.z }, inside = g.world.structs.some((s) => s.count > 60 && Math.hypot(s.x - p.x, s.z - p.z) < 15); await g.restart(); g.physics.send({ t: 'put', x: inside ? -6 : p.x, z: inside ? 82 : p.z }); g.physics.send({ t: 'god', on: true }); g.spells.apply(); this.fade(0, 0.5); this.busy = false; }
  // The pointer was let go by the browser: that means a pause.
  unlocked() { if (this.view === 'play' && !this.starting) this.open('pause'); else if (this.view === 'tree') this.cur.classList.remove('on'); }

  // ---------------------------------------------------------------------------------------------- settings

  fill(i) { i.style.setProperty('--f', `${((i.value - i.min) / (i.max - i.min)) * 100}%`); }
  mark() { this.pages.title.querySelector('.how small').textContent = HARD[this.set.hard].text; this.pages.title.querySelector('.note').textContent = this.note(); for (const b of this.root.querySelectorAll('.pick3 button')) b.classList.toggle('on', b.dataset.do === `h-${this.set.hard}` || b.dataset.do === 'q-' + this.set.quality || b.dataset.do === 'i-' + +this.set.invert); }
  apply(quality) { const g = this.g, s = this.set; g.sound.vol.all = s.all; g.sound.vol.music = s.music; g.input.sens = s.sens; g.input.invert = s.invert; if (g.camera) g.camera.shake = s.shake; g.flashK = s.flash; if (quality) g.quality(s.quality); }

  // ------------------------------------------------------------------------------------------ the snowflake

  showTree() {
    const g = this.g, s = g.spells, pts = g.story.points, free = g.story.mode === 'free';
    for (const id in this.nodes) { const n = this.nodes[id], has = s.know.has(id), can = s.can(id); n.classList.toggle('has', has); n.classList.toggle('can', can && !has); n.classList.toggle('pay', can && pts > 0); }
    for (const l of this.pages.tree.querySelectorAll('.armon')) l.classList.toggle('on', s.know.has(l.dataset.for));
    const late = s.spent() >= LATE_AT; for (const t of this.pages.tree.querySelectorAll('.lab')) t.classList.toggle('shut', !late && (t.dataset.arm === 'gravity' || t.dataset.arm === 'time'));
    this.pages.tree.querySelector('.pts2').textContent = free ? 'Every arm is open' : pts === 0 ? 'No points to spend' : pts === 1 ? 'One point to spend' : `${pts} points to spend`;
    if (!this.lookAt || !this.nodes[this.lookAt]) this.lookAt = ['hands', 'cinder', 'hail'].find((k) => s.can(k)) || 'hands';
    this.look(this.lookAt, true);
  }
  look(id, again) {
    if (this.lookAt === id && !again) return;
    if (this.lookAt !== id) this.g.sound.play('ui_move', { v: 0.22, clear: true });
    this.lookAt = id; for (const k in this.nodes) this.nodes[k].classList.toggle('at', k === id);
    const g = this.g, s = g.spells, n = NODES[id], has = s.know.has(id), can = s.can(id), miss = n.need.filter((k) => !s.know.has(k)), i = s.slots.indexOf(id);
    const list = (l) => l.map((k) => NODES[k].name).join(' and ');
    const quiet = g.story.mode === 'free' && !n.spell;
    let state; if (quiet) state = has ? 'Click to leave it out.' : 'Click to add it.'; else if (has) state = 'You know this.'; else if (n.late && s.spent() < LATE_AT) state = `Opens after ${LATE_AT} points. You have spent ${s.spent()}.`; else if (miss.length) state = `Needs ${list(miss)} first.`; else state = g.story.points > 0 ? 'Click to grow it.' : 'You need a point. Break things to earn one.';
    const how = n.spell ? (has ? `${KEYS[i] ? `<kbd>${KEYS[i]}</kbd> chooses it, ` : ''}${mouse('right')} casts it.` : `A spell. ${mouse('right')} casts it.`) : 'Always at work once you have it.';
    const p = this.pages.tree.querySelector('.side'); p.style.setProperty('--c', COLOR[n.arm]);
    p.innerHTML = `<div style="color:${COLOR[n.arm]};--a:${ACCENT[n.arm] || '#fff'}">${icon(id)}</div><h3>${n.name}</h3><p>${n.text}</p><p class="how">${how}</p><p class="${quiet || (can && !has && g.story.points > 0) ? 'go' : 'how'}">${state}</p>`;
  }
  pickNode(id) {
    const g = this.g; this.look(id);
    // In Free Snow the powers that work by themselves can be left out and put back.
    if (g.story.mode === 'free' && !NODES[id].spell) { const k = g.spells.know, on = !k.has(id); if (on) k.add(id); else k.delete(id); g.spells.apply(); g.sound.play(on ? 'unlock' : 'ui_back', { v: 0.6, clear: true }); this.showTree(); return; }
    if (g.story.learn(id)) { const n = this.nodes[id]; n.classList.remove('born'); void n.getBoundingClientRect(); n.classList.add('born'); this.showTree(); this.slots(); if (NODES[id].spell && !this.seen.cast) this.wantCast = true; } else if (!g.spells.know.has(id)) g.sound.play('ui_back', { v: 0.35, clear: true });
  }
  lateOpen() { this.sayLate = true; }

  // --------------------------------------------------------------------------------------- while playing

  slots() {
    this.e.slots.innerHTML = this.g.spells.slots.map((id, i) => slot(id, KEYS[i] || '')).join('');
    this.slotEls = {}; for (const d of this.e.slots.children) this.slotEls[d.dataset.s] = { d, cd: d.querySelector('.cd'), p: -1 };
    this.pickChanged(true);
  }
  pickChanged(quiet) { const s = this.g.spells, id = s.spell; for (const k in this.slotEls || {}) this.slotEls[k].d.classList.toggle('pick', k === id); this.e.spell.innerHTML = id ? NODES[id].name : ''; this.spellT = quiet ? 3 : 2.2; }
  notReady(id) { const q = this.slotEls?.[id]?.d; if (!q) return; q.classList.remove('no'); void q.offsetWidth; q.classList.add('no'); }
  nudge(t) { if (this.g.time - (this.nudged || -9) < 3 && this.nudgeText === t) return; this.nudged = this.g.time; this.nudgeText = t; this.e.hint.innerHTML = t; this.e.hint.classList.add('on'); this.hintHold = 2.6; }
  say(big, sec = 4, small = '') { this.e.sayB.textContent = big; this.e.sayP.textContent = small; this.e.say.classList.add('on'); this.said = sec; }
  fires() { const g = this.g; FIRES.forEach((f, i) => { const h = g.hearths.find((q) => q.s.name === f), out = !!(h && (h.out || h.counted)); this.e.fire[i].classList.toggle('out', out); this.e.fire[i].classList.toggle('lit', !out); }); }
  flake() { const m = this.e.meter; if (this.g.time - (this.bumpT || 0) > 0.3) { this.bumpT = this.g.time; m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); } }
  point() { this.pointT = 1; }
  boss(on) { this.e.boss.classList.toggle('on', on); this.bossOn = on; this.e.fires.style.display = on || this.mode !== 'long' ? 'none' : ''; }
  hit() { this.hitT = 1; }
  fade(to, sec) { this.veil.style.transition = `opacity ${sec}s`; this.veil.style.opacity = to; }

  ending() { const g = this.g, s = g.stats, st = g.story; this.pages.end.querySelector('.stats').innerHTML = [['Time', clock(st.time) + (st.record ? ', your best yet' : '')], ['Snowballs thrown', s.thrown], ['Pieces knocked down', s.broken], ['Rides taken', s.rides]].map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join(''); }

  put(e, v, k = 'v') { const w = `${v}`; if (e['_' + k] !== w) { e['_' + k] = w; e.style.setProperty('--' + k, w); return true; } return false; }

  // How far the throw is wound up: n notches. d: 1 one more, −1 one less, 0 over.
  gauge(n, d) { this.e.notch.forEach((q, i) => { q.classList.toggle('on', i < n); if (d > 0 && i === n - 1) { q.classList.remove('pop'); void q.getBoundingClientRect(); q.classList.add('pop'); } }); }

  update(dt) {
    const g = this.g, pl = g.pl, s = g.spells, E = this.e;
    if (this.said > 0) { this.said -= g.paused ? 0 : dt; if (this.said <= 0) E.say.classList.remove('on'); }
    if (this.view !== 'play') return;
    // crosshair: grows with the snowball
    const k = s.charge > 0 ? Math.min(1, s.charge / (s.forge.max || s.maxR())) : 0, dash = `${(k * 100).toFixed(1)} 200`; if (dash !== this.last.dash) { this.last.dash = dash; E.ring.setAttribute('stroke-dasharray', dash); E.ringb.setAttribute('stroke-dasharray', dash); E.ring.style.opacity = E.ringb.style.opacity = k > 0 ? 1 : 0; }
    const own = s.carry.on ? (s.carry.on.go ? 2 : 1) : 0; if (own !== this.last.own) { this.last.own = own; E.gauge.setAttribute('class', own === 2 ? 'ga on out' : own ? 'ga on' : 'ga'); if (own === 1 && !s.carry.step) this.gauge(0, 0); }
    this.hitT = Math.max(0, (this.hitT || 0) - dt * 5); const tk = (1 + this.hitT * 0.55 + (1 - clamp01((g.time - s.lastThrow) / 0.18)) * 0.22).toFixed(3); if (tk !== this.last.tk) { this.last.tk = tk; E.ticks.style.transform = `scale(${tk})`; }
    // health, dashes
    const hp = clamp01(pl.hp / 100); this.hpS = this.hpS === undefined ? hp : hp < this.hpS ? Math.max(hp, this.hpS - dt * 0.45) : hp; bar(E.hpBar, hp, this.hpS); E.health.classList.toggle('low1', hp < 0.3 && hp > 0);
    const nd = s.know.has('wind') ? 2 : 1; E.dash.forEach((d, i) => { d.style.display = i < nd ? '' : 'none'; d.classList.toggle('used', i >= pl.dashes); });
    // spells
    for (const id in this.slotEls) { const q = this.slotEls[id], c = Math.round(clamp01((s.cd[id] || 0) / (NODES[id].cd * s.half)) * 100) / 100; if (c !== q.p) { if (c === 0 && q.p > 0) { q.d.classList.remove('ready'); void q.d.offsetWidth; q.d.classList.add('ready'); } q.p = c; q.cd.style.setProperty('--p', c); q.d.querySelector('.ic').style.opacity = c > 0 ? 0.55 : 1; } }
    this.spellT = Math.max(0, (this.spellT || 0) - dt); const so = this.spellT > 0 ? 1 : 0; if (so !== this.last.so) { this.last.so = so; E.spell.style.opacity = so; }
    // the meter
    const st = g.story, f = clamp01(st.flakes / priceOf(st.earned)), md = `${(f * 100).toFixed(1)} 200`; if (md !== this.last.md) { this.last.md = md; E.meterR.setAttribute('stroke-dasharray', f > 0.004 ? md : '0 200'); }
    if (st.points !== this.last.pts) { this.last.pts = st.points; E.meter.classList.toggle('has', st.points > 0 && this.mode !== 'free'); E.pts.innerHTML = `${st.points === 1 ? 'One point' : `${st.points} points`}<br><kbd>Tab</kbd>`; }
    if (st.goal !== this.last.goal) { this.last.goal = st.goal; E.goal.textContent = st.goal; }
    if (this.bossOn && g.boss) { bar(E.bossBar, clamp01(g.boss.hp / LIFE), clamp01(g.boss.show / LIFE)); }
    this.marks();
    this.teach(dt);
  }

  // Where the fires are, when they are out of sight or far off.
  marks(again) {
    const g = this.g, E = this.e;
    if (again || !this.mk) { E.marks.textContent = ''; this.mk = this.mode === 'long' ? g.hearths.map((h) => { const i = el('i', 'edge', edged('flame') + '<span></span>'); E.marks.append(i); return { h, i, s: i.querySelector('span') }; }) : []; }
    const m = g.engine.cam, W = innerWidth, H = innerHeight, v = m.matrixWorldInverse.elements, t = Math.tan((m.fov * Math.PI) / 360), pad = H * 0.07;
    for (const q of this.mk) {
      const h = q.h, y = h.peak + 2.5, x0 = h.x, z0 = h.z, d = Math.hypot(h.x - g.pl.x, h.z - g.pl.z), show = !h.out && !h.counted && d > 26 && !this.bossOn;
      // They step back while something is being said where they stand.
      const o = !show ? 0 : this.said > 0 && q.py < H * 0.36 && Math.abs(q.px - W / 2) < W * 0.24 ? 0.12 : 1;
      if (o !== q.on) { q.on = o; q.i.style.opacity = o; }
      if (!show) continue;
      const x = v[0] * x0 + v[4] * y + v[8] * z0 + v[12], yy = v[1] * x0 + v[5] * y + v[9] * z0 + v[13], z = -(v[2] * x0 + v[6] * y + v[10] * z0 + v[14]);
      let sx = x / (Math.max(0.01, Math.abs(z)) * t * m.aspect), sy = yy / (Math.max(0.01, Math.abs(z)) * t);
      if (z < 0) { sx = Math.sign(sx || 1) * 9; sy = 0; }
      const px = clamp((sx * 0.5 + 0.5) * W, pad, W - pad), py = clamp((0.5 - sy * 0.5) * H, pad * 2.2, H - pad * 3.4); q.px = px; q.py = py;
      q.i.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%)`; const w = `${Math.round(d / 5) * 5} m`; if (w !== q.w) q.s.textContent = q.w = w;
    }
  }

  // The first few times something hot gets onto the ball.
  climbed() { if (this.view !== 'play' || (this.climbs = (this.climbs || 0) + 1) > 3 || this.climbs === 2) return; this.nudge('Something hot is climbing your ball. Swerve hard to shake it off.'); }

  // One thing at a time, each until it has been done.
  teach(dt) {
    const g = this.g, s = g.spells, S = this.seen, E = this.e, pl = g.pl;
    if (this.hintHold > 0) { this.hintHold -= dt; if (this.hintHold > 0) return; this.hintNow = null; E.hint.classList.remove('on'); this.hintT = 0.4; }
    if (g.speed > 2) S.walk = (S.walk || 0) + dt;
    if (g.stats.thrown > 1) S.thrown = true; if (s.carry.on || g.stats.hurled) S.big = true; S.hurl = Math.max(S.hurl || 0, g.stats.hurled || 0); if (pl.ride) S.ride = (S.ride || 0) + dt; if (g.stats.surged) S.surge = true; if (g.stats.thrown && s.holding === 'right') S.cast = true;
    if (s.slots.length > 1 && s.pick !== this.pick0) { if (this.pick0 !== undefined && this.view === 'play') S.wheel = (S.wheel || 0) + 1; this.pick0 = s.pick; }
    let near = false; for (const b of g.balls.map.values()) if (b.r > 0.6 && Math.hypot(b.x - pl.x, b.z - pl.z) < 9 + b.r) near = true;
    const lost = !g.input.locked && !g.input.free; this.lostT = lost ? (this.lostT || 0) + dt : 0;
    const L = [
      [this.lostT > 0.7, () => 'Click to look around'],
      [!(S.walk > 1.1), () => `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, <kbd>Shift</kbd> to run`],
      [!S.thrown, () => `${mouse('left')} throws a snowball`],
      [!S.big, () => `Hold ${mouse('left')} to pack a big one, then let go`],
      [s.carry.on && !((S.hurl || 0) > 1), () => `Turn ${mouse('wheel')} up to throw it. The more you turn, the further it flies`],
      [g.story.points > 0 && !S.tab, () => '<kbd>Tab</kbd> opens your snowflake. You have a point to spend'],
      [s.slots.length > 0 && !S.cast, () => `${mouse('right')} casts ${NODES[s.spell]?.name || 'your spell'}`],
      [near && !S.ride && S.big, () => '<kbd>E</kbd> climbs onto the snowball'],
      [s.carry.on && !s.carry.on.id && !S.ride && S.hurl > 1, () => '<kbd>E</kbd> puts it down and climbs on'],
      [pl.ride && S.ride > 2.5 && !S.surge, () => '<kbd>Shift</kbd> makes the ball surge forward'],
      [s.slots.length > 1 && !S.wheel && !s.carry.on, () => `Turn ${mouse('wheel')} to choose another spell`],
    ];
    const k = L.findIndex(([on]) => on), key = k < 0 || (S.off && k > 0) ? null : k;
    if (key !== this.hintNow) { this.hintT = (this.hintT || 0) - dt; if (this.hintT <= 0) { this.hintNow = key; if (key === null) E.hint.classList.remove('on'); else { E.hint.innerHTML = L[key][1](); E.hint.classList.add('on'); } this.hintT = 0.5; } else E.hint.classList.remove('on'); }
    if (this.sayLate) { this.sayLate = false; this.say('Two more arms open', 4.5, 'Gravity and time are yours to grow'); }
  }
}
const ALL = { walk: 9, thrown: true, big: true, tab: true, cast: true, hurl: 9, ride: 9, surge: true, wheel: 9, off: true };

// A bar with hand-cut ends: dark bed, what was just lost, what is left.
const SHAPE = 'M6 18L10 3 494 6 488 34 4 36z', BAR = `<svg viewBox="0 0 500 40" preserveAspectRatio="none"><path d="${SHAPE}" transform="translate(0 6)" fill="#0c1230" stroke="#0c1230" stroke-width="3" vector-effect="non-scaling-stroke" opacity=".34"/><path d="${SHAPE}" fill="#131a38" fill-opacity=".82" stroke="#0c1230" stroke-width="9" vector-effect="non-scaling-stroke" style="stroke-width:3px"/><path class="lost" d="${SHAPE}" fill="#fff" opacity=".85"/><path class="now" d="${SHAPE}" style="fill:var(--b)"/><path class="top1" d="M9 5L494 8 493 15 7 14z" fill="#fff" opacity=".3"/></svg>`;
function bar(e, a, b) { const A = `${(a * 100).toFixed(1)}`, B = `${(b * 100).toFixed(1)}`; if (e._a !== A) { e._a = A; const c = `inset(0 ${(100 - A).toFixed(1)}% 0 0)`; e.querySelector('.now').style.clipPath = c; e.querySelector('.top1').style.clipPath = c; } if (e._b !== B) { e._b = B; e.querySelector('.lost').style.clipPath = `inset(0 ${(100 - B).toFixed(1)}% 0 0)`; } }
const LOGO = '<img class="logo" src="logo.webp" alt="Snowball Mage" draggable="false">';
const read = () => { try { return JSON.parse(localStorage.getItem('snowball-mage.settings')) || {}; } catch { return {}; } };
const write = (s) => { try { localStorage.setItem('snowball-mage.settings', JSON.stringify(s)); } catch { /* private window */ } };
void LOW;
