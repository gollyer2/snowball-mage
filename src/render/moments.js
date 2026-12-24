// The stove as he stood in moments that have passed, up to six at once: the bones of each moment, and over them nothing but
// frosted glass with light along its edge. The depth of each is laid down first, so that one looks into it and not through all of it.
import * as THREE from 'three';
import { HEAD, LIGHT, mat } from './glsl.js';

const VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  uniform vec4 uAt; varying vec3 vP, vN, vR;
  void main(){
    mat4 m=skinWeight.x*getBoneMatrix(skinIndex.x)+skinWeight.y*getBoneMatrix(skinIndex.y)+skinWeight.z*getBoneMatrix(skinIndex.z)+skinWeight.w*getBoneMatrix(skinIndex.w);
    float c=cos(uAt.w), s=sin(uAt.w); mat3 t=mat3(c,0.,-s,0.,1.,0.,s,0.,c); vR=(m*bindMatrix*vec4(position,1.)).xyz; vP=t*vR+uAt.xyz; vN=normalize(t*(mat3(m)*mat3(bindMatrix)*normal));
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
// uK: how much of it has come, from the snow up · how solid · light
const EDGE = /* glsl */ `uniform vec4 uK; varying vec3 vP, vN, vR;
  float edge(){ float q=vR.y/10.5+nz(vR.xz*1.1+vR.y*.7)*.05+nz(vR.zy*3.1-vR.x*2.3)*.03+.05, e=uK.x*1.25-.05-q; if(e<0.) discard; return smoothstep(.10,0.,e); }`;
const FS = /* glsl */ `${HEAD}${LIGHT}${EDGE}
  void main(){
    float ed=edge(); vec3 V=normalize(uCam-vP), N0=normalize(vN); if(dot(N0,V)<0.) N0=-N0; vec4 w=nz4(vR.xy*1.7+vR.z*1.3), w2=nz4(vR.zy*6.1-vR.x*5.3); vec3 N=normalize(N0+w.xyz*.10+w2.xyz*.05);
    float nv=sat(dot(N,V)), rim=pow(1.-nv,2.4), up=sat(N0.y*.5+.5); vec3 sky=skyLight(vec3(0.,1.,0.)), R=reflect(-V,N);
    float fern=smoothstep(.25,.95,nz(vR.xy*2.3+w2.xy*.6)*.35+nz(vR.zy*4.9+w.yz*.8)*.25+.30+.35*up); // frost has grown over it
    float lum=clamp(dot(sky,vec3(.33)),.12,.55); vec3 c=lum*mix(vec3(.05,.17,.38),vec3(.40,.64,.92),fern*(.30+.70*up)); c+=lum*vec3(1.1,1.7,2.3)*rim*rim*1.5+vec3(1.,1.5,2.1)*ed*.9+vec3(.9,1.1,1.4)*uK.z*(.2+rim); // darker than the snow behind it, or it would drown in all that white
    gl_FragColor=vec4(fogged(c,vP),sat(.74+.16*fern+.3*rim+ed+uK.z*.25)*uK.y); }`;

export class Moments {
  constructor(engine, actor, n = 6) {
    const src = (this.src = actor.meshes.find((m) => m.isSkinnedMesh && /Body/.test(m.name)) || actor.meshes.find((m) => m.isSkinnedMesh)), sk = src.skeleton;
    this.l = Array.from({ length: n }, () => {
      const s = new THREE.Skeleton(sk.bones, sk.boneInverses), u = { uAt: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4(0, 1, 0, 0) } }; s.update = () => {}; s.computeBoneTexture();
      const mk = (m, order) => { const o = new THREE.SkinnedMesh(src.geometry, m); o.bind(s, src.bindMatrix); o.frustumCulled = false; o.visible = false; o.renderOrder = order; engine.over.add(o); return o; };
      return { s, u, m: [mk(mat({ vs: VS, fs: `${HEAD}${EDGE} void main(){ edge(); }`, uniforms: u, extra: { colorWrite: false } }), 3), mk(mat({ vs: VS, fs: FS, uniforms: u, transparent: true }), 4)] };
    });
  }
  // Keeps the bones as they are just now, with the figure standing at the middle of the world.
  keep(i) { this.src.skeleton.update(); const s = this.l[i].s; s.boneMatrices.set(this.src.skeleton.boneMatrices.subarray(0, s.boneMatrices.length)); s.boneTexture.needsUpdate = true; }
  show(i, x, y, z, yaw, there, solid, light) { const q = this.l[i]; q.u.uAt.value.set(x, y, z, yaw); q.u.uK.value.set(there, solid, light, 0); for (const o of q.m) o.visible = there > 0.01 && solid > 0.01; }
  hide() { for (const q of this.l) for (const o of q.m) o.visible = false; }
}
