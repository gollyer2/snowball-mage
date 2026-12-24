// Sky: painted gradient, sun, clouds, far ranges, stars and northern lights.
import * as THREE from 'three';
import { PANO } from './far.js';
import { HEAD, LIGHT, mat, U } from './glsl.js';

export const SKY_FN = /* glsl */ `
uniform vec3 uSkyA, uSkyB, uSkyC, uSkyW, uCloudLit, uCloudDark;
vec3 skyBase(vec3 rd){
  float h=max(rd.y,0.), sd=max(dot(rd,uSun),0.), az=max(dot(normalize(rd.xz+1e-5),normalize(uSun.xz)),0.);
  vec3 c=mix(uSkyC,uSkyB,1.-exp(-h*5.2)); c=mix(c,uSkyA,1.-exp(-h*1.75));
  c=mix(c,uSkyW,exp(-h*4.6)*(.06+.80*az*az*az*az));
  c+=uSkyW*(pow(sd,6.)*.30+pow(sd,40.)*.55+pow(sd,400.)*1.6);
  return c;
}
`;

const RIDGES = /* glsl */ `
// Ranges behind ranges: pale outlines towards the horizon.
float crest(float a,float s,float k){ float h=0.,m=.5; float x=a*s; for(int i=0;i<5;i++){ h+=m*(1.-abs(nz(vec2(x,k+float(i)*3.7)))); x*=2.07; m*=.52; } return h; }
// The compass closes in the south: there one end of the circle is blended into the other.
float shut(float a){ return smoothstep(PI-.8,PI,a); }
float crests(float a,float s,float k){ float w=shut(a), h=crest(a,s,k); return w>0.?mix(h,crest(a-2.*PI,s,k),w):h; }
float around(float a,float s,float k){ float w=shut(a), h=nz(vec2(a*s,k)); return w>0.?mix(h,nz(vec2((a-2.*PI)*s,k)),w):h; }
`;

// Curtains of light: each hangs from a folded line, bright at its lower hem and thinning upwards.
// The whole vault turns round one axis, and while time races every star draws a trace. ax: the axis, turn: how far, len: how long the traces are.
const STARS = /* glsl */ `
uniform vec3 uAxis;
vec3 vault(vec3 rd, vec3 ax, float turn, float len, float px){
  vec3 u=normalize(cross(ax,vec3(.137,1.,.21))), w=cross(ax,u); float c=clamp(dot(rd,ax),-1.,1.), po=acos(c), a=atan(dot(rd,w),dot(rd,u))+turn; vec3 s=vec3(0.);
  for(int k=0;k<3;k++){ float M=k==0?26.:k==1?58.:120., q=po*M, i=floor(q), m=max(floor(sin((i+.5)/M)*M*2.6),3.), e=a/(2.*PI)*m;
    for(int j=0;j<2;j++){ float b=floor(e)-float(j); vec3 h=h33(vec3(i*1.37+float(k)*41.,mod(b,m),float(k)*7.3+.5)); if(h.z<(k==0?.90:k==1?.80:.62)+uNight.w*(k==0?.055:k==1?.155:.325)) continue;
      float rr=(i+.25+.5*h.x)/M, d=abs(po-rr), g=(e-b-h.y*.6)/m*2.*PI*sin(rr), L=len*sin(rr); float mag=(k==0?1.05:k==1?.36:.13)*mix(.25+1.3*pow(fract(h.z*37.),2.),.10+2.6*pow(fract(h.z*37.),5.),uNight.w); float o=max(g-L,-g); o=max(o,0.);
      float R=max(px*1.05,k==0?.0013:.0009); float v=exp(-(d*d+o*o)/(R*R))*mix(1.,.34+.66*sat(g/max(L,1e-4)),step(1e-4,L)); s+=mix(vec3(1.,.90,.78),vec3(.78,.88,1.),fract(h.x*17.))*v*mag; } }
  return s; }
`;

const LIGHTS = /* glsl */ `
vec3 hung(float az,float el){
  vec3 s=vec3(0.);
  for(int i=0;i<4;i++){ float fi=float(i), u=az*(1.15+fi*.35)+fi*4.1;
    float sway=nz(vec2(u+uTime*.018,fi*7.+uTime*.012)), fold=nz(vec2(u*3.4-uTime*.03,fi*3.+uTime*.035)), curl=nz(vec2(u*11.+sway*3.,fi*9.-uTime*.05));
    float hem=.30+fi*.15+sway*.20+fold*.055+curl*.012, h=el-hem;
    float on=smoothstep(-.35,.55,nz(vec2(u*.9+9.,uTime*.02+fi*5.)));
    float ray=.62+.38*nz(vec2(u*24.+fold*7.,uTime*.22+fi)); ray*=.78+.22*nz(vec2(u*67.+curl*3.,uTime*.35+fi*2.));
    float len=.085+.10*on+.09*ray, b=h<0.?exp(-h*h*3800.):exp(-h/len);
    s+=mix(mix(vec3(.16,1.,.50),vec3(.10,.72,.95),sat(h/len*.7)),vec3(.50,.20,1.),sat(h/len*.62-.25))*b*ray*on*(1.-fi*.13); }
  return s;
}
vec3 curtains(vec3 rd){ float az=atan(rd.x,-rd.z), el=asin(rd.y), w=shut(az); vec3 s=hung(az,el); return w>0.?mix(s,hung(az-2.*PI,el),w):s; }
`;

// Outside of the world: one deep room without above and below, a few stars in it, near ones and very far ones.
const OUTSIDE = /* glsl */ `
vec3 outside(vec3 rd,float px){
  vec3 c=uSkyA*(.62+.75*smoothstep(-.7,.9,nz(rd.xy*1.1+rd.z*.8+3.)));
  for(int k=0;k<3;k++){ float M=k==0?5.3:k==1?13.:33.; vec3 i=floor(rd*M), h=h33(i+float(k)*17.+3.); if(h.x<(k==0?.86:k==1?.915:.955)) continue; vec3 o=normalize(i+.5+(h.zxy-.5)*.5), q=o*M; if(floor(q)!=i) continue; vec3 e=min(fract(q),1.-fract(q)); float ok=smoothstep(k==2?.02:.06,k==2?.06:.14,min(e.x,min(e.y,e.z)));
    float r=length(rd-o), R=max(k==0?.0034+.0030*h.y:k==1?.0016+.0010*h.y:.0009,px*.9), v=exp(-r*r/(R*R)), tw=.86+.14*sin(uTime*(1.+2.*h.z)+h.y*40.); vec3 e2=min(fract(rd*M),1.-fract(rd*M)); ok*=smoothstep(0.,.16,min(e2.x,min(e2.y,e2.z))); vec3 s=vec3(v*(k==0?1.5:k==1?.75:.26+.3*h.y));
    if(k==0){ vec3 u=normalize(cross(o,vec3(.3,1.,.2))), w=cross(o,u); float an=atan(dot(rd,w),dot(rd,u)); s+=pow(abs(cos(an*3.)),30.)*exp(-r/(R*2.7))*.34+exp(-r/(R*3.4))*.055; }
    c+=s*mix(vec3(.74,.86,1.),vec3(1.,.93,.82),step(.7,h.z))*tw*ok; }
  return c; }
`;

export function makeSky(scene, clouds) {
  const g = new THREE.SphereGeometry(1, 48, 32);
  const m = mat({
    uniforms: { uPano: { value: clouds } },
    vs: /* glsl */ `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fs: /* glsl */ `${HEAD}${LIGHT}${SKY_FN}${PANO}${RIDGES}${STARS}${OUTSIDE}${LIGHTS}
      uniform sampler2D uPano; varying vec3 vD;
      void main(){
        vec3 rd=normalize(vD); vec3 c=skyBase(rd); float sd=max(dot(rd,uSun),0.); float up=max(rd.y,0.), spx=length(fwidth(vD));
        // outside the world there is nothing but night, above and below
        if(uNight.w>.999){ gl_FragColor=vec4(outside(rd,spx),1.); return; }
        if(uYear.x>.5&&uMood.y>.01&&rd.y>-.05) c+=vault(rd,uAxis,uNight.z,uNight.y,spx)*uMood.y*mix(1.5,.9,uFold.w*uFoldA.w);
        // stars and curtains of light, once the winter is back
        if(uMood.y>.01&&rd.y>0.&&uYear.x<.5&&uNight.w<=0.){
          vec3 q=rd*170.; vec3 h=h33(floor(q)); float s=step(.986,h.x)*smoothstep(.45,.0,length(fract(q)-.5)); c+=vec3(.8,.9,1.)*s*uMood.y*(.6+.4*sin(uTime*3.+h.y*40.))*smoothstep(.0,.3,rd.y);
          c+=curtains(rd)*uMood.y*.62*smoothstep(.02,.16,rd.y);
        }
        float disc=smoothstep(.99984,.99991,sd), in_=uFold.w*uFoldA.w; if(uYear.x>.5) disc=smoothstep(.99955,.99968,sd)*(1.-.55*in_);
        c+=uSunCol*disc*14.*(1.-uMood.y);
        // by night the same light comes from the moon
        if(uMood.y>.01&&sd>.99){ vec3 mx=normalize(cross(uSun,vec3(0.,1.,0.))), my=cross(mx,uSun); vec2 mp=vec2(dot(rd,mx),dot(rd,my))/.036; float r2=dot(mp,mp);
          float seas=smoothstep(-.25,.45,nz(mp*1.7+4.)*.7+nz(mp*4.3+9.)*.38), pits=nz(mp*9.+2.)*.5+.5; vec3 mc=mix(vec3(.52,.60,.78),vec3(1.,.99,.94),seas*(.8+.2*pits))*(.62+.38*sqrt(max(0.,1.-r2)));
          c=mix(c,mc*1.08,smoothstep(1.,.955,r2)*uMood.y); }
        // high thin streaks
        if(rd.y>.05){ vec2 p=rd.xz/(rd.y+.22)*1.3+vec2(uTime*.0016,uTime*.0009); vec2 w=vec2(nz(p*.7),nz(p*.7+9.))*.6; float d=smoothstep(.05,.95,fbm(p*vec2(.8,2.3)+w)+.08); c=mix(c,mix(uCloudLit*.62+uSkyB*.25,uSkyW*2.2,pow(sd,4.)*(1.-.8*in_)),d*.34*(1.-.5*in_)*smoothstep(.06,.4,rd.y)*(1.-uMood.y*.6)); }
        vec4 k=texture2D(uPano,pano(rd)); float li=k.r*k.r;
        float ph=1.+(2.6*pow(sd,9.)+.9*pow(sd,3.))*(1.-.90*in_); // through the star one sees the sky, not its glare
        vec3 cc=uCloudLit*li*ph+uCloudDark*(k.g*.92+.10); cc+=uSkyW*pow(sd,5.)*(1.-k.b)*k.b*3.5*(1.-.8*in_);
        cc=mix(cc,haze(rd),(1.-exp(-k.a*3.3))*.80); c=mix(c,cc,k.b*(1.-.35*uMood.y)*(1.-.45*in_));
        // far ranges
        float az=atan(rd.x,-rd.z); float e0=.052+.105*crests(az,3.1,2.)*(.75+.35*around(az,1.3,8.)), e1=.030+.092*crests(az,4.3,11.);
        vec3 hz=haze(normalize(vec3(rd.x,.04,rd.z))); float px=fwidth(rd.y)*1.2;
        float f0=smoothstep(e0+px,e0-px,rd.y), f1=smoothstep(e1+px,e1-px,rd.y);
        vec3 snowy=uCloudLit*.40+uZen*.35; c=mix(c,mix(snowy*(.72+.5*around(az,40.,rd.y*50.)),hz,.80),f0*.95); c=mix(c,mix(snowy*.6*(.7+.6*around(az,60.,rd.y*70.+5.)),hz,.62),f1*.95);
        c=mix(c,hz,exp(-max(rd.y,0.)*26.)*.92);
        if(uNight.w>0.) c=mix(c,outside(rd,spx),uNight.w);
        if(in_>0.){ float g=max(c.r,max(c.g,c.b))*uMood.x; c*=mix(1.,min(1.,.94/max(g,1e-3)),in_); } // framed by the dark roof it must not burn out: its six points stay sharp
        gl_FragColor=vec4(c,1.);
      }`,
    side: THREE.BackSide, depthWrite: false,
    extra: { depthFunc: THREE.LessEqualDepth },
  });
  const s = new THREE.Mesh(g, m);
  s.frustumCulled = false;
  s.renderOrder = 50; // after everything solid: only the open sky is shaded
  scene.add(s);
  return s;
}

// Moods of the light. Everything the sky and the sun do is one of these, or a blend of two.
const C = (r, g, b, k = 1) => new THREE.Color(r * k, g * k, b * k);
export const MOODS = {
  gold: {
    sun: C(1.0, 0.68, 0.36, 3.9), zen: C(0.30, 0.47, 1.0, 0.86), bounce: C(0.62, 0.60, 0.80, 0.46), glow: C(1.0, 0.55, 0.26, 0.46),
    fog: C(0.33, 0.50, 0.92, 0.86), fogSun: C(1.0, 0.60, 0.28, 1.75), A: C(0.030, 0.135, 0.46, 1.6), B: C(0.125, 0.40, 0.86, 1.6), Cc: C(0.62, 0.76, 0.95, 1.55), W: C(1.0, 0.56, 0.24, 2.0),
    cl: C(1.0, 0.84, 0.66, 2.1), cd: C(0.30, 0.38, 0.72, 1.05), dens: 0.0017, star: 0, exp: 0.5, warm: 0,
  },
  ember: {
    sun: C(1.0, 0.42, 0.16, 2.7), zen: C(0.42, 0.24, 0.50, 0.55), bounce: C(0.60, 0.30, 0.30, 0.34), glow: C(1.0, 0.32, 0.12, 0.55),
    fog: C(0.42, 0.20, 0.30, 0.72), fogSun: C(1.0, 0.36, 0.13, 0.63), A: C(0.10, 0.05, 0.17, 0.8), B: C(0.34, 0.12, 0.23, 0.9), Cc: C(0.80, 0.30, 0.20, 0.95), W: C(1.0, 0.34, 0.12, 0.75),
    cl: C(1.0, 0.45, 0.27, 0.92), cd: C(0.17, 0.09, 0.17, 0.8), dens: 0.0036, star: 0, exp: 0.95, warm: 1,
  },
  night: {
    sun: C(0.62, 0.72, 1.0, 1.15), zen: C(0.16, 0.30, 0.62, 0.62), bounce: C(0.26, 0.36, 0.60, 0.30), glow: C(0.16, 0.62, 0.52, 0.20),
    fog: C(0.10, 0.19, 0.38, 0.72), fogSun: C(0.34, 0.50, 0.78, 0.42), A: C(0.012, 0.035, 0.11, 1), B: C(0.035, 0.10, 0.24, 1), Cc: C(0.13, 0.27, 0.42, 0.72), W: C(0.45, 0.62, 0.85, 0.20),
    cl: C(0.40, 0.55, 0.80, 0.55), cd: C(0.06, 0.10, 0.20, 0.8), dens: 0.0018, star: 1, exp: 1.0, warm: -1,
  },
};

// Five winters in three seconds (winters.js): what a day looks like while the sun races, the noon that stands still, the night
// outside the world, and the clear cold morning after it. None of them is far from the next: nothing may flicker.
Object.assign(MOODS, {
  dawn: {
    sun: C(1.0, 0.58, 0.36, 3.0), zen: C(0.38, 0.50, 0.90, 0.86), bounce: C(0.58, 0.58, 0.68, 0.50), glow: C(1.0, 0.60, 0.34, 0.34),
    fog: C(0.38, 0.50, 0.72, 0.72), fogSun: C(0.86, 0.74, 0.50, 0.55), A: C(0.04, 0.15, 0.36, 1.2), B: C(0.20, 0.38, 0.62, 1.2), Cc: C(0.98, 0.78, 0.46, 1.0), W: C(1.0, 0.78, 0.36, 0.9),
    cl: C(1.0, 0.82, 0.52, 1.4), cd: C(0.20, 0.33, 0.52, 0.9), dens: 0.0016, star: 0, exp: 0.84, warm: 0,
  },
  day: {
    sun: C(1.0, 0.92, 0.78, 2.5), zen: C(0.40, 0.60, 1.0, 0.92), bounce: C(0.70, 0.76, 0.84, 0.52), glow: C(1.0, 0.86, 0.66, 0.20),
    fog: C(0.46, 0.62, 0.90, 0.84), fogSun: C(1.0, 0.88, 0.70, 1.2), A: C(0.045, 0.20, 0.62, 1.5), B: C(0.17, 0.46, 0.92, 1.5), Cc: C(0.62, 0.80, 0.98, 1.4), W: C(1.0, 0.86, 0.62, 1.2),
    cl: C(1.0, 0.97, 0.92, 2.2), cd: C(0.42, 0.52, 0.76, 1.1), dens: 0.0012, star: 0, exp: 0.5, warm: 0,
  },
  late: {
    sun: C(1.0, 0.68, 0.36, 3.5), zen: C(0.34, 0.50, 0.96, 0.84), bounce: C(0.66, 0.62, 0.60, 0.46), glow: C(1.0, 0.62, 0.28, 0.40),
    fog: C(0.42, 0.52, 0.72, 0.78), fogSun: C(1.0, 0.68, 0.32, 1.5), A: C(0.03, 0.15, 0.44, 1.5), B: C(0.18, 0.40, 0.74, 1.4), Cc: C(0.92, 0.76, 0.50, 1.2), W: C(1.0, 0.74, 0.34, 1.7),
    cl: C(1.0, 0.84, 0.52, 2.0), cd: C(0.26, 0.40, 0.62, 1.0), dens: 0.0015, star: 0, exp: 0.54, warm: 0,
  },
  dusk: {
    sun: C(1.0, 0.50, 0.20, 2.8), zen: C(0.26, 0.43, 0.86, 0.86), bounce: C(0.38, 0.45, 0.62, 0.50), glow: C(1.0, 0.52, 0.20, 0.34),
    fog: C(0.20, 0.33, 0.56, 0.66), fogSun: C(0.80, 0.64, 0.36, 0.42), A: C(0.012, 0.085, 0.23, 1.1), B: C(0.07, 0.22, 0.42, 1.1), Cc: C(0.82, 0.56, 0.24, 0.95), W: C(1.0, 0.74, 0.22, 0.6),
    cl: C(1.0, 0.72, 0.30, 1.1), cd: C(0.09, 0.20, 0.35, 0.8), dens: 0.0017, star: 0, exp: 0.98, warm: 0,
  },
  blue: {
    sun: C(0.52, 0.72, 1.0, 1.25), zen: C(0.13, 0.27, 0.74, 0.60), bounce: C(0.18, 0.30, 0.60, 0.32), glow: C(0.30, 0.50, 0.80, 0.12),
    fog: C(0.10, 0.19, 0.42, 0.62), fogSun: C(0.34, 0.50, 0.80, 0.46), A: C(0.010, 0.030, 0.11, 1), B: C(0.030, 0.085, 0.24, 1), Cc: C(0.10, 0.22, 0.42, 0.62), W: C(0.45, 0.62, 0.90, 0.22),
    cl: C(0.40, 0.55, 0.85, 0.5), cd: C(0.05, 0.09, 0.20, 0.7), dens: 0.0014, star: 1, exp: 1.0, warm: 0,
  },
  noon: {
    sun: C(1.0, 0.95, 0.88, 2.6), zen: C(0.52, 0.71, 1.0, 0.80), bounce: C(0.50, 0.66, 0.94, 0.52), glow: C(1.0, 0.95, 0.88, 0.42),
    fog: C(0.50, 0.66, 0.92, 0.84), fogSun: C(0.92, 0.94, 0.95, 1.0), A: C(0.035, 0.16, 0.52, 1.4), B: C(0.12, 0.38, 0.84, 1.4), Cc: C(0.62, 0.80, 0.98, 1.3), W: C(1.0, 0.98, 0.94, 0.9),
    cl: C(1.0, 0.99, 0.98, 1.8), cd: C(0.66, 0.74, 0.88, 1.2), dens: 0.0011, star: 0, exp: 0.60, warm: 0,
  },
  void: {
    sun: C(0, 0, 0), zen: C(0.10, 0.15, 0.30, 0.13), bounce: C(0.10, 0.15, 0.28, 0.08), glow: C(0, 0, 0),
    fog: C(0.0035, 0.0055, 0.012), fogSun: C(0.0035, 0.0055, 0.012), A: C(0.0025, 0.0040, 0.0095), B: C(0.0035, 0.0055, 0.012), Cc: C(0.0045, 0.0070, 0.015), W: C(0, 0, 0),
    cl: C(0, 0, 0), cd: C(0, 0, 0), dens: 0.0004, star: 1, exp: 1.0, warm: 0,
  },
  morning: {
    sun: C(1.0, 0.86, 0.68, 3.6), zen: C(0.40, 0.58, 1.0, 0.90), bounce: C(0.66, 0.70, 0.84, 0.48), glow: C(1.0, 0.72, 0.50, 0.26),
    fog: C(0.50, 0.63, 0.90, 0.84), fogSun: C(1.0, 0.80, 0.60, 1.3), A: C(0.045, 0.17, 0.52, 1.5), B: C(0.20, 0.44, 0.86, 1.5), Cc: C(0.74, 0.82, 0.96, 1.4), W: C(1.0, 0.74, 0.50, 1.4),
    cl: C(1.0, 0.92, 0.84, 2.0), cd: C(0.38, 0.46, 0.74, 1.05), dens: 0.0013, star: 0, exp: 0.52, warm: 0,
  },
});

export function setMood(a, b = a, t = 0) {
  const A = MOODS[a], B = MOODS[b], k = (u, key) => u.value.copy(A[key]).lerp(B[key], t);
  k(U.uSunCol, 'sun'); k(U.uZen, 'zen'); k(U.uBounce, 'bounce'); k(U.uGlow, 'glow'); k(U.uFogCol, 'fog'); k(U.uFogSun, 'fogSun');
  k(U.uSkyA, 'A'); k(U.uSkyB, 'B'); k(U.uSkyC, 'Cc'); k(U.uSkyW, 'W'); k(U.uCloudLit, 'cl'); k(U.uCloudDark, 'cd');
  const m = (key) => A[key] + (B[key] - A[key]) * t;
  U.uFog.value.x = m('dens');
  U.uMood.value.set(m('exp'), m('star'), m('warm'), 0);
}
