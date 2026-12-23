// Looks at the creatures with the game's own light and shaders, on a bare field of snow.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Actor } from '/src/render/actor.js';
import { Engine } from '/src/render/engine.js';
import { HEAD, LIGHT, mat, SNOW, U } from '/src/render/glsl.js';
import { bakeClouds, bakeVolume } from '/src/render/far.js';
import { makeSky, setMood } from '/src/render/sky.js';

const canvas = document.getElementById('c');
const engine = new Engine(canvas, 'high');
let sky = null;
try { sky = makeSky(engine.main, await bakeClouds(engine.r, bakeVolume(engine.r), 2048, 512)); } catch (e) { console.warn('no sky', e); }
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 1, 1).rotateX(-Math.PI / 2), mat({
  vs: `${HEAD} varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fs: `${HEAD}${LIGHT}${SNOW} varying vec3 vP; void main(){ vec3 N=normalize(vec3(nz(vP.xz*.35)*.10,1.,nz(vP.zx*.35+9.)*.10)); vec3 V=normalize(uCam-vP); float sh=sunAt(vP,vec3(0.,1.,0.)); gl_FragColor=vec4(fogged(snowLit(vec3(.88,.92,.98),N,V,vP,1.,sh,.5),vP),1.); }`,
  uniforms: {},
}));
ground.frustumCulled = false; engine.main.add(ground);
const load = (u) => new Promise((ok, no) => new GLTFLoader().load(u, ok, undefined, no));
const acts = {};
const OPT = { boss: { fire: 1.15, emit: 1, snow: 0.5 }, cinderling: { fire: 1.1, emit: 1, snow: 0.55 } };
window.view = {
  U, engine, THREE, acts,
  async load(name, o = {}) {
    for (const k in acts) acts[k].show(false);
    const g = await load(`/public/models/${name}.glb?t=${Date.now()}`), a = new Actor(engine, g, { ...OPT[name], ...o });
    acts[name] = a; this.a = a; this.gltf = g; return [...a.clips.keys()].map((n) => n + ' ' + a.clips.get(n).duration.toFixed(3)).join(', ');
  },
  // the same shader with the green of the normal map turned round, to compare
  flip(on) { for (const m of this.a.meshes) { const f = m.material.fragmentShader, a = 'n.xy*=uKind.x;', b = 'n.xy*=uKind.x; n.y=-n.y;'; m.material.fragmentShader = on ? f.replace(b, a).replace(a, b) : f.replace(b, a); m.material.needsUpdate = true; } return on; },
  pose(clip, t) { const a = this.a; a.mixer.stopAllAction(); if (clip) { const x = a.mixer.clipAction(a.clips.get(clip)); x.play(); x.setLoop(THREE.LoopOnce, 1); x.clampWhenFinished = true; a.mixer.setTime(t); } a.settle(); },
  async shot(o) {
    const { size = [900, 900], eye, look, fov = 40, mood = ['gold', 'gold', 0], yaw = 0, clip, t = 0, time = 3.3, hide = [], still = false } = o;
    engine.force = size; engine.resized = true; canvas.style.width = size[0] + 'px'; canvas.style.height = size[1] + 'px';
    setMood(...mood); U.uFar.value = 0; U.uTime.value = time;
    engine.post.u.uGrade.value.set(U.uMood.value.x, 0, 0, 0);
    this.a.root.rotation.y = yaw; if (clip !== undefined || !still) this.pose(clip, t);
    for (const [n, m] of this.a.parts) m.visible = !hide.includes(n);
    this.a.settle();
    const c = engine.cam; c.fov = fov; c.near = 0.1; c.far = 900; c.position.set(...eye); c.up.set(0, 1, 0); c.lookAt(...look); c.updateMatrixWorld(true);
    for (let i = 0; i < 3; i++) { engine.aimShadows(look[0] - 0, 0, look[2] - 0); engine.begin(); engine.render(0); }
    return canvas.toDataURL('image/jpeg', 0.92);
  },
};
window.ready = true;
