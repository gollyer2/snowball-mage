// The ground: nested grids that are fine near the mage and coarse far away, a map of everything that
// pressed into the snow, and the ice on the lake.
import * as THREE from 'three';
import { clamp, noise2, smooth, TAU } from '../core/util.js';
import { FALL, GRID, HALF, heightAt, LAKE, normalAt, streamX } from '../world/height.js';
import { HEARTH_MELT, pathDistance } from '../world/layout.js';
import { FOLD_COL, FOLD_N, GROUND, HEAD, LIGHT, mat, SNOW, TILES, U } from './glsl.js';
import { STAR } from './dendrite.js';
import { SKY_FN } from './sky.js';

const N = 128, C0 = 0.1, LEVELS = 7;
const MAP = 288;                                   // metres the snow map covers

export const HEIGHT = /* glsl */ `
uniform highp sampler2D uH;
float lowAt(vec2 xz){ vec2 f=clamp(xz+${HALF}.,vec2(0.),vec2(${GRID - 2}.999)); ivec2 i=ivec2(f); f-=vec2(i); return mix(mix(texelFetch(uH,i,0).r,texelFetch(uH,i+ivec2(1,0),0).r,f.x),mix(texelFetch(uH,i+ivec2(0,1),0).r,texelFetch(uH,i+ivec2(1,1),0).r,f.x),f.y); } // a quarter of the work of ground(), without its smoothness
vec4 bsp(float u){ float a=1.-u, b=u*u, c=b*u; return vec4(a*a*a,3.*c-6.*b+4.,-3.*c+3.*b+3.*u+1.,c)/6.; }
vec4 dbs(float u){ float a=1.-u; return vec4(-a*a,3.*u*u-4.*u,-3.*u*u+2.*u+1.,u*u)*.5; }
vec3 ground(vec2 xz){
  vec2 f=clamp(xz+${HALF}.,vec2(1.),vec2(${GRID - 3}.999)); ivec2 i=ivec2(f); vec2 u=f-vec2(i);
  vec4 wx=bsp(u.x), wz=bsp(u.y), dx=dbs(u.x), dz=dbs(u.y); vec3 r=vec3(0.);
  for(int b=0;b<4;b++){ vec4 h; for(int a=0;a<4;a++) h[a]=texelFetch(uH,i+ivec2(a-1,b-1),0).r; float s=dot(h,wx); r+=vec3(s*wz[b],dot(h,dx)*wz[b],s*dz[b]); }
  return r;
}
`;
export const SNOW_LIFT = 0.1;

// ------------------------------------------------------------------------------------------ snow map

const FINE = 48, FN = 2048, BOOTS = 900;           // the small map around the mage: metres, points, prints in it
const PAST = 9000, ring = () => ({ d: new Float32Array(PAST * 8), n: 0 });

export class SnowMap {
  constructor(renderer, size = 4096) {
    this.r = renderer;
    this.size = size;
    const o = { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.A = new THREE.WebGLRenderTarget(size, size, { ...o, type: THREE.HalfFloatType, format: THREE.RGFormat });
    this.B = new THREE.WebGLRenderTarget(size / 2, size / 2, { ...o, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
    U.uSnowA.value = this.A.texture; U.uSnowB.value = this.B.texture;
    U.uSnowPx.value.set(1 / size, 2 / size, 1 / MAP);
    // Boots are too small for the big map. They get a fine one that goes along with the mage.
    this.F = new THREE.WebGLRenderTarget(FN, FN, { ...o, type: THREE.HalfFloatType, format: THREE.RGBAFormat }); // depth, heap, frost
    U.uSnowF.value = this.F.texture; U.uSnowFo.value.set(0, 0, 1 / FINE, 0);
    this.boots = []; this.fresh = []; this.fineAt = [1e9, 1e9]; this.uO = { value: new THREE.Vector4(0, 0, 1 / FINE, 0) };
    this.max = 900;
    this.past = [ring(), ring()]; // the last stamps of both kinds, to paint them again if the card forgets
    this.qa = []; this.qb = []; this.wipe = [];
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a0 = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.a1 = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a0', this.a0); g.setAttribute('a1', this.a1);
    this.geo = g;
    const uO = { value: new THREE.Vector4(0, 0, 1 / MAP, 0) };
    // A stamp may be drawn out into a stroke: then a1.w is half the length of its middle, in metres, along the turn.
    const vs = /* glsl */ `uniform vec4 uO; attribute vec4 a0, a1; varying vec2 vU, vW; varying vec4 vK; varying float vR; flat varying float vS;
      void main(){ vK=a1; vR=a0.z; vS=fract(a0.x*7.13+a0.y*3.7); float c=cos(a0.w), s=sin(a0.w), k=a1.x; vec2 e=vec2(1.3); if((k>3.5&&k<5.5)||(k>9.5&&k<14.)) e.y+=a1.w/a0.z; if(k>8.5&&k<9.5) e=vec2(1.8,.75+a1.w/a0.z); vU=position.xy*e; vec2 p=vU*a0.z; p=vec2(c*p.x+s*p.y,-s*p.x+c*p.y); vW=a0.xy+p; gl_Position=vec4((a0.xy-uO.xy+p)*uO.z*2.,0.,1.); }`;
    const max = { blending: THREE.CustomBlending, extra: { blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }, transparent: true, depthTest: false, side: THREE.DoubleSide };
    // a0: x, z, radius, turn. a1: kind, depth, ridge, seed.
    const FLOWER = /* glsl */ `
      // A flower of frost: bent arms, feathered with barbs, and the barbs with needles. x: how much ice stands here, y: the
      // thin film between. m: metres in one unit, tx: a point of the map in units. From afar (fine 0) only the arms are left.
      float hair(float d,float w,float tx){ float k=max(w,tx*1.05); return smoothstep(k,k*.15,d)*min(w/k*1.2,1.); }
      vec2 flower(vec2 u, float s, float m, float tx, int fine){ float r=length(u), n=5.+floor(s*3.), t=2.*PI/n, a=atan(u.y,u.x)+s*6.28, i=floor(a/t+.5), b=a-i*t, R=.66+.40*h11(i*3.1+s*91.);
        vec2 p=r*vec2(cos(b),sin(b)); p.y+=nz(vec2(r*2.6,i*1.7+s*30.))*.13*r; float sd=p.y<0.?1.:0.; p.y=abs(p.y);
        float v=hair(p.y,(fine>0?.026:.05)*(1.1-.8*p.x/R),tx)*smoothstep(R,R-.07,p.x), film=smoothstep(R*1.02,R*.25,r+p.y*.55);
        if(fine>0){ float w=max(clamp(.22/m,.032,.10),tx*3.2), x0=p.x-p.y*.577, k=floor(x0/w+.5), xk=k*w;
          if(k>.5&&xk<R){ float h1=h21(vec2(k+s*70.,i*2.+sd)), L=(R-xk)*(.40+.42*h1)*smoothstep(.0,.24,xk)+.01, al=p.y*1.1547, ac=abs(x0-xk)*.866; v=max(v,hair(ac,.0145*(1.1-.7*al/L),tx)*smoothstep(L,L-.05,al)*.9);
            float w2=max(w*.36,tx*2.6), a0=al-ac*.577, k2=floor(a0/w2+.5), xs=k2*w2, L2=min(w*.50,(L-xs)*.6)*(.6+.5*h21(vec2(k2+s*31.,k+i*7.))), al2=ac*1.1547, ac2=abs(a0-xs)*.866; if(k2>.5&&L2>0.) v=max(v,hair(ac2,.0062,tx)*smoothstep(L2,L2-.02,al2)*.75); } }
        return vec2(v,film); }`;
    const press = /* glsl */ `${HEAD}${FLOWER}
      varying vec2 vU, vW; varying vec4 vK; varying float vR; flat varying float vS;
      void main(){
        float d=length(vU), dep=0., rim=0., ice=0., tx=max(fwidth(vW.x),fwidth(vW.y)), far=max(abs(vU.x),abs(vU.y)); vec2 w=vU*vR*3.;
        if(vK.x<.5){ // a boot
          vec2 p=vU*vec2(2.15,1.); float heel=length((p-vec2(0.,-.56))*vec2(1.12,1.45)), toe=length((p-vec2(.05,.28))*vec2(.92,.98)); float s=min(heel*1.55,toe*1.28);
          dep=smoothstep(1.,.78,s)*(1.-.16*step(.5,fract(vU.y*5.))); rim=smoothstep(1.55,1.12,s)*smoothstep(.86,1.05,s);
        } else if(vK.x<1.5){ // a rolling ball
          float q=d+nz(w+vK.w*31.)*.05; dep=sqrt(sat(1.-q*q)); rim=smoothstep(.93,1.02,q)*smoothstep(1.24,1.04,q)*(1.+nz(w*2.7+vK.w)*.8);
        } else if(vK.x<2.5){ // a blow: hollow with thrown-out rays
          float a=atan(vU.y,vU.x); float ray=nz(vec2(a*5.+vK.w*20.,vK.w*7.)); float q=d*(1.+ray*.18); dep=pow(sat(1.-q),.7); rim=smoothstep(.72,1.,q)*smoothstep(1.28,1.,q)*(.7+ray*.6);
        } else if(vK.x<3.5){ // something square dropped in
          vec2 q=abs(vU); float s=max(q.x,q.y); dep=smoothstep(1.,.85,s); rim=smoothstep(.95,1.05,s)*smoothstep(1.28,1.08,s)*.7;
        } else if(vK.x<4.5){ // a stroke: cut in, with crumbs heaped up on both sides
          vec2 q=vec2(vU.x,sign(vU.y)*max(abs(vU.y)-vK.w/vR,0.)); far=max(abs(q.x),abs(q.y)); float q1=length(q)+nz(vec2(vU.y*vR*3.1+vS*40.,vS*17.+sign(vU.x)*4.))*.11+nz(vU*vR*vec2(16.,9.)+vS*9.)*.06;
          dep=pow(sat(1.-q1*q1),.6)*(.86+.14*sin(vU.x*13.+nz(vec2(vU.y*vR*1.3,vS*7.))*3.)); rim=smoothstep(.80,.98,q1)*smoothstep(1.26,1.02,q1)*(.72+nz(vU*vR*vec2(11.,7.)+vS*5.)*.75);
        } else if(vK.x<5.5){ // a snowball has burst here: a hollow with tongues, thrown forwards, and crumbs all round
          vec2 q=vU; q.y/=1.+vK.w/vR; float r=length(q), a=atan(q.x,q.y), f=q.y/(r+.02); float ray=nz(vec2(a*2.6+vS*40.,vS*17.))*.55+nz(vec2(a*7.+vS*11.,vS*5.+3.))*.45; float R=.56+ray*.34+max(f,0.)*.20; far=max(abs(q.x),abs(q.y));
          dep=smoothstep(R,R*.30,r)*(1.-.10*smoothstep(.0,.8,nz(vU*vR*7.+vS*7.))); rim=smoothstep(R*.72,R*.98,r)*smoothstep(R*1.36,R*1.02,r)*(.85+ray*.7+nz(vU*vR*min(15.,.2/tx)+vS*3.)*(vR>1.6?.30:.5));
          for(int i=0;i<2;i++){ float g=i==0?3.4:6.6; vec2 c=vU*g+vS*31.+float(i)*7., o=floor(c); float h=h21(o+vS*13.); vec2 m=vec2(h21(o+3.7),h21(o+9.1))-.5; float e=length(fract(c)-.5-m*.55), s=.16+.16*h21(o+5.3); rim=max(rim,smoothstep(s,s*.35,e)*step(.58,h)*smoothstep(1.24,.8,r)*(i==0?.85:.6)); }
        } else if(vK.x<6.5){ // turned: arms that run in towards the middle
          // a1.w: how many arms. All in metres, so that a deeper and wider stamp falls into the same grooves.
          float rm=d*vR, ph=atan(vU.y,vU.x)*vK.w+log(max(rm,.05))*vK.w*2.1+vS*6.28+nz(vW*.42)*1.5+nz(vW*1.3+4.)*.7, s=sin(ph), s2=sin(ph*2.+nz(vW*2.1)*1.6+1.7), am=.62+.5*nz(vW*.55+9.);
          float out1=smoothstep(1.,.62,d); dep=(.22+.78*smoothstep(-.25,.75,s))*out1*(.55+.45*smoothstep(.0,.35,1.-d)); rim=pow(smoothstep(-.05,1.,-s),1.3)*(.70+.30*s2)*am*smoothstep(1.06,.70,d)*smoothstep(.02,.12,d)*(.88+.30*nz(vW*5.3));
        } else if(vK.x<7.5){ // frost flowers stand up out of the snow
          #ifdef FINE
          vec2 f=flower(vU,vS,vR,tx/vR,1); rim=f.x*(.55+.45*smoothstep(1.,.2,d)); ice=f.x; dep=f.y*.30*(1.-f.x);
          #else
          vec2 f=flower(vU,vS,vR,tx/vR,0); rim=f.x*.45; dep=f.y*.25;
          #endif
        } else if(vK.x>8.5){ // the furrow of a big ball: a pressed floor, and broken snow heaped along both sides. Its noise belongs to the place, so that one stamp runs on into the next.
          float g=1./(.55+.45*vR), y=max(abs(vU.y)-vK.w/vR,0.)/.75, fade=smoothstep(1.,.0,y*(.85+1.1*vU.x*vU.x+.8*nz(vW*1.5*g+7.))), e1=abs(vU.x)+nz(vW*1.9*g)*.10+nz(vW*4.7*g+3.)*.05, b=(e1-.98)/.68; far=0.;
          float heap=smoothstep(-.13,.15,b)*pow(sat(1.-b),1.25); rim=heap*(.60+.46*nz(vW*2.7*g+5.)+.20*nz(vW*7.*g)); dep=smoothstep(1.03,.80,e1)*(.90+.10*nz(vW*2.9*g+9.));
          for(int i=0;i<4;i++){ float s1=i==0?2.1:i==1?3.9:i==2?7.3:12.9; if(1./(s1*g)<tx*3.5) break; vec2 c=vW*s1*g+float(i)*7.3, o=floor(c); float h=h21(o+float(i)*3.1); if(h<.42) continue; vec2 m=vec2(h21(o+3.7),h21(o+9.1))-.5; float s2=.20+.20*h21(o+5.3), e=length((fract(c)-.5-m*.5)*vec2(1.,.75+.5*h)); float ball=sqrt(sat(1.-e*e/(s2*s2))); rim=max(rim,heap*.55+ball*(i==0?.62:i==1?.40:i==2?.24:.13)*smoothstep(-.18,.05,b)*smoothstep(1.15-.25*float(i==0),.35,b)); }
          rim*=fade; dep*=fade;
        } else { // broken into slabs: jagged cracks outwards, shorter ones across, and every slab lies at its own height
          float rm=d*vR, n=6.+floor(min(vR,20.)*.45), t=2.*PI/n, a=atan(vU.y,vU.x)+vS*6.28+20.*PI, i=floor(a/t+.5), im=mod(i,n), wb=min(rm*.3,1.);
          float jag=(nz(vec2(rm*.55,im*3.3+vS*31.))*.85+nz(vec2(rm*2.1,im*7.7+vS*17.))*.30)*wb, lat=(a-i*t)*rm+jag, R=vR*(.62+.38*h11(im*5.1+vS*50.)), wd=(.040+.017*min(vR,14.))*(1.15-rm/R);
          float j=mod(lat>0.?i:i-1.,n), k0=nz(vW*.8)*.32*wb+nz(vW*2.9)*.11, r1=vR*(.20+.16*h21(vec2(j,vS*20.))), r2=vR*(.46+.22*h21(vec2(j+3.7,vS*20.))), e1=abs(rm-r1-k0), e2=abs(rm-r2-k0);
          wd=max(wd,tx*1.1); float sg=rm-k0<r1?0.:rm-k0<r2?1.:2., pl=h21(vec2(j+vS*9.,sg*4.1+1.3)), all=min(abs(lat),min(e1,e2)), e=min(abs(lat)+wd*smoothstep(R*.8,R,rm)*1.2,min(e1,e2+wd*smoothstep(R*.7,R*.92,rm)*1.2)*1.4);
          // The slabs themselves: rounded at every edge, tilted, and lower the further out they lie.
          float tilt=.75+.5*(sg<.5?rm/max(r1,.1):sg<1.5?(rm-r1)/max(r2-r1,.1):.3)*(h21(vec2(j,sg+vS*7.))-.2);
          dep=smoothstep(wd,wd*.3,e); rim=(pl*tilt*(.86+.22*nz(vW*1.7)+.10*nz(vW*6.1))+.10)*smoothstep(tx*.6,tx*2.6+wd*1.6,all)*smoothstep(1.,.40,d+(pl-.5)*.35)*(1.-dep); dep=max(dep,smoothstep(.35,.0,d)*.25);
        }
        float edge=smoothstep(1.3,1.12,far); gl_FragColor=vec4(sat(dep)*vK.y,max(rim,0.)*vK.z,ice,0.)*edge;
      }`;
    this.mA = mat({ vs, ...max, flat: 1, uniforms: { uO }, fs: press }); this.mF = mat({ vs, ...max, flat: 1, defines: { FINE: 1 }, uniforms: { uO: this.uO }, fs: press });
    // Marks: r bare, g frost, b soot, a wet. a1.x picks the channel and, in tens, the shape (blot, stroke, flower); a1.y the strength.
    this.mB = mat({ vs, ...max, flat: 1, uniforms: { uO }, fs: /* glsl */ `${HEAD}${FLOWER}
      varying vec2 vU; varying vec4 vK; varying float vR; flat varying float vS;
      void main(){
        int k=int(vK.x+.5), f=k/10; k-=f*10; float s;
        if(f==0){ vec2 w=vU*vR; float d=length(vU), a=atan(vU.y,vU.x); float e=d*(1.+nz(w*1.4+vK.w*13.)*.22+nz(vec2(a*3.+vK.w*9.,2.))*.16+nz(w*6.)*.05); s=(1.-smoothstep(vK.z,1.,e))*vK.y*smoothstep(1.3,1.08,max(abs(vU.x),abs(vU.y))); }
        else if(f==1){ vec2 q=vec2(vU.x,sign(vU.y)*max(abs(vU.y)-vK.w/vR,0.)); float e=length(q)*(1.+nz(vec2(vU.y*vR*2.3,vS*9.))*.25+nz(vU*vR*7.)*.12); s=(1.-smoothstep(vK.z,1.,e))*vK.y*smoothstep(1.3,1.08,max(abs(q.x),abs(q.y))); }
        else if(f==3){ // soot that a blast has thrown out: black in the middle, long rays, grains at their ends
          vec2 w=vU*vR; float d=length(vU), n=floor(13.+min(vR,16.)*.9), u=(atan(vU.y,vU.x)/(2.*PI)+vS+2.)*n, w1=nz(w*.8+vS*9.), w2=nz(w*2.3), near=vK.z;
          float core=smoothstep(near*1.12,near*.84,d*(1.+w1*.24+w2*.14)), ray=0.; for(int j=0;j<2;j++){ float m=n*(j==0?1.:1.7), v=j==0?u:u*1.7+.31, i=floor(v+.5), h=h21(vec2(mod(i,floor(m+.5)),vS*40.+float(j)*7.)), L=mix(near*1.1,1.,h*h*(j==0?1.:.75)); ray=max(ray,smoothstep(L,L*.55,d)*smoothstep(.62,.30,abs(v-i)*1.15*(.55+.75*d/L)+w2*.10)); }
          s=max(core,ray*(.80+.25*w2))*vK.y; }
        else { vec2 q=flower(vU,vS,vR,.14/vR,0); s=max(q.x*.9,q.y*.72)*vK.y; }
        gl_FragColor=vec4(k==0?s:0.,k==1?s:0.,k==2?s:0.,k==3?s:0.);
      }` });
    // Fresh snow: takes prints and marks away again.
    const min = { blending: THREE.CustomBlending, extra: { blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }, transparent: true, depthTest: false, side: THREE.DoubleSide };
    this.mW = mat({ vs, ...min, flat: 1, uniforms: { uO }, fs: /* glsl */ `${HEAD} varying vec2 vU; varying vec4 vK; varying float vR; void main(){ float d=length(vU)*(1.+nz(vU*vR*.8)*.2); float s=max(smoothstep(.8,1.05,d)*2.,vK.y); gl_FragColor=vec4(s); }` });
    this.scene = new THREE.Scene();
    this.mesh = new THREE.Mesh(g, this.mA);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.cam = new THREE.Camera();
    this.clear();
  }

  clear() {
    const c = new THREE.Color(), a = this.r.getClearAlpha();
    this.r.getClearColor(c);
    this.r.setClearColor(0, 0);
    for (const t of [this.A, this.B, this.F]) { this.r.setRenderTarget(t); this.r.clear(true, false, false); }
    this.r.setClearColor(c, a);
    this.r.setRenderTarget(null);
    this.qa.length = this.qb.length = this.wipe.length = 0;
    for (const p of this.past) p.n = 0;
    this.boots.length = this.fresh.length = 0;
  }

  // The graphics card has lost the map: everything it remembers goes in again.
  again() {
    const l = this.past.map((p) => { const out = [], n = Math.min(p.n, PAST); for (let k = p.n - n; k < p.n; k++) { const o = (k % PAST) * 8; if (p.d[o + 2] > 0) out.push(Array.from(p.d.subarray(o, o + 8))); } return out; });
    const boots = this.boots.concat(this.fresh); this.clear(); this.boots = boots; this.fineAt[0] = 1e9; this.qa.push(...l[0]); this.qb.push(...l[1]);
    while (this.qa.length || this.qb.length) this.flush();
  }
  note(q, k) { const p = this.past[k], n = Math.min(q.length, this.max); for (let i = 0; i < n; i++) p.d.set(q[i], (p.n++ % PAST) * 8); }

  // One boot, one paw: sharp close by, and a shallow dent in the big map that shows the trail from afar.
  print(x, z, radius, depth, ridge, turn) {
    if (this.fresh.length < 200) this.fresh.push([x, z, radius, turn, 0, depth, ridge, 0]);
    this.press(0, x, z, radius * 1.15, depth * 0.45, 0, turn);
  }
  // Follows the mage. When it moves on, the prints around the new place go in once more.
  follow(x, z) {
    if (Math.hypot(x - this.fineAt[0], z - this.fineAt[1]) > 6) {
      this.boots.push(...this.fresh.splice(0)); if (this.boots.length > 5000) this.boots.splice(0, this.boots.length - 5000);
      this.fineAt[0] = x; this.fineAt[1] = z; this.uO.value.x = U.uSnowFo.value.x = x; this.uO.value.y = U.uSnowFo.value.y = z;
      const r = this.r, c = r.getClearColor(new THREE.Color()).clone(), a = r.getClearAlpha(); r.setClearColor(0, 0); r.setRenderTarget(this.F); r.clear(true, false, false); r.setClearColor(c, a); r.setRenderTarget(null);
      const l = this.boots.filter((b) => Math.abs(b[0] - x) < FINE / 2 && Math.abs(b[1] - z) < FINE / 2).slice(-BOOTS);
      this.stamp(l);
    } else if (this.fresh.length) { const l = this.fresh.splice(0); this.boots.push(...l); this.stamp(l); }
  }
  stamp(l) { if (!l.length) return; const auto = this.r.autoClear; this.r.autoClear = false; this.draw(l, this.mF, this.F); this.r.autoClear = auto; this.r.setRenderTarget(null); }

  // Into both maps: crisp close by, and still there from afar. half: half the length of a stroke.
  cut(kind, x, z, radius, depth, ridge, turn = 0, half = 0) {
    if (this.fresh.length < 400) this.fresh.push([x, z, radius, turn, kind, depth, ridge, half]);
    if (this.qa.length < 4000) this.qa.push([x, z, radius, turn, kind, depth * 0.8, ridge * 0.8, half]);
  }
  // A mark drawn out along a turn, or one with the pattern of frost.
  stroke(ch, x, z, radius, k, turn, half, solid = 0.4) { if (this.qb.length < 4000) this.qb.push([x, z, radius, turn, 10 + ch, k, solid, half]); }
  // near: how much of the radius is black all over
  soot(x, z, radius, k = 1, near = 0.45) { if (this.qb.length < 4000) this.qb.push([x, z, radius, 0, 32, k, near, 0]); }
  frost(x, z, radius, k = 1) { if (this.qb.length < 4000) this.qb.push([x, z, radius, 0, 21, k, 0, 0]); }

  press(kind, x, z, radius, depth, ridge = 0, turn = 0, half) { if (this.qa.length < 4000) this.qa.push([x, z, radius, turn, kind, depth, ridge, half ?? (x * 7.13 + z * 3.7) % 1]); }
  // solid: how much of the radius is fully covered, the rest fades out
  mark(ch, x, z, radius, k = 1, solid = 0.55) { if (this.qb.length < 4000) this.qb.push([x, z, radius, 0, ch, k, clamp(solid, 0, 0.95), (x * 1.13 + z * 0.7) % 1]); }
  refill(x, z, radius) { this.boots = this.boots.filter((b) => Math.hypot(b[0] - x, b[1] - z) > radius * 0.9); this.fineAt[0] = 1e9; this.wipe.push([x, z, radius, 0, 0, 0, 0, 0]); }

  // Fresh snow falls into it. left, 1…0: how much of the deepest hollow and of the darkest stain can still be seen.
  fill(x, z, radius, left) {
    if (left <= 0.01) { this.refill(x, z, radius); return; }
    const most = left * 0.34; let near = 0; for (const b of this.boots) if ((b[5] > most || b[6] > most) && Math.hypot(b[0] - x, b[1] - z) < radius) { b[5] = Math.min(b[5], most); b[6] = Math.min(b[6], most); near++; }
    if (near && Math.hypot(x - this.fineAt[0], z - this.fineAt[1]) < radius + FINE * 0.71) this.fineAt[0] = 1e9;
    this.wipe.push([x, z, radius, 0, 0, most, left, 0]);
  }

  draw(q, m, target) {
    if (!q.length) return;
    const l = q.splice(0, this.max);
    l.forEach((s, i) => { this.a0.array.set(s.slice(0, 4), i * 4); this.a1.array.set(s.slice(4), i * 4); });
    this.a0.needsUpdate = this.a1.needsUpdate = true;
    this.geo.instanceCount = l.length;
    this.mesh.material = m;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }

  // One stamp of each kind, off the edge of the map: the first real footprint should not have to wait for its program.
  warm() { this.print(999, 999, 0.1, 0, 0, 0); this.follow(1e4, 1e4); this.fresh.push([999, 999, 0.1, 0, 0, 0, 0, 0]); this.stamp(this.fresh.splice(0)); this.boots.length = 0; this.press(0, 999, 999, 0.1, 0); this.mark(0, 999, 999, 0.1, 0); this.refill(999, 999, 0.1); this.flush(); }

  flush() {
    const auto = this.r.autoClear;
    this.r.autoClear = false;
    this.note(this.qa, 0); this.note(this.qb, 1);
    for (const w of this.wipe) if (!w[5]) for (const p of this.past) for (let o = 0; o < p.d.length; o += 8) if (Math.hypot(p.d[o] - w[0], p.d[o + 1] - w[1]) < w[2] * 0.9) p.d[o + 2] = 0;
    if (this.wipe.length) { const w = this.wipe.slice(); this.draw(this.wipe, this.mW, this.A); this.wipe = w.map((q) => [q[0], q[1], q[2], 0, 0, q[6], 0, 0]); this.draw(this.wipe, this.mW, this.B); this.wipe = []; }
    this.draw(this.qa, this.mA, this.A);
    this.draw(this.qb, this.mB, this.B);
    this.r.autoClear = auto;
  }
}

// -------------------------------------------------------------------------------------------- ground

function grid(hole) {
  const P = [], I = [], n = N + 1, h = hole ? N / 4 - 1 : 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) P.push(i - N / 2, 0, j - N / 2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (hole && i >= N / 2 - h && i < N / 2 + h && j >= N / 2 - h && j < N / 2 + h) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    if ((i + j) & 1) I.push(a, c, b, b, c, d); else I.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setIndex(I);
  return g;
}

export class Terrain {
  constructor(scene, shadows, world) {
    this.world = world;
    this.tex = new THREE.DataTexture(world.H, GRID, GRID, THREE.RedFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.needsUpdate = true;
    this.uH = { value: this.tex };
    this.paint = { value: paintTexture(world) };
    const lay = (n) => TILES.indexOf(n) + '.';
    const VS = /* glsl */ `${HEAD}${HEIGHT}${GROUND}${STAR}
      uniform vec4 uLv; varying vec3 vP; varying vec2 vG;
      void main(){
        vec2 g=position.xz; float c=uLv.z; vec2 e=abs(g)/${N / 2}.; float m=sat((max(e.x,e.y)-.72)/.2)*uLv.w;
        g-=mod(g,2.)*m*sign(1.); vec2 xz=uLv.xy+g*c;
        vec3 h=ground(xz); float y=h.x;
        #ifndef DEPTH
        float bare=melted(xz)*(1.-smoothstep(.15,.8,uFoldA.w)); // on the sheets the lawns round the houses lie under snow like everything else
        #else
        float bare=0.;
        #endif
        float lift=${SNOW_LIFT}*(1.-smoothstep(.15,.85,bare));
        if(c<.7){ vec2 a=textureLod(uSnowA,snowUv(xz),0.).rg; float far=c>.3?smoothstep(1.,.70,max(e.x,e.y)):1.; lift=mix(lift,max(lift-a.r,-.02)+heaped(a),far); }
        if(uStar.w>0.&&c<.7) lift+=max(cutAt(dendrite(xz),c*.8),-.12)*(1.-smoothstep(.2,.7,bare))*(c>.3?smoothstep(1.,.70,max(e.x,e.y)):1.); // the great snowflake
        vP=vec3(xz.x,y+lift,xz.y); vG=h.yz;
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
      }`;
    const FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}${GROUND}${STAR}
      uniform highp sampler2DArray uTileN, uTileC; uniform sampler2D uPaint; varying vec3 vP; varying vec2 vG;
      uniform sampler2D uSnowF; uniform vec4 uSnowFo;
      float fin(vec2 uv){ vec2 a=textureLod(uSnowF,uv,0.).rg; return heaped(a)-a.r; }
      float hgt(vec2 uv){ vec2 a=textureLod(uSnowA,uv,0.).rg; return max(-a.r,-.13)+heaped(a); }
      vec2 tn(vec2 uv,float l){ return texture(uTileN,vec3(uv,l)).rg*2.-1.; }
      void main(){
        vec2 xz=vP.xz, uv=snowUv(xz); if(dot(xz,xz)>35910.) discard; vec3 V=normalize(uCam-vP); float D=distance(uCam,vP);
        vec4 pt=texture2D(uPaint,xz/384.+.5); vec4 mk=textureLod(uSnowB,uv,0.);
        float px=max(uSnowPx.x,D*.00035), md=2.*px/uSnowPx.z;
        float hl=hgt(uv-vec2(px,0.)), hr=hgt(uv+vec2(px,0.)), hd=hgt(uv-vec2(0.,px)), hu=hgt(uv+vec2(0.,px)), hc=hgt(uv);
        vec2 gs=vec2(hr-hl,hu-hd)/md;
        // Boot prints from the fine map, with the shade the low sun leaves in them.
        float fd=0., fs=1., fb=0.; vec2 fu=(xz-uSnowFo.xy)*uSnowFo.z+.5; float fw=smoothstep(.49,.40,max(abs(fu.x-.5),abs(fu.y-.5)))*smoothstep(26.,17.,D);
        if(fw>0.){ float e=max(1./2048.,D*.00055*uSnowFo.z), t=2.*e/uSnowFo.z; vec4 ff=textureLod(uSnowF,fu,0.); fd=heaped(ff.rg)-ff.r; fb=ff.b*fw; gs+=vec2(fin(fu+vec2(e,0.))-fin(fu-vec2(e,0.)),fin(fu+vec2(0.,e))-fin(fu-vec2(0.,e)))/t*fw*.8;
          vec2 sd=normalize(uSun.xz); float tn=uSun.y/length(uSun.xz); for(int i=1;i<4;i++){ float m=.045*float(i); fs=min(fs,1.-smoothstep(.0,.03,fin(fu+sd*m*uSnowFo.z)-fd-m*tn)); } fs=mix(1.,fs,fw); fd=max(-fd,0.)*fw; }
        // The low sun lays the shade of every heap and edge across the snow beside it.
        if(D<95.){ vec2 sd=normalize(uSun.xz); float tl=uSun.y/length(uSun.xz), s0=0.; for(int i=0;i<7;i++){ float m=.09+float(i)*(.085+.018*float(i)); s0=max(s0,(hgt(uv+sd*m*uSnowPx.z)-hc-m*tl)/(.030+m*.075)); } fs*=1.-smoothstep(-.10,1.,s0)*.92*smoothstep(95.,60.,D); }
        float bare=max(uFoldA.w<.8?melted(xz)*(1.-smoothstep(.15,.8,uFoldA.w)):0.,mk.r); fs=mix(fs,1.,sat(mk.b*1.6)*.9); gs*=1.-.55*sat(mk.b*1.3); // what fire has gone over lies smooth
        // the great snowflake: pressed in, clear ice at the bottom of its ribs, light on the edges that face the sun
        float cut=0., rime=0., gl=0.; vec3 q9=vec3(9.); if(uStar.w>0.){ float e=max(.05,D*.0011), sf=D*.0016; vec3 q=dendrite(xz); q9=q; if(q.x<1.5+sf*2.){ float h0=cutAt(q,sf); vec2 dh=vec2(cutAt(dendrite(xz+vec2(e,0.)),sf)-h0,cutAt(dendrite(xz+vec2(0.,e)),sf)-h0)/e;
          float k=(1.-smoothstep(-6.,0.,q.z-uStarK.x))*(1.-uStarK.y); gs=gs*(1.-.7*k*smoothstep(.1,-.2,q.x))+dh*1.9; { vec2 sd=normalize(uSun.xz); float tl=uSun.y/length(uSun.xz), m=.34+sf*1.5; fs*=1.-.72*smoothstep(.0,.10+sf*.2,cutAt(dendrite(xz+sd*m),sf)-h0-m*tl*.18); } cut=k*smoothstep(.03+sf,-mix(.04,.20,smoothstep(.01,.08,sf))-sf,q.x)*(1.-smoothstep(.3,.8,bare))*smoothstep(.42,.80,pt.b); rime=k*smoothstep(.25,-.1,q.x)*bare; fb=max(fb,k*(exp(-pow((q.x-.16)/(.13+sf),2.))*.6+rime)); gl=k*uStarK.z*(exp(-max(q.x,0.)*5.)*.35+exp(-q.y*q.y*30.)*cut); } }
        // the edge of the melt is a soft step down
        float n1=nz(xz*.35), n2=nz(xz*1.7+3.);
        vec4 yr=season(xz); if(uYear.x>0.){ yr.x=sat(yr.x+(n2*.30+nz(xz*.62+6.)*.26+(1.-1./sqrt(1.+dot(vG,vG)))*.8-pt.g*.35)*yr.x*(1.-yr.x)*4.); bare=max(bare,1.-yr.x); mk.a=max(mk.a,yr.w*.75); mk.b*=yr.x; gs*=mix(.45,1.,yr.x); fs=mix(1.,fs,yr.x); }
        float steep=1.-1./sqrt(1.+dot(vG,vG));
        float rag=n1*.05+n2*.03; if(uFoldA.w>0.) rag=mix(rag,nz(xz*.055+3.)*.045,uFoldA.w); /* seen from across the hall: larger, quieter shapes */ float rock=smoothstep(.27,.40,steep+rag);
        // wind-made ripples across the open snow
        vec2 wd=normalize(uWind.xz), wx=vec2(dot(xz,wd),dot(xz,vec2(-wd.y,wd.x)));
        float r1=nz(vec2(wx.x*.62+nz(xz*.2)*1.2,wx.y*.16)), r2=nz(vec2((wx.x+.18)*.62+nz((xz+wd*.18)*.2)*1.2,wx.y*.16));
        vec2 rip=wd*(r2-r1)*.85*(1.-pt.r);
        vec2 dt=tn(xz*.36,${lay('snow')})*.20*smoothstep(60.,8.,D)+tn(xz*.083+.3,${lay('snow')})*.26;
        vec3 Ns=normalize(vec3(-(vG+gs*1.15-rip)-dt*(1.-sat(abs(hc)*2.))+0.,1.).xzy);
        float sh=sunAt(vP,normalize(vec3(-vG.x,1.,-vG.y)))*fs;
        float ao=pt.b*(1.-sat(-hc*3.2)*.45)*(1.-sat(fd*7.)*.42);
        // snow
        vec3 alb=mix(vec3(.80,.85,.94),vec3(.90,.92,.97),n1*.5+.5); alb*=1.-pt.r*.16; alb=mix(alb,alb*vec3(.80,.74,.70),pt.r*(.35+.4*n2)*.7);
        alb=mix(alb,vec3(.56,.79,.93),mk.g*.72); alb=mix(alb,vec3(.93,.97,1.),fb*.85); alb*=mix(vec3(1.),vec3(.12,.11,.13),sat(mk.b*1.05)*.93); alb=mix(alb,alb*vec3(.62,.70,.82),mk.a*.6);
        vec3 c=snowLit(alb,Ns,V,vP,ao,sh,(1.-pt.r*.6+fb*2.2)*(1.-mk.b)*(1.-rock));
        if(cut>.01){ float nv=sat(dot(Ns,V)); vec3 R=reflect(-V,normalize(mix(Ns,vec3(0.,1.,0.),.35))); vec4 it=texture(uTileC,vec3(xz*.21,${lay('ice')})); vec3 Q=normalize(vec3(-vG.x,1.,-vG.y));
          float sf9=D*.0013; vec3 ic=cutBody(q9,it.r+n1*.2,sf9)*(skyLight(Q)*1.3+uSunCol*sh*(.20+.62*sat(dot(Ns,uSun))))+vec3(.05,.20,.32)*uSunCol*pow(sat(dot(-V,uSun)*.5+.5),4.)*.35*sh;
          ic+=skyLight(R)*(.16+.70*pow(1.-nv,3.))+uSunCol*sh*(pow(sat(dot(R,uSun)),160.)*5.+pow(sat(dot(R,uSun)),18.)*.28)+uSunCol*glint(vP,V,D)*sh*9.; ic=mix(ic,vec3(.92,.97,1.)*(skyLight(Q)*1.15+uSunCol*sh*(.22+.75*sat(dot(Ns,uSun)))),cutRim(q9,sf9)*.9); c=mix(c,ic,cut*.96);
          { vec2 gq=xz*3.4, gc=floor(gq); vec3 gh=h33(vec3(gc,7.)), fn=normalize(vec3((gh.x-.5)*1.5,1.,(gh.y-.5)*1.5)); c+=uSunCol*sh*cut*pow(sat(dot(reflect(-V,fn),uSun)),70.)*smoothstep(.24,.02,length(gq-gc-.5-(gh.zx-.5)*.5))*11.; } } // small facets, each of them turned another way: they flash as one goes by
        c+=vec3(.55,.80,1.15)*gl;
        if(uFoldA.w>0.) for(int i=0;i<5;i++){ float q=distance(xz,uHearth[i].xy)/7.; if(q<3.) c+=vec3(1.,.50,.17)*(alb*.35+.04)*step(.05,uHearth[i].z)*(.12+.78*uNight.x)*uFoldA.w*exp(-q*q)*(1.+.6*nz(xz*.7)); } // the light of the houses on the sheets, small and warm
        if(mk.g>.05){ mk.g*=1.-fb*.75; float nv=sat(dot(Ns,V)); vec3 R=reflect(-V,normalize(mix(Ns,vec3(0.,1.,0.),.4))); c=mix(c,c*.6+skyLight(R)*.6+uSunCol*pow(sat(dot(R,uSun)),90.)*sh*2.,mk.g*(.25+.5*pow(1.-nv,3.))); }
        if(bare>.01){
          // grass and earth where the hearths have melted the snow
          float g1=nz(xz*.21+9.), coal=smoothstep(.22,.70,mk.b), gr=smoothstep(-.5,.25,g1+n2*.35-mk.b*1.6-pt.r*1.5)*(1.-coal);
          vec4 cg=texture(uTileC,vec3(xz*.42,${lay('grass')})), cd=texture(uTileC,vec3(xz*.36,${lay('dirt')}));
          vec3 grass=mix(vec3(.105,.135,.042),vec3(.235,.205,.075),sat(cg.g*.8+g1*.4))*(cg.r*1.9+.05), dirt=mix(vec3(.105,.074,.055),vec3(.17,.125,.095),cd.g)*(cd.r*1.8+.1);
          vec3 ga=mix(dirt,grass,gr); ga*=mix(1.,.16,sat(mk.b)); if(coal>0.){ float as=smoothstep(.20,.85,nz(xz*.75+2.)*.50+n2*.30+nz(xz*4.3)*.18+cd.r*.55-.05); ga=mix(ga,mix(vec3(.010,.010,.013),vec3(.052,.060,.082),as*as)*(.30+cd.r*1.5),coal); } // burnt to a black crust, with ash lying on it
          if(uYear.x>0.){ // young grass with flowers in it, tall and golden later, with leaves lying about
            float m1=nz(xz*.052+5.), m2=nz(xz*.71+2.), blow=.86+.26*nz(xz*.10-uWind.xz*uTime*1.3), g=smoothstep(.15,.75,yr.y*1.35-(.5+.5*n1)*.35-(1.-cg.r)*.25)*(1.-pt.r*.85), au=smoothstep(.25,.75,yr.z*1.3-(.5+.5*m1)*.3+m2*.1);
            vec3 young=mix(vec3(.060,.125,.022),vec3(.225,.310,.070),sat(cg.g*.55+n2*.22+m1*.55+n1*.2+.22))*(cg.r*.85+.75), old=mix(vec3(.46,.135,.018),vec3(.88,.47,.060),sat(cg.g*.6+m2*.30+m1*.45+.22))*(cg.r*.85+.68);
            young=mix(young,mix(vec3(.62,.56,.12),vec3(.40,.46,.20),step(0.,nz(xz*.031+9.))),smoothstep(.30,.75,nz(xz*.10+3.)+n2*.35)*.55*smoothstep(12.,45.,D)*smoothstep(.55,.9,yr.y)); // meadows in flower, from afar
            gr=g; ga=mix(mix(dirt*vec3(1.02,.92,.66),old*vec3(.36,.40,.42),smoothstep(-.45,.15,m2*.6+m1*.5+cg.r*.5-.1)*.85),mix(young,old,au)*blow,g);
            if(D<70.){ float near=smoothstep(70.,30.,D); for(int i=0;i<2;i++){ vec2 q=xz*(i==0?2.3:3.9)+float(i)*13.7, o=floor(q); vec3 h=h33(vec3(o,float(i)*5.+1.)); vec2 e=fract(q)-.5-(h.xy-.5)*.6; float s=.068*(1.+D*.035), pet=.75+.25*cos(atan(e.y,e.x)*5.+h.z*6.), fl=smoothstep(s,s*.62,length(e)/pet)*step(.60-.30*m1,h.z);
              vec3 fc=h.x<.45?vec3(.92,.92,.88):h.x<.75?vec3(.95,.74,.10):h.x<.9?vec3(.42,.40,.90):vec3(.90,.30,.36); ga=mix(ga,mix(fc,vec3(.95,.62,.08),smoothstep(s*.35,s*.2,length(e))),fl*g*(1.-au)*near);
              vec2 ez=mat2(cos(h.z*40.),sin(h.z*40.),-sin(h.z*40.),cos(h.z*40.))*e; float lf=smoothstep(1.,.75,length(ez*vec2(6.,11.)/(1.+D*.015)))*step(.35,fract(h.z*7.)); ga=mix(ga,mix(vec3(.72,.26,.05),vec3(.86,.55,.10),h.x)*(.6+.6*h.y),lf*smoothstep(.45,.9,yr.z)*near); } }
          }
          vec2 dn=mix(tn(xz*.36,${lay('dirt')}),tn(xz*.42,${lay('grass')}),gr)*.7;
          vec3 Ng=normalize(vec3(-(vG+gs*.35)-dn,1.).xzy);
          float hk=sat(max(mk.g*1.2,fb*1.15))*(1.-coal), hw=0.; if(hk>.02){ float tip=smoothstep(.24,.72,cg.r*mix(1.,.6,1.-gr)+n2*.10+hk*.22); hw=hk*mix(.40,.94,tip); ga=mix(ga,mix(vec3(.34,.50,.66),vec3(.80,.90,.98),tip),hw); } // hoarfrost, thickest on the tips of the blades
          float wet=(smoothstep(.95,.35,bare)*.8+mk.a)*(1.-coal*.86)*(1.-hw*.7);
          vec3 cgd=lit(ga*mix(min(dim(),1.45),dim(),yr.y)*mix(1.,.55,sat(wet)),Ng,V,vP,mix(.95,.42,sat(wet)),0.,ao*mix(1.,texture(uTileN,vec3(xz*.42,${lay('grass')})).b,.6),sh,.25*(1.-coal),vec3(.1,.12,.02)*(1.-coal))*mix(vec3(1.),EMBER,yr.y*yr.z*uFoldA.w);
          float k=smoothstep(.42,.58,bare+(cg.r-.5)*.5); c=mix(c,cgd,k);
          c*=1.-.32*smoothstep(.0,.25,k)*smoothstep(.7,.3,k);
        }
        if(rock>.01){
          vec3 w=abs(normalize(vec3(-vG.x,1.,-vG.y))); w=pow(w,vec3(4.)); w/=w.x+w.z+1e-3;
          // two sizes of the same rock, so that it never shows a pattern
          float up=vP.y+n1*.8; vec2 ua=vec2(vP.z,up), ub=vec2(vP.x,up); float far=smoothstep(22.,90.,D);
          vec4 q=texture(uTileC,vec3(ua*.105,${lay('rock')}))*w.x+texture(uTileC,vec3(ub*.105,${lay('rock')}))*w.z, q2=texture(uTileC,vec3(ua*.027+.37,${lay('rock')}))*w.x+texture(uTileC,vec3(ub*.027+.37,${lay('rock')}))*w.z;
          vec2 a1=tn(ua*.105,${lay('rock')})*mix(1.,.45,far)+tn(ua*.027+.37,${lay('rock')})*.75, b1=tn(ub*.105,${lay('rock')})*mix(1.,.45,far)+tn(ub*.027+.37,${lay('rock')})*.75;
          vec3 Nr=normalize(vec3(-vG.x,1.,-vG.y)*.9+vec3(b1.x*w.z,(a1.y*w.x+b1.y*w.z)*.8,a1.x*w.x)*1.05);
          float band=nz(vec2(up*.13+n1*.5,nz(xz*.02)*3.));
          vec3 ra=mix(vec3(.150,.150,.205),vec3(.290,.250,.250),sat(q2.g*.7+.35*band+.15))*(q.r*1.05+.28)*(q2.r*.95+.42);
          ra=mix(ra,dot(ra,vec3(.4,.4,.2))*vec3(.74,.96,1.12),uFoldA.w); // in the hall it is dark and cold, without a trace of violet
          vec3 cr=lit(ra*mix(vec3(1.),vec3(1.14,1.16,1.0),dim()-1.),Nr,V,vP,.86,0.,ao*mix(1.,texture(uTileN,vec3(mix(ub,ua,step(w.z,w.x))*.105,${lay('rock')})).b,.7),sh,.12,vec3(0.));
          float keep=smoothstep(.62,.86,Nr.y+n2*.12)*(1.-.75*uFoldA.w); // snow holds on the ledges
          c=mix(c,mix(cr,c,keep),smoothstep(.2,.8,rock));
        }
        c+=gFront;
        gl_FragColor=vec4(fogged(c,vP),1.);
      }`;
    this.levels = [];
    const g0 = grid(false), g1 = grid(true);
    for (let k = 0; k < LEVELS; k++) {
      const lv = { value: new THREE.Vector4(0, 0, C0 * 2 ** k, k < LEVELS - 1 ? 1 : 0) };
      const m = new THREE.Mesh(k ? g1 : g0, mat({ world: 1, vs: VS, fs: FS, uniforms: { uLv: lv, uH: this.uH, uPaint: this.paint } }));
      m.frustumCulled = false;
      m.renderOrder = 10 + k;
      scene.add(m);
      this.levels.push({ m, lv });
    }
    // A plain sheet is enough to throw the hills' shadows.
    const sn = 192, sg = new THREE.PlaneGeometry(384, 384, sn, sn).rotateX(-Math.PI / 2);
    const sm = new THREE.Mesh(sg, mat({ defines: { DEPTH: 1 }, vs: /* glsl */ `${HEIGHT} float H(ivec2 i){ return texelFetch(uH,clamp(i,ivec2(0),ivec2(${GRID - 1})),0).r; } void main(){ vec3 h=ground(position.xz); ivec2 i=ivec2(position.xz+${HALF}.5); float c=H(i)*2.; vec2 b=abs(vec2(H(i+ivec2(1,0))+H(i-ivec2(1,0)),H(i+ivec2(0,1))+H(i-ivec2(0,1)))-c); gl_Position=projectionMatrix*viewMatrix*vec4(position.x,h.x-.17-1.6*max(b.x,b.y),position.z,1.); }`, fs: 'void main(){}', uniforms: { uH: this.uH }, side: THREE.DoubleSide, extra: { colorWrite: false } }));
    sm.frustumCulled = false;
    shadows.add(sm);
  }

  // Centres the fine grids on a point.
  follow(x, z) {
    for (const { lv } of this.levels) { const s = lv.value.z * 2; lv.value.x = Math.round(x / s) * s; lv.value.y = Math.round(z / s) * s; }
  }

  touched() { this.tex.needsUpdate = true; }
}

// Paths, needles under the trees, and soft shade beneath things that never move.
function paintTexture(w) {
  const n = 512, d = new Uint8Array(n * n * 4), A = new Float32Array(n * n).fill(1), G = new Float32Array(n * n);
  const k = n / 384, spot = (x, z, r, a, dst, mul) => {
    const cx = (x + 192) * k, cz = (z + 192) * k, R = r * k;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(n - 1, Math.ceil(cz + R)); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(n - 1, Math.ceil(cx + R)); i++) {
      const q = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / R;
      if (q >= 1) continue;
      const f = (1 - q * q) ** 2 * a;
      if (mul) dst[j * n + i] *= 1 - f; else dst[j * n + i] = Math.max(dst[j * n + i], f);
    }
  };
  for (const t of w.trees) { spot(t.x, t.z, 3.1 * t.s, 0.34, A, true); spot(t.x, t.z, 2.4 * t.s, 0.7, G, false); }
  for (const t of w.rocks) spot(t.x, t.z, 2.1 * t.s, 0.42, A, true);
  for (let i = 0; i < w.nBlocks; i += 2) {
    const y = w.rest[i * 7 + 1], x = w.rest[i * 7], z = w.rest[i * 7 + 2], s = w.structs[w.struct[i]];
    if (y - (s.y || y) < 2.2) spot(x, z, 1.7, 0.09, A, true);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / k - 192, z = (j + 0.5) / k - 192, o = (j * n + i) * 4;
    const p = Math.abs(x) < 80 && z > -110 && z < 100 ? smooth(1.9, 0.6, pathDistance(x, z)) * (0.75 + 0.25 * noise2(x * 0.7, z * 0.7, 2)) : 0;
    d[o] = clamp(p, 0, 1) * 255; d[o + 1] = clamp(G[j * n + i], 0, 1) * 255; d[o + 2] = clamp(A[j * n + i], 0.25, 1) * 255; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function setHearths(world) {
  let k = 0;
  const list = [];
  for (const s of world.structs) {
    if (!s.hearth) continue;
    const v = U.uHearth.value[k++];
    const z = s.name === 'keep' ? s.z - 1.5 : s.z;
    v.set(s.x, z, HEARTH_MELT[s.name], 0);
    list.push({ s, v, r: HEARTH_MELT[s.name], x: s.x, z });
  }
  return list;
}

// ---------------------------------------------------------------------------------------------- ice

// The frozen fall: ribs of ice hung over the cliff, thick in the middle, spilling out over the pool.
export function makeFall(scene, H) {
  const line = [], cols = 64, W = 7.2, rnd = (x, k) => { const s = Math.sin(x * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const n1 = (x, k) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return rnd(i, k) * (1 - u) + rnd(i + 1, k) * u; };
  // Rows at equal steps along the slope, so that the cliff gets as many as the pool.
  let len = 0, last = null, next = 0;
  for (let z = FALL.z - 5.5; z < FALL.z + 34; z += 0.04) {
    const x = streamX(Math.min(z, FALL.z + 3)) + Math.max(0, z - FALL.z - 3) * 0.12, y = Math.max(heightAt(H, x, z), LAKE.level - 0.1);
    if (last) len += Math.hypot(z - last[1], y - last[0]);
    last = [y, z];
    if (len >= next) { line.push([x, z, len]); next += 0.32; }
  }
  const P = [], A = [], I = [], n = [0, 1, 0], rows = line.length;
  line.forEach(([cx, z, s], j) => {
    const mid0 = Math.max(heightAt(H, cx, z), LAKE.level - 0.25);
    const end = Math.min(1, j / 9) * Math.min(1, (rows - 1 - j) / 22), wide = W * (1 + 0.42 * Math.max(0, 1 - j / 26) - 0.42 * Math.min(1, Math.max(0, j - 60) / 60));
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * 2 - 1, x = cx + u * wide + (n1(s * 0.35 + 9, 3) - 0.5) * 0.7, gy = heightAt(H, x, z);
      normalAt(H, x, z, n, 0.8);
      const f = u * wide, sway = (n1(s * 0.22, 5) - 0.5) * 1.4;
      const big = 1 - Math.abs(n1((f + sway) * 0.55 + 40, 1) * 2 - 1), mid = 1 - Math.abs(n1((f + sway * 0.6) * 1.35 + 70 + s * 0.05, 2) * 2 - 1), fine = n1(f * 4.1 + s * 0.12, 4), knob = n1(s * 0.9 + Math.floor((f + 20) * 0.9) * 7.3, 6);
      const rim = Math.sqrt(Math.max(0, 1 - u * u)), t = end * (rim * (0.35 + big * 0.95 + mid * 0.42 + fine * 0.10 + knob * 0.22)) - (1 - end * rim) * 0.5;
      const flat = Math.min(1, Math.max(0, n[1]));
      P.push(x + n[0] * t * (1 - flat * 0.5), Math.min(Math.max(gy, LAKE.level - 0.25), mid0 + 0.7) + n[1] * t * 0.55 + (1 - flat) * t * 0.1, z + n[2] * t); // it does not climb the walls beside it
      A.push(f, s, t, mid);
      if (i < cols && j < rows - 1) { const o = j * (cols + 1) + i; I.push(o, o + 1, o + cols + 1, o + 1, o + cols + 2, o + cols + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('aF', new THREE.BufferAttribute(new Float32Array(A), 4)); g.setIndex(I); g.computeVertexNormals();
  const l = TILES.indexOf('ice') + '.', s = TILES.indexOf('snow') + '.';
  const m = mat({
    world: 1, side: THREE.DoubleSide,
    vs: /* glsl */ `attribute vec4 aF; varying vec3 vP,vN; varying vec4 vF; void main(){ vP=position; vN=normal; vF=aF; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler2DArray uTileN,uTileC; varying vec3 vP,vN; varying vec4 vF;
      void main(){
        vec3 N0=normalize(vN),V=normalize(uCam-vP); if(dot(N0,V)<0.&&!gl_FrontFacing) N0=-N0; vec3 T=normalize(cross(N0,vec3(0.,0.,1.))+vec3(1e-4,0.,0.)),B=cross(N0,T);
        vec2 q=vec2(vF.x*.30,vF.y*.050); vec3 a=texture(uTileC,vec3(q,${l})).rgb; vec3 na=texture(uTileN,vec3(q,${l})).rgb; vec2 nr=vec2(nz(vec2(vF.x*3.1,vF.y*.35)),nz(vec2(vF.x*1.3+7.,vF.y*1.1)));
        vec3 N=normalize(N0+T*((na.r*2.-1.)*.35+nr.x*.22)+B*((na.g*2.-1.)*.25+nr.y*.12)); float sh=sunAt(vP,N0), nv=sat(dot(N,V));
        float thick=sat(vF.z*.62), rib=sat(vF.w); vec3 deep=mix(vec3(.10,.36,.52),vec3(.46,.76,.88),sat(rib*.75+a.r*.45-.18)); deep=mix(vec3(.55,.70,.80),deep,smoothstep(.02,.34,thick));
        vec3 c=lit(deep,N,V,vP,.20,0.,mix(.62,1.,rib),sh,.55,vec3(.25,.65,.85)); vec3 R=reflect(-V,N); c+=skyLight(R)*(.10+.6*pow(1.-nv,3.5))+uSunCol*pow(sat(dot(R,uSun)),46.)*sh*1.3; c+=vec3(.05,.24,.36)*(uZen+uSunCol*.10*sh)*thick*(1.-rib*.5);
        // frost on the ribs, snow wherever it can lie
        float fr=smoothstep(.62,.95,rib+a.g*.25+nr.x*.12)*.55, ly=smoothstep(.52,.74,N0.y+nr.y*.10); vec2 sn=texture(uTileN,vec3(vP.xz*.36,${s})).rg*2.-1.;
        c=mix(c,snowLit(vec3(.88,.92,.98),normalize(N0+vec3(sn.x,0.,sn.y)*.22),V,vP,1.,sh,.7),max(fr,ly)); c+=lamps(vP,N,vec3(.4,.55,.65),.4);
        if(uYear.x>0.){ float k=smoothstep(.25,.8,1.-season(vP.xz,.05).x+nr.x*.15); // for a while it is water again
          if(k>0.){ float r1=nz(vec2(vF.x*4.3,vF.y*.42-uTime*7.)), r2=nz(vec2(vF.x*9.7+3.,vF.y*1.1-uTime*11.)), foam=smoothstep(-.35,.75,r1*.6+r2*.5+(1.-N0.y)*.55-.1); vec3 w=mix(vec3(.020,.060,.062)*(skyLight(N0)+uSunCol*sh*.3)+skyLight(R)*(.05+.5*pow(1.-nv,4.)),vec3(.80,.88,.93)*(skyLight(N0)*.9+uSunCol*sh*.45),foam); c=mix(c,w,k); } }
        gl_FragColor=vec4(fogged(c,vP),1.);
      }`,
  });
  const o = new THREE.Mesh(g, m);
  o.renderOrder = 19;
  scene.add(o);
  return o;
}

export function makeIce(scene, terrain) {
  const P = [], I = [], y = LAKE.level;
  P.push(LAKE.x, y, LAKE.z);
  const n = 96;
  for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; P.push(LAKE.x + Math.cos(a) * LAKE.rx * 1.25, y, LAKE.z + Math.sin(a) * LAKE.rz * 1.3); if (i < n) I.push(0, i + 2, i + 1); }
  let o = P.length / 3;
  for (let z = -10; z <= FALL.z + 8; z += 2) { const x = streamX(z), w = z > FALL.z - 18 ? 11.5 : 7.5; P.push(x - w, y - 0.004, z, x + w, y - 0.004, z); if (z < FALL.z + 8) { I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); } o += 2; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setIndex(I);
  const l = TILES.indexOf('ice') + '.', s = TILES.indexOf('snow') + '.';
  const m = mat({
    world: 1,
    vs: /* glsl */ `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${SKY_FN}${SNOW}${GROUND}${HEIGHT}${STAR}
      uniform sampler2D uSnowF; uniform vec4 uSnowFo;
      uniform highp sampler2DArray uTileN, uTileC; varying vec3 vP;
      void main(){
        vec2 xz=vP.xz; vec3 V=normalize(uCam-vP); float D=distance(uCam,vP); vec2 uv=snowUv(xz);
        // what blades have cut into it: x the groove, y the crushed ice along it
        vec2 fu=(xz-uSnowFo.xy)*uSnowFo.z+.5, sc=vec2(0.); float fw=smoothstep(.49,.42,max(abs(fu.x-.5),abs(fu.y-.5)))*smoothstep(34.,20.,D); if(fw>0.) sc=textureLod(uSnowF,fu,0.).rg*fw;
        float dep=max(vP.y-ground(xz).x,0.);
        vec4 mk=textureLod(uSnowB,uv,0.); vec2 pr=textureLod(uSnowA,uv,0.).rg;
        // look into it: two layers of cracks at different depths slide over each other
        vec2 par=V.xz/max(V.y,.12);
        vec4 a=texture(uTileC,vec3(xz*.105,${l})), a2=texture(uTileC,vec3((xz-par*.22)*.062+.37,${l})), na=texture(uTileN,vec3(xz*.105,${l})), nb=texture(uTileN,vec3((xz-par*.22)*.062+.37,${l}));
        vec3 deep=mix(vec3(.17,.36,.42),vec3(.018,.075,.125),smoothstep(.0,1.3,dep));
        deep+=vec3(.20,.36,.42)*(smoothstep(.55,.95,a.r)*.55+smoothstep(.6,.98,a2.r)*.35)*exp(-dep*.35);
        float crack=(1.-na.b)*1.3+(1.-nb.b)*.5;
        vec3 N=normalize(vec3((na.rg*2.-1.)*.10,1.).xzy+vec3(nz(xz*.4),0.,nz(xz*.4+5.))*.018);
        float sh=sunAt(vP,vec3(0.,1.,0.)); vec3 R=reflect(-V,N); R.y=abs(R.y); float nv=sat(dot(N,V)), F=.04+.96*pow(1.-nv,5.);
        vec3 sky=skyBase(R); // the far slopes stand in the mirror too
        vec2 rh=normalize(R.xz+1e-5); float mt=.10+.07*nz(rh*5.+3.)+.04*nz(rh*17.+1.); sky=mix(sky,mix(uFogCol*.62,uFogSun*.5,pow(max(dot(R,uSun),0.),4.)),smoothstep(mt+.03,mt-.03,R.y)*.8);
        vec3 body=deep*(uSunCol*(.10+.30*sat(uSun.y))*sh+skyLight(vec3(0.,1.,0.))*.9)+vec3(.55,.70,.80)*crack*.22*(skyLight(vec3(0.,1.,0.))+uSunCol*sh*.2);
        vec3 c=mix(body,sky,F*.9); vec3 H=normalize(uSun+V); c+=uSunCol*sh*ggx(sat(dot(N,H)),.055)*F*.55;
        // blown snow lies in thin tongues, and round the edge
        vec2 wd=normalize(uWind.xz); vec2 q=vec2(dot(xz,wd),dot(xz,vec2(-wd.y,wd.x)));
        float dr=smoothstep(.12,.62,fbm(vec2(q.x*.045,q.y*.17))+fbm(xz*.35)*.35+.05)+smoothstep(.55,.05,dep)*1.1; dr=sat(dr)*(1.-sat(pr.r*9.))*(1.-mk.r);
        vec2 sn=texture(uTileN,vec3(xz*.36,${s})).rg*2.-1.; vec3 Ns=normalize(vec3(sn*.3,1.).xzy);
        c=mix(c,snowLit(vec3(.86,.90,.96),Ns,V,vP,1.,sh,.8),smoothstep(.25,.7,dr+(a.r-.5)*.4));
        c=mix(c,vec3(.75,.88,.95)*(skyLight(N)+uSunCol*sh*.35),mk.g*.55); c*=1.-mk.b*.6;
        if(uStar.w>0.){ float sf=.04+D*.0016; vec3 q=dendrite(xz); float k=(1.-smoothstep(-6.,0.,q.z-uStarK.x))*(1.-uStarK.y), f=k*(smoothstep(.10+sf,-.25-sf,q.x)*(.62+.38*nz(xz*7.))+exp(-q.y*q.y*18.)*.3*step(q.x,0.)); c=mix(c,vec3(.88,.95,1.)*(skyLight(vec3(0.,1.,0.))*1.05+uSunCol*sh*.45),sat(f*.85)); c+=vec3(.55,.80,1.15)*k*uStarK.z*exp(-max(q.x,0.)*5.)*.3; } // the arms of the great snowflake run on over the ice as rime
        float cg=sat(sc.x*1.6)*(.78+.22*nz(xz*23.)), cr=sat(sc.y*2.2)*smoothstep(.25,.7,nz(xz*31.)*.5+.5+sc.y*.4); c=mix(c,vec3(.84,.93,.98)*(skyLight(vec3(0.,1.,0.))*1.05+uSunCol*sh*.42),max(cg*.80,cr*.85));
        c+=lamps(vP,N,vec3(.35,.45,.5),.6);
        // Up on the wall of the hall it is a pale pane with white cracks, and the star stands mirrored in it, in the ice as in the open water.
        float up=0., mir=0.; vec3 L0=vec3(0.), star=vec3(0.);
        #ifdef FOLDED
        if(uFoldA.w>0.){ up=smoothstep(.2,.85,uFoldA.w); L0=skyLight(vec3(0.,1.,0.)); star=mix(vec3(dot(uSunCol,vec3(.3,.5,.2))),uSunCol,.35)*vec3(.86,1.,1.12)*.62+uSkyB*.22;
          float px=(fwidth(xz.x)+fwidth(xz.y))*.5, z=uFoldA.y*.62/12.5, thaw=uYear.x>0.?1.-season(xz,.035).x:0.; vec2 q=(xz-vec2(6.,-20.)+vec2(nz(xz*.35+uTime*.9),nz(xz*.35-uTime*.8+5.))*1.1*thaw)*z, m; float u,w,k=foldSheet(q,m,u,w); int i=int(k)%${FOLD_COL}; float mq=(mix(texelFetch(uFoldT,ivec2(${FOLD_N},i),0).x,texelFetch(uFoldT,ivec2(${FOLD_N},(i+1)%${FOLD_COL}),0).x,fract(k))-u)/z+nz(xz*.6)*.5; mir=smoothstep(-1.6,2.6,mq)*(.62+.38*smoothstep(1.,6.5,mq))*(.86+.14*nz(xz*vec2(.22,1.3)));
          vec2 y=xz+vec2(nz(xz*.10),nz(xz*.10+7.))*3.; float c1=abs(nz(y*.052+1.)), c2=abs(nz(y*.115+4.)), c3=abs(nz(y*.27+9.)), cw=1.+px*1.4, net=smoothstep(.055*cw,.0,c1)+.75*smoothstep(.050*cw,.0,c2)*smoothstep(-.3,.4,nz(xz*.05+3.))+.4*smoothstep(.07*cw,.0,c3)*smoothstep(.0,.5,nz(xz*.07+8.));
          vec3 pane=mix(vec3(.17,.43,.50),vec3(.40,.68,.72),sat(.5+.5*nz(xz*.055+2.)+.25*nz(xz*.19)))*(L0*.95+uSunCol*sh*.4); pane=mix(pane,star,mir*.62); pane=mix(pane,vec3(.88,.96,.99)*(L0*1.05+uSunCol*sh*.4),sat(net)*.85);
          c=mix(c,mix(pane,c,smoothstep(.25,.7,dr+(a.r-.5)*.4)),up); }
        #endif
        if(uYear.x>0.){ // it breaks into floes, and there is the dark water with the sky in it
          vec4 yr=season(xz,.035); vec2 q=xz*.30+vec2(nz(xz*.5),nz(xz*.5+4.))*.35, o=floor(q); float d1=9.,d2=9.; vec2 id=o; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 e=o+vec2(i,j), h=vec2(h21(e+1.7),h21(e+8.3)); float e1=length(q-e-.5-(h-.5)*.8); if(e1<d1){ d2=d1; d1=e1; id=e; } else d2=min(d2,e1); }
          float op=1.-yr.x, k=max(smoothstep(.25,.85,op*1.3-h21(id+3.1)*.45),smoothstep(op*.55,op*.55-.05,(d2-d1)*.75)*step(.02,op)); vec2 wv=vec2(nz(xz*1.1+uTime*vec2(1.1,.5)),nz(xz*1.1-uTime*vec2(.4,1.2)+7.))*.030+vec2(nz(xz*3.7+uTime*2.),nz(xz*3.7-uTime*1.6+3.))*.014;
          vec3 Nw=normalize(vec3(wv.x,1.,wv.y)), Rw=reflect(-V,Nw); Rw.y=abs(Rw.y); float Fw=.03+.97*pow(1.-sat(dot(Nw,V)),5.); vec3 sw=skyBase(Rw); vec2 rw=normalize(Rw.xz+1e-5); float me=.14+.07*nz(rw*5.+3.)+.04*nz(rw*17.+1.); vec3 hill=mix(vec3(.030,.055,.030),vec3(.10,.065,.022),yr.z)*(uZen*1.2+uSunCol*.35); sw=mix(sw,mix(uFogCol*.35,hill,.6),smoothstep(me+.04,me-.04,Rw.y)*.85);
          vec3 wc=mix(vec3(.05,.085,.06),vec3(.006,.022,.026),smoothstep(0.,1.1,dep))*(skyLight(vec3(0.,1.,0.))*.8+uSunCol*sh*.25)+sw*max(Fw,.10)+uSunCol*sh*pow(sat(dot(Rw,uSun)),240.)*9.+lamps(vP,Nw,vec3(.30,.32,.30),.3); if(up>0.) wc=mix(wc,mix(vec3(.040,.150,.185),vec3(.075,.235,.250),sat(.5+nz(xz*.09+uTime*.25)*.7))*L0+star*mir*(.70+7.*max(wv.x,0.)),up); c=mix(c,wc,k); }
        gl_FragColor=vec4(fogged(c,vP),1.);
      }`,
    uniforms: { uH: terrain.uH },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  scene.add(mesh);
  return mesh;
}

