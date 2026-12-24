// The one spell and everything it can grow into: what each branch is called, what it does, and how a
// press of the mouse becomes a snowball.
import { clamp01, lerp, smooth, TAU } from '../core/util.js';
import { floorAt } from '../world/height.js';
import { Carry } from './carry.js';
import { Clock } from './clock.js';
import { Forge } from './forge.js';
import { K } from './kinds.js';
import { Lock } from './lock.js';

export { K };

// arm: which arm of the snowflake, tier: how far out. need: what has to be learned first. form: how it is packed (forge.js).
export const NODES = {
  hands: { name: 'Bigger Snowballs', arm: 'snow', tier: 1, text: 'Pack snowballs faster, and half as big again.' },
  flurry: { name: 'Snowball Storm', arm: 'snow', tier: 2, need: ['hands'], cd: 6, text: 'Twenty snowballs circle over your head, then all fly to the same place.' },
  avalanche: { name: 'Snowball Avalanche', arm: 'snow', tier: 3, need: ['flurry'], cd: 12, text: 'Smash one snowball into the ground. Twenty-seven giant ones roll past you and over whatever is in front.' },
  hail: { name: 'Ice Snowball', arm: 'ice', tier: 1, kind: K.ice, form: 'ice', cd: 2.2, text: 'Freezes a whole group, and the next hit shatters them.' },
  glacier: { name: 'Ice Spike Snowball', arm: 'ice', tier: 2, need: ['hail'], kind: K.glacier, form: 'glacier', cd: 7, text: 'Spikes of ice shoot up where it lands and lift everything apart.' },
  zero: { name: 'Deep Freeze Snowball', arm: 'ice', tier: 3, need: ['glacier'], kind: K.zero, form: 'zero', cd: 14, text: 'Freezes everything solid, and one tap brings it all down.' },
  cinder: { name: 'Fire Snowball', arm: 'fire', tier: 1, kind: K.fire, form: 'fire', cd: 2.6, text: 'Burns on where it lands, and the fire jumps from enemy to enemy.' },
  keg: { name: 'Splitting Fire Snowball', arm: 'fire', tier: 2, need: ['cinder'], text: 'Every fire snowball throws out six more when it bursts.' },
  comet: { name: 'Comet Snowball', arm: 'fire', tier: 3, need: ['keg'], form: 'comet', cd: 14, text: 'Comes back out of the sky burning, the size of a barn.' },
  shock: { name: 'Fire and Ice Snowball', arm: 'mix', tier: 1, need: ['hail', 'cinder'], kind: K.shock, form: 'shock', cd: 5, text: 'Freezes everyone around, holds its breath, and bursts them all.' },
  frostfire: { name: 'Frostfire Snowball', arm: 'mix', tier: 2, need: ['shock', 'glacier', 'keg'], kind: K.frostfire, form: 'frostfire', cd: 8, text: 'Blue fire runs from one to the next and turns them to glass.' },
  hole: { name: 'Black Hole Snowball', arm: 'gravity', tier: 1, late: true, kind: K.hole, form: 'hole', cd: 13, text: 'So heavy that everything falls into it, and then out again.' },
  heavy: { name: 'Heavy Snowballs', arm: 'gravity', tier: 2, need: ['hole'], late: true, text: 'Big snowballs weigh twice as much. The ground jumps where they land, and so does everyone on it.' },
  moon: { name: 'Moon Snowball', arm: 'gravity', tier: 3, need: ['heavy'], late: true, form: 'moon', cd: 22, text: 'Throw it into the sky, and the moon comes back down.' },
  breath: { name: 'Time Stop Snowball', arm: 'time', tier: 1, late: true, form: 'time', cd: 15, text: 'While it hangs over you, time stands still for all but you. What you throw waits in the air, then lands together.' },
  rewind: { name: 'Rewind Snowball', arm: 'time', tier: 2, need: ['breath'], late: true, form: 'rewind', cd: 13, text: 'It spins backwards and takes the last eight seconds with it. Walls stand up again, and you can knock them down twice.' },
  echo: { name: 'Echo Snowballs', arm: 'time', tier: 3, need: ['rewind'], late: true, text: 'A golden you from one second ago stands beside you and throws every snowball again.' },
  worldfold: { name: 'Worldfold Snowball', arm: 'fold', tier: 4, need: ['hole', 'heavy', 'moon', 'breath', 'rewind', 'echo'], late: true, legend: true, kind: K.fold, form: 'fold', cd: 90, text: 'Fold the valley like a sheet of paper, with him in it. Five winters later you open it again.' },
};
for (const k in NODES) { NODES[k].id = k; NODES[k].need = NODES[k].need || []; NODES[k].spell = !!NODES[k].cd; }
export const LATE_AT = 6; // points spent before gravity and time open

const SKY = { comet: { r: 1.2, T: 0.8, mark: 9, next: 10 }, moon: { r: 1.35, T: 0.95, mark: 12, next: 17 } }; // hurled up into the sky, to come down again; next: how much farther its echo falls

export class Spells {
  constructor(game) {
    this.g = game;
    this.know = new Set(); this.slots = []; this.pick = 0; this.cd = {}; this.half = 1;
    this.forge = new Forge(game); this.clock = new Clock(game); this.carry = new Carry(game, this);
    this.reset();
  }

  reset() {
    this.tap = 0; this.held = 0; this.charge = 0; this.kind = 0; this.plainT = -9; this.from = null; this.wait = []; this.combo = 0; this.lastThrow = -9; this.aimAt = null; this.mark = null; this.g.echo?.clear();
    this.release = 0; this.flying = null; this.carry.on = null; this.spun = -9; this.auto = null; this.rise = []; this.storm = null; this.forge.clear(); this.clock.clear();
    for (const k in this.cd) this.cd[k] = 0;
  }

  // ---------------------------------------------------------------------------------------- learning

  spent() { return this.know.size - (this.know.has('worldfold') ? 1 : 0); } // what is won costs nothing
  can(id) { const n = NODES[id]; return !n.legend && !this.know.has(id) && n.need.every((k) => this.know.has(k)) && (!n.late || this.spent() >= LATE_AT); }
  learn(id) {
    if (this.know.has(id)) return;
    this.know.add(id);
    if (NODES[id].spell) { this.slots.push(id); this.pick = this.slots.length - 1; this.cd[id] = 0; }
  }
  // Gravity and Time, all six: only then the air cracks over the lake.
  ripe() { return NODES.worldfold.need.every((k) => this.know.has(k)); }
  forget() { this.know.clear(); this.slots.length = 0; this.pick = 0; }
  get spell() { return this.slots[this.pick]; }
  choose(i) { if (i >= 0 && i < this.slots.length && i !== this.pick) { this.pick = i; this.g.sound.play('ui_move', { v: 0.35, clear: true }); this.g.ui?.pickChanged(); } }
  // The wheel. With a big snowball it winds up the throw (d −1: harder), with empty hands it chooses a spell.
  turn(d) {
    const now = this.g.time;
    if (!this.carry.on && this.holding && this.charge > 0 && d < 0) { this.let(true); if (!this.carry.on) { this.spun = now; return; } }
    if (this.carry.on) { this.carry.wheel(-d); this.spun = now; return; }
    if (now - this.spun < 0.3 || this.flying) { this.spun = now; return; } // still running on from the throw
    if (this.slots.length > 1) this.choose((this.pick + d + this.slots.length) % this.slots.length);
  }

  maxR() { return this.know.has('hands') ? 3.2 : 2.1; }

  // ------------------------------------------------------------------------------------------- aiming

  // big: something big is thrown, and that is meant for the stove whenever he stands there.
  aim(big = false) {
    const a = this.look(), h = a.him; if (!big || !h || a.on === h) return a;
    return (a.big = a.big || { ...a, on: h, p: h.c.map((v, i) => v + h.off[i]), t: h.t + a.skip });
  }
  look() {
    const g = this.g, c = g.engine.cam.position, d = g.camera.dir, skip = Math.max(0, g.camera.dist - 0.4), was = this.last;
    if (was && was.at === g.time && was.dir === d && was.x === c.x && was.y === c.y && was.z === c.z) return was;
    const o = [c.x + d[0] * skip, c.y + d[1] * skip, c.z + d[2] * skip], h = g.sight.cast(o[0], o[1], o[2], d[0], d[1], d[2], 260, 0.05).t, { on, him } = g.lock.find(o, d, h), t = (on ? on.t : h) + skip;
    return (this.last = { p: on ? on.c.map((v, i) => v + on.off[i]) : [c.x + d[0] * t, c.y + d[1] * t, c.z + d[2] * t], t, far: !on && h >= 259, on, him, skip, big: null, dir: d, at: g.time, x: c.x, y: c.y, z: c.z });
  }

  // Where on the ground something out of the sky is meant to come down: under the stove or a small one, else where the eye rests.
  below() { const g = this.g, a = this.aim(true), q = a.on; if (!q) return a.p; const h = g.lock.stove || g.boss, b = q.foe ? q.c : [h.x, 0, h.z]; return [b[0], floorAt(g.world.H, b[0], b[2]), b[2]]; }

  // The throw that gets from a to b at speed v under gravity g; the flat one of the two.
  arc(a, b, v, g, loft = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dz) + 1e-4, v2 = v * v, q = v2 * v2 - g * (g * d * d + 2 * dy * v2);
    let t;
    if (q >= 0) t = Math.atan2(v2 - Math.sqrt(q), g * d); else t = Math.atan2(v2, g * d);
    t = Math.min(t + loft, 1.2);
    return [(dx / d) * Math.cos(t) * v, Math.sin(t) * v, (dz / d) * Math.cos(t) * v];
  }

  // -------------------------------------------------------------------------------------- mouse and keys

  left() { // pressed: the first one leaves at once
    if (this.g.pl.down || this.carry.toss() || this.auto?.keep) return;
    if (this.carry.on || this.flying) return;
    if (this.g.powers?.click()) { this.lastThrow = this.g.time; return; } // caught it, or thrown it back
    this.held = 1e-4; this.holding = 'left';
    this.quick(0);
  }
  leftUp() { if (this.holding === 'left') this.let(); }
  great() { if (this.know.has('worldfold')) this.right('worldfold'); } // a key of its own: whatever is chosen stays chosen
  right(id = this.spell) {
    const g = this.g;
    if (g.pl.down || this.carry.toss() || this.auto?.keep) return;
    if (g.worldfold?.on && NODES[id]?.arm === 'time') { g.sound.play('ui_back', { v: 0.3, clear: true }); g.ui?.notReady(id); return; } // all of time is inside the fold already
    if (this.carry.on || this.flying) return;
    if (!id) { g.ui?.nudge('Your snowflake is empty. Press Tab to grow it.'); return; }
    if (this.cd[id] > 0 && !(id === 'breath' && g.stopped)) { g.sound.play('ui_back', { v: 0.3, clear: true }); g.ui?.notReady(id); return; }
    if (id === 'worldfold' && !g.engine.ripe && !g.engine.asks && g.ui) { g.ui.fold(); return; } // the first time, and only where it could not be got ready beside the picture
    const n = NODES[id];
    if (n.kind !== undefined || SKY[id]) { this.held = 1e-4; this.holding = 'right'; this.casting = id; } else this.cast(id);
  }
  rightUp() { if (this.holding === 'right') this.let(); }

  // Letting go. What has been gathered stays over the head, until the wheel throws it. A press that was hardly longer than a click is a click.
  let(now = false) {
    const who = this.holding, id = this.casting, r = this.charge, big = r > 0 && (now || this.held > 0.42);
    this.holding = null; this.held = 0; this.casting = null; this.charge = 0;
    // Once the snow has begun to fly back it cannot be stopped half way: the sheet folds itself to the end, held or not.
    if (who === 'right' && id === 'worldfold') { this.charge = r; const F = this.forge, done = () => this.carry.take(K.fold, id, F.max); if (!F.on) this.foldUp(); if (F.full) done(); else this.auto = { f: done, t: 0, T: 4, keep: true }; return; }
    if (who === 'right' && SKY[id]) { this.charge = r; this.hurl(id, this.below()); this.mark = null; } else if (big) this.carry.take(who === 'right' ? NODES[id].kind : K.snow, who === 'right' ? id : null, r); else { if (this.forge.on) this.forge.clear(); if (who === 'right') this.quick(NODES[id].kind, id); }
  }
  foldUp() { this.kind = K.fold; this.forge.begin('fold', 1.45, 2.05); }
  // Whatever is in the hands falls apart.
  drop() { this.holding = null; this.held = 0; this.mark = null; this.casting = null; this.auto = null; this.carry.on = null; if (this.forge.busy && !this.flying) this.forge.crumble(); this.charge = 0; }

  spend(id) { if (id) this.cd[id] = NODES[id].cd * this.half; }

  // ------------------------------------------------------------------------------------------- throwing

  quick(kind, id) {
    const g = this.g, now = g.time;
    if (now - this.lastThrow < 0.16) return;
    this.lastThrow = now; if (!kind) this.plainT = now; this.combo = (this.combo + 1) % 3;
    const r = kind === 0 ? 0.2 : kind === K.hole ? 0.28 : 0.3;
    g.mage?.act('Throw' + 'ABC'[this.combo]);
    g.sound.play('throw', { v: 0.55, rate: kind ? 0.85 : 1, spread: 0.09 });
    if (kind === K.fire || kind === K.shock || kind === K.frostfire) g.sound.play('fire_whoosh', { v: 0.5 });
    if (id) this.spend(id);
    this.later(0.03, () => { const from = this.hand(), a = this.aim(kind > 1), w = this.g.powers; this.loose(kind, r, from, a, w ? w.edge(from) : 1); w?.follow(a); });
    g.camera.kick = Math.min(1, g.camera.kick + 0.25);
  }

  // Where small ones leave from: the crystal of the staff.
  hand() { const g = this.g; return g.mage?.tip ? g.mage.tipAt() : [g.pl.x - Math.sin(g.camera.yaw) * 0.6 + Math.cos(g.camera.yaw) * 0.5, g.pl.y + 1.45, g.pl.z - Math.cos(g.camera.yaw) * 0.6 - Math.sin(g.camera.yaw) * 0.5]; }
  over(r) { const g = this.g; return [g.pl.x, g.pl.y + 2.45 + r * 0.98 + (g.pl.ride ? 0 : 0), g.pl.z]; }

  // a: what the eye rests on: { p, on } · e: what its echo has to know; null when this is the echo
  loose(kind, r, from, a, dmg = 1, e = {}, pay = e?.ring ? 'flurry' : undefined) {
    const g = this.g, v = kind === K.ice ? 66 : kind === K.hole ? 50 : kind ? 52 : 56, grav = kind === K.ice ? 3 : kind === K.hole ? 1.5 : 8;
    const w = this.arc(from, a.on ? g.lock.meet(a.on, from, v) : a.p, v, grav), k = this.know;
    const c = { t: 'shot', kind, r, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg, g: grav, pierce: kind === K.ice ? 5 : 0, split: kind === K.fire && k.has('keg') ? 6 : 0, pay, ...Lock.mark(a.on) };
    this.fire(c, e && { ...e, kind, r, at: from, go: (at) => this.loose(kind, r, at, { p: a.p, on: a.on && g.lock.now(a.on) }, dmg, null, pay) });
    g.react.puffAt(from, kind, w);
  }

  // again: how it is thrown once more, a second later; null when this is that
  fire(c, again) { const g = this.g; if (c) { g.physics.send(c); g.shadow?.thrown(c); } if (again === null) return; g.stats.thrown++; g.worldfold?.saw(c || again); if (again && this.know.has('echo')) g.echo.add(again); }

  // Puts the snowball down in front and climbs on.
  mount() {
    const g = this.g, own = this.carry.on;
    if (own && own.kind !== K.snow) { g.ui?.nudge('Only a plain snowball carries you.'); return true; }
    if ((this.charge > 0.55 && this.holding === 'left') || (own && !own.go)) {
      const r = own ? own.r : this.charge, y = g.camera.yaw, c = this.forge.core;
      this.holding = null; this.held = 0; this.charge = 0; this.carry.on = null;
      const x = g.pl.x - Math.sin(y) * 0.2, z = g.pl.z - Math.cos(y) * 0.2;
      g.balls.heir = { p: [x, floorAt(g.world.H, x, z) + r, z], r, q: c.q, seed: c.seed, kind: 0 }; this.forge.clear();
      g.physics.send({ t: 'ball', kind: 0, r, x, y: floorAt(g.world.H, x, z) + r + 0.05, z, vx: -Math.sin(y) * 7, vy: 0, vz: -Math.cos(y) * 7, dmg: 1, heavy: this.know.has('heavy'), max: this.know.has('hands') ? 6.5 : 5, ride: true });
      return true;
    }
    return false;
  }

  // Straight up, until it is a star. It comes back down where it was aimed.
  hurl(id, p) {
    const g = this.g, pl = g.pl, on = this.aim(true).on, S = SKY[id], r = Math.max(this.charge, S.r * 0.62), dx = p[0] - pl.x, dz = p[2] - pl.z, l = Math.hypot(dx, dz) + 0.01;
    this.charge = 0; this.release = 0.5; this.spend(id); this.forge.let(r);
    g.mage?.act('Summon', { from: 0.2 }); g.sound.play('throw', { v: 0.8, rate: 0.6 }); g.sound.play('hurl', { v: 0.8 });
    this.flying = { r, kind: K[id], t: 0, T: 0.16, up: 1 };
    this.later(0.16, () => {
      const f = this.flying, c = this.forge.core; this.flying = null; if (!f) return;
      const at = [f.x, f.y, f.z], d = [dx / l, dz / l], q = [p[0] + d[0] * S.next, p[1], p[2] + d[1] * S.next], b = g.lock.stove, to = b && Math.hypot(p[0] - b.x, p[2] - b.z) < 18 ? -1 : Lock.mark(on).to; this.star(id, r, at, c, p, d, to); this.forge.clear(); g.camera.add(0.34);
      this.fire(null, { form: id, kind: K[id], r, at, go: (a, F) => { this.star(id, r, a, F.core, q, d, to); F.clear(); } });
    });
  }
  star(id, r, at, c, p, d, to) {
    const g = this.g, o = { q: c.q, seed: c.seed, r, kind: K[id], hot: 1, raw: 0, x: at[0], y: at[1], z: at[2] }; this.rise.push({ id, t: 0, p, d, from: at, o }); g.balls.extra.push(o);
    g.react.puffAt(at, K.fire, [0, 30, 0], r); g.fx.wave(at, 6, 0.8, 0.4); this.later(0.72, () => g.physics.send({ t: 'sky', kind: K[id], x: p[0], z: p[2], dx: d[0], dz: d[1], dmg: 1, to }));
  }

  // Packs a ball without being held, then hands it to f.
  selfmade(form, r, T, f) { this.forge.begin(form, r, T); this.auto = { f, t: 0, T: T + 0.4 }; }

  cast(id) {
    const g = this.g, y = g.camera.yaw;
    if (this.auto || this.forge.busy) return;
    switch (id) {
      case 'flurry': {
        g.mage?.act('Charge', 1.15); g.sound.play('pack', { v: 0.7, rate: 0.9 });
        this.storm = { t: 0, l: Array.from({ length: 20 }, (_, i) => ({ i, up: i % 2, a: (i / 20) * TAU, gone: false, o: { q: [0, 0, 0, 1], r: 0.01, kind: 0, seed: Math.random(), x: g.pl.x, y: g.pl.y - 1, z: g.pl.z } })) };
        for (const b of this.storm.l) g.balls.extra.push(b.o);
        break;
      }
      case 'avalanche': {
        g.mage?.act('Charge', 0.62);
        const dx = -Math.sin(y), dz = -Math.cos(y);
        this.selfmade('snow', 1.15, 0.24, () => { g.mage?.act('Slam'); this.forge.let(1.15); this.flying = { r: 1.15, kind: 0, t: 0, T: 0.12, down: 1 }; this.later(0.12, () => { const f = this.flying, at = [f.x, f.y, f.z], roll = (a, F, q) => { g.react.smash(a, 1.15, F.core, [dx, dz]); F.clear(); g.physics.send({ t: 'avalanche', x: q.x, z: q.z, dx, dz, dmg: 1.2 }); }; this.flying = null; roll(at, this.forge, g.pl); this.fire(null, { form: 'snow', kind: 0, r: 1.15, at, go: (a, F) => roll(a, F, g.echo.pl) }); }); });
        break;
      }
      case 'breath':
        if (g.stopped) { g.physics.send({ t: 'go' }); return; }
        g.mage?.act('Halt');
        this.selfmade('time', 0.62, 0.42, () => { this.clock.toss('stop', this.forge); this.later(0.12, () => g.physics.send({ t: 'stop', sec: 6 })); });
        break;
      case 'rewind':
        g.mage?.act('Unwind');
        this.selfmade('rewind', 0.8, 0.5, () => { this.clock.toss('rewind', this.forge); this.later(0.1, () => g.physics.send({ t: 'rewind', sec: 8 })); });
        break;
      default: return;
    }
    this.spend(id);
  }

  later(t, f) { this.wait.push({ t, f }); }

  // ----------------------------------------------------------------------------------------- every frame

  update(dt) {
    const g = this.g;
    for (const k in this.cd) this.cd[k] = Math.max(0, this.cd[k] - dt); if (!g.engine.ripe && g.engine.asks) this.cd.worldfold = Math.max(this.cd.worldfold || 0, g.engine.left); // not before it can be shown without a hitch
    for (let i = this.wait.length - 1; i >= 0; i--) { const w = this.wait[i]; w.t -= dt; if (w.t <= 0) { this.wait.splice(i, 1); w.f(); } }
    this.release = Math.max(0, this.release - dt);
    this.forge.follow(dt);
    if (this.auto) { const o = this.auto; o.t += dt; const r = this.forge.update(dt); if (o.keep) this.charge = r; if (this.forge.full || o.t > o.T) { this.auto = null; if (o.keep) this.charge = 0; o.f(); } } else if (this.holding) {
      this.held += dt;
      const ride = g.pl.ride > 0, right = this.holding === 'right', id = this.casting, sky = right && SKY[id], F = this.forge;
      if (sky) { this.mark = this.below(); this.markR = sky.mark; }
      if ((sky || (this.held > 0.24 && !ride)) && !this.flying && (F.on || !F.busy)) {
        if (!F.on) { this.kind = right ? NODES[id].kind ?? K[id] : 0; const quick = this.know.has('hands'); if (sky) F.begin(id, sky.r, sky.T); else if (id === 'worldfold' && right) this.foldUp(); else F.begin(right ? NODES[id].form : 'snow', this.maxR() * (right ? 0.72 : 1), right ? (quick ? 0.8 : 1.1) : quick ? 0.86 : 1.25); }
        this.charge = F.update(dt);
      } else if (ride && !right && this.held > 0.2 && g.time - this.lastThrow > 0.2) this.quick(0);
    }
    this.carry.update(dt); this.show(dt); this.clock.update(dt); this.sees = g.playing && !g.pl.down ? this.aim().on : null;
  }

  // The last moment in the hands, what is on its way up, and the ring of a storm.
  show(dt) {
    const g = this.g, X = g.balls.extra, y = g.camera.yaw, out = (o) => { const i = X.indexOf(o); if (i >= 0) X.splice(i, 1); };
    if (this.flying) {
      const f = this.flying, { r } = f; f.t += dt; const k = smooth(0, 1, clamp01(f.t / f.T)), o = this.over(r);
      if (f.up) { f.x = o[0]; f.y = o[1] - Math.sin(k * Math.PI) * 0.34 + k * k * 0.5; f.z = o[2]; } else if (f.down) { const fw = k * 1.9, e = k * k; f.x = o[0] - Math.sin(y) * fw; f.z = o[2] - Math.cos(y) * fw; f.y = lerp(o[1], floorAt(g.world.H, f.x, f.z) + r * 0.55, e); } else { const fw = lerp(-0.35, 0.75 + r * 0.55, k); f.x = o[0] - Math.sin(y) * fw; f.y = o[1] - k * k * 0.25; f.z = o[2] - Math.cos(y) * fw; }
      this.forge.fly(dt, f.x, f.y, f.z);
    }
    for (let i = this.rise.length - 1; i >= 0; i--) if (!g.react.climb(this.rise[i], dt)) { out(this.rise[i].o); this.rise.splice(i, 1); }
    const S = this.storm;
    if (S) {
      S.t += dt; let live = 0;
      for (const b of S.l) {
        if (b.gone) continue; live++;
        const t0 = b.i * 0.013, e = clamp01((S.t - t0) / 0.3), u = 1 - (1 - e) ** 2.4, w = b.up ? -5.6 : 4.8, a = b.a + S.t * w, R = lerp(2.3, b.up ? 1.0 : 1.55, u), tilt = b.up ? -0.34 : 0.26, sx = Math.cos(a) * R, sz = Math.sin(a) * R, h = this.over(0.1), o = b.o;
        o.x = h[0] + sx; o.z = h[2] + sz; o.y = lerp(g.pl.y - 0.2, h[1] + (b.up ? 0.72 : 0.12) + (sx * Math.cos(y) - sz * Math.sin(y)) * tilt, u); o.r = 0.21 * clamp01(e * 1.6); const q = a * 1.7; o.q = [Math.sin(q) * 0.6, Math.cos(q) * 0.2, Math.sin(q) * 0.3, Math.cos(q)]; const l = Math.hypot(...o.q); for (let i = 0; i < 4; i++) o.q[i] /= l;
        if (S.t > 0.44 + b.i * 0.033) {
          b.gone = true; out(o); const a = this.aim(true), q = a.on, s = q ? (q.foe ? 0.1 : 1.1) : 0.02 * Math.min(a.t, 70), f = b.i / 19, m = [(Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 1.6, (Math.random() - 0.5) * s * 2], by = (p) => p.map((v, i) => v + m[i]);
          this.loose(0, 0.21, [o.x, o.y, o.z], { p: by(a.p), on: q && { ...q, off: by(q.off) } }, 1.15, { ring: w });
          g.sound.play('throw', { v: 0.32, rate: 1 + f * 0.35, gap: 0.02 }); g.camera.kick = Math.min(1, g.camera.kick + 0.06);
        }
      }
      if (!live) this.storm = null;
    }
  }
}
