// A world that can be left and taken up again: what was learned, what is cold, how the fight stands, and where every
// fallen piece of the valley lies. Each way to play keeps its own, in the browser. A piece takes sixteen bytes: number
// (the highest bit says that it was still on its way down), place to the centimetre, turn.
export const KEY = { long: 'snowball-mage.winter', boss: 'snowball-mage.stove', free: 'snowball-mage.free' }; const FORM = 1, FALLS = 0x8000;

const pack = (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const open = (s, T) => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new T(b.buffer); };

// What has come loose, from the picture's own list of pieces. Whatever sticks to a snowball or is on its way into the
// snow counts as gone. It is gathered bit by bit, so that no single picture has to wait for all of it.
export function* world(g) {
  const { state, dyn, fix, pending } = g.blocks, N = g.world.firstExtra, at = [], gone = [], black = [], go = new Set(pending);
  for (let i = 0; i < N; i++) {
    if (i % 600 === 599) yield;
    const s = state[i], o = i * 16;
    if (s !== 4 && fix[o + 10] > 0.5) black.push(i);
    if (s === 0) continue;
    if (s !== 1 && s !== 2) { gone.push(i); continue; }
    at.push(go.has(i) ? i | FALLS : i, ...[8, 9, 10].map((k) => Math.round(dyn[o + k] * 100)), ...[12, 13, 14, 15].map((k) => Math.round(dyn[o + k] * 32767)));
  }
  yield; const a = pack(Uint16Array.from(at)); yield;
  return { N, at: a, gone: pack(Uint16Array.from(gone)), black: pack(Uint16Array.from(black)), pits: g.pits };
}

// What outlives every world: whether one's own shadow has been beaten.
const WON = 'snowball-mage.worldfold';
export const folded = () => { try { return localStorage.getItem(WON) === '1'; } catch { return !!folded.now; } };
export function fold() { folded.now = true; try { localStorage.setItem(WON, '1'); } catch { /* private window */ } }

export const text = (s) => JSON.stringify({ form: FORM, ...s });
export function write(mode, t) { try { localStorage.setItem(KEY[mode], t); return true; } catch { return false; /* private window, or full */ } }
export function clear(mode) { try { localStorage.removeItem(KEY[mode]); } catch { /* private window */ } }

// N: how many pieces the valley has; a world from another valley is no use.
export function read(N, mode, t) {
  try {
    const s = JSON.parse(t ?? localStorage.getItem(KEY[mode])); if (!s || s.form !== FORM || s.world.N !== N) return null;
    const w = s.world, ok = (a) => a.every((i) => i < N), at = open(w.at, Uint16Array), gone = open(w.gone, Uint16Array), black = open(w.black, Uint16Array);
    if (at.length % 8 || !ok(gone) || !ok(black)) return null;
    for (let k = 0; k < at.length; k += 8) if ((at[k] & ~FALLS) >= N) return null;
    return { ...s, world: { at, gone, black, pits: w.pits } };
  } catch { return null; }
}
