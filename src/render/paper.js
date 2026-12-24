// The Worldfold Snowball itself. Outside it is the plainest snowball there is: white, still, folded out of one sheet with six creases.
// Along the creases it stands open by a finger's breadth, and what is seen in there is no picture but a place: this very valley, baked
// into one small map with its trees and houses, and walked through by every ray that finds its way in. A day in there takes two and a half seconds.
import * as THREE from 'three';
import { GRID, HALF, heightAt, LAKE } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW, TILES, U } from './glsl.js';

const MAX = 24, FLOATS = 16, SIDE = 768, f1 = (x) => Number(x).toFixed(4);
export const DAY = 2.5;            // seconds from one sunrise to the next
export const SCALE = 118;          // metres of the valley in one radius of the ball
const FLOOR = -0.66, TALL = 1.7;   // how deep below the middle the valley lies, how much steeper everything is

// What the hour of the day does to the light in there. h: 0 sunrise, .25 noon, .5 sunset, .75 the middle of the night.
export const HOURS = /* glsl */ `
vec3 sunIn(float h){ float a=h*2.*PI; return normalize(vec3(cos(a)*.94,sin(a)*.78+.06,.52+.20*cos(a))); }
vec3 sunLight(float e){ return mix(vec3(4.1,1.20,.26),vec3(2.55,2.10,1.50),smoothstep(.12,.70,e))*smoothstep(-.06,.12,e); }
vec3 moonLight(float e){ return vec3(.24,.40,.86)*smoothstep(-.05,.25,e); }
vec3 airIn(float e){ return mix(mix(vec3(.030,.055,.16),vec3(.14,.23,.46),smoothstep(-.40,-.02,e)),vec3(.24,.43,.82),smoothstep(-.02,.45,e)); }
// The afterglow that stands over the ridge where the sun has just gone, or is about to come.
vec3 dawnIn(vec3 n,vec3 s){ return vec3(1.25,.42,.13)*pow(max(dot(n.xz,normalize(s.xz)),0.)*.8+.2,1.6)*exp(-pow((s.y-.03)/.20,2.)); }
vec3 glowIn(float h){ float e=sunIn(h).y; return (sunLight(e)*.34+airIn(e)*.9+vec3(1.,.42,.12)*.30*smoothstep(.05,-.25,e)); }
`;

// How wide each of the six creases stands open. o: hour, open, wide, seed · th: away from the pole that looks at you
const GAPS = /* glsl */ `
float gapAt(float k,float th,vec4 o){ float s=fract(k*.381966+o.w*3.7), a=mix(.70,1.20,s)*mix(.40,1.,.5+.5*sin(uTime*1.05+k*.55+o.w*20.)); // they breathe: now six fine creases in a plain white ball, now six windows
  return o.z*a*(.098*exp(-th*1.65)+.024)*smoothstep(mix(1.75,2.75,s),mix(.75,1.5,s),th); }
`;

export class Paper {
  constructor(engine, vol, w) {
    this.w = w; this.n = 0; this.lamps = [];
    this.map(w);
    const sheet = this.sheet(), core = new THREE.InstancedBufferGeometry(), ball = new THREE.SphereGeometry(1, 40, 28);
    core.setIndex(ball.index); core.setAttribute('position', ball.attributes.position);
    this.d = new Float32Array(MAX * FLOATS); this.b = new THREE.InstancedInterleavedBuffer(this.d, FLOATS, 1); this.b.setUsage(THREE.DynamicDrawUsage);
    for (const g of [sheet, core]) { ['i0', 'i1', 'i2', 'i3'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = 0; }
    this.geo = [sheet, core];
    const u = (this.u = { uVolT: { value: vol }, uMini: { value: this.tex } });
    const m = (this.m = new THREE.Mesh(sheet, mat({ vs: SHEET_VS, fs: SHEET_FS, uniforms: u, side: THREE.DoubleSide }))), s = (this.s = new THREE.Mesh(sheet, mat({ vs: SHEET_VS, fs: 'void main(){}', uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } })));
    const c = (this.c = new THREE.Mesh(core, mat({ vs: CORE_VS, fs: CORE_FS, uniforms: u, side: THREE.DoubleSide })));
    for (const q of [m, s, c]) { q.frustumCulled = false; q.visible = false; } m.renderOrder = 2; c.renderOrder = 3; // the sheet first: only where it stands open does a ray have to walk
    engine.main.add(m, c); engine.shadows.add(s);
  }

  // Six leaves, each from the pole behind (s 0) to the pole in front (s 1): outside, inside and the cut edges.
  sheet() {
    const NU = 12, NS = 44, pos = [], aw = [], ix = [];
    for (let i = 0; i < 6; i++) {
      const at = (u, s, lay, wall) => { pos.push(u, s, i); aw.push(lay, wall); return pos.length / 3 - 1; };
      for (const lay of [1, 0]) { const a = pos.length / 3; for (let j = 0; j <= NS; j++) for (let k = 0; k <= NU; k++) at((k / NU) * 2 - 1, j / NS, lay, 0); for (let j = 0; j < NS; j++) for (let k = 0; k < NU; k++) { const p = a + j * (NU + 1) + k, q = p + NU + 1; ix.push(p, p + 1, q, p + 1, q + 1, q); } }
      for (const u of [-1, 1]) { const a = pos.length / 3; for (let j = 0; j <= NS; j++) { at(u, j / NS, 1, 1); at(u, j / NS, 0, 1); } for (let j = 0; j < NS; j++) { const p = a + j * 2; ix.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); } }
    }
    const g = new THREE.InstancedBufferGeometry(); g.setIndex(ix);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(aw, 2)); return g;
  }

  // The valley as it is, half a metre to a point: r how high (ground, trees and roofs), g wood, b houses, a their light at night, spread out.
  map(w) {
    const N = SIDE, C = (GRID - 1) / N, d = new Float32Array(N * N * 4), H = w.H, X = (i) => (i + 0.5) * C - HALF, I = (x) => Math.floor((x + HALF) / C);
    for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
      const fx = Math.min((i + 0.5) * C, GRID - 1.001), fz = Math.min((j + 0.5) * C, GRID - 1.001), a = fx | 0, b = fz | 0, u = fx - a, v = fz - b, q = b * GRID + a, h = (H[q] * (1 - u) + H[q + 1] * u) * (1 - v) + (H[q + GRID] * (1 - u) + H[q + GRID + 1] * u) * v;
      d[o] = h < LAKE.level ? LAKE.level : h;
    }
    const round = (x, z, R, f) => { for (let j = Math.max(0, I(z - R)); j <= Math.min(N - 1, I(z + R)); j++) for (let i = Math.max(0, I(x - R)); i <= Math.min(N - 1, I(x + R)); i++) f((j * N + i) * 4, Math.hypot(X(i) - x, X(j) - z) / R); };
    for (const t of w.trees) round(t.x, t.z, 2.5 * t.s, (o, r) => { if (r > 1) return; const y = t.y + 8.6 * t.s * (1 - r) ** 0.85; if (y > d[o]) { d[o] = y; d[o + 1] = 1; } });
    for (let i = 0; i < w.nBlocks; i++) {
      const x = w.rest[i * 7], y = w.rest[i * 7 + 1], z = w.rest[i * 7 + 2], a = w.half[i * 3], b = w.half[i * 3 + 1], c = w.half[i * 3 + 2], R = Math.min(1.1, Math.max(0.5, Math.max(a, c) * 0.8)), top = y + Math.min(b, 0.7);
      if (heightAt(H, x, z) + 0.7 > top) continue;
      round(x, z, R, (o, r) => { if (r > 1) return; if (top > d[o]) d[o] = top; d[o + 2] = 1; });
    }
    for (const s of w.structs) { let x = 0, z = 0; for (let i = s.first; i < s.first + s.count; i++) { x += w.rest[i * 7] / s.count; z += w.rest[i * 7 + 2] / s.count; } if (s.count > 60) round(x, z, 19, (o, r) => { if (r < 1) d[o + 3] = Math.max(d[o + 3], (1 - r) ** 2.2); }); }
    const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = THREE.DataUtils.toHalfFloat(d[i]);
    const t = (this.tex = new THREE.DataTexture(h, N, N, THREE.RGBAFormat, THREE.HalfFloatType)); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  }

  // o: seed, hour (a time of day that stands still; without it time races), open 0…1 (a flower of paper round a window), wide (of its creases), fold 0…1 (0 a flat
  // sheet of snow, 1 a ball), grown 0…1 (how much of the sheet is there), lit 0…1 (the light inside)
  add(x, y, z, r, q, o = {}) {
    if (this.n >= MAX) return; const d = this.d, b = this.n++ * FLOATS;
    d[b] = x; d[b + 1] = y; d[b + 2] = z; d[b + 3] = r; d[b + 4] = q[0]; d[b + 5] = q[1]; d[b + 6] = q[2]; d[b + 7] = q[3];
    d[b + 8] = o.hour ?? (U.uTime.value / DAY) % 1; d[b + 9] = o.open || 0; d[b + 10] = o.wide ?? 1; d[b + 11] = o.seed ?? 0.37; d[b + 12] = o.fold ?? 1; d[b + 13] = o.grown ?? 1; d[b + 14] = o.lit ?? 1; d[b + 15] = 0;
  }
  begin() { this.n = 0; }
  end() { const n = this.n; for (const g of this.geo) g.instanceCount = n; this.m.visible = this.s.visible = this.c.visible = n > 0; if (n) { this.b.clearUpdateRanges(); this.b.addUpdateRange(0, n * FLOATS); this.b.needsUpdate = true; } }
}

const ROT = 'vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); } vec3 qback(vec4 q, vec3 v){ return qrot(vec4(-q.xyz,q.w),v); }';
const THICK = 0.075;

const SHEET_VS = /* glsl */ `${HEAD}${ROT}${GAPS} attribute vec2 aw; attribute vec4 i0,i1,i2,i3; varying vec3 vP,vN,vT,vL; varying vec4 vU; flat varying vec4 vK; flat varying float vI; flat varying vec2 vG; varying float vD;
void main(){ float u=position.x, i=position.z, R=i0.w, k=mod(i+(u>0.?1.:0.),6.);
  // one leaf after the other, first one side, then the one across from it
  float ord=mod(i*3.+floor(i/2.),6.), f=clamp((i3.x-ord*.14)/.30,0.,1.); f=f*f*(3.-2.*f); f+=.045*sin(f*PI)*f; float c=smoothstep(0.,.10,f)*smoothstep(1.,.80,f), o=i2.y;
  float t0=0.; for(int j=0;j<3;j++) t0=asin(min(.9,.5*(gapAt(i,t0,i2)+gapAt(mod(i+1.,6.),t0,i2))*6./PI)); t0*=f;
  float s=position.y*(PI-t0), th=PI-s, L=PI/4., ff=max(f,1e-3);
  // the spine of the leaf: a round arc, or, while it is being folded, four stiff panels with a crease between them
  float sr=o>0.?min(s,PI*.5):s; vec2 arc=vec2(sin(sr*ff),1.-cos(sr*ff))/ff, pan=vec2(0.); float A=s*f, P=0.;
  for(int j=0;j<4;j++){ float a=(float(j)+.5)*L*f, l=clamp(s-float(j)*L,0.,L); pan+=l*vec2(cos(a),sin(a)); if(s>=float(j)*L) P=a; }
  if(o>0.&&s>PI*.5){ float w=s-PI*.5, d=w/10.*mix(1.,.66,o); for(int j=0;j<10;j++){ float v=(float(j)+.5)*d; A=PI*.5+v*(1.-o)-o*1.78*smoothstep(0.,.42,v); arc+=d*vec2(cos(A),sin(A)); } A=PI*.5+w*(1.-o)-o*1.78*smoothstep(0.,.42,w); }
  vec2 q=mix(arc,pan,c); A=mix(A,P,c); float size=mix(.47,1.,f); q*=size;
  float g=gapAt(k,th,i2)*f, rs=max(sin(s),1e-3), wl=mix(s*.57735,max(rs*PI/6.-g,0.),smoothstep(0.,.55,f)), x=u*wl, bend=smoothstep(.40,1.,f)*(1.-o*smoothstep(PI*.5,PI*.5+.5,s)), an=i*PI/3.+PI/6.;
  float b=x/rs; vec3 ra=vec3(cos(an),0.,sin(an)), tg=vec3(-sin(an),0.,cos(an)), ro=ra*cos(b*bend)+tg*sin(b*bend); vec3 p=mix(ra*q.x+tg*x*size,ro*q.x,bend); p.y=q.y-1.;
  vec3 N=normalize(mix(ra,ro,bend)*sin(A)-vec3(0.,cos(A),0.)), T=normalize(mix(tg,cross(ro,vec3(0.,1.,0.))*-1.,bend));
  float lip=smoothstep(.72,1.,abs(u))*min(1.,g/.05)*.030*f; p+=N*(lip-(1.-aw.x)*mix(.035,${f1(THICK)},f));
  float gr=i3.y; vG=vec2(gr,max(1.-f,o));
  vN=aw.y>.5?qrot(i1,T*sign(u)):qrot(i1,N*(aw.x>.5?1.:-1.)); vT=qrot(i1,T); vP=i0.xyz+qrot(i1,p*R); float pa=an+x/rs; vL=vec3(cos(pa)*sin(s),-cos(s),sin(pa)*sin(s)); vU=vec4(x,s,(1.-abs(u))*wl,g); vK=vec4(R,i2.w,i2.x,i3.z); vI=i; vD=aw.y>.5?1.+aw.x:-aw.x; vK.w*=f;
  if(gr<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; } gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

const SHEET_FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}${HOURS} uniform highp sampler3D uVolT; uniform highp sampler2DArray uTileN; varying vec3 vP,vN,vT,vL; varying vec4 vU; flat varying vec4 vK; flat varying float vI; flat varying vec2 vG; varying float vD;
vec4 vol(vec3 p){ return textureLod(uVolT,p,0.); }
float inHall(){ return uFold.w*uFoldA.w*smoothstep(.40,.60,vK.x); } // in the closed hall the light is turned up for the grass: the paper must not burn out in it
float line(float d,float w){ d/=w; return exp(-d*d); }
// Everything that stands in or out of the sheet. x across, s along a leaf, in radii.
float creases(vec2 q){ float h=.55*line(q.x,.0062), e=abs(q.x); for(int j=1;j<4;j++){ float d=(q.y-float(j)*PI/4.+.18-e*.577)*.866; h-=(j==2?.55:.42)*line(d,.0055)*smoothstep(.62,.0,e); } return h; }
void main(){ float R=vK.x, D=distance(uCam,vP), near=smoothstep(60.,6.,D/max(R,.3)); vec3 V=normalize(uCam-vP), n=normalize(vN); if(!gl_FrontFacing&&dot(n,V)<0.) n=-n; bool wall=vD>.5, back=vD>-.5&&!wall; vec3 T=normalize(vT), B=normalize(cross(n,T));
  vec2 q=vU.xy; float fresh=0.; if(vG.x<1.){ float fr=q.y+abs(q.x)*1.5-vG.x*4.9+(vol(vec3(q*.42,vI*.17)).r-.5)*2.2+(vol(vec3(q*1.7,vI*.31)).b-.5)*.8+.35; if(fr>0.) discard; fresh=smoothstep(-.30,0.,fr); } // the sheet grows from its middle, along its six arms first
  float e=.0022, h0=creases(q); vec3 l=vL, k3=l*R*.36+vK.y*1.7; vec4 a=vol(k3), b=vol(k3*2.7+.31), c4=vol(k3*7.1+.7); float m=.010;
  vec3 gv=vec3(vol(k3*2.7+.31+vec3(m,0.,0.)).b,vol(k3*2.7+.31+vec3(0.,m,0.)).b,vol(k3*2.7+.31+vec3(0.,0.,m)).b)-b.b;
  vec3 wq=abs(l); wq/=wq.x+wq.y+wq.z; vec3 k5=l*R*.62; vec2 t2=(texture(uTileN,vec3(k5.zy,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.x+(texture(uTileN,vec3(k5.xz,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.y+(texture(uTileN,vec3(k5.xy,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.z; vec3 gt=T*t2.x+B*t2.y;
  vec3 N=n; if(!wall){ // the planes between two creases catch the light a little differently: that is what makes it paper
    float br=0.; for(int j=1;j<4;j++) br+=smoothstep(-.012,.012,(q.y-float(j)*PI/4.+.18-abs(q.x)*.577)*.866); br=mod(br,2.)>1.?2.-mod(br,2.):mod(br,2.);
    N=normalize(n+T*(smoothstep(-.012,.012,q.x)*2.-1.)*.115+B*(br-.5)*.15-near*(T*(creases(q+vec2(e,0.))-h0)+B*(creases(q+vec2(0.,e))-h0))/e*.0030-(gv-dot(gv,n)*n)*near*.95+gt*near*.16); }
  float nls=dot(n,uSun), nl=dot(N,uSun), sh=sunAt(vP+uSun*R*(2.2*max(-nls,0.)+.10),n), ao=clamp(.96+h0*.16+(b.b-.5)*.10+(a.r-.5)*.10,.7,1.); vec3 al=mix(vec3(.86,.905,.97),vec3(.955,.962,.98),sat((ao-.72)*4.));
  float gap=smoothstep(.0,.02,vU.w), rim=exp(-vU.z/.028)*gap; if(wall) ao*=.55+.45*(vD-1.); if(back) ao*=.5;
  vec3 c=snowLit(al,N,V,vP,ao,sh,.55*near)*mix(vec3(1.),vec3(.74,.80,.93),smoothstep(.1,.9,nl)*sh), nw=N; float low=sat(.62-nw.y*.62); c+=al*((uSunCol*vec3(.80,1.,1.35)*.15+uBounce*.45)*low*ao+vec3(.10,.17,.30)*sat(.5-nl)+uZen*.22)*gAmb*(1.-.6*inHall());
  { float dull=1.-smoothstep(0.,.35,nl)*sh; vec3 s2=normalize(V*.5+vec3(0.,1.,0.)+uSun*.35); c*=1.+dull*(clamp((dot(N,s2)-dot(n,s2))*1.9,-.22,.22)+(dot(n,s2)-.45)*.20-.20*pow(1.-sat(dot(n,V)),2.)); c*=mix(vec3(1.),vec3(.93,.985,1.09),dull*sat(.7-n.y)); c*=1.-(1.-dull)*(clamp((dot(n,uSun)-dot(N,uSun))*.8,-.12,.16)); } // in the shade it is the planes and the grain that make a body of it, never a bright rim
  if(vG.y>.01){ float thru=sat(-dot(n,uSun)*sign(dot(n,V)))*vG.y; c+=al*uSunCol*gStar*vec3(1.,.93,.84)*thru*.42*(.75+.5*a.g)+uSunCol*gStar*vG.y*exp(-vU.z*vU.z/.00016)*(1.-gap*.8)*.55+vec3(.5,.7,1.)*fresh*.35; } // thin snow with the sun behind it; where it is going to be folded it is thinnest
  vec3 in_=glowIn(vK.z)*vK.w; c+=al*in_*(wall?mix(1.9,.75,vD-1.):back?.10+max(0.,1.-vU.y*1.2)*.9:rim*.24); // the light of the day in there lies on the cut edges
  { float H=inHall(), L=dot(c,vec3(.3,.6,.1)); c*=mix(vec3(.985,1.,1.045)/(1.+max(L-1.05,0.)*.17),vec3(1.)/(1.+max(L-.55,0.)*.32),H); } // and in the sun the grain has to stay visible
  gl_FragColor=vec4(fogged(c,vP),1.); }`;

const CORE_VS = /* glsl */ `${HEAD}${ROT} attribute vec4 i0,i1,i2,i3; varying vec3 vP; flat varying vec4 vQ,vO,vK; void main(){ if(i3.z<=.004||i3.x<.55){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 p=normalize(position); if(p.y>0.) p.y*=1.-i2.y; p*=${f1(1 - THICK - 0.006)}*mix(.6,1.,smoothstep(.55,.95,i3.x)); vO=i0; vQ=i1; vK=vec4(i2.x,i2.y,i2.w,i3.z); vP=i0.xyz+qrot(i1,p*i0.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

const CORE_FS = /* glsl */ `${HEAD}${LIGHT}${ROT}${HOURS} uniform sampler2D uMini; uniform vec2 uRes; varying vec3 vP; flat varying vec4 vQ,vO,vK;
const float S=${f1(SCALE)}, F0=${f1(FLOOR)}, E=${f1(TALL / SCALE)};
float lod=0.;
vec4 land(vec2 p){ vec2 w=p*S; vec4 m=textureLod(uMini,w/${f1(HALF * 2)}+.5,lod); float r=length(w); // beyond the valley the mountains go on, up to where the light ends
  if(r>150.) m.r+=smoothstep(150.,300.,r)*(74.+44.*nz(w*.013)+26.*abs(nz(w*.041+3.))); m.r=F0+m.r*E; return m; }
float high(vec2 p){ return land(p).r; }
void main(){ vec3 o=qback(vQ,(vP-vO.xyz)/vO.w), d=qback(vQ,normalize(vP-uCam)); if(dot(o,d)>0.&&vK.y<.01) o-=d*2.*dot(o,d); d.xz*=1.22; d=normalize(d); float h=vK.x; lod=clamp(log2(distance(uCam,vP)/(vO.w*uRes.y)*S*2.2)-.35,0.,4.); // no finer than can be seen, or it would flicker from afar
  vec3 s=sunIn(h), mo=-s+vec3(0.,.16,.0); mo=normalize(mo); float e=s.y, day=smoothstep(-.02,.12,e); vec3 key=day>.5?s:mo, kc=day>.5?sunLight(e):moonLight(mo.y)*(1.-day), air=airIn(e);
  // down to the ground, in longer steps the higher above it
  float t=0., was=0., y=0.; bool hit=false; if(o.y>.62&&d.y<0.) t=(.62-o.y)/d.y; was=t;
  for(int i=0;i<56;i++){ vec3 p=o+d*t; y=p.y-high(p.xz); if(y<.0015){ hit=true; break; } was=t; t+=max(y*.62,.0045+t*.004); if(t>5.||p.y>1.7&&d.y>0.) break; }
  vec3 c, sky=mix(air*1.15,mix(air*.55,air*1.9,smoothstep(-.1,.3,e)),sat(d.y)); sky+=sunLight(e)*(pow(sat(dot(d,s)),24.)*.5+pow(sat(dot(d,s)),5.)*.12);
  sky+=dawnIn(normalize(d*vec3(1.,.4,1.)),s)*1.3;
  { vec3 q=d*42., g=floor(q); vec3 r=h33(g); sky+=vec3(.8,.9,1.2)*step(.86,r.x)*smoothstep(.22,.02,length(fract(q)-.3-.4*r))*1.6*smoothstep(.0,-.22,e); }
  if(hit){ float a=was, b=t; for(int i=0;i<5;i++){ float m=(a+b)*.5; vec3 p=o+d*m; if(p.y<high(p.xz)) b=m; else a=m; } t=b; vec3 p=o+d*t; vec2 x=vec2(max(.0036,t*.0016),0.); vec4 m=land(p.xz); float hx=high(p.xz+x)-high(p.xz-x), hz=high(p.xz+x.yx)-high(p.xz-x.yx); vec3 N=normalize(vec3(-hx,2.*x.x,-hz));
    float g=(m.r-F0)/E, steep=1.-N.y; vec2 w=p.xz*S; float n=nz(w*.35), far_=smoothstep(110.,190.,length(w)); vec3 al=vec3(.86,.91,.99);
    float rock=smoothstep(.42,.70,steep+n*.08)*(1.-m.g)*(1.-m.b); al=mix(al,vec3(.20,.21,.26),rock*.85); float wood=max(m.g,far_*smoothstep(-.05,.35,nz(w*.05)+.3*n)*(1.-smoothstep(46.,78.,g))*.8); al=mix(al,mix(vec3(.030,.060,.055),vec3(.55,.63,.70),smoothstep(.35,.85,N.y)*.5),wood);
    bool ice=g<${f1(LAKE.level + 0.12)}; float wall=m.b*smoothstep(.35,.7,steep); al=mix(al,vec3(.26,.15,.095),wall);
    // its shadow, long at dawn, racing round
    float sh=1., q=.012; for(int i=0;i<14;i++){ vec3 u=p+key*q+vec3(0.,.004,0.); float k=u.y-high(u.xz); sh=min(sh,sat(.5+k/(q*.055+.002)*.5)); if(sh<.02||u.y>1.) break; q+=max(k*.55,.012+q*.16); }
    float nl=sat(dot(N,key)); c=al*(kc*(nl*sh*.92+.05)+air*(.42+.58*N.y)*.95+dawnIn(N,s)*.62); if(ice){ vec3 r=reflect(d,vec3(0.,1.,0.)); c=mix(vec3(.10,.20,.30)*(air*1.6+kc*sh*.35),air*1.5+kc*pow(sat(dot(r,key)),30.)*3.,.35+.5*pow(1.-sat(-d.y),3.)); }
    float ni=smoothstep(.10,-.12,e); float win=wall*step(.74,fract(sin(dot(floor(w*.80+.5),vec2(12.99,78.23)))*4375.5)); c+=ni*(vec3(1.,.44,.11)*(win*4.4+m.a*m.a*.36*al*(.35+.65*N.y)));
    float L=t*.9; vec3 T=exp(-vec3(.20,.27,.38)*L); c=c*T+(air*.95+dawnIn(d,s)*.8)*(1.-T); }
  else c=sky;
  // sun and moon themselves, small enough to walk round the valley
  for(int i=0;i<2;i++){ vec3 b=(i==0?s:mo)*vec3(.70,.60,.70)+vec3(0.,F0*.45,0.); float r=i==0?.050:.038; vec3 v=b-o; float a=dot(v,d), z=length(v-d*a), lit_=i==0?smoothstep(-.12,.02,e):smoothstep(.12,-.05,e); if(a<0.||hit&&a>t||lit_<=0.) continue; vec3 k=i==0?mix(vec3(5.5,1.5,.35),vec3(5.2,4.2,2.7),smoothstep(0.,.5,e)):vec3(1.25,1.5,1.9);
    c=mix(c,k,smoothstep(r,r*.86,z)*lit_); c+=k*.10*exp(-z*z/(r*r*5.))*lit_; }
  c=mix(vec3(.55,.62,.72)*(uZen+uBounce),c,vK.w); gl_FragColor=vec4(fogged(c,vP),1.); }`;
