// Figures as they stood in moments that have passed: the bones of each moment, and over them nothing but clear ice. What stands
// behind one of them is seen through it, bent; only its edges shine. Each is cut into a few large splinters from the beginning, so
// that all of them can burst in one instant, cleanly and without dust.
import * as THREE from 'three';
import { HEAD, ICE, LIGHT, mat } from './glsl.js';
import { pass } from './post.js';

const CUT = 12;                                        // splinters of one figure

const VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  attribute float cell; uniform vec4 uAt,uK,uB; uniform vec3 uMid[${CUT}],uPush,uCen; varying vec3 vP,vN,vR,vB; varying float vZ; flat varying float vC;
  vec3 turn(vec3 a,float t,vec3 v){ float c=cos(t), s=sin(t); return v*c+cross(a,v)*s+a*dot(a,v)*(1.-c); }
  void main(){
    mat4 m=skinWeight.x*getBoneMatrix(skinIndex.x)+skinWeight.y*getBoneMatrix(skinIndex.y)+skinWeight.z*getBoneMatrix(skinIndex.z)+skinWeight.w*getBoneMatrix(skinIndex.w);
    vec3 n=normalize(mat3(m)*mat3(bindMatrix)*normal), p=(m*bindMatrix*vec4(position,1.)).xyz+n*uB.z; vR=p; vB=position; vC=cell; float c=cos(uAt.w), s=sin(uAt.w); mat3 t=mat3(c,0.,-s,0.,1.,0.,s,0.,c); vec3 go=vec3(0.);
    if(uB.x>0.){ // the blow flings them apart; then time holds them where they are
      vec3 o=uMid[int(cell+.5)], h=h31(cell*7.3+uK.w)-.5, a=normalize(h+vec3(.01,.02,.03)), out_=normalize(o-uCen+h*uB.y*.30+1e-3); float g=1.-exp(-uB.x*8.), w=(h.x*2.6+sign(h.x)*.35)*g+h.y*uB.x*.35;
      p=o+turn(a,w,p-o)+(out_*(.26+.30*fract(h.z*7.7+.5))+vec3(0.,.05,0.))*uB.y*(g+uB.x*.05); n=turn(a,w,n); go=uPush*g; }
    vP=t*p*uB.w+uAt.xyz+go; vN=t*n; vZ=projectionMatrix[1][1]/max(distance(vP,uCam),1.);
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
// uK: how much of it has come, from the snow up · how solid · light · seed   uB: seconds since the blow · its height · how much thicker it is
const EDGE = /* glsl */ `uniform vec4 uK,uB; uniform vec3 uBit[${CUT}]; varying vec3 vP,vN,vR,vB; varying float vZ; flat varying float vC;
  float gCut;
  float edge(){ float a=1e9, b=1e9; int k=0; for(int i=0;i<${CUT};i++){ vec3 d=vB-uBit[i]; float q=dot(d,d); if(q<a){ b=a; a=q; k=i; } else b=min(b,q); } if(k!=int(vC+.5)) discard; gCut=sqrt(b)-sqrt(a);
    float q=vR.y/uB.y+nz(vR.xz*1.1/uB.y*10.+vR.y*.7)*.05+.05, e=uK.x*1.25-.05-q; if(e<0.) discard; return smoothstep(.055,0.,e); }`;
const FS = /* glsl */ `${HEAD}${LIGHT}${ICE}${EDGE}
  uniform sampler2D uBack; uniform vec4 uPx,uAt;
  vec3 back(vec2 u){ return texture2D(uBack,clamp(u,vec2(.003),vec2(.997))).rgb; }
  void main(){
    float ed=edge(), k=uB.y/10.5; vec3 V=normalize(uCam-vP), N0=normalize(vN); float in_=dot(N0,V)<0.?1.:0.; if(in_>.5) N0=-N0;
    vec3 r=vR/k; vec4 w=nz4(r.xy*.62+r.z*.47), w2=nz4(r.zy*2.3-r.x*2.1); vec3 N=normalize(N0+w.xyz*.085+w2.xyz*.035);
    float nv=sat(dot(N,V)), q=1.-nv; vec3 n2=mat3(viewMatrix)*N, R=reflect(-V,N), T=refract(-V,N,.76);
    // The picture behind: hardly moved in the middle, bent right round towards the edge, and its colours come apart a little.
    vec2 uv=gl_FragCoord.xy*uPx.xy, o=-n2.xy*vec2(uPx.x/uPx.y,1.)*vZ*k*(.55+2.3*q*q); vec3 b=vec3(back(uv+o*.90).r,back(uv+o).g,back(uv+o*1.11).b);
    vec3 c=b*exp(-(.35+1.9*nv)*vec3(.30,.105,.03)); c*=1.-.42*smoothstep(.30,.66,q)*smoothstep(.97,.74,q); // the dark band every thick glass has just inside its edge
    // Light that has found its way in: veins and a few planes deep inside, sliding against the surface as one goes past
    vec3 d=r+T*1.5; float n=nz(d.xy*.31+d.z*.23)+nz(d.zy*.9)*.18, vein=smoothstep(.030,.0,abs(n-.06))*smoothstep(-.25,.35,nz(d.zx*.27+3.)), plane=smoothstep(.10,.0,n-.06)*step(.06,n)*.5;
    vec3 L=vec3(.62,.84,1.10)*max(dot(skyLight(vec3(0.,1.,0.)),vec3(.33)),.30)*1.6; c+=L*(vein*.55+plane*.16+pow(sat(.55-.6*N.y),2.)*q*.75);
    c=mix(c,around(R)*1.1,.03+.55*pow(q,4.)); c+=uSunCol*pow(sat(dot(R,uSun)),150.)*3.5*gStar; // the sky in it, and the sun as one hard spark
    if(uB.y>5.){ float ca=cos(uAt.w), sa=sin(uAt.w); vec3 h=vec3(ca*T.x-sa*T.z,T.y,sa*T.x+ca*T.z), m=vec3(0.,4.4,.4)-r, e=m-h*max(dot(m,h),0.); e/=vec3(1.5,2.+w2.y*.9,1.5); float f=exp(-dot(e,e)*(1.5+w.x*.5)); c+=(vec3(1.5,.33,.045)*f+vec3(1.6,1.05,.42)*f*f*f*f*1.3)*(.35+.65*nv)*exp(-uB.x*3.); } // a little of his fire, frozen inside
    float rim=pow(q,3.4), line=smoothstep(.60,.93,q); c+=L*(rim*1.25+line*1.15)+vec3(.80,1.25,1.75)*ed*.9;
    float cr=smoothstep(.09*k,.0,gCut)*step(1e-4,uB.x); c+=vec3(1.0,1.35,1.7)*(cr*1.1+in_*step(1e-4,uB.x)*.10); // where it has broken
    c+=vec3(.75,1.,1.35)*uK.z*(.10+rim+line*.5);
    #ifdef FOLDED
    gLine=vec3(0.); // the creases run over the valley, not over him
    #endif
    gl_FragColor=vec4(fogged(c,vP),uK.y); }`;

export class Moments {
  // actor: whose figure it is · n: how many at once · tall: how high it is, metres
  constructor(engine, actor, n = 6, tall = 10.5) {
    const src = (this.src = this.body(actor)), sk = src.skeleton; this.engine = engine; this.tall = tall;
    this.geo = this.cut(src.geometry); if (!tall) this.tall = tall = Math.max(...this.bits.map((b) => b.y)) - Math.min(...this.bits.map((b) => b.y)); this.px = { value: new THREE.Vector4(1, 1, 0, 0) }; this.uBack = { value: null };
    this.copy = pass('varying vec2 vUv; uniform sampler2D uCol; void main(){ gl_FragColor=vec4(min(texture2D(uCol,vUv).rgb,vec3(6.)),1.); }', { uCol: { value: null } });
    this.l = Array.from({ length: n }, (_, i) => {
      const s = new THREE.Skeleton(sk.bones, sk.boneInverses), u = { uAt: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4(0, 1, 0, i * 3.7) }, uB: { value: new THREE.Vector4(0, tall, 0, 0) }, uPush: { value: new THREE.Vector3() }, uCen: { value: new THREE.Vector3() }, uMid: { value: Array.from({ length: CUT }, () => new THREE.Vector3()) }, uBit: { value: this.bits }, uBack: this.uBack, uPx: this.px }; s.update = () => {}; s.computeBoneTexture();
      const mk = (m, order) => { const o = new THREE.SkinnedMesh(this.geo, m); o.bind(s, src.bindMatrix); o.frustumCulled = false; o.visible = false; o.renderOrder = order; o.onBeforeRender = (r) => this.grab(r); engine.over.add(o); return o; };
      return { s, u, m: [mk(mat({ vs: VS, fs: `${HEAD}${EDGE} void main(){ edge(); }`, uniforms: u, world: true, side: THREE.DoubleSide, extra: { colorWrite: false } }), 3), mk(mat({ vs: VS, fs: FS, uniforms: u, world: true, side: THREE.DoubleSide, transparent: true }), 4)] };
    });
  }
  body(a) { return a.meshes.find((m) => m.isSkinnedMesh && /Body/.test(m.name)) || a.meshes.find((m) => m.isSkinnedMesh); }

  // Cuts the skin into large pieces: points as far from each other as they can be, and to each of them all that is nearest to it.
  // What lies across a cut belongs to both sides, and the shader draws the line.
  cut(g) {
    const P = g.attributes.position, n = P.count, X = new Float32Array(n * 3), D = new Float32Array(n).fill(1e9), C = new Uint8Array(n), at = []; for (let i = 0; i < n; i++) { X[i * 3] = P.getX(i); X[i * 3 + 1] = P.getY(i); X[i * 3 + 2] = P.getZ(i); }
    let far = 0; for (let c = 0; c < CUT; c++) { at.push(far); const x = X[far * 3], y = X[far * 3 + 1], z = X[far * 3 + 2]; let m = -1; far = 0; for (let i = 0; i < n; i++) { const a = X[i * 3] - x, b = X[i * 3 + 1] - y, e = X[i * 3 + 2] - z, d = a * a + b * b + e * e; if (d < D[i]) { D[i] = d; C[i] = c; } if (D[i] > m) { m = D[i]; far = i; } } }
    this.bits = at.map((i) => new THREE.Vector3(X[i * 3], X[i * 3 + 1], X[i * 3 + 2])); this.pin = at;
    const I = g.index, t = I ? I.count / 3 : n / 3, get = (k) => (I ? I.getX(k) : k), per = Array.from({ length: CUT }, () => []);
    for (let k = 0; k < t; k++) { const a = get(k * 3), b = get(k * 3 + 1), c = get(k * 3 + 2), p = C[a], q = C[b], r = C[c]; per[p].push(a, b, c); if (q !== p) per[q].push(a, b, c); if (r !== p && r !== q) per[r].push(a, b, c); }
    const from = [], cell = [], ix = [], map = new Int32Array(n); per.forEach((l, c) => { map.fill(-1); for (const v of l) { if (map[v] < 0) { map[v] = from.length; from.push(v); cell.push(c); } ix.push(map[v]); } });
    const o = new THREE.BufferGeometry(), copy = (name, size, T) => { const A = g.attributes[name], d = new T(from.length * size), f = ['getX', 'getY', 'getZ', 'getW'].slice(0, size); from.forEach((v, i) => { for (let j = 0; j < size; j++) d[i * size + j] = A[f[j]](v); }); o.setAttribute(name, new THREE.BufferAttribute(d, size)); };
    copy('position', 3, Float32Array); copy('normal', 3, Float32Array); copy('skinIndex', 4, Uint16Array); copy('skinWeight', 4, Float32Array); o.setAttribute('cell', new THREE.Float32BufferAttribute(cell, 1)); o.setIndex(ix); return o;
  }

  // Everything solid that the picture holds up to now, half as fine: that is what is seen through them.
  grab(r) {
    const e = this.engine, t = e.post.scene; if (!t || this.busy || this.stamp === e.frame && this.uBack.value) return; this.stamp = e.frame; const w = Math.max(1, t.width >> 1), h = Math.max(1, t.height >> 1);
    if (!this.rt || this.rt.width !== w || this.rt.height !== h) { this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter }); this.uBack.value = this.rt.texture; this.px.value.set(1 / t.width, 1 / t.height, 0, 0); }
    const was = r.getRenderTarget(), auto = r.autoClear; this.busy = true; this.copy.uniforms.uCol.value = t.texture; r.autoClear = false; e.post.quad.draw(r, this.copy, this.rt); r.setRenderTarget(was); r.autoClear = auto; this.busy = false;
  }

  // Keeps the bones as they are just now, with the figure standing at the middle of the world.
  keep(i, actor) {
    const src = actor ? this.body(actor) : this.src, q = this.l[i], s = q.s; src.skeleton.update(); s.boneMatrices.set(src.skeleton.boneMatrices.subarray(0, s.boneMatrices.length)); s.boneTexture.needsUpdate = true;
    const g = src.geometry.attributes, B = s.boneMatrices, v = this.v || (this.v = new THREE.Vector3()); // where the middle of each splinter is now
    this.pin.forEach((k, c) => { v.copy(this.bits[c]).applyMatrix4(src.bindMatrix); const o = q.u.uMid.value[c].set(0, 0, 0); for (const f of ['getX', 'getY', 'getZ', 'getW']) { const w = g.skinWeight[f](k), b = g.skinIndex[f](k) * 16; if (w > 0) { o.x += w * (B[b] * v.x + B[b + 4] * v.y + B[b + 8] * v.z + B[b + 12]); o.y += w * (B[b + 1] * v.x + B[b + 5] * v.y + B[b + 9] * v.z + B[b + 13]); o.z += w * (B[b + 2] * v.x + B[b + 6] * v.y + B[b + 10] * v.z + B[b + 14]); } } });
    const m = q.u.uCen.value.set(0, 0, 0); for (const o of q.u.uMid.value) m.addScaledVector(o, 1 / CUT); m.y *= 0.92;
  }
  // The same for somebody who stands anywhere: he is put into the middle for a moment, and back.
  take(i, actor) { const r = actor.root, p = r.position.clone(), q = r.quaternion.clone(); r.position.set(0, 0, 0); r.quaternion.identity(); r.updateMatrixWorld(true); this.keep(i, actor); r.position.copy(p); r.quaternion.copy(q); r.updateMatrixWorld(true); }

  // burst: seconds since it was struck, 0 as long as it is whole · push: where the blow carries the pieces · fat: thicker by so many metres
  show(i, x, y, z, yaw, there, solid, light, burst = 0, push = null, fat = 0, size = 1) {
    const q = this.l[i], u = q.u; u.uAt.value.set(x, y, z, yaw); u.uK.value.set(there, solid, light, i * 3.7); u.uB.value.set(burst, this.tall, fat, size); if (push) u.uPush.value.set(...push); else u.uPush.value.set(0, 0, 0); for (const o of q.m) o.visible = there > 0.01 && solid > 0.01;
  }
  hide() { for (const q of this.l) for (const o of q.m) o.visible = false; }
}

// Lines that something fast leaves in the air: thin and clear, broad where it is now and nothing where it came from. Told anew in every picture.
const MOST = 96;
export class Tracks {
  constructor(engine) {
    const g = (this.g = new THREE.InstancedBufferGeometry()), pos = [], ix = [], N = 14; for (let i = 0; i <= N; i++) pos.push(i / N, -1, 0, i / N, 1, 0); for (let i = 0; i < N; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); this.d = new Float32Array(MOST * 16); this.b = new THREE.InstancedInterleavedBuffer(this.d, 16, 1); this.b.setUsage(THREE.DynamicDrawUsage); ['s0', 's1', 's2', 's3'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = 0; this.n = 0;
    this.m = new THREE.Mesh(g, mat({ // s0 tail, width · s1 way through, strength · s2 head · s3 colour
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor },
      vs: /* glsl */ `${HEAD} attribute vec4 s0,s1,s2,s3; varying vec2 vU; varying vec4 vS; void main(){ float t=position.x; vec3 a=mix(s0.xyz,s1.xyz,t), b=mix(s1.xyz,s2.xyz,t), p=mix(a,b,t), T=b-a+vec3(1e-4,0.,0.); p+=normalize(cross(T,uCam-p)+vec3(0.,1e-6,0.))*position.y*s0.w*pow(t,.8)*smoothstep(1.02,.94,t); vU=vec2(t,position.y); vS=vec4(s3.rgb,s1.w); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fs: /* glsl */ `${HEAD} varying vec2 vU; varying vec4 vS; void main(){ float e=max(1.-abs(vU.y),0.), body=smoothstep(0.,.55,e), core=smoothstep(.55,1.,e), a=vS.w*pow(clamp(vU.x,1e-4,1.),.85); gl_FragColor=vec4((vS.rgb*body+vec3(1.05,1.12,1.2)*core*1.3)*a,body*a*.75); }`,
    })); this.m.frustumCulled = false; this.m.visible = false; this.m.renderOrder = 13; engine.over.add(this.m);
  }
  begin() { this.n = 0; }
  add(a, m, b, w, k, c) { if (this.n >= MOST || !(k > 0.01)) return; const d = this.d, o = this.n++ * 16; d.set([a[0], a[1], a[2], w, m[0], m[1], m[2], k, b[0], b[1], b[2], 0, c[0], c[1], c[2], 0], o); }
  end() { const n = this.n; this.g.instanceCount = n; this.m.visible = n > 0; if (n) { this.b.clearUpdateRanges(); this.b.addUpdateRange(0, n * 16); this.b.needsUpdate = true; } }
}
