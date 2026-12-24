// The cut in the paper: when the valley lies flat again, one snowflake as large as a village is pressed into its snow, with its
// arms where the creases were. Drawn by the ground itself: a real one, built as they grow, with a six-sided plate in the middle,
// ribs with side branches at sixty degrees that carry branches again, and fine steps along all its edges.
import * as THREE from 'three';
import { U } from './glsl.js';

Object.assign(U, {
  uStar: { value: new THREE.Vector4(0, 0, 0, 0) },    // middle x, z · direction of an arm · length of an arm, 0: there is none
  uStarK: { value: new THREE.Vector4(0, 0, 0, 0) },   // how far out it shows (m) · fresh snow over it 0..1 · light left in it
});

export const STAR = /* glsl */ `
uniform vec4 uStar, uStarK;
float hexed(vec2 p){ p=abs(p); return max(p.x,p.x*.5+p.y*.8660254); } // flat side towards x
// x: metres to the edge, below zero inside · y: metres to the nearest rib line · z: how far out
vec3 dendrite(vec2 P){
  vec2 d=P-uStar.xy; float R=uStar.w, an=atan(d.x,d.y)-uStar.z, g=uStar.z+floor(an*.95492966+.5)*1.04719755; vec2 a=vec2(sin(g),cos(g)); float x=dot(d,a), y=abs(dot(d,vec2(a.y,-a.x))), u=x*.8660254+y*.5;
  float far=length(d), e=1e3, rib=1e3; if(far>R*1.12) return vec3(1e3,1e3,far);
  float t=x/R, wm=mix(1.75,.72,t)*(1.-smoothstep(.985,1.03,t)); e=y-wm; rib=y;
  float sp=R*.0765, rt=x-y*.57735, q=rt/sp-.5;
  for(int i=0;i<2;i++){ float n=floor(q)+float(i), xn=(n+.5)*sp; if(n<1.||xn>R*.95) continue;
    float v=.80+.20*cos(n*2.6+.7), L=min((R*1.02-xn)*.56,(xn-R*.02)*.90)*v, al=y*1.1547, s=(rt-xn)*.8660254, w=mix(.88,.34,sat(al/L))*(1.-smoothstep(L*.97,L*1.02,al)); 
    float b=max(abs(s)-w,(al-L)*.8); if(b<e) e=b; if(al<L) rib=min(rib,abs(s));
    // the branch carries branches of its own, on both sides
    float st=max(L*.135,1.15), s0=al-abs(s)*.57735, m=floor(s0/st)+.5, sm=m*st, Lt=min((L-sm)*.46,sm*.8)*(.75+.25*cos(m*3.1+n)), a2=abs(s)*1.1547, s2=abs(s0-sm)*.8660254; if(m>.9&&Lt>.25){ float c=max(s2-.29*(1.-.5*a2/Lt),(a2-Lt)*.8); if(c<e) e=c; if(a2<Lt) rib=min(rib,s2); }
  }
  // plates: a large one in the middle, small ones where the arms end
  float h0=u-R*.072, h1=hexed(vec2(x-R*.955,y))-R*.040; e=min(e,min(h0,h1)); if(h0<0.) rib=min(min(rib,y),abs(mod(u,R*.024)-R*.012)); if(h1<0.) rib=min(rib,abs(h1+R*.016));
  return vec3(e,rib,far);
}
// How deep it lies here, metres; soft: how fine it may be at this distance.
float cutAt(vec3 q,float soft){ if(q.x>1.2+soft) return 0.; float in_=smoothstep(.13+soft,-.17-soft,q.x), k=1.-smoothstep(-6.,0.,q.z-uStarK.x);
  float h=-.19*in_+.060*exp(-pow((q.x-.22)/(.19+soft),2.))/(1.+soft*3.); h+=(.030*exp(-q.y*q.y/(.012+soft*soft))+.012*cos(min(-q.x,3.)*17.)*smoothstep(-.05,-.25,q.x))*in_/(1.+soft*9.); return h*k*(1.-uStarK.y); }
`;
