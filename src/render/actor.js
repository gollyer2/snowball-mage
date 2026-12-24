// A figure with bones, lit by the same sun, snow and lamps as everything else in the valley.
// The mage, the cinderlings and the boss are all drawn by this.
import * as THREE from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HEAD, ICE, LIGHT, mat, SEE, SNOW, TILES } from './glsl.js';

// What sets one figure apart from the next: how frosted, how hot, a flash when hit, how solid; and how much of it has
// turned to powder, with the way that is blown.
export const look = () => ({ uLook: { value: new THREE.Vector4(0, 0, 0, 1) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSeed: { value: 0 }, uGone: { value: new THREE.Vector4(0, 0, 0, 0) }, uPull: { value: new THREE.Vector4(0, 0, 0, 0) }, uReach: { value: 3 } });

const VS = /* glsl */ `${HEAD}
  #include <skinning_pars_vertex>
  uniform vec4 uGone, uPull; uniform float uReach; varying vec3 vP, vN, vR; varying vec2 vU;
  #ifdef FROST
  varying vec3 vO;
  #endif
  #ifdef CAP
  attribute vec4 aCap; uniform vec4 uCap; varying float vH; varying vec4 vS;
  #ifdef HOT
  uniform float uAge;
  #endif
  #endif
  void main(){
    #include <skinbase_vertex>
    vec3 objectNormal=normal; vec3 transformed=position; vR=position; vU=uv;
    #ifdef FROST
    vO=normal;
    #endif
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    vec4 w=modelMatrix*vec4(transformed,1.); vN=normalize(mat3(modelMatrix)*objectNormal);
    if(uGone.x>0.){ float k=uGone.x*uGone.x, n=nz(position.xy*5.+position.z*3.)*.5+.5; w.xyz+=uGone.yzw*k*(.12+1.25*n*n)+vN*k*.10*n; w.y+=k*.10*(n-.3); }
    // A black hole has hold of it (uPull: where, and how hard): what is near it is drawn out towards it, and round.
    if(uPull.w>0.){ vec3 o=w.xyz-uPull.xyz; float e=uPull.w*exp(-dot(o,o)/(uReach*uReach)), a=e*.9, c=cos(a), s=sin(a); o.xz=mat2(c,s,-s,c)*o.xz; w.xyz=uPull.xyz+o*(1.-e); }
    #ifdef CAP
    // Snow lies on top. uCap: how far it has come (0…1), how thick it gets, in metres.
    vec3 sm=aCap.xyz; vH=0.;
    #ifdef USE_SKINNING
    sm=(skinMatrix*vec4(sm,0.)).xyz;
    #endif
    sm=normalize(mat3(modelMatrix)*sm+vec3(0.,1e-5,0.)); vS=vec4(sm,aCap.w);
    #ifdef HOT
    #define CAPK max(uCap.x,uAge*.66)
    #else
    #define CAPK uCap.x
    #endif
    if(CAPK>0.){ float q=nz(w.xz*.62+w.y*.2)*.5+nz(w.xz*1.9-w.y*.6)*.25, up=smoothstep(.20,.78,sm.y+q*.14); vH=up*aCap.w*smoothstep(0.,1.,CAPK*1.7-.7*(.5+q))*uCap.y*(.84+.42*q); w.xyz+=vec3(0.,vH,0.)+sm*vH*.20; }
    #endif
    vP=w.xyz;
    gl_Position=projectionMatrix*viewMatrix*w; }`;

// The edge along which a body turns to snow, or back.
const GONE = /* glsl */ `uniform vec4 uGone;
  float gone(vec3 r){ if(uGone.x<=.001) return 0.; float q=nz(r.xy*7.+r.z*5.)*.34+nz(r.zy*19.+r.x*11.)*.20+nz(r.xz*43.+r.y*29.)*.08+.5; float e=uGone.x*1.2-.08-q; if(e>0.) discard; return smoothstep(-.24,0.,e); }`;

// Frozen over: clear ice on everything, and on the ice ferns of rime that grow in the order tools/frost.py found (red of
// the picture), out of the seams and from above first. They lie on by the shape at rest, so they move with the iron.
const FROST = /* glsl */ `${ICE}
  uniform highp sampler2DArray uTileN, uTileC; uniform float uSize; varying vec3 vO;
  float ferns=0., film=0., crack=0., milk=0.; vec3 relief=vec3(0.);
  #define big clamp(uSize*.29,.2,1.)
  void side(vec2 q, vec2 gx, vec2 gy, float w, float go, vec3 U, vec3 W){
    vec4 n=textureGrad(uTileN,vec3(q,${TILES.indexOf('frost')}.),gx,gy); vec3 c=textureGrad(uTileC,vec3(q,${TILES.indexOf('frost')}.),gx,gy).rgb; vec2 t=n.rg*2.-1.;
    float on=w*smoothstep(0.,.09,go-c.r*.92); ferns+=on*n.b; milk+=on*c.g; relief+=on*(U*t.x+W*t.y); crack+=w*c.b; }
  void freeze(float k, float ao, float up){
    vec3 o=abs(vO); o*=o; o*=o; o/=o.x+o.y+o.z; vec3 q=vR/uSize, gx=dFdx(q), gy=dFdy(q); float go=k*1.10+(1.-ao)*.10*k+up*.06*k;
    if(o.x>.04) side(q.zy,gx.zy,gy.zy,o.x,go,vec3(0.,0.,1.),vec3(0.,1.,0.));
    if(o.y>.04) side(q.xz+.37,gx.xz,gy.xz,o.y,go,vec3(1.,0.,0.),vec3(0.,0.,1.));
    if(o.z>.04) side(q.xy+.71,gx.xy,gy.xy,o.z,go,vec3(1.,0.,0.),vec3(0.,1.,0.));
    film=smoothstep(0.,.45,k+(ferns-.4)*.3*k); }
`;

const FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}${GONE}
  varying vec3 vP, vN, vR; varying vec2 vU;
  #ifdef SEE
  ${SEE}
  #endif
  #ifdef FROST
  ${FROST}
  #endif
  // Places where the iron glows (uHot: where, and how hard; over 1: a wide one).
  #ifdef HOT
  uniform float uAge;
  uniform vec4 uHot[HOT];
  #endif
  // A piece of a broken one: inside (1) or right in the break (.6) · how hot still · how cold · how close to a break
  #ifdef CAP
  uniform vec4 uCap; varying float vH; varying vec4 vS;
  #endif
  #ifdef WRECK
  varying vec4 vW;
  #define LOOK vec4(vW.z,0.,0.,1.)
  #else
  #define LOOK uLook
  #endif
  uniform sampler2D uMap, uNor, uOrm, uEmi; uniform vec4 uLook; uniform vec3 uTint, uBase, uEmC; uniform vec2 uRM; uniform float uSeed, uCoat; uniform vec2 uWarm; uniform vec3 uKind;
  vec3 bent(vec3 N, vec3 P, vec2 uv, vec3 n){
    vec3 p1=dFdx(P), p2=dFdy(P); vec2 u1=dFdx(uv), u2=dFdy(uv); vec3 a=cross(p2,N), b=cross(N,p1); vec3 T=a*u1.x+b*u2.x, B=a*u1.y+b*u2.y;
    float m=max(dot(T,T),dot(B,B)); if(m<1e-20) return N; float k=inversesqrt(m); return normalize(T*k*n.x+B*k*n.y+N*n.z); }
  void main(){
    #ifdef SEE
    see(vP,vec3(1.),smoothstep(.9,3.4,distance(vP,uCam)));
    #endif
    if(LOOK.w<.999){ float d=h21(floor(gl_FragCoord.xy)); if(d>LOOK.w) discard; }
    float ed=gone(vR); vec3 V=normalize(uCam-vP), N0=normalize(vN); if(!gl_FrontFacing) N0=-N0;
    vec3 al=texture2D(uMap,vU).rgb*uBase*uTint, orm=texture2D(uOrm,vU).rgb*vec3(1.,uRM), N=N0;
    #ifdef WRECK
    if(vW.x>.1){ float q=nz(vR.xy*37.+vR.z*29.)*.5+.5; al=mix(vec3(.016,.015,.017),vec3(.085,.075,.070),q*(vW.x<.8?1.:.45)); orm=vec3(1.,.74,.50); } orm.y=max(orm.y,.46);
    #endif
    #ifdef BUMP
    vec3 n=texture2D(uNor,vU).xyz*2.-1.; n.xy*=uKind.x; n.y=-n.y;
    #ifdef WRECK
    n.xy*=1.-min(1.,vW.x*2.);
    #endif
    N=bent(N0,vP,vU,n); // texture rows run downwards, green points up

    #endif
    float rough=clamp(orm.g,.06,1.), metal=orm.b, ao=orm.r, rime=0.; vec3 inner=vec3(0.), Ni=N0;
    #ifdef HOT
    // Years out of doors: first the paint blisters and comes off in flakes, then rust eats pits into the iron and runs down from every seam, and the brass goes green.
    float old=uAge, ice0=LOOK.x, worn0=0.; if(old>0.){ float a1=nz(vR.xy*2.1+vR.z*1.7), a2=nz(vR.zy*6.3-vR.x*5.1), a3=nz(vR.xz*19.+vR.y*17.), a4=nz(vR.xy*53.-vR.z*47.), side=abs(N0.x)>abs(N0.z)?vR.z:vR.x;
      float run=smoothstep(.05,.75,nz(vec2(side*7.3+a2*.12,vR.y*.42+1.))*.8+nz(vec2(side*17.,vR.y*.9))*.45)*(1.-abs(N0.y)), low=smoothstep(4.5,.5,vR.y), seam=1.-smoothstep(.45,.95,ao);
      float brass=smoothstep(.10,.24,al.r-al.b)*smoothstep(.35,.6,metal), eat=a1*.42+a2*.30+a3*.17+a4*.10+seam*.55+low*.22+run*.45, th=mix(1.25,.10,smoothstep(0.,.9,old)), iron=smoothstep(.10,.40,metal), flake=smoothstep(th-.02,th+.07,eat)*iron, rim2=iron*smoothstep(th-.16,th-.02,eat)*(1.-flake), pit=smoothstep(.10,.95,a3*.75+a4*.35+a2*.4)*flake;
      vec3 rust=mix(vec3(.200,.062,.018),vec3(.52,.205,.052),sat(.5+a2*.55+a3*.45)); rust=mix(rust,vec3(.095,.036,.018),pit*.70); vec3 streak=vec3(.34,.125,.035);
      al=mix(al,al*vec3(.72,.60,.42)*mix(1.,.55,sat(run+seam)),old*(1.-iron)*.8); vec3 worn=mix(al,al*vec3(.80,.84,.86)+vec3(.030,.034,.034),old*.8); worn=mix(worn,worn*.45+streak*.62,run*old*.75); worn=mix(worn,vec3(.50,.52,.52)*(.7+.3*a4),rim2*.55); worn=mix(worn,rust,flake);
      vec3 green=mix(vec3(.105,.235,.185),vec3(.300,.520,.430),sat(.45+a2*.5+a3*.4)); vec3 bz=mix(al*vec3(.52,.44,.40),green,smoothstep(.85,.15,ao*.55+a1*.25+a3*.2-old*.55+.15));
      al=mix(worn,mix(al,bz,smoothstep(.08,.75,old)),brass); float dull=max(flake,brass*old*.85); worn0=flake; rough=mix(max(rough,.35*old),.93,dull); metal*=1.-dull*.92; ao*=1.-pit*.45; N=normalize(N+(vec3(a3,a4,a2)*.30+vec3(a4,a3,a4)*.22)*flake*.9); }
    // and every winter the frost climbs higher on him
    ice0=max(LOOK.x,min(1.,old*1.25)*smoothstep(-.10,.55,old*1.45-vR.y*.115+nz(vR.xz*1.3+vR.y*.4)*.13)*mix(.80,.36+.22*nz(vR.xy*.9+vR.z*.8),smoothstep(1.2,4.2,vR.y))*(1.-.55*worn0));
    #define ICED ice0
    #else
    #define ICED LOOK.x
    #endif
    #ifdef FROST
    if(ICED>.001){ freeze(ICED,ao,N0.y); float top=smoothstep(mix(.10,-.35,big),.80,N0.y); rime=clamp(smoothstep(.34,1.,ferns)*.82+top*ICED*(.25+.6*ferns),0.,.94);
      vec3 p1=dFdx(vP), p2=dFdy(vP), r1=cross(p2,N0), r2=cross(N0,p1); float de=dot(p1,r1); vec3 g=sign(de)*(dot(relief,dFdx(vR))*r1+dot(relief,dFdy(vR))*r2); vec3 Nr=normalize(abs(de)*N0+g*.85+1e-12*N0);
      vec4 wa=nz4(vR.xy*(9./uSize)+vR.z*(7./uSize)); Ni=normalize(N0+wa.xyz*.16+(Nr-N0)*.35);
      al=mix(al*mix(vec3(1.),vec3(.55,.70,.80),film),vec3(.34,.42,.58),film*(.34+.34*milk)); al=mix(al,mix(vec3(.66,.74,.90),vec3(.80,.87,.98),big),rime); rough=mix(mix(rough,.52,film),.94,rime); metal*=1.-max(film*.6,rime); ao=mix(ao,1.,rime*.35); N=normalize(mix(mix(N,N0,film*.5),Nr,max(rime,film*.3))); inner=vec3(.30,.55,.95)*rime; }
    #endif
    float sh=sunAt(vP,N0);
    // Cloth and wool let some of the sun through and carry a soft bright edge.
    float soft=(1.-metal)*smoothstep(.45,.8,rough);
    vec3 c=lit(al,N,V,vP,rough,metal,ao,sh,mix(.22*soft,.38,rime),mix(al*vec3(1.1,.75,.6)*soft,inner,rime));
    float nv=sat(dot(N,V)); c+=al*skyLight(N)*pow(1.-nv,3.)*soft*.55*ao;
    #ifdef EMIT
    vec3 em=texture2D(uEmi,vU).rgb*uEmC; float fl=.82+.18*sin(uTime*11.+uSeed*9.+vR.y*2.)*sin(uTime*7.3+vR.x*3.); 
    #ifdef FROST
    em*=1.-film*.88;
    #endif
    #ifdef WRECK
    // Where it broke the iron still glows, white at first, and goes out from the thin edges inwards.
    if(vW.y>.004){ float q=nz(vR.xy*21.+vR.z*17.)*.5+.5, sc=nz(vR.xz*47.-vR.y*39.)*.5+.5, h=sat(vW.y*(1.02+.42*vW.w)-.16-.30*q*(1.3-vW.w)-.34*smoothstep(.42,.70,sc)*(1.-.7*vW.w)); em*=(1.-min(1.,vW.x*2.))*vW.y; c+=vec3(1.,.09+.50*h*h,.010+.22*h*h*h)*h*h*(.9+3.6*h*h); } else em=vec3(0.);
    #endif
    #ifdef HOT
    em=mix(em,vec3(dot(em,vec3(.5,.35,.15)))*vec3(1.,.17,.03)*.10,smoothstep(.05,.85,uAge));
    #endif
    c+=em*uKind.y*fl*max(0.,1.+LOOK.y*2.5);
    #endif
    #ifdef FROST
    // The ice on top of it: what lies below is dyed by it, the sky stands in it, a low sun shines through, thin white cracks.
    if(film>.001){ float ni=sat(dot(Ni,V)), F=.05+.95*pow(1.-ni,5.), thru=pow(sat(dot(-V,uSun)*.5+.5),5.); vec3 R=reflect(-V,Ni), sky=skyLight(vec3(0.,1.,0.)), day=sky*.45+uSunCol*(.10+.60*sh*sat(dot(N0,uSun)*.7+.4)+.35*thru*sh);
      float lum=dot(day,vec3(.3,.45,.25)); vec3 ic=c*mix(vec3(.74,.88,1.),vec3(.50,.76,1.),big)+vec3(.030,.135,.27)*lum*mix(1.,.65,ao)*(1.+1.3*big)+vec3(.62,.80,.95)*lum*(crack*.5+pow(1.-ni,3.)*(.18+.5*thru)); ic=mix(ic,around(R),F*ao)+uSunCol*sh*(pow(sat(dot(R,uSun)),420.)*9.+pow(sat(dot(R,uSun)),34.)*.13);
      c=mix(c,ic,film*(1.-rime)); if(rime>0.) c+=uSunCol*glint(vP,V,length(vP-uCam))*rime*sh*1.6; }
    #endif
    // Snow on it: what has settled on the upper sides, a coat, and the edge along which it turns to powder. All of it is lit in one go.
    float hk=0.;
    #ifdef HOT
    { float q=nz(vR.xy*1.7+vR.z*1.3)*.5+.5, q2=nz(vR.zy*5.1-vR.x*4.3)*.5+.5; for(int i=0;i<HOT;i++) if(uHot[i].w>0.){ float b=step(1.,uHot[i].w), d=distance(vP,uHot[i].xyz)/mix(1.35,2.5,b); hk=max(hk,(uHot[i].w-b)*(1.-smoothstep(.12,1.,d+(q-.5)*.55+(q2-.5)*.3))); }
      if(hk>.003){ c*=1.-.75*min(1.,hk*1.6); float h=hk*(.90+.10*sin(uTime*6.+vR.y*3.+q*5.)); c+=vec3(1.,.09+.50*h*h,.010+.22*h*h*h)*h*h*(1.1+4.4*h*h); } }
    #endif
    float st=0., sa=ao, ss=sh, sg=.4; vec3 Ns=N0, sc=vec3(.88,.92,.98);
    if(uKind.z>0.){ float t=smoothstep(.62,.86,N.y+nz(vR.xz*9.)*.12), kz=uKind.z+LOOK.x*.30; if(kz<.999) t*=smoothstep(1.02-kz,1.30-kz,nz(vR.xz*7.+vR.y*5.)*.32+nz(vR.xz*19.-vR.y*13.)*.18+.5)*.95; st=t; Ns=normalize(mix(N,N0,.6)); }
    #ifdef CAP
    // What falls on him once he lies still is as thick as it looks, round at its edge, and darkens the iron along it a little.
    #ifdef HOT
    #define CAPK max(uCap.x,uAge*.66)
    #else
    #define CAPK uCap.x
    #endif
    if(CAPK>0.&&vS.y>0.){ vec3 o=vP-vec3(0.,vH,0.), S=normalize(vS.xyz); vec4 b=nz4(vP.xz*1.9+vP.y*.7), b2=nz4(vP.xz*7.3-vP.y*2.1); float q=nz(o.xz*.62+o.y*.2)*.5+nz(o.xz*1.9-o.y*.6)*.25;
      float e=smoothstep(.20,.78,S.y+q*.14)*vS.w*smoothstep(0.,1.,CAPK*1.7-.7*(.5+q)), t=smoothstep(.09,.17,e+b2.x*.035); c*=1.-.42*smoothstep(0.,.09,e)*(1.-t);
      Ns=normalize(mix(Ns,normalize(S+vec3(0.,.30+.5*e,0.)+b.yxz*.13+b2.yxz*.06),t)); sa=mix(sa,mix(.70,1.,smoothstep(.12,.55,e)),t); st=max(st,t); }
    #endif
    #ifdef COAT
    // Warmth out of the chest, wave after wave, along the seams first.
    if(uWarm.x>0.){ vec3 q=vR-vec3(0.,1.10,.12); float d=length(q*vec3(1.,.82,1.)), w=exp(-pow((d-uWarm.y)/.12,2.)), e=exp(-d*d*16.), s=1.-smoothstep(.35,.9,ao); c+=vec3(1.,.34,.06)*uWarm.x*(w*(.55+2.4*s)+e*1.1*exp(-uWarm.y*2.2)); }
    // A coat of snow: thick on hat, shoulders and hem, in patches with a rounded edge everywhere else, and none in the face.
    if(uCoat>0.){ float m=N0.y*.40+nz(vR.xy*4.3+vR.z*3.1)*.30+nz(vR.zy*11.-vR.x*9.)*.14+nz(vR.xz*31.+vR.y*23.)*.05+.20*smoothstep(1.02,1.30,vR.y)+.17*smoothstep(.55,.12,vR.y), th=mix(1.05,.235,uCoat);
      m-=2.*smoothstep(.04,.12,vR.z)*smoothstep(1.27,1.33,vR.y)*smoothstep(1.66,1.60,vR.y)+.22*smoothstep(1.28,1.34,vR.y)*smoothstep(1.64,1.58,vR.y); float t=smoothstep(th,th+.045,m), h=smoothstep(th,th+.30,m)*.030+nz(vR.xy*37.+vR.z*29.)*.0022+nz(vR.zy*83.-vR.x*61.)*.0009;
      if(t>.004){ vec3 p1=dFdx(vP), p2=dFdy(vP), r1=cross(p2,N0), r2=cross(N0,p1); float de=dot(p1,r1); vec3 g=sign(de)*(dFdx(h)*r1+dFdy(h)*r2), Nc=normalize(abs(de)*N0-g*.8); if(dot(Nc,V)<0.02) Nc=normalize(Nc+V*.3);
        c*=mix(1.,.72,smoothstep(th-.10,th,m)*(1.-t)); Ns=normalize(mix(Ns,Nc,t)); sa=mix(sa,mix(.66,1.,smoothstep(th,th+.22,m)),t); sc=mix(sc,vec3(.80,.86,.95),t); sg=mix(sg,.7,t); st=max(st,t); } }
    #endif
    if(ed>0.){ float t=sat(ed*1.5); Ns=normalize(mix(Ns,N0,t)); sa=mix(sa,1.,t); ss=max(sh,.4*t); sg=mix(sg,.8,t); st=max(st,t); }
    st*=1.-min(1.,hk*2.); if(st>.004) c=mix(c,snowLit(sc,Ns,V,vP,sa,ss,sg),st);
    if(ed>0.) c+=vec3(.35,.62,.95)*pow(ed,3.)*1.3*sat(ed*1.5);
    c+=vec3(1.4,1.15,.9)*LOOK.z*(.4+1.4*pow(1.-nv,2.));
    gl_FragColor=vec4(fogged(c,vP),1.);
    #ifdef SEE
    gl_FragColor.a=thin;
    #endif
  }`;

export const FIGURE = { VS, FS }; // for whoever wears something of the figure's

// The fire behind the door and in the eyes.
const FIRE = /* glsl */ `${HEAD}${LIGHT}
  #ifdef SEE
  ${SEE}
  #endif
  uniform vec4 uLook; uniform float uSeed; uniform vec3 uKind; varying vec3 vP, vN, vR; varying vec2 vU;
  #ifdef HOT
  uniform float uAge;
  #endif
  void main(){
    #ifdef SEE
    see(vP,vec3(1.),smoothstep(.9,3.4,distance(vP,uCam)));
    #endif
    vec2 u=vU; float t=uTime*1.7+uSeed*7.; float a=nz(u*vec2(7.,5.)-vec2(0.,t*2.))*.5+.5, b=nz(u*vec2(17.,11.)-vec2(sin(t)*.4,t*4.))*.5+.5;
    float f=a*.62+b*.38; float h=clamp(f*1.5+.35-u.y*.35,0.,1.); vec3 c=mix(vec3(1.,.10,.0),mix(vec3(1.,.42,.06),vec3(1.,.90,.52),smoothstep(.62,1.,h)),smoothstep(.15,.62,h))*(1.2+h*h*7.)*uKind.y;
    #ifdef HOT
    { float s=smoothstep(.42,.80,nz(u*vec2(13.,9.)+3.)*.5+.5+.12*sin(t*.35+u.x*9.)); c=mix(c,vec3(.018,.014,.015)+vec3(1.,.13,.015)*s*(.30+.12*sin(t*.4)),smoothstep(.05,.8,uAge)); } // ash, and a few coals that are not quite out
    #endif
    c=mix(c,vec3(.012,.055,.10)*(.4+2.2*f*f),min(1.,uLook.x*1.15)); c*=max(0.,1.-uLook.y*-1.); c+=uLook.z*2.;
    gl_FragColor=vec4(fogged(c,vP),1.);
    #ifdef SEE
    gl_FragColor.a=thin;
    #endif
  }`;

// The crystal of the staff: cut ice with light in it.
const CRYSTAL = /* glsl */ `${HEAD}${LIGHT}${GONE}
  uniform vec4 uLook; uniform vec3 uTint; varying vec3 vP, vN, vR; varying vec2 vU;
  void main(){ gone(vR); vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; float nv=sat(dot(N,V)), sh=sunAt(vP,N);
    vec3 R=reflect(-V,N); vec3 c=uTint*(.55+.7*pow(1.-nv,2.)+1.6*pow(nv,6.)*(.6+.4*sin(uTime*2.6)))*(1.+uLook.y*2.4);
    c+=skyLight(R)*(.25+.7*pow(1.-nv,3.))+uSunCol*pow(sat(dot(R,uSun)),60.)*sh*5.; float cr=nz(vR.xy*40.+vR.z*30.); c+=uTint*smoothstep(.35,.7,cr)*.8;
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

// The way out that all corners in one place share, whatever their own normals say, and how open it is above them: a layer
// that is pushed out along it does not tear open at the edges.
function seamless(g, open) {
  const P = g.attributes.position.array, I = g.index.array, n = P.length / 3, at = new Map(), head = new Int32Array(n), N = new Float32Array(n * 3), out = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) { const k = (Math.round(P[i * 3] * 400) + 8192) + (Math.round(P[i * 3 + 1] * 400) + 8192) * 16384 + (Math.round(P[i * 3 + 2] * 400) + 8192) * 268435456, h = at.get(k); if (h === undefined) at.set(k, i); head[i] = h ?? i; }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], z1 = P[b + 2] - P[a + 2], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], z2 = P[c + 2] - P[a + 2], x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2;
    for (let q = 0; q < 3; q++) { const h = head[I[t + q]] * 3; N[h] += x; N[h + 1] += y; N[h + 2] += z; }
  }
  for (let i = 0; i < n; i++) { const h = head[i] * 3, l = Math.hypot(N[h], N[h + 1], N[h + 2]) || 1; for (let q = 0; q < 3; q++) out[i * 4 + q] = Math.round((N[h + q] / l) * 127); out[i * 4 + 3] = open ? Math.round((parseInt(open[i], 16) / 15) * 127) : 127; }
  g.setAttribute('aCap', new THREE.BufferAttribute(out, 4, true));
}

const flat = (r, g, b, srgb) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
let WHITE, FLAT, ORM;

// o: { snow: how much settles on top, bump: strength of the relief, emit: strength of the glow, crystal: colour,
//      frost: it can freeze over, and one picture of ferns is this many metres wide, coat: snow on cloth and warmth from
//      within, hot: in so many places it can be made to glow, cap: snow lies this many metres thick on it at most, open: how much sky each corner has above it (0…f) }
export class Actor {
  constructor(engine, gltf, o = {}) {
    WHITE = WHITE || flat(255, 255, 255, true); FLAT = FLAT || flat(128, 128, 255); ORM = ORM || flat(255, 255, 255);
    this.engine = engine; this.o = o;
    this.root = o.clone ? cloneRig(gltf.scene) : gltf.scene;
    this.u = look(); this.u.uSeed.value = Math.random(); if (o.hot) this.u.uHot = { value: Array.from({ length: o.hot }, () => new THREE.Vector4()) };
    this.clips = new Map(gltf.animations.map((c) => [c.name, c]));
    this.bones = new Map(); this.meshes = []; this.shadows = []; this.parts = new Map();
    const found = [];
    this.root.traverse((n) => { if (n.isBone) this.bones.set(n.name, n); if (n.isMesh) found.push(n); });
    const rigs = new Map();
    for (const m of found) if (m.isSkinnedMesh) { const k = m.skeleton.bones.map((b) => b.uuid).join(); if (rigs.has(k)) m.bind(rigs.get(k), m.bindMatrix); else rigs.set(k, m.skeleton); }
    for (const m of found) this.dress(m);
    engine.main.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.on = true;
  }

  dress(m) {
    const s = m.material, skin = m.isSkinnedMesh, name = (s?.name || '').toLowerCase(), own = { ...this.u };
    m.frustumCulled = false; m.renderOrder = 1;
    let fs = FS, defines = {};
    if (/fire/.test(name) || /_Fire/.test(m.name)) { fs = FIRE; own.uKind = { value: new THREE.Vector3(1, this.o.fire ?? 1, 0) }; if (this.o.hot) defines.HOT = this.o.hot; }
    else if (/crystal/.test(name) || /_Crystal/.test(m.name)) { fs = CRYSTAL; own.uTint = { value: new THREE.Vector3(...(this.o.crystal || [0.35, 1.1, 1.7])) }; this.crystalTint = own.uTint; }
    else {
      const t = (x, d) => { if (x) { x.anisotropy = 8; return x; } return d; };
      Object.assign(own, { uMap: { value: t(s.map, WHITE) }, uNor: { value: t(s.normalMap, FLAT) }, uOrm: { value: t(s.roughnessMap || s.metalnessMap, ORM) }, uEmi: { value: t(s.emissiveMap, WHITE) }, uKind: { value: new THREE.Vector3(this.o.bump ?? 1, this.o.emit ?? 1, this.o.snow ?? 0) }, uCoat: { value: 0 }, uWarm: { value: new THREE.Vector2(0, 0) } });
      Object.assign(own, { uBase: { value: new THREE.Vector3(s.color.r, s.color.g, s.color.b) }, uRM: { value: new THREE.Vector2(s.roughness, s.metalness) }, uEmC: { value: new THREE.Vector3(s.emissive.r, s.emissive.g, s.emissive.b).multiplyScalar(s.emissiveIntensity ?? 1) } });
      if (s.normalMap) defines.BUMP = 1;
      if (own.uEmC.value.lengthSq() > 0) defines.EMIT = 1;
      if (this.o.frost) { defines.FROST = 1; own.uSize = { value: this.o.frost }; }
      if (this.o.coat) defines.COAT = 1; if (this.o.hot) defines.HOT = this.o.hot;
      if (this.o.cap) { defines.CAP = 1; seamless(m.geometry, skin ? this.o.open : ''); own.uCap = { value: new THREE.Vector4(0, skin ? this.o.cap : this.o.cap * 0.5, 0, 0) }; }
    }
    if (this.o.see && fs !== CRYSTAL) defines.SEE = 1; // so large that he may stand between the eye and the mage
    m.material = mat({ vs: VS, fs, uniforms: own, defines, extra: defines.SEE ? { alphaToCoverage: true } : {}, side: s?.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide });
    this.meshes.push(m); this.parts.set(m.name, m);
    if (fs === CRYSTAL) return;
    // A copy without colour for the shadow maps.
    const dm = mat({ vs: VS, fs: 'void main(){}', uniforms: { uGone: this.u.uGone, uPull: this.u.uPull, uReach: this.u.uReach }, extra: { colorWrite: false }, side: THREE.DoubleSide });
    let c;
    if (skin) { c = new THREE.SkinnedMesh(m.geometry, dm); c.bind(m.skeleton, m.bindMatrix); } else { c = new THREE.Mesh(m.geometry, dm); c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; }
    c.frustumCulled = false; c.userData.of = m;
    if (this.o.far === false) c.layers.set(1);
    this.engine.shadows.add(c); this.shadows.push(c);
  }

  // How far the snow on top has come, 0…1.
  cap(k) { for (const m of this.meshes) { const u = m.material.uniforms.uCap; if (u) u.value.x = k; } }

  show(v) { if (this.on === v) return; this.on = v; this.root.visible = v; for (const c of this.shadows) c.visible = v; }

  // After the bones have been set: brings the world places up to date, for the shadows are drawn first.
  settle() {
    this.root.updateMatrixWorld(true);
    for (const c of this.shadows) if (!c.isSkinnedMesh) { c.visible = this.on && c.userData.of.visible; c.matrixWorld.copy(c.userData.of.matrixWorld); }
  }

  action(name, loop = true) {
    const c = this.clips.get(name);
    if (!c) return null;
    const a = this.mixer.clipAction(c);
    if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    return a;
  }

  dispose() {
    this.mixer.stopAllAction(); this.engine.main.remove(this.root);
    for (const c of this.shadows) { this.engine.shadows.remove(c); c.material.dispose(); }
    for (const m of this.meshes) m.material.dispose();
  }
}
