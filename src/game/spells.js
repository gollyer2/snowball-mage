// The one spell and everything it can grow into: what each branch is called, what it does, and how a
// press of the mouse becomes a snowball.
import { clamp, clamp01, lerp, smooth } from '../core/util.js';
import { floorAt } from '../world/height.js';

export const K = { snow: 0, ice: 1, fire: 2, shock: 3, frostfire: 4, hole: 5, moon: 6, comet: 7, ember: 8, glacier: 9 };

// arm: which arm of the snowflake, tier: how far out. need: what has to be learned first.
export const NODES = {
  hands: { name: 'Big Hands', arm: 'snow', tier: 1, text: 'Gather snow twice as fast and pack snowballs half as big again.' },
  flurry: { name: 'Flurry', arm: 'snow', tier: 2, need: ['hands'], cd: 6, text: 'Twenty snowballs at once, all to the same place.' },
  avalanche: { name: 'Avalanche', arm: 'snow', tier: 3, need: ['flurry'], cd: 12, text: 'A wall of rolling snow runs over whatever is in front of you.' },
  hail: { name: 'Hailstone', arm: 'ice', tier: 1, kind: K.ice, cd: 2.2, text: 'Goes straight through walls and leaves them brittle. Hit them again and they shatter.' },
  glacier: { name: 'Glacier', arm: 'ice', tier: 2, need: ['hail'], kind: K.glacier, cd: 7, text: 'Where it lands, spikes of ice grow out of the ground and lift everything apart.' },
  zero: { name: 'Absolute Zero', arm: 'ice', tier: 3, need: ['glacier'], cd: 14, text: 'Everything around you freezes. One tap brings all of it down.' },
  cinder: { name: 'Cinderball', arm: 'fire', tier: 1, kind: K.fire, cd: 2.6, text: 'A snowball packed round a live coal. It explodes and sets wood alight.' },
  keg: { name: 'Powder Keg', arm: 'fire', tier: 2, need: ['cinder'], text: 'Every cinderball throws out six more.' },
  comet: { name: 'Comet', arm: 'fire', tier: 3, need: ['keg'], cd: 14, text: 'Calls a burning snowball the size of a barn out of the sky.' },
  shock: { name: 'Thermal Shock', arm: 'mix', tier: 1, need: ['hail', 'cinder'], kind: K.shock, cd: 5, text: 'Half frost, half ember. It freezes, holds its breath, and bursts.' },
  frostfire: { name: 'Frostfire', arm: 'mix', tier: 2, need: ['shock', 'glacier', 'keg'], kind: K.frostfire, cd: 8, text: 'Blue fire that runs from stone to stone and turns each one to glass.' },
  hole: { name: 'Snowhole', arm: 'gravity', tier: 1, late: true, kind: K.hole, cd: 11, text: 'A snowball so heavy that everything falls into it, and then out again.' },
  heavy: { name: 'Heavy Snow', arm: 'gravity', tier: 2, need: ['hole'], late: true, text: 'Big snowballs weigh twice as much and shake the ground where they land.' },
  moon: { name: 'Moonfall', arm: 'gravity', tier: 3, need: ['heavy'], late: true, cd: 22, text: 'The moon is a snowball too.' },
  breath: { name: 'Held Breath', arm: 'time', tier: 1, late: true, cd: 15, text: 'Time stops for everyone but you. All you throw waits in the air, then lands together.' },
  rewind: { name: 'Yesterday’s Snow', arm: 'time', tier: 2, need: ['breath'], late: true, cd: 13, text: 'The last eight seconds run backwards. Walls stand up again and you can knock them down twice.' },
  echo: { name: 'Echo', arm: 'time', tier: 3, need: ['rewind'], late: true, text: 'Everything you throw is thrown again a second later.' },
  wind: { name: 'Second Wind', arm: 'mage', tier: 1, text: 'Dash twice, and run a little faster.' },
  scarf: { name: 'Long Scarf', arm: 'mage', tier: 2, need: ['wind'], text: 'Hold Space in the air to glide on your scarf.' },
  heart: { name: 'Snow Heart', arm: 'mage', tier: 3, need: ['scarf'], text: 'Your warmth comes back by itself once nothing has hit you for a while.' },
};
for (const k in NODES) { NODES[k].id = k; NODES[k].need = NODES[k].need || []; NODES[k].spell = !!NODES[k].cd; }
export const LATE_AT = 6; // points spent before gravity and time open

const SKY = new Set(['comet', 'moon']);

export class Spells {
  constructor(game) {
    this.g = game;
    this.know = new Set(); this.slots = []; this.pick = 0; this.cd = {}; this.half = 1;
    this.reset();
  }

  reset() {
    this.tap = 0; this.held = 0; this.charge = 0; this.kind = 0; this.plainT = -9; this.from = null; this.wait = []; this.combo = 0; this.lastThrow = -9; this.aimAt = null; this.mark = null; this.echo = [];
    this.release = 0;
    for (const k in this.cd) this.cd[k] = 0;
  }

  // ---------------------------------------------------------------------------------------- learning

  spent() { return this.know.size; }
  can(id) { const n = NODES[id]; return !this.know.has(id) && n.need.every((k) => this.know.has(k)) && (!n.late || this.spent() >= LATE_AT); }
  learn(id) {
    if (this.know.has(id)) return;
    this.know.add(id);
    if (NODES[id].spell) { this.slots.push(id); this.pick = this.slots.length - 1; this.cd[id] = 0; }
    this.apply();
  }
  forget() { this.know.clear(); this.slots.length = 0; this.pick = 0; this.apply(); }
  apply() {
    const k = this.know;
    this.g.physics.send({ t: 'up', up: { dashes: k.has('wind') ? 2 : 1, speed: k.has('wind') ? 1.08 : 1, glide: k.has('scarf') ? 1 : 0, heal: k.has('heart') ? 4 : 0 } });
  }
  get spell() { return this.slots[this.pick]; }
  choose(i) { if (i >= 0 && i < this.slots.length && i !== this.pick) { this.pick = i; this.g.sound.play('ui_move', { v: 0.35, clear: true }); this.g.ui?.pickChanged(); } }
  turn(d) { if (this.slots.length > 1) this.choose((this.pick + d + this.slots.length) % this.slots.length); }

  maxR() { return this.know.has('hands') ? 3.2 : 2.1; }
  // How big the snowball overhead is after t seconds of gathering.
  sizeAt(t) { const T = this.know.has('hands') ? 1.7 : 2.4, f = clamp01(t / T); return 0.34 + (this.maxR() - 0.34) * (1 - (1 - f) ** 1.7); }

  // ------------------------------------------------------------------------------------------- aiming

  aim() {
    const g = this.g, c = g.engine.cam.position, d = g.camera.dir, skip = Math.max(0, g.camera.dist - 0.4);
    const h = g.sight.cast(c.x + d[0] * skip, c.y + d[1] * skip, c.z + d[2] * skip, d[0], d[1], d[2], 260, 0.05);
    const t = h.t + skip;
    return { p: [c.x + d[0] * t, c.y + d[1] * t, c.z + d[2] * t], t, far: h.t >= 259, dir: d };
  }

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
    if (this.g.pl.down) return;
    this.held = 1e-4; this.holding = 'left';
    this.quick(0);
  }
  leftUp() { if (this.holding === 'left') this.let(); }
  right() {
    const id = this.spell, g = this.g;
    if (g.pl.down) return;
    if (!id) { g.ui?.nudge('Your snowflake is empty. Press Tab to grow it.'); return; }
    if (this.cd[id] > 0 && !(id === 'breath' && g.stopped)) { g.sound.play('ui_back', { v: 0.3, clear: true }); g.ui?.notReady(id); return; }
    const n = NODES[id];
    if (n.kind !== undefined || SKY.has(id)) { this.held = 1e-4; this.holding = 'right'; this.casting = id; } else this.cast(id);
  }
  rightUp() { if (this.holding === 'right') this.let(); }

  // Letting go: throws what has been gathered.
  let() {
    const who = this.holding, g = this.g;
    this.holding = null;
    const t = this.held; this.held = 0;
    if (who === 'right') {
      const id = this.casting; this.casting = null;
      if (SKY.has(id)) { this.cast(id, this.mark); this.mark = null; return; }
      if (this.charge > 0) this.big(NODES[id].kind, id); else this.quick(NODES[id].kind, id);
      return;
    }
    if (this.charge > 0) this.big(0);
    void t; void g;
  }
  drop() { this.holding = null; this.held = 0; this.charge = 0; this.mark = null; this.casting = null; }

  spend(id) { if (id) this.cd[id] = NODES[id].cd * this.half; }

  // ------------------------------------------------------------------------------------------- throwing

  quick(kind, id) {
    const g = this.g, now = g.time;
    if (now - this.lastThrow < 0.16) return;
    this.lastThrow = now; if (!kind) this.plainT = now; this.combo = (this.combo + 1) % 3;
    const a = this.aim(), r = kind === 0 ? 0.2 : kind === K.hole ? 0.28 : 0.3;
    g.mage?.act('Throw' + 'ABC'[this.combo]);
    g.sound.play('throw', { v: 0.55, rate: kind ? 0.85 : 1, spread: 0.09 });
    if (kind === K.fire || kind === K.shock || kind === K.frostfire) g.sound.play('fire_whoosh', { v: 0.5 });
    if (id) this.spend(id);
    this.later(0.03, () => this.loose(kind, r, this.hand(), this.aim().p, 1, a));
    g.camera.kick = Math.min(1, g.camera.kick + 0.25);
  }

  // Where small ones leave from: the crystal of the staff.
  hand() { const g = this.g; return g.mage?.tip ? g.mage.tipAt() : [g.pl.x - Math.sin(g.camera.yaw) * 0.6 + Math.cos(g.camera.yaw) * 0.5, g.pl.y + 1.45, g.pl.z - Math.cos(g.camera.yaw) * 0.6 - Math.sin(g.camera.yaw) * 0.5]; }
  over(r) { const g = this.g; return [g.pl.x, g.pl.y + 2.45 + r * 0.98 + (g.pl.ride ? 0 : 0), g.pl.z]; }

  loose(kind, r, from, to, dmg = 1) {
    const g = this.g, v = kind === K.ice ? 58 : kind === K.hole ? 30 : 44, grav = kind === K.ice ? 4 : 9;
    const w = this.arc(from, to, v, grav), k = this.know;
    const c = { t: 'shot', kind, r, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg, g: grav, pierce: kind === K.ice ? 5 : 0, split: kind === K.fire && k.has('keg') ? 6 : 0 };
    this.fire(c);
    g.react.puffAt(from, kind, w);
  }

  fire(c) {
    this.g.physics.send(c);
    this.g.stats.thrown++;
    if (this.know.has('echo') && !c.echo) this.echo.push({ t: this.g.clock + 0.95, c: { ...c, echo: 1 } });
  }

  big(kind, id) {
    const g = this.g, r = this.charge;
    this.charge = 0; this.release = 0.5;
    const a = this.aim(), heavy = this.know.has('heavy');
    g.mage?.act('BigThrow');
    g.sound.play('throw', { v: 0.8, rate: 0.62 }); g.sound.play('dash', { v: 0.35, rate: 0.7 });
    if (id) this.spend(id);
    this.flying = { r, kind, t: 0, T: 0.15 };
    this.later(0.15, () => {
      const from = this.flying ? [this.flying.x, this.flying.y, this.flying.z] : this.over(r); this.flying = null;
      const to = this.aim().p, w = this.arc(from, [to[0], to[1] + r * 0.4, to[2]], lerp(23, 18.5, clamp01((r - 0.4) / 2.6)), 13, 0);
      // Never into the ground at the thrower's own feet.
      this.fire({ t: 'ball', kind, r, x: from[0], y: from[1], z: from[2], vx: w[0], vy: w[1], vz: w[2], dmg: 1, heavy, split: kind === K.fire && this.know.has('keg') ? 6 : 0, max: this.know.has('hands') ? 6.5 : 5 });
      g.camera.add(0.12 + r * 0.06);
      g.react.puffAt(from, kind, w, r);
    });
    void a;
  }

  // Puts the snowball down in front and climbs on.
  mount() {
    const g = this.g;
    if (this.charge > 0.55 && this.holding === 'left') {
      const r = this.charge, y = g.camera.yaw;
      this.drop();
      const x = g.pl.x - Math.sin(y) * 0.2, z = g.pl.z - Math.cos(y) * 0.2;
      g.physics.send({ t: 'ball', kind: 0, r, x, y: floorAt(g.world.H, x, z) + r + 0.05, z, vx: -Math.sin(y) * 7, vy: 0, vz: -Math.cos(y) * 7, dmg: 1, heavy: this.know.has('heavy'), max: this.know.has('hands') ? 6.5 : 5, ride: true });
      return true;
    }
    return false;
  }

  cast(id, at) {
    const g = this.g, k = this.know, a = this.aim(), y = g.camera.yaw, pl = g.pl;
    switch (id) {
      case 'flurry':
        g.mage?.act('Charge', 0.75);
        for (let i = 0; i < 20; i++) this.later(0.08 + i * 0.036, () => {
          const f = i / 19, an = f * 7.4, h = this.over(0.1), from = [h[0] + Math.cos(an) * 1.5, h[1] + 0.2 + Math.sin(f * 9) * 0.5, h[2] + Math.sin(an) * 1.5], to = this.aim(), s = 0.02 * Math.min(to.t, 70);
          this.loose(0, 0.21, from, [to.p[0] + (Math.random() - 0.5) * s * 2, to.p[1] + (Math.random() - 0.5) * s * 1.6, to.p[2] + (Math.random() - 0.5) * s * 2], 1.15);
          g.sound.play('throw', { v: 0.32, rate: 1 + f * 0.35, gap: 0.02 });
        });
        break;
      case 'avalanche': {
        g.mage?.act('Slam');
        const dx = -Math.sin(y), dz = -Math.cos(y);
        this.later(0.36, () => { g.physics.send({ t: 'avalanche', x: g.pl.x, z: g.pl.z, dx, dz, dmg: 1.2 }); });
        break;
      }
      case 'zero':
        g.mage?.act('Slam');
        this.later(0.36, () => { g.physics.send({ t: 'zero', x: g.pl.x, y: g.pl.y + 1, z: g.pl.z, r: 19 }); g.react.nova(g.pl); });
        break;
      case 'comet': case 'moon': {
        const p = at || a.p, dx = p[0] - pl.x, dz = p[2] - pl.z, l = Math.hypot(dx, dz) + 0.01;
        g.mage?.act('Slam');
        this.later(0.3, () => g.physics.send({ t: 'sky', kind: id === 'moon' ? K.moon : K.comet, x: p[0], z: p[2], dx: dx / l, dz: dz / l, dmg: 1 }));
        break;
      }
      case 'breath':
        if (g.stopped) { g.physics.send({ t: 'go' }); return; }
        g.mage?.act('Slam');
        this.later(0.3, () => g.physics.send({ t: 'stop', sec: 6 }));
        break;
      case 'rewind':
        g.mage?.act('Charge', 1.8);
        this.later(0.12, () => g.physics.send({ t: 'rewind', sec: 8 }));
        break;
      default: return;
    }
    void k;
    this.spend(id);
  }

  later(t, f) { this.wait.push({ t, f }); }

  // ----------------------------------------------------------------------------------------- every frame

  update(dt) {
    const g = this.g;
    for (const k in this.cd) this.cd[k] = Math.max(0, this.cd[k] - dt);
    for (let i = this.wait.length - 1; i >= 0; i--) { const w = this.wait[i]; w.t -= dt; if (w.t <= 0) { this.wait.splice(i, 1); w.f(); } }
    while (this.echo.length && this.echo[0].t <= g.clock) { const { c } = this.echo.shift(); g.physics.send(c); g.react.ghost(c); }
    if (this.echo.length && this.echo[0].t > g.clock + 3) this.echo.length = 0;
    this.release = Math.max(0, this.release - dt);
    if (this.holding) {
      this.held += dt;
      const ride = g.pl.ride > 0, sky = this.holding === 'right' && SKY.has(this.casting);
      if (sky) { const a = this.aim(); this.mark = a.p; this.markR = this.casting === 'moon' ? 12 : 9; } else if (this.held > 0.24 && !ride) {
        const was = this.charge;
        this.kind = this.holding === 'right' ? NODES[this.casting].kind : 0;
        const cap = this.kind ? 0.72 : 1;
        this.charge = Math.min(this.sizeAt(this.held - 0.24), this.maxR() * cap);
        if (was === 0) g.sound.play('pack', { v: 0.5 });
        const st = Math.floor(this.charge / 0.42);
        if (st !== this.packed) { this.packed = st; g.sound.play('pack', { v: 0.35 + this.charge * 0.12, rate: 1.1 - this.charge * 0.13 }); }
      } else if (ride && this.holding === 'left' && this.held > 0.2 && g.time - this.lastThrow > 0.2) this.quick(0);
    }
    this.show(dt);
  }

  // The snowball overhead, and its last moment in the hands.
  show(dt) {
    const g = this.g, X = g.balls.extra;
    let e = this.over_ || (this.over_ = { q: [0, 0, 0, 1], a: 0, r: 0, kind: 0 });
    let r = this.charge, kind = this.kind, p;
    if (this.flying) {
      const f = this.flying; f.t += dt; r = f.r; kind = f.kind;
      const k = smooth(0, 1, clamp01(f.t / f.T)), y = g.camera.yaw, o = this.over(r), fw = lerp(-0.35, 0.75 + r * 0.55, k);
      p = [o[0] - Math.sin(y) * fw, o[1] - k * k * 0.25, o[2] - Math.cos(y) * fw]; f.x = p[0]; f.y = p[1]; f.z = p[2];
    } else if (r > 0) { const o = this.over(r), w = Math.sin(g.time * 9) * 0.012 * r; p = [o[0] + w, o[1] + Math.sin(g.time * 7) * 0.02 * r, o[2] - w]; }
    const i = X.indexOf(e);
    if (!p) { if (i >= 0) X.splice(i, 1); return; }
    e.a += dt * (2.6 - clamp(r, 0, 2) * 0.7);
    e.q = [Math.sin(e.a / 2) * 0.35, Math.sin(e.a / 2) * 0.93, 0, Math.cos(e.a / 2)];
    e.x = p[0]; e.y = p[1]; e.z = p[2]; e.r = r; e.kind = kind;
    if (i < 0) X.push(e);
  }
}
