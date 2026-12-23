// Trying something out before it is learned. The winter is put away just as it is; what is there instead is the one new
// thing, something to try it on, what it goes well with and what the mage knows already. Tab brings the winter back.
import { FACTS } from '../ui/facts.js';
import { heightAt } from '../world/height.js';
import { SKILLS } from './memories.js';
import { NODES } from './spells.js';

// x, z, which way to look, how high up, how many enemies come, the snowball underfoot.
const YARD = [-30, 2, -2.3, 0, 5], ROOF = [-6, -91.6, Math.PI, 17.6], SPOT = {
  wall: [-65, -26, -1.57, 0, 0], hook: [-70, -31, -1.84, 0, 2], scarf: [...ROOF, 0], dive: [...ROOF, 7], hop: [-60, 8, -1.2, 0, 4, 1.5], trick: [-60, 8, -1.2, 0, 0, 1.3], guard: [-60, 8, -1.2, 0, 6, 1.5],
};
// What it cannot be seen at work without.
const WITH = { keg: ['cinder'], echo: ['keg', 'cinder', 'hail'], trick: ['hop'] };

export class Practice {
  constructor(story) { this.s = story; this.on = this.old = this.spot = null; this.t = 0; this.busy = false; }

  // Not while something is going on that could not be put back: with the boss about, or while time stands still.
  can() { const s = this.s, g = s.g; return !this.busy && (!!this.on || (!s.over && !g.boss?.on && !g.pl.down && !g.stopped && !g.reversed && (s.mode === 'long' || (s.mode === 'boss' && s.waitTree)))); }

  // page: where to come back to.
  start(id, page) {
    const s = this.s, g = s.g, u = g.ui; if (!this.can()) return false;
    if (!this.on) {
      if (s.mode === 'long') { s.keep(); if (!s.text) return false; }
      this.old = { mode: s.mode, text: s.text, points: s.points, know: [...g.spells.know], slots: [...g.spells.slots], mem: g.mem.save(), seen: u.seen, hp: g.pl.hp, foes: [...(g.foes?.by.values() || [])].filter((f) => !f.dead).slice(0, 30).map((f) => [f.x, f.z]) };
    }
    this.old.page = page || this.old.page; this.old.id = id; this.busy = true; u.fade(1, 0.22); setTimeout(() => this.set(id), 240); return true;
  }

  async set(id) {
    const s = this.s, g = s.g, sp = g.spells, o = this.old, F = FACTS[id], skill = !!SKILLS[id];
    s.mode = 'try'; s.wait.length = 0; s.waitTree = false; s.over = false; s.points = s.flakes = 0; s.mood = 0; s.camp = null; s.goal = '';
    await s.fresh(); s.dirty = true; this.on = id; this.spot = SPOT[id] || YARD; this.t = 1.6;
    const add = [id, ...(WITH[id] || []), ...(F.pair ? [F.pair[0]] : [])], [x, z, yaw, up, , ride] = this.spot, k = new Set(o.mem.know);
    sp.forget(); sp.reset(); sp.half = 0.35; for (const q of [...add, ...o.slots, ...o.know]) if (NODES[q]) sp.learn(q); sp.pick = 0;
    for (const q of add) for (let e = q; SKILLS[e]; e = q === id ? SKILLS[e].need : null) k.add(e);
    g.mem.know = k; g.mem.tell(); s.tell(); g.physics.send({ t: 'god', on: false }); s.place(x, z, yaw); g.camera.pitch = up ? -0.22 : -0.06;
    const y = heightAt(g.world.H, x, z); if (up) { g.physics.send({ t: 'put', x, z, y: y + up }); g.pl.y = y + up; g.camera.snap(g.pl); }
    if (ride) g.physics.send({ t: 'ball', kind: 0, r: ride, x, y: y + ride + 0.05, z, vx: -Math.sin(yaw) * 3, vy: 0, vz: -Math.cos(yaw) * 3, dmg: 1, heavy: sp.know.has('heavy'), max: sp.know.has('hands') ? 6.5 : 5, ride: true });
    g.camera.free = g.camera.last = null; g.camera.mix = 0; g.fly = false; g.ui.begin('try'); s.goal = '<kbd>Tab</kbd> back to the winter <kbd>Backspace</kbd> start over';
    s.later(0.12, () => g.ui.fade(0, 0.5)); s.later(0.5, () => g.ui.say((skill ? SKILLS : NODES)[id].name, 9, F.how)); this.busy = false;
  }

  // Everything as it was, and the page open at the same place.
  back(page) {
    const s = this.s, g = s.g, u = g.ui, o = this.old; if (!o || this.busy) return; this.busy = true; u.fade(1, 0.22);
    setTimeout(async () => {
      this.on = this.old = null; const show = () => { u.seen = o.seen; if (o.page === 'tree') u.lookAt = o.id; else u.skillAt = o.id; u.open(page || o.page); };
      if (o.mode === 'long') {
        await s.begin('long', { ...s.read(o.text), quiet: true });
        s.later(0.62, () => { g.physics.send({ t: 'revive', hp: o.hp }); for (const [x, z] of o.foes) g.physics.send({ t: 'foe', x, z }); }); s.later(0.86, show);
      } else { s.ask = show; await s.begin('boss'); s.points = o.points; for (const q of o.know) g.spells.learn(q); g.spells.slots.splice(0, 99, ...o.slots); g.spells.pick = 0; g.mem.load(o.mem); u.fade(0, 0.8); }
      this.busy = false;
    }, 240);
  }
  forget() { this.on = this.old = null; }

  // More of them, once the last one is gone. They come out of the nearest fire that is not right underneath.
  update(dt) {
    const s = this.s, g = s.g, n = this.spot[4]; if (!n || g.stopped || g.pl.down) return;
    if ((g.foes?.count || 0) > 0) { this.t = 3; return; } if ((this.t -= dt) > 0) return; this.t = 6;
    const d = (h) => Math.hypot(h.x - g.pl.x, h.z - g.pl.z), l = g.hearths.filter((h) => !h.out && !h.counted && d(h) > 16).sort((a, b) => d(a) - d(b))[0]; if (l) s.pour(l, n);
  }
}
