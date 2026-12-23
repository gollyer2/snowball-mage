// Every snowball in the game, from a thrown fistful to a falling moon: one lumpy sphere, many tempers.
import * as THREE from 'three';
import { lerp } from '../core/util.js';
import { HEAD, LIGHT, mat, SNOW, TILES } from './glsl.js';

const MAXN = 90;

export class Balls {
  constructor(engine, vol) {
    this.map = new Map();
    this.extra = [];           // drawn by the page alone: the one being rolled overhead, moon, comet
    this.uni = { uVolT: { value: vol } };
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
    const vs = /* glsl */ `${HEAD} uniform highp sampler3D uVolT; attribute vec4 b0,b1,b2; varying vec3 vP,vL,vN; flat varying vec4 vK; varying float vD;
      vec3 qrot(vec4 q, vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
      float bump(vec3 l,float r,float s){ float f=.17+.05*min(r,3.); return (texture(uVolT,l*f+s).r-.5)*.17+(texture(uVolT,l*f*2.6+s*1.7).g-.55)*.075; }
      void main(){ float r=b0.w; int k=int(b2.x+.5); vec3 l=normalize(position); float amp=k==1?2.6:k==6?.2:k==5?0.:k==0?1.:1.7; float d=bump(l,r,b2.y)*amp;
        if(k==6){ vec3 q=l*1.9+4.; float c=0.; for(int i=0;i<3;i++){ vec3 g=floor(q),f=fract(q)-.5; vec3 h=h33(g); float e=length(f-(h-.5)*.5); float R=.16+.26*h.x; c-=smoothstep(R,R*.55,e)*.030/float(i+1); c+=smoothstep(R*1.4,R,e)*smoothstep(R*.75,R,e)*.018/float(i+1); q=q*2.1+3.3; } d+=c; }
        vec3 p=l*(1.+d)*r; vL=l; vD=d; vN=qrot(b1,l); vP=b0.xyz+qrot(b1,p); vK=vec4(b2.xyz,r); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
    if (depth) return mat({ vs, fs: 'void main(){}', uniforms: this.uni, extra: { colorWrite: false } });
    return mat({
      vs, uniforms: this.uni,
      fs: /* glsl */ `${HEAD}${LIGHT}${SNOW} uniform highp sampler3D uVolT; uniform highp sampler2DArray uTileN,uTileC; varying vec3 vP,vL,vN; flat varying vec4 vK; varying float vD;
      // Fire seen through the cracks of a crust: q runs from the middle of a crack (low) to the thick of the crust.
      vec3 coals(float q,float fl){ float t=smoothstep(.60,.30,q), c=smoothstep(.505,.34,q), h=smoothstep(.41,.27,q); return (vec3(1.,.13,.015)*t*t*.75+mix(vec3(1.,.24,.03),vec3(1.,.66,.24),h)*c*(1.35+h*2.3))*fl; }
      void main(){
        int k=int(vK.x+.5); float s=vK.y, hot=vK.z, r=vK.w; vec3 V=normalize(uCam-vP); vec3 G=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(G,V)<0.) G=-G;
        vec3 l=normalize(vL); float f=.17+.05*min(r,3.); vec4 a=texture(uVolT,l*f*2.6+s*1.7), b=texture(uVolT,l*f*5.5+s), c4=texture(uVolT,l*f*11.+s*2.);
        // fine crumbs, bent into the surface
        float px=.02; vec3 e=vec3(px,0.,0.); vec3 l2=l*f*5.5+s; vec3 g=vec3(texture(uVolT,l2+e.xyy).b,texture(uVolT,l2+e.yxy).b,texture(uVolT,l2+e.yyx).b)-b.b;
        vec3 N=normalize(mix(G,normalize(vN),.35)); float D=distance(uCam,vP); vec3 gw=g-dot(g,l)*l; N=normalize(N-gw*2.6*smoothstep(60.,6.,D/max(r,.3)));
        float ao=clamp(.62+vD*3.2+(b.b-.5)*.5,.35,1.); vec3 Ns=normalize(vN); float nls=dot(Ns,uSun); float sh=sunAt(vP+uSun*r*(2.2*max(-nls,0.)+.16),Ns); float nv=sat(dot(N,V)); vec3 c; // its own shade comes from its shape, not from the shadow map
        if(k==1||k==9){ // clear ice, cut in facets
          vec3 F=G; vec3 R=reflect(-V,F); float cr=smoothstep(.62,.9,a.g)+smoothstep(.7,.95,b.b)*.5; vec3 deep=mix(vec3(.05,.24,.38),vec3(.34,.70,.86),cr*.7+.25*a.r);
          c=lit(deep,F,V,vP,.12,0.,1.,sh,.5,vec3(.3,.7,.9)); c+=skyLight(R)*(.16+.8*pow(1.-nv,3.))+uSunCol*pow(sat(dot(R,uSun)),70.)*sh*3.; c+=vec3(.12,.42,.62)*pow(sat(dot(normalize(-V+F*.4),uSun)),2.)*uSunCol*.7; c+=vec3(.10,.45,.75)*(.25+hot*1.4);
          float fr=smoothstep(.45,.7,a.r)*(k==9?.9:.45); c=mix(c,snowLit(vec3(.80,.90,.97),N,V,vP,ao,sh,.5),fr); }
        else if(k==2||k==8||k==7){ // snow around a coal: crust, cracks and glow
          float q=a.g*.62+b.g*.38+vD*.5; float fl=.82+.18*sin(uTime*13.+s*30.+l.y*4.);
          if(k==2){ float soot=smoothstep(.62,.46,q); c=snowLit(mix(vec3(.92,.93,.96),vec3(.20,.125,.10),soot),N,V,vP,ao,sh,.2); c+=coals(q,fl)+vec3(1.,.30,.07)*pow(1.-nv,3.)*.5; }
          else { vec3 crust=mix(vec3(.040,.028,.030),vec3(.15,.080,.055),b.r); c=lit(crust,N,V,vP,.9,0.,ao,sh,.1,vec3(0.)); c+=coals(q-.02,fl)*(k==7?1.45:1.1)+vec3(1.,.26,.05)*pow(1.-nv,2.4)*(k==7?1.4:.7); } }
        else if(k==3){ // half frost, half ember, and a white seam where they meet
          float m=l.x+(a.r-.5)*.9+sin(uTime*3.+s*9.)*.05; float sd=smoothstep(-.06,.06,m); vec3 cold=lit(vec3(.22,.55,.75),G,V,vP,.15,0.,1.,sh,.5,vec3(.3,.7,.9))+skyLight(reflect(-V,G))*.4+vec3(.05,.30,.55)*.6;
          vec3 warm=lit(vec3(.075,.045,.042),N,V,vP,.9,0.,ao,sh,.1,vec3(0.))+coals(a.g*.6+b.g*.4+.005,1.)+vec3(1.,.26,.05)*pow(1.-nv,2.4)*.8;
          c=mix(warm,cold,sd)+vec3(1.,.90,.96)*(exp(-m*m*420.)*(3.6+1.4*sin(uTime*31.+l.y*12.))+exp(-abs(m)*9.)*.35); }
        else if(k==4){ // ice that burns blue
          float q=a.g*.62+b.g*.38, t=smoothstep(.62,.32,q), crack=smoothstep(.505,.34,q), h=smoothstep(.41,.27,q), fl=.82+.18*sin(uTime*17.+s*20.);
          c=lit(mix(vec3(.42,.62,.80),vec3(.05,.14,.32),t),G,V,vP,.16,0.,ao,sh,.45,vec3(.2,.5,.8))+skyLight(reflect(-V,G))*.32; c+=(vec3(.02,.16,1.)*t*t*.9+mix(vec3(.05,.38,1.),vec3(.62,.96,1.),h)*crack*(1.6+h*3.6)+vec3(.06,.36,1.)*pow(1.-nv,2.4)*1.1)*fl; }
        else if(k==5){ c=vec3(.004,.002,.012)+mix(vec3(.30,.10,1.),vec3(.75,.80,1.),pow(1.-nv,4.))*pow(1.-nv,2.2)*7.; }
        else if(k==6){ // the moon, close enough to touch
          vec3 al=mix(vec3(.62,.63,.70),vec3(.86,.86,.88),a.r); al*=mix(.70,1.,smoothstep(.40,.62,texture(uVolT,l*.21+.4).r)); N=normalize(mix(N,normalize(vN),.55)); float cr=clamp(ao+vD*6.,.3,1.); c=snowLit(al,N,V,vP,cr,mix(1.,sh,.6),.3)*.9+al*vec3(.70,.82,1.12)*(.62+1.25*pow(1.-nv,1.6))*(.35+.65*cr)*hot*1.35; }
        else { // packed snow
          vec2 t=vec2(0.); float lay=${TILES.indexOf('snow')}.; vec3 w=abs(l); w/=w.x+w.y+w.z; vec3 q=l*r*.55; t=(texture(uTileN,vec3(q.zy,lay)).rg*2.-1.)*w.x+(texture(uTileN,vec3(q.xz,lay)).rg*2.-1.)*w.y+(texture(uTileN,vec3(q.xy,lay)).rg*2.-1.)*w.z;
          N=normalize(mix(G,normalize(vN),.55)-gw*1.05*smoothstep(60.,6.,D/max(r,.3))); N=normalize(N+vec3(t.x,t.y*.4,t.y)*.10);
          ao=clamp(.90+vD*2.2+(b.b-.5)*.20,.62,1.); vec3 al=mix(vec3(.84,.89,.97),vec3(.94,.95,.98),sat((ao-.6)*2.6)); c=snowLit(al,N,V,vP,ao,sh,.7);
          c*=mix(vec3(1.),vec3(.74,.80,.93),smoothstep(.1,.9,nls)*sh); // a low sun hits this side three times as hard as the ground: held back, or it burns out flat
          float low=sat(.62-N.y*.62), lit0=mix(.35,1.,sunQuick(vec3(vP.x,vP.y-r*1.2,vP.z)+uSun*r*1.6)); c+=al*(uSunCol*vec3(.80,1.,1.35)*.15*lit0+uBounce*.45)*low*ao+al*vec3(.10,.17,.30)*sat(.5-nls); // sunlit snow shines back up
          c+=al*uSunCol*vec3(1.,.90,.80)*pow(1.-nv,2.2)*pow(sat(dot(-V,uSun)*.6+.4),3.)*.55*mix(.4,1.,sh); }
        gl_FragColor=vec4(fogged(c,vP),1.);
      }`,
    });
  }

  state(m) {
    const B = m.balls, seen = new Set();
    for (let k = 0; k < B.length; k += 16) {
      const id = B[k];
      seen.add(id);
      let o = this.map.get(id);
      const now = B.subarray(k, k + 16);
      if (!o) this.map.set(id, (o = { id, a: now, b: now, seed: (id * 0.618) % 1, trail: 0, dist: 0, born: m.time, spun: 0 }));
      else { o.a = o.b; o.b = now; }
    }
    for (const [id] of this.map) if (!seen.has(id)) this.map.delete(id);
  }

  clear() { this.map.clear(); this.extra.length = 0; }

  put(L, x, y, z, r, q, kind, seed, hot) {
    const o = L.n * 12, d = L.d;
    if (L.n >= MAXN) return;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r; d[o + 4] = q[0]; d[o + 5] = q[1]; d[o + 6] = q[2]; d[o + 7] = q[3]; d[o + 8] = kind; d[o + 9] = seed; d[o + 10] = hot; d[o + 11] = 0;
    L.n++;
  }

  update(al, cam) {
    const [A, B] = this.lods;
    A.n = B.n = 0;
    for (const o of this.map.values()) {
      const { a, b } = o, x = (o.x = lerp(a[1], b[1], al)), y = (o.y = lerp(a[2], b[2], al)), z = (o.z = lerp(a[3], b[3], al)), r = (o.r = lerp(a[8], b[8], al));
      const s = a[4] * b[4] + a[5] * b[5] + a[6] * b[6] + a[7] * b[7] < 0 ? -1 : 1;
      let q0 = lerp(a[4] * s, b[4], al), q1 = lerp(a[5] * s, b[5], al), q2 = lerp(a[6] * s, b[6], al), q3 = lerp(a[7] * s, b[7], al);
      const l = 1 / Math.hypot(q0, q1, q2, q3);
      const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      this.put(r / d > 0.035 && A.n < 26 ? A : B, x, y, z, r, [q0 * l, q1 * l, q2 * l, q3 * l], b[12], o.seed, 0);
    }
    for (const e of this.extra) if (e.r > 0.01) this.put(e.r / Math.hypot(e.x - cam.x, e.y - cam.y, e.z - cam.z) > 0.03 ? A : B, e.x, e.y, e.z, e.r, e.q, e.kind, e.seed || 0.37, e.hot || 0);
    for (const L of this.lods) { L.g.instanceCount = L.n; L.m.visible = L.s.visible = L.n > 0; if (L.n) { L.b.clearUpdateRanges(); L.b.addUpdateRange(0, L.n * 12); L.b.needsUpdate = true; } }
  }
}
