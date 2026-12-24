// The game itself: loads everything, runs the loop, passes what the simulation says to whoever shows it.
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp } from '../core/util.js';
import { Physics } from '../physics/client.js';
import { Sound } from '../audio/sound.js';
import { loadGeometries, loadGltf } from '../render/assets.js';
import { Balls } from '../render/balls.js';
import { Blast } from '../render/blast.js';
import { Shells } from '../render/shell.js';
import { Blocks } from '../render/blocks.js';
import { Engine } from '../render/engine.js';
import { Fold } from '../render/fold.js';
import { Fx } from '../render/fx.js';
import { Icicles } from '../render/icicles.js';
import { later, U } from '../render/glsl.js';
import { AimLine } from '../render/aimline.js';
import { Particles } from '../render/particles.js';
import { bakeClouds, bakeMountains, bakeVolume, makeFarForest, makeMountains } from '../render/far.js';
import { makeSky, setMood } from '../render/sky.js';
import { Splats } from '../render/splats.js';
import { Stumps } from '../render/stumps.js';
import { makeFall, makeIce, setHearths, SnowMap, Terrain } from '../render/terrain.js';
import { tileArrays } from '../render/textures.js';
import { Winters } from '../render/winters.js';
import { Wrecks } from '../render/wreck.js';
import { MAT } from '../world/build.js';
import { buildWorld } from '../world/layout.js';
import { Boss } from './boss.js';
import { Camera } from './camera.js';
import { Deeds } from './deeds.js';
import { Foes } from './foes.js';
import { Echo } from './echo.js';
import { Flight } from './flight.js';
import { Impacts } from './impacts.js';
import { Input } from './input.js';
import { Leaps } from './leaps.js';
import { Lock } from './lock.js';
import { Mage } from './mage.js';
import { Memories } from './memories.js';
import { Moves } from './moves.js';
import { Portrait } from './portrait.js';
import { Powers } from './powers.js';
import { React } from './react.js';
import { Sight } from './sight.js';
import { Spells } from './spells.js';
import { Shadow } from './shadow.js';
import { Traces } from './traces.js';
import { Windows } from './windows.js';
import { Worldfold } from './worldfold.js';
import { Story } from './story.js';
import { Storm } from './storm.js';

export class Game {
  constructor(canvas, ui) {
    this.canvas = canvas; this.root = ui;
    this.input = new Input(canvas);
    this.time = 0; this.dt = 0;
    this.pl = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: 1, ride: 0, glide: 0, dash: 0, hp: 100, ice: 0, down: 0, dashes: 1, air: 0, id: 0, skate: 0, step: 0, carve: 0, wall: 0, wallA: 0, hook: 0, hx: 0, hy: 0, hz: 0, dive: 0, coat: 0, decoyT: 0, guard: 0, trick: 0, trickT: 0, decoy: 0, dx: 0, dy: 0, dz: 0 };
    this.move = { mx: 0, mz: 0, yaw: 0, sprint: 0, glide: 0, jump: 0, dash: 0, ride: 0, slow: 0, carry: 0 };
    this.clock = 0; this.running = false; this.speed = 0;
    this.beat = 17; // milliseconds between two pictures the screen asks for
    this.hold = 0; this.slowT = 0; this.slowTo = 1; this.white = 0; this.hurtK = 0; this.warmth = 0;
    this.stopped = false; this.reversed = false; this.late = 0;
    this.stats = { thrown: 0, broken: 0, rides: 0 };
    this.lamps = []; this.shakes = []; this.pits = [];
    this.playing = false;
    this.sound = new Sound();
  }

  async boot(step = () => {}) {
    const level = this.ui?.set.quality || 'high', e = (this.engine = new Engine(this.canvas, level));
    setMood('gold');
    const q = e.q;
    this.physics = new Physics();
    const ready = this.physics.init({ maxLoose: q.loose });
    const figures = Promise.all(['mage', 'cinderling', 'boss'].map((n) => loadGltf(`models/${n}.glb`)));
    const [kit, tiles] = await Promise.all([loadGeometries('models/kit.glb'), tileArrays(e.r, q.tile)]);
    step(0.3); performance.mark('files');
    let trees = new Map();
    try { trees = await loadGeometries('models/trees.glb'); } catch { console.warn('no trees yet'); }
    this.tiles = tiles; U.uTileN.value = tiles.N; U.uTileC.value = tiles.C;
    if (tiles.missing.length) console.warn('tiles missing:', tiles.missing.join(' '));
    const w = (this.world = buildWorld());
    this.snow = new SnowMap(e.r, q.snow);
    this.terrain = new Terrain(e.main, e.shadows, w);
    this.hearths = setHearths(w);
    for (const h of this.hearths) { h.top = chimney(w, h.s); h.peak = -99; for (let i = h.s.first; i < h.s.first + h.s.count; i++) h.peak = Math.max(h.peak, w.rest[i * 7 + 1]); }
    const vol = (this.vol = bakeVolume(e.r)), tick = () => new Promise((ok) => setTimeout(ok, 0));
    step(0.45);
    const clouds = await bakeClouds(e.r, vol, 4096, 1024, tick);
    step(0.6); performance.mark('clouds');
    const maps = bakeMountains(e.r, w.H);
    makeIce(e.main, this.terrain); makeFall(e.main, w.H); makeMountains(e.main, maps); makeSky(e.main, clouds);
    if (trees.size) makeFarForest(e.main, maps, e.r, ['pine_a_2', 'pine_b_2', 'pine_c_2'].map((k) => trees.get(k)));
    this.blocks = new Blocks(e.main, e.shadows, w, kit, trees); this.stumps = new Stumps(e, w, trees, this.blocks); this.aimLine = new AimLine(e);
    this.blocks.onTree = (i, s) => { this.stumps.set(i, s); if (s === 1) this.react?.treeDown(i); };
    this.parts = new Particles(e, w, kit, vol);
    this.fx = new Fx(e, vol, w.H, this.terrain.uH);
    this.balls = new Balls(e, vol);
    this.shells = new Shells(e, vol, this.terrain.uH); this.blast = new Blast(e, vol, this.terrain.uH, w.H);
    this.sight = new Sight(w, this.blocks); this.lock = new Lock(this);
    this.splats = new Splats(e, this.blocks);
    this.camera = new Camera(e.cam, this.sight, w.H);
    this.spells = new Spells(this);
    this.traces = new Traces(this);
    this.react = new React(this); this.impacts = new Impacts(this); this.flight = new Flight(this);
    const [mage, cinder, boss] = await figures; this.icicles = new Icicles(e, w.H, this.parts, this.sound);
    this.mage = new Mage(this, mage); this.moves = new Moves(this); this.echo = new Echo(this); this.leaps = new Leaps(this); this.mem = new Memories(this); this.powers = new Powers(this); this.deeds = new Deeds(this); this.portrait = new Portrait(this); this.foes = new Foes(this, cinder); this.wrecks = new Wrecks(this, cinder, this.foes.pool[0].a.parts.get('Cinderling_Body').material.uniforms); this.boss = new Boss(this, boss);
    this.story = new Story(this); this.storm = new Storm(this, vol);
    later(() => { this.fold = new Fold(this); this.winters = new Winters(this); this.windows = new Windows(this); this.worldfold = new Worldfold(this); }); later(() => { this.shadow = new Shadow(this, mage); }, true);
    this.sound.load();
    step(0.8); performance.mark('built');
    this.snow.warm(); await e.prepare();
    step(0.92); performance.mark('programs');
    await ready;
    performance.mark('physics');
    this.physics.onState = (m) => this.state(m);
    this.bind(); this.guard();
    this.ui?.apply();
    this.last = performance.now(); this.frame(this.last); e.warm();
    if (import.meta.env.DEV && !/Firefox/.test(navigator.userAgent)) while (!e.dark) { e.brew(true); await new Promise((ok) => setTimeout(ok, 0)); } // a test does not wait for it
    step(1); performance.mark('warm');
    this.last = performance.now();
    this.running = true; this.run();
  }

  // One picture after another. A screen that asks for more than 180 a second gets every second one: evenly spaced, and with
  // time to spare, so that whatever else the computer does in between is not seen as a hitch.
  run() {
    let was = 0, gaps = [];
    const loop = (t) => {
      if (!this.running) return; requestAnimationFrame(loop);
      if (was) gaps.push(t - was); was = t; if (gaps.length > 80) { gaps.sort((a, b) => a - b); const b = Math.max(2, gaps[20]); this.beat = b < this.beat ? b : Math.min(b, this.beat * 1.1); gaps = []; }
      const d = t - this.last; if (d < 5.4 && d > -50) return;
      this.frame(t);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------------------------------- controls

  bind() {
    const { input: i, spells: s } = this, on = i.on;
    on.left = () => this.playing && s.left(); on.leftup = () => s.leftUp();
    on.right = () => this.playing && s.right(); on.rightup = () => s.rightUp();
    on.wheel = (d) => this.playing && s.turn(d);
    on.middle = () => this.playing && this.powers.grab(); on.middleup = () => this.powers.let();
    on.key = (k, e) => {
      this.sound.wake();
      if (this.ui?.key(k, e)) return;
      if (!this.playing) return;
      const w = this.powers, t = TAPS[k]; if (t && w.tap(t)) return; // on a ball in the air the keys that steer turn the mage
      if (k === 'Space') this.move.jump = 1;
      else if (k === 'KeyR') w.grab();
      else if (k === 'KeyC') w.dive();
      else if (k === 'KeyX') w.leave();
      else if (k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyF') this.move.dash = 1; // F too: five quick taps on Shift bring up a Windows dialog
      else if (k === 'KeyE') { if (!this.shadow?.ask() && !s.mount()) this.move.ride = 1; }
      else if (k === 'KeyQ') s.right();
      else if (k === 'KeyG') s.great();
      else if (k === 'KeyM') { this.sound.muted = !this.sound.muted; }
      else { const n = SLOTS.indexOf(k); if (n >= 0) s.choose(n); }
    };
    on.keyup = (k) => { if (k === 'KeyQ' || k === 'KeyG') s.rightUp(); else if (k === 'KeyR') this.powers.let(); };
    on.unlock = () => this.ui?.unlocked();
  }

  // ------------------------------------------------------------------------------- losing the picture

  // A busy graphics card can throw away everything a page has drawn. The world itself lives on in the
  // simulation, so the game waits, paints it all again and goes on from the same moment.
  guard() {
    const c = this.canvas;
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); this.dark = true; this.losses = (this.losses || 0) + 1; this.input.release(); this.ui?.lost(true);
      clearTimeout(this.darkT); this.darkT = setTimeout(() => { if (this.dark) this.ui?.lost(true, true); }, 7000);
    });
    // three.js listens first and has its own house in order by now.
    c.addEventListener('webglcontextrestored', () => { this.repaint().catch((e) => { console.error(e); this.ui?.lost(true, true); }); });
  }

  async repaint() {
    const e = this.engine, r = e.r, tick = () => new Promise((ok) => setTimeout(ok, 0));
    // Twice means there is too little room for this quality.
    if (this.losses > 1 && e.level !== 'low') { e.level = e.level === 'high' ? 'medium' : 'low'; if (this.ui) this.ui.set.quality = e.level; }
    r.autoClear = true; e.setQuality(e.level);
    this.physics.send({ t: 'max', n: e.q.loose }); this.parts.quality = this.parts.dens = e.q.soft;
    await this.tiles.again();
    bakeVolume(r); await bakeClouds(r, this.vol, 4096, 1024, tick); bakeMountains(r, this.H0 || this.world.H);
    this.terrain.touched(); this.snow.again();
    await e.prepare(); e.warm();
    if (r.getContext().isContextLost()) return;
    clearTimeout(this.darkT); this.dark = false; this.last = performance.now(); e.avg = 0; e.slow = 0;
    this.ui?.lost(false);
  }

  // Another picture quality, while everything goes on.
  quality(level) { if (level === this.engine.level) return; this.engine.setQuality(level); this.engine.auto = 1; this.parts.quality = this.parts.dens = this.engine.q.soft; this.physics.send({ t: 'max', n: this.engine.q.loose }); }

  // -------------------------------------------------------------------------------- small shared things

  hitch(sec) { if (this.hold <= 0 && this.time - (this.lastHitch || -9) > 0.25) { this.hold = sec; this.lastHitch = this.time; } }
  slow(to, sec) { this.slowTo = to; this.slowT = sec; }
  // Several flashes in a row do not add up to a white picture: each one that follows is weaker.
  flash(k) { if (!(k > 0)) return; k *= this.flashK ?? 1; const seen = this.glare || 0; this.white = Math.max(this.white, k / (1 + seen * 2.4)); this.glare = Math.min(2, seen + k); }
  heat(k) { if (k > 0) this.warmth = Math.min(1, this.warmth + k * 0.5); }
  // The blow reaches the trees one after another and shakes the snow off them.
  trees(p, r) {
    for (let i = this.world.firstTree; i < this.world.firstRock; i++) {
      if (this.blocks.state[i] !== 0) continue;
      const d = Math.hypot(this.blocks.cur[i * 3] - p[0], this.blocks.cur[i * 3 + 2] - p[2]);
      if (d < r) this.shakes.push({ i, t: this.clock + d / 60 });
    }
  }

  state(m) {
    if (this.worldfold.flows) this.late += 1 / 60; m.clock += this.late; // the simulation's clock stands still in there, but what falls in the picture falls
    this.prev = this.cur || m; this.cur = m;
    this.blocks.apply(m); this.balls.state(m, this.reversed);
    this.parts.now = this.blast.now = m.clock; this.clock = m.clock;
    if (m.look.length) this.react.look(m.look);
    for (const e of m.ev) { if (e.e === 'spare') this.blocks.spare(e.i, e.m, e.s, e.h, e.g); }
    this.react.handle(m.ev);
    this.foes?.state(m); this.story?.state(m); this.boss?.state?.(m);
  }

  // Everything back to how it was.
  async restart() {
    await this.physics.reset();
    for (const k of ['worldfold', 'windows', 'winters', 'fold', 'shadow']) this[k].clear();
    this.blocks.reset(); this.stumps.clear(); this.react.falling.clear(); this.balls.clear(); this.shells.clear(); this.blast.clear(); this.impacts.reset(); this.icicles.clear(); this.wrecks.clear(); this.parts.clear(); this.fx.clear(); this.snow.clear(); this.splats.clear(); this.traces.reset(); this.react.reset(); this.react.shed = new Map(); this.spells.reset(); this.mage.fresh(); this.moves.fresh(); this.leaps.fresh(); this.powers.fresh(); this.deeds.fresh(); this.mem.tell();
    this.world.H.set(this.H0 || this.world.H); this.terrain.touched();
    this.prev = this.cur = null; this.late = 0; this.stopped = this.reversed = false; this.shakes.length = 0; this.pits = [];
    this.fx.fall.still = false; this.fx.fall.want = 0.5; this.fx.flakes.clear();
    for (const h of this.hearths) { h.out = h.counted = false; h.t0 = undefined; h.v.z = h.r; }
  }

  // ------------------------------------------------------------------------------------------ one frame

  frame(t) {
    if (this.dark || this.engine.rush) { this.last = t; this.sound.update(0.016, this.engine.cam); return; }
    const ms = t - this.last, begun = performance.now(); this.last = t;
    const dt = (this.dt = clamp(ms / 1000, 0, 0.05));
    this.time += dt;
    const { engine: e, input, camera, spells, pl } = this;
    this.H0 = this.H0 || this.world.H.slice();
    this.script?.();
    const ax = this.playing ? input.axis() : { x: 0, y: 0 }, [mx, my] = input.look();
    if (this.playing) camera.turn(mx, input.invert ? -my : my, input.sens);
    const y = camera.yaw + camera.turned, s = Math.sin(y), c = Math.cos(y), M = this.move, eye = e.cam.matrixWorld.elements;
    M.ex = eye[12]; M.ez = eye[14]; M.fx = -eye[8]; M.fz = -eye[10]; // where the picture is taken from, and which way
    M.mx = -s * ax.y + c * ax.x; M.mz = -c * ax.y - s * ax.x; M.yaw = y;
    M.sprint = this.playing && (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) && spells.charge <= 0 ? 1 : 0;
    M.glide = this.playing && input.keys.has('Space') ? 1 : 0; M.slow = spells.charge > 0 || this.shadow?.deep ? 1 : 0; this.shadow?.hold(M); if (this.worldfold.holds) M.mx = M.mz = M.glide = M.sprint = 0; M.carry = spells.carry.on ? 0.35 + 0.65 * spells.carry.on.heavy : 0;

    // Blows hold the world still for an instant; big moments stretch it.
    let rate = 1;
    if (this.hold > 0) { this.hold -= dt; rate = 0.04; } else if (this.slowT > 0) { this.slowT -= dt; rate = lerp(this.slowTo, 1, clamp01(1 - this.slowT / 0.35)); }
    if (this.paused) rate = 0;
    this.rate = rate;
    const a = rate > 0 ? this.physics.update(dt * rate, M) : this.lastA || 0;
    this.lastA = a;
    if (this.cur) {
      const p = this.prev.pl, q = this.cur.pl, far = Math.hypot(p[0] - q[0], p[2] - q[2]) > 5;
      const k = far ? 1 : a;
      pl.x = lerp(p[0], q[0], k); pl.y = lerp(p[1], q[1], k); pl.z = lerp(p[2], q[2], k); pl.vx = q[3]; pl.vy = q[4]; pl.vz = q[5];
      pl.ground = q[6]; pl.ride = q[7] ? lerp(p[7] || q[7], q[7], k) : 0; pl.glide = q[8]; pl.dash = q[9]; pl.hp = q[10]; pl.ice = q[11]; pl.down = q[12]; pl.dashes = q[13]; pl.air = q[14]; pl.id = q[15]; pl.skate = q[16]; pl.step = q[17]; pl.carve = lerp(p[18], q[18], k);
      pl.wall = q[19]; pl.wallA = q[20]; pl.hook = q[21]; const h = p[21] === q[21] ? k : 1; pl.hx = lerp(p[22], q[22], h); pl.hy = lerp(p[23], q[23], h); pl.hz = lerp(p[24], q[24], h); pl.dive = q[25]; pl.coat = q[26]; pl.decoyT = q[27]; pl.guard = q[28]; pl.trick = q[29]; pl.trickT = p[29] === q[29] && p[30] <= q[30] ? lerp(p[30], q[30], k) : q[30]; pl.decoy = q[31]; pl.dx = q[32]; pl.dy = q[33]; pl.dz = q[34];
      this.clock = lerp(this.prev.clock, this.cur.clock, a);
      this.speed = Math.hypot(pl.vx, pl.vz);
    }
    const now = this.parts.now = this.clock;
    if (!this.paused) spells.update(dt);
    if (this.shakes.length) this.shakes = this.shakes.filter((q) => { if (q.t > now) return true; this.react.dropSnow(q.i); return false; });
    U.uAlpha.value = a; U.uTime.value = this.time;
    this.portrait?.update(dt);
    if (!this.fly && !(this.paused && this.worldfold.on)) camera.update(dt, { // in the fold the eye is led, and nobody leads it while the game is held
      x: pl.x, y: pl.y, z: pl.z, ride: pl.ride, charge: spells.flying ? spells.flying.r : Math.max(spells.charge, spells.carry.r, spells.forge.on ? spells.forge.lift : 0, this.echo?.room || 0), speed: this.speed, sprint: M.sprint && this.speed > 7, down: pl.down, dash: pl.dash, skate: pl.skate, keep: pl.dive ? 42 : pl.hook && pl.hook !== 3 ? 22 : 0, pull: pl.hook === 2 || pl.hook === 4, aside: this.shadow?.solid ? 0.42 : 0, lean: (this.mage?.roll || 0) + (this.powers?.tilt || 0) });

    U.uSee.value.set(pl.x, pl.y + 1.15, pl.z, this.fly || (!this.portrait?.on && (camera.free || camera.mix > 0.02)) ? 0 : 1);

    if (e.asks && (!this.playing || this.ui?.view !== 'play' || spells.know.has('worldfold') || spells.ripe())) e.brew(!this.playing || !spells.know.has('worldfold')); e.begin(); // whoever cannot throw it yet does not pay for it while playing
    const cp = e.cam.position, L = this.lamps;
    L.length = 0;
    this.powers?.before(dt * rate, L); this.echo?.update(dt * rate, L);
    this.balls.update(a, cp, dt);
    this.portrait?.light(L); this.mage?.update(this.portrait?.on ? dt : dt * rate, L); this.moves?.update(dt * rate); this.powers?.update(dt * rate, L); this.leaps?.update(dt * rate); this.deeds?.update(dt * rate);
    this.foes?.update(dt, L);
    this.boss?.update(dt, L);
    this.story?.update(dt, L); this.icicles.update(now); this.wrecks.update(this.paused || this.stopped ? 0 : dt * rate);
    if (!this.paused) { const w = dt * rate; this.windows.update(w, L); this.shadow.update(w, L); this.worldfold.update(w, L); this.winters.update(w, L); this.fold.update(w); }
    this.impacts.update(L); this.react.update(dt, L); this.traces.update(this.paused ? 0 : dt * rate); this.splats.update(now);
    this.fx.flakes.update(this.paused ? 0 : dt, pl, this.stopped ? 0.15 : 1);
    const G = this.aims || (this.aims = []); G.length = 0;
    if (spells.mark) G.push({ k: 'aim', x: spells.mark[0], z: spells.mark[2], r: spells.markR, f: -1, c: spells.casting === 'moon' ? VIOLET : EMBER });
    if (spells.carry.mark) G.push(spells.carry.mark);
    for (const q of this.react.sky) G.push({ k: q, x: q.p[0], z: q.p[2], r: q.r * (q.k === 6 ? 2.6 : 3.4), f: clamp01((now - q.t) / q.life), c: q.k === 6 ? VIOLET : EMBER });
    if (this.boss?.on) for (const m of this.boss.marks) G.push({ k: m, x: m.x, z: m.z, r: m.r, f: clamp01(m.on ? m.on() : m.t / m.T), c: m.hot ? HOT : EMBER });
    this.shadow?.signs(G);
    this.fx.marks.show(G, dt);
    this.stumps.update(); this.shells.update(now); this.blast.update(now);
    this.fx.update(dt, now, e.cam, L);
    this.storm.update(dt * rate);
    this.parts.update(now);

    this.white = damp(this.white, 0, 5, dt); this.glare = damp(this.glare || 0, 0, 0.7, dt); this.hurtK = damp(this.hurtK, 0, 3.2, dt); this.warmth = Math.max(0, this.warmth - dt * 0.07);
    const u = e.post.u, shade = this.react.shade || 0;
    u.uGrade.value.x = U.uMood.value.x * (1 - shade * 0.45) * (1 - (this.worldfold.dim || 0)); u.uWhite.value = this.white > 0.003 ? this.white : 0;
    u.uHurt.value = clamp01(this.hurtK + (pl.hp < 30 && !pl.down ? (0.35 + 0.12 * Math.sin(this.time * 5)) * (1 - pl.hp / 30) : 0));
    this.ui?.update(dt);
    this.sound.hold(!!this.paused); this.sound.update(dt, e.cam);

    this.terrain.follow(cp.x, cp.z);
    e.aimShadows(cp.x, pl.y, cp.z, this.near || 52);
    this.blocks.cull(cp, e.planes, e.c0.box, e.c1.box, e.q.lod, dt);
    this.snow.follow(cp.x, cp.z); this.snow.flush();
    e.render(this.parts.soft.live || this.fx.booms.length > 0);
    const less = e.pace(ms, performance.now() - begun, this.beat, this.paused || !this.playing, document.hidden);
    if (less) { this.quality(less); e.auto = 0.8; if (this.ui) this.ui.set.quality = less; }
  }

  // Saves a picture (development only): name, [eye], [look], field of view, frames to let pass first.
  async shot(name, eye, look, fov = 60, o = {}) {
    const e = this.engine, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    while (!this.running) await wait(50);
    if (eye) this.eye(...eye, ...look, fov);
    const keep = e.size;
    e.force = o.size || [1600, 900];
    for (let i = 0; i < (o.frames ?? 2); i++) { this.frame(this.last + 16.7); await wait(o.gap ?? 4); }
    this.frame(this.last + 16.7);
    const b = await new Promise((ok) => e.canvas.toBlob(ok, 'image/jpeg', 0.92));
    e.force = null; e.size = keep;
    await fetch('/__shot?name=' + name, { method: 'POST', body: b });
    return name;
  }

  // Runs the game by itself for a while, however slow the machine is, and takes pictures on the way.
  async film(name, sec, every, eye, look, fov = 60, size = [960, 540]) {
    const e = this.engine, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), n = Math.round(sec * 60), out = [];
    this.running = false; await wait(30); const goes = typeof eye === 'function'; // an eye that travels: eye(seconds) gives [eye, look]
    if (eye && !goes) this.eye(...eye, ...look, fov);
    e.force = size;
    for (let i = 0, k = 0; i <= n; i++) {
      if (goes) { const [a, b] = eye(i / 60); this.eye(...a, ...b, fov); }
      const got = this.physics.got; this.frame(this.last + 16.7);
      const pic = i % every === 0 ? new Promise((ok) => e.canvas.toBlob(ok, 'image/jpeg', 0.9)) : null;
      for (let w = 0; w < 60 && this.physics.got === got && !this.paused; w++) await wait(2);
      if (pic) { const f = `${name}_${String(k++).padStart(2, '0')}`; await fetch('/__shot?name=' + f, { method: 'POST', body: await pic }); out.push(f); }
    }
    e.force = null; this.running = true; this.last = performance.now(); this.run();
    return out;
  }

  // For looking around while building: puts the eye somewhere.
  eye(x, y, z, lx, ly, lz, fov = 60) {
    this.fly = true;
    const c = this.engine.cam;
    c.position.set(x, y, z); c.lookAt(lx, ly, lz); c.fov = fov;
    return THREE.REVISION;
  }
}

const EMBER = [1.5, 0.3, 0.03], HOT = [2.1, 0.95, 0.2], VIOLET = [0.62, 0.42, 1.5];
const TAPS = { KeyW: 1, ArrowUp: 1, KeyS: 2, ArrowDown: 2, KeyA: 3, ArrowLeft: 3, KeyD: 4, ArrowRight: 4, ShiftLeft: 5, ShiftRight: 5 }; // tricks
const SLOTS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight'];

// The top of the brick chimney, if the house has one.
function chimney(w, s) {
  let best = -1e9, at = null;
  for (let i = s.first; i < s.first + s.count; i++) if (w.mat[i] === MAT.brick && w.rest[i * 7 + 1] > best) { best = w.rest[i * 7 + 1]; at = [w.rest[i * 7], best + 0.5, w.rest[i * 7 + 2]]; }
  return at;
}
