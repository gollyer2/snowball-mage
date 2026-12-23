// Everything that hangs and flutters: chains of bones that follow their own weight and the wind, kept
// in the shape they were modelled in, off the body and out of the snow.
import * as THREE from 'three';
import { clamp } from '../core/util.js';

const STEP = 1 / 120;
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const a = V(), b = V(), c = V(), q0 = Q(), q1 = Q(), q2 = Q(), m = new THREE.Matrix4();
const e1 = V(), e2 = V(), nn = V(), rr = V(), mid = V();

export class Cloth {
  // sets: [{ parent, chains: [[bone, bone, ...], ...], hold: [first, last] stiffness, weight, air, ring, wide }]
  // over: name of the set it lies on. follow: share of a turn of the body that the cloth goes along with. felt: fastest
  // air it feels, m/s. grips: a hand for each chain, which holds on to it as long as the set has lift, at joint `at`.
  // brim: a flat round plate [x, y, z, radius, half its height] the cloth goes around, set from outside.
  constructor(sets) {
    this.sets = sets.map((s) => {
      const n = s.chains[0].length, inv = m.copy(s.parent.matrixWorld).invert().clone();
      const chains = s.chains.map((bones) => {
        const pts = [], len = [], dir = [], rest = bones.map((k) => k.quaternion.clone());
        for (let k = 0; k < n; k++) pts.push(a.setFromMatrixPosition(bones[k].matrixWorld).applyMatrix4(inv).clone());
        for (let k = 0; k < n; k++) { const d = k < n - 1 ? bones[k + 1].position.clone() : V().set(0, len[k - 1] || 0.1, 0); len.push(d.length()); dir.push(d.normalize()); }
        // The end of the last bone: straight on.
        pts.push(b.copy(dir[n - 1]).multiplyScalar(len[n - 1]).applyMatrix4(bones[n - 1].matrixWorld).applyMatrix4(inv).clone());
        return { bones, pts, len, dir, rest, p: pts.map(() => V()), o: pts.map(() => V()), t: pts.map(() => V()) };
      });
      const span = [];
      if (s.wide) for (let i = 0; i < chains.length - (s.ring ? 0 : 1); i++) { const j = (i + 1) % chains.length; for (let k = 1; k <= n; k++) span.push([i, j, k, chains[i].pts[k].distanceTo(chains[j].pts[k])]); }
      return { ...s, n, chains, span };
    });
    this.fresh = true; this.left = 0;
  }

  // wind: world velocity of the air; caps: [ax,ay,az, bx,by,bz, radius][]; ground(x,z); lift: extra upward air for a set by name
  update(dt, wind, caps, ground, lift = {}, t = 0) {
    this.left = Math.min(this.left + dt, 0.05);
    const n = Math.floor(this.left / STEP);
    this.left -= n * STEP;
    for (const s of this.sets) {
      const M = s.parent.matrixWorld;
      let far = false;
      for (const ch of s.chains) {
        for (let k = 0; k <= s.n; k++) { ch.t0 = ch.t0 || ch.pts.map(() => V()); ch.t0[k].copy(ch.t[k]); ch.t[k].copy(ch.pts[k]).applyMatrix4(M); }
        if (ch.p[0].distanceToSquared(ch.t[0]) > 4) far = true;
      }
      if (this.fresh || far) for (const ch of s.chains) for (let k = 0; k <= s.n; k++) { ch.p[k].copy(ch.t[k]); ch.o[k].copy(ch.t[k]); ch.t0[k].copy(ch.t[k]); }
      const up = lift[s.name] || 0;
      if (s.grips) s.grip = (s.grip || 0) + ((up ? 1 : 0) - (s.grip || 0)) * (1 - Math.exp(-dt * 11));
      for (let i = 0; i < n; i++) this.step(s, (i + 1) / n, wind, caps, ground, up, t + i * STEP);
      this.pose(s);
    }
    this.fresh = false;
  }

  // A gust that takes hold of everything loose, the ends more than the roots: v in m/s.
  push(x, y, z) { for (const s of this.sets) for (const ch of s.chains) for (let k = 1; k <= s.n; k++) { const f = (STEP * k) / s.n; ch.o[k].x -= x * f; ch.o[k].y -= y * f; ch.o[k].z -= z * f; } }

  step(s, f, wind, caps, ground, up, t) {
    const N = s.n, g = -9.8 * s.weight * STEP * STEP, air = s.air * STEP, free = 1 - (s.grip || 0); // a cloth in the hands is a sail and forgets how it hangs
    if (s.follow || s.felt) this.along(s, f);
    for (let ci = 0; ci < s.chains.length; ci++) {
      const ch = s.chains[ci], { p, o } = ch;
      o[0].copy(p[0]); p[0].lerpVectors(ch.t0[0], ch.t[0], f);
      for (let k = 1; k <= N; k++) {
        const P = p[k], O = o[k], h = free * (s.hold[0] + (s.hold[1] - s.hold[0]) * ((k - 1) / Math.max(1, N - 1)));
        let vx = P.x - O.x, vy = P.y - O.y, vz = P.z - O.z;
        O.copy(P);
        const gust = 1 + 0.55 * Math.sin(t * 2.3 + ci * 0.9 + k * 0.5) + 0.35 * Math.sin(t * 5.9 + ci * 1.7 - k * 0.8);
        vx += (wind.x * gust * STEP - vx) * air; vy += ((wind.y + up) * STEP - vy) * air; vz += (wind.z * gust * STEP - vz) * air;
        const l = Math.hypot(vx, vy, vz), cap = 0.24; if (l > cap) { vx *= cap / l; vy *= cap / l; vz *= cap / l; }
        P.x += vx * 0.995; P.y += vy * 0.995 + g; P.z += vz * 0.995;
        a.lerpVectors(ch.t0[k], ch.t[k], f);
        // Towards the shape it was modelled in, measured from where its own root now is.
        P.x += (a.x - P.x) * h; P.y += (a.y - P.y) * h; P.z += (a.z - P.z) * h;
      }
    }
    for (let it = 0; it < 3; it++) {
      for (const [i, j, k, d] of s.span) {
        const A = s.chains[i].p[k], B = s.chains[j].p[k], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, l = Math.hypot(dx, dy, dz) + 1e-6, w = clamp(l, d * 0.72, d * 1.12);
        if (w === l) continue;
        const e = ((l - w) / l) * 0.5; A.x += dx * e; A.y += dy * e; A.z += dz * e; B.x -= dx * e; B.y -= dy * e; B.z -= dz * e;
      }
      for (const ch of s.chains) {
        const p = ch.p;
        for (let k = 1; k <= N; k++) {
          const P = p[k];
          for (const q of caps) {
            const bx = q[3] - q[0], by = q[4] - q[1], bz = q[5] - q[2], u = clamp(((P.x - q[0]) * bx + (P.y - q[1]) * by + (P.z - q[2]) * bz) / (bx * bx + by * by + bz * bz + 1e-6), 0, 1);
            const dx = P.x - q[0] - bx * u, dy = P.y - q[1] - by * u, dz = P.z - q[2] - bz * u, d2 = dx * dx + dy * dy + dz * dz, r = q[6] + s.thick;
            if (d2 < r * r) { const d = Math.sqrt(d2) + 1e-6, e = (r - d) / d; P.x += dx * e; P.y += dy * e; P.z += dz * e; }
          }
          if (s.brim && Math.abs(P.y - s.brim[1]) < s.brim[4]) { const dx = P.x - s.brim[0], dz = P.z - s.brim[2], d = Math.hypot(dx, dz) + 1e-6; if (d < s.brim[3]) { P.x = s.brim[0] + (dx / d) * s.brim[3]; P.z = s.brim[2] + (dz / d) * s.brim[3]; } }
          const y = ground(P.x, P.z) + s.thick * 0.6; if (P.y < y) { P.y = y; ch.o[k].x += (P.x - ch.o[k].x) * 0.4; ch.o[k].z += (P.z - ch.o[k].z) * 0.4; }
          const A = p[k - 1], dx = P.x - A.x, dy = P.y - A.y, dz = P.z - A.z, l = Math.hypot(dx, dy, dz) + 1e-6, e = ch.len[k - 1] / l;
          P.x = A.x + dx * e; P.y = A.y + dy * e; P.z = A.z + dz * e;
        }
      }
    }
    if (s.over) this.above(s, caps[0]);
    if (s.grip > 0.01) this.held(s);
  }

  // Takes the cloth along with the body: with a share of its turns, so that a quick cast swings the cloak and does
  // not flip it over, and with all of its speed above what the cloth may feel, so that a dash does not fold it up.
  along(s, f) {
    for (const ch of s.chains) {
      let still = !ch.w, k1 = 0;
      ch.w = ch.w || ch.pts.map(() => V()); // where the body was one step before
      for (let k = 0; k <= s.n; k++) {
        a.lerpVectors(ch.t0[k], ch.t[k], f); rr.subVectors(a, ch.w[k]); ch.w[k].copy(a);
        if (!k) {
          mid.copy(rr); const d = mid.length(); if (d > 1) still = true;
          if (!still) ch.v = (ch.v || 0) + (d / STEP - (ch.v || 0)) * 0.3;
          k1 = s.felt && ch.v > s.felt ? 1 - s.felt / ch.v : 0;
        } else if (!still) { rr.sub(mid).multiplyScalar(s.follow || 0).addScaledVector(mid, k1); ch.p[k].add(rr); ch.o[k].add(rr); }
      }
    }
  }

  // Each chain runs from its root to the hand that holds one of its joints, and on from there.
  held(s) {
    const H = s.at || 4, g = s.grip, pull = (A, P, l) => { rr.subVectors(P, A); P.copy(A).addScaledVector(rr, l / (rr.length() + 1e-6)); };
    s.chains.forEach(({ p, o, len }, i) => {
      if (!s.grips[i]) return;
      nn.set(0, 0.07, 0).applyMatrix4(s.grips[i].matrixWorld);
      for (let it = 0; it < 4; it++) {
        p[H].lerp(nn, g);
        for (let k = H - 1; k > 0; k--) { mid.copy(p[k]); pull(p[k + 1], mid, len[k]); p[k].lerp(mid, g); }
        for (let k = 1; k <= H; k++) pull(p[k - 1], p[k], len[k - 1]);
      }
      for (let k = 1; k <= H; k++) o[k].lerp(p[k], g * 0.5);
      for (let k = H + 1; k <= s.n; k++) pull(p[k - 1], p[k], len[k - 1]);
    });
  }

  // Keeps one set on top of another, which has to stand earlier in the list: out of the surface that the
  // chains of that one span. trunk: the capsule that tells inside from outside.
  above(s, trunk) {
    const o = this.sets.find((q) => q.name === s.over);
    if (!o) return;
    const gap = s.gap ?? 0.055;
    for (const ch of s.chains) for (let k = 1; k <= s.n; k++) {
      const P = ch.p[k];
      let best = -1, bx = 0, by = 0, bz = 0;
      for (let i = 0; i < o.chains.length - 1; i++) for (let j = 0; j < o.n; j++) {
        const u0 = o.chains[i].p, u1 = o.chains[i + 1].p;
        for (let h = 0; h < 2; h++) {
          const A = u0[j], B = h ? u1[j + 1] : u1[j], C = h ? u0[j + 1] : u1[j + 1];
          e1.subVectors(B, A); e2.subVectors(C, A); nn.crossVectors(e1, e2); const l = nn.length(); if (l < 1e-8) continue; nn.multiplyScalar(1 / l);
          mid.copy(A).add(B).add(C).multiplyScalar(1 / 3);
          if (nn.x * (mid.x - trunk[0]) + nn.z * (mid.z - trunk[2]) < 0) nn.negate();
          rr.subVectors(P, A); const d = rr.dot(nn); if (d > gap || d < -0.3) continue;
          rr.addScaledVector(nn, -d); // inside the triangle?
          const a11 = e1.dot(e1), a12 = e1.dot(e2), a22 = e2.dot(e2), b1 = rr.dot(e1), b2 = rr.dot(e2), D = a11 * a22 - a12 * a12, u = (a22 * b1 - a12 * b2) / D, v = (a11 * b2 - a12 * b1) / D;
          if (!(u >= -0.04 && v >= -0.04 && u + v <= 1.04)) continue;
          const w = gap - d; if (w > best) { best = w; bx = nn.x; by = nn.y; bz = nn.z; }
        }
      }
      if (best > 0) { // out of the cloak without a kick, and the wool sticks to it a little
        const O = ch.o[k], w = Math.min(best, 0.05), e = 0.12;
        P.x += bx * w; P.y += by * w; P.z += bz * w; O.x += bx * w; O.y += by * w; O.z += bz * w;
        O.x += (P.x - O.x) * e; O.y += (P.y - O.y) * e; O.z += (P.z - O.z) * e;
      }
      const A = ch.p[k - 1], dx = P.x - A.x, dy = P.y - A.y, dz = P.z - A.z, e = ch.len[k - 1] / (Math.hypot(dx, dy, dz) + 1e-6);
      P.set(A.x + dx * e, A.y + dy * e, A.z + dz * e);
    }
  }

  // Turns the bones so that each points at the next particle.
  pose(s) {
    s.parent.matrixWorld.decompose(a, q0, b);
    for (const ch of s.chains) {
      q1.copy(q0);
      for (let k = 0; k < s.n; k++) {
        q2.copy(q1).multiply(ch.rest[k]);
        a.copy(ch.dir[k]).applyQuaternion(q2); b.copy(ch.p[k + 1]).sub(ch.p[k]).normalize();
        ARC.setFromUnitVectors(a, b);
        q2.premultiply(ARC);
        ch.bones[k].quaternion.copy(q1.invert().multiply(q2));
        q1.copy(q2);
      }
    }
  }
}
const ARC = Q(); void c;
