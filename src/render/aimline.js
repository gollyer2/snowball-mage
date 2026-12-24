// The way a snowball is going to take: a band with arrows of light running along it, and a ring where it meets a wall.
// It starts well in front of the ball and never lies over it. (The ring on the ground is one of the marks in fx.js.)
import * as THREE from 'three';
import { DRAG, G, STEP } from '../game/throw.js';
import { HEAD, mat } from './glsl.js';

const N = 110, f = (x) => x.toFixed(5);
const BLEND = { transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } };
// How much of it is in sight: behind a wall it is still there, faintly.
const SEEN = 'uniform highp sampler2D uDepth; uniform vec2 uZ; float seen(float z){ float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r; return mix(.16,1.,smoothstep(-.35,.15,uZ.x*uZ.y/(uZ.y-d*(uZ.y-uZ.x))-z)); }';

export class AimLine {
  constructor(engine) {
    const P = engine.post.u, a = new Float32Array((N + 1) * 6), ix = [];
    for (let i = 0; i <= N; i++) for (let s = 0; s < 2; s++) a.set([i / N, s * 2 - 1, 0], (i * 2 + s) * 3);
    for (let i = 0; i < N; i++) { const k = i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setIndex(ix);
    const u = (this.u = { uP: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() }, uT: { value: new THREE.Vector4() }, uC: { value: new THREE.Vector3() }, uG: { value: G }, uDepth: P.uDepth, uZ: P.uZ }); // uT: time to the end, how visible, how strong 0..1, radius of the ball
    this.line = new THREE.Mesh(g, mat({
      ...BLEND, uniforms: u,
      // A flat band in the air, as wide as the snowball needs it, so that the eye can read how the way rises and falls.
      vs: /* glsl */ `${HEAD} uniform vec3 uP,uV; uniform vec4 uT; uniform float uG; varying float vL,vS,vZ,vE,vW;
        void main(){ float t=position.x*uT.x, k=${f(DRAG)}*t, a=t*(1.-k*.5+k*k/6.), b=t*t*(.5-k/6.+k*k/24.); vec3 p=uP+uV*a; p.y-=uG*(${f(STEP * 0.5)}*a+b);
          float z=length(p-uCam); vW=max(clamp(uT.w*.46,.24,1.05),.0065*z)*smoothstep(-.02,.10,position.x+.02); p+=normalize(vec3(uV.z,0.,-uV.x)+vec3(1e-5))*position.y*vW;
          vec4 q=viewMatrix*vec4(p,1.); vL=a*length(uV); vE=(uT.x-t)*length(uV); vS=position.y; vZ=-q.z; gl_Position=projectionMatrix*q; }`,
      fs: /* glsl */ `${HEAD}${SEEN} uniform vec4 uT; uniform vec3 uC; varying float vL,vS,vZ,vE,vW;
        void main(){ float s=mix(2.1,3.2,uT.z), x=abs(vS), u=vL/s, fu=fwidth(u), px=fwidth(vS), h=fract(u+x*vW*.95/s-uTime*mix(.8,2.4,uT.z)); // arrows, sharp in front and fading behind, running the way it will fly
          float m=smoothstep(.30,.92,h)*smoothstep(1.,1.-max(.05,fu*1.5),h); m=mix(m,.34,smoothstep(.22,.6,fu))*smoothstep(.80,.72,x);
          float e=smoothstep(1.,1.-px*1.4,x)*smoothstep(1.-max(.10,px*3.2),1.-max(.10,px*3.2)+px*1.4,x);
          float A=uT.y*seen(vZ)*smoothstep(uT.w+.4,uT.w+5.,vL)*smoothstep(0.,.5,vE), g=.9+.9*uT.z;
          vec3 c=uC*(1.3/max(max(uC.r,uC.g),uC.b)); gl_FragColor=vec4((mix(c,vec3(1.7),.06+.34*m*m)*m*g+mix(c,vec3(1.6),.16)*e*g+c*.13)*A,max(max(m*.90,e*.94),.22)*A); }`,
    }));
    const r = (this.r = { uM: { value: new THREE.Vector4() }, uN: { value: new THREE.Vector4() }, uC: u.uC, uDepth: P.uDepth, uZ: P.uZ }); // uM: middle, size · uN: which way it looks, how visible
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat({
      ...BLEND, uniforms: r,
      vs: /* glsl */ `${HEAD} uniform vec4 uM,uN; varying vec2 vU; varying float vZ,vD; void main(){ vec3 n=uN.xyz, x=normalize(cross(abs(n.y)>.9?vec3(1.,0.,0.):vec3(0.,1.,0.),n)), y=cross(n,x); vU=position.xy*1.25; vec3 p=uM.xyz+(x*vU.x+y*vU.y)*uM.w; vec4 q=viewMatrix*vec4(p,1.); vZ=-q.z; vD=length(p-uCam); gl_Position=projectionMatrix*q; }`,
      fs: /* glsl */ `${HEAD}${SEEN} uniform vec4 uM,uN; uniform vec3 uC; varying vec2 vU; varying float vZ,vD;
        void main(){ float r=length(vU), a=atan(vU.y,vU.x), px=max(vD*.0016/uM.w,.012), w=max(.035,px*1.2), s=PI/3., b=abs(mod(a+uTime*.35+s*.5,s)-s*.5); float ring=smoothstep(w+px,w-px*.4,abs(r-.92)), tick=smoothstep(w*1.3+px,w*1.3-px*.4,b*r)*step(.98,r)*step(r,1.2), in_=smoothstep(w+px,w-px*.4,abs(r-.55))*step(.5,fract(a*8./6.2831853-uTime*.5))*.8;
          float A=max(max(ring,tick),in_), dark=smoothstep(w*2.4+px*2.,0.,abs(r-.92))*.4, k=uN.w*mix(.45,1.,seen(vZ-.25)); vec3 c=uC*(1.3/max(max(uC.r,uC.g),uC.b)); gl_FragColor=vec4((mix(c,vec3(1.6),.18)*1.5*A+c*.22*smoothstep(1.,.2,r)*step(r,.92))*k,max(A*.94,max(dark,.16*step(r,.92)))*k); }`,
    }));
    for (const q of [this.line, this.ring]) { q.frustumCulled = false; q.renderOrder = 7; q.visible = false; engine.over.add(q); }
    this.a = 0;
  }

  // p, v: how it leaves · o: what Sight.path found · r: size of the ball · c: colour · k: strength 0..1 · a: how visible · g: how fast it falls
  show(p, v, o, r, c, k, a, g = G) {
    const { u } = this; u.uG.value = g; u.uP.value.set(p[0], p[1], p[2]); u.uV.value.set(v[0], v[1], v[2]); u.uT.value.set(o.t, a, k, r); u.uC.value.set(c[0], c[1], c[2]); this.line.visible = a > 0.01;
    this.ring.visible = a > 0.01 && o.wall; if (o.wall) { this.r.uM.value.set(o.q[0] - o.n[0] * (r - 0.1), o.q[1] - o.n[1] * (r - 0.1), o.q[2] - o.n[2] * (r - 0.1), Math.max(r * 0.9, 0.7)); this.r.uN.value.set(o.n[0], o.n[1], o.n[2], a); }
  }
  hide() { this.line.visible = this.ring.visible = false; }
}
