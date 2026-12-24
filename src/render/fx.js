// The one-off spectacles: balls of fire worked out as real volumes, flashes of light, rings that bend
// the picture, the hole that pulls everything in, flying flakes, falling snow.
import * as THREE from 'three';
import { clamp, clamp01, lerp, smooth, TAU } from '../core/util.js';
import { HEAD, LIGHT, mat, MAX_LIGHTS, U } from './glsl.js';
import { WAVES } from './post.js';
import { floorAt, LAKE } from '../world/height.js';
import { HEIGHT } from './terrain.js';

const BOOMS = 12;

export class Fx {
  constructor(engine, vol, H, uH) {
    this.e = engine; this.H = H; this.now = 0; this.t = 0;
    this.booms = []; this.flashes = []; this.waves = []; this.holes = []; this.lens = [];
    const box = new THREE.BoxGeometry(2, 2, 2);
    const m = mat({
      uniforms: { uVolT: { value: vol }, uH, uHalf: engine.post.u.uHalf, uHalfPx: engine.post.u.uHalfPx }, transparent: true, depthTest: false, side: THREE.BackSide, blending: THREE.CustomBlending,
      extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: 'attribute vec4 b0,b1; varying vec3 vP; flat varying vec4 vA,vB; varying float vZ; void main(){ vA=b0; vB=b1; vP=b0.xyz+position*b0.w; vec4 mv=viewMatrix*vec4(vP,1.); vZ=-mv.z; gl_Position=projectionMatrix*mv; }',
      fs: /* glsl */ `${HEAD}${LIGHT}${HEIGHT} uniform highp sampler3D uVolT; uniform highp sampler2D uHalf; uniform vec2 uHalfPx; varying vec3 vP; flat varying vec4 vA,vB; varying float vZ; float low(vec2 q){ return max(${LAKE.level.toFixed(3)},lowAt(q)); }
        void main(){ // vA: middle, radius · vB: age 0..1, seed, temper, violet light inside
          vec3 ro=uCam-vA.xyz, rd=normalize(vP-uCam); float R=vA.w, b=dot(ro,rd), c=dot(ro,ro)-R*R, h=b*b-c; if(h<0.) discard; h=sqrt(h); float t0=max(-b-h,0.), t1=-b+h;
          float sc=textureLod(uHalf,gl_FragCoord.xy*uHalfPx,0.).r*length(vP-uCam)/vZ; t1=min(t1,sc); if(t1<=t0) discard;
          float f=vB.x, seed=vB.y; int k=int(vB.z+.5); const int N=38; float ds=(t1-t0)/float(N), j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec3 C=vec3(0.); float T=1.;
          float grow=1.-pow(1.-min(f*2.1,1.),3.5), cool=f; vec3 S=(k==2?vec3(.86,.90,.98):k==1?vec3(.30,.38,.52):vec3(.17,.145,.145));
          vec3 amb=skyLight(vec3(0.,1.,0.)), sunk=uSunCol, up=vec3(0.,R*.3,0.), so=vA.xyz+uSun*R*.5, Sh=vec3(sunQuick(so-up*.6),sunQuick(so),sunQuick(so+up)); if(k==2){ f=min(f*1.18,1.); sunk=mix(sunk,vec3(dot(sunk,vec3(.3,.55,.15))),.55); } // steam whitens what falls on it
          float Q=.46+R*.017; // big clouds are made of more billows, not of bigger ones
          #define DENS(P,DD,NN) { float L0=length(P); vec3 q=(P)*Q+seed*7.; q-=(P)/(L0+.05)*grow*.16; q.y-=f*.14; vec4 n=textureLod(uVolT,q,0.); vec4 m=textureLod(uVolT,q*2.4+.31-vec3(0.,f*.2,0.),0.); NN=n.g*.55+m.g*.45; float ed=(.24+.60*grow)*(.34+.62*n.g+.50*m.g); DD=smoothstep(ed,ed-.13,L0); float hole=smoothstep(.10,.95,f)*1.12; DD*=smoothstep(hole-.16,hole+.07,NN*.86+L0*.34); E0=ed-L0; }
          if(k<2){ // Fire: lumps with glowing seams swell out, roll upwards, tear open and burn down from the top, in tongues that stand on the ground. No haze, no brown cloud.
            float mid=low(vA.xz), stand=smoothstep(.95,.5,(vA.y-mid)/R); // near the ground it follows the ground: down a slope, over a hilltop, into the crater
            float st=(t1-t0)/52., late=smoothstep(.16,.95,f), base=2.1*exp(-f*8.)+.66*(1.-f)-.06, tt=t0+st*.7*fract(j+floor(uTime*240.)*.618); vec3 warm=k==1?vec3(.05,.42,1.):vec3(1.,.30,.035), deep=k==1?vec3(.01,.07,.85):vec3(.80,.055,.004), glare=k==1?vec3(.72,.97,1.):vec3(1.,.86,.52);
            for(int i=0;i<72;i++){ if(tt>t1) break; vec3 p=(ro+rd*tt)/R; if(p.y<.9&&stand>0.) p.y-=clamp((low(vA.xz+p.xz*R)-mid)/R,-.34,.34)*stand*smoothstep(.9,.1,p.y); float L=length(p), taper=1.+late*.40*max(p.y+.35,0.);
              vec3 q=p*Q*1.2; q.xz*=taper; if(late>0.) q.xz+=(textureLod(uVolT,vec3(p.x,p.y*.8-f*1.5,p.z)*Q*.55+seed*3.1,0.).rb-.5)*.26*late; q.y*=mix(1.,.50,late); q-=p/(L+.05)*grow*.17; q+=seed*7.; q.y-=f*.52; vec4 n=textureLod(uVolT,q,0.), m=textureLod(uVolT,q*2.6+n.rbg*.22+.31-vec3(0.,f*.65,0.),0.);
              float lump=smoothstep(.17,.66,n.g*.64+m.g*.36), ed=(.20+.55*grow)*(.52+.60*smoothstep(.16,.72,n.g)+.24*m.g), E=ed-L; if(E<=0.){ tt+=max(st,-E*R*.45); continue; }
              float eat=late*1.34-.14+late*(1.-late*.62)*1.30*smoothstep(-.42,.80,p.y), left=smoothstep(.15,.72,n.g)*.74+lump*.22+m.b*.24-eat; if(left<-.04){ tt+=st; continue; }
              float seam=1.-lump, heat=clamp(base+seam*1.15+E*1.7*(1.-late)-lump*.42+(n.r-.5)*1.5-p.y*.34*(1.-late)+late*(.22-p.y*.62)+(1.-smoothstep(.0,.30,left))*late*.55,0.,2.); // hottest between the lumps, and where it is burning through
              float d=smoothstep(0.,.085,E)*smoothstep(-.04,.11,left)*smoothstep(0.,.07*R,sc-tt)*mix(1.,smoothstep(.10,.42,heat),smoothstep(.25,.62,late)), dt=st*.7; tt+=dt; if(d<.01) continue; // the soot goes first
              vec3 em=mix(deep*1.1,warm*3.2,smoothstep(.18,.85,heat)); em=mix(em,glare*mix(9.,5.,smoothstep(0.,.3,f)),smoothstep(.85,1.9,heat)); em*=smoothstep(.0,.35,heat);
              vec3 lt=amb*(.35+.55*lump)+sunk*mix(Sh.y,p.y<0.?Sh.x:Sh.z,min(abs(p.y)*4.,1.))*.30*(.3+.7*lump); em+=vec3(.52,.36,1.)*vB.w*(.25+seam)*exp(-vB.x*6.5)*(1.-min(L,1.)*.55);
              float a=1.-exp(-d*dt*13./max(R*.16,.25)); C+=T*a*(S*.42*lt+em); T*=1.-a; if(T<.015) break; } }
          else for(int i=0;i<N;i++){ vec3 p=(ro+rd*(t0+(float(i)+j)*ds))/R; float d,nn,E0; DENS(p,d,nn); d*=smoothstep(1.,.80,f)*smoothstep(0.,.11*R,sc-(t0+(float(i)+j)*ds)); if(d<.004) continue;
            float heat=clamp(E0*mix(1.7,.35,smoothstep(.1,.5,f))+(1.-nn)*1.75-cool*2.1+.10,0.,1.6); vec3 em=vec3(.55,.75,1.)*heat*heat*3.*smoothstep(.20,.03,vB.x);
            float d2,n2; { float E1; vec3 p2=p+uSun*.17; { float E0; DENS(p2,d2,n2); E1=E0; } }
            float sh=mix(Sh.y,p.y<0.?Sh.x:Sh.z,min(p.y<0.?-p.y*5.5:p.y*3.3,1.)); // a large cloud can stand with its foot in the shade and its head in the sun
            vec3 lt=amb*(mix(.68,.30,sh)+1.15*nn*nn)+sunk*(sh*(exp(-d2*1.5)*.62+.16*smoothstep(.25,.75,nn))+(1.-sh)*.07);
            em+=vec3(.52,.36,1.)*vB.w*(.25+nn)*exp(-vB.x*6.5)*(1.-min(length(p),1.)*.55);
            float a=1.-exp(-d*ds*1.55*(1.-f*.62)/max(R*.16,.25)); C+=T*a*(S*lt+em); T*=1.-a; if(T<.015) break; }
          float A=1.-T; gl_FragColor=vec4(fogged(C/max(A,1e-3),vA.xyz)*A,A); }`,
    });
    // Fire shines through the powder flying about it; snow and steam stand behind it.
    this.bl = [5, -5].map((order) => {
      const g = new THREE.InstancedBufferGeometry(), at = () => new THREE.InstancedBufferAttribute(new Float32Array(BOOMS * 4), 4).setUsage(THREE.DynamicDrawUsage), b0 = at(), b1 = at(), q = new THREE.Mesh(g, m);
      g.index = box.index; g.setAttribute('position', box.attributes.position); g.setAttribute('b0', b0); g.setAttribute('b1', b1); q.frustumCulled = false; q.renderOrder = order; engine.soft.add(q);
      return { g, b0, b1, q };
    });

    // The hole.
    const quad = new THREE.PlaneGeometry(2, 2);
    this.holeM = [0, 1, 2].map(() => {
      const u = { uC: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4() } };
      const q = new THREE.Mesh(quad, mat({
        uniforms: u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
        vs: 'uniform vec4 uC; varying vec2 vU; void main(){ vec4 mv=viewMatrix*vec4(uC.xyz,1.); float z=length(mv.xyz), r=uC.w, n=max(z-r*1.2,.2), k=n/sqrt(max(z*z-r*r,1e-3)); vec3 d=mv.xyz/z, x=normalize(cross(vec3(0.,1.,0.),d)), y=cross(d,x); mv.xyz=d*n+(y*position.y-x*position.x)*r*3.4*k; vU=position.xy*3.4; gl_Position=projectionMatrix*mv; }',
        fs: /* glsl */ `${HEAD} varying vec2 vU; uniform vec4 uK; void main(){ float r=length(vU), a=atan(vU.y,vU.x), k=uK.x; float core=smoothstep(1.03,.97,r);
          float ring=exp(-pow((r-1.05)*17.,2.))*4.2+exp(-pow((r-1.15)*5.5,2.))*.95;
          vec2 d=vec2(vU.x,vU.y*2.9+vU.x*.35); float dr=length(d), da=atan(d.y,d.x); float sw=nz(vec2(da*3.+uTime*4.5-dr*1.6+uK.y,dr*3.5))*.5+.5; float disc=smoothstep(1.1,1.35,dr)*smoothstep(3.3,1.4,dr)*(sw*sw*1.9+.15)*(d.y>0.&&r<1.?0.:1.);
          float arms=pow(nz(vec2(a*2.+r*2.4+uTime*6.,uK.y))*.5+.5,2.)*smoothstep(3.3,1.1,r)*smoothstep(1.,1.3,r)*.55;
          vec3 c=(mix(vec3(.50,.26,1.),vec3(.93,.86,1.),sat(ring*.25-.1))*ring+mix(vec3(.38,.18,1.),vec3(.85,.88,1.),sw)*disc*3.2+vec3(.35,.25,.95)*arms)*k*uK.w; float al=max(core,sat(disc*.4))*k; gl_FragColor=vec4(c*(1.-core*.0),al); }`,
      }));
      q.frustumCulled = false; q.renderOrder = 12; q.visible = false; engine.over.add(q);
      return { q, u };
    });

    this.fall = new Snowfall(engine);
    this.marks = new Marks(engine, H, uH);
    this.flakes = new Flakes(engine, H);
    this.v = new THREE.Vector3();
  }

  boom(p, r, kind = 0, life = 1.5, glow = 0) { if (this.booms.length >= BOOMS) this.booms.shift(); this.booms.push({ p, r, kind, life, glow, t: this.now, seed: Math.random() }); }
  flash(p, c, r, life = 0.5, hold = 0) { if (this.flashes.length > 40) this.flashes.shift(); this.flashes.push({ p, c, r, life, hold, t: this.t }); }
  wave(p, r, k = 1, life = 0.7) { if (this.waves.length >= WAVES) this.waves.shift(); this.waves.push({ p, r, k, life, t: this.t }); }
  hole(p, r, life) { const h = { p, r, life, t: this.now, seed: Math.random() * 9 }; this.holes.push(h); return h; }

  clear() { this.booms.length = this.flashes.length = this.waves.length = this.holes.length = 0; this.flakes.clear(); }

  // steady: lamps that burn by themselves this frame: [x,y,z,r, cr,cg,cb]
  update(dt, now, cam, steady) {
    this.t += dt; this.now = now;
    this.booms = this.booms.filter((b) => now - b.t < b.life && now >= b.t - 0.01);
    this.bl.forEach((l, j) => {
      const w = this.booms.filter((b) => (b.kind === 2) === (j === 1));
      w.forEach((b, i) => { const f = clamp01((now - b.t) / b.life); l.b0.array.set([b.p[0], b.p[1] + (b.kind < 2 ? b.r * 0.30 * f ** 1.4 : 0), b.p[2], b.r * 1.55], i * 4); l.b1.array.set([clamp01((now - b.t) / b.life), b.seed, b.kind, b.glow], i * 4); });
      l.g.instanceCount = w.length; l.q.visible = w.length > 0; if (w.length) l.b0.needsUpdate = l.b1.needsUpdate = true;
    });

    // Lamps: the ones that matter most from here.
    const L = [], cp = cam.position;
    this.flashes = this.flashes.filter((f) => this.t - f.t < f.life + f.hold);
    for (const f of this.flashes) { const k = this.t - f.t < f.hold ? 1 : (1 - (this.t - f.t - f.hold) / f.life) ** 2; L.push([f.p[0], f.p[1], f.p[2], f.r, f.c[0] * k, f.c[1] * k, f.c[2] * k]); }
    for (const s of steady) L.push(s);
    for (const l of L) l.w = ((l[4] + l[5] + l[6]) * l[3]) / (6 + Math.hypot(l[0] - cp.x, l[1] - cp.y, l[2] - cp.z));
    if (L.length > MAX_LIGHTS) L.sort((a, b) => b.w - a.w);
    const n = Math.min(MAX_LIGHTS, L.length);
    for (let i = 0; i < n; i++) { U.uLP.value[i].set(L[i][0], L[i][1], L[i][2], L[i][3]); U.uLC.value[i].set(L[i][4], L[i][5], L[i][6], 0); }
    U.uLN.value = n;

    // Rings that bend the picture.
    const W = this.e.post.u.uWave.value, t = Math.tan((cam.fov * Math.PI) / 360);
    this.waves = this.waves.filter((w) => this.t - w.t < w.life);
    for (let i = 0; i < WAVES; i++) {
      const w = this.waves[i];
      if (!w) { W[i].w = 0; continue; }
      const f = (this.t - w.t) / w.life; this.v.set(w.p[0], w.p[1], w.p[2]).applyMatrix4(cam.matrixWorldInverse);
      const z = -this.v.z;
      if (!(z >= 0.5)) { W[i].w = 0; continue; }
      const R = (1 - (1 - f) ** 2.4) * w.r;
      W[i].set(this.v.x / (z * t * cam.aspect) / 2 + 0.5, this.v.y / (z * t) / 2 + 0.5, R / (z * t) / 2, w.k * (1 - f) ** 1.6 * clamp(14 / z, 0.15, 1.2) * clamp01((R - 0.5) / 1.1));
    }

    const lens = this.e.post.u.uLens.value, lensZ = this.e.post.u.uLensZ.value;
    this.holes = this.holes.filter((h) => now - h.t < h.life && now >= h.t - 0.01);
    // lens: holes that are still snowballs, told anew every frame: { p, r, a how much of it, f, seed }
    const all = this.holes.map((h) => { const f = clamp01((now - h.t) / h.life), a = smooth(0, 0.08, f); return { p: h.p, f, a, seed: h.seed, r: (h.r * 0.080 + 0.38) * a * (1 + f * 0.7) * (f > 0.94 ? 1 - smooth(0.94, 1, f) * 0.85 : 1) * (1 + 0.3 * Math.exp(-Math.max(0, now - (h.gulp ?? -9)) * 7)) }; }) // it swells for a moment with everything it swallows
     .concat(this.lens); this.lens.length = 0;
    this.holeM.forEach((m, i) => {
      const h = all[i];
      m.q.visible = !!h;
      if (!h) { lens[i].w = 0; return; }
      const { f, a, r } = h;
      m.u.uC.value.set(h.p[0], h.p[1], h.p[2], r);
      this.v.set(...h.p).applyMatrix4(cam.matrixWorldInverse);
      const z = -this.v.z;
      if (!(z >= r + 0.5)) { lens[i].w = 0; m.q.visible = false; return; }
      lensZ.setComponent(i, z); const q = r / Math.sqrt(Math.max(z * z - r * r, 0.1)) / t / 2; // as large as it is seen; one right before the eye is dimmer and bends less
      m.u.uK.value.set(a, h.seed, f, 1.1 - clamp01((q - 0.05) * 3) * 0.62);
      lens[i].set(this.v.x / (z * t * cam.aspect) / 2 + 0.5, this.v.y / (z * t) / 2 + 0.5, q, a * (h.bend ? Math.max(0.26, h.bend * (1 - clamp01((q - 0.05) * 8) * 0.68)) : 1));
    });
    this.fall.update(dt, cam);
  }
}

// Rings of light on the ground where something is about to come down.
class Marks {
  // Laid onto the finished picture: every pixel asks the depth where the ground is, so a circle lies on the snow
  // as it is seen, over every hump and print.
  constructor(engine, H, uH) {
    this.H = H;
    const g = new THREE.BoxGeometry(2, 2, 2), P = engine.post.u;
    this.pool = Array.from({ length: 9 }, () => {
      const u = { uC: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4() }, uO: { value: new THREE.Vector3() }, uH, uDepth: P.uDepth, uZ: P.uZ };
      const m = new THREE.Mesh(g, mat({
        uniforms: u, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
        vs: `${HEAD} varying vec3 vP; varying float vZ; void main(){ vec4 w=modelMatrix*vec4(position,1.), v=viewMatrix*w; vP=w.xyz; vZ=-v.z; gl_Position=projectionMatrix*v; }`,
        // uK: how far closed (below 0: still aiming), radius in metres
        fs: /* glsl */ `${HEAD}${HEIGHT}
#define TAU 6.2831853
          uniform vec4 uC,uK,uSee; uniform vec3 uO; uniform vec2 uZ; uniform highp sampler2D uDepth; varying vec3 vP; varying float vZ; float px; float ln(float d,float w){ w*=uK.z; return smoothstep(w+px,w-px*.5,abs(d)); }
          void main(){ float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r, z=uZ.x*uZ.y/(uZ.y-d*(uZ.y-uZ.x)); vec3 S=uCam+(vP-uCam)*(z/vZ); vec2 o=S.xz-uO.xz; float r=length(o); if(r>uK.y*1.03) discard;
            float h=ground(S.xz).x; if(h<${LAKE.level.toFixed(2)}) h=${LAKE.level.toFixed(2)}; h=S.y-h; if(h<-.8||h>1.) discard;
            vec3 up=normalize(cross(dFdx(S),dFdy(S))); px=clamp(z*.0011/max(abs(dot(up,normalize(vP-uCam))),.12),.004,.35);
            float R=uK.y*.97, a=atan(o.y,o.x), s=PI/3.; float a1=a+uTime*.35, b=mod(a1+s*.5,s)-s*.5; vec2 p=r*vec2(cos(b),abs(sin(b)));
            float rim=ln(r-R,.10)*step(.12,abs(b)+.0001)+ln(r-R*.90,.035);
            float arm=ln(p.y,.055)*step(R*.36,p.x)*step(p.x,R*.80); for(int i=0;i<2;i++){ float x=R*(.50+float(i)*.15), L=R*(.17-float(i)*.05); vec2 q=p-vec2(x,0.); float u=clamp(dot(q,vec2(.5,.866)),0.,L); arm=max(arm,ln(length(q-vec2(.5,.866)*u),.05)); }
            float a2=a-uTime*.8; float dash=ln(r-R*.28,.05)*step(.5,fract(a2*9./TAU));
            float f=uK.x, fill=f<0.?.10:smoothstep(.0,.06,f*R-r)*.34, front=f<0.?0.:ln(r-f*R,.09), glow=exp(-abs(r-R)*1.7)*.30*step(r,R*1.02);
            float A=sat(max(max(rim,front),max(arm*.75,dash*.8))+fill+glow)*uC.w*smoothstep(1.,.45,abs(h))*smoothstep(.12,.35,abs(up.y)); A*=1.-smoothstep(1.,.8,length(S.xz-uSee.xz))*smoothstep(.13,.22,h); /* the ground, not the mage who stands on it */ vec3 c=uC.rgb*(1.+.9*max(rim,front)+.15*sin(uTime*7.)); gl_FragColor=vec4(c*A,A*.86); }`,
      }));
      m.frustumCulled = false; m.renderOrder = 6; m.visible = false; engine.over.add(m); return { m, u, k: null, a: 0 };
    });
  }
  // l: what to show this frame, [{ k: whose, x, z, r, f, c }]
  show(l, dt) {
    for (const q of this.pool) { const w = l.find((o) => o.k === q.k); if (!w) { q.a = Math.max(0, q.a - dt * 6); if (q.a <= 0) { q.m.visible = false; q.k = null; } else q.u.uC.value.w = q.a; } }
    for (const w of l) {
      const q = this.pool.find((o) => o.k === w.k) || this.pool.find((o) => o.k === null); if (!q) continue;
      if (q.k !== w.k || q.x !== w.x || q.z !== w.z || q.r !== w.r) {
        let lo = 1e9, hi = -1e9; for (let i = 0; i < 25; i++) { const a = i * 2.4, d = Math.sqrt(i / 24) * w.r, y = floorAt(this.H, w.x + Math.cos(a) * d, w.z + Math.sin(a) * d); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        const e = 1.5 + w.r * 0.25; q.m.position.set(w.x, (lo + hi) / 2, w.z); q.m.scale.set(w.r * 1.04, (hi - lo) / 2 + e, w.r * 1.04); q.u.uO.value.copy(q.m.position);
        if (q.k !== w.k) q.a = 0; q.k = w.k; q.x = w.x; q.z = w.z; q.r = w.r;
      }
      q.a = Math.min(1, q.a + dt * 7); q.m.visible = true; q.u.uC.value.set(w.c[0], w.c[1], w.c[2], q.a); q.u.uK.value.set(w.f, w.r, w.thin ?? 1, 0);
    }
  }
}

// Snow in the air around the eye, for ever.
class Snowfall {
  constructor(engine) {
    const n = 5200, g = new THREE.InstancedBufferGeometry(), a = new Float32Array(n * 4); // half of them on any day, all of them when winter means it
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < a.length; i++) a[i] = Math.random();
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    this.u = { uDrift: { value: new THREE.Vector3() }, uAmt: { value: 0.5 } }; this.want = 0.5;
    const m = mat({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD}${LIGHT} attribute vec4 aR; uniform vec3 uDrift; uniform float uAmt; varying vec2 vU; varying vec3 vC; varying float vA;
        void main(){ const vec3 B=vec3(34.,20.,34.); if(fract(aR.x*61.+aR.z*17.)>uAmt){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 p=aR.xyz*B+uDrift*(.7+.6*aR.w); p+=vec3(sin(uTime*.9+aR.x*40.),0.,cos(uTime*.8+aR.z*40.))*.45; p=mod(p-uCam+B*.5,B)-B*.5; float d=length(p); vec3 P=uCam+p;
          vec4 mv=viewMatrix*vec4(P,1.); float s=(.010+.016*aR.w); float k=max(s,-mv.z*.00075); mv.xy+=position.xy*k; gl_Position=projectionMatrix*mv; vU=position.xy; float lit=sunQuick(P); float f=pow(max(dot(normalize(p),uSun),0.),6.);
          vC=uSunCol*lit*(.20+1.5*f)+uZen*.75; vA=(s/k)*(s/k)*smoothstep(17.,11.,d)*smoothstep(.5,1.4,d)*.85; }`,
      fs: 'varying vec2 vU; varying vec3 vC; varying float vA; void main(){ float a=smoothstep(1.,.25,length(vU))*vA; gl_FragColor=vec4(vC*a,a*.7); }',
    });
    this.m = new THREE.Mesh(g, m); this.m.frustumCulled = false; this.m.renderOrder = 30; engine.over.add(this.m);
  }
  update(dt) { const w = U.uWind.value, k = this.still ? 0 : 1, a = this.u.uAmt; a.value += clamp(this.want - a.value, -dt * 0.1, dt * 0.2); this.u.uDrift.value.x += w.x * dt * 1.6 * k; this.u.uDrift.value.y -= dt * (0.9 + 0.5 * a.value) * k; this.u.uDrift.value.z += w.z * dt * 1.6 * k; }
}

// What broken things give: flakes that leap out, hang for a moment and rush to the mage.
class Flakes {
  constructor(engine, H) {
    this.max = 120; this.list = []; this.H = H; this.onGet = null;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', this.a);
    this.g = g;
    this.m = new THREE.Mesh(g, mat({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD} attribute vec4 aP; varying vec2 vU; varying float vG; void main(){ vec4 mv=viewMatrix*vec4(aP.xyz,1.); float an=uTime*2.4+aP.x*3.+aP.w*9.; float s=max(abs(aP.w),-mv.z*.0052)*smoothstep(.8,4.,-mv.z); vec2 q=mat2(cos(an),sin(an),-sin(an),cos(an))*position.xy; mv.xy+=q*s; gl_Position=projectionMatrix*mv; vU=position.xy; vG=.75+.25*sin(uTime*9.+aP.z); }`,
      fs: /* glsl */ `${HEAD} varying vec2 vU; varying float vG; void main(){ float r=length(vU); if(r>1.) discard; float a=atan(vU.y,vU.x); float s=PI/3.; float b=mod(a+s*.5,s)-s*.5; vec2 p=r*vec2(cos(b),abs(sin(b))); float d=p.y-.055*(1.-p.x*.5); for(int i=0;i<3;i++){ float x=.26+float(i)*.21; vec2 q=p-vec2(x,0.); float L=.27-float(i)*.055; float u=clamp(dot(q,vec2(.5,.866)),0.,L); d=min(d,length(q-vec2(.5,.866)*u)-.038); } float f=smoothstep(.03,-.02,d)*smoothstep(.98,.9,r); float g=pow(max(1.-r,0.),2.2); vec3 c=mix(vec3(.55,.85,1.),vec3(1.),f)*(f*2.6+g*1.1)*vG; gl_FragColor=vec4(c,f*.85); }`,
    }), 1);
    this.m.frustumCulled = false; this.m.renderOrder = 25; engine.over.add(this.m);
  }
  drop(p, pay, n) { n = clamp(n, 1, 14); for (let i = 0; i < n; i++) { if (this.list.length >= this.max) { const o = this.list[(Math.random() * this.list.length) | 0]; o.pay += pay / n; continue; } const a = Math.random() * TAU, s = 1.5 + Math.random() * 4; this.list.push({ x: p[0], y: p[1] + 0.3, z: p[2], vx: Math.cos(a) * s, vy: 4 + Math.random() * 5, vz: Math.sin(a) * s, t: -Math.random() * 0.25, pay: pay / n, s: 0.12 + Math.random() * 0.05 }); } }
  clear() { this.list.length = 0; }
  update(dt, pl, rate = 1) {
    const A = this.a.array;
    dt *= rate;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]; f.t += dt;
      const dx = pl.x - f.x, dy = pl.y + 1.1 - f.y, dz = pl.z - f.z, d = Math.hypot(dx, dy, dz) + 1e-3;
      if (f.t < 0.55) { f.vy -= 11 * dt; const k = Math.exp(-2.2 * dt); f.vx *= k; f.vz *= k; f.vy *= Math.exp(-1.2 * dt); } else { const k = clamp01((f.t - 0.55) * 1.6), v = lerp(6, 46, k) + d * 0.4; f.vx = lerp(f.vx, (dx / d) * v, clamp01(k * 9 * dt + 0.06)); f.vy = lerp(f.vy, (dy / d) * v, clamp01(k * 9 * dt + 0.06)); f.vz = lerp(f.vz, (dz / d) * v, clamp01(k * 9 * dt + 0.06)); }
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      if (f.t > 0.6 && (d < 1.1 || f.t > 4)) { this.onGet?.(f.pay); this.list[i] = this.list[this.list.length - 1]; this.list.pop(); }
    }
    this.list.forEach((f, i) => { A[i * 4] = f.x; A[i * 4 + 1] = f.y; A[i * 4 + 2] = f.z; A[i * 4 + 3] = f.s * smooth(0, 0.2, f.t + 0.25); });
    this.g.instanceCount = this.list.length; this.m.visible = this.list.length > 0;
    if (this.list.length) this.a.needsUpdate = true;
  }
}
