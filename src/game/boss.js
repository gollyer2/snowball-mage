// Old Cinderbelly. The page moves him and tells the simulation where his iron is; the simulation says
// what hit him and what he broke.
import * as THREE from 'three';
import { angleDelta, clamp, clamp01, damp, lerp, noise2, smooth, TAU } from '../core/util.js';
import { Actor } from '../render/actor.js';
import { U } from '../render/glsl.js';
import { P, S } from '../render/particles.js';
import { SHAPE } from '../world/build.js';
import { CELL, groundAt, HALF, heightAt, LAKE, PLAY_RADIUS, putGround } from '../world/height.js';
import { K } from './spells.js';
import ICE from '../render/icicles.json';

// Where he is solid: bone, place in that bone, radius.
const BODY = [
  ['Belly', 0, 1.5, 0.1, 3.7], ['Belly', 0, 4.4, 0, 3.3], ['Lid', 0, 0.5, 0, 1.9], ['Chimney', 0, 1.4, 0, 0.9], ['Belly', 0, 1.7, 2.9, 1.7],
  ['UpperArmL', 0, 1.5, 0, 1.05], ['UpperArmR', 0, 1.5, 0, 1.05], ['ForearmL', 0, 1.1, 0, 1.15], ['ForearmR', 0, 1.1, 0, 1.15], ['FistL', 0, 1.0, 0, 1.75], ['FistR', 0, 1.0, 0, 1.75],
  ['ThighL', 0, 0.7, 0, 1.15], ['ThighR', 0, 0.7, 0, 1.15], ['ShinL', 0, 1.1, 0, 1.2], ['ShinR', 0, 1.1, 0, 1.2],
];
const MOUTH = 4;
// Three lives, one after the other, and each is a bar of its own.
export const BAR = 130000, LIFE = BAR * 3;
export const barOf = (stage) => [BAR * (2 - stage), BAR * (3 - stage)]; // from … to
const PLATE = 9000;
const STANCE = 5; // how much it takes to bring him down on one knee for the first time
// What a spell does to him, all told: a quick snowball, the largest that can be carried, and how far each of the two shakes his stance
// (at 1 he goes down on one knee). Then how much of it he feels as it strikes him, and how much when it goes off beside him.
const PAY = {
  [K.ice]: [700, 4000, 0.1, 0.35, 1, 0.6], [K.fire]: [1000, 6000, 0.1, 0.45, 1, 0.8], [K.shock]: [2000, 12000, 0.2, 0.75, 0.35, 0.8], [K.frostfire]: [500, 1600, 0.15, 0.5, 0.6, 0.6], [K.glacier]: [2000, 10000, 0.3, 0.8, 0.7, 0.7],
  [K.zero]: [2500, 10000, 0.3, 0.8, 0.3, 0.8], [K.hole]: [5000, 24000, 0.5, 1.2, 0.12, 0.45], [K.moon]: [28000, 28000, 2, 2, 1, 0.6], [K.comet]: [20000, 20000, 1.2, 1.2, 1, 1], back: [5000, 5000, 0.6, 0.6, 1, 0.5], flurry: [170, 170, 0.02, 0.02, 1, 0], avalanche: [420, 420, 0.05, 0.05, 1, 0],
};
const EMBER = 9, HEAT = 200, CURSE = 8; // embers glow for so many seconds, and each burns him by so much in one · how long the blue fire stays on him
const SOFT = 0.08, SPOTS = 5;           // how much deeper everything goes for every place where his iron has melted · how many of them there can be
const DRY = 20, LEAP = 15;              // seconds until he is thirsty again · between two leaps
const SPAN = { [K.ice]: 0.2, [K.fire]: 0.3, [K.shock]: 1.6, [K.frostfire]: 0.6, [K.glacier]: 1, [K.zero]: 3.4, [K.hole]: 8, [K.moon]: 2.5, [K.comet]: 2, back: 0.5 }; // for so many seconds everything belongs to the same throw
const LOOP = { Idle: 1, Walk: 1, KneelLoop: 1, Drink: 1 };

export class Boss {
  constructor(game, gltf) {
    this.g = game;
    this.a = new Actor(game.engine, gltf, { fire: 1.15, emit: 1, snow: 0.5, frost: 3.4, see: true, cap: 0.36, open: ICE.open, hot: SPOTS * 2 });
    this.root = this.a.root; this.a.show(false);
    this.play = {};
    for (const [n] of this.a.clips) { const x = this.a.action(n, !!LOOP[n]); x.play(); x.setEffectiveWeight(0); this.play[n] = { a: x, w: 0, len: this.a.clips.get(n).duration }; }
    this.plates = [];
    for (const n of names(this.root)) if (/^Plate\d+$/.test(n.name)) this.plates.push({ n, home: n.parent, p0: n.position.clone(), q0: n.quaternion.clone(), hp: PLATE, on: true });
    this.v = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.waiting = []; this.fallen = new Map();
    this.on = false; this.size = 1;
    this.ice = game.icicles.hang('boss', this.a, { T: 1.8, thick: 1.15, long: 1.9 }); this.beard = game.icicles.hang('dead', this.a, { T: 3.2, thick: 1.25, long: 2.0 }); // those he carries about, and those that grow on him once he lies still
    this.off = (part) => { const q = this.plates.find((x) => x.n.name === part); return q && !q.on; };
  }

  // The bone behind part k, the middle of that part in the world, and how far out its iron is.
  where(k) { const b = BODY[k]; return b && (this.on || this.still) ? [this.bone(b[0]), this.at(b[0], b[1], b[2], b[3]), b[4] * this.size] : null; }
  bone(n) { return this.a.bones.get(n) || this.root; }
  at(n, x = 0, y = 0, z = 0) { return this.v.set(x, y, z).applyMatrix4(this.bone(n).matrixWorld).toArray(); }

  // ------------------------------------------------------------------------------------- coming and going

  start(x, z) {
    this.on = true; this.knee = 0; this.x = x; this.z = z; this.y = heightAt(this.g.world.H, x, z); this.yaw = Math.atan2(this.g.pl.x - x, this.g.pl.z - z);
    this.hp = LIFE; this.show = LIFE; this.stage = 0; this.guard = STANCE; this.goX = this.goZ = this.bend = 0; this.wx = this.wz = undefined; this.heldT = this.pinT = -99; this.poise = this.firm = this.pin = this.stiff = this.hop = this.tip = this.inT = 0; this.burn = this.grip = null; this.shoveX = this.shoveZ = this.fall = this.poiseT = this.stagT = this.chain = this.tipX = this.tipZ = 0; this.jumpV = null; this.paid = {}; this.dealt = 0; this.dealtT = -9; this.a.u.uPull.value.w = 0; this.cold = 0; this.flash = 0; this.rest = 1.4; this.time = 0; this.sendT = 0; this.vx = this.vz = 0; this.rings = []; this.marks = []; this.log = []; this.embers = []; this.soft0 = []; this.glow = 0; this.leapT = -99; this.dryT = 17; this.cut(); this.fed = 0; this.ash = 0; this.lean = 0; this.gone = this.still = false; this.lie = 0; this.pile = null; this.a.cap(0);
    this.rate = 1; this.last = '';
    for (const p of this.plates) { p.home.add(p.n); p.n.position.copy(p.p0); p.n.quaternion.copy(p.q0); p.n.scale.setScalar(1); p.n.visible = true; p.on = true; p.hp = PLATE; }
    this.fallen.clear(); this.waiting.length = 0;
    for (const n in this.play) { this.play[n].w = 0; this.play[n].a.setEffectiveWeight(0); this.play[n].a.time = 0; }
    this.a.u.uLook.value.set(0, 0, 0, 1); this.root.visible = true; this.g.icicles.bare(this.ice); this.g.icicles.bare(this.beard);
    this.do('Climb', { then: 'roar' });
    this.play.Climb.w = 1;
    this.a.show(true);
  }

  // What a world that is left has to remember of him. He is found again the way he was, armour and all.
  save() { return { hp: this.hp / LIFE, stage: this.stage, plates: this.plates.map((p) => (p.on ? Math.round(p.hp) : 0)) }; }
  load(w) { this.hp = this.show = clamp(w.hp, 0.005, 1) * LIFE; this.stage = w.stage; this.plates.forEach((p, i) => { p.hp = w.plates[i] || 0; if (p.hp <= 0) { p.on = false; p.n.visible = false; } }); }

  // The mage has fallen: he takes back some of this life, but nothing of one that is over.
  mend(k = 1) { if (!this.on || this.hp <= 0) return; this.poise = 0; this.hp = Math.min(this.hp + BAR * 0.4 * k, barOf(this.stage)[1]); }

  stop() { this.on = this.still = false; this.cut(); this.grip = this.burn = null; this.g.physics.send({ t: 'draw', sec: 0 }); this.pile = null; this.a.show(false); for (const p of this.plates) p.n.visible = false; this.g.physics.send({ t: 'bossGone' }); this.rings = []; this.marks = []; }
  // The fight is long over, and he stays where he fell, a part of the valley now.
  remain() { this.on = false; this.still = this.gone; if (!this.still) this.stop(); }
  // How fast he moves just now, and where to.
  get vel() { const v = this.g.stopped ? 0 : (this.v0 || 0) * this.rate; if (this.jumpV && !this.g.stopped) return this.jumpV; return [Math.sin(this.yaw) * v, 0, Math.cos(this.yaw) * v]; }
  get fighting() { return this.on && this.hp > 0 && this.act !== 'Climb'; }

  // Starts a movement; o.hits: [[second, what happens], ...]
  // pose: which moment of the movement is shown, when it does not simply run on; next: what comes after it.
  do(name, o = {}) { if (name !== 'Drink') this.cut(); this.act = name; this.t = 0; this.o = o; this.hits = (o.hits || []).slice(); if (!LOOP[name]) this.play[name].a.time = 0; this.pace = o.pace || 1; }

  // ----------------------------------------------------------------------------------------- what he does

  // Whom he goes for. A snowman in the right hat will do.
  prey() { const p = this.g.pl; if (!(p.decoy > 0) || p.down) return p; const q = (this.lured = this.lured || { vx: 0, vz: 0, down: 0 }); q.x = p.dx; q.y = p.dy; q.z = p.dz; return q; }

  think() {
    const g = this.g, p = this.prey(), dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz), off = angleDelta(this.yaw, Math.atan2(dx, dz)), hard = this.stage, front = Math.abs(off) < 0.6, flee = clamp01(((this.goX * dx + this.goZ * dz) / (d + 0.1) - 4) / 6), bold = hard > 0 || g.story.hard.fury > 1;
    if (p.down) { this.do('Idle', { sec: 1 }); return; }
    if (this.time > this.dryT && !this.chain) { this.drink(); return; }
    // After a blow he stands there for a while and gets his breath back.
    if (this.rest > 0 || !front) { const sec = this.rest; this.rest = 0; if (sec > 0 && Math.abs(off) < 0.9 && d < 34) this.do('Idle', { sec, turn: 0.4 }); else this.do('Walk', { sec: clamp(sec, 0.35, 1.6), turn: 1.3 }); return; }
    const can = [], held = this.pin > 0;
    const add = (w, n, f) => { if (n !== this.last) can.push([w, n, f]); };
    if (d < 12.5) { add(3, 'Swipe', () => this.swipe()); add(2, 'Slam', () => this.slam()); add(2, 'Stomp', () => this.stomp()); } else if (d < 30) add(1.4, 'Slam', () => this.slam());
    if (d > 13) add(1.6, 'Spit', () => this.spit());
    if (d > 10 && !held && this.time > this.leapT) add((d > 24 ? 3.4 : 2.2) + flee * 4, 'Leap', () => this.leap());
    if (d > 13 && !held && d < 62) add(2.2 + hard * 0.5 + flee * 2.5, 'Charge', () => this.charge());
    if (bold && d < 25) add(2.2, 'Breath', () => this.breath());
    if (bold && d > 6 && d < 30 && this.time > this.inT) add(2.2 + hard * 0.4, 'Inhale', () => this.inhale());
    if (g.foes && g.foes.count < 2 + hard * 2) add(1 + hard * 0.4, 'Brood', () => this.brood());
    if (!can.length) { this.do('Walk', { sec: 1, turn: 1 }); return; }
    let all = 0; for (const c of can) all += c[0];
    let r = Math.random() * all, k = 0; while (k < can.length - 1 && (r -= can[k][0]) > 0) k++;
    this.last = can[k][1]; can[k][2]();
    // Later on one blow follows straight on the other, and only then does he take a breath.
    this.chain = (this.chain || 0) + 1; const more = this.chain <= Math.floor((hard + g.story.hard.press) / 2); if (!more) this.chain = 0;
    this.rest = (more ? 0.45 : [1.5, 1.2, 1][hard]) * g.story.hard.rest;
  }
  // How the mage has been going lately, snow steps and all, and how that bends: one who always does the same is easy to meet.
  watch(dt) {
    const p = this.prey(); if (!(dt > 0)) return; const dx = p.x - (this.wx ?? p.x), dz = p.z - (this.wz ?? p.z); this.wx = p.x; this.wz = p.z;
    if (Math.hypot(dx, dz) > 4) { this.goX = this.goZ = this.bend = 0; return; } // put somewhere else
    const k = 1 - Math.exp(-1.7 * dt), was = Math.atan2(this.goX, this.goZ); this.goX += (dx / dt - this.goX) * k; this.goZ += (dz / dt - this.goZ) * k;
    if (Math.hypot(this.goX, this.goZ) > 2) this.bend += (clamp(angleDelta(was, Math.atan2(this.goX, this.goZ)) / dt, -1.6, 1.6) - this.bend) * (1 - Math.exp(-2.4 * dt)); else this.bend = 0;
  }
  // Where he expects the mage to be in T seconds.
  ahead(T, share = 1) {
    const p = this.prey(), v = Math.hypot(this.goX, this.goZ), w = this.bend, q = w * T; if (v < 0.8 || T <= 0) return [p.x, p.z];
    const s = Math.abs(q) < 0.05 ? T : Math.sin(q) / w, c = Math.abs(q) < 0.05 ? 0 : (1 - Math.cos(q)) / w, l = Math.min(1, 21 / (v * T)) * share * this.g.story.hard.lead;
    return [p.x + (this.goX * s + this.goZ * c) * l, p.z + (this.goZ * s - this.goX * c) * l];
  }
  // How long anything may hold him: the sooner it comes after the last time, the less.
  get soft() { return clamp01((this.time - this.heldT - 4) / 20); }

  // How quick his blows are.
  get fury() { return (1 + this.stage * 0.1) * this.g.story.hard.fury; }

  swipe() { this.do('Swipe', { pace: 1.1 * this.fury, turn: 0.95, hits: [[0.6, () => this.g.sound.play('dash', { p: this.at('FistR'), v: 1, rate: 0.42, ref: 60 })], [0.95, () => { const p = this.at('FistR'); this.dust(p, 2.2); this.g.camera.boom(p, 0.4); }]] }); }
  slam() {
    this.do('Slam', { pace: 1.08 * this.fury, turn: 1.05, hits: [[1.15, () => {
      const l = this.at('FistL', 0, 1, 0), r = this.at('FistR', 0, 1, 0), p = [(l[0] + r[0]) / 2, 0, (l[2] + r[2]) / 2]; p[1] = heightAt(this.g.world.H, p[0], p[2]);
      this.pound(p, 4.4, 1); this.ring(p, 34 + this.stage * 8, 15 + this.stage * 2, 18);
      for (let k = 1; k <= this.stage; k++) this.g.story?.later(0.62 * k, () => this.on && this.hp > 0 && this.ring(p, 34, 15, 18));
    }]] });
  }
  stomp() { this.do('Stomp', { pace: 1.12 * this.fury, turn: 0.6, hits: [[0.95, () => { const p = this.at('ShinR', 0, 1.2, 0); p[1] = heightAt(this.g.world.H, p[0], p[2]); this.pound(p, 3.2, 0.7); this.ring(p, 22, 17, 14); }]] }); }
  spit() {
    const n = 1 + this.stage, H = this.g.world.H;
    const one = (k) => () => {
      const from = this.at('Belly', 0, 1.9, 4.6);
      for (let i = 0; i < n; i++) {
        const T = 1.12, [ax, az] = this.ahead(T, i ? 0.45 : 1), a = Math.random() * TAU, q = k === 1 ? 0 : 2.4, tx = ax + Math.cos(a) * (q + i * 4), tz = az + Math.sin(a) * (q + i * 4), ty = heightAt(H, tx, tz) + 0.4, G = 11;
        this.g.physics.send({ t: 'shot', kind: K.ember, r: 0.75, x: from[0], y: from[1], z: from[2], vx: (tx - from[0]) / T, vy: (ty - from[1]) / T + G * T * 0.5, vz: (tz - from[2]) / T, g: G, dmg: 1, own: 2, life: 4, from: -1 });
        this.marks.push({ x: tx, y: ty - 0.4, z: tz, r: 3.4, t: 0, T });
      }
      this.g.sound.play('boss_spit', { p: from, v: 0.9, ref: 60 }); this.puff(from, 14);
    };
    this.do('Spit', { pace: 1, turn: 0.6, hits: [[0.9, one(0)], [1.2, one(1)], [1.5, one(2)]] });
  }
  brood() {
    const one = (s) => () => { const from = this.at('Belly', 0, 1.6, 4.6), y = this.yaw + s, v = 9; this.g.physics.send({ t: 'foe', x: from[0], y: from[1], z: from[2], vx: Math.sin(y) * v, vy: 5, vz: Math.cos(y) * v }); this.g.sound.play('boss_spit', { p: from, v: 0.8, rate: 1.25, ref: 60 }); this.puff(from, 9); };
    this.do('Spit', { pace: 1, turn: 0.4, hits: [[0.9, one(-0.45)], [1.2, one(0)], [1.5, one(0.45)], ...(this.stage > 0 ? [[1.05, one(-0.9)], [1.35, one(0.9)]] : [])].sort((a, b) => a[0] - b[0]) });
  }
  // Both feet off the ground, and down on where the mage is going to be. The circle on the ground goes along with the mage at first;
  // once it stands still he cannot change his mind any more, and that is the moment to step out of it.
  leap() {
    this.leapT = this.time + LEAP; const g = this.g, H = g.world.H, p = this.prey(), a = [this.x, this.z], far = Math.hypot(p.x - a[0], p.z - a[1]), pace = 0.96 * this.fury * lerp(1, 0.74, clamp01((far - 22) / 38)), up = 0.36, down = 1.15, R = 6.4;
    const aim = (T) => { let [x, z] = this.ahead(T); const dx = x - a[0], dz = z - a[1], d = Math.hypot(dx, dz) + 0.01, k = clamp(d, 5, 60) / d; x = a[0] + dx * k; z = a[1] + dz * k; const r = Math.hypot(x, z), M = PLAY_RADIUS - 4; return r > M ? [(x * M) / r, (z * M) / r] : [x, z]; };
    const T = down / (pace * this.rate), b = aim(T), m = this.mark({ x: b[0], y: heightAt(H, b[0], b[1]), z: b[1], r: R, T, on: () => this.t / down });
    this.do('Slam', { pace, next: () => { this.rest = 0; this.do('Idle', { sec: 0.75, turn: 0.3 }); }, face: Math.atan2(b[0] - a[0], b[1] - a[1]), jump: { a, b, m, aim, from: up, to: down, lock: g.story.hard.lock, h: 5 + Math.min(far, 34) * 0.13 }, hits: [
      [up, () => { const f = [a[0], heightAt(H, a[0], a[1]), a[1]]; this.dust(f, 3.4); g.parts.ring_(f[0], f[1], f[2], 4, { n: 30, speed: 1.4 }); g.snow.press(2, f[0], f[2], 3.4, 0.4, 0.3); g.sound.play('boss_roar', { p: f, v: 0.75, rate: 1.2, ref: 100 }); g.sound.play('dash', { p: f, v: 1, rate: 0.36, ref: 80 }); g.camera.boom(f, 0.5); }],
      [down, () => { const x = b[0], z = b[1], q = [x, heightAt(H, x, z), z]; this.pound(q, 5.4, 1.15); this.blow(q, R, 24, 15); this.ring(q, 34 + this.stage * 7, 16 + this.stage * 2, 17); g.snow.mark(0, x, z, 5.4, 0.9, 0.4); if (this.stage > 1) g.story?.later(0.55, () => this.on && this.hp > 0 && this.ring(q, 34, 16, 17)); }],
    ] });
  }

  // He bows down, scrapes, and then goes straight on, through whatever stands there. He cannot stop: a house, a tree or a wall of ice does it.
  charge() {
    const g = this.g, lock = 0.5, T = 0.92, V = 22; g.sound.play('boss_roar', { p: this.at('Lid'), v: 0.8, rate: 1.3, ref: 90 });
    const away = () => { const p = this.prey(), dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz) + 0.1; return [d, clamp((this.goX * dx + this.goZ * dz) / d, -8, 13)]; };
    const o = { sec: T, pace: this.fury, turn: 2.6, till: lock, lead: () => { const [d, v] = away(); return Math.min(2, (Math.max(0, T - this.t) / this.fury + d / (V - v)) / this.rate); }, pose: (t) => 0.60 * smooth(0, 0.4, t) + Math.sin(t * 44) * 0.012, hot: 1, next: () => this.rush(o.go, V), hits: [
      [0.2, () => { const p = this.at('ShinR', 0, 1.2, 0); this.dust(p, 1.6); }],
      [lock, () => { const s = Math.sin(this.yaw), c = Math.cos(this.yaw), H = g.world.H, [d0, v] = away(); o.go = clamp(d0 / (V - v) + 0.55, 1.4, 2.4); const n = Math.min(7, Math.round((o.go * V - 4) / 7)); for (let k = 0; k < n; k++) { const d = 6 + k * 7, x = this.x + s * d, z = this.z + c * d; if (Math.hypot(x, z) < PLAY_RADIUS) this.mark({ x, y: heightAt(H, x, z), z, r: 3.6, T: (T - lock) / this.fury + 0.12 + d / V }); } const p = this.at('ShinL', 0, 1.2, 0); this.dust(p, 1.8); g.sound.play('steam', { p: this.at('Belly', 0, 1.8, 4), v: 1, rate: 1.3, ref: 70 }); }],
    ] }; this.do('Kneel', o);
  }
  rush(sec = 1.75, v = 22) { this.do('Walk', { sec, turn: 0.12, rush: v, lane: 1, next: () => { this.do('Walk', { sec: 0.8, turn: 0.4 }); this.rest = Math.max(this.rest, 0.5); } }); this.v0 = Math.max(this.v0, 9); }
  // Straight into something that would not give way.
  crash(e) {
    if (!this.on || !this.o?.rush || this.hp <= 0) return; const g = this.g, p = this.at('Belly', 0, 2, 4.4);
    this.unmark(); this.v0 = 0; this.do('Stagger', { pace: 0.42, reel: 1 }); this.rest = 0.5; const near = this.plates.filter((q) => q.on); if (near.length) this.shed(near[0], p); this.shake(0.4); this.lose(4000 * g.story.hard.tough, p);
    { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); for (const [d, y, r, power] of [[1.2, 0.4, 5.4, 11], [4.5, 2.2, 4.2, 8]]) g.physics.send({ t: 'blast', x: p[0] + s * d, y: p[1] + y, z: p[2] + c * d, r, power, kind: 0, boss: 0, noFoes: true, dust: true, dir: [s, 0.28, c] }); } // no house stands up to that
    g.sound.play('boss_slam', { p, v: 1.2, rate: 0.85, ref: 100, wet: 0.5 }); g.sound.play('collapse', { p, v: 0.8, ref: 90 }); g.camera.boom(p, 1); g.fx.wave(p, 22, 1.4, 0.6); g.hitch(0.07); this.dust([p[0], this.y, p[2]], 4);
    if (!this.told) { this.told = true; g.ui?.say('He cannot stop', 3.5, 'Stand so that he runs into something'); }
  }

  // A stream of fire that he swings round. One can step through it, get behind something, or be close to his feet.
  breath() {
    const g = this.g, p = this.prey(), dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz) + 0.1, side = (dx * this.goZ - dz * this.goX) / d, s = Math.abs(side) > 1.5 ? -Math.sign(side) : Math.random() < 0.5 ? -1 : 1, a = Math.atan2(dx, dz), wide = 0.85, on = 0.85, T = 1.55;
    // It comes from the side the mage is running towards.
    this.do('Spit', { sec: on + T + 0.55, pace: this.fury, swing: [a - s * wide, a + s * wide, on, T], pose: (t) => t < on ? 0.95 * smooth(0, 0.6, t) : t < on + T ? 1.05 + Math.sin(t * 27) * 0.05 : 1.2 + (t - on - T) * 1.8, hot: 1, hits: [[0.05, () => g.sound.play('boss_spit', { p: this.at('Belly', 0, 1.9, 4), v: 0.8, rate: 0.55, ref: 80 })], [on, () => { g.sound.play('fire_whoosh', { p: this.at('Belly', 0, 1.9, 4), v: 1.1, rate: 0.6, ref: 80 }); g.sound.play('boss_roar', { p: this.at('Lid'), v: 0.6, rate: 1.45, ref: 90 }); }]] });
  }
  flames(dt) {
    const g = this.g, w = this.o.swing; if (!w || !(this.t > w[2]) || this.t > w[2] + w[3] || dt <= 0) return; const q = g.parts, H = g.world.H, m = this.at('Belly', 0, 1.9, 4.9), s = Math.sin(this.yaw), c = Math.cos(this.yaw), L = 25, V = 30, p = g.pl, fl = heightAt(H, m[0] + s * 9, m[2] + c * 9), dn = (m[1] - fl - 0.8) / 11;
    this.blowN = (this.blowN || 0) + dt * 120 * q.quality; while (this.blowN > 1) {
      this.blowN--; const a = this.yaw + (Math.random() - 0.5) * 0.15, v = V * (0.8 + Math.random() * 0.35), sz = 0.9 + Math.random() * 0.8, x = Math.sin(a), z = Math.cos(a), j = Math.random() * dt;
      q.puff(P.flame, m[0] + x * v * j, m[1] + (Math.random() - 0.5) * 0.8, m[2] + z * v * j, x * v, -v * dn * (0.8 + Math.random() * 0.4), z * v, 0.62 + Math.random() * 0.26, 0.42, 2.2 * sz, { a: 0.5, drag: 0.5, pull: -0.4 });
      if (Math.random() < 0.10) q.puff(P.dark, m[0] + x * 12, fl + 2.2, m[2] + z * 12, x * 8, 4.5, z * 8, 1.5, 0.7, 2.4, { a: 0.26, c: [0.13, 0.12, 0.14], drag: 1.2, pull: -2.6 });
      if (Math.random() < 0.5) q.dot(S.spark, m[0], m[1], m[2], x * v * 1.1 + (Math.random() - 0.5) * 6, -v * dn + Math.random() * 5, z * v * 1.1 + (Math.random() - 0.5) * 6, 0.9, 0.06, 0.02, [11, 4.2, 1], { drag: 0.6, pull: 0.5 });
    }
    this.scorch = (this.scorch || 0) - dt; if (this.scorch <= 0) { this.scorch = 0.05; const d = 7 + Math.random() * 15, x = m[0] + s * d, z = m[2] + c * d; g.snow.soot(x, z, 1.5 + d * 0.05, 0.5, 0.25); g.snow.press(3, x, z, 1.5, 0.10, 0.02); }
    this.kindle = (this.kindle || 0) - dt; if (this.kindle <= 0) { this.kindle = 0.16; const h = g.sight.cast(m[0], m[1], m[2], s, -dn, c, L, 0.3), d = Math.min(h.t, 11); g.physics.send({ t: 'blast', x: m[0] + s * d, y: m[1] - dn * d, z: m[2] + c * d, r: 2.4, power: 0.8, kind: 0, boss: 0, ignite: true, noFoes: true, dir: [s, 0.1, c] }); }
    // Whoever stands in it, and in front of whatever would keep it off.
    const dx = p.x - m[0], dz = p.z - m[2], d = Math.hypot(dx, dz), along = dx * s + dz * c, beside = Math.abs(dx * c - dz * s); if (along < 1 || along > L || beside > 1.5 + along * 0.06 || p.y - heightAt(H, p.x, p.z) > (p.ride ? 9 : 4.2) || p.down) return;
    const l = Math.hypot(d, p.y + 1 - m[1]); if (g.sight.cast(m[0], m[1], m[2], dx / l, (p.y + 1 - m[1]) / l, dz / l, l, 0, true).t < l - 0.8) return;
    if (p.ride) g.physics.send({ t: 'melt', d: dt * 1.6 }); g.physics.send({ t: 'hurt', d: 15, dx: s, dz: c, force: 8 });
  }

  // His door wide open: he draws in the mage, rubble, and any snowball that comes near. Whatever he swallows then goes right into his fire.
  inhale() {
    const g = this.g, on = 0.55, T = 2.7; this.inT = this.time + 17; this.took = 0;
    this.do('Spit', { sec: on + T + 0.35, turn: 0.55, till: 9, suck: [on, on + T], pose: (t) => t < on ? 0.95 * smooth(0, on, t) : t < on + T ? 0.98 + Math.sin(t * 33) * 0.03 : 1.2 + (t - on - T) * 2.2, next: () => { if (!this.took) { this.rest = 0.3; } this.think(); }, hits: [
      [0.05, () => g.sound.play('boss_spit', { p: this.at('Belly', 0, 1.9, 4), v: 0.9, rate: 0.42, ref: 90 })],
      [on, () => { g.physics.send({ t: 'draw', sec: T, R: 27, k: 6.4 + this.stage * 0.7 }); g.sound.play('gravity_open', { p: this.at('Belly', 0, 1.9, 4), v: 0.7, rate: 0.5, ref: 80 }); if (!this.wide) { this.wide = true; g.ui?.say('His door is wide open', 3, 'Feed him something he cannot stomach'); } }],
    ] });
  }
  swallow(dt) {
    const w = this.o.suck, g = this.g; if (!w || !(this.t > w[0]) || this.t > w[1] || dt <= 0) return; const q = g.parts, m = this.at('Belly', 0, 1.8, 4.6), p = g.pl, H = g.world.H; g.sound.loop('well_loop', 0.85 / (1 + (Math.hypot(p.x - m[0], p.z - m[2]) / 40) ** 1.6), 0.55); g.camera.boom(m, dt * 1.6);
    this.suckN = (this.suckN || 0) + dt * 130 * q.quality; while (this.suckN > 1) {
      this.suckN--; const a = this.yaw + (Math.random() - 0.5) * 1.5, d = 6 + Math.random() * 17, x = m[0] + Math.sin(a) * d, z = m[2] + Math.cos(a) * d, y = heightAt(H, x, z) + 0.2 + Math.random() * Math.random() * 7, T = 0.3 + d * 0.028, vx = (m[0] - x) / T, vy = (m[1] - y) / T, vz = (m[2] - z) / T;
      if (Math.random() < 0.3) q.puff(P.powder, x, y, z, vx, vy, vz, T * 0.95, 0.5, 0.18, { a: 0.4, drag: 0.02, pull: 0, swirl: 0, floor: -99 }); else q.dot(S.streak, x, y, z, vx, vy, vz, T * 0.95, 0.035, 0.02, [1.5, 1.8, 2.4], { drag: 0.02, pull: 0, floor: -99 });
    }
    // Too close, and the door slams shut on the mage.
    const dx = p.x - m[0], dz = p.z - m[2]; if (Math.hypot(dx, dz) < 3.1 && p.y - this.y < 7 && !p.down) { g.physics.send({ t: 'hurt', d: 30, dx: Math.sin(this.yaw), dz: Math.cos(this.yaw), force: 22 }); g.physics.send({ t: 'draw', sec: 0 }); g.sound.play('metal', { p: m, v: 1.2, rate: 0.5, ref: 80 }); this.puff(m, 18); this.t = Math.max(this.t, w[1]); this.took = 1; }
  }

  // All that fire makes thirsty. He stops wherever he is, kneads himself a snowball and drinks it, one after the other, with his door
  // open and steam coming out of every seam. For as long as it lasts he does nothing else.
  drink() {
    const g = this.g; this.last = 'Drink'; this.rest = 0.5; this.drunk = (this.drunk || 0) + 1; this.sip = 0; this.v0 = 0;
    this.do('Drink', { sec: g.story.hard.thirst, drink: 1, next: () => { this.dryT = this.time + DRY; this.think(); } });
    g.sound.play('boss_roar', { p: this.at('Lid'), v: 0.7, rate: 0.62, ref: 100, wet: 0.4 }); g.sound.play('steam', { p: this.at('Belly', 0, 2, 4), v: 0.9, rate: 0.6, ref: 80 });
    if (this.drunk < 3) g.ui?.say('He is thirsty', 4, 'He stands still while he drinks. Throw everything you have');
  }
  // The snowball in his hand: out of the ground, up, and in. t: how far on he is.
  gulp(dt) {
    const g = this.g, L = this.play.Drink.len, u = this.t % L, E = g.balls.extra, H = g.world.H, was = this.sip; this.sip = u;
    const past = (x) => was < x && u >= x, f = this.at('FistR', 0, 1.15, 0), m = this.at('Belly', 0, 1.6, 3.1), dx = m[0] - f[0], dz = m[2] - f[2], l = Math.hypot(dx, dz) + 0.01;
    if (past(0.62)) { const x = f[0] + (dx / l) * 1.1, z = f[2] + (dz / l) * 1.1, p = [x, heightAt(H, x, z), z]; this.dust(p, 1.5); g.snow.press(2, x, z, 1.9, 0.34, 0.2); g.sound.play('hit_big', { p, v: 0.8, rate: 0.6, ref: 60 }); g.sound.play('boss_step', { p, v: 0.4, rate: 1.4, ref: 60 }); }
    const on = u > 0.66 && u < 1.68;
    if (on) {
      if (!this.cup) { this.cup = { x: 0, y: 0, z: 0, r: 0.1, q: [0, 0, 0, 1], kind: K.snow, seed: Math.random(), hot: 0, raw: 0.6 }; E.push(this.cup); }
      const c = this.cup, k = smooth(1.36, 1.66, u), a = 1.75 * (1 - k); c.raw = 0.6 * (1 - smooth(0.7, 1.1, u)); c.r = 1.6 * smooth(0.6, 0.95, u) * (1 - 0.6 * k);
      c.x = lerp(f[0] + (dx / l) * a, m[0], k); c.y = lerp(f[1] + 1.05, m[1], k); c.z = lerp(f[2] + (dz / l) * a, m[2], k);
      const q = g.parts; if (dt > 0 && Math.random() < dt * 26) q.puff(P.powder, c.x + (Math.random() - 0.5) * c.r, c.y - c.r * 0.6, c.z + (Math.random() - 0.5) * c.r, 0, -0.6, 0, 0.8, 0.25, 0.7, { a: 0.5, drag: 1, pull: 3 });
    } else this.cut();
    if (past(1.68)) { this.flash = Math.max(this.flash, 0.35); g.sound.play('steam', { p: m, v: 1.1, rate: 0.75, ref: 80 }); g.sound.play('freeze', { p: m, v: 0.35, rate: 0.5, ref: 60 }); g.camera.boom(m, 0.22); this.sizzle = 0.75; g.react.steam({ p: m, r: 4 }); }
    // It boils away inside him, and out of the pipe, the door and under his lid.
    this.sizzle = (this.sizzle || 0) - dt; const n = dt * (this.sizzle > 0 ? 95 : 16) * g.parts.quality; this.boil = (this.boil || 0) + n;
    while (this.boil > 1) {
      this.boil--; const q = g.parts, j = Math.random(), hard = this.sizzle > 0 ? 1 : 0.35;
      if (j < 0.34) { const p = this.at('Chimney', 0, 2.3, 0); q.puff(P.steam, p[0], p[1], p[2], (Math.random() - 0.5) * 2, (5 + Math.random() * 6) * hard, (Math.random() - 0.5) * 2, 1.1 + Math.random() * 0.8, 0.5, 2.6, { a: 0.6, drag: 1.1, pull: -0.8, swirl: 1.2 }); }
      else if (j < 0.8) { const a = Math.random() * TAU, p = this.at('Lid', Math.sin(a) * 3.2, 0.15, Math.cos(a) * 3.2), v = (4 + Math.random() * 5) * hard; q.puff(P.steam, p[0], p[1], p[2], Math.sin(a + this.yaw) * v, 1 + Math.random(), Math.cos(a + this.yaw) * v, 0.7 + Math.random() * 0.5, 0.25, 1.7, { a: 0.55, drag: 2.2, pull: -1.2 }); }
      else { const v = (3 + Math.random() * 5) * hard; q.puff(P.steam, m[0], m[1], m[2], Math.sin(this.yaw) * v + (Math.random() - 0.5) * 2, 0.6 + Math.random(), Math.cos(this.yaw) * v + (Math.random() - 0.5) * 2, 0.8 + Math.random() * 0.5, 0.4, 2, { a: 0.5, drag: 1.8, pull: -1.4 }); }
    }
  }
  cut() { if (!this.cup) return; const E = this.g.balls.extra, i = E.indexOf(this.cup); if (i >= 0) E.splice(i, 1); this.cup = null; }

  // A mark on the ground where something is about to come down. on: how far it is, when it is not simply time that passes.
  mark(m) { const q = { t: 0, own: 1, ...m }; this.marks.push(q); return q; }
  // What he was about to do will not happen now.
  unmark() { this.hits = []; this.marks = this.marks.filter((m) => !m.own); if (this.o?.suck) this.g.physics.send({ t: 'draw', sec: 0 }); this.jumpV = null; }
  // Struck in the middle of what he was doing, on the ground or in the air: it is over, and he reels. sec: for how long. show: which moment
  // of it he is held in. What he does while he is open anyway he goes on with.
  cancel(sec = 0.6, hold = 0) {
    if (!this.fighting || this.down || this.grip || this.act === 'Rise' || this.act === 'Drink' || this.act === 'Death') return false;
    sec *= this.g.story.hard.hold; const len = this.play.Stagger.len; this.unmark(); this.v0 = 0; this.chain = 0; this.do('Stagger', hold ? { sec, pose: (t) => lerp(0.34 * smooth(0, 0.16, t) + Math.sin(t * 37) * 0.012, len, smooth(sec - 0.45, sec, t)) } : { pace: len / sec }); this.rest = 0.35;
    this.g.sound.play('boss_roar', { p: this.at('Lid'), v: 0.55, rate: 1.5, ref: 80 }); return true;
  }
  // The shadow of what is coming down lies on him: he looks up, and does not get away any more.
  shadowed(sec) { if (!this.fighting) return; this.cancel(sec + 0.25, 1); this.pin = Math.max(this.pin, sec + 0.2); }
  // Whoever stands within r of p when he comes down there.
  blow(p, r, d, force) { const g = this.g, m = g.pl, dx = m.x - p[0], dz = m.z - p[2], up = m.y - heightAt(g.world.H, m.x, m.z); if (Math.hypot(dx, dz) > r + 0.4 || up > (m.ride ? 9 : 2.6)) return; if (m.ride) g.physics.send({ t: 'melt', d: 0.9 }); g.physics.send({ t: 'hurt', d, dx, dz, force }); }

  // A blow of iron on the ground.
  pound(p, r, k) {
    const g = this.g; this.missed(p[0], p[2], r + 1.5); g.icicles.drop(this.ice, { share: 0.3 * k, wait: 0.2 });
    g.physics.send({ t: 'blast', x: p[0], y: p[1] + 0.8, z: p[2], r: r + 1.5, power: 9 * k, kind: 0, boss: 0 });
    this.dust(p, r * 0.9); g.parts.ring_(p[0], p[1], p[2], r * 1.3, { n: 30, speed: 1.3 });
    g.parts.chips(p[0], p[1] + 0.3, p[2], 24, [0.2, 0.14, 0.09], { up: 1.6, speed: 1.6, size: 1.3 });
    g.snow.press(2, p[0], p[2], r * 1.15, 0.4, 0.3); g.snow.mark(0, p[0], p[2], r * 0.8, 0.8);
    g.sound.play('boss_slam', { p, v: 1.1 * k, ref: 90, wet: 0.5 }); g.sound.dip(0.6);
    g.camera.boom(p, 0.95 * k); g.fx.wave(p, r * 3.5, 1, 0.5); g.hitch(0.05 * k);
  }
  // The mage stood here a moment ago and has just stepped away.
  missed(x, z, r) { const m = this.g.moves; if (m.from && this.g.clock - m.fromT < 0.45 && Math.hypot(m.from[0] - x, m.from[2] - z) < r) this.g.physics.send({ t: 'perfect' }); }
  ring(p, far, v, dmg) { this.rings.push({ x: p[0], z: p[2], r: 3, far, v, dmg, hit: false }); }
  dust(p, r) { const q = this.g.parts; q.burst(p[0], p[1] + 0.3, p[2], r, { n: 26, lumps: 26, up: 0.8 }); }
  puff(p, n) { const q = this.g.parts, s = Math.sin(this.yaw), c = Math.cos(this.yaw); for (let i = 0; i < n; i++) { q.puff(P.flame, p[0], p[1], p[2], s * (5 + Math.random() * 7) + (Math.random() - 0.5) * 3, 1 + Math.random() * 3, c * (5 + Math.random() * 7) + (Math.random() - 0.5) * 3, 0.4 + Math.random() * 0.3, 0.7, 1.7, { a: 1, drag: 2 }); q.puff(P.dark, p[0], p[1], p[2], s * 5 * Math.random(), 2 + Math.random() * 2, c * 5 * Math.random(), 1.6, 0.8, 2.8, { a: 0.5, c: [0.16, 0.15, 0.17], drag: 1.6, pull: -1 }); } q.sparks(p[0], p[1], p[2], 30, [11, 4, 1], { speed: 12 }); }

  // --------------------------------------------------------------------------------------------- his pain

  // What a blow is worth, and how far it shakes him. Everything that belongs to one throw is worth so much and no more.
  worth(e) {
    if (e.pay === 'none') return null; const what = e.pay === 'comet' ? K.comet : e.pay === 'glacier' ? K.glacier : e.pay ?? e.k, A = PAY[what], m = Math.max(1, e.m || 1);
    if (!A) { // a plain one, or iron and rubble that was thrown at him
      if (e.area) return null; if (e.r < 0.5) return [90 * m * (1 + (e.r - 0.2) * 2), 0.006, what, 1]; const v = clamp((e.v || 20) / 21, 0.6, 1.2); return [640 * e.r ** 1.45 * v * Math.min(1.6, m), (0.05 + e.r * 0.1) * v, what, 1];
    }
    const now = this.time, span = SPAN[what] || 0; let q = this.paid[what]; if (!span) q = { left: 1, s: 0 }; else if (!q || now - q.t > span) q = this.paid[what] = { t: now, left: 1, s: e.s || 0 }; const fresh = !q.was; q.was = 1; q.s = Math.max(q.s, e.s || 0);
    const share = Math.min(q.left, e.area ? A[5] * clamp01((e.f ?? 1) * 1.5) : A[4]); if (share < 0.01) return null; q.left -= share;
    return [lerp(A[0], A[1], q.s) * share * m, lerp(A[2], A[3], q.s) * share, what, fresh];
  }

  hit(e) {
    if (!this.on || this.hp <= 0 || this.act === 'Climb') return;
    const g = this.g, drinks = this.act === 'Drink', open = this.down || drinks || this.o?.reel, wide = this.o?.suck && this.t > this.o.suck[0] && this.t < this.o.suck[1], part = e.part, W = this.worth(e); if (!W) return;
    let [d, k] = W; const what = W[2], fresh = W[3], big = d > 600, s = e.s || 0, full = s > 0.3, rise = lerp(0.34, 1, s);
    // Fire and frost at once: whatever cold or heat is in his iron already goes into one great crack.
    let crack = 0;
    if (what === K.shock) { crack = Math.max(this.cold, clamp01((this.embers.length + this.glow) / SPOTS)); d *= 1 + crack * (e.area ? 1.35 : 0.35); k *= 1 + crack; if (e.area) { if (crack > 0.2) this.split(e, crack); this.cold = 0; this.embers.length = 0; this.glow = 0; } }
    // Cold goes into him, and he grows slower and slower.
    const ice = what === K.ice ? 0.336 * rise : what === K.frostfire && fresh ? 0.3 : what === K.glacier && fresh ? 0.35 : 0;
    if (ice && !(this.stiff > 0)) { this.cold = Math.min(1, this.cold + ice); this.coldT = this.time; }
    if (what === K.fire && fresh) this.kindled(e, rise);
    if (d > 300) g.icicles.drop(this.ice, { p: e.p, r: 2.2 + Math.min(4, d * 0.0005), share: 0.85, out: 2.6 });
    // The plates take the blow as well, until they are gone.
    const near = this.plates.filter((q) => q.on).map((q) => ({ q, l: q.n.getWorldPosition(this.v).distanceTo(TMP.set(...e.p)) })).sort((a, b) => a.l - b.l);
    for (let i = 0; i < Math.min(big ? 3 : 1, near.length); i++) { const { q, l } = near[i]; if (l > (big ? 5 : 3.4)) break; q.hp -= d / (i + 1); if (q.hp <= 0) this.shed(q, e.p); }
    const bare = !near.length || near[0].l > 3.4, feed = !drinks && (open || wide) && (part === MOUTH || e.in || (part < 2 && this.facing(e.p) > 0.35));
    d *= Math.min(2.4, 1 + (feed ? 0.9 : open ? 0.6 : bare ? 0.1 : 0) + (this.stiff > 0 || this.grip ? 0.25 : 0) + (this.burn && what !== K.frostfire ? 0.33 : 0) + SOFT * this.soft0.length);
    // What a spell does to him besides.
    if (what === K.frostfire && fresh) this.burn = { t: CURSE, d: lerp(3000, 14400, s) / CURSE };
    if (what === K.glacier && fresh) { const sec = lerp(1.1, 2.3, s) * lerp(0.4, 1, this.soft); if (this.cancel(sec, 1)) { this.pin = sec + 1.2; this.heldT = this.time + sec; } }
    if (what === K.zero && !(this.stiff > 0)) this.freeze(1.9 + s * 1.5);
    if (what === K.ice && this.cold >= 0.999) { this.freeze(2 + 2 * s); if (!(this.iced > 1)) { this.iced = (this.iced || 0) + 1; g.ui?.say('Frozen solid', 2.6, 'Hit him before he thaws'); } } else if (what === K.ice && full && fresh) this.cancel(0.55);
    if (what === 'avalanche' && e.dir) { this.shoveX = (this.shoveX || 0) + e.dir[0] * 2.2; this.shoveZ = (this.shoveZ || 0) + e.dir[1] * 2.2; }
    this.flash = Math.min(1, this.flash + 0.2 + Math.min(0.8, d * 0.00016));
    g.sound.play('boss_hit', { p: e.p, v: clamp(0.35 + d * 0.0001, 0.35, 1.15), rate: 1.15 - clamp01(d / 14000) * 0.35, ref: 60, wet: 0.3 });
    g.parts.sparks(e.p[0], e.p[1], e.p[2], 8 + Math.min(40, d * 0.004), [9, 4.5, 1.5], { speed: 6 + Math.min(9, d * 0.001) });
    g.ui?.hit?.(e.p, d, feed || crack > 0.5);
    if (feed && d > 300) { g.react.steam({ p: this.at('Belly', 0, 1.8, 4), r: 5 }); g.sound.play('steam', { p: e.p, v: 1, rate: 0.7, ref: 80 }); g.camera.boom(e.p, 0.5); this.fed++; }
    if (wide && feed && what !== K.snow || (wide && feed && e.r > 0.9)) { this.took = 1; k = 9; } // that was too much for him
    this.lose(d * g.story.hard.tough, e.p); if (this.hp > 0) this.shake(k * Math.min(1.25, g.story.hard.tough), part, d);
  }

  // Where on his iron a blow has landed: the bone, and the place as that bone sees it.
  spot(e) {
    const w = this.where(e.part >= 0 ? e.part : 0) || this.where(0), [b, c, r] = w; TMP.set(e.p[0] - c[0], e.p[1] - c[1], e.p[2] - c[2]); if (TMP.lengthSq() < 0.01) TMP.set(Math.sin(this.yaw), 0.2, Math.cos(this.yaw)); TMP.normalize().multiplyScalar(r * 0.94);
    return { b, p: b.worldToLocal(new THREE.Vector3(c[0] + TMP.x, c[1] + TMP.y, c[2] + TMP.z)) };
  }
  // An ember burns itself into his iron and stays there. With five of them the iron gives way.
  kindled(e, k) {
    const g = this.g; this.glow += k; for (const q of this.embers) q.t = Math.max(q.t, EMBER * 0.75);
    if (this.glow < 0.99) return; this.glow = Math.max(0, this.glow - 1); this.embers.push({ ...this.spot(e), t: EMBER, k: 0 }); g.sound.play('fire_whoosh', { p: e.p, v: 0.5, rate: 0.8, ref: 60 });
    if (this.embers.length < SPOTS) return; this.embers.length = 0; this.glow = 0;
    const l = this.plates.filter((q) => q.on); if (l.length) { TMP.set(...e.p); l.sort((a, b) => a.n.getWorldPosition(this.v).distanceTo(TMP) - b.n.getWorldPosition(this.v).distanceTo(TMP)); this.shed(l[0], e.p); }
    this.soft0.push({ ...this.spot(e), k: 0 }); if (this.soft0.length > SPOTS) this.soft0.shift();
    const p = e.p; g.parts.sparks(p[0], p[1], p[2], 90, [12, 5, 1.2], { speed: 14 }); g.fx.flash(p, [12, 5, 1.2], 20, 0.35); g.fx.wave(p, 14, 1, 0.5); g.camera.boom(p, 0.7); g.sound.play('metal', { p, v: 1.1, rate: 0.55, ref: 80 }); g.hitch(0.07);
    if (!this.melted) { this.melted = true; g.ui?.say('His armour melts', 3.4, 'Where the iron glows, everything hurts him more'); }
  }
  // Hot iron and sudden frost: it splits him open.
  split(e, k) {
    const g = this.g, p = e.p, c = this.at('Belly', 0, 2.4, 1), l = this.plates.filter((q) => q.on); for (let i = 0; i < Math.round(1 + k * 2) && i < l.length; i++) this.shed(l[i], p);
    g.icicles.drop(this.ice, { p, out: 6, wait: 0.2 }); g.impacts.shards(c, 26 + 30 * k, 13, 0.5); g.parts.sparks(c[0], c[1], c[2], 60 + 90 * k, [12, 5, 1.2], { speed: 16 }); g.react.steam({ p: c, r: 6 }); g.fx.flash(c, [8, 7, 9], 26, 0.3); g.fx.wave(c, 26 * (0.6 + 0.4 * k), 1.5, 0.6);
    g.sound.play('ice_break', { p, v: 1.2, rate: 0.5, ref: 90, wet: 0.4 }); g.sound.play('metal', { p, v: 1.2, rate: 0.42, ref: 90 }); g.camera.boom(p, 0.9); g.hitch(0.09);
    if (!this.cracked) { this.cracked = true; g.ui?.say('Split open', 2.8, 'Frost and fire go deepest where he is already cold or hot'); }
  }
  // Deep Freeze has gone off beside him. The cold needs a moment to run out to him.
  chilled(e) {
    if (!this.fighting) return; let d = 1e9; for (let k = 0; k < BODY.length; k++) { const [, c, r] = this.where(k); d = Math.min(d, Math.hypot(c[0] - e.p[0], c[1] - e.p[1], c[2] - e.p[2]) - r); } if (d > e.r * 0.9) return;
    this.g.story?.later(0.38, () => { if (this.fighting) this.freeze(4); });
  }

  // Takes it off his life. No single blow ends more than one part of the fight.
  lose(d, p) {
    if (this.hp <= 0) return; const g = this.g, floor = barOf(this.stage)[0];
    if (g.time - this.dealtT > 1.3) this.dealt = 0; this.dealt += d; this.dealtT = g.time; if (this.dealt >= 300) g.ui?.dealt?.(this.dealt);
    this.hp = Math.max(this.hp - d, this.stage < 2 ? floor : 0); if (this.hp <= floor) { if (this.stage >= 2) this.die(p); else this.nextStage(); }
  }

  // ------------------------------------------------------------------------------- five winters (worldfold.js)

  // Time stands still for him. What he was about to do does not happen any more; he himself stays as he is.
  // Is he still climbing out of the ground, he comes up quickly first: it takes him all the same.
  hold() { if (this.act === 'Climb') { this.do('Idle'); this.up = 1; } this.unmark(); this.marks = []; this.rings = []; this.grip = this.burn = null; this.knee = 0; this.sunk = this.down ? 1 : 0; this.hop0 = this.hop; this.tip0 = this.tip; this.pull0 = this.a.u.uPull.value.w; }
  // How far the winters have pressed him down: 0 as he stood, 1 on his knee.
  bow(k) { this.knee = k; const l = 1 - smooth(0, 0.8, k); this.hop = this.hop0 * l; this.tip = this.tip0 * l; this.a.u.uPull.value.w = this.pull0 * l; }
  // n moments out of his last seconds, none like the other: what he did, with his bones the way they were. f(i, act) is called for each while he
  // stands in it, at the middle of the world. The next frame puts him back.
  past(n, f) {
    const L = this.log, l = []; let c = 1e9; const same = (a, t) => l.filter((q) => q.act === a).some((q, i) => i > 0 || Math.abs(q.t - t) < 0.3);
    for (const lazy of [0, 1]) { c = 1e9; for (let i = L.length - 1; i >= 0 && l.length < n; i--) { const q = L[i]; if (q.act === 'Climb' || (!lazy && (q.act === 'Idle' || q.act === 'Walk')) || c - q.c < 0.4 || same(q.act, q.t)) continue; l.push(q); c = q.c; } }
    for (const [act, t] of [['Slam', 0.75], ['Swipe', 0.8], ['Roar', 0.8], ['Stomp', 0.7], ['Spit', 1], ['Slam', 1.15]]) if (l.length < n && !same(act, t)) l.push({ act, t, pose: t, walk: 0 });
    const w = {}; for (const k in this.play) w[k] = this.play[k].a.time; this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0);
    l.forEach((q, i) => { for (const k in this.play) this.play[k].a.setEffectiveWeight(k === q.act ? 1 : 0); const p = this.play[q.act]; p.a.time = LOOP[q.act] ? (q.act === 'Walk' ? q.walk : q.t) % p.len : clamp(q.pose, 0, p.len - 1e-3); this.a.mixer.update(0); this.root.updateMatrixWorld(true); f(i, q.act); });
    for (const k in this.play) this.play[k].a.time = w[k]; return l.length;
  }
  // The valley is open again, and one of his three lives has gone by, counted from where he stood.
  foldEnd() {
    this.knee = 0; if (!this.on || this.hp <= 0) return; const g = this.g, last = this.stage >= 2;
    for (const n in this.play) this.play[n].w = 0; this.play.KneelLoop.w = 1; this.hop = this.tip = this.fall = 0; this.a.u.uPull.value.w = 0; this.cut(); this.stiff = this.pin = this.cold = this.chain = 0; this.shoveX = this.shoveZ = 0; this.v0 = 0; this.embers = []; this.glow = 0;
    this.dealt = 0; this.dealtT = g.time; g.ui?.dealt?.(Math.min(BAR, this.hp)); this.hp -= BAR; if (last || this.hp <= 0) { this.die(); return; }
    for (const q of this.plates.filter((x) => x.on).slice(0, 3)) this.shed(q, this.at('Belly'));
    this.stage++; this.over = true; this.unmark(); this.do('KneelLoop', { sec: 6.4 }); this.poise = 1; this.firm = 1e9; this.guard *= 1.12; g.story?.later(0.8, () => g.story.keep(true));
  }

  // His stance: blow after blow shakes it, big ones a good deal, and at last he goes down on one knee.
  shake(k, part = -1, d = 0) {
    const down = this.act === 'Kneel' && !this.o.hot || this.act === 'KneelLoop' || this.act === 'Rise' || this.act === 'Climb' || this.act === 'Death'; if (down || this.hp <= 0) return;
    if (this.time > this.firm || k > 5) this.poise = Math.min(1, this.poise + k / this.guard); this.poiseT = this.time;
    if (this.grip) return;
    if (this.poise >= 1) { this.kneel(3.8); return; }
    // A heavy one brings him to a stop, whatever he was about to do.
    if (k > 0.9 && this.act !== 'Stagger' && this.time > (this.stagT || 0) && this.cancel(0.9)) this.stagT = this.time + 14;
  }
  // Down on one knee with the door hanging open.
  kneel(sec, say = 1) {
    const g = this.g; this.unmark(); this.poise = 1; this.firm = 1e9; this.open = sec; this.guard *= 1.12; this.do('Kneel', {}); g.slow(0.35, 0.6); g.sound.play('boss_death', { p: this.at('Lid'), v: 0.45, rate: 1.4, ref: 90 }); if (say) g.ui?.say('His door is open', 4.5, 'Throw something big into his fire');
  }

  // Ice through and through: he stands there, and whatever strikes him goes deeper. So soon after the last time it does not hold him for long.
  freeze(sec) {
    if (this.hp <= 0 || this.act === 'Climb' || this.act === 'Death') return; const g = this.g; if (this.stiff > 0) return; this.stiff = sec * g.story.hard.hold * lerp(0.35, 1, this.soft); this.cold = 1; this.unmark(); this.v0 = 0; this.chain = 0;
    g.sound.play('freeze', { p: this.at('Belly'), v: 1.1, rate: 0.6, ref: 80 });
  }
  thaw() { const g = this.g, p = this.at('Belly', 0, 2, 2); g.icicles.drop(this.ice, { p, out: 7 }); g.impacts.shards(p, 40, 12, 0.5); g.sound.play('ice_break', { p, v: 1.2, rate: 0.55, ref: 80 }); g.sound.play('boss_roar', { p, v: 0.6, rate: 1.4, ref: 90 }); g.camera.boom(p, 0.5); this.cold = 0.12; this.cancel(0.5); }

  // A black hole has hold of him: half off his feet, bent into it, one plate after the other torn off and swallowed, and the fire after them.
  trap(e) {
    if (!this.on || this.hp <= 0 || this.act === 'Climb' || this.act === 'Death') return; const g = this.g;
    this.unmark(); this.chain = 0; this.stiff = 0; this.grip = { id: e.id, p: e.p, r: e.r, T: e.sec, t: 0, s: e.s, soon: e.soon, tear: 0.45, k: 0 }; this.v0 = 0; const q = this.paid[K.hole] || (this.paid[K.hole] = { t: this.time, left: 0.88, s: e.s }); q.s = Math.max(q.s, e.s);
    if (!(this.act === 'KneelLoop' || (this.act === 'Kneel' && !this.o.hot))) this.do('Stomp', { sec: 99, pose: (t) => 0.42 + 0.24 * smooth(0, 0.4, t) + Math.sin(t * 13) * 0.05 + Math.sin(t * 31) * 0.02 });
    g.sound.play('boss_roar', { p: this.at('Lid'), v: 1, rate: 0.8, ref: 110, wet: 0.5 }); g.sound.play('metal', { p: e.p, v: 1.1, rate: 0.4, ref: 80 }); g.camera.boom(e.p, 0.7); g.hitch(0.06); g.slow(0.4, 0.45);
  }
  freed(e) {
    const G0 = this.grip; if (!G0 || G0.id !== e.id) return; this.grip = null; if (this.hp <= 0) return;
    if (this.act !== 'Stomp') return; // he was on his knees anyway
    this.stomp(); this.t = 0.5; this.stagT = this.time + 9; this.rest = 0; // he tears himself loose, and his foot comes down
  }
  // Every frame while it has him.
  held(dt) {
    const g = this.g, G0 = this.grip, U1 = this.a.u.uPull.value; this.a.u.uReach.value = 4.4;
    if (!G0) { U1.w = damp(U1.w, 0, 22, dt); if (U1.w < 0.004) U1.w = 0; const run = this.o.rush ? 1 : 0; if (run) { this.tipX = Math.sin(this.yaw); this.tipZ = Math.cos(this.yaw); } this.tip = damp(this.tip, run * 0.15, 6, dt); return; }
    G0.t += dt; const dx = this.x - G0.p[0], dz = this.z - G0.p[2], d = Math.hypot(dx, dz) + 0.01, hole = (G0.r * 0.08 + 0.38) * (1.1 + 0.6 * clamp01(G0.t / G0.T)), near = 3.3 + hole * 0.62, k = (G0.k = smooth(0, 0.5, G0.t)); if (dt > 0) this.yaw += angleDelta(this.yaw, Math.atan2(-dx, -dz)) * (1 - Math.exp(-2.6 * k * dt)); this.x = damp(this.x, G0.p[0] + (dx / d) * near, 3.4, dt); this.z = damp(this.z, G0.p[2] + (dz / d) * near, 3.4, dt); // it sits against his iron, not inside him
    U1.set(G0.p[0], G0.p[1], G0.p[2], k * (0.66 + 0.08 * Math.sin(G0.t * 11) + 0.16 * clamp01(G0.t / G0.T))); this.tip = damp(this.tip, 0.17 + 0.09 * G0.s + 0.045 * Math.sin(G0.t * 9), 4, dt); this.tipX = -dx / d; this.tipZ = -dz / d;
    const full = lerp(PAY[K.hole][0], PAY[K.hole][1], G0.s) * g.story.hard.tough; if (dt > 0) this.lose(((full * 0.5) / G0.T) * dt * (this.act === 'Stomp' ? 1 : 1.5), G0.p);
    G0.tear -= dt; if (G0.tear <= 0 && this.grip) { G0.tear = 0.62 - 0.2 * G0.s; const l = this.plates.filter((q) => q.on); if (l.length > 2) { TMP.set(...G0.p); l.sort((a, b) => a.n.getWorldPosition(this.v).distanceTo(TMP) - b.n.getWorldPosition(this.v).distanceTo(TMP)); this.shed(l[0], G0.p); } }
    if (dt > 0) { const q = g.parts, n = 3 * q.quality; for (let i = 0; i < n; i++) { const b = BODY[(Math.random() * 11) | 0], p = this.at(b[0], (Math.random() - 0.5) * b[4], b[2] + (Math.random() - 0.5) * b[4], b[3] + b[4] * 0.8), T = 0.3 + Math.random() * 0.25; q.dot(S.streak, p[0], p[1], p[2], (G0.p[0] - p[0]) / T, (G0.p[1] - p[1]) / T, (G0.p[2] - p[2]) / T, T, 0.07, 0.03, [11, 4.4, 1.1], { drag: 0, pull: 0, floor: -99 }); if (Math.random() < 0.35) q.puff(P.flame, p[0], p[1], p[2], (G0.p[0] - p[0]) / T, (G0.p[1] - p[1]) / T, (G0.p[2] - p[2]) / T, T, 0.5, 0.12, { a: 0.9, drag: 0, pull: 0 }); } }
  }
  facing(p) { return (Math.sin(this.yaw) * (p[0] - this.x) + Math.cos(this.yaw) * (p[2] - this.z)) / (Math.hypot(p[0] - this.x, p[2] - this.z) + 0.01); }

  nextStage() {
    if (this.act === 'Rise' || this.act === 'Roar') return;
    const open = this.act === 'Kneel' && !this.o.hot || this.act === 'KneelLoop';
    this.hp = Math.max(this.hp, barOf(this.stage)[0]);
    if (!open && !this.grip) this.kneel(3.4);
    for (const q of this.plates.filter((x) => x.on).slice(0, 3)) this.shed(q, this.at('Belly'));
    this.stage++; this.over = true; // a part is over: he will let everybody know
    this.g.story?.later(0.8, () => this.g.story.keep(true));
  }

  die() {
    const g = this.g;
    this.hp = 0; this.unmark(); this.grip = this.burn = null; this.stiff = 0; this.do('Death', { hits: [[0.05, () => g.slow(0.22, 1.5)], [1.2, () => g.react.steam({ p: this.at('Belly', 0, 2, 4), r: 5 })], [2.3, () => { g.icicles.drop(this.ice, { p: this.at('Belly'), out: 4 }); for (const q of this.plates) if (q.on) this.shed(q, this.at('Belly')); g.camera.boom([this.x, this.y, this.z], 0.8); g.sound.play('boss_slam', { p: [this.x, this.y, this.z], v: 1, ref: 90, wet: 0.6 }); this.dust([this.x, this.y, this.z], 6); }], [4.4, () => { this.gone = true; g.story?.won(); }]] });
    g.sound.play('boss_death', { v: 1, clear: true }); g.sound.dip(0.15); this.rings = []; this.marks = [];
    g.physics.send({ t: 'clearFoes' }); g.physics.send({ t: 'god', on: true }); // nothing that is still in the air spoils this
  }

  // One plate comes off and falls as a thing of its own.
  shed(q, from) {
    q.on = false; this.g.icicles.drop(this.ice, { part: q.n.name, out: 3 });
    const p = q.n.getWorldPosition(new THREE.Vector3()), r = q.n.getWorldQuaternion(new THREE.Quaternion());
    q.n.geometry?.computeBoundingBox?.();
    const box = new THREE.Box3(); const inv = new THREE.Matrix4().copy(q.n.matrixWorld).invert(); q.n.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))); } });
    const s = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), a = Math.atan2(p.x - this.x, p.z - this.z);
    // The body sits in the middle of the plate, wherever its bone hangs.
    q.c = box.getCenter(new THREE.Vector3()); p.add(this.v.copy(q.c).applyQuaternion(r));
    this.waiting.push(q); q.hs = [Math.max(0.12, s.x), Math.max(0.12, s.y), Math.max(0.12, s.z)];
    this.g.physics.send({ t: 'plate', shape: SHAPE.plate, h: q.hs, p: p.toArray(), q: r.toArray(), v: [Math.sin(a) * (6 + Math.random() * 4), 5 + Math.random() * 4, Math.cos(a) * (6 + Math.random() * 4)] });
    this.g.sound.play('boss_plate', { p: p.toArray(), v: 1, ref: 70, wet: 0.4 }); this.g.parts.sparks(p.x, p.y, p.z, 46, [11, 5, 1.4], { speed: 11 }); this.g.camera.boom(p.toArray(), 0.35); this.g.fx.flash(p.toArray(), [9, 4, 1.2], 14, 0.25);
    this.g.hitch(0.06); void from;
  }

  // Fallen plates lie wherever the simulation says.
  state(m) {
    if (!this.on && !this.fallen.size) return;
    for (const e of m.ev) if (e.e === 'spare' && e.s === SHAPE.plate && this.waiting.length) { const q = this.waiting.shift(); this.g.engine.main.add(q.n); q.a = q.b = null; this.fallen.set(e.i, q); }
    if (!this.fallen.size) return;
    for (const q of this.fallen.values()) if (q.b) q.a = q.b;
    const B = m.blocks; for (let k = 0; k < B.length; k += 9) { const q = this.fallen.get(B[k]); if (q) { q.b = B.slice(k + 1, k + 9); q.a = q.a || q.b; } }
  }

  // ----------------------------------------------------------------------------------------- every frame

  update(dt, lamps) {
    const g = this.g;
    if (g.paused) dt = 0;
    const al = U.uAlpha.value;
    for (const q of this.fallen.values()) {
      if (!q.b) { q.n.visible = false; continue; }
      const st = q.b[7]; q.n.visible = st !== 4 && st !== 6;
      q.n.position.set(lerp(q.a[0], q.b[0], al), lerp(q.a[1], q.b[1], al), lerp(q.a[2], q.b[2], al)); q.n.quaternion.set(q.a[3], q.a[4], q.a[5], q.a[6]).slerp(this.q.set(q.b[3], q.b[4], q.b[5], q.b[6]), al); q.n.scale.setScalar(1); q.n.position.sub(this.v.copy(q.c).applyQuaternion(q.n.quaternion));
    }
    if (!this.on && !this.still) return;
    const held = g.stopped, back = g.reversed;
    let t = held ? 0 : dt;
    if (g.hold > 0) t *= 0.04; else if (g.slowT > 0) t *= lerp(g.slowTo, 1, clamp01(1 - g.slowT / 0.35));
    if (this.time - (this.coldT ?? -99) > 5) this.cold = Math.max(0, this.cold - t * 0.06);
    this.rate = damp(this.rate, (1 - this.cold * 0.5) * (1 + this.stage * 0.04), 5, dt);
    t *= this.rate; this.time += t; const real = t;
    if (this.still) t = 0; else if (back) this.replay(dt); else { this.watch(real / this.rate); if (this.grip || this.stiff > 0 || this.down || this.act === 'Rise') this.heldT = this.time; this.suffer(t); if (this.stiff > 0) { if (this.act === 'KneelLoop') this.o.sec -= t; t = 0; } this.live(t); this.held(real); this.sink(real); }
    if (this.up > 0) this.up -= dt; this.mix(back ? 0 : this.up > 0 ? dt : t);

    // Body on the ground: the lower of the two feet decides.
    const H = g.world.H, y = Math.min(heightAt(H, this.x + Math.cos(this.yaw) * 1.7, this.z - Math.sin(this.yaw) * 1.7), heightAt(H, this.x - Math.cos(this.yaw) * 1.7, this.z + Math.sin(this.yaw) * 1.7));
    if (!this.gone && !this.jumpV) this.y = damp(this.y, y, 5, dt || 0.016); // what drifts up around him later does not lift him
    const shiver = this.stiff > 0 && this.stiff < 0.6 ? Math.sin(g.time * 90) * 0.05 * (1 - this.stiff / 0.6) : 0;
    this.root.position.set(this.x + shiver, this.y + this.hop, this.z); this.root.rotation.set(0, this.yaw, 0);
    if (Math.abs(this.tip) > 0.002) this.root.quaternion.premultiply(this.q.setFromAxisAngle(this.v.set(this.tipZ, 0, -this.tipX), this.tip)); // he leans, from the feet up
    this.show = damp(this.show, this.hp, 3, dt); this.flash = damp(this.flash, 0, 8, dt);
    const L = this.a.u.uLook.value; if (this.gone) L.x = Math.min(1, L.x + dt * 0.34); else L.x = damp(L.x, this.stiff > 0 ? 1 : this.cold > 0.12 ? 0.25 + this.cold * 0.7 : 0, this.stiff > 0 ? 9 : 4, dt); L.z = this.flash * 0.55;
    const open = this.act === 'Kneel' || this.act === 'KneelLoop' || this.act === 'Roar' || this.act === 'Spit' || this.act === 'Drink' || !!this.grip;
    this.heat = damp(this.heat || 0, this.hp <= 0 ? -1 : this.stiff > 0 ? -0.6 : open ? (this.o.hot || this.o.suck ? 1.5 : 0.9) : 0.15 + this.stage * 0.2, this.hp <= 0 ? 0.8 : 4, dt); L.y = this.heat;
    this.a.settle();
    // Icicles hang from him while he is cold. As he warms up again they come off one by one.
    if (this.hp > 0) { const I = g.icicles; if (this.cold < 0.16 && this.ice.any && t > 0) I.drop(this.ice, { share: t * 1.6 }); I.show(this.ice, this.cold < 0.16 ? 0.3 : L.x, t, this.off); } else { g.icicles.show(this.ice, 0.3, 0, this.off); if (this.gone) { g.icicles.show(this.beard, L.x, dt); this.settle(held || back ? 0 : dt); } }
    if (this.hp > 0) g.winters?.ice(dt, this.off); // and long ones after five winters

    // Light out of the door, sparks and smoke out of the pipe.
    const m = this.at('Belly', 0, 1.8, 5.2), k = clamp01(1 + this.heat) * (open ? 1.7 : 1) * (1 - this.cold * 0.94) * (1 - 0.92 * (g.winters?.age || 0));
    if (this.hp > 0 || k > 0.05) lamps.push([m[0], m[1], m[2], 17, 9 * k, 3.4 * k, 0.8 * k]);
    this.ash -= t;
    if (this.ash <= 0 && k > 0.1) {
      this.ash = 0.06; const c = this.at('Chimney', 0, 2.2, 0), q = g.parts;
      if (this.act !== 'Drink') q.puff(P.dark, c[0], c[1], c[2], (Math.random() - 0.5) * 1.4, 3.2 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4, 3.4, 0.7, 3.4, { a: 0.5 * k, c: [0.13, 0.12, 0.14], drag: 0.7, pull: -0.9, swirl: 1.4 });
      if (Math.random() < 0.7) q.dot(S.spark, c[0], c[1], c[2], (Math.random() - 0.5) * 3, 5 + Math.random() * 3, (Math.random() - 0.5) * 3, 1.6, 0.07, 0.02, [10, 3.6, 0.8], { drag: 0.8, pull: -0.4, swirl: 2 });
      if (this.act === 'Climb') { const a = Math.random() * TAU, r = 3 + Math.random() * 3; q.puff(P.steam, this.x + Math.cos(a) * r, this.y + 0.2, this.z + Math.sin(a) * r, Math.cos(a), 3, Math.sin(a), 2, 1, 3.4, { a: 0.7, drag: 1 }); }
    }
    if (this.still) return;
    this.waves(held ? 0 : dt);
    // Tell the simulation where the iron is.
    this.sendT += dt;
    if (this.sendT >= 1 / 62) { this.sendT %= 1 / 62; const a = this.spheres || (this.spheres = new Array(BODY.length * 4)); BODY.forEach(([n, x, yy, z, r], i) => { const p = this.at(n, x, yy, z); a[i * 4] = p[0]; a[i * 4 + 1] = p[1]; a[i * 4 + 2] = p[2]; a[i * 4 + 3] = r; }); g.physics.send({ t: 'boss', a: a.slice(), rush: this.o.rush && !(this.stiff > 0) ? 1 : 0, calm: this.act === 'Climb' || this.hp <= 0, held: !!this.grip || this.stiff > 0, soft: this.soft }); }
  }

  live(t) {
    const g = this.g, o = this.o; this.t += t * this.pace;
    while (this.hits.length && this.t >= this.hits[0][0]) this.hits.shift()[1]();
    // Turning and walking. Some things he does towards one side, or from one side to the other.
    const prey = this.prey(), to = o.lead ? this.ahead(o.lead()) : [prey.x, prey.z], want = Math.atan2(to[0] - this.x, to[1] - this.z), off = angleDelta(this.yaw, want), turn = (o.turn || 0) * (o.till !== undefined ? this.t < o.till : this.act === 'Walk' || this.t < 0.9) * (this.pin > 0 ? 0.3 : 1), w = o.swing;
    if (o.face !== undefined) this.yaw += angleDelta(this.yaw, o.face) * (1 - Math.exp(-9 * t));
    else if (w) this.yaw += angleDelta(this.yaw, lerp(w[0], w[1], smooth(0, 1, clamp01((this.t - w[2]) / w[3])))) * (1 - Math.exp(-(this.t < w[2] ? 6 : 26) * t));
    else this.yaw += clamp(off, -1, 1) * clamp01(turn * 2 * t);
    let v = 0;
    if (this.act === 'Walk') { const d = Math.hypot(prey.x - this.x, prey.z - this.z); v = this.pin > 0 || this.grip ? 0 : o.rush ? o.rush : (d > 38 ? 8 : 4.9) * (1.15 + this.stage * 0.2) * clamp01((d - 7) / 3) * clamp01(1.4 - Math.abs(off)); this.step(v, t); }
    if (o.rush && t > 0) { this.plough(t); if ((prey.x - this.x) * Math.sin(this.yaw) + (prey.z - this.z) * Math.cos(this.yaw) < -5) o.sec = Math.min(o.sec, this.t + 0.3); } // already past the mage
    this.v0 = damp(this.v0 || 0, v, o.rush ? 7 : 3.2, t);
    // Through the air: up from where he stood, and down where the mark is.
    this.jumpV = null;
    if (o.jump && t > 0) {
      const J = o.jump; if (J.aim && this.t < J.lock) { const n = J.aim((J.to - this.t) / (this.pace * this.rate)); J.b[0] = damp(J.b[0], n[0], 9, t); J.b[1] = damp(J.b[1], n[1], 9, t); J.m.x = J.b[0]; J.m.z = J.b[1]; J.m.y = heightAt(g.world.H, J.b[0], J.b[1]); o.face = Math.atan2(J.b[0] - J.a[0], J.b[1] - J.a[1]); } else if (J.aim) { J.aim = null; J.m.hot = 1; g.sound.play('ui_ok', { p: [J.b[0], J.m.y + 1, J.b[1]], v: 0.5, rate: 0.6, ref: 60 }); }
      const k = clamp01((this.t - J.from) / (J.to - J.from)), T = (J.to - J.from) / (this.pace * this.rate), H = g.world.H, dx = J.b[0] - J.a[0], dz = J.b[1] - J.a[1];
      if (this.t >= J.from) { this.x = J.a[0] + dx * k; this.z = J.a[1] + dz * k; this.hop = 4 * J.h * k * (1 - k); this.y = lerp(heightAt(H, J.a[0], J.a[1]), heightAt(H, J.b[0], J.b[1]), k); if (k < 1) this.jumpV = [dx / T, (4 * J.h * (1 - 2 * k)) / T, dz / T]; }
      this.v0 = 0;
    }
    if (dt0(t)) { this.flames(t); this.swallow(t); if (o.drink) this.gulp(t); }
    this.x += Math.sin(this.yaw) * this.v0 * t; this.z += Math.cos(this.yaw) * this.v0 * t;
    const r = Math.hypot(this.x, this.z), M = PLAY_RADIUS - 4; if (r > M) { this.x *= M / r; this.z *= M / r; }
    this.speed = this.v0;
    const len = o.sec || this.play[this.act].len; if (this.grip && this.act !== 'Stomp' && this.act !== 'Kneel') this.t = Math.min(this.t, len - 0.12); // he does not get up while it has him
    if (this.o === o && this.t >= len) {
      if (o.next) { o.next(); return; }
      if (this.act === 'Death') { this.t = len; return; }
      if (this.act === 'Climb' || o.then === 'roar') { this.do('Roar', { turn: 0.5, hits: [[0.45, () => this.roar()]] }); return; }
      if (this.act === 'Kneel') { this.do('KneelLoop', { sec: this.open || 4.4 }); return; }
      if (this.act === 'KneelLoop') { this.poise = 0; this.firm = this.time + 5; this.do('Rise', { then: this.over ? 'roar' : '' }); this.over = false; return; }
      this.think();
    }
  }

  // What goes on hurting him, and what holds him.
  suffer(t) {
    if (!(t > 0) || this.hp <= 0) return; const g = this.g, q = g.parts;
    if (this.pin > 0) this.pin -= t;
    if (this.stiff > 0) { this.stiff -= t; if (this.stiff <= 0) { this.stiff = 0; this.thaw(); } }
    if (this.time - this.poiseT > 4 && !this.down) this.poise = Math.max(0, this.poise - t * 0.012);
    if (this.shoveX || this.shoveZ) { this.x += this.shoveX * t; this.z += this.shoveZ * t; const k = Math.exp(-2.6 * t); this.shoveX *= k; this.shoveZ *= k; if (Math.hypot(this.shoveX, this.shoveZ) < 0.05) this.shoveX = this.shoveZ = 0; }
    this.smoulder(t); const b = this.burn; if (!b) return; b.t -= t; if (b.t <= 0) this.burn = null; this.cold = Math.max(this.cold, 0.45); this.coldT = this.time;
    for (let i = 0, n = 70 * t * q.quality + Math.random(); i < Math.floor(n); i++) { const s = BODY[(Math.random() * 11) | 0], a = Math.random() * TAU, p = this.at(s[0], s[1] + Math.cos(a) * s[4], s[2] + (Math.random() - 0.4) * s[4], s[3] + Math.sin(a) * s[4]); q.puff(P.blue, p[0], p[1], p[2], (Math.random() - 0.5) * 1.6, 1.8 + Math.random() * 2, (Math.random() - 0.5) * 1.6, 0.45 + Math.random() * 0.3, 0.7, 0.2, { a: 0.9, drag: 1, pull: -0.6 }); }
    this.lose(b.d * t * g.story.hard.tough, null);
  }
  // The embers in his iron, and the places where it has gone soft. All of them glow through the paint (actor.js).
  smoulder(t) {
    const g = this.g, q = g.parts, u = this.a.u.uHot.value, live = 1 - 0.8 * clamp01(this.cold * 1.6 - 0.6); let j = 0, d = 0; // under ice it only glimmers
    for (const e of this.embers) { e.t -= t; d += HEAT * clamp01(e.t / 2); }
    this.embers = this.embers.filter((e) => e.t > 0);
    for (const [l, big] of [[this.embers, 0], [this.soft0, 1]]) for (const e of l) {
      e.k = damp(e.k, big ? 1 : clamp01(e.t / 3), 5, t); const p = this.v.copy(e.p).applyMatrix4(e.b.matrixWorld); if (j < u.length) u[j++].set(p.x, p.y, p.z, e.k * live * (big ? 0.92 : 1) + (big ? 1 : 0)); if (this.stiff > 0) continue;
      if (!big && Math.random() < t * 9 * q.quality) q.puff(P.flame, p.x + (Math.random() - 0.5) * 0.5, p.y + (Math.random() - 0.3) * 0.4, p.z + (Math.random() - 0.5) * 0.5, 0, 1 + Math.random() * 0.8, 0, 0.3 + Math.random() * 0.2, 0.17, 0.05, { a: 0.6 * e.k, drag: 1, pull: -1 });
      if (Math.random() < t * (big ? 9 : 6)) q.dot(S.spark, p.x, p.y, p.z, (Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.9, 0.05, 0.015, [10, 3.8, 0.8], { drag: 0.6, pull: 0.6 });
    }
    while (j < u.length) u[j++].w = 0;
    if (d > 0) this.lose(d * t * g.story.hard.tough, null);
  }
  // On one knee, with the door open.
  get down() { return (this.act === 'Kneel' && !this.o.hot) || this.act === 'KneelLoop'; }
  // How far his stance is shaken, and once he is down how long he still is: [0…1, whether he is down].
  get stance() { if (this.act === 'Kneel' && !this.o.hot) return [1, true]; if (this.act === 'KneelLoop') return [clamp01(1 - this.t / (this.o.sec || 4.4)), true]; return [this.poise, false]; }
  // Whatever interrupted him in the air, he comes down like the iron he is.
  sink(t) {
    if (this.o.jump && !(this.stiff > 0)) { this.fall = 0; return; } if (!(this.hop > 0) || !(t > 0)) return; this.jumpV = null; this.fall = (this.fall || 0) + 30 * t; this.hop -= this.fall * t; if (this.hop > 0) return;
    this.hop = 0; this.fall = 0; if (this.o.jump) this.o = { ...this.o, jump: null, hits: [] }; this.hits = this.hits.filter(() => !this.stiff); this.pound([this.x, heightAt(this.g.world.H, this.x, this.z), this.z], 4, 0.8);
  }
  // What flies up around his feet while he storms along.
  plough(t) { const q = this.g.parts, s = Math.sin(this.yaw), c = Math.cos(this.yaw), H = this.g.world.H; for (let i = 0; i < 90 * t * q.quality; i++) { const e = Math.random() < 0.5 ? 1 : -1, a = 1.4 + Math.random() * 1.8, x = this.x + c * a * e + s * 1.5, z = this.z - s * a * e + c * 1.5, y = heightAt(H, x, z); q.puff(P.powder, x, y + 0.3, z, c * e * (4 + Math.random() * 5) + s * 5, 2.5 + Math.random() * 4, -s * e * (4 + Math.random() * 5) + c * 5, 0.7 + Math.random() * 0.4, 0.6, 2.0, { a: 0.7, drag: 1.6 }); } }

  // Winter takes him: ice has closed over him, now snow settles on his iron, hides what the fight has left around him and
  // drifts up against him.
  settle(dt) {
    if (!dt || this.lie > 13) return; const g = this.g, was = this.lie; this.lie += dt; const t = this.lie; this.a.cap(smooth(0.4, 9.5, t));
    if (!this.pile) this.pile = this.drift(); const p = this.pile, k = smooth(1, 11.5, t), H = g.world.H;
    if (k > p.k) { p.k = k; for (let i = 0; i < p.add.length; i++) p.d[i] = p.base[i] + p.add[i] * k; putGround(H, p); g.terrain.touched(); }
    if (Math.floor(k * 9) !== p.n || (t > 11.5 && p.n < 99)) { p.n = t > 11.5 ? 99 : Math.floor(k * 9); g.physics.send({ t: 'ground', x: this.x, z: this.z, r: 12, g: { i0: p.i0, i1: p.i1, j0: p.j0, j1: p.j1, d: p.d.slice() } }); g.stumps.ground(); }
    if (Math.floor(t * 12) !== Math.floor(was * 12) && t > 1 && t < 10.2) g.snow.fill(this.x, this.z, 15, 1 - smooth(1, 10, t));
  }
  // What the wind heaps up around whatever of him touches the ground: steep on one side, with a long tail on the other.
  drift() {
    const H = this.g.world.H, w = U.uWind.value, l = Math.hypot(w.x, w.z) || 1, ux = w.x / l, uz = w.z / l, g = groundAt(H, this.x, this.z, 19), n = g.i1 - g.i0 + 1, add = new Float32Array(g.d.length), low = [];
    for (const [b, x, y, z, r] of BODY) { const p = this.at(b, x, y, z); if (p[1] - r < heightAt(H, p[0], p[2]) + 1.1) low.push([p[0], p[2], r]); }
    for (let i = 0; i < add.length; i++) {
      const x = ((i % n) + g.i0) * CELL - HALF, z = (Math.floor(i / n) + g.j0) * CELL - HALF, edge = clamp01((18 - Math.hypot(x - this.x, z - this.z)) / 3); let h = 0; if (g.d[i] < LAKE.level + 0.25 || !edge) continue;
      for (const [cx, cz, r] of low) { const dx = x - cx, dz = z - cz, a = dx * ux + dz * uz, b = dz * ux - dx * uz, d = Math.max(0, Math.hypot(a > 0 ? a / 2 : a, b) - r * 0.75) / (0.9 + r * 0.42); h = Math.max(h, (0.28 + r * 0.24) * Math.exp(-d * d)); }
      add[i] = h * edge * (0.82 + 0.4 * noise2(x * 0.4, z * 0.4, 17));
    }
    return { ...g, base: g.d.slice(), add, k: 0, n: -1 };
  }

  roar() {
    const g = this.g, p = this.at('Belly', 0, 2, 4.4);
    g.icicles.drop(this.ice, { share: 0.4, wait: 0.7 }); g.sound.play('boss_roar', { p, v: 1.1, ref: 110, wet: 0.6 }); g.camera.add(0.6); g.fx.wave(p, 26, 1, 0.9); this.puff(p, 16);
    const dx = g.pl.x - this.x, dz = g.pl.z - this.z, d = Math.hypot(dx, dz);
    if (d < 9) g.physics.send({ t: 'hurt', d: 6, dx, dz, force: 15 });
    for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU; g.parts.puff(P.powder, this.x + Math.cos(a) * 5, this.y + 0.3, this.z + Math.sin(a) * 5, Math.cos(a) * 13, 1.4, Math.sin(a) * 13, 1.1, 0.8, 2.6, { a: 0.6, drag: 2.2 }); }
  }

  // Feet: every half round of the walk one of them comes down.
  step(v, t) {
    const L = this.play.Walk.len, was = this.walk || 0; this.walk = was + ((t * Math.max(v, 0.9)) / (v > 12 ? 9 : 5)) * L; // long strides when he storms along
    this.play.Walk.a.time = this.walk % L;
    const f = (x) => Math.floor((x / L) * 2 + 0.25);
    if (f(this.walk) !== f(was)) {
      const s = f(this.walk) % 2 ? 'ShinL' : 'ShinR', p = this.at(s, 0, 1.3, 0), g = this.g; p[1] = heightAt(g.world.H, p[0], p[2]);
      g.sound.play('boss_step', { p, v: 0.95, ref: 60, wet: 0.4 }); g.camera.boom(p, 0.42); g.parts.ring_(p[0], p[1], p[2], 1.8, { n: 16, speed: 0.9 }); g.snow.press(2, p[0], p[2], 1.5, 0.3, 0.16); g.snow.mark(0, p[0], p[2], 1.1, 0.5);
    }
  }

  // Blends the movements: each comes in and the others go out.
  mix(t) {
    let sum = 0; const quick = { Stagger: 16, Swipe: 7, Slam: 7, Stomp: 7, Kneel: 8, Death: 6 }[this.act] || 5;
    for (const n in this.play) { const p = this.play[n]; p.w = damp(p.w, n === this.act ? 1 : 0, quick, t); if (p.w < 0.002 && n !== this.act) p.w = 0; sum += p.w; }
    for (const n in this.play) {
      const p = this.play[n]; p.a.setEffectiveWeight(sum > 0 ? p.w / sum : 0); p.a.setEffectiveTimeScale(0);
      if (n === this.act && n !== 'Walk') p.a.time = LOOP[n] ? this.t % p.len : clamp(this.pose = this.o.pose ? this.o.pose(this.t) : this.t, 0, p.len - 1e-3); else if (n === 'Idle' || n === 'KneelLoop') p.a.time = (p.a.time + t) % p.len;
    }
    if (this.knee > 0) { const K0 = this.play.Kneel, b = smooth(0, 0.6, this.knee); for (const n in this.play) { const p = this.play[n]; p.a.setEffectiveWeight((sum > 0 ? p.w / sum : 0) * (1 - b) + (n === 'Kneel' ? b : 0)); } if (this.act !== 'Kneel' || this.o.hot) K0.a.time = (this.sunk || this.knee) * (K0.len - 1e-3); }
    this.a.mixer.update(0);
    if (!this.g.reversed && t > 0) { this.log.push({ c: this.g.clock, x: this.x, z: this.z, yaw: this.yaw, act: this.act, t: this.t, walk: this.walk || 0, hop: this.hop, pose: LOOP[this.act] ? 0 : this.pose, hot: this.o.hot }); if (this.log.length > 2400) this.log.splice(0, 400); }
  }
  // While the world runs backwards, so does he. What hurt him still hurts.
  replay(dt) { const c = this.g.clock; while (this.log.length > 1 && this.log[this.log.length - 1].c > c) this.log.pop(); const q = this.log[this.log.length - 1]; if (this.o.suck || this.grip || this.marks.length) this.unmark(); this.grip = this.burn = null; this.cut(); this.stiff = this.pin = this.fall = 0; if (this.firm > 1e8) { this.firm = this.time; this.poise = 0; } if (q && this.hp > 0) { this.x = q.x; this.z = q.z; this.yaw = q.yaw; this.hop = q.hop; if (q.act !== 'Climb' && this.play[q.act]) { this.act = q.act; this.t = q.t; this.walk = q.walk; this.play.Walk.a.time = this.walk % this.play.Walk.len; } } const at = q ? q.pose : 0; this.o = { sec: 0.2, hot: q?.hot, pose: () => at, next: this.down && !q?.hot ? undefined : () => this.think() }; this.hits = []; for (const n in this.play) this.play[n].w = damp(this.play[n].w, n === this.act ? 1 : 0, 9, dt); }

  // Rings that run out over the ground, and the marks under what is about to land.
  waves(dt) {
    const g = this.g, p = g.pl, H = g.world.H;
    for (const w of this.rings) {
      const was = w.r; w.r += w.v * dt; const d = Math.hypot(p.x - w.x, p.z - w.z);
      if (!w.hit && d > was - 0.4 && d < w.r + 0.6) { w.hit = true; const up = p.y - heightAt(H, p.x, p.z); if (p.ride && up < 11) g.physics.send({ t: 'melt', d: 0.5 }); else if (up < 0.55) g.physics.send({ t: 'hurt', d: w.dmg, dx: p.x - w.x, dz: p.z - w.z, force: 11 }); }
      const n = Math.min(34, 6 + w.r * 1.1), fade = 1 - w.r / w.far;
      if (dt > 0) for (let i = 0; i < n * 0.5; i++) {
        const a = Math.random() * TAU, x = w.x + Math.cos(a) * w.r, z = w.z + Math.sin(a) * w.r, y = heightAt(H, x, z);
        g.parts.puff(P.powder, x, y + 0.15, z, Math.cos(a) * w.v * 0.35, 2.4 + Math.random() * 2, Math.sin(a) * w.v * 0.35, 0.5 + Math.random() * 0.3, 0.3, 1.0, { a: 0.75 * fade + 0.15, drag: 2 });
        if (i % 3 === 0) g.parts.puff(P.flame, x, y + 0.2, z, Math.cos(a) * w.v * 0.4, 1.6 + Math.random() * 2, Math.sin(a) * w.v * 0.4, 0.35, 0.35, 0.8, { a: 0.9 * fade, drag: 2 });
      }
    }
    this.rings = this.rings.filter((w) => w.r < w.far);
    if (!(this.stiff > 0)) for (const m of this.marks) m.t += dt;
    this.marks = this.marks.filter((m) => { if (m.on ? m.on() < 1 : m.t < m.T) return true; this.missed(m.x, m.z, m.r); return false; });
  }
}
const TMP = new THREE.Vector3(), dt0 = (t) => t > 0;
const names = (r) => { const l = []; r.traverse((n) => l.push(n)); return l; };
