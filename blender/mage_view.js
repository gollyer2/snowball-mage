// Looks at the mage with the game's own light, shaders and cloth, on a bare field of snow.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Actor } from '/src/render/actor.js';
import { Cloth } from '/src/render/cloth.js';
import { Engine } from '/src/render/engine.js';
import { HEAD, LIGHT, mat, SNOW, U } from '/src/render/glsl.js';
import { bakeClouds, bakeVolume } from '/src/render/far.js';
import { makeSky, setMood } from '/src/render/sky.js';
import { Mage } from '/src/game/mage.js';
import { GRID } from '/src/world/height.js';
const { Cloth: ClothOver } = await import(/* @vite-ignore */ '/blender/mage_cloth.js?v=' + Date.now());    // the server does not watch this folder

const canvas = document.getElementById('c');
const engine = new Engine(canvas, 'high');
try { makeSky(engine.main, await bakeClouds(engine.r, bakeVolume(engine.r), 2048, 512)); } catch (e) { console.warn('no sky', e); }
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 1, 1).rotateX(-Math.PI / 2), mat({
  vs: `${HEAD} varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fs: `${HEAD}${LIGHT}${SNOW} varying vec3 vP; void main(){ vec3 N=normalize(vec3(nz(vP.xz*.35)*.10,1.,nz(vP.zx*.35+9.)*.10)); vec3 V=normalize(uCam-vP); float sh=sunAt(vP,vec3(0.,1.,0.)); gl_FragColor=vec4(fogged(snowLit(vec3(.88,.92,.98),N,V,vP,1.,sh,.5),vP),1.); }`,
  uniforms: {},
}));
ground.frustumCulled = false; engine.main.add(ground);
const load = (u) => new Promise((ok, no) => new GLTFLoader().load(u, ok, undefined, no));
window.view = {
  U, engine, THREE,
  async load(name, o = {}) {
    if (this.a) { this.a.show(false); this.a.dispose(); }
    const g = await load(`${name.includes('/') ? name : '/public/models/' + name}.glb?t=${Date.now()}`), a = new Actor(engine, g, { bump: 1, ...o });
    this.a = a; this.gltf = g; a.root.updateMatrixWorld(true); this.plain = this.sew(a.bones, Cloth); this.over = this.sew(a.bones, ClothOver); this.cloth = this.plain;
    const tr = {}; for (const [n, m] of a.parts) tr[n] = m.geometry.index.count / 3;
    return JSON.stringify(tr) + ' bones ' + a.bones.size + ' cloth sets ' + this.cloth.sets.map((s) => s.name + ':' + s.chains.length + 'x' + s.n).join(' ') + ' | ' + [...a.clips.keys()].map((n) => n + ' ' + a.clips.get(n).duration.toFixed(3)).join(', ');
  },
  // the same sets the game makes
  sew(bones, Kind, change = null) {
    const chain = (n, k) => { const l = []; for (let i = 0; i < k; i++) { const b = bones.get(`${n}_${i}`); if (!b) return null; l.push(b); } return l; };
    const many = (n, m, k) => { const l = []; for (let i = 0; i < m; i++) { const c = chain(n + i, k); if (c) l.push(c); } return l; };
    const S = [], add = (name, chains, o) => { chains = chains.filter(Boolean); if (chains.length) S.push({ name, chains, parent: chains[0][0].parent, ...o }); };
    add('cloak', many('Cloak', 7, 5), { hold: [0.12, 0.004], weight: 1.15, air: 2.2, wide: true, thick: 0.035 });
    add('skirt', many('Skirt', 8, 2), { hold: [0.2, 0.05], weight: 1, air: 1.4, wide: true, ring: true, thick: 0.02 });
    add('scarf', [chain('ScarfA', 8), chain('ScarfB', 8)], { hold: [0.05, 0.0008], weight: 0.7, air: 3.6, thick: 0.05, over: 'cloak', grips: [bones.get('HandL'), bones.get('HandR')] });
    add('hat', [chain('Hat', 4)], { hold: [0.3, 0.08], weight: 0.5, air: 1.2, thick: 0.02 });
    if (change) for (const q of S) Object.assign(q, change[q.name] || {});
    return new Kind(S);
  },
  pose(clip, t) { const a = this.a; a.mixer.stopAllAction(); if (clip) { const c = a.clips.get(clip), x = a.mixer.clipAction(c); x.play(); a.mixer.setTime(Math.min(t % 1000, c.duration - 1e-4)); } },
  // runs the clip and the cloth for a while, moving at speed v; the figure ends at the origin
  live(clip, t1, v, secs, lift, loop) {
    const a = this.a, d = 1 / 60, n = Math.round(secs / d), len = clip ? a.clips.get(clip).duration : 1, w = new THREE.Vector3(1.2, 0, 0.5), P = new THREE.Vector3(), Q = new THREE.Vector3();
    const cap = (n1, n2, r, dy = 0) => { P.setFromMatrixPosition(a.bones.get(n1).matrixWorld); Q.setFromMatrixPosition(a.bones.get(n2).matrixWorld); return [P.x, P.y + dy, P.z, Q.x, Q.y, Q.z, r]; };
    this.cloth.fresh = true;
    const yaw = a.root.rotation.y;
    for (let i = 0; i <= n; i++) {
      const back = (n - i) * d; let t = t1 - back; t = loop ? ((t % len) + len) % len : Math.max(t, 0);
      this.pose(clip, t);
      a.root.position.set(-Math.sin(yaw) * v * back, 0, -Math.cos(yaw) * v * back); a.root.updateMatrixWorld(true);
      const caps = [cap('Hips', 'Chest', 0.27, -0.08), cap('ThighL', 'ShinL', 0.15), cap('ThighR', 'ShinR', 0.15), cap('ShinL', 'FootL', 0.15), cap('ShinR', 'FootR', 0.15)];
      this.cloth.update(d, w, caps, lift ? () => -3 : () => -0.02, lift ? { scarf: 26 } : {}, i * d);
    }
  },
  // The game's own Mage class in a stand-in game: real blending of legs and upper body, real cloth.
  // events: [[second, movement], ...]; at: seconds of the pictures; v: running speed; side: speed sideways.
  async film(o) {
    const { size = [300, 360], eye, look, fov = 40, mood = ['gold', 'gold', 0], v = 0, side = 0, events = [], at = [0], cols = 8, over = false, set = {}, name = 'mage', cloth = null } = o;
    this.a.show(false); this.a.dispose();
    const gl = await load(`${name.includes('/') ? name : '/public/models/' + name}.glb?t=${Date.now()}`), none = () => {};
    const w0 = Math.hypot(v, side), pl = { x: 0, y: 0, z: 0, vx: side, vy: 0, vz: v, ground: true, air: 0, ride: false, glide: false, down: false, ice: false };
    const game = { engine, camera: { yaw: Math.PI, pitch: 0, dist: 6, free: false }, pl, speed: w0, menu: null, cheer: false, stopped: false, paused: false, time: 0, hurtK: 0, fly: false,
      spells: { charge: 0, holding: null, held: 0, release: 0, kind: 0, plainT: -9, casting: null, spell: null, cd: {} }, world: { H: new Float32Array(GRID * GRID) }, snow: { press: none }, parts: { puff: none }, sound: { play: none } };
    const m = new Mage(game, gl); this.a = m.a; this.gltf = gl; this.plain = m.cloth;
    if (over || cloth) { m.a.mixer.update(0); m.root.updateMatrixWorld(true); m.cloth = this.sew(m.a.bones, over ? ClothOver : Cloth, cloth); }
    this.cloth = m.cloth;
    engine.force = size; engine.resized = true; canvas.style.width = size[0] + 'px'; canvas.style.height = size[1] + 'px';
    setMood(...mood); U.uFar.value = 0;
    engine.post.u.uGrade.value.set(U.uMood.value.x, 0, 0, 0);
    const [w, h] = size, sheet = document.createElement('canvas'); sheet.width = w * cols; sheet.height = h * Math.ceil(at.length / cols);
    const g2 = sheet.getContext('2d'), d = 1 / 120, todo = events.map((e) => [...e]), c = engine.cam; let k = 0;
    for (let i = 0; k < at.length && i < 4000; i++) {
      const t = i * d; game.time = t;
      while (todo.length && t >= todo[0][0] - 1e-6) { const e = todo.shift(); if (typeof e[1] === 'string') m.act(e[1], e[2]); else { Object.assign(pl, e[1].pl || {}); Object.assign(game, e[1].game || {}); Object.assign(game.spells, e[1].spells || {}); } }
      pl.x += pl.vx * d; pl.y += pl.vy * d; pl.z += pl.vz * d; game.speed = Math.hypot(pl.vx, pl.vz);
      m.update(d, []);
      if (t < at[k] - 1e-6) continue;
      ground.position.set(pl.x, 0, pl.z); U.uTime.value = 3.3 + t;
      c.fov = fov; c.near = 0.1; c.far = 900; c.position.set(pl.x + eye[0], pl.y + eye[1], pl.z + eye[2]); c.up.set(0, 1, 0); c.lookAt(pl.x + look[0], pl.y + look[1], pl.z + look[2]); c.updateMatrixWorld(true);
      for (let j = 0; j < 2; j++) { engine.aimShadows(pl.x, 0, pl.z); engine.begin(); engine.render(0); }
      g2.drawImage(canvas, 0, 0, canvas.width, canvas.height, (k % cols) * w, Math.floor(k / cols) * h, w, h);
      g2.fillStyle = '#fff'; g2.font = '14px sans-serif'; g2.fillText(at[k].toFixed(2), (k % cols) * w + 6, Math.floor(k / cols) * h + 18);
      k++;
    }
    ground.position.set(0, 0, 0);
    return sheet.toDataURL('image/jpeg', 0.9);
  },
  async shot(o) {
    const { size = [900, 900], eye, look, fov = 40, mood = ['gold', 'gold', 0], yaw = 0, clip = null, t = 0, time = 3.3, hide = [], v = 0, secs = 0, lift = false, loop = true, lift_y = 0, over = false } = o;
    this.cloth = over ? this.over : this.plain;
    engine.force = size; engine.resized = true; canvas.style.width = size[0] + 'px'; canvas.style.height = size[1] + 'px';
    setMood(...mood); U.uFar.value = 0; U.uTime.value = time;
    engine.post.u.uGrade.value.set(U.uMood.value.x, 0, 0, 0);
    this.a.root.rotation.y = yaw; this.a.root.position.set(0, 0, 0);
    if (secs) this.live(clip, t, v, secs, lift, loop); else this.pose(clip, t);
    this.a.root.position.y = lift_y;
    for (const [n, m] of this.a.parts) m.visible = !hide.includes(n);
    this.a.settle();
    const c = engine.cam; c.fov = fov; c.near = 0.1; c.far = 900; c.position.set(...eye); c.up.set(0, 1, 0); c.lookAt(...look); c.updateMatrixWorld(true);
    for (let i = 0; i < 3; i++) { engine.aimShadows(look[0], 0, look[2]); engine.begin(); engine.render(0); }
    return canvas.toDataURL('image/jpeg', 0.92);
  },
};
window.ready = true;
