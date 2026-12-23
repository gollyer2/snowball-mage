// What magic leaves behind. Every snowball marks the place it hits: a splash pressed into the ground, a
// clump on a wall, a furrow where a big one has rolled; and every kind of magic has a mark of its own.
import { clamp, clamp01, lerp, TAU } from '../core/util.js';
import { C, P, S } from '../render/particles.js';
import { heightAt, LAKE, normalAt, overLake } from '../world/height.js';
import { K } from './spells.js';

const R = Math.random, r2 = (k) => (Math.random() - 0.5) * k, TREE = (s) => s >= 32 && s < 40;

export class Traces {
  constructor(game) { this.g = game; this.p = game.parts; this.s = game.sound; this.snow = game.snow; this.sp = game.splats; this.reset(); }
  reset() { this.flying = []; this.vents = []; this.whirls = []; }

  // Open snow, and not up on a roof or out on the lake.
  open(x, z) { return !(heightAt(this.g.world.H, x, z) < LAKE.level && overLake(x, z)); }
  // Where the ground has thawed, snow lies on top of the grass instead of being pressed into it.
  lawn(x, z) { return this.g.impacts.grass(x, z); }
  lie(x, z, r, d, ice = false, thick = 0.28) { const H = this.g.world.H; this.sp.lay(this.g.clock, [x, heightAt(H, x, z) + 0.012, z], d, r, ice, normalAt(H, x, z, [0, 1, 0]), thick); }
  yaw(d) { return Math.hypot(d[0], d[2]) > 0.05 ? Math.atan2(d[0], d[2]) : R() * TAU; }

  // -------------------------------------------------------------------------------------- small ones

  // One thrown snowball has burst against something.
  small(e) {
    const g = this.g, d = e.d || [0, -1, 0], n = e.n || [0, 1, 0], [x, y, z] = e.p, ice = e.k === K.ice, low = y - heightAt(g.world.H, x, z) < 0.55 + e.r;
    if (e.i >= 0) this.clump(e.i, [x - n[0] * e.r * 0.85, y - n[1] * e.r * 0.85, z - n[2] * e.r * 0.85], n, d, ice ? 0.40 + R() * 0.16 : 0.30 + e.r * 0.75 + R() * 0.13, ice);
    else if (e.on === -2) this.body(e, d);
    if (e.on === 13 && e.i < 0) this.sp.lay(g.clock, [x, LAKE.level + 0.012, z], d, 0.40 + e.r * 0.9, ice);
    else if (low && !(e.i >= 0 && Math.abs(n[1]) < 0.5)) this.splash(x, z, 0.40 + e.r * 1.25, d, ice);
  }

  // On the ground: a hollow with tongues, drawn out along the throw; a star of frost if it was ice.
  splash(x, z, r, d, ice = false) {
    const flat = Math.hypot(d[0], d[2]), long = clamp01(flat / (Math.abs(d[1]) + 0.2) / 4) * r * 0.9, t = this.yaw(d);
    if (!this.open(x, z)) { this.sp.lay(this.g.clock, [x, LAKE.level + 0.01, z], d, r * 0.8, ice); return; }
    if (this.lawn(x, z)) { if (ice) { this.flower(x, z, r * 1.75); this.snow.mark(1, x, z, r * 1.5, 0.6, 0.3); } this.lie(x, z, r * (ice ? 0.7 : 0.95), d, ice); this.snow.cut(5, x, z, r * 0.6, 0.10, 0.06, t, long * 0.5); return; }
    if (ice) { this.flower(x, z, r * 1.75); this.snow.cut(5, x, z, r * 0.62, 0.09, 0.07, t, long * 0.5); return; }
    this.snow.cut(5, x + (d[0] * long) / (flat + 0.1), z + (d[2] * long) / (flat + 0.1), r, 0.115, 0.115, t, long);
  }

  // On a piece of a house, a rock, a cart.
  clump(i, p, n, d, r, ice = false) { const w = this.g.world; if (TREE(w.shape[i])) return; const h = Math.max(w.half[i * 3], w.half[i * 3 + 1], w.half[i * 3 + 2]), s = this.g.sight.skin(i, p, n); r = Math.min(r, s ? s.r * 0.72 + 0.05 : h * 1.7 + 0.14); this.sp.stick(this.g.clock, i, s ? s.p : p, s ? s.n : n, d, r, ice); }

  // On an enemy, where it hisses and melts.
  body(e, d) {
    const g = this.g, [x, y, z] = e.p; let best = 1.5, f = null;
    for (const q of g.foes.by.values()) { const l = Math.hypot(q.x - x, q.y + 0.45 - y, q.z - z); if (l < best) { best = l; f = q; } }
    if (!f) return;
    const c = [f.x, f.y + 0.46, f.z], n = [x - c[0], (y - c[1]) * 0.8, z - c[2]], l = Math.hypot(...n) + 1e-3; n[0] /= l; n[1] /= l; n[2] /= l;
    const node = f.a.bones.get('Body') || f.a.bones.get('Hips') || f.a.root;
    this.melting(node, [c[0] + n[0] * 0.41, c[1] + n[1] * 0.41, c[2] + n[2] * 0.41], n, 0.25 + R() * 0.08, 2.1 + R(), e.k === K.ice, 0.42); void d;
  }
  melting(node, p, n, r, life, ice = false, round = 0) {
    const k = this.sp.cling(this.g.clock, node, p, n, r, life, ice, round), c = this.sp.on.get(k);
    this.vents.push({ t: this.g.clock, T: life + 0.6, c, r, n: 0, w: 0 }); if (this.vents.length > 40) this.vents.shift();
  }

  // On the walking stove: he is far too hot for snow, but he wears it for a while.
  boss(e, part) {
    if (!part || e.area) return; const [node, c, rad] = part, big = clamp(e.r, 0.2, 3), many = big > 0.5 ? 3 + Math.round(big * 4) : 1;
    let n = [e.p[0] - c[0], e.p[1] - c[1], e.p[2] - c[2]]; const l = Math.hypot(...n) + 1e-3; n = n.map((v) => v / l);
    for (let i = 0; i < many; i++) { const m = i ? n.map((v) => v + r2(1.3 * Math.min(1, big / rad + 0.25))) : n.slice(), q = Math.hypot(...m) + 1e-3; m[0] /= q; m[1] /= q; m[2] /= q; this.melting(node, [c[0] + m[0] * rad, c[1] + m[1] * rad, c[2] + m[2] * rad], m, (big > 0.5 ? 0.45 + R() * 0.45 * big : 0.5) , 4 + R() * 3.5, e.k === K.ice, rad); }
  }

  // ---------------------------------------------------------------------------------------- big ones

  // A big one bursts: clumps fly on and stick wherever they land, a moment later the further it was.
  spray(p, r, n, d = null, o = {}) {
    const now = this.g.clock, k = this.p.quality;
    for (let i = 0; i < n * (0.4 + 0.6 * k); i++) {
      const a = R() * TAU, u = R() * 1.5 - 0.62, c = Math.sqrt(Math.max(0, 1 - u * u)), v = [Math.cos(a) * c, u, Math.sin(a) * c];
      if (d) { const f = o.along ?? 0.9; v[0] += d[0] * f; v[1] += d[1] * f * 0.6; v[2] += d[2] * f; }
      const l = Math.hypot(...v) + 1e-3; this.flying.push({ p: [p[0], p[1], p[2]], d: [v[0] / l, v[1] / l, v[2] / l], from: r * 0.4, far: 1.6 + r * 3.2 + R() * r * 2, r: (0.17 + R() * R() * 0.34) * (0.65 + 0.35 * Math.min(r, 2.6)), t: now, k: o.kind || 0, i: -1 });
    }
    if (this.flying.length > 160) this.flying.splice(0, this.flying.length - 160);
  }

  // Where a big one comes down out of the air.
  thump(e) { if (!this.open(e.p[0], e.p[2])) return; const r = e.r, k = clamp01(e.v / 16); this.snow.cut(5, e.p[0], e.p[2], r * 1.45 + 0.35, 0.13, (0.09 + Math.min(r, 3) * 0.075) * (0.5 + 0.5 * k), R() * TAU, 0); if (this.lawn(e.p[0], e.p[2])) this.lie(e.p[0], e.p[2], r * 1.3 + 0.25, null, false, 0.2); this.spray([e.p[0], e.p[1] + 0.5, e.p[2]], r * 0.6, 2 + r * 2 * k); }

  burst(e) {
    const [x, y, z] = e.p, r = e.r, d = e.d, v = clamp01(e.v / 14), g = heightAt(this.g.world.H, x, z);
    this.spray(e.p, r, 7 + r * 9, d && e.v > 3 ? d : null, { kind: e.k });
    if (y - g < r * 1.7 && this.open(x, z)) { this.snow.cut(5, x, z, r * 1.35 + 0.45, 0.13, 0.10 + Math.min(r, 3) * 0.06, d ? this.yaw(d) : R() * TAU, r * 0.5 * v); if (e.k === K.ice) this.flowers(x, z, r * 2.2, 3); if (this.lawn(x, z)) { if (e.k === K.ice) this.snow.mark(1, x, z, r * 2.4, 0.8, 0.35); this.lie(x, z, r * 1.25 + 0.35, d && v > 0.4 ? d : null, e.k === K.ice, 0.24); } }
  }

  plow(e) { this.spray(e.p, e.r * 0.8, 2 + e.r * 1.6, null, {}); }

  // The furrow of a rolling ball, one stroke for every bit of its way. k: what kind of ball.
  furrow(k, x, z, dx, dz, r, step) {
    const t = Math.atan2(dx, dz), w = Math.min(r * 0.66 + 0.08, 2.8), edge = 0.045 + Math.min(r, 3) * 0.115;
    this.snow.cut(9, x, z, w, r < 0.62 ? 0.05 + r * 0.11 : 0.13, edge, t, step * 0.5 + (r < 0.62 ? 0 : w * 0.2));
    if ((k === K.snow || k === K.ice) && R() < 0.5 && this.lawn(x, z)) { const q = r2(w * 1.3); this.lie(x - Math.cos(t) * q, z + Math.sin(t) * q, w * (0.28 + R() * 0.42), [dx, -0.2, dz], false, 0.16); } // it wears off on the grass
    if (k === K.fire) { this.snow.stroke(0, x, z, w * 0.82, 0.95, t, step * 0.7, 0.45); this.snow.stroke(3, x, z, w * 1.25, 0.8, t, step * 0.7, 0.3); if (R() < 0.35) this.snow.mark(2, x + r2(w), z + r2(w), 0.25 + R() * 0.4 * r, 0.6, 0.2); if (R() < 0.25) this.vent(x, z, w * 0.7, 2.2, 5); }
    else if (k === K.ice || k === K.frostfire || k === K.glacier) { this.snow.stroke(1, x, z, w * 1.15, 0.85, t, step * 0.7, 0.35); if (R() < 0.3) { const s = R() < 0.5 ? 1 : -1, q = w * (1.1 + R() * 0.8) * s; this.flowers(x - Math.cos(t) * q, z + Math.sin(t) * q, 0.5 + r * 0.35, 1); } }
  }

  // --------------------------------------------------------------------------------- a mark for each magic

  // One flower in the middle and a wreath of others round it, each with room to spread.
  flowers(x, z, r, n, from = 0) {
    if (r > 5) { // no flower grows wider than this: a large field is sown with many
      const at = [], N = clamp(Math.round((r / 2.5) ** 2 * 0.8), n, 26);
      for (let i = 0, k = 0; i < N && k < 160; k++) { const a = R() * TAU, q = Math.sqrt(R()) * r, s = 1.1 + R() * R() * 1.7, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q; if (at.some((o) => Math.hypot(o[0] - X, o[1] - Z) < (o[2] + s) * 0.62) || !this.open(X, Z)) continue; at.push([X, Z, s]); this.flower(X, Z, s); i++; }
      return;
    }
    const a0 = R() * TAU, m = n - 1;
    for (let i = from; i < n; i++) {
      const a = a0 + ((i + r2(0.5)) / Math.max(m, 1)) * TAU, q = i ? r * (0.74 + R() * 0.26) : 0, s = (i ? Math.min(r * 0.44, (Math.PI * q / m) * 1.05) : r * 0.6) * (0.78 + R() * 0.34), X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q;
      if (this.open(X, Z)) this.flower(X, Z, s);
    }
  }
  flower(x, z, s) { this.snow.cut(7, x, z, s, 0.04, 0.028 + Math.min(s, 3) * 0.012, 0); this.snow.frost(x, z, s, 1); }
  // Steam goes on rising out of a hot place for a while.
  // hot: how many sparks of the colour c still rise from it
  vent(x, z, r, T, n = 9, hot = 0, c = [9, 2.7, 0.5]) { this.whirls.push({ x, z, r, t: this.g.clock, T, n, w: 0, steam: true, hot, e: 0, c }); if (this.whirls.length > 60) this.whirls.shift(); }

  // Fire melts its way down to the wet ground, and the edge freezes again.
  scorch(x, z, r, blue) {
    if (!this.open(x, z)) return;
    if (blue) { this.snow.press(8, x, z, r * 1.25, 0.10, 0.06, R() * TAU); this.flowers(x, z, r * 1.1, 6); this.snow.mark(1, x, z, r * 1.2, 1, 0.5); return; }
    this.snow.mark(0, x, z, r * 0.80, 1, 0.55); this.snow.mark(3, x, z, r * 1.12, 0.95, 0.5); this.snow.press(0, x, z, r * 0.92, 0.12, 0.02, R() * TAU, 0); this.snow.soot(x, z, r * (r > 2.5 ? 2.15 : 1.7), 1, r > 2.5 ? 0.42 : 0.5);
    for (let i = 0; i < 5 + r; i++) { const a = R() * TAU, q = r * (0.75 + R() * 0.55), s = 0.14 + R() * 0.3; this.snow.mark(2, x + Math.cos(a) * q, z + Math.sin(a) * q, s, 0.9, 0.3); if (i % 2) this.snow.mark(0, x + Math.cos(a) * q * 0.95, z + Math.sin(a) * q * 0.95, s * 0.8, 0.9, 0.4); }
    this.vent(x, z, r * 0.7, 5 + Math.min(r, 9) * 0.5, 7 + r * 2.4); if (r > 2.5) this.vent(x, z, r * 0.55, 26, 1.6 + r * 0.25, 2 + r * 0.6);
  }
  // Frost and fire together split the ground.
  split(x, z, r) { if (!this.open(x, z)) return; this.snow.press(8, x, z, r * 1.5, 0.12, 0.14, R() * TAU); this.snow.press(5, x, z, r * 0.75, 0.12, 0.12 + r * 0.015, R() * TAU, 0); this.snow.mark(3, x, z, r * 0.8, 0.8, 0.4); this.snow.mark(0, x, z, r * 0.42, 1, 0.5); this.snow.soot(x, z, r * 0.95, 0.95, 0.42); this.flowers(x, z, r * 1.3, 7, 1); this.vent(x, z, r * 0.6, 3.5, 12); }
  freeze(x, z, r) { this.flowers(x, z, r * 0.95, 3 + Math.round(Math.min(r, 12) * 0.9)); }
  // Gravity winds the snow up into a spiral, deeper and deeper while it pulls.
  whirl(x, z, r, T) { if (this.open(x, z)) this.whirls.push({ x, z, r: r * 0.86, t: this.g.clock, T, n: 6 + Math.round(r * 0.7), step: 0, w: 0 }); }
  burstOut(x, z, r) { if (!this.open(x, z)) return; this.snow.cut(5, x, z, r * 0.34, 0.13, 0.26, R() * TAU, 0); this.spray([x, heightAt(this.g.world.H, x, z) + 1.4, z], 2, 16); }
  // Something has come down from the sky: the ground is broken into slabs for a long way round.
  fallen(x, y, z, r, hot) {
    if (!this.open(x, z)) return; const s = this.snow; s.press(8, x, z, r, 0.13, hot ? 0.24 : 0.34, 0); this.spray([x, y + 2.5, z], 4, hot ? 22 : 40);
    if (!hot) { this.flowers(x, z, r * 0.9, 9); return; }
    s.mark(0, x, z, r * 0.52, 1, 0.55); s.mark(3, x, z, r, 1, 0.4); s.soot(x, z, r * 1.7, 1, 0.36); s.soot(x, z, r * 1.25, 1, 0.42); this.vent(x, z, r * 0.4, 60, 5, 9); for (let i = 0; i < 26; i++) { const a = R() * TAU, q = r * (0.45 + R() * 0.6), k = 0.25 + R() * 0.9; s.mark(i % 2 ? 2 : 0, x + Math.cos(a) * q, z + Math.sin(a) * q, k, 1, 0.3); } this.vent(x, z, r * 0.55, 11, 60);
  }

  // Grey dust of the moon: thick in the crater, and thrown out in rays for a long way over the snow. Pale motes go on rising from it.
  moon(x, z, r) { if (!this.open(x, z)) return; const s = this.snow; s.soot(x, z, r * 3.3, 0.30, 0.30); s.soot(x, z, r * 2.1, 0.42, 0.44); s.soot(x, z, r * 1.2, 0.50, 0.46); this.vent(x, z, r * 0.8, 60, 0, 13, [1.5, 2.2, 4.6]); }

  // ----------------------------------------------------------------------------------------- every frame

  update(dt) {
    const g = this.g, now = g.clock, p = this.p, still = g.stopped || g.reversed, H = g.world.H;
    if (g.reversed) { this.flying.length = this.vents.length = this.whirls.length = 0; }
    // Clumps in the air: the line each one follows is only looked up when it is about to land.
    let casts = 0;
    for (let i = this.flying.length - 1; i >= 0 && !still; i--) {
      const f = this.flying[i];
      if (f.i === -1) {
        if (casts >= 3) continue; casts++;
        const o = [f.p[0] + f.d[0] * f.from, f.p[1] + f.d[1] * f.from, f.p[2] + f.d[2] * f.from], h = g.sight.cast(...o, ...f.d, f.far, 0); f.i = h.t < f.far - 0.02 ? h.i : -9;
        f.at = [o[0] + f.d[0] * h.t, o[1] + f.d[1] * h.t, o[2] + f.d[2] * h.t]; f.when = f.t + (h.t + f.from) / 15;
        if (f.i === -1) f.i = -2; // the ground
        if (f.i === -9 && f.d[1] < 0.35) { const s = f.far * 1.15; f.at = [o[0] + f.d[0] * s, 0, o[2] + f.d[2] * s]; f.i = -2; f.when = f.t + 0.35 + R() * 0.3; } // falls short of a wall
        if (f.i === -9 || h.t < 0.02) { this.flying.splice(i, 1); continue; }
      }
      if (now < f.when) continue; this.flying.splice(i, 1);
      const ice = f.k === K.ice; let q = f.at;
      if (f.i >= 0) { const n = g.sight.side(f.i, q); if (n[0] * f.d[0] + n[1] * f.d[1] + n[2] * f.d[2] > 0.1) continue; this.clump(f.i, q, n, f.d, f.r * 1.25, ice && R() < 0.5); p.burst(q[0], q[1], q[2], f.r * 0.5, { dir: n, n: 3, lumps: 4, glints: 2 }); }
      else { q = [q[0], heightAt(H, q[0], q[2]) + 0.08, q[2]]; if (!this.open(q[0], q[2])) continue; if (this.lawn(q[0], q[2])) this.lie(q[0], q[2], f.r * 1.2, f.d, ice && R() < 0.5); else this.snow.cut(5, q[0], q[2], f.r * 1.15, 0.05 + f.r * 0.12, 0.05 + f.r * 0.14, Math.atan2(f.d[0], f.d[2]), f.r * 0.5); p.burst(q[0], q[1], q[2], f.r * 0.45, { up: 0.8, n: 2, lumps: 4, glints: 1 }); }
      this.s.play('hit_snow', { p: q, v: 0.18 + f.r * 0.35, rate: 1.35 - f.r * 0.4, spread: 0.2, gap: 0.03, ref: 16 });
    }
    // Snow on hot iron.
    for (let i = this.vents.length - 1; i >= 0; i--) {
      const v = this.vents[i]; if (now - v.t > v.T || now < v.t - 1) { this.vents.splice(i, 1); continue; } if (still) continue;
      v.w += dt * 11 * (0.5 + v.r); if (v.w < 1 || !v.c) continue; v.w = 0; const m = v.c.m.elements, q = p.at || (p.at = [0, 0, 0]), e = v.c.node.matrixWorld.elements; for (let k = 0; k < 3; k++) q[k] = e[k] * m[12] + e[4 + k] * m[13] + e[8 + k] * m[14] + e[12 + k];
      p.puff(P.steam, q[0] + r2(v.r), q[1] + r2(v.r * 0.6), q[2] + r2(v.r), r2(0.7), 1.1 + R() * 1.3, r2(0.7), 0.7 + R() * 0.5, 0.08, 0.28 + v.r * 0.5, { a: 0.34, pull: -0.8 }); if (R() < 0.5) p.bit(p.lump, C.snow, q[0], q[1], q[2], r2(1.6), 0.4, r2(1.6), 0.02 + R() * 0.03, 1.2); if (R() < 0.12) this.s.play('steam', { p: q, v: 0.13, rate: 1.4, gap: 0.2 });
    }
    // Hot ground, and spirals that go on winding.
    for (let i = this.whirls.length - 1; i >= 0; i--) {
      const w = this.whirls[i], f = Math.max(0, now - w.t) / w.T; if (f > 1 || now < w.t - 1) { this.whirls.splice(i, 1); continue; } if (still) continue;
      if (w.steam) { w.w += dt * w.n * (1 - f) * p.quality; while (w.w > 1) { w.w--; const a = R() * TAU, q = Math.sqrt(R()) * w.r, X = w.x + Math.cos(a) * q, Z = w.z + Math.sin(a) * q; p.puff(P.steam, X, heightAt(H, X, Z) + 0.06, Z, r2(0.3), 0.7 + R() * 0.9, r2(0.3), 1.2 + R(), 0.10, 0.45 + R() * 0.35, { a: 0.26 * (1 - f * 0.6), pull: -0.5, drag: 0.9, swirl: 1.2 }); }
        if (w.hot) { w.e += dt * w.hot * (1 - f) * p.quality; while (w.e > 1) { w.e--; const a = R() * TAU, q = Math.sqrt(R()) * w.r, X = w.x + Math.cos(a) * q, Z = w.z + Math.sin(a) * q; p.dot(S.glow, X, heightAt(H, X, Z) + 0.08, Z, r2(0.6), 1 + R() * 1.6, r2(0.6), 1.6 + R() * 1.6, 0.035, 0.012, w.c, { pull: -0.7, drag: 0.8, swirl: 3.5 }); } } }
      else { const s = Math.floor(f * 7) + 1; if (s > w.step) { w.step = s; const k = s / 7; this.snow[s === 7 ? 'cut' : 'press'](6, w.x, w.z, w.r * lerp(0.55, 1, k), 0.13 * k, 0.04 + 0.22 * k, 0, w.n); } }
    }
  }
}
