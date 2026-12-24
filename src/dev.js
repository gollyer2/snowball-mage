// Development only: little scenes that show one thing each, filmed into shots/game.
import { angleDelta } from './core/util.js';
import { NODES } from './game/spells.js';
import { heightAt } from './world/height.js';

export function dev(g) {
  const G = (x, z) => heightAt(g.world.H, x, z), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const at = (x, up, z) => [x, G(x, z) + up, z];
  const vel = (a, b, sp) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d); return d.map((q) => (q / l) * sp); };
  const shot = (from, to, o) => { const v = vel(from, to, o.v || 42); g.physics.send({ t: 'shot', kind: 0, r: 0.2, x: from[0], y: from[1], z: from[2], vx: v[0], vy: v[1] + 1.5, vz: v[2], dmg: 1, g: 9, ...o }); };
  const ball = (from, to, o) => { const v = vel(from, to, o.v || 18); g.physics.send({ t: 'ball', kind: 0, r: 1.4, x: from[0], y: from[1], z: from[2], vx: v[0], vy: v[1], vz: v[2], dmg: 1, max: 5, ...o }); };
  const run = (sec) => g.film('x_run', sec, 99999, null, null, 60, [320, 180]);
  const S = {
    // name: [seconds, every nth frame, eye, look, what to do, before filming]
    fire: () => [1.9, 14, at(2, 2.6, 46), at(12, 3, 33), () => shot(at(2, 2, 45), at(12, 4, 33), { kind: 2, r: 0.35, dmg: 1.2 })],
    tap: () => [1.0, 7, at(4, 1.9, 42), at(12, 2.4, 33), () => shot(at(4.6, 1.5, 41), at(11, 1.6, 35), {})],
    roll: () => [3.4, 25, at(-22, 4, 48), at(-10, 2, 26), () => ball(at(-13, 2.6, 52), at(-11.5, 0.6, 26), { r: 1.7, v: 19 })],
    giant: () => [3.4, 25, at(-24, 7, 50), at(-10, 3, 24), () => ball(at(-13, 3.6, 54), at(-11.5, 0.6, 26), { r: 3, v: 20, max: 6 })],
    ice: () => [2.6, 19, at(-50, 5, -4), at(-52, 8, -26), () => { for (let k = 0; k < 6; k++) setTimeout(() => shot(at(-48, 2, -8), at(-52 + (k % 3) - 1, 4 + k * 0.7, -26), { kind: 1, r: 0.3, pierce: 5, v: 58 }), k * 90); }],
    glacier: () => [2.4, 18, at(-24, 5, 34), at(-11, 2, 24), () => ball(at(-18, 3, 36), at(-11, 1, 25), { kind: 9, r: 1.0, v: 22 })],
    shock: () => [2.3, 17, at(4, 3.4, 48), at(12, 3, 33), () => shot(at(3, 2, 46), at(12, 3, 34), { kind: 3, r: 0.4 })],
    frostfire: () => [4.2, 32, at(28, 5, 22), at(46, 7, 10), () => shot(at(30, 2, 20), at(45, 5, 11), { kind: 4, r: 0.5 })],
    well: () => [4.6, 35, at(-2, 5, 52), at(12, 5, 33), () => shot(at(0, 2, 50), at(12, 2, 34), { kind: 5, r: 0.5, v: 34 })],
    comet: () => [3.4, 25, at(20, 6, -18), at(50, 8, -56), () => g.physics.send({ t: 'sky', kind: 7, x: 52, z: -56, dx: 0.6, dz: -0.8, dmg: 1 })],
    moon: () => [5.4, 41, at(-24, 5, -52), at(-7, 12, -92), () => g.physics.send({ t: 'sky', kind: 6, x: -6, z: -92, dx: 0.3, dz: -0.95, dmg: 1 })],
    avalanche: () => [3.4, 25, at(-30, 7, 50), at(-8, 2, 26), () => g.physics.send({ t: 'avalanche', x: -10, z: 56, dx: 0, dz: -1, dmg: 1.2 })],
    zero: () => [2.6, 19, at(-26, 6, 40), at(-11, 2, 24), () => { g.physics.send({ t: 'zero', x: -11, y: 3, z: 30, r: 19 }); g.react.nova({ x: -11, y: G(-11, 34), z: 34 }); setTimeout(() => shot(at(-14, 1.5, 38), at(-11, 1.5, 24), {}), 700); }],
    rewind: () => [2.6, 19, at(2, 2.6, 46), at(12, 3, 33), () => g.physics.send({ t: 'rewind', sec: 8 }), async () => { shot(at(2, 2, 45), at(12, 4, 33), { kind: 2, r: 0.5, dmg: 2.4 }); await run(2.5); }],
    foes: () => [3.2, 24, at(-4, 2.2, 44), at(-10, 0.6, 30), () => { for (let k = 0; k < 5; k++) g.physics.send({ t: 'foe', x: -12 + k * 1.6, z: 30 - (k % 2) * 2, vy: 7 }); }, async () => { g.physics.send({ t: 'put', x: -5, z: 41 }); g.physics.send({ t: 'god', on: true }); await run(0.3); }],
  };
  // The mage at work, seen as the player sees it: [seconds, every nth frame, { second: what to do }]
  const key = (...k) => { g.input.keys.clear(); for (const q of k) g.input.keys.add(q); }, look = (yaw, pitch = -0.08) => { g.camera.yaw = yaw; g.camera.pitch = pitch; };
  const M = {
    idle: () => [2, 30, {}],
    walk: () => [1.6, 8, { 0: () => { key('KeyW'); } }],
    sprint: () => [1.8, 9, { 0: () => key('KeyW', 'ShiftLeft') }],
    strafe: () => [2.4, 12, { 0: () => { key('KeyD'); g.spells.left(); }, 0.2: () => g.spells.leftUp(), 0.5: () => { g.spells.left(); g.spells.leftUp(); }, 0.9: () => { g.spells.left(); g.spells.leftUp(); }, 1.2: () => key('KeyS'), 1.4: () => { g.spells.left(); g.spells.leftUp(); }, 1.9: () => { g.spells.left(); g.spells.leftUp(); } }],
    throws: () => [1.3, 5, { 0.1: () => { g.spells.left(); g.spells.leftUp(); }, 0.45: () => { g.spells.left(); g.spells.leftUp(); }, 0.8: () => { g.spells.left(); g.spells.leftUp(); } }],
    gather: () => [3.6, 18, { 0.1: () => g.spells.left(), 2.4: () => g.spells.leftUp(), 2.8: () => g.spells.carry.toss(3) }],
    // carried about, wound up notch by notch, hurled
    carry: () => [5.2, 12, { 0.1: () => g.spells.left(), 2.3: () => g.spells.leftUp(), 2.6: () => key('KeyW'), 3.2: () => key(), ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [3.6 + i * 0.07, () => g.spells.turn(-1)])) }],
    jump: () => [1.7, 8, { 0: () => key('KeyW'), 0.2: () => { g.move.jump = 1; }, 0.62: () => { g.move.jump = 1; } }],
    glide: () => [2.8, 14, { 0: () => key('KeyW', 'ShiftLeft'), 0.4: () => { g.move.jump = 1; }, 0.9: () => { g.move.jump = 1; key('KeyW', 'Space'); }, 2.0: () => key('KeyW', 'KeyD', 'Space') }],
    dash: () => [1.4, 3, { 0: () => key('KeyW'), 0.3: () => { g.move.dash = 1; } }],
    side: () => [1.4, 3, { 0.3: () => { key('KeyD'); g.move.dash = 1; }, 0.5: () => key() }],
    airdash: () => [1.5, 3, { 0: () => key('KeyW'), 0.1: () => { g.move.jump = 1; }, 0.42: () => { g.move.dash = 1; } }],
    skate: () => [3.2, 8, { 0: () => { key('KeyW', 'ShiftLeft'); g.move.dash = 1; }, 1.6: () => key('KeyW', 'KeyD', 'ShiftLeft'), 2.3: () => key('KeyW', 'KeyA', 'ShiftLeft') }],
    stop: () => [2.2, 5, { 0: () => { key('KeyW', 'ShiftLeft'); g.move.dash = 1; }, 1.3: () => key('KeyS', 'ShiftLeft'), 1.7: () => key() }],
    perfect: () => [1.8, 5, { 0.2: () => { const p = g.pl; g.physics.send({ t: 'shot', kind: 8, r: 0.24, coal: 1, own: 2, life: 3, g: 0, x: p.x - 5.5, y: p.y + 0.9, z: p.z, vx: 18, vy: 0, vz: 0 }); }, 0.36: () => { key('KeyW'); g.move.dash = 1; } }],
    ride: () => [4.2, 21, { 0.1: () => g.spells.left(), 1.6: () => g.spells.leftUp(), 1.8: () => g.spells.mount(), 1.75: () => key('KeyW'), 3: () => key('KeyW', 'KeyD') }],
    slam: () => [1.6, 8, { 0.1: () => { g.spells.slots = ['avalanche']; g.spells.pick = 0; g.spells.right(); g.spells.rightUp(); } }],
    fall: () => [3.4, 17, { 0.2: () => { g.physics.send({ t: 'god', on: false }); g.physics.send({ t: 'hurt', d: 200, dx: 0, dz: 1, force: 9 }); } }],
  };
  return {
    G, at, shot, ball, run, names: Object.keys(S),
    async act(name, size = [800, 450], where = [-2, 58, 0]) {
      while (!g.running) await wait(60);
      g.input.free = true; g.ui.view === 'play' || (await g.ui.start('free')); g.ui.said = 0.01;
      key(); g.spells.drop(); g.physics.send({ t: 'put', x: where[0], z: where[1] }); g.physics.send({ t: 'revive' }); g.physics.send({ t: 'god', on: true }); look(where[2]); g.mage.yaw = where[2] + Math.PI; g.fly = false; g.camera.mix = 0; g.camera.free = null;
      await g.film(name + '_x', 0.5, 99, null, null, 60, [320, 180]);
      const [sec, every, todo] = M[name](), t0 = g.time, l = Object.entries(todo).map(([t, f]) => [+t, f]).sort((a, b) => a[0] - b[0]);
      g.script = () => { while (l.length && g.time - t0 >= l[0][0]) l.shift()[1](); };
      const f = await g.film(name, sec, every, null, null, 60, size); g.script = null; key(); g.spells.leftUp();
      return `${name} ${f.length}`;
    },
    // The same, seen from a fixed place: o.eye and o.look are metres from where the mage starts.
    async watch(name, size, where, o) {
      const keep = g.film, y0 = () => G(where[0], where[1]);
      // o.off: the eye goes along with the mage, [right, up, forwards] of the player's view; o.aim: height it looks at.
      const go = () => { const p = g.pl, y = g.camera.yaw, fx = -Math.sin(y), fz = -Math.cos(y), [r, u, f] = o.off, ex = p.x - fz * r + fx * f, ez = p.z + fx * r + fz * f; return [[ex, Math.max(p.y + u, G(ex, ez) + 0.25), ez], [p.x, p.y + (o.aim ?? 1), p.z]]; };
      g.film = async (n, sec, every, a, b, fov, s) => { if (n !== name) return keep.call(g, n, sec, every, a, b, fov, s); const e = o.eye, l = o.look; if (o.off) return keep.call(g, o.name || name, sec, every, go, null, o.fov || 50, s); return keep.call(g, o.name || name, sec, every, [where[0] + e[0], y0() + e[1], where[1] + e[2]], [where[0] + l[0], y0() + l[1], where[1] + l[2]], o.fov || 50, s); };
      try { return await this.act(name, size, where); } finally { g.film = keep; g.fly = false; }
    },
    // One spell from the player's own view: cast('moon', 5, 30, [x, z, yaw], pitch, hold)
    async cast(id, sec = 2.4, every = 12, where = [-2, 58, 0], pitch = -0.02, hold = 0.5, size = [800, 450]) {
      const film = 'c_' + id; M[film] = () => [sec, every, { 0.1: () => { g.spells.slots = [id]; g.spells.pick = 0; for (const q in g.spells.cd) g.spells.cd[q] = 0; g.spells.right(); look(where[2], pitch); }, [0.1 + hold]: () => g.spells.rightUp(), [0.4 + hold]: () => g.spells.carry.toss(this.strength ?? 3) }];
      const keep = g.spells.slots; look(where[2], pitch); const r = await this.act(film, size, where); g.spells.slots = keep; return id + ' ' + r;
    },
    // o: { skip: seconds before the first picture, sec, every }
    async film(name, size = [800, 450], o = {}) {
      while (!g.running) await wait(60);
      await g.restart(); await wait(120);
      g.balls.extra.length = 0;
      const [sec, every, eye, look, act, before] = S[name]();
      if (before) await before();
      await g.shot(name + '_x', eye, look, 60, { size, frames: 1 });
      act(); if (o.skip) await g.film(name + '_x', o.skip, 999, eye, look, 60, [320, 180]);
      const f = await g.film(name, o.sec || sec, o.every || every, eye, look, 60, size);
      return name + ' ' + f.length + ' loose ' + g.cur.loose;
    },
    // The boss doing one thing: boss('Slam', 2, 10), seen from the mage's side or from o.eye: [turn, distance, height].
    async boss(act, sec = 2, every = 10, o = {}) {
      while (!g.running) await wait(60);
      g.input.free = true; if (g.ui.view !== 'play') await g.ui.start('free'); g.ui.said = 0.01;
      const at0 = o.at || this.spot(); key(); g.spells.drop(); g.fly = false; g.camera.free = null; g.camera.mix = 0;
      if (!g.boss.on || o.fresh) { g.physics.send({ t: 'put', x: at0[0], z: at0[1] + (o.d || 17) }); g.physics.send({ t: 'revive' }); g.physics.send({ t: 'god', on: true }); g.boss.start(at0[0], at0[1]); g.ui.boss(true); await g.film('x_boss', 0.4, 99, null, null, 60, [320, 180]); }
      if (act !== 'Climb') { const b = g.boss; b.x = at0[0]; b.z = at0[1]; b.yaw = 0; if (o.do) o.do(b); else if (b[act]) b[act](); else b.do(act, o.o || {}); for (const n in b.play) b.play[n].w = n === b.act ? 1 : 0; }
      const [a, d, h] = o.eye || [0.75, 19, 5], e = [at0[0] + Math.sin(a) * d, 0, at0[1] + Math.cos(a) * d]; e[1] = Math.max(G(e[0], e[2]) + 1.2, G(...at0) + h);
      const f = await g.film(o.name || 'boss_' + act, sec, every, o.play ? null : e, o.play ? null : [at0[0], G(...at0) + (o.up || 5.6), at0[1]], o.fov || 55, o.size || [800, 450]); g.fly = false;
      return `${act} ${f.length} at ${at0} hp ${g.boss.hp}`;
    },
    // Runs on without pictures; f is called every step and ends it by returning true.
    async go(sec, f) { const t0 = g.time; let n = 0; g.script = () => { n++; }; const it = 0.5; while (g.time - t0 < sec) { await g.film('x_go', it, 99999, null, null, 60, [320, 180]); if (f && f()) break; } g.script = null; return n; },
    // Plays by itself with the player's own controls: play('long', 900) or play('boss', 300). T.log tells what happened.
    log: [],
    // o.human: sees a sign late or not at all, aims a little off, hesitates between throws. o.real: a good deal clumsier than that; stands still while
    // packing, holds on for too long, throws whatever happens to be ready, and takes a break when it should not.
    async play(mode, sec, { human = 0, real = 0, style = '', want = ['hands', 'cinder', 'hail', 'shock', 'keg', 'glacier', 'hole', 'heavy', 'comet', 'moon', 'flurry', 'frostfire', 'zero', 'avalanche', 'breath', 'rewind', 'echo'] } = {}) {
      while (!g.running) await wait(60);
      g.input.free = true; await g.ui.start(mode); if (mode === 'boss') g.ui.open('play');
      const log = (this.log = []), say = (t) => log.push(`${g.story.time.toFixed(0)}s ${t}`), D = (a, x, z) => Math.hypot(a.x - x, a.z - z);
      const s = g.spells, st = g.story, seen = new Set(); let hold = 0, next = 0, side = 1, turn = 0, stuck = 0, falls = 0, was = null, hp = 0, after = 0, rubble = null, far = 0, jx = 0, jy = 0, low = 100, end = 0, jam = 0;
      const rnd = Math.random, got = { hurt: 0, coat: 0, perfect: 0, catch: 0 }, known = new WeakMap(); let pain = 0, ax = null, ay = 0, wx = 0, wy = 0;
      for (const k in got) if (g.react[k]) { const q = g.react[k].bind(g.react); g.react[k] = (e) => { got[k]++; if (k === 'hurt') pain += e.d; q(e); }; }
      // Whether a person would have seen this one by now, and in time.
      if (real) human = 1; const sees = (m, first = 0.26, more = 0.36, miss = 0.2) => { if (!human) return true; if (real) { first += 0.14; more += 0.1; miss = Math.min(0.75, miss * 2); } let q = known.get(m); if (!q) known.set(m, (q = { t: g.time, after: first + rnd() * more, miss: rnd() < miss, off: (rnd() - 0.5) * 5 })); return !q.miss && g.time - q.t >= q.after && q; };
      const aim = (x, y, z) => {
        const c = g.engine.cam.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; let yaw = Math.atan2(-dx, -dz), pitch = Math.max(-1.2, Math.min(1.1, Math.atan2(dy, Math.hypot(dx, dz))));
        if (human) { const h = Math.sqrt(g.dt) * (real ? 0.13 : 0.06), n = () => rnd() + rnd() + rnd() + rnd() - 2, k = 1 - Math.exp(-g.dt * (real ? 5 : 9)); wx += -wx * 1.6 * g.dt + n() * 1.7 * h; wy += -wy * 1.6 * g.dt + n() * 1.1 * h; if (ax === null) { ax = yaw; ay = pitch; } ax += Math.atan2(Math.sin(yaw + wx - ax), Math.cos(yaw + wx - ax)) * k; ay += (pitch + wy - ay) * k; yaw = ax; pitch = ay; }
        look(yaw, pitch);
      };
      const f = () => {
        const t = g.time, p = g.pl;
        if (g.ui.view === 'tree' && !(st.points && want.some((k) => s.can(k)))) g.ui.open('play');
        if (st.points > 0) { const id = want.find((k) => s.can(k)); if (id && st.learn(id)) { say(`learned ${id}, ${st.points} left`); s.pick = Math.max(0, s.slots.indexOf(id)); } }
        if (g.mem.points > 0) { const id = ['wind', 'heart', 'coat', 'catch', 'third', 'wall', 'hush', 'curve', 'scarf', 'hop', 'decoy', 'hook', 'dive', 'trick', 'guard'].find((k) => g.mem.pay(k)); if (id && g.mem.learn(id)) say(`remembered ${id}, ${g.mem.points} left`); }
        if (st.falls > falls) { falls = st.falls; say(`fell (${falls})`); }
        for (const h of g.hearths) if (h.counted && !seen.has(h)) { seen.add(h); rubble = h; after = t + 7; say(`${h.s.name} is cold, pieces broken ${g.stats.broken}`); }
        low = Math.min(low, p.hp);
        if (p.down || p.hp <= 0) { key(); s.drop(); hold = 0; return; }
        if (s.carry.on && !s.carry.on.go && t > next - 0.1 && far) { const k = [20, 40, 65, 95].findIndex((q) => q * 0.85 > far); s.carry.toss(k < 0 ? 5 : Math.max(2, k + 1)); }
        if (t > turn) { turn = t + 2 + Math.random() * 2.5; side = -side; }
        const b = g.boss, foe = [...g.foes.by.values()].filter((q) => q.last !== 4 && q.last !== 5 && q.last !== 9 && q.x !== undefined).sort((q, r) => D(p, q.x, q.z) - D(p, r.x, r.z))[0];
        let go = [], tx, ty, tz, d, fast = false;
        if (b.on && b.hp > 0) {
          if (!was) { was = t; hp = b.hp; say(`boss up, hp ${b.hp}`); }
          if (b.hp < hp - 250) { hp = b.hp; say(`boss hp ${b.hp.toFixed(0)}, mine ${p.hp.toFixed(0)}, act ${b.act}`); }
          tx = b.x; ty = b.y + 5.5; tz = b.z; d = D(p, tx, tz);
          go = [side > 0 ? 'KeyD' : 'KeyA']; if (d > 24) go.push('KeyW'); if (d < 14) go.push('KeyS');
          if (style === 'shift' || style === 'both') { go = ['KeyS', 'ShiftLeft']; if (p.dashes >= 1) g.move.dash = 1; } // only ever runs and steps away
          else for (const m of b.marks) if (Math.hypot(m.x - p.x, m.z - p.z) < m.r + 2 && sees(m) && !(g.t9 > t)) { g.move.dash = 1; g.t9 = t + 0.8; }
          // Fire that swings round: against its way, and through it. A door that draws one in: away from it.
          const w = b.o.swing; if (w && style !== 'shift' && style !== 'both' && b.t > w[2] - 0.35 && b.t < w[2] + w[3]) { const s = Math.sign(w[1] - w[0]), off = angleDelta(b.yaw, Math.atan2(p.x - b.x, p.z - b.z)) * s; go = [s > 0 ? 'KeyA' : 'KeyD']; if (off > -0.05 && off < 0.24 && b.t > w[2] && d < 27 && sees(w, 0.1, 0.2, 0.25) && !(g.t9 > t)) { g.move.dash = 1; g.t9 = t + 0.8; } }
          if (b.o.suck && d < 26) go = ['KeyS', 'ShiftLeft'];
          for (const q of b.rings || []) { const r = q.r ?? q[2]; const e = sees(q, 0.1, 0.2, 0.22); if (r !== undefined && e && Math.abs(D(p, q.x ?? b.x, q.z ?? b.z) - r + (e.off || 0) * 0.5) < 3 && !(g.t8 > t)) { g.move.jump = 1; g.t8 = t + 0.9; } }
        } else if (b.on && was && !end) { end = t; say(`boss beaten after ${(t - was).toFixed(0)}s, lowest health ${low.toFixed(0)}, falls ${st.falls}, blows ${got.hurt} (${pain.toFixed(0)} health), caught by the coat ${got.coat}, perfect steps ${got.perfect}, caught ${got.catch}`); key(); s.drop(); hold = 0; return; }
        else if (after > t && rubble) { tx = rubble.x + Math.sin(t * 1.7) * 6; tz = rubble.z + Math.cos(t * 1.7) * 6; ty = p.y; d = D(p, tx, tz); go = ['KeyW']; }
        else {
          const h = g.hearths.filter((q) => !q.counted && ['cottage', 'mill', 'tower', 'abbey', 'keep'].includes(q.s.name)).sort((q, r) => D(p, q.x, q.z) - D(p, r.x, r.z))[0];
          this.why = h ? `to ${h.s.name} ${D(p, h.x, h.z).toFixed(0)} m, ${s.spell || 'plain'}, holding ${s.holding}, down ${(h.v.z).toFixed(2)}` : 'nothing left';
          if (!h) { key(); return; }
          tx = h.x + jx; tz = h.z + jy; ty = G(h.x, h.z) + 1.2; d = D(p, h.x, h.z);
          if (d > 21) { go = ['KeyW']; fast = d > 30; } else go = [side > 0 ? 'KeyD' : 'KeyA'];
          if (d > 27 && jam < 3) { if (hold) { s.leftUp(); hold = 0; } aim(tx, p.y + 1.5, tz); key(...go, ...(fast ? ['ShiftLeft'] : [])); if (g.speed < 1.2) { stuck += g.dt; if (stuck > 0.6) { g.move.jump = 1; stuck = 0; jam++; } } else { stuck = 0; if (g.speed > 4) jam = 0; } return; }
          if (jam >= 3 && d > 21) { const a = Math.atan2(tx - p.x, tz - p.z); tx = p.x + Math.sin(a) * 5; tz = p.z + Math.cos(a) * 5; ty = p.y + 1.2; go = []; if (jam++ > 400) jam = 0; } // something in the way: break it
        }
        // Whoever is close gets quick small ones, and a jump out of the way now and then, as a person would.
        const close = foe && D(p, foe.x, foe.z) < 9 && !(b.on && b.hp > 0 && D(p, foe.x, foe.z) > 5);
        if (close) {
          if (hold && t > hold - 0.8 && this.how === 'left') { s.leftUp(); hold = 0; next = t + 0.2; }
          aim(foe.x, foe.y + 0.5, foe.z); key(side > 0 ? 'KeyD' : 'KeyA', 'KeyS');
          if (D(p, foe.x, foe.z) < 3 && foe.last === 1 && !(g.t9 > t)) { if (!human || rnd() < 0.45) g.move.dash = 1; g.t9 = t + 1.1; }
          if (!hold && t > next) { s.left(); s.leftUp(); next = t + 0.3 + human * rnd() * 0.35; }
          return;
        }
        if (real && hold && !(b.on && b.o?.suck && d < 26)) go = [];
        aim(tx, ty, tz); key(...go); far = d;
        if (g.speed < 1 && go.length) { stuck += g.dt; if (stuck > 0.8) { g.move.jump = 1; stuck = 0; } } else stuck = 0;
        if (after > t) return;
        if (!hold && t > next) {
          const can = style === 'shift' ? [] : s.slots.filter((k) => !(s.cd[k] > 0) && k !== 'breath' && k !== 'rewind' && k !== 'echo'), ready = can.length ? s.slots.indexOf(real ? can[(rnd() * can.length) | 0] : can.reduce((a, c) => (NODES[c].cd > NODES[a].cd ? c : a))) : -1; // the biggest that is there
          if (ready >= 0 && s.slots.length) { s.pick = ready; s.right(); hold = t + (s.holding ? 1.15 + real * rnd() * 0.7 : 0.1); this.how = 'right'; } else { s.left(); hold = t + 1.2 + real * rnd() * 0.7; this.how = 'left'; }
        }
        if (hold && t > hold) { if (this.how === 'right') s.rightUp(); else s.leftUp(); hold = 0; next = t + 0.25 + human * (0.15 + rnd() * 0.6) + real * rnd() * 0.9; jx = (Math.random() - 0.5) * 5; jy = (Math.random() - 0.5) * 5; }
      };
      const t0 = g.time; this.stop = false;
      while (g.time - t0 < sec && !this.stop) { g.script = f; await g.film('x_go', 1, 99999, null, null, 60, [320, 180]); if (end && g.time > end + 9) break; }
      g.script = null; key(); s.drop(); say(`done: out ${st.out}, points earned ${st.earned}, falls ${st.falls}, blows ${got.hurt} (${pain.toFixed(0)} health), coat ${got.coat}, perfect steps ${got.perfect}, thrown ${g.stats.thrown}, broken ${g.stats.broken}`);
      return log.join('\n');
    },
    spot() { const l = (g.story.spots = g.story.spots || g.story.look()); return l.reduce((a, b) => (Math.hypot(b[0] + 20, b[1] - 6) < Math.hypot(a[0] + 20, a[1] - 6) ? b : a)); },
    async all(names, size) { const out = []; for (const n of names) out.push(await this.film(n, size)); return out.join('\n'); },
  };
}
