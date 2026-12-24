// The renderer: which scenes there are, in what order they are drawn, how large, and how good.
import * as THREE from 'three';
import { clamp, damp } from '../core/util.js';
import { MATS, U } from './glsl.js';
import { Post } from './post.js';
import { noiseTexture } from './textures.js';

export const QUALITY = {
  low: { scale: 0.62, samples: 2, shadow: [1024, 1536], ao: false, shafts: false, snow: 2048, lod: 0.6, soft: 0.45, loose: 380, tile: 512 },
  medium: { scale: 0.8, samples: 2, shadow: [1536, 2048], ao: true, shafts: true, snow: 3072, lod: 0.85, soft: 0.7, loose: 620, tile: 512 },
  high: { scale: 1, samples: 4, shadow: [2048, 4096], ao: true, shafts: true, snow: 4096, lod: 1.15, soft: 1, loose: 900, tile: 1024 },
};

class Cascade {
  constructor(size, span, layer) {
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.t = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.size = size; this.span = span;
    this.cam = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 640);
    this.cam.layers.enable(layer);
    this.box = { e: new Float32Array(16), k: 1 / span };
  }

  zoom(span) { const c = this.cam; this.span = span; c.left = c.bottom = -span / 2; c.right = c.top = span / 2; this.box.k = 1 / span; }

  // Looks along the sun at a point, moved in whole texels so that edges stay still.
  aim(x, y, z, sun, out) {
    const c = this.cam, up = Math.abs(sun.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    c.position.set(0, 0, 0); c.up.copy(up); c.lookAt(-sun.x, -sun.y, -sun.z); c.updateMatrixWorld();
    const p = new THREE.Vector3(x, y, z).applyMatrix4(c.matrixWorldInverse.copy(c.matrixWorld).invert()), t = this.span / this.size;
    p.x = Math.round(p.x / t) * t; p.y = Math.round(p.y / t) * t;
    p.applyMatrix4(c.matrixWorld);
    c.position.set(p.x + sun.x * 320, p.y + sun.y * 320, p.z + sun.z * 320);
    c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.updateProjectionMatrix();
    out.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.box.e.set(out.elements);
  }
}
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Engine {
  constructor(canvas, level = 'high') {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.autoClear = true;
    this.r.info.autoReset = false;
    this.r.setPixelRatio(1);
    this.r.sortObjects = true;
    this.asks = this.r.extensions.has('KHR_parallel_shader_compile'); // whether the browser says when a program is ready, and builds it beside the picture
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.12, 2600);
    this.main = new THREE.Scene(); this.soft = new THREE.Scene(); this.over = new THREE.Scene(); this.shadows = new THREE.Scene();
    for (const s of [this.main, this.soft, this.over, this.shadows]) s.matrixWorldAutoUpdate = true;
    this.post = new Post(this.r);
    U.uNoise.value = noiseTexture();
    this.planes = new Float32Array(20);
    this.m = new THREE.Matrix4();
    this.auto = 1; this.slow = 0; this.fast = 0;
    this.frame = 0;
    this.setQuality(level);
    // Laid over the solid scene before the see-through things.
    const lay = (m, o) => { const q = new THREE.Mesh(this.post.quad.geo, m); q.frustumCulled = false; q.renderOrder = o; this.over.add(q); return q; };
    this.shade = lay(this.post.mShade, -100); this.lay = lay(this.post.mLay, -90);
  }

  setQuality(level) {
    this.level = level;
    const q = (this.q = QUALITY[level]);
    this.c0?.t.dispose(); this.c1?.t.dispose();
    this.c0 = new Cascade(q.shadow[0], 52, 1); this.c1 = new Cascade(q.shadow[1], 330, 2);
    U.uShT0.value = this.c0.t.depthTexture; U.uShT1.value = this.c1.t.depthTexture;
    U.uShTx.value.set(1 / q.shadow[0], 1 / q.shadow[1], 52 / q.shadow[0], 330 / q.shadow[1]);
    this.resized = true;
  }

  size() {
    const w = Math.max(320, this.canvas.clientWidth || innerWidth), h = Math.max(200, this.canvas.clientHeight || innerHeight), d = Math.min(devicePixelRatio || 1, 2);
    // Never more pixels than 1440p asks for.
    const W = this.force ? this.force[0] : Math.round(w * d), H = this.force ? this.force[1] : Math.round(h * d), cap = Math.min(1, Math.sqrt((2560 * 1440) / (W * H)));
    const s = this.force ? 1 : this.q.scale * this.auto * cap, iw = Math.round((W * s) / 4) * 4, ih = Math.round((H * s) / 4) * 4;
    if (this.resized || W !== this.W || H !== this.H || iw !== this.iw || ih !== this.ih) {
      this.W = W; this.H = H; this.iw = iw; this.ih = ih; this.resized = false;
      this.r.setSize(W, H, false);
      this.post.resize(iw, ih, this.q.samples);
      U.uRes.value.set(iw, ih);
    }
    this.cam.aspect = W / H;
  }

  // Drops the inner resolution when the graphics card needs too long. ms: how long the last picture stood, work: how much
  // of that the page itself was busy, for then a smaller picture is no help. beat: how often the screen asks for one.
  // Making the picture's buffers anew costs a hitch: they grow again while a page is open, otherwise only after a long
  // quiet stretch. When even the smallest is too slow, it asks for the next simpler picture.
  pace(ms, work, beat, calm, hidden) {
    if (hidden || ms > 200) return null;
    this.avg = damp(this.avg || ms, ms, 2, ms / 1000); this.work = damp(this.work ?? work, work, 2, ms / 1000);
    const slow = beat > 12 ? beat * 1.12 : 15.5, card = this.work < this.avg * 0.6;
    if (this.avg > slow && card) { this.slow += ms; this.fast = 0; } else if (this.avg < slow * 0.75 || (beat > 12 && this.avg < beat * 1.04)) { this.fast += ms; this.slow = 0; } else this.slow = this.fast = 0;
    if (this.slow > 1500 && this.auto > 0.56) { this.auto = clamp(this.auto - 0.15, 0.55, 1); this.slow = 0; this.held = Math.min(8, (this.held || 0.5) * 2); }
    if (this.auto < 1 && this.fast > (calm ? 1500 : 25000 * this.held)) { this.auto = clamp(this.auto + 0.15, 0.55, 1); this.fast = 0; }
    if (this.slow > 3500 && this.level !== 'low') { this.slow = 0; return this.level === 'high' ? 'medium' : 'low'; }
    return null;
  }

  begin() {
    this.size();
    const c = this.cam;
    c.updateProjectionMatrix(); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
    this.post.camera(c);
    U.uCam.value.setFromMatrixPosition(c.matrixWorld);
    const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements, P = this.planes;
    const put = (k, a, b, d, f) => { const l = Math.hypot(a, b, d); P[k] = a / l; P[k + 1] = b / l; P[k + 2] = d / l; P[k + 3] = f / l; };
    put(0, e[3] + e[0], e[7] + e[4], e[11] + e[8], e[15] + e[12]); put(4, e[3] - e[0], e[7] - e[4], e[11] - e[8], e[15] - e[12]);
    put(8, e[3] + e[1], e[7] + e[5], e[11] + e[9], e[15] + e[13]); put(12, e[3] - e[1], e[7] - e[5], e[11] - e[9], e[15] - e[13]);
    put(16, e[3] + e[2], e[7] + e[6], e[11] + e[10], e[15] + e[14]);
  }

  // The near shadow map sits in front of the camera, the far one covers the valley.
  aimShadows(fx, fy, fz, span = 52) {
    const sun = U.uSun.value, d = new THREE.Vector3(0, 0, -1).transformDirection(this.cam.matrixWorld);
    if (span !== this.c0.span) { this.c0.zoom(span); U.uShTx.value.z = span / this.c0.size; }
    this.c0.aim(fx + d.x * span * 0.25, fy, fz + d.z * span * 0.25, sun, U.uShM0.value);
    if (this.frame < 5 || this.frame % 2) this.c1.aim(0, 6, 0, sun, U.uShM1.value); // only when it is about to be drawn: the sun may be on its way
  }

  // Behind the loading page: the driver builds all programs side by side ...
  async prepare() {
    this.size(); this.pot = null; this.ripe = this.dark = false;
    const { r, post } = this, l = [[this.main, post.scene], [this.over, post.scene], [this.soft, post.soft], [this.shadows, this.c0.t]], held = [], t0 = performance.now();
    this.shadows.traverse((o) => { if (o.material?.userData.two) o.material.userData.flat = true; }); // shadows are cast in the flat valley, always
    for (const [s] of l) s.traverse((o) => { if (o.material?.userData?.late) { held.push([o, o.material]); o.material = null; } });
    const all = l.map(([s, t]) => { r.setRenderTarget(t); return r.compileAsync(s, this.cam); });
    r.setRenderTarget(null); for (const [o, m] of held) o.material = m;
    await Promise.all(all); this.took = performance.now() - t0;
  }

  // The LIVE versions (glsl.js) and whatever else only the great fold and the trial need, while the title is up or somebody plays:
  // first all of it is handed to the driver, a little in every picture; then it is left alone, for asking before it is done would
  // hold everything up; then each is drawn once, as small as a point, folded and in the middle of the years, so that nothing is
  // left to be done in the great moment. ripe: the spell is ready. dark: the trial too, which comes after it (all: that one as well).
  // Where the picture stands still for every program that is built (Firefox), none of that happens while somebody looks: hurry
  // does all of it at once behind the loading page, the first time somebody reaches for the spell or for the trial (ui.fold, ui.open).
  async hurry(all, tell = () => {}) {
    const t0 = performance.now(), done = () => this.ripe && (this.dark || !all), whole = this.took * (all && !this.ripe ? 2.3 : 1.9) + 500; this.rush = true;
    while (!done() && performance.now() - t0 < 90000) { this.brew(all); const k = (performance.now() - t0) / whole; tell(k < 0.8 ? k : 1 - 0.2 * Math.exp((0.8 - k) * 5)); await new Promise((ok) => setTimeout(ok, 15)); }
    if (!done()) { this.ripe = this.dark = true; this.pot = null; } this.rush = false; this.hurried = performance.now() - t0;
  }
  brew(all) {
    if (this.ripe && (this.dark || !all)) return;
    try { this.boil(); } catch (e) { console.error(e); if (this.ripe) this.dark = true; this.ripe = true; this.pot = null; this.r.setRenderTarget(null); } // rather one hitch later than no game at all
  }
  boil() {
    const { r, post, asks, rush } = this, gl = r.getContext(), t0 = performance.now();
    if (!this.pot) {
      const list = [], seen = new Map(), at = [[this.main, () => post.scene], [this.over, () => post.scene], [this.soft, () => post.soft], [this.shadows, () => this.c0.t, () => this.c0.cam]]; // asked for anew each time: another size or quality makes new ones
      for (const [s, t, c = () => this.cam] of at) s.traverse((o) => {
        const m = o.material, u = m?.userData; if (!u || !(u.late || (u.two && !u.flat)) || !!u.trial !== this.ripe) return;
        const l = seen.get(m) || seen.set(m, new Set()).get(m), k = `${!!o.isSkinnedMesh}${!!o.isInstancedMesh}`; if (!l.has(k)) { l.add(k); list.push({ o, m, s, t, c }); } // one material on two kinds of things is two programs
      });
      this.pot = { list, i: 0, step: 0, t: t0, t0 };
    }
    const b = this.pot, { list } = b, set = (m, on) => { if (m.userData.late) return; if (on) m.defines.LIVE = 1; else delete m.defines.LIVE; m.needsUpdate = true; };
    if (b.step === 0) { const n = r.info.programs.length; // without that sign only one in every picture: the picture waits for each of them
      while (b.i < list.length && performance.now() - t0 < (rush ? 25 : 2.5) && (asks || rush || r.info.programs.length === n)) { const q = list[b.i++], { o, m, s } = q, on = !!m.defines.LIVE; if (!on) set(m, true); r.setRenderTarget(q.t()); r.compile(o, q.c(), s); q.p = r.properties.get(m).currentProgram; if (!on) set(m, false); }
      r.setRenderTarget(null); if (b.i >= list.length) { b.step = 1; b.t = t0; b.i = 0; if (!asks) { b.mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); } }
    } else if (b.step === 1) {
      // Firefox does not tell when they are done. A mark behind the last of them says that all have been read; what is still being
      // built then, side by side, takes about a third of the time that all of them took behind the loading page.
      if (b.mark && (gl.getSyncParameter(b.mark, gl.SYNC_STATUS) === gl.SIGNALED || t0 - b.t > 15000)) { gl.deleteSync(b.mark); b.mark = null; b.t = t0; }
      if (asks ? list.every((q) => q.p?.isReady() ?? true) || t0 - b.t > 40000 : !b.mark && (rush || t0 - b.t > clamp(this.took * 0.35, 1500, 6000))) b.step = 2;
    } else {
      const F = U.uFold.value, A = U.uFoldA.value, C = U.uFoldC.value, Y = U.uYear.value, N = U.uNight.value, was = [F, A, C, Y, N].map((v) => v.clone()), star = U.uStar.value.w, clear = r.autoClear;
      try {
        r.autoClear = false; A.w = 0.7; C.x = 90; C.y = 1; Y.x = 1; Y.y = 2.4; N.x = 0.5; if (!star) U.uStar.value.w = 80;
        const seen = (b.seen ||= new Set()), k = seen.size;
        while (b.i < list.length && performance.now() - t0 < (rush ? 25 : 3) && (asks || rush || seen.size === k)) {
          const { o, m, s, t: to, c, p } = list[b.i++]; seen.add(p); const t = to(), on = !!m.defines.LIVE, g = o.geometry, n = g.instanceCount, v = o.visible, f = o.frustumCulled, V = t.viewport.clone(); if (!o.parent) continue;
          if (!on) set(m, true); o.visible = true; o.frustumCulled = false; if (g.isInstancedBufferGeometry && !(n > 0)) g.instanceCount = 1; t.viewport.set(0, 0, 1, 1); F.w = s === this.shadows ? 0 : 1;
          r.setRenderTarget(t); r.render(o, c());
          t.viewport.copy(V); g.isInstancedBufferGeometry && (g.instanceCount = n); o.visible = v; o.frustumCulled = f; if (!on) set(m, false);
        }
      } finally { [F, A, C, Y, N].forEach((v, i) => v.copy(was[i])); U.uStar.value.w = star; r.autoClear = clear; r.setRenderTarget(null); }
      if (b.i >= list.length) { if (this.ripe) this.dark = true; this.ripe = true; this.pot = null; }
    }
  }
  // About how many seconds that will still take.
  get left() { if (this.ripe) return 0; const b = this.pot; return !b ? 10 : b.step === 0 ? (b.i > 5 ? clamp(((performance.now() - b.t0) / 1000 / b.i) * (b.list.length - b.i) + 1, 1, 15) : 10) : b.step === 1 ? clamp(this.took * 0.00035, 2, 6) : 1; }

  // Which version is drawn. All of them while the valley is folded or the years run; what shows the old boss as long as he is old,
  // and the ground as long as the great snowflake lies in it.
  live() {
    const n = U.uNight.value, on = U.uFold.value.w > 0 || U.uYear.value.x > 0 || Math.max(n.x, n.y, n.z, n.w) > 0, age = U.uAge.value > 0, star = U.uStar.value.w > 0, now = on * 4 + age * 2 + star * 1;
    if (now === this.was) return; this.was = now;
    for (const m of MATS) { const u = m.userData; if (!u.two || u.late || u.flat) continue; const w = on || (age && u.age) || (star && u.star); if (w === !!m.defines.LIVE) continue; if (w) m.defines.LIVE = 1; else delete m.defines.LIVE; m.needsUpdate = true; }
  }

  // ... and then everything is drawn once, hidden things too, so that nothing stutters when it first shows up.
  warm() {
    const was = [], counts = new Map();
    for (const s of [this.main, this.soft, this.over, this.shadows]) s.traverse((o) => {
      const g = o.geometry; if (o.material?.userData?.late) { was.push([o, o.visible, o.frustumCulled]); o.visible = false; return; }
      was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false;
      if (g?.isInstancedBufferGeometry && !counts.has(g)) { counts.set(g, g.instanceCount); if (!(g.instanceCount > 0)) g.instanceCount = 1; }
    });
    this.frame = 0; this.render(1); this.r.getContext().finish();
    for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; }
    for (const [g, n] of counts) g.instanceCount = n;
  }

  render(softCount) {
    const { r, post, cam } = this;
    this.frame++; this.live();
    r.info.reset();
    r.autoClear = true;
    // Shadows are cast in the flat valley, folded or not: every sheet keeps its own.
    const folded = U.uFold.value.w; U.uFold.value.w = 0;
    r.setRenderTarget(this.c0.t); r.render(this.shadows, this.c0.cam);
    if (this.frame < 5 || this.frame % 2 === 0) { r.setRenderTarget(this.c1.t); r.render(this.shadows, this.c1.cam); }
    U.uFold.value.w = folded;
    r.setRenderTarget(post.scene); r.render(this.main, cam);
    post.between(this.q);
    // powder and fire at half size, on nothing
    r.setRenderTarget(post.soft); r.setClearColor(0, 0); r.clear(true, false, false);
    r.autoClear = false;
    if (softCount) r.render(this.soft, cam);
    this.shade.visible = this.q.ao;
    post.u.uVolK.value = this.q.shafts ? 1 : 0;
    r.setRenderTarget(post.scene); r.render(this.over, cam);
    r.autoClear = true;
    post.finish(null);
  }
}
