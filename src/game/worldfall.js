// The last blow of the Worldfold Snowball. The valley lies open again and nothing makes a sound; then it comes down out of the sky
// once more, the whole of it, as one snowball, on top of him. It is seen from the ground, low behind the mage, where it weighs most:
// it touches the snow, everything stands still for a moment, and then it bursts.
import * as THREE from 'three';
import { clamp, clamp01, lerp, smooth, TAU } from '../core/util.js';
import { CRYSTAL, FRONT, GLOW, WAVE } from '../render/blast.js';
import { P, S } from '../render/particles.js';
import { floorAt, heightAt } from '../world/height.js';
import { K } from './kinds.js';
import { facing } from './windows.js';
import { ruin } from './worldruin.js';

const RUN = 55, FAR = 78; // how fast its wave runs over the valley (metres in a second), and how far
const rnd = Math.random, r2 = (k) => (rnd() * 2 - 1) * k, ICE = [0.72, 0.92, 1.3], GOLD = [1.3, 0.85, 0.35], RED = [1.35, 0.42, 0.12];

export class Worldfall {
  constructor(f) { this.f = f; this.g = f.g; this.on = false; this.o = null; this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); }

  // Who stands too near would see nothing but white. While the paper is shut before the eye he is carried a few steps back, to open ground.
  aside() {
    const { g, f } = this, pl = g.pl, dx = pl.x - f.x, dz = pl.z - f.z, d = Math.hypot(dx, dz), a0 = d > 0.5 ? Math.atan2(dx, dz) : f.a, S_ = g.story?.finale; if (d > 16.5 || !S_?.open) return;
    for (const D of [22, 25, 19]) for (const o of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7]) { const X = f.x + Math.sin(a0 + o) * D, Z = f.z + Math.cos(a0 + o) * D; if (S_.open(X, Z)) { g.physics.send({ t: 'put', x: X, z: Z }); return; } }
  }

  // As large as the place allows: the mage stands before it, not in it.
  begin() {
    const { g, f } = this, pl = g.pl, H = g.world.H, dx = f.x - pl.x, dz = f.z - pl.z, d = Math.hypot(dx, dz); this.d = d; this.dir = d > 1 ? [dx / d, dz / d] : [-Math.sin(f.a), -Math.cos(f.a)];
    this.on = true; this.hit = this.out = false; this.u = 0; this.r = clamp(d * 0.62 + 2, d < 9 ? 7 : 11, 18); this.y = floorAt(H, f.x, f.z); this.rim = clamp(d * 0.55, 9, 17);
    const [ux, uz] = this.dir, want = Math.max(7.4, this.r + 9 - d), side = 2.2, X = [-ux * want + uz * side, 0, -uz * want - ux * side], l = Math.hypot(X[0], X[2]), c = g.sight.cast(pl.x, pl.y + 1.7, pl.z, X[0] / l, 0, X[2] / l, l + 0.6, 0.3); this.near = clamp((c.t - 0.6) / l, 0.35, 1); this.back = want; this.side = side; // no wall between him and the eye
    this.o = { x: f.x, y: this.y + 400, z: f.z, r: 0.01, q: [0, 0, 0, 1], kind: K.fold, seed: 0.37, hot: 1, raw: 0, wide: 1.6, lit: 1, hour: 0.42 }; g.balls.extra.push(this.o);
  }
  drop() { const X = this.g.balls.extra, i = X.indexOf(this.o); if (i >= 0) X.splice(i, 1); this.o = null; }
  clear() { this.drop(); this.on = false; }

  update(t, dt, L, B) {
    const { g, f, o } = this; if (!this.on) return; const { x, z } = f, H = g.impacts, p = g.parts, y = this.y, r = this.r;
    if (!this.hit) {
      const k = clamp01((t - B.fall) / (B.hit - B.fall)), e = 0.22 * k + 0.78 * k ** 2.1, b = 1 - e, c = g.engine.cam.position; if (k <= 0) { o.r = 0.01; return; }
      f.at(B.fall, 'falls', () => { g.sound.cut?.('fold_open'); g.sound.cut?.('fold_hiss'); f.say('fall', B.fall); g.mage.act('Summon', { len: 1.25 }); }); f.at(B.hit - 0.2, 'pulls', () => g.mage.act('Slam'));
      o.x = x + this.dir[0] * 42 * b; o.z = z + this.dir[1] * 42 * b; o.y = y + lerp(92, r * 0.7, e); o.r = r * smooth(0, 0.04, k); g.react.fore(o, c);
      o.q = facing([c.x - o.x, c.y - o.y + 0.25 * Math.hypot(c.x - o.x, c.z - o.z), c.z - o.z], f.roll + (1 - k) * 1.1); o.wide = lerp(2.5, 3.5, k); o.hour = lerp(0.36, 0.5, k); // its open seams look at the eye: the whole valley is in there
      const l = Math.hypot(42, 92), D = [(this.dir[0] * 42) / l, 92 / l, (this.dir[1] * 42) / l]; H.b.tail({ x: o.x, y: o.y, z: o.z, r: o.r, d: D, L: 90 * smooth(0, 0.25, k), k: 1.5, kind: 1 });
      for (let i = 0; i < 5 * p.quality; i++) { const a = rnd() * TAU, u = r2(1), q = Math.sqrt(1 - u * u) * o.r * 0.85; p.puff(P.powder, o.x + Math.cos(a) * q + D[0] * o.r * 0.5, o.y + u * o.r * 0.6 + D[1] * o.r * 0.5, o.z + Math.sin(a) * q + D[2] * o.r * 0.5, D[0] * 14 + r2(3), D[1] * 14, D[2] * 14 + r2(3), 0.7 + rnd() * 0.6, o.r * 0.25, o.r * 0.6, { a: 0.42, pull: 0 }); } // the snow it tears along behind it
      f.dim = 0.46 * smooth(0.1, 0.92, k); L.push([o.x, o.y - o.r * 1.25, o.z, 60, 9 * k, 14 * k, 22 * k]); g.camera.add(dt * (0.5 + 2.2 * k * k)); // it takes the sun away, and the ground begins to tremble
      if (k > 0.42) for (let i = 0; i < 9 * p.quality; i++) { const a = rnd() * TAU, d = 3 + rnd() * 12, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, w = 9 + 34 * (k - 0.42); p.puff(P.powder ?? P.steam, X, heightAt(g.world.H, X, Z) + 0.2, Z, Math.cos(a) * w, 0.8, Math.sin(a) * w, 0.5 + rnd() * 0.4, 0.5, 2.6, { a: 0.35, pull: 0 }); } // the air before it presses the snow aside
      f.at(B.hit - 0.3, 'press', () => H.surge([x, y, z], { from: 3, R: r * 2.1, h: 1.1, T: 1.0, n: 420, size: 1.2 }));
      if (t >= B.hit) this.touch(); return;
    }
    if (!this.out) { if (g.hold > 0) return; this.burst(B); }
    this.u += dt; const u = this.u, k = 1 - smooth(0.2, 2.6, u); if (k > 0) { L.push([x, y + 7, z, 75, 36 * k * k, 44 * k * k, 62 * k * k]); L.push([x, y + 1.5, z, 26, 40 * k, 19 * k, 6 * k]); }
    if (u > 0.5 && u < 3.4) for (let i = 0; i < 4 * p.quality; i++) { const a = rnd() * TAU, d = 6 + rnd() * 44, s = 0.08 + rnd() * rnd() * 0.5; p.bit(p.lump, 0, x + Math.cos(a) * d, y + 26 + rnd() * 16, z + Math.sin(a) * d, r2(3), -14 - rnd() * 10, r2(3), s, 3.4); } // what went up comes down
  }

  // It has come to the ground. For a tenth of a second nothing moves.
  touch() {
    const { g, f, o, r, y } = this, { x, z } = f, H = g.impacts, mid = [x, y + r * 0.6, z]; this.hit = true; o.x = x; o.z = z; o.y = y + r * 0.56; o.r = r; f.dim = 0;
    g.sound.hush?.(0); g.sound.dip?.(0.2); g.sound.play('fold_blow', { v: 1, clear: true, spread: 0 }); g.flash(0.42); g.fx.flash([x, y + 2, z], [150, 180, 250], 120, 0.7, 0.14); g.fx.wave(mid, 110, 3, 1.1); H.surge([x, y, z], { from: r * 0.5, R: r * 1.7, h: 3.4, T: 0.8, n: 420, size: 2 });
    H.b.front(mid, { R: 125, T: 1.0, kind: FRONT.air, k: 1.3, from: r }); g.camera.add(1); g.hitch(0.12);
  }

  // And then everything that was in it comes out at once.
  burst(B) {
    const { g, f, r, y, rim } = this, { x, z } = f, H = g.impacts, { p, fx, b } = H, G = [x, y, z], mid = [x, y + r * 0.45, z], q = this.o.q, pl = g.pl, few = p.quality; this.out = true; this.drop(); f.free();
    g.physics.send({ t: 'blast', x, y: y + 2, z, r: rim * 1.55, power: 70, up: 0.8, crater: rim, depth: rim * 0.34, shape: 1, dust: true, boss: 0, kind: K.moon }); ruin(g, G, FAR, RUN, rim * 1.4);
    // The ball itself: its shell flies apart, the ice in it further still.
    for (const [kind, s, k, up, seed, heat] of [[K.ice, 0.52, 27, 0.7, 0.37, 0], [K.glacier, 0.46, 35, 0.9, 0.61, 0], [K.glacier, 0.34, 44, 1.2, 0.83, 0], [K.comet, 0.34, 40, 1.0, 0.13, 1.25], [K.comet, 0.26, 50, 1.3, 0.47, 1.25]]) g.shells.burst([x, y + r * (0.3 + s * 0.4), z], { r: r * s, q, seed, kind, hot: 1, k, d: [this.dir[0] * 1.1, up, this.dir[1] * 1.1], floor: y, life: 7, inner: 0.45, heat, cool: 0.24 });
    // Light and cloud: a pillar through the sky, rays of every colour it was made of, a mountain of powder that climbs it.
    fx.flash([x, y + 8, z], [170, 200, 280], 140, 1.5, 0.1); g.flash(0.3); H.star(mid, [0.95, 1.1, 1.45], 34, 0.6); b.ray(G, [0, 1, 0], 200, 12, { T: 1.9, grow: 0.07, c: [0.7, 0.92, 1.3], k: 1.7 }); b.ray(G, [0, 1, 0], 200, 4.5, { T: 2.5, grow: 0.05, c: [1.3, 1.2, 1.05], k: 2.6 });
    H.rays(mid, 16, 82, 2.6, { up: true, T: 0.75, c: ICE, k: 1.6, from: r * 0.4 }); H.rays(mid, 10, 74, 2.4, { up: true, T: 0.65, c: GOLD, k: 1.5, from: r * 0.4 }); H.rays(mid, 8, 66, 2.2, { up: true, T: 0.6, c: RED, k: 1.5, from: r * 0.4 });
    fx.boom([x + this.dir[0] * 3, y + r * 0.4, z + this.dir[1] * 3], Math.min(r * 1.25, this.d * 0.8), 0, 1.5); /* the fire stops short of the mage */ H.later(0.1, () => fx.boom([x + 1, y + 21, z], r * 1.05, 1, 2.1)); H.later(0.26, () => fx.boom([x - 1.5, y + 40, z + 1], r * 1.0, 1, 2.5)); H.later(0.44, () => fx.boom([x, y + 60, z], r * 1.35, 1, 3));
    // The wave: a wall of snow as high as three houses, a second one of ice in its heels, and a low long one that reaches the woods.
    H.surge(G, { from: r * 0.7, R: FAR + 14, h: 10.5, T: 2.9, w: 7, n: 1100, size: 3 }); H.surge(G, { from: r * 0.5, R: 52, h: 5, T: 2.3, w: 3.6, n: 700, size: 2, kind: WAVE.ice, hot: 1.5, wait: 0.16 }); H.surge(G, { from: r, R: 126, h: 3, T: 4, w: 5, n: 800, size: 2, wait: 0.35 });
    H.spout([x, y + 1, z], 120, 40, 0.9, { r: rim * 0.5, el: 1.02, spread: 0.55, T: 0.42, a: 0.85 }); H.later(0.1, () => H.spout([x, y + 2, z], 70, 54, 0.75, { r: 4, el: 1.38, spread: 0.16, T: 0.5, a: 0.85 })); H.coals(mid, 46, 36, 0.42);
    for (let i = 0; i < 74 * few; i++) { const a = rnd() * TAU, v = 16 + rnd() * 26, el = 0.35 + rnd() * 0.95, l = 1.2 + rnd() * 3.4, V = [Math.cos(a) * Math.cos(el) * v, Math.sin(el) * v, Math.sin(a) * Math.cos(el) * v]; b.crystal(mid, V, l, l * 0.2, { v: V, life: 5 + rnd() * 3, kind: i % 3 ? CRYSTAL.ice : CRYSTAL.moon, light: 1.2, spin: 0.7 }); }
    p.sparks(x, y + 4, z, 170 * few, [14, 6, 1.6], { speed: 46, size: 0.08, drag: 0.8, life: 2.4 }); p.sparks(x, y + 4, z, 150 * few, [6, 8.5, 13], { speed: 50, size: 0.07, kind: S.streak, drag: 1.1, life: 2 });
    this.slabs(G, B); b.front(mid, { R: 70, T: 0.8, kind: FRONT.frost, k: 1.6, from: r * 0.6 }); b.front(mid, { R: 44, T: 0.6, kind: FRONT.fire, k: 1.4, from: r * 0.4 });
    b.glow(G, { R: 62, kind: GLOW.cracks, T: 3.6, c: [0.32, 0.66, 1.3], k: 4, grow: 0.55 }); b.glow(G, { R: rim * 1.7, kind: GLOW.cracks, T: 60, c: [0.10, 0.42, 1.2], k: 2, grow: 0.6 }); b.glow(G, { R: rim * 0.8, kind: GLOW.coals, T: 50, k: 1.1 }); g.traces.fallen?.(x, y, z, rim * 1.5, false);
    g.camera.add(1); g.slow(0.35, 0.34); g.heat(1); g.trees(G, 130); g.react.puffs(70);
    // It reaches the mage, goes over him, and rolls on.
    const at = Math.max(0.12, (this.d - r * 0.7) / RUN); H.later(at, () => { g.camera.add(1); g.flash(0.2); const [ux, uz] = this.dir; for (let i = 0; i < 46 * few; i++) { const s = r2(9), h = rnd() * 5, w = 22 + rnd() * 18; p.puff(P.powder ?? P.steam, pl.x + ux * 5 - uz * s, pl.y + 0.3 + h, pl.z + uz * 5 + ux * s, -ux * w, 1 + rnd() * 3, -uz * w, 0.45 + rnd() * 0.5, 1, 3.6, { a: 0.5, pull: 0.5 }); } });
    for (const [s, k] of [[0.75, 0.55], [1.15, 0.45], [1.6, 0.35], [2.1, 0.25]]) H.later(s, () => g.camera.add(k));
  }

  // Ice as high as a house breaks out of the ground round the crater and stands there leaning away from it; before the mage it stays low.
  slabs(G, B) {
    const { g, rim } = this, b = g.impacts.b, pl = g.pl, H = g.world.H, a0 = rnd() * TAU, stay = B.end - B.hit + 2.5;
    for (const [n, d0, L0, wait] of [[20, 1.06, 12.5, 0.05], [26, 1.42, 6.5, 0.13], [30, 1.85, 3.4, 0.22]]) for (let i = 0; i < n; i++) {
      const a = a0 + ((i + r2(0.3)) / n) * TAU, d = rim * d0 * (1 + r2(0.08)), x = G[0] + Math.cos(a) * d, z = G[2] + Math.sin(a) * d, m = Math.hypot(x - pl.x, z - pl.z); if (m < 5.5) continue;
      const front = Math.max(0, -(Math.cos(a) * this.dir[0] + Math.sin(a) * this.dir[1])), L = L0 * (0.65 + 0.7 * rnd()) * (1 - 0.62 * smooth(0.55, 0.95, front)), lean = 0.32 + rnd() * 0.42, s = Math.sin(lean), y = heightAt(H, x, z);
      b.crystal([x - Math.cos(a) * s * 2.4, y - 2.4, z - Math.sin(a) * s * 2.4], [Math.cos(a) * s, Math.cos(lean), Math.sin(a) * s], L + 2.4, L * (0.12 + rnd() * 0.07), { grow: 0.16 + rnd() * 0.12, wait: wait + rnd() * 0.06, hold: stay + rnd() * 2, life: stay + 5 + rnd() * 2, light: 1.2, kind: CRYSTAL.ice, v: [Math.cos(a) * 1.5, 1, Math.sin(a) * 1.5] });
    }
  }

  // Low behind him: he, the giant, and over both of them the thing that falls. Changes p and l where they are, gives back how wide the eye is.
  eye(t, p, l, fov, B) {
    if (!this.on) return fov; const { g, f, o } = this, pl = g.pl, H = g.world.H, [ux, uz] = this.dir, s = smooth(B.flat - 0.1, B.fall + 0.25, t), kick = this.hit ? 2.8 * (1 - Math.exp(-4.5 * this.u)) : 0, D = this.back * this.near + kick, S_ = this.side * this.near;
    const x = pl.x - ux * D + uz * S_, z = pl.z - uz * D - ux * S_, y = Math.max(pl.y + 1.05 + kick * 0.45, heightAt(H, x, z) + 0.5); p[0] = lerp(p[0], x, s); p[1] = lerp(p[1], y, s); p[2] = lerp(p[2], z, s);
    let X = f.x, Y = this.y + 6.5, Z = f.z; if (o && !this.hit && o.r > 0.1) { const w = 0.21 * smooth(B.fall - 0.15, B.fall + 0.35, t); X = lerp(X, o.x, w); Y = lerp(Y, o.y, w); Z = lerp(Z, o.z, w); } // it looks up to it and comes down with it
    l[0] = lerp(l[0], X, s); l[1] = lerp(l[1], Y, s); l[2] = lerp(l[2], Z, s); return lerp(fov, 66, s) + (this.hit ? 15 * Math.exp(-5 * this.u) : 0);
  }
}
