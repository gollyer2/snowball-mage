// What a snowball does where it lands, drawn large: waves of snow that run over the ground, fronts of light, glowing
// ground, crystals that shoot up and break, a snowflake that closes over a whole house, the tail of a comet. Every
// piece moves by itself on the graphics card; the processor only says where and when it began.
import * as THREE from 'three';
import { clamp01, smooth, TAU } from '../core/util.js';
import { heightAt, LAKE } from '../world/height.js';
import { HEAD, ICE, LIGHT, mat, SNOW } from './glsl.js';
import { Ring } from './particles.js';
import { fern, slots, TURN } from './shell.js';
import { HEIGHT } from './terrain.js';

export const WAVE = { snow: 0, fire: 1, ice: 2, violet: 3 };
export const FRONT = { fire: 0, frost: 1, violet: 2, air: 3, blue: 4 };
export const GLOW = { coals: 0, cracks: 1, spiral: 2, frost: 3, pool: 4 };
export const CRYSTAL = { ice: 0, snow: 1, ember: 2, violet: 3, moon: 4 };

const ADD = { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }, LEVEL = LAKE.level.toFixed(2);
const HIDE = 'gl_Position=vec4(2.,2.,2.,1.); return;';
// A cut through a breaking wave: how far out, how high. From its back foot over the crest and the lip to its front foot.
const CUT = [[-3.6, -0.12], [-2.7, 0.05], [-2.0, 0.2], [-1.4, 0.42], [-0.95, 0.66], [-0.55, 0.87], [-0.22, 0.99], [0.04, 0.97], [0.22, 0.84], [0.27, 0.66], [0.2, 0.46], [0.18, 0.26], [0.3, 0.08], [0.55, -0.12]];
const vecs = (l) => `vec2[${l.length}](${l.map((p) => `vec2(${p[0].toFixed(3)},${p[1].toFixed(3)})`).join(',')})`;

// Where a point of the closing snowflake is: q along an arm and across it (on the angles of the ball it came from).
// Up to its rim it lies on the ground, beyond that it stands up and bends over until the tips meet.
const DOME = /* glsl */ `
vec3 dome(vec2 q, float R, float F, vec3 ra, vec3 si, out vec2 foot, out vec3 up){
  float k=2.5708*R/PI, S=q.x*k, lat=q.y*k, w=max(S-R,0.), a0=F*PI*.5, kap=max(F,.012)/R, x=min(S,R), y=0., a=0.;
  if(w>0.){ a=a0+kap*w; x=R+(sin(a)-sin(a0))/kap; y=(cos(a0)-cos(a))/kap; }
  float be=lat/max(abs(x),R*.16), b=smoothstep(0.,R*.5,w)*F; vec3 p=mix(ra*x+si*lat,(ra*cos(be)+si*sin(be))*x,b);
  foot=(ra*min(S,R)+si*lat).xz; up=ra*-sin(a)+vec3(0.,cos(a),0.); p.y=y; return p; }`;

export class Blast {
  constructor(engine, vol, uH, H) {
    this.H = H; this.now = 0; this.quality = 1; this.waves = []; this.fronts = []; this.glows = []; this.flakes = []; this.tails = []; this.spots = []; this.ribbons = [];
    const P = engine.post.u, U0 = { uVolT: { value: vol }, uH, uDepth: P.uDepth, uZ: P.uZ, uNow: { value: 0 } }; this.u = U0;
    const mesh = (g, m, scene, order) => { const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = order; q.visible = false; scene.add(q); return q; };
    const Z = 'float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r, z=uZ.x*uZ.y/(uZ.y-d*(uZ.y-uZ.x));';

    // ------------------------------------------------------------------ waves of snow: w0 x, z, how far out, height · w1 kind, seed, age, width · w2 light in it, strength
    {
      const N = 320, n = CUT.length, g = new THREE.InstancedBufferGeometry(), pos = [], ix = [];
      for (let i = 0; i <= N; i++) for (let j = 0; j < n; j++) pos.push(i / N, j, 0);
      for (let i = 0; i < N; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n; ix.push(a, a + 1, b, a + 1, b + 1, b); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); this.w = slots(g, 3, 7);
      const vs = /* glsl */ `${HEAD}${HEIGHT} uniform highp sampler3D uVolT; attribute vec4 s0,s1,s2; varying vec3 vP,vN; varying vec4 vK; varying float vU; flat varying vec4 vC; const vec2 PF[${n}]=${vecs(CUT)};
        float ridge(vec2 d,float rf,float s,float f){ float a=nz(d*2.3+s*7.3), b=nz(d*rf*.42+s*3.7), c=nz(d*rf*1.15-s*5.1); return (.80+.30*a+.28*b+.15*c)*smoothstep(f*1.5-.62,f*1.5-.12,.62+a*.22+b*.34+c*.16); } // falls to heaps as it dies
        void main(){ float a=position.x*2.*PI, rf=s0.z, seed=s1.y, f=s1.z; vec2 d=vec2(cos(a),sin(a)), t=vec2(-d.y,d.x); int i=int(position.y+.5); vec2 q=PF[i], q0=PF[max(i-1,0)], q1=PF[min(i+1,${n - 1})];
          float e=.5/max(rf,1.), h=ridge(d,rf,seed,f), hl=ridge(normalize(d-t*e),rf,seed,f), hr=ridge(normalize(d+t*e),rf,seed,f), R=rf*(1.+.05*nz(d*2.9+seed*11.)+.025*nz(d*6.1+seed*2.));
          float k=s0.w*mix(.16,1.,smoothstep(1.5,9.,distance(s0.xy+d*R,uCam.xz))), up=h*k, lay=smoothstep(.04,.32,up), wd=s1.w*(.5+.5*h); vU=up; vec2 xz=s0.xy+d*max(R+q.x*wd,R*.03); vec3 G=ground(xz);
          vec2 t1=vec2((q1.x-q0.x)*wd,(q1.y-q0.y)*up), n2=normalize(vec2(-t1.y,t1.x)+vec2(0.,1e-4)); vP=vec3(xz.x,max(G.x,${LEVEL})+mix(-.20,.06,lay*smoothstep(.0,.30,h))+q.y*up,xz.y);
          vN=normalize(vec3(d.x*n2.x,n2.y,d.y*n2.x)-vec3(t.x,0.,t.y)*(hr-hl)*k/(2.*e*max(R,.5))*q.y*sat(n2.y)-vec3(G.y,0.,G.z)*n2.y*.8); vec3 bp=vP*s2.x+seed; float bb=(textureLod(uVolT,bp,0.).g-.5)*1.15+(textureLod(uVolT,bp*2.3+.4,0.).g-.5)*.45; vP+=vN*vec3(1.,.75,1.)*bb*k*min(h,1.)*smoothstep(-.1,.3,q.y); vP.y-=smoothstep(.55,1.,f)*(.12+.42*k); vK=vec4(q.y,position.y,h,s2.x); vC=vec4(s1.x,seed,f,s2.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
      const m = mat({ uniforms: U0, vs, side: THREE.DoubleSide, fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE} uniform highp sampler3D uVolT; varying vec3 vP,vN; varying vec4 vK; varying float vU; flat varying vec4 vC;
        void main(){ vec3 V=normalize(uCam-vP), N=normalize(vN); int k=int(vC.x+.5); float tall=smoothstep(.10,.55,vU); float y=vK.x, hot=vC.w, fr=smoothstep(6.5,9.5,vK.y); // fr: the steep side
          vec3 p=vP*vK.w+vC.y, e=vec3(.035,0.,0.); vec4 n=textureLod(uVolT,p,0.), m=textureLod(uVolT,vP*.23-vC.y,0.); vec3 g=vec3(textureLod(uVolT,p+e.xyy,0.).g,textureLod(uVolT,p+e.yxy,0.).g,textureLod(uVolT,p+e.yyx,0.).g)-n.g; N=normalize(N-(g-N*dot(g,N))*mix(1.2,4.2,tall));
          vec3 p2=vP*2.3+vC.y; float n2=textureLod(uVolT,p2,0.).b; vec3 g2=vec3(textureLod(uVolT,p2+e.xyy,0.).b,textureLod(uVolT,p2+e.yxy,0.).b,textureLod(uVolT,p2+e.yyx,0.).b)-n2; N=normalize(N-(g2-N*dot(g2,N))*1.9*tall*smoothstep(48.,9.,distance(uCam,vP)));
          float close=smoothstep(5.5,2.2,distance(uCam,vP)), die=max(smoothstep(.50,1.,vC.z),close*.66); if(mix(n.g*.6+n2*.4,n.g*.85+n2*.15,close)<max(vK.y<6.?smoothstep(.42,.02,y)*.66:0.,die*.92)) discard; // its back crumbles away, and in the end all of it
          float sh=sunAt(vP+normalize(vN)*(.10+.05*vC.w)+uSun*.22,N), ao=mix(1.,mix(.50,1.,smoothstep(.05,.8,y)),fr)*(.62+.38*smoothstep(.25,.62,n.g)), nv=sat(dot(N,V)); vec3 c;
          if(k==2){ float cl=smoothstep(.44,.66,m.r*.5+n.g*.3+fr*.22); c=mix(snowLit(vec3(.86,.92,.98),N,V,vP,ao,sh,.4),iceLit(normalize(N+(n.rgb-.5)*.5),V,vP,.75,smoothstep(.55,.72,n.b)*.6,0.,.12,sh)*mix(1.,ao,.6),cl); c+=vec3(.30,.85,1.35)*hot*(.05+1.1*smoothstep(.55,.85,n.b)*y)*(.35+cl); }
          else c=snowLit(vec3(.89,.92,.98),N,V,vP,ao,sh,.35); c*=mix(vec3(1.),vec3(.70,.77,.92),smoothstep(.2,.95,dot(N,uSun))*sh);
          c+=uSunCol*vec3(1.,.84,.74)*pow(sat(dot(-V,uSun)),3.)*smoothstep(.55,1.,y)*.45*sh; // the sun shines through the crest
          float vein=smoothstep(.50,.78,n.g*.62+m.g*.30+(1.-y)*.22); if(k==1) c+=mix(vec3(1.,.16,.015),vec3(1.,.55,.16),vein)*hot*(.10+2.9*vein*vein); if(k==3) c+=mix(vec3(.26,.10,1.),vec3(.72,.55,1.),vein)*hot*(.10+2.3*vein*vein);
          gl_FragColor=vec4(fogged(c,vP),1.); }` });
      this.wm = mesh(g, m, engine.main, 2); this.ws = mesh(g, mat({ uniforms: U0, vs, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } }), engine.shadows, 0);
    }

    // ------------------------------------------------------------------ lumps and glitter that fly off the crests. uA x, z, from, how far · uB height, seconds, age, seed · uC kind, size, light · uN where each wave's share begins
    {
      const g = new THREE.InstancedBufferGeometry(), src = new THREE.IcosahedronGeometry(1, 1).attributes.position, pos = [], ix = [], seen = new Map();
      for (let i = 0; i < src.count; i++) { const v = [src.getX(i), src.getY(i), src.getZ(i)], k = v.map((q) => q.toFixed(3)).join(); if (!seen.has(k)) { seen.set(k, pos.length / 3); pos.push(...v); } ix.push(seen.get(k)); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.instanceCount = 0; this.l = g;
      const four = () => ({ value: Array.from({ length: 7 }, () => new THREE.Vector4()) }), uni = (this.lu = { ...U0, uA: four(), uB: four(), uC: four(), uN: { value: new Array(8).fill(1e9) } });
      const vs = (shade) => /* glsl */ `${HEAD}${HEIGHT}${TURN} uniform vec4 uA[7],uB[7],uC[7]; uniform float uN[8]; uniform highp sampler3D uVolT; varying vec3 vP,vL,vN; flat varying vec4 vK; float low(vec2 q){ return max(ground(q).x,${LEVEL}); }
        void main(){ float id=float(gl_InstanceID); int k=0; for(int i=1;i<7;i++) if(id>=uN[i]) k=i; id-=uN[k]; vec4 A=uA[k],B=uB[k],C=uC[k]; vec3 r=h33(vec3(id,B.w*91.,3.)), q=h33(vec3(id,B.w*37.,11.)), w=h33(vec3(id,B.w*53.,29.)); bool dust=w.x<.42;
          float f=.015+.74*pow(r.x,1.2), t=B.z-f*B.y; if(t<0.${shade ? '||dust' : ''}){ ${HIDE} } float p=1.-f, R=A.z+(A.w-A.z)*(1.-pow(p,2.1)), h=B.x*smoothstep(0.,.09,f)*pow(p,.75), v=(A.w-A.z)*2.1*pow(p,1.1)/B.y;
          float a=r.y*2.*PI, o=v*(.42+.72*r.z), up=(.5+q.x*q.x*4.4)*sqrt(h*2.2+.10), G=dust?3.6:11., s=dust?(.010+.016*q.y):C.y*(.03+.19*q.y*q.y*q.y)*(.55+.55*min(h,2.5)); if(dust){ up*=.8; o*=.62; }
          vec2 d=vec2(cos(a),sin(a)), x=A.xy+d*(R+(w.y-.7)*h*.8); float y=max(lowAt(x),${LEVEL})+h*(.35+.62*w.z), tl=(up+sqrt(up*up+2.*G*h*.7))/G; for(int i=0;i<2;i++) tl=(up+sqrt(max(up*up+2.*G*(y-max(lowAt(x+d*o*tl),${LEVEL})),0.)))/G;
          float m=min(t,tl), e=max(t-tl,0.), roll=dust?0.:o*.16*(1.-exp(-e*7.)); vec2 xz=x+d*(o*m+roll); vec3 c=vec3(xz.x,y+up*m-.5*G*m*m,xz.y); if(e>0.) c.y=low(xz)+s*.25;
          s*=smoothstep(0.,.05,t)*(1.-smoothstep(B.y+.7,B.y+1.65,B.z)); if(dust) s*=1.-smoothstep(0.,.5,e); s*=smoothstep(.35,1.6,distance(c,uCam)); if(s<=1e-4){ ${HIDE} }
          vec3 j=position*(.40+1.15*textureLod(uVolT,position*.24+w*3.,0.).g)*(.8+.4*w), ax=normalize(w-.5+1e-3); float an=(m*(4.+9.*q.z)/(1.+s*3.)+roll/max(s,.05)*.5)*(dust?1.6:1.); vec3 l=turn(ax,an,j)*s; vN=turn(ax,an,position); vP=c+l; vL=position*s*3.+w*9.; vK=vec4(C.x,dust?1.:0.,q.z,C.z*(1.-smoothstep(0.,B.y,B.z))); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
      const m = mat({ uniforms: uni, vs: vs(false), fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE} uniform highp sampler3D uVolT; varying vec3 vP,vL,vN; flat varying vec4 vK;
        void main(){ vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; if(vK.y<.5) N=normalize(N*.12+normalize(vN)); int k=int(vK.x+.5); float sh=sunAt(vP,N); vec3 c;
          if(vK.y>.5){ float tw=pow(abs(sin(uTime*(3.+vK.z*6.)+vK.z*50.)),8.); c=vec3(.9,.95,1.)*(skyLight(N)*1.2+uSunCol*sh*(.5+4.*tw)); }
          else { vec4 n=textureLod(uVolT,vL*.55,0.); N=normalize(N+(n.rgb-.5)*1.1+(textureLod(uVolT,vL*2.1,0.).rgb-.5)*.5); c=k==2&&vK.z>.45?iceLit(N,V,vP,.22,smoothstep(.5,.7,n.b)*.6,0.,.1,sh):snowLit(vec3(.88,.92,.98),N,V,vP,.92,sh,.3)*mix(vec3(1.),vec3(.70,.77,.92),smoothstep(.2,.95,dot(N,uSun))*sh); }
          c+=(k==1?vec3(1.,.34,.05):k==3?vec3(.42,.20,1.):k==2?vec3(.10,.35,.6):vec3(0.))*vK.w*.35; gl_FragColor=vec4(fogged(c,vP),1.); }` });
      this.lm = mesh(g, m, engine.main, 2); this.ls = mesh(g, mat({ uniforms: uni, vs: vs(true), fs: 'void main(){}', extra: { colorWrite: false } }), engine.shadows, 0);
    }

    // ------------------------------------------------------------------ fronts of light: s0 middle, radius · s1 kind, seed, age, strength
    {
      const s = new THREE.SphereGeometry(1, 72, 40), g = new THREE.InstancedBufferGeometry(); g.index = s.index; g.setAttribute('position', s.attributes.position); this.f = slots(g, 2, 10);
      this.fm = mesh(g, mat({
        uniforms: U0, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: ADD,
        vs: /* glsl */ `${HEAD} attribute vec4 s0,s1; varying vec3 vP,vN; varying float vZ; flat varying vec4 vK; void main(){ float w=nz(position.xz*2.1+position.y*1.7+s1.y*9.)+.5*nz(position.zy*4.3+s1.y*5.); vN=position; vP=s0.xyz+position*s0.w*(1.+.02*w); vK=vec4(s1.xyz,s1.w); vec4 v=viewMatrix*vec4(vP,1.); vZ=-v.z; gl_Position=projectionMatrix*v; }`,
        fs: /* glsl */ `${HEAD} uniform highp sampler3D uVolT; uniform vec2 uZ; uniform highp sampler2D uDepth; varying vec3 vP,vN; varying float vZ; flat varying vec4 vK;
          void main(){ ${Z} float gap=z-vZ; if(gap<0.) discard; int k=int(vK.x+.5); float f=vK.z; vec3 V=normalize(uCam-vP), N=normalize(vN); float nv=min(abs(dot(N,V)),1.), rim=pow(1.-nv,k==3?5.:3.2), line=exp(-gap*(k==3?2.2:1.5));
            vec4 n=textureLod(uVolT,N*.62+vK.y*3.+vec3(0.,-f*.12,0.),0.), m=textureLod(uVolT,N*1.7-vK.y,0.); float w=n.g*.6+m.b*.4, tear=smoothstep(f*1.05-.18,f*1.05+.10,w), i=(rim*(.55+1.3*w)+line*(.7+w))*tear;
            vec3 c=k==0?mix(vec3(1.,.13,.01),mix(vec3(1.,.38,.06),vec3(1.,.90,.70),smoothstep(.7,1.6,i)),smoothstep(.05,.7,i)):k==1?mix(vec3(.10,.42,.95),vec3(.80,.97,1.),smoothstep(.2,1.2,i)):k==2?mix(vec3(.26,.08,1.),vec3(.86,.78,1.),smoothstep(.3,1.3,i)):k==4?mix(vec3(.02,.15,1.),vec3(.65,.95,1.),smoothstep(.3,1.3,i)):vec3(.86,.93,1.);
            gl_FragColor=vec4(c*i*vK.w,0.); }`,
      }), engine.over, 14);
    }

    // ------------------------------------------------------------------ light on the ground: s0 middle, radius · s1 kind, seed, age (s), life · s2 colour, strength · s3 half height, turn, front
    {
      const b = new THREE.BoxGeometry(2, 2, 2), g = new THREE.InstancedBufferGeometry(); g.index = b.index; g.setAttribute('position', b.attributes.position); this.g = slots(g, 4, 44);
      this.gm = mesh(g, mat({
        uniforms: U0, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide, blending: THREE.CustomBlending, extra: ADD,
        vs: /* glsl */ `${HEAD} attribute vec4 s0,s1,s2,s3; varying vec3 vP; varying float vZ; flat varying vec4 vA,vB,vC,vD; void main(){ vP=s0.xyz+position*vec3(s0.w,s3.x,s0.w)*1.03; vA=s0; vB=s1; vC=s2; vD=s3; vec4 v=viewMatrix*vec4(vP,1.); vZ=-v.z; gl_Position=projectionMatrix*v; }`,
        fs: /* glsl */ `${HEAD}${LIGHT}${HEIGHT} uniform highp sampler3D uVolT; uniform vec2 uZ; uniform highp sampler2D uDepth; varying vec3 vP; varying float vZ; flat varying vec4 vA,vB,vC,vD; float px;
          vec2 cell(vec2 p){ vec2 i=floor(p), f=p-i; float a=9.,b=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), q=o+h33(vec3(i+o,vB.y*9.)).xy-f; float d=dot(q,q); if(d<a){ b=a; a=d; } else if(d<b) b=d; } return vec2(sqrt(a),sqrt(b)); }
          float zig(float x,float s){ float i=floor(x), f=x-i; return mix(h21(vec2(i,s)),h21(vec2(i+1.,s)),f)*2.-1.; }
          // Cracks as they run from a blow. near: metres to the closest one · along: 0 in the middle … 1 at its end · chord: metres to the closest one across, between two of them
          void crack(vec2 o,float r,float n,float s,float fq,out float near,out float along,out float chord){ float a=(atan(o.y,o.x)+vD.y)*n/(2.*PI), unit=2.*PI/n*r, amp=min(.30,(.5+r*.03)/unit), base=floor(a), lo=-99., hi=99., il=0.; near=99.; along=2.;
            for(int i=-1;i<=2;i++){ float id=base+float(i), c=mod(id+n*2.,n), h=h21(vec2(c,s+31.)), p=id+(h21(vec2(c,s+17.))-.5)*.40+(zig(r*fq+h*40.,c+s)*.7+zig(r*fq*3.1+h*11.,c+s+50.)*.3)*amp, d=abs(a-p)*unit; if(d<near){ near=d; along=r/vA.w/mix(.42,1.,h); } if(p<=a&&p>lo){ lo=p; il=c; } if(p>a) hi=min(hi,p); }
            float w=hi-lo, u=(a-lo)/max(w,1e-3), rc=r*cos((u-.5)*w*2.*PI/n), lr=log2(max(rc,.05))*1.45+h21(vec2(il,s+51.)), k=floor(lr+.5); chord=h21(vec2(il,k+s*3.))<.55?abs(lr-k)*rc*.478:99.; }
          void main(){ ${Z} vec3 S=uCam+(vP-uCam)*(z/vZ); vec2 o=S.xz-vA.xz; float r=length(o), R=vA.w; if(r>R) discard; float h=S.y-max(ground(S.xz).x,${LEVEL}); if(h<-1.2||h>1.4) discard;
            vec3 up=normalize(cross(dFdx(S),dFdy(S))); px=clamp(z*.0012/max(abs(dot(up,normalize(vP-uCam))),.10),.004,.6); int k=int(vB.x+.5); float t=vB.z, T=vB.w, f=t/T, u=r/R, a=0., dark=0.; vec3 c=vC.rgb;
            float lay=smoothstep(1.4,.7,abs(h))*smoothstep(.10,.32,abs(up.y));
            if(k==0){ // coals: plates of ash with fire in the gaps, going out from the rim inwards, quickly at first and then for a long time
              f=.66*(1.-exp(-t/(T*.13)))+f*f*.52;
              vec4 n=textureLod(uVolT,vec3(S.x*.11,vB.y,S.z*.11),0.), m=textureLod(uVolT,vec3(S.x*.37,vB.y*2.,S.z*.37),0.); vec2 q=cell(S.xz*1.15+vec2(n.r,m.r)*1.4); float gap=q.y-q.x, heat=1.18-u*1.05-f*1.15+(n.g-.55)*.9+(m.b-.5)*.35, br=.86+.14*sin(uTime*(3.+4.*n.g)+S.x*2.+S.z*1.7);
              float vein=smoothstep(.30,.02,gap), body=smoothstep(.35,1.05,heat); float i=sat(heat)*(vein*1.35+body*body*1.1+.10)*br; c=mix(vec3(.75,.03,.0),mix(vec3(1.,.24,.02),vec3(1.,.78,.36),smoothstep(.75,1.6,i)),smoothstep(.05,.7,i))*vC.rgb; a=i*i*2.6+i*.35; dark=smoothstep(-.15,.45,heat+f*.6)*.78*smoothstep(1.,.86,u)*smoothstep(1.,.65,f); }
            else if(k==1){ // cracks of light that race outwards, fork and go out
              float n1,l1,c1,n2,l2,c2, go=vD.z*1.07, fq=.85*clamp(7./R,.32,1.8), w0=(.03+R*.0072)*(T>20.?.5:1.); crack(o,r,9.,vB.y*13.,fq,n1,l1,c1); crack(o,r,23.,vB.y*29.+3.,fq*1.7,n2,l2,c2); float on=smoothstep(go,go-.07,u)*smoothstep(.09,.26,u), head=smoothstep(.14,.0,abs(u-go));
              float W1=w0*max(1.-l1,0.), W2=w0*.5*max(1.-l2*1.2,0.)*smoothstep(.06,.25,u), W3=w0*.42*smoothstep(.62,.15,u), s1=step(l1,1.), s2=step(l2,.83), s3=step(u,.6);
              float core=max(smoothstep(W1+px,W1*.35,n1)*s1,max(smoothstep(W2+px,W2*.3,n2)*s2*.8,smoothstep(W3+px,W3*.3,c1)*s3*.75)), halo=exp(-n1*(3.5+9.*l1))*s1*(1.-l1)*.55+exp(-n2*8.)*s2*.14+exp(-c1*7.)*s3*.18;
              dark=on*.92*smoothstep(1.,.30,f)*max(smoothstep(W1*2.4+px*2.,W1,n1)*s1,max(smoothstep(W2*2.4+px*2.,W2,n2)*s2*.75,smoothstep(W3*2.4+px*2.,W3,c1)*s3*.75)); a=on*(core*(1.5+2.6*head)+halo*(.45+1.2*head))+exp(-r*1.3)*.5; float pk=max(c.r,max(c.g,c.b)); c=mix(c,mix(c,vec3(pk),.55),sat(core*(.35+head))*(T>20.?.12:1.)); }
            else if(k==2){ // threads that wind inwards
              float an=atan(o.y,o.x), sp=an*3.+log(max(u,.02))*5.2+t*(3.+f*7.), l=abs(fract(sp/(2.*PI))-.5)*2.; float n=nz(vec2(sp*.6,log(max(u,.02))*7.+t*5.))*.5+.5; a=smoothstep(.72,1.,l)*(.35+n)*smoothstep(1.,.75,u)*smoothstep(.02,.16,u)*(1.+2.4*(1.-u)); }
            else if(k==3){ // the edge of a frost that spreads, with needles before it and glitter behind
              float an=atan(o.y,o.x), go=vD.z, nd=pow(abs(sin(an*18.+nz(vec2(an*3.,vB.y*9.))*3.)),6.), e=u-go-(.03+.05*nd)*(nz(vec2(an*9.,vB.y*5.))*.5+.7); float fr=exp(-abs(e)*R*2.4)*1.5+exp(-abs(e)*R*.55)*.30; float be=smoothstep(.0,-.35,e)*0.+smoothstep(.02,-.02,e); vec3 q=h33(floor(vec3(S.xz*16.,vB.y*7.))); a=fr+be*(exp(-(go-u)*5.)*.16+step(.985,q.x)*pow(abs(sin(uTime*(2.+q.y*4.)+q.z*6.)),12.)*1.6); a*=smoothstep(1.,.93,u); c=mix(c,vec3(1.),smoothstep(.7,1.8,a)*.6); dark=be*.34*smoothstep(1.,.93,u)*smoothstep(1.,.4,f); }
            else if(k==5){ // light that has gone through clear ice: threads of it round the shadow, split into colours. Here s1 holds the ball's radius, s2 its middle, s1.w and s3.yzw how it is turned
              vec3 Pb=S-vC.xyz; float al=-dot(Pb,uSun), rb=vB.z; vec3 Q=(Pb+uSun*al)/rb; float rho=length(Q); vec4 q4=vec4(vB.w,vD.yzw); vec3 w=Q*.85-uSun*.85, th=vec3(0.), e=Q/max(rho,.05)*.013*(.5+rho);
              for(int i=0;i<3;i++){ vec3 l=w-e*(float(i)-1.); l+=2.*cross(q4.xyz,cross(q4.xyz,l)-q4.w*l); float n0=textureLod(uVolT,l*.40+vB.y*5.,0.).r+(textureLod(uVolT,l*1.1+vB.y,0.).r-.5)*.34, m0=textureLod(uVolT,l*.8-vB.y*3.,0.).g, v0=1.-abs(n0-.5)*8.; th[i]=pow(sat(v0),5.)*(.35+2.2*m0*m0)+pow(sat(v0*.6+.3),3.)*.10; }
              float inn=smoothstep(1.02,.80,rho), out_=smoothstep(1.92,1.02,rho)*smoothstep(.94,1.04,rho); c=(th*vec3(.80,.94,1.)*(inn*1.05+out_*.50)+vec3(.30,.62,.85)*inn*(.10+.45*smoothstep(.75,.0,rho)))*uSunCol*.50; a=smoothstep(0.,1.,al)*smoothstep(1.,.9,u)*sunQuick(S+uSun*(al+rb*1.4)); } // only where the sun would shine without the ball
            else { a=pow(1.-u,2.2); }
            a*=lay*vC.w; gl_FragColor=vec4(c*a,sat(dark)*lay*min(vC.w*1.6,1.)); }`,
      }), engine.over, 4);
    }

    // ------------------------------------------------------------------ crystals. a0 its foot, birth · a1 which way it flies, life · a2 half its length along its axis, thickness · a3 seconds to grow, seconds it stands, seed, kind · a4 light, spin, -, when it lands
    {
      const r0 = [[-1, 0], [-0.82, 0.62], [0.36, 1], [1, 0]], pos = [], mark = [], ix = []; // foot, broken end, shoulder, tip; mark: which edge, which ring
      r0.forEach(([y, r], j) => { for (let i = 0; i <= 6; i++) { const a = (i / 6) * TAU, m = 1 + 0.2 * Math.sin((i % 6) * 2.4 + 0.7); pos.push(Math.cos(a) * r * m, y, Math.sin(a) * r * m); mark.push(i, j, 0); } });
      for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) { const a = j * 7 + i, b = a + 1; ix.push(a, a + 7, b, b, a + 7, b + 7); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(mark, 3)); g.setIndex(ix);
      const vs = /* glsl */ `${HEAD}${TURN} uniform float uNow; attribute vec4 a0,a1,a2,a3,a4; varying vec3 vP,vS,vL; varying vec2 vE; flat varying vec2 vKi;
        void main(){ float t=uNow-a0.w; if(t<0.||t>a1.w){ ${HIDE} } float L=length(a2.xyz)+1e-4, T=max(t-a3.y,0.), tl=a4.w, TT=min(T,tl), b=1.; vec3 A=a2.xyz/L; if(a3.x>0.){ b=clamp(t/a3.x,0.,1.); b=1.+2.7*pow(b-1.,3.)+1.7*pow(b-1.,2.); }
          float sd=a3.z; vec3 q=position; if(normal.y>2.5) q.xz+=(vec2(fract(sd*23.),fract(sd*31.))-.5)*1.1; else if(normal.y>1.5) q.y+=(fract(sd*17.)-.5)*.6; q.z*=mix(a3.x>0.?.72:.36,1.,fract(sd*5.3)); // no two alike
          vec3 X=normalize(cross(abs(A.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),A)), Z=cross(A,X), c=a0.xyz+A*L*b, l=A*q.y*L*b+(X*q.x+Z*q.z)*a2.w*min(1.,b*1.3); float end=smoothstep(a1.w-(a1.w>20.?9.:1.2),a1.w-.05,t);
          if(T>0.){ vec3 ax=normalize(h31(a3.z*91.)-.5); float an=TT*(1.5+5.*fract(a3.z*7.))*a4.y; l=turn(ax,an,l); vec3 B=turn(ax,an,A); float lay=smoothstep(tl-.26,tl+.03,T); if(lay>0.){ vec3 F=normalize(vec3(B.x,B.y*.08,B.z)+1e-4), rx=cross(B,F); float s=length(rx); if(s>1e-3) l=turn(rx/s,asin(min(s,1.))*lay,l); }
            c+=a1.xyz*TT-vec3(0.,6.5*TT*TT,0.); c.y-=end*a2.w*2.4; } else c-=A*end*L*2.1;
          float near=smoothstep(.5,2.6,distance(c,uCam)); vP=c+l*mix(.2,1.,near); vS=vec3(position.y*.5+.5,a3.z,a4.x*(exp(-t*1.5)*.9+.1)*(a1.w>20.?1.-.95*smoothstep(.1,.85,t/a1.w):1.)+(a3.x>0.?max(1.-t/(a3.x*2.5),0.)*1.6:0.)); vKi=vec2(a3.w,a2.w); vL=vec3(q.x*a2.w,q.y*L,q.z*a2.w)+sd*9.; vE=normal.xy; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
      this.c = new Ring(2600, g, mat({ uniforms: U0, vs, side: THREE.DoubleSide, fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE} uniform highp sampler3D uVolT; varying vec3 vP,vS,vL; varying vec2 vE; flat varying vec2 vKi;
        void main(){ vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; int k=int(vKi.x+.5); float y=vS.x, sh=sunAt(vP,N); vec4 n=textureLod(uVolT,vL*.9,0.), m=textureLod(uVolT,vL*2.6+.37,0.); vec2 w=fwidth(vE); vec3 c;
          float edge=max(smoothstep(.07+w.x*1.2,.015,abs(fract(vE.x+.5)-.5)),smoothstep(.06+w.y*1.2,.01,min(abs(vE.y-1.),abs(vE.y-2.)))); vec3 g=k==2?vec3(1.5,.52,.12):k==3?vec3(.72,.45,1.6):k==4?vec3(.9,1.05,1.5):vec3(.42,.92,1.4);
          if(k==1||k==4){ N=normalize(N+(m.rgb-.5)*.6); c=snowLit(k==4?vec3(.60,.64,.74)*(.7+.5*n.g):vec3(.88,.91,.97),N,V,vP,1.,sh,.3); }
          else { N=normalize(N+(m.rgb-.5)*.11); c=iceLit(N,V,vP,clamp(vKi.y*2.3,.12,1.3),smoothstep(.56,.74,n.b)*.7+smoothstep(.05,.0,abs(m.g-.5))*.18,edge,smoothstep(.30,.0,y+(n.r-.5)*.3)*.6,sh); if(k!=0) c=c*.55+g*.10; }
          c+=g*vS.z*(.16+1.35*smoothstep(.5,.82,n.g+edge*.25)); gl_FragColor=vec4(fogged(c,vP),1.); }` }), engine.main, 2);
      this.cs = mesh(this.c.g, mat({ uniforms: U0, vs, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } }), engine.shadows, 0);
    }

    // ------------------------------------------------------------------ rays. a0 where, birth · a1 along, life · a2 width, how far out it starts, seed, seconds to grow · a3 colour, strength
    {
      const g = new THREE.BufferGeometry(), p = [], ix = []; for (let i = 0; i <= 6; i++) p.push(i / 6, -1, 0, i / 6, 1, 0); for (let i = 0; i < 6; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
      this.r = new Ring(220, g, mat({
        uniforms: U0, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: ADD,
        vs: /* glsl */ `${HEAD} uniform float uNow; attribute vec4 a0,a1,a2,a3; varying vec3 vU; varying vec4 vC; void main(){ float t=uNow-a0.w; if(t<0.||t>a1.w){ ${HIDE} } float f=t/a1.w, L=length(a1.xyz), g=1.-pow(1.-min(t/max(a2.w,.01),1.),3.); vec3 D=a1.xyz/L, p=a0.xyz+D*(a2.y+position.x*L*g), V=uCam-p; p+=normalize(cross(D,V)+1e-5)*position.y*a2.x*(.25+position.x)*(1.-.5*f); vU=vec3(position.xy,a2.z); vC=vec4(a3.rgb,a3.a*(1.-f)*(1.-f)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fs: /* glsl */ `${HEAD} varying vec3 vU; varying vec4 vC; void main(){ float e=max(1.-abs(vU.y),0.), x1=max(1.-vU.x,0.), a=e*e*pow(x1,1.6)*smoothstep(0.,.05,vU.x)*(.75+.25*nz(vec2(vU.x*7.-uTime*2.,vU.z*50.))); gl_FragColor=vec4(mix(vC.rgb,vec3(1.),pow(e,6.)*x1*.7)*a*vC.a,0.); }`,
      }), engine.over, 13);
    }

    this.makeRibbons(engine, U0, mesh);

    // ------------------------------------------------------------------ the snowflake that closes over a place. s0 middle, radius · s1 how far grown, how far closed, light, turn · s2 how far the light has run along it, width
    {
      const { g, stems } = fern(); this.stems = stems; this.k = slots(g, 3, 2);
      const vs = /* glsl */ `${HEAD}${HEIGHT}${DOME} attribute vec4 pA,pB,s0,s1,s2; varying vec3 vP; varying vec4 vS;
        void main(){ float R=s0.w, u=clamp((s1.x*1.45-pB.w)/.42,0.,1.), t=position.x, tt=min(t,u); if(u<=0.){ ${HIDE} } float thin=pow(clamp((u-tt)*5.,0.,1.),.75)*mix(1.,.62,t); vec2 d=vec2(pB.x,pB.y), q=pA.yz+d*pA.w*tt; float an=pA.x+s1.w; vec3 ra=vec3(cos(an),0.,sin(an)), si=vec3(-sin(an),0.,cos(an)), up,p; vec2 fo;
          p=dome(q,R,s1.y,ra,si,fo,up); vec3 hi=dome(q+d*.02,R,s1.y,ra,si,fo,up), T=normalize(hi-p+1e-5), sd=normalize(cross(T,up)+1e-5); p=dome(q,R,s1.y,ra,si,fo,up); float gy=max(ground(s0.xz+fo).x,${LEVEL})+.05, w=pB.z*R*s2.y*thin*smoothstep(.5,3.,distance(s0.xyz+p,uCam));
          vP=vec3(s0.x+p.x,mix(gy,s0.y,smoothstep(0.,R,p.y))+p.y,s0.z+p.z)+sd*position.y*w+up*(position.z*w*.9+w*.25*(1.-step(.01,p.y))); vS=vec4(tt,abs(position.y),s1.z,(1.-smoothstep(0.,.5,u-t))+s2.z*exp(-abs(pB.w+t*.12-s2.x)*16.)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
      this.km = mesh(g, mat({ uniforms: U0, vs, side: THREE.DoubleSide, fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE} uniform highp sampler3D uVolT; varying vec3 vP; varying vec4 vS;
        void main(){ vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; vec4 n=textureLod(uVolT,vP*.45,0.), m=textureLod(uVolT,vP*1.9,0.); float sh=sunAt(vP,N);
          vec3 c=iceLit(N,V,vP,.45,smoothstep(.55,.72,m.b)*.6,smoothstep(.55,1.,vS.y)*.5,smoothstep(.25,.8,N.y)*smoothstep(.40,.62,m.g*.6+n.g*.4)*.7,sh);
          c+=vec3(.06,.24,.42)*(1.-.5*vS.y)+vec3(.45,1.1,1.7)*(vS.z*(.25+.9*(1.-vS.y)*smoothstep(.4,.7,n.g))+vS.w*1.9); gl_FragColor=vec4(fogged(c,vP),1.); }` }), engine.main, 2);
      this.ks = mesh(g, mat({ uniforms: U0, vs, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } }), engine.shadows, 0);
    }

    // ------------------------------------------------------------------ the tail of something that falls out of the sky. s0 head, radius · s1 which way it streams, length · s2 kind, strength, seed
    {
      const g = new THREE.InstancedBufferGeometry(), pos = [], ix = [], A = 26, B = 40; for (let i = 0; i <= B; i++) for (let j = 0; j <= A; j++) pos.push(i / B, j / A, 0); for (let i = 0; i < B; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); this.t = slots(g, 3, 8);
      this.tm = mesh(g, mat({
        uniforms: U0, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: ADD,
        vs: /* glsl */ `${HEAD} attribute vec4 s0,s1,s2; varying vec3 vP,vN; varying vec4 vU; void main(){ float u=position.x, a=position.y*2.*PI, R=s0.w; int k=int(s2.x+.5); vec3 D=s1.xyz, X=normalize(cross(abs(D.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),D)), Y=cross(D,X), o=X*cos(a)+Y*sin(a);
          float r=R*(k==0?sqrt(max(1.-u,0.))*mix(1.02,.35,u):(1.08+2.6*u)*sqrt(smoothstep(-.02,.05,u))), w=nz(vec2(a*1.6+s2.z*7.,u*s1.w*.16-uTime*9.)); vP=s0.xyz-D*R*(k==0?.0:.75)*(1.-u)+D*u*s1.w+o*r*(1.+.22*w*u); vN=o; vU=vec4(u,position.y,s2.x,s2.y); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
        fs: /* glsl */ `${HEAD} varying vec3 vP,vN; varying vec4 vU; void main(){ float u=sat(vU.x), a=vU.y*2.*PI, nv=min(abs(dot(normalize(vN),normalize(uCam-vP))),1.); int k=int(vU.z+.5); vec2 c2=vec2(cos(a),sin(a)); float n=nz(vec2(c2.x*3.4+c2.y*2.1,u*9.-uTime*8.))*.5+.5, n2=nz(vec2(c2.y*9.+c2.x*6.,u*4.-uTime*5.))*.5+.5; float s=pow(n2,2.)*1.5+n*.5;
          float i=pow(nv,k==0?1.4:2.)*pow(1.-u,k==0?1.3:2.1)*(.25+s)*smoothstep(0.,.03,u); vec3 c=k==0?mix(vec3(1.,.22,.02),mix(vec3(1.,.55,.16),vec3(1.,.95,.86),smoothstep(.55,1.2,i)),smoothstep(.08,.6,i)):mix(vec3(.12,.30,1.),vec3(.70,.90,1.),smoothstep(.1,.7,i)); gl_FragColor=vec4(c*i*vU.w,k==0?sat(i*vU.w*.55):0.); }`,
      }), engine.over, 11);
    }
  }

  // ---------------------------------------------------------------------------------------- what can be asked for

  // Ribbons of light that wind round the way a ball has flown. They are worked out from its flight, so they are never jagged.
  // s0 where it is, how far out they run · s1 how fast it flies, where in the turn · s2 turn per second, how many seconds long, width, strength · s3 colour, falls with (m/s2)
  makeRibbons(engine, U0, mesh) {
    const g = new THREE.InstancedBufferGeometry(), pos = [], ix = [], N = 72; for (let i = 0; i <= N; i++) pos.push(i / N, -1, 0, i / N, 1, 0); for (let i = 0; i < N; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); this.h = slots(g, 4, 24);
    this.hm = mesh(g, mat({
      uniforms: U0, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: ADD,
      vs: /* glsl */ `${HEAD} attribute vec4 s0,s1,s2,s3; varying vec2 vU; varying vec3 vP; varying vec4 vC;
        vec3 way(float s){ vec3 v=s1.xyz+vec3(0.,s3.w*s,0.), D=normalize(v), A=normalize(vec3(-s1.z,0.,s1.x)+vec3(1e-5,0.,0.)), Bn=cross(A,D); float a=s1.w-s2.x*s; return s0.xyz-s1.xyz*s-vec3(0.,.5*s3.w*s*s,0.)+(A*cos(a)+Bn*sin(a))*s0.w*(1.+.35*s/max(s2.y,.01)); }
        void main(){ float u=position.x*position.x*.35+position.x*.65, s=u*s2.y; vec3 p=way(s), q=way(s+.004), T=normalize(p-q+1e-6), V=normalize(uCam-p); float w=s2.z*pow(1.-u,.8)*smoothstep(-.02,.03,u); p+=normalize(cross(T,V)+1e-6)*position.y*w; vU=vec2(u,position.y); vP=p; vC=vec4(s3.rgb,s2.w); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fs: /* glsl */ `${HEAD} varying vec2 vU; varying vec3 vP; varying vec4 vC; void main(){ float e=max(1.-abs(vU.y),0.), core=pow(e,5.), a=(e*e*.38+core*1.3)*pow(max(1.-vU.x,0.),1.5)*(.72+.28*nz(vec2(vU.x*22.-uTime*4.,vC.r*7.)))*vC.w; gl_FragColor=vec4(mix(vC.rgb,vec3(max(vC.r,max(vC.g,vC.b))),core*.55*(1.-vU.x))*a*smoothstep(.6,2.2,distance(uCam,vP)),0.); }`,
    }), engine.over, 12);
  }

  // A wave of snow. o: { from, R how far, h height, T seconds, kind, hot, w width, wait, n how many lumps fly off it, size of these }
  wave(p, o) { const w = { x: p[0], z: p[2], from: o.from ?? 0.6, R: o.R, h: o.h, T: o.T ?? 1.2, kind: o.kind || 0, hot: o.hot || 0, w: o.w ?? o.h * 1.05 + 0.18, size: o.size ?? 1, n: Math.min(1100, Math.round(o.n ?? 90 + o.R * 24)), seed: Math.random(), t0: this.now + (o.wait || 0) }; if (this.waves.length >= 7) this.waves.shift(); this.waves.push(w); return w; }
  // Where its crest is after t seconds: [how far out, how high, how fast].
  crest(w, t) { const f = clamp01(t / w.T), q = 1 - f; return [w.from + (w.R - w.from) * (1 - q ** 2.1), w.h * smooth(0, 0.09, f) * q ** 0.75 * (1 - smooth(0.8, 1, f)), ((w.R - w.from) * 2.1 * q ** 1.1) / w.T]; }
  // A front of light round a point. o: { R, T, k strength, kind, from, back }
  front(p, o) { if (this.fronts.length >= 10) this.fronts.shift(); this.fronts.push({ p: [p[0], p[1], p[2]], R: o.R, T: o.T ?? 0.4, k: o.k ?? 1, kind: o.kind || 0, from: o.from || 0, back: !!o.back, seed: Math.random(), t0: this.now + (o.wait || 0) }); }
  // Light on the ground. o: { kind, T, c colour, k strength, grow seconds, wait, turn }
  glow(p, o) {
    const R = o.R; let lo = 1e9, hi = -1e9; for (let i = 0; i < 25; i++) { const a = i * 2.4, d = Math.sqrt(i / 24) * R, y = Math.max(heightAt(this.H, p[0] + Math.cos(a) * d, p[2] + Math.sin(a) * d), LAKE.level); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const long = this.glows.filter((q) => q.T > 8 && !q.out); if (long.length >= 11) long[0].out = this.now; // the oldest one goes out
    if (this.glows.length >= 38) this.glows.shift(); const g = { x: p[0], y: (lo + hi) / 2, z: p[2], R, hy: (hi - lo) / 2 + 1.6 + R * 0.12, kind: o.kind || 0, T: o.T, c: o.c || [1, 1, 1], k: o.k ?? 1, grow: o.grow ?? 0.25, turn: o.turn ?? Math.random() * TAU, seed: o.seed ?? Math.random(), t0: this.now + (o.wait || 0) }; this.glows.push(g); return g;
  }
  // A crystal: grows out of its foot, stands, and flies or sinks at the end. a: its axis (any length), L its length, w its thickness.
  crystal(p, a, L, w, o = {}) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1, h = L / 2 / l, hold = o.hold ?? 0, v = o.v || [0, 0, 0], life = o.life ?? hold + 4, cx = p[0] + a[0] * h, cy = p[1] + a[1] * h, cz = p[2] + a[2] * h; let tl = life;
    if (hold < life) for (let t = 0.04; t < life; t += t < 1 ? 0.06 : 0.14) if (cy + v[1] * t - 6.5 * t * t < Math.max(heightAt(this.H, cx + v[0] * t, cz + v[2] * t) + 0.1, LAKE.level) + w * 0.5) { tl = t; break; }
    this.c.put(this.now + (o.wait || 0), p[0], p[1], p[2], v[0], v[1], v[2], life, a[0] * h, a[1] * h, a[2] * h, w, o.grow || 0, hold, Math.random(), o.kind || 0, o.light || 0, o.spin ?? 1, 0, tl); return tl;
  }
  // A ray of light. d: its direction, L how long, w how wide. o: { from, T, grow, c, k }
  ray(p, d, L, w, o = {}) { const l = Math.hypot(...d) || 1, c = o.c || [1, 1, 1], s = L / l; this.r.put(this.now + (o.wait || 0), p[0], p[1], p[2], d[0] * s, d[1] * s, d[2] * s, o.T ?? 0.5, w, o.from || 0, Math.random(), o.grow ?? 0.12, c[0], c[1], c[2], o.k ?? 1, 0, 0, 0, 0); }
  // The snowflake that closes over a place: o: { R, T: [seconds until it reaches its rim, until it is closed, until it breaks] }
  flake(p, o) { const f = { x: p[0], y: Math.max(heightAt(this.H, p[0], p[2]), LAKE.level), z: p[2], R: o.R, T: o.T, turn: o.turn ?? Math.random() * TAU, t0: this.now + (o.wait || 0), wide: o.wide ?? 0.6 }; if (this.flakes.length >= 2) this.flakes.shift(); this.flakes.push(f); return f; }
  // Told anew every frame: { x, y, z, r, d [which way it streams], L, k, kind }
  tail(o) { this.tails.push(o); }
  // Also anew every frame: { p, v, R, ph, turn, T, w, k, c, g }
  ribbon(o) { if (this.ribbons.length < 24) this.ribbons.push(o); }

  // The closed snowflake becomes as many crystals as it has stems, each in its place.
  breakFlake(f, o = {}) {
    const { R } = f, k = (2.5708 * R) / Math.PI, at = (th, la, an) => { const S = th * k, lat = la * k, w = Math.max(S - R, 0), up = w > 0, x = up ? R * Math.cos(w / R) : S, y = up ? R * Math.sin(w / R) : 0, ca = Math.cos(an), sa = Math.sin(an), be = lat / Math.max(Math.abs(x), R * 0.16), b = smooth(0, R * 0.5, w), px = ca * x - sa * lat, pz = sa * x + ca * lat, qx = Math.cos(an + be) * x, qz = Math.sin(an + be) * x, X = px + (qx - px) * b, Z = pz + (qz - pz) * b, fx = f.x + ca * Math.min(S, R) - sa * lat, fz = f.z + sa * Math.min(S, R) + ca * lat, g = Math.max(heightAt(this.H, fx, fz), LAKE.level) + 0.05; return [f.x + X, g + (f.y - g) * smooth(0, R, y) + y, f.z + Z]; };
    let n = 0;
    for (const s of this.stems) {
      const an = s.arm + f.turn, m = Math.max(1, Math.round((s.L * k) / (R * 0.16))), small = s.w < 0.015; if (small && Math.random() < 0.35) continue;
      for (let i = 0; i < m; i++) {
        const u0 = i / m, u1 = (i + 1) / m, a = at(s.th + s.dt * s.L * u0, s.la + s.dl * s.L * u0, an), b = at(s.th + s.dt * s.L * u1, s.la + s.dl * s.L * u1, an), ax = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...ax), up = clamp01((a[1] - f.y) / R), dx = a[0] - f.x, dz = a[2] - f.z, dl = Math.hypot(dx, dz) + 0.1;
        const low = a[1] - f.y < 0.8, v = low ? 1.5 + Math.random() * 3 : 0.6 + Math.random() * 2.6, wait = (o.wait || 0) + (1 - up) * 0.10 + Math.random() * 0.16; this.crystal(a, ax, L * 1.04, Math.max(0.035, s.w * R * f.wide * (1 - 0.38 * u0)), { wait: -0.08, hold: wait + 0.08, v: [(dx / dl) * v + (Math.random() - 0.5) * 1.6, low ? 2 + Math.random() * 3.5 : (Math.random() - 0.2) * 2.6, (dz / dl) * v + (Math.random() - 0.5) * 1.6], life: wait + 5 + Math.random() * 3, light: 0.9, spin: 0.8 }); n++;
      }
    }
    f.gone = this.now; return n;
  }

  clear() { for (const k of ['waves', 'fronts', 'glows', 'flakes', 'tails', 'spots', 'ribbons']) this[k].length = 0; this.c.clear(); this.r.clear(); }
  // Time has run backwards: what has not happened yet is forgotten.
  after(now) { for (const k of ['waves', 'fronts', 'glows', 'flakes']) this[k].length = 0; for (const r of [this.c, this.r]) { const { d } = r; for (let o = 0; o < d.length; o += 20) if (d[o + 3] > now) d[o + 3] = -1e6; r.lo = 0; r.hi = r.n - 1; r.until = Math.min(r.until, now + 9); } }

  update(now) {
    this.now = now; this.u.uNow.value = now;
    const send = (s, n, floats, ...m) => { s.g.instanceCount = n; for (const q of m) q.visible = n > 0; if (n) { s.b.clearUpdateRanges(); s.b.addUpdateRange(0, n * floats); s.b.needsUpdate = true; } };
    const live = (l, end) => { for (let i = l.length - 1; i >= 0; i--) if (now > l[i].t0 + end(l[i]) || now < l[i].t0 - 4) l.splice(i, 1); return l; };

    let d = this.w.d, n = 0;
    const { uA, uB, uC, uN } = this.lu; let l = 0, many = 0; uN.value.fill(1e9);
    for (const w of live(this.waves, (o) => o.T + 1.7)) {
      const t = now - w.t0; if (t < 0) continue;
      uA.value[l].set(w.x, w.z, w.from, w.R); uB.value[l].set(w.h, w.T, t, w.seed); uC.value[l].set(w.kind, w.size, w.hot, 0); uN.value[l++] = many; many += Math.round(w.n * this.quality);
      if (t > w.T) continue; const [r, h] = this.crest(w, t), f = t / w.T; d.set([w.x, w.z, r, h, w.kind, w.seed, f, w.w * (0.6 + 0.4 * smooth(0, 0.2, f)), Math.min(0.62, Math.max(0.13, 7 / w.R)), 0, 0, w.hot * (1 - f) ** 1.5], n * 12); n++;
    }
    this.l.instanceCount = many; this.lm.visible = this.ls.visible = many > 0;
    send(this.w, n, 12, this.wm, this.ws);

    d = this.f.d; n = 0;
    for (const o of live(this.fronts, (q) => q.T)) { const t = now - o.t0; if (t < 0) continue; const f = t / o.T, e = o.back ? 1 - f * f : 1 - (1 - f) ** 3; d.set([o.p[0], o.p[1], o.p[2], o.from + (o.R - o.from) * e + 0.01, o.kind, o.seed, o.back ? 0.2 : f, o.k * (o.back ? f : (1 - f) ** 1.3)], n * 8); n++; }
    send(this.f, n, 8, this.fm);

    d = this.g.d; n = 0;
    for (const o of live(this.glows, (q) => (q.out ? Math.min(q.T, q.out + 1.4 - q.t0) : q.T))) { const t = now - o.t0; if (t < 0) continue; const f = t / o.T, k = (o.kind === GLOW.coals ? smooth(0, 0.12, t) : (1 - f) ** 1.3 * smooth(0, 0.05, t)) * (o.out ? clamp01(1 - (now - o.out) / 1.4) : 1); d.set([o.x, o.y, o.z, o.R, o.kind, o.seed, t, o.T, o.c[0], o.c[1], o.c[2], o.k * k, o.hy, o.turn, 1 - (1 - clamp01(t / o.grow)) ** 2, 0], n * 16); n++; }
    for (const o of this.spots) { if (n >= 44) break; const R = o.R; let lo = 1e9, hi = -1e9; for (let i = 0; i < 25; i++) { const a = i * 2.4, e = Math.sqrt(i / 24) * R, y = Math.max(heightAt(this.H, o.at[0] + Math.cos(a) * e, o.at[2] + Math.sin(a) * e), LAKE.level); lo = Math.min(lo, y); hi = Math.max(hi, y); } d.set([o.at[0], (lo + hi) / 2, o.at[2], R, 5, o.seed, o.r, o.q[0], o.x, o.y, o.z, o.k, (hi - lo) / 2 + 2, o.q[1], o.q[2], o.q[3]], n * 16); n++; }
    this.spots.length = 0; send(this.g, n, 16, this.gm);

    d = this.k.d; n = 0;
    for (const o of live(this.flakes, (q) => q.T[2] + 1)) {
      const t = now - o.t0; if (t < 0 || o.gone) continue; const [a, b, c] = o.T, g = t < a ? 0.62 * (1 - (1 - t / a) ** 1.6) : 0.62 + 0.38 * smooth(a, a + (b - a) * 0.7, t), F = t < a * 0.8 ? 0 : smooth(a * 0.8, b, t) ** 1.25, run = t < b ? 9 : ((t - b) / Math.max(c - b, 0.1)) * 1.6;
      d.set([o.x, o.y, o.z, o.R, g, F, 0.18 + 0.7 * smooth(c - 0.35, c, t), o.turn, 1.15 - run, o.wide, t < b ? 0 : 1.4, 0], n * 12); n++;
    }
    send(this.k, n, 12, this.km, this.ks);

    d = this.t.d; n = 0;
    for (const o of this.tails) for (const [k, r, L, i] of o.kind === 1 ? [[1, 1.05, 1, 1], [1, 1.7, 0.7, 0.45]] : [[1, 1.08, 1.2, 0.8], [0, 1, 1, 2.6], [0, 0.62, 0.5, 2.4]]) { if (n >= 8) break; d.set([o.x, o.y, o.z, o.r * r, o.d[0], o.d[1], o.d[2], o.L * L, k, i * (o.k ?? 1), n * 0.37 + 0.1, 0], n * 12); n++; }
    send(this.t, n, 12, this.tm); this.tails.length = 0;

    d = this.h.d; n = 0; for (const o of this.ribbons) { if (o.T <= 0.01) continue; d.set([o.p[0], o.p[1], o.p[2], o.R, o.v[0], o.v[1], o.v[2], o.ph, o.turn, o.T, o.w, o.k, o.c[0], o.c[1], o.c[2], o.g ?? 13], n * 16); n++; } send(this.h, n, 16, this.hm); this.ribbons.length = 0;

    this.c.flush(now); this.cs.visible = this.c.mesh.visible; this.r.flush(now);
  }
}
