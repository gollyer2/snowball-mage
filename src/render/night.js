// The night of the other side, and everything that is cut out of it: the shadow, its snowballs, the crack in the air, the
// lake as a mirror, the wall of snow that hangs still. What is made of it has no surface: one looks through it at the same
// stars, and they stay where they are while it moves.
import * as THREE from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LAKE } from '../world/height.js';
import { HEAD, LIGHT, mat } from './glsl.js';

export const NIGHT = /* glsl */ `
float pin(vec3 d,float n,float p,float w){ vec3 q=d*n,i=floor(q),h=h33(i+7.); vec3 c=(h-.5)*.5; float l=length(fract(q)-.5-c); return step(p,h.x)*smoothstep(w,0.,l)*(.25+.75*h.y*h.y)*(.75+.25*sin(uTime*(1.+2.*h.z)+h.y*40.)); }
vec3 night(vec3 d){
  float e=dot(d,normalize(vec3(.42,.62,-.66))), band=exp(-e*e*9.); float cl=nz(d.xy*7.+d.z*5.)*.5+nz(d.zy*17.-d.x*11.)*.28+nz(d.xz*41.+3.)*.14; float mw=band*smoothstep(-.35,.7,cl);
  vec3 c=mix(vec3(.0008,.0016,.007),vec3(.003,.008,.028),smoothstep(.75,-.1,d.y))+vec3(.003,.012,.036)*mw+vec3(.007,.022,.045)*mw*mw*smoothstep(.0,.6,cl);
  c+=vec3(.80,.90,1.)*(pin(d,150.,.965-.05*band,.36)*1.5+pin(d,74.,.985,.27)*4.2)+vec3(1.,.86,.72)*pin(d.zxy,51.,.991,.20)*6.; return c; }
`;
const RIM = 'vec3(.62,.82,1.25)';

const SKIN = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  uniform vec4 uAt; uniform vec3 uRoot; varying vec3 vP,vN,vR,vQ;
  void main(){
    mat4 m=skinWeight.x*getBoneMatrix(skinIndex.x)+skinWeight.y*getBoneMatrix(skinIndex.y)+skinWeight.z*getBoneMatrix(skinIndex.z)+skinWeight.w*getBoneMatrix(skinIndex.w);
    vec3 w=(m*bindMatrix*vec4(position,1.)).xyz-uRoot, n=normalize(mat3(m)*mat3(bindMatrix)*normal); float c=cos(uAt.w),s=sin(uAt.w); mat2 r=mat2(c,-s,s,c);
    w.xz=r*w.xz; n.xz=r*n.xz; w+=uAt.xyz; vR=position; vN=n; vP=w; vQ=w;
    #ifdef HULL
    w+=normalize(n)*(.012+.0021*length(uCam-w)); vP=w;
    #endif
    #ifdef MIRROR
    w.y=2.*float(MIRROR)-w.y; vN.y=-n.y; vP=w; vQ=uCam+(w-uCam)*clamp((float(MIRROR)-uCam.y)/min(w.y-uCam.y,-.01),0.,1.); w=vQ; // laid flat onto the ice, along the line of sight
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
// uK: how much of it is there, from the feet up · open to a blow · just been hit · how solid
const EDGE = /* glsl */ `uniform vec4 uK; varying vec3 vP,vN,vR,vQ;
  float edge(){ float q=vR.y*.40+nz(vR.xy*6.+vR.z*4.)*.10+nz(vR.zy*21.+vR.x*9.)*.05+.10, e=uK.x*1.5-.10-q; if(e<0.) discard; return smoothstep(.09,0.,e); }`;
const OVAL = `float oval(vec2 p){ return length((p-vec2(${LAKE.x}.,${LAKE.z}.))/vec2(${LAKE.rx}.,${LAKE.rz}.)); }`;

// The mage's own bones a second time, without the mage: what is drawn on them is cut out of the night.
export class Cut {
  constructor(engine, gltf, geo) {
    this.root = cloneRig(gltf.scene); this.clips = new Map(gltf.animations.map((c) => [c.name, c])); this.bones = new Map(); const l = []; let src = null;
    this.root.traverse((n) => { if (n.isBone) this.bones.set(n.name, n); if (n.isMesh) { l.push(n); if (n.isSkinnedMesh && !src) src = n; } });
    this.sk = src.skeleton; const bind = src.bindMatrix.clone(); for (const m of l) m.removeFromParent();
    this.meshes = []; this.shadows = []; this.parts = new Map(); this.u = { uLook: { value: new THREE.Vector4() }, uGone: { value: new THREE.Vector4() } }; this.on = true;
    engine.main.add(this.root); this.mixer = new THREE.AnimationMixer(this.root); this.uRoot = { value: this.root.position };
    const mk = (scene, m, order) => { const o = new THREE.SkinnedMesh(geo, m); o.bind(this.sk, bind); o.frustumCulled = false; o.visible = false; o.renderOrder = order; scene.add(o); return o; };
    const set = () => ({ uAt: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4(0, 0, 0, 1) }, uRoot: this.uRoot });
    const body = /* glsl */ `${HEAD}${LIGHT}${NIGHT}${EDGE} void main(){ float ed=edge(); vec3 V=normalize(uCam-vP),N=normalize(vN); if(!gl_FrontFacing) N=-N; float nv=sat(dot(N,V)), D=length(uCam-vP), w=sat(D/26.), rim=smoothstep(mix(.66,.50,w),1.,1.-nv+uK.y*.16), cr=smoothstep(.30,1.1,length(fwidth(N)))*smoothstep(14.,4.,D);
      vec3 c=night(-V)*1.35; float br=.5+.5*sin(uTime*9.); c+=${RIM}*rim*rim*mix(.9,3.2+1.6*br,uK.y)+${RIM}*cr*(.10+.25*uK.y)+vec3(2.2,2.6,3.4)*ed; c=mix(c,vec3(3.,3.3,3.8),uK.z*(.35+.65*rim)); gl_FragColor=vec4(c,1.); }`;
    const hull = (u) => mk(engine.main, mat({ vs: SKIN, defines: { HULL: 1 }, uniforms: u, side: THREE.BackSide, fs: `${HEAD}${EDGE} void main(){ edge(); float br=.5+.5*sin(uTime*9.); gl_FragColor=vec4(${RIM}*mix(1.15,3.4+1.4*br,uK.y)+uK.z*1.5,1.); }` }), 1);
    const only = `${HEAD}${EDGE} void main(){ edge(); gl_FragColor=vec4(1.); }`;
    // A: itself · B: the second of it · F: where it will be, only an outline · R: what the ice shows
    const one = (more) => { const u = set(); return { u, l: more(u), on: false }; }, D = { side: THREE.DoubleSide };
    this.A = one((u) => [mk(engine.main, mat({ vs: SKIN, fs: body, uniforms: u, ...D }), 1), mk(engine.shadows, mat({ vs: SKIN, fs: only, uniforms: u, ...D, extra: { colorWrite: false } }), 0), hull(u)]);
    this.B = one((u) => [mk(engine.main, mat({ vs: SKIN, fs: body, uniforms: u, ...D }), 1), mk(engine.shadows, mat({ vs: SKIN, fs: only, uniforms: u, ...D, extra: { colorWrite: false } }), 0), hull(u)]);
    this.F = one((u) => [mk(engine.over, mat({ vs: SKIN, fs: only, uniforms: u, ...D, extra: { colorWrite: false } }), 1),
      mk(engine.over, mat({ vs: SKIN, uniforms: u, ...D, transparent: true, fs: /* glsl */ `${HEAD}${EDGE} void main(){ float ed=edge(); vec3 V=normalize(uCam-vP),N=normalize(vN); if(!gl_FrontFacing) N=-N; float nv=sat(dot(N,V)), rim=pow(1.-nv,2.2), dash=.72+.28*sin(vP.y*42.-uTime*7.);
        gl_FragColor=vec4(vec3(1.5,1.75,2.3)*(rim*1.5+.10+ed),sat(rim*1.35*dash+.08+ed)*uK.w); }` }), 2)]);
    const mirror = { MIRROR: LAKE.level + 0.02 }, refl = (u) => [mk(engine.over, mat({ vs: SKIN, defines: mirror, uniforms: u, ...D, transparent: true, extra: { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }, fs: /* glsl */ `${HEAD}${EDGE}${OVAL} void main(){ float ed=edge(), o=oval(vQ.xz); vec3 V=normalize(uCam-vQ),N=normalize(vN); float rim=smoothstep(.42,.95,1.-abs(dot(N,V)));
        gl_FragColor=vec4(vec3(.002,.004,.012)+${RIM}*rim*rim*1.35,uK.w*smoothstep(1.,.93,o)*.94); }` }), -18)];
    this.R = one(refl);
    for (const c of [this.A, this.B]) c.l[1].layers.set(1);
  }
  settle() { this.root.updateMatrixWorld(true); }
  // Shows one of them: where, turned by how much against the pose, how much of it, open, hit, solid.
  put(c, x, y, z, turn, there, open = 0, hit = 0, solid = 1) { c.u.uAt.value.set(x, y, z, turn); c.u.uK.value.set(there, open, hit, solid); const v = there > 0.004 && solid > 0.004; if (v !== c.on) { c.on = v; for (const o of c.l) o.visible = v; } }
  hide() { for (const c of [this.A, this.B, this.F, this.R]) if (c.on) { c.on = false; for (const o of c.l) o.visible = false; } }
}

// Its snowballs: as round and as lumpy as real ones, but night inside, with frost along the edge so that they can be read.
const MOST = 48;
export class DarkBalls {
  constructor(engine) {
    const b = new THREE.IcosahedronGeometry(1, 5), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', b.attributes.position);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); g.setAttribute('aP', this.a); g.setAttribute('aQ', this.b); g.instanceCount = 0; this.g = g;
    const vs = /* glsl */ `${HEAD} attribute vec4 aP,aQ; varying vec3 vP,vL,vG; varying vec4 vQ; void main(){ vec3 l=position; float c=cos(aQ.y),s=sin(aQ.y); vL=l; vQ=vec4(aP.w,aQ.x,aQ.z,aQ.w); vec3 q=l; q.yz=mat2(c,-s,s,c)*q.yz; float d=1.+.055*nz(l.xy*2.3+l.z*1.9+aQ.x*9.)+.03*nz(l.yz*5.+l.x*4.+aQ.x*5.); vP=aP.xyz+q*d*aP.w; vG=q; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
    const m = new THREE.Mesh(g, mat({ vs, fs: /* glsl */ `${HEAD}${LIGHT}${NIGHT} varying vec3 vP,vL,vG; varying vec4 vQ;
      void main(){ vec3 V=normalize(uCam-vP),G=normalize(vG); float n=nz(vL.xy*4.+vL.z*3.7+vQ.y*7.)*.5+nz(vL.yz*11.+vL.x*8.)*.30+nz(vL.zx*27.+vL.y*21.)*.16; vec3 sx=dFdx(vP),sy=dFdy(vP),r1=cross(sy,G),r2=cross(G,sx); float dt=dot(sx,r1); vec3 gd=sign(dt)*(dFdx(n)*r1+dFdy(n)*r2); vec3 N=normalize(abs(dt)*G-gd*vQ.x*.22); float nv=sat(dot(G,V)), rim=smoothstep(.55,1.,1.-nv), fr=smoothstep(.22,.55,n+rim*.42-.06);
        vec3 c=night(-V)*.9+vec3(.62,.82,1.25)*rim*rim*(1.9+vQ.z*1.6); vec3 sn=vec3(.86,.92,1.)*(skyLight(N)*1.2+uSunCol*sat(dot(N,uSun))*.55+.10); c=mix(c,sn+rim*.4,fr*.85); c+=vec3(1.6,2.1,3.)*vQ.z*(.015+rim); gl_FragColor=vec4(c,1.); }` }));
    m.frustumCulled = false; m.renderOrder = 1; engine.main.add(m); this.n = 0;
  }
  begin() { this.n = 0; }
  put(x, y, z, r, seed = 0.4, spin = 0, hot = 0) { if (this.n >= MOST || r < 0.005) return; const o = this.n++ * 4, a = this.a.array, b = this.b.array; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = r; b[o] = seed; b[o + 1] = spin; b[o + 2] = hot; b[o + 3] = 0; }
  end() { this.g.instanceCount = this.n; if (this.n) this.a.needsUpdate = this.b.needsUpdate = true; }
}

// The picture of the world is paper, and here it has been torn. uK: how far open · how wide · how near the eye is (for the hair of the paper)
export const CRACK = { x: LAKE.x, y: LAKE.level + 5.6, z: LAKE.z, h: 5.0 };
export function makeCrack(engine) {
  const u = { uK: { value: new THREE.Vector4(0, 1, 0, 0) }, uO: { value: new THREE.Vector3(CRACK.x, CRACK.y, CRACK.z) } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat({ uniforms: u, transparent: true, side: THREE.DoubleSide,
    vs: /* glsl */ `${HEAD} uniform vec3 uO; varying vec2 vU; varying vec3 vP; void main(){ vU=position.xy*vec2(4.4,6.4); vec2 f=normalize(uCam.xz-uO.xz); vP=uO+vec3(f.y,0.,-f.x)*vU.x+vec3(0.,vU.y,0.); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${NIGHT} uniform vec4 uK; uniform vec3 uO; varying vec2 vU; varying vec3 vP;
      float zg(float y,float s){ y+=s*17.3; float i=floor(y); return mix(h11(i+s),h11(i+1.+s),y-i)*2.-1.; } // straight from corner to corner, as paper tears
      float mid(float y){ return .62*zg(y*.42,1.)+.26*zg(y*1.3,2.)+.10*zg(y*3.7,3.); }
      float wide(float y,float s){ float e=max(0.,1.-abs(y)/(${CRACK.h.toFixed(1)}*uK.x)); return uK.y*pow(e,.62)*(.50+.34*zg(y*.8,s)+.12*zg(y*2.6,s+4.))+.035*zg(y*9.,s+2.)*step(.001,e); }
      float seg(vec2 p,vec2 a,vec2 b){ vec2 d=b-a,q=p-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.)); }
      void main(){ if(uK.x<.002) discard; vec2 p=vU; float y=p.y, m=mid(y), L=p.x-(m-wide(y,5.)), R=(m+wide(y,8.))-p.x, in_=min(L,R), px=fwidth(p.x)*1.2+.002; float end=1.-abs(y)/(${CRACK.h.toFixed(1)}*uK.x); if(end<=0.) in_=-1.;
        vec3 rd=normalize(vP-uCam); float side=L<R?-1.:1.;
        // through it: the same lake, but it is night there
        vec3 q=rd; float hz=.012; vec3 c; float az=atan(rd.x,-rd.z), r1=.07+.10*(.5+.5*nz(vec2(az*3.,2.)))+.05*nz(vec2(az*9.,5.))+.02*nz(vec2(az*31.,8.)), r2=.03+.05*(.5+.5*nz(vec2(az*5.,12.)))+.02*nz(vec2(az*22.,3.));
        float ay=rd.y-hz; bool low=ay<0.; if(low) q.y=2.*hz-rd.y+.006*nz(vec2(az*60.,rd.y*400.)); c=night(q)*2.1; float h=q.y-hz; float a=fwidth(rd.y)*1.5; c=mix(vec3(.010,.020,.055)+vec3(.05,.10,.2)*exp(-h*22.),c,smoothstep(r1-a,r1+a,h)); c=mix(c,vec3(.003,.006,.018),smoothstep(r2+a,r2-a,h)); if(low) c=c*.62+vec3(.05,.09,.17)*exp(ay*30.); c+=vec3(.10,.20,.36)*exp(-abs(ay)*60.);
        float hole=smoothstep(-px,px,in_); c*=smoothstep(-.02,.16,in_)*.75+.25; // the edge of the paper throws its shade inwards
        // the torn edge: white fibres, curled a little towards us
        float lw=(.10+.07*zg(y*2.1,side*3.+9.)+.05*zg(y*11.,side+20.))*smoothstep(0.,.12,end)*mix(.55,1.,uK.y); float d=-in_, lip=smoothstep(lw+px,lw-px,d)*(1.-hole); float t=sat(d/max(lw,.01)), fib=.86+.14*nz(vec2(y*46.,p.x*9.)); vec3 pap=mix(vec3(1.15,1.18,1.26),vec3(.62,.68,.86),smoothstep(.15,1.,t))*fib*(skyLight(vec3(side*.6,.6,0.))*.95+uSunCol*.20*(1.+side*uSun.x*.6)+.10); 
        // creases that run out from it, straight, into the air
        float cr=0.; for(int i=0;i<7;i++){ float f=float(i), y0=(-.8+f*.27)*${CRACK.h.toFixed(1)}*.92, s=mod(f,2.)*2.-1., l=(1.1+1.5*h11(f+3.))*uK.x, an=(h11(f+8.)-.5)*1.5; vec2 A=vec2(mid(y0)+s*max(0.,wide(y0,s<0.?5.:8.)),y0), B=A+vec2(s*cos(an),sin(an))*l; float g=length(p-A)/l; cr=max(cr,smoothstep(.016*(1.-g)+px,.0,seg(p,A,B))*(1.-g)*step(abs(y0),${CRACK.h.toFixed(1)}*uK.x)); }
        cr*=1.-hole; vec3 o=mix(vec3(1.2,1.3,1.5)*(skyLight(vec3(0.,1.,0.))*.6+.25),pap,lip); o=mix(o,c,hole); float gl=exp(-max(d,0.)*3.2)*.10*(1.-hole)*(1.-lip)*uK.x*smoothstep(-.3,.1,end);
        float al=max(max(hole,lip),cr*.55); gl_FragColor=vec4(mix(vec3(.45,.65,1.),o,al/max(al+gl,.001)),sat(al+gl)); }` }));
  m.frustumCulled = false; m.renderOrder = 4; m.visible = false; engine.over.add(m); return { m, u };
}

// The lake holds the night: a black mirror, a little frost on it, brighter the flatter one looks.
export function makeMirror(engine) {
  const u = { uK: { value: 0 } }, g = new THREE.CircleGeometry(1, 72); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat({ uniforms: u, transparent: true, extra: { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 },
    vs: /* glsl */ `${HEAD} varying vec3 vP; void main(){ vP=vec3(${LAKE.x}.+position.x*${LAKE.rx}.,${(LAKE.level + 0.02).toFixed(3)},${LAKE.z}.+position.z*${LAKE.rz}.); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${NIGHT}${OVAL} uniform float uK; varying vec3 vP;
      void main(){ vec3 V=normalize(uCam-vP); float o=oval(vP.xz)+nz(vP.xz*.5)*.03, D=length(uCam-vP); vec2 w=vec2(nz(vP.xz*.35),nz(vP.xz*.35+9.))*.010; vec3 R=normalize(vec3(-V.x+w.x,V.y,-V.z+w.y)); float F=.25+.75*pow(1.-sat(V.y),3.);
        vec3 c=night(R)*(2.2+F*2.6)+vec3(.022,.055,.115)*exp(-R.y*9.)*F; float fr=smoothstep(.30,.75,nz(vP.xz*.9+3.)*.6+nz(vP.xz*3.7)*.4), crk=smoothstep(.035,.0,abs(nz(vP.xz*.33+20.)))*.5+smoothstep(.02,.0,abs(nz(vP.xz*.8+50.)))*.3;
        c+=vec3(.30,.42,.66)*(fr*.035+crk*.10)*smoothstep(50.,5.,D); float sm=max(dot(R,uSun),0.); c+=uSunCol*(smoothstep(.99960,.99972,sm)*1.1+pow(sm,1400.)*.35+pow(sm,90.)*.035); c+=lamps(vP,vec3(0.,1.,0.),vec3(.25,.35,.55),.3);
        gl_FragColor=vec4(c,smoothstep(1.02,.90,o)*uK*.96); }` }));
  m.frustumCulled = false; m.renderOrder = -20; m.visible = false; engine.over.add(m); return { m, u };
}

// Snow that has stopped falling. Out at the edge it hangs so thick that it is a wall; further in only a flake here and there.
export function makeStill(engine, floor, R) {
  const n = 15000, p = new Float32Array(n * 3), s = new Float32Array(n * 2), r = Math.random;
  for (let i = 0; i < n; i++) {
    const wall = i < 12800, a = r() * 6.2832, d = wall ? R + (r() + r() + r() - 1.5) * 1.5 : Math.sqrt(r()) * R, x = CRACK.x + Math.cos(a) * d, z = CRACK.z + Math.sin(a) * d, h = wall ? r() ** 1.7 * 15 : 0.6 + r() * 12;
    p[i * 3] = x; p[i * 3 + 1] = floor(x, z) + h; p[i * 3 + 2] = z; s[i * 2] = r(); s[i * 2 + 1] = (wall ? 0.07 + r() * r() * 0.16 : 0.03 + r() * 0.05);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 2)); const u = { uK: { value: 0 }, uMe: { value: new THREE.Vector3() } };
  const m = new THREE.Points(g, mat({ uniforms: u, transparent: true,
    vs: /* glsl */ `${HEAD} attribute vec2 aS; uniform float uK; uniform vec3 uMe; uniform vec2 uRes; varying float vA,vS,vR; void main(){ vec3 w=position; float on=smoothstep(aS.x*.6,aS.x*.6+.4,uK); w.y-=(1.-on)*3.; vec3 o=w-uMe; float l=length(o); w+=o/max(l,.01)*max(0.,1.5-l)*.45; // it lets one through, unwillingly
      vec4 v=viewMatrix*vec4(w,1.); float D=-v.z; float s=aS.y*uRes.y*projectionMatrix[1][1]*.5/max(D,.2); vS=aS.x; vR=s; vA=on*sat(s/1.6)*smoothstep(.5,1.6,D); gl_PointSize=clamp(s,1.6,60.); gl_Position=projectionMatrix*v; }`,
    fs: /* glsl */ `${HEAD}${LIGHT} varying float vA,vS,vR; void main(){ vec2 p=gl_PointCoord-.5; float r=length(p)*2., a=atan(p.y,p.x)+vS*6.; float b=abs(mod(a,PI/3.)-PI/6.); float arm=smoothstep(.16,.05,abs(r*sin(PI/6.-b)))*smoothstep(1.,.8,r), dot_=smoothstep(1.,.2,r); float k=mix(dot_,max(arm,smoothstep(.35,.1,r)),smoothstep(7.,16.,vR)); gl_FragColor=vec4(vec3(.80,.90,1.15)*(skyLight(vec3(0.,1.,0.))*1.3+.5+1.2*step(.93,vS)),k*vA*.95); }` }));
  m.frustumCulled = false; m.renderOrder = 9; m.visible = false; engine.over.add(m);
  // From across the lake the single flakes are too small to be seen: there they are drawn on a curtain, coarser the farther off.
  const cg = new THREE.CylinderGeometry(R + 0.6, R + 0.6, 26, 96, 1, true), c = new THREE.Mesh(cg, mat({ uniforms: u, transparent: true, side: THREE.DoubleSide,
    vs: /* glsl */ `${HEAD} varying vec3 vP; varying vec2 vU; void main(){ vP=position+vec3(${CRACK.x}.,10.,${CRACK.z}.); vU=vec2(0.,position.y+13.); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT} varying vec3 vP; varying vec2 vU; uniform float uK;
      float lay(vec2 p,float s,float n){ p/=s; vec2 i=floor(p), f=fract(p)-.5; vec3 h=h33(vec3(i,n)); float r=length(f-(h.xy-.5)*.6); return smoothstep(.20*h.z+.03,.0,r)*step(.35,h.x); }
      void main(){ float a=atan(vP.z-(${CRACK.z}.),vP.x-(${CRACK.x}.)); vec2 u=vec2(a*${R.toFixed(1)},vU.y); float D=length(vP-uCam), h=u.y, fold=.5+.5*nz(vec2(u.x*.22,1.))*.8+.25*nz(vec2(u.x*.9,h*.05)); float up=exp(-h*.075)*smoothstep(26.,16.,h);
        float s=lay(u,.55,1.)*.9+lay(u+7.3,.85,2.)+lay(u*1.01+3.1,1.3,3.)*.9+lay(u+1.7,.36,4.)*.6; float veil=.26+.30*sat(fold); float k=sat((veil+s*1.1)*up*(.65+.5*fold)); k*=smoothstep(3.,11.,D)*smoothstep(0.,1.,uK*1.4-h*.02); gl_FragColor=vec4(vec3(.62,.80,1.15)*(skyLight(vec3(0.,1.,0.))*.9+.10+s*.75),k*.85); }` }));
  c.frustumCulled = false; c.renderOrder = 8; m.add(c); return { m, u };
}

// What is left of its life: a snowflake of stars over its head. They go out one by one.
export const STARS = 24;
export function makeStars(engine) {
  const p = new Float32Array(STARS * 3), a = new Float32Array(STARS), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aA', new THREE.BufferAttribute(a, 1));
  const m = new THREE.Points(g, mat({ transparent: true, blending: THREE.AdditiveBlending, uniforms: {}, vs: /* glsl */ `${HEAD} attribute float aA; uniform vec2 uRes; varying float vA; void main(){ vec4 v=viewMatrix*vec4(position,1.); vA=aA; gl_PointSize=clamp(uRes.y*.36/max(-v.z,2.)*(.75+.5*aA),6.,46.); gl_Position=projectionMatrix*v; }`,
    fs: /* glsl */ `${HEAD} varying float vA; void main(){ vec2 p=(gl_PointCoord-.5)*2.; float r=length(p), c=exp(-r*r*26.)*2.6+(exp(-abs(p.x)*22.)*exp(-abs(p.y)*4.)+exp(-abs(p.y)*22.)*exp(-abs(p.x)*4.))*.9*smoothstep(1.,.3,r); gl_FragColor=vec4(vec3(.80,.92,1.25)*c*vA,1.); }` }));
  const lp = new Float32Array(STARS * 6), la = new Float32Array(STARS * 2), h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.BufferAttribute(lp, 3)); h.setAttribute('aA', new THREE.BufferAttribute(la, 1));
  const l = new THREE.LineSegments(h, mat({ transparent: true, blending: THREE.AdditiveBlending, uniforms: {}, vs: `${HEAD} attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, fs: 'varying float vA; void main(){ gl_FragColor=vec4(vec3(.42,.58,.95)*vA*.55,1.); }' }));
  for (const o of [m, l]) { o.frustumCulled = false; o.renderOrder = 11; o.visible = false; engine.over.add(o); }
  return {
    show(k, x, y, z, right, size) { // k: how many are left, with the last one fading
      m.visible = l.visible = k > 0.001; if (!m.visible) return;
      for (let i = 0; i < STARS; i++) {
        const arm = i % 6, ring = (i / 6) | 0, A = (arm * Math.PI) / 3 + Math.PI / 6, R = [0.30, 0.56, 0.80, 1.0][ring] * size, u = Math.cos(A + (ring === 2 ? 0.20 : 0)) * R, v = Math.sin(A + (ring === 2 ? 0.20 : 0)) * R, on = Math.max(0, Math.min(1, k - i));
        p[i * 3] = x + right[0] * u; p[i * 3 + 1] = y + v; p[i * 3 + 2] = z + right[1] * u; a[i] = on; const j = i < 6 ? (i + 1) % 6 : i - 6;
        for (let c = 0; c < 3; c++) { lp[i * 6 + c] = p[i * 3 + c]; lp[i * 6 + 3 + c] = p[j * 3 + c]; } la[i * 2] = la[i * 2 + 1] = Math.min(on, Math.max(0, Math.min(1, k - j)));
      }
      for (const q of [g, h]) { q.attributes.position.needsUpdate = true; q.attributes.aA.needsUpdate = true; }
    }, at: (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]],
  };
}

// A sheet of paper, night on one side and white on the other. It folds itself, always along the middle, until it is so small
// that it may as well be a snowball.
export function makeSheet(engine) {
  const N = 24, g = new THREE.PlaneGeometry(2, 2, N, N).toNonIndexed(), base = g.attributes.position.array.slice(), n = base.length / 3, u = { uK: { value: new THREE.Vector4(0, 0, 0, 0) } };
  const m = new THREE.Mesh(g, mat({ uniforms: u, side: THREE.DoubleSide,
    vs: `${HEAD} varying vec3 vP; varying vec2 vU; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; vU=uv; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${NIGHT} uniform vec4 uK; varying vec3 vP; varying vec2 vU; // uK: how much of it is there · how white
      void main(){ vec2 p=vU*2.-1.; float r=max(abs(p.x),abs(p.y)), e=uK.x*1.02-r-(.035*nz(p*7.)+.02*nz(p*29.))*(1.-uK.y); if(e<0.) discard; vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; vec2 b=abs(p), fw=fwidth(p); vec2 q; float n=uK.w, cr=0., sh=0.; q.x=b.x; cr=max(cr,smoothstep(1.6,0.,b.x/fw.x)*step(.02,n)); sh+=exp(-b.x*40.)*step(.02,n); cr=max(cr,smoothstep(1.6,0.,b.y/fw.y)*step(1.,n)); sh+=exp(-b.y*40.)*step(1.,n); vec2 h=abs(b-.5); cr=max(cr,smoothstep(1.6,0.,h.x/fw.x)*step(2.,n)); sh+=exp(-h.x*50.)*step(2.,n); cr=max(cr,smoothstep(1.6,0.,h.y/fw.y)*step(3.,n)); sh+=exp(-h.y*50.)*step(3.,n); float qq=abs(h.x-.25); cr=max(cr,smoothstep(1.6,0.,qq/fw.x)*step(4.,n)); sh+=exp(-qq*60.)*step(4.,n); cr*=uK.z*(1.-uK.y); sh=min(sh,1.)*(1.-uK.y);
        vec3 w=vec3(.93,.95,1.)*(skyLight(N)*1.3+uSunCol*(.25+.75*sat(dot(N,uSun)))*.5+.28)*(.95+.05*nz(vU*160.)); w*=mix(vec3(1.),vec3(.62,.74,.92),sh*.5+.30*smoothstep(.55,.98,abs(N.x))); w+=cr*.22+smoothstep(.02,0.,e)*.5*(1.-uK.y); vec3 c=night(-V)*2.2+night(normalize(-V.zxy+vec3(p*.5,0.)))*1.6+${RIM}*(cr*.35+smoothstep(.035,0.,e)*1.8); c=mix(gl_FrontFacing?c:w,w,uK.y); gl_FragColor=vec4(c,1.); }` }));
  m.frustumCulled = false; m.visible = false; engine.main.add(m); const a = g.attributes.position;
  const FOLDS = [[0, 0, 1, 1], [1, 0, 1, -1], [0, -0.5, 1, 1], [1, -0.5, -1, -1], [0, -0.75, 1, 1]]; // which way, where the crease lies, which side turns, over the front or the back
  const MID = [[0, 0], [-0.5, 0], [-0.5, -0.5], [-0.75, -0.5], [-0.75, -0.25], [-0.875, -0.25]]; // where the middle of the packet is after each: it stays before the eye
  return { m, u, folds: FOLDS.length, bend(k, ball, R) { const at = Math.min(FOLDS.length - 1e-4, k), f0 = Math.floor(at), w = (at - f0) ** 2 * (3 - 2 * (at - f0)), cx = MID[f0][0] + (MID[f0 + 1][0] - MID[f0][0]) * w, cy = MID[f0][1] + (MID[f0 + 1][1] - MID[f0][1]) * w; // k: 0..folds · ball 0..1 · R how large that is
    for (let i = 0; i < n; i++) {
      let x = base[i * 3], y = base[i * 3 + 1], z = 0;
      for (let f = 0; f < FOLDS.length; f++) { const e = Math.min(1, k - f); if (e <= 0) break; const [ax, c, s, way] = FOLDS[f], v = ax ? y : x, o = (v - c) * s; if (o > 1e-5) { const t = e * e * (3 - 2 * e) * Math.PI * 0.992, C = Math.cos(t), Q = Math.sin(t) * way, d = o * C - z * Q * (way > 0 ? 1 : 1), nz = z * C + o * Q; if (ax) y = c + d * s; else x = c + d * s; z = nz + 0.004 * e * (f + 1) * way; } }
      if (ball > 0) { const h = Math.sin(i * 12.9898) * 43758.5453, q = h - Math.floor(h), th = (x * 3.1 + y * 1.7 + q) * 6.2832, ph = Math.acos(2 * ((q * 7.13 + z * 3 + x) % 1 + 1) % 1 * 2 - 1); const bx = Math.sin(ph) * Math.cos(th) * R, by = Math.cos(ph) * R, bz = Math.sin(ph) * Math.sin(th) * R; x += (bx - x) * ball; y += (by - y) * ball; z += (bz - z) * ball; }
      a.array[i * 3] = x - cx * (1 - ball); a.array[i * 3 + 1] = y - cy * (1 - ball); a.array[i * 3 + 2] = z;
    }
    a.needsUpdate = true;
  } };
}
