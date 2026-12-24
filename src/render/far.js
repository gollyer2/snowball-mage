// Everything beyond the valley, worked out once on the graphics card while the game loads: real
// volumes of cloud marched into a panorama, and a mountain range with its own shadows.
import * as THREE from 'three';
import { smooth, TAU } from '../core/util.js';
import { heightAt, SUN, wallAt } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW, U } from './glsl.js';
import { pass, Quad } from './post.js';

// The targets are kept: when the graphics card drops everything, the same pictures are painted into them again.
const kept = {};
const keep = (k, make) => kept[k] || (kept[k] = make());

const HASH = /* glsl */ `
vec3 h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
`;

// Tileable 3D noise: r smooth, g billows, b fine billows, a the two together.
export function bakeVolume(r, n = 96) {
  const t = keep('volume', () => new THREE.WebGL3DRenderTarget(n, n, n, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false }));
  const x = t.texture;
  x.wrapS = x.wrapT = x.wrapR = THREE.RepeatWrapping; x.minFilter = x.magFilter = THREE.LinearFilter; x.generateMipmaps = false;
  const q = new Quad(), u = { uZ: { value: 0 } };
  const m = pass(/* glsl */ `${HASH} varying vec2 vUv; uniform float uZ;
    vec3 g3(vec3 c,float P){ return h3(mod(c,P)+P*3.7)*2.-1.; }
    float per(vec3 p,float P){ p*=P; vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; 
      #define G(a,b,c) dot(g3(i+vec3(a,b,c),P),f-vec3(a,b,c))
      return mix(mix(mix(G(0.,0.,0.),G(1.,0.,0.),u.x),mix(G(0.,1.,0.),G(1.,1.,0.),u.x),u.y),mix(mix(G(0.,0.,1.),G(1.,0.,1.),u.x),mix(G(0.,1.,1.),G(1.,1.,1.),u.x),u.y),u.z); }
    float wor(vec3 p,float P){ p*=P; vec3 i=floor(p),f=fract(p); float d=1.; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 o=vec3(x,y,z); vec3 q=o+h3(mod(i+o,P)+P*7.1)-f; d=min(d,dot(q,q)); } return clamp(1.-sqrt(d)*1.05,0.,1.); }
    void main(){ vec3 p=vec3(vUv,uZ); float a=per(p,4.)*.55+per(p,8.)*.29+per(p,16.)*.16; a=clamp(a*1.15+.5,0.,1.);
      float w1=wor(p,4.),w2=wor(p,8.),w3=wor(p,16.),w4=wor(p,30.); float g=w1*.58+w2*.28+w3*.14, b=w2*.5+w3*.32+w4*.18;
      gl_FragColor=vec4(a,g,b,clamp((a-(1.-g)*.55)/(1.-(1.-g)*.55),0.,1.)); }`, u);
  for (let k = 0; k < n; k++) { u.uZ.value = (k + 0.5) / n; q.mesh.material = m; r.setRenderTarget(t, k); r.render(q.scene, q.cam); }
  r.setRenderTarget(null);
  m.dispose();
  return x;
}

export const PANO = /* glsl */ `
// azimuth across, elevation up, finer near the horizon
vec2 pano(vec3 rd){ float el=asin(clamp(rd.y,-1.,1.)); return vec2(atan(rd.x,-rd.z)/6.2831853+.5, pow(clamp((el+.03)/1.6,0.,1.),.62)); }
`;

// Clouds as light, shade, cover and distance, so that every mood of the sky can colour them.
export async function bakeClouds(r, vol, W = 4096, H = 1024, tick = () => {}) {
  const t = keep('clouds', () => new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false }));
  t.texture.wrapS = THREE.RepeatWrapping; t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  const m = pass(/* glsl */ `${HASH} varying vec2 vUv; uniform highp sampler3D uV; uniform vec3 uS;
    const float B=1.05,T=4.2; // kilometres
    float gapAz(vec2 p){ return 0.; }
    float dens(vec3 P,bool fine){
      float h=(P.y-B)/(T-B); if(h<0.||h>1.) return 0.;
      vec2 q=P.xz; float w=textureLod(uV,vec3(q/31.,.13),0.).r*.62+textureLod(uV,vec3(q/13.,.61),0.).r*.38; // where clouds stand
      float tall=smoothstep(.40,.72,textureLod(uV,vec3(q/43.+.3,.37),0.).r);
      float cov=smoothstep(.40,.74,w)*mix(.72,1.,tall);
      float top=mix(.20,.98,tall*tall)*(.65+.6*cov);
      float prof=smoothstep(0.,.055,h)*smoothstep(top,top*.35,h);
      float b=textureLod(uV,P/vec3(6.2,5.2,6.2),0.).a*.75+textureLod(uV,P/2.7+.21,0.).g*.42; 
      float d=b*prof-(1.-cov)*.86; if(d<=0.) return 0.;
      if(fine){ float e=textureLod(uV,P/1.05,0.).b*.62+textureLod(uV,P/.43,0.).b*.38; d-=(1.-e)*.24*(1.-smoothstep(.0,.55,d)); }
      return max(d,0.);
    }
    float toSun(vec3 P,float j){ float o=0.,s=.045; vec3 p=P; for(int i=0;i<7;i++){ p+=uS*s*(i==0?j+.5:1.); o+=dens(p,i<3)*s; s*=1.62; } return o; }
    float hg(float c,float g){ return (1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.0795775; }
    void main(){
      float az=(vUv.x-.5)*6.2831853, el=pow(vUv.y,1./.62)*1.6-.03; vec3 rd=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
      if(rd.y<.012){ rd.y=.012; rd=normalize(rd); }
      float R=6371.; float t0=(-R*rd.y+sqrt(R*R*rd.y*rd.y+2.*R*B)), t1=(-R*rd.y+sqrt(R*R*rd.y*rd.y+2.*R*T)); t1=min(t1,58.); 
      float j=h3(vec3(gl_FragCoord.xy,3.)).x; float tr=1.,L=0.,A=0.,dist=0.,wd=0.; float c=dot(rd,uS); 
      const int N=150; float ds=(t1-t0)/float(N); 
      if(t0<58.) for(int i=0;i<N;i++){ float t=t0+(float(i)+j)*ds; vec3 P=rd*t; float curve=dot(P.xz,P.xz)/(2.*R); P.y+=curve; P.xz+=vec2(41.,17.);
        float d=dens(P,true); if(d<=.001) continue; float a=1.-exp(-d*ds*15.); float od=toSun(P,j);
        float be=exp(-od*7.5)*.72+exp(-od*1.9)*.28; float pow_=1.-exp(-d*9.); // edges scatter less towards us: they look powdery
        float li=be*mix(1.,pow_*1.6+.12,.55); float h=(P.y-B)/(T-B); float am=(.35+.65*smoothstep(0.,.75,h))*(.55+.45*exp(-d*3.));
        L+=tr*a*li; A+=tr*a*am; dist+=tr*a*t; wd+=tr*a; tr*=1.-a; if(tr<.012) break; }
      float al=1.-tr; float k=al>.001?1./al:0.; gl_FragColor=vec4(sqrt(clamp(L*k,0.,1.)),A*k,al,clamp(dist*k/58.,0.,1.));
    }`, { uV: { value: vol }, uS: { value: new THREE.Vector3(...SUN).normalize() } });
  const q = new Quad(), auto = r.autoClear;
  q.mesh.material = m;
  t.scissorTest = true;
  const parts = 24;
  for (let k = 0; k < parts; k++) {
    t.scissor.set(Math.floor((k * W) / parts), 0, Math.ceil(W / parts) + 1, H);
    r.autoClear = false;
    r.setRenderTarget(t); r.render(q.scene, q.cam);
    r.setRenderTarget(null); r.autoClear = auto;
    if (k % 3 === 2) { r.getContext().flush(); await tick(); }
  }
  t.scissorTest = false;
  m.dispose();
  return t.texture;
}

// ------------------------------------------------------------------------------------------ mountains

const SPAN = 4200, MAPN = 2048, R0 = 184, R1 = 2050, MA = 860, MR = 168;

export const FAR_H = /* glsl */ `
uniform highp sampler2D uFH; uniform sampler2D uFL;
float farH(vec2 xz){ vec2 px=(xz/${SPAN}.+.5)*${MAPN}.-.5,b=floor(px),f=px-b; ivec2 i=ivec2(b); float a=texelFetch(uFH,i,0).r,c=texelFetch(uFH,i+ivec2(1,0),0).r,d=texelFetch(uFH,i+ivec2(0,1),0).r,e=texelFetch(uFH,i+ivec2(1,1),0).r; return mix(mix(a,c,f.x),mix(d,e,f.x),f.y); }
`;

export function bakeMountains(r, H) {
  // The height of the valley's rim, all the way round, to grow out of.
  const n = 1024, rim = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU - Math.PI, x = Math.sin(a) * 189, z = -Math.cos(a) * 189; rim[i * 2] = heightAt(H, x, z); rim[i * 2 + 1] = wallAt(x, z); }
  const tr = new THREE.DataTexture(rim, n, 1, THREE.RGFormat, THREE.FloatType);
  tr.wrapS = THREE.RepeatWrapping; tr.minFilter = tr.magFilter = THREE.NearestFilter; tr.needsUpdate = true;
  const hT = keep('peaks', () => new THREE.WebGLRenderTarget(MAPN, MAPN, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const q = new Quad();
  const mh = pass(/* glsl */ `varying vec2 vUv; uniform highp sampler2D uR;
    float ha(vec2 p){ p=fract(p*vec2(.1031,.1130)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*1.7+p.y); }
    vec3 nd(vec2 x){ vec2 i=floor(x),f=fract(x); vec2 u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.); float a=ha(i),b=ha(i+vec2(1.,0.)),c=ha(i+vec2(0.,1.)),d=ha(i+vec2(1.,1.)); float k0=a,k1=b-a,k2=c-a,k3=a-b-c+d; return vec3(-1.+2.*(k0+k1*u.x+k2*u.y+k3*u.x*u.y),2.*du*vec2(k1+k3*u.y,k2+k3*u.x)); }
    vec2 rim(float a){ float u=a*float(${n}); int i=int(floor(u)); float f=fract(u); return mix(texelFetch(uR,ivec2(((i%${n})+${n})%${n},0),0).rg,texelFetch(uR,ivec2(((i+1)%${n}+${n})%${n},0),0).rg,f); }
    void main(){
      vec2 p=(vUv-.5)*${SPAN}.; float r=length(p), a=atan(p.x,-p.y)/6.2831853+.5; vec2 e=rim(a); float wall=e.y;
      vec2 w=p+vec2(nd(p*.0011+3.).x,nd(p*.0011+9.).x)*170.;
      // peaks: each finer layer lies flat where the ones before are already steep, like worn rock
      vec2 q=w*.00155+vec2(5.3,1.7); float s=0.,b=1.; vec2 d=vec2(0.); mat2 m=mat2(1.6,-1.2,1.2,1.6);
      for(int i=0;i<11;i++){ vec3 k=nd(q); float rg=1.-abs(k.x); d+=k.yz*b*-sign(k.x)*.62; s+=b*(rg*rg*1.45-.25)/(1.+dot(d,d)*.55); b*=.47; q=m*q+vec2(3.1,1.3); }
      float big=.62+.55*nd(p*.0017+21.).x+.18*nd(p*.0043+4.).x;
      float env=smoothstep(205.,760.,r)*(1.-.45*smoothstep(1300.,2050.,r));
      float notch=mix(.05,1.,smoothstep(.0,1.,wall)); notch=mix(notch,mix(.34,1.,wall),smoothstep(800.,1800.,r));
      float M=34.+env*notch*(26.+190.*max(big,.15)*max(s*.80+.15,0.)+34.*s);
      float base=e.x-.35; float h=mix(base,max(M,base*.4),smoothstep(188.,470.,r));
      h+=nd(p*.021).x*7.*smoothstep(192.,330.,r)*smoothstep(1300.,500.,r)+nd(p*.05).x*2.5*smoothstep(192.,300.,r);
      gl_FragColor=vec4(h,0.,0.,1.);
    }`, { uR: { value: tr } });
  q.draw(r, mh, hT);
  // How much sun and sky each spot sees.
  const lT = keep('peakLight', () => new THREE.WebGLRenderTarget(MAPN, MAPN, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false }));
  const ml = pass(/* glsl */ `varying vec2 vUv; uniform highp sampler2D uH; uniform vec3 uS; const float M=${(SPAN / MAPN).toFixed(5)};
    float at(vec2 px){ vec2 b=floor(px-.5),f=px-.5-b; ivec2 i=ivec2(b); ivec2 mx=ivec2(${MAPN - 1}); float a=texelFetch(uH,clamp(i,ivec2(0),mx),0).r,c=texelFetch(uH,clamp(i+ivec2(1,0),ivec2(0),mx),0).r,d=texelFetch(uH,clamp(i+ivec2(0,1),ivec2(0),mx),0).r,e=texelFetch(uH,clamp(i+ivec2(1,1),ivec2(0),mx),0).r; return mix(mix(a,c,f.x),mix(d,e,f.x),f.y); }
    void main(){ vec2 px=gl_FragCoord.xy; float h=at(px); vec2 s=normalize(uS.xz); float tn=uS.y/length(uS.xz); float sh=1.,d=1.5;
      for(int i=0;i<90;i++){ float y=h+1.2+d*M*tn; float q=at(px+s*d); sh=min(sh,(y-q)/(d*M)*17.+.5); if(sh<=0.) break; d+=1.+d*.045; if(d*M>1500.) break; }
      float ao=0.; for(int k=0;k<12;k++){ float a=float(k)*.5235988+.2; vec2 v=vec2(cos(a),sin(a)); float mx=0.; for(int i=1;i<=7;i++){ float e=float(i*i)*1.7; mx=max(mx,(at(px+v*e)-h)/(e*M)); } ao+=1.-mx/sqrt(1.+mx*mx); }
      gl_FragColor=vec4(clamp(sh,0.,1.),ao/12.,0.,1.); }`, { uH: { value: hT.texture }, uS: { value: new THREE.Vector3(...SUN).normalize() } });
  q.draw(r, ml, lT);
  // The heights the mesh itself uses, one per corner, each the mean of the ground around it as wide
  // as the mesh is coarse there: a crest finer than the mesh would break into teeth.
  const vT = keep('peakMesh', () => new THREE.WebGLRenderTarget(MA + 1, MR + 1, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const mv = pass(/* glsl */ `varying vec2 vUv; ${FAR_H}
    void main(){ ivec2 c=ivec2(gl_FragCoord.xy); float a=float(c.x)/${MA}.*6.2831853, k=${(Math.log(R1 / R0) / MR).toFixed(7)}, r=${R0}.*exp(k*float(c.y))+(c.y==0?3.:0.); vec2 o=vec2(sin(a),-cos(a)), t=vec2(cos(a),sin(a));
      float w=smoothstep(190.,250.,r), dr=r*k*1.15*w, da=r*6.2831853/${MA}.*1.6*w, s=0., n=0.;
      for(int i=-3;i<=3;i++) for(int j=-3;j<=3;j++){ vec2 e=vec2(float(i),float(j))/3.; float g=(1.-abs(e.x)*.8)*(1.-abs(e.y)*.8); s+=g*farH(o*(r+e.x*dr)+t*e.y*da); n+=g; }
      gl_FragColor=vec4(s/n,0.,0.,1.); }`, { uFH: { value: hT.texture }, uFL: { value: null } });
  q.draw(r, mv, vT);
  r.setRenderTarget(null);
  mh.dispose(); ml.dispose(); mv.dispose(); tr.dispose();
  return { h: hT.texture, l: lT.texture, v: vT.texture };
}

export function makeMountains(scene, maps) {
  const A = MA, R = MR, pos = new Float32Array((A + 1) * (R + 1) * 3), idx = [];
  let o = 0;
  for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) { const a = (i / A) * TAU, r = R0 * Math.pow(R1 / R0, j / R) + (j === 0 ? 3 : 0); pos[o++] = Math.sin(a) * r; pos[o++] = 0; pos[o++] = -Math.cos(a) * r; }
  for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + 1, c = a + A + 1, d = c + 1; if ((i + j) & 1) idx.push(a, b, c, b, d, c); else idx.push(a, d, c, a, b, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = mat({
    world: 1, uniforms: { uFH: { value: maps.h }, uFL: { value: maps.l }, uFV: { value: maps.v } },
    // Folded up, whole mountains hang over us no larger than a house. Then only their great forms are left, smooth as paper: every
    // height becomes the mean of a wide neighbourhood, and vB is how that lies.
    vs: /* glsl */ `uniform highp sampler2D uFV; varying vec3 vP, vB;
      float hv(int a,int j){ return texelFetch(uFV,ivec2((a+${MA * 2})%${MA},clamp(j,0,${MR})),0).r; }
      void main(){ int i=gl_VertexID%${MA + 1}, j=gl_VertexID/${MA + 1}; vP=vec3(position.x,texelFetch(uFV,ivec2(i,j),0).r,position.z); vB=vec3(0.,1.,0.);
        if(uFoldA.w>0.){ float s=0., ga=0., gr=0., W[5]=float[5](1.,4.,6.,4.,1.), E[5]=float[5](-1.,-2.,0.,2.,1.); for(int y=0;y<5;y++) for(int x=0;x<5;x++){ float h=hv(i+(x-2)*6,j+(y-2)*3); s+=W[x]*W[y]*h; ga+=E[x]*W[y]*h; gr+=W[x]*E[y]*h; }
          float r=length(position.xz); vec2 o=position.xz/r, g=vec2(-o.y,o.x)*ga/(768.*r*${(TAU / MA).toFixed(7)})+o*gr/(384.*r*${(Math.log(R1 / R0) / MR).toFixed(7)}); vP.y=mix(vP.y,s/256.,smoothstep(.2,.9,uFoldA.w)*smoothstep(190.,235.,r)); vB=normalize(vec3(-g.x,1.,-g.y)); }
        gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${SNOW}${FAR_H}
      varying vec3 vP, vB;
      // The roof of the hall: large quiet forms, snow with blue shade, few dark cliffs with clean edges, so that the star is the one thing up there.
      #ifdef FOLDED
      vec3 roof(vec3 V){
        vec3 B=normalize(vB), q=gF*.045; float big=nz(q.xz+q.y*vec2(.7,-.6)), mid=nz(q.xz*2.6+q.y*vec2(-1.7,1.9)+7.), st=1.-B.y+big*.05+mid*.022, w=max(fwidth(st),.004); float rk=smoothstep(.345-w,.345+w,st)*smoothstep(950.,600.,length(vP.xz)), up=smoothstep(.10,.32,st);
        float sh=smoothstep(-.05,.30,dot(B,uSun))*gStar; vec3 c=snowLit(mix(vec3(.80,.87,.97),vec3(.90,.94,1.),.5+.5*big),B,V,vP,1.-.30*up,sh,0.);
        if(uYear.x>0.){ vec4 yr=season(vP.xz); if(yr.x<.995){ vec3 yo=mix(vec3(.070,.155,.030),vec3(.165,.300,.060),sat(.5+big*.5+mid*.3)), ol=mix(vec3(.46,.130,.018),vec3(.90,.46,.055),sat(.5+big*.6+mid*.35)), gd=mix(vec3(.120,.098,.078),mix(yo,ol,smoothstep(.2,.8,yr.z+big*.15)),yr.y); c=mix(lit(gd*dim(),B,V,vP,.9,0.,1.-.30*up,sh,.2,vec3(.1,.14,.03))*mix(vec3(1.),EMBER,yr.y*yr.z),c,smoothstep(.38,.62,yr.x)); } c+=gFront*mix(1.,.5,rk); }
        if(rk>0.) c=mix(c,lit(vec3(.072,.096,.122)*(1.+.30*mid),B,V,vP,.9,0.,1.,sh,.1,vec3(0.)),rk);
        return fogged(c,vP);
      }
      #else
      vec3 roof(vec3 V){ return V; }
      #endif
      void main(){
        vec2 xz=vP.xz; float r=length(xz); if(r<188.) discard; float D=distance(uCam,vP); vec3 V=normalize(uCam-vP);
        float calm=smoothstep(.35,.85,uFoldA.w)*smoothstep(192.,240.,r); vec3 roofed=vec3(0.); if(calm>0.){ roofed=roof(V); if(calm>=1.){ gl_FragColor=vec4(roofed,1.); return; } }
        float e=max(2.2,D*.0011); float hx=farH(xz+vec2(e,0.))-farH(xz-vec2(e,0.)),hz=farH(xz+vec2(0.,e))-farH(xz-vec2(0.,e)); vec3 N=normalize(vec3(-hx,2.*e,-hz));
        vec2 l=texture2D(uFL,xz/${SPAN}.+.5).rg; float sh=mix(l.r,1.,gTurn*.35)*gStar, ao=l.g;
        float n1=nz(xz*.045),n2=nz(xz*.16+vP.y*.05),n3=nz(xz*.012+4.);
        float steep=1.-N.y; float rock=smoothstep(.235,.36,steep+n1*.035+n2*.045-n3*.03-smoothstep(330.,90.,vP.y)*.05);
        vec3 snow=mix(vec3(.80,.85,.94),vec3(.90,.92,.97),.5+.5*n3);
        // bands in the cliffs, darker and colder low down
        float band=nz(vec2(vP.y*.062+n1*.6+n3*2.,n3*3.)); vec3 rk=mix(vec3(.150,.150,.205),vec3(.265,.235,.245),.5+.5*band)*(.80+.35*n2);
        vec3 Nr=normalize(N+vec3(n2,band*.5,nz(xz*.16+9.))*.30);
        vec3 cs=snowLit(snow,normalize(N+vec3(nz(xz*.09),0.,nz(xz*.09+7.))*.07),V,vP,ao,sh,0.);
        vec3 cr=lit(rk,Nr,V,vP,.9,0.,ao,sh,.1,vec3(0.));
        if(uYear.x>0.){ // baked for the afternoon sun: while it runs the slope itself says how much it gets. Green up to the tree line, scree above it.
          sh=smoothstep(-.02,.22,dot(N,uSun))*gStar; cs=snowLit(snow,normalize(N+vec3(nz(xz*.09),0.,nz(xz*.09+7.))*.07),V,vP,ao,sh,0.); cr=lit(rk*mix(vec3(1.),vec3(1.14,1.16,1.0),dim()-1.),Nr,V,vP,.9,0.,ao,sh,.1,vec3(0.));
          vec4 yr=season(xz,vP.y*.0011-.02+n2*.02); float up=vP.y+n3*26.+n1*12.+n2*6., peak=smoothstep(150.,215.,up), sn=max(yr.x,peak*(.75+.25*n2)), mead=1.-smoothstep(88.,140.,up);
          vec3 yo=mix(vec3(.060,.135,.026),vec3(.170,.300,.055),sat(.5+n1*.45+n2*.25)), ol=mix(vec3(.255,.130,.032),vec3(.560,.360,.100),sat(.5+n1*.5+n2*.3)), gd=mix(vec3(.115,.092,.074),mix(yo,ol,smoothstep(.2,.8,yr.z+n1*.2)),yr.y*mead*.95); gd=mix(gd,vec3(.165,.155,.165)*(.9+.25*n2),(1.-mead)*.8);
          cs=mix(lit(gd*dim(),normalize(N+vec3(n2,0.,nz(xz*.16+9.))*.18),V,vP,.9,0.,ao,sh,.2,vec3(.1,.14,.03)),cs,smoothstep(.30,.70,sn+n2*.18)); }
        gl_FragColor=vec4(mix(fogged(mix(cs,cr,rock),vP),roofed,calm),1.);
      }`,
  });
  const s = new THREE.Mesh(g, m);
  s.frustumCulled = false; s.renderOrder = 40;
  scene.add(s);
  return s;
}

// The forest goes on up the mountainsides: plain trees nobody will ever reach.
export function makeFarForest(scene, maps, r, geos) {
  // Read the heights back once, coarse, to stand the trees on.
  const buf = new Float32Array(MAPN * 4), N = 5200, list = [], rnd = (() => { let a = 91; return () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return (a >>> 0) / 4294967296; }; })();
  void buf; void r;
  for (let k = 0; k < N * 3 && list.length < N; k++) {
    const a = rnd() * TAU, d = 176 + 330 * Math.pow(rnd(), 1.45), x = Math.sin(a) * d, z = -Math.cos(a) * d;
    const g = Math.sin(x * 0.021 + 3) * Math.cos(z * 0.019) + Math.sin(x * 0.05 + z * 0.043) * 0.6;
    if (g + 0.62 - (d - 176) / 460 < rnd() * 0.9 || Math.max(Math.abs(x), Math.abs(z)) < 176) continue;
    if (d < 189) continue;
    list.push([x, z, 0.85 + rnd() * 0.75, rnd() * TAU, rnd()]);
  }
  const out = [];
  geos.forEach((geo, k) => {
    if (!geo) return;
    const l = list.filter((_, i) => i % geos.length === k), g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const a of ['position', 'normal', 'color']) g.setAttribute(a, geo.attributes[a]);
    g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(l.flatMap((t) => [t[0], t[1], t[2], t[3]])), 4));
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(l.map((t) => t[4])), 1));
    g.instanceCount = l.length;
    const m = mat({
      world: 1, side: THREE.DoubleSide, extra: { vertexColors: true }, uniforms: { uFH: { value: maps.h }, uFL: { value: maps.l } },
      // Thousands of trees seen from so far would be black specks: they sink into the snow while the sheets rise, and the roof is quiet.
      vs: /* glsl */ `${FAR_H} attribute vec4 aT; attribute float aS; varying vec3 vP,vN; varying vec4 vC; varying vec3 vK;
        void main(){ float y=farH(aT.xy); vec2 e=vec2(3.,0.); float st=max(abs(farH(aT.xy+e.xy)-farH(aT.xy-e.xy)),abs(farH(aT.xy+e.yx)-farH(aT.xy-e.yx)))/6.; float keep=step(st,1.05)*step(y,185.+aS*60.); float c=cos(aT.w),s=sin(aT.w); float grow=1.-smoothstep(.15,.75,uFoldA.w); if(grow<.03){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 l=position*aT.z*1.12*foldTall(aT.xy)*grow; l.xz=mat2(c,-s,s,c)*l.xz; vec3 n=normal; n.xz=mat2(c,-s,s,c)*n.xz; vP=vec3(aT.x,y-.35-st*1.1,aT.y)+l*keep; vN=n; vC=color; vK=vec3(texture2D(uFL,aT.xy/${SPAN}.+.5).rg,aS); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} varying vec3 vP,vN; varying vec4 vC; varying vec3 vK;
        void main(){ vec3 N=normalize(vN),V=normalize(uCam-vP); if(!gl_FrontFacing) N=-N; vec3 c; float sh=mix(vK.x,1.,gTurn*.35)*gStar;
          if(uYear.x>0.){ vec4 yr=season(vP.xz,(vK.z-.5)*.09-.03+vP.y*.0009); sh=smoothstep(-.1,.4,dot(N,uSun)+.25)*mix(.55,1.,vK.x)*gStar; float la=step(.52,fract(vK.z*7.3));
            vec3 g=mix(vec3(.030,.080,.040),vec3(.085,.170,.070),vC.r), y1=mix(vec3(.070,.150,.030),vec3(.180,.320,.070),vC.r), y2=mix(mix(vec3(.60,.130,.020),vec3(.88,.38,.035),fract(vK.z*13.)),vec3(.98,.60,.08),vC.r*.5); g=mix(g,mix(y1,y2,smoothstep(.2,.8,yr.z)),la*yr.y); c=lit(vC.b<.25?vec3(.10,.07,.055):g*(.75+.5*vK.z),N,V,vP,.8,0.,vC.g*vK.y,sh,.35,vec3(.2,.3,.1))*mix(vec3(1.),EMBER,la*yr.y*yr.z);
            if(vC.b>.75){ vec3 cs=snowLit(vec3(.86,.90,.97),N,V,vP,vC.g,sh,0.); c=mix(c,cs,smoothstep(.35,.65,yr.x+nz(vP.xy*.9+vP.z*.7)*.2)); } gl_FragColor=vec4(fogged(c,vP),1.); return; }
          if(vC.b>.75) c=snowLit(vec3(.86,.90,.97),N,V,vP,vC.g,sh,0.); else { vec3 g=mix(vec3(.020,.056,.052),vec3(.055,.112,.075),vC.r)*(.75+.5*vK.z)*(1.+1.5*sat(gTurn*2.)); c=lit(vC.b<.25?vec3(.10,.07,.055):g,N,V,vP,.8,0.,vC.g*vK.y,sh,.35,vec3(.2,.3,.1)); } gl_FragColor=vec4(fogged(c,vP),1.); }`,
    });
    const s = new THREE.Mesh(g, m);
    s.frustumCulled = false; s.renderOrder = 30;
    scene.add(s); out.push(s);
  });
  return out;
}

export const rimFade = (r) => smooth(188, 470, r);
export const sunU = U.uSun;
