// The storm at the edge of the world. Far out between the mountains the weather closes in: wind, driving snow, a white in
// which there is nothing left to see. Whoever goes on walks out of it again with the valley in front of them: the
// simulation puts the mage back a few steps further in and turns everything round (sim.js, around), and the page turns
// the view, the coat and the scarf along with it, all by the same angle and in the same picture.
import { BEATS } from './worldfold.js';
import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../core/util.js';
import { HEAD, LIGHT, mat, U } from '../render/glsl.js';

const NEAR = 130, WHITE = 159;                    // metres from the middle: where it begins, and where there is nothing but it
const FLAKES = 7000;

export class Storm {
  constructor(game, vol) {
    this.g = game; this.k = 0; this.hold = 0; this.t = 0; this.gust = 0;
    const e = game.engine, u = (this.u = { uVolT: { value: vol }, uHalf: e.post.u.uHalf, uHalfPx: e.post.u.uHalfPx, uK: { value: new THREE.Vector4() }, uFlow: { value: new THREE.Vector3() }, uGo: { value: new THREE.Vector3() }, uOff: { value: new THREE.Vector3() }, uS: { value: new THREE.Vector3(1, 1, 1) }, uTint: { value: new THREE.Color() }, uTintSun: { value: new THREE.Color() } });
    // The body of it: snow in the air, thick and thin, marched through from the eye to whatever stands there. It is a
    // place and not a veil: one sees it standing over the mountains ahead while the valley behind still lies clear.
    const q = new THREE.PlaneGeometry(2, 2);
    this.air = new THREE.Mesh(q, mat({
      uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: 'varying vec3 vR; void main(){ vec4 v=vec4(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.,0.); vR=transpose(mat3(viewMatrix))*v.xyz; gl_Position=vec4(position.xy,0.,1.); }',
      fs: /* glsl */ `${HEAD}${LIGHT} uniform highp sampler3D uVolT; uniform highp sampler2D uHalf; uniform vec2 uHalfPx; uniform vec4 uK; uniform vec3 uGo,uOff,uS,uTint,uTintSun; varying vec3 vR;
        // uK: how far it has come, how white it is where the eye is, distance at which it stands, strength of the squalls
        void main(){
          float z=textureLod(uHalf,gl_FragCoord.xy*uHalfPx,0.).r, l=length(vR), far=min(z*l,190.); vec3 rd=vR/l;
          float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+floor(uTime*60.)*.618), T=1., pt=0.; vec3 C=vec3(0.);
          float s=max(dot(rd,uSun),0.); vec3 lo=uTint, hi=uTint+uTintSun*mix(.25+.75*s*s,.55,uK.y); vec3 go=uGo*.021;
          const int N=28;
          for(int i=0;i<N;i++){
            float f=(float(i)+.25+j*.5)/float(N), t=f*f*190.; if(pt>far) break; float ds=min(t,far)-pt; vec3 P=uCam+rd*min(t,far); pt=t;
            float r=length(P.xz), out0=smoothstep(uK.z,uK.z+34.,r+(P.y-uCam.y)*.22);
            vec3 q=(P*uS+uOff)*.021-go; vec4 n=textureLod(uVolT,q,0.); vec4 m=mix(textureLod(uVolT,q*vec3(3.1,3.9,3.1)-go*1.7+n.rgb*.3,0.),vec4(.5,.42,.42,.4),smoothstep(22.,80.,t)); // what is finer than the steps would only be grain
            float w=n.r*.6+m.g*.4, d=smoothstep(.62-.42*out0-.25*uK.y,.95-.28*out0,w+out0*.18);
            d=(d*.12*(.3+out0)+.045*out0*out0)*uK.x+uK.y*uK.y*(.05+.30*m.g*m.g+.16*n.g)+smoothstep(.86,1.,uK.y)*1.2;
            float a=1.-exp(-d*ds); float lt=.42+.62*w+.18*m.b; C+=T*a*mix(lo,hi,sat(lt))*(.30+.62*smoothstep(.28,.72,w)+.50*m.g); T*=1.-a; if(T<.004) break;
          }
          float A=1.-T; if(A<.002) discard; gl_FragColor=vec4(C,A);
        }`,
    }));
    this.air.frustumCulled = false; this.air.renderOrder = 40; this.air.visible = false; e.soft.add(this.air);
    // The snow in it: flakes that streak past, in a box that goes along with the eye. They know nothing of the turn.
    const g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position);
    const a = new Float32Array(FLAKES * 4); for (let i = 0; i < FLAKES * 4; i++) a[i] = Math.random(); g.setAttribute('a0', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = 0;
    this.snow = new THREE.Mesh(g, mat({
      uniforms: u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, extra: { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
      vs: /* glsl */ `${HEAD} attribute vec4 a0; uniform vec4 uK; uniform vec3 uFlow,uGo,uOff,uS; varying vec2 vU; varying float vA;
        void main(){ const float B=13.; float big=step(.93,a0.w); vec3 v=uFlow*(.75+.5*a0.w); vec3 h=a0.xyz*2.*B+uGo*(.75+.5*a0.w); h+=vec3(sin(uTime*(2.+a0.w*3.)+a0.x*40.),cos(uTime*(1.6+a0.z*3.)+a0.y*40.),sin(uTime*2.3+a0.y*50.))*.22;
          vec3 p=(mod(h-uCam*uS-uOff,2.*B)-B)*uS; float R=length(p); vec4 mv=vec4(mat3(viewMatrix)*p,1.); vec3 vv=mat3(viewMatrix)*v; vec2 d=vv.xy-mv.xy/min(mv.z,-.3)*vv.z; float sp=length(d); d=sp>.01?d/sp:vec2(0.,1.);
          float s=mix(.012,.034,a0.w*a0.w)*(1.+big*.9), k=max(s,-mv.z*.0011), L=k+min(sp*.012,.42); mv.xy+=d*position.y*L+vec2(d.y,-d.x)*position.x*k; gl_Position=projectionMatrix*mv; vU=position.xy;
          vA=smoothstep(B,B*.55,R)*smoothstep(1.2,3.6,-mv.z)*min(1.,s/k*1.3)*sat(uK.w); }`,
      fs: 'uniform vec3 uTint,uTintSun; varying vec2 vU; varying float vA; void main(){ vec2 e=1.-vU*vU; float a=e.x*e.x*e.y*vA; if(a<.004) discard; gl_FragColor=vec4((uTint*1.7+uTintSun*.9)*a,a*.8); }',
    }));
    this.snow.frustumCulled = false; this.snow.renderOrder = 24; this.snow.visible = false; e.over.add(this.snow);
    this.c = [new THREE.Color(), new THREE.Color()];
  }

  // Turned round in the white. Everything the page remembers of places turns with it.
  around(e) {
    const { g } = this, c = g.camera, [fx, fy, fz] = e.p, [tx, ty, tz] = e.to, m = g.mage, dy = ty - fy;
    const x = c.x - fx, z = c.z - fz; c.yaw += e.a; c.x = tx - x; c.y += dy; c.z = tz - z; for (const i of [0, 2, 3, 5]) c.give[i] = -c.give[i];
    const was = g.prev?.pl; if (was) { was[0] = tx; was[1] = ty; was[2] = tz; } // no picture halfway between the two places
    g.move.turned = (g.move.turned || 0) + 1; this.hold = 1; this.k = 1;
    if (m) {
      m.yaw += e.a; const p = m.root.position; p.set(tx - (p.x - fx), p.y + dy, tz - (p.z - fz)); m.leanX = -m.leanX; m.leanZ = -m.leanZ;
      for (const s of m.cloth?.sets || []) for (const ch of s.chains) for (const l of [ch.p, ch.o, ch.t, ch.t0 || []]) for (const v of l) v.set(tx - (v.x - fx), v.y + dy, tz - (v.z - fz));
    }
    // The air goes on past the eye as if nothing had been: its places are turned as well.
    const o = this.u.uOff.value, s = this.u.uS.value, w = this.flow; if (w) { w.x = -w.x; w.z = -w.z; } o.x += s.x * (tx + fx); o.z += s.z * (tz + fz); o.y -= dy; s.x = -s.x; s.z = -s.z;
  }

  update(dt) {
    const { g, u } = this, { pl } = g, r = Math.hypot(pl.x, pl.z), eye = g.engine.cam.position, seen = g.fly ? Math.hypot(eye.x, eye.z) : r;
    if (!g.playing && !g.fly && !this.k) return;
    // Fast enough to have closed in on whoever flies out there, slow enough to let go of them step by step.
    const F = g.worldfold, calm = F?.on ? smooth(0.3, 1.6, F.t) * (1 - smooth(BEATS.hit + 1, BEATS.end, F.t)) : 0, want = smooth(NEAR, WHITE, seen) * (1 - calm); // what is folded has no edge, and no storm
    this.hold = Math.max(0, this.hold - dt / 2.1); const h = smooth(0, 0.8, this.hold), to = Math.max(want, h);
    this.k = Math.abs(to - this.k) < 0.0005 ? to : damp(this.k, to, to > this.k ? 5 : 2.2, dt); const k = this.k, on = k > 0.002 || seen > 104;
    this.air.visible = on; this.snow.visible = k > 0.004;
    if (!on) return;
    this.t += dt * (g.stopped ? 0.05 : 1); const T = this.t;
    this.gust = 0.5 + 0.3 * Math.sin(T * 0.9) + 0.2 * Math.sin(T * 2.3 + 1.7);
    // Across the way out and a little against it: it is felt before it is thick. After the turn it goes on as it was seen.
    const a = Math.atan2(pl.z, pl.x), v = lerp(6, 21, k) * (0.8 + 0.4 * this.gust), f = this.flow || (this.flow = new THREE.Vector3(0, -2, 0));
    const S = u.uS.value, wx = S.x * (-Math.cos(a) * 0.45 - Math.sin(a) * 0.9) * v, wz = S.z * (-Math.sin(a) * 0.45 + Math.cos(a) * 0.9) * v, q = 1 - Math.exp(-dt * 1.4);
    f.x = lerp(f.x, wx, q); f.z = lerp(f.z, wz, q); f.y = lerp(f.y, -1.8 - 1.6 * this.gust, q);
    const D = u.uGo.value, s = dt * (g.stopped ? 0.05 : 1); D.x += S.x * f.x * s; D.y += f.y * s; D.z += S.z * f.z * s; u.uFlow.value.copy(f);
    u.uK.value.set(smooth(104, 136, seen) * (1 - calm), k, lerp(146, 106, smooth(104, 150, seen)), Math.min(1, k * 1.7) * (0.75 + 0.25 * this.gust));
    // White is what the light of the hour makes of snow.
    const [A, B] = this.c; A.copy(U.uZen.value).multiplyScalar(1.6).add(B.copy(U.uFogCol.value).multiplyScalar(0.95)); const l = A.r * 0.3 + A.g * 0.55 + A.b * 0.15; u.uTint.value.setRGB(lerp(A.r, l, 0.55), lerp(A.g, l, 0.55), lerp(A.b, l, 0.5));
    B.copy(U.uSunCol.value); const n = B.r * 0.3 + B.g * 0.55 + B.b * 0.15; u.uTintSun.value.setRGB(lerp(B.r, n, 0.6), lerp(B.g, n, 0.6), lerp(B.b, n, 0.6)).multiplyScalar(0.3);
    this.snow.geometry.instanceCount = Math.round(FLAKES * clamp(k * 1.6, 0.12, 1) * (0.4 + 0.6 * (g.engine.q.soft || 1)));
    g.parts.soft.until = Math.max(g.parts.soft.until, g.clock + 0.1); g.sound.cold = Math.max(g.sound.cold, k * 0.3); // half-size things are only drawn while there are any
    if (k > 0.02) { g.mage?.cloth?.push(f.x * k * dt * 6, k * dt * 5 * Math.sin(T * 7), f.z * k * dt * 6); g.flight.wind = Math.max(g.flight.wind, k * (0.6 + 0.3 * this.gust)); }
  }
}
