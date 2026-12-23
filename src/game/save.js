// A long winter that can be left and taken up again: what was learned, what is cold, and where every fallen piece of the
// valley lies. It is kept in the browser. A piece takes sixteen bytes: number, place to the centimetre, turn.
const KEY = 'snowball-mage.winter', FORM = 1;

const pack = (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const open = (s, T) => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new T(b.buffer); };

// What has come loose, from the picture's own list of pieces. Whatever sticks to a snowball or is on its way into the
// snow counts as gone.
export function world(g) {
  const { state, dyn, fix } = g.blocks, N = g.world.firstExtra, at = [], gone = [], black = [];
  for (let i = 0; i < N; i++) {
    const s = state[i], o = i * 16;
    if (s !== 4 && fix[o + 10] > 0.5) black.push(i);
    if (s === 0) continue;
    if (s !== 1 && s !== 2) { gone.push(i); continue; }
    at.push(i, ...[8, 9, 10].map((k) => Math.round(dyn[o + k] * 100)), ...[12, 13, 14, 15].map((k) => Math.round(dyn[o + k] * 32767)));
  }
  return { N, at: pack(Uint16Array.from(at)), gone: pack(Uint16Array.from(gone)), black: pack(Uint16Array.from(black)), pits: g.pits };
}

export const text = (s) => JSON.stringify({ form: FORM, ...s });
export function write(t) { try { localStorage.setItem(KEY, t); return true; } catch { return false; /* private window, or full */ } }
export function clear() { try { localStorage.removeItem(KEY); } catch { /* private window */ } }

// N: how many pieces the valley has; a winter from another valley is no use.
export function read(N, t) {
  try {
    const s = JSON.parse(t ?? localStorage.getItem(KEY)); if (!s || s.form !== FORM || s.world.N !== N) return null;
    const w = s.world, ok = (a) => a.every((i) => i < N), at = open(w.at, Uint16Array), gone = open(w.gone, Uint16Array), black = open(w.black, Uint16Array);
    if (at.length % 8 || !ok(gone) || !ok(black)) return null;
    for (let k = 0; k < at.length; k += 8) if (at[k] >= N) return null;
    return { ...s, world: { at, gone, black, pits: w.pits } };
  } catch { return null; }
}
