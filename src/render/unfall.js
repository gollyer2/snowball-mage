// Snow that un-falls: every flake lies where it lay, lifts off as slowly as it once came to rest, and is drawn back, faster and faster, to
// where it is needed. The way is worked out on the graphics card from one number, like that of everything else here.
import * as THREE from 'three';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';
import { C } from './particles.js';

const MAX = 1400;
export class Unfall {
  constructor(engine) {
    const g = (this.g = new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.d = new Float32Array(MAX * 12); this.b = new THREE.InstancedInterleavedBuffer(this.d, 12, 1); this.b.setUsage(THREE.DynamicDrawUsage); ['a0', 'a1', 'a2'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = MAX;
    // uTo: the middle of what is being made · uTq: how it is turned · uNow: the clock of these flakes alone
    this.u = { uTo: { value: new THREE.Vector4() }, uTq: { value: new THREE.Vector4(0, 0, 0, 1) }, uNow: { value: 0 } };
    this.m = new THREE.Mesh(g, mat({
      uniforms: this.u, side: THREE.DoubleSide, vs: /* glsl */ `${HEAD} attribute vec4 a0,a1,a2; uniform vec4 uTo,uTq; uniform float uNow; varying vec2 vU; varying vec3 vP; varying float vS;
      vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
      void main(){ float u=(uNow-a0.w)/a1.w; if(u<=0.||u>=1.||a1.w<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
        vec3 to=uTo.xyz+qrot(uTq,a1.xyz*uTo.w); float e=u*u*u*(.35+.65*u), up=1.-pow(1.-u,1.6); vec3 p=mix(a0.xyz,to,e); float sway=(1.-e)*u*.9;
        p.y=mix(a0.y,to.y,mix(up*u,e,.45)); p+=vec3(sin(u*5.+a2.y*6.28),0.,cos(u*4.3+a2.y*9.))*sway*(.12+.38*a2.z);
        float r=a2.x*smoothstep(0.,.10,u)*mix(1.,.6,smoothstep(.9,1.,u)), an=a2.y*6.28+u*(3.+a2.z*7.); vec3 v=normalize(uCam-p), x=normalize(cross(vec3(0.,1.,0.),v)), y=cross(v,x);
        vec3 gone=normalize(to-a0.xyz); float fast=e*(1.-smoothstep(.93,1.,u)); vec2 c=vec2(position.x*cos(an)-position.y*sin(an),position.x*sin(an)+position.y*cos(an)); vec3 off=(x*c.x+y*c.y)*r; off+=gone*dot(off,gone)*fast*2.2;
        { float D=distance(uCam,p); r=max(r,.0011*D)*smoothstep(1.2,4.,D); off*=smoothstep(1.2,4.,D); } vU=position.xy; vP=p+off; vS=a2.w; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} varying vec2 vU; varying vec3 vP; varying float vS;
      void main(){ float r=length(vU), a=atan(vU.y,vU.x); vec3 V=normalize(uCam-vP), N; if(vS>.5){ float k=abs(mod(a+PI/6.,PI/3.)-PI/6.)*r, l=min(k,abs(mod(r*.866+k*.5,.30)-.15)*.8+step(.86,r)); if(l>.10||r>1.) discard; N=normalize(V+uSun*.4); } else { if(r>.86+.12*sin(a*5.+vS*40.)) discard; vec3 x=normalize(cross(vec3(0.,1.,0.),V)); N=normalize(x*vU.x+cross(V,x)*vU.y+V*sqrt(max(1.-r*r,.05))); }
        vec3 c=snowLit(vec3(.93,.95,.98),N,V,vP,1.,1.,0.)+(uZen+uBounce*.6)*.45; if(vS>.5) c+=uSunCol*pow(sat(dot(reflect(-V,normalize(V+vec3(sin(vP*9.))*.5)),uSun)),9.)*2.; { float l=dot(c,vec3(.25,.6,.15)); c=mix(vec3(.94,1.,1.09)*l,c,.22)/(1.+max(l*uMood.x-.55,0.)*1.1); } gl_FragColor=vec4(fogged(c,vP),1.); }`,
    }));
    this.m.frustumCulled = false; this.m.visible = false; this.m.renderOrder = 2; engine.main.add(this.m); this.k = 0; this.end = -1;
  }
  clear() { this.d.fill(0); this.b.clearUpdateRanges(); this.b.needsUpdate = true; this.end = -1; this.m.visible = false; }
  // from: where it lies · to: where it belongs, seen from the middle of what is made · t0, T: when it lifts off, how long it takes · size, star: 1 a crystal
  add(from, to, t0, T, size, star = 0) { const { d } = this, b = this.k * 12; this.k = (this.k + 1) % MAX; d[b] = from[0]; d[b + 1] = from[1]; d[b + 2] = from[2]; d[b + 3] = t0; d[b + 4] = to[0]; d[b + 5] = to[1]; d[b + 6] = to[2]; d[b + 7] = T; d[b + 8] = size; d[b + 9] = Math.random(); d[b + 10] = Math.random(); d[b + 11] = star; this.dirty = true; this.end = Math.max(this.end, t0 + T); }
  // What is on its way loses its hold: from where it is each flake drops as ordinary snow.
  fall(g) {
    const { d, u } = this, now = u.uNow.value, T = u.uTo.value, q = u.uTq.value; if (!(now < this.end)) { this.clear(); return; } const P = g.parts, v = this.v || (this.v = new THREE.Vector3());
    for (let i = 0; i < MAX; i++) {
      const b = i * 12, k = (now - d[b + 3]) / d[b + 7]; if (!(k > 0.04 && k < 1)) continue; v.set(d[b + 4], d[b + 5], d[b + 6]).multiplyScalar(T.w).applyQuaternion(q); const to = [T.x + v.x, T.y + v.y, T.z + v.z], e = k * k * k * (0.35 + 0.65 * k), up = 1 - (1 - k) ** 1.6, w = (1 - e) * k * 0.9 * (0.12 + 0.38 * d[b + 10]);
      const ky = up * k * 0.55 + e * 0.45, x = d[b] + (to[0] - d[b]) * e + Math.sin(k * 5 + d[b + 9] * 6.28) * w, y = d[b + 1] + (to[1] - d[b + 1]) * ky, z = d[b + 2] + (to[2] - d[b + 2]) * e + Math.cos(k * 4.3 + d[b + 9] * 9) * w, s = e * 1.6; P.bit(P.lump, C.snow, x, y, z, (to[0] - x) * s, (to[1] - y) * s * 0.5, (to[2] - z) * s, d[b + 8] * 0.8, 1.6);
    }
    this.clear();
  }
  update(now, x, y, z, q, s = 1) { const { u } = this; u.uNow.value = now; if (x !== undefined) { u.uTo.value.set(x, y, z, s); u.uTq.value.set(q[0], q[1], q[2], q[3]); } this.m.visible = now < this.end; if (this.dirty) { this.dirty = false; this.b.clearUpdateRanges(); this.b.needsUpdate = true; } }
}
