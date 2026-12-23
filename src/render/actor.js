// A figure with bones, lit by the same sun, snow and lamps as everything else in the valley.
// The mage, the cinderlings and the boss are all drawn by this.
import * as THREE from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';

// What sets one figure apart from the next: how frosted, how hot, a flash when hit, how solid; and how much of it has
// turned to powder, with the way that is blown.
export const look = () => ({ uLook: { value: new THREE.Vector4(0, 0, 0, 1) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSeed: { value: 0 }, uGone: { value: new THREE.Vector4(0, 0, 0, 0) } });

const VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  uniform vec4 uGone; varying vec3 vP, vN, vR; varying vec2 vU;
  void main(){
    #include <skinbase_vertex>
    vec3 objectNormal=normal; vec3 transformed=position; vR=position; vU=uv;
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    vec4 w=modelMatrix*vec4(transformed,1.); vN=normalize(mat3(modelMatrix)*objectNormal);
    if(uGone.x>0.){ float k=uGone.x*uGone.x, n=nz(position.xy*5.+position.z*3.)*.5+.5; w.xyz+=uGone.yzw*k*(.12+1.25*n*n)+vN*k*.10*n; w.y+=k*.10*(n-.3); }
    vP=w.xyz;
    gl_Position=projectionMatrix*viewMatrix*w; }`;

// The edge along which a body turns to snow, or back.
const GONE = /* glsl */ `uniform vec4 uGone;
  float gone(vec3 r){ if(uGone.x<=.001) return 0.; float q=nz(r.xy*7.+r.z*5.)*.34+nz(r.zy*19.+r.x*11.)*.20+nz(r.xz*43.+r.y*29.)*.08+.5; float e=uGone.x*1.2-.08-q; if(e>0.) discard; return smoothstep(-.24,0.,e); }`;

const FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}${GONE}
  uniform sampler2D uMap, uNor, uOrm, uEmi; uniform vec4 uLook; uniform vec3 uTint, uBase, uEmC; uniform vec2 uRM; uniform float uSeed, uCoat; uniform vec2 uWarm; uniform vec3 uKind;
  varying vec3 vP, vN, vR; varying vec2 vU;
  vec3 bent(vec3 N, vec3 P, vec2 uv, vec3 n){
    vec3 p1=dFdx(P), p2=dFdy(P); vec2 u1=dFdx(uv), u2=dFdy(uv); vec3 a=cross(p2,N), b=cross(N,p1); vec3 T=a*u1.x+b*u2.x, B=a*u1.y+b*u2.y;
    float m=max(dot(T,T),dot(B,B)); if(m<1e-20) return N; float k=inversesqrt(m); return normalize(T*k*n.x+B*k*n.y+N*n.z); }
  void main(){
    if(uLook.w<.999){ float d=h21(floor(gl_FragCoord.xy)); if(d>uLook.w) discard; }
    float ed=gone(vR); vec3 V=normalize(uCam-vP), N0=normalize(vN); if(!gl_FrontFacing) N0=-N0;
    vec3 al=texture2D(uMap,vU).rgb*uBase*uTint, orm=texture2D(uOrm,vU).rgb*vec3(1.,uRM), N=N0;
    #ifdef BUMP
    vec3 n=texture2D(uNor,vU).xyz*2.-1.; n.xy*=uKind.x; n.y=-n.y; N=bent(N0,vP,vU,n); // texture rows run downwards, green points up

    #endif
    float rough=clamp(orm.g,.06,1.), metal=orm.b, ao=orm.r;
    float sh=sunAt(vP,N0);
    // Cloth and wool let some of the sun through and carry a soft bright edge.
    float soft=(1.-metal)*smoothstep(.45,.8,rough);
    vec3 c=lit(al,N,V,vP,rough,metal,ao,sh,.22*soft,al*vec3(1.1,.75,.6)*soft);
    float nv=sat(dot(N,V)); c+=al*skyLight(N)*pow(1.-nv,3.)*soft*.55*ao;
    #ifdef EMIT
    vec3 em=texture2D(uEmi,vU).rgb*uEmC; float fl=.82+.18*sin(uTime*11.+uSeed*9.+vR.y*2.)*sin(uTime*7.3+vR.x*3.); c+=em*uKind.y*fl*(1.+uLook.y*2.5);
    #endif
    if(uLook.x>.001){ float q=nz(vP.xz*5.+vP.y*3.)*.5+.5, f=smoothstep(1.-uLook.x*1.25,1.12-uLook.x*1.25,q*.6+N.y*.2+.2);
      vec3 ice=lit(vec3(.36,.68,.85),normalize(mix(N0,N,.5)),V,vP,.16,0.,ao,sh,.5,vec3(.3,.7,.9))+skyLight(reflect(-V,N0))*.35+vec3(.05,.25,.4)*.5; c=mix(c,ice,f*.92); }
    // Warmth out of the chest, wave after wave, along the seams first.
    if(uWarm.x>0.){ vec3 q=vR-vec3(0.,1.10,.12); float d=length(q*vec3(1.,.82,1.)), w=exp(-pow((d-uWarm.y)/.12,2.)), e=exp(-d*d*16.), s=1.-smoothstep(.35,.9,ao); c+=vec3(1.,.34,.06)*uWarm.x*(w*(.55+2.4*s)+e*1.1*exp(-uWarm.y*2.2)); }
    // Snow that has settled on the upper sides.
    if(uKind.z>0.){ float t=smoothstep(.62,.86,N.y+nz(vR.xz*9.)*.12); if(uKind.z<.999) t*=smoothstep(1.02-uKind.z,1.30-uKind.z,nz(vR.xz*7.+vR.y*5.)*.32+nz(vR.xz*19.-vR.y*13.)*.18+.5)*.95; if(t>.01) c=mix(c,snowLit(vec3(.88,.92,.98),normalize(mix(N,N0,.6)),V,vP,ao,sh,.4),t); }
    // A coat of snow: thick on hat, shoulders and hem, in patches with a rounded edge everywhere else, and none in the face.
    if(uCoat>0.){ float m=N0.y*.40+nz(vR.xy*4.3+vR.z*3.1)*.30+nz(vR.zy*11.-vR.x*9.)*.14+nz(vR.xz*31.+vR.y*23.)*.05+.20*smoothstep(1.02,1.30,vR.y)+.17*smoothstep(.55,.12,vR.y), th=mix(1.05,.235,uCoat);
      m-=2.*smoothstep(.04,.12,vR.z)*smoothstep(1.27,1.33,vR.y)*smoothstep(1.66,1.60,vR.y)+.22*smoothstep(1.28,1.34,vR.y)*smoothstep(1.64,1.58,vR.y); float t=smoothstep(th,th+.045,m), h=smoothstep(th,th+.30,m)*.030+nz(vR.xy*37.+vR.z*29.)*.0022+nz(vR.zy*83.-vR.x*61.)*.0009;
      if(t>.004){ vec3 p1=dFdx(vP), p2=dFdy(vP), r1=cross(p2,N0), r2=cross(N0,p1); float de=dot(p1,r1); vec3 g=sign(de)*(dFdx(h)*r1+dFdy(h)*r2), Nc=normalize(abs(de)*N0-g*.8); if(dot(Nc,V)<0.02) Nc=normalize(Nc+V*.3); c=mix(c*mix(1.,.72,smoothstep(th-.10,th,m)),snowLit(vec3(.80,.86,.95),Nc,V,vP,mix(.66,1.,smoothstep(th,th+.22,m)),sh,.7),t); } }
    c+=vec3(1.4,1.15,.9)*uLook.z*(.4+1.4*pow(1.-nv,2.));
    if(ed>0.) c=mix(c,snowLit(vec3(.88,.93,1.),N0,V,vP,1.,max(sh,.4),.8)+vec3(.35,.62,.95)*pow(ed,3.)*1.3,sat(ed*1.5));
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

export const FIGURE = { VS, FS }; // for whoever wears something of the figure's

// The fire behind the door and in the eyes.
const FIRE = /* glsl */ `${HEAD}${LIGHT}
  uniform vec4 uLook; uniform float uSeed; uniform vec3 uKind; varying vec3 vP, vN, vR; varying vec2 vU;
  void main(){ vec2 u=vU; float t=uTime*1.7+uSeed*7.; float a=nz(u*vec2(7.,5.)-vec2(0.,t*2.))*.5+.5, b=nz(u*vec2(17.,11.)-vec2(sin(t)*.4,t*4.))*.5+.5;
    float f=a*.62+b*.38; float h=clamp(f*1.5+.35-u.y*.35,0.,1.); vec3 c=mix(vec3(1.,.10,.0),mix(vec3(1.,.42,.06),vec3(1.,.90,.52),smoothstep(.62,1.,h)),smoothstep(.15,.62,h))*(1.2+h*h*7.)*uKind.y;
    c=mix(c,vec3(.03,.16,.24),uLook.x*.96); c*=max(0.,1.-uLook.y*-1.); c+=uLook.z*2.;
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

// The crystal of the staff: cut ice with light in it.
const CRYSTAL = /* glsl */ `${HEAD}${LIGHT}${GONE}
  uniform vec4 uLook; uniform vec3 uTint; varying vec3 vP, vN, vR; varying vec2 vU;
  void main(){ gone(vR); vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; float nv=sat(dot(N,V)), sh=sunAt(vP,N);
    vec3 R=reflect(-V,N); vec3 c=uTint*(.55+.7*pow(1.-nv,2.)+1.6*pow(nv,6.)*(.6+.4*sin(uTime*2.6)))*(1.+uLook.y*2.4);
    c+=skyLight(R)*(.25+.7*pow(1.-nv,3.))+uSunCol*pow(sat(dot(R,uSun)),60.)*sh*5.; float cr=nz(vR.xy*40.+vR.z*30.); c+=uTint*smoothstep(.35,.7,cr)*.8;
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

const flat = (r, g, b, srgb) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
let WHITE, FLAT, ORM;

// o: { snow: how much settles on top, bump: strength of the relief, emit: strength of the glow, crystal: colour }
export class Actor {
  constructor(engine, gltf, o = {}) {
    WHITE = WHITE || flat(255, 255, 255, true); FLAT = FLAT || flat(128, 128, 255); ORM = ORM || flat(255, 255, 255);
    this.engine = engine; this.o = o;
    this.root = o.clone ? cloneRig(gltf.scene) : gltf.scene;
    this.u = look(); this.u.uSeed.value = Math.random();
    this.clips = new Map(gltf.animations.map((c) => [c.name, c]));
    this.bones = new Map(); this.meshes = []; this.shadows = []; this.parts = new Map();
    const found = [];
    this.root.traverse((n) => { if (n.isBone) this.bones.set(n.name, n); if (n.isMesh) found.push(n); });
    const rigs = new Map();
    for (const m of found) if (m.isSkinnedMesh) { const k = m.skeleton.bones.map((b) => b.uuid).join(); if (rigs.has(k)) m.bind(rigs.get(k), m.bindMatrix); else rigs.set(k, m.skeleton); }
    for (const m of found) this.dress(m);
    engine.main.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.on = true;
  }

  dress(m) {
    const s = m.material, skin = m.isSkinnedMesh, name = (s?.name || '').toLowerCase(), own = { ...this.u };
    m.frustumCulled = false; m.renderOrder = 1;
    let fs = FS, defines = {};
    if (/fire/.test(name) || /_Fire/.test(m.name)) { fs = FIRE; own.uKind = { value: new THREE.Vector3(1, this.o.fire ?? 1, 0) }; }
    else if (/crystal/.test(name) || /_Crystal/.test(m.name)) { fs = CRYSTAL; own.uTint = { value: new THREE.Vector3(...(this.o.crystal || [0.35, 1.1, 1.7])) }; this.crystalTint = own.uTint; }
    else {
      const t = (x, d) => { if (x) { x.anisotropy = 8; return x; } return d; };
      Object.assign(own, { uMap: { value: t(s.map, WHITE) }, uNor: { value: t(s.normalMap, FLAT) }, uOrm: { value: t(s.roughnessMap || s.metalnessMap, ORM) }, uEmi: { value: t(s.emissiveMap, WHITE) }, uKind: { value: new THREE.Vector3(this.o.bump ?? 1, this.o.emit ?? 1, this.o.snow ?? 0) }, uCoat: { value: 0 }, uWarm: { value: new THREE.Vector2(0, 0) } });
      Object.assign(own, { uBase: { value: new THREE.Vector3(s.color.r, s.color.g, s.color.b) }, uRM: { value: new THREE.Vector2(s.roughness, s.metalness) }, uEmC: { value: new THREE.Vector3(s.emissive.r, s.emissive.g, s.emissive.b).multiplyScalar(s.emissiveIntensity ?? 1) } });
      if (s.normalMap) defines.BUMP = 1;
      if (own.uEmC.value.lengthSq() > 0) defines.EMIT = 1;
    }
    m.material = mat({ vs: VS, fs, uniforms: own, defines, side: s?.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide });
    this.meshes.push(m); this.parts.set(m.name, m);
    if (fs === CRYSTAL) return;
    // A copy without colour for the shadow maps.
    const dm = mat({ vs: VS, fs: 'void main(){}', uniforms: { uGone: this.u.uGone }, extra: { colorWrite: false }, side: THREE.DoubleSide });
    let c;
    if (skin) { c = new THREE.SkinnedMesh(m.geometry, dm); c.bind(m.skeleton, m.bindMatrix); } else { c = new THREE.Mesh(m.geometry, dm); c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; }
    c.frustumCulled = false; c.userData.of = m;
    if (this.o.far === false) c.layers.set(1);
    this.engine.shadows.add(c); this.shadows.push(c);
  }

  show(v) { if (this.on === v) return; this.on = v; this.root.visible = v; for (const c of this.shadows) c.visible = v; }

  // After the bones have been set: brings the world places up to date, for the shadows are drawn first.
  settle() {
    this.root.updateMatrixWorld(true);
    for (const c of this.shadows) if (!c.isSkinnedMesh) { c.visible = this.on && c.userData.of.visible; c.matrixWorld.copy(c.userData.of.matrixWorld); }
  }

  action(name, loop = true) {
    const c = this.clips.get(name);
    if (!c) return null;
    const a = this.mixer.clipAction(c);
    if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    return a;
  }

  dispose() {
    this.mixer.stopAllAction(); this.engine.main.remove(this.root);
    for (const c of this.shadows) { this.engine.shadows.remove(c); c.material.dispose(); }
    for (const m of this.meshes) m.material.dispose();
  }
}
