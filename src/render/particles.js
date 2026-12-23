// Powder, smoke, flames, embers, sparks and broken bits. Every particle's path is worked out in the
// shader from where and when it started, so thousands cost nothing on the processor, and when time
// stops or runs backwards they do too.
import * as THREE from 'three';
import { TAU } from '../core/util.js';
import { heightAt } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW, TILES, U } from './glsl.js';

const MOTION = /* glsl */ `
uniform float uNow;
attribute vec4 a0, a1, a2, a3, a4;
// a0 place, birth · a1 velocity, life · a2 size, end size, seed, kind · a3 colour, strength · a4 drag, pull, swirl, landing
vec3 path(float t, out vec3 vel){
  float k=max(a4.x,.001), e=exp(-k*t); vec3 g=vec3(uWind.x*a4.z*.35,-a4.y,uWind.z*a4.z*.35);
  vec3 vt=g/k; vel=(a1.xyz-vt)*e+vt; return a0.xyz+vt*t+(a1.xyz-vt)*(1.-e)/k;
}
`;

export class Ring {
  constructor(n, geo, material, scene, order) {
    this.n = n; this.k = 0; this.max = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const a of ['position', 'normal']) if (geo.attributes[a]) g.setAttribute(a, geo.attributes[a]);
    this.d = new Float32Array(n * 20);
    this.d.fill(-1e6);
    this.buf = new THREE.InstancedInterleavedBuffer(this.d, 20, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 5; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
    g.instanceCount = 0;
    this.g = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
    scene.add(this.mesh);
    this.lo = n; this.hi = -1; this.until = -1e9;
  }
  put(now, x, y, z, vx, vy, vz, life, s0, s1, seed, kind, r, g, b, a, drag, pull, swirl, land) {
    const o = this.k * 20, d = this.d;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = seed; d[o + 11] = kind; d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = a;
    d[o + 16] = drag; d[o + 17] = pull; d[o + 18] = swirl; d[o + 19] = land;
    if (this.k < this.lo) this.lo = this.k;
    if (this.k > this.hi) this.hi = this.k;
    if (now + life > this.until) this.until = now + life;
    this.k = (this.k + 1) % this.n;
    if (this.max < this.n) this.max = Math.max(this.max, this.k || this.n);
  }
  flush(now) {
    if (this.hi >= 0) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(this.lo * 20, (this.hi - this.lo + 1) * 20); this.buf.needsUpdate = true; this.lo = this.n; this.hi = -1; }
    this.live = now < this.until + 9;
    this.g.instanceCount = this.live ? this.max : 0;
    this.mesh.visible = this.live && this.max > 0;
  }
  clear() { this.d.fill(-1e6); this.lo = 0; this.hi = this.n - 1; this.until = -1e9; this.max = 0; this.k = 0; }
}

// A ribbon: along (0 head .. 1 end), side.
const stripGeo = (n) => { const g = new THREE.BufferGeometry(), p = [], ix = []; for (let i = 0; i <= n; i++) p.push(i / n, -1, 0, i / n, 1, 0); for (let i = 0; i < n; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g; };
const quadGeo = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };

// A lump of packed snow: round, dented and smooth, as large as the one it takes the place of.
function lumpGeo(like) {
  like.computeBoundingSphere();
  const R = like.boundingSphere.radius, a = new THREE.IcosahedronGeometry(1, 3).attributes.position, at = new Map(), pos = [], ix = [], v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i).normalize();
    const k = `${v.x.toFixed(3)} ${v.y.toFixed(3)} ${v.z.toFixed(3)}`;
    if (!at.has(k)) {
      at.set(k, pos.length / 3);
      const { x, y, z } = v, d = R * (0.86 + 0.13 * Math.sin(2.3 * x + 1.1) * Math.sin(2.9 * y + 0.6) + 0.10 * Math.sin(3.7 * z + 2.2 * x) + 0.05 * Math.sin(7.1 * y + 5.3 * z) + 0.035 * Math.sin(9.7 * x - 6.1 * z));
      pos.push(x * d, y * d * 0.9, z * d);
    }
    ix.push(at.get(k));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

export const P = { powder: 0, smoke: 1, flame: 2, steam: 3, blue: 4, dark: 5, mist: 6 };
export const S = { spark: 0, flake: 1, crystal: 2, glow: 3, streak: 4 };
export const C = { snow: 0, chip: 1, ice: 2, ember: 3 };
export const T = { fire: 0, blue: 1, ice: 2, snow: 3, violet: 4 };
// Torn grass and crumbs of earth, and the dust that comes with them.
const TURF = [[0.13, 0.155, 0.05], [0.21, 0.19, 0.075], [0.15, 0.105, 0.075], [0.10, 0.072, 0.054]];
export const SOIL = [0.46, 0.38, 0.30];

export class Particles {
  constructor(engine, world, gltf, vol, dens = 1) {
    this.H = world.H; this.now = 0; this.dens = dens; this.quality = dens;
    this.rnd = Math.random;
    const u = { uNow: { value: 0 }, uVolT: { value: vol }, uHalf: engine.post.u.uHalf, uHalfPx: engine.post.u.uHalfPx, uTileN: U.uTileN };
    this.u = u;
    // Soft things: drawn at half size.
    this.soft = new Ring(5200, quadGeo(), mat({
      uniforms: u, transparent: true, depthTest: false, blending: THREE.CustomBlending,
      extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD}${LIGHT}${MOTION}
        varying vec2 vU; varying vec4 vC; varying vec4 vK; varying vec3 vPos; varying vec3 vR, vUp; varying float vSh, vZ;
        void main(){
          float t=uNow-a0.w; if(t<0.||t>a1.w){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float f=t/a1.w; vec3 v; vec3 p=path(t,v); p.xyz+=vec3(sin(t*1.7+a2.z*40.),sin(t*1.3+a2.z*23.)*.6,cos(t*1.5+a2.z*31.))*a4.z*.22*f;
          int kind=int(a2.w+.5); float s=mix(a2.x,a2.y,1.-pow(1.-f,kind==2||kind==4?1.6:3.2)); if(kind==2||kind==4) s*=1.-f*f*.75;
          vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), Uu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
          float an=a2.z*40.+(a2.z-.5)*t*(kind==2?1.6:.8); float c=cos(an), q=sin(an); vR=R*c+Uu*q; vUp=Uu*c-R*q;
          p.y=max(p.y,a4.w+s*.42); // never sinks into the ground it came from
          if(kind==2||kind==4){ // tongues: they point up, or along their way when they are fast
            float sp=length(v); vec3 F=normalize(p-uCam), D=mix(vec3(0.,1.,0.),v/max(sp,.01),smoothstep(3.,8.,sp)); D-=F*dot(D,F); float l=length(D); D=l>.2?D/l:Uu; vR=normalize(cross(F,D)); vUp=D;
            float sw=sin(t*(5.+a2.z*4.)+a2.z*50.)*.16; vUp=normalize(vUp+vR*sw); p+=vUp*s*.55; vR*=.78; vUp*=1.45; }
          vPos=p+(vR*position.x+vUp*position.y)*s; vU=position.xy; vC=a3; vK=vec4(f,a2.z,a2.w,s);
          vSh=(kind==2||kind==4)?1.:.5*sunQuick(p+vec3(0.,.3,0.))+.5*sunQuick(p+uSun*s*1.3);
          vec4 mv=viewMatrix*vec4(vPos,1.); vZ=-mv.z; gl_Position=projectionMatrix*mv;
          // too close to the eye to be anything but a white wall
          vC.a*=smoothstep(s*.45+.35,s*1.15+1.2,-(viewMatrix*vec4(p,1.)).z);
        }`,
      fs: /* glsl */ `${HEAD}${LIGHT} uniform highp sampler3D uVolT; uniform highp sampler2D uHalf; uniform vec2 uHalfPx; uniform float uNow;
        varying vec2 vU; varying vec4 vC; varying vec4 vK; varying vec3 vPos; varying vec3 vR, vUp; varying float vSh, vZ;
        void main(){
          float r2=dot(vU,vU); int kind=int(vK.z+.5); bool fl=kind==2||kind==4; if(r2>1.&&!fl) discard; float f=vK.x, seed=vK.y, s=vK.w; float z=sqrt(max(1.-r2,0.));
          float scene=textureLod(uHalf,gl_FragCoord.xy*uHalfPx,0.).r; float soft=clamp((scene-vZ+z*s*.25)/(s*.55+.08),0.,1.); if(soft<=0.) discard;
          vec3 q=vec3(vU*(.34+.05*s),seed*9.);
          if(kind==2||kind==4){ // flame
            float y=vU.y*.5+.5; vec3 w=vec3(vU.x*.26+seed*5.,y*.42-uNow*(.75+seed*.3),seed*7.); float n1=textureLod(uVolT,w,0.).g, n2=textureLod(uVolT,w*2.7+vec3(0.,-uNow*.5,.4),0.).r;
            float x=vU.x+(n1-.5)*1.5*y+(n2-.5)*.55*y, foot=max(1.-y*3.4,0.); float wd=sqrt(max(1.-foot*foot,0.))*pow(max(1.-y,0.),.78)*.90;
            float d=wd-abs(x)-(1.-n1)*.42*(.35+y)-(1.-n2)*.22*y-f*f*.55; d=clamp(d*3.4,0.,1.); if(d<=0.) discard; float h=d*(1.12-f*.55)*(1.08-y*.42);
            vec3 c=kind==2?mix(vec3(.75,.05,.01),mix(vec3(1.,.30,.04),vec3(1.,.80,.36),smoothstep(.35,.95,h)),smoothstep(.05,.45,h)):mix(vec3(.01,.05,.55),mix(vec3(.05,.42,1.),vec3(.75,.97,1.),smoothstep(.4,.95,h)),smoothstep(.05,.45,h));
            float a=d*vC.a*soft; gl_FragColor=vec4(c*vC.rgb*(1.+4.6*h*h)*a,a*.35); return; }
          vec4 n1=textureLod(uVolT,q+vec3(0.,f*.10,f*.06),0.), n2=textureLod(uVolT,q*2.7+vec3(.3,-f*.16,0.),0.);
          // As it gets old the fine noise takes over: a puff tears into wisps instead of fading as one round spot.
          float n=mix(n1.r*.62+n2.b*.38,n1.r*.46+n2.b*.54,f); n=(n-.5)*(1.+f*.35)+.5; float er=mix(.52,1.18,pow(f,.72)); if(kind==6) er=.62+f*.3;
          // The noise pushes the outline about as well: no puff is ever a round ball.
          vec2 wu=vU*1.05+(n1.rg-vec2(.5,.46))*1.15; float body=pow(max(1.-dot(wu,wu),0.),mix(.5,.30,f))*smoothstep(1.,.80,r2); float d=body*1.32-(1.-n)*er*1.5; d=smoothstep(0.,(kind==0?.42:.62)+f*.38,d); if(d<=.004) discard;
          float a=d*vC.a*soft*smoothstep(1.,.62,f)*smoothstep(0.,.035,f+.012);
          // a lumpy ball of powder: normal from the sphere pushed about by the noise
          vec3 e=vec3(.05,0.,0.); float gx=textureLod(uVolT,q+e.xyy,0.).r-n1.r, gy=textureLod(uVolT,q+e.yxy,0.).r-n1.r;
          vec3 F=normalize(cross(vR,vUp)); vec3 N=normalize(vR*(vU.x-gx*4.2)+vUp*(vU.y-gy*4.2)+F*(z*.75+.18)); vec3 V=normalize(uCam-vPos);
          float nl=clamp(dot(N,uSun)*.62+.38,0.,1.), sd=vSh; float thick=1.-d*.38*(1.-nl);
          float fw=pow(max(dot(-V,uSun),0.),5.); vec3 c, W=mix(uSunCol,vec3(dot(uSunCol,vec3(.36))),kind==1||kind==5?.25:.62);
          if(kind==5){ c=vC.rgb*(uSunCol*nl*sd*.35+skyLight(N)*.7); }
          else if(kind==1) c=vC.rgb*(W*(nl*nl*.55*thick+.10)*sd+skyLight(N)*(.70+.3*n))+vC.rgb*uSunCol*fw*(1.-d*.72)*.6*sd;
          else { float in1=mix(.30,1.,sd); c=vC.rgb*(W*(nl*nl*.50*thick*sd+.20*in1*(.8+.4*n))+skyLight(N)*(1.04+.25*n))+vC.rgb*W*fw*(1.-d*.70)*.75*sd; }
          c+=lamps(vPos,N,vC.rgb,.7);
          gl_FragColor=vec4(fogged(c,vPos)*a,a);
        }`,
    }), engine.soft, 0);
    // Small bright things: sparks, snowflakes, crystal glints, streaks. Full size, added on top.
    this.spark = new Ring(4200, quadGeo(), mat({
      uniforms: u, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD}${MOTION}
        varying vec2 vU; varying vec4 vC; varying vec3 vK;
        void main(){
          float t=uNow-a0.w; if(t<0.||t>a1.w){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float f=t/a1.w; vec3 v; vec3 p=path(t,v); int kind=int(a2.w+.5); p+=vec3(sin(t*3.1+a2.z*40.),sin(t*2.3+a2.z*17.),cos(t*2.7+a2.z*29.))*a4.z*.12;
          if(p.y<a4.w){ p.y=a4.w+.02; v*=.1; }
          float s=mix(a2.x,a2.y,f); vec3 vv=(viewMatrix*vec4(v,0.)).xyz; vec4 mv=viewMatrix*vec4(p,1.); float px=-mv.z*.0009; float k=max(s,px*1.4); float dim=s/k;
          vec2 o; if(kind==0||kind==4){ vec2 d=length(vv.xy)>.01?normalize(vv.xy):vec2(0.,1.); float L=k+min(length(vv.xy)*(kind==4?.055:.026),kind==4?5.:1.1); o=d*position.y*L+vec2(d.y,-d.x)*position.x*k; }
          else { float an=a2.z*30.+t*(a2.z-.5)*9.; o=mat2(cos(an),sin(an),-sin(an),cos(an))*position.xy*k; if(kind==1) o.x*=.35+.65*abs(cos(t*5.+a2.z*50.)); }
          mv.xy+=o; gl_Position=projectionMatrix*mv; vU=position.xy; vC=a3; vC.a*=dim*dim*smoothstep(1.,.7,f); vK=vec3(f,a2.z,a2.w);
        }`,
      fs: /* glsl */ `${HEAD} varying vec2 vU; varying vec4 vC; varying vec3 vK;
        void main(){ int kind=int(vK.z+.5); float r=length(vU),a; vec3 c=vC.rgb;
          if(kind==1){ float an=atan(vU.y,vU.x); float arm=abs(sin(an*3.)); a=smoothstep(.16,.02,arm*r)*smoothstep(1.,.8,r)+smoothstep(.34,.2,r)+smoothstep(.10,.02,abs(arm-.5*r))*smoothstep(.75,.6,r)*step(.3,r); a=clamp(a,0.,1.); gl_FragColor=vec4(c*a*vC.a,a*vC.a*.6); return; }
          if(kind==2){ float g=pow(max(1.-abs(vU.x*vU.y)*14.,0.),2.)*(1.-r); a=max(g,0.)+smoothstep(.3,0.,r); gl_FragColor=vec4(c*a*vC.a,0.); return; }
          if(kind==3){ a=pow(max(1.-r,0.),2.6); gl_FragColor=vec4(c*a*vC.a,0.); return; }
          a=smoothstep(1.,.1,abs(vU.x))*smoothstep(1.,.2,abs(vU.y)); c*=mix(1.,.35,vK.x); gl_FragColor=vec4(c*a*vC.a,0.); }`,
    }), engine.over, 20);
    // Lumps and chips: solid meshes that fly, bounce once and lie still until they sink.
    const clump = gltf.get('clump_a'), chip = gltf.get('shard_b_lo') || gltf.get('stone_a_lo');
    const bitMat = (part) => mat({
      uniforms: u, side: THREE.DoubleSide,
      vs: /* glsl */ `${HEAD}${MOTION} varying vec3 vP,vN,vO; varying vec4 vC; varying vec3 vK;
        vec3 rot(vec3 v, vec3 ax, float a){ return v*cos(a)+cross(ax,v)*sin(a)+ax*dot(ax,v)*(1.-cos(a)); }
        void main(){
          float t=uNow-a0.w; if(t<0.||t>a1.w){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float tl=a4.w, sp=1.; vec3 v,p;
          if(t<tl) p=path(t,v); else { p=path(tl,v); float h=max(-v.y,0.)*.28, dt=t-tl, T=2.*h/9.8; vec3 f=vec3(v.x,0.,v.z)*.35; if(dt<T){ p+=f*dt; p.y+=h*dt-4.9*dt*dt; sp=.6; } else { p+=f*T; dt=T; sp=0.; } }
          float at=min(t,tl+.35); vec3 ax=normalize(h31(a2.z*91.)-.5); float an=at*(4.+a2.z*13.)*(a4.z>0.?a4.z:1.)+a2.z*40.;
          float s=a2.x*smoothstep(1.,.86,t/a1.w)*smoothstep(.5,2.2,length(p-uCam)-a2.x); vO=position; vec3 sc=vec3(1.,mix(.75,1.15,fract(a2.z*7.)),mix(.8,1.1,fract(a2.z*13.)))*s;
          vec3 l=rot(position*sc,ax,an); vP=p+l; vP.y+=s*.22; vN=rot(normal,ax,an); vC=a3; vK=vec3(a2.w,a2.z,t/a1.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
        }`,
      fs: part ? 'void main(){}' : /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler2DArray uTileN; varying vec3 vP,vN,vO; varying vec4 vC; varying vec3 vK;
        void main(){ vec3 N=normalize(vN),V=normalize(uCam-vP); if(dot(N,V)<0.) N=-N; float sh=sunAt(vP,N); int k=int(vK.x+.5); vec3 c;
          if(k==0){ vec2 t=texture(uTileN,vec3(vO.xy*.55+vO.z*.31+vK.y,${TILES.indexOf('snow')}.)).rg*2.-1.; N=normalize(N+vec3(t.x,t.y*.5,t.y)*.45); }
          if(k==0) c=snowLit(vec3(.88,.91,.97),N,V,vP,1.,sh,.3)+vec3(.88,.91,.97)*(uSunCol*vec3(.80,1.,1.35)*.13+uBounce*.45)*(.75-.45*N.y);
          else if(k==2){ c=lit(vec3(.42,.68,.82),N,V,vP,.16,0.,1.,sh,.4,vec3(.2,.5,.7)); vec3 R=reflect(-V,N); c+=skyLight(R)*.35+uSunCol*pow(max(dot(R,uSun),0.),40.)*sh*1.5; }
          else { c=lit(vC.rgb,N,V,vP,.85,0.,.9,sh,.1,vec3(0.)); if(k==3) c+=(vC.b>vC.r?vec3(.07,.34,1.15):vec3(1.,.27,.04))*5.*pow(1.-vK.z,2.)*(.55+.9*sat(1.-dot(N,V))); }
          gl_FragColor=vec4(fogged(c,vP),1.); }`,
    });
    this.lump = new Ring(1500, lumpGeo(clump), bitMat(false), engine.main, 3);
    this.chip = new Ring(1500, chip, bitMat(false), engine.main, 3);
    // The line a flying piece draws behind it: the way it has come, worked out from the same law.
    // a2: width, how many seconds long, seed, kind · a3 colour, strength · a4: drag, pull, wobble, landing
    this.tail = new Ring(620, stripGeo(16), mat({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD}${LIGHT}${MOTION} varying vec4 vU; varying vec4 vC; varying vec3 vL; flat varying float vK;
        void main(){ float t=uNow-a0.w, tl=a4.w, L=a2.y, u=position.x; if(t<0.||t>min(a1.w,tl+L)){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float at=clamp(t-u*L,0.,tl); vec3 v,p=path(at,v), s=vec3(sin(at*11.+a2.z*40.),sin(at*8.7+a2.z*17.),cos(at*9.9+a2.z*29.)); p+=s*a4.z*u*(.3+u); vec3 V=uCam-p; float d=length(V); int k=int(a2.w+.5);
          float w=a2.x*(k==3?(.35+1.1*sqrt(u))*(1.-u*u):(1.-u)*(.5+.5*smoothstep(0.,.08,u))), px=d*.0008, q=max(w,px); vec3 x=normalize(cross(v,V)+1e-5); p+=x*position.y*q;
          vU=vec4(u,position.y,at,a2.z); vC=vec4(a3.rgb,a3.a*min(w/q,1.)*smoothstep(tl+L,tl+L*.35,t)*(k==3?smoothstep(3.5,9.,d):smoothstep(.4,1.6,d))); vK=a2.w; vL=k==3?(uSunCol*(.30+.62*sunQuick(p))+skyLight(vec3(0.,1.,0.)))*vec3(.84,.95,1.14):vec3(0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fs: /* glsl */ `${HEAD} varying vec4 vU; varying vec4 vC; varying vec3 vL; flat varying float vK;
        void main(){ int k=int(vK+.5); float u=vU.x, e=1.-abs(vU.y), n=nz(vec2(vU.z*34.+vU.w*90.,vU.y*1.6+vU.w*31.))*.5+.5, n2=nz(vec2(vU.z*95.+vU.w*50.,vU.y*3.+vU.w*7.))*.5+.5;
          if(k==3){ float a=0.; for(int i=0;i<2;i++){ vec2 g=vec2(vU.z*(i==0?52.:88.)+vU.w*90.,vU.y*(i==0?2.6:4.2)+vU.w*31.+float(i)*9.), c=floor(g), f=fract(g)-.5; vec2 r=h21(c)*.5+vec2(-.25); float s=h11(c.x*7.31+c.y*3.17+vU.w*50.); a=max(a,smoothstep(.40*s+.06,.10*s,length((f-r*.7)*vec2(1.,.9)))*step(u*1.25-.12,s)); } a*=smoothstep(0.,.3,e)*vC.a; gl_FragColor=vec4(vL*vC.rgb*a,a); return; } // crumbs torn off a lump of snow
          float core=smoothstep(.45,1.,e), h=(1.-u)*(.55+.75*n)*(.5+.5*e)+core*(1.-u)*.7; vec3 c;
          if(k==0) c=mix(vec3(.9,.07,.0),mix(vec3(1.,.30,.04),vec3(1.,.84,.50),smoothstep(.8,1.5,h)),smoothstep(.12,.75,h))*h*h*4.6;
          else if(k==1) c=mix(vec3(.02,.10,.9),mix(vec3(.07,.45,1.),vec3(.80,.98,1.),smoothstep(.8,1.5,h)),smoothstep(.12,.75,h))*h*h*4.6;
          else if(k==4) c=mix(vec3(.18,.06,.9),mix(vec3(.45,.30,1.),vec3(.95,.90,1.),smoothstep(.8,1.5,h)),smoothstep(.12,.75,h))*h*h*4.;
          else c=vec3(.55,.85,1.)*(core*1.6+.35)*(1.-u)*(.6+.6*n);
          c*=vC.rgb*vC.a*smoothstep(0.,.35,e)*smoothstep(-.05,.28,n*1.05-u*.55+.12); gl_FragColor=vec4(c,0.); }`,
    }), engine.over, 18);
    this.rings = [this.soft, this.spark, this.lump, this.chip, this.tail]; this.wait = 0; this.hots = []; // wait: seconds until what is thrown now begins · hots: glowing ground, where snow does not stay
  }

  floor(x, z) { return heightAt(this.H, x, z) + 0.05; }
  hot(x, z, r, T) { this.hots = this.hots.filter((h) => this.now < h.end && this.now > h.end - 40); this.hots.push({ x, z, r2: r * r, end: this.now + T }); }
  r(a, b) { return a + (b - a) * this.rnd(); }

  // ----------------------------------------------------------------------------------------- one each

  puff(kind, x, y, z, vx, vy, vz, life, s0, s1, o = {}) {
    const c = o.c || WHITE;
    this.soft.put(this.now + this.wait, x, y, z, vx, vy, vz, life, s0, s1, this.rnd(), kind, c[0], c[1], c[2], o.a ?? 0.8, o.drag ?? 2.2, o.pull ?? 0.6, o.swirl ?? 1, o.floor ?? this.floor(x, z));
  }
  dot(kind, x, y, z, vx, vy, vz, life, s0, s1, c, o = {}) {
    this.spark.put(this.now + this.wait, x, y, z, vx, vy, vz, life, s0, s1, this.rnd(), kind, c[0], c[1], c[2], o.a ?? 1, o.drag ?? 0.8, o.pull ?? 9, o.swirl ?? 0, o.floor ?? this.floor(x, z));
  }
  // A solid bit: finds out beforehand when it will reach the ground, and returns it.
  bit(ring, kind, x, y, z, vx, vy, vz, size, life, c = WHITE, spin = 1) {
    const g = 13, k = 0.12;
    let t = 0.05, tl = life;
    for (let i = 0; i < 40; i++, t += t < 1 ? 0.07 : 0.16) {
      const e = Math.exp(-k * t), px = x + (vx * (1 - e)) / k, pz = z + (vz * (1 - e)) / k, vt = -g / k, py = y + vt * t + ((vy - vt) * (1 - e)) / k;
      if (py < heightAt(this.H, px, pz) + 0.06) {
        tl = t - 0.03;
        if (kind !== C.ember) for (const h of this.hots) if ((px - h.x) ** 2 + (pz - h.z) ** 2 < h.r2 && this.now + tl < h.end) { // it melts on the way down, and hisses
          if (tl > 0.4 && this.rnd() < 0.4) { const w = this.wait; this.wait = w + tl - 0.05; this.puff(P.steam, px, py + 0.1, pz, 0, 1.6, 0, 0.55, size * 0.8, size * 3.4, { a: 0.28, pull: -0.8 }); this.wait = w; }
          life = tl + 0.03; break;
        }
        break;
      }
      if (t > life) break;
    }
    ring.put(this.now + this.wait, x, y, z, vx, vy, vz, life, size, size, this.rnd(), kind, c[0], c[1], c[2], 1, k, g, spin, tl);
    return tl;
  }
  // One that draws a line behind it. o: { w width, T seconds, k kind of line, c colour, a strength, wob }. Returns where and when it comes down.
  crumb(x, y, z, vx, vy, vz, size, life) { return this.bit(this.chip, C.chip, x, y, z, vx, vy, vz, size, life, TURF[(this.rnd() * TURF.length) | 0], 2.2); }
  streak(ring, kind, x, y, z, vx, vy, vz, size, life, o = {}, c = WHITE) {
    const k = 0.12, g = 13, tl = ring ? this.bit(ring, kind, x, y, z, vx, vy, vz, size, life, c) : life, e = Math.exp(-k * tl), q = o.c || ONE;
    this.tail.put(this.now + this.wait, x, y, z, vx, vy, vz, tl + (o.T ?? 0.4) + 0.05, o.w ?? size * 0.9, o.T ?? 0.4, this.rnd(), o.k ?? 0, q[0], q[1], q[2], o.a ?? 1, k, g, o.wob ?? 0.1, tl);
    return { t: tl, x: x + (vx * (1 - e)) / k, z: z + (vz * (1 - e)) / k, on: tl < life };
  }

  // ---------------------------------------------------------------------------------------- bunches

  // Snow knocked into the air: lumps, a fast spray and a slow soft cloud.
  burst(x, y, z, size, o = {}) {
    const d = this.dens, n = Math.round((o.n ?? 6 + size * 9) * 0.55 * d), c = o.c || WHITE, dir = o.dir, up = o.up ?? 1, sp = o.speed ?? 1, fl = this.floor(x, z);
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, e = this.rnd() * 1.3 - 0.15, s = this.r(1.8, 6.6) * Math.sqrt(size + 0.12) * sp, cs = Math.cos(e);
      let vx = Math.cos(a) * cs * s, vy = Math.sin(e) * s * up + 0.6, vz = Math.sin(a) * cs * s;
      if (dir) { const k = s * 0.8; vx += dir[0] * k; vy += dir[1] * k; vz += dir[2] * k; }
      this.puff(o.kind ?? P.powder, x + vx * 0.03, y + vy * 0.03, z + vz * 0.03, vx, vy, vz, this.r(0.26, 0.56) * (0.8 + Math.min(size, 2) * 0.22) * (o.life ?? 1), this.r(0.10, 0.24) * (0.5 + size), this.r(0.45, 0.95) * (0.5 + size * 0.8), { c, a: this.r(0.5, 0.9), drag: this.r(2.2, 4.2), pull: o.pull ?? 4, floor: fl });
    }
    const m = Math.round((o.lumps ?? 4 + size * 7) * 1.5 * d);
    for (let i = 0; i < m; i++) {
      const a = this.rnd() * TAU, s = this.r(1.5, 6.5) * Math.sqrt(size + 0.2) * sp;
      let vx = Math.cos(a) * s, vy = this.r(1.4, 6) * Math.sqrt(size + 0.2), vz = Math.sin(a) * s;
      if (dir) { vx += dir[0] * s * 0.7; vy += dir[1] * s * 0.5; vz += dir[2] * s * 0.7; }
      this.bit(this.lump, C.snow, x, y, z, vx, vy, vz, this.r(0.05, 0.16) * (0.6 + size * 0.75), this.r(1.6, 3.4));
    }
    const g = Math.round((o.glints ?? 3 + size * 5) * d);
    for (let i = 0; i < g; i++) { const a = this.rnd() * TAU, s = this.r(0.6, 4) * Math.sqrt(size + 0.2); this.dot(S.crystal, x, y, z, Math.cos(a) * s, this.r(0.8, 4), Math.sin(a) * s, this.r(0.5, 1.5), 0.05, 0.02, [2.6, 2.4, 2.1], { drag: 1.6, pull: 2.4, swirl: 2, a: this.r(0.3, 1), floor: fl }); }
  }

  // Dust rolling outwards along the ground from something heavy.
  ring_(x, y, z, r, o = {}) {
    const n = Math.round((o.n ?? 14 + r * 5) * 0.6 * this.dens), c = o.c || WHITE;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.rnd() * 0.4, s = this.r(3.2, 6.4) * Math.sqrt(r) * (o.speed ?? 1), px = x + Math.cos(a) * r * 0.5, pz = z + Math.sin(a) * r * 0.5;
      this.puff(o.kind ?? P.powder, px, y + 0.25, pz, Math.cos(a) * s, this.r(0.2, 1.1), Math.sin(a) * s, this.r(0.4, 0.8) * (0.75 + r * 0.08), 0.22 + r * 0.08, 0.6 + r * this.r(0.18, 0.34), { c, a: this.r(0.4, 0.75), drag: this.r(1.5, 2.6), pull: 1.6 });
      if (c === WHITE && o.kind === undefined) for (let j = 0; j < 2; j++) { const w = s * this.r(0.5, 1.15), b = a + this.r(-0.3, 0.3); this.bit(this.lump, C.snow, x + Math.cos(b) * r * 0.6, y + 0.2, z + Math.sin(b) * r * 0.6, Math.cos(b) * w, this.r(0.8, 2.8) * Math.sqrt(r + 0.3), Math.sin(b) * w, this.r(0.02, 0.07) * (0.7 + r * 0.35), this.r(1.2, 2.4)); }
    }
  }

  sparks(x, y, z, n, c, o = {}) {
    n = Math.round(n * this.dens);
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, e = Math.acos(this.rnd() * 1.6 - 0.6), s = this.r(0.3, 1) * (o.speed ?? 9);
      this.dot(o.kind ?? S.spark, x, y, z, Math.cos(a) * Math.sin(e) * s + (o.dir ? o.dir[0] * s : 0), Math.cos(e) * s + (o.dir ? o.dir[1] * s : 0), Math.sin(a) * Math.sin(e) * s + (o.dir ? o.dir[2] * s : 0), this.r(0.35, 1.2) * (o.life ?? 1), this.r(0.6, 1.3) * (o.size ?? 0.035), 0.008, c, { drag: o.drag ?? 1, pull: o.pull ?? 9, swirl: o.swirl ?? 0 });
    }
  }

  chips(x, y, z, n, c, o = {}) {
    n = Math.round(n * this.dens);
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * TAU, s = this.r(1, 5) * (o.speed ?? 1);
      this.bit(this.chip, o.kind ?? C.chip, x + this.r(-0.2, 0.2), y + this.r(-0.2, 0.2), z + this.r(-0.2, 0.2), Math.cos(a) * s + (o.dir ? o.dir[0] * 3 : 0), this.r(1, 5.5) * (o.up ?? 1), Math.sin(a) * s + (o.dir ? o.dir[2] * 3 : 0), this.r(0.06, 0.2) * (o.size ?? 1), this.r(1.6, 3.6), c);
    }
  }

  update(now) {
    this.now = now; this.u.uNow.value = now;
    for (const r of this.rings) r.flush(now);
  }
  clear() { for (const r of this.rings) r.clear(); this.hots.length = 0; }
  // After time has run backwards: forgets what has not happened yet.
  after(now) { for (const r of this.rings) { const d = r.d; for (let o = 0; o < d.length; o += 20) if (d[o + 3] > now) d[o + 3] = -1e6; r.lo = 0; r.hi = r.n - 1; r.until = Math.min(r.until, now + 8); } }
}

export const WHITE = [0.90, 0.93, 0.99];
const ONE = [1, 1, 1];
export const tileOf = (n) => TILES.indexOf(n);
