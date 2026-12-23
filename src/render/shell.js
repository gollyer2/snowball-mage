// The pieces a snowball is packed from. The same 52 pieces fly in and close when it forms, and fly apart when it
// breaks; every path is worked out on the graphics card from one number, so the processor has nothing to do with them.
import * as THREE from 'three';
import { rng } from '../core/util.js';
import { LAKE } from '../world/height.js';
import { BALL, BALL_FS, BALL_UNIFORMS, cells } from './balls.js';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';
import { HEIGHT } from './terrain.js';

// How the pieces move. ring: torn from the snow, round the ball and in · dart: needles that hang in the air, then
// shoot in · grow: crystals growing over it from below · fold: petals of a flat flower folding up · burst: apart ·
// back: a burst played backwards · crush: pulled into the middle · lift: straight up out of the ground
export const M = { ring: 1, dart: 2, grow: 3, fold: 4, burst: 5, back: 6, crush: 7, lift: 8 };
const MAX = 22, FLOATS = 24;

// Every cell of the sphere becomes a solid piece: a rounded face, walls, and an inner face.
function pieces() {
  const pos = [], A = [], B = [], ix = [], r = rng(5), v = new THREE.Vector3(), w = new THREE.Vector3();
  cells.forEach((c) => {
    const u = new THREE.Vector3(Math.abs(c.y) < 0.9 ? 0 : 1, Math.abs(c.y) < 0.9 ? 1 : 0, 0).cross(c).normalize(), t = new THREE.Vector3().crossVectors(c, u);
    // Seen from the middle of the ball, every border between two cells is a straight line: cut a square down by them.
    let P = [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]];
    for (const o of cells) {
      if (o === c || o.distanceTo(c) > 1.3) continue;
      w.subVectors(o, c); const n0 = c.dot(w), nx = u.dot(w), ny = t.dot(w), side = (p) => n0 + p[0] * nx + p[1] * ny, Q = [];
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], da = side(a), db = side(b); if (da <= 0) Q.push(a); if (da * db < 0) { const k = da / (da - db); Q.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } }
      P = Q;
    }
    const E = [];
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], n = Math.max(1, Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.11)); for (let k = 0; k < n; k++) E.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    const n = E.length, mx = E.reduce((s, p) => s + p[0], 0) / n, my = E.reduce((s, p) => s + p[1], 0) / n, r1 = r(), r2 = r();
    const put = (k, d, rim, wall) => { // one ring of points, shrunk towards the middle by k, at depth d
      const at = pos.length / 3;
      for (const p of E) { v.copy(c).addScaledVector(u, mx + (p[0] - mx) * k).addScaledVector(t, my + (p[1] - my) * k).normalize(); pos.push(v.x, v.y, v.z); A.push(c.x, c.y, c.z, d); B.push(r1, r2, rim, wall); }
      return at;
    };
    const point = (d, wall) => { const at = pos.length / 3; v.copy(c).addScaledVector(u, mx).addScaledVector(t, my).normalize(); pos.push(v.x, v.y, v.z); A.push(c.x, c.y, c.z, d); B.push(r1, r2, 1, wall); return at; };
    const band = (a, b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; ix.push(a + i, a + j, b + i, a + j, b + j, b + i); } };
    const top = [put(1, 1, 0, 0), put(0.86, 1, 0.3, 0), put(0.55, 1, 0.7, 0), put(0.25, 1, 0.9, 0)], mid = point(1, 0);
    band(top[0], top[1]); band(top[1], top[2]); band(top[2], top[3]); for (let i = 0; i < n; i++) ix.push(top[3] + i, top[3] + ((i + 1) % n), mid);
    const side = [put(1, 1, 0, 1), put(1, 0.5, 0, 1), put(1, 0, 0, 1)]; band(side[1], side[0]); band(side[2], side[1]);
    const low = put(0.5, 0, 0.6, 1), deep = point(0.04, 1); band(low, side[2]); for (let i = 0; i < n; i++) ix.push(low + ((i + 1) % n), low + i, deep);
  });
  const g = new THREE.InstancedBufferGeometry(); g.setIndex(ix);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('pA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('pB', new THREE.Float32BufferAttribute(B, 4));
  return g;
}

// Six-sided crystals on a ball, in their own coordinates: across (x, z) and along (y, 0..1).
function spikes(count = 38) {
  const pos = [], A = [], B = [], r = rng(29), G = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, q = Math.sqrt(1 - y * y), a = i * G, c = new THREE.Vector3(Math.cos(a) * q + (r() - 0.5) * 0.3, y + (r() - 0.5) * 0.3, Math.sin(a) * q + (r() - 0.5) * 0.3).normalize();
    const L = 0.55 + r() * 0.45, W = 0.8 + r() * 0.5, tw = r() * 6.28, sk = r() * 0.3, R = [0, 1, 2, 3, 4, 5].map((k) => { const e = tw + (k / 6) * Math.PI * 2, m = 0.85 + r() * 0.3; return [Math.cos(e) * m, Math.sin(e) * m]; });
    const tip = [(r() - 0.5) * 0.5, 1, (r() - 0.5) * 0.5], v = (p) => { pos.push(...p); A.push(c.x, c.y, c.z, L); B.push(W, i / count, r(), 0); }, rings = [[0, 1], [0.60 + sk * 0.3, 0.86]];
    for (let k = 0; k < 6; k++) { const p = R[k], n = R[(k + 1) % 6], b = (e, s) => [e[0] * s[1], s[0], e[1] * s[1]]; v(b(p, rings[0])); v(b(n, rings[0])); v(b(n, rings[1])); v(b(p, rings[0])); v(b(n, rings[1])); v(b(p, rings[1])); v(b(p, rings[1])); v(b(n, rings[1])); v(tip); }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('pA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('pB', new THREE.Float32BufferAttribute(B, 4));
  return g;
}

// A snowflake: six arms, each with its branches, drawn on the angles of a ball. Laid flat it is a star, bent it is a
// cage of frost that closes over the ball. Every stem knows where it starts, where it goes and when it begins to grow.
export function fern() {
  const pos = [], A = [], B = [], ix = [], r = rng(41), stems = [], stem = (arm, th, la, dt, dl, L, w, born, n) => {
    const at = pos.length / 3; stems.push({ arm, th, la, dt, dl, L, w, born }); for (let i = 0; i <= n; i++) for (const [s, h] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) { pos.push(i / n, s, h); A.push(arm, th, la, L); B.push(dt, dl, w, born); }
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = at + i * 4 + k, b = at + i * 4 + ((k + 1) % 4); ix.push(a, b, a + 4, b, b + 4, a + 4); }
  };
  for (let a = 0; a < 6; a++) {
    const arm = (a * Math.PI) / 3; stem(arm, 0.02, 0, 1, 0, Math.PI - 0.06, 0.040, 0, 26);
    for (let j = 0; j < 13; j++) {
      const th = 0.16 + j * 0.212, big = j % 2 === 1, L = 0.56 * Math.sin(Math.min(Math.PI * 0.94, th + 0.24)) * (big ? 1 : 0.5) + 0.03; if (th + L * 0.5 > Math.PI - 0.12) break;
      for (const s of [-1, 1]) {
        stem(arm, th, 0, 0.5, s * 0.866, L, big ? 0.026 : 0.019, th / Math.PI, 4);
        if (big && L > 0.26) for (let m = 1; m < 4; m++) { const u = m * 0.24, l = L * 0.30 * (1.1 - u * 0.7); stem(arm, th + 0.5 * L * u, s * 0.866 * L * u, 1, 0, l, 0.013, th / Math.PI + 0.10 + u * 0.12, 2); stem(arm, th + 0.5 * L * u, s * 0.866 * L * u, -0.5, s * 0.866, l * 0.8, 0.013, th / Math.PI + 0.10 + u * 0.12, 2); }
      }
    }
  }
  const g = new THREE.InstancedBufferGeometry(); g.setIndex(ix);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('pA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('pB', new THREE.Float32BufferAttribute(B, 4));
  return { g, stems };
}

export const slots = (g, n, max) => {
  const d = new Float32Array(max * n * 4), b = new THREE.InstancedInterleavedBuffer(d, n * 4, 1); b.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) g.setAttribute('s' + i, new THREE.InterleavedBufferAttribute(b, 4, i * 4));
  g.instanceCount = 0; return { g, d, b };
};
export const TURN = 'vec3 turn(vec3 a,float w,vec3 v){ float c=cos(w),s=sin(w); return v*c+cross(a,v)*s+a*dot(a,v)*(1.-c); }';

const VS = /* glsl */ `${HEAD}${BALL}${HEIGHT}${TURN}
attribute vec4 pA,pB,s0,s1,s2,s3,s4,s5; varying vec3 vP,vL,vN; flat varying vec4 vK,vQ; flat varying vec3 vO; varying vec4 vW; varying float vD;
// s0 middle, radius · s1 turn · s2 kind, seed, hot, inner radius (share) · s3 how it moves, time, floor, window · s4 direction, strength · s5 raw, apart, open, heat
void main(){
  int k=int(s2.x+.5), wy=int(s3.x+.5), way=wy%20, half_=wy/20; if(half_>0&&(half_==1)!=(pA.x>0.)){ gl_Position=vec4(2.,2.,2.,1.); return; } float R=s0.w, seed=s2.y, F=s3.y, fl=s3.z, W=s3.w; bool st=cut(k); const float g=13.;
  vec3 q3=h33(vec3(pB.x*91.7+seed*37.,pB.y*47.3+seed*11.3,pB.x*7.1+pB.y*3.3)), l=st?position:bent(position), c=st?pA.xyz:bent(pA.xyz);
  float dep=pA.w, d=skin(k,l,R,seed,s5.x), open=s5.z, heat=s5.w, sc=1., tw=0.;
  vec3 mid=c*R*mix(s2.w,1.,.55), N=qrot(s1,c), S=s0.xyz+qrot(s1,mid), P=S, E; vec3 ax=normalize(q3*2.-1.+.001);
  if(way==${M.ring}){ // torn from the snow, round the ball and in
    float ord=mix(q3.x,N.y*.5+.5,.5), u=clamp((F*(1.+W)-ord)/W,0.,1.); if(u<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
    float in_=pow(u,2.3), up=1.-pow(1.-u,2.2); vec3 o=S-s0.xyz; float rs=length(o.xz), th=atan(o.z,o.x)-(2.2+1.5*q3.y)*(1.-u)*s4.w, R0=1.25+R*1.05+1.5*q3.z, rr=mix(R0,rs,in_);
    vec2 xz=s0.xz+vec2(cos(th),sin(th))*rr; P=vec3(xz.x,mix(fl-.15,S.y,up),xz.y)+N*R*.6*(1.-u)*smoothstep(0.,.45,u);
    sc=smoothstep(0.,.16,u)*mix(.42,1.,smoothstep(.25,.97,u)); open=max(open,1.-smoothstep(.93,1.,u)); tw=pow(1.-u,1.2)*(3.+5.*q3.x); E=turn(ax,tw,qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid)); }
  else if(way==${M.dart}){ // needles hang in the air all round, then shoot in one after another and spread into their place
    float ord=q3.x*.85+.15*(1.-N.y)*.5, u=clamp((F*(1.+W)-ord)/W,0.,1.); if(u<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
    float go=pow(clamp((u-.42)/.50,0.,1.),2.2), fat=mix(.13,1.,smoothstep(.90,1.,u)), lon=mix(2.1,1.,smoothstep(.90,1.,u)), D=(1.0+R*1.5+1.4*q3.y)*(1.-go); vec3 M=normalize(N+(q3-.5)*.5*(1.-go));
    P=S+M*D+vec3(0.,sin(uTime*2.3+q3.z*9.)*.06*(1.-go),0.); E=qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid); float a=dot(E,N); E=(N*a*lon+(E-N*a)*fat)*smoothstep(0.,.25,u); open=max(open,1.-smoothstep(.95,1.,u)); heat=max(heat,1.-u); }
  else if(way==${M.grow}){ // out of the ball itself, from below upwards, a little too far and back
    float ord=(N.y*.5+.5)*.82+q3.x*.18, u=clamp((F*(1.+W)-ord)/W,0.,1.); if(u<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
    float b=1.+2.9*pow(u-1.,3.)+1.9*pow(u-1.,2.); P=S-N*R*(1.-s2.w)*.55*(1.-b); E=qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid); float a=dot(E,N); E=N*a*b+(E-N*a)*smoothstep(0.,.8,u); open=max(open,1.-smoothstep(.8,1.,u)); heat=max(heat,1.-u); }
  else if(way==${M.fold}){ // a flower laid out flat: every petal bends upwards until the tips meet
    float sec=PI/3., ph=atan(c.z,c.x), id=floor(ph/sec+.5), mi=id*sec, de=atan(l.z,l.x)-mi; de=mod(de+PI,2.*PI)-PI; float th=acos(clamp(-l.y,-1.,1.)), lag=.12*fract(id*.37+.5);
    float f0=clamp((F-lag)/(1.-.12),0.,1.), fo=f0*f0*(3.-2.*f0), K=mix(.05,1.,fo)/R, h=R*mix(s2.w,1.+d,dep)-R, a=th*R, x=sin(a*K)/K+h*sin(a*K), y=(1.-cos(a*K))/K-h*cos(a*K), wide=de*R*sin(th)/max(x,R*.12), an=mi+wide+(1.-fo)*(1.-fo)*2.2;
    float grown=smoothstep(th*.55,th*.55+.45,F*3.4); vec3 q=vec3(cos(an)*x,y-R,sin(an)*x)*vec3(1.); P=s0.xyz+q; E=vec3(0.); sc=1.; if(grown<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } P=mix(s0.xyz-vec3(0.,R,0.),P,mix(.6,1.,grown)); open=max(open,1.-smoothstep(.9,1.,fo)); }
  else if(way==${M.burst}||way==${M.back}){
    float T=way==${M.burst}?F:max(W-F,0.); vec3 H=s4.xyz; float sp=s4.w*(.45+.95*q3.x); vec3 v=normalize(N+H*(.55+.6*q3.y)+(q3-.5)*.8)*sp; v.y+=s4.w*.28; float into=dot(v,H); if(into<0.) v-=H*into*1.6; // nothing flies into what it has hit
    float hh=R*(1.-s2.w)*.26, fy=fl+hh, tl=0.; vec2 at; for(int i=0;i<2;i++){ tl=(v.y+sqrt(max(v.y*v.y+2.*g*max(S.y-fy,0.),0.)))/g; at=S.xz+v.xz*tl; fy=max(ground(at).x,${(LAKE.level).toFixed(2)})+hh; }
    float vb=min((g*tl-v.y)*.30,3.6), tb=2.*vb/g;
    if(k==6||k==7||k==0||k==11) l+=(textureLod(uVolT,l*2.7+seed,0.).rgb-.5)*.26*open*(k==6||k==7?1.:.6); // torn, not cut
    if(T<tl) P=S+v*T-vec3(0.,.5*g*T*T,0.); else { float q=min(T-tl,tb); P=vec3(at.x,fy,at.y)+vec3(v.x,0.,v.z)*.36*q+vec3(0.,vb*q-.5*g*q*q,0.); }
    tw=(3.+8.*q3.y)*min(T,tl+tb)*sign(q3.z-.5); E=turn(ax,tw,qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid));
    if(way==${M.burst}){ float end=smoothstep(W-1.3*q3.z-.4,W-.02-1.*q3.z,T); P.y-=end*hh*2.6; sc=1.-end*.4; } else sc=smoothstep(0.,.16,F); open=max(open,smoothstep(0.,.06,T)); }
  else if(way==${M.crush}){ // the middle has become too heavy
    float e=pow(clamp(F*(1.15+q3.x*.25)-.12*q3.y,0.,1.),2.6); vec3 o=S-s0.xyz; P=s0.xyz+turn(vec3(0.,1.,0.),e*3.4,o)*(1.-e*.97); sc=1.-e*.86; open=max(open,smoothstep(.0,.25,F)); tw=e*5.; E=turn(ax,tw,qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid)); heat=max(heat,smoothstep(0.,.7,F)); }
  else { // straight up out of the ground, whole
    float e=1.-pow(1.-F,2.2); P=S; E=qrot(s1,l*R*mix(s2.w,1.+d,dep)-mid); open=max(open,(1.-F)*.7); P.y-=(1.-e)*W; }
  // Until it has been pressed home the edges of a piece are worn round and keep a gap to the next one.
  E*=1.-.09*open; E-=qrot(s1,l)*R*.05*open*smoothstep(.45,.0,pB.z)*dep;
  // Two halves that have not met yet stand apart.
  if(s5.y!=0.) P+=qrot(s1,vec3(sign(c.x)*s5.y,0.,0.));
  // Each piece knows how it has turned.
  vP=P+E*sc; vL=l*mix(1.,mix(s2.w,1.,dep),pB.w); vN=way==${M.fold}?vec3(0.,1.,0.):qrot(s1,l); if(way==${M.burst}||way==${M.back}||way==${M.ring}) vN=normalize(mix(vN,normalize(E+1e-4),open*.8));
  vD=d; vK=vec4(s2.xyz,R); vec4 qt=vec4(ax*sin(tw*.5),cos(tw*.5)); vQ=vec4(qt.w*s1.xyz+s1.w*qt.xyz+cross(qt.xyz,s1.xyz),qt.w*s1.w-dot(qt.xyz,s1.xyz)); vO=s0.xyz; vW=vec4(pB.w,pB.w>.5?dep:k==7&&way==${M.burst}?3.+min(heat,1.):1.+step(.3,open)*(way==4?0.:1.),pB.z,pB.w>.5?heat:s5.x); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;

export class Shells {
  constructor(engine, vol, uH) {
    this.list = []; this.now = 0;
    const u = { ...BALL_UNIFORMS(vol), uH }, g = pieces();
    this.a = slots(g, 6, MAX);
    const m = (this.m = new THREE.Mesh(g, mat({ uniforms: u, vs: VS, fs: BALL_FS, side: THREE.DoubleSide }))), s = (this.s = new THREE.Mesh(g, mat({ uniforms: u, vs: VS, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } })));
    m.frustumCulled = s.frustumCulled = false; m.renderOrder = 2; m.visible = s.visible = false; engine.main.add(m); engine.shadows.add(s);

    // Crystals standing out of a ball: s0 middle, radius · s1 turn · s2 how far grown, length, thickness, light inside · s3 seed, foot (share of the radius)
    const c = spikes(), cv = /* glsl */ `${HEAD}${BALL} attribute vec4 pA,pB,s0,s1,s2,s3; varying vec3 vP,vN; varying vec4 vS;
      void main(){ float R=s0.w, W=.30, u=clamp((s2.x*(1.+W)-fract(pB.y*7.+s3.x))/W,0.,1.); if(u<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } float b=1.+2.7*pow(u-1.,3.)+1.7*pow(u-1.,2.);
        vec3 c=pA.xyz, x=normalize(cross(abs(c.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),c)), z=cross(c,x), p=c*R*(s3.y+position.y*pA.w*s2.y*b)+(x*position.x+z*position.z)*R*s2.z*pB.x*smoothstep(0.,.5,u);
        vP=s0.xyz+qrot(s1,p); vN=qrot(s1,normalize(x*position.x+z*position.z+c*.25)); vS=vec4(position.y,pB.z,s2.w,1.-u); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
    this.c = slots(c, 4, 10);
    const cm = (this.cm = new THREE.Mesh(c, mat({
      uniforms: u, vs: cv, side: THREE.DoubleSide, fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler3D uVolT; varying vec3 vP,vN; varying vec4 vS;
      void main(){ vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; float sh=sunAt(vP,N), nv=sat(dot(N,V)), y=vS.x; vec3 R=reflect(-V,N); vec4 n=textureLod(uVolT,vP*.9+vS.y*5.,0.);
        vec3 c=lit(mix(vec3(.72,.85,.95),vec3(.26,.62,.84),smoothstep(.05,.65,y+(n.r-.5)*.4)),N,V,vP,.10,0.,1.,sh,.7,vec3(.4,.8,1.)); c+=skyLight(R)*(.14+.9*pow(1.-nv,3.))+uSunCol*pow(sat(dot(R,uSun)),90.)*sh*6.;
        c+=vec3(.16,.50,.74)*pow(sat(dot(normalize(-V+N*.4),uSun)),2.)*uSunCol*.9+vec3(.08,.36,.62)*(.35+.65*y); c+=vec3(.4,.9,1.4)*(vS.z*(.35+1.6*smoothstep(.7,1.,y))+vS.w*2.4); c+=smoothstep(.62,.8,n.b)*skyLight(N)*.5; // white cracks inside
        gl_FragColor=vec4(fogged(c,vP),1.); }`,
    }))), cs = (this.cs = new THREE.Mesh(c, mat({ uniforms: u, vs: cv, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } })));
    cm.frustumCulled = cs.frustumCulled = false; cm.renderOrder = 2; cm.visible = cs.visible = false; engine.main.add(cm); engine.shadows.add(cs);
    this.spiky = [];

    // Snowflakes: s0 middle, radius · s1 turn · s2 how far grown, how far closed (0 flat, 1 round), light, spin · s3 size while flat
    const { g: f } = fern(), fv = /* glsl */ `${HEAD}${BALL} attribute vec4 pA,pB,s0,s1,s2,s3; varying vec3 vP,vC; varying vec4 vS;
      void main(){ float R=s0.w, G=s2.x*1.45, u=clamp((G-pB.w)/.42,0.,1.), t=position.x, tt=min(t,u); if(u<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } float thin=pow(clamp((u-tt)*5.,0.,1.),.75)*mix(1.,.62,t); vec2 d=vec2(pB.x,pB.y), q=pA.yz+d*pA.w*tt+vec2(-d.y,d.x)*position.y*pB.z*thin;
        float F=s2.y, ka=mix(.05,1.,F), S=mix(s3.x,1.,F), rho=1./ka, ph=q.x*S*ka, an=pA.x+s2.w; vec3 ra=vec3(cos(an),0.,sin(an)), si=vec3(-sin(an),0.,cos(an)), v=(vec3(0.,-cos(ph),0.)+ra*sin(ph))*rho+si*q.y*S; v=normalize(v)*(rho+(.018+position.z*pB.z*.85*thin)*mix(1.4,1.,F)); vec3 p=v+vec3(0.,rho-1.,0.);
        vP=s0.xyz+qrot(s1,p*R); vC=qrot(s1,normalize(v)); vS=vec4(tt,abs(position.y),s2.z,1.-smoothstep(0.,.5,u-t)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
    this.f = slots(f, 4, 12);
    const fm = (this.fm = new THREE.Mesh(f, mat({
      uniforms: u, vs: fv, side: THREE.DoubleSide, fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} varying vec3 vP,vC; varying vec4 vS;
      void main(){ vec3 V=normalize(uCam-vP), N=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(N,V)<0.) N=-N; float sh=sunAt(vP,N), nv=sat(dot(N,V)); vec3 R=reflect(-V,N);
        vec3 c=lit(vec3(.80,.90,.98),N,V,vP,.22,0.,1.,sh,.8,vec3(.5,.8,1.)); c+=skyLight(R)*(.22+.9*pow(1.-nv,3.))+uSunCol*(pow(sat(dot(R,uSun)),70.)*7.+pow(sat(dot(-V,uSun)),6.)*.5)*sh; c+=vec3(.07,.26,.44)*(1.-.5*vS.y)+vec3(.45,1.1,1.7)*(vS.z*(.35+.9*(1.-vS.y))+vS.w*1.6);
        gl_FragColor=vec4(fogged(c,vP),1.); }`,
    }))), fs = (this.fs = new THREE.Mesh(f, mat({ uniforms: u, vs: fv, fs: 'void main(){}', side: THREE.DoubleSide, extra: { colorWrite: false } })));
    fm.frustumCulled = fs.frustumCulled = false; fm.renderOrder = 2; fm.visible = fs.visible = false; engine.main.add(fm); engine.shadows.add(fs);
    this.ferny = [];
  }

  // o: { way, x, y, z, r, q, kind, seed, hot, inner, f, floor, win, dx, dy, dz, k, raw, apart, open, heat, t0, life, cool, half (1: only the cold half of a ball of fire and ice, 2: only the hot one) }
  // With t0 the time comes from the clock (a burst); without it the owner sets f every frame.
  add(o) { if (this.list.length >= MAX) { const i = this.list.findIndex((e) => e.t0 !== undefined); this.list.splice(Math.max(i, 0), 1); } this.list.push(o); return o; }
  drop(o) { const i = this.list.indexOf(o); if (i >= 0) this.list.splice(i, 1); }
  // Breaks a ball where it is. o: { r, q, seed, kind, k speed, d where to, life, heat, cool, inner, raw }
  burst(p, o) { const d = o.d || [0, 1, 0]; return this.add({ way: M.burst, x: p[0], y: p[1], z: p[2], r: o.r, q: o.q || [0, 0, 0, 1], kind: o.kind || 0, seed: o.seed ?? 0.37, hot: o.hot || 0, inner: o.inner ?? 0.35, floor: o.floor ?? p[1], k: o.k ?? 6, dx: d[0], dy: d[1], dz: d[2], heat: o.heat ?? 1, cool: o.cool ?? 0.5, raw: o.raw ?? 0, half: o.half || 0, t0: this.now, life: o.life ?? 5 }); }
  clear() { this.list.length = this.spiky.length = this.ferny.length = 0; }
  // Time has run back: what burst since then never did.
  after(now) { this.list = this.list.filter((e) => e.t0 === undefined || e.t0 <= now); }

  update(now) {
    this.now = now; const { d } = this.a; let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) { const o = this.list[i]; if (o.t0 !== undefined && (now > o.t0 + o.life || now < o.t0 - 1)) this.list.splice(i, 1); }
    for (const o of this.list) {
      const T = o.t0 !== undefined ? Math.max(0, now - o.t0) : 0, f = o.t0 !== undefined ? T : o.f, b = n * FLOATS, q = o.q;
      d[b] = o.x; d[b + 1] = o.y; d[b + 2] = o.z; d[b + 3] = o.r; d[b + 4] = q[0]; d[b + 5] = q[1]; d[b + 6] = q[2]; d[b + 7] = q[3];
      d[b + 8] = o.kind; d[b + 9] = o.seed; d[b + 10] = o.hot || 0; d[b + 11] = o.inner ?? 0.4; d[b + 12] = o.way + 20 * (o.half || 0); d[b + 13] = f; d[b + 14] = o.floor; d[b + 15] = o.win ?? o.life ?? 0.5;
      d[b + 16] = o.dx || 0; d[b + 17] = o.dy || 0; d[b + 18] = o.dz || 0; d[b + 19] = o.k ?? 1; d[b + 20] = o.raw || 0; d[b + 21] = o.apart || 0; d[b + 22] = o.open || 0; d[b + 23] = o.cool ? Math.exp(-T * o.cool) * (o.heat ?? 1) : o.heat || 0; n++;
    }
    this.a.g.instanceCount = n; this.m.visible = this.s.visible = n > 0; if (n) { this.a.b.clearUpdateRanges(); this.a.b.addUpdateRange(0, n * FLOATS); this.a.b.needsUpdate = true; }

    const e = this.c.d; n = 0;
    for (const o of this.spiky) { if (n >= 10) break; const b = n * 16, q = o.q; e[b] = o.x; e[b + 1] = o.y; e[b + 2] = o.z; e[b + 3] = o.r; e[b + 4] = q[0]; e[b + 5] = q[1]; e[b + 6] = q[2]; e[b + 7] = q[3]; e[b + 8] = o.grown; e[b + 9] = o.long ?? 0.5; e[b + 10] = o.thick ?? 0.105; e[b + 11] = o.light || 0; e[b + 12] = o.seed; e[b + 13] = o.foot ?? 0.7; e[b + 14] = e[b + 15] = 0; n++; }
    this.c.g.instanceCount = n; this.cm.visible = this.cs.visible = n > 0; if (n) { this.c.b.clearUpdateRanges(); this.c.b.addUpdateRange(0, n * 16); this.c.b.needsUpdate = true; }
    this.spiky.length = 0;

    const h = this.f.d; n = 0;
    for (const o of this.ferny) { if (n >= 12) break; const b = n * 16, q = o.q; h[b] = o.x; h[b + 1] = o.y; h[b + 2] = o.z; h[b + 3] = o.r; h[b + 4] = q[0]; h[b + 5] = q[1]; h[b + 6] = q[2]; h[b + 7] = q[3]; h[b + 8] = o.grown ?? 1; h[b + 9] = o.fold ?? 1; h[b + 10] = o.light || 0; h[b + 11] = o.spin || 0; h[b + 12] = o.flat ?? 0.5; h[b + 13] = h[b + 14] = h[b + 15] = 0; n++; }
    this.f.g.instanceCount = n; this.fm.visible = this.fs.visible = n > 0; if (n) { this.f.b.clearUpdateRanges(); this.f.b.addUpdateRange(0, n * 16); this.f.b.needsUpdate = true; }
    this.ferny.length = 0;
  }
}
