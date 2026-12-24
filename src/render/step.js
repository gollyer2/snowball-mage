// What the snow step and the skates leave behind: the mage frozen where they stood, breaking into
// pieces of ice; the streak of snow wound round their way; and the ribbon of ice that grows under them.
import * as THREE from 'three';
import { clamp, clamp01, lerp } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW, TILES } from './glsl.js';

const CELL = 0.2, fr = (x) => x - Math.floor(x);
// h33 of glsl.js, so that the cracks run where the figure is going to break
const h33 = (x, y, z) => { x = fr(x * 0.1031); y = fr(y * 0.1030); z = fr(z * 0.0973); const d = x * (y + 33.33) + y * (x + 33.33) + z * (z + 33.33); x += d; y += d; z += d; return [fr((x + y) * z), fr(2 * x * y), fr((x + y) * x)]; };

// One mesh out of all of the figure's, cut into cells. Every corner knows the middle of its piece.
function shards(meshes) {
  const seeds = new Map(), seed = (i, j, k) => { const n = i * 65536 + j * 256 + k; let s = seeds.get(n); if (!s) { const h = h33(i, j, k); seeds.set(n, (s = [i + 0.05 + h[0] * 0.9, j + 0.05 + h[1] * 0.9, k + 0.05 + h[2] * 0.9, n])); } return s; };
  const near = (x, y, z) => { x = x / CELL + 40; y = y / CELL + 40; z = z / CELL + 40; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let best = 1e9, id = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const s = seed(i + a, j + b, k + c), d = (s[0] - x) ** 2 + (s[1] - y) ** 2 + (s[2] - z) ** 2; if (d < best) { best = d; id = s[3]; } } return id; };
  const P = [], N = [], J = [], W = [], I = [], cells = [];
  meshes.forEach((m, mi) => {
    const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, sj = g.attributes.skinIndex, sw = g.attributes.skinWeight, ix = g.index, at = new Map(), mine = new Map();
    for (let t = 0; t < ix.count; t += 3) {
      const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2);
      const id = near((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getY(a) + p.getY(b) + p.getY(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3);
      let cell = mine.get(id); if (!cell) { cell = { k: cells.length, v: [], seed: fr(id * 0.61803 + mi * 0.37) }; mine.set(id, cell); cells.push(cell); }
      for (const q of [a, b, c]) {
        const key = q * 4096 + cell.k; let o = at.get(key);
        if (o === undefined) { o = P.length / 3; at.set(key, o); P.push(p.getX(q), p.getY(q), p.getZ(q)); N.push(n.getX(q), n.getY(q), n.getZ(q)); J.push(sj.getX(q), sj.getY(q), sj.getZ(q), sj.getW(q)); W.push(sw.getX(q), sw.getY(q), sw.getZ(q), sw.getW(q)); cell.v.push(o); }
        I.push(o);
      }
    }
  });
  const n = P.length / 3, C = new Float32Array(n * 4), CJ = new Uint8Array(n * 4), CW = new Uint8Array(n * 4);
  for (const c of cells) {
    let x = 0, y = 0, z = 0; for (const o of c.v) { x += P[o * 3]; y += P[o * 3 + 1]; z += P[o * 3 + 2]; } const k = c.v.length; x /= k; y /= k; z /= k;
    let best = 1e9, bo = 0; for (const o of c.v) { const d = (P[o * 3] - x) ** 2 + (P[o * 3 + 1] - y) ** 2 + (P[o * 3 + 2] - z) ** 2; if (d < best) { best = d; bo = o; } }
    for (const o of c.v) { C.set([x, y, z, c.seed], o * 4); for (let q = 0; q < 4; q++) { CJ[o * 4 + q] = J[bo * 4 + q]; CW[o * 4 + q] = Math.round(W[bo * 4 + q] * 255); } }
  }
  const g = new THREE.BufferGeometry(), at = (a, k, norm) => new THREE.BufferAttribute(a, k, norm);
  g.setAttribute('position', at(new Float32Array(P), 3)); g.setAttribute('normal', at(new Float32Array(N), 3));
  g.setAttribute('skinIndex', at(new Uint8Array(J), 4)); g.setAttribute('skinWeight', at(new Uint8Array(W.map((v) => Math.round(v * 255))), 4, true));
  g.setAttribute('aC', at(C, 4)); g.setAttribute('aJ', at(CJ, 4)); g.setAttribute('aW', at(CW, 4, true)); g.setIndex(I);
  return { g, pieces: cells.length };
}

const GHOST_VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  attribute vec4 aC, aJ, aW; uniform vec4 uT, uPl, uK; uniform vec3 uAt, uDir; varying vec3 vP, vN, vR; varying vec3 vS;
  vec3 rot(vec3 v, vec3 ax, float a){ return v*cos(a)+cross(ax,v)*sin(a)+ax*dot(ax,v)*(1.-cos(a)); }
  void main(){
    mat4 m=skinWeight.x*getBoneMatrix(skinIndex.x)+skinWeight.y*getBoneMatrix(skinIndex.y)+skinWeight.z*getBoneMatrix(skinIndex.z)+skinWeight.w*getBoneMatrix(skinIndex.w);
    mat4 c=aW.x*getBoneMatrix(aJ.x)+aW.y*getBoneMatrix(aJ.y)+aW.z*getBoneMatrix(aJ.z)+aW.w*getBoneMatrix(aJ.w);
    vec3 P=(m*bindMatrix*vec4(position,1.)).xyz, N=normalize(mat3(m)*mat3(bindMatrix)*normal), C=(c*bindMatrix*vec4(aC.xyz,1.)).xyz;
    P+=N*.006; // the ice stands a little off what it froze
    vR=position; vS=vec3(aC.w,0.,0.);
    if(uT.x>0.){
      float t=uT.x, s=aC.w; vec3 h=h31(s*97.+uT.y*13.), h2=h31(s*41.+7.); vec3 o=C-uAt-vec3(0.,.75,0.); o.y*=.5; o=normalize(o+(h-.5)*.35);
      vec3 v=o*(1.3+3.6*h.x)+uDir*(1.4+3.2*h.y)*(1.-uK.z)+vec3(0.,1.1+3.*h.z,0.); float g=12.5, r=.03, tl=0.; if(uK.z>0.){ vec2 rt=vec2(-uDir.z,uDir.x); float sd=dot(C.xz-uAt.xz,rt); v.xz+=rt*(sd>0.?1.:-1.)*(3.2+4.5*h.y)*uK.z; v.y+=uK.z*2.2*(h.z-.2); }
      for(int i=0;i<2;i++){ vec2 e=C.xz+v.xz*tl-uAt.xz; float y0=max(C.y-(uPl.y+uPl.x*e.x+uPl.z*e.y)-r,0.); tl=(v.y+sqrt(v.y*v.y+2.*g*y0))/g; }
      vec3 D; float b=max(g*tl-v.y,0.)*.28, T=2.*b/g, u=clamp(t-tl,0.,T); float q=min(t,tl); D=v*q; D.y-=.5*g*q*q; D.xz+=v.xz*.35*u; D.y+=b*u-.5*g*u*u;
      float an=min(t,tl+T)*(3.+11.*h2.x); vec3 ax=normalize(h2-.5); float k=smoothstep(1.,.72,t/uT.z)*smoothstep(.7,2.4,distance(C+D,uCam));
      P=C+rot(P-C,ax,an)*k+D; N=rot(N,ax,an); vS.y=1.;
    }
    vP=P; vN=N; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); }`;

const GHOST_FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}
  uniform vec4 uT, uK; varying vec3 vP, vN, vR; varying vec3 vS;
  vec2 cells(vec3 p){ p=p/${CELL.toFixed(3)}+40.; vec3 i=floor(p); float a=9.,b=9.; for(int x=-1;x<2;x++) for(int y=-1;y<2;y++) for(int z=-1;z<2;z++){ vec3 c=i+vec3(x,y,z); vec3 q=c+.05+h33(c)*.9-p; float d=dot(q,q); if(d<a){ b=a; a=d; } else b=min(b,d); } a=sqrt(a); b=sqrt(b); return vec2(a,b-a); }
  void main(){
    float dc=distance(vP,uCam); if(h21(floor(gl_FragCoord.xy))>smoothstep(.9,1.9,dc)) discard;
    vec3 V=normalize(uCam-vP), N0=normalize(vN); bool back=!gl_FrontFacing; if(back) N0=-N0;
    // every piece is cut a little differently
    vec3 tl=h31(vS.x*53.)-.5; vec3 fc=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(fc,N0)<0.) fc=-fc;
    vec3 N=normalize(mix(N0,fc,.55)+tl*.42); float nv=sat(dot(N,V)), sh=sunAt(vP,N0); vec2 w=cells(vR);
    float young=uK.x, crack=uK.y; vec3 R=reflect(-V,N), sky=skyLight(vec3(0.,1.,0.));
    float in1=0., k=1.; vec3 rd=-V*.05; for(int i=1;i<4;i++){ vec3 q=(vR+rd*float(i))*vec3(9.,6.,9.); in1+=k*(smoothstep(.10,0.,abs(nz(q.xy+q.z*.8+float(i)*3.1)))*.9+smoothstep(.3,.9,nz(q.zy*1.7-q.x))*.5); k*=.62; }
    vec3 deep=mix(vec3(.035,.16,.31),vec3(.22,.55,.76),sat(pow(1.-nv,1.6)*.7+.25*tl.x+.2)); float thru=pow(sat(dot(-V,uSun)),2.5);
    vec3 c=deep*(sky*1.25+uSunCol*(.28+.75*sh)*(.5+1.5*thru)); c+=vec3(.52,.78,.95)*in1*(sky*.32+uSunCol*.2*(.3+.7*sh));
    c=mix(c,skyLight(R)*1.25,(.06+.94*pow(1.-nv,4.5))*.85); c+=uSunCol*sh*(pow(sat(dot(R,uSun)),220.)*9.+pow(sat(dot(R,uSun)),26.)*.45);
    // rime where it is turned up, bright cracks where it is about to give way
    float up=smoothstep(.45,.95,N0.y+nz(vR.xz*16.+vR.y*9.)*.3); c=mix(c,snowLit(vec3(.86,.92,.99),N,V,vP,1.,sh,.6),up*.55);
    float ln=smoothstep(.10,.0,w.y)*step(vS.y,.5)*smoothstep(0.,.25,crack*1.5-length(vR-vec3(0.,1.,0.))*.85); c+=vec3(.75,1.1,1.4)*ln*(.7+sky*1.2+uSunCol*.6*sh);
    if(vS.y>.5) c+=vec3(.35,.6,.8)*smoothstep(.16,.02,w.y)*(sky+uSunCol*.4*sh); // the broken edges
    if(back) c=mix(c,vec3(.45,.72,.88)*(sky*.9+uSunCol*.45*sh),.45);
    c+=vec3(.9,1.25,1.6)*young*(.45+.9*pow(1.-nv,1.5)); c+=lamps(vP,N,vec3(.45,.6,.7),.4);
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

export class Ghosts {
  constructor(engine, actor) {
    const src = actor.meshes.filter((m) => m.isSkinnedMesh), sk = src[0].skeleton, { g, pieces } = shards(src);
    this.pieces = pieces; this.geo = g; this.src = sk; this.life = 2.3; this.k = 0;
    this.pool = [0, 1, 2].map(() => {
      const s = new THREE.Skeleton(sk.bones, sk.boneInverses); s.update = () => {}; s.computeBoneTexture();
      const u = { uT: { value: new THREE.Vector4(0, 0, this.life, 0) }, uK: { value: new THREE.Vector4() }, uAt: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uPl: { value: new THREE.Vector4() } };
      const mk = (scene, m) => { const o = new THREE.SkinnedMesh(g, m); o.bind(s, src[0].bindMatrix); o.frustumCulled = false; o.visible = false; scene.add(o); return o; };
      const m = mk(engine.main, mat({ vs: GHOST_VS, fs: GHOST_FS, uniforms: u, side: THREE.DoubleSide })), d = mk(engine.shadows, mat({ vs: GHOST_VS, fs: 'void main(){}', uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } }));
      m.renderOrder = 1; d.layers.set(1);
      return { s, u, m, sh: d, on: false };
    });
  }

  // Leaves the figure standing as it was last drawn. d: the way it left; H: the ground its pieces fall on; part: 1 when
  // the eye is about to come through here, so that it bursts to both sides.
  leave(x, y, z, d, H, now, wait, part = 0) {
    const q = this.pool[this.k++ % this.pool.length], e = 0.8, gy = Math.max(heightAt(H, x, z), y - 0.05 < heightAt(H, x, z) + 0.6 ? y : heightAt(H, x, z));
    q.s.boneMatrices.set(this.src.boneMatrices); q.s.boneTexture.needsUpdate = true;
    q.on = true; q.t = now; q.wait = wait; q.part = part; q.broke = 0; q.p = [x, y, z]; q.d = d;
    q.u.uAt.value.set(x, y, z); q.u.uDir.value.set(d[0], 0, d[1]); q.u.uT.value.set(0, Math.random() * 9, this.life, 0);
    q.u.uPl.value.set((heightAt(H, x + e, z) - heightAt(H, x - e, z)) / (2 * e), gy + 0.1, (heightAt(H, x, z + e) - heightAt(H, x, z - e)) / (2 * e), 0);
    q.m.visible = q.sh.visible = true; return q;
  }

  // eye: a figure right in front of it breaks at once. onBreak(p, d) says when one goes.
  update(now, eye, onBreak) {
    for (const q of this.pool) {
      if (!q.on) { q.m.visible = false; continue; }
      const a = now - q.t;
      if (a < -0.2) { q.on = false; q.m.visible = false; continue; } // time ran back past it
      if (!q.broke) {
        const n = Math.hypot(eye.x - q.p[0], eye.y - q.p[1] - 1, eye.z - q.p[2]);
        if (a > q.wait || (a > 0.05 && n < 2.2)) { q.broke = now; onBreak?.(q.p, q.d, q); }
      }
      const t = q.broke ? Math.max(1e-4, now - q.broke) : 0;
      if (t > this.life) { q.on = false; q.m.visible = false; continue; }
      q.u.uT.value.x = t; q.u.uK.value.set(Math.max(0, 1 - a / 0.13) ** 2, clamp01(a / q.wait), q.part, 0); q.m.visible = true;
    }
    for (const q of this.pool) q.sh.visible = q.m.visible;
  }
  // Time has run back: whoever was left standing since then never was. The same for the streaks and the way of ice.
  after(now) { for (const q of this.pool) if (q.on && q.t > now) q.on = q.m.visible = q.sh.visible = false; }
  clear() { for (const q of this.pool) { q.on = false; q.m.visible = q.sh.visible = false; } }
}

// -------------------------------------------------------------------------------------------- the streak

const PTS = 20, SEG = 56, STRANDS = 6;

// Bands of snow wound round the way of the step. In the air they are a clear double spiral.
export class Streaks {
  constructor(engine) {
    const P = [], I = [];
    for (let s = 0; s < STRANDS; s++) for (let i = 0; i <= SEG; i++) { P.push(i / SEG, -1, s, i / SEG, 1, s); if (i < SEG) { const o = (s * (SEG + 1) + i) * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I);
    this.life = 0.75;
    this.pool = [0, 1, 2].map(() => {
      const u = { uP: { value: Array.from({ length: PTS }, () => new THREE.Vector4()) }, uN: { value: 2 }, uS: { value: new THREE.Vector4() } };
      const m = new THREE.Mesh(g, mat({
        uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
        // uS: clock, seed, 1 in the air, life
        vs: /* glsl */ `${HEAD}${LIGHT} uniform vec4 uP[${PTS}]; uniform float uN; uniform vec4 uS; varying vec4 vU; varying vec3 vB, vP; varying float vL;
          vec4 way(float s){ float x=clamp(s,0.,1.)*(uN-1.); int i=int(min(floor(x),uN-2.)); return mix(uP[i],uP[i+1],x-float(i)); }
          void main(){
            float s=position.x, k=position.z, air=uS.z; vec4 a=way(s), b=way(s-.03), c=way(s+.03); vec3 T=normalize(c.xyz-b.xyz+vec3(1e-4,0.,0.)); vec3 S=normalize(cross(T,vec3(0.,1.,0.))), W=cross(S,T);
            float len=distance(uP[0].xyz,uP[int(uN)-1].xyz), age=(uS.x-a.w)/uS.w, h=h11(k*7.3+uS.y); bool main2=k<2.; float head=s*len, back=(1.-s)*len;
            float r=mix(main2?.62:.30+.45*h, main2?.72:.25+.3*h, air)*(1.+age*.9)*smoothstep(0.,1.6,back+.12)*smoothstep(0.,.9,head+.25);
            float an=(main2?k*PI:h*6.28)+head*(main2?mix(1.5,2.1,air):1.1+h*1.6)*(h>.5||main2?1.:-1.)-uS.x*(main2?9.:7.)*0.6+uS.y*6.28;
            vec3 p=a.xyz+vec3(0.,.92,0.)+(S*cos(an)+W*sin(an))*r; p.y+=age*.25;
            vec3 V=normalize(uCam-p), B=normalize(cross(T,V)+1e-4); float w=(main2?mix(.12,.17,air):.03+.06*h)*(1.+age*1.4)*smoothstep(0.,.5,back+.05)*smoothstep(0.,.5,head+.1);
            p+=B*w*position.y; vP=p; vU=vec4(head,position.y,age,k); vB=B; vL=sunQuick(p);
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} varying vec4 vU; varying vec3 vB, vP; varying float vL; uniform vec4 uS;
          void main(){
            float x=vU.y, age=vU.z, near=smoothstep(2.6,5.4,distance(vP,uCam)); if(age>=1.||age<-.2||near<.01) discard; bool wide=vU.w<2.;
            float al=vU.x, f=nz(vec2(al*1.5-uS.x*1.6+vU.w*9.,x*(wide?5.:2.4)+vU.w*3.))*.5+.5, f2=nz(vec2(al*4.6-uS.x*4.2,x*(wide?13.:6.)+vU.w*7.))*.5+.5;
            float body=pow(sat(1.-x*x),.9), er=smoothstep(age*1.35-.16,age*1.35+.24,f*.62+f2*.42); float a=body*er*(.42+.58*smoothstep(.12,.6,f2))*smoothstep(1.,.45,age)*near*(wide?.84:.7);
            vec3 V=normalize(uCam-vP), N=normalize(vB*(x+(f2-.5)*.7)+V*sqrt(max(1.-x*x,.05))*.8);
            vec3 c=max(snowLit(vec3(.94,.97,1.),N,V,vP,1.,vL,0.)*1.12,uZen*1.7+uSunCol*.34); c+=vec3(.34,.62,.90)*exp(-x*x*14.)*f*(1.-age)*.75; gl_FragColor=vec4(fogged(c,vP)*a,a*.92); }`,
      }));
      m.frustumCulled = false; m.renderOrder = 8; m.visible = false; engine.over.add(m);
      return { m, u, n: 0, on: false, until: 0 };
    });
    this.k = 0;
  }
  begin(x, y, z, air, now) { const q = this.pool[this.k++ % 3]; q.on = true; q.n = 0; q.u.uS.value.set(now, Math.random(), air ? 1 : 0, this.life); this.now = q; q.last = null; this.add(x, y, z, now); this.add(x + 1e-3, y, z, now); return q; }
  // The head goes along with the mage; a point stays behind every so often.
  add(x, y, z, now) {
    const q = this.now; if (!q) return; const P = q.u.uP.value;
    if (q.n < 2 || (Math.hypot(x - P[q.n - 2].x, y - P[q.n - 2].y, z - P[q.n - 2].z) > 0.5 && q.n < PTS)) q.n++;
    P[q.n - 1].set(x, y, z, now); q.u.uN.value = q.n; q.until = now + this.life;
  }
  end() { this.now = null; }
  after(now) { for (const q of this.pool) if (q.on && q.u.uP.value[0].w > now) { q.on = q.m.visible = false; if (this.now === q) this.now = null; } }
  update(now) { for (const q of this.pool) { if (q.on && (now > q.until || now < q.u.uP.value[0].w - 0.2)) { q.on = false; if (this.now === q) this.now = null; } q.m.visible = q.on && q.n > 1; q.u.uS.value.x = now; } }
  clear() { for (const q of this.pool) { q.on = false; q.m.visible = false; } this.now = null; }
}

// ------------------------------------------------------------------------------------ the ribbon of ice

const RN = 200, ACROSS = [-1.02, -0.94, -0.78, -0.42, 0, 0.42, 0.78, 0.94, 1.02], GAP = 0.2;

export class Ribbon {
  constructor(engine, H) {
    this.H = H; this.life = 3.4; this.d = new Float32Array(RN * 2 * 4).fill(-1e3); this.head = 0; this.way = 0; this.on = false; this.last = null; this.old = [];
    this.tex = new THREE.DataTexture(this.d, RN, 2, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true;
    const P = [], I = [], M = ACROSS.length;
    for (let i = 0; i < RN; i++) for (let j = 0; j < M; j++) { P.push(ACROSS[j], j, i); if (i < RN - 1 && j < M - 1) { const o = i * M + j; I.push(o, o + 1, o + M, o + 1, o + M + 1, o + M); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I);
    this.u = { uR: { value: this.tex }, uHd: { value: 0 }, uNow: { value: 0 }, uLife: { value: this.life } };
    const S = TILES.indexOf('snow') + '.', L = TILES.indexOf('ice') + '.';
    this.m = new THREE.Mesh(g, mat({ world: 1,
      uniforms: this.u, side: THREE.DoubleSide,
      // texel 0: place, birth · texel 1: direction, metres along, tilt across (rise per metre to the right)
      vs: /* glsl */ `${HEAD} uniform highp sampler2D uR; uniform float uHd, uNow, uLife; varying vec3 vP, vQ; varying vec4 vF;
        void row(float i, out vec4 a, out vec4 b){ int k=int(mod(uHd+i,${RN}.)+.5); a=texelFetch(uR,ivec2(k,0),0); b=texelFetch(uR,ivec2(k,1),0); }
        void main(){
          vec4 a,b; row(position.z,a,b); float age=uNow-a.w; if(age>uLife||a.w<-900.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float x=position.x, e=abs(x), sd=sign(x); float g=clamp(age/.13,0.,1.); g=1.-pow(1.-g,3.)+sin(g*PI)*.18; if(age<0.) g=0.;
          float al=b.z, ch=nz(vec2(al*3.1,sd*3.+1.))*.5+nz(vec2(al*9.,sd*5.))*.35; float w=.37*g*(1.+nz(vec2(al*.55,sd*2.+7.))*.30+(e>.5?ch*.55:0.));
          vec2 d=b.xy, r=vec2(-d.y,d.x); float bank=b.w*x*w; vec3 p=a.xyz; p.xz+=r*x*w;
          float top=.050+max(ch,0.)*.05*smoothstep(.7,.95,e)*step(e,1.); float y=e>1.?-.09:e>.9?top*.55:top-.012*(1.-e*e); y=mix(-.05,y,g);
          float old=smoothstep(uLife-.9,uLife,age); p.y+=bank+y-old*.13; vP=p; vQ=vec3(x*w,al,ch); vF=vec4(e,age,old,x); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler2DArray uTileN, uTileC; uniform float uLife; varying vec3 vP, vQ; varying vec4 vF;
        void main(){
          float D=distance(vP,uCam), cut=nz(vQ.xy*vec2(9.,5.))*.5+.5; if(vF.z>0.&&cut<vF.z*1.1) discard;
          vec3 V=normalize(uCam-vP), G=normalize(cross(dFdx(vP),dFdy(vP))); if(G.y<0.) G=-G;
          vec2 q=vec2(vQ.x,vQ.y); vec4 a=texture(uTileC,vec3(q*.42,${L})), n1=texture(uTileN,vec3(q*.42,${L})), a2=texture(uTileC,vec3((q-V.xz/max(V.y,.25)*.10)*.27+.4,${L}));
          float skate=smoothstep(.03,.0,abs(abs(vQ.x)-.085-nz(vec2(vQ.y*.7,1.))*.03)-.006)*smoothstep(40.,8.,D); // where the edges cut in
          vec3 N=normalize(G+vec3(n1.r*2.-1.,0.,n1.g*2.-1.)*.16+vec3(nz(q*7.),0.,nz(q*7.+4.))*.07); float nv=sat(dot(N,V)), sh=sunAt(vP,G); vec3 R=reflect(-V,N), sky=skyLight(vec3(0.,1.,0.));
          float in1=smoothstep(.5,.95,a.r)*.8+smoothstep(.55,.98,a2.r)*.7+(1.-n1.b)*.6; float thru=pow(sat(dot(-V,uSun)),3.);
          vec2 sn=texture(uTileN,vec3(vP.xz*.5,${S})).rg*2.-1.; vec3 snow=snowLit(vec3(.88,.92,.99),normalize(G+vec3(sn.x,0.,sn.y)*.3),V,vP,1.,sh,.8);
          float dark=sat(.25+.75*smoothstep(.75,.15,vF.x+cut*.25)); vec3 deep=mix(vec3(.20,.42,.55),vec3(.035,.15,.25),dark);
          vec3 c=mix(snow*vec3(.42,.72,.86),deep*(sky*1.05+uSunCol*(.25+.7*sh)*(.55+1.4*thru)),.46+.34*dark)+vec3(.62,.84,.98)*in1*(sky*.30+uSunCol*.18*(.25+.75*sh));
          c=mix(c,skyLight(R)*1.2,(.05+.95*pow(1.-nv,5.))*.85); c+=uSunCol*sh*(pow(sat(dot(R,uSun)),240.)*8.+pow(sat(dot(R,uSun)),24.)*.35);
          float fern=1.-abs(nz(q*vec2(6.,3.4)+nz(q*2.1)*1.3)); fern=smoothstep(.80,.97,fern)+smoothstep(.86,.98,1.-abs(nz(q*vec2(14.,9.))))*.6; // white ferns growing in from both sides
          float rim=smoothstep(.66,.95,vF.x+(a.g-.5)*.34+vQ.z*.16)+fern*smoothstep(.25,.85,vF.x+vQ.z*.1)*.75+smoothstep(.70,.95,fbm(q*1.7)+.32)*.4; c=mix(c,snow*1.03,sat(rim)*.92); c=mix(c,vec3(.80,.92,1.)*(sky*.8+uSunCol*sh*.5),skate*.6);
          c+=vec3(.45,.8,1.1)*smoothstep(.35,.0,vF.y)*(.35+.6*pow(1.-nv,2.)); c+=lamps(vP,N,vec3(.35,.45,.5),.5); // still glowing with cold where it has just grown
          gl_FragColor=vec4(fogged(c,vP),1.); }`,
    }));
    this.m.frustumCulled = false; this.m.renderOrder = 18; this.m.visible = false; engine.main.add(this.m);
  }

  put(k, x, y, z, t, dx, dz, along, tilt) { const o = k * 4, q = (RN + k) * 4, d = this.d; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = t; d[q] = dx; d[q + 1] = dz; d[q + 2] = along; d[q + 3] = tilt; this.tex.needsUpdate = true; }
  next() { this.head = (this.head + 1) % RN; return (this.head + RN - 1) % RN; }

  // One picture's worth of skating: place of the feet, direction, how hard it turns.
  grow(x, y, z, dx, dz, carve, now, flat) {
    const H = this.H, e = 0.34, rx = -dz, rz = dx, lead = 0.5; x += dx * lead; z += dz * lead;
    const gy = flat ? heightAt(H, x, z) + 0.1 : y + 0.02, tilt = (flat ? (heightAt(H, x + rx * e, z + rz * e) - heightAt(H, x - rx * e, z - rz * e)) / (2 * e) : 0) - clamp(carve, -5, 5) * 0.045;
    const l = this.last;
    if (!this.on || !l || Math.hypot(x - l[0], z - l[2]) > 2.5) { // a new one: two rows without width between it and the last
      this.on = true; if (l) this.put(this.next(), l[0], l[1] - 0.4, l[2], 1e9, l[3], l[4], this.way, 0);
      this.put(this.next(), x, gy - 0.4, z, 1e9, dx, dz, this.way, 0); this.put(this.next(), x, gy, z, now, dx, dz, this.way, tilt); this.put(this.next(), x, gy, z, now, dx, dz, this.way, tilt); this.last = [x, gy, z, dx, dz]; return;
    }
    const d = Math.hypot(x - l[0], z - l[2]), tip = (this.head + RN - 1) % RN;
    this.put(tip, x, gy, z, now, dx, dz, this.way + d, tilt);
    if (d > GAP) { this.way += d; this.last = [x, gy, z, dx, dz]; this.old.push([x, gy, z, now]); this.put(this.next(), x, gy, z, now, dx, dz, this.way, tilt); }
    this.until = now + this.life;
  }
  stop() { this.on = false; }
  after(now) { const { d } = this; for (let k = 0; k < RN; k++) if (d[k * 4 + 3] > now) d[k * 4 + 3] = 1e9; this.tex.needsUpdate = true; this.old = this.old.filter((q) => q[3] <= now); this.on = false; }
  // onOld(place): called for every piece of it that begins to crumble
  update(now, onOld) { this.u.uNow.value = now; this.u.uHd.value = this.head; this.m.visible = now < (this.until ?? -1); while (this.old.length && (now > this.old[0][3] + this.life - 0.75 || now < this.old[0][3] - 0.1)) { const q = this.old.shift(); if (now > q[3]) onOld?.(q); } }
  clear() { this.d.fill(-1e3); this.tex.needsUpdate = true; this.on = false; this.last = null; this.until = -1; this.old = []; }
}

// ------------------------------------------------------------------------------------ blades of ice

// Two old-fashioned skates of clear ice that grow under the boots, with a curl over the toe.
export class Blades {
  constructor(engine, actor) {
    const s = new THREE.Shape(), T = 0.013;
    s.moveTo(-0.150, 0.004); s.lineTo(-0.135, -0.030); s.quadraticCurveTo(-0.128, -0.052, -0.095, -0.053); s.lineTo(0.150, -0.053);
    s.bezierCurveTo(0.235, -0.052, 0.285, -0.010, 0.272, 0.042); s.bezierCurveTo(0.262, 0.080, 0.218, 0.082, 0.212, 0.052); s.bezierCurveTo(0.208, 0.034, 0.232, 0.028, 0.236, 0.044);
    s.bezierCurveTo(0.246, 0.010, 0.222, -0.022, 0.172, -0.026); s.lineTo(0.150, 0.004); s.lineTo(0.105, 0.004); s.lineTo(0.082, -0.022); s.lineTo(-0.045, -0.022); s.lineTo(-0.068, 0.004); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 10 }); g.translate(0, 0, -T / 2); g.rotateY(-Math.PI / 2);
    this.u = { uGrow: { value: 0 } };
    const vs = /* glsl */ `${HEAD} uniform float uGrow; varying vec3 vP, vN, vL; void main(){ vec3 l=position; float at=smoothstep(uGrow*1.35-.35,uGrow*1.35,(l.z+.15)/.43); l.y=mix(l.y,.004,at); l.z=mix(l.z,min(l.z,-.15+uGrow*.6),at); l.x*=1.-at; vL=l; vec4 w=modelMatrix*vec4(l,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
    const m = mat({
      vs, uniforms: this.u, side: THREE.DoubleSide,
      fs: /* glsl */ `${HEAD}${LIGHT} varying vec3 vP, vN, vL; void main(){ vec3 V=normalize(uCam-vP), N=normalize(vN); if(dot(N,V)<0.) N=-N; float nv=sat(dot(N,V)), sh=sunAt(vP,N); vec3 R=reflect(-V,N), sky=skyLight(vec3(0.,1.,0.));
        float cr=smoothstep(.35,.8,nz(vL.zy*vec2(26.,60.))); vec3 c=mix(vec3(.10,.34,.50),vec3(.45,.76,.90),sat((vL.y+.055)*9.+cr*.4))*(sky*1.2+uSunCol*(.35+.65*sh)*(.5+pow(sat(dot(-V,uSun)),3.)*1.4)); c+=vec3(.6,.85,1.)*cr*sky*.3;
        c=mix(c,skyLight(R)*1.25,.08+.8*pow(1.-nv,4.)); c+=uSunCol*sh*pow(sat(dot(R,uSun)),120.)*7.+vec3(.25,.55,.8)*(.25+.6*pow(1.-nv,2.)); gl_FragColor=vec4(fogged(c,vP),1.); }`,
    });
    const src = actor.meshes.find((q) => q.isSkinnedMesh), sk = src.skeleton, M = new THREE.Matrix4();
    this.feet = ['L', 'R'].map((k) => {
      const i = sk.bones.findIndex((b) => b.name === 'Foot' + k), j = sk.bones.findIndex((b) => b.name === 'Toe' + k); if (i < 0) return null;
      const rest = sk.boneInverses[i].clone().invert(), p = new THREE.Vector3().setFromMatrixPosition(rest), t = j < 0 ? p.clone().add(new THREE.Vector3(0, 0, 0.15)) : new THREE.Vector3().setFromMatrixPosition(M.copy(sk.boneInverses[j]).invert());
      const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 1; o.visible = false; o.matrixAutoUpdate = false;
      const turn = Math.atan2(t.x - p.x, t.z - p.z), at = new THREE.Matrix4().makeRotationY(turn).setPosition(lerp(p.x, t.x, 0.5), 0.0, lerp(p.z, t.z, 0.5) - 0.03);
      o.matrix.copy(rest.clone().invert().multiply(at)); sk.bones[i].add(o); return o;
    }).filter(Boolean);
    this.k = 0;
  }
  // k: how far they have grown
  set(k) { this.k = k; this.u.uGrow.value = k; for (const f of this.feet) f.visible = k > 0.02; }
}
