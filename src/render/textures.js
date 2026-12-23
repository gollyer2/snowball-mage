// Flat noise and the painted material tiles.
import * as THREE from 'three';
import { rng } from '../core/util.js';
import { TILES } from './glsl.js';

export function noiseTexture(n = 256) {
  const r = rng(5), d = new Uint8Array(n * n * 4);
  for (let i = 0; i < d.length; i++) d[i] = r() * 256;
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// The painted tiles as two texture arrays. A tile that is missing is replaced by a plain one, so
// the game always starts.
async function readTiles(size, onStep) {
  const n = TILES.length, N = new Uint8Array(size * size * 4 * n), C = new Uint8Array(size * size * 4 * n);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const load = (url) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = url; });
  const imgs = await Promise.all(TILES.flatMap((t) => [load(`tex/${t}_n.jpg`), load(`tex/${t}_c.jpg`)]).map((p) => p.then((v) => { onStep?.(); return v; })));
  for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
    const im = imgs[k * 2 + j], out = j ? C : N, o = k * size * size * 4;
    if (im) {
      g.drawImage(im, 0, 0, size, size);
      out.set(g.getImageData(0, 0, size, size).data, o);
      // Picture rows run down, and so does v; green points up in the picture.
      if (!j) for (let i = 1; i < size * size * 4; i += 4) N[o + i] = 255 - N[o + i];
    } else for (let i = 0; i < size * size; i++) { out[o + i * 4] = 128; out[o + i * 4 + 1] = 128; out[o + i * 4 + 2] = j ? 200 : 255; out[o + i * 4 + 3] = 255; }
  }
  return { N, C, missing: TILES.filter((_, k) => !imgs[k * 2]) };
}

export async function tileArrays(renderer, size, onStep) {
  const d = await readTiles(size, onStep), n = TILES.length;
  const mk = (data) => {
    const t = new THREE.DataArrayTexture(data, size, size, n);
    t.format = THREE.RGBAFormat;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    // Over a hundred megabytes that nobody needs once the card has them.
    t.onUpdate = () => { t.image.data = null; };
    t.needsUpdate = true;
    return t;
  };
  const N = mk(d.N), C = mk(d.C);
  const again = async () => { const e = await readTiles(size); N.image.data = e.N; C.image.data = e.C; N.needsUpdate = C.needsUpdate = true; };
  return { N, C, missing: d.missing, again };
}
