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
  // Time (winters.js). uYear: on, how many years have gone by, the middle they start from · uNight: lamps in the houses, how long the
  // stars draw their traces, how far the sky has turned, night all round · uAge: what the winters have done to the boss.
  uYear: { value: new THREE.Vector4(0, 0, 0, 0) }, uNight: { value: new THREE.Vector4(0, 0, 0, 0) }, uAge: { value: 0 }, uAxis: { value: new THREE.Vector3(0, 0, 1) },
};

export const TILES = ['stone', 'brick', 'wood', 'plaster', 'clay', 'slate', 'iron', 'hay', 'cloth', 'ice', 'snow', 'rock', 'grass', 'dirt', 'frost'];

// ---------------------------------------------------------------------------------------------- the fold
// The valley as a sheet of paper: whatever stands in it goes through fold() on its way to the eye. Six sheets, joined along six
// creases, rise round a floor that stays flat. How a sheet is bent is read from a table that fold.js works out anew for every
// picture. It shrinks what it bends as much along as across, so that houses, trees and mountains keep their shape while the
// whole horizon finds room under the roof. The varyings of all materials stay flat: tiles, tracks and shadows know nothing of it.
export const FOLD_N = 224, FOLD_COL = 24;
Object.assign(U, {
  uFold: { value: new THREE.Vector4(0, 0, 0, 0) },      // middle x, z · height of the ground there · 1 while it is on
  uFoldA: { value: new THREE.Vector4(0, 40, 50, 0) },   // direction of the first crease · half the floor · rows of the table per e-fold · how far it is closed
  uFoldB: { value: new THREE.Vector4(1e6, 1e6, 1e6, 1e6) }, // where the sheets bend again, metres from the middle
  uFoldC: { value: new THREE.Vector4(0, 0, 0, 0) },     // how far the creases have run (m) · their light · the dark outside · mean height of the rim
  uFoldL: { value: new THREE.Vector4(0, 0, 0.01, 1) },  // lean of the whole hall x, z · 1 / its height · light of its own snow
  uFoldS: { value: new THREE.Vector4(0, 0, 0, 1) },     // a point, and the scale of the valley about it
  uFoldP: { value: new THREE.Vector4(0, 0, 0, 0) },     // where the patch of sun lies in the hall · how much light it throws back
  uFoldG: { value: new THREE.Color(0.20, 0.25, 0.36) },  // how much of the open sky's light there is in the closed hall: winters.js may turn it
  uFoldT: { value: null },
});
export const WORLD = [];                               // all materials of the valley: outside of it they are not drawn
export const FOLD = /* glsl */ `
uniform highp vec4 uFold, uFoldA, uFoldB, uFoldC, uFoldL, uFoldS, uFoldP; uniform vec3 uFoldG; uniform highp sampler2D uFoldT;
vec4 foldRow(float x,float c){ int i=int(x), a=int(c)%${FOLD_COL}, b=(a+1)%${FOLD_COL}; float f=x-float(i); return mix(mix(texelFetch(uFoldT,ivec2(i,a),0),texelFetch(uFoldT,ivec2(i+1,a),0),f),mix(texelFetch(uFoldT,ivec2(i,b),0),texelFetch(uFoldT,ivec2(i+1,b),0),f),fract(c)); }
// Which sheet: its direction m, how far out u, how far across (-1..1) w.
float foldSheet(vec2 d,out vec2 m,out float u,out float w){ float k=floor(mod((atan(d.x,d.y)-uFoldA.x)*.95492966+12.,6.)), g=uFoldA.x+(k+.5)*1.04719755; m=vec2(sin(g),cos(g)); u=dot(d,m); w=clamp(dot(d,vec2(m.y,-m.x))/max(u*.57735027,1e-4),-1.,1.); return (k+.5+.5*w)*4.; }
vec2 foldLean(float y){ y=clamp(y*uFoldL.z,0.,1.); return uFoldL.xy*y*y*(3.-2.*y); }
// M: where "outwards" points now, N: where "up" points, z: how large things are there.
vec3 foldAll(vec3 p,out vec2 m,out vec3 M,out vec3 N,out float z){
  vec2 d=p.xz-uFold.xy; float u,w, c=foldSheet(d,m,u,w), r=uFoldA.y; M=vec3(m.x,0.,m.y); N=vec3(0.,1.,0.); z=1.; vec3 f=p;
  if(u>r){ vec4 t=foldRow(min(log(u/r)*uFoldA.z,${FOLD_N - 1}.99),c); float h=p.y-uFold.z, o=max(h-22.,0.); h-=o*o*uFoldA.w/(46.+o*uFoldA.w); h*=t.x; z=t.x;
    float n=length(t.zw); t.zw/=n; float U=max(t.x*u-h*t.z,.4), Y=t.y+h*t.w; M=vec3(m.x*t.w,t.z,m.y*t.w); N=vec3(-m.x*t.z,t.w,-m.y*t.z);
    f.xz=uFold.xy+m*U+(d-m*u)*(U/u)+foldLean(Y); f.y=uFold.z+Y; }
  #ifdef WORLD
  f=uFoldS.xyz+(f-uFoldS.xyz)*uFoldS.w;
  #endif
  return f;
}
// Trees seen from above and from afar are small dark specks: on the sheets they stand a little taller.
float foldTall(vec2 p){ return uFold.w<=0.?1.:1.+.55*uFoldA.w*smoothstep(uFoldA.y,uFoldA.y+70.,distance(p,uFold.xy)); }
vec3 fold(vec3 p){
  #ifndef LIVE
  return p;
  #else
  if(uFold.w<=0.) return p; vec2 m; vec3 M,N; float z; return foldAll(p,m,M,N,z);
  #endif
}
vec4 fold4(vec3 p,float w){ return vec4(fold(p),w); }
vec4 fold4(vec4 p){ return vec4(fold(p.xyz),p.w); }
vec4 fold4(float x,float y,float z,float w){ return vec4(fold(vec3(x,y,z)),w); }
// How much of the light from s comes in to the place F, over the rims of the sheets: a six-pointed patch of sun once they are shut.
float starAt(vec3 F,vec3 s){
  #ifndef LIVE
  return 1.;
  #else
  if(uFold.w<=0.||uFoldA.w<=0.) return 1.; F=uFoldS.xyz+(F-uFoldS.xyz)/max(uFoldS.w,1e-3); vec3 q=F-vec3(uFold.x,uFold.z,uFold.y); float Y=uFoldC.w; if(q.y>Y) return 1.; if(s.y<.01) return 0.; s.y+=(1.-uFoldA.w)*(1.-uFoldA.w)*1.1; // while they rise a low sun still looks over them for a while: their shade comes over the floor from one side
  vec2 m; float u,w,l=0.; vec4 R; for(int i=0;i<2;i++){ l=(Y-q.y)/s.y; float c=foldSheet(q.xz+s.xz*l-foldLean(Y),m,u,w); int a=int(c)%${FOLD_COL}; R=mix(texelFetch(uFoldT,ivec2(${FOLD_N},a),0),texelFetch(uFoldT,ivec2(${FOLD_N},(a+1)%${FOLD_COL}),0),fract(c)); Y=max(R.y,q.y+.1); }
  float e=.25+l*(.0075+.30*clamp((.92-uFoldA.w)*5.,0.,1.)); return smoothstep(-e,e,R.x*(1.-.30*clamp((uFoldA.w-.6)*2.5,0.,1.))-u)*smoothstep(.01,.10,s.y); // shut, the column of light is a little slimmer than its window
  #endif
}
#ifdef FOLDED
// For every spot of a picture: the sun and the eye as they stand to the sheet it lies on.
vec3 gSun, gCam, gF, gP, gAmb, gLine, gBack, gFrom; float gStar, gTurn;
#define ZERO_FOLD gSun=uSun; gCam=uCam; gAmb=vec3(1.); gLine=gBack=vec3(0.); gFrom=vec3(0.,1.,0.); gStar=1.; gTurn=0.;
float foldLine(float d,float w){ d/=w; return smoothstep(1.35,.35,d)+.055/(1.+d*d*.10); }
vec3 foldLines(vec3 P){
  float run=uFoldC.x; vec2 d=P.xz-uFold.xy; float an=atan(d.x,d.y)-uFoldA.x, k=floor(an*.95492966+.5), g=uFoldA.x+k*1.04719755; vec2 e=vec2(sin(g),cos(g)), n=vec2(e.y,-e.x); float x=dot(d,e), y=dot(d,n), sg=y<0.?-1.:1.; y*=sg; n*=sg;
  vec2 ax=dFdx(P.xz), ay=dFdy(P.xz); vec2 X=vec2(dot(ax,e),dot(ax,n)), Y=vec2(dot(ay,e),dot(ay,n)); // one pixel, seen from the crease
  #define PX(v) (length(vec2(dot(X,v),dot(Y,v)))+1e-4)
  float w=PX(vec2(0.,1.)), s=foldLine(y,w)*step(x,run)*smoothstep(0.,.6,x)*(1.+5.*exp(-max(run-x,0.)/(run*.05+.5))), rt=x-y*.57735;
  if(rt>3.){ // the side branches of a snowflake: each step out as much longer as it is farther
    float q=log(rt/5.)/.262, i=max(floor(q+.5),0.), xn=5.*exp(i*.262), al=y*1.1547, L=xn*(mod(i,2.)<.5?.30:.52)*sat((run-xn)/(xn*.6+4.)), v=PX(vec2(.866,-.5));
    s+=foldLine(abs(rt-xn)*.866,v)*smoothstep(L,L*.96-.05,al)*.62*step(xn,run)*step(v*9.,xn*.262);
    // and twigs on the long ones, along the crease again
    if(mod(i,2.)>.5||rt>xn){ float j=floor(q), xb=5.*exp((j-mod(j+1.,2.))*.262), h=xb*.5*.866, t2=xb*.30, rr=x-xb; for(int b=1;b<3;b++){ float yb=h*(b==1?.46:.74), x0=xb+yb*.57735; s+=foldLine(abs(y-yb),w)*step(x0,x)*smoothstep(x0+t2*(b==1?.55:.36),x0+t2*(b==1?.5:.32),x)*.42*step(xb*1.7,run)*step(w*7.,h*.3); } }
  }
  float u=x*.8660254+y*.5, z=PX(vec2(.866,.5)); vec4 r4=abs(uFoldB-u); float rr=min(min(min(r4.x,r4.y),min(r4.z,r4.w)),abs(u-uFoldA.y)); s+=foldLine(rr,z)*.55*step(u*1.25,run);
  return vec3(.72,.88,1.12)*s*uFoldC.y;
}
void foldIn(vec3 P){
  ZERO_FOLD gF=gP=P; if(uFold.w<=0.) return; vec2 m; vec3 M,N; float z; vec3 F=foldAll(P,m,M,N,z), Q=vec3(m.y,0.,-m.x), v=uCam-F, a=vec3(m.x,0.,m.y);
  gF=F; gCam=P+a*dot(v,M)+vec3(0.,1.,0.)*dot(v,N)+Q*dot(v,Q); gSun=a*dot(uSun,M)+vec3(0.,1.,0.)*dot(uSun,N)+Q*dot(uSun,Q); gTurn=1.-N.y; gStar=starAt(F,uSun);
  float c=uFoldA.w; gAmb=mix(vec3(1.),uFoldG*mix(1.12,.88,sat((F.y-uFold.z)*uFoldL.z)),c*c*(3.-2.*c));
  // the column of light in the middle, from the star down to the patch, lights the whole hall: its walls full, its roof from the side, and that draws every form
  if(uFoldP.w>0.){ float zs=max(uFoldS.w,1e-3); vec3 B=uFoldS.xyz+(vec3(uFold.x+uFoldL.x,uFold.z+uFoldC.w,uFold.y+uFoldL.y)-uFoldS.xyz)*zs, ab=B-uFoldP.xyz, o=uFoldP.xyz+ab*clamp(dot(F-uFoldP.xyz,ab)/max(dot(ab,ab),1e-6),0.,.94)-F; float l=length(o)+.01; o/=l; l/=zs; gFrom=a*dot(o,M)+vec3(0.,1.,0.)*dot(o,N)+Q*dot(o,Q); gBack=uSunCol*uFoldP.w*(1.8+17./(1.+l*.035)); }
  #ifdef WORLD
  if(uFoldC.y>0.) gLine=foldLines(P);
  #endif
}
void foldIn(){ ZERO_FOLD gF=gP=vec3(0.); float c=uFold.w>0.?uFoldA.w:0.; gAmb=mix(vec3(1.),uFoldG*1.08,c*c*(3.-2.*c)); }
vec3 sunR(){ return uSun; } vec3 camR(){ return uCam; } vec3 seenAt(vec3 P){ return P+(gF-gP); }
#define uSun gSun
#define uCam gCam
#else
#define gAmb 1.
#define gStar 1.
#define gTurn 0.
#define gLine 0.
#define gBack 0.
#define gFrom vec3(0.,1.,0.)
#endif
`;
const REAL = /* glsl */ `
#ifndef FOLDED
vec3 sunR(){ return uSun; } vec3 camR(){ return uCam; } vec3 seenAt(vec3 P){ return P; }
#endif
`;

export const HEAD = /* glsl */ `
#define PI 3.14159265
uniform float uTime; uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uSunCol;
uniform vec3 uZen, uBounce, uGlow, uFogCol, uFogSun; uniform vec3 uFog; uniform vec4 uMood;
uniform mat4 uShM0, uShM1; uniform highp sampler2DShadow uShT0; uniform highp sampler2DShadow uShT1; uniform vec4 uShTx;
uniform vec4 uLP[${MAX_LIGHTS}]; uniform vec4 uLC[${MAX_LIGHTS}]; uniform int uLN;
uniform sampler2D uNoise; uniform vec3 uWind;
float sat(float x){ return clamp(x,0.,1.); }
${FOLD}${REAL}
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
vec3 h31(float p){ return h33(vec3(p,p*1.7+3.1,p*.31+7.7)); }
// Smooth noise out of a small picture, about -1..1.
vec4 nz4(vec2 p){ p=p*(1./256.)*4.; vec2 f=fract(p*64.-.5), i=floor(p*64.-.5); f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/64.*.25,0.)*2.-1.; }
float nz(vec2 p){ return nz4(p).x; }
uniform vec4 uYear, uNight;
// Gold in blue light is mustard: in the hall the golden walls throw their own light at each other.
const vec3 EMBER=vec3(1.95,1.02,.55);
vec3 gFront=vec3(0.); // the frost that runs ahead of the snow
// The valley as long as it seems once it is folded up: on the sheets every doubling of the way is the same piece of wall.
vec2 hallAt(vec2 p){ vec2 d=p-uYear.zw; float l=length(d)+1e-3, r=uFoldA.y; return l>r?d/l*(r+55.*log(l/r)):d; }
// The time of year at a place of the flat valley: it begins in the middle, runs to the walls and up them, and comes to the star last.
// x snow, y green, z gold, w bare wet earth. lag: what is earlier or later than the ground, in years.
vec4 season(vec2 p, float lag){
  #ifndef LIVE
  return vec4(1.,0.,0.,0.);
  #else
  if(uYear.x<=0.) return vec4(1.,0.,0.,0.);
  vec2 q=hallAt(p); float n=nz(q*.026+2.)+nz(q*.075+5.)*.55+nz(q*.24+7.)*.30+nz(q*.8)*.16, h=length(q), y=uYear.y-min(h/uFoldA.y,1.)*.19-max(h-uFoldA.y,0.)*.0016+n*.034-.06-lag; if(y<=0.||y>=5.) return vec4(1.,0.,0.,0.);
  float f=fract(y), thaw=smoothstep(.06,.13,f), fall=smoothstep(.80,.87,f), green=smoothstep(.10,.20,f), old=1.-smoothstep(.86,.95,f); // under the snow nothing is left of it
  float e=(f-.828)/.011; gFront=(uSunCol*.55+uZen*.10)*vec3(.80,.94,1.12)*exp(-e*e)*uYear.x;
  return vec4(1.-thaw+fall,green*old,smoothstep(.46,.60,f)*old,sat(thaw*(1.-green)+fall*(1.-fall)*2.));
  #endif
}
vec4 season(vec2 p){ return season(p,0.); }
// Grass, needles and rock give back a fifth of what snow does. In the folded hall, where all light is second hand, the eye opens for them.
float dim(){ return 1.+uFold.w*uFoldA.w*uYear.x; }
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
  return mix(a,1.,gTurn*.35)*gStar; // what the sheets leave of it
}
float sunAt(vec3 P, vec3 N){ return sunOn(P,N,N); }
float sunQuick(vec3 P){
  vec3 p=(uShM0*vec4(P,1.)).xyz; vec2 e=abs(p.xy-.5); float a=1.;
  if(max(e.x,e.y)<.485&&p.z<1.) a=texture(uShT0,p);
  else { p=(uShM1*vec4(P,1.)).xyz; e=abs(p.xy-.5); if(max(e.x,e.y)<.495&&p.z<1.) a=texture(uShT1,p); }
  #ifdef FOLDED
  return a*gStar;
  #else
  return a*starAt(P,uSun);
  #endif
}
// Light from the whole sky and from the snow, for a surface facing n.
vec3 skyLight(vec3 n){
  float h=n.y*.5+.5;
  vec3 c=mix(uBounce,uZen,smoothstep(.12,.95,h));
  vec2 s=normalize(uSun.xz); float a=max(dot(n.xz,s),0.);
  return (c+uGlow*a*a*(1.-abs(n.y)*.5))*gAmb+gBack*(max(dot(n,gFrom),0.)*.85+.15);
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
vec3 haze(vec3 rd){ vec3 S=sunR(); float s=max(dot(rd,S),0.); return mix(uFogCol,uFogSun,pow(s,5.)*.75+pow(max(dot(normalize(rd.xz+1e-4),normalize(S.xz)),0.),3.)*.18*(1.-sat(rd.y*2.))); }
vec3 fogged(vec3 c, vec3 P){
  vec3 C=camR(), d=seenAt(P)-C; float L=length(d); vec3 rd=d/L; float b=uFog.y, q=b*rd.y, in_=uFold.w*uFoldA.w;
  float f=mix(1.,.42,in_)*uFog.x*exp(-b*max(C.y+2.,0.))*(abs(q)>1e-4?(1.-exp(-q*L))/q:L)+uFog.z*L;
  vec3 t=exp(-f*vec3(.82,1.,1.28));
  return c*t+haze(rd)*(1.-t)*mix(vec3(1.),uFoldG*.68,in_)+gLine*sqrt(t);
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

// Every place goes through the fold on its way to the eye, whoever wrote the shader: here, and nowhere else.

// Two versions of everything. The fold, the running years and the long night make every program three times as long to build, and
// they are on for a few seconds now and then. So each material has a plain version, in which all their numbers are constants and
// whatever asks for them falls away, and a LIVE one, built quietly behind the title (brew in engine.js) and put in only while it
// is needed. Shaders are written as if there were only the second; they ask `if(uYear.x>0.)` and the like before anything dear.
const STILL = { uFold: 'vec4(0.)', uFoldA: 'vec4(0.,40.,50.,0.)', uFoldB: 'vec4(1e6)', uFoldC: 'vec4(0.,0.,0.,1e5)', uFoldL: 'vec4(0.,0.,.01,1.)', uFoldS: 'vec4(0.,0.,0.,1.)', uFoldP: 'vec4(0.)', uFoldG: 'vec3(1.)', uYear: 'vec4(0.)', uNight: 'vec4(0.)', uAge: '0.', uStar: 'vec4(0.)', uStarK: 'vec4(0.)' };
const NAMES = Object.keys(STILL), USES = new RegExp(`(\\buniform\\s+(?:(?:low|medium|high)p\\s+)?\\w+\\s+[^;]*;)|\\b(${NAMES.join('|')})\\b`, 'g');
const TWO = `#ifdef LIVE\n${NAMES.map((n) => `#define q_${n} ${n}\n`).join('')}#else\n${NAMES.map((n) => `#define q_${n} ${STILL[n]}\n`).join('')}#endif\n`;
const two = (s) => { let n = 0; const t = s.replace(USES, (m, d, u) => d || (n++, `q_${u}`)); return n ? TWO + t : s; };
export const MATS = [];                                // every material there is
let late = 0, trial = false;
// Whatever is made in here is seen in the great fold or in the trial and nowhere else: it need not be there when play begins.
// alone: only the trial shows it, and that has more time than the spell.
export const later = (f, alone = false) => { late++; trial = alone; try { return f(); } finally { late--; trial = false; } };

function folded(vs) { const s = vs.replace(/viewMatrix\*vec4\(/g, 'viewMatrix*fold4(').replace(/viewMatrix\*w\b/g, 'viewMatrix*fold4(w)'); return s === vs || s.includes(FOLD) ? s : FOLD + s; }
function seen(fs) { if (!fs.includes(FOLD)) return fs; const i = fs.lastIndexOf('void main(){') + 12; return `#ifdef LIVE\n#define FOLDED\n#endif\n${fs.slice(0, i)}\n#ifdef FOLDED\nfoldIn(${/varying vec3 [^;]*\bvP\b/.test(fs) ? 'vP' : ''});\n#endif\n${fs.slice(i)}`; }

// world: a part of the valley. The creases run over it, and it shrinks and grows with the rest. flat: it is not drawn into the picture
// but into a map of the flat valley, and needs no LIVE version.
export function mat(o) {
  const vs = two(folded(o.vs)), fs = two(seen(o.fs)), has = (n) => vs.includes(TWO) && new RegExp(`q_${n}\\b`).test(vs.slice(TWO.length)) || fs.includes(TWO) && new RegExp(`q_${n}\\b`).test(fs.slice(TWO.length));
  const m = new THREE.ShaderMaterial({
    uniforms: uniforms(o.uniforms), vertexShader: vs, fragmentShader: fs, defines: { ...(o.defines || {}), ...(o.world ? { WORLD: 1 } : {}), ...(late || o.late ? { LIVE: 1 } : {}) },
    transparent: !!o.transparent, depthWrite: o.depthWrite ?? !o.transparent, depthTest: o.depthTest ?? true,
    side: o.side ?? THREE.FrontSide, blending: o.blending ?? (o.transparent ? THREE.NormalBlending : THREE.NoBlending),
    ...(o.extra || {}),
  });
  if (o.world) WORLD.push(m);
  m.userData = { late: !!(late || o.late), trial, flat: !!o.flat, two: vs.includes(TWO) || fs.includes(TWO), age: has('uAge'), star: has('uStar') }; MATS.push(m);
  return m;
}
