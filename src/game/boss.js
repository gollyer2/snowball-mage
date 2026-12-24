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
const LEGS = new Set([11, 12, 13, 14]), MOUTH = 4;
export const LIFE = 4200;
const PLATE = 52;
const LOOP = { Idle: 1, Walk: 1, KneelLoop: 1 };

export class Boss {
  constructor(game, gltf) {
    this.g = game;
    this.a = new Actor(game.engine, gltf, { fire: 1.15, emit: 1, snow: 0.5, frost: 3.4, cap: 0.36, open: ICE.open });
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
    this.on = true; this.x = x; this.z = z; this.y = heightAt(this.g.world.H, x, z); this.yaw = Math.atan2(this.g.pl.x - x, this.g.pl.z - z);
    this.hp = LIFE; this.show = LIFE; this.stage = 0; this.cold = 0; this.flash = 0; this.rest = 1.4; this.time = 0; this.sendT = 0; this.vx = this.vz = 0; this.rings = []; this.marks = []; this.log = []; this.fed = 0; this.ash = 0; this.lean = 0; this.gone = this.still = false; this.lie = 0; this.pile = null; this.a.cap(0);
    this.rate = 1; this.last = '';
    for (const p of this.plates) { p.home.add(p.n); p.n.position.copy(p.p0); p.n.quaternion.copy(p.q0); p.n.scale.setScalar(1); p.n.visible = true; p.on = true; p.hp = PLATE; }
    this.fallen.clear(); this.waiting.length = 0;
    for (const n in this.play) { this.play[n].w = 0; this.play[n].a.setEffectiveWeight(0); this.play[n].a.time = 0; }
    this.a.u.uLook.value.set(0, 0, 0, 1); this.root.visible = true; this.g.icicles.bare(this.ice); this.g.icicles.bare(this.beard);
    this.do('Climb', { then: 'roar' });
    this.play.Climb.w = 1;
    this.a.show(true);
  }

  // The mage has fallen: he takes back an eighth of his life, but nothing of a part that is over.
  mend(k = 1) { if (!this.on || this.hp <= 0) return; this.hp = Math.min(this.hp + LIFE * 0.125 * k, [LIFE, LIFE * 0.66, LIFE * 0.33][this.stage]); }

  stop() { this.on = this.still = false; this.pile = null; this.a.show(false); for (const p of this.plates) p.n.visible = false; this.g.physics.send({ t: 'bossGone' }); this.rings = []; this.marks = []; }
  // The fight is long over, and he stays where he fell, a part of the valley now.
  remain() { this.on = false; this.still = this.gone; if (!this.still) this.stop(); }
  get fighting() { return this.on && this.hp > 0 && this.act !== 'Climb'; }

  // Starts a movement; o.hits: [[second, what happens], ...]
  do(name, o = {}) { this.act = name; this.t = 0; this.o = o; this.hits = (o.hits || []).slice(); if (!LOOP[name]) this.play[name].a.time = 0; this.pace = o.pace || 1; }

  // ----------------------------------------------------------------------------------------- what he does

  // Whom he goes for. A snowman in the right hat will do.
  prey() { const p = this.g.pl; if (!(p.decoy > 0) || p.down) return p; const q = (this.lured = this.lured || { vx: 0, vz: 0, down: 0 }); q.x = p.dx; q.y = p.dy; q.z = p.dz; return q; }

  think() {
    const g = this.g, p = this.prey(), dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz), off = angleDelta(this.yaw, Math.atan2(dx, dz)), hard = this.stage, front = Math.abs(off) < 0.6;
    if (p.down) { this.do('Idle', { sec: 1 }); return; }
    if (this.rest > 0 || !front) { this.do('Walk', { sec: clamp(this.rest, 0.5, 1.6), turn: 1 }); this.rest = 0; return; }
    const can = [];
    const add = (w, n, f) => { if (n !== this.last) can.push([w, n, f]); };
    if (d < 12.5) { add(3, 'Swipe', () => this.swipe()); add(2.4, 'Slam', () => this.slam()); add(2, 'Stomp', () => this.stomp()); }
    if (d > 9 && d < 30) add(2.6, 'Slam', () => this.slam());
    if (d > 13) add(2.4, 'Spit', () => this.spit());
    if (d > 15) add(2 + hard, 'Charge', () => this.charge());
    if (g.foes && g.foes.count < 3 + hard * 2) add(1.3 + hard * 0.4, 'Brood', () => this.brood());
    if (!can.length) { this.do('Walk', { sec: 1, turn: 1 }); return; }
    let all = 0; for (const c of can) all += c[0];
    let r = Math.random() * all, k = 0; while (k < can.length - 1 && (r -= can[k][0]) > 0) k++;
    this.last = can[k][1]; can[k][2]();
    // Later on one blow follows straight on the other, and only then does he take a breath.
    this.chain = (this.chain || 0) + 1; const more = this.chain <= hard; if (!more) this.chain = 0;
    this.rest = more ? 0 : [1.15, 0.9, 0.7][hard] * g.story.hard.rest;
  }

  swipe() { this.do('Swipe', { pace: 1.12 + this.stage * 0.13, turn: 0.95, hits: [[0.6, () => this.g.sound.play('dash', { p: this.at('FistR'), v: 1, rate: 0.42, ref: 60 })], [0.95, () => { const p = this.at('FistR'); this.dust(p, 2.2); this.g.camera.boom(p, 0.4); }]] }); }
  slam() {
    this.do('Slam', { pace: 1.1 + this.stage * 0.13, turn: 1.05, hits: [[1.15, () => {
      const l = this.at('FistL', 0, 1, 0), r = this.at('FistR', 0, 1, 0), p = [(l[0] + r[0]) / 2, 0, (l[2] + r[2]) / 2]; p[1] = heightAt(this.g.world.H, p[0], p[2]);
      this.pound(p, 4.4, 1); this.ring(p, 34 + this.stage * 8, 15 + this.stage * 2, 18);
      for (let k = 1; k <= this.stage; k++) this.g.story?.later(0.62 * k, () => this.on && this.hp > 0 && this.ring(p, 34, 15, 18));
    }]] });
  }
  stomp() { this.do('Stomp', { pace: 1.15 + this.stage * 0.12, turn: 0.6, hits: [[0.95, () => { const p = this.at('ShinR', 0, 1.2, 0); p[1] = heightAt(this.g.world.H, p[0], p[2]); this.pound(p, 3.2, 0.7); this.ring(p, 22, 17, 14); }]] }); }
  spit() {
    const n = 1 + this.stage, H = this.g.world.H;
    const one = (k) => () => {
      const pl = this.prey(), from = this.at('Belly', 0, 1.9, 4.6);
      for (let i = 0; i < n; i++) {
        const T = 1.12, lead = i ? 0.4 : 0.92, a = Math.random() * TAU, q = k === 1 ? 0 : 2.4, tx = pl.x + pl.vx * lead * T + Math.cos(a) * (q + i * 4), tz = pl.z + pl.vz * lead * T + Math.sin(a) * (q + i * 4), ty = heightAt(H, tx, tz) + 0.4, G = 11;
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
  // Head down and straight through whatever stands there.
  charge() { this.g.sound.play('boss_roar', { p: this.at('Lid'), v: 0.7, rate: 1.3, ref: 90 }); this.do('Walk', { sec: 2.9, turn: 0.55, rush: 1 }); }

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

  hit(e) {
    if (!this.on || this.hp <= 0 || this.act === 'Climb') return;
    const g = this.g, open = this.act === 'Kneel' || this.act === 'KneelLoop', part = e.part, big = e.d > 34;
    let d = e.d * 0.62;
    if (e.k === K.ice || e.k === K.glacier) { this.cold = Math.min(1, this.cold + e.d * 0.012); d *= 1.05; }
    const crack = (e.k === K.fire || e.k === K.shock || e.k === K.comet) && this.cold > 0.45;
    if (crack) { d *= 2.1; this.cold *= 0.35; g.react.steam({ p: e.p, r: 3 }); g.sound.play('ice_break', { p: e.p, v: 1, rate: 0.6, ref: 60 }); g.icicles.drop(this.ice, { p: e.p, out: 5, wait: 0.35 }); }
    else if (e.d > 8) g.icicles.drop(this.ice, { p: e.p, r: 2.2 + e.d * 0.04, share: 0.85, out: 2.6 });
    if (e.k === K.fire || e.k === K.ember) d *= crack ? 1 : 0.7;
    if (e.k === K.moon) d = clamp(d, 200, 320);
    // The plates take the blow until they are gone.
    let bare = 1;
    const near = this.plates.filter((q) => q.on).map((q) => ({ q, l: q.n.getWorldPosition(this.v).distanceTo(TMP.set(...e.p)) })).sort((a, b) => a.l - b.l);
    const take = big ? 3 : 1;
    for (let i = 0; i < Math.min(take, near.length); i++) { const { q, l } = near[i]; if (l > (big ? 5 : 3.4)) break; q.hp -= e.d * (crack ? 3 : 1) / (i + 1); if (i === 0) bare = 0.72; if (q.hp <= 0) this.shed(q, e.p); }
    if (!near.length || near[0].l > 3.4) bare = 1.25;
    let feed = false;
    if (open && (part === MOUTH || (part < 2 && this.facing(e.p) > 0.35))) { d *= 2.4; feed = true; } else d *= bare;
    d *= this.g.story.hard.tough;
    // No single blow ends more than one part of the fight.
    const floor = [LIFE * 0.66, LIFE * 0.33, 0][this.stage]; this.hp = Math.max(this.hp - d, this.stage < 2 ? floor : 0);
    this.flash = Math.min(1, this.flash + 0.25 + d * 0.012);
    g.sound.play('boss_hit', { p: e.p, v: clamp(0.35 + d * 0.012, 0.35, 1.1), rate: 1.15 - clamp01(d / 120) * 0.3, ref: 60, wet: 0.3 });
    g.parts.sparks(e.p[0], e.p[1], e.p[2], 8 + Math.min(40, d * 0.5), [9, 4.5, 1.5], { speed: 6 + Math.min(9, d * 0.1) });
    g.ui?.hit?.(e.p, d, feed || crack);
    if (feed) { g.react.steam({ p: this.at('Belly', 0, 1.8, 4), r: 5 }); g.sound.play('steam', { p: e.p, v: 1, rate: 0.7, ref: 80 }); g.camera.boom(e.p, 0.5); this.fed++; }
    if (this.hp <= floor) { if (this.stage >= 2) this.die(); else if (!open || this.hp <= floor) this.nextStage(); return; }
    // A heavy one in the legs brings him to a stop.
    if ((LEGS.has(part) && e.d > 26 || e.d > 85) && !open && this.act !== 'Stagger' && (this.stagT || 0) < this.time) { this.stagT = this.time + 14; this.do('Stagger', {}); g.sound.play('boss_roar', { p: e.p, v: 0.6, rate: 1.5, ref: 80 }); this.rest = 0.8; }
  }
  facing(p) { return (Math.sin(this.yaw) * (p[0] - this.x) + Math.cos(this.yaw) * (p[2] - this.z)) / (Math.hypot(p[0] - this.x, p[2] - this.z) + 0.01); }

  nextStage() {
    if (this.act === 'Rise' || this.act === 'Roar') return;
    const open = this.act === 'Kneel' || this.act === 'KneelLoop';
    if (!open) { // down on one knee with the door hanging open
      this.do('Kneel', { then: 'pant' }); this.g.slow(0.35, 0.7); this.g.sound.play('boss_death', { p: this.at('Lid'), v: 0.45, rate: 1.4, ref: 90 }); this.g.ui?.say('His door is open', 5.5, 'Throw something big into his fire');
      for (const q of this.plates.filter((x) => x.on).slice(0, 3)) this.shed(q, this.at('Belly'));
      this.hp = Math.max(this.hp, [LIFE * 0.66, LIFE * 0.33, 0][this.stage]);
      this.stage++;
    }
  }

  die() {
    const g = this.g;
    this.hp = 0; this.do('Death', { hits: [[0.05, () => g.slow(0.22, 1.5)], [1.2, () => g.react.steam({ p: this.at('Belly', 0, 2, 4), r: 5 })], [2.3, () => { g.icicles.drop(this.ice, { p: this.at('Belly'), out: 4 }); for (const q of this.plates) if (q.on) this.shed(q, this.at('Belly')); g.camera.boom([this.x, this.y, this.z], 0.8); g.sound.play('boss_slam', { p: [this.x, this.y, this.z], v: 1, ref: 90, wet: 0.6 }); this.dust([this.x, this.y, this.z], 6); }], [4.4, () => { this.gone = true; g.story?.won(); }]] });
    g.sound.play('boss_death', { v: 1, clear: true }); g.sound.dip(0.15); this.rings = []; this.marks = [];
    g.physics.send({ t: 'clearFoes' });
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
    this.cold = Math.max(0, this.cold - t * 0.055);
    this.rate = damp(this.rate, (1 - this.cold * 0.36) * (1 + this.stage * 0.06), 5, dt);
    t *= this.rate; this.time += t;
    if (this.still) t = 0; else if (back) this.replay(dt); else this.live(t);
    this.mix(back ? 0 : t);

    // Body on the ground: the lower of the two feet decides.
    const H = g.world.H, y = Math.min(heightAt(H, this.x + Math.cos(this.yaw) * 1.7, this.z - Math.sin(this.yaw) * 1.7), heightAt(H, this.x - Math.cos(this.yaw) * 1.7, this.z + Math.sin(this.yaw) * 1.7));
    if (!this.gone) this.y = damp(this.y, y, 5, dt || 0.016); // what drifts up around him later does not lift him
    this.root.position.set(this.x, this.y, this.z); this.root.rotation.set(0, this.yaw, 0);
    this.show = damp(this.show, this.hp, 3, dt); this.flash = damp(this.flash, 0, 8, dt);
    const L = this.a.u.uLook.value; if (this.gone) L.x = Math.min(1, L.x + dt * 0.34); else L.x = damp(L.x, this.cold > 0.12 ? 0.25 + this.cold * 0.7 : 0, 4, dt); L.z = this.flash * 0.55;
    const open = this.act === 'Kneel' || this.act === 'KneelLoop' || this.act === 'Roar' || this.act === 'Spit';
    this.heat = damp(this.heat || 0, this.hp <= 0 ? -1 : open ? 0.9 : 0.15 + this.stage * 0.2, this.hp <= 0 ? 0.8 : 4, dt); L.y = this.heat;
    this.a.settle();
    // Icicles hang from him while he is cold. As he warms up again they come off one by one.
    if (this.hp > 0) { const I = g.icicles; if (this.cold < 0.16 && this.ice.any && t > 0) I.drop(this.ice, { share: t * 1.6 }); I.show(this.ice, this.cold < 0.16 ? 0.3 : L.x, t, this.off); } else { g.icicles.show(this.ice, 0.3, 0, this.off); if (this.gone) { g.icicles.show(this.beard, L.x, dt); this.settle(held || back ? 0 : dt); } }

    // Light out of the door, sparks and smoke out of the pipe.
    const m = this.at('Belly', 0, 1.8, 5.2), k = clamp01(1 + this.heat) * (open ? 1.7 : 1) * (1 - this.cold * 0.94);
    if (this.hp > 0 || k > 0.05) lamps.push([m[0], m[1], m[2], 17, 9 * k, 3.4 * k, 0.8 * k]);
    this.ash -= t;
    if (this.ash <= 0 && k > 0.1) {
      this.ash = 0.06; const c = this.at('Chimney', 0, 2.2, 0), q = g.parts;
      q.puff(P.dark, c[0], c[1], c[2], (Math.random() - 0.5) * 1.4, 3.2 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4, 3.4, 0.7, 3.4, { a: 0.5 * k, c: [0.13, 0.12, 0.14], drag: 0.7, pull: -0.9, swirl: 1.4 });
      if (Math.random() < 0.7) q.dot(S.spark, c[0], c[1], c[2], (Math.random() - 0.5) * 3, 5 + Math.random() * 3, (Math.random() - 0.5) * 3, 1.6, 0.07, 0.02, [10, 3.6, 0.8], { drag: 0.8, pull: -0.4, swirl: 2 });
      if (this.act === 'Climb') { const a = Math.random() * TAU, r = 3 + Math.random() * 3; q.puff(P.steam, this.x + Math.cos(a) * r, this.y + 0.2, this.z + Math.sin(a) * r, Math.cos(a), 3, Math.sin(a), 2, 1, 3.4, { a: 0.7, drag: 1 }); }
    }
    if (this.still) return;
    this.waves(held ? 0 : dt);
    // Tell the simulation where the iron is.
    this.sendT += dt;
    if (this.sendT >= 1 / 62) { this.sendT %= 1 / 62; const a = this.spheres || (this.spheres = new Array(BODY.length * 4)); BODY.forEach(([n, x, yy, z, r], i) => { const p = this.at(n, x, yy, z); a[i * 4] = p[0]; a[i * 4 + 1] = p[1]; a[i * 4 + 2] = p[2]; a[i * 4 + 3] = r; }); g.physics.send({ t: 'boss', a: a.slice() }); }
  }

  live(t) {
    const g = this.g, o = this.o; this.t += t * this.pace;
    while (this.hits.length && this.t >= this.hits[0][0]) this.hits.shift()[1]();
    // Turning and walking.
    const prey = this.prey(), want = Math.atan2(prey.x - this.x, prey.z - this.z), off = angleDelta(this.yaw, want), turn = (o.turn || 0) * (this.act === 'Walk' || this.t < 0.9 ? 1 : 0);
    this.yaw += clamp(off, -1, 1) * clamp01(turn * 2 * t * (o.rush ? 0.8 : 1));
    let v = 0;
    if (this.act === 'Walk') { const d = Math.hypot(prey.x - this.x, prey.z - this.z); v = (o.rush ? 12.5 : 4.6 * (1.15 + this.stage * 0.18)) * (o.rush ? 1 : clamp01((d - 7) / 3) * clamp01(1.4 - Math.abs(off))); this.step(v, t); }
    this.v0 = damp(this.v0 || 0, v, 3.2, t);
    this.x += Math.sin(this.yaw) * this.v0 * t; this.z += Math.cos(this.yaw) * this.v0 * t;
    const r = Math.hypot(this.x, this.z), M = PLAY_RADIUS - 8; if (r > M) { this.x *= M / r; this.z *= M / r; }
    this.speed = this.v0;
    const len = o.sec || this.play[this.act].len;
    if (this.t >= len) {
      if (this.act === 'Death') { this.t = len; return; }
      if (this.act === 'Climb' || o.then === 'roar') { this.do('Roar', { turn: 0.5, hits: [[0.45, () => this.roar()]] }); return; }
      if (this.act === 'Kneel') { this.do('KneelLoop', { sec: 4.4 }); return; }
      if (this.act === 'KneelLoop') { this.do('Rise', { then: 'roar' }); return; }
      this.think();
    }
  }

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
    const L = this.play.Walk.len, was = this.walk || 0; this.walk = was + (t * Math.max(v, 0.9)) / 5 * L; this.play.Walk.a.time = this.walk % L;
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
      if (n === this.act && n !== 'Walk') p.a.time = LOOP[n] ? this.t % p.len : Math.min(this.t, p.len - 1e-3); else if (n === 'Idle' || n === 'KneelLoop') p.a.time = (p.a.time + t) % p.len;
    }
    this.a.mixer.update(0);
    if (!this.g.reversed && t > 0) { this.log.push({ c: this.g.clock, x: this.x, z: this.z, yaw: this.yaw, act: this.act, t: this.t, walk: this.walk || 0 }); if (this.log.length > 2400) this.log.splice(0, 400); }
  }
  // While the world runs backwards, so does he. What hurt him still hurts.
  replay(dt) { const c = this.g.clock; while (this.log.length > 1 && this.log[this.log.length - 1].c > c) this.log.pop(); const q = this.log[this.log.length - 1]; if (q && this.hp > 0) { this.x = q.x; this.z = q.z; this.yaw = q.yaw; if (q.act !== 'Climb' && this.play[q.act]) { this.act = q.act; this.t = q.t; this.walk = q.walk; this.play.Walk.a.time = this.walk % this.play.Walk.len; } } this.o = { sec: 0.2 }; this.hits = []; for (const n in this.play) this.play[n].w = damp(this.play[n].w, n === this.act ? 1 : 0, 9, dt); }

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
    for (const m of this.marks) m.t += dt;
    this.marks = this.marks.filter((m) => { if (m.t < m.T) return true; this.missed(m.x, m.z, m.r); return false; });
  }
}
const TMP = new THREE.Vector3();
const names = (r) => { const l = []; r.traverse((n) => l.push(n)); return l; };
