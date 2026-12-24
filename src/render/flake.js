// One snowflake, the first of a whole winter: a stellar dendrite with ridges, side arms and small plates at the tips, cut in
// clear ice. It is three sheets thick, so that it has an edge when it turns, and it is as large as it has to be to be seen.
import * as THREE from 'three';
import { HEAD, LIGHT, mat } from './glsl.js';

const FS = /* glsl */ `${HEAD}${LIGHT} varying vec3 vP; varying vec2 vQ; varying float vZ; uniform vec3 uX,uY,uN; uniform vec4 uK; float fat;
  float rib(vec2 p, vec2 a, vec2 d, float L, float w0, float w1){ vec2 q=p-a; float t=clamp(dot(q,d),0.,L), w=mix(w0,w1,t/L)*fat; return 1.-length(q-d*t)/w; }
  // Height of the ice over its own plane, 0 at the edge; one twelfth of the flake is all of it.
  float ice(vec2 p){
    float r=length(p); if(r>1.02) return -1.; float a=atan(p.y,p.x), s=PI/3.; a=abs(mod(a+s*.5,s)-s*.5); vec2 q=vec2(cos(a),sin(a))*r, d=vec2(.5,.8660254), n=vec2(.8660254,.5);
    float h=rib(q,vec2(.05,0.),vec2(1.,0.),.90,.040,.017);
    float hx=dot(q,n), pl=(.205-hx)/.030; if(pl>0.){ float z=min(pl,1.)*.55; z+=.40*(1.-smoothstep(0.,.016,abs(hx-.150)))+.45*(1.-smoothstep(0.,.013,abs(hx-.092)))+.35*(1.-smoothstep(0.,.010,q.y))*step(.03,hx); h=max(h,z); }
    h=max(h,rib(q,vec2(.300,0.),d,.150,.026,.012)); h=max(h,rib(q,vec2(.415,0.),d,.305,.027,.011)); h=max(h,rib(q,vec2(.515,0.),d,.185,.022,.010)); h=max(h,rib(q,vec2(.610,0.),d,.235,.023,.010));
    h=max(h,rib(q,vec2(.700,0.),d,.150,.020,.009)); h=max(h,rib(q,vec2(.780,0.),d,.100,.018,.009)); h=max(h,rib(q,vec2(.850,0.),d,.060,.016,.008));
    h=max(h,rib(q,vec2(.415,0.)+d*.130,vec2(1.,0.),.085,.017,.008)); h=max(h,rib(q,vec2(.415,0.)+d*.205,vec2(1.,0.),.075,.016,.008)); h=max(h,rib(q,vec2(.415,0.)+d*.130,vec2(-.5,.8660254),.060,.015,.007)); h=max(h,rib(q,vec2(.610,0.)+d*.110,vec2(1.,0.),.080,.016,.008)); h=max(h,rib(q,vec2(.610,0.)+d*.170,vec2(1.,0.),.050,.014,.007));
    vec2 t=abs(q-vec2(.945,0.)); float k=(.040-max(dot(t,n),t.y))/.018; if(k>0.) h=max(h,min(k,1.)*.7+.3*(1.-smoothstep(0.,.008,t.y)));
    return h;
  }
  void main(){
    fat=uK.z; float h=ice(vQ), w=fwidth(h)+1e-4, a=smoothstep(0.,min(1.2*w,.9),h); if(a<=.004) discard;
    const float e=.0045; vec2 g=vec2(ice(vQ+vec2(e,0.))-ice(vQ-vec2(e,0.)),ice(vQ+vec2(0.,e))-ice(vQ-vec2(0.,e)))/(2.*e); g=clamp(g*.022,-1.4,1.4);
    vec3 V=normalize(uCam-vP), F=uN; if(dot(F,V)<0.) F=-F; vec3 N=normalize(F-uX*g.x-uY*g.y), R=reflect(-V,N), T=refract(-V,N,.76); float nv=sat(dot(N,V)), fr=.05+.95*pow(1.-nv,4.), m=sat(h);
    vec3 sky=skyLight(vec3(0.,1.,0.)), c=mix(skyLight(T)*vec3(.62,.82,1.),sky*vec3(.80,.94,1.12),.35)*.75; // what stands behind it, seen through ice
    c+=skyLight(R)*(.28+1.1*fr)+uSunCol*(pow(sat(dot(R,uSun)),160.)*9.+pow(sat(dot(R,uSun)),18.)*.22+pow(sat(dot(T,uSun)),14.)*.45);
    float ph=dot(N,V)*5.+h*1.6+vQ.x*2.; c+=(.5+.5*cos(ph*vec3(1.,1.13,1.29)+vec3(0.,1.9,3.8)))*vec3(.30,.32,.42)*(.25+fr); // the thinnest places split the light
    float rim=1.-smoothstep(0.,.34,h), top=smoothstep(.78,.98,h); c*=.62; c+=vec3(.70,1.05,1.5)*(rim*1.7+top*1.1)+vec3(.9,1.05,1.3)*uK.y;
    float st=pow(max(0.,nz(vQ*61.+vec2(uTime*.7,0.)))*max(0.,nz(vQ*47.-vec2(0.,uTime*.5))),1.5)*9.; c+=vec3(2.2,2.5,3.)*st*(.4+top);
    a*=(vZ==0.?mix(.80,1.,max(rim,max(top,fr))):.34+.3*rim)*uK.x; gl_FragColor=vec4(fogged(c,vP),sat(a)); }`;

export class Flake {
  constructor(engine) {
    const g = new THREE.BufferGeometry(), p = [], ix = []; for (const z of [-1, 1, 0]) { const n = p.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.push(x, y, z); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    const u = (this.u = { uAt: { value: new THREE.Vector4() }, uX: { value: new THREE.Vector3(1, 0, 0) }, uY: { value: new THREE.Vector3(0, 1, 0) }, uN: { value: new THREE.Vector3(0, 0, 1) }, uK: { value: new THREE.Vector4(1, 0, 1, 0) } });
    this.m = new THREE.Mesh(g, mat({ uniforms: u, side: THREE.DoubleSide, transparent: true, depthWrite: false, fs: FS, vs: /* glsl */ `${HEAD} uniform vec4 uAt; uniform vec3 uX,uY,uN; varying vec3 vP; varying vec2 vQ; varying float vZ;
      void main(){ vQ=position.xy*1.03; vZ=position.z; vP=uAt.xyz+(uX*vQ.x+uY*vQ.y+uN*position.z*.016)*uAt.w; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }` }));
    this.m.frustumCulled = false; this.m.visible = false; this.m.renderOrder = 6; engine.over.add(this.m);
  }
  // fat: how strong its arms are drawn, for one that is seen from far away
  // p: its middle · r: how far its arms reach · q: how it lies in the air (its arms start at local x) · there: 0…1 · light: 0…1
  show(p, r, q, there = 1, light = 0, fat = 1) { const u = this.u; this.m.visible = there > 0.003; u.uAt.value.set(p[0], p[1], p[2], r); u.uX.value.set(1, 0, 0).applyQuaternion(q); u.uY.value.set(0, 1, 0).applyQuaternion(q); u.uN.value.set(0, 0, 1).applyQuaternion(q); u.uK.value.set(there, light, fat, 0); }
  hide() { this.m.visible = false; }
}
