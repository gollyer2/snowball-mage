// Snow that sticks. A snowball that bursts on a wall leaves a clump there: a lumpy heap with arms and
// thrown-out crumbs, fixed to that one stone, so it stays on it wherever the stone goes. The same clumps
// cling to iron and coal, where they melt. Ice leaves a star of crystals instead.
import * as THREE from 'three';
import { quatRot, rng, TAU } from '../core/util.js';
import { FETCH } from './blocks.js';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';

const MOST = 360, SIDE = 160, GRID = 14, FORMS = 7, ONE = 16, NEVER = 1e9;

// The shapes, as heights: 0-1 burst flat, 2-3 on a steep wall (heavier below), 4 a long streak, 5-6 stars of ice.
function forms() {
  const out = new Uint8Array(SIDE * SIDE * FORMS);
  for (let f = 0; f < FORMS; f++) {
    const R = rng(f * 97 + 41), blobs = [], ice = f > 4, sag = f === 2 || f === 3, long = f === 4;
    if (!ice) {
      const arms = 10 + Math.floor(R() * 5);
      for (let k = 0; k < arms; k++) {
        const a = ((k + R() * 0.8) / arms) * TAU, down = -Math.sin(a); let L = 0.5 + 0.42 * R(); if (sag) L *= 0.8 + 0.3 * down; if (long) L = 0.4 + 0.5 * Math.max(0, Math.sin(a)) + 0.1 * R();
        const bend = (R() - 0.5) * 0.5, w = 0.10 + 0.075 * R();
        for (let j = 0; j < 7; j++) { const t = j / 6, r = 0.24 + (L - 0.24) * t, b = a + bend * t; blobs.push([Math.cos(b) * r, Math.sin(b) * r, w * (1 - 0.62 * t) * (j === 6 ? 1.45 : 1) * (0.85 + 0.3 * R()), 0.62 - 0.40 * t]); }
      }
      for (let k = 0; k < 26; k++) { const a = R() * TAU, r = 0.55 + 0.4 * Math.sqrt(R()), s = 0.016 + 0.045 * R() * R() + 0.01; let y = Math.sin(a) * r; if (long) y = Math.abs(y); blobs.push([Math.cos(a) * r * 0.97, y * 0.97, s, 0.12 + s * 5]); }
      blobs.push([0, sag ? -0.07 : 0, 0.36, 0.86]);
      for (let k = 0; k < 9; k++) { const a = R() * TAU, r = 0.08 + 0.2 * R(); blobs.push([Math.cos(a) * r, Math.sin(a) * r - (sag ? 0.07 : 0), 0.13 + 0.09 * R(), 0.80 + 0.2 * R()]); }
    }
    const rays = []; if (ice) for (let k = 0; k < 30; k++) rays.push([R() * TAU, k < 11 ? 0.5 + 0.47 * R() : 0.2 + 0.3 * R(), k < 11 ? 0.05 + 0.055 * R() : 0.06 + 0.05 * R(), k < 11 ? 0.45 + 0.3 * R() : 0.7 + 0.3 * R(), (R() - 0.5) * 0.16, (R() - 0.5) * 0.16]);
    // smooth lumps of three sizes
    const G = 32, N = new Float32Array(G * G * 3).map(() => R()), nz = (x, y, k) => { x = ((x % G) + G) % G; y = ((y % G) + G) % G; const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), q = (p, r) => N[((r % G) * G + (p % G)) * 3 + k]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
      const x = ((i + 0.5) / SIDE) * 2 - 1, y = ((j + 0.5) / SIDE) * 2 - 1; let h = 0;
      if (ice) {
        for (const [a, L, w, H, ox, oy] of rays) { const c = Math.cos(a), s = Math.sin(a), p = (x - ox) * c + (y - oy) * s, q = Math.abs(-(x - ox) * s + (y - oy) * c); if (p < 0 || p > L) continue; const W = w * Math.min(1, (L - p) / (0.42 * L)) * Math.min(1, 0.35 + p / (0.3 * L)); if (q < W) h = Math.max(h, (1 - q / W) * H * (0.55 + 0.45 * (W / w)) * (0.72 + 0.28 * Math.min(1, p / 0.3))); }
      } else {
        const wx = x + (nz(x * 7 + 9, y * 7 + 9, 0) - 0.5) * 0.09, wy = y + (nz(x * 7 + 3, y * 7 + 20, 1) - 0.5) * 0.09;
        for (const [bx, by, s, H] of blobs) { const d = ((wx - bx) ** 2 + (wy - by) ** 2) / (s * s); if (d >= 1) continue; const v = H * Math.sqrt(1 - d), k = 0.10, m = Math.max(k - Math.abs(h - v), 0) / k; h = Math.max(h, v) + m * m * k * 0.25; }
        if (h > 0) { const e = Math.min(1, h / 0.22); h += e * ((nz(x * 9 + 40, y * 9 + 40, 1) - 0.5) * 0.24 + (nz(x * 24 + 70, y * 24 + 50, 2) - 0.5) * 0.13); }
      }
      out[(f * SIDE + j) * SIDE + i] = Math.max(0, Math.min(1, h * 0.94)) * 255;
    }
  }
  const t = new THREE.DataArrayTexture(out, SIDE, SIDE, FORMS);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), I = new THREE.Matrix4();

export class Splats {
  constructor(engine, blocks) {
    this.b = blocks; this.n = 0; this.high = 0; this.on = new Map();
    const base = new THREE.PlaneGeometry(2, 2, GRID, GRID), g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position);
    this.d = new Float32Array(MOST * ONE); this.buf = new THREE.InstancedInterleavedBuffer(this.d, ONE, 1).setUsage(THREE.DynamicDrawUsage);
    for (const [k, w, o] of [['aId', 1, 0], ['aP', 3, 1], ['aQ', 4, 4], ['aS', 4, 8], ['aT', 4, 12]]) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, w, o));
    g.instanceCount = 0; this.g = g;
    this.mesh = new THREE.Mesh(g, mat({ world: 1,
      uniforms: { ...blocks.uni, uForm: { value: forms() } }, side: THREE.DoubleSide, extra: { alphaToCoverage: true },
      vs: /* glsl */ `${HEAD}${FETCH} attribute vec3 aP; attribute vec4 aQ, aS, aT; uniform highp sampler2DArray uForm;
        varying vec3 vP; varying vec2 vU; flat varying vec3 vA, vB, vN; flat varying vec4 vS; flat varying vec3 vK; flat varying float vC;
        vec4 qmul(vec4 a, vec4 b){ return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz)); }
        void main(){
          gl_Position=vec4(2.,2.,2.,1.); vec3 p=aP; vec4 q=aQ; float t=uSimT-aT.x, die=clamp((uSimT-aT.y)/1.3,0.,1.); if(t<0.||die>=1.) return;
          if(aId>-.5){ Piece o=piece(); if(o.vis<.5) return; p=o.p+qrot(o.q,aP); q=qmul(o.q,aQ); }
          if(distance(p,uCam)>120.) return;
          float k=min(t/.09,1.), g=1.-(1.-k)*(1.-k)*(1.-k)+.13*sin(min(t/.26,1.)*PI); vec2 u=position.xy; float F=floor(aS.z), h=textureLod(uForm,vec3(u*.5+.5,F),1.).r; vC=(aS.z-F)*8.;
          vec3 l=vec3(u.x*aS.x*g,u.y*aS.y*g,(h-.07)*aT.z*(1.-die*.8)*(1.15-.15*k));
          if(vC>.05){ float s=length(l.xy)+1e-4, an=s*vC, z=l.z; vec2 d=l.xy/s; l=vec3(d*(sin(an)/vC+z*sin(an)),(cos(an)-1.)/vC+z*cos(an)); } // wraps round a body
          vP=p+qrot(q,l); vU=u*.5+.5; vA=qrot(q,vec3(1.,0.,0.)); vB=qrot(q,vec3(0.,1.,0.)); vN=qrot(q,vec3(0.,0.,1.)); vS=vec4(aS.xy,F,aT.z); vK=vec3(die,aT.w*smoothstep(.1,1.6,t),aS.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
        }`,
      fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler2DArray uForm; varying vec3 vP; varying vec2 vU; flat varying vec3 vA, vB, vN; flat varying vec4 vS; flat varying vec3 vK; flat varying float vC;
        float hg(vec2 u){ return texture(uForm,vec3(u,vS.z)).r; }
        void main(){
          vec3 V=normalize(uCam-vP), N0=normalize(vN); if(vC>.05){ vec2 l=(vU*2.-1.)*vS.xy; float s=length(l)+1e-4; N0=normalize(N0*cos(s*vC)+(vA*l.x+vB*l.y)/s*sin(s*vC)); } bool ice=vS.z>4.5; float h=hg(vU), cut=.05+vK.x*.9+vK.x*nz(vU*9.+vK.z*30.)*.12, a=clamp((h-cut)/max(fwidth(h),.012)+.5,0.,1.); if(a<=.02) discard;
          float e=max(${(0.8 / SIDE).toFixed(5)},length(fwidth(vU))*.5); vec2 s=vec2(hg(vU+vec2(e,0.))-hg(vU-vec2(e,0.)),hg(vU+vec2(0.,e))-hg(vU-vec2(0.,e)))*vS.w/(4.*e*vS.xy);
          float D=distance(uCam,vP); vec3 N=normalize(N0-(vA*s.x+vB*s.y)*(ice?1.:.95)); if(dot(N,V)<0.) N=normalize(N+V*(-dot(N,V)+.02)); float sh=sunAt(vP+N0*.02,N0), nv=sat(dot(N,V)); vec3 c;
          if(ice){ vec3 R=reflect(-V,N); c=lit(mix(vec3(.10,.34,.50),vec3(.62,.86,.96),smoothstep(.1,.8,h)),N,V,vP,.14,0.,1.,sh,.5,vec3(.3,.7,.9)); c+=skyLight(R)*(.18+.7*pow(1.-nv,3.))+uSunCol*pow(sat(dot(R,uSun)),60.)*sh*3.+vec3(.08,.32,.50)*.35; }
          else { float ao=mix(.62,1.,smoothstep(cut,cut+.32,h)); vec3 al=mix(vec3(.80,.86,.96),vec3(.92,.94,.98),smoothstep(.1,.7,h)); al=mix(al,al*vec3(.60,.70,.82),vK.y*.8); N=normalize(N+vec3(nz(vP.xz*31.+vP.y*17.),nz(vP.yz*29.+4.),nz(vP.xy*33.+9.))*.16*smoothstep(16.,3.,D)); c=snowLit(al,N,V,vP,ao,sh,.6*(1.-vK.y)); if(vK.y>.01){ vec3 R=reflect(-V,N); c+=(skyLight(R)*.3+uSunCol*pow(sat(dot(R,uSun)),50.)*sh*1.4)*vK.y; } }
          gl_FragColor=vec4(fogged(c,vP),a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; engine.main.add(this.mesh);
  }

  clear() { this.n = this.high = 0; this.on.clear(); this.g.instanceCount = 0; this.d.fill(0); }
  // Time has run back: what stuck since then never did.
  // And what went since then is still there, unless it hung on something that moves.
  back(now) { const d = this.d; for (let k = 0; k < this.high; k++) { const o = k * ONE; if (d[o + 12] > now) { d[o + 13] = -9; this.on.delete(k); } else if (d[o + 13] > now && d[o + 13] < NEVER && !this.on.has(k)) d[o + 13] = d[o + 15] ? -9 : NEVER; } this.dirty = true; }

  // Where the next one goes. The oldest make room in time to crumble before their eyes.
  slot(now) { const k = this.n++ % MOST, d = this.d; this.on.delete(k); for (let q = 1; q < 24; q++) { const o = ((this.n + q) % MOST) * ONE; if (o < this.high * ONE && d[o + 13] === NEVER) d[o + 13] = now + Math.random(); } this.high = Math.max(this.high, k + 1); this.dirty = true; return k; }

  // The frame it lies in: Z out of the wall, Y up the wall or along the throw.
  frame(n, dir, sag) {
    Z.set(...n).normalize(); if (sag) Y.set(0, 1, 0); else if (dir) Y.set(...dir); else Y.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    Y.addScaledVector(Z, -Y.dot(Z)); if (Y.lengthSq() < 0.02) Y.set(Z.y, Z.z, Z.x).addScaledVector(Z, -(Z.y * Z.x + Z.z * Z.y + Z.x * Z.z)); Y.normalize();
    if (!dir && !sag) { const a = Math.random() * TAU; Y.applyAxisAngle(Z, a); } else Y.applyAxisAngle(Z, (Math.random() - 0.5) * 0.5);
    X.crossVectors(Y, Z); M.makeBasis(X, Y, Z); Q.setFromRotationMatrix(M); return Q;
  }

  // p: on the surface, n: out of it, dir: which way it was thrown, r: half its width. ice: a star of crystals.
  stick(now, i, p, n, dir, r, ice = false) {
    const b = this.b, w = b.w, o = i * 16 + 8, D = b.dyn, bq = [D[o + 4], D[o + 5], D[o + 6], D[o + 7]], cq = [-bq[0], -bq[1], -bq[2], bq[3]];
    if (D[o + 3] < 0.5) return;
    const flat = dir ? -(dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2]) : 1, steep = Math.abs(n[1]) < 0.55, skim = flat < 0.62 && !ice, sag = steep && !skim, q = this.frame(n, skim ? dir : null, sag && !ice);
    const l = quatRot(cq, p[0] - D[o], p[1] - D[o + 1], p[2] - D[o + 2]), ln = quatRot(cq, n[0], n[1], n[2]);
    if (ln[1] > 0.7 && w.cap[i] > 0 && b.state[i] === 0) l[1] += w.cap[i] * b.fix[i * 16 + 15] * 0.94; // on top of the snow that lies there
    this.put(this.slot(now), now, i, l, qmul(cq, [q.x, q.y, q.z, q.w]), r, skim ? 1.5 : 1, ice ? 5 + (Math.random() < 0.5 ? 1 : 0) : skim ? 4 : (sag ? 2 : 0) + (Math.random() < 0.5 ? 1 : 0), NEVER, ice ? 0.30 : 0.36, 0);
  }

  // On something that moves by itself: goes with that bone and melts there after a while.
  // round: the radius of the body it lies on.
  cling(now, node, p, n, r, life, ice = false, round = 0) {
    node.updateWorldMatrix(true, false); const q = this.frame(n, null, false), k = this.slot(now); S.set(1, 1, 1); M.compose(X.set(...p), q, S);
    I.copy(node.matrixWorld).invert().multiply(M); this.on.set(k, { node, m: I.clone() });
    this.put(k, now, -1, p, [q.x, q.y, q.z, q.w], r, 1, (ice ? 5 : Math.random() < 0.5 ? 0 : 1) + (round && !ice ? Math.min(0.49, 1 / round / 8) : 0), now + life, ice ? 0.34 : 0.42, 1); return k;
  }

  // Flat on the lake or on the grass, where it does not go anywhere.
  lay(now, p, dir, r, ice = false, n = [0, 1, 0], thick = 0.28) { const q = this.frame(n, ice ? null : dir, false); const skim = !ice && dir && Math.hypot(dir[0], dir[2]) > -dir[1] * 1.1; this.put(this.slot(now), now, -1, p, [q.x, q.y, q.z, q.w], r * (0.85 + Math.random() * 0.35), skim ? 1.15 + Math.random() * 0.4 : 1, ice ? 5 + (Math.random() < 0.5 ? 1 : 0) : skim ? 4 : Math.random() < 0.5 ? 0 : 1, NEVER, thick, 0); }
  // The ground under them has been blown away, and they went with it.
  dug(now, x, z, r) { const d = this.d; for (let k = 0; k < this.high; k++) { const o = k * ONE; if (d[o] < 0 && !this.on.has(k) && d[o + 13] > now && (d[o + 1] - x) ** 2 + (d[o + 3] - z) ** 2 < r * r) { d[o + 13] = now; this.dirty = true; } } }

  // Every other one is its own mirror image, so that no two look alike.
  put(k, now, i, l, q, r, long, form, end, thick, wet) { this.d.set([i, l[0], l[1], l[2], q[0], q[1], q[2], q[3], Math.random() < 0.5 ? -r : r, r * long, form, Math.random(), now, end, thick * r, wet], k * ONE); }

  update(now) {
    const d = this.d;
    for (const [k, c] of this.on) {
      const o = k * ONE; if (now > d[o + 13] + 1.4) { this.on.delete(k); continue; }
      M.multiplyMatrices(c.node.matrixWorld, c.m); M.decompose(X, Q, S); d[o + 1] = X.x; d[o + 2] = X.y; d[o + 3] = X.z; d[o + 4] = Q.x; d[o + 5] = Q.y; d[o + 6] = Q.z; d[o + 7] = Q.w; this.dirty = true;
    }
    this.g.instanceCount = this.high; this.mesh.visible = this.high > 0;
    if (this.dirty) { this.dirty = false; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.high * ONE); this.buf.needsUpdate = true; }
  }
}
