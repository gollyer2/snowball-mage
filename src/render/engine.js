// The renderer: which scenes there are, in what order they are drawn, how large, and how good.
import * as THREE from 'three';
import { clamp, damp } from '../core/util.js';
import { U } from './glsl.js';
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
    this.c1.aim(0, 6, 0, sun, U.uShM1.value);
  }

  // Behind the loading page: the driver builds all programs side by side ...
  async prepare() {
    this.size();
    const { r, post } = this, l = [[this.main, post.scene], [this.over, post.scene], [this.soft, post.soft], [this.shadows, this.c0.t]];
    await Promise.all(l.map(([s, t]) => { r.setRenderTarget(t); return r.compileAsync(s, this.cam); }));
    r.setRenderTarget(null);
  }

  // ... and then everything is drawn once, hidden things too, so that nothing stutters when it first shows up.
  warm() {
    const was = [], counts = new Map();
    for (const s of [this.main, this.soft, this.over, this.shadows]) s.traverse((o) => {
      const g = o.geometry;
      was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false;
      if (g?.isInstancedBufferGeometry && !counts.has(g)) { counts.set(g, g.instanceCount); if (!(g.instanceCount > 0)) g.instanceCount = 1; }
    });
    this.frame = 0; this.render(1); this.r.getContext().finish();
    for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; }
    for (const [g, n] of counts) g.instanceCount = n;
  }

  render(softCount) {
    const { r, post, cam } = this;
    this.frame++;
    r.info.reset();
    r.autoClear = true;
    r.setRenderTarget(this.c0.t); r.render(this.shadows, this.c0.cam);
    if (this.frame < 5 || this.frame % 2 === 0) { r.setRenderTarget(this.c1.t); r.render(this.shadows, this.c1.cam); }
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
