// How far, how high, how long: the way of a thrown snowball. The throw itself, the line that shows it and the check of
// the simulation all ask here, so what is shown is what happens.
export const G = 13;        // how fast big snowballs fall
export const DRAG = 0.03;   // what the air takes, as in the simulation
export const STEP = 1 / 240; // the simulation falls first and moves afterwards: half a (quarter) step of extra fall
// What each turn of the wheel is worth: metres on level ground, and the speed that takes.
export const REACH = [20, 40, 65, 95, 130];
export const SPEED = [15.7, 23.1, 30.1, 36.8, 43.5];
// The black hole hardly falls, and it is quicker: it goes where it is pointed, and opens after so many seconds at the latest.
export const HOLE = 5, HOVER = 2.4;
// The folded world is slow and calm, and it flies almost straight, however far back it was drawn: six seconds at most.
export const FOLD = 12, DRIFT = 6, AIRY = 0.9;
export const lastsAt = (g) => (g === AIRY ? DRIFT : g < 5 ? HOVER : 9);
export const fallOf = (kind) => (kind === HOLE ? 1.5 : kind === FOLD ? AIRY : G), fastOf = (kind, n) => (kind === FOLD ? 23 + n : SPEED[n - 1] * (kind === HOLE ? 1.4 : 1));
export const speedOf = (k) => { const x = Math.max(0, Math.min(4, k - 1)), i = Math.min(3, Math.floor(x)); return SPEED[i] + (SPEED[i + 1] - SPEED[i]) * (x - i); };

// Where it is after t seconds. v: the speed it leaves with.
export function at(p, v, t, out = [0, 0, 0], g = G) {
  const k = DRAG * t, a = t * (1 - k / 2 + (k * k) / 6 - (k * k * k) / 24), b = t * t * (0.5 - k / 6 + (k * k) / 24 - (k * k * k) / 120);
  out[0] = p[0] + v[0] * a; out[1] = p[1] + (v[1] - g * STEP * 0.5) * a - g * b; out[2] = p[2] + v[2] * a;
  return out;
}
export const fallAt = (vy, t, g = G) => { const k = DRAG * t; return vy * (1 - k + (k * k) / 2) - g * t * (1 - k / 2 + (k * k) / 6); };

// The speed, as a vector, that takes it from a to b; when b is out of reach (or in the sky), as far as this strength goes that way.
// loft: how steep it leaves then. up: how far the eye looks above level, to throw over things.
const FAR = 0.62;
export function aim(a, b, speed, up = 0, sky = false, g = G) {
  const dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz) + 1e-4, X = dx / d, Z = dz / d, v2 = speed * speed, top = Math.min(1.25, FAR + Math.max(0, up) * 0.8);
  let t = top, hit = false;
  if ((!sky || g < 5) && d < 400) {
    // The low way there. The air takes a little: look where it comes out, and correct.
    let y = b[1] - a[1], D = d;
    for (let i = 0; i < 4; i++) {
      const q = v2 * v2 - g * (g * D * D + 2 * y * v2);
      if (q < 0) { hit = false; break; }
      t = Math.atan2(v2 - Math.sqrt(q), g * D); hit = true;
      // time to get there, and how far below it is by then
      const c = Math.cos(t) * speed; let T = d / c; for (let j = 0; j < 3; j++) { const k = DRAG * T; T = d / (c * (1 - k / 2 + (k * k) / 6)); }
      const e = at([0, 0, 0], [c, Math.sin(t) * speed, 0], T, undefined, g)[1] - (b[1] - a[1]);
      if (Math.abs(e) < 0.02) break; y -= e;
    }
    if (!hit || t > top) { t = top; hit = false; }
  }
  const c = Math.cos(t) * speed;
  return { v: [X * c, Math.sin(t) * speed, Z * c], angle: t, hit };
}
