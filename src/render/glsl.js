// Light, shadow, haze and snow, shared by every shader in the game.
import * as THREE from 'three';
import { SUN } from '../world/height.js';

export const MAX_LIGHTS = 14;

// One set of uniform objects: every material points at the same ones.
export const U = {
  uTime: { value: 0 }, uAlpha: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(...SUN).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.72, 0.42) },
  uZen: { value: new THREE.Color() }, uBounce: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() }, uFogSun: { value: new THREE.Color() }, uFog: { value: new THREE.Vector3(0.0016, 0.022, 0.0005) },
  uSkyA: { value: new THREE.Color() }, uSkyB: { value: new THREE.Color() }, uSkyC: { value: new THREE.Color() }, uSkyW: { value: new THREE.Color() },
  uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() }, uMood: { value: new THREE.Vector4(0, 0, 0, 0) },
  uShM0: { value: new THREE.Matrix4() }, uShM1: { value: new THREE.Matrix4() },
  uShT0: { value: null }, uShT1: { value: null }, uShTx: { value: new THREE.Vector4(1 / 2048, 1 / 4096, 0.03, 0.1) },
  uLP: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
  uLC: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
  uLN: { value: 0 },
  uNoise: { value: null }, uTileN: { value: null }, uTileC: { value: null },
  uSnowA: { value: null }, uSnowB: { value: null }, uSnowPx: { value: new THREE.Vector3(1 / 4096, 1 / 2048, 1 / 288) }, uSnowF: { value: null }, uSnowFo: { value: new THREE.Vector4(0, 0, 1 / 48, 0) },
  uHearth: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 1, 0)) },
  uWind: { value: new THREE.Vector3(0.8, 0, 0.35) },
  uRes: { value: new THREE.Vector2(1, 1) },
  uFar: { value: 1 },
  uSee: { value: new THREE.Vector4(0, 0, 0, 0) },
};

export const TILES = ['stone', 'brick', 'wood', 'plaster', 'clay', 'slate', 'iron', 'hay', 'cloth', 'ice', 'snow', 'rock', 'grass', 'dirt', 'frost'];

export const HEAD = /* glsl */ `
#define PI 3.14159265
uniform float uTime; uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uSunCol;
uniform vec3 uZen, uBounce, uGlow, uFogCol, uFogSun; uniform vec3 uFog; uniform vec4 uMood;
uniform mat4 uShM0, uShM1; uniform highp sampler2DShadow uShT0; uniform highp sampler2DShadow uShT1; uniform vec4 uShTx;
uniform vec4 uLP[${MAX_LIGHTS}]; uniform vec4 uLC[${MAX_LIGHTS}]; uniform int uLN;
uniform sampler2D uNoise; uniform vec3 uWind;
float sat(float x){ return clamp(x,0.,1.); }
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
vec3 h31(float p){ return h33(vec3(p,p*1.7+3.1,p*.31+7.7)); }
// Smooth noise out of a small picture, about -1..1.
vec4 nz4(vec2 p){ p=p*(1./256.)*4.; vec2 f=fract(p*64.-.5), i=floor(p*64.-.5); f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/64.*.25,0.)*2.-1.; }
float nz(vec2 p){ return nz4(p).x; }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*nz(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;

export const LIGHT = /* glsl */ `
// How the depth of a surface facing N goes on from one texel to the next (q: N seen from the sun). Every tap is
// compared with the surface where that tap lies: otherwise whatever the sun only grazes gets stripes.
vec2 leanOf(vec3 q, float tx, float px){ vec2 k=-q.xy/min(q.z,-1e-7)*tx*tx/(px*408321.); return k*min(1.,5.*tx/639./(length(k)+1e-10)); }
float pcf(highp sampler2DShadow t, vec3 p, float px, vec2 k){
  // 5x5 tent in nine taps.
  vec2 uv=p.xy/px, b=floor(uv+.5); vec2 s=uv+.5-b; b-=.5; float z=p.z+dot(b-uv,k); b*=px;
  vec2 u0=4.-3.*s, u1=vec2(7.), u2=1.+3.*s;
  vec2 a0=(3.-2.*s)/u0-2., a1=(3.+s)/u1, a2=s/u2+2.; vec3 X=vec3(a0.x,a1.x,a2.x)*k.x, Y=vec3(a0.y,a1.y,a2.y)*k.y+z;
  float r=0.;
  r+=u0.x*u0.y*texture(t,vec3(b+vec2(a0.x,a0.y)*px,X.x+Y.x)); r+=u1.x*u0.y*texture(t,vec3(b+vec2(a1.x,a0.y)*px,X.y+Y.x)); r+=u2.x*u0.y*texture(t,vec3(b+vec2(a2.x,a0.y)*px,X.z+Y.x));
  r+=u0.x*u1.y*texture(t,vec3(b+vec2(a0.x,a1.y)*px,X.x+Y.y)); r+=u1.x*u1.y*texture(t,vec3(b+vec2(a1.x,a1.y)*px,X.y+Y.y)); r+=u2.x*u1.y*texture(t,vec3(b+vec2(a2.x,a1.y)*px,X.z+Y.y));
  r+=u0.x*u2.y*texture(t,vec3(b+vec2(a0.x,a2.y)*px,X.x+Y.z)); r+=u1.x*u2.y*texture(t,vec3(b+vec2(a1.x,a2.y)*px,X.y+Y.z)); r+=u2.x*u2.y*texture(t,vec3(b+vec2(a2.x,a2.y)*px,X.z+Y.z));
  return r/144.;
}
// F: how the face really lies, where N is rounded off towards the next one.
float sunOn(vec3 P, vec3 N, vec3 F){
  float g=1.-sat(dot(N,uSun));
  vec3 p=(uShM0*vec4(P+N*uShTx.z*(.6+1.6*g),1.)).xyz; vec2 e=abs(p.xy-.5)*2.; float m=max(e.x,e.y), a=1., k=1.;
  if(m<.97&&p.z<1.){ a=pcf(uShT0,p,uShTx.x,leanOf(mat3(uShM0)*F,uShTx.z,uShTx.x)); k=smoothstep(.8,.97,m); }
  if(k>0.){ // the wide map takes over where the near one ends
    p=(uShM1*vec4(P+N*uShTx.w*(.6+1.6*g),1.)).xyz; e=abs(p.xy-.5)*2.; m=max(e.x,e.y); float b=1.;
    if(m<.995&&p.z<1.) b=mix(pcf(uShT1,p,uShTx.y,leanOf(mat3(uShM1)*F,uShTx.w,uShTx.y)),1.,smoothstep(.86,.995,m));
    a=mix(a,b,k);
  }
  return a;
}
float sunAt(vec3 P, vec3 N){ return sunOn(P,N,N); }
float sunQuick(vec3 P){
  vec3 p=(uShM0*vec4(P,1.)).xyz; vec2 e=abs(p.xy-.5); float a=1.;
  if(max(e.x,e.y)<.485&&p.z<1.) a=texture(uShT0,p);
  else { p=(uShM1*vec4(P,1.)).xyz; e=abs(p.xy-.5); if(max(e.x,e.y)<.495&&p.z<1.) a=texture(uShT1,p); }
  return a;
}
// Light from the whole sky and from the snow, for a surface facing n.
vec3 skyLight(vec3 n){
  float h=n.y*.5+.5;
  vec3 c=mix(uBounce,uZen,smoothstep(.12,.95,h));
  vec2 s=normalize(uSun.xz); float a=max(dot(n.xz,s),0.);
  return c+uGlow*a*a*(1.-abs(n.y)*.5);
}
vec3 lamps(vec3 P, vec3 N, vec3 alb, float wrap){
  vec3 c=vec3(0.);
  for(int i=0;i<uLN;i++){ vec3 d=uLP[i].xyz-P; float r=uLP[i].w, q=dot(d,d); if(q>r*r) continue; float l=sqrt(q)+.001; float f=1.-q/(r*r); f*=f; c+=uLC[i].rgb*f/(1.+q*.35)*sat((dot(N,d/l)+wrap)/(1.+wrap)); }
  c/=1.+max(c.r,max(c.g,c.b))*.2; // close to a blast things glow in its colour, they do not turn white
  return c*alb;
}
float ggx(float nh, float a){ float a2=a*a, d=nh*nh*(a2-1.)+1.; return a2/(PI*d*d); }
vec3 lit(vec3 alb, vec3 N, vec3 V, vec3 P, float rough, float metal, float ao, float sh, float wrap, vec3 inner){
  vec3 H=normalize(uSun+V); float nl=dot(N,uSun), d=sat((nl+wrap)/(1.+wrap)), nv=sat(dot(N,V))+1e-3, nh=sat(dot(N,H)), lh=sat(dot(uSun,H));
  vec3 F0=mix(vec3(.04),alb,metal), F=F0+(1.-F0)*pow(1.-lh,5.);
  float a=max(rough*rough,.02), k=(rough+1.)*(rough+1.)/8., nlc=sat(nl);
  float G=1./mix(nv,1.,k)/mix(max(nlc,1e-3),1.,k);
  vec3 dif=alb*(1.-metal);
  vec3 c=(dif/PI*(d+inner*sat(wrap-nl)*.5)+F*ggx(nh,a)*G*.25*nlc)*uSunCol*sh*PI;
  vec3 sky=skyLight(N);
  c+=dif*sky*ao;
  vec3 R=reflect(-V,N); vec3 Fe=F0+(max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.);
  c+=Fe*skyLight(normalize(mix(R,N,rough*rough)))*ao*mix(1.35,1.,rough);
  // A thin bright edge against the sun, as if the air were full of snow.
  c+=alb*uSunCol*pow(1.-nv,4.)*pow(sat(dot(-V,uSun)*.5+.5),3.)*.16*sh*ao;
  return c+lamps(P,N,mix(dif,F0,metal*.7),.25)*mix(ao,1.,.4);
}
vec3 haze(vec3 rd){ float s=max(dot(rd,uSun),0.); return mix(uFogCol,uFogSun,pow(s,5.)*.75+pow(max(dot(normalize(rd.xz+1e-4),normalize(uSun.xz)),0.),3.)*.18*(1.-sat(rd.y*2.))); }
vec3 fogged(vec3 c, vec3 P){
  vec3 d=P-uCam; float L=length(d); vec3 rd=d/L; float b=uFog.y, q=b*rd.y;
  float f=uFog.x*exp(-b*max(uCam.y+2.,0.))*(abs(q)>1e-4?(1.-exp(-q*L))/q:L)+uFog.z*L;
  vec3 t=exp(-f*vec3(.82,1.,1.28));
  return c*t+haze(rd)*(1.-t);
}
`;

export const SNOW = /* glsl */ `
// Glints: cells about two pixels wide whatever the distance, each a tiny mirror.
uniform vec2 uRes;
float glint(vec3 P, vec3 V, float dist){
  float s=0.;
  float l=log2(max(dist,.6)), i=floor(l), f=l-i;
  for(int k=0;k<2;k++){
    float sc=uRes.y*.34/exp2(i+float(k)); vec3 q=P*sc, g=floor(q), h=h33(g);
    vec3 m=normalize(h*2.-1.+vec3(0.,1.1,0.)); float r=max(dot(reflect(-V,m),uSun),0.);
    float w=(k==0)?1.-f:f; vec3 c=fract(q)-.5;
    s+=w*smoothstep(.975,1.,r)*step(.90,fract(h.z*7.3+h.x))*smoothstep(.34,.06,length(c.xz));
  }
  return s;
}
// Snow: bright, soft, light goes in and comes out bluer.
vec3 snowLit(vec3 alb, vec3 N, vec3 V, vec3 P, float ao, float sh, float glintAmt){
  float nl=dot(N,uSun), wrap=.32, d=sat((nl+wrap)/(1.+wrap));
  vec3 c=alb*uSunCol*(d*d*.35+d*.65)*sh;
  // light bleeding round into the shade, blue
  c+=alb*vec3(.16,.30,.62)*uSunCol.g*sat(.42-abs(nl-.02))*.55*mix(.35,1.,sh);
  c+=alb*skyLight(N)*mix(ao,1.,.12);
  float back=pow(sat(dot(-V,normalize(uSun+N*.35))),4.);
  c+=alb*uSunCol*vec3(1.,.78,.62)*back*.16*sh*ao;
  float nv=sat(dot(N,V));
  c+=skyLight(reflect(-V,N))*pow(1.-nv,5.)*.22*ao;
  if(glintAmt>0.){ float D=length(P-uCam); c+=uSunCol*glint(P,V,D)*glintAmt*sh*(9.*smoothstep(46.,4.,D)+1.)*sat(nl*3.+.25); }
  c+=lamps(P,N,alb,.5);
  return c;
}
`;

// Ice, for everything that is made of it: clear within, dyed blue by the way the light has to go, white along its edges
// and where it is broken inside; the sky stands in it and a low sun shines through.
export const ICE = /* glsl */ `
// What a clear thing mirrors and bends: sky, sun, the lit snow below.
vec3 around(vec3 d){ vec3 f=normalize(vec3(d.x,max(d.y,.0)+.02,d.z)); vec3 up=mix(haze(f),uZen*1.15+uFogCol*.10,smoothstep(.02,.65,d.y)), dn=vec3(.80,.87,.96)*(uSunCol*.34+uZen*.52); return mix(dn*mix(1.,.55,sat(-d.y)),up,smoothstep(-.10,.05,d.y)); }
// way: metres of ice behind this spot · flaw: how broken it is in there · edge: on an edge · rime: covered with frost
vec3 iceLit(vec3 N, vec3 V, vec3 P, float way, float flaw, float edge, float rime, float sh){
  float nv=sat(dot(N,V)), F=.045+.955*pow(1.-nv,5.), thru=pow(sat(dot(-V,uSun)*.5+.5),5.); vec3 R=reflect(-V,N), X=normalize(refract(-V,N,.76)-N*.42), sky=skyLight(vec3(0.,1.,0.)), dye=exp(-way*vec3(1.55,.50,.20));
  vec3 c=around(X)*dye*.82+uSunCol*pow(sat(dot(X,uSun)),14.)*sh*dye*1.5;
  c+=vec3(.10,.42,.66)*(1.-dye.r)*(sky*.40+uSunCol*(.25+.75*sh)*(.06+.40*thru)); // light that has lost its way in it
  c+=vec3(.80,.94,1.)*(sky*.46+uSunCol*(.3+.7*sh)*(.10+.32*thru))*flaw;
  c=mix(c,around(R)*1.05,F)+uSunCol*sh*(pow(sat(dot(R,uSun)),320.)*18.+pow(sat(dot(R,uSun)),28.)*.5);
  vec3 w=vec3(.84,.93,1.)*(uSunCol*sat(dot(N,uSun)*.75+.25)*sh*.62+skyLight(N)*.95)+uSunCol*thru*.12*sh;
  return mix(c,w,sat(edge*.72+rime))+lamps(P,N,vec3(.5,.75,.95),.45); }
`;

// Two-channel map of what happened to the snow (depth of prints, ridges) and one of marks (bare,
// frost, soot, wet), 288 m square around the middle of the valley.
export const GROUND = /* glsl */ `
uniform sampler2D uSnowA, uSnowB; uniform vec3 uSnowPx; uniform vec4 uHearth[5];
vec2 snowUv(vec2 xz){ return xz*uSnowPx.z+.5; }
// Whatever has been pressed down deep keeps no heap: a new track cuts through the edge of an older one.
float heaped(vec2 a){ return a.g*(1.-.92*smoothstep(.030,.125,a.r)); }
float melted(vec2 xz){
  float m=0.; float n=nz(xz*.55)*.9+nz(xz*1.9+7.)*.45;
  for(int i=0;i<5;i++){ float d=distance(xz,uHearth[i].xy); if(uHearth[i].z>.05) m=max(m,1.-smoothstep(uHearth[i].z-2.6,uHearth[i].z+.4,d+n*1.3)); }
  return m;
}
`;
export const GROUND_UNIFORMS = ['uSnowA', 'uSnowB', 'uSnowPx', 'uHearth'];

// Uniforms for a material: all the shared ones it may name, plus its own.
export function uniforms(own = {}) { return { ...U, ...own }; }

// Pieces between the eye and the mage thin out instead of blocking the view. uSee: the mage's chest,
// and how much of it applies. The picture has four samples in every pixel: thin says how many of them are left, and the
// graphics card spreads them (alphaToCoverage).
export const SEE = /* glsl */ `
uniform vec4 uSee; float thin=1.;
void see(vec3 P, vec3 h, float whole){ // h: half the size of the piece; slim ones may stay unless they are right in front of the eye
  if(uSee.w<=0.) return; float k=min(whole,smoothstep(.5,1.5,distance(P,uCam)));
  if(max(min(h.x,h.y),min(max(h.x,h.y),h.z))>.17){
    vec3 d=uSee.xyz-uCam; float L=max(length(d),.01); d/=L; float t=dot(P-uCam,d);
    float r=length(P-uCam-d*t), R=mix(.42,1.0,sat(t/L)); k=min(k,max(smoothstep(R*.6,R*1.35,r),smoothstep(L-1.2,L-.3,t)));
  }
  k=max(k,1.-uSee.w); if(k>=1.) return;
  thin=floor(k*4.+fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))*.25; if(thin<=0.) discard;
}
void see(vec3 P, vec3 h){ see(P,h,1.); }
`;

export function mat(o) {
  return new THREE.ShaderMaterial({
    uniforms: uniforms(o.uniforms), vertexShader: o.vs, fragmentShader: o.fs, defines: o.defines || {},
    transparent: !!o.transparent, depthWrite: o.depthWrite ?? !o.transparent, depthTest: o.depthTest ?? true,
    side: o.side ?? THREE.FrontSide, blending: o.blending ?? (o.transparent ? THREE.NormalBlending : THREE.NoBlending),
    ...(o.extra || {}),
  });
}
