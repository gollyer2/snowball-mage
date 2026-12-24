// Every snowball in the game, from a thrown fistful to a falling moon: one anatomy, many tempers. A ball is packed
// out of 52 pieces, and the seams between them are where it closes, where it glows and where it breaks (shell.js).
import * as THREE from 'three';
import { lerp, rng } from '../core/util.js';
import { HEAD, ICE, LIGHT, mat, SNOW, TILES } from './glsl.js';

const MAXN = 90;
export const CELLS = 52;
export const cells = (() => {
  const r = rng(11), G = Math.PI * (3 - Math.sqrt(5)), l = [];
  for (let i = 0; i < CELLS; i++) { const y = 1 - (2 * (i + 0.5)) / CELLS, q = Math.sqrt(1 - y * y), a = i * G, j = () => (r() - 0.5) * 0.2; l.push(new THREE.Vector3(Math.cos(a) * q + j(), y + j(), Math.sin(a) * q + j()).normalize()); }
  return l;
})();

// Shared by whole balls and by their pieces.
export const BALL = /* glsl */ `
uniform highp sampler3D uVolT; uniform vec3 uCell[${CELLS}];
vec4 vol(vec3 p){ return textureLod(uVolT,p,0.); } // it has no smaller copies: said outright, a branch that reads it can stay a branch
vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
vec3 qback(vec4 q, vec3 v){ return qrot(vec4(-q.xyz,q.w),v); }
// Seams of packed snow are never straight: the straight cells are bent a little, the same way everywhere.
vec3 wander(vec3 p){ return .075*vec3(sin(p.y*5.1+1.3)+sin(p.z*7.7+.4),sin(p.z*4.7+2.1)+sin(p.x*8.3+1.9),sin(p.x*5.6+.7)+sin(p.y*7.1+3.1)); }
vec3 bent(vec3 l){ return normalize(l+wander(l)); }
vec3 unbent(vec3 d){ vec3 l=d; for(int i=0;i<3;i++){ vec3 w=wander(l); l=normalize(d*length(l+w)-w); } return l; }
bool cut(int k){ return k==1; } // cut like a stone: straight seams, flat faces
float bump(vec3 l,float r,float s){ float f=.17+.05*min(r,3.); return (vol(l*f+s).r-.5)*.17+(vol(l*f*2.6+s*1.7).g-.55)*.075; }
// How far the surface stands out in this direction. raw: how unfinished it still is.
float skin(int k,vec3 l,float r,float s,float raw){
  float d=0.; if(k==1){ float m=-1.; for(int i=0;i<${CELLS};i++) m=max(m,dot(l,uCell[i])); d=.955/m-1.; }
  else { d=bump(l,r,s)*(k==6?.2:k==5?0.:k==10?.22:k==0||k==9||k==11?1.:1.7); if(k==9) d-=.17; }
  if(k==6){ vec3 q=l*1.9+4.; float c=0.; for(int i=0;i<3;i++){ vec3 g=floor(q),f=fract(q)-.5; vec3 h=h33(g); float e=length(f-(h-.5)*.5), on=smoothstep(h.z*.8+.2,h.z*.8,raw); float R=.16+.26*h.x; c-=on*smoothstep(R,R*.55,e)*.030/float(i+1); c+=on*smoothstep(R*1.4,R,e)*smoothstep(R*.75,R,e)*.018/float(i+1); q=q*2.1+3.3; } d+=c; }
  return d; }
`;
export const BALL_UNIFORMS = (vol) => ({ uVolT: { value: vol }, uCell: { value: cells } });

// The look of all kinds. vK: kind, seed, hot, radius · vW: inside face, depth (1 outside), distance from the seam (pieces only), raw or heat
export const BALL_FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}${ICE}${BALL}
uniform highp sampler2DArray uTileN,uTileC; varying vec3 vP,vL,vN; flat varying vec4 vK,vQ; flat varying vec3 vO; varying vec4 vW; varying float vD;
int cA,cB; float cE; // nearest piece, the next one, how far away the seam between them is
void cell(vec3 l){ float a=-2.,b=-2.; cA=0; cB=0; for(int i=0;i<${CELLS};i++){ float q=dot(l,uCell[i]); if(q>a){ b=a; cB=cA; a=q; cA=i; } else if(q>b){ b=q; cB=i; } } cE=(a-b)/max(length(uCell[cA]-uCell[cB]),.05); }
// Fire seen through the cracks of a crust: q runs from the middle of a crack (low) to the thick of the crust.
vec3 coals(float q,float fl){ float t=smoothstep(.60,.30,q), c=smoothstep(.505,.34,q), h=smoothstep(.41,.27,q); return (vec3(1.,.13,.015)*t*t*.75+mix(vec3(1.,.24,.03),vec3(1.,.66,.24),h)*c*(1.35+h*2.3))*fl; }
vec3 blues(float q,float fl){ float t=smoothstep(.62,.32,q), c=smoothstep(.505,.34,q), h=smoothstep(.41,.27,q); return (vec3(.02,.16,1.)*t*t*.9+mix(vec3(.05,.38,1.),vec3(.62,.96,1.),h)*c*(1.6+h*3.6))*fl; }
// The light is asked for once, at the very end: a kind only says what of it is snow, what is dull or glows and what is ice,
// and how much of each there is. Written into every branch, the same light kept a browser busy for seconds before the title.
vec3 Sa,Sn,Sp,Sm=vec3(0.), Da,Dn,Dp,Di,Dm=vec3(0.), In, Qx,Qy; vec4 Ip; float Im=0.;
void snows(vec3 al,vec3 N,float ao,float sh,float gl,vec3 m){ Sa=al; Sn=N; Sp=vec3(ao,sh,gl); Sm=m; }
void dull(vec3 al,vec3 N,float ro,float ao,float wrap,vec3 inner,vec3 m){ Da=al; Dn=N; Dp=vec3(ro,ao,wrap); Di=inner; Dm=m; }
void icy(vec3 N,float way,float flaw,float edge,float rime,float m){ In=N; Ip=vec4(way,flaw,edge,rime); Im=m; }
vec3 snowy(vec3 l,vec3 V,vec3 G,vec3 gw,vec4 b,float D,float sh,float r,float nls,float nv,float groove){
  float lay=${TILES.indexOf('snow')}.; vec3 w=abs(l); w/=w.x+w.y+w.z; vec3 q=l*r*.55; vec2 t=(textureGrad(uTileN,vec3(q.zy,lay),Qx.zy,Qy.zy).rg*2.-1.)*w.x+(textureGrad(uTileN,vec3(q.xz,lay),Qx.xz,Qy.xz).rg*2.-1.)*w.y+(textureGrad(uTileN,vec3(q.xy,lay),Qx.xy,Qy.xy).rg*2.-1.)*w.z;
  vec3 N=normalize(mix(G,normalize(vN),.55)-gw*1.05*smoothstep(60.,6.,D/max(r,.3))); N=normalize(N+vec3(t.x,t.y*.4,t.y)*.10);
  float ao=clamp(.90+(vD+(int(vK.x+.5)==9?.17:0.))*2.2+(b.b-.5)*.20,.62,1.)*groove; vec3 al=mix(vec3(.84,.89,.97),vec3(.94,.95,.98),sat((ao-.6)*2.6));
  snows(al,N,ao,sh,.7,mix(vec3(1.),vec3(.74,.80,.93),smoothstep(.1,.9,nls)*sh)); // a low sun hits this side three times as hard as the ground: held back, or it burns out flat
  float low=sat(.62-N.y*.62), lit0=mix(.35,1.,sunQuick(vec3(vP.x,vP.y-r*1.2,vP.z)+uSun*r*1.6)); // sunlit snow shines back up
  return al*((uSunCol*vec3(.80,1.,1.35)*.15*lit0+uBounce*.45)*low*ao+vec3(.10,.17,.30)*sat(.5-nls)+uSunCol*vec3(1.,.90,.80)*pow(1.-nv,2.2)*pow(sat(dot(-V,uSun)*.6+.4),3.)*.55*mix(.4,1.,sh)); }
// Clear ice, cut in faces, with a snowball in its heart.
vec3 glassy(vec3 l,vec3 V,float r,float s,float hot,float sh,vec4 a){
  cell(l); int f=cA; vec3 j=h31(float(f)*3.7+s*9.)-.5, n0=qrot(vQ,normalize(uCell[f]+j*.10)), n1=qrot(vQ,uCell[cB]); float edge=cE, bev=smoothstep(.030,.006,edge); vec3 N=normalize(mix(n0,normalize(n0+n1),bev)+(a.rgb-.5)*.05);
  float nv=sat(dot(N,V)), F=.05+.95*pow(1.-nv,4.2); vec3 R=reflect(-V,N), T=refract(-V,N,.76), p=(vP-vO)/r, c;
  float h=.56, bq=dot(p,T), cq=dot(p,p)-h*h, q=bq*bq-cq; vec3 tl=qback(vQ,T);
  if(q>0.&&-bq-sqrt(q)>0.){ // the heart
    float d=-bq-sqrt(q); vec3 hp=p+T*d, hn=normalize(hp), hl=qback(vQ,hn); vec4 x=vol(hl*.55+s*3.), y=vol(hl*1.4+s); hn=normalize(hn+qrot(vQ,(vec3(x.r,y.g,y.b)-.5)*.9)); float nl=dot(hn,uSun);
    c=vec3(.90,.94,.98)*(uSunCol*sat(nl*.75+.25)*sh*.85+skyLight(hn)*.95+uSunCol*vec3(.10,.22,.36)*.6)*(.72+.4*y.g); c*=exp(-d*vec3(1.02,.38,.13)); }
  else { float d=max(-2.*bq,0.); vec3 X=normalize(T-p*.35); c=around(X)*exp(-d*vec3(.80,.26,.12))*.92; c+=uSunCol*pow(sat(dot(X,uSun)),18.)*sh*2.2; }
  // cracks and bubbles hang in between: they slide against the surface as it turns
  vec3 m=normalize(l+tl*.26); vec4 w=vol(m*.62+s*5.), w2=vol(m*1.7+s*2.); float iso=w.r-.5+(w2.b-.5)*.05, line=(smoothstep(.007,.0,abs(iso))*.8+smoothstep(.075,.0,iso)*step(0.,iso)*(.10+.42*w2.g*w2.g))*smoothstep(.40,.60,w.g); vec3 m2=normalize(l+tl*.5); float bub=smoothstep(.80,.90,vol(m2*3.1+s).b);
  c+=(uSunCol*sh*.55+skyLight(N)*.8)*vec3(.85,.96,1.)*(line*.85+bub*.35);
  c=c*(1.-F)+around(R)*F*1.1+uSunCol*(pow(sat(dot(R,uSun)),260.)*26.+pow(sat(dot(R,uSun)),24.)*.8)*sh; c+=lamps(vP,N,vec3(.5,.75,.95),.4);
  c+=vec3(.05,.24,.42)*(.30+pow(1.-nv,2.5)*.9); // it holds light of its own
  float fr=smoothstep(.018,.0,edge)*.55+smoothstep(.52,.75,a.r)*.28*smoothstep(.10,.0,edge); snows(vec3(.84,.92,.98),N,1.,sh,.4,vec3(fr));
  return c*(1.-fr)+vec3(.35,.85,1.3)*hot*(.5+1.8*smoothstep(.05,.0,edge)+line); }
// A broken face: q in metres, on the piece itself, so its relief turns with it.
float relief(vec3 q){ return vol(q*.17).g*1.05+vol(q*.62).b*.36+vol(q*2.1).b*.10; }
vec3 rough(vec3 q,float h,vec3 G,float A){ float e=max(.03,distance(uCam,vP)*.0022); vec3 d=vec3(e,0.,0.), g=qrot(vQ,vec3(relief(q+d.xyy),relief(q+d.yxy),relief(q+d.yyx))-h)/e; return normalize(G-(g-G*dot(g,G))*A); }
vec3 held(vec3 N,float sh){ return mix(vec3(1.),vec3(.66,.73,.88),smoothstep(.15,.9,dot(N,uSun))*sh); } // a low sun hits a steep face three times as hard as the ground
vec3 shard(vec3 V,vec3 G,vec3 l,float s,float out_,float r){ // what was the outside still has its frost
  vec3 N=normalize(G+(vol(l*2.1+s).rgb-.5)*.13), T=refract(-V,N,.76); vec4 a=vol((l+qback(vQ,T)*.22)*1.7+s*3.), b=vol(l*3.3+s);
  icy(N,clamp(r*.55,.14,1.1),smoothstep(.56,.74,a.b)*.75+smoothstep(.05,.0,abs(b.g-.5))*.22,smoothstep(.055,.010,vW.z),out_*.55*smoothstep(.40,.66,b.g),1.); return vec3(.01,.07,.13); }
void main(){
  int k=int(vK.x+.5); float s=vK.y, hot=vK.z, r=vK.w, wall=vW.x, dep=vW.y, raw=vW.w; vec3 V=normalize(uCam-vP); vec3 G=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(G,V)<0.) G=-G;
  vec3 l=wall>.5?vL:normalize(vL); float f=.17+.05*min(r,3.); vec4 a=vol(l*f*2.6+s*1.7), b=vol(l*f*5.5+s); Qx=dFdx(l*r*.55); Qy=dFdy(l*r*.55);
  // fine crumbs, bent into the surface
  float px=.02; vec3 e=vec3(px,0.,0.); vec3 l2=l*f*5.5+s; vec3 g=vec3(vol(l2+e.xyy).b,vol(l2+e.yxy).b,vol(l2+e.yyx).b)-b.b;
  vec3 N=normalize(mix(G,normalize(vN),.35)); float D=distance(uCam,vP); vec3 gw=g-dot(g,l)*l; if(wall>.5) N=G; N=normalize(N-gw*2.6*smoothstep(60.,6.,D/max(r,.3)));
  float ao=clamp(.62+vD*3.2+(b.b-.5)*.5,.35,1.); vec3 Ns=wall>.5?G:normalize(vN); float nls=dot(Ns,uSun); float sh=sunAt(vP+uSun*r*(2.2*max(-nls,0.)+.16),Ns); float nv=sat(dot(N,V)); vec3 c=vec3(0.), one=vec3(1.); // its own shade comes from its shape, not from the shadow map
  if(wall>.5) sh*=smoothstep(0.,.32,nls); // a broken face the sun barely grazes: no bump on it may light up alone
  float seam=0.; if(raw>.003&&wall<.5&&!cut(k)&&k!=6||k==3){ cell(unbent(normalize(l))); if(raw>.003&&wall<.5) seam=smoothstep(.055,.004,cE+(b.b-.5)*.03)*raw; } // freshly packed, the seams still show
  bool pure=k==0||k==9||k==11; float h=0.; if(wall>.5&&(pure||k==2||k>5&&k<9)){ // the inside of whatever is packed
    vec3 q=k==6||k==7?(l*r+s*7.)*.6:l*r*(k==2||k==8?3.:2.2)+s*7.; h=relief(q); N=rough(q,h,G,k==7?.46:k==6?.42:pure?mix(.30,.62,smoothstep(3.,14.,D/max(r,.2))):.8); }
  if(k==1){ if(wall>.5||dep>1.5) c=shard(V,G,l,s,1.-wall,r)+vec3(.25,.7,1.2)*raw*wall*sat(1.-dep)*.6; else c=glassy(normalize(l),V,r,s,hot+raw*.9,sh,a); }
  else if(k==2||k==8||k==7){ // snow around a coal: crust, cracks and glow
    float q=a.g*.62+b.g*.38+vD*.5; float fl=.82+.18*sin(uTime*13.+s*30.+l.y*4.); q=min(q,mix(q,.24,seam));
    if(k==7&&wall>.5){ // a comet is a scorched snowball: a burnt crust, embers under it, and packed snow all the way in, blue and cold towards the heart
      vec3 q3=l*r+s*7.; float t=dep+(a.g-.5)*.26+(h-.72)*.20+(b.r-.5)*.10, burnt=smoothstep(.79,.86,t), sc=smoothstep(.42,.80,t), e7=(t-.785)/.050, em=exp(-e7*e7), v=abs(vol(q3*.17+.7).r-.5), vein=smoothstep(.020,.003,v)*smoothstep(.34,.74,t)*(1.-burnt), ice=smoothstep(.50,.66,vol(q3*.21+.6).g)*smoothstep(.80,.45,t);
      snows(mix(mix(vec3(.80,.88,.98),vec3(.40,.27,.21),sc*sc),vec3(.42,.66,.90),ice*.55),N,mix(.50,.96,dep)*mix(.52,1.,smoothstep(.45,.95,h)),sh,.3,held(N,sh)*(1.-burnt)); dull(mix(vec3(.030,.024,.026),vec3(.105,.070,.058),b.r),N,.9,.8,.1,vec3(0.),vec3(burnt));
      c=vec3(.12,.30,.62)*sat(.72-t)*(.5+1.1*smoothstep(.8,.45,h))*(1.-burnt)+(mix(vec3(1.,.13,.012)*1.6,vec3(1.,.56,.17)*6.5,smoothstep(.45,1.,em))*em+vec3(1.,.27,.04)*3.4*vein+vec3(1.,.20,.03)*.55*sc*(1.-burnt))*min(raw,1.3)*fl; }
    else if(wall>.5){ float t=sat(1.12-dep*1.05+(a.g-.5)*.7+(.72-h)*.9); if(k==2) snows(mix(vec3(.90,.92,.96),vec3(.16,.09,.07),smoothstep(.25,.6,t)),N,.8,sh,.1,one); else dull(vec3(.06,.04,.04),N,.9,.7,.1,vec3(0.),one);
      c=mix(vec3(1.,.11,.01)*.9,mix(vec3(1.,.26,.03)*3.2,vec3(1.,.66,.26)*5.5,smoothstep(.55,1.,t)),smoothstep(.2,.65,t))*smoothstep(.12,.5,t)*raw*fl; }
    else if(k==2){ snows(mix(vec3(.92,.93,.96),vec3(.20,.125,.10),smoothstep(.62,.46,q)),N,ao,sh,.2,one); c=coals(q,fl)*(1.+seam)+vec3(1.,.30,.07)*pow(1.-nv,3.)*.5; }
    else { float live=dep>2.5?dep-3.:1.; dull(mix(vec3(.040,.028,.030),vec3(.15,.080,.055),b.r),N,.9,ao,.1,vec3(0.),one); c=(coals(q-.02-hot*.12*live,fl)*(k==7?1.45:1.1+hot)+vec3(1.,.26,.05)*pow(1.-nv,2.4)*(k==7?1.4:.7))*live; } }
  else if(k==3){ // half frost, half ember, and a white seam where they meet
    float m=l.x+(a.r-.5)*.9+sin(uTime*3.+s*9.)*.05, sd=wall>.5?(l.x>0.?1.:0.):smoothstep(-.06,.06,m), wa=(1.-sd)*(wall>.5?.6:1.); vec3 Nc=normalize(mix(G,N,.35)); vec4 fl3=vol((l+qback(vQ,refract(-V,Nc,.76))*.24)*1.5+s*3.);
    icy(Nc,clamp(r*.8,.25,1.3),smoothstep(.55,.74,fl3.b)*.8,wall>.5?smoothstep(.055,.010,vW.z):smoothstep(.05,.008,cE),wall>.5?0.:smoothstep(.55,.85,a.r)*.35,sd); dull(vec3(.075,.045,.042),N,.9,ao,.1,vec3(0.),vec3(wa));
    c=(vec3(.02,.15,.28)+vec3(.3,.7,1.1)*seam)*sd+(coals(mix(a.g*.6+b.g*.4+.005,.24,seam),1.)+vec3(1.,.26,.05)*pow(1.-nv,2.4)*.8)*wa;
    if(wall>.5){ float t=sat(1.1-dep+(a.g-.5)*.6); c+=(sd>.5?vec3(.10,.45,.85)*t*1.4:mix(vec3(1.,.13,.01),vec3(1.,.60,.20),t)*t*4.5)*raw+vec3(1.,.92,.98)*smoothstep(.10,.0,abs(l.x))*5.*raw; }
    else c+=vec3(1.,.90,.96)*(exp(-m*m*420.)*(3.6+1.4*sin(uTime*31.+l.y*12.))+exp(-abs(m)*9.)*.35); }
  else if(k==4){ // ice that burns blue
    float q=a.g*.62+b.g*.38, fl=.82+.18*sin(uTime*17.+s*20.); q=min(q,mix(q,.345,seam)); if(wall>.5) q=mix(q,.36,sat(1.1-dep)*raw);
    dull(mix(vec3(.42,.62,.80),vec3(.05,.14,.32),smoothstep(.62,.32,q)),G,.16,ao,.45,vec3(.2,.5,.8),one); c=skyLight(reflect(-V,G))*.32+blues(q,fl)*mix(1.,.35+raw,wall)+vec3(.06,.36,1.)*pow(1.-nv,2.4)*1.1*fl; }
  else if(k==5){ nv=sat(dot(normalize(vN),V)); c=vec3(.004,.002,.012)+mix(vec3(.30,.10,1.),vec3(.75,.80,1.),pow(1.-nv,4.))*pow(1.-nv,2.2)*7.; }
  else if(k==10){ // cold itself: milk glass with a slow light in it, and frost flowers grown round it from both ends
    if(wall>.5) c=shard(V,G,l,s,0.,r)+vec3(.12,.45,.80)*(1.2-dep)*(.25+raw);
    else { vec3 n=normalize(vN), u=normalize(l), tl=qback(vQ,refract(-V,n,.80)), p=u+tl*.45; float m=vol(p*.42+vec3(0.,uTime*.035,s)).r, m2=vol(p*1.05-vec3(uTime*.05,0.,s)).g, lt=smoothstep(.42,.80,m*.65+m2*.45);
      float st=acos(clamp(-u.y,-1.,1.)), sec=PI/3., de=mod(atan(u.z,u.x)+sec*.5,sec)-sec*.5, la=abs(de)*sin(st); // the six arms of the snowflake it was folded from (shell.js) stand on it, frost has crept out from under them
      float fern=smoothstep(.20,.0,la+(b.b-.5)*.16)*.75+smoothstep(.12,.0,abs(mod(st-la*.577-.372,.424))+(a.g-.5)*.12)*.25, w=sat(fern*.85+smoothstep(.55,.8,a.r)*.25);
      snows(vec3(.90,.95,1.),normalize(n+gw*.6),1.,sh,.9,vec3(w)); dull(vec3(.50,.72,.88),n,.34,1.,.7,vec3(.4,.8,1.),vec3(.62*(1.-w)));
      c=(around(reflect(-V,n))*(.06+.6*pow(1.-nv,3.))+vec3(.10,.42,.78)*(.35+lt*1.5+pow(1.-nv,2.)*.6)+vec3(.55,.85,1.1)*lt*lt*.9)*(1.-w)+vec3(.30,.75,1.2)*(seam*1.6+fern*hot*1.4+hot*.35); } }
  else { // packed snow, and the moon
    if(wall<.5&&(pure||raw>.02)) c=snowy(l,V,G,gw,b,D,sh,r,nls,nv,1.-seam*.42);
    if(k==6&&wall<.5){ // close enough to touch; while it is still packed snow, that is what it looks like
      vec3 al=mix(vec3(.62,.63,.70),vec3(.86,.86,.88),a.r); al*=mix(.70,1.,smoothstep(.40,.62,vol(l*.21+.4).r)); N=normalize(mix(N,normalize(vN),.55)); float cr=clamp(ao+vD*6.,.3,1.), u=raw>.02?smoothstep(.02,1.,raw):0.;
      snows(mix(al,Sa,u),normalize(mix(N,Sn,u)),mix(cr,Sp.x,u),mix(mix(1.,sh,.6),sh,u),mix(.3,.7,u),mix(vec3(.9),Sm,u)); c=mix(al*vec3(.70,.82,1.12)*(.62+1.25*pow(1.-nv,1.6))*(.35+.65*cr)*hot*1.35,c,u); }
    if(wall>.5){ float t=dep; vec3 al; if(k==6){ // a crust of grey dust, then layer on layer of packed snow, blue and cold towards the heart
        vec3 q=l*r+s*7.; float lay=dep+(vol(q*.09+.3).r-.5)*.34, band=smoothstep(.13,.03,abs(fract(lay*4.6+h*.12)-.5)), ice=smoothstep(.50,.66,vol(q*.21+.6).g)*smoothstep(.95,.6,lay);
        al=mix(mix(vec3(.80,.87,.97),vec3(.56,.57,.64),smoothstep(.74,.93,lay))*mix(1.,.80,band),vec3(.42,.66,.90),ice*.55); c=vec3(.16,.32,.80)*sat(1.05-dep)*(.25+raw)*(.4+1.5*smoothstep(.8,.45,h)); }
      else { al=mix(vec3(.80,.88,.98),vec3(.90,.93,.985),dep); c=vec3(.05,.10,.20)*(1.-dep)+al*(uSunCol*vec3(.80,1.,1.35)*.10+uBounce*.22)*sat(.75-dot(N,uSun)); }
      snows(al,N,k==6?mix(.50,.96,dep)*mix(.52,1.,smoothstep(.45,.95,h)):mix(.72,.98,dep)*mix(.80,1.,smoothstep(.40,.90,h)),sh,.3,held(N,sh)); }
    if(k==0&&hot>0.) c+=vec3(.50,.26,1.)*hot*(seam*4.5*(1.-wall)+wall*(1.15-dep)*3.6); // too heavy: something shines through
    if(k==11){ // a clock cut into the snow, and light in the cuts
      vec3 u=normalize(l); float g1=0.; for(int i=0;i<3;i++){ float an=uTime*(i==1?-.55:.40)+float(i)*2.1+s*6., o=i==0?0.:.18; vec3 ax=normalize(i==0?vec3(sin(an),2.4,cos(an)):i==1?vec3(1.8,sin(an)*.8,cos(an)*1.1):vec3(cos(an)*1.2,sin(an)*.6,1.9)); float q=dot(u,ax); g1=max(g1,smoothstep(.030,.012,abs(q-o))); vec3 x=normalize(cross(ax,vec3(.3,.2,.9))), y=cross(ax,x); float t=atan(dot(u,y),dot(u,x))*(i==0?12.:24.)/(2.*PI); g1=max(g1,smoothstep(.13,.07,abs(fract(t+.5)-.5))*smoothstep(.09,.07,abs(q-o))*.8); }
      g1*=1.-raw; Sm*=1.-.35*g1; c=c*(1.-.35*g1)+vec3(1.,.60,.18)*g1*(2.2+hot*4.)+vec3(1.,.66,.28)*pow(1.-nv,3.)*(.35+hot); if(wall>.5) c+=vec3(1.,.58,.18)*(1.15-dep)*2.*raw; } }
  if(Sm.x>0.) c+=Sm*snowLit(Sa,Sn,V,vP,Sp.x,Sp.y,Sp.z);
  if(Dm.x>0.) c+=Dm*lit(Da,Dn,V,vP,Dp.x,0.,Dp.y,sh,Dp.z,Di);
  if(Im>0.) c+=Im*iceLit(In,V,vP,Ip.x,Ip.y,Ip.z,Ip.w,sh);
  gl_FragColor=vec4(fogged(c,vP),1.);
}`;

// q after t: first the turn it had in the hands, then the one it has had since.
const turned = (q, t) => t ? [q[3] * t[0] + q[0] * t[3] + q[1] * t[2] - q[2] * t[1], q[3] * t[1] - q[0] * t[2] + q[1] * t[3] + q[2] * t[0], q[3] * t[2] + q[0] * t[1] - q[1] * t[0] + q[2] * t[3], q[3] * t[3] - q[0] * t[0] - q[1] * t[1] - q[2] * t[2]] : q;

export class Balls {
  constructor(engine, vol) {
    this.map = new Map();
    this.gone = []; this.fold = [];            // balls that have just ceased to be: what they looked like, for the pieces they leave
    this.extra = [];           // drawn by the page alone: the one being rolled overhead, moon, comet
    this.uni = BALL_UNIFORMS(vol);
    const near = new THREE.IcosahedronGeometry(1, 26), far = new THREE.IcosahedronGeometry(1, 6);
    this.lods = [near, far].map((geo) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', geo.attributes.position);
      const d = new Float32Array(MAXN * 12), b = new THREE.InstancedInterleavedBuffer(d, 12, 1);
      b.setUsage(THREE.DynamicDrawUsage);
      ['b0', 'b1', 'b2'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 4, i * 4)));
      g.instanceCount = 0;
      const m = new THREE.Mesh(g, this.material(false)), s = new THREE.Mesh(g, this.material(true));
      m.frustumCulled = s.frustumCulled = false; m.renderOrder = 2;
      engine.main.add(m); engine.shadows.add(s);
      return { g, d, b, m, s, n: 0 };
    });
  }

  material(depth) {
    const vs = /* glsl */ `${HEAD}${BALL} attribute vec4 b0,b1,b2; varying vec3 vP,vL,vN; flat varying vec4 vK,vQ; flat varying vec3 vO; varying vec4 vW; varying float vD;
      void main(){ float r=b0.w; int k=int(b2.x+.5); vec3 l=normalize(position); float d=skin(k,l,r,b2.y,b2.w);
        vec3 p=l*(1.+d)*r; vL=l; vD=d; vN=qrot(b1,l); vP=b0.xyz+qrot(b1,p); vK=vec4(b2.xyz,r); vQ=b1; vO=b0.xyz; vW=vec4(0.,1.,1.,b2.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
    if (depth) return mat({ vs, fs: 'void main(){}', uniforms: this.uni, extra: { colorWrite: false } });
    return mat({ vs, uniforms: this.uni, fs: BALL_FS });
  }

  // back: time runs backwards. What had not been thrown yet folds up where it left the hand.
  state(m, back) {
    const B = m.balls, seen = new Set();
    for (let k = 0; k < B.length; k += 16) {
      const id = B[k];
      seen.add(id);
      let o = this.map.get(id);
      const now = B.subarray(k, k + 16);
      if (!o) {
        this.map.set(id, (o = { id, a: now, b: now, seed: (id * 0.618) % 1, trail: 0, dist: 0, born: m.time, spun: 0 }));
        const h = this.heir; // the one that has just left the hands keeps its face
        if (h && now[12] === h.kind && Math.hypot(now[1] - h.p[0], now[2] - h.p[1], now[3] - h.p[2]) < 2.5 + h.r) { o.seed = h.seed; o.turn = h.q; this.heir = null; }
      } else { o.a = o.b; o.b = now; }
    }
    for (const [id, o] of this.map) if (!seen.has(id)) { this.map.delete(id); if (back) { this.fold.push({ o, t: 0 }); continue; } this.gone.push(o); if (this.gone.length > 24) this.gone.shift(); }
  }

  // The ball that ended here, for whoever breaks it into pieces: { q, seed, r, v, kind } or null.
  ended(p, far = 6) {
    let best = null, bd = far;
    for (const o of this.gone) { const b = o.b, d = Math.hypot(b[1] - p[0], b[2] - p[1], b[3] - p[2]) - b[8] * 0.5; if (d < bd) { bd = d; best = o; } }
    if (!best) return null;
    this.gone.splice(this.gone.indexOf(best), 1);
    const b = best.b, l = 1 / (Math.hypot(b[4], b[5], b[6], b[7]) || 1);
    return { q: turned([b[4] * l, b[5] * l, b[6] * l, b[7] * l], best.turn), seed: best.seed, r: b[8], v: [b[9], b[10], b[11]], kind: b[12] };
  }

  clear() { this.heir = null; this.map.clear(); this.gone.length = this.fold.length = 0; this.extra.length = 0; }

  put(L, x, y, z, r, q, kind, seed, hot, raw = 0, e = null) {
    if (kind === 12) { this.paper?.add(x, y, z, r, q, e || { seed }); return; } // the folded world is a thing of its own (paper.js)
    const o = L.n * 12, d = L.d;
    if (L.n >= MAXN) return;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r; d[o + 4] = q[0]; d[o + 5] = q[1]; d[o + 6] = q[2]; d[o + 7] = q[3]; d[o + 8] = kind; d[o + 9] = seed; d[o + 10] = hot; d[o + 11] = raw;
    L.n++;
  }

  update(al, cam, dt = 0) {
    const [A, B] = this.lods;
    A.n = B.n = 0; this.paper?.begin();
    for (const o of this.map.values()) {
      const { a, b } = o, x = (o.x = lerp(a[1], b[1], al)), y = (o.y = lerp(a[2], b[2], al)), z = (o.z = lerp(a[3], b[3], al)), r = (o.r = lerp(a[8], b[8], al));
      const s = a[4] * b[4] + a[5] * b[5] + a[6] * b[6] + a[7] * b[7] < 0 ? -1 : 1;
      let q0 = lerp(a[4] * s, b[4], al), q1 = lerp(a[5] * s, b[5], al), q2 = lerp(a[6] * s, b[6], al), q3 = lerp(a[7] * s, b[7], al);
      const l = 1 / Math.hypot(q0, q1, q2, q3);
      const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      this.put(r / d > 0.035 && A.n < 26 ? A : B, x, y, z, r, (o.q = turned([q0 * l, q1 * l, q2 * l, q3 * l], o.turn)), b[12], o.seed, 0);
    }
    for (const f of this.fold) {
      f.t += dt; const { a, b } = f.o, e = 1 - f.t / 0.2, l = 1 / (Math.hypot(b[4], b[5], b[6], b[7]) || 1), s = 1 + f.t * 8; if (e <= 0) continue;
      this.put(B, lerp(a[1], b[1], s), lerp(a[2], b[2], s), lerp(a[3], b[3], s), b[8] * e * (2 - e), turned([b[4] * l, b[5] * l, b[6] * l, b[7] * l], f.o.turn), b[12], f.o.seed, 0, 1 - e);
    }
    if (this.fold.length && this.fold[0].t > 0.2) this.fold.shift();
    for (const e of this.extra) if (e.r > 0.01) this.put(e.r / Math.hypot(e.x - cam.x, e.y - cam.y, e.z - cam.z) > 0.03 ? A : B, e.x, e.y, e.z, e.r, e.q, e.kind, e.seed || 0.37, e.hot || 0, e.raw || 0, e);
    this.stills?.(this.paper); this.paper?.end();
    for (const L of this.lods) { L.g.instanceCount = L.n; L.m.visible = L.s.visible = L.n > 0; if (L.n) { L.b.clearUpdateRanges(); L.b.addUpdateRange(0, L.n * 12); L.b.needsUpdate = true; } }
  }
}
