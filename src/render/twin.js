// The mage as they stood a second ago, cast in amber: the bones of that moment, drawn once more, with snow inside that
// falls upwards. Seen through, but only the front of it, so the depth is laid down first.
import * as THREE from 'three';
import { HEAD, LIGHT, mat } from './glsl.js';

const VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  uniform vec4 uAt; varying vec3 vP, vN, vR;
  void main(){
    mat4 m=skinWeight.x*getBoneMatrix(skinIndex.x)+skinWeight.y*getBoneMatrix(skinIndex.y)+skinWeight.z*getBoneMatrix(skinIndex.z)+skinWeight.w*getBoneMatrix(skinIndex.w);
    vP=(m*bindMatrix*vec4(position,1.)).xyz+uAt.xyz; vN=normalize(mat3(m)*mat3(bindMatrix)*normal); vR=position;
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

// uK: how much of it is there, from the feet up · how solid · light of a throw
const EDGE = /* glsl */ `uniform vec4 uK; varying vec3 vP, vN, vR;
  float edge(){ float q=vR.y*.40+nz(vR.xy*7.+vR.z*5.)*.12+nz(vR.zy*19.+vR.x*11.)*.07+.12, e=uK.x*1.55-.12-q; if(e<0.) discard; return smoothstep(.15,0.,e); }`;

const FS = /* glsl */ `${HEAD}${LIGHT}${EDGE}
  float grain(vec3 p, float r){ vec3 i=floor(p), h=h33(i), f=fract(p)-.5-(h-.5)*.55; return smoothstep(r,r*.3,length(f))*step(.42,h.y); }
  void main(){
    float ed=edge(); vec3 V=normalize(uCam-vP), N0=normalize(vN); if(!gl_FrontFacing) N0=-N0;
    vec3 fc=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(fc,N0)<0.) fc=-fc; vec3 N=normalize(mix(N0,fc,.45)+.10*vec3(nz(vR.xy*23.),nz(vR.yz*23.+4.),nz(vR.zx*23.+9.))); // cut, not cast
    float nv=sat(dot(N,V)), n0=sat(dot(N0,V)), sh=sunAt(vP,N0), rim=pow(1.-n0,2.6), thru=pow(sat(dot(-V,uSun)),3.); vec3 sky=skyLight(vec3(0.,1.,0.)), R=reflect(-V,N);
    // light that has come a long way through it is darker and redder
    float deep=.30+1.35*pow(nv,1.2)+.35*nz(vR.xy*3.+vR.z*2.); vec3 c=exp(-vec3(.22,.98,3.0)*deep)*(sky*.72+uSunCol*(.06+.66*(.35+.65*sh)*pow(sat(dot(N,uSun)*.5+.5),1.4)+1.2*thru));
    // snow inside, that falls upwards, and a light where the heart is
    vec3 D=refract(-V,N0,.8); float g=0.; for(int i=1;i<4;i++){ float k=float(i); vec3 p=vP+D*.075*k; p.y-=uTime*(.24+.08*k); g+=grain(p*(16.-1.7*k),.23)*(1.-.24*k); }
    vec3 q=(vR-vec3(0.,1.08,0.))*vec3(1.,.72,1.); c+=vec3(2.4,1.7,.80)*g+vec3(1.5,.66,.10)*exp(-dot(q,q)*7.)*(.55+.25*sin(uTime*5.))*(.35+uK.z);
    c=mix(c,skyLight(R)*1.35,.05+.60*pow(1.-nv,4.)); c+=uSunCol*sh*(pow(sat(dot(R,uSun)),190.)*8.+pow(sat(dot(R,uSun)),24.)*.40);
    c+=vec3(1.75,.86,.16)*rim+vec3(3.6,1.7,.32)*ed+vec3(1.1,.55,.12)*uK.z*(.15+rim);
    gl_FragColor=vec4(fogged(c,vP),sat(mix(.86,.98,rim)+g*.3+ed+uK.z*.1)*uK.y); }`;

export class Twin {
  constructor(engine, actor, geo) {
    const src = actor.meshes.find((m) => m.isSkinnedMesh), sk = src.skeleton, s = (this.s = new THREE.Skeleton(sk.bones, sk.boneInverses)); s.update = () => {}; s.computeBoneTexture();
    const u = (this.u = { uAt: { value: new THREE.Vector4() }, uK: { value: new THREE.Vector4(0, 1, 0, 0) } });
    const mk = (scene, m, order) => { const o = new THREE.SkinnedMesh(geo, m); o.bind(s, src.bindMatrix); o.frustumCulled = false; o.visible = false; o.renderOrder = order; scene.add(o); return o; };
    const only = (more = '') => `${HEAD}${EDGE} void main(){ edge(); ${more} }`;
    this.l = [
      mk(engine.over, mat({ vs: VS, fs: only(), uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } }), 1),
      mk(engine.over, mat({ vs: VS, fs: FS, uniforms: u, side: THREE.DoubleSide, transparent: true }), 2),
      mk(engine.shadows, mat({ vs: VS, fs: only('if(mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5) discard;'), uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } }), 0), // half a shadow, for something half there
    ];
    this.l[2].layers.set(1); this.size = s.boneMatrices.length;
  }

  // a, b: the bones of two moments, k: between them; at: moved by · there: how much of it is there, solid, light
  show(a, b, k, at, there, solid, light) {
    const m = this.s.boneMatrices; if (k <= 0) m.set(a); else for (let i = 0; i < m.length; i++) m[i] = a[i] + (b[i] - a[i]) * k;
    this.s.boneTexture.needsUpdate = true; this.u.uAt.value.set(at[0], at[1], at[2], 0); this.u.uK.value.set(there, solid, light, 0); for (const o of this.l) o.visible = true;
  }
  hide() { for (const o of this.l) o.visible = false; }
}
