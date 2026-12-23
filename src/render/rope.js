// The scarf let out: one long knitted band from the mage's hand to whatever it has taken hold of. It flies out in
// coils, snaps tight, hums for a moment, and comes back the way it went. Its wool is the wool of the real scarf.
import * as THREE from 'three';
import { HEAD, LIGHT, mat } from './glsl.js';
import { HEIGHT } from './terrain.js';

const N = 132, M = 12; // rings along it, points round it

// uA: the hand, how wide it is · uB: the far end, 1 when that end is loose · uS: straight across · uW: coils (how far
// out, how far round), sag, twist · uL: hum (how far, where in it), age, how much is gathered up at the hand
const VS = /* glsl */ `${HEAD}${HEIGHT}
  uniform vec4 uA, uB, uW, uL; uniform vec3 uS; varying vec3 vP, vN; varying vec3 vU;
  vec3 line(float s){
    vec3 d=uB.xyz-uA.xyz; float L=length(d)+1e-4, l=s*L, e=4.*s*(1.-s); vec3 D=d/L, U=cross(uS,D), p=uA.xyz+d*s; p.y-=uW.z*e;
    float a=(L-l)*1.25+uW.y, w=uW.x*pow(max(e,0.),.6)*(1.-.45*s); p+=(uS*cos(a)+U*sin(a))*w+uS*sin((L-l)*.55+uW.y*.6)*w*.7;
    p+=(U*sin(s*PI*3.)*cos(uL.y)+uS*sin(s*PI*5.)*.6*cos(uL.y*1.37+1.))*uL.x; p.y=max(p.y,ground(p.xz).x+.13); return p; } // it lies on the snow, never in it
  void main(){
    float s=position.z; vec3 p=line(s), T=normalize(line(min(s+.004,1.))-line(max(s-.004,0.))+vec3(0.,1e-5,0.)), X=normalize(uS-T*dot(uS,T)), Y=cross(T,X);
    float L=distance(uA.xyz,uB.xyz), l=s*L, far=(1.-s)*L, D=distance(p,uCam);
    float tw=uW.w*l+.5*sin(l*.9+uTime*2.1)+.25*sin(l*2.3-uTime*3.3); vec3 A=X*cos(tw)+Y*sin(tw), B=cross(T,A);
    float g=mix(.36,1.,smoothstep(0.,.55,l+.02))*mix(mix(.40,1.,smoothstep(.02,.40,far)),1.,uB.w); // gathered where it is held
    float w=max(uA.w*g,D*.0011), h=max(.021/sqrt(g),D*.0007), c=position.x, k=position.y, cu=.035*g*sin(l*3.1+1.)*(1.-.5*uL.w);
    p+=A*c*w*.5+B*(k*h+cu*(c*c-.4)); vP=p; vN=normalize(A*c/w+B*k/h*.5-B*0.); vU=vec3(far,uv.x,l); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;

const FS = /* glsl */ `${HEAD}${LIGHT}
  uniform sampler2D uMap, uNor, uOrm; uniform vec4 uB; varying vec3 vP, vN; varying vec3 vU;
  vec3 bent(vec3 N, vec3 P, vec2 uv, vec3 n){
    vec3 p1=dFdx(P), p2=dFdy(P); vec2 u1=dFdx(uv), u2=dFdy(uv); vec3 a=cross(p2,N), b=cross(N,p1); vec3 T=a*u1.x+b*u2.x, B=a*u1.y+b*u2.y;
    float m=max(dot(T,T),dot(B,B)); if(m<1e-20) return N; float k=inversesqrt(m); return normalize(T*k*n.x+B*k*n.y+N*n.z); }
  void main(){
    float l=vU.x, fr=abs(fract(vU.y*16.)-.5); if(uB.w>.5&&l<.10&&fr>.30-l*1.2) discard; // tassels
    // The plain part of the real one, run to and fro along the band.
    float x=l*.245, W=.165, m=mod(x,2.*W), up=step(m,W); vec2 c=vec2(x,mix(.4715,.5505,vU.y)), t=vec2(.068+mix(2.*W-m,m,up),c.y);
    vec3 al=texture2D(uMap,t).rgb, orm=texture2D(uOrm,t).rgb, n=texture2D(uNor,t).xyz*2.-1., V=normalize(uCam-vP), N0=normalize(vN); if(!gl_FrontFacing) N0=-N0;
    float z=abs(fract(vU.y*24.)-.5)*.018, k=mod(l,2.1)+z, e=max(fwidth(l)*.7,.002), st=smoothstep(.115-e,.115+e,k)*smoothstep(.190+e,.190-e,k)+smoothstep(.260-e,.260+e,k)*smoothstep(.335+e,.335-e,k);
    float lum=dot(al,vec3(.30,.59,.11)); al=mix(al,vec3(.80,.77,.72)*clamp(lum*5.2,.42,1.12),st);
    n.x*=mix(-1.,1.,up); n.y=-n.y; vec3 N=bent(N0,vP,c,n); float sh=sunAt(vP,N0), ao=orm.r*mix(.62,1.,smoothstep(0.,.35,vU.z)), nv=sat(dot(N,V));
    vec3 o=lit(al,N,V,vP,clamp(orm.g,.5,1.),0.,ao,sh,.24,al*vec3(1.1,.75,.6)); o+=al*skyLight(N)*pow(1.-nv,3.)*.6*ao;
    gl_FragColor=vec4(fogged(o,vP),1.); }`;

export class Rope {
  // figure: whose scarf it is · uH: how high the ground is
  constructor(engine, figure, uH) {
    const P = [], U_ = [], I = [];
    for (let i = 0; i <= N; i++) { const q = i / N, s = q < 0.12 ? q * 0.5 : q > 0.88 ? 1 - (1 - q) * 0.5 : 0.06 + ((q - 0.12) / 0.76) * 0.88; for (let k = 0; k <= M; k++) { const a = (k / M) * Math.PI * 2; P.push(Math.cos(a), Math.sin(a), s); U_.push(k / M, s); if (i < N && k < M) { const o = i * (M + 1) + k; I.push(o, o + M + 1, o + 1, o + 1, o + M + 1, o + M + 2); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U_, 2)); g.setIndex(I);
    const w = figure.parts.get('Mage_Scarf').material.uniforms, V4 = () => ({ value: new THREE.Vector4() });
    this.u = { uH, uMap: w.uMap, uNor: w.uNor, uOrm: w.uOrm, uA: V4(), uB: V4(), uW: V4(), uL: V4(), uS: { value: new THREE.Vector3(1, 0, 0) } };
    const mk = (scene, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.visible = false; scene.add(o); return o; };
    this.m = mk(engine.main, mat({ vs: VS, fs: FS, uniforms: this.u, side: THREE.DoubleSide })); this.m.renderOrder = 1;
    this.d = mk(engine.shadows, mat({ vs: VS, fs: 'void main(){}', uniforms: this.u, side: THREE.DoubleSide, extra: { colorWrite: false } }));
    this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.s = new THREE.Vector3(1, 0, 0);
  }

  // From a to b. o: { wide, coil, turn, sag, twist, hum, beat, loose: 1 when nothing holds the far end }
  show(a, b, o = {}) {
    const { u } = this, d = this.a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(); if (l < 0.05) return this.hide(); d.divideScalar(l);
    // Straight across, and as near as can be to where that was a moment ago, so that nothing spins round by itself.
    const s = this.b.copy(this.s).addScaledVector(d, -this.s.dot(d)); if (s.lengthSq() < 0.01 || !this.m.visible) s.set(d.z, 0, -d.x); if (s.lengthSq() < 1e-4) s.set(1, 0, 0); this.s.copy(s.normalize()); u.uS.value.copy(this.s);
    u.uA.value.set(a[0], a[1], a[2], o.wide ?? 0.165); u.uB.value.set(b[0], b[1], b[2], o.loose ? 1 : 0); u.uW.value.set(o.coil || 0, o.turn || 0, o.sag || 0, o.twist ?? 0.35); u.uL.value.set(o.hum || 0, o.beat || 0, 0, o.tight ?? 0);
    this.m.visible = this.d.visible = true;
  }
  hide() { this.m.visible = this.d.visible = false; }
}
