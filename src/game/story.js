// What the game is about: five fires to put out, a snowflake to grow, a stove to beat. Also the title
// view, Free Snow and going straight to the boss.
import { clamp, clamp01, damp, smooth, TAU } from '../core/util.js';
import { setMood } from '../render/sky.js';
import { heightAt, LAKE, overLake, SITES } from '../world/height.js';
import { SKILLS } from './memories.js';
import { LATE_AT, NODES } from './spells.js';
import { MOST } from './foes.js';
import { HARD } from './hard.js';
import * as winter from './save.js';
import { Practice } from './practice.js';
import { Finale } from './finale.js';
import { carveCrater } from '../world/height.js';

const FIRES = ['cottage', 'mill', 'tower', 'abbey', 'keep'];
const COLD = { cottage: 'The cottage has gone cold', mill: 'The mill has gone cold', tower: 'The tower has gone cold', abbey: 'The abbey has gone cold', keep: 'The keep has gone cold' };
const COST = Object.values(NODES).filter((n) => !n.legend).length; // what can be grown with points
const COUNT = ['No fires', 'One fire', 'Two fires', 'Three fires', 'Four fires', 'Five fires'];
export const priceOf = (n) => 30 + 16 * n;

export class Story {
  constructor(game) {
    this.g = game; this.mode = 'title'; this.wait = []; this.t = 0;
    this.flakes = 0; this.points = 0; this.earned = 0; this.out = 0; this.mood = 0; this.night = 0; this.moodNow = -1;
    this.practice = new Practice(this); this.finale = new Finale(this); this.goal = ''; this.time = 0; this.falls = 0; this.over = false; this.best = load();
    game.fx.flakes.onGet = (n) => this.gain(n);
    this.spots = null;
    addEventListener('pagehide', () => this.keep()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.keep(); });
  }

  // How hard it is may change at any time, also in the middle of a fight.
  get hard() { return HARD[this.g.ui?.set.hard ?? 1] || HARD[1]; }
  tell() { this.g.physics?.send({ t: 'hard', n: HARD.indexOf(this.hard), out: this.mode === 'free' ? 2 : this.g.boss?.on ? 1 : this.out }); }

  later(t, f) { this.wait.push({ t, f }); }

  // ------------------------------------------------------------------------------------------ beginnings

  async title() {
    const g = this.g;
    this.keep(); this.practice.forget(); this.mode = 'title'; this.wait.length = 0; this.waitTree = false; g.playing = false; g.paused = false; g.cheer = false; g.mage.face = null; g.near = 0; this.over = false; this.out = 0; this.mood = this.night = 0;
    await this.fresh(); g.spells.forget(); g.mem.forget(); g.mem.tell();
    g.physics.send({ t: 'god', on: true }); this.place(-6, 82, 0.1);
    this.t = 0; g.fly = true; g.sound.score({ title: 1 });
  }

  // ---------------------------------------------------------------------------------- leaving and coming back

  // Kept every few seconds, after every fire, every new power and every part of the fight, and when the page is left.
  // slow: spread over the next few pictures, so that nobody notices.
  keep(slow) {
    const g = this.g, mode = this.mode, B = g.boss; this.job = null;
    if (mode === 'long') this.text = null; if (!winter.KEY[mode] || this.over || this.young || g.reversed || g.stopped || !g.blocks || !g.cur || (B?.on && !(B.hp > 0))) return;
    this.keptAt = this.t; const job = this.put(mode); if (slow) this.job = job; else while (!job.next().done);
  }
  *put(mode) {
    const g = this.g, s = g.spells, B = g.boss, valley = yield* winter.world(g); yield;
    const air = g.fx.flakes.list.reduce((n, f) => n + f.pay, 0) + (this.owed || 0), p = g.pl;
    const text = winter.text({
      when: Date.now(), boss: B?.on ? B.save() : this.wound, pick: this.waitTree, hp: p.down ? 100 : p.hp, less: mode === 'free' ? [...FREE.filter((k) => !s.know.has(k)), ...Object.keys(SKILLS).filter((k) => !g.mem.has(k))] : [],
      world: valley, out: g.hearths.filter((h) => h.counted || (mode === 'free' && h.out)).map((h) => h.s.name), know: [...s.know], slots: s.slots, flakes: this.flakes + air, points: this.points, earned: this.earned,
      time: this.time, falls: this.falls, stats: g.stats, camp: this.camp, wait: Math.ceil(s.cd.worldfold || 0), flake: g.fold?.lies, hard: this.easiest, at: [p.x, p.z], yaw: g.camera.yaw, mage: g.mem.save(),
    });
    if (mode === 'long') this.text = text; yield; this.kept = winter.write(mode, text);
  }
  soon() { this.keptAt = -99; }
  // The world that was left in this way to play, if there is one.
  saved(mode) { return winter.read(this.g.world.firstExtra, mode); }
  read(t) { return winter.read(this.g.world.firstExtra, 'long', t); }

  resume(w) {
    const g = this.g, s = g.spells, free = this.mode === 'free';
    for (const [x, z, r, d, s] of w.world.pits) { carveCrater(g.world.H, x, z, r, d, s); g.snow.press(2, x, z, r * 1.05, 0.13, 0.16); }
    g.pits = w.world.pits.slice(); g.terrain.touched(); g.physics.send({ t: 'load', ...w.world, out: w.out });
    for (const h of g.hearths) if (w.out.includes(h.s.name)) { h.out = h.counted = true; h.v.z = 0; }
    // Three of the mage's skills once grew on the snowflake. They stay, and their points come back.
    const old = w.know.filter((k) => !NODES[k] && SKILLS[k]); if (!free) g.mem.load(w.mage, old);
    for (const k of w.know) if (NODES[k]) s.learn(k); s.slots.splice(0, s.slots.length, ...w.slots.filter((k) => s.know.has(k)), ...s.slots.filter((k) => !w.slots.includes(k))); s.pick = 0; s.cd.worldfold = clamp(+w.wait || 0, 0, 90); g.fold.lay(w.flake); // the great fold recharges on, and its snowflake still lies there
    if (free) { for (const k of w.less || []) { s.know.delete(k); g.mem.know.delete(k); } g.mem.tell(); }
    Object.assign(this, { out: this.mode === 'long' ? w.out.length : this.out, flakes: 0, points: w.points + old.length, earned: w.earned, time: w.time, falls: w.falls, camp: w.camp, brood: 10 }); Object.assign(g.stats, w.stats);
    this.place(w.at[0], w.at[1], w.yaw); this.gain(w.flakes);
    // Where rubble lies is known once the valley has been put together.
    g.ui.fade(1, 0); this.later(0.5, () => { const [x, z] = this.clear(w.at[0], w.at[1]); this.place(x, z, w.yaw); }); this.later(0.62, () => g.physics.send({ t: 'revive', hp: Math.max(45, w.hp ?? 100) })); this.later(0.8, () => { this.young = false; g.ui.fade(0, 0.9); });
    this.wound = w.boss || null; if (this.out >= 5 && !w.pick) { this.goal = ''; this.later(4, () => this.wake()); }
  }

  async begin(mode, left = null) {
    const g = this.g, s = g.spells, first = this.mode === 'title' && !this.dirty;
    this.mode = mode; this.wait.length = 0; this.waitTree = false; this.dirty = true; g.cheer = false; g.mage.face = null; g.near = 0; this.over = false;
    if (!first) await this.fresh();
    this.flakes = 0; this.points = mode === 'boss' ? 12 : 0; this.earned = 0; this.out = 0; this.time = 0; this.falls = 0; this.lastCold = -99; this.brood = 18; this.camp = this.wound = null; this.keptAt = this.t; this.job = null; this.young = !!left; this.mood = mode === 'boss' ? 1 : 0; this.night = 0;
    g.stats = { thrown: 0, broken: 0, rides: 0, biggest: 0 };
    s.forget(); s.reset(); s.half = 1; g.mem.forget(); if (mode === 'free') g.mem.all(); else { if (mode === 'boss') g.mem.points = 6; g.mem.tell(); }
    this.tell(); this.easiest = left ? Math.min(left.hard ?? 1, HARD.indexOf(this.hard)) : HARD.indexOf(this.hard);
    g.physics.send({ t: 'god', on: mode === 'free' });
    if (mode === 'free') { s.half = 0.5; for (const k of FREE) s.learn(k); s.pick = 0; } else if (winter.folded()) s.learn('worldfold');
    this.place(-6, 82, 0.05);
    // From the title view down into the mage's back.
    const c = g.engine.cam, d = [0, 0, -1]; c.updateMatrixWorld(); const e = c.matrixWorld.elements; d[0] = -e[8]; d[1] = -e[9]; d[2] = -e[10];
    const cam = g.camera; cam.yaw = 0.05; cam.pitch = -0.1; cam.last = { p: c.position.toArray(), look: [c.position.x + d[0] * 9, c.position.y + d[1] * 9, c.position.z + d[2] * 9], fov: c.fov }; cam.mix = first ? 1 : 0; cam.free = null; cam.trauma = 0;
    g.fly = false; g.playing = true; g.paused = false; this.owed = 0; if (left) { cam.last = null; cam.mix = 0; }
    this.goal = mode === 'long' ? 'Knock each house down onto the stove burning inside it' : '';
    if (left && !left.quiet && !left.pick) this.later(1.8, () => (mode === 'free' ? g.ui.say('Back in the snow', 4.5, 'The valley is as you left it. Backspace puts it back') : g.ui.say(this.out < 5 ? 'The winter goes on' : 'He is still down there', 4, this.out < 5 ? `${COUNT[5 - this.out]} left` : left.boss ? `With ${Math.max(1, Math.round(left.boss.hp * 100))}% of his fire left` : 'And he has not gone out')));
    if (mode === 'long' && !left) this.later(1.6, () => g.ui.say('Five fires are thawing the valley', 5, 'Bring the houses down on top of them'));
    if (mode === 'free' && !left) this.later(1.2, () => g.ui.say('Free Snow', 6, 'Every spell is yours, the legendary one too: hold <kbd>G</kbd>. Backspace puts the valley back'));
    if (mode === 'boss') { this.out = 5; for (const h of g.hearths) { h.out = true; h.v.z = 0; } const ask = this.ask; this.ask = null; if (!left || left.pick) this.later(0.5, () => { this.waitTree = true; ask ? ask() : g.ui.open('tree'); }); }
    if (left) this.resume(left);
    g.ui.begin(mode, left?.time > 60);
  }

  async fresh() { const g = this.g; g.boss?.stop(); g.foes?.clear(); g.physics.send({ t: 'clearFoes' }); await g.restart(); this.dirty = false; }
  place(x, z, yaw) { const g = this.g; if (!g.cur) { g.pl.x = x; g.pl.z = z; g.pl.y = heightAt(g.world.H, x, z); } g.camera.snap(g.pl); g.physics.send({ t: 'put', x, z }); g.physics.send({ t: 'revive' }); g.camera.yaw = yaw; if (g.mage) g.mage.yaw = yaw + Math.PI; }

  // ----------------------------------------------------------------------------------- flakes and points

  gain(n) {
    if (this.mode !== 'long' && this.mode !== 'boss') return;
    const g = this.g; this.flakes += n; g.ui.flake(); g.sound.play('flake', { v: 0.16, gap: 0.045, spread: 0.1, rate: 1 + clamp01(this.flakes / priceOf(this.earned)) * 0.5, clear: true });
    while (this.flakes >= priceOf(this.earned) && g.spells.spent() + this.points < COST) { this.flakes -= priceOf(this.earned); this.earned++; this.points++; g.sound.play('point', { v: 0.75, clear: true }); g.ui.point(); }
  }
  learn(id) { const g = this.g; if (this.points <= 0 || !g.spells.can(id)) return false; const was = g.spells.spent(); this.points--; g.spells.learn(id); this.soon(); g.sound.play('unlock', { v: 0.85, clear: true }); if (was < LATE_AT && was + 1 >= LATE_AT) g.ui.lateOpen(); return true; }

  // -------------------------------------------------------------------------------- what the world reports

  state(m) {
    const g = this.g;
    for (const e of m.ev) {
      if (e.e === 'hearthOut') this.cold(e.s);
    }
  }

  cold(s) {
    if (this.mode !== 'long') return;
    const g = this.g, name = g.world.structs[s]?.name ?? s, h = g.hearths.find((q) => q.s === g.world.structs[s] || q.s.name === name);
    if (!FIRES.includes(name) || !h || h.counted) return;
    h.counted = true; this.out++; this.camp = [h.x, h.z, g.pl.x, g.pl.z];
    const left = 5 - this.out, both = this.time - this.lastCold < 7; this.lastCold = this.time; this.later(2.6, () => g.deeds.fire(this.out, both));
    this.later(both ? 1.6 : 0.7, () => g.ui.say(both ? 'Two with one snowball' : COLD[name], 4.5, left ? `${COUNT[left]} left` : 'That was the last one'));
    g.sound.dip(0.35); g.ui.fires();
    // A fire put out is worth one whole snowflake.
    this.owed = priceOf(this.earned); this.later(3, () => this.keep(true));
    this.later(0.9, () => { this.owed = 0; g.fx.flakes.drop([h.x, heightAt(g.world.H, h.x, h.z) + 1.4, h.z], priceOf(this.earned), 14); });
    g.physics.send({ t: 'heal', n: 45 });
    this.tell(); if (left) this.later(2.2, () => this.pour(h, 3 + this.out * 2));
    if (!left) { this.goal = ''; this.later(4.5, () => this.wake()); }
  }

  // Cinderlings out of a fire that still burns, or out of the ruins.
  pour(h, n) {
    const g = this.g, room = MOST - (g.foes?.count || 0);
    for (let i = 0; i < Math.round(Math.min(n * this.hard.pack, room, (4 + this.out * 3) * this.hard.pack - (g.foes?.count || 0))); i++) this.later(i * 0.22, () => {
      if (this.over) return; const p = g.pl, dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz) + 0.1, a = Math.atan2(dx, dz) + (Math.random() - 0.5) * (d > 45 ? 0.9 : 1.3), far = d > 45 ? d - 24 - Math.random() * 6 : Math.min(7.5, d * 0.5);
      // Never right on top of the mage.
      const x = h.x + Math.sin(a) * far, z = h.z + Math.cos(a) * far; if (Math.hypot(p.x - x, p.z - z) < 5) return;
      g.physics.send({ t: 'foe', x, z, y: heightAt(g.world.H, x, z) + 0.7, vx: Math.sin(a) * 4, vy: 7.5, vz: Math.cos(a) * 4 });
    });
  }
  foeDown(e) { if (this.mode === 'title') return; if (this.mode !== 'free' && !this.g.boss?.on) this.g.physics.send({ t: 'heal', n: this.hard.kill }); this.g.fx.flakes.drop(e.p, 7, 6); }

  // ------------------------------------------------------------------------------------------- the stove

  // Level ground with nothing standing on it.
  look() {
    const g = this.g, H = g.world.H, l = [], S = g.world.structs.filter((s) => s.count > 60);
    for (let x = -90; x <= 90; x += 6) for (let z = -90; z <= 90; z += 6) {
      if (Math.hypot(x, z) > 104 || overLake(x, z) || Math.hypot((x - LAKE.x) / (LAKE.rx + 9), (z - LAKE.z) / (LAKE.rz + 9)) < 1) continue;
      const h = heightAt(H, x, z); let bad = 0;
      for (let k = 0; k < 8 && !bad; k++) for (const r of [4, 8]) if (Math.abs(heightAt(H, x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r) - h) > r * 0.2 + 0.3) { bad = 1; break; }
      if (bad) continue;
      if (S.some((s) => { const c = SITES[s.name]; return c && Math.hypot(c.x - x, c.z - z) < (s.name === 'keep' || s.name === 'abbey' ? 24 : 16); })) continue;
      l.push([x, z]);
    }
    return l;
  }

  wake() {
    const g = this.g, p = g.pl, y = g.camera.yaw;
    if (p.down || g.shadow?.on) { this.later(2, () => this.wake()); return; }
    this.spots = this.spots || this.look();
    let best = null, bs = 1e9;
    for (const [x, z] of this.spots) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), f = (-Math.sin(y) * dx - Math.cos(y) * dz) / (d + 0.1), s = Math.abs(d - 33) + (1 - f) * 11 + (d < 22 ? 60 : 0); if (s < bs) { bs = s; best = [x, z]; } }
    best = best || [p.x - Math.sin(y) * 30, p.z - Math.cos(y) * 30];
    g.sound.score({}); this.mood = Math.max(this.mood, 0.01);
    // Three knocks from below, then he comes.
    for (let i = 0; i < 3; i++) this.later(i * 1.05, () => {
      const h = heightAt(g.world.H, best[0], best[1]); g.camera.add(0.4 + i * 0.12); g.sound.play('boss_step', { v: 0.8 + i * 0.12, rate: 0.6, clear: true });
      g.parts.ring_(best[0], h, best[1], 3 + i * 1.5, { n: 30, speed: 0.9 }); g.parts.burst(best[0], h + 0.3, best[1], 1.6 + i * 0.7, { n: 18, up: 2, lumps: 20 }); g.snow.mark(0, best[0], best[1], 3 + i * 2, 0.8, 0.45); g.snow.press(2, best[0], best[1], 3 + i * 1.6, 0.3, 0.25);
    });
    this.later(3.2, () => {
      g.boss.start(best[0], best[1]); const again = this.wound; if (again) g.boss.load(again); this.wound = null; this.tell(); g.sound.score({ boss: 1 }); g.camera.add(0.7);
      const h = heightAt(g.world.H, best[0], best[1]); g.physics.send({ t: 'blast', x: best[0], y: h + 1, z: best[1], r: 9, power: 6, kind: 0, boss: 0 });
      g.ui.say('Old Cinderbelly', 5.5, again ? 'He has not forgotten you' : 'The stove that lit all the others'); g.ui.boss(true); this.goal = '';
      // A look at him, if the player is not busy.
      const b = [best[0], h + 6.5, best[1]], d = Math.atan2(p.x - best[0], p.z - best[1]) + 0.5; const e = [best[0] + Math.sin(d) * 21, 0, best[1] + Math.cos(d) * 21]; e[1] = Math.max(heightAt(g.world.H, e[0], e[2]) + 2.2, h + 1.6);
      g.camera.free = { p: e, look: b, fov: 58, speed: 2.4 }; g.ui.scene(true); g.physics.send({ t: 'god', on: true }); this.later(5.6, () => { g.camera.free = null; g.ui.scene(false); if (this.mode !== 'free') g.physics.send({ t: 'god', on: false }); });
    });
  }

  won() {
    const g = this.g; this.over = true; if (winter.KEY[this.mode]) winter.clear(this.mode); g.ui.boss(false); g.sound.score({}); g.physics.send({ t: 'god', on: true });
    const p = [g.boss.x, g.boss.y + 3, g.boss.z]; g.react.nova({ x: p[0], y: p[1] - 3, z: p[2] }); g.flash(0.85); g.camera.add(0.9); g.sound.play('collapse', { v: 1, clear: true, rate: 0.7 });
    for (let i = 0; i < 40; i++) this.later(Math.random() * 1.4, () => { const a = Math.random() * 6.283, r = 2 + Math.random() * 7; g.parts.burst(p[0] + Math.cos(a) * r, p[1] + Math.random() * 5, p[2] + Math.sin(a) * r, 1 + Math.random(), { n: 5, lumps: 4, glints: 12 }); });
    this.later(1.5, () => g.ui.say('Winter stays', 6, ''));
    this.later(2.2, () => g.sound.play('victory', { v: 0.95, clear: true })); g.fx.fall.want = 1;
    if (this.mode !== 'free') { const s = Math.round(this.time), k = (this.mode === 'boss' ? 'boss' : 'long') + ['0', '', '2'][this.easiest]; if (!this.best[k] || s < this.best[k]) { this.best[k] = s; save(this.best); this.record = true; } else this.record = false; }
    this.finale.play();
  }

  // Goes on in the finished valley with everything unlocked.
  stay() { const g = this.g; g.fx.fall.want = 0.5; this.mode = 'free'; this.over = false; g.cheer = false; g.mage.face = null; g.near = 0; g.camera.free = null; g.spells.half = 0.5; for (const k of FREE) g.spells.learn(k); g.mem.all(); g.ui.begin('free'); this.goal = ''; g.ui.say('Stay as long as you like', 6, 'Every spell is yours now, the legendary one too: hold <kbd>G</kbd>. Backspace puts the valley back'); g.boss.remain(); }

  // ----------------------------------------------------------------------------------------- the mage falls

  // Open ground as near as can be to x, z: no water, no slope, nothing standing or lying there.
  clear(x, z) {
    const g = this.g, w = g.world, H = w.H, { cur, state } = g.blocks, near = [];
    for (let i = 0; i < w.firstExtra; i++) if (state[i] !== 4 && state[i] !== 5 && Math.abs(cur[i * 3] - x) < 34 && Math.abs(cur[i * 3 + 2] - z) < 34) near.push(i);
    for (let r = 0; r < 31; r += 1.5) for (let k = 0, n = Math.max(1, Math.round(r * 2.5)); k < n; k++) {
      const a = (k / n) * TAU, u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (Math.hypot(u, v) > 118 || overLake(u, v)) continue;
      const h = heightAt(H, u, v); if (Math.hypot(heightAt(H, u + 1, v) - heightAt(H, u - 1, v), heightAt(H, u, v + 1) - heightAt(H, u, v - 1)) > 1) continue;
      if (!near.some((i) => { const y = cur[i * 3 + 1] - h, b = i * 3, s = Math.max(w.half[b], w.half[b + 1], w.half[b + 2]); return y < 4 + s && y > -1.5 && Math.hypot(cur[b] - u, cur[b + 2] - v) < 1.1 + Math.min(s, 1.6); })) return [u, v];
    }
    return [x, z];
  }

  down() {
    const g = this.g; if (this.mode === 'title') return; if (g.shadow?.lost()) return; // up there nothing can be lost
    this.falls++; g.spells.drop();
    // A fall costs something: half of what was gathered towards the next snowflake, and he gets his breath back.
    if (this.mode === 'long' || this.mode === 'boss') { this.flakes = Math.floor(this.flakes * this.hard.fall); g.ui.flake(); g.boss?.mend(this.hard.back); }
    this.later(1.1, () => g.ui.fade(1, 0.6));
    this.later(1.9, () => {
      const p = g.pl; let x = p.x, z = p.z;
      // Up again a good way off from whatever did it.
      const from = g.boss?.on ? [g.boss.x, g.boss.z] : null; if (from) { const dx = p.x - from[0], dz = p.z - from[1], d = Math.hypot(dx, dz) + 0.1, k = Math.max(26, d) / d; x = from[0] + dx * k; z = from[1] + dz * k; const r = Math.hypot(x, z); if (r > 118) { x *= 118 / r; z *= 118 / r; } if (overLake(x, z)) x = LAKE.x - LAKE.rx - 6; }
      g.physics.send({ t: 'clearFoes' }); g.physics.send({ t: 'revive', x, z }); if (from) g.camera.yaw = Math.atan2(x - from[0], z - from[1]);
      if (!from && this.mode === 'long') this.fromCamp();
      this.brood = 14; g.ui.fade(0, 0.8);
    });
  }

  // On from the last fire that went out, looking at the next one; from the hill while they all burn.
  fromCamp() {
    const g = this.g, c = this.camp, [x, z] = c ? this.clear(c[2], c[3]) : [-6, 82];
    const next = g.hearths.filter((h) => !h.out && !h.counted && FIRES.includes(h.s.name)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    const yaw = c && next ? Math.atan2(x - next.x, z - next.z) : 0.05;
    this.place(x, z, yaw); g.camera.pitch = -0.1;
  }

  // ------------------------------------------------------------------------------------------- every frame

  update(dt) {
    const g = this.g; this.t += dt;
    if (!g.paused && !g.worldfold?.on) for (let i = this.wait.length - 1; i >= 0; i--) { // while the valley is folded nothing else begins
      const w = this.wait[i]; w.t -= dt; if (w.t <= 0) { this.wait.splice(i, 1); w.f(); } }
    if (this.mode === 'title') { this.view(); this.light(dt); return; }
    if (g.paused) return;
    if (g.playing && !this.over) this.time += dt;
    if (this.job) { if (this.over || g.stopped || g.reversed || g.pl.down || (g.boss?.on && !(g.boss.hp > 0))) { this.job = null; this.soon(); } else if (this.job.next().done) this.job = null; } else if (winter.KEY[this.mode] && this.t - (this.keptAt || 0) > 15 && !g.pl.down) this.keep(true);
    // Now and then a few cinderlings come out of what still burns.
    if (this.mode === 'long' && this.out < 5 && !g.pl.down && !g.shadow?.on) {
      this.brood -= dt * (g.stopped ? 0 : 1);
      if (this.brood <= 0 && (g.foes?.count || 0) < (2 + this.out) * this.hard.pack) { const l = g.hearths.filter((h) => !h.out && !h.counted).sort((a, b) => Math.hypot(a.x - g.pl.x, a.z - g.pl.z) - Math.hypot(b.x - g.pl.x, b.z - g.pl.z)); if (l.length) this.pour(l[0], 3 + this.out * 1.6); this.brood = (25 - this.out * 2.5 + Math.random() * 6) * this.hard.gap; }
    }
    if (this.waitTree && g.ui.view === 'play') { this.waitTree = false; this.soon(); this.later(1.2, () => this.wake()); }
    if (this.mode === 'try') this.practice.update(dt);
    this.light(dt);
    if (g.shadow?.on) return; const near = (g.foes?.count || 0) > 0 || g.stats.broken > (this.heard || 0) + 14; if (near) this.busy = 9; this.heard = damp(this.heard || 0, g.stats.broken, 1.2, dt); this.busy = Math.max(0, (this.busy || 0) - dt);
    if (!this.over && !(g.boss?.on) && !(this.mode === 'long' && this.out >= 5) && !(this.mode === 'boss')) g.sound.score({ valley: 1, action: clamp01(this.busy / 4) });
    if (this.mode === 'boss' && !g.boss?.on && !this.over) g.sound.score({ valley: 0.6 });
  }

  // Gold in the afternoon, ember while the stove walks, night once winter has won.
  light(dt) {
    const g = this.g, hot = (g.boss?.on && !this.over) || (this.mode === 'boss' && !this.over) || (this.mode === 'long' && this.out >= 5 && !this.over) ? 1 : 0;
    this.mood = hot ? Math.min(1, this.mood + dt * 0.22) : Math.max(0, this.mood - dt * 0.3); this.night = this.over || (this.mode === 'free' && this.night > 0) ? Math.min(1, this.night + dt * 0.16) : 0;
    const k = this.night > 0 ? 2 + this.night : this.mood; if (Math.abs(k - this.moodNow) < 1e-4) return;
    this.moodNow = k; if (this.night > 0) setMood('ember', 'night', smooth(0, 1, this.night)); else setMood('gold', 'ember', smooth(0, 1, this.mood));
  }

  // The title: over the mage's shoulder and down into the valley, moving a little.
  view() {
    const g = this.g, p = g.pl, t = this.t, a = Math.sin(t * 0.09) * 0.07, H = g.world.H;
    const x = p.x - 1.8 + a * 7, z = p.z + 4.6 + Math.sin(t * 0.07) * 0.2, y = Math.max(heightAt(H, x, z) + 1.0, p.y + 2.4) + Math.sin(t * 0.11) * 0.07;
    g.eye(x, y, z, p.x - 2.4 + a * 20, p.y - 0.1 + Math.sin(t * 0.13) * 0.1, p.z - 18, 50);
    g.camera.snap(p); g.camera.y = p.y;
  }
}
// The order in which everything is laid out when nothing has to be earned.
const FREE = ['hands', 'cinder', 'hail', 'flurry', 'shock', 'hole', 'breath', 'glacier', 'keg', 'avalanche', 'frostfire', 'comet', 'heavy', 'moon', 'zero', 'rewind', 'worldfold'];

const load = () => { try { return JSON.parse(localStorage.getItem('snowball-mage.best')) || {}; } catch { return {}; } };
const save = (b) => { try { localStorage.setItem('snowball-mage.best', JSON.stringify(b)); } catch { /* private window */ } };
