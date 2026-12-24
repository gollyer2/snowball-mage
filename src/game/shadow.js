// How the Worldfold Snowball is earned. Once all of Gravity and Time is known the air over the frozen lake has a crack, as if
// the picture of the world were paper; behind it is night, and out of it steps one's own shadow. It is a minute ahead: it
// knows every throw one repeats, and it has all the spells one has learnt.
// The simulation knows it as a handful of spheres, the way it knows the stove ('boss'); everything else happens here.
import { angleDelta, clamp, clamp01, damp, lerp, smooth, TAU } from '../core/util.js';
import { S } from '../render/particles.js';
import { CRACK, Cut, DarkBalls, makeCrack, makeMirror, makeStars, makeStill, STARS } from '../render/night.js';
import { U } from '../render/glsl.js';
import { setMood } from '../render/sky.js';
import { floorAt, LAKE, overLake } from '../world/height.js';
import { K, TINT } from './kinds.js';
import { Mage } from './mage.js';
import * as winter from './save.js';
import { NODES } from './spells.js';
import { facing } from './windows.js';

const EDGE = 30, ROOM = 25;                 // where the snow hangs · how far out it goes itself
const LIFE = 100, PARTS = [100, 68, 34, 0]; // three parts, in hundredths of its life
const MOST = 1.0, WIDE = 4.2, FLOOD = 3.8, EBB = 1.15; // what one blow can take, what one in an opening, and what many of them together
const STALE = [0.14, 0.34, 0.2];           // what is left of a blow it has seen coming: while it moves, while it is busy, while it stands open
const BITE = [0.5, 0.68, 0.98], DEEP = [1, 0.8, 0.62], GIFT = 40; // it grows sterner with every third: how hard it hits, how easily its stars go out; and the warmth they give when a third has gone
const KNOWN = 6.5;                          // for so many seconds it remembers what it has seen thrown
const COLD = [2.2, 3.0, 4.6], BLUE = [0.55, 0.95, 2.0], R = Math.random, r2 = (k) => (Math.random() - 0.5) * k;
const DARK = { crack: 'The air over the lake has torn', come: 'Your Shadow', known: 'It knows that one' };
const GOLD = [1.35, 0.82, 0.28];            // the only warm light in that night: now
const FORM = 2.05 / 0.72, GROW = 1.0, SHUT = GROW + FORM * 0.955; // the end: the sound of the ball that folds itself, only slower and deeper, and its beats

export class Shadow {
  constructor(g, gltf) {
    this.g = g; this.on = false; this.deep = 0; this.k = 0; this.dark = 0; this.shots = []; this.falls = []; this.wells = []; this.wait = [];
    const e = g.engine, H = g.world.H; this.cut = new Cut(e, gltf, g.moves.ghosts.geo); this.balls = new DarkBalls(e); this.crack = makeCrack(e); this.mirror = makeMirror(e); this.stars = makeStars(e);
    this.still = makeStill(e, (x, z) => floorAt(H, x, z), EDGE);
    const own = (value) => ({ value, writable: true }), me = (this.me = { x: CRACK.x, y: LAKE.level, z: CRACK.z, vx: 0, vy: 0, vz: 0, ground: 1, ride: 0, glide: 0, dash: 0, down: 0, skate: 0, carve: 0, ice: 0, air: 0, wall: 0, hook: 0 });
    // The same figure with the same movements, only that somebody else moves it.
    this.eye = { yaw: 0, pitch: 0, free: null, dist: 9 }; this.arms = { carry: { on: null }, charge: 0, holding: null, held: 0, release: 0, kind: 0, plainT: -9, casting: null, spell: null, cd: {} };
    const no = { play() {}, print() {}, stride() {} };
    this.world = Object.create(g, { pl: own(me), spells: own(this.arms), camera: own(this.eye), portrait: own({ on: false }), powers: own(null), leaps: own(null), moves: own(null), cheer: own(false), speed: own(0), move: own({ mx: 0, mz: 0 }), sound: own(no), snow: own(no) });
    this.fig = new Mage(this.world, gltf, this.cut); this.up = [0, 0, 0, 0]; this.vel = [0, 0, 0]; this.clear();
  }

  // ------------------------------------------------------------------------------------ before and after

  clear() {
    const g = this.g; this.tidy(); if (this.on && g.cur) { g.physics.send({ t: 'bossGone' }); g.physics.send({ t: 'tug' }); }
    this.on = false; this.act = null; this.shots.length = this.falls.length = this.wells.length = this.wait.length = 0; this.halt = 0; this.deep = 0; this.k = 0; this.solid = false; this.end = null; this.two = null; this.next = null; this.there = 0; this.open = 0; this.flash = 0; this.inv = 0;
    this.cut.hide(); this.balls.begin(); this.balls.end(); this.crack.m.visible = this.mirror.m.visible = this.still.m.visible = false; this.stars.show(0, 0, 0, 0, [1, 0], 1);
    if (this.dark > 0) { this.dark = 0; g.story.moodNow = -1; } this.told = false; this.asked = false;
  }
  // Whatever it has borrowed goes back: the eye, the hand, the silence, the two balls.
  tidy() {
    const g = this.g, e = this.end, X = g.balls?.extra, out = (o) => { const i = o && X ? X.indexOf(o) : -1; if (i >= 0) X.splice(i, 1); }; out(this.mock?.o); this.mock = null; out(e?.o); this.recall(true);
    if (e?.won) { e.o = null; g.camera.free = null; g.camera.mix = 0; g.ui?.scene(false); g.sound.hush?.(0); if (!e.done) g.sound.unfold?.(); if (g.mage) g.mage.face = null; if (g.worldfold) g.worldfold.hand = null; this.world.powers = null; }
  }
  // The belt of spells shows what it still remembers.
  recall(none) {
    const l = this.g.ui?.slotEls; if (!l || (none && !this.marked)) return; this.marked = !none;
    for (const id in l) { const k = id === 'flurry' ? 'flurry' : NODES[id]?.kind, w = none ? -99 : Math.max(this.seen[k] ?? -99, this.seen[k + 'b'] ?? -99); l[id].d.classList.toggle('known', this.t - w < KNOWN); }
  }
  // Whom a throw means while it is there.
  get body() { return this.on && this.solid && this.inv <= 0 ? this : null; }
  get hp() { return this.life; }
  get bite() { return BITE[this.part] ?? 1; }
  get x() { return this.me.x; } get y() { return this.me.y; } get z() { return this.me.z; }
  get calls() { const g = this.g, s = g.story; return g.engine.dark && s.mode === 'long' && !s.over && g.spells.ripe() && !g.spells.know.has('worldfold') && !g.boss.on; }

  say(...a) { this.g.ui.say(...a); }
  later(t, f) { this.wait.push({ t, f }); }
  snd(n, o = {}) { this.g.sound.play(n, { ref: 40, ...o }); }

  // E in front of the crack.
  ask() { const g = this.g, p = g.pl; if (this.on || this.k < 0.9 || g.spells.carry.on || p.ride || p.down || Math.hypot(p.x - CRACK.x, p.z - CRACK.z) > 16) return false; this.start(); return true; }

  start() {
    const g = this.g, p = g.pl; if (this.on) return; this.clear(); this.on = true; this.k = 1; this.t = 0; this.life = LIFE; this.part = 0; this.pool = 0; this.seen = {}; this.shown = STARS; this.side = 1; this.turn = 0; this.busy = 'come'; this.last = null; this.rest = 1.2; this.nextT = 5; this.dashT = 0; this.sum = { thrown: 0, hits: 0, dodged: 0, crits: 0, by: {} }; this.known = {}; this.taught = 0; this.rising = 0;
    this.home = [p.x, p.z]; this.goal = g.story.goal; g.story.goal = ''; g.foes.clear(); g.physics.send({ t: 'clearFoes' }); g.physics.send({ t: 'heal', n: 100 }); g.physics.send({ t: 'god', on: true }); g.sound.score({}); g.spells.drop();
    const me = this.me; Object.assign(me, { x: CRACK.x, y: LAKE.level, z: CRACK.z, vx: 0, vy: 0, vz: 0, ground: 1, skate: 0 }); this.fig.fresh(); this.fig.yaw = Math.atan2(p.x - me.x, p.z - me.z);
    // Whoever stands right underneath is set back a few steps, so that both can be seen.
    const d = Math.hypot(p.x - me.x, p.z - me.z), a = d > 0.5 ? Math.atan2(p.x - me.x, p.z - me.z) : g.camera.yaw; if (d < 9) g.physics.send({ t: 'put', x: me.x + Math.sin(a) * 11, z: me.z + Math.cos(a) * 11 }); g.camera.yaw = a; g.camera.pitch = 0.02;
    this.snd('time_stop', { v: 0.9, rate: 0.6, clear: true }); g.camera.add(0.3);
    this.later(1.0, () => { this.snd('ice_break', { p: [CRACK.x, CRACK.y, CRACK.z], v: 0.8, rate: 0.6 }); this.rising = 1; });
    this.later(1.5, () => this.say(DARK.come, 3.6, 'It knows what you threw last, and it is one minute ahead'));
    this.later(3.4, () => { this.busy = 'move'; this.solid = true; g.sound.score({ boss: 1 }); if (g.story.mode !== 'free') g.physics.send({ t: 'god', on: false }); });
  }

  // The mage has fallen. Nothing is lost by it: up again on the shore, and the crack is still there.
  lost() {
    if (!this.on || this.end) return this.on; const g = this.g; this.end = { lost: 1, t: 0 }; this.solid = false; g.physics.send({ t: 'bossGone' }); g.physics.send({ t: 'tug' }); this.shots.length = this.wells.length = this.falls.length = 0; g.spells.drop();
    this.fig.act('Whirl'); this.later(1.2, () => g.ui.fade(1, 0.6)); this.later(2.0, () => { this.over(); const [x, z] = g.story.clear(...this.shore()); g.physics.send({ t: 'revive', x, z }); g.camera.yaw = Math.atan2(x - CRACK.x, z - CRACK.z); g.camera.pitch = 0.05; g.ui.fade(0, 0.9); this.away = 4; this.say('It knew that one', 4, 'The crack is still open'); });
    return true;
  }
  shore() { const [x, z] = this.home || [CRACK.x, CRACK.z + 26], a = Math.atan2(x - CRACK.x, z - CRACK.z); return [CRACK.x + Math.sin(a) * 33, CRACK.z + Math.cos(a) * 27]; }
  over() { const g = this.g, k = this.k; if (this.goal !== undefined) g.story.goal = this.goal; g.physics.send({ t: 'bossGone' }); g.physics.send({ t: 'tug' }); this.on = false; const d = this.dark; this.clear(); this.k = k; this.dark = d; this.told = true; g.physics.send({ t: 'god', on: g.story.mode === 'free' }); g.sound.score({ valley: 1 }); }

  // ------------------------------------------------------------------------------------ what is thrown at it

  // Every throw of the mage is told here the moment it is made.
  thrown(c) {
    if (!this.on || this.end || !(c.t === 'shot' || c.t === 'ball')) return; const p = this.me, key = c.pay || `${c.kind}${c.r > 0.45 ? 'b' : ''}`, now = this.t, was = this.seen[key]; const fresh = !(now - was < KNOWN) || (c.pay && now - was < 1.2 && this.cold === key); this.seen[key] = now; this.cold = fresh ? key : null; this.sum.thrown++;
    const v = Math.hypot(c.vx, c.vz) + 1, d = Math.hypot(p.x - c.x, p.z - c.z); this.known = this.known || {}; this.known[key] = !fresh;
    // It has seen this one before: it steps aside just before it lands, or catches it and gives it back.
    if (!fresh && this.solid && d / v < 2.2) this.mimic(c, d / v + 0.5);
    if (!fresh && this.solid && d / v < 2.2) this.later(Math.max(0.02, d / v - 0.17), () => this.aside(c));
  }
  // What it has seen it has as well: it holds the very same ball up in its hand, and is already gone.
  mimic(c, T) {
    const M = this.mock, p = this.me, plain = !c.kind && c.r < 0.45; if (M && M.o.kind === c.kind) { M.T = Math.max(M.T, M.t + T); if (M.t < 1.4 || plain) return; M.t = 0.2; M.T = 0.2 + T; } else { if (M) { const X = this.g.balls.extra, i = X.indexOf(M.o); if (i >= 0) X.splice(i, 1); } this.mock = { t: 0, T, o: { kind: c.kind, r: 0.01, q: [0, 0, 0, 1], seed: R(), hot: 0.6, raw: 0, x: p.x, y: p.y + 2, z: p.z } }; this.g.balls.extra.push(this.mock.o); }
    if (this.busy === 'move' && !this.fig.shot) this.fig.act('Catch'); this.snd('flake', { p: [p.x, p.y + 2, p.z], v: 0.55, rate: 1.7, gap: 0.3 });
    if (!this.taught) { this.taught = 1; this.say(DARK.known, 2.6); }
  }
  aside(c) {
    if (this.end || !this.solid || this.inv > 0 || this.open > 0 || this.busy === 'act' || this.dashT > 0 || !this.me.ground) return; const p = this.me, v = Math.hypot(c.vx, c.vz) + 0.1; this.sum.dodged++;
    if (c.t === 'shot' && !c.kind && R() < 0.3) { this.fig.act('Catch'); this.inv = 0.3; this.gone = false; this.snd('catch', { p: [p.x, p.y + 1, p.z], v: 0.9, rate: 0.8 }); this.star([p.x, p.y + 1.3, p.z], 8, 2); this.later(0.62, () => { if (this.busy === 'move' && this.solid) { this.fig.act('ThrowB'); this.cast(this.hand(), 30, 0.32, 12, 0.7); } }); this.glint = 0.62; this.glintT = 0.62; return; }
    const s = R() < 0.5 ? -1 : 1; this.dash(-c.vz / v * s, c.vx / v * s, 4.5);
  }
  // The snow step: gone into powder, only that its powder is stars.
  dash(dx, dz, far) {
    const p = this.me; let x = p.x + dx * far, z = p.z + dz * far; const d = Math.hypot(x - CRACK.x, z - CRACK.z); if (d > ROOM) { x = p.x - dx * far; z = p.z - dz * far; }
    this.jump = { t: 0, T: 0.17, a: [p.x, p.y, p.z], b: [x, z] }; this.inv = 0.24; this.gone = true; this.dashT = 0.62; this.star([p.x, p.y + 1, p.z], 26, 4); this.snd('dash', { p: [p.x, p.y + 1, p.z], v: 0.7, rate: 0.8 });
  }

  // Hit. e as the simulation tells it of the stove: d how hard, k which kind, r how large, area a blast.
  hit(e) {
    if (!this.on || this.end || !this.solid || (this.inv > 0 && this.open <= 0)) return; const g = this.g, key = e.pay || `${e.k}${e.r > 0.45 && !e.area ? 'b' : ''}`, p = this.me;
    const early = this.next && e.part >= 3; let q = this.open > 0 ? Math.min(WIDE, Math.max(0.4, e.d * 0.075)) : Math.min(MOST, Math.max(0.14, e.d * 0.032)); if (this.known?.[key]) q *= STALE[this.open > 0 ? 2 : this.busy !== 'act' ? 0 : 1]; // what it has seen before does little, even while it stands open: the many spells win, not the many clicks
    if (early) q = Math.max(q * 1.6, 3.4);
    q = Math.min(q * DEEP[this.part], FLOOD - this.pool); if (q < 0.04) return; this.pool += q; const to = PARTS[this.part + 1]; this.life = Math.max(to, this.life - q); this.sum.hits++; this.sum.by[key] = (this.sum.by[key] || 0) + q;
    this.flash = Math.min(1, this.flash + 0.25 + q * 0.2); this.star(e.p, 6 + q * 5, 3 + q * 0.6); this.snd('glass', { p: e.p, v: 0.35 + q * 0.1, rate: 0.8 + R() * 0.3, gap: 0.06 }); if (q > 2) { g.hitch(0.035); g.camera.add(0.1 + q * 0.03); } if (q > 1.2 && this.busy !== 'act') this.fig.act('Hit');
    if (early) { this.sum.crits++; this.meet(); }
    if (this.life <= to) this.turnOver();
  }
  // The place where it was going to be has been hit first: it arrives, and stands there with nothing to say.
  meet() { const n = this.next, p = this.me; if (!n) return; this.next = null; this.g.hitch(0.06); this.g.camera.add(0.3); this.star([p.x, p.y + 1, p.z], 30, 5); p.x = n.x; p.z = n.z; p.y = this.floor(n.x, n.z); this.star([p.x, p.y + 1, p.z], 40, 6); this.snd('perfect', { v: 0.8, clear: true }); this.act = null; this.fig.act('Hit'); this.unpack(); this.openUp(2.3); }
  unpack() { this.arms.charge = 0; this.fig.holdT = 0; }
  openUp(sec) { this.busy = 'open'; this.open = this.openT = sec; this.me.skate = 0; this.snd('time_go', { p: [this.me.x, this.me.y + 1, this.me.z], v: 0.35, rate: 1.4 }); }

  // A third of its stars has gone out.
  turnOver() {
    const g = this.g, p = this.me; this.act = null; this.next = null; this.unpack(); this.open = 0; this.shots.length = this.wells.length = 0; g.physics.send({ t: 'tug' }); this.star([p.x, p.y + 1, p.z], 90, 9); g.fx.wave([p.x, p.y + 1, p.z], 9, 0.7, 0.6); g.camera.add(0.5); g.slow(0.35, 0.7);
    if (++this.part >= 3) { this.win(); return; } g.physics.send({ t: 'heal', n: GIFT }); // the light of the stars that have gone out is warm
    this.busy = 'move'; this.rest = 1.6; this.inv = 1.4; this.gone = false; this.seen = {}; this.known = {}; this.nextT = 1.2; this.fig.act('Whirl'); this.snd('time_stop', { v: 0.7, rate: 0.75, clear: true });
    if (this.part === 1) this.say('Now it is ahead of you', 3.4, 'Throw at the outline: that is where it will be'); else this.say('It has your Time Stop, too', 3.4, 'And there are two of it');
  }

  // ----------------------------------------------------------------------------------- what it does itself

  floor(x, z) { return floorAt(this.g.world.H, x, z); }
  hand() { const t = this.fig.tipAt(); return [t[0], t[1], t[2]]; }
  mine(k) { return this.g.spells.know.has(k); }

  // A dark snowball, thrown at where the mage will be if he goes on like that. lead: how far it thinks ahead.
  cast(from, v, r, d, lead = 0.8, off = 0, more = {}) {
    const p = this.g.pl, g = 5, T = Math.hypot(p.x - from[0], p.z - from[2]) / v; let x = p.x + p.vx * T * lead, z = p.z + p.vz * T * lead; const y = p.y + 0.95, dx = x - from[0], dz = z - from[2], a = Math.atan2(dx, dz) + off, D = Math.hypot(dx, dz), t = D / v;
    const s = { x: from[0], y: from[1], z: from[2], vx: Math.sin(a) * v, vy: (y - from[1]) / t + g * t * 0.5, vz: Math.cos(a) * v, g, r, d, t: 0, seed: R(), hold: 0, ...more }; this.shots.push(s); this.snd('throw', { p: from, v: 0.8, rate: 0.75 }); this.star(from, 5, 2); return s;
  }

  // Everything it can do. T: how long it announces it (never less than .7 s) · go: then · rest: how long it stands open afterwards
  deeds() {
    const g = this.g, H = this.g.story.hard, fast = 1 / clamp(H.fury, 0.85, 1.1), n = this.part, late = Math.max(1.1, (1.85 - n * 0.2) * Math.max(0.8, Math.min(1.4, H.rest)));
    const D = {
      throw: { w: 3, T: 0.75, pose: 'ThrowA', hold: 1, go: () => { const one = (i) => { if (this.end || !this.solid) return; if (i) this.fig.act(i % 2 ? 'ThrowB' : 'ThrowC'); this.cast(this.hand(), 31, 0.36, 15, 0.45 + R() * 0.6); }; for (let i = 0; i < 2 + n; i++) i ? this.later(i * 0.4, () => one(i)) : one(0); }, rest: late },
      moon: { w: 2, T: 1.0, pose: 'Summon', sign: 'moon', go: () => {}, rest: late + 0.5 },
      hole: { w: 1.7, T: 0.95, pose: 'BigThrow', hold: 1.9, go: () => { const p = g.pl, a = Math.atan2(p.x - this.x, p.z - this.z) + r2(0.5), d = Math.max(5, Math.hypot(p.x - this.x, p.z - this.z) - 4.5); this.wells.push({ x: this.x + Math.sin(a) * d, z: this.z + Math.cos(a) * d, y: 0, from: this.hand(), t: 0, T: 0.55, L: 2.5, r: 0.75 }); this.snd('hurl', { p: this.hand(), v: 0.9, rate: 0.7 }); }, rest: late + 0.7 },
      echo: { w: 2, T: 0.8, pose: 'ThrowC', hold: 1, sign: 'two', go: () => { this.cast(this.hand(), 31, 0.36, 14, 0.9); const q = this.two; this.later(0.6, () => { if (this.end || !this.two) return; q.flash = 1; this.cast([q.x, q.y + 1.7, q.z], 31, 0.36, 14, 0.9); }); }, rest: late + 0.4 },
    };
    if (this.mine('flurry')) D.storm = { w: 1.8, T: 1.05, pose: 'BigThrow', sign: 'ring', go: () => { for (let i = 0; i < 11; i++) this.later(i * 0.085, () => { if (this.end || !this.solid) return; const q = this.ringAt(i); this.cast(q, 27, 0.24, 10, 0.15 + i * 0.09, r2(0.05)); }); }, rest: late + 0.5 };
    if (n > 1) D.stop = { w: 3.4, T: 0.95, pose: 'Halt', sign: 'stop', go: () => this.stopHim(), rest: late + 1.1 };
    for (const k in D) { D[k].id = k; D[k].T = Math.max(0.7, D[k].T * fast); } return D;
  }
  ringAt(i) { const p = this.me, a = (i / 11) * TAU + this.t * 4.6; return [p.x + Math.cos(a) * 1.35, p.y + 2.75 + Math.sin(a * 2) * 0.12, p.z + Math.sin(a) * 1.35]; }

  // Time stands still for the mage, a second long. What it throws in the meantime waits in the air in front of him.
  stopHim() {
    const g = this.g, p = g.pl; if (p.down) return; this.halt = this.haltT = 1.05; this.held = [p.x, p.y, p.z, p.ride]; g.move.dash = 0; this.snd('time_stop', { v: 0.9, clear: true }); g.fx.wave([p.x, p.y + 1, p.z], 5, 0.5, 0.5);
    const a = Math.atan2(this.x - p.x, this.z - p.z); for (let i = 0; i < 5; i++) this.later(0.12 + i * 0.13, () => { if (this.end || !this.solid) return; const b = a + (i - 2) * 0.32, q = [p.x + Math.sin(b) * 7.5, p.y + 1.2 + (i % 2) * 0.5, p.z + Math.cos(b) * 7.5], h = this.hand(); this.fig.act('Throw' + 'ABC'[i % 3]); this.snd('throw', { p: h, v: 0.6, rate: 0.9 }); this.shots.push({ x: h[0], y: h[1], z: h[2], hang: q, from: h, ht: 0, vx: 0, vy: 0, vz: 0, g: 0, r: 0.36, d: 12, t: 0, seed: R(), hold: 1 }); });
    this.later(1.05 + 0.3, () => { this.snd('time_go', { v: 0.7, clear: true }); for (const s of this.shots) if (s.hang) { const dx = this.held[0] - s.x, dy = this.held[1] + 1 - s.y, dz = this.held[2] - s.z, l = Math.hypot(dx, dy, dz); s.vx = (dx / l) * 27; s.vy = (dy / l) * 27; s.vz = (dz / l) * 27; s.hang = null; s.t = 0; } });
  }
  // The controls of the mage while time is stopped for him. A snow step asked for in the last moment comes as soon as he can.
  hold(M) { if (this.end?.won) { M.mx = M.mz = M.jump = M.dash = M.sprint = M.glide = M.ride = 0; return; } if (!(this.halt > 0)) return; if (M.dash) this.want = 1; M.mx = M.mz = M.jump = M.dash = M.sprint = M.glide = M.ride = 0; }

  begin(d) {
    this.act = { d, t: 0 }; this.busy = 'act'; this.last = d.id; this.turn = 0; const p = this.g.pl; if (d.id === 'throw' || d.id === 'echo' || d.id === 'hole') { this.fig.act('Charge', d.T); this.snd('pack', { p: [this.x, this.y + 1.5, this.z], v: 0.8, rate: d.id === 'hole' ? 0.55 : 0.85 }); }
    if (d.id === 'moon') { this.fig.act('Summon', { len: d.T + 0.5 }); this.falls.push({ x: p.x, z: p.z, r: 5.4, t: 0, T: d.T + 0.75, fix: d.T * 0.55 }); this.snd('gravity_open', { p: [this.x, this.y + 2, this.z], v: 0.6, rate: 0.8 }); }
    if (d.sign === 'ring') { this.fig.act('Charge', d.T); this.snd('pack', { p: [this.x, this.y + 1.5, this.z], v: 0.8, rate: 1.1 }); }
    if (d.sign === 'stop') { this.fig.act('Halt', { len: d.T + 0.25 }); this.snd('rewind', { p: [this.x, this.y + 1.5, this.z], v: 0.6, rate: 1.5 }); }
    if (d.sign === 'two') { this.pair(this.part > 1 ? 9 : 2.6); this.snd('rewind', { p: [this.x, this.y + 1.5, this.z], v: 0.45, rate: 2 }); }
  }
  // A second one, on the other side of the mage.
  pair(sec) { const p = this.g.pl, a = Math.atan2(this.x - p.x, this.z - p.z) + (R() < 0.5 ? 1 : -1) * (1.5 + R() * 0.7), d = clamp(Math.hypot(this.x - p.x, this.z - p.z), 8, 13); let x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d; const l = Math.hypot(x - CRACK.x, z - CRACK.z); if (l > ROOM) { x = CRACK.x + ((x - CRACK.x) / l) * ROOM; z = CRACK.z + ((z - CRACK.z) / l) * ROOM; } this.two = { x, z, y: this.floor(x, z), t: 0, T: sec, k: 0, flash: 0, off: [this.x - x, this.z - z] }; }

  think(dt) {
    const g = this.g, p = g.pl, me = this.me; if (p.down) return;
    if (this.busy === 'open') { this.open -= dt; me.vx = damp(me.vx, 0, 6, dt); me.vz = damp(me.vz, 0, 6, dt); if (this.open <= 0) { this.open = 0; this.busy = 'move'; this.rest = 0.7 + R() * 0.7 - this.part * 0.12; } return; }
    if (this.busy === 'act') {
      const A = this.act, d = A.d; A.t += dt; me.vx = damp(me.vx, 0, 4, dt); me.vz = damp(me.vz, 0, 4, dt); if (d.hold) this.arms.charge = 0.5;
      if (!A.done && A.t >= d.T) { A.done = 1; this.unpack(); if (d.pose && !['Halt', 'Summon'].includes(d.pose)) this.fig.act(d.pose); d.go(); } if (A.t >= d.T + (d.id === 'storm' ? 1.0 : d.id === 'stop' ? 1.5 : d.id === 'throw' ? 0.35 + (1 + this.part) * 0.4 : d.id === 'echo' ? 0.7 : 0.35)) { this.act = null; this.openUp(d.rest); }
      return;
    }
    if (this.busy !== 'move') return;
    // Round the mage in a wide curve, never quite the same way, and never out of the ring.
    const dx = p.x - me.x, dz = p.z - me.z, D = Math.hypot(dx, dz) + 0.01, want = 11 + Math.sin(this.t * 0.7) * 2, ux = dx / D, uz = dz / D; if ((this.turn -= dt) <= 0) { this.turn = 1.1 + R() * 1.6; if (R() < 0.6) this.side = -this.side; }
    let vx = -uz * this.side * 8.2 + ux * clamp((D - want) * 1.5, -8, 9), vz = ux * this.side * 8.2 + uz * clamp((D - want) * 1.5, -8, 9); const ox = me.x - CRACK.x, oz = me.z - CRACK.z, o = Math.hypot(ox, oz); if (o > ROOM - 4) { const k = (o - ROOM + 4) * 2.6; vx -= (ox / o) * k; vz -= (oz / o) * k; if (vx * ox + vz * oz > 0 && o > ROOM - 1) this.side = -this.side; }
    me.vx = damp(me.vx, vx, 3.2, dt); me.vz = damp(me.vz, vz, 3.2, dt); if (me.ground && this.turn < 0.05 && R() < 0.3) { me.vy = 8.6; me.ground = 0; this.fig.act('JumpUp'); }
    if (D < 4.2 && this.dashT <= 0) this.dash(-ux, -uz, 6);
    // It is ahead: the place where it will be a second from now is already there.
    if (this.part > 0 && !this.next && (this.nextT -= dt) <= 0 && me.ground) { const a = Math.atan2(-dx, -dz) + this.side * (0.75 + R() * 0.6), l = 9 + R() * 3; let x = p.x + Math.sin(a) * l, z = p.z + Math.cos(a) * l; const q = Math.hypot(x - CRACK.x, z - CRACK.z); if (q < ROOM) { this.next = { x, z, t: 0, T: 1.15 }; this.nextT = 4.6 + R() * 2.4; this.snd('flake', { p: [x, this.floor(x, z) + 1, z], v: 0.7, rate: 0.6 }); } else this.nextT = 0.4; }
    if ((this.rest -= dt) <= 0 && !this.next && me.ground) { const l = Object.values(this.deeds()).filter((q) => q.id !== this.last); let s = l.reduce((n, q) => n + q.w, 0) * R(); this.begin(l.find((q) => (s -= q.w) <= 0) || l[0]); }
  }

  // --------------------------------------------------------------------------------------- every frame

  update(dt, L) {
    const g = this.g, s = g.story; this.back = Math.max(0, (this.back || 0) - dt); if (this.away > 0) this.away -= dt;
    const calls = this.on || (this.calls && !this.gift); this.k = damp(this.k, calls ? 1 : 0, calls ? 1.1 : 1.6, dt); if (!calls && this.k < 0.01) this.k = 0;
    this.dark = this.end?.won ? damp(this.dark, 1 - this.end.leaf / 6, 2.4, dt) : this.on && !(this.end?.lost && this.end.t > 2) ? Math.min(1, this.dark + dt / 1.7) : Math.max(0, this.dark - dt / 2.2); if (!this.on && !this.k && !this.dark && !this.gift) { if (this.lit) { this.hush(); this.lit = 0; } return; } this.lit = 1;
    this.sky(); for (let i = this.wait.length - 1; i >= 0; i--) { const w = this.wait[i]; if (w && (w.t -= dt) <= 0) { this.wait.splice(i, 1); w.f(); } }
    this.gate(dt, L);
    if (!this.on) { this.peek(dt); if (calls) this.call(dt); return; }
    this.t += dt; const p = this.me; this.pool = Math.max(0, this.pool - dt * EBB); this.inv = Math.max(0, this.inv - dt); this.dashT = Math.max(0, this.dashT - dt); this.flash = damp(this.flash, 0, 7, dt); if (this.end) this.end.t += dt;
    if (this.halt > 0) { this.halt -= dt; if (((this.haltN = (this.haltN || 0) + 1) % 3) === 0 && this.held && !this.held[3]) g.physics.send({ t: 'put', x: this.held[0], y: this.held[1], z: this.held[2] }); if (this.halt <= 0 && this.want) { this.want = 0; g.move.dash = 1; } }
    // Time the mage has stopped: it too can walk in there, only not at once.
    if (g.stopped && !this.end) { this.stood = (this.stood || 0) + dt; if (this.stood > 1.7) { this.stood = 0; g.physics.send({ t: 'go' }); this.star([p.x, p.y + 1, p.z], 30, 5); } } else { this.stood = 0; if (!this.end) this.think(dt); }
    if (!g.stopped) { this.walk(dt); this.fly(dt); } this.near(dt); this.draw(dt, L);
  }

  sky() { const s = this.g.story, k = smooth(0, 1, this.dark); if (this.dark > 0) { const m = s.mood > 0 ? 'ember' : 'gold'; setMood(m, 'night', k); U.uMood.value.x *= 1 - 0.30 * k; U.uMood.value.y *= 1 - 0.55 * k; this.was = 1; } else if (this.was) { this.was = 0; s.moodNow = -1; } }
  hush() { this.crack.m.visible = this.mirror.m.visible = this.still.m.visible = false; this.cut.hide(); }

  // The crack itself, the mirror and the wall of snow.
  gate(dt, L) {
    const g = this.g, c = this.crack, k = this.k; c.m.visible = k > 0.01; const shut = this.end?.shut || 0; c.u.uK.value.set(smooth(0, 1, k) * (1 - shut), (0.85 + (this.on ? 0.75 : 0) * smooth(0, 1, clamp01((this.t || 0) - 0.8))) * (1 - 0.9 * shut), smooth(0.55, 1, k) * (this.on ? 1 - smooth(0.1, 1, this.there) : 1), 0);
    this.mirror.m.visible = this.dark > 0.01; this.mirror.u.uK.value = smooth(0.2, 1, this.dark); this.still.m.visible = this.dark > 0.01; this.still.u.uK.value = this.dark; this.still.u.uMe.value.set(g.pl.x, g.pl.y + 1, g.pl.z);
    if (k > 0.1) L.push([CRACK.x, CRACK.y - 1.5, CRACK.z, 13, 0.35 * k, 0.6 * k, 1.35 * k]);
    // Snow falls upwards round it.
    if (k > 0.2 && dt > 0 && Math.hypot(g.pl.x - CRACK.x, g.pl.z - CRACK.z) < 120) { this.drip = (this.drip || 0) + dt * 26 * g.parts.quality * k; for (; this.drip > 1; this.drip--) { const a = R() * TAU, d = 0.5 + R() * R() * 5, y = LAKE.level + R() * 5; g.parts.dot(R() < 0.5 ? S.crystal : S.flake, CRACK.x + Math.cos(a) * d, y, CRACK.z + Math.sin(a) * d, r2(0.15), 0.5 + R() * 0.7, r2(0.15), 5 + R() * 3, 0.05 + R() * 0.05, 0.03, [1.1, 1.25, 1.6], { drag: 0.02, pull: -0.08, swirl: 0.6, floor: -99 }); } }
  }
  // Somebody is in there. He stands behind the paper, and wherever one goes his head turns after one; only when one has gone far round, all of him.
  peek(dt) {
    const g = this.g, C = this.cut, p = this.me, c = g.engine.cam.position, q = g.pl, a = Math.atan2(c.x - CRACK.x, c.z - CRACK.z), D = Math.hypot(c.x - CRACK.x, c.z - CRACK.z), show = smooth(0.6, 1, this.k); if (show < 0.01 || D > 150) { C.put(C.W, 0, 0, 0, 0, 0); return; }
    Object.assign(p, { x: CRACK.x - Math.sin(a) * 0.9, z: CRACK.z - Math.cos(a) * 0.9, y: LAKE.level + 0.42, vx: 0, vy: 0, vz: 0, ground: 1, skate: 0, carve: 0, ice: 0, air: 0 }); this.world.speed = 0;
    const to = Math.atan2(q.x - p.x, q.z - p.z); if (!this.peeks) { this.peeks = 1; this.fig.fresh(); this.fig.yaw = to - 0.5; this.turnH = 0; } this.eye.yaw = to - Math.PI; this.eye.pitch = 0; this.fig.aimT = 0; this.fig.face = null; this.fig.update(dt, []);
    const h = this.fig.b('Head'), F = this.fig; this.turnH = damp(this.turnH, clamp(angleDelta(F.yaw + F.twist, to), -1.15, 1.15), 4.5, dt); if (h) { h.parent.getWorldQuaternion(F.q).invert(); F.q2.setFromAxisAngle(F.v.set(0, 1, 0), this.turnH); const n = F.q.clone(); h.quaternion.premultiply(n.multiply(F.q2).multiply(F.q.invert())); h.updateMatrixWorld(true); }
    const o = F.root.position; C.put(C.W, o.x, o.y, o.z, 0, 1, 0, 0, show);
  }
  // It is there, and nobody has come yet.
  call(dt) {
    const g = this.g, p = g.pl, d = Math.hypot(p.x - CRACK.x, p.z - CRACK.z); if (this.k < 0.8 || !g.playing) return;
    if (!this.told) { this.told = true; this.snd('ice_break', { v: 0.7, rate: 0.5, clear: true }); this.snd('time_stop', { v: 0.5, rate: 0.6, clear: true }); this.say(DARK.crack, 6, 'Your shadow is waiting behind it, over the frozen lake'); }
    if (d < 15.5 && !this.asked && !p.ride) { this.asked = true; g.ui.nudge('<kbd>E</kbd> Face your shadow'); } else if (d > 18) this.asked = false;
    if (d < 1.7 && !(this.away > 0) && !p.ride && !p.down && p.y < LAKE.level + 0.7) this.start();
  }

  // Where it goes. It jumps, falls and steps like the mage.
  walk(dt) {
    const p = this.me, e = this.end; if (this.jump) { const j = this.jump, k = clamp01((j.t += dt) / j.T), x = lerp(j.a[0], j.b[0], k), z = lerp(j.a[2], j.b[1], k); p.vx = p.vz = 0; p.x = x; p.z = z; p.y = this.floor(x, z); this.star([x, p.y + 0.9, z], 3, 1.2); if (k >= 1) { this.jump = null; const l = Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[2]) || 1; p.vx = ((j.b[0] - j.a[0]) / l) * 7; p.vz = ((j.b[1] - j.a[2]) / l) * 7; } }
    else { p.x += p.vx * dt; p.z += p.vz * dt; const f = this.floor(p.x, p.z); if (p.ground) { p.y = f; p.air = 0; } else { p.vy -= (p.vy < 0 ? 27 : 21) * dt; p.y += p.vy * dt; p.air += dt; if (p.y <= f) { p.y = f; p.vy = 0; p.ground = 1; this.fig.act('Land'); } } }
    const v = Math.hypot(p.vx, p.vz); this.world.speed = v; p.ice = overLake(p.x, p.z) ? 1 : 0; p.skate = p.ground && v > 3 && this.busy === 'move' ? 1 : 0; const q = this.g.pl, a = Math.atan2(q.x - p.x, q.z - p.z); if (!e) { this.eye.yaw = a - Math.PI; this.fig.aimT = this.busy === 'open' ? 0 : 0.5; this.fig.face = a; } p.carve = damp(p.carve, p.skate ? -this.side * 4 : 0, 4, dt);
    const n = this.next; if (n) { n.t += dt; if (n.t >= n.T) { this.next = null; if (this.busy === 'move' && !this.end) { const l = Math.hypot(n.x - p.x, n.z - p.z) || 1; this.dash((n.x - p.x) / l, (n.z - p.z) / l, l); this.later(0.24, () => { if (this.solid && this.busy === 'move') this.openUp(0.75); }); } } }
    if (this.two) { const w = this.two; w.t += dt; w.flash = damp(w.flash, 0, 5, dt); w.k = Math.min(smooth(0, 0.35, w.t), 1 - smooth(w.T - 0.35, w.T, w.t)); if (w.t > w.T || this.end) this.two = null; }
    // What the simulation knows of it: hips, chest and head, and the place where it is going to be.
    if (this.solid && !(this.inv > 0 && this.gone)) { const b = [p.x, p.y + 0.55, p.z, 0.48, p.x, p.y + 1.15, p.z, 0.46, p.x, p.y + 1.75, p.z, 0.4]; if (n) { const y = this.floor(n.x, n.z); b.push(n.x, y + 0.9, n.z, 0.75); } this.spheres = b; this.vel = [p.vx, 0, p.vz]; if (this.sent && this.sent !== b.length) this.g.physics.send({ t: 'bossGone' }); this.g.physics.send({ t: 'boss', a: b.slice(), calm: 1, held: 1, soft: 1, paper: 1 }); this.sent = b.length; } else if (this.sent) { this.g.physics.send({ t: 'bossGone' }); this.sent = 0; }
  }

  // Its snowballs under way, the moons on their way down, the holes.
  fly(dt) {
    const g = this.g, p = g.pl, B = (q) => { const t = clamp((p.y + 0.9 - q.y), -0.7, 0.7); return Math.hypot(p.x - q.x, p.y + 0.9 - t - q.y, p.z - q.z); };
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; if (s.hang) { s.ht += dt; const k = 1 - (1 - clamp01(s.ht / 0.32)) ** 3; s.x = lerp(s.from[0], s.hang[0], k); s.y = lerp(s.from[1], s.hang[1], k); s.z = lerp(s.from[2], s.hang[2], k); continue; }
      s.t += dt; let out = 0; for (let n = 0; n < 2 && !out; n++) { const h = dt / 2; s.vy -= s.g * h; s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h; if (!s.done && B(s) < s.r + 0.42) { if (p.ride) g.physics.send({ t: 'melt', d: 0.5 }); g.physics.send({ t: 'hurt', d: s.d * this.bite, dx: s.vx, dz: s.vz, force: 9 }); if (p.dash) s.done = 1; else out = 2; } else if (s.y < this.floor(s.x, s.z) + s.r * 0.4) out = 1; }
      if (out || s.t > 4) { if (s.t < 4) this.pop([s.x, s.y, s.z], s.r); this.shots.splice(i, 1); } else if (R() < dt * 40) this.star([s.x, s.y, s.z], 1, 0.4);
    }
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const m = this.falls[i]; m.t += dt; if (m.t < m.fix) { m.x = damp(m.x, p.x + p.vx * 0.35, 9, dt); m.z = damp(m.z, p.z + p.vz * 0.35, 9, dt); } if (m.t < m.T) continue; this.falls.splice(i, 1); const y = this.floor(m.x, m.z), d = Math.hypot(p.x - m.x, p.z - m.z);
      if (d < m.r && p.y < y + 3.5) g.physics.send({ t: 'hurt', d: 27 * this.bite, dx: p.x - m.x, dz: p.z - m.z, force: 15 }); this.star([m.x, y + 1, m.z], 110, 12); g.parts.ring_(m.x, y, m.z, 5, { n: 46, speed: 1.2 }); g.fx.wave([m.x, y + 0.5, m.z], 12, 0.6, 0.8); g.camera.add(0.7 * clamp01(1.6 - d / 20)); this.snd('hit_big', { p: [m.x, y, m.z], v: 1.1, rate: 0.6 }); this.snd('ice_break', { p: [m.x, y, m.z], v: 0.9, rate: 0.8 }); this.ringT = { x: m.x, z: m.z, r: 0 };
    }
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const w = this.wells[i], was = w.t; w.t += dt; w.y = this.floor(w.x, w.z) + 1.7; if (was < w.T && w.t >= w.T) { g.physics.send({ t: 'tug', x: w.x, z: w.z, k: 10.5, R: 17, sec: w.L }); this.snd('gravity_open', { p: [w.x, w.y, w.z], v: 1 }); }
      if (w.t > w.T && dt > 0) for (let n = 0; n < 3; n++) { const a = R() * TAU, d = 4 + R() * 7, x = w.x + Math.cos(a) * d, z = w.z + Math.sin(a) * d, T = 0.5; g.parts.dot(S.crystal, x, this.floor(x, z) + 0.2 + R() * 2, z, (-Math.cos(a) * d) / T + Math.sin(a) * 4, 1, (-Math.sin(a) * d) / T - Math.cos(a) * 4, T, 0.05, 0.02, COLD, { drag: 0.02, pull: 0, floor: -99 }); }
      if (w.t > w.T + w.L) { this.wells.splice(i, 1); const d = Math.hypot(p.x - w.x, p.z - w.z); if (d < 5) g.physics.send({ t: 'hurt', d: 22 * this.bite, dx: p.x - w.x, dz: p.z - w.z, force: 14 }); this.star([w.x, w.y, w.z], 90, 12); g.fx.wave([w.x, w.y, w.z], 9, 0.5, 0.8); g.camera.add(0.5); this.snd('gravity_burst', { p: [w.x, w.y, w.z], v: 1 }); }
    }
  }
  pop(p, r) { this.star(p, 14, 3.5); this.g.parts.burst(p[0], p[1], p[2], r * 1.6, { n: 7, lumps: 7, glints: 5 }); this.snd('hit_snow', { p, v: 0.7, rate: 0.8, gap: 0.04 }); }
  // Stars that come off it.
  star(p, n, v) { const P = this.g.parts; for (let i = 0; i < n * P.quality; i++) { const a = R() * TAU, e = R() * 2 - 1, c = Math.sqrt(1 - e * e), u = v * (0.3 + R() * 0.7); P.dot(R() < 0.75 ? S.spark : S.crystal, p[0] + r2(0.4), p[1] + r2(0.7), p[2] + r2(0.4), Math.cos(a) * c * u, e * u + 0.6, Math.sin(a) * c * u, 0.5 + R() * 0.9, 0.028 + R() * 0.02, 0.006, R() < 0.3 ? BLUE : COLD, { drag: 2.2, pull: 1.2 }); } }

  // How far the mage is from the edge. The snow holds one back, but one can go: then the night lets go as well.
  near(dt) { const g = this.g, p = g.pl, d = Math.hypot(p.x - CRACK.x, p.z - CRACK.z); this.deep = d > EDGE - 1.2 ? 1 : 0; if (d > EDGE + 14 && !this.end) { this.end = { lost: 1, t: 0 }; this.solid = false; this.over(); this.say('You walked away', 3.5, 'The crack is still open'); this.away = 6; } }

  // The moment before it throws the ball in its hand flashes like a star.
  gleam(p, r, k) { const c = this.g.engine.cam.position, d = [c.x - p[0], c.y - p[1], c.z - p[2]], l = Math.hypot(...d) || 1, q = p.map((v, i) => v + (d[i] / l) * (r + 0.2)); this.g.parts.dot(S.spark, q[0], q[1], q[2], 0, 0, 0, 0.06, 0.10 + 0.42 * k * k, 0.05, [2.2 * k, 3 * k, 4.8 * k], { drag: 0, pull: 0, floor: -99 }); }
  // The ball it has learnt, held up beside its hat.
  held_(dt, L) {
    const M = this.mock; if (!M) return; M.t += dt; const X = this.g.balls.extra, b = this.fig.b('HandL'), v = this.fig.v; if (M.t > M.T || this.end || !b) { const i = X.indexOf(M.o); if (i >= 0) X.splice(i, 1); this.mock = null; return; }
    v.setFromMatrixPosition(b.matrixWorld); const k = smooth(0, 0.09, M.t) * (1 - smooth(M.T - 0.14, M.T, M.t)), a = M.t * 5, T = TINT[M.o.kind] || TINT[0]; Object.assign(M.o, { x: v.x, y: Math.max(v.y + 0.34, this.me.y + 1.75), z: v.z, r: this.inv > 0 && this.gone ? 0 : 0.29 * k, q: [Math.sin(a / 2) * 0.6, Math.sin(a / 2) * 0.8, 0, Math.cos(a / 2)] }); L.push([M.o.x, M.o.y + 0.3, M.o.z, 4.5, T[0] * k, T[1] * k, T[2] * k]);
  }
  // His own snowballs carry a little light with them here, and leave a thread of frost behind: in the dark one has to see where one's throws go.
  own(dt, L, beat) {
    let n = 0; for (const b of this.g.balls.map.values()) { if (b.x === undefined || (b.b[12] === K.ember)) continue; if (n++ > 11) break; const T = TINT[b.b[12]] || TINT[0]; if (n < 5) L.push([b.x, b.y + 0.2, b.z, 3 + b.r * 3, 0.5 + T[0] * 0.5, 0.6 + T[1] * 0.5, 0.7 + T[2] * 0.5]); if (beat) for (let i = 0; i < 2; i++) this.g.parts.dot(S.spark, b.x + r2(b.r), b.y + r2(b.r), b.z + r2(b.r), r2(0.3), r2(0.3), r2(0.3), 0.28 + R() * 0.2, 0.035 + b.r * 0.05, 0.004, [1.2 + T[0], 1.4 + T[1], 1.8 + T[2]], { drag: 2, pull: 0, floor: -99 }); }
  }

  signs(G) {
    if (!this.on) return; if (this.open > 0 && !this.end) G.push({ k: this, x: this.x, z: this.z, r: 1.9, f: clamp01(this.open / this.openT), thin: 0.45, c: GOLD }); // it runs out like an hourglass
    for (const m of this.falls) G.push({ k: m, x: m.x, z: m.z, r: m.r, f: clamp01(m.t / m.T), thin: 0.36, c: [0.34, 0.52, 0.95] }); for (const w of this.wells) G.push({ k: w, x: w.x, z: w.z, r: 5, f: clamp01((w.t - w.T) / w.L), thin: 0.36, c: [0.30, 0.42, 0.85] });
  }

  draw(dt, L) {
    const g = this.g, p = this.me, C = this.cut, B = this.balls, e = this.end; if (this.rising) this.there = Math.min(1, this.there + dt / 1.5); if (e?.lost) this.there = Math.max(0, this.there - dt / 1.4);
    this.world.paused = false; const W = []; if (!(e?.won && e.fade <= 0)) this.fig.update(g.stopped ? 0 : dt, W); const x = p.x, y = p.y + this.fig.raise, z = p.z, off = this.inv > 0 && this.gone ? 0 : 1, tm = this.open > 0 ? smooth(0, 0.25, this.open) * smooth(0, 0.2, this.openT - this.open + 0.1) : 0; let thr = this.there * off * (e?.fade ?? 1);
    const o = this.fig.root.position; C.put(C.A, o.x, o.y, o.z, 0, thr, tm, this.flash); C.put(C.R, o.x, o.y, o.z, 0, thr, 0, 0, this.dark);
    const n = this.next; if (n) { const a = smooth(0, 0.25, n.t); C.put(C.F, n.x, this.floor(n.x, n.z), n.z, 0, 1, 0, 0, a * (0.75 + 0.25 * Math.sin(n.t * 16))); } else C.put(C.F, 0, 0, 0, 0, 0);
    const w = this.two; if (w) { const q = g.pl, t = angleDelta(Math.atan2(q.x - p.x, q.z - p.z), Math.atan2(q.x - w.x, q.z - w.z)); C.put(C.B, w.x, w.y + this.fig.raise, w.z, t, w.k, 0, w.flash * 0.5); } else C.put(C.B, 0, 0, 0, 0, 0);
    if (thr > 0.5) L.push([x, y + 1.6, z, 6 + tm * 3, lerp(0.25, 1.7, tm), lerp(0.42, 1.08, tm), lerp(0.9, 0.42, tm)]);
    if (this.busy === 'come' && this.there < 0.6 && this.k > 0.5) C.put(C.W, o.x, o.y, o.z, 0, 1, 0, 0, 1 - smooth(0, 0.5, this.there)); else C.put(C.W, 0, 0, 0, 0, 0);
    const beat = (this.pulse = (this.pulse || 0) + dt) >= 1 / 60; if (beat) this.pulse = 0; this.held_(dt, L); this.own(dt, L, beat); if ((this.told_ = (this.told_ || 0) + dt) > 0.12) { this.told_ = 0; this.recall(!!e); }
    // Snowballs: the one in its hand, the ones it has announced, the ones under way.
    B.begin(); const A = this.act, h = this.hand(); if (A && !A.done) { const k = clamp01(A.t / A.d.T), g1 = Math.sin(k * k * 26) * 0.5 + 0.5; if (A.d.hold) { const r = 0.36 * A.d.hold * smooth(0, 0.85, k), w1 = smooth(0.55, 1, k); L.push([h[0], h[1] + 0.6, h[2], 8, 0.8 * w1, 1.5 * w1, 3.2 * w1]); if (beat && w1 > 0) this.gleam([h[0], h[1] + 0.15 + r * 0.8, h[2]], r, w1); B.put(h[0], h[1] + 0.15 + r * 0.8, h[2], r, 0.3, this.t * 3, k * g1); if (w && w.k > 0.3) B.put(w.x, w.y + 2.2, w.z, r, 0.6, this.t * 3, k * g1); }
      if (A.d.sign === 'ring') for (let i = 0; i < 11; i++) { const q = this.ringAt(i); B.put(q[0], q[1], q[2], 0.24 * smooth(i / 16, i / 16 + 0.3, k), i * 0.13, this.t * 4, k * k); }
      if (A.d.sign === 'stop') { const q = g.pl; for (let i = 0; i < 12; i++) if (k * 13 > i) { const a = (i / 12) * TAU; g.parts.dot(S.crystal, q.x + Math.sin(a) * 2.6, q.y + 0.15, q.z + Math.cos(a) * 2.6, 0, 0.05, 0, 0.09, 0.14, 0.12, COLD, { drag: 0, pull: 0, floor: -99 }); B.put(p.x + Math.cos(a) * 1.25, y + 1.35 + Math.sin(a) * 1.25, p.z, 0.10, i * 0.2, 0, 1); } } }
    if (A?.done && A.d.sign === 'ring') { const gone = (A.t - A.d.T) / 0.085; for (let i = 0; i < 11; i++) if (i > gone) { const q = this.ringAt(i); B.put(q[0], q[1], q[2], 0.24, i * 0.13, this.t * 4, 1); } }
    if (this.glintT > 0) { this.glintT -= dt; B.put(h[0], h[1] + 0.35, h[2], 0.3, 0.2, 0, 1 - this.glintT / 0.62); }
    for (const s of this.shots) B.put(s.x, s.y, s.z, s.r, s.seed, s.t * 14, s.hang ? 0.9 : 0.35);
    for (const m of this.falls) { const k = clamp01((m.t - (m.T - 0.85)) / 0.85); if (k > 0) { const f = this.floor(m.x, m.z); B.put(m.x, f + 2.2 + (1 - k * k) * 34, m.z, 3.1 * smooth(0, 0.3, k), 0.7, m.t * 0.6, 0.5); } }
    for (const q of this.wells) { const k = clamp01(q.t / q.T), l = clamp01((q.t - q.T) / q.L), up = 1 - (1 - k) ** 2; B.put(lerp(q.from[0], q.x, up), lerp(q.from[1], q.y, k) + Math.sin(k * Math.PI) * 2.4, lerp(q.from[2], q.z, up), k < 1 ? q.r : lerp(q.r, 1.75, smooth(0, 0.12, l)) * (1 + 0.04 * Math.sin(q.t * 30) * l) * (1 - smooth(0.94, 1, l) * 0.9), 0.5, q.t * 5, 0.25 + l * 0.9); }
    B.end();
    // Its life over its head. Every star that goes out falls.
    const left = (this.life / LIFE) * STARS, cam = g.engine.cam, m = cam.matrixWorld.elements, D = Math.hypot(cam.position.x - x, cam.position.z - z), size = 0.72 * clamp(D / 13, 0.85, 1.9), show = this.busy === 'come' ? STARS * smooth(1.9, 3.3, this.t) : left, hy = y + 2.75 + size; if (!e || (!e.lost && e.t < 1.2)) this.stars.show(Math.max(0.0011, e ? 0 : show), x, hy, z, [m[0], m[2]], size); else this.stars.show(0, 0, 0, 0, [1, 0], 1);
    if (this.busy !== 'come' && !e) for (; this.shown > left && this.shown > 0; this.shown--) { const q = this.stars.at(Math.max(0, Math.ceil(this.shown) - 1)); for (let i = 0; i < 9; i++) g.parts.dot(S.spark, q[0], q[1], q[2], r2(1.2), -0.5 - R() * 1.5, r2(1.2), 0.9 + R() * 0.7, 0.04, 0.008, COLD, { drag: 0.4, pull: 5 }); this.snd('flake', { p: q, v: 0.5, rate: 0.7 }); }
    if (e?.won) this.fold(dt, L);
  }

  // ------------------------------------------------------------------------------------------------ won

  // Beaten, it comes over the ice on its knees to him whose shadow it is. Out of its heart grows a sheet of night, six-armed like a flake, with all its
  // stars printed on it, and folds itself, leaf by leaf, as the valley will be folded; with every leaf a sixth of the night goes out of the world and into
  // it. What is left fits into a hand, and is the plainest snowball there is.
  win() {
    const g = this.g, p = this.me, q = g.pl; winter.fold(); // won is won, whatever happens now
    this.tidy(); this.end = { won: 1, t: 0, fade: 1, shut: 0, leaf: 0, spring: 0, v: 0 }; this.solid = false; this.busy = 'won'; this.stars.show(0, 0, 0, 0, [1, 0], 1); g.physics.send({ t: 'bossGone' }); this.sent = 0; g.physics.send({ t: 'god', on: true }); this.two = this.next = null; p.ground = 1; p.vx = p.vz = 0; p.y = this.floor(p.x, p.z); g.sound.score({}); g.spells.drop(); g.ui.scene(true); this.falls.length = 0; if (g.stopped) g.physics.send({ t: 'go' });
    const e = this.end, d = Math.hypot(p.x - q.x, p.z - q.z), c = (e.c = d > 0.5 ? Math.atan2(p.x - q.x, p.z - q.z) : g.camera.yaw + Math.PI); e.from = [p.x, p.z]; this.fig.yaw = c + Math.PI;
    // Seen from the side, both of them, and if it can be so that the crack stands open behind them.
    const X = q.x + Math.sin(c) * 1.8, Z = q.z + Math.cos(c) * 1.8, sx = Math.cos(c), sz = -Math.sin(c), y = this.floor(X, Z) + 1.6, room = (s) => g.sight.cast(X, y, Z, sx * s, 0, sz * s, 6.8, 0.3, true).t > 6.5; let s = (CRACK.x - X) * sx + (CRACK.z - Z) * sz > 0 ? -1 : 1; if (!room(s) && room(-s)) s = -s; e.s = s;
    g.camera.free = { p: [0, 0, 0], look: [0, 0, 0], fov: 46, speed: 3.4 }; this.eyes(0);
    this.world.powers = { pose: (e.pose = { on: true, clip: 'Down', t: 0.02, v: 0, k: 0, o: { x: 0, y: 0, z: 0 }, q: null }) };
    this.snd('time_stop', { v: 0.55, rate: 0.5, clear: true });
  }
  // The eye: both of them first; then it goes along with the ball, up to the open hand.
  eyes(t) {
    const g = this.g, e = this.end, q = g.pl, f = g.camera.free; if (!f) return; const fx = Math.sin(e.c), fz = Math.cos(e.c), sx = fz * e.s, sz = -fx * e.s, k = smooth(SHUT - 0.5, SHUT + 1.5, t), a = lerp(1.95, 0.72, k), D = lerp(6.0, 3.0, k), x = q.x + fx * a, z = q.z + fz * a, ex = x + sx * D + fx * 0.5 * k, ez = z + sz * D + fz * 0.5 * k;
    f.p = [ex, Math.max(this.floor(ex, ez) + 0.8, q.y + lerp(1.5, 1.62, k)), ez]; f.look = [x, q.y + lerp(1.72, 1.34, k), z]; f.fov = lerp(48, 38, k);
  }
  fold(dt, L) {
    const g = this.g, e = this.end, t = e.t, p = this.me, q = g.pl, cam = g.engine.cam.position, fx = Math.sin(e.c), fz = Math.cos(e.c), X = g.balls.extra;
    g.camera.yaw = e.c + Math.PI; g.camera.pitch = 0.02; if (g.mage) g.mage.face = e.c; g.sound.hush?.(smooth(0, 0.7, t) * (1 - smooth(SHUT + 1.6, SHUT + 2.3, t)));
    g.sound.follow?.(t); e.pose.t = 0.78 * smooth(0, 1.0, t); this.fig.yaw = this.fig.face = e.c + Math.PI; this.eye.yaw = e.c;
    if (t < 1.25) { const w = smooth(0, 1.15, t) ** 0.8; p.x = lerp(e.from[0], q.x + fx * 3.6, w); p.z = lerp(e.from[1], q.z + fz * 3.6, w); p.vx = p.vz = 0; if (R() < dt * 50 && t < 0.9) this.star([p.x, p.y + 0.1, p.z], 1, 1); } this.eyes(t);
    if (t < GROW) return;
    if (!e.o) { e.o = { x: p.x, y: p.y + 1, z: p.z, r: 1.2, q: [0, 0, 0, 1], kind: K.fold, seed: 0.37, hot: 0, raw: 0, fold: 0, grown: 0.01, lit: 0, wide: 1, open: 0, night: 1 }; X.push(e.o); this.snd('fold_form', { v: 0.9, rate: 0.72, clear: true, at: GROW }); }
    // The sheet lies where the figure kneels; while it folds, the ball comes together a little before it.
    const o = e.o, u = clamp01((t - GROW) / FORM), fold = clamp01((u - 0.48) / 0.475), n = fold >= 1 ? 6 : Math.max(0, Math.floor((fold - 0.16) / 0.14) + 1), up = smooth(0, 0.42, u), k = smooth(0, 1, fold), way = [cam.x - p.x, cam.y - p.y - 1.6, cam.z - p.z], l = Math.hypot(...way) || 1, m = 0.42 * (1 - k * 0.5), w = [way[0] / l - fx * m, way[1] / l + 0.10, way[2] / l - fz * m], wl = Math.hypot(...w);
    e.fade = 1 - smooth(0.12, 0.44, u); e.v += (-e.spring * 240 - e.v * 17) * dt; e.spring += e.v * dt; const r = lerp(1.16, 0.40, k), h0 = [p.x + (w[0] / wl) * r * (1 - k), p.y + lerp(1.0, 1.86, up) + (w[1] / wl) * r * (1 - k) - 0.2 * k, p.z + (w[2] / wl) * r * (1 - k)];
    for (; e.leaf < n; e.leaf++) { e.v -= 0.5 + e.leaf * 0.1; this.star([p.x, p.y + 1.7, p.z], 8, 2.4); if (e.leaf === 5) { e.lit = t; e.v -= 1; g.camera.punch(-0.9); } }
    const lit = e.lit ? smooth(0, 0.25, t - e.lit) : 0; if (e.lit && !e.note && t > e.lit + 0.12) { e.note = 1; this.snd('fold_note', { v: 1, clear: true }); }
    // Then it goes to the open hand, and on the way the last of the night goes out of it.
    const go = smooth(SHUT + 0.35, SHUT + 1.65, t); if (go > 0 && !e.hand) { e.hand = 1; g.mage?.act('Halt', { from: 0, len: 0.9 }); } if (g.mage) g.mage.aimT = 0; // he looks at it, not where the camera looks: otherwise he bows over it
    const arm = g.mage?.shot; if (go > 0 && arm?.name === 'Halt' && !e.done) arm.t = Math.min(arm.t, 0.29); // upright, with the open mitten under it
    const to = (go > 0 && g.worldfold?.palm(dt)) || [q.x + fx, q.y + 1.2, q.z + fz], v = go * go * (3 - 2 * go) * 0.4 + go * 0.6; Object.assign(o, { x: lerp(h0[0], to[0], v), y: lerp(h0[1], to[1], v) + Math.sin(v * Math.PI) * 0.34 + Math.sin(t * 2.2) * 0.02, z: lerp(h0[2], to[2], v), r: lerp(r, 0.33, v) * (1 + e.spring * 0.5), fold: fold + 0.2 * clamp01((t - SHUT) / 0.35), grown: clamp01(u / 0.5), lit, wide: 1 + 0.75 * lit * Math.exp(-(t - (e.lit || t)) * 2.4), night: 1 - smooth(0.10, 0.86, go) });
    o.q = facing(w, 0.26 + (1 - smooth(0.2, 0.955, u)) * -0.9 + go * 2.4);
    const glow = lit * (1 + 2.6 * Math.exp(-Math.max(0, t - (e.lit || t)) * 3)); L.push([o.x + (way[0] / l) * 0.9, o.y + 0.7, o.z + (way[2] / l) * 0.9, 6, 0.35 * up + 1.5 * glow, 0.5 * up + 1.8 * glow, 0.95 * up + 2.4 * glow]); if (go > 0 && go < 1 && R() < dt * 45) this.star([o.x, o.y, o.z], 1, 0.4);
    e.shut = smooth(SHUT + 0.1, SHUT + 1.5, t); if (t > SHUT + 2.25 && !e.done) { e.done = 1; this.gain(); }
  }
  gain() {
    const g = this.g; g.spells.learn('worldfold'); g.ui.slots(); this.over(); this.k = 0; this.fig.fresh(); g.story.soon(); this.snd('unlock', { v: 0.8, clear: true }); g.ui.won?.('worldfold');
  }
}
