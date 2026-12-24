// The Worldfold Snowball itself. Outside it is the plainest snowball there is: white, still, folded out of one sheet with six creases.
// Along the creases it stands open by a finger's breadth, and what is seen in there is no picture but a place: this very valley, baked
// into one small map with its trees and houses, and walked through by every ray that finds its way in. A day in there takes two and a half seconds.
import * as THREE from 'three';
import { GRID, HALF, heightAt, LAKE } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW, TILES, U } from './glsl.js';
import { NIGHT } from './night.js';

const MAX = 24, FLOATS = 16, SIDE = 768, f1 = (x) => Number(x).toFixed(4);
export const DAY = 2.5;            // seconds from one sunrise to the next
export const SCALE = 84;           // metres of the valley in one radius of the ball
const FLOOR = -0.62, TALL = 1.45;  // how deep below the middle the valley lies, how much steeper everything is

// The houses of the valley as a child would build them for a model: [across, along, half its length, half its width, eaves, ridge, stone, roof], seen
// from the middle of the building. roof: 0 flat, 1 a ridge along its length, 2 along its width, 3 a point. Everything in there is a little too large, or it would be lost.
const FIR = 2.5, BODY = {
  cottage: [1.6, [0, 0, 4.4, 3.3, 2.9, 6.3, 0, 1], [-3.0, 0.2, 0.6, 0.6, 7.6, 7.6, 1, 0]], barn: [1.5, [0, 0, 4.9, 3.9, 3.3, 7.4, 0, 1]], mill: [1.45, [0, 0, 2.9, 2.9, 10.2, 14.4, 0, 3]],
  tower: [1.2, [0, 0, 4.2, 4.2, 26, 36, 1, 3]], abbey: [1.35, [0, -2, 5.4, 8.8, 7, 13.4, 1, 2], [0, 8.4, 2.6, 2.6, 13.5, 19, 1, 3]], bridge: [1.3, [0, 0, 7.4, 1.7, 1.3, 1.3, 1, 0]],
  keep: [1.15, [0, -6.5, 6.6, 6.6, 17.6, 17.6, 1, 0], [-3.4, -9.9, 2, 2, 21, 27, 1, 3], [-17, 11.5, 2.5, 2.5, 7.8, 13, 1, 3], [17, 11.5, 2.5, 2.5, 7.8, 13, 1, 3], [0, 11.5, 4.5, 1.7, 9, 9, 1, 0], [0, 11.5, 17, 0.7, 5.6, 5.6, 1, 0], [0, -15.5, 17, 0.7, 5.6, 5.6, 1, 0], [-17, -2, 0.7, 13.4, 5.6, 5.6, 1, 0], [17, -2, 0.7, 13.4, 5.6, 5.6, 1, 0]],
};
const HOMES = Object.values(BODY).reduce((n, b) => n + b.length - 1, 0), MILL = 3;

// What the hour of the day does to the light in there. h: 0 sunrise, .25 noon, .5 sunset, .75 the middle of the night.
export const HOURS = /* glsl */ `
vec3 sunIn(float h){ float a=h*2.*PI; return normalize(vec3(cos(a)*.94,sin(a)*.78+.06,.52+.20*cos(a))); }
vec3 sunLight(float e){ return mix(vec3(3.5,2.02,.52),vec3(2.30,2.16,1.86),smoothstep(.10,.62,e))*smoothstep(-.06,.10,e); }
vec3 moonLight(float e){ return vec3(.085,.26,.80)*smoothstep(-.05,.25,e); }
vec3 airIn(float e){ return mix(mix(vec3(.010,.050,.205),vec3(.075,.23,.64),smoothstep(-.36,.0,e)),vec3(.24,.46,.92),smoothstep(-.02,.45,e)); }
// The afterglow that stands over the ridge where the sun has just gone, or is about to come.
vec3 dawnIn(vec3 n,vec3 s){ return vec3(1.35,.74,.22)*pow(max(dot(n.xz,normalize(s.xz)),0.)*.8+.2,1.6)*exp(-pow((s.y-.03)/.20,2.)); }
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
    const u = (this.u = { uVolT: { value: vol }, uMini: { value: this.tex }, uWood: { value: this.wood }, ...this.homes(w) });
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
    // Every spot knows the fir that reaches highest over it, or the nearest one beside it: the shader gives each its boughs, as fine as they can be seen.
    const T = new Float32Array(N * N * 4), best = new Float32Array(N * N).fill(-9), rnd = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); }, firs = []; let k = 0;
    for (const t of w.trees) { firs.push(t); for (let i = 0; i < 4; i++) { const a = rnd(++k) * 6.283, r = 2.6 + rnd(++k) * 5.2, x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r, s = t.s * (0.5 + rnd(++k) * 0.42), y = (Math.abs(x) < HALF - 3 && Math.abs(z) < HALF - 3) ? heightAt(H, x, z) : -99; if (y > LAKE.level + 0.35 && !w.structs.some((q) => q.count > 60 && Math.hypot(q.x - x, q.z - z) < (q.name === 'keep' ? 24 : 12))) firs.push({ x, y, z, s }); } }
    for (const t of firs) { const R = 2.75 * t.s; round(t.x, t.z, R * 1.8, (o, r) => { r *= 1.8; if (r > 1.75) return; const v = r < 1 ? 1000 + t.y + R * FIR * (1 - r) : -r; if (v <= best[o / 4]) return; best[o / 4] = v; T[o] = t.x; T[o + 1] = t.z; T[o + 2] = R; T[o + 3] = t.y + R * FIR; }); }
    const wh = new Uint16Array(T.length); for (let i = 0; i < T.length; i++) wh[i] = THREE.DataUtils.toHalfFloat(T[i]);
    const wt = (this.wood = new THREE.DataTexture(wh, N, N, THREE.RGBAFormat, THREE.HalfFloatType)); wt.magFilter = wt.minFilter = THREE.NearestFilter; wt.needsUpdate = true;
    for (const s of w.structs) { let x = 0, z = 0; for (let i = s.first; i < s.first + s.count; i++) { x += w.rest[i * 7] / s.count; z += w.rest[i * 7 + 2] / s.count; } if (s.count > 60) round(x, z, 19, (o, r) => { if (r < 1) d[o + 3] = Math.max(d[o + 3], (1 - r) ** 2.2); }); }
    const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = THREE.DataUtils.toHalfFloat(d[i]);
    const t = (this.tex = new THREE.DataTexture(h, N, N, THREE.RGBAFormat, THREE.HalfFloatType)); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  }

  homes(w) {
    const A = [], B = [], C = [], E = TALL / SCALE;
    for (const n in BODY) { const s = w.structs.find((q) => q.name === n), [k, ...l] = BODY[n], c = Math.cos(s.yaw), i = Math.sin(s.yaw); for (const [x, z, a, b, low, top, stone, roof] of l) {
      A.push(new THREE.Vector4((s.x + (x * c + z * i) * k) / SCALE, FLOOR + s.y * E, (s.z + (z * c - x * i) * k) / SCALE, stone)); B.push(new THREE.Vector4((a * k) / SCALE, (b * k) / SCALE, low * k * E, top * k * E));
      const q = (top - low) * E * SCALE; C.push(new THREE.Vector4(c, i, roof === 2 || roof === 3 ? q / a : 0, roof === 1 || roof === 3 ? q / b : 0)); } }
    return { uHa: { value: A }, uHb: { value: B }, uHc: { value: C } };
  }

  // o: seed, hour (a time of day that stands still; without it time races), open 0…1 (a flower of paper round a window), wide (of its creases), fold 0…1.2 (0 a flat
  // sheet of snow, 1 closed, 1.2 at rest), grown 0…1 (how much of the sheet is there), lit 0…1 (the light inside), night 0…1 (made of the night, its stars printed on it: what is left of one's own shadow)
  add(x, y, z, r, q, o = {}) {
    if (this.n >= MAX) return; const d = this.d, b = this.n++ * FLOATS;
    d[b] = x; d[b + 1] = y; d[b + 2] = z; d[b + 3] = r; d[b + 4] = q[0]; d[b + 5] = q[1]; d[b + 6] = q[2]; d[b + 7] = q[3];
    d[b + 8] = o.hour ?? (U.uTime.value / DAY) % 1; d[b + 9] = o.open || 0; d[b + 10] = o.wide ?? 1; d[b + 11] = o.seed ?? 0.37; d[b + 12] = o.fold ?? 1.2; // from 1.13 on the last leaf lies still
    d[b + 13] = o.grown ?? 1; d[b + 14] = o.lit ?? 1; d[b + 15] = o.night || 0;
  }
  begin() { this.n = 0; }
  end() { const n = this.n; for (const g of this.geo) g.instanceCount = n; this.m.visible = this.s.visible = this.c.visible = n > 0; if (n) { this.b.clearUpdateRanges(); this.b.addUpdateRange(0, n * FLOATS); this.b.needsUpdate = true; } }
}

const ROT = 'vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); } vec3 qback(vec4 q, vec3 v){ return qrot(vec4(-q.xyz,q.w),v); }';
const THICK = 0.042;

const SHEET_VS = /* glsl */ `${HEAD}${ROT}${GAPS} attribute vec2 aw; attribute vec4 i0,i1,i2,i3; varying vec3 vP,vN,vT,vL; varying vec4 vU; flat varying vec4 vK; flat varying float vI; flat varying vec2 vG; varying float vD; flat varying float vW;
void main(){ float u=position.x, i=position.z, R=i0.w, k=mod(i+(u>0.?1.:0.),6.);
  // one leaf after the other, first one side, then the one across from it
  float ord=mod(i*3.+floor(i/2.),6.), lf=(i3.x-ord*.14-.03)/.392, k1=clamp(lf/.6,0.,1.), f=pow(k1,1.35)*(1.75-.75*k1), aft=lf-.6; if(aft>0.) f=1.+.050*exp(-7.*aft)*sin(19.6*aft)*step(aft,.42); float c=smoothstep(0.,.10,f)*smoothstep(1.,.80,f), o=i2.y;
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
  float lip=smoothstep(.80,1.,abs(u))*min(1.,g/.05)*.013*f; p+=N*(lip-(1.-aw.x)*mix(.035,${f1(THICK)},f));
  float gr=i3.y; vG=vec2(gr,max(1.-f,o));
  vN=aw.y>.5?qrot(i1,T*sign(u)):qrot(i1,N*(aw.x>.5?1.:-1.)); vT=qrot(i1,T); vP=i0.xyz+qrot(i1,p*R); float pa=an+x/rs; vL=vec3(cos(pa)*sin(s),-cos(s),sin(pa)*sin(s)); vU=vec4(x,s,(1.-abs(u))*wl,g); vK=vec4(R,i2.w,i2.x,i3.z); vI=i; vD=aw.y>.5?1.+aw.x:-aw.x; vK.w*=f; vW=i3.w;
  if(gr<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; } gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

// It is not of this world: whatever the evening does to the valley, the ball keeps a clear white light of its own and clean blue shade, always equally
// bright for the eye (uMood.x is how far that is open), and takes only a little of the colours round it.
const OWN = /* glsl */ `
vec3 rSun(){ return uSunCol; } vec3 rZen(){ return uZen; } vec3 rBou(){ return uBounce; } vec3 rGlo(){ return uGlow; }
vec3 oSun,oZen,oBou,oGlo; float oK;
void own(){ float x=1./max(uMood.x,.25), k=mix(.34,1.,smoothstep(0.,1.1,dot(uSunCol,vec3(.2126,.7152,.0722))*uMood.x)); oK=x*k;
  oSun=mix(vec3(1.17,1.16,1.12)*oK,uSunCol,.05); oZen=mix(vec3(.300,.365,.470)*oK,uZen,.07); oBou=mix(vec3(.255,.310,.395)*oK,uBounce,.07); oGlo=mix(vec3(.06,.09,.14)*oK,uGlow,.05); }
// In the closed hall all other things are dark; it is not.
#ifdef FOLDED
#define OPENED gAmb=mix(gAmb,vec3(.80),.62);
#else
#define OPENED
#endif
// The staff and the fires may be seen on it, but they do not dye it.
vec3 pale(vec3 c){ return mix(vec3(.94,1.,1.10)*dot(c,vec3(.30,.50,.20)),c,.16); }
#define uSunCol oSun
#define uZen oZen
#define uBounce oBou
#define uGlow oGlo
`;

const SHEET_FS = /* glsl */ `${HEAD}${OWN}${LIGHT.replace('uLC[i].rgb', 'pale(uLC[i].rgb)')}${SNOW}${HOURS}${NIGHT} flat varying float vW; uniform highp sampler3D uVolT; uniform highp sampler2DArray uTileN; varying vec3 vP,vN,vT,vL; varying vec4 vU; flat varying vec4 vK; flat varying float vI; flat varying vec2 vG; varying float vD;
vec4 vol(vec3 p){ return textureLod(uVolT,p,0.); }
float inHall(){ return uFold.w*uFoldA.w*smoothstep(.40,.60,vK.x); } // in the closed hall the light is turned up for the grass: the paper must not burn out in it
float line(float d,float w){ d/=w; return exp(-d*d); }
// Everything that stands in or out of the sheet. x across, s along a leaf, in radii.
float creases(vec2 q){ float h=.55*line(q.x,.0062), e=abs(q.x); for(int j=1;j<4;j++){ float d=(q.y-float(j)*PI/4.+.18-e*.577)*.866; h-=(j==2?.55:.42)*line(d,.0055)*smoothstep(.62,.0,e); } return h; }
void main(){ own(); OPENED float R=vK.x, D=distance(uCam,vP), near=smoothstep(60.,6.,D/max(R,.3)), afar=smoothstep(9.,30.,D/max(R,.3)); vec3 V=normalize(uCam-vP), n=normalize(vN); if(!gl_FrontFacing&&dot(n,V)<0.) n=-n; bool wall=vD>.5, back=vD>-.5&&!wall; vec3 T=normalize(vT), B=normalize(cross(n,T));
  vec2 q=vU.xy; float fresh=0.; if(vG.x<1.){ float fr=q.y+abs(q.x)*1.5-vG.x*4.9+(vol(vec3(q*.42,vI*.17)).r-.5)*2.2+(vol(vec3(q*1.7,vI*.31)).b-.5)*.8+.35; if(fr>0.) discard; fresh=smoothstep(-.30,0.,fr); } // the sheet grows from its middle, along its six arms first
  float e=.0022, h0=creases(q); vec3 l=vL, k3=l*R*.36+vK.y*1.7; vec4 a=vol(k3), b=vol(k3*2.7+.31), c4=vol(k3*7.1+.7); float m=.010;
  vec3 gv=vec3(vol(k3*2.7+.31+vec3(m,0.,0.)).b,vol(k3*2.7+.31+vec3(0.,m,0.)).b,vol(k3*2.7+.31+vec3(0.,0.,m)).b)-b.b;
  vec3 wq=abs(l); wq/=wq.x+wq.y+wq.z; vec3 k5=l*R*.62; vec2 t2=(texture(uTileN,vec3(k5.zy,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.x+(texture(uTileN,vec3(k5.xz,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.y+(texture(uTileN,vec3(k5.xy,${TILES.indexOf('snow')}.)).rg*2.-1.)*wq.z; vec3 gt=T*t2.x+B*t2.y;
  vec3 N=n; if(!wall){ // the planes between two creases catch the light a little differently: that is what makes it paper
    float br=0.; for(int j=1;j<4;j++) br+=smoothstep(-.012,.012,(q.y-float(j)*PI/4.+.18-abs(q.x)*.577)*.866); br=mod(br,2.)>1.?2.-mod(br,2.):mod(br,2.);
    N=normalize(n+T*(smoothstep(-.012,.012,q.x)*2.-1.)*.115+B*(br-.5)*.15-near*(T*(creases(q+vec2(e,0.))-h0)+B*(creases(q+vec2(0.,e))-h0))/e*.0030-(gv-dot(gv,n)*n)*near*.95+gt*near*.16); }
  float nls=dot(n,uSun), nl=dot(N,uSun), sh=mix(.50,1.,sunAt(vP+uSun*R*(2.2*max(-nls,0.)+.10),n)), ao=clamp(.96+h0*.16+(b.b-.5)*.10+(a.r-.5)*.10,.7,1.); vec3 al=mix(vec3(.865,.915,.985),vec3(.955,.966,.982),sat((ao-.72)*4.));
  float gap=smoothstep(.0,.02,vU.w), rim=exp(-vU.z/.028)*gap; if(wall) ao*=.55+.45*(vD-1.); if(back) ao*=.5;
  vec3 c=snowLit(al,N,V,vP,ao,sh,.55*near)*mix(vec3(1.),vec3(.76,.81,.90),smoothstep(.1,.9,nl)*sh), nw=N; float low=sat(.62-nw.y*.62); c+=al*((uSunCol*vec3(.80,1.,1.35)*.15+uBounce*.45)*low*ao+vec3(.045,.075,.125)*oK*sat(.5-nl)+uZen*.20)*gAmb*(1.-.6*inHall());
  { float dull=1.-smoothstep(0.,.35,nl)*sh; vec3 s2=normalize(V*.5+vec3(0.,1.,0.)+uSun*.35); c*=1.+dull*(clamp((dot(N,s2)-dot(n,s2))*1.9,-.22,.22)+(dot(n,s2)-.45)*.20-.20*pow(1.-sat(dot(n,V)),2.)); c*=mix(vec3(1.),vec3(.93,.985,1.09),dull*sat(.7-n.y)); c*=1.-(1.-dull)*(clamp((dot(n,uSun)-dot(N,uSun))*.8,-.12,.16)); } // in the shade it is the planes and the grain that make a body of it, never a bright rim
  if(vG.y>.01){ float thru=sat(-dot(n,uSun)*sign(dot(n,V)))*vG.y; c+=al*uSunCol*gStar*vec3(1.,.985,.95)*thru*.42*(.75+.5*a.g)+uSunCol*gStar*vG.y*exp(-vU.z*vU.z/.00016)*(1.-gap*.8)*.55+vec3(.22,.36,.56)*oK*fresh*.35; } // thin snow with the sun behind it; where it is going to be folded it is thinnest
  if(vW>.003){ vec3 w=c*vec3(.030,.066,.20)+night(normalize(vL+vec3(0.,1e-4,0.)))*(back?1.6:2.4)+night(-V)*.8*vG.y; w+=vec3(.62,.82,1.25)*(rim*.85+fresh*fresh*2.6+(wall?1.1:0.)+max(-h0,0.)*.55+max(h0,0.)*.35); c=mix(c,w,vW); } // the stars are printed on it and fold along with it
  // Where it is cut the snow is ice: clear blue at the inner edge, white at the outer. Of the day in there only its brightness lies on it.
  vec3 in_=glowIn(vK.z)*vK.w; float lum=dot(in_,vec3(.25,.6,.15)); if(wall){ float w=vD-1.; vec3 ice=mix(vec3(.20,.50,.96),vec3(.93,1.01,1.10),smoothstep(.02,.80,w)); float leafy=vol(vec3(q.y*.9,w*3.1+q.y*.05,vI*.23)).b*.6+c4.b*.4-.5; c=ice*oK*(.52+.20*sat(dot(n,uSun)*.5+.5)+.14*w+.42*leafy)*(1.-.35*inHall())+(ice*lum+in_*.30)*.10*(1.-w); }
  else c+=vec3(.80,.97,1.20)*oK*exp(-vU.z*vU.z/.000050)*gap*vK.w*.38+al*(back?mix(vec3(lum),in_,.4)*(.08+max(0.,1.-vU.y*1.2)*.55):vec3(.30,.55,1.)*lum*rim*.20);
  { float o=vK.w*vG.y*step(1.571,vU.y), k=sat((vU.y-1.571)/1.45); if(o>0.) c+=al*oK*o*(mix(vec3(1.10,.72,.36),vec3(.22,.42,.86),smoothstep(.0,.62,k))*mix(1.15,.42,smoothstep(0.,.8,k))*(back?1.:.35))*(.6+.4*sat(dot(n,V))); } // warm at the foot of a petal, where the window shines on it, blue at its tip
  { float nv=sat(dot(n,V)); c*=mix(vec3(1.),vec3(.50,.70,.96),afar*max(smoothstep(.62,.12,nv)*.80,smoothstep(.30,-.35,nl)*.72)); } // far away a fine blue edge and a bluer shade part it from the bright snow behind
  { float H=inHall(), L=dot(c,vec3(.3,.6,.1)); c*=mix(vec3(.985,1.,1.045)/(1.+max(L-1.05,0.)*.17),vec3(1.)/(1.+max(L-.55,0.)*.32),H); } // and in the sun the grain has to stay visible
  gl_FragColor=vec4(mix(fogged(c,vP),c,.65),1.); }`;

const CORE_VS = /* glsl */ `${HEAD}${ROT} attribute vec4 i0,i1,i2,i3; varying vec3 vP; flat varying vec4 vQ,vO,vK; void main(){ if(i3.z<=.004||i3.x<.55){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 p=normalize(position); if(p.y>0.) p.y*=1.-i2.y; p*=${f1(1 - THICK - 0.006)}*mix(.6,1.,smoothstep(.55,.95,i3.x)); vO=i0; vQ=i1; vK=vec4(i2.x,i2.y,i2.w,i3.z); vP=i0.xyz+qrot(i1,p*i0.w); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

const CORE_FS = /* glsl */ `${HEAD}${LIGHT}${ROT}${HOURS} uniform sampler2D uMini, uWood; uniform vec4 uHa[${HOMES}], uHb[${HOMES}], uHc[${HOMES}]; uniform vec2 uRes; varying vec3 vP; flat varying vec4 vQ,vO,vK;
const float S=${f1(SCALE)}, F0=${f1(FLOOR)}, E=${f1(TALL / SCALE)}, W=${f1(HALF * 2)};
float lod=0., px=0., peaks=1.; // px: metres of the little valley under one pixel
float ground(vec2 p){ vec2 w=p*S; float h=textureLod(uMini,w/W+.5,lod).r, r=length(w); // beyond the valley the mountains go on, up to where the light ends
  if(r>150.) h+=smoothstep(150.,300.,r)*(74.+44.*nz(w*.013)+26.*abs(nz(w*.041+3.)))*peaks; return F0+h*E; }
// The fir that reaches highest here: three tiers of boughs, each with its load of snow. T: where it stands, how wide, how high; q: how far from the trunk, 1 at the tips.
float tree(vec2 p,out vec4 T,out float q){ vec2 w=p*S; T=textureLod(uWood,w/W+.5,0.); if(T.z<=0.){ q=9.; return -9.; } q=length(w-T.xy)/T.z; if(q>=1.) return -9.; float x=q*3., i=floor(x), f=x-i; return F0+(T.w-T.z*${f1(FIR)}*(i+mix(.40*f,1.,smoothstep(.66,1.,f)))/3.)*E; }
float high(vec2 p){ vec4 T; float q; return max(ground(p),tree(p,T,q)); }
// A house of the model: four walls and a roof. How far away it is met, 9 if it is not. L: the place on it, seen from its middle.
float home(int i,vec3 o,vec3 d,out vec3 N,out vec3 L){ vec4 A=uHa[i], B=uHb[i], C=uHc[i]; vec3 p=o-A.xyz, v; p=vec3(p.x*C.x-p.z*C.y,p.y,p.x*C.y+p.z*C.x); v=vec3(d.x*C.x-d.z*C.y,d.y,d.x*C.y+d.z*C.x); vec2 sg=vec2(v.x<0.?-1.:1.,v.z<0.?-1.:1.), iv=1./(vec2(v.x,v.z)+sg*1e-5), ta=(-sg*B.xy-p.xz)*iv, tb=(sg*B.xy-p.xz)*iv; float a=max(ta.x,ta.y), b=min(tb.x,tb.y); N=ta.x>ta.y?vec3(-sg.x,0.,0.):vec3(0.,0.,-sg.y); L=vec3(0.); if(a>=b||b<0.) return 9.;
  for(int j=0;j<4;j++){ vec3 n=j<2?vec3(j==0?C.z:-C.z,1.,0.):vec3(0.,1.,j==2?C.w:-C.w); float dn=dot(n,v), t=(B.w-dot(n,p))/(abs(dn)<1e-5?1e-5:dn); if(dn<0.){ if(t>a){ a=t; N=normalize(n); } } else b=min(b,t); }
  if(a>=b||a<=0.) return 9.; L=p+v*a; if(L.y<-6.*E) return 9.; N=vec3(N.x*C.x+N.z*C.y,N.y,-N.x*C.y+N.z*C.x); return a; }
float shade(vec3 p,vec3 key){ float sh=1., q=.010; for(int i=0;i<16;i++){ vec3 u=p+key*q; float k=u.y-high(u.xz); sh=min(sh,sat(.5+k/(q*.045+.0015)*.5)); if(sh<.02||u.y>.45) break; q+=clamp(k*.5,.008+q*.10,.16); } if(sh>.02){ vec3 n,l; for(int i=0;i<${HOMES};i++) if(home(i,p,key,n,l)<8.){ sh=0.; break; } } return sh; }
void main(){ vec3 o=qback(vQ,(vP-vO.xyz)/vO.w), d=qback(vQ,normalize(vP-uCam)); if(dot(o,d)>0.&&vK.y<.01) o-=d*2.*dot(o,d); d.xz*=1.10; d=normalize(d); float h=vK.x; px=distance(uCam,vP)/(vO.w*uRes.y)*S*1.5; lod=clamp(log2(px*2.)-.2,0.,4.); // no finer than can be seen, or it would flicker from afar
  vec3 s=sunIn(h), mo=normalize(-s+vec3(0.,.16,0.)); float e=s.y, day=smoothstep(-.02,.12,e), ni=smoothstep(.08,-.12,e); vec3 key=day>.5?s:mo, kc=day>.5?sunLight(e):moonLight(mo.y)*(1.-day), air=airIn(e);
  // An open window looks no longer down on the valley but across it, from a hill, towards where the sun of that hour stands, or the moon.
  float wide=vK.y*vK.y*(3.-2.*vK.y); if(wide>.001){ vec3 uw=qback(vQ,vec3(0.,1.,0.)), u0=normalize(vec3(uw.x+1e-4,0.,uw.z)), r0=cross(vec3(0.,-1.,0.),u0), k0=e>-.04?s:mo; float az=atan(k0.x,k0.z)*.80+.20; vec3 f=normalize(vec3(sin(az),-.07,cos(az))), r1=normalize(cross(f,vec3(0.,1.,0.))), u1=cross(r1,f); vec2 a=vec2(dot(d,r0),dot(d,u0)), b=vec2(dot(o,r0),dot(o,u0));
    peaks=mix(1.,.34,wide); vec3 o1=-vec3(f.x,0.,f.z)*.74; for(int i=0;i<${HOMES};i++){ vec2 v=o1.xz-uHa[i].xz; float l=length(v); o1.xz+=v/max(l,1e-3)*max(.33-l,0.); } o1.y=max(ground(o1.xz)+.13,F0+.24); o1+=(r1*b.x+u1*b.y)*.03; o=mix(o,o1,wide); d=normalize(mix(d,normalize(f+(r1*b.x+u1*b.y)*.40+(r1*a.x+u1*a.y)*1.3),wide)); }
  // down to the ground, in longer steps the higher above it
  float t=0., was=0., y=0.; bool hit=false; if(o.y>.46&&d.y<0.) t=(.46-o.y)/d.y; was=t;
  for(int i=0;i<72;i++){ vec3 p=o+d*t; y=p.y-high(p.xz); if(y<.0012){ hit=true; break; } was=t; t+=max(y*.50,.0036+t*.003); if(t>5.||p.y>1.7&&d.y>0.) break; }
  if(!hit&&wide>0.&&y<.05&&t<5.) hit=true;
  if(hit){ float a=was, b=t; for(int i=0;i<6;i++){ float m=(a+b)*.5; vec3 p=o+d*m; if(p.y<high(p.xz)) b=m; else a=m; } t=b; }
  int at=-1; vec3 HN=vec3(0.,1.,0.), HL=vec3(0.); { float m=hit?t:5.; vec3 n,l; for(int i=0;i<${HOMES};i++){ float k=home(i,o,d,n,l); if(k<m){ m=k; at=i; HN=n; HL=l; } }
    { vec4 A=uHa[${MILL}], B=uHb[${MILL}], C=uHc[${MILL}]; vec3 q=o-A.xyz, v; q=vec3(q.x*C.x-q.z*C.y,q.y,q.x*C.y+q.z*C.x); v=vec3(d.x*C.x-d.z*C.y,d.y,d.x*C.y+d.z*C.x); float k=(B.y*1.22-q.z)/v.z; if(k>0.&&k<m){ vec2 r=(q+v*k).xy-vec2(0.,B.z*.86); r.y*=${f1(1 / TALL)}; float an=uTime*.9; r=vec2(r.x*cos(an)-r.y*sin(an),r.x*sin(an)+r.y*cos(an))*S; vec2 u=abs(r); float w2=min(u.x,u.y), l2=max(u.x,u.y); if(l2<9.5&&w2<max(.95,px*.6)&&l2>.4){ m=k; at=99; HN=vec3(C.y,0.,C.x)*(v.z>0.?-1.:1.); HL=vec3(w2,l2,0.); } } } // and the mill turns
    if(at>=0){ t=m; hit=true; } }
  float to=pow(.5+.5*dot(normalize(d.xz+1e-4),normalize(s.xz)),2.2); // deep blue above, down to gold where the sun has just gone or is about to come
  vec3 rim_=mix(mix(vec3(.030,.095,.300),mix(vec3(.15,.27,.62),vec3(1.30,.70,.23),to),smoothstep(-.36,.02,e)),vec3(.50,.72,1.04),smoothstep(.10,.55,e)), top_=mix(mix(vec3(.006,.024,.105),vec3(.055,.17,.60),smoothstep(-.30,.04,e)),vec3(.09,.28,.86),smoothstep(0.,.5,e));
  vec3 c, sky=mix(rim_,top_,1.-exp(-max(d.y,0.)*5.5)); sky+=sunLight(e)*(pow(sat(dot(d,s)),40.)*.30+pow(sat(dot(d,s)),6.)*.07);
  { vec3 q=d*42., g=floor(q); vec3 r=h33(g); sky+=vec3(.8,.9,1.2)*step(.86,r.x)*smoothstep(.22,.02,length(fract(q)-.3-.4*r))*1.6*smoothstep(.0,-.22,e); }
  if(hit){ vec3 p=o+d*t, N, al; vec2 w=p.xz*S; float ao=1., spec=0., own=0.; bool ice=false; vec4 T; float q; float th=tree(p.xz,T,q), gh=ground(p.xz), rad=length(w);
    if(at==99){ N=normalize(HN+vec3(0.,.35,0.)); al=mix(vec3(.90,.93,.97),vec3(.30,.17,.10),smoothstep(.55,.25,HL.x)); }
    else if(at>=0){ // the houses: snow on the roof, thick at the eaves, walls of wood or stone, and in the evening somebody lights the lamps
      N=HN; vec4 B=uHb[at]; float k=uHa[at].w, H=(HL.y)/E, eav=B.w-max(abs(HL.x)*uHc[at].z,abs(HL.z)*uHc[at].w)-HL.y; bool wall=N.y<.2; al=vec3(.93,.96,1.);
      if(wall&&eav>.62*E){ vec3 n2=vec3(N.x*uHc[at].x-N.z*uHc[at].y,0.,N.x*uHc[at].y+N.z*uHc[at].x); float u=(abs(n2.x)>.5?HL.z:HL.x)*S, cw=k<.5?2.7:3.0, ch=k<.5?4.4:4.6; vec2 c2=vec2(u/cw+.5,H/ch), id=floor(c2), f=fract(c2); float fw=px*.45/cw; al=k<.5?vec3(.34,.185,.10)*(.82+.18*step(.5,fract(H*1.2))):vec3(.40,.45,.56)*(.88+.12*step(.5,fract(H*.6+floor(u*.5)*.5)));
        float win=smoothstep(.27+fw,.27-fw,abs(f.x-.5))*smoothstep(.30+fw,.30-fw,abs(f.y-.5))*step(0.,id.y), on=step(.26,h11(dot(id,vec2(7.13,3.7))+float(at)*5.1+floor(n2.x*2.+n2.z)*2.3)); al=mix(al,vec3(.05,.08,.14),win); own=win*on; ao=.55+.45*sat(eav/(1.8*E)); }
      else if(!wall&&k<.5&&N.y<.96&&at!=1){ vec2 r=abs(HL.xz)/B.xy; bool X=uHc[at].w>uHc[at].z; float u=(X?HL.x:HL.z)*S/4.2+.5, fw=px*.4/4.2, win=smoothstep(.20+fw,.20-fw,abs(fract(u)-.5))*smoothstep(.15,.12,abs((X?r.y:r.x)-.52)); al=mix(al,vec3(.05,.08,.14),win); own=win*1.1; } } // and one in the slope of the roof, or from above nobody would see that there is somebody at home
    else if(th>gh){ vec2 r=(w-T.xy)/max(q*T.z,1e-3); float i=floor(q*3.), f=q*3.-i, sd=fract(T.x*.37+T.y*.71), side=dot(r,vec2(.55,-.83)), fine=smoothstep(1.4,.5,px*3./T.z), aa=px*1.6/T.z+.10, rough=nz(w*1.55+sd*9.)*.62+nz(w*3.7)*.38*fine; // the snow lies on top and on the side the wind comes from, in ragged patches; below it is dark
      float bare=smoothstep(-aa,aa,q*1.22-.66-side*.50+rough*.55); N=normalize(vec3(r.x,.80,r.y)); al=mix(vec3(.94,.97,1.),mix(vec3(.030,.110,.090),vec3(.060,.155,.100),sd),bare*.93); ao=(.60+.40*(1.-q))*(1.-.22*smoothstep(.80,1.,f)*fine); }
    else { vec2 x=vec2(max(.0060,px/S),0.); N=normalize(vec3(ground(p.xz-x)-ground(p.xz+x),2.*x.x,ground(p.xz-x.yx)-ground(p.xz+x.yx))); float g=(gh-F0)/E, n=nz(w*.35), far_=smoothstep(110.,190.,rad), rock=smoothstep(.40,.66,1.-N.y+n*.08); al=mix(vec3(.92,.955,1.),vec3(.215,.245,.32),rock*.88);
      al=mix(al,mix(vec3(.05,.10,.12),vec3(.62,.72,.82),smoothstep(.35,.85,N.y)*.6),far_*smoothstep(-.05,.35,nz(w*.05)+.3*n)*(1.-smoothstep(46.,78.,g))*.75); N=normalize(N+vec3(nz(w*.16),0.,nz(w*.16+7.))*.07*(1.-far_)); ice=g<${f1(LAKE.level + 0.1)}; if(q<1.7) ao=mix(.50,1.,smoothstep(.75,1.7,q)); }
    float nl=dot(N,key), sh=nl>0.?shade(p+N*.004,key):0.; vec3 amb=air*(.50+.50*N.y)*1.05+dawnIn(N,s)*.12;
    c=al*(kc*(smoothstep(0.,mix(.36,1.,sat(e*1.4)),nl)*sh*.95+.02)+amb*ao);
    if(ice){ vec3 n3=normalize(vec3(nz(w*.8),16.,nz(w*.8+9.))), r=reflect(d,n3); float fr=.10+.90*pow(1.-sat(-d.y),3.), k=sat(dot(r,key)), cr=smoothstep(.055,.0,abs(nz(w*.11)+.35*nz(w*.31)))*smoothstep(1.2,.3,px); float dr=smoothstep(.12,.55,nz(w*.075+3.)+.45*nz(w*.27))*.75; c=mix(mix(vec3(.055,.20,.33)*(air*2.0+kc*sh*.40),air*1.4+dawnIn(r,s)*.5,fr)+vec3(.65,.85,1.)*cr*(air*.4+kc*sh*.16),c*.92,dr)+kc*sh*(pow(k,9.)*.50+pow(k,120.)*6.)*(1.-dr); float tw=nz(w*1.35+vec2(uTime*.9,0.))+nz(w*1.9-vec2(0.,uTime*.8)); c+=kc*sh*smoothstep(.95,1.35,tw)*pow(k,2.5)*2.4*(1.-dr)*smoothstep(1.4,.4,px); }
    // warm light: in the windows, on the snow in front of them, and a lantern here and there along the ways
    if(ni>0.){ vec3 warm=vec3(1.,.52,.15); float m=textureLod(uMini,w/W+.5,0.).a; c+=ni*warm*(own*5.8+pow(m,1.4)*.95*al*(.4+.6*N.y)*(at>=0?.22:1.)); if(rad<112.&&at<0){ vec2 g=floor(w/17.); vec3 q3=h33(vec3(g,3.7)); vec2 r=(q3.xy*.6+.2+g)*17.-w; float l=dot(r,r), on=step(.60,h21(g+.5)), z2=.32+.36*q3.z; if(!ice&&th<=gh) c+=ni*on*warm*(smoothstep(z2+px*.8,z2*.6,sqrt(l))*6.*(.5+q3.z*.7)+al*(1.1*exp(-l*.42)+.26*q3.z*exp(-l*.05))); } }
    float L=t*.85; vec3 Tr=exp(-vec3(.13,.19,.29)*L); c=c*Tr+mix(air*.95+dawnIn(d,s)*.14,rim_*.80,wide)*(1.-Tr); }
  else c=sky;
  { vec4 A=uHa[1]; vec3 b=vec3(A.x,A.y+uHb[1].w,A.z); float s2=0., tz=hit?t:9.; if(d.y<-.02) for(int i=0;i<16;i++){ float v=float(i)/15., y2=b.y+v*22.*E, k=(y2-o.y)/d.y; if(k<=0.||k>tz) continue; vec2 q=(o+d*k).xz-b.xz; float m=v*22.; q-=vec2(sin(m*.35-uTime*1.3)*(.25+m*.055)+m*.20,cos(m*.27-uTime*1.1)*(.2+m*.05)+m*.09)/S; float w2=(.34+m*.075)/S; s2+=exp(-dot(q,q)/(w2*w2))*(1.-v)*.30*min(1.,m*.8); } c=mix(c,air*1.15+kc*.55+ni*vec3(.10,.13,.20),min(s2,.62)); } // somebody is at home: one thread of smoke
  // sun and moon themselves, small enough to walk round the valley
  for(int i=0;i<2;i++){ vec3 b=(i==0?s:mo)*vec3(.66,.56,.66)+vec3(0.,F0*.40,0.); float r=(i==0?.044:.034)*(1.+wide*.9); vec3 v=b-o; float a=dot(v,d), z=length(v-d*a), lit_=i==0?smoothstep(-.12,.02,e):smoothstep(.12,-.05,e), aa=max(px/S*1.4,r*.06); if(a<0.||hit&&a>t||lit_<=0.) continue; vec3 k=i==0?mix(vec3(6.4,3.3,.9),vec3(5.6,4.9,3.5),smoothstep(0.,.5,e)):vec3(1.9,2.2,2.7);
    if(i==1){ vec3 u=v-d*a; k*=mix(.42,1.,smoothstep(-.4,.5,dot(u/r,normalize(vec3(.8,.35,-.4))))); } c=mix(c,k,smoothstep(r+aa,r-aa,z)*lit_); c+=k*(.10*exp(-z*z/(r*r*4.))+.05*exp(-z*z/(r*r*22.)))*lit_; }
  float x=mix(.5/max(uMood.x,.3),1.,.22); c=mix(vec3(.045,.13,.36),c,vK.w)*x; gl_FragColor=vec4(mix(fogged(c,vP),c,.7),1.); }`;
