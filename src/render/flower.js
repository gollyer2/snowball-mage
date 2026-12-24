// The flower of ice that opens in the air under the mage's feet, bears one push, and falls down in splinters.
import * as THREE from 'three';
import { heightAt } from '../world/height.js';
import { HEAD, LIGHT, mat, SNOW } from './glsl.js';

const TAU = Math.PI * 2;

// One crystal: long, flat, pointed at both ends. It starts at x, z and lies along the angle a.
function crystal(G, x, z, a, L, w, h, y = 0) {
  const ca = Math.cos(a), sa = Math.sin(a), at = (s, u, v) => [x + ca * s - sa * u, y + v, z + sa * s + ca * u], side = [[w, 0], [0, h], [-w, 0], [0, -h]];
  const seed = Math.random(), c = at(L * 0.5, 0, 0), S = [L * 0.16, L * 0.74], A = at(0, 0, 0), B = at(L, 0, 0);
  const tri = (p, q, r) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const mx = (p[0] + q[0] + r[0]) / 3 - c[0], my = (p[1] + q[1] + r[1]) / 3 - c[1], mz = (p[2] + q[2] + r[2]) / 3 - c[2]; if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (const o of [p, q, r]) { G.p.push(...o); G.n.push(nx, ny, nz); G.c.push(...c, seed); G.s.push(Math.hypot(x, z), Math.hypot(o[0] - x, o[2] - z) / L); }
  };
  for (let k = 0; k < 4; k++) {
    const m = side[k], n = side[(k + 1) % 4], a0 = at(S[0], ...m), a1 = at(S[0], ...n), b0 = at(S[1], ...m), b1 = at(S[1], ...n);
    tri(A, a0, a1); tri(a0, b0, b1); tri(a0, b1, a1); tri(b0, B, b1);
  }
}

// Six arms with three pairs of branches, twigs on the longest, and two hexagons that hold it all together.
function flower() {
  const G = { p: [], n: [], c: [], s: [] };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU, ca = Math.cos(a), sa = Math.sin(a);
    crystal(G, ca * 0.05, sa * 0.05, a, 0.95, 0.040, 0.034);
    crystal(G, ca * 0.90, sa * 0.90, a, 0.20, 0.060, 0.022);
    for (const [d, L, w] of [[0.31, 0.36, 0.030], [0.50, 0.33, 0.028], [0.69, 0.22, 0.024]]) for (const s of [-1, 1]) {
      const b = a + (s * Math.PI) / 3; crystal(G, ca * d, sa * d, b, L, w, 0.022);
      if (L > 0.3) for (const t of [-1, 1]) crystal(G, ca * d + Math.cos(b) * L * 0.55, sa * d + Math.sin(b) * L * 0.55, b + (t * Math.PI) / 3, 0.12, 0.018, 0.014);
    }
    for (const [R, w] of [[0.17, 0.030], [0.40, 0.026]]) crystal(G, ca * R, sa * R, a + (2 * Math.PI) / 3, R, w, 0.024, 0.004);
  }
  const g = new THREE.BufferGeometry(), at = (l, k) => new THREE.BufferAttribute(new Float32Array(l), k);
  g.setAttribute('position', at(G.p, 3)); g.setAttribute('normal', at(G.n, 3)); g.setAttribute('aC', at(G.c, 4)); g.setAttribute('aS', at(G.s, 2));
  return g;
}

// uT: seconds since it opened, seconds since it broke, how long the pieces last, turn · uPl: the ground below · uAt.w: size
const VS = /* glsl */ `${HEAD}
  attribute vec4 aC; attribute vec2 aS; uniform vec4 uT, uPl, uAt; uniform vec3 uDir; varying vec3 vP, vN; varying vec4 vI;
  vec3 rot(vec3 v, vec3 ax, float a){ return v*cos(a)+cross(ax,v)*sin(a)+ax*dot(ax,v)*(1.-cos(a)); }
  void main(){
    float r=aS.x+aS.y*.3, g=smoothstep(r*.62-.30,r*.62+.16,uT.x/.075); g*=1.+.16*sin(min(g*PI,PI))*step(uT.x,.12);
    float a=uT.w-.9*exp(-uT.x*16.), c0=cos(a), s0=sin(a); mat2 m=mat2(c0,s0,-s0,c0);
    vec3 C=vec3(m*aC.xz,aC.y).xzy, Q=vec3(m*(position.xz-aC.xz),position.y-aC.y).xzy, N=vec3(m*normal.xz,normal.y).xzy;
    C.xz*=mix(.25,1.,g); Q*=g; C.y+=-.10*(1.-dot(aC.xz,aC.xz)*.8)*sin(min(uT.x*15.,PI))*exp(-uT.x*5.); // it gives a little under the foot
    vec3 P=uAt.xyz+(C+Q)*uAt.w, M=uAt.xyz+C*uAt.w; float k=1.;
    if(uT.y>0.){
      float t=uT.y, s=aC.w; vec3 h=h31(s*97.+uT.w*13.), h2=h31(s*41.+7.); vec3 o=normalize(vec3(C.x,.0,C.z)+(h-.5)*.4);
      vec3 v=o*(.8+2.6*h.x)+uDir*(.25+.3*h.y)+vec3(0.,-.6-1.8*h.z,0.); float gr=12.5, w=.02, tl=0.;
      for(int i=0;i<2;i++){ vec2 e=M.xz+v.xz*tl-uAt.xz; float y0=max(M.y-(uPl.y+uPl.x*e.x+uPl.z*e.y)-w,0.); tl=(v.y+sqrt(v.y*v.y+2.*gr*y0))/gr; }
      float b=max(gr*tl-v.y,0.)*.24, T=2.*b/gr, u=clamp(t-tl,0.,T), q=min(t,tl); vec3 D=v*q; D.y-=.5*gr*q*q; D.xz+=v.xz*.3*u; D.y+=b*u-.5*gr*u*u;
      float an=min(t,tl+T)*(4.+12.*h2.x); vec3 ax=normalize(h2-.5); k=smoothstep(1.,.70,t/uT.z)*smoothstep(.5,1.7,distance(M+D,uCam)); P=M+rot(P-M,ax,an)*k+D; N=rot(N,ax,an);
    }
    vP=P; vN=N; vI=vec4(g,step(1e-5,uT.y),aC.w,r); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); if(k<.01||g<.01) gl_Position=vec4(2.,2.,2.,1.); }`;

const FS = /* glsl */ `${HEAD}${LIGHT}${SNOW}
  uniform vec4 uT; varying vec3 vP, vN; varying vec4 vI;
  void main(){
    vec3 V=normalize(uCam-vP), N=normalize(vN); if(dot(N,V)<0.) N=-N; vec3 tl=h31(vI.z*53.)-.5; float nv=sat(dot(N,V)), sh=sunAt(vP,N); vec3 R=reflect(-V,N), sky=skyLight(vec3(0.,1.,0.));
    float flaw=smoothstep(.25,.85,nz(vP.xz*17.+vP.y*23.+vI.z*40.)), thru=pow(sat(dot(-V,uSun)),2.5);
    vec3 deep=mix(vec3(.05,.20,.40),vec3(.36,.66,.90),sat(pow(1.-nv,1.5)*.6+.4*tl.x+.28)), c=deep*(sky*1.3+uSunCol*(.30+.75*sh)*(.5+1.5*thru))+vec3(.55,.80,.96)*flaw*(sky*.34+uSunCol*.18*(.3+.7*sh));
    c=mix(c,skyLight(R)*1.25,(.06+.94*pow(1.-nv,4.5))*.85)+uSunCol*sh*(pow(sat(dot(R,uSun)),180.)*8.+pow(sat(dot(R,uSun)),22.)*.5);
    c=mix(c,snowLit(vec3(.87,.93,.99),N,V,vP,1.,sh,.7),smoothstep(.55,.95,vN.y+nz(vP.xz*14.)*.25)*.45*(1.-vI.y));
    // Light runs out along the arms as it opens, and flares once more as it gives way.
    float run=exp(-pow((vI.w*1.25-uT.x*13.)*2.4,2.)), open=exp(-uT.x*9.), snap=vI.y*exp(-uT.y*9.);
    c+=vec3(.50,1.05,1.70)*(open*.42+run*1.1*(1.-vI.y)+snap*.9)*(.45+.8*pow(1.-nv,1.5)); c+=vec3(.07,.18,.29)*(1.-vI.y); c+=lamps(vP,N,vec3(.45,.6,.7),.4);
    gl_FragColor=vec4(fogged(c,vP),1.); }`;

export class Flowers {
  constructor(engine, H) {
    const g = flower(); this.H = H; this.life = 1.7; this.k = 0;
    this.pool = [0, 1, 2].map(() => {
      const u = { uT: { value: new THREE.Vector4(0, 0, this.life, 0) }, uPl: { value: new THREE.Vector4() }, uAt: { value: new THREE.Vector4() }, uDir: { value: new THREE.Vector3() } };
      const mk = (scene, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.visible = false; scene.add(o); return o; };
      const m = mk(engine.main, mat({ world: 1, vs: VS, fs: FS, uniforms: u, side: THREE.DoubleSide })), d = mk(engine.shadows, mat({ vs: VS, fs: 'void main(){}', uniforms: u, side: THREE.DoubleSide, extra: { colorWrite: false } }));
      m.renderOrder = 1; d.layers.set(1); return { u, m, d, on: false };
    });
  }

  // Opens one at x, y, z. d: the way the mage is moving; hold: seconds until it breaks.
  open(x, y, z, d, R, now, hold = 0.27) {
    const q = this.pool[this.k++ % 3], e = 0.8, H = this.H, h = heightAt(H, x, z);
    q.on = true; q.t = now; q.hold = hold; q.broke = 0; q.p = [x, y, z];
    q.u.uAt.value.set(x, y, z, R); q.u.uDir.value.set(d[0], 0, d[1]); q.u.uT.value.set(0, 0, this.life, Math.random() * TAU);
    q.u.uPl.value.set((heightAt(H, x + e, z) - heightAt(H, x - e, z)) / (2 * e), h + 0.1, (heightAt(H, x, z + e) - heightAt(H, x, z - e)) / (2 * e), 0);
    return q;
  }

  // onBreak(place) says when one gives way.
  update(now, onBreak) {
    for (const q of this.pool) {
      if (q.on) {
        const a = now - q.t; if (a < -0.2 || (q.broke && now - q.broke > this.life)) q.on = false; else {
          if (!q.broke && a > q.hold) { q.broke = now; onBreak?.(q.p); }
          q.u.uT.value.x = Math.max(a, 0.012); q.u.uT.value.y = q.broke ? Math.max(1e-4, now - q.broke) : 0;
        }
      }
      q.m.visible = q.d.visible = q.on;
    }
  }
  // Time has run back: what has opened since then never did.
  after(now) { for (const q of this.pool) if (q.on && q.t > now) q.on = q.m.visible = q.d.visible = false; }
  clear() { for (const q of this.pool) { q.on = false; q.m.visible = q.d.visible = false; } }
}
