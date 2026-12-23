// Loads the models. The breakable pieces come out as plain geometries by name.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
export const loadGltf = (url) => new Promise((ok, no) => loader.load(url, ok, undefined, no));

export async function loadGeometries(url) {
  const map = new Map(), g = await loadGltf(url);
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const k = o.geometry;
    if (!isIdentity(o.matrixWorld)) k.applyMatrix4(o.matrixWorld);
    // The loader hands out byte colours; the shaders want them as numbers from 0 to 1.
    map.set(clean(o.name || o.parent.name), k);
  });
  return map;
}

const clean = (s) => s.replace(/\.\d+$/, '');
const I = new THREE.Matrix4();
const isIdentity = (m) => m.elements.every((v, i) => Math.abs(v - I.elements[i]) < 1e-6);
