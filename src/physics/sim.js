// The whole physical world: buildings that hold together until they cannot, snowballs that roll and
// grow, frost, fire, gravity, stopped time, time run backwards, the mage's body and the cinderlings.
// Runs inside a worker in the game and straight in Node for the checks.
import { clamp, clamp01, lerp, quatMul, quatRot, rng, smooth, TAU } from '../core/util.js';
import { MAT, MATS, SHAPE } from '../world/build.js';
import { carveCrater, craterReach, FALL, floorAt, GRID, groundAt, HALF, heightAt, LAKE, overLake, putGround, SITES, streamDistance, streamX, STORM } from '../world/height.js';
import { breakOf, buildWorld } from '../world/layout.js';
import { HARD, packOf } from '../game/hard.js';
import { DRIFT, fallOf, HOVER } from '../game/throw.js';
import { buildGraph, groups, overbalanced, solveSupport } from './graph.js';
import { Skills } from './skills.js';
import { ALL, B, DT, grp, T_BALL, T_BOSS, T_DECOY, T_FOE, T_GROUND, T_PLAYER } from './tags.js';

const sizeOf = (r) => clamp((r - 0.6) / 1.7, 0, 1); // how large a carried snowball is, 0…1
const MOUTH = 4; // which of the stove's spheres sits in his door

export { DT };
export const ST = { HELD: 0, LOOSE: 1, CHUNK: 2, STUCK: 3, GONE: 4, SPARE: 6, GHOST: 7, ICE: 8 };
export const BLOCK_STRIDE = 9;   // index, position, rotation, state
export const LOOK_STRIDE = 6;    // index, frost, heat, char, scale, time it began
export const BALL_STRIDE = 16;   // id, position, rotation, radius, velocity, kind, state, glow, stuck
export const FOE_STRIDE = 10;    // id, position, yaw, state, time in state, health, speed, tilt
export const KIND = { snow: 0, ice: 1, fire: 2, shock: 3, frostfire: 4, hole: 5, moon: 6, comet: 7, ember: 8, glacier: 9, zero: 10, fold: 12 };
// Spin like that of a bullet, round the way it flies.
const bore = (x, y, z, w) => { const l = Math.hypot(x, y, z) || 1; return { x: (x / l) * w, y: (y / l) * w, z: (z / l) * w }; };
const BURSTS = new Set([KIND.fire, KIND.shock, KIND.frostfire, KIND.hole, KIND.glacier, KIND.zero, KIND.fold]); // these do what they do the moment they touch something

const HIST_EVERY = 3, HIST_LEN = 200;            // ten seconds of memory
const STEP = 0.24;                               // seconds a snow step lasts
const HALT = 0.24;                               // seconds in which a throw comes to rest while time stands still
const ROUND = (s) => (s >= 32 && s < 40) || s === SHAPE.drum || s === SHAPE.wheel || s === SHAPE.hat || s === SHAPE.bell; // these stand on a rim
const CH = 8, CS = 48;                           // ground collider: 8 x 8 tiles of 48 cells
const FLAMMABLE = new Set([MAT.timber, MAT.plank, MAT.door, MAT.hay, MAT.cloth]);
const FRAGILE = new Set([MAT.glass, MAT.ice, MAT.snow]);

export class Sim {
  constructor(R, opts = {}) {
    this.R = R;
    this.maxLoose = opts.maxLoose || 900; this.hard = HARD[1]; this.pack = packOf(HARD[1], 0);
    const w = (this.w = buildWorld());
    this.g = buildGraph(w);
    this.H0 = w.H.slice();
    this.H = w.H;
    const n = (this.n = w.count);
    this.st = new Uint8Array(n);
    this.pos = new Float32Array(n * 7);
    this.loc = new Float32Array(n * 7);
    this.vol = new Float32Array(n);
    this.big = new Float32Array(n);
    this.frost = new Float32Array(n); this.heat = new Float32Array(n); this.char = new Float32Array(n);
    this.scale = new Float32Array(n); this.since = new Float32Array(n);
    this.paid = new Uint8Array(n); this.wear = new Float32Array(n);
    this.restT = new Float32Array(n); this.relT = new Float32Array(n);
    this.sent = new Uint8Array(n); this.lookDirty = new Uint8Array(n);
    this.alive = new Uint8Array(n);
    this.body = new Array(n).fill(null); this.col = new Array(n).fill(null); this.owner = new Array(n).fill(null);
    this.looseAt = new Int32Array(n).fill(-1); this.buried = new Uint8Array(n); this.fit = new Float32Array(n * 3); this.grown = new Float32Array(n); this.foot = [0, 0, 0]; this.away = [0, 1, 0]; this.corner = new Float64Array(32); this.S = new Float32Array(GRID * GRID);
    for (let i = 0; i < n; i++) {
      const a = w.half[i * 3], b = w.half[i * 3 + 1], c = w.half[i * 3 + 2];
      this.vol[i] = 8 * a * b * c;
      this.big[i] = Math.max(a, b, c);
    }
    this.ownerOf = new Int32Array(n).fill(-1);
    // Blocks by place, for blasts.
    this.cells = new Map();
    for (let i = 0; i < w.firstExtra; i++) {
      const k = cellKey(w.rest[i * 7], w.rest[i * 7 + 1], w.rest[i * 7 + 2]);
      let l = this.cells.get(k);
      if (!l) this.cells.set(k, (l = []));
      l.push(i);
    }
    this.outB = new Float32Array(n * BLOCK_STRIDE);
    this.outL = new Float32Array(n * LOOK_STRIDE);
    this.q3 = { x: 0, y: 0, z: 0 }; this.q4 = { x: 0, y: 0, z: 0, w: 1 };
    this.v3 = { x: 0, y: 0, z: 0 }; this.a3 = { x: 0, y: 0, z: 0 };
    this.input = { mx: 0, mz: 0, yaw: 0, sprint: 0, glide: 0, jump: 0, dash: 0, ride: 0, slow: 0, carry: 0 };
    this.reset();
  }

  // ------------------------------------------------------------------------------------------- set up

  reset() {
    const { R, w } = this;
    if (this.world) { this.events.free(); this.world.free(); }
    this.world = new R.World({ x: 0, y: -13, z: 0 });
    // The library goes through every collider after every step, in case a soft body has made new ones, and
    // again whenever a body leaves. There are thousands of them here and nothing soft.
    this.world.mapNewSoftBodies = () => {};
    this.world.colliders.unmapRemovedColliders = () => {};
    this.world.timestep = DT;
    this.world.numSolverIterations = 4;
    this.events = new R.EventQueue(true);
    this.H.set(this.H0);
    this.r = rng(99);
    this.time = 0; this.n60 = 0;
    this.tags = new Map();
    this.loose = []; this.chunks = []; this.balls = []; this.shots = []; this.foes = []; this.wells = []; this.fires = new Map();
    this.spread = []; this.fuses = []; this.chain = []; this.rains = [];
    this.patches = []; this.rime = null;
    this.boss = null; this.tug = null; this.stopT = 0; this.back = null; this.nextId = 1; this.lost = 0; this.fold = null;
    this.dirty = new Map(); this.ev = [];
    this.hist = new Array(HIST_LEN).fill(null); this.histN = 0; this.goneLog = []; this.dug = [];
    this.structState = w.structs.map((s) => ({ total: s.count, down: 0, out: false, weak: 1 }));
    this.freeSpare = []; this.stumps = new Map(); this.boulders = []; this.short = []; this.shortK = 0;
    for (let i = w.count - 1; i >= w.firstExtra; i--) this.freeSpare.push(i);
    this.pos.set(w.rest);
    this.st.fill(ST.HELD); this.st.fill(ST.SPARE, w.firstExtra);
    this.alive.fill(1); this.alive.fill(0, w.firstExtra);
    this.frost.fill(0); this.heat.fill(0); this.char.fill(0); this.scale.fill(1); this.scale.fill(0, w.firstExtra);
    this.since.fill(0); this.relT.fill(-1); this.looseAt.fill(-1); this.paid.fill(0); this.wear.fill(0);
    this.body.fill(null); this.col.fill(null); this.owner.fill(null); this.lookDirty.fill(0);
    this.sent.fill(1); this.buried.fill(0);

    this.tiles = new Array(CH * CH).fill(null);
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) this.groundTile(i, j);
    // Ice on the lake and the stream.
    const ice = (x, z, hx, hz, yaw = 0) => {
      const c = this.world.createCollider(R.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(x, LAKE.level - 0.5, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setFriction(0.25).setCollisionGroups(grp(B.ground)));
      this.tags.set(c.handle, T_GROUND + 1);
    };
    ice(LAKE.x, LAKE.z, LAKE.rx + 1.5, LAKE.rz + 1.5);
    for (let z = -14; z < FALL.z + 4; z += 5) ice(streamX(z), z, 6.4, 3.0, Math.atan2(streamX(z + 2.5) - streamX(z - 2.5), 5));
    for (let i = 0; i < w.firstExtra; i++) this.holdBlock(i);

    const p = (this.pl = {
      x: SITES.start.x, y: 0, z: SITES.start.z, vx: 0, vy: 0, vz: 0, ground: true, air: 0, jumps: 0, dash: 0, dashes: 1, dashCd: 0,
      dx: 0, dz: 0, ride: null, hp: 100, inv: 0, down: false, ice: false, glide: false, lift: 0, step: 0, near: 0, safe: -9, high: false, skate: false, skid: false, carve: 0,
      up: { speed: 1, dashes: 1, glide: 0, heal: 0 },
    });
    p.y = heightAt(this.H, p.x, p.z) + 0.05;
    this.ctl = this.world.createCharacterController(0.03);
    this.ctl.setUp({ x: 0, y: 1, z: 0 });
    this.ctl.setMaxSlopeClimbAngle(1.15);
    this.ctl.setMinSlopeSlideAngle(1.2);
    this.ctl.enableAutostep(0.6, 0.2, true);
    this.legs = [new R.Ball(0.3), new R.Capsule(0.5, 0.31), { x: 0, y: 0, z: 0, w: 1 }];
    this.ctl.enableSnapToGround(0.45);
    p.body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y + 0.86, p.z));
    p.col = this.world.createCollider(R.ColliderDesc.capsule(0.47, 0.36).setCollisionGroups(grp(B.player, B.ground | B.held | B.ball | B.foe | B.boss | B.chunk | B.tree | B.loose)), p.body);
    this.tags.set(p.col.handle, T_PLAYER);
    if (this.skills) this.skills.reset(); else this.skills = new Skills(this);
  }

  groundTile(ci, cj) {
    const H = this.H, n = CS + 1, h = new Float32Array(n * n);
    const at = (i, j) => H[clamp(j, 0, GRID - 1) * GRID + clamp(i, 0, GRID - 1)], S = this.S;
    for (let a = 0; a < n; a++) {
      const gi = ci * CS + a;
      for (let b = 0; b < n; b++) {
        const gj = cj * CS + b;
        S[gj * GRID + gi] = h[a * n + b] = (16 * at(gi, gj) + 4 * (at(gi - 1, gj) + at(gi + 1, gj) + at(gi, gj - 1) + at(gi, gj + 1))
          + at(gi - 1, gj - 1) + at(gi + 1, gj - 1) + at(gi - 1, gj + 1) + at(gi + 1, gj + 1)) / 36;
      }
    }
    const k = cj * CH + ci;
    if (this.tiles[k]) { this.tags.delete(this.tiles[k].handle); this.world.removeCollider(this.tiles[k], true); }
    const c = this.world.createCollider(this.R.ColliderDesc.heightfield(CS, CS, h, { x: CS, y: 1, z: CS })
      .setTranslation(-HALF + (ci + 0.5) * CS, 0, -HALF + (cj + 0.5) * CS).setFriction(0.85).setCollisionGroups(grp(B.ground)));
    this.tags.set(c.handle, T_GROUND);
    this.tiles[k] = c;
  }

  // full: at its own size, not at the smaller one it has inside a wall (stretch).
  shapeOf(i, full = false) {
    const { R, w } = this, s = w.shape[i], f = this.g.shrink[i], own = (h) => h * (full && h * (0.97 - f) > 0.04 ? 0.97 : f), F = this.fit, o = i * 3;
    let a = own(w.half[o]), b = own(w.half[o + 1]), c = own(w.half[o + 2]); const is = (x, y, z, d) => { F[o] = x; F[o + 1] = y; F[o + 2] = z; return d; };
    if (ROUND(s)) return is(a, b, a, R.ColliderDesc.cylinder(b, a));
    if (s >= 40) { a *= 0.82; b *= 0.82; c *= 0.82; return is(a, b, c, R.ColliderDesc.cuboid(a, b, c)); }
    if (s === SHAPE.ball || s === SHAPE.carrot) { a = Math.min(a, b, c); return is(a, a, a, R.ColliderDesc.ball(a)); }
    a = Math.max(a * w.phys[i], 0.03); b = Math.max(b, 0.025); c = Math.max(c, 0.025);
    return is(a, b, c, R.ColliderDesc.cuboid(a, b, c));
  }

  holdBlock(i) {
    if (this.stumps?.has(i)) this.unstump(i);
    const o = i * 7, p = this.w.rest, s = this.w.shape[i];
    const d = this.shapeOf(i).setTranslation(p[o], p[o + 1], p[o + 2]).setRotation({ x: p[o + 3], y: p[o + 4], z: p[o + 5], w: p[o + 6] })
      .setFriction(0.7).setCollisionGroups(grp(s >= 32 && s < 40 ? B.tree : B.held));
    const c = this.world.createCollider(d);
    this.tags.set(c.handle, i);
    this.col[i] = c;
    this.st[i] = ST.HELD;
    this.alive[i] = i < this.w.nBlocks ? 1 : 0;
    for (let k = 0; k < 7; k++) this.pos[o + k] = p[o + k];
    this.sent[i] = 1;
  }

  // The valley the way it was left: pits in the ground, pieces where they lay, fires that are out. Nothing of it is news.
  load(c) {
    for (const [x, z, r, d, s] of c.pits) carveCrater(this.H, x, z, r, d, s);
    if (c.pits.length) for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) this.groundTile(i, j);
    const S = new Int16Array(c.at.buffer, c.at.byteOffset, c.at.length), p = this.pos;
    const off = (i) => { const s = this.w.struct[i]; this.dropCollider(i); this.alive[i] = 0; this.paid[i] = 1; this.relT[i] = this.time; if (this.w.shape[i] >= 32 && this.w.shape[i] < 40) this.stump(i); if (s >= 0) this.structState[s].down++; };
    for (const i of c.gone) if (this.st[i] === ST.HELD) { off(i); this.st[i] = ST.GONE; this.sent[i] = 1; }
    for (let k = 0; k < c.at.length; k += 8) {
      const i = c.at[k] & 0x7fff, o = i * 7; if (this.st[i] !== ST.HELD) continue;
      const q = [S[k + 4], S[k + 5], S[k + 6], S[k + 7]], l = Math.hypot(...q); if (!l) continue;
      off(i); for (let n = 0; n < 3; n++) p[o + n] = S[k + 1 + n] / 100; for (let n = 0; n < 4; n++) p[o + 3 + n] = q[n] / l;
      this.makeLoose(i, 0, 0, 0, 0, true); if (c.at[k] < 0x8000) this.body[i].sleep(); // the others were still falling
    }
    for (const i of c.black) { this.char[i] = 1; this.lookDirty[i] = 1; }
    this.w.structs.forEach((s, k) => { if (c.out.includes(s.name)) { this.structState[k].out = true; this.structState[k].weak = 0.34; } if (this.structState[k].down) this.dirty.set(k, this.time); }); // and so were whole walls, perhaps
  }

  dropCollider(i) {
    if (this.col[i]) { this.tags.delete(this.col[i].handle); this.world.removeCollider(this.col[i], false); this.col[i] = null; }
  }

  // ------------------------------------------------------------------------------- blocks coming loose

  markDown(i) {
    if (this.st[i] !== ST.HELD) return;
    this.relT[i] = this.time;
    this.alive[i] = 0;
    const s = this.w.struct[i];
    if (s >= 0) {
      this.structState[s].down++;
      this.dirty.set(s, this.time);
      const t = this.tally || (this.tally = new Map());
      let e = t.get(s);
      if (!e) t.set(s, (e = { n: 0, pay: 0, x: 0, y: 0, z: 0 }));
      e.n++; e.pay += this.paid[i] ? 0.15 : 1;
      this.paid[i] = 1;
      e.x += this.pos[i * 7]; e.y += this.pos[i * 7 + 1]; e.z += this.pos[i * 7 + 2];
    }
  }

  // Takes a block out of whatever holds it and makes it a body of its own.
  release(i, vx = 0, vy = 0, vz = 0, spin = 2) {
    const st = this.st[i];
    if (st === ST.LOOSE) { const b = this.body[i]; if (b) b.setLinvel({ x: vx, y: vy, z: vz }, true); return true; }
    if (st === ST.GONE || st === ST.SPARE || st === ST.GHOST) return false;
    if (this.loose.length > this.maxLoose + 260 && this.big[i] < 0.55) { this.markDown(i); this.leave(i); this.vanish(i, 'crumble', Math.hypot(vx, vy, vz)); return false; }
    this.markDown(i);
    this.leave(i);
    this.makeLoose(i, vx, vy, vz, spin);
    return true;
  }

  leave(i) {
    const o = this.owner[i];
    if (this.st[i] === ST.HELD && this.w.shape[i] >= 32 && this.w.shape[i] < 40) this.stump(i);
    if (this.st[i] === ST.CHUNK && o) { const k = o.ids.indexOf(i); if (k >= 0) { o.ids[k] = o.ids[o.ids.length - 1]; o.ids.pop(); } }
    else if (this.st[i] === ST.STUCK && o) { const k = o.stuck.indexOf(i); if (k >= 0) o.stuck.splice(k, 1); }
    else if (this.st[i] === ST.LOOSE) this.unlist(i);
    this.owner[i] = null;
    this.dropCollider(i);
    if (this.body[i]) { this.world.removeRigidBody(this.body[i]); this.body[i] = null; }
  }

  makeLoose(i, vx, vy, vz, spin = 2, full = false) {
    const { R, w } = this, o = i * 7, p = this.pos, r = this.r;
    const tree = w.shape[i] >= 32 && w.shape[i] < 40, ball = w.shape[i] === SHAPE.ball || w.shape[i] === SHAPE.carrot;
    const small = this.big[i] < 0.52 && !tree;
    const d = R.RigidBodyDesc.dynamic().setTranslation(p[o], p[o + 1], p[o + 2]).setRotation({ x: p[o + 3], y: p[o + 4], z: p[o + 5], w: p[o + 6] })
      .setLinvel(vx, vy, vz).setAngvel({ x: (r() - 0.5) * spin, y: (r() - 0.5) * spin, z: (r() - 0.5) * spin }).setLinearDamping(0.05).setAngularDamping(ball ? 1.6 : tree ? 0.5 : 0.25);
    const b = this.world.createRigidBody(d);
    const c = this.world.createCollider(this.shapeOf(i, full).setDensity(MATS[w.mat[i]].dens).setFriction(0.75).setRestitution(0.06)
      .setCollisionGroups(grp(small ? B.small : B.loose, ALL)).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(30 + this.g.mass[i] * 160), b);
    this.tags.set(c.handle, i);
    if (tree) {
      const h = w.half[i * 3 + 1];
      for (const [y, q] of [[-0.35, 1.15], [0.1, 0.95], [0.5, 0.6]]) {
        const e = this.world.createCollider(R.ColliderDesc.ball(q * h * 0.24).setTranslation(0, y * h, 0).setDensity(0.02).setFriction(0.9).setCollisionGroups(grp(B.small, B.ground | B.held)), b);
        this.tags.set(e.handle, i);
      }
      b.setAdditionalMass(0.5, true);
    }
    this.body[i] = b; this.col[i] = c; this.grown[i] = full ? Math.min(this.grown[i], this.time) : 1e9; if (!full && w.shape[i] < 32 && this.big[i] * (0.97 - this.g.shrink[i]) > 0.05) this.short.push({ i, b, t: this.time + 0.1, n: 0, long: false });
    this.st[i] = ST.LOOSE; this.restT[i] = 0; this.owner[i] = null;
    this.looseAt[i] = this.loose.length;
    this.loose.push(i);
    this.sent[i] = 1;
    if (this.stopT > 0) this.pause(b, { i });
  }

  // What stays in the ground of a tree. Nothing collides with it but those who walk; a big ball rolls right over and crushes it.
  stump(i) {
    if (this.stumps.has(i)) return; const t = this.w.trees[i - this.w.firstTree], y = floorAt(this.H, t.x, t.z) - 0.12; if (y < t.y - 0.4) return;
    const h = breakOf(this.w.seed[i]) * t.s * 0.5, c = this.world.createCollider(this.R.ColliderDesc.cylinder(h, 0.25 * t.s).setTranslation(t.x, y + h, t.z).setFriction(0.7).setCollisionGroups(grp(B.tree, B.player | B.foe | B.small | B.loose)));
    this.tags.set(c.handle, T_GROUND); this.stumps.set(i, c);
  }
  unstump(i, how) { const c = this.stumps.get(i); if (!c) return; this.tags.delete(c.handle); this.world.removeCollider(c, false); this.stumps.delete(i); if (how) { const t = this.w.trees[i - this.w.firstTree]; this.ev.push({ e: 'stumpGone', i, p: [t.x, t.y, t.z] }); } }

  unlist(i) {
    const k = this.looseAt[i];
    if (k < 0) return;
    const last = this.loose.pop();
    if (last !== i) { this.loose[k] = last; this.looseAt[last] = k; }
    this.looseAt[i] = -1;
  }

  // The block is destroyed: turned to dust, ash, shards.
  vanish(i, how, v = 0) {
    if (this.st[i] === ST.GONE || this.st[i] === ST.SPARE) return;
    if (this.st[i] === ST.HELD) this.markDown(i);
    this.leave(i);
    this.goneLog.push({ i, t: this.time });
    this.st[i] = i >= this.w.firstExtra ? ST.SPARE : ST.GONE;
    if (i >= this.w.firstExtra) this.freeSpare.push(i);
    this.sent[i] = 1;
    this.fires.delete(i);
    const o = i * 7;
    this.ev.push({ e: how, i, p: [this.pos[o], this.pos[o + 1], this.pos[o + 2]], q: [this.pos[o + 3], this.pos[o + 4], this.pos[o + 5], this.pos[o + 6]], h: [this.w.half[i * 3], this.w.half[i * 3 + 1], this.w.half[i * 3 + 2]], m: this.w.mat[i], v });
  }

  // Several blocks that still hold each other fall as one piece.
  makeChunk(ids, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0) {
    const { R, w, g } = this;
    if (ids.length === 1) { const i = ids[0]; if (this.st[i] === ST.HELD) this.markDown(i); this.leave(i); this.makeLoose(i, vx, vy, vz, 1.2); return null; }
    let m = 0, cx = 0, cy = 0, cz = 0;
    for (const i of ids) { const q = g.mass[i]; m += q; cx += this.pos[i * 7] * q; cy += this.pos[i * 7 + 1] * q; cz += this.pos[i * 7 + 2] * q; }
    cx /= m; cy /= m; cz /= m;
    const b = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx, cy, cz).setLinvel(vx, vy, vz).setAngvel({ x: wx, y: wy, z: wz }).setLinearDamping(0.02).setAngularDamping(0.12));
    const c = { id: this.nextId++, body: b, ids: ids.slice(), born: this.time, cool: this.time + 0.12, m, vx, vy, vz, wx, wy, wz, x: cx, y: cy, z: cz, hit: null, still: 0 };
    for (const i of ids) {
      if (this.st[i] === ST.HELD) this.markDown(i);
      this.leave(i);
      const o = i * 7;
      this.loc[o] = this.pos[o] - cx; this.loc[o + 1] = this.pos[o + 1] - cy; this.loc[o + 2] = this.pos[o + 2] - cz;
      for (let k = 3; k < 7; k++) this.loc[o + k] = this.pos[o + k];
      const e = this.world.createCollider(this.shapeOf(i).setTranslation(this.loc[o], this.loc[o + 1], this.loc[o + 2])
        .setRotation({ x: this.loc[o + 3], y: this.loc[o + 4], z: this.loc[o + 5], w: this.loc[o + 6] }).setDensity(MATS[w.mat[i]].dens).setFriction(0.75)
        .setCollisionGroups(grp(B.chunk)).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(60), b);
      this.tags.set(e.handle, i);
      this.col[i] = e; this.owner[i] = c; this.st[i] = ST.CHUNK; this.sent[i] = 1;
    }
    if (this.stopT > 0) this.pause(b, { c });
    this.chunks.push(c);
    return c;
  }

  // A falling piece hits something: pieces near the blow come off, the rest cracks into lumps.
  crack(c, i, v) {
    if (!c.ids.includes(i)) { if (!c.ids.length) this.killChunk(c); return; }
    const g = this.g, r = this.r, o = i * 7;
    const px = this.pos[o], py = this.pos[o + 1], pz = this.pos[o + 2];
    const R1 = 0.45 + v * 0.2, ids = c.ids.slice();
    const free = [], rest = [];
    for (const j of ids) {
      const d = Math.hypot(this.pos[j * 7] - px, this.pos[j * 7 + 1] - py, this.pos[j * 7 + 2] - pz);
      if (d < R1 * (0.55 + r() * 0.6)) free.push(j); else rest.push(j);
    }
    // Weak planes: blocks belong to the nearest of a few random centres.
    const size = clamp(26 - v * 1.3, 4, 26), K = Math.max(1, Math.round(rest.length / size));
    const cell = new Map(), seeds = [];
    for (let k = 0; k < K && rest.length; k++) seeds.push(rest[(r() * rest.length) | 0]);
    for (const j of rest) {
      let best = 1e9, bk = 0;
      for (let k = 0; k < seeds.length; k++) {
        const s = seeds[k] * 7, d = (this.pos[j * 7] - this.pos[s]) ** 2 + (this.pos[j * 7 + 1] - this.pos[s + 1]) ** 2 + (this.pos[j * 7 + 2] - this.pos[s + 2]) ** 2;
        if (d < best) { best = d; bk = k; }
      }
      cell.set(j, bk);
    }
    const left = new Set(rest), parts = [], hold = clamp01(1.15 - v * 0.09);
    for (const s of rest) {
      if (!left.has(s)) continue;
      left.delete(s);
      const comp = [s];
      for (let k = 0; k < comp.length; k++) for (const j of g.adj[comp[k]]) {
        if (!left.has(j)) continue;
        if (cell.get(j) !== cell.get(comp[k]) && r() > hold * 0.35) continue;
        left.delete(j); comp.push(j);
      }
      parts.push(comp);
    }
    const at = (x, y, z, keep) => {
      const dx = x - c.x, dy = y - c.y, dz = z - c.z;
      return [(c.vx + c.wy * dz - c.wz * dy) * keep, (c.vy + c.wz * dx - c.wx * dz) * keep, (c.vz + c.wx * dy - c.wy * dx) * keep];
    };
    c.ids = [];
    this.killChunk(c);
    for (const j of [...free, ...rest]) { this.owner[j] = null; this.col[j] = null; }
    for (const j of free) {
      const q = j * 7, u = at(this.pos[q], this.pos[q + 1], this.pos[q + 2], 0.35), k = v * 0.12;
      const m = this.w.mat[j];
      this.st[j] = ST.LOOSE; // out of the chunk already
      if (FRAGILE.has(m) || (v > 8 && (m === MAT.plaster || m === MAT.roof || m === MAT.slate) && r() < 0.55)) { this.looseAt[j] = -1; this.vanish(j, FRAGILE.has(m) ? 'shatter' : 'crumble', v); continue; }
      const dx = this.pos[q] - px, dz = this.pos[q + 2] - pz, l = Math.hypot(dx, dz) + 0.3;
      this.makeLoose(j, u[0] + (dx / l) * k * 2 + (r() - 0.5) * k, Math.abs(u[1]) * 0.25 + r() * k * 1.6, u[2] + (dz / l) * k * 2 + (r() - 0.5) * k, 4);
    }
    for (const comp of parts) {
      let x = 0, y = 0, z = 0;
      for (const j of comp) { x += this.pos[j * 7]; y += this.pos[j * 7 + 1]; z += this.pos[j * 7 + 2]; }
      const n = comp.length, u = at(x / n, y / n, z / n, 0.72);
      for (const j of comp) { this.st[j] = ST.LOOSE; this.looseAt[j] = -1; }
      this.makeChunk(comp, u[0], u[1], u[2], c.wx * 0.6, c.wy * 0.6, c.wz * 0.6);
    }
    this.ev.push({ e: 'crack', p: [px, py, pz], v, n: ids.length, f: free.length, m: this.w.mat[i] });
  }

  killChunk(c) {
    for (let k = 0; k < c.body.numColliders(); k++) this.tags.delete(c.body.collider(k).handle);
    this.world.removeRigidBody(c.body);
    c.dead = true;
  }

  // ------------------------------------------------------------------------------------------- damage

  near(x, y, z, R, fn) {
    const c = 4;
    for (let a = Math.floor((x - R) / c); a <= Math.floor((x + R) / c); a++)
      for (let b = Math.floor((y - R) / c); b <= Math.floor((y + R) / c); b++)
        for (let d = Math.floor((z - R) / c); d <= Math.floor((z + R) / c); d++) {
          const l = this.cells.get((a + 512) * 1048576 + (b + 512) * 1024 + d + 512);
          if (l) for (const i of l) if (this.st[i] === ST.HELD) fn(i);
        }
  }

  tough(i) {
    const w = this.w, s = w.shape[i];
    if (s >= 40) return 4 + this.vol[i] * 3;
    if (s >= 32) return 0.9;
    return MATS[w.mat[i]].tough * (0.55 + this.vol[i] * 0.55) * (this.frost[i] > 0.4 ? 0.3 : 1) * (1 - this.char[i] * 0.7);
  }

  // Everything within R of a point is pushed outwards. power about 1 loosens single stones,
  // 5 breaks walls, 15 levels a house.
  blast(x, y, z, R, power, o = {}) {
    const r = this.r, hits = [];
    const push = (i) => {
      const q = i * 7, dx = this.pos[q] - x, dy = this.pos[q + 1] - y, dz = this.pos[q + 2] - z;
      const d = Math.max(0, Math.hypot(dx, dy, dz) - this.big[i] * 0.55);
      if (d < R) hits.push([d, i, dx, dy, dz]);
    };
    this.near(x, y, z, R + 1.5, push);
    for (const i of this.loose) push(i);
    for (const c of this.chunks) if (!c.dead && Math.hypot(c.x - x, c.y - y, c.z - z) < R + 16) for (const i of c.ids) push(i);
    hits.sort((a, b) => a[0] - b[0]);
    let n = 0;
    for (const [d, i, dx, dy, dz] of hits) {
      const f = 1 - d / R, e = power * f * (0.8 + r() * 0.4), st = this.st[i];
      if (o.ignite && f > 0.12 && r() < f * 1.6) this.ignite(i);
      if (o.freeze) this.setFrost(i, 1);
      if (e < this.tough(i) && st !== ST.LOOSE) continue;
      if (st === ST.HELD || st === ST.CHUNK) {
        const m = this.w.mat[i];
        if (this.frost[i] > 0.5 || m === MAT.glass || m === MAT.ice || (o.dust && e > 6 && f > 0.55 && r() < 0.5)) { this.shatter(i, e, 0); n++; continue; }
      }
      const l = Math.hypot(dx, dy, dz) + 0.25, k = (e * 3.4) / (1 + this.g.mass[i] * 0.22), up = o.up ?? 0.45;
      let vx = (dx / l) * k, vy = (dy / l) * k + k * up, vz = (dz / l) * k;
      if (o.dir) { vx = vx * 0.45 + o.dir[0] * k; vy = vy * 0.45 + o.dir[1] * k + k * 0.12; vz = vz * 0.45 + o.dir[2] * k; }
      const cap = 26; const s = Math.hypot(vx, vy, vz);
      if (s > cap) { vx *= cap / s; vy *= cap / s; vz *= cap / s; }
      if (st === ST.LOOSE) {
        const b = this.body[i], v = b.linvel(this.v3);
        b.setLinvel({ x: v.x + vx, y: v.y + vy, z: v.z + vz }, true);
        b.setAngvel({ x: (r() - 0.5) * k, y: (r() - 0.5) * k, z: (r() - 0.5) * k }, true);
        this.restT[i] = 0;
      } else if (this.release(i, vx, vy, vz, 2 + k * 0.6)) n++;
      if (o.max && n >= o.max) break;
    }
    if (!o.noFoes) for (const f of this.foes) {
      const d = Math.hypot(f.x - x, f.y - y, f.z - z);
      if (d < R + 0.6) this.hurtFoe(f, power * (1 - d / (R + 0.6)) * 12 + 6, (f.x - x) / (d + 0.3), (f.z - z) / (d + 0.3), o.freeze ? 2 : 0);
    }
    if (o.hurt) {
      const p = this.pl, d = Math.hypot(p.x - x, p.y + 0.8 - y, p.z - z), c = this.skills.decoy;
      if (d < R) this.hurt(o.hurt * (1 - (d / R) * 0.6), p.x - x, p.z - z, o.force || 9);
      if (c && Math.hypot(c.x - x, c.y + 0.8 - y, c.z - z) < R + 0.4) this.skills.hit(o.hurt * 1.5, c.x - x, c.z - z);
      for (const b of this.balls) { const q = Math.hypot(b.x - x, b.y - y, b.z - z) - b.r; if (q < R) this.melt(b, 0.5 * (1 - Math.max(0, q) / R), [x, y, z]); }
    }
    if (this.boss && o.boss !== 0) this.bossBlast(x, y, z, R, power, o.kind || 0, o);
    if (o.crater) this.crater(x, z, o.crater, o.depth ?? o.crater * 0.24, o.ignite ? 1 : 0, o.shape);
    return n;
  }

  crater(x, z, radius, depth, hot = 0, shape = 0) {
    if (heightAt(this.H, x, z) < LAKE.level + 0.2 && (overLake(x, z) || streamDistance(x, z) < 7)) { this.ev.push({ e: 'icecrack', p: [x, LAKE.level, z], r: radius }); return; }
    // Buildings that still stand keep the ground they stand on.
    let hold = 0;
    if (!shape) for (const k in SITES) { const s = SITES[k]; if (k !== 'start' && Math.hypot(x - s.x, z - s.z) < s.flat * 0.9) hold = 0.45; }
    depth *= 1 - hold;
    this.dug.push({ t: this.time, r: radius, s: shape, ...groundAt(this.H, x, z, craterReach(radius, shape) + 1) }); if (this.dug.length > 40) this.dug.shift();
    this.remould(carveCrater(this.H, x, z, radius, depth, shape), x, z, radius);
    this.ev.push({ e: 'crater', p: [x, z], r: radius, d: depth, hot, s: shape });
    // So deep that walls lose the ground under them.
    if (shape) { const l = []; this.near(x, floorAt(this.H, x, z), z, radius + 2, (i) => { if (this.w.foot[i] && this.w.shape[i] < 32) l.push(i); }); for (const i of l) { const o = i * 7; if (this.pos[o + 1] - this.big[i] - floorAt(this.H, this.pos[o], this.pos[o + 2]) > 0.3) this.release(i, 0, 0, 0, 1); } }
    for (const i of [...this.stumps.keys()]) { const t = this.w.trees[i - this.w.firstTree]; if (floorAt(this.H, t.x, t.z) - 0.12 < t.y - 0.4) this.unstump(i); }
  }

  // The ground has another shape: its pieces are made anew, and what lay on it falls or is lifted.
  remould(t, x, z, radius) {
    for (let j = Math.max(0, Math.floor((t.j0 - 1) / CS)); j <= Math.min(CH - 1, Math.floor((t.j1 + 1) / CS)); j++)
      for (let i = Math.max(0, Math.floor((t.i0 - 1) / CS)); i <= Math.min(CH - 1, Math.floor((t.i1 + 1) / CS)); i++) this.groundTile(i, j);
    for (const i of this.loose) if ((this.pos[i * 7] - x) ** 2 + (this.pos[i * 7 + 2] - z) ** 2 < radius * radius * 4) { this.body[i].wakeUp(); this.restT[i] = 0; }
    for (const c of this.chunks) if (!c.dead && (c.x - x) ** 2 + (c.z - z) ** 2 < (radius * 2 + 6) ** 2) c.body.wakeUp();
  }

  setFrost(i, v) {
    if (this.st[i] === ST.GONE || this.st[i] === ST.SPARE) return;
    if (v > 0 && this.heat[i] > 0) { this.heat[i] = 0; this.fires.delete(i); this.steam(i); }
    if (this.frost[i] === v) return;
    this.frost[i] = v; this.since[i] = this.time; this.lookDirty[i] = 1;
  }

  steam(i) { const o = i * 7; this.ev.push({ e: 'steam', p: [this.pos[o], this.pos[o + 1], this.pos[o + 2]], r: 0.8 }); }

  // A breath of silence, then the cold runs outwards faster than anything can flee it.
  deepFreeze(p, R, dmg = 1, size = 0) {
    this.ev.push({ e: 'zero', p, r: R });
    this.fuses.push({ t: this.time + 2.03, f: () => { this.ev.push({ e: 'zeroEnd', p, r: R }); this.chainSet.clear(); this.blast(p[0], p[1] + 1, p[2], R * 1.02, 5 * dmg, { kind: KIND.zero, up: 0.3, size }); } });
    for (let k = 1; k <= 9; k++) this.fuses.push({ t: this.time + 0.34 + 0.5 * (k / 9), f: () => this.freeze(p[0], p[1], p[2], R * (1 - (1 - k / 9) ** 1.7), true) });
  }

  // run: to how many more of the small ones the cold leaps from there
  freeze(x, y, z, R, quiet, run = 0) {
    const f = (i) => { const o = i * 7; if ((this.pos[o] - x) ** 2 + (this.pos[o + 1] - y) ** 2 + (this.pos[o + 2] - z) ** 2 < R * R) this.setFrost(i, 1); };
    this.near(x, y, z, R, f);
    for (const i of this.loose) f(i);
    for (const c of this.chunks) if (!c.dead) for (const i of c.ids) f(i);
    const c = run ? this.cold(run) : null;
    for (const q of this.foes) if (Math.hypot(q.x - x, q.y - y, q.z - z) < R + 0.5) { this.freezeFoe(q, 5); if (c && q.state === 'frozen') { this.pass(q, c, 2); c.on = 1; } }
    if (c && !c.on) this.pass({ x, y: y - 0.4, z }, c, 2); // nobody near enough: it looks for somebody
    if (!quiet) this.ev.push({ e: 'freeze', p: [x, y, z], r: R });
  }

  // A frozen block bursts into splinters, and the frost carries the crack to its neighbours.
  shatter(i, e = 3, delay = 0, depth = 0) {
    if (delay > 0) { this.chain.push({ i, t: this.time + delay, e, depth }); return; }
    const st = this.st[i];
    if (st === ST.GONE || st === ST.SPARE) return;
    const frozen = this.frost[i] > 0.5, held = st === ST.HELD;
    if (frozen && this.w.shape[i] >= 32 && this.w.shape[i] < 40) this.logs(i);
    this.vanish(i, 'shatter', e);
    if (frozen && i < this.w.nBlocks && depth < 60) {
      for (const j of this.g.adj[i]) if (this.frost[j] > 0.5 && (this.st[j] === ST.HELD || this.st[j] === ST.CHUNK) && !this.chainSet.has(j)) {
        this.chainSet.add(j);
        this.shatter(j, e * 0.97, 0.035 + this.r() * 0.05, depth + 1);
      }
    }
    return held;
  }

  ignite(i, spread = 1) {
    if (this.fires.has(i) || this.st[i] === ST.GONE || this.st[i] === ST.SPARE || !FLAMMABLE.has(this.w.mat[i]) && this.w.shape[i] < 32) return;
    if (this.w.shape[i] >= 40 || this.fires.size > 150) return;
    if (this.frost[i] > 0.5) { this.frost[i] = 0; this.lookDirty[i] = 1; this.steam(i); return; }
    const life = clamp(2.6 + this.vol[i] * 9, 2.4, 8) * (0.8 + this.r() * 0.5);
    this.fires.set(i, { t: 0, life, next: 0.7 + this.r() * 1.1, spread });
    this.heat[i] = 1; this.since[i] = this.time; this.lookDirty[i] = 1;
  }

  stepFires() {
    if (!this.fires.size) return;
    for (const [i, f] of this.fires) {
      f.t += DT;
      if (f.t > f.next && f.spread > 0) {
        f.next = f.t + 0.6 + this.r() * 1.2;
        if (i < this.w.nBlocks) {
          const a = this.g.adj[i], j = a[(this.r() * a.length) | 0];
          if (j !== undefined && this.st[j] === ST.HELD) this.ignite(j, f.spread);
          const k = a[(this.r() * a.length) | 0];
          if (k !== undefined && this.st[k] === ST.HELD && this.r() < 0.6) this.ignite(k, f.spread);
        }
      }
      const c = clamp01(f.t / f.life);
      if (c - this.char[i] > 0.12) { this.char[i] = c; this.lookDirty[i] = 1; }
      if (f.t > f.life) {
        this.fires.delete(i);
        this.heat[i] = 0; this.char[i] = 1; this.lookDirty[i] = 1;
        if (this.w.shape[i] >= 32) continue; // trees stay as black trunks
        this.vanish(i, 'ash', 1);
      }
    }
  }

  // --------------------------------------------------------------------------------- does it still stand

  settle() {
    if (!this.dirty.size) return;
    let done = 0;
    for (const [s, t] of this.dirty) {
      if (this.time - t > 0.5) { this.dirty.delete(s); continue; }
      const q = this.structState[s];
      if ((q.next || 0) > this.time) continue;
      const S = this.w.structs[s];
      q.next = this.time + (S.count > 900 ? 0.1 : 0.05);
      const { loose } = solveSupport(this.w, this.g, S, this.alive, q.weak);
      let fell = false;
      if (loose.length) {
        fell = true;
        for (const grp of groups(this.g, loose)) this.letGo(grp, S);
      } else {
        const tip = overbalanced(this.w, this.g, S, this.alive);
        if (tip) {
          fell = true;
          for (const grp of groups(this.g, tip.ids)) {
            const h = this.pos[grp[0] * 7 + 1] - tip.y, k = clamp(2.2 / Math.sqrt(Math.max(3, h)), 0.12, 0.6);
            const c = this.letGo(grp, S);
            if (c) c.body.setAngvel({ x: tip.dir[1] * k, y: 0, z: -tip.dir[0] * k }, true);
          }
        }
      }
      if (fell) this.dirty.set(s, this.time); else this.dirty.delete(s);
      if (++done >= 2) break;
    }
  }

  letGo(ids, S) {
    if (ids.length > 24) {
      let x = 0, y = 0, z = 0;
      for (const i of ids) { x += this.pos[i * 7]; y += this.pos[i * 7 + 1]; z += this.pos[i * 7 + 2]; }
      this.ev.push({ e: 'collapse', p: [x / ids.length, y / ids.length, z / ids.length], n: ids.length, s: S.id });
    }
    return this.makeChunk(ids);
  }

  hearths() {
    const S = this.w.structs;
    for (let s = 0; s < S.length; s++) {
      if (!S[s].hearth) continue;
      const q = this.structState[s];
      if (q.out) continue;
      const f = q.down / (q.total * 0.52);
      if (Math.abs(f - (q.shown || 0)) > 0.004) { q.shown = f; this.ev.push({ e: 'hearth', s, f: clamp01(f) }); }
      if (f >= 1) {
        q.out = true; q.weak = 0.34;
        this.dirty.set(s, this.time);
        this.ev.push({ e: 'hearthOut', s });
      }
    }
  }

  // ------------------------------------------------------------------------------------------ snowballs

  // Small ones are arrows: a swept sphere, no body.
  shot(o) {
    this.shots.push({ id: this.nextId++, kind: 0, r: 0.2, vx: 0, vy: 0, vz: 0, age: 0, dmg: 1, pierce: 0, own: 0, g: 9, spin: this.r() * TAU, life: 5, hung: 0, flow: 1, ...o });
  }

  stepShots() {
    const { R } = this;
    for (let k = this.shots.length - 1; k >= 0; k--) {
      const s = this.shots[k];
      // While time stands still, a small one glides on for a moment, ever slower, and hangs there. Afterwards it is under way
      // again just as smoothly, along the way it was thrown.
      const still = this.stopT > 0; if (still) { if (s.own === 2) continue; s.hung += DT; s.flow = clamp01(1 - s.hung / HALT) ** 2; if (s.flow < 1e-3) continue; } else if (s.flow < 1) s.flow = Math.min(1, s.flow + DT / 0.12);
      const dt = DT * s.flow;
      s.age += dt;
      s.vy -= s.g * dt; if (s.own !== 2) this.skills.bend(s, dt);
      const sp = Math.hypot(s.vx, s.vy, s.vz);
      let left = dt, dead = false;
      for (let bounce = 0; bounce < 6 && left > 1e-4 && !dead; bounce++) {
        const mask = s.own === 2 ? B.ground | B.held | B.tree | B.chunk | B.player | B.ball : ALL & ~B.player;
        const h = this.world.castShape({ x: s.x, y: s.y, z: s.z }, ID, { x: s.vx, y: s.vy, z: s.vz }, new R.Ball(s.r), 0, left, true, undefined, grp(B.ball, mask),
          undefined, undefined, s.skip ? (c) => !s.skip.has(this.tags.get(c.handle)) : undefined);
        if (!h) { s.x += s.vx * left; s.y += s.vy * left; s.z += s.vz * left; break; }
        const t = Math.max(0, h.time_of_impact);
        if (still) { const q = Math.max(0, t - 0.12 / sp); s.x += s.vx * q; s.y += s.vy * q; s.z += s.vz * q; s.hung = HALT; break; } // a hand's breadth before it: it lands when time goes on
        s.x += s.vx * t; s.y += s.vy * t; s.z += s.vz * t;
        left -= t;
        dead = this.strike(s, this.tags.get(h.collider.handle), sp, h.normal1);
      }
      if (s.y < -30 || s.age > s.life || Math.hypot(s.x, s.z) > 190) dead = true;
      if (dead) { this.shots[k] = this.shots[this.shots.length - 1]; this.shots.pop(); }
    }
  }

  // A small ball meets something. Returns true when that is the end of it.
  strike(s, tag, sp, n) {
    const d = [s.vx / sp, s.vy / sp, s.vz / sp], p = [s.x, s.y, s.z], pow = s.dmg * (0.7 + s.r * 2.2);
    if (tag === T_DECOY) { this.skills.hit(s.coal ? 9 : 20, s.vx, s.vz); if (s.kind === KIND.ember && !s.coal) this.explode(s, 2.2, 1.2); else this.ev.push({ e: 'melt', p, r: 0.5 }); return true; }
    // Thrown back: into any of them, or at their feet.
    if (s.seek !== undefined && ((tag >= T_BOSS && tag < T_PLAYER) || this.foes.some((f) => (tag === T_FOE + f.id || Math.hypot(f.x - p[0], f.y + 0.4 - p[1], f.z - p[2]) < 2.4) && f.state !== 'dead'))) { this.ev.push({ e: 'returned', p }); s.seek = undefined; }
    if (s.coal) { // spat by a cinderling: melts snow and stings, but breaks nothing
      if (tag === T_PLAYER) this.hurt(7, s.vx, s.vz, 5);
      const b = tag >= T_BALL && tag < T_FOE ? this.balls.find((q) => q.id === tag - T_BALL) : null;
      if (b) this.melt(b, 0.26, p); else this.ev.push({ e: 'melt', p, r: 0.4 });
      return true;
    }
    if (tag === T_PLAYER) { this.hurt(s.hurt || 12, s.vx, s.vz, 7); this.ev.push({ e: 'hit', p, r: s.r, k: s.kind, v: sp, on: -3 }); if (s.kind === KIND.ember) this.explode(s, 2.2, 1.2); return true; }
    if (tag >= T_BOSS && tag < T_PLAYER) this.ev.push({ e: 'bossHit', part: tag - T_BOSS, p, d: pow * 7, k: s.kind, r: s.r, pay: s.pay, m: s.dmg, s: 0, in: s.drawn });
    if (tag >= T_FOE && tag < T_GROUND) {
      const f = this.foes.find((q) => q.id === tag - T_FOE);
      if (f && s.kind !== KIND.hole && s.kind !== KIND.fire && s.kind !== KIND.frostfire) this.hurtFoe(f, 26 * pow, d[0], d[2], s.kind === KIND.ice || s.kind === KIND.glacier);
    }
    if (tag >= T_BALL && tag < T_FOE) { const b = this.balls.find((q) => q.id === tag - T_BALL); if (b) b.body.applyImpulse({ x: s.vx * 0.12, y: 0.4, z: s.vz * 0.12 }, true); }
    const isBlock = tag !== undefined && tag < T_BALL;
    const mat = isBlock ? this.w.mat[tag] : tag === T_GROUND ? -1 : tag === T_GROUND + 1 ? MAT.ice : -2;
    switch (s.kind) {
      case KIND.fire: case KIND.ember: this.explode(s, 2.3 + s.r * 3.4, 2.6 * s.dmg); return true;
      case KIND.shock: this.shock(p, 3.2 + s.r * 4.2, s.dmg); return true;
      case KIND.frostfire: this.frostfire(p, tag, 40 + s.r * 130 * s.dmg); return true;
      case KIND.glacier: this.glacier(p, s.r, s.dmg); return true;
      case KIND.hole: this.openWell(p, 8 + s.r * 7, s.dmg, 0, tag >= T_BOSS && tag < T_PLAYER); return true;
      case KIND.zero: this.deepFreeze(p, 7 + s.r * 6, s.dmg); return true;
      case KIND.ice: {
        if (!isBlock) { this.ev.push({ e: 'hit', p, r: s.r, k: s.kind, v: sp, on: mat, i: -1, d }); this.freeze(p[0], p[1], p[2], 1.5, false, 2); return true; }
        // Goes straight through, freezing as it goes.
        this.setFrost(tag, 0.45);
        for (const j of tag < this.w.nBlocks ? this.g.adj[tag] : []) this.setFrost(j, 1);
        this.ev.push({ e: 'hit', p, r: s.r, k: s.kind, v: sp, on: mat, i: tag, n: n ? [n.x, n.y, n.z] : [0, 1, 0], d });
        const e = 3.2 * pow;
        if (this.frost[tag] > 0.5) this.shatter(tag, e); else if (!this.knock(tag, d, e, sp)) return true;
        s.skip = s.skip || new Set(); s.skip.add(tag);
        s.vx *= 0.94; s.vy *= 0.94; s.vz *= 0.94;
        return s.pierce-- <= 0;
      }
      default: {
        if (isBlock) {
          const o = this.blast(p[0], p[1], p[2], 0.6 + s.r * 1.8 + s.dmg * 0.12, 0.8 * pow, { dir: d, max: Math.max(1, Math.round(s.r * 7 * s.dmg)), noFoes: true, boss: 0 });
          if (!o) this.knock(tag, d, 1.35 * pow, sp);
        } else this.blast(p[0], p[1], p[2], 1.1 + s.r, 0.6 * pow, { dir: [d[0], 0.3, d[2]], noFoes: true, max: 4, boss: 0 });
        this.ev.push({ e: 'hit', p, r: s.r, k: s.kind, v: sp, on: mat, i: isBlock ? tag : -1, n: n ? [n.x, n.y, n.z] : [0, 1, 0], d });
        return true;
      }
    }
  }

  knock(i, d, e, sp) {
    if (this.st[i] === ST.LOOSE) {
      const k = clamp((e * 7) / (0.4 + this.g.mass[i]), 1, 14), o = i * 7;
      this.body[i].applyImpulseAtPoint({ x: d[0] * k * this.g.mass[i], y: (d[1] * 0.4 + 0.3) * k * this.g.mass[i], z: d[2] * k * this.g.mass[i] }, { x: this.pos[o], y: this.pos[o + 1] + 0.1, z: this.pos[o + 2] }, true);
      this.restT[i] = 0;
      return true;
    }
    // Stone wants hitting twice.
    this.wear[i] += e * 0.62;
    if (this.wear[i] < this.tough(i)) return false;
    if (this.frost[i] > 0.5 || FRAGILE.has(this.w.mat[i])) { this.shatter(i, e); return true; }
    const k = clamp((e * 6) / (0.5 + this.g.mass[i]), 2, 16);
    if (this.w.shape[i] >= 32 && this.w.shape[i] < 40) { this.fell(i, d[0], d[2], 1); return true; }
    this.release(i, d[0] * k, d[1] * k + 1.2, d[2] * k, 5);
    return true;
  }

  // A tree goes over.
  fell(i, dx, dz, hard = 1) {
    if (this.st[i] !== ST.HELD) return;
    this.release(i, dx * 1.2 * hard, 0.4, dz * 1.2 * hard, 0.4);
    const b = this.body[i];
    if (b) { const k = 0.75 + hard * 0.5; b.setAngvel({ x: dz * k, y: 0, z: -dx * k }, true); }
    const o = i * 7;
    this.ev.push({ e: 'tree', i, p: [this.pos[o], this.pos[o + 1], this.pos[o + 2]] });
  }

  explode(s, R, power) {
    this.ev.push({ e: 'boom', p: [s.x, s.y, s.z], r: R, k: s.kind });
    const own = s.own === 2;
    this.blast(s.x, s.y, s.z, R, power * (own ? 0.8 : 1.7), { ignite: true, crater: R > 2.8 ? R * 0.62 : 0, depth: R * 0.13, hurt: own ? 14 : 0, kind: KIND.fire, dust: true, boss: own ? 0 : 1, pay: s.pay, size: s.size, noFoes: !own });
    if (!own) this.engulf([s.x, s.y, s.z], R);
    if (s.split) {
      for (let k = 0; k < s.split; k++) {
        const a = (k / s.split) * TAU + this.r(), v = 5 + this.r() * 4;
        this.shot({ kind: KIND.fire, r: 0.17, dmg: s.dmg * 0.45, x: s.x, y: s.y + 0.6, z: s.z, vx: Math.cos(a) * v, vy: 7 + this.r() * 4, vz: Math.sin(a) * v, own: s.own, g: 12, split: 0 });
      }
    }
  }

  // Cold and heat at once: first everything freezes, then the steam wants out.
  shock(p, R, dmg = 1, size = 0) {
    this.ev.push({ e: 'chill', p, r: R }); this.freeze(p[0], p[1], p[2], R, true, R < 5 ? 1 : 3);
    this.fuses.push({ t: this.time + 0.62, f: () => {
      this.ev.push({ e: 'shock', p, r: R });
      this.chainSet.clear();
      this.blast(p[0], p[1], p[2], R * 1.15, 6.5 * dmg, { kind: KIND.shock, crater: R * 0.5, depth: R * 0.1, size });
      // Whoever is frozen bursts along with it, far beyond the place itself: the crack runs outwards.
      for (const f of this.foes) { const d = Math.hypot(f.x - p[0], f.z - p[2]); if (f.state === 'frozen' && d < (R < 5 ? R * 0.9 : 5 + R * 1.5)) this.fuses.push({ t: this.time + d / 55, f: () => { if (f.state === 'frozen') this.killFoe(f, (f.x - p[0]) / (d + 0.3), (f.z - p[2]) / (d + 0.3), 30); } }); }
    } });
  }

  frostfire(p, tag, n, size = 0) {
    this.ev.push({ e: 'boom', p, r: 3, k: KIND.frostfire });
    this.blast(p[0], p[1], p[2], 2.2, 1.6, { kind: KIND.frostfire, size, noFoes: true }); this.vitrify(p, clamp01((n - 60) / 340));
    // It takes hold of whatever still stands around the place.
    const q = [];
    this.near(p[0], p[1], p[2], 5, (i) => { if (i >= this.w.nBlocks) return; const o = i * 7, d = Math.hypot(this.pos[o] - p[0], this.pos[o + 1] - p[1], this.pos[o + 2] - p[2]) - this.big[i] * 0.5; if (d < 3.6) q.push([i, d]); });
    q.sort((a, b) => a[1] - b[1]); q.length = Math.min(q.length, 7);
    if (q.length) this.spread.push({ q, seen: new Set(q.map((e) => e[0])), left: n, t: this.time });
  }

  // --------------------------------------------------------- what the elements do to a crowd: from one to the next

  // c: { k what kind, left how many more, far, wait, at(o) what happens to whoever it reaches }
  pass(f, c, n) {
    for (let i = 1; i <= n; i++) this.fuses.push({ t: this.time + c.wait * (i - this.r() * 0.35), f: () => {
      if (c.left <= 0) return; let o = null, best = c.far;
      for (const q of this.foes) if (q !== f && q.body && !q.doom && !(q.caught > this.time) && q.state !== 'pulled' && q.state !== 'dead' && !(c.k === 1 && q.state === 'frozen')) { const d = Math.hypot(q.x - f.x, (q.y - f.y) * 1.4, q.z - f.z); if (d < best) { best = d; o = q; } }
      if (!o) return; c.left--; o.caught = this.time + 0.3;
      this.ev.push({ e: 'foePass', k: c.k, p: [f.x, f.y + 0.45, f.z], to: [o.x, o.y + 0.45, o.z] });
      this.fuses.push({ t: this.time + 0.15, f: () => c.at(o) });
    } });
  }
  cold(left) { const c = { k: 1, left, far: 5.4, wait: 0.085, at: (o) => { this.freezeFoe(o, 5); this.pass(o, c, 3); } }; return c; }

  // Fire among them: in the middle they burst at once, the others burn, run about and hand it on.
  engulf(p, R) {
    const c = { k: 2, left: clamp(Math.floor(R * 0.62) - 1, 1, 6), far: 5, wait: 0.24, at: (o) => this.kindle(o, c) };
    const reach = R < 4 ? R * 0.48 : R + 0.6;
    for (const f of this.foes.slice()) {
      const dx = f.x - p[0], dz = f.z - p[2], d = Math.hypot(dx, f.y + 0.4 - p[1], dz); if (d > reach) continue; const x = dx / (d + 0.3), z = dz / (d + 0.3);
      if (d < 0.8 + R * 0.15 || !f.body || f.state === 'frozen') { if (f.state !== 'dead') this.pass(f, c, 1); this.hurtFoe(f, 60, x, z); } else this.fuses.push({ t: this.time + (d / R) * 0.22, f: () => { this.kindle(f, c); if (f.state === 'burn') f.body.setLinvel({ x: x * 6, y: 3.6, z: z * 6 }, true); } });
    }
    // It goes on burning where it came down. On ice there is nothing for it to burn on.
    const [x, , z] = p, y = heightAt(this.H, x, z), dry = !(y < LAKE.level + 0.2 && (overLake(x, z) || streamDistance(x, z) < 7)); if (!dry || p[1] - floorAt(this.H, x, z) > 1.2 + R * 0.4) return;
    if (this.patches.length > 11) this.patches.shift(); const r = clamp(R * (R < 4 ? 0.32 : 0.56), 0.85, 6.6), T = R < 4 ? 2.4 : 3.7 + r * 0.2; this.patches.push({ x, y, z, r, end: this.time + T }); this.ev.push({ e: 'patch', p: [x, y, z], r, T });
  }
  // A small stove that has caught fire itself: nothing on its mind any more but running. It burns out from inside.
  kindle(f, c) {
    if (f.state === 'dead' || f.state === 'pulled' || f.doom) return; if (f.state === 'frozen' || !f.body) { this.hurtFoe(f, 60, 0, 0); return; } // cold iron cracks
    if (f.state === 'climb') this.letLoose(f, 4);
    f.state = 'burn'; f.t = 0; f.doom = 1.6 + this.r() * 0.45; f.turnT = 0; this.ev.push({ e: 'foeBurn', p: [f.x, f.y + 0.45, f.z] }); this.pass(f, c, 2);
  }
  panic(f, v) {
    const b = f.body; f.turnT -= DT;
    if (f.turnT <= 0) { // now here, now there, and most of all to where the others are
      f.turnT = 0.18 + this.r() * 0.24; let o = null, best = 9; for (const q of this.foes) if (q !== f && q.body && !q.doom) { const d = Math.hypot(q.x - f.x, q.z - f.z); if (d < best) { best = d; o = q; } }
      f.go = (o && this.r() < 0.6 ? Math.atan2(o.x - f.x, o.z - f.z) : f.yaw + (this.r() - 0.5) * 4) + (this.r() - 0.5) * 1.4; if (this.r() < 0.3 && Math.abs(v.y) < 0.3) v.y = 3.1;
    }
    const sp = f.speed * 1.35; b.setLinvel({ x: lerp(v.x, Math.sin(f.go) * sp, 0.13), y: v.y, z: lerp(v.z, Math.cos(f.go) * sp, 0.13) }, true);
    f.sp = Math.hypot(v.x, v.z); if (f.sp > 0.4) f.yaw = Math.atan2(v.x, v.z);
  }
  stepPatches() {
    if (this.back) { this.patches.length = 0; return; } if (this.n60 % 3) return;
    this.patches = this.patches.filter((q) => q.end > this.time);
    for (const q of this.patches) for (const f of this.foes) if (f.body && !f.doom && f.state !== 'climb' && f.state !== 'pulled' && Math.abs(f.y - q.y) < 1.2 && Math.hypot(f.x - q.x, f.z - q.z) < q.r + 0.2) { const c = { k: 2, left: q.r > 2 ? 1 : 0, far: 5, wait: 0.24, at: (o) => this.kindle(o, c) }; this.kindle(f, c); }
  }
  // The blue fire takes hold of iron as it does of stone: it turns to glass where it stands, and then it breaks.
  vitrify(p, big) {
    const c = { k: 4, left: Math.round(lerp(1, 10, big)), far: 5, wait: 0.17, at: (o) => this.glaze(o, c) }, R = lerp(1.7, 6, big);
    for (const f of this.foes) { const d = Math.hypot(f.x - p[0], f.y + 0.4 - p[1], f.z - p[2]); if (d < R && !f.doom) this.fuses.push({ t: this.time + d * 0.05, f: () => this.glaze(f, c) }); }
  }
  glaze(f, c) {
    if (f.state === 'dead' || f.state === 'pulled' || f.doom) return; if (!f.body) { this.hurtFoe(f, 60, 0, 0); return; }
    if (f.state === 'climb') this.letLoose(f, 2); f.state = 'glass'; f.t = 0; f.doom = 0.95 + this.r() * 0.3; this.ev.push({ e: 'foeGlass', p: [f.x, f.y + 0.45, f.z] }); this.pass(f, c, 2);
  }

  stepSpread() {
    for (let k = this.spread.length - 1; k >= 0; k--) {
      const s = this.spread[k];
      while (s.q.length && s.left > 0 && s.t <= this.time) {
        const [i] = s.q.shift();
        s.t += 0.0035 + 0.02 / Math.sqrt(1 + s.q.length);
        if (this.st[i] !== ST.HELD && this.st[i] !== ST.CHUNK) continue;
        s.left--;
        this.heat[i] = 2; this.frost[i] = 0.4; this.since[i] = this.time; this.lookDirty[i] = 1; // 2: the blue flame
        this.chain.push({ i, t: this.time + 1.25 + this.r() * 0.9, e: 1.5, depth: 99 });
        for (const j of this.g.adj[i]) if (!s.seen.has(j)) { s.seen.add(j); s.q.push([j, 0]); if (this.r() < 0.3) this.ev.push({ e: 'leap', a: [this.pos[i * 7], this.pos[i * 7 + 1], this.pos[i * 7 + 2]], b: [this.pos[j * 7], this.pos[j * 7 + 1], this.pos[j * 7 + 2]] }); }
      }
      if (!s.q.length || s.left <= 0) this.spread.splice(k, 1);
    }
  }

  // Ice grows out of the ground and through whatever stands on it.
  glacier(p, r, dmg = 1, size = 0) {
    const R = 3.4 + r * 3.6, n = Math.round(9 + r * 11);
    this.ev.push({ e: 'glacier', p, r: R }); this.freeze(p[0], p[1], p[2], R * 1.25, true);
    this.blast(p[0], p[1], p[2], R * 0.55, 1.6 * dmg, { up: 1.2, kind: KIND.ice, pay: 'glacier', size });
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + this.r() * 0.5, q = Math.sqrt((k + 0.4) / n), d = q * R, x = p[0] + Math.cos(a) * d, z = p[2] + Math.sin(a) * d;
      const y = floorAt(this.H, x, z);
      const me = Math.hypot(x - this.pl.x, z - this.pl.z); if (Math.abs(y - p[1]) > 6 || me < 2.4) continue; // nobody is walled in by the own spell
      const h = (1.15 - q * 0.7) * (2.2 + r * 3.4) * (0.75 + this.r() * 0.5) * (0.3 + 0.7 * smooth(2.4, 9, me)), wd = h * (0.16 + this.r() * 0.06);
      const tilt = 0.12 + q * 0.62, i = this.spare(MAT.ice, SHAPE.shard, [wd, h / 2, wd]);
      if (i < 0) break;
      // Leaning outwards.
      const ax = Math.sin(a), az = -Math.cos(a), s = Math.sin(tilt / 2), yaw = this.r() * TAU;
      const rot = quatMul([ax * s, 0, az * s, Math.cos(tilt / 2)], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);
      const up = quatRot(rot, 0, h / 2 - 0.35, 0);
      const wait = 0.05 + q * 0.28 + this.r() * 0.06; this.placeIce(i, x + up[0], y + up[1], z + up[2], rot, wait); this.fuses.push({ t: this.time + wait, f: () => this.ev.push({ e: 'spike', p: [x, y, z], h }) });
    }
  }

  // What comes from the sky leaves stones behind: real ones, to climb on and to knock about. look: 7 the moon, 8 the heart of a comet.
  boulder(look, r, x, y, z, vx, vy, vz) {
    if (this.boulders.length >= 26) { const k = this.boulders.findIndex((q) => !this.seen(q)); if (k >= 0 || this.boulders.length >= 40) { const [q] = this.boulders.splice(Math.max(0, k), 1); if (this.st[q] === ST.LOOSE && this.w.tag[q] > 6) { if (k >= 0) this.drop(q); else this.vanish(q, 'crumble', 6); } } }
    const i = this.spare(MAT.stone, 40 + ((this.r() * 3) | 0), [r, r * (0.72 + this.r() * 0.2), r * (0.8 + this.r() * 0.2)], look); if (i < 0) return;
    const a = this.r() * TAU, b = this.r() * 1.2, s = Math.sin(b / 2); this.pos.set([x, y, z, Math.cos(a) * s, 0, Math.sin(a) * s, Math.cos(b / 2)], i * 7); this.relT[i] = this.time; this.makeLoose(i, vx, vy, vz, 5); this.boulders.push(i);
  }
  // A frozen tree bursts into a few lengths of its trunk.
  logs(i) {
    const o = i * 7, p = this.pos, q = [p[o + 3], p[o + 4], p[o + 5], p[o + 6]], h = this.w.half[i * 3 + 1], t = this.w.half[i * 3], cut = -h + breakOf(this.w.seed[i]) * (t / 0.24); if (this.loose.length > this.maxLoose) return;
    for (let k = 0, y = cut; k < 3; k++) { const l = h * (0.15 + this.r() * 0.06), r = t * (0.92 - k * 0.2), c = quatRot(q, 0, y + l, 0), j = this.spare(MAT.timber, SHAPE.drum, [r, l, r], 9); if (j < 0) return; y += l * 2.1;
      this.pos.set([p[o] + c[0], p[o + 1] + c[1], p[o + 2] + c[2], ...q], j * 7); this.frost[j] = 0.48; this.relT[j] = this.time; this.makeLoose(j, (this.r() - 0.5) * 4.5, 1 + this.r() * 3, (this.r() - 0.5) * 4.5, 5); }
  }

  spare(mat, shape, half, tag = 0) {
    if (!this.freeSpare.length) return -1;
    const i = this.freeSpare.pop(), w = this.w;
    w.mat[i] = mat; w.shape[i] = shape; w.tag[i] = tag;
    w.half.set(half, i * 3);
    this.vol[i] = 8 * half[0] * half[1] * half[2]; this.big[i] = Math.max(...half);
    this.g.mass[i] = Math.max(0.05, this.vol[i] * MATS[mat].dens); this.g.shrink[i] = 0.95;
    this.frost[i] = 0; this.heat[i] = 0; this.char[i] = 0; this.scale[i] = 1; this.since[i] = this.time; this.lookDirty[i] = 1;
    this.ev.push({ e: 'spare', i, m: mat, s: shape, h: half, g: tag });
    return i;
  }

  placeIce(i, x, y, z, q, delay) {
    const o = i * 7;
    this.pos.set([x, y, z, ...q], o);
    const c = this.world.createCollider(this.R.ColliderDesc.cuboid(this.w.half[i * 3] * 0.72, this.w.half[i * 3 + 1] * 0.94, this.w.half[i * 3 + 2] * 0.72).setTranslation(x, y, z)
      .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }).setFriction(0.15).setCollisionGroups(grp(B.held)));
    this.tags.set(c.handle, i);
    this.col[i] = c; this.st[i] = ST.ICE; this.sent[i] = 1; this.since[i] = this.time + delay; this.lookDirty[i] = 1;
    this.fuses.push({ t: this.time + 22 + this.r() * 6, f: () => { if (this.st[i] === ST.ICE) this.vanish(i, 'shatter', 1); } });
  }

  // ------------------------------------------------------------------------------------------- gravity

  // size: 0 a quick one … 1 the largest. on: it struck the stove, and opens in his side.
  openWell(p, R, dmg = 1, size = 0, on = false) {
    const y = on ? Math.max(p[1], floorAt(this.H, p[0], p[2]) + 3.4) : p[1] + 2.4 + R * 0.12, q = { x: p[0], y, z: p[2], R, t: 0, life: 3.3 + size * 1.5, dmg, rip: 0, id: this.nextId++, size, held: 0 };
    this.wells.push(q); this.ev.push({ e: 'well', p: [q.x, q.y, q.z], r: R, life: q.life, id: q.id });
    if (this.boss) this.trap(q, on);
  }

  // The stove is held when it has struck him, and as soon as his body gets into the middle of it. Whoever has only just torn himself
  // loose is not held for as long.
  trap(q, on) {
    const B0 = this.boss, a = B0.p; if (q.held || B0.calm) return;
    if (!on) { let d = 1e9; for (let k = 0; k < 5; k++) d = Math.min(d, Math.hypot(a[k * 4] - q.x, a[k * 4 + 1] - q.y, a[k * 4 + 2] - q.z) - a[k * 4 + 3]); if (d > 1.4 + q.R * 0.2) return; }
    const soft = B0.soft ?? 1, soon = soft < 0.7, sec = lerp(1.7, 3.3, soft) + q.size * lerp(0.7, 2.1, soft), f = Math.min(0.96, q.t / q.life), rem = soon ? sec : Math.max(sec, q.life - q.t);
    q.held = 1; q.life = rem / (1 - f); q.t = f * q.life; // it grows on as it did, only more slowly
    this.ev.push({ e: 'trap', id: q.id, p: [q.x, q.y, q.z], sec: rem, r: q.R, s: q.size, soon });
  }

  // Whoever is small has no hold: off the ground, round and round, ever thinner, and gone.
  takeIn(f, q, d) {
    if (f.state === 'climb') this.letLoose(f, 0); if (!f.body) return;
    f.state = 'pulled'; f.t = 0; f.tilt = 0; f.well = q; f.from = [Math.atan2(f.z - q.z, f.x - q.x), Math.hypot(f.x - q.x, f.z - q.z), f.y + 0.44 - q.y]; f.sec = 0.55 + 0.75 * Math.min(1, d / q.R) + this.r() * 0.25;
    f.col.setSensor(true); f.body.setGravityScale(0, true); f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ev.push({ e: 'foePulled', p: [f.x, f.y + 0.4, f.z] });
  }
  stepPulled(f) {
    const q = f.well, k = clamp01(f.t / f.sec), a = f.from[0] - 5.4 * k * k, r = f.from[1] * (1 - k ** 2.3);
    if (!this.wells.includes(q)) { f.state = 'dizzy'; f.t = 0; f.tilt = 0; f.col.setSensor(false); f.body.setGravityScale(1, true); return; } // time ran back, and there never was one
    if (k >= 1) { f.x = q.x; f.y = q.y - 0.44; f.z = q.z; this.killFoe(f, 0, 0, 0, [q.x, q.y, q.z]); return; }
    const x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r, y = Math.max(q.y + f.from[2] * (1 - k ** 1.4) + Math.sin(k * Math.PI) * 0.7, floorAt(this.H, x, z) + 0.45);
    f.x = x; f.y = y - 0.44; f.z = z; f.yaw += 0.16; f.tilt = k; f.sp = 0; f.body.setTranslation({ x, y, z }, true); f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  stepWells() {
    for (let k = this.wells.length - 1; k >= 0; k--) {
      const q = this.wells[k];
      q.t += DT;
      const f = clamp01(q.t / q.life), pull = 30 + f * 46, R = q.R * (0.55 + 0.6 * f);
      // Tear off the nearest pieces first.
      q.rip += (22 + 95 * f) * q.dmg * DT;
      if (q.rip >= 1) {
        const c = [];
        this.near(q.x, q.y, q.z, R, (i) => {
          if (this.w.shape[i] >= 40) return;
          const o = i * 7, d = Math.hypot(this.pos[o] - q.x, this.pos[o + 1] - q.y, this.pos[o + 2] - q.z);
          if (d < R) c.push([d + this.r() * 1.8, i]);
        });
        c.sort((a, b) => a[0] - b[0]);
        for (const [, i] of c) {
          if (q.rip < 1) break;
          q.rip--;
          if (this.w.shape[i] >= 32) this.fell(i, q.x - this.pos[i * 7], q.z - this.pos[i * 7 + 2], 0.2);
          else this.release(i, 0, 1.5, 0, 2);
        }
        q.rip = Math.min(q.rip, 2);
      }
      const drag = (b, m) => {
        const p = b.translation(this.q3), dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.hypot(dx, dy, dz) + 0.01;
        if (d > R * 1.35) return;
        const core = 0.7 + 1.7 * f, v = b.linvel(this.v3), a = pull * clamp01(1.35 - d / R) * (d < core ? -0.25 : 1);
        // Inwards, round and round, and a brake so they spiral instead of swinging through.
        const tx = -dz / d, tz = dx / d, w = 15 * clamp01(d / 3);
        b.setLinvel({ x: v.x * 0.965 + ((dx / d) * a + tx * w) * DT, y: v.y * 0.965 + ((dy / d) * a + 13) * DT, z: v.z * 0.965 + ((dz / d) * a + tz * w) * DT }, true);
      };
      for (const i of this.loose) { drag(this.body[i]); this.restT[i] = 0; }
      for (const c of this.chunks) {
        if (c.dead) continue;
        if (!c.ids.length) { this.killChunk(c); continue; } // every one of its blocks has been torn off
        drag(c.body); if (Math.hypot(c.x - q.x, c.y - q.y, c.z - q.z) < 3.5 && this.time > c.cool) this.crack(c, c.ids[0], 7);
      }
      for (const b of this.balls) if (!b.dead) drag(b.body);
      for (const e of this.foes) if (e.body && e.state !== 'pulled') { const d = Math.hypot(e.x - q.x, e.y - q.y, e.z - q.z); if (d < q.R * 1.15) this.takeIn(e, q, d); }
      if (this.boss && this.n60 % 3 === 0) this.trap(q, false);
      if (q.t >= q.life) {
        this.wells.splice(k, 1); if (q.held && this.boss) this.boss.freed = this.time;
        for (const e of this.foes) if (e.state === 'pulled' && e.well === q) this.killFoe(e, 0, 0, 0, [q.x, q.y, q.z]);
        this.ev.push({ e: 'wellEnd', p: [q.x, q.y, q.z], r: q.R, id: q.id });
        this.blast(q.x, q.y, q.z, q.R * 1.25, 8.5 * q.dmg, { up: 0.25, kind: KIND.hole, dust: true, size: q.size });
      }
    }
  }

  // ------------------------------------------------------------------------------------- big snowballs

  ball(o) {
    const { R } = this, r = o.r, kind = o.kind || 0;
    // Never starts inside a slope.
    if (r > 0.3) for (let i = 0; i < 17; i++) { const d = i ? r * (i > 8 ? 0.85 : 0.5) : 0, a = i * 0.785; o.y = Math.max(o.y, floorAt(this.H, o.x + Math.cos(a) * d, o.z + Math.sin(a) * d) + Math.sqrt(r * r - d * d) + 0.03); }
    const dens = kind === KIND.ice || kind === KIND.glacier || kind === KIND.zero ? 0.75 : kind === KIND.moon ? 0.6 : 0.42;
    const body = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.x, o.y, o.z).setLinvel(o.vx || 0, o.vy || 0, o.vz || 0)
      .setAngvel(o.kind === KIND.shock ? bore(o.vx || 0, o.vy || 0, o.vz || 0, 8.5) : { x: (o.vz || 0) / r, y: 0, z: -(o.vx || 0) / r }).setLinearDamping(0.03).setAngularDamping(0.05).setCcdEnabled(true).setCanSleep(true));
    // In contacts it is five times as heavy as snow is, so that rubble does not push it about.
    const col = this.world.createCollider(R.ColliderDesc.ball(r).setDensity(dens * 5 * (o.heavy ? 1.7 : 1)).setFriction(kind === KIND.ice ? 0.35 : 1.1).setRestitution(0).setCollisionGroups(grp(B.ball)), body);
    const b = { id: this.nextId++, r, r0: r, kind, body, col, born: this.time, made: this.time, stuck: [], still: 0, dmg: 1, grow: 1, own: 0, max: 5, life: 26, heft: dens * (o.heavy ? 1.7 : 1) * 4.19, tear: -9, x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, vx0: o.vx || 0, vy0: o.vy || 0, vz0: o.vz || 0, air: 1, ...o, dead: false };
    this.tags.set(col.handle, T_BALL + b.id); if (kind === KIND.hole || kind === KIND.fold) body.setGravityScale(fallOf(kind) / 13, true); if (kind === KIND.fold) body.setAngvel({ x: 0, y: 0, z: 0 }, true); // it does not roll through the air: it keeps its face to whoever threw it
    if (this.stopT > 0 && !o.ride) { b.halt = { x: b.vx, y: b.vy, z: b.vz, t: 0 }; this.pause(body, { b }); }
    this.balls.push(b);
    const mine = this.balls.filter((q) => !q.dead && !q.wave);
    if (mine.length > 7) { const old = mine.find((q) => q !== this.pl.ride); if (old) this.burst(old, 0); }
    return b;
  }

  ballsBefore() {
    const { R } = this;
    for (const b of this.balls) {
      if (b.dead) continue;
      const v = b.body.linvel(this.v3), p = b.body.translation(this.q3);
      b.x = p.x; b.y = p.y; b.z = p.z; b.vx = v.x; b.vy = v.y; b.vz = v.z;
      let sp = Math.hypot(v.x, v.y, v.z);
      // On a slope it is the side of the ball that touches, not its lowest point.
      const age = this.time - b.born, ground = floorAt(this.H, b.x, b.z), gx = (floorAt(this.H, b.x + 0.6, b.z) - floorAt(this.H, b.x - 0.6, b.z)) / 1.2, gz = (floorAt(this.H, b.x, b.z + 0.6) - floorAt(this.H, b.x, b.z - 0.6)) / 1.2, cs = 1 / Math.hypot(gx, 1, gz), touching = (b.y - ground) * cs - b.r < 0.12, hit = (b.vx0 * gx - b.vy0 + b.vz0 * gz) * cs;
      const onIce = heightAt(this.H, b.x, b.z) < LAKE.level;
      // The folded world opens where it touches the first thing, whatever that is, or where it is after six seconds.
      if (b.kind === KIND.fold) { b.air += DT; this.skills.lean(b, v); if (!b.touched && sp > 1.2) this.plow(b, v, sp); if (b.touched || (touching && age > 0.08) || age > DRIFT || Math.hypot(b.x, b.z) > 150) this.detonate(b); continue; }
      if (touching && b.air > 0.35 && hit > (b.kind === KIND.ice ? 3.2 : 5)) {
        const k = hit;
        const hard = clamp01((k - 11) / 16); this.ev.push({ e: 'thump', p: [b.x, ground, b.z], r: b.r, v: k, k: b.kind, d: [b.vx0, b.vz0], n: b.hurled || 0, h: b.heavy && !b.wave ? 1 : 0 });
        if (b.heavy) { this.blast(b.x, ground, b.z, b.r * 2.6, 0.9 + b.r * 0.7, { up: 1.3, boss: 0 }); if (!b.wave && b.r > 0.8 && k > 8) this.jolt(b.x, b.z, 3 + b.r * 4.5); }
        else if (b.hurled && k > 13 && !BURSTS.has(b.kind)) this.blast(b.x, ground + 0.3, b.z, b.r * (1.5 + 1.2 * hard) + 0.6, (0.4 + b.r * 0.5) * (0.4 + hard) * b.dmg, { up: 1.2, boss: 0, freeze: b.kind === KIND.ice });
        if (b.r > (b.hurled ? 0.9 : 1.3) && k > 8 && !onIce && b.kind !== KIND.ice) this.crater(b.x, b.z, b.r * (1.1 + 0.5 * hard), b.r * (0.16 + 0.1 * hard));
        // Ice does not roll out: it leaps on, twice, and a crown of crystals stands where it struck. The third time it shatters and its splinters fly on.
        if (b.kind === KIND.ice && b.r > 0.75 && !b.wave && this.pl.ride !== b && this.stopT <= 0) {
          const f = Math.hypot(v.x, v.z), dx = v.x / (f + 1e-3), dz = v.z / (f + 1e-3), at = [b.x, ground, b.z]; b.hops = (b.hops || 0) + 1;
          if (b.hops > 2 || f < 3) {
            this.burst(b, Math.max(15, k)); this.ev.push({ e: 'hail', p: [b.x, b.y, b.z], d: [dx, dz], r: b.r });
            [4.5, 8.5, 12.5].forEach((q, j) => { const x = at[0] + dx * q, z = at[2] + dz * q; this.fuses.push({ t: this.time + 0.1 + j * 0.09, f: () => this.blast(x, floorAt(this.H, x, z) + 0.4, z, 2.6 + b.r * 0.7, (0.7 + b.r * 0.6) * b.dmg, { freeze: true, up: 0.4 }) }); });
            continue;
          }
          const s = Math.max(f * 1.04, 9) / (f + 1e-3); v.x *= s; v.z *= s; v.y = 10.4 - b.hops * 1.5 + Math.max(v.x * gx + v.z * gz, -4); b.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); b.vx = v.x; b.vy = v.y; b.vz = v.z;
          this.ev.push({ e: 'iceHop', p: at, d: [dx, dz], r: b.r, n: b.hops }); this.blast(at[0], ground + 0.5, at[2], b.r * 2.1 + 1.4, (0.6 + b.r * 0.7) * b.dmg, { freeze: true, up: 0.6 });
        }
      }
      if (touching && b.air > 0.2 && this.pl.ride === b) this.skills.landed(b, hit);
      b.air = touching ? 0 : b.air + DT; if (!touching) this.skills.lean(b, v);
      b.vx0 = v.x; b.vy0 = v.y; b.vz0 = v.z;
      if (b.wave && b.air > 0.05) { v.y -= 28 * DT; b.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); }

      if (this.pl.ride === b) {
        // The rider leans, the ball follows.
        const i = this.input, top = (11 + b.r * 1.6) * this.pl.up.speed * (i.sprint ? 1.25 : 1), a = 17;
        const tx = i.mx * top, tz = i.mz * top, moving = Math.hypot(i.mx, i.mz) > 0.1;
        const g = touching ? 1 : 0.25, dx = tx - v.x, dz = tz - v.z, l = Math.hypot(dx, dz), m = Math.min(l, (moving ? a : 7) * g * DT);
        if (l > 1e-3) { v.x += (dx / l) * m; v.z += (dz / l) * m; b.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); if (touching) b.body.setAngvel({ x: v.z / b.r, y: 0, z: -v.x / b.r }, true); }
        if (moving) this.haul(b, v, i);
        sp = Math.hypot(v.x, v.y, v.z);
        b.born = this.time - 1;
      }

      // Rolling over snow picks the snow up.
      const flat = Math.hypot(v.x, v.z);
      if (touching && !onIce && b.kind !== KIND.ice && b.kind !== KIND.moon && b.r < b.max && flat > 1) {
        const dr = ((0.056 * flat) / (1 + b.r * 0.36)) * b.grow * DT;
        b.r += dr; b.col.setRadius(b.r);
        b.body.setTranslation({ x: p.x, y: p.y + dr, z: p.z }, true);
      }

      if (this.stumps.size && b.r > 0.85 && flat > 1.5 && b.y - b.r < ground + 1) for (const i of [...this.stumps.keys()]) { const t = this.w.trees[i - this.w.firstTree]; if (Math.abs(t.x - b.x) < b.r * 0.7 && Math.abs(t.z - b.z) < b.r * 0.7 && this.time - this.relT[i] > 1.2) this.unstump(i, true); }
      if (sp > 1.2) this.plow(b, v, sp);
      if (BURSTS.has(b.kind)) {
        if (b.touched || (touching && age > 0.08) || (b.kind === KIND.hole && age > HOVER)) this.detonate(b);
      } else if (this.pl.ride !== b) {
        b.still = sp < 1.1 ? b.still + DT : 0;
        if (b.wave && (b.still > 0.4 || age > b.life)) this.burst(b, 2);
        else if (age > b.life && b.still > 1) this.burst(b, 0);
      }
      if (b.y < -30 || Math.hypot(b.x, b.z) > 186) this.burst(b, 0);
    }
  }

  // With somebody on it a ball gets up every slope that is not a wall, slowly if it has to: it never just stays lying there.
  haul(b, v, i) {
    const l = Math.hypot(i.mx, i.mz), x = i.mx / l, z = i.mz / l; let s = 0, best = -1e9;
    for (let k = 0; k < 0.97; k += 0.08) { const c = Math.sqrt(1 - k * k), h = floorAt(this.H, b.x + x * b.r * k, b.z + z * b.r * k) + b.r * c; if (h > best) { best = h; s = k / c; } } // where the ball touches the slope: as steep as it is there
    if (s < 0.3 || s > 3 || b.y - best > 0.3) return; b.air = Math.min(b.air, 0.06);
    const go = v.x * x + v.z * z, want = lerp(8, 4.2, clamp01((s - 0.3) / 1.2)); if (go > want) return;
    const k = Math.min(want - go, (20 + 24 * s) * DT); v.x += x * k; v.z += z * k; v.y = Math.max(v.y, (go + k) * s + 0.4);
    b.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); b.body.setAngvel({ x: v.z / b.r, y: 0, z: -v.x / b.r }, true);
  }

  // The front of a big ball tears through what is weaker than it is.
  plow(b, v, sp) {
    const { R } = this, hits = [];
    const reach = b.r * 1.015 + 0.06;
    this.world.intersectionsWithShape({ x: b.x + v.x * DT * 1.2, y: b.y + v.y * DT * 1.2, z: b.z + v.z * DT * 1.2 }, ID, new R.Ball(reach), (c) => {
      const t = this.tags.get(c.handle);
      if (t !== undefined && t !== T_BALL + b.id && t !== T_GROUND && t !== T_PLAYER) hits.push(t);
      return true;
    }, undefined, grp(B.ball, ALL & ~B.ground & ~B.player));
    if (!hits.length) return;
    const mass = b.heft * b.r ** 3, hard = (b.kind === KIND.ice ? 2.6 : b.kind === KIND.moon ? 40 : 1) * (b.heavy ? 1.6 : 1) * b.dmg;
    let e = mass * sp * sp * 0.07 * hard, e0 = e, lost = 0, first = false;
    const dx = v.x / sp, dy = v.y / sp, dz = v.z / sp, r = this.r;
    let s0;
    for (const t of hits) {
      if (t >= T_BOSS && t < T_PLAYER) {
        if (b.kind === KIND.fold) { b.touched = b.onBoss = true; continue; }
        if ((b.bossT || 0) < this.time) { b.bossT = this.time + 0.5; this.ev.push({ e: 'bossHit', part: t - T_BOSS, p: [b.x + dx * b.r, b.y, b.z + dz * b.r], d: clamp(b.r * (sp < 22 ? sp : 22 + (sp - 22) * 0.42) * 1.9 * b.dmg, 6, 130), k: b.kind, r: b.r, pay: b.pay, m: b.dmg, s: sizeOf(b.r), v: sp, dir: [dx, dz], in: b.drawn }); b.touched = true; b.onBoss = true; if (b.kind === 0) { this.burst(b, sp); return; } }
        continue;
      }
      if (t >= T_FOE && t < T_GROUND && b.kind === KIND.fold) { const f = this.foes.find((q) => q.id === t - T_FOE); if (f && f.state !== 'dead') b.touched = true; continue; }
      if (t >= T_FOE && t < T_GROUND) { const f = this.foes.find((q) => q.id === t - T_FOE); if (f && f.state !== 'dead' && f.state !== 'climb' && f.state !== 'pulled') { if (this.pl.ride === b && f.state === 'leap') this.climb(f, b); else if (b.r > 0.7) this.stickFoe(f, b); else this.hurtFoe(f, 60 * b.r, dx, dz); } continue; }
      if (t >= T_BALL) continue;
      const i = t, st = this.st[i];
      if (st === ST.HELD || st === ST.CHUNK || st === ST.ICE) {
        b.touched = true;
        if (BURSTS.has(b.kind)) { b.on = i; continue; }
        const need = this.tough(i) * 1.15;
        if (need > e) continue;
        e -= need; lost += Math.min(this.g.mass[i], mass * 0.2); if (s0 === undefined) { s0 = this.time - b.tear > 0.7; first = s0; }
        const o = i * 7, ox = this.pos[o] - b.x, oy = this.pos[o + 1] - b.y, oz = this.pos[o + 2] - b.z, l = Math.hypot(ox, oy, oz) + 0.1;
        if (b.kind === KIND.ice) { this.setFrost(i, 1); if (i < this.w.nBlocks) for (const j of this.g.adj[i]) this.setFrost(j, 1); }
        if (this.frost[i] > 0.5 || FRAGILE.has(this.w.mat[i])) { this.shatter(i, sp * 0.4); continue; }
        const s = this.w.shape[i];
        if (s >= 32 && s < 40 && b.r < 2.6) { this.fell(i, dx, dz, clamp(sp * 0.16, 0.8, 2.2)); this.ev.push({ e: 'bump', p: [this.pos[o], b.y, this.pos[o + 2]], v: sp, m: MAT.timber, s: 1.4 }); continue; }
        const k = sp * (0.62 + r() * 0.3), out = sp * 0.26;
        if (b.r > 0.85 && this.big[i] < b.r * 0.62 && b.stuck.length < 14 + b.r * 26 && r() < 0.34) { this.markDown(i); this.leave(i); this.stick(i, b); }
        else this.release(i, dx * k + (ox / l) * out, dy * k * 0.5 + (oy / l) * out + 1.4 + r() * 1.2, dz * k + (oz / l) * out, 6);
      } else if (st === ST.LOOSE && b.r > 0.75 && this.big[i] < b.r * 0.6 && b.stuck.length < 14 + b.r * 26 && this.time - this.relT[i] > 0.5 && r() < 0.22) {
        this.leave(i); this.stick(i, b);
      }
    }
    if (e < e0) {
      this.ev.push({ e: 'plow', p: [b.x + dx * b.r * 0.9, b.y + dy * b.r * 0.9, b.z + dz * b.r * 0.9], r: b.r, v: sp, n: hits.length });
      const k = clamp(mass / (mass + lost * 0.055), b.heavy ? 0.965 : 0.92, 1), W = b.heavy && !b.wave ? 1 : 0;
      b.tear = this.time; b.kx = v.x * k; b.ky = v.y * k; b.kz = v.z * k;
      b.body.setLinvel({ x: b.kx, y: b.ky, z: b.kz }, true);
      // The first blow goes through the whole wall, not only the hole the ball makes.
      if (first && b.r > 0.75 && sp > 6) this.blast(b.x + dx * b.r * 0.8, b.y + dy * b.r * 0.8, b.z + dz * b.r * 0.8, (b.r * 1.7 + 0.7) * (1 + W * 0.8), (0.55 + b.r * 0.75) * clamp(sp / 13, 0.5, 1.8) * Math.min(1.6, b.dmg) * (1 + W * 1.4), { dir: [dx, 0.12, dz], up: 0.2, noFoes: true, boss: 0 });
    }
  }

  stick(i, b) {
    const o = i * 7, q = b.body.rotation(this.q4), inv = [-q.x, -q.y, -q.z, q.w];
    let dx = this.pos[o] - b.x, dy = this.pos[o + 1] - b.y, dz = this.pos[o + 2] - b.z;
    const l = Math.hypot(dx, dy, dz) + 1e-3, h = Math.min(this.w.half[i * 3], this.w.half[i * 3 + 1], this.w.half[i * 3 + 2]), d = b.r - h * 0.25;
    const p = quatRot(inv, (dx / l) * d, (dy / l) * d, (dz / l) * d), r = quatMul(inv, [this.pos[o + 3], this.pos[o + 4], this.pos[o + 5], this.pos[o + 6]]);
    this.loc.set([...p, ...r], o);
    this.st[i] = ST.STUCK; this.owner[i] = b; this.sent[i] = 1;
    b.stuck.push(i);
    this.ev.push({ e: 'stick', p: [b.x + (dx / l) * d, b.y + (dy / l) * d, b.z + (dz / l) * d], m: this.w.mat[i] });
  }

  // Heat takes snow off a ball, and the last of it falls apart.
  melt(b, dr, p) {
    if (b.dead || b.kind === KIND.moon) return;
    if (b.kind === KIND.ice) dr *= 0.5;
    const r = b.r - dr;
    if (r < 0.62) { this.burst(b, 1.5); return; }
    const k = r / b.r, t = b.body.translation(this.q3), low = t.y - b.r < floorAt(this.H, t.x, t.z) + 0.15;
    b.r = r; b.col.setRadius(r);
    if (low) b.body.setTranslation({ x: t.x, y: t.y - dr, z: t.z }, true);
    for (const i of b.stuck) for (let j = 0; j < 3; j++) this.loc[i * 7 + j] *= k;
    if (p) this.ev.push({ e: 'melt', p, r: clamp(dr * 4, 0.3, 1.6) });
  }

  detonate(b) {
    const p = [b.x + b.vx * DT, b.y, b.z + b.vz * DT], r = b.r, size = sizeOf(r);
    this.burst(b, 0, true);
    if (b.kind === KIND.fire) this.explode({ x: p[0], y: p[1], z: p[2], kind: KIND.fire, own: b.own, dmg: b.dmg, split: b.split, pay: b.pay, size }, 3 + r * 4.4, (3.2 + r * 2.5) * b.dmg);
    else if (b.kind === KIND.shock) this.shock(p, 4 + r * 5, b.dmg * (1 + r * 0.35), size);
    else if (b.kind === KIND.frostfire) this.frostfire(p, b.on ?? 1e9, (70 + r * 230) * b.dmg, size);
    else if (b.kind === KIND.hole) this.openWell(p, 9 + r * 6.5, b.dmg * (1 + r * 0.4), size, b.onBoss);
    else if (b.kind === KIND.glacier) this.glacier(p, 0.45 + r * 0.8, b.dmg, size);
    else if (b.kind === KIND.zero) this.deepFreeze(p, 10 + r * 3.5, b.dmg * (1 + r * 0.3), size);
    else if (b.kind === KIND.fold) this.ev.push({ e: 'fold', p, r });
  }

  burst(b, v = 0, quiet = false) {
    if (b.dead) return;
    b.dead = true;
    if (this.pl.ride === b) { this.pl.ride = null; this.pl.vy = 7; this.ev.push({ e: 'dismount' }); }
    const r = this.r;
    for (const i of b.stuck.slice()) {
      const o = i * 7, dx = this.pos[o] - b.x, dy = this.pos[o + 1] - b.y, dz = this.pos[o + 2] - b.z, l = Math.hypot(dx, dy, dz) + 0.1, k = 2 + v * 0.35;
      this.owner[i] = null;
      this.st[i] = ST.LOOSE; this.looseAt[i] = -1;
      this.makeLoose(i, b.vx * 0.4 + (dx / l) * k, (dy / l) * k + 1, b.vz * 0.4 + (dz / l) * k, 3);
    }
    b.stuck = [];
    this.tags.delete(b.col.handle);
    this.world.removeRigidBody(b.body);
    if (!quiet) {
      this.ev.push({ e: 'burst', p: [b.x, b.y, b.z], r: b.r, k: b.kind, v, d: [b.vx / (v + 0.01), b.vy / (v + 0.01), b.vz / (v + 0.01)] });
      if (v > 4) this.blast(b.x, b.y, b.z, b.r * 1.9 + 0.8, (0.7 + b.r * 1.2) * clamp(v / 12, 0.4, 2) * b.dmg, { dir: [b.vx / (v + 1), 0.2, b.vz / (v + 1)], freeze: b.kind === KIND.ice, boss: 0 });
    }
  }

  ballsAfter() {
    let live = 0;
    for (const b of this.balls) {
      if (b.dead) continue;
      live++;
      const p = b.body.translation(this.q3), v = b.body.linvel(this.v3), q = b.body.rotation(this.q4);
      // Stopped dead by something it could not break.
      const dv = Math.hypot(v.x - b.vx, v.y - b.vy, v.z - b.vz), sp0 = Math.hypot(b.vx, b.vy, b.vz);
      b.x = p.x; b.y = p.y; b.z = p.z;
      // While it tears through something, what it has broken does not stop it.
      if (this.stopT <= 0 && this.time - b.tear < 0.05) {
        const s = Math.hypot(b.kx, b.ky, b.kz) + 1e-6, a = (v.x * b.kx + v.y * b.ky + v.z * b.kz) / s, k = (s * 0.985 - a) * 0.92;
        if (k > 0) b.body.setLinvel({ x: v.x + (b.kx / s) * k, y: v.y + (b.ky / s) * k, z: v.z + (b.kz / s) * k }, true);
        if (b.kind === KIND.ice && s < 7 && this.pl.ride !== b) { this.burst(b, 15); continue; }
      } else if (this.stopT <= 0 && (b.kind === KIND.ice && this.pl.ride !== b ? dv > 5 && sp0 > 6 : dv > 9 + b.r * 1.4 && sp0 > 9) && this.time - b.made > 0.35 && b.kind !== KIND.moon) {
        // The ground only makes it bounce and roll on; a wall that holds is the end of it.
        // On a slope, or at a bank, a big one touches the ground with its side: so the whole of its underside is asked.
        let gap = p.y - b.r - floorAt(this.H, p.x, p.z); const mine = this.pl.ride === b;
        for (let j = 0; j < 24 && gap > 0.3; j++) { const d = b.r * (0.4 + 0.27 * (j >> 3)), a = (j & 7) * 0.7854; gap = Math.min(gap, p.y - Math.sqrt(b.r * b.r - d * d) - floorAt(this.H, p.x + Math.cos(a) * d, p.z + Math.sin(a) * d)); }
        const low = gap < 0.3 && (mine || Math.hypot(v.x - b.vx, v.z - b.vz) < 13 + b.r * 1.4);
        if (!low && (b.kind === KIND.snow || b.kind === KIND.ice)) { this.burst(b, sp0); continue; }
        if (low && (b.kind === KIND.snow || b.kind === KIND.ice)) { const f = Math.hypot(v.x, v.z), g = Math.hypot(b.vx, b.vz); if (f < g * 0.7 && f > 0.5) b.body.setLinvel({ x: v.x * (g * 0.7 / f), y: v.y, z: v.z * (g * 0.7 / f) }, true); }
        b.touched = true;
      }
      for (const i of b.stuck) {
        const o = i * 7, l = this.loc, a = quatRot([q.x, q.y, q.z, q.w], l[o], l[o + 1], l[o + 2]), c = quatMul([q.x, q.y, q.z, q.w], [l[o + 3], l[o + 4], l[o + 5], l[o + 6]]);
        this.pos[o] = p.x + a[0]; this.pos[o + 1] = p.y + a[1]; this.pos[o + 2] = p.z + a[2];
        this.pos[o + 3] = c[0]; this.pos[o + 4] = c[1]; this.pos[o + 5] = c[2]; this.pos[o + 6] = c[3];
        this.sent[i] = 1;
      }
    }
    if (live !== this.balls.length) this.balls = this.balls.filter((b) => !b.dead);
    // The rider stands where the ball is now, not where it was a step ago: at speed that is a hand's breadth of air.
    const p = this.pl, r = p.ride;
    if (r && !r.dead) { p.x = r.x; p.y = r.y + r.r; p.z = r.z; }
  }

  // A sky-fall: moon or comet, straight at a point.
  skyfall(kind, x, z, o = {}) {
    const y = floorAt(this.H, x, z);
    this.rains.push({ kind, x, y, z, t: 0, life: o.life || (kind === KIND.moon ? 3.4 : 1.7), r: o.r || (kind === KIND.moon ? 11 : 5), dmg: o.dmg || 1, dx: o.dx || 0, dz: o.dz || 0, id: this.nextId++, to: o.to });
    this.ev.push({ e: 'skyfall', k: kind, p: [x, y, z], r: o.r || (kind === KIND.moon ? 11 : 5), life: o.life || (kind === KIND.moon ? 3.4 : 1.7), id: this.nextId - 1, d: [o.dx || 0, o.dz || 0] });
  }

  stepSky() {
    for (let k = this.rains.length - 1; k >= 0; k--) {
      const q = this.rains[k];
      q.t += DT;
      const f = clamp01(q.t / q.life);
      // Meant for somebody: until shortly before it comes down it goes along with them. The stove never gets away from it, and in the last
      // second its shadow nails him to the spot.
      const rem = q.life - q.t, him = q.to < 0; if (him && !q.near && rem < 1 && this.boss) { q.near = 1; this.ev.push({ e: 'skyNear', sec: rem }); }
      if (q.to !== undefined && rem > (him ? DT : 0.3)) {
        const e = q.to < 0 ? null : this.foes.find((o) => o.id === q.to && o.state !== 'dead'), b = q.to < 0 ? this.boss : null; let x = e?.x, z = e?.z;
        if (b) { x = z = 0; const n = b.p.length / 4; for (let i = 0; i < n; i++) { x += b.p[i * 4] / n; z += b.p[i * 4 + 2] / n; } }
        if (x !== undefined) { const ux = x - q.x, uz = z - q.z, l = Math.hypot(ux, uz); if (l > 0.05) { const m = Math.min(l, (him ? 70 : 18) * DT); q.x += (ux / l) * m; q.z += (uz / l) * m; q.y = floorAt(this.H, q.x, q.z); if (this.n60 % 3 === 0) this.ev.push({ e: 'skyAt', id: q.id, p: [q.x, q.y, q.z] }); } } else q.to = undefined;
      }
      if (q.kind === KIND.moon) {
        // What is loose under the moon grows light and rises to meet it.
        const R = 20 * f;
        for (const i of this.loose) {
          const o = i * 7, dx = q.x - this.pos[o], dz = q.z - this.pos[o + 2], d = Math.hypot(dx, dz);
          if (d < R) { const b = this.body[i], v = b.linvel(this.v3); b.setLinvel({ x: v.x + dx * 0.006, y: Math.min(v.y + (13 + 5 * (1 - d / R)) * DT, 5), z: v.z + dz * 0.006 }, true); }
        }
      }
      if (q.t < q.life) continue;
      this.rains.splice(k, 1);
      const p = [q.x, q.y, q.z];
      if (q.kind === KIND.moon) {
        this.ev.push({ e: 'moonHit', p, r: q.r });
        this.blast(q.x, q.y + 1, q.z, 13, 15 * q.dmg, { crater: 16, depth: 5.6, shape: 1, up: 0.5, kind: KIND.moon, dust: true });
        this.fuses.push({ t: this.time + 0.7, f: () => {
          this.ev.push({ e: 'moonfall', p, r: q.r });
          this.blast(q.x, q.y + 1, q.z, 25, 17 * q.dmg, { up: 0.7, kind: KIND.moon, dust: true });
          for (let i = 0; i < 9; i++) {
            const a = (i / 9) * TAU + this.r() * 0.4, r = 1.1 + this.r() * 1.1, v = 11 + this.r() * 5;
            this.ball({ kind: 0, r, x: q.x + Math.cos(a) * 9, y: q.y + 4.2 + r, z: q.z + Math.sin(a) * 9, vx: Math.cos(a) * v, vy: 8 + this.r() * 3.5, vz: Math.sin(a) * v, wave: true, life: 7, heavy: true, pay: 'none' }); // over the rim, and down on whatever stands round it
          }
          for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU + this.r() * 0.5, d = i < 3 ? 2 + this.r() * 3 : 6 + this.r() * 5, r = i < 3 ? 1.7 + this.r() * 0.9 : 0.6 + this.r() * 0.9, v = i < 3 ? 2 : 7 + this.r() * 7; this.boulder(7, r, q.x + Math.cos(a) * d, q.y + 2 + r, q.z + Math.sin(a) * d, Math.cos(a) * v, 4 + this.r() * 7, Math.sin(a) * v); }
        } });
      } else {
        this.ev.push({ e: 'boom', p, r: 15, k: KIND.comet });
        this.blast(q.x, q.y + 1, q.z, 18, 15 * q.dmg, { ignite: true, crater: 10, depth: 2.8, up: 0.6, kind: KIND.fire, dust: true, pay: 'comet' });
        this.boulder(8, 1.75, q.x, floorAt(this.H, q.x, q.z) + 1.3, q.z, 0, -1, 0); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + this.r() * 0.5, v = 6 + this.r() * 9, d = 3 + this.r() * 3; this.boulder(8, 0.3 + this.r() * this.r() * 0.9, q.x + Math.cos(a) * d, q.y + 2.5, q.z + Math.sin(a) * d, Math.cos(a) * v, 6 + this.r() * 8, Math.sin(a) * v); }
      }
    }
  }

  avalanche(x, z, dx, dz, dmg = 1) {
    const sx = -dz, sz = dx;
    this.ev.push({ e: 'avalanche', p: [x, floorAt(this.H, x, z), z], d: [dx, dz] });
    // Three ranks, shoulder to shoulder, that stay on the ground.
    for (let k = 0; k < 27; k++) {
      const j = k % 9, row = (k - j) / 9;
      this.fuses.push({ t: this.time + 0.04 + row * 0.3 + this.r() * 0.12, f: () => {
        const s = ((j + 0.2 + this.r() * 0.6) / 9 - 0.5) * 19, b = -7 - this.r() * 2, r = 0.7 + this.r() * (0.95 - row * 0.15), px = x + sx * s + dx * b, pz = z + sz * s + dz * b, v = 18.5 + this.r() * 3;
        this.ball({ kind: 0, r, x: px, y: floorAt(this.H, px, pz) + r + 0.1, z: pz, vx: dx * v, vy: 0.4, vz: dz * v, wave: true, life: 4.6, grow: 1.6, max: 2.4, dmg, pay: 'avalanche' });
      } });
    }
  }

  // ---------------------------------------------------------------------------------------------- time

  stopTime(sec) {
    if (this.stopT > 0) { this.stopT = sec; return; }
    this.stopT = sec;
    this.saved = [];
    for (const i of this.loose) this.pause(this.body[i], { i });
    for (const c of this.chunks) if (!c.dead) this.pause(c.body, { c });
    for (const b of this.balls) if (!b.dead && this.pl.ride !== b) this.pause(b.body, { b });
    for (const f of this.foes) if (f.body) this.pause(f.body, { f });
    this.ev.push({ e: 'timeStop', p: [this.pl.x, this.pl.y, this.pl.z], sec });
  }

  // The valley is a folded sheet of paper (worldfold.js), and inside it time stands still the way the Time Stop Snowball does it.
  // Nothing can hurt the mage meanwhile, and nothing leads out over the rim of the floor that has stayed flat.
  hush(c) { if (this.fold || this.back) return; const n = this.ev.length; this.stopTime(c.sec || 20); this.ev.length = n; this.fold = { x: c.x, z: c.z, r: c.r }; }
  // The lid is off: whatever is small and was inside has been snowed under five times, and everything else goes on.
  foldEnd(c) {
    const o = this.fold; if (!o) return;
    if (c.far > 0) for (const f of this.foes.slice()) if (f.state !== 'dead' && Math.hypot(f.x - o.x, f.z - o.z) < c.far) { f.state = 'dead'; f.t = 0.95; this.dropFoe(f); this.ev.push({ e: 'foeSnowed', i: f.id, p: [f.x, f.y, f.z], yaw: f.yaw }); }
    this.goTime(); this.pl.inv = Math.max(this.pl.inv, c.inv || 1.6);
  }
  // Softly back from the rim, on foot and on a ball.
  within() {
    const o = this.fold, p = this.pl, b = p.ride && !p.ride.dead ? p.ride : null, dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), R = Math.max(12, o.r - 3), e = d - R + 4; if (e <= 0) return;
    const nx = dx / d, nz = dz / d, k = clamp01(e / 4), v = b ? b.body.linvel(this.v3) : { x: p.vx, y: 0, z: p.vz }, out = Math.max(0, v.x * nx + v.z * nz) * k, over = Math.max(0, d - R), m = Math.min(over * 0.16, 0.6);
    if (b) { if (out > 0 || over > 0) b.body.setLinvel({ x: v.x - nx * (out + over * 3), y: v.y, z: v.z - nz * (out + over * 3) }, true); return; }
    p.vx -= nx * out; p.vz -= nz * out; p.x -= nx * (m + out * DT * 0.9); p.z -= nz * (m + out * DT * 0.9);
  }

  // Holds a body where it is and keeps the way it was going. Whatever comes loose while time stands still is held too.
  pause(b, o) { this.saved.push([b, { ...b.linvel() }, { ...b.angvel() }, o]); b.setBodyType(this.R.RigidBodyType.Fixed, false); }

  // Everything goes on exactly where it stopped, and as fast as it was.
  goTime() {
    this.stopT = 0; const quiet = !!this.fold; this.fold = null;
    for (const [b, v, a, o] of this.saved || []) {
      const live = o.i !== undefined ? this.body[o.i] === b : o.c ? !o.c.dead : o.b ? !o.b.dead : o.f.body === b;
      if (!live) continue;
      b.setBodyType(this.R.RigidBodyType.Dynamic, true);
      const w = o.b?.halt || v; b.setLinvel(w, true); b.setAngvel(a, true);
      if (o.b) { o.b.vx = o.b.vx0 = w.x; o.b.vy = o.b.vy0 = w.y; o.b.vz = o.b.vz0 = w.z; if (o.b.halt) { o.b.born = o.b.made = this.time; o.b.dmg *= 1.35; o.b.halt = null; } }
    }
    this.saved = [];
    for (const s of this.shots) if (s.hung) { s.hung = 0; s.dmg *= 1.35; }
    this.ev.push({ e: quiet ? 'unfolded' : 'timeGo', n: this.shots.length });
  }

  // A big one thrown while time stands still: it glides on for a moment along its way, ever slower, and hangs there.
  glide() {
    for (const b of this.balls) {
      const h = b.halt; if (b.dead || !h || h.t >= HALT) continue;
      const s = (1 - h.t / HALT) ** 2 * DT; h.t += DT; h.y -= 13 * s;
      const l = Math.hypot(h.x, h.y, h.z) * s, m = l + b.r * 0.12, u = l > 1e-5 ? s / l : 0;
      const hit = l > 1e-4 && this.world.castShape({ x: b.x, y: b.y, z: b.z }, ID, { x: h.x * u, y: h.y * u, z: h.z * u }, new this.R.Ball(b.r * 0.97), 0, m, true, undefined, grp(B.ball, ALL & ~B.player), undefined, b.body);
      if (hit) { h.t = HALT; continue; } // it stops short of what it is about to meet
      b.x += h.x * s; b.y += h.y * s; b.z += h.z * s; b.vx = h.x; b.vy = h.y; b.vz = h.z;
      b.body.setTranslation({ x: b.x, y: b.y, z: b.z }, false);
    }
  }

  remember() {
    if (this.n60 % HIST_EVERY) return;
    let n = this.loose.length;
    for (const c of this.chunks) if (!c.dead) n += c.ids.length;
    for (const b of this.balls) n += b.stuck.length;
    const a = new Float32Array(n * 8);
    let k = 0;
    const add = (i) => { if (k >= n) return; a[k * 8] = i; for (let j = 0; j < 7; j++) a[k * 8 + 1 + j] = this.pos[i * 7 + j]; k++; };
    for (const i of this.loose) add(i);
    for (const c of this.chunks) if (!c.dead) for (const i of c.ids) add(i);
    for (const b of this.balls) for (const i of b.stuck) add(i);
    this.hist[this.histN % HIST_LEN] = { t: this.time, a, n: k };
    this.histN++;
  }

  // Winds the valley back. Everything that fell flies up along the way it came and joins on again.
  rewind(sec = 8) {
    if (this.back || !this.histN) return;
    if (this.stopT > 0) this.goTime();
    const first = Math.max(0, this.histN - HIST_LEN), at = (k) => this.hist[k % HIST_LEN];
    let k0 = this.histN - 1;
    while (k0 > first && this.time - at(k0).t < sec) k0--;
    const target = at(k0).t;
    const live = new Set();
    for (const b of this.balls.slice()) { for (const i of b.stuck) this.owner[i] = null; const s = b.stuck; b.stuck = []; this.burst(b, 0); for (const i of s) { this.st[i] = ST.GHOST; live.add(i); } }
    for (const i of this.loose.slice()) { this.leave(i); this.st[i] = ST.GHOST; live.add(i); }
    for (const c of this.chunks) if (!c.dead) { const ids = c.ids; c.ids = []; this.killChunk(c); for (const i of ids) { this.owner[i] = null; this.col[i] = null; this.st[i] = ST.GHOST; live.add(i); } }
    this.chunks = []; this.chain = []; this.spread = []; this.rains = []; this.wells = []; this.shots = []; this.fuses = this.fuses.filter((f) => f.t > this.time + 4);
    for (const [i] of this.fires) { this.heat[i] = 0; this.lookDirty[i] = 1; }
    this.fires.clear();
    const gone = this.goneLog.filter((g) => g.t > target && g.i < this.w.firstExtra);
    this.goneLog = this.goneLog.filter((g) => g.t <= target);
    for (let i = this.w.firstExtra; i < this.n; i++) if (this.st[i] === ST.GHOST && !(this.w.tag[i] > 6 && this.relT[i] <= target)) { this.st[i] = ST.SPARE; this.freeSpare.push(i); this.sent[i] = 1; live.delete(i); }
    this.back = { k: this.histN - 1, k0, target, live, gone: gone.sort((a, b) => b.t - a.t), speed: Math.max(0.8, (this.histN - 1 - k0) / 96), f: 0, now: this.time };
    this.ev.push({ e: 'rewind', p: [this.pl.x, this.pl.y, this.pl.z], sec: this.time - target });
  }

  stepBack() {
    const b = this.back, at = (k) => this.hist[((k % HIST_LEN) + HIST_LEN) % HIST_LEN];
    b.f += 1;
    const n = Math.min(b.speed, 0.15 + b.f * 0.04);
    b.acc = (b.acc || 0) + n;
    const k = Math.max(b.k0, b.k - Math.floor(b.acc));
    const s = at(k);
    b.now = Math.max(b.target, this.time - b.acc * HIST_EVERY * DT);
    while (b.gone.length && b.gone[0].t > s.t) { const { i } = b.gone.shift(); this.st[i] = ST.GHOST; b.live.add(i); this.char[i] = 0; this.frost[i] = 0; this.lookDirty[i] = 1; }
    for (let q = 0; q < s.n; q++) {
      const i = s.a[q * 8];
      if (this.st[i] !== ST.GHOST) continue;
      const o = i * 7;
      for (let j = 0; j < 7; j++) this.pos[o + j] = s.a[q * 8 + 1 + j];
      this.sent[i] = 1;
      const f = this.foes; // debris on its way home hits whoever stands there
      for (const e of f) if (Math.abs(e.x - this.pos[o]) < 0.9 && Math.abs(e.z - this.pos[o + 2]) < 0.9 && Math.abs(e.y - this.pos[o + 1]) < 1.2) this.hurtFoe(e, 30, 0, 0);
    }
    for (const i of b.live) if (this.relT[i] > s.t) { b.live.delete(i); this.rejoin(i); }
    while (this.dug.length && this.dug[this.dug.length - 1].t > s.t) { const h = this.dug.pop(), x = (h.i0 + h.i1) / 2 - HALF, z = (h.j0 + h.j1) / 2 - HALF; putGround(this.H, h); this.remould(h, x, z, h.r); this.ev.push({ e: 'uncrater', p: [x, z], r: h.r, s: h.s }); }
    if (k <= b.k0) {
      for (const i of b.live) { this.looseAt[i] = -1; this.makeLoose(i, 0, 0, 0, 0.1, this.grown[i] <= b.target); }
      this.histN = b.k0 + 1;
      this.lost += this.time - b.target;
      this.back = null;
      this.ev.push({ e: 'rewound', p: [this.pl.x, this.pl.y, this.pl.z] });
    }
  }

  rejoin(i) {
    this.holdBlock(i);
    this.relT[i] = -1;
    this.frost[i] = 0; this.heat[i] = 0; this.char[i] = 0; this.lookDirty[i] = 1;
    const s = this.w.struct[i];
    if (s >= 0) this.structState[s].down = Math.max(0, this.structState[s].down - 1);
    this.back.joined = (this.back.joined || 0) + 1;
    if (this.back.joined % 5 === 0) this.ev.push({ e: 'join', p: [this.pos[i * 7], this.pos[i * 7 + 1], this.pos[i * 7 + 2]], m: this.w.mat[i] });
  }

  // ------------------------------------------------------------------------------------------- the mage

  // Just turned round in the storm: until the page has turned its view as well, its keys still mean the other way.
  stepPlayer() {
    const p = this.pl, i = this.input, late = (p.turns || 0) !== (i.turned || 0) && this.time - p.turnT < 0.5;
    if (late) { i.mx = -i.mx; i.mz = -i.mz; i.yaw += Math.PI; }
    this.tread();
    if (late) { i.mx = -i.mx; i.mz = -i.mz; i.yaw -= Math.PI; }
    this.around(p);
  }

  tread() {
    const p = this.pl, i = this.input, H = this.H, R = this.R;
    p.inv = Math.max(0, p.inv - DT); p.dashCd = Math.max(0, p.dashCd - DT);
    if (p.up.heal && !p.down && p.hp < 100 && this.time - (p.hit ?? -9) > 6) p.hp = Math.min(100, p.hp + p.up.heal * (this.boss ? this.hard.heal : 1) * DT);
    if (p.ride) {
      const b = p.ride;
      if (b.dead) p.ride = null;
      else {
        p.x = b.x; p.z = b.z; p.y = b.y + b.r; p.vx = b.vx; p.vy = 0; p.vz = b.vz; p.ground = true; p.jumps = 0; p.dashes = p.up.dashes; p.air = b.air;
        p.surge = Math.max(0, (p.surge || 0) - DT); if (p.surge > 0) p.dashes = 0;
        if (i.jump && this.skills.leap(b)) i.jump = 0; // the ball takes the jump
        if (i.jump || i.ride) { p.ride = null; p.vy = i.jump ? 9.6 : 6; p.ground = false; p.jumps = 1; this.ev.push({ e: 'jump', p: [p.x, p.y, p.z], d: [p.vx, p.vz], off: b.r }); b.born = this.time; }
        else if (i.dash && p.surge <= 0) { // a blast of snow out of the back of the ball
          const l = Math.hypot(i.mx, i.mz), s = Math.hypot(b.vx, b.vz), d = l > 0.1 ? [i.mx / l, i.mz / l] : s > 2 ? [b.vx / s, b.vz / s] : [-Math.sin(i.yaw), -Math.cos(i.yaw)], v = b.body.linvel(this.v3), k = 9 + b.r * 0.8, q = Math.max(0, v.x * d[0] + v.z * d[1]);
          b.body.setLinvel({ x: lerp(v.x, d[0] * q, 0.6) + d[0] * k, y: v.y, z: lerp(v.z, d[1] * q, 0.6) + d[1] * k }, true); p.surge = 1.6; p.dashes = 0; b.rush = this.time;
          this.ev.push({ e: 'surge', p: [b.x, b.y, b.z], d, r: b.r, v: s });
        }
        i.jump = 0; i.ride = 0; i.dash = 0;
        p.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.86, z: p.z });
        return;
      }
    }
    if (i.ride) {
      i.ride = 0;
      let best = null, bd = 3.2;
      for (const b of this.balls) { if (b.dead || b.r < 0.6) continue; const d = Math.hypot(b.x - p.x, b.z - p.z) - b.r; if (d < bd && Math.abs(b.y - p.y) < b.r + 4) { bd = d; best = b; } }
      if (best) { p.ride = best; best.still = 0; best.wave = false; this.ev.push({ e: 'ride', r: best.r, from: [p.x, p.y, p.z] }); return; }
    }
    p.ice = p.ground && heightAt(H, p.x, p.z) < LAKE.level + 0.02 && p.y < LAKE.level + 0.3;
    let mx = p.down ? 0 : i.mx, mz = p.down ? 0 : i.mz;
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    let top = (i.sprint ? 9.6 : 5.4) * p.up.speed * (i.slow ? 0.62 : 1) * (1 - 0.2 * i.carry);
    if (p.ice) top *= 1.3;
    // The snow step: apart into powder, ahead as a streak of snow, whole again at the end.
    if (i.dash && p.dashes > 0 && p.dash <= 0 && !p.down) {
      const a = l > 0.1 ? [i.mx / l, i.mz / l] : [-Math.sin(i.yaw), -Math.cos(i.yaw)], air = !p.ground && p.air > 0.06;
      // Against the stove only a rested mage goes right through a blow: one step straight after another is just a step.
      const rested = !this.boss || this.time - (p.stepT ?? -9) > this.hard.step * 1.15; p.stepT = this.time; p.tired = !rested;
      p.dashes--; p.dash = STEP; p.dashCd = 0.4; if (rested) { p.inv = Math.max(p.inv, STEP + 0.02); p.safe = this.time + STEP + 0.06; } p.step++;
      p.dx = a[0]; p.dz = a[1]; p.high = air;
      this.ev.push({ e: 'dash', p: [p.x, p.y, p.z], d: a, air });
      if (this.threat()) this.perfect();
    }
    i.dash = 0;
    // With nobody about it is back at once; in a fight it takes its time, one after the other.
    if (p.dashes < p.up.dashes) { p.dashT = Math.min(1, (p.dashT || 0) + DT / (this.boss || this.foes.some((f) => f.away < 30) ? this.hard.step : 0.45)); if (p.dashT >= 1 && p.ground && p.dashCd <= 0) { p.dashT = 0; p.dashes++; } } else p.dashT = 0;
    const was0 = p.skate; p.carve *= 0.86; p.skate = false;
    const own = this.skills.move(i, mx, mz, l); // on a wall, on the scarf, on the way down as a snowball: these have the say
    if (p.dash > 0) {
      p.dash -= DT;
      const u = 1 - clamp01(p.dash / STEP), s = 31 * (u < 0.75 ? 1 : lerp(1, 0.5, (u - 0.75) * 4));
      p.vx = p.dx * s; p.vz = p.dz * s; p.vy = p.high ? Math.max(p.vy, 0) * 0.5 : Math.min(p.vy, 0);
      this.through();
      if (p.dash <= 0) { const o = i.sprint ? 13 : 9; p.vx = p.dx * o; p.vz = p.dz * o; if (p.high) p.vy = 2.4; this.ev.push({ e: 'dashEnd', p: [p.x, p.y, p.z], d: [p.dx, p.dz], air: p.high }); }
    } else if (own) p.ground = false;
    else if (i.sprint && p.ground && !p.down && !i.slow && (l > 0.1 || was0)) this.skate(p, i, mx, mz, l);
    else {
      const s = Math.hypot(p.vx, p.vz), over = s > top + 0.5;
      if (over && !p.ground && l > 0.1 && p.vx * mx + p.vz * mz > 0) { // speed from the ground is kept in the air, and steered
        const a = clamp(Math.atan2((p.vx * mz - p.vz * mx) / s, (p.vx * mx + p.vz * mz) / s), -2.2 * DT, 2.2 * DT), c = Math.cos(a), q = Math.sin(a), k = 1 - (1.6 * DT) / s, x = p.vx, z = p.vz;
        p.vx = (x * c - z * q) * k; p.vz = (x * q + z * c) * k;
      } else {
        const acc = p.ground ? (p.ice ? 9 : s > top + 1 ? 34 : 62) : 22, dx = mx * top - p.vx, dz = mz * top - p.vz, d = Math.hypot(dx, dz);
        const a = Math.min(d, (over && !p.ground ? 7 : l < 0.05 && !p.ground ? 8 : acc) * DT);
        if (d > 1e-4) { p.vx += (dx / d) * a; p.vz += (dz / d) * a; }
        if (was0 && p.ground && s > 9 && l < 0.1 && !i.sprint) this.ev.push({ e: 'skid', p: [p.x, p.y, p.z], v: s, d: [p.vx / s, p.vz / s] });
      }
    }
    // Jump, second jump, glide.
    if (p.ground) { p.jumps = 0; p.air = 0; } else p.air += DT;
    let snap = p.ground;
    if (i.jump && !p.down && !own) {
      if (p.ground || p.air < 0.12 && p.jumps === 0) { p.vy = 8.9 * (1 - 0.07 * i.carry); p.jumps = 1; snap = false; p.ground = false; this.ev.push({ e: 'jump', p: [p.x, p.y, p.z], d: [p.vx, p.vz], skate: was0 }); }
      else if (p.jumps < 2) { p.vy = 8.9; p.jumps = 2; if (l > 0.1) { const k = Math.max(top, 7, Math.hypot(p.vx, p.vz) * 0.92); p.vx = mx * k; p.vz = mz * k; } this.ev.push({ e: 'jump2', p: [p.x, p.y, p.z], d: [p.vx, p.vz] }); }
    }
    i.jump = 0;
    const falling = p.vy < 0;
    p.glide = !!(p.up.glide && i.glide && !p.ground && falling && p.air > 0.15 && !p.down && !own);
    if (p.glide) {
      p.vy = lerp(p.vy, -2.0, 0.14);
      const f = 13; if (l > 0.1) { p.vx = lerp(p.vx, mx * f, 0.03); p.vz = lerp(p.vz, mz * f, 0.03); }
    } else if (p.dash <= 0 && !own) p.vy -= (falling ? 27 : 21) * DT;
    if (p.lift) { p.vy = p.lift; p.lift = 0; snap = false; p.ground = false; }
    p.vy = Math.max(p.vy, this.skills.dive ? -50 : -42);

    if (snap && p.vy <= 0) this.ctl.enableSnapToGround(0.5); else this.ctl.disableSnapToGround();
    if (p.hop && !this.hopping(p, i, l, own)) p.hop = null;
    let gx = 0, gz = 0; if (this.tug && (this.tug.t -= DT) <= 0) this.tug = null; const W = this.stopT > 0 ? null : this.tug || this.draw; if (W && !p.down && p.dash <= 0 && (W.x || W.z)) { const dx = W.x - p.x, dz = W.z - p.z, d = Math.hypot(dx, dz) + 0.01; if (d < W.R) { const v = W.k * (1.1 - 0.6 * (d / W.R)) * Math.min(1, W.t * 3); gx = (dx / d) * v; gz = (dz / d) * v; } }
    // The ground itself is no obstacle to look for: its height is known everywhere, and whoever walks is simply put on it.
    // Only what stands on it can be run into. So no crease, bank or rim of it can ever hold anybody back.
    const k0 = p.ground && !own ? this.uphill(p.x, p.y, p.z, p.vx + gx, p.vz + gz) : 1, [wx, wz] = this.cliff(p, (p.vx * k0 + gx) * DT, (p.vz * k0 + gz) * DT);
    const f0 = floorAt(H, p.x, p.z), f1 = floorAt(H, p.x + wx, p.z + wz), earth = snap && p.y < f0 + 0.06;
    this.ctl.computeColliderMovement(p.col, { x: wx, y: earth ? Math.max(f1 - p.y, -0.5) : (snap ? Math.min(p.vy, -1.5) : p.vy) * DT, z: wz }, undefined,
      grp(B.player, B.held | B.ball | B.boss | B.chunk | B.tree | (this.skills.dive || this.skills.hook?.zip ? 0 : B.loose)));
    const m = this.ctl.computedMovement(), was = p.ground, vy = p.vy;
    m.y += this.settled(p, m, snap, earth);
    p.x += m.x; p.y += m.y; p.z += m.z; const dove = this.skills.moved(m);
    const free = this.shove(p, i, m, wx, wz, mx, mz, l, own, k0);
    // Lost speed against a wall is lost. Uphill the way over the ground is shorter than the way up the slope: that is no wall.
    const ax = m.x / DT - gx, az = m.z / DT - gz, h2 = m.x * m.x + m.z * m.z, keep = 0.8 * k0 * (p.ground && m.y > 0 && h2 > 1e-9 ? h2 / (h2 + m.y * m.y) : 1);
    if (!free && Math.abs(ax) < Math.abs(p.vx) * keep) p.vx = lerp(p.vx, ax, 0.5);
    if (!free && Math.abs(az) < Math.abs(p.vz) * keep) p.vz = lerp(p.vz, az, 0.5);
    if (p.vy > 0 && m.y < p.vy * DT * 0.4 && !p.hop) p.vy = 0;
    if (p.ground) { if (!was && vy < -5 && !dove && !own) { this.ev.push({ e: 'land', p: [p.x, p.y, p.z], v: -vy, d: [p.vx, p.vz] }); if (vy < -14.5) this.stomp(p, clamp01((-vy - 14.5) / 16)); } p.vy = 0; }
    p.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.86, z: p.z });
    // Shoulder small rubble aside.
    const sp = Math.hypot(p.vx, p.vz), storm = p.dash > 0, reach = storm ? 2.4 : p.skate ? 0.95 : 0.62, large = storm ? 0.85 : 0.52, kick = storm ? 7 : 1.6;
    if (sp > 0.6) for (const j of this.loose) {
      const o = j * 7, dx = this.pos[o] - p.x, dz = this.pos[o + 2] - p.z, dy = this.pos[o + 1] - p.y;
      if (dy < 1.8 && dy > -0.5 && dx * dx + dz * dz < reach && this.big[j] < large) {
        const d = Math.hypot(dx, dz) + 0.05, b = this.body[j], k = storm ? 0.3 : 0.7;
        b.setLinvel({ x: p.vx * k + (dx / d) * kick, y: 1 + this.r() * (storm ? 5 : 1), z: p.vz * k + (dz / d) * kick }, true);
        this.restT[j] = 0;
      }
    }
  }

  // Uphill the same strides carry less far; downhill they carry as far as ever, until it gets really steep.
  uphill(x, y, z, vx, vz) {
    const v = Math.hypot(vx, vz); if (v < 0.3) return 1;
    const f = floorAt(this.H, x, z); if (y > f + 0.12) return 1; // on boards or stones
    const s = (floorAt(this.H, x + (vx / v) * 0.5, z + (vz / v) * 0.5) - f) / 0.5; if (s < 0) { const d = Math.max(0, -s - 0.5); return 1 / Math.sqrt(1 + d * d); }
    return Math.max(0.3, 1 / Math.sqrt(1 + 0.85 * s * s));
  }

  // The one thing of the ground that is a wall: the rock on both sides of the frozen fall, as steep as a house and higher. Along it one slides. The ice of the fall stands out from the rock.
  cliff(p, x, z) {
    const H = this.H, v = Math.hypot(x, z); if (v < 1e-4) return [x, z];
    const q = p.z > FALL.z - 4 && streamDistance(p.x, p.z) < 6 ? 2.1 : 1.2, X = p.x + (x / v) * q, Z = p.z + (z / v) * q; if (floorAt(H, X, Z) - p.y < 2.9) return [x, z];
    const a = p.x + (x / v) * q * 0.75, b = p.z + (z / v) * q * 0.75, e = 0.7; let gx = heightAt(H, a + e, b) - heightAt(H, a - e, b), gz = heightAt(H, a, b + e) - heightAt(H, a, b - e); const g = Math.hypot(gx, gz) + 1e-6; gx /= g; gz /= g;
    const d = x * gx + z * gz; if (d > 0) { x -= gx * d; z -= gz * d; }
    return floorAt(H, p.x + x, p.z + z) - p.y > 0.7 ? [0, 0] : [x, z];
  }

  // Where the feet are after a step: on the ground, on something that stands on it, or in the air. Returns by how much the ground lifts them.
  settled(p, m, snap, earth) {
    const y = p.y + m.y, f = floorAt(this.H, p.x + m.x, p.z + m.z);
    let on = this.ctl.computedGrounded() && p.vy <= 0.01, up = 0;
    if (y <= f + 0.001) { up = f - y; if (p.vy <= 0.01 || up > 0.02) on = true; }
    else if (!on && snap && p.vy <= 0 && (earth || p.y < f + 0.55) && y - f < 0.5) { up = f - y; on = true; }
    if (!on && p.vy < -2 && m.y > -0.004) on = true; // wedged between two pieces: that is standing as well, and from there one can leap
    p.ground = on; return up;
  }

  // What lies loose is taken along at the pace of the one who walks into it, however heavy it is; if it cannot get away it
  // falls to pieces. Over whatever does not reach to the breast goes a small leap. True: this was no wall.
  shove(p, i, m, wx, wz, mx, mz, l, own, k0) {
    if (own || p.down || p.dash > 0 || l < 0.1) { p.stuck = 0; return false; }
    const x = mx / l, z = mz / l, v = Math.max(Math.hypot(wx, wz) / DT, 3.4 * l), want = Math.max(Math.hypot(wx, wz), 4.2 * l * k0 * (i.slow ? 0.6 : 1) * DT), got = m.x * x + m.z * z, L = [];
    for (let k = this.ctl.numComputedCollisions() - 1; k >= 0; k--) {
      const c = this.ctl.computedCollision(k), j = c?.collider ? this.tags.get(c.collider.handle) : undefined;
      if (j === undefined || j >= T_BALL || this.st[j] !== ST.LOOSE || !this.body[j] || L.includes(j)) continue;
      const o = j * 7, dx = this.pos[o] - p.x, dz = this.pos[o + 2] - p.z; if (Math.abs(c.normal1.y) > 0.8 || dx * x + dz * z < -0.1) continue;
      L.push(j); if (this.stopT > 0) continue; const b = this.body[j], q = b.linvel(this.v3), s = Math.min(v * 1.06, 11), side = clamp(dx * -z + dz * x, -1, 1) * 0.35, r = Math.max(this.big[j] * 0.8, 0.3);
      b.setLinvel({ x: (x - z * side) * s, y: clamp(q.y, -2, 0.6), z: (z + x * side) * s }, true); this.restT[j] = 0;
      if (this.w.shape[j] >= 40) b.setAngvel({ x: (z * s) / r, y: 0, z: (-x * s) / r }, true); // a lump rolls
    }
    if (L.length && got < 0 && got > -0.3) { p.x -= x * got; p.z -= z * got; } // a piece that turns over does not push anybody back
    p.stuck = got < want * 0.4 ? (p.stuck || 0) + DT : Math.max(0, (p.stuck || 0) - 3 * DT);
    if (p.stuck > 0.05 && p.ground && !p.hop && (!L.length || p.stuck > 0.12)) this.vault(p, x, z, v);
    // A fence, a cart, a stone: seen a stride ahead, so that the leap begins before one bumps into it.
    else if (p.ground && !p.hop && !L.length && v > 3 && (p.vx * x + p.vz * z) > v * 0.8) {
      const q = this.world.castShape({ x: p.x, y: p.y + 0.96, z: p.z }, this.legs[2], { x, y: 0, z }, this.legs[0], 0, v * 0.17, true, undefined, grp(B.player, B.held | B.chunk | B.tree));
      if (q && Math.abs(q.normal1.y) < 0.8 && (x * q.normal1.x + z * q.normal1.z) < -0.3) this.vault(p, x, z, v, q.time_of_impact);
    }
    if (p.stuck > 0.24 && L.length) { for (const j of L) { this.ev.push({ e: 'rubble', i: j }); this.shatter(j, 4); } p.stuck = 0.1; }
    // Caught inside something that closed round the mage: lifted out of it.
    if (p.stuck > 0.35 && !p.hop && this.world.intersectionWithShape({ x: p.x, y: p.y + 0.9, z: p.z }, this.legs[2], this.legs[1], undefined, grp(B.player, B.held | B.chunk | B.tree | B.loose))) { p.y += 5 * DT; p.vy = 0; }
    return L.length > 0 || !!p.hop;
  }

  // Is there room on top of what is in the way, no higher than the breast? Bare ground is never in the way: over that nobody leaps.
  vault(p, x, z, v, far = 0) {
    const [ball, body, id] = this.legs, w = this.world, G = grp(B.player, B.held | B.chunk | B.tree | B.loose | B.boss | B.ball), top = 1.3, at = (a, b, c) => ({ x: a, y: b, z: c });
    const o = p.hopAt, n = o && this.time - o[2] < 2 && Math.hypot(p.x - o[0], p.z - o[1]) < 0.8 ? o[3] + 1 : 0; // caught on something: once more and higher, but nobody goes on leaping at a wall
    if (n > 2) { // what lies there loose and is wedged in gives way in the end
      if (p.stuck > 0.3 && this.stopT <= 0) for (const j of this.loose.slice()) { const k = j * 7, dx = this.pos[k] - p.x - x * 0.6, dy = this.pos[k + 1] - p.y, dz = this.pos[k + 2] - p.z - z * 0.6; if (dy > -0.2 && dy < 1.9 && dx * dx + dz * dz < 0.7) { this.ev.push({ e: 'rubble', i: j }); this.shatter(j, 4); p.hopAt = null; } }
      return false;
    }
    if (w.castShape(at(p.x, p.y + 1.3, p.z), id, at(0, 1, 0), ball, 0, 0.75, true, undefined, G)) return false;
    for (const e of [0.55, 0.85]) { const d = e + far;
      const X = p.x + x * d, Z = p.z + z * d, f = floorAt(this.H, X, Z);
      if (w.castShape(at(p.x, p.y + top + 0.36, p.z), id, at(x, 0, z), ball, 0, d, true, undefined, G)) return false;
      const q = w.castShape(at(X, p.y + top + 0.36, Z), id, at(0, -1, 0), ball, 0, top + 0.3, true, undefined, G), y = Math.max(f, q ? p.y + top + 0.06 - q.time_of_impact : f), h = y - p.y;
      if (!q || y < f + 0.08 || h < 0.12 || h > top || w.intersectionWithShape(at(X, y + 0.92, Z), id, body, undefined, G)) continue;
      p.hop = { x, z, s: clamp(v, 3.2, 14), y: y + 0.08 + n * 0.2, t: 0, d: far }; p.hopAt = [p.x, p.z, this.time, n]; p.vy = 6.4; p.ground = false; p.jumps = 1; p.stuck = 0; this.skills.wallT = 99; // not the kind of leap that ends in a run up the wall
      this.ev.push({ e: 'hop', p: [p.x, p.y, p.z], h }); return true;
    }
    return false;
  }
  hopping(p, i, l, own) {
    const h = p.hop; h.t += DT; if (own || p.dash > 0 || p.down || p.ride || h.t > 0.75 || (h.t > 0.1 && p.ground)) return false;
    if (p.jumps > 1) { this.skills.wallT = 0; return false; }
    if (l > 0.1 && i.mx * h.x + i.mz * h.z < 0) return false;
    // Up along it first, then over it.
    const low = !h.over && p.y < h.y; if (low) p.vy = Math.max(p.vy, 6.4); else if (!h.over) { h.over = true; p.vy = Math.min(p.vy, 2.2); }
    const s = low ? clamp(h.d / ((h.y - p.y) / 6.4 + DT), h.s * 0.25, h.s) : h.s; h.d -= s * DT; p.vx = h.x * s; p.vz = h.z * s; return true;
  }

  // Far out in the storm nobody finds the way: whoever goes on comes back out of it, a little further in, facing the valley.
  // Mage, ball and view turn as one, so that in the white nothing is seen to move.
  around(p) {
    const r = Math.hypot(p.x, p.z), g = p.ride && !p.ride.dead ? p.ride : null;
    // A ball that cannot get up there any more has gone far enough as well.
    p.late = g && r > STORM.back + 1 && Math.hypot(g.vx, g.vz) < 2.5 && this.input.mx * p.x + this.input.mz * p.z > 0 && !(this.time - p.turnT < 2) ? (p.late || 0) + DT : 0; if (r < STORM.turn && p.late < 0.4) return;
    if (p.vx * p.x + p.vz * p.z < 0 && r < STORM.turn + 8 && !p.late) return;
    const { H, R } = this, a0 = Math.atan2(p.z, p.x), size = g ? g.r + 0.3 : 0.6, shape = new R.Ball(size), G = grp(B.player, B.held | B.chunk | B.tree | B.loose | B.ball), y0 = floorAt(H, p.x, p.z);
    let X = 0, Z = 0, best = 1e9;
    for (let k = 0; k < 40 && best > 0.5; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * (k >> 1) * 0.02, q = STORM.back + (k % 3), x = Math.cos(a) * q, z = Math.sin(a) * q, f = floorAt(H, x, z);
      let bad = Math.abs(floorAt(H, x * 0.985, z * 0.985) - f) + k * 0.02; if (this.world.intersectionWithShape({ x, y: f + size + 0.25, z }, this.legs[2], shape, undefined, G)) bad += 50;
      if (bad < best) { best = bad; X = x; Z = z; }
    }
    const from = [p.x, p.y, p.z], dy = floorAt(H, X, Z) - y0; this.skills.letGo(); this.skills.wall = null; p.hop = null;
    if (g) { const t = g.body.translation(this.q3), v = g.body.linvel(this.v3), w = g.body.angvel(this.a3); g.body.setLinvel({ x: -v.x, y: v.y, z: -v.z }, true); g.body.setAngvel({ x: -w.x, y: w.y, z: -w.z }, true); g.body.setTranslation({ x: X, y: t.y + dy + 0.05, z: Z }, true); g.x = X; g.y = t.y + dy + 0.05; g.z = Z; g.vx = -v.x; g.vz = -v.z; g.vx0 = -v.x; g.vz0 = -v.z; }
    p.x = X; p.z = Z; p.y += dy; p.vx = -p.vx; p.vz = -p.vz; p.dx = -p.dx; p.dz = -p.dz; if (this.skills.dive) { this.skills.dive.x *= -1; this.skills.dive.z *= -1; }
    p.turns = (this.input.turned || 0) + 1; p.turnT = this.time; p.body.setTranslation({ x: p.x, y: p.y + 0.86, z: p.z }, true); p.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.86, z: p.z });
    for (const f of this.foes) if (f.body && f.state !== 'climb' && Math.hypot(f.x - from[0], f.z - from[2]) < 40) this.stray(f, a0);
    this.ev.push({ e: 'edge', p: from, to: [p.x, p.y, p.z], a: Math.PI });
  }
  // Those who were after the mage out there lose the way too, and find it again at the edge of the storm.
  stray(f, a0) { const a = a0 + (this.r() - 0.5) * 0.5, r = STORM.back + 4 + this.r() * 4, x = Math.cos(a) * r, z = Math.sin(a) * r; f.body.setTranslation({ x, y: floorAt(this.H, x, z) + 0.7, z }, true); f.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }

  // On an edge of ice: long glides, wide turns, faster downhill, and a hard stop when the mage throws the skates across.
  skate(p, i, mx, mz, l) {
    const H = this.H, top = 13 * p.up.speed * (p.ice ? 1.25 : 1) * (1 - 0.2 * i.carry);
    if (p.y < floorAt(H, p.x, p.z) + 0.4) { const e = 0.7; p.vx -= ((heightAt(H, p.x + e, p.z) - heightAt(H, p.x - e, p.z)) / (2 * e)) * 9 * DT; p.vz -= ((heightAt(H, p.x, p.z + e) - heightAt(H, p.x, p.z - e)) / (2 * e)) * 9 * DT; }
    let s = Math.hypot(p.vx, p.vz), x = s > 0.01 ? p.vx / s : mx, z = s > 0.01 ? p.vz / s : mz;
    if (l > 0.1) {
      const k = Math.min(l, 1), wx = mx / k, wz = mz / k, dot = x * wx + z * wz;
      if (s < 3) { x = wx; z = wz; s = Math.max(s * Math.max(dot, 0), 2) + 34 * DT; p.skid = false; }
      else if (dot < -0.3 || (p.skid && dot < 0.2)) {
        if (!p.skid) { p.skid = true; this.ev.push({ e: 'skid', p: [p.x, p.y, p.z], v: s, d: [x, z], hard: true }); }
        s -= 58 * DT;
      } else {
        p.skid = false;
        const r = lerp(10, 4.6, clamp01(s / 14)) * DT, a = clamp(Math.atan2(x * wz - z * wx, dot), -r, r), c = Math.cos(a), q = Math.sin(a), ox = x;
        x = ox * c - z * q; z = ox * q + z * c; p.carve += (a / DT) * 0.14;
        s += s < top ? Math.min((12 + 20 * (1 - s / top)) * DT, top - s) : -3 * DT; s -= Math.abs(a) * 1.1;
      }
    } else { p.skid = false; s -= (p.ice ? 1.2 : 3) * DT; }
    s = clamp(s, 0, 21); p.vx = x * s; p.vz = z * s; p.skate = s > 1.2;
  }

  // Down from high up: what lies about is thrown aside, and whoever stands there stumbles back.
  stomp(p, k) {
    const R = 2.4 + 1.8 * k;
    for (const j of this.loose) { const o = j * 7, dx = this.pos[o] - p.x, dz = this.pos[o + 2] - p.z, dy = this.pos[o + 1] - p.y, d = Math.hypot(dx, dz); if (d > R || Math.abs(dy) > 1.6 || this.big[j] > 0.8) continue; const u = 1 - d / R; this.body[j].setLinvel({ x: (dx / (d + 0.05)) * (2 + 5 * u), y: 1.5 + 3.5 * u, z: (dz / (d + 0.05)) * (2 + 5 * u) }, true); this.restT[j] = 0; }
    for (const f of this.foes) { if (!f.body || f.state === 'frozen' || f.state === 'climb') continue; const dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz); if (d < R && Math.abs(f.y - p.y) < 1.8) f.body.setLinvel({ x: (dx / (d + 0.05)) * (4 + 4 * k), y: 3.5, z: (dz / (d + 0.05)) * (4 + 4 * k) }, true); }
  }

  // Whoever stands in the way of the streak is frozen; whoever was frozen already breaks.
  through() {
    const p = this.pl;
    for (const f of this.foes) {
      if (!f.body || f.by === p.step || Math.abs(f.y - p.y) > 1.9) continue;
      if (Math.hypot(f.x - p.x, f.z - p.z) > 1.55) continue;
      f.by = p.step;
      if (f.state === 'frozen') this.hurtFoe(f, 20, p.dx, p.dz); else { this.freezeFoe(f, 2.6); f.body.setLinvel({ x: p.dx * 3, y: 1.5, z: p.dz * 3 }, true); this.ev.push({ e: 'stepFreeze', p: [f.x, f.y, f.z], d: [p.dx, p.dz] }); }
    }
  }

  // Would something have met the mage within the next moment?
  threat() {
    const p = this.pl, meets = (x, y, z, vx, vy, vz, g, r) => {
      const dx = p.x - x, dy = p.y + 0.9 - y, dz = p.z - z, v2 = vx * vx + vy * vy + vz * vz + 0.01, t = clamp((dx * vx + dy * vy + dz * vz) / v2, 0, 0.42);
      return dx * vx + dz * vz > 0 && Math.hypot(dx - vx * t, dy - vy * t + g * t * t * 0.5, dz - vz * t) < r;
    };
    for (const s of this.shots) if (s.own === 2 && meets(s.x, s.y, s.z, s.vx, s.vy, s.vz, s.g, 1.25 + s.r)) return true;
    for (const f of this.foes) if (f.state === 'leap' && f.body) { const v = f.body.linvel(this.v3); if (meets(f.x, f.y + 0.44, f.z, v.x, v.y, v.z, 13, 1.35)) return true; }
    return false;
  }

  // Away at the last moment: once for every step, and the step comes back.
  perfect() {
    const p = this.pl;
    if (p.near === p.step || p.down || p.tired) return;
    p.near = p.step; p.dashes = Math.min(p.up.dashes, p.dashes + 1); p.dashT = 0; p.inv = Math.max(p.inv, 0.45);
    this.ev.push({ e: 'perfect', p: [p.x, p.y, p.z] });
  }

  hurt(d, dx, dz, force) {
    const p = this.pl;
    if (p.dash > 0 || this.time < p.safe) this.perfect(); // (not a tired one)
    if (p.inv > 0 || p.down || p.god || this.fold) return;
    if (this.skills.coated(dx, dz)) return;
    d *= this.hard.hurt; p.hp -= d; p.inv = 0.7; p.hit = this.time; // warmth only comes back after a while without a blow
    const l = Math.hypot(dx, dz) + 0.01;
    if (p.ride) { const b = p.ride; p.ride = null; if (b.r > 2.2 && this.time - (p.shook ?? -9) > 4) { p.ride = b; p.shook = this.time; } else { p.shook = -9; this.ev.push({ e: 'dismount' }); } }
    if (!p.ride) { p.vx = (dx / l) * force; p.vz = (dz / l) * force; p.lift = 4 + force * 0.25; }
    this.ev.push({ e: 'hurt', d, hp: p.hp, p: [p.x, p.y, p.z], dir: [dx / l, dz / l], f: force, on: p.ride ? 1 : 0, tired: p.tired && this.time - p.stepT < 0.45 ? 1 : 0 });
    if (p.hp <= 0) { p.hp = 0; p.down = true; p.ride = null; this.ev.push({ e: 'down' }); }
  }

  // ---------------------------------------------------------------------------------------- cinderlings

  foe(x, z, o = {}) {
    const { R } = this, y = o.y ?? floorAt(this.H, x, z) + 0.55;
    const body = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinvel(o.vx || 0, o.vy || 0, o.vz || 0).lockRotations().setLinearDamping(0.2));
    const col = this.world.createCollider(R.ColliderDesc.ball(0.44).setDensity(2).setFriction(0.2).setCollisionGroups(grp(B.foe, ALL & ~B.small & ~B.player)), body);
    const f = { id: this.nextId++, on: null, body, col, x, y, z, hp: this.pack.hp, state: o.vy ? 'leap' : 'run', t: 0, yaw: 0, speed: 4.7 + this.r() * 1.5, cd: 0.6 + this.r() * 0.6, side: this.r() < 0.5 ? -1 : 1, rank: 0, wob: this.r() * TAU, tilt: 0 };
    this.tags.set(col.handle, T_FOE + f.id);
    if (this.stopT > 0) this.pause(body, { f });
    this.foes.push(f);
    this.ev.push({ e: 'foe', p: [x, y, z] });
    return f;
  }

  // Only so many go for the mage at a time, the nearest ones; the others circle and spit.
  rankFoes() {
    const l = this.foes.filter((f) => f.body && f.state !== 'climb' && f.state !== 'pulled' && !f.doom); for (const f of l) { const q = this.skills.lure(f); f.away = Math.hypot(f.x - q.x, f.z - q.z); } l.sort((a, b) => a.away - b.away);
    l.forEach((f, k) => { f.rank = k; });
  }

  // A snowball on its way is something one can hop out of the way of, about every other time.
  dodge(f, b) {
    for (const s of this.shots) {
      if (s.own === 2 || f.saw === s.id) continue;
      const x = f.x - s.x, y = f.y + 0.44 - s.y, z = f.z - s.z, sp = Math.hypot(s.vx, s.vy, s.vz) + 0.01, along = (x * s.vx + y * s.vy + z * s.vz) / sp;
      if (along < 1.5 || along > 10) continue;
      const mx = x - (s.vx / sp) * along, mz = z - (s.vz / sp) * along, my = y - (s.vy / sp) * along;
      if (Math.hypot(mx, my, mz) > 1.3 + s.r) continue;
      f.saw = s.id;
      if (f.slip > this.time || this.r() >= this.pack.dodge) continue;
      f.slip = this.time + 2.4;
      const h = Math.hypot(s.vx, s.vz) + 0.01, q = mx * -s.vz + mz * s.vx >= 0 ? 1 : -1;
      b.setLinvel({ x: (-s.vz / h) * q * 9, y: 3.6, z: (s.vx / h) * q * 9 }, true); f.state = 'leap'; f.t = 0.1; f.cd = Math.max(f.cd, 0.35);
      return true;
    }
    return false;
  }

  stepFoes() {
    const me = this.pl, K = this.skills;
    if (this.n60 % 12 === 0) this.rankFoes();
    this.stepPatches();
    for (let k = this.foes.length - 1; k >= 0; k--) {
      const f = this.foes[k];
      f.t += DT; f.cd -= DT;
      if (f.state === 'dead') { if (f.t > 0.9) { this.dropFoe(f); this.foes.splice(k, 1); } continue; }
      if (f.state === 'stuck') {
        const b = f.on;
        if (b.dead || f.t > 5) { this.killFoe(f); continue; }
        this.melt(b, 0.05 * DT); if (b.dead) continue; // still hot in there
        const q = b.body.rotation(this.q4), a = quatRot([q.x, q.y, q.z, q.w], f.lx, f.ly, f.lz), l = Math.hypot(f.lx, f.ly, f.lz) || 1, s = (b.r + 0.12) / l;
        f.x = b.x + a[0] * s; f.y = b.y + a[1] * s; f.z = b.z + a[2] * s; f.yaw += 0.1;
        continue;
      }
      if (f.state === 'climb') { this.stepClimb(f); continue; }
      if (f.state === 'pulled') { this.stepPulled(f); continue; }
      const b = f.body, t = b.translation(this.q3), v = b.linvel(this.v3);
      f.x = t.x; f.y = t.y - 0.44; f.z = t.z;
      if (f.y < -25) { this.killFoe(f); continue; }
      if (f.doom && (f.doom -= DT) <= 0) { this.killFoe(f, 0, 0, f.state === 'glass' ? 20 : 0); continue; } // whatever else has happened to it since: once it has caught, it ends
      if (f.state === 'burn') { this.panic(f, v); continue; }
      if (f.state === 'glass') { b.setLinvel({ x: v.x * 0.86, y: v.y, z: v.z * 0.86 }, true); continue; }
      const p = K.lure(f), fake = p !== me, dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz) + 0.01, near = d < 95 && (fake || !p.down);
      if (f.state === 'frozen') { b.setLinvel({ x: v.x * 0.9, y: v.y, z: v.z * 0.9 }, true); if (f.t > f.until) { f.state = 'run'; f.t = 0; } continue; }
      if (f.state === 'dizzy') { if (f.t > 0.65) { f.state = 'run'; f.t = 0; } continue; }
      const low = f.y < floorAt(this.H, f.x, f.z) + 0.25 || Math.abs(v.y) < 0.2, rb = !fake && p.ride && !p.ride.dead ? p.ride : null;
      if (rb) {
        // In the air they hold on to the ball; on foot they reach it from behind, or while it is slow.
        const ex = f.x - rb.x, ey = f.y + 0.44 - rb.y, ez = f.z - rb.z, e = Math.hypot(ex, ey, ez), rs = Math.hypot(rb.vx, rb.vz), ahead = (ex * rb.vx + ez * rb.vz) / (e * (rs + 0.01));
        if (e < rb.r + 0.95 && (f.state === 'leap' || rs < 5 || ahead < 0)) { this.climb(f, rb); continue; }
      }
      f.spit = (f.spit ?? 1.5 + this.r() * 3) - DT;
      if (f.state === 'run' && low && near && f.spit <= 0 && d > (rb ? rb.r + 5 : 6) && d < 28 && (rb || f.rank > 1) && this.foes.reduce((n, o) => n + (o.state === 'aim'), 0) < this.pack.aim) { f.state = 'aim'; f.t = 0; this.ev.push({ e: 'foeAim', p: [f.x, f.y, f.z] }); }
      if (f.state === 'aim') {
        b.setLinvel({ x: v.x * 0.8, y: v.y, z: v.z * 0.8 }, true); f.yaw = Math.atan2(dx, dz); f.sp = 0;
        if (f.t < 0.75) continue;
        f.state = 'run'; f.t = 0; f.spit = 3 + this.r() * 2.4;
        if (!rb && near) { // at the mage, a little ahead of where they run
          const T = clamp(d / 20, 0.45, 1.3), G = 9, ax = p.x + (p.vx || 0) * T * 0.7, az = p.z + (p.vz || 0) * T * 0.7, x = f.x + (dx / d) * 0.7, z = f.z + (dz / d) * 0.7, y = f.y + 0.7;
          this.shot({ kind: KIND.ember, r: 0.24, coal: 1, own: 2, from: f.id, life: 3, g: G, x, y, z, vx: (ax - x) / T, vy: (p.y + 0.8 - y) / T + G * T * 0.5, vz: (az - z) / T });
          this.ev.push({ e: 'foeSpit', p: [x, y, z] });
        }
        if (rb) {
          const T = clamp(d / 19, 0.45, 1.3), G = 9, ax = rb.x + rb.vx * T * 0.85, az = rb.z + rb.vz * T * 0.85, x = f.x + (dx / d) * 0.7, z = f.z + (dz / d) * 0.7, y = f.y + 0.7;
          this.shot({ kind: KIND.ember, r: 0.24, coal: 1, own: 2, from: f.id, life: 3, g: G, x, y, z, vx: (ax - x) / T, vy: (rb.y + rb.r * 0.4 - y) / T + G * T * 0.5, vz: (az - z) / T });
          this.ev.push({ e: 'foeSpit', p: [x, y, z] });
        }
        continue;
      }
      // Down on its haunches, glowing: now it is going to leap.
      if (f.state === 'crouch') {
        b.setLinvel({ x: v.x * 0.82, y: v.y, z: v.z * 0.82 }, true); f.yaw = Math.atan2(dx, dz); f.sp = 0; if (f.t < this.pack.wind) continue;
        const T = 0.6, lx = dx + (p.vx || 0) * T * 0.6, lz = dz + (p.vz || 0) * T * 0.6, k = Math.min(1, 12 / (Math.hypot(lx, lz) / T + 0.01));
        f.state = 'leap'; f.t = 0; f.cd = 1.7; b.setLinvel({ x: (lx / T) * k, y: 5.4, z: (lz / T) * k }, true); this.ev.push({ e: 'foeLeap', p: [f.x, f.y, f.z] }); continue;
      }
      if (f.state === 'leap') {
        if (f.t > 0.35 && low) { f.state = 'run'; f.t = 0; f.cd = 0.55 + this.r() * 0.7; }
      } else if (near && low) {
        if (this.dodge(f, b)) continue;
        // The nearest come straight; the rest go round until a place is free.
        const wait = f.rank >= this.pack.front && d < 13 && !rb, w = wait ? f.side * clamp(1.57 + (9 - d) * 0.22, 0.7, 2.3) : Math.sin(this.time * 2.3 + f.wob) * 0.45, c = Math.cos(w), s = Math.sin(w), ux = (dx / d) * c - (dz / d) * s, uz = (dx / d) * s + (dz / d) * c;
        const sp = f.speed * this.pack.speed * (d > 25 ? 1.5 : 1);
        b.setLinvel({ x: lerp(v.x, ux * sp, 0.12), y: v.y, z: lerp(v.z, uz * sp, 0.12) }, true);
        if (Math.hypot(v.x, v.z) < 1 && f.t > 0.8) { b.setLinvel({ x: ux * 4, y: 6.5, z: uz * 4 }, true); f.t = 0; f.state = 'leap'; }
        if (rb && d < rb.r + 6.5 && d > rb.r + 1 && f.cd <= 0) { // at the ball, to where it is going to be
          const T = 0.62, ax = rb.x + rb.vx * T - f.x, az = rb.z + rb.vz * T - f.z, k = Math.min(1, 15 / (Math.hypot(ax, az) / T + 0.01));
          f.state = 'leap'; f.t = 0; f.cd = 1.8; b.setLinvel({ x: (ax / T) * k, y: clamp((rb.y + rb.r * 0.5 - f.y) / T + 6.5 * T, 5, 11), z: (az / T) * k }, true); this.ev.push({ e: 'foeLeap', p: [f.x, f.y, f.z] });
        } else if (d < 6.4 && f.cd <= 0 && !wait) { f.state = 'crouch'; f.t = 0; this.ev.push({ e: 'foeCrouch', p: [f.x, f.y, f.z] }); }
      } else if (!near) b.setLinvel({ x: v.x * 0.92, y: v.y, z: v.z * 0.92 }, true);
      for (const o of this.foes) if (o !== f && o.state !== 'stuck') { const ex = f.x - o.x, ez = f.z - o.z, e = Math.hypot(ex, ez); if (e < 1.1 && e > 0.01) b.applyImpulse({ x: (ex / e) * 0.06, y: 0, z: (ez / e) * 0.06 }, true); }
      if (d < (fake ? 1.25 : 0.95) && Math.abs(p.y - f.y) < 1.5) { if (fake) K.hit(10, dx, dz); else this.hurt(f.state === 'leap' ? 9 : 5, dx, dz, f.state === 'leap' ? 7 : 4); // a leap is a blow, brushing against one only burns
        if (f.state === 'leap' || p.dash > 0) { f.state = 'dizzy'; f.t = 0; b.setLinvel({ x: (-dx / d) * 5, y: 4, z: (-dz / d) * 5 }, true); } }
      if (Math.hypot(v.x, v.z) > 0.4) f.yaw = Math.atan2(v.x, v.z);
      f.sp = Math.hypot(v.x, v.z);
    }
  }

  hurtFoe(f, d, dx, dz, cold) {
    if (f.state === 'dead' || f.state === 'pulled') return;
    if (f.state === 'climb') this.letLoose(f);
    if (f.state === 'stuck') { if (d > 8) this.killFoe(f, dx, dz, d); return; } // rolled up in a ball: no body of its own to push about
    // cold 2: a whole ice snowball. It freezes them, and leaves the breaking to the next one; from one to the next the frost runs on.
    if (cold === 2) { if (f.state !== 'frozen') { if (!(this.rime?.t > this.time)) this.rime = { ...this.cold(12), t: this.time + 0.5 }; const c = this.rime; c.at = (o) => { this.freezeFoe(o, 5); this.pass(o, c, 4); }; this.pass(f, c, 4); } this.freezeFoe(f, 5); return; }
    if ((f.state === 'frozen' || f.doom) && d > 8) { this.killFoe(f, dx, dz, d); return; }
    f.hp -= d;
    if (f.hp <= 0) { if (cold && f.body) f.state = 'frozen'; this.killFoe(f, dx, dz, d); return; }
    if (cold) { this.freezeFoe(f, 5); return; }
    f.state = 'dizzy'; f.t = -0.8; // down for a good while: time for the second one
    if (f.body) f.body.setLinvel({ x: dx * 7, y: 4.4, z: dz * 7 }, true);
    this.ev.push({ e: 'foeHit', p: [f.x, f.y + 0.5, f.z] });
  }

  // The ground jumps, and whoever stands on it does too.
  jolt(x, z, R) {
    for (const f of this.foes) {
      if (!f.body || !/^(run|aim|crouch)$/.test(f.state)) continue; const dx = f.x - x, dz = f.z - z, d = Math.hypot(dx, dz) + 1e-3; if (d > R || f.y - floorAt(this.H, f.x, f.z) > 1) continue;
      f.state = 'dizzy'; f.t = -0.5; const k = 1 - 0.6 * (d / R); f.body.setLinvel({ x: (dx / d) * 3 * k, y: 3.2 + 3 * k, z: (dz / d) * 3 * k }, true);
    }
  }

  // Up the side of the ball the mage is riding. It melts under those feet; at the top they bite.
  climb(f, b) {
    if (f.state === 'climb' || f.state === 'dead' || !f.body) return;
    const x = f.x - b.x, y = f.y + 0.44 - b.y, z = f.z - b.z, l = Math.hypot(x, y, z) + 1e-3;
    f.state = 'climb'; f.t = 0; f.on = b; f.up = Math.acos(clamp(y / l, -1, 1)); f.az = Math.atan2(x, z); f.grip = 1; f.bite = 0.45; f.puff = 0;
    f.col.setSensor(true); f.body.setGravityScale(0, true);
    this.ev.push({ e: 'foeClimb', p: [f.x, f.y, f.z] });
  }

  letLoose(f, out = 5) {
    if (f.state !== 'climb') return;
    f.col.setSensor(false); f.body.setGravityScale(1, true);
    const b = f.on, s = Math.sin(f.az), c = Math.cos(f.az);
    f.body.setLinvel({ x: b.vx * 0.4 + s * out, y: 4, z: b.vz * 0.4 + c * out }, true);
    f.state = 'dizzy'; f.t = 0; f.cd = 1.6; f.on = null;
  }

  stepClimb(f) {
    const b = f.on, p = this.pl;
    if (b.dead || p.ride !== b) { this.letLoose(f, 3); return; }
    // A hard swerve shakes them off.
    const a = Math.hypot(b.vx - (f.bx ?? b.vx), b.vz - (f.bz ?? b.vz)) / DT; f.bx = b.vx; f.bz = b.vz;
    f.grip -= (a > 11 ? 1.5 : -0.12) * DT; f.grip = Math.min(1, f.grip);
    if (f.grip <= 0) { this.letLoose(f, 7); this.ev.push({ e: 'foeHit', p: [f.x, f.y, f.z] }); return; }
    const top = Math.min(0.9, 0.95 / b.r);
    f.up = Math.max(top, f.up - (1.5 / b.r) * DT);
    // Round to where the others are not.
    for (const o of this.foes) if (o !== f && o.state === 'climb' && o.on === b) { const q = Math.atan2(Math.sin(f.az - o.az), Math.cos(f.az - o.az)); if (Math.abs(q) < 0.9) f.az += (q >= 0 ? 1 : -1) * 0.9 * DT; }
    const l = b.r + 0.36, s = Math.sin(f.up) * l, x = b.x + Math.sin(f.az) * s, y = b.y + Math.cos(f.up) * l, z = b.z + Math.cos(f.az) * s;
    f.x = x; f.y = y - 0.44; f.z = z; f.yaw = f.az + Math.PI; f.sp = 3;
    f.body.setTranslation({ x, y, z }, true); f.body.setLinvel({ x: b.vx, y: 0, z: b.vz }, true);
    f.puff -= DT; const puff = f.puff <= 0; if (puff) f.puff = 0.22;
    this.melt(b, 0.14 * DT, puff ? [x, y - 0.3, z] : null);
    if (b.dead) return;
    if (f.up <= top + 0.02) { f.bite -= DT; if (f.bite <= 0) { f.bite = 1.25; this.ev.push({ e: 'foeLeap', p: [x, y, z] }); this.hurt(9, p.x - x, p.z - z, 8); } }
  }

  freezeFoe(f, sec) { if (f.state === 'climb') this.letLoose(f, 2); if (f.state === 'dead' || f.state === 'stuck' || f.state === 'pulled' || f.state === 'glass') return; const hot = f.doom; f.state = 'frozen'; f.t = 0; f.until = sec; if (hot) this.killFoe(f, 0, 0, 20); }

  stickFoe(f, b) {
    if (f.state === 'dead' || f.state === 'stuck' || f.state === 'pulled') return;
    const q = b.body.rotation(this.q4), l = quatRot([-q.x, -q.y, -q.z, q.w], f.x - b.x, f.y + 0.4 - b.y, f.z - b.z);
    f.lx = l[0]; f.ly = l[1]; f.lz = l[2]; f.on = b; f.state = 'stuck'; f.t = 0;
    this.dropFoe(f);
    this.ev.push({ e: 'foeStuck', p: [f.x, f.y, f.z] });
  }

  // It breaks, and the page shows the pieces. dx, dz: which way the blow went, d: how hard it was
  killFoe(f, dx = 0, dz = 0, d = 0, into = null) {
    if (f.state === 'dead') return;
    const v = f.body ? f.body.linvel() : f.on ? { x: f.on.vx, y: f.on.vy || 0, z: f.on.vz } : { x: 0, y: 0, z: 0 }, cold = f.state === 'frozen' || f.state === 'glass';
    // Its splinters fly into whoever stands there frozen as well, and so it goes through all of them.
    if (cold && d) for (const o of this.foes) { const x = o.x - f.x, z = o.z - f.z, q = Math.hypot(x, z); if (o !== f && o.state === 'frozen' && q < 4.6 && Math.abs(o.y - f.y) < 2.5) this.fuses.push({ t: this.time + 0.05 + q * 0.03, f: () => { if (o.state === 'frozen') this.killFoe(o, x / (q + 0.1), z / (q + 0.1), 24); } }); }
    f.state = 'dead'; f.t = 0.95;
    this.dropFoe(f);
    this.ev.push({ e: 'foeDead', i: f.id, p: [f.x, f.y + 0.4, f.z], yaw: f.yaw, cold, d: [dx, dz, d], v: [v.x, v.y, v.z], into });
  }

  dropFoe(f) { if (f.body) { this.tags.delete(f.col.handle); this.world.removeRigidBody(f.body); f.body = null; } }

  // -------------------------------------------------------------------------------------------- the boss

  // The page animates him; here he is a handful of moving spheres that go through walls.
  bossParts(a) {
    const n = a.length / 4;
    if (!this.boss) this.boss = { b: [], c: [], p: a, n };
    const B0 = this.boss;
    while (B0.b.length < n) {
      const k = B0.b.length, o = k * 4;
      const b = this.world.createRigidBody(this.R.RigidBodyDesc.kinematicPositionBased().setTranslation(a[o], a[o + 1], a[o + 2]));
      const c = this.world.createCollider(this.R.ColliderDesc.ball(Math.max(0.1, a[o + 3])).setFriction(0.4).setCollisionGroups(grp(B.boss, ALL & ~B.ground & ~B.held)), b);
      this.tags.set(c.handle, T_BOSS + k);
      B0.b.push(b); B0.c.push(c);
    }
    B0.old = B0.p; B0.p = a;
    for (let k = 0; k < n; k++) B0.b[k].setNextKinematicTranslation({ x: a[k * 4], y: a[k * 4 + 1], z: a[k * 4 + 2] });
  }

  bossGone() {
    this.draw = null; if (!this.boss) return;
    for (let k = 0; k < this.boss.b.length; k++) { this.tags.delete(this.boss.c[k].handle); this.world.removeRigidBody(this.boss.b[k]); }
    this.boss = null;
  }

  stepBoss() {
    const q = this.boss;
    if (!q || this.stopT > 0) return;
    this.stepDraw(); if (q.rush) q.bump = (q.bump || 0) * 0.97; else q.bump = 0;
    const a = q.p, o = q.old || a, n = q.b.length; let mx = 0, mz = 0; for (let k = 0; k < n; k++) { mx += a[k * 4] - o[k * 4]; mz += a[k * 4 + 2] - o[k * 4 + 2]; }
    q.vx = lerp(q.vx || 0, mx / n / DT, 0.1); q.vz = lerp(q.vz || 0, mz / n / DT, 0.1); // on the whole, without the swinging of his arms
    for (let k = 0; k < q.b.length; k++) {
      const x = a[k * 4], y = a[k * 4 + 1], z = a[k * 4 + 2], r = a[k * 4 + 3] * 0.96;
      const vx = (x - o[k * 4]) / DT, vy = (y - o[k * 4 + 1]) / DT, vz = (z - o[k * 4 + 2]) / DT, sp = Math.min(Math.hypot(vx, vy, vz), 30), hit = [];
      if (!q.paper) this.near(x, y, z, r + 1.2, (i) => { const s = i * 7; if (Math.hypot(this.pos[s] - x, this.pos[s + 1] - y, this.pos[s + 2] - z) < r + this.big[i] * 0.6) hit.push(i); });
      for (const i of hit) {
        const s = i * 7, dx = this.pos[s] - x, dy = this.pos[s + 1] - y, dz = this.pos[s + 2] - z, l = Math.hypot(dx, dy, dz) + 0.2;
        const f = 3 + sp * 0.5; if (q.rush && (this.st[i] === ST.HELD || this.st[i] === ST.ICE)) q.bump += this.st[i] === ST.ICE ? 3 : this.w.shape[i] >= 32 && this.w.shape[i] < 40 ? 5 : this.big[i] > 0.45 ? 1 : 0.3;
        if (this.w.shape[i] >= 32 && this.w.shape[i] < 40) this.fell(i, dx / l, dz / l, 1.6);
        else this.release(i, (dx / l) * f + vx * 0.3, (dy / l) * f + 2 + vy * 0.2, (dz / l) * f + vz * 0.3, 5);
      }
      const p = this.pl, dx = p.x - x, dy = p.y + 0.8 - y, dz = p.z - z, d = Math.hypot(dx, dy, dz);
      if (d < r + 0.55 && sp > 5 && !q.held) this.hurt(q.rush ? 25 : 16, dx, dz, q.rush ? 17 : 13);
      const c = this.skills.decoy; if (c && sp > 5 && Math.hypot(c.x - x, c.y + 0.8 - y, c.z - z) < r + 0.8) this.skills.hit(60, c.x - x, c.z - z);
      // Iron at that speed goes into a ball and takes a third of it along.
      if (sp > 7 && !q.held) for (const b of this.balls) {
        if (b.dead || (b.smash || 0) > this.time || (b.hurled && this.time - b.made < 2.5)) continue; // what has just been thrown at him gets there first
        const ex = b.x - x, ey = b.y - y, ez = b.z - z, e = Math.hypot(ex, ey, ez) + 0.01;
        if (e > r + b.r + 0.1) continue;
        b.smash = this.time + 0.9;
        const at = [x + (ex / e) * r, y + (ey / e) * r, z + (ez / e) * r], hw = Math.hypot(ex, ez) + 0.1;
        b.body.setLinvel({ x: (ex / hw) * 11, y: 4, z: (ez / hw) * 11 }, true);
        this.ev.push({ e: 'plow', p: at, r: b.r, v: 14, n: 6 });
        if (this.pl.ride === b) this.hurt(12, ex, ez, 11);
        if (b.r < 1.25) this.burst(b, 9); else this.melt(b, b.r * 0.34, at);
      }
    }
    q.old = q.p;
    // At that speed he cannot stop. Whatever is large enough stops him.
    if (q.rush && q.bump > 11) { q.rush = 0; q.bump = 0; this.ev.push({ e: 'bossCrash', p: [a[0], a[1], a[2]] }); }
  }

  // His door is wide open and he breathes in: the mage, rubble, and whatever snowball comes near.
  stepDraw() {
    const w = this.draw; if (!w) return; const a = this.boss.p, k = MOUTH * 4; w.t -= DT; if (w.t <= 0) { this.draw = null; return; }
    const x = a[k], y = a[k + 1], z = a[k + 2]; w.x = x; w.y = y; w.z = z;
    for (const j of this.loose) {
      const o = j * 7, dx = x - this.pos[o], dy = y - this.pos[o + 1], dz = z - this.pos[o + 2], d = Math.hypot(dx, dy, dz) + 0.01; if (d > w.R || this.big[j] > 1.1) continue; this.restT[j] = 0;
      if (d < 2.6 && this.big[j] < 0.6) { w.gone = (w.gone || 0) + 1; this.eat = this.eat || []; this.eat.push(j); continue; }
      const b = this.body[j], v = b.linvel(this.v3), q = (26 * (1.2 - d / w.R)) * DT; b.setLinvel({ x: v.x * 0.97 + (dx / d) * q, y: v.y * 0.97 + (dy / d) * q + 9 * DT, z: v.z * 0.97 + (dz / d) * q }, true);
    }
    if (this.eat) { for (const j of this.eat) if (this.st[j] === ST.LOOSE) this.vanish(j, 'ash', 1); this.eat = null; }
    const near = (q) => Math.hypot(x - q.x, y - q.y, z - q.z), to = (q, vx, vy, vz, r) => { const d = near(q) + 0.01, v = Math.max(18, Math.hypot(vx, vy, vz)), c = Math.min(1, r * DT); return [vx + (((x - q.x) / d) * v - vx) * c, vy + (((y - q.y) / d) * v - vy) * c, vz + (((z - q.z) / d) * v - vz) * c]; };
    for (const s of this.shots) if (s.own !== 2 && s.flow > 0.5 && near(s) < 20) { s.drawn = 1; s.to = undefined; [s.vx, s.vy, s.vz] = to(s, s.vx, s.vy, s.vz, 9); }
    for (const b of this.balls) if (!b.dead && b.hurled && near(b) < 20) { b.drawn = 1; b.to = undefined; const v = b.body.linvel(), [vx, vy, vz] = to(b, v.x, v.y, v.z, 7); b.body.setLinvel({ x: vx, y: vy, z: vz }, true); }
  }

  bossBlast(x, y, z, R, power, kind, o) {
    const a = this.boss.p;
    let best = 1e9, bk = -1;
    for (let k = 0; k < a.length / 4; k++) { const d = Math.hypot(a[k * 4] - x, a[k * 4 + 1] - y, a[k * 4 + 2] - z) - a[k * 4 + 3]; if (d < best) { best = d; bk = k; } }
    if (best < R) this.ev.push({ e: 'bossHit', part: bk, p: [x, y, z], d: power * 5.5 * (1 - Math.max(0, best) / R), k: kind, r: R * 0.3, area: 1, f: 1 - Math.max(0, best) / R, pay: o.pay, s: o.size || 0, m: 1 });
  }

  // ---------------------------------------------------------------------------------------- orders in

  command(c) {
    const p = this.pl; if (this.skills.order(c)) return;
    switch (c.t) {
      case 'shot': this.shot(c); break;
      case 'ball': { const b = this.ball(c); if (c.ride) { p.ride = b; this.ev.push({ e: 'ride', r: b.r, from: [p.x, p.y, p.z] }); } break; }
      case 'zero': this.freeze(c.x, c.y, c.z, c.r); break;
      case 'sky': this.skyfall(c.kind, c.x, c.z, c); break;
      case 'avalanche': this.avalanche(c.x, c.z, c.dx, c.dz, c.dmg); break;
      case 'stop': if (!this.fold) this.stopTime(c.sec); break;
      case 'hush': this.hush(c); break;
      case 'foldEnd': this.foldEnd(c); break;
      case 'foldDark': this.shots = this.shots.filter((s) => s.own !== 2); break; // what he has thrown did not outlast five winters
      case 'go': if (this.stopT > 0 && !this.fold) this.goTime(); break;
      case 'rewind': if (!this.fold) this.rewind(c.sec); break;
      case 'blast': this.blast(c.x, c.y, c.z, c.r, c.power, c); break;
      case 'foe': this.foe(c.x, c.z, c); break;
      case 'clearFoes': for (const f of this.foes.slice()) this.killFoe(f); break;
      case 'tug': this.tug = c.sec > 0 ? { t: c.sec, x: c.x, z: c.z, R: c.R || 16, k: c.k || 8 } : null; break; // something draws the mage towards it
      case 'boss': this.bossParts(c.a); this.boss.paper = c.paper; this.boss.rush = c.rush ? this.boss.rush ?? 1 : undefined; this.boss.calm = c.calm; this.boss.held = c.held; this.boss.soft = c.soft; break; // rush: 1 until he has run into something
      case 'draw': this.draw = c.sec > 0 && this.boss ? { t: c.sec, R: c.R || 24, k: c.k || 7, x: 0, y: 0, z: 0 } : null; break;
      case 'bossGone': this.bossGone(); break;
      case 'up': Object.assign(p.up, c.up); break;
      case 'god': p.god = c.on; break;
      case 'perfect': this.perfect(); break;
      case 'hurt': this.hurt(c.d, c.dx, c.dz, c.force); break;
      case 'melt': if (p.ride) this.melt(p.ride, c.d, [p.ride.x, p.ride.y - p.ride.r * 0.8, p.ride.z]); break; // a ring of fire runs under the ball
      case 'heal': p.hp = Math.min(100, p.hp + c.n); break;
      case 'revive': p.hp = c.hp ?? 100; p.down = false; p.inv = 2; if (c.x !== undefined) { p.x = c.x; p.z = c.z; p.y = floorAt(this.H, c.x, c.z) + 0.05; p.vx = p.vy = p.vz = 0; } break;
      case 'put': p.x = c.x; p.z = c.z; p.y = c.y ?? floorAt(this.H, c.x, c.z) + 0.05; p.vx = p.vy = p.vz = 0; p.ride = null; break;
      case 'load': this.load(c); break;
      case 'ground': { putGround(this.H, c.g); this.remould(c.g, c.x, c.z, c.r); const y = floorAt(this.H, p.x, p.z); if (p.y < y) p.y = y + 0.02; break; } // snow has drifted up here
      case 'hard': this.hard = HARD[c.n] || HARD[1]; this.pack = packOf(this.hard, c.out || 0); break;
      case 'max': this.maxLoose = c.n; break;
      case 'reset': this.reset(); break;
      case 'plate': { // a boss plate or a cinderling part drops as a body of its own
        const i = this.spare(MAT.iron, c.shape, c.h);
        if (i >= 0) { this.pos.set([...c.p, ...c.q], i * 7); this.looseAt[i] = -1; this.makeLoose(i, c.v[0], c.v[1], c.v[2], 4); }
        break;
      }
    }
  }

  // -------------------------------------------------------------------------------------------- one step

  step() {
    this.ev = [];
    this.tally = null;
    this.chainSet = this.chainSet || new Set();
    this.n60++;
    if (this.queue) { const q = this.queue; this.queue = null; for (const c of q) this.command(c); }
    if (this.back) {
      this.stepPlayer(); this.skills.step(); this.stepFoes(); this.stepBack();
      this.world.step(this.events);
      this.events.clear();
      return this.finish();
    }
    const stopped = this.stopT > 0;
    if (stopped) { this.stopT -= DT; if (this.stopT <= 0) this.goTime(); } else this.time += DT;
    this.stepPlayer(); this.skills.step(); if (this.fold) this.within();
    this.stepShots();
    if (stopped) this.glide(); else {
      for (let k = this.fuses.length - 1; k >= 0; k--) if (this.fuses[k].t <= this.time) { const f = this.fuses[k]; this.fuses.splice(k, 1); f.f(); }
      if (this.chain.length) {
        const now = this.chain.filter((c) => c.t <= this.time);
        if (now.length) { this.chain = this.chain.filter((c) => c.t > this.time); for (const c of now) this.shatter(c.i, c.e, 0, c.depth); }
        if (!this.chain.length) this.chainSet.clear();
      }
      this.stepFires(); this.stepSpread(); this.stepWells(); this.stepSky();
      this.ballsBefore();
      this.stepFoes();
      this.stepBoss();
      // A flying piece that has lost its last block is nothing any more.
      if (this.chunks.some((c) => c.dead || !c.ids.length)) { for (const c of this.chunks) if (!c.dead && !c.ids.length) this.killChunk(c); this.chunks = this.chunks.filter((c) => !c.dead); }
      for (const c of this.chunks) {
        const p = c.body.translation(this.q3), v = c.body.linvel(this.v3), a = c.body.angvel(this.a3);
        c.x = p.x; c.y = p.y; c.z = p.z; c.vx = v.x; c.vy = v.y; c.vz = v.z; c.wx = a.x; c.wy = a.y; c.wz = a.z;
      }
    }
    this.world.step(this.events);
    if (!stopped) { this.contacts(); this.ballsAfter(); this.settle(); this.tidy(); this.hearths(); this.collect(); this.stretch(); this.remember(); } else this.events.clear();
    return this.finish();
  }

  contacts() {
    let sounds = null;
    this.events.drainContactForceEvents((e) => {
      const a = this.tags.get(e.collider1()), b = this.tags.get(e.collider2()), F = e.totalForceMagnitude();
      for (const [i, o] of [[a, b], [b, a]]) {
        if (i === undefined || i >= T_BALL) continue;
        const st = this.st[i];
        if (st === ST.CHUNK) {
          const c = this.owner[i];
          if (!c || c.dead || this.time < c.cool) continue;
          const q = i * 7, dx = this.pos[q] - c.x, dy = this.pos[q + 1] - c.y, dz = this.pos[q + 2] - c.z;
          let vx = c.vx + c.wy * dz - c.wz * dy, vy = c.vy + c.wz * dx - c.wx * dz, vz = c.vz + c.wx * dy - c.wy * dx;
          const oc = o < T_BALL ? this.owner[o] : null;
          if (oc && oc.ids && !oc.dead) { vx -= oc.vx; vy -= oc.vy; vz -= oc.vz; }
          const v = Math.hypot(vx, vy, vz);
          if (v > 2.6 && (!c.hit || v > c.hit.v)) c.hit = { i, v };
        } else if (st === ST.LOOSE) {
          const m = this.g.mass[i], v = Math.min(30, (F * DT) / (m + 0.1));
          if (v < 1.5) continue;
          (sounds = sounds || []).push({ i, v, s: v * Math.sqrt(m) });
        }
      }
    });
    for (const c of this.chunks) if (!c.dead && c.hit) { const h = c.hit; c.hit = null; if (this.owner[h.i] === c) this.crack(c, h.i, h.v); }
    if (sounds) {
      sounds.sort((a, b) => b.s - a.s);
      let n = 0;
      for (const { i, v } of sounds) {
        if (this.st[i] !== ST.LOOSE) continue;
        const m = this.w.mat[i], o = i * 7;
        if (v > 2.2 && FRAGILE.has(m)) { this.vanish(i, 'shatter', v); continue; }
        if (this.frost[i] > 0.5 && v > 4) { this.vanish(i, 'shatter', v); continue; }
        if (v > 9 && (m === MAT.plaster || m === MAT.roof || m === MAT.slate) && this.r() < 0.5) { this.vanish(i, 'crumble', v); continue; }
        if (n++ < 5) this.ev.push({ e: 'bump', p: [this.pos[o], this.pos[o + 1], this.pos[o + 2]], v, m, s: this.vol[i] });
      }
    }
    if (this.chunks.some((c) => c.dead)) this.chunks = this.chunks.filter((c) => !c.dead);
  }

  // Is this piece in the picture, or would it be after turning a little? With no eye to go by, everything is.
  seen(i) {
    const { ex, ez, fx, fz } = this.input; if (ex === undefined) return true;
    const p = this.pl, x = this.pos[i * 7], z = this.pos[i * 7 + 2], l = Math.hypot(fx, fz) + 1e-6, dx = x - ex + (fx / l) * 3, dz = z - ez + (fz / l) * 3;
    return Math.hypot(x - p.x, z - p.z) < 9 || l < 0.35 || dx * fx + dz * fz > Math.hypot(dx, dz) * l * 0.4;
  }

  // Takes a piece away without a sound, where nobody is looking.
  drop(i) { this.leave(i); if (i >= this.w.firstExtra) { this.st[i] = ST.SPARE; this.freeSpare.push(i); } else { this.st[i] = ST.GONE; this.goneLog.push({ i, t: this.time }); } this.sent[i] = 1; }

  // Keeps the number of bodies in hand: what has lain still longest is taken away while it is out of the picture.
  tidy() {
    for (const c of this.chunks) {
      if (c.dead) continue;
      c.still = c.body.isSleeping() || Math.hypot(c.vx, c.vy, c.vz) < 0.12 ? c.still + DT : 0;
      if (c.still > 2.5 && c.ids.length) { c.still = 0; this.crack(c, c.ids[(this.r() * c.ids.length) | 0], 3.2); }
    }
    const extra = this.loose.length - this.maxLoose;
    if (extra > 0 && this.n60 % 8 === 0) {
      const c = this.loose.filter((i) => this.restT[i] > 1.2 && this.w.shape[i] < 32), age = (a, b) => this.restT[b] / (0.3 + this.vol[b]) - this.restT[a] / (0.3 + this.vol[a]), far = (i) => Math.hypot(this.pos[i * 7] - this.pl.x, this.pos[i * 7 + 2] - this.pl.z);
      for (const i of c.filter((i) => !this.seen(i)).sort(age).slice(0, Math.min(24, extra))) this.drop(i);
      // Far too many, all in view: a few of those a long way off fall to dust.
      if (extra > 700) for (const i of c.filter((i) => this.st[i] === ST.LOOSE && far(i) > 38).sort(age).slice(0, 5)) this.vanish(i, 'crumble', 2);
    }
    if (this.goneLog.length > 4000) this.goneLog = this.goneLog.filter((g) => this.time - g.t < 12);
  }

  // Reads the new places of everything that moves.
  collect() {
    const t = this.q3, q = this.q4, P = this.pos, out = [];
    for (const i of this.loose) {
      const b = this.body[i];
      if (b.isSleeping()) { this.restT[i] += DT; continue; }
      b.translation(t); b.rotation(q);
      const o = i * 7, dx = t.x - P[o], dy = t.y - P[o + 1], dz = t.z - P[o + 2];
      this.restT[i] = dx * dx + dy * dy + dz * dz < 4e-6 ? this.restT[i] + DT : 0;
      P[o] = t.x; P[o + 1] = t.y; P[o + 2] = t.z; P[o + 3] = q.x; P[o + 4] = q.y; P[o + 5] = q.z; P[o + 6] = q.w;
      this.sent[i] = 1;
      if (Math.abs(t.x) > HALF - 3 || Math.abs(t.z) > HALF - 3) { if (t.y < heightAt(this.H, t.x, t.z) + 1) out.push(i); } // over the mountains and gone
      else if (t.y < this.under(t.x, t.z) + 0.75 + this.big[i] * (this.big[i] > 0.9 ? 3 : 1.6)) this.unearth(i, b);
    }
    for (const c of this.chunks) if (!c.dead && Math.max(Math.abs(c.x), Math.abs(c.z)) > HALF - 3 && c.y < heightAt(this.H, c.x, c.z) + 1) out.push(...c.ids);
    for (const i of out) this.vanish(i, 'lost');
    for (const c of this.chunks) {
      if (c.dead || !c.ids.length || c.body.isSleeping()) continue;
      c.body.translation(t); c.body.rotation(q);
      const x = q.x, y = q.y, z = q.z, w = q.w, L = this.loc;
      for (const i of c.ids) {
        const o = i * 7, a = L[o], b = L[o + 1], d = L[o + 2];
        const tx = 2 * (y * d - z * b), ty = 2 * (z * a - x * d), tz = 2 * (x * b - y * a);
        P[o] = t.x + a + w * tx + y * tz - z * ty; P[o + 1] = t.y + b + w * ty + z * tx - x * tz; P[o + 2] = t.z + d + w * tz + x * ty - y * tx;
        const e = L[o + 3], f = L[o + 4], g = L[o + 5], h = L[o + 6];
        P[o + 3] = w * e + x * h + y * g - z * f; P[o + 4] = w * f - x * g + y * h + z * e; P[o + 5] = w * g + x * f - y * e + z * h; P[o + 6] = w * h - x * e - y * f - z * g;
        this.sent[i] = 1;
      }
    }
  }

  // The mage never leaves the world, whatever a sum came to: back to where the last good step ended.
  sane() {
    const p = this.pl, g = this.good || (this.good = { x: p.x, y: p.y, z: p.z });
    if (Math.abs(p.x) < 900 && Math.abs(p.y) < 900 && Math.abs(p.z) < 900 && Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.vz) < 900) { g.x = p.x; g.y = p.y; g.z = p.z; return; }
    console.error('the mage was nowhere:', p.x, p.y, p.z, p.vx, p.vy, p.vz); p.x = g.x; p.y = g.y; p.z = g.z; p.vx = p.vy = p.vz = 0; p.ride = null;
  }

  // The ground as the physics has it: flat triangles between the points of groundTile(), or ice.
  sheet(x, z) {
    const u = clamp(x + HALF, 0, GRID - 1.001), v = clamp(z + HALF, 0, GRID - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, S = this.S, k = j * GRID + i;
    const h = f + g < 1 ? S[k] + f * (S[k + 1] - S[k]) + g * (S[k + GRID] - S[k]) : S[k + GRID + 1] + (1 - f) * (S[k + GRID] - S[k + GRID + 1]) + (1 - g) * (S[k + 1] - S[k + GRID + 1]);
    return h < LAKE.level && (overLake(x, z) || streamDistance(x, z) < 7) ? LAKE.level : h;
  }

  // How far the deepest point of a piece's body is in that ground, the shortest way out: a box, a drum or a ball, at the
  // size it has now. Leaves behind where that is, seen from the middle of the piece (foot; of all points that are about as
  // deep), and which way is out (away).
  deep(i) {
    const o = i * 7, { pos: P, fit: F, corner: K } = this, s = this.w.shape[i], a = F[i * 3], b = F[i * 3 + 1], c = F[i * 3 + 2], x = P[o + 3], y = P[o + 4], z = P[o + 5], w = P[o + 6];
    const ax = (1 - 2 * (y * y + z * z)) * a, ay = 2 * (x * y + w * z) * a, az = 2 * (x * z - w * y) * a, bx = 2 * (x * y - w * z) * b, by = (1 - 2 * (x * x + z * z)) * b, bz = 2 * (y * z + w * x) * b, cx = 2 * (x * z + w * y) * c, cy = 2 * (y * z - w * x) * c, cz = (1 - 2 * (x * x + y * y)) * c;
    let d = -1e9, n = 0; const u = by / b, flat = Math.sqrt(Math.max(0, 1 - u * u)), foot = this.foot;
    if (s === SHAPE.ball || s === SHAPE.carrot) { K[0] = K[2] = 0; K[1] = -a; n = 4; }
    else if (ROUND(s) && flat > 0.06) for (let e = -1; e < 2; e += 2, n += 4) { K[n] = e * bx + (a * u * bx) / b / flat; K[n + 1] = e * by - a * flat; K[n + 2] = e * bz + (a * u * bz) / b / flat; } // the lowest point of each rim
    else for (const t = ROUND(s) ? 0.71 : 1; n < 32; n += 4) { const e = n & 4 ? t : -t, f = n & 8 ? 1 : -1, g = n & 16 ? t : -t; K[n] = e * ax + f * bx + g * cx; K[n + 1] = e * ay + f * by + g * cy; K[n + 2] = e * az + f * bz + g * cz; }
    for (let q = 0; q < n; q += 4) d = Math.max(d, K[q + 3] = this.sheet(P[o] + K[q], P[o + 2] + K[q + 2]) - P[o + 1] - K[q + 1]);
    if (d < 0.03) return d;
    let m = 0; foot[0] = foot[1] = foot[2] = 0; for (let q = 0; q < n; q += 4) if (K[q + 3] > d - 0.04) { m++; for (let k = 0; k < 3; k++) foot[k] += K[q + k]; } for (let k = 0; k < 3; k++) foot[k] /= m;
    const X = P[o] + foot[0], Z = P[o + 2] + foot[2], gx = this.sheet(X + 0.4, Z) - this.sheet(X - 0.4, Z), gz = this.sheet(X, Z + 0.4) - this.sheet(X, Z - 0.4), l = 1 / Math.hypot(gx / 0.8, 1, gz / 0.8), A = this.away; A[0] = (-gx / 0.8) * l; A[1] = l; A[2] = (-gz / 0.8) * l;
    return d * l;
  }

  // Nothing lies stuck in the ground. Thin pieces at speed slip into its sheet, and the rim of a crater rises over what
  // is there already: within a few steps they are out again and lie on the snow. The ground pushes at the very end that is
  // in it, so that a beam that came down like a spear tips over instead of standing there.
  unearth(i, b) {
    const F = this.foot, N = this.away, d = this.deep(i); if (d < 0.06) { this.buried[i] = 0; return; }
    if (++this.buried[i] > 150) { this.buried[i] = 0; if (!this.seen(i)) { this.drop(i); return; } } // held down there by a wall
    const o = i * 7, P = this.pos, up = Math.min(d - 0.03, 0.03 + d * 0.22); for (let k = 0; k < 3; k++) P[o + k] += N[k] * up;
    b.setTranslation({ x: P[o], y: P[o + 1], z: P[o + 2] }, true);
    const v = b.linvel(this.v3), a = b.angvel(this.a3), tx = F[1] * N[2] - F[2] * N[1], ty = F[2] * N[0] - F[0] * N[2], tz = F[0] * N[1] - F[1] * N[0], miss = 0.2 - v.x * N[0] - v.y * N[1] - v.z * N[2] - a.x * tx - a.y * ty - a.z * tz; if (miss <= 0) return;
    // The push that this place needs, for a box of this size: part of it lifts, part of it turns.
    const { half } = this.w, A = half[i * 3] ** 2, B2 = half[i * 3 + 1] ** 2, C = half[i * 3 + 2] ** 2, x = P[o + 3], y = P[o + 4], z = P[o + 5], w = P[o + 6];
    const R0 = 1 - 2 * (y * y + z * z), R1 = 2 * (x * y + w * z), R2 = 2 * (x * z - w * y), S0 = 2 * (x * y - w * z), S1 = 1 - 2 * (x * x + z * z), S2 = 2 * (y * z + w * x), T0 = 2 * (x * z + w * y), T1 = 2 * (y * z - w * x), T2 = 1 - 2 * (x * x + y * y);
    const la = R0 * tx + R1 * ty + R2 * tz, lb = S0 * tx + S1 * ty + S2 * tz, lc = T0 * tx + T1 * ty + T2 * tz, ia = 3 / (B2 + C), ib = 3 / (A + C), ic = 3 / (A + B2), J = miss / (1 + la * la * ia + lb * lb * ib + lc * lc * ic), wa = la * ia * J, wb = lb * ib * J, wc = lc * ic * J;
    b.setLinvel({ x: v.x * 0.9 + N[0] * J, y: v.y + N[1] * J, z: v.z * 0.9 + N[2] * J }, true); b.setAngvel({ x: a.x + R0 * wa + S0 * wb + T0 * wc, y: a.y + R1 * wa + S1 * wb + T1 * wc, z: a.z + R2 * wa + S2 * wb + T2 * wc }, true);
  }

  // Pieces that are let into one another have a smaller body while the house stands (graph.js): a long beam lacks up to a
  // metre and a half at each end. Once it is loose and there is room, it gets its own size back, and meets the ground and
  // the walls where one sees it do so. Nothing is pushed aside for it.
  stretch() {
    const L = this.short, { R, w } = this;
    for (let n = Math.min(160, L.length), tests = 0; n > 0 && L.length && tests < 26; n--) {
      const k = (this.shortK = (this.shortK + 1) % L.length), s = L[k], i = s.i, b = s.b; if (this.body[i] !== b || s.n > 12) { L[k] = L[L.length - 1]; L.pop(); continue; }
      if (this.time < s.t) continue; const o = i * 3, f = this.g.shrink[i], h = [w.half[o] * w.phys[i], w.half[o + 1], w.half[o + 2]], t = b.translation(this.q3), q = b.rotation(this.q4), c = this.col[i], m = h.indexOf(Math.max(...h));
      for (const all of s.long ? [true] : [true, false]) { // all of its sides, or at least its length
        const more = h.map((a, e) => (all || e === m) && a * (0.97 - f) > 0.04), full = h.map((a, e) => a * (more[e] ? 0.97 : f)); tests++;
        if (this.world.intersectionWithShape(t, q, new R.Cuboid(...full.map((a, e) => Math.max(0.02, more[e] ? a : a * 0.9))), undefined, grp(B.loose, ALL & ~B.ground), c, b)) continue;
        const s1 = w.shape[i]; if (s1 === SHAPE.ball || s1 === SHAPE.carrot) c.setRadius((full[0] = full[1] = full[2] = Math.min(...full))); else if (ROUND(s1)) { c.setHalfHeight(full[1]); c.setRadius((full[2] = full[0])); }
        else c.setHalfExtents({ x: (full[0] = Math.max(full[0], 0.03)), y: (full[1] = Math.max(full[1], 0.025)), z: (full[2] = Math.max(full[2], 0.025)) });
        for (let e = 0; e < 3; e++) this.fit[o + e] = full[e]; this.grown[i] = this.time; if (all) s.n = 99; else s.long = true; break;
      }
      s.n++; s.t = this.time + 0.1 * 1.45 ** Math.min(s.n, 8);
    }
  }

  under(x, z) {
    const i = clamp(Math.round(x + HALF), 0, GRID - 1), j = clamp(Math.round(z + HALF), 0, GRID - 1), h = this.H[j * GRID + i];
    return h < LAKE.level && overLake(x, z) ? LAKE.level : h - 0.25;
  }

  // Packs what the page needs to draw this step.
  finish() {
    const n = this.n, B9 = this.outB, L6 = this.outL, P = this.pos;
    let b = 0, l = 0;
    for (let i = 0; i < n; i++) {
      if (this.sent[i]) {
        const o = b * BLOCK_STRIDE, q = i * 7;
        B9[o] = i;
        for (let k = 0; k < 7; k++) B9[o + 1 + k] = P[q + k];
        B9[o + 8] = this.st[i];
        b++;
        // One more time after it stops, so that both ends of the blend agree.
        this.sent[i] = this.sent[i] === 1 ? 2 : 0;
      }
      if (this.lookDirty[i]) {
        const o = l * LOOK_STRIDE;
        L6[o] = i; L6[o + 1] = this.frost[i]; L6[o + 2] = this.heat[i]; L6[o + 3] = this.char[i]; L6[o + 4] = this.scale[i]; L6[o + 5] = this.since[i];
        l++;
        this.lookDirty[i] = 0;
      }
    }
    if (this.tally) for (const [s, t] of this.tally) this.ev.push({ e: 'broke', s, n: t.n, pay: t.pay, p: [t.x / t.n, t.y / t.n, t.z / t.n] });
    if (!this.ev.every(placed)) this.ev = this.ev.filter((e) => placed(e) || (console.error('an event without a place:', e.e), false));
    this.sane();
    const balls = new Float32Array((this.balls.length + this.shots.length) * BALL_STRIDE);
    let k = 0;
    for (const a of this.balls) {
      if (a.dead) continue;
      const q = a.body.rotation(this.q4);
      balls.set([a.id, a.x, a.y, a.z, q.x, q.y, q.z, q.w, a.r, a.vx, a.vy, a.vz, a.kind, this.pl.ride === a ? 2 : 1, a.air > 0.08 ? 0 : 1, a.stuck.length], k++ * BALL_STRIDE);
    }
    for (const s of this.shots) {
      const a = s.spin + s.age * 14, h = Math.sin(a / 2);
      balls.set([s.id, s.x, s.y, s.z, h * 0.8, h * 0.6, 0, Math.cos(a / 2), s.r, s.vx, s.vy, s.vz, s.kind, 0, s.own, s.hung], k++ * BALL_STRIDE);
    }
    const foes = new Float32Array(this.foes.length * FOE_STRIDE);
    this.foes.forEach((f, j) => foes.set([f.id, f.x, f.y, f.z, f.yaw, FOE_STATES.indexOf(f.state), f.t, f.hp, f.sp || 0, f.tilt], j * FOE_STRIDE));
    const p = this.pl;
    return {
      n: this.n60, time: this.time, clock: (this.back ? this.back.now : this.time) - this.lost,
      blocks: B9.slice(0, b * BLOCK_STRIDE), look: L6.slice(0, l * LOOK_STRIDE), balls: balls.slice(0, k * BALL_STRIDE), foes,
      pl: new Float32Array([p.x, p.y, p.z, p.vx, p.vy, p.vz, p.ground ? 1 : 0, p.ride ? p.ride.r : 0, p.glide ? 1 : 0, p.dash > 0 ? 1 : 0, p.hp, p.ice ? 1 : 0, p.down ? 1 : 0, p.dashes + (p.dashes < p.up.dashes ? Math.min(0.99, p.dashT || 0) : 0), p.air, p.ride ? p.ride.id : 0, p.skate ? 1 : 0, p.dash > 0 ? p.dash / STEP : 0, p.carve, ...this.skills.pack()]),
      ev: this.ev, stop: this.stopT, back: this.back ? 1 : 0, loose: this.loose.length, chunks: this.chunks.length,
    };
  }
}


// Whether something happens at a place that exists.
const placed = (e) => { const p = e.p; if (Array.isArray(p)) for (let k = 0; k < p.length; k++) if (!(Math.abs(p[k]) < 1e5)) return false; return true; };
export const FOE_STATES = ['run', 'leap', 'frozen', 'dizzy', 'dead', 'stuck', 'aim', 'climb', 'crouch', 'pulled', 'burn', 'glass'];
const ID = { x: 0, y: 0, z: 0, w: 1 }, ID4 = [0, 0, 0, 1];
const cellKey = (x, y, z) => (Math.floor(x / 4) + 512) * 1048576 + (Math.floor(y / 4) + 512) * 1024 + Math.floor(z / 4) + 512;
