// What happens to the picture between the scene and the screen: soft shade in the corners, light
// shafts, powder clouds at half size, glow, grading, clean edges.
import * as THREE from 'three';
import { FOLD_COL, FOLD_N, HEAD, LIGHT, U } from './glsl.js';

const VS = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';

export class Quad {
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
    this.cam = new THREE.Camera();
    this.geo = g;
  }
  draw(r, m, target) { this.mesh.material = m; r.setRenderTarget(target); r.render(this.scene, this.cam); }
}

export const pass = (fs, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RGBAFormat, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o });

export const WAVES = 6;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.quad = new Quad();
    this.u = {
      uCol: { value: null }, uDepth: { value: null }, uHalf: { value: null }, uAO: { value: null }, uSoft: { value: null }, uVol: { value: null }, uBloom: { value: null }, uWide: { value: null }, uWideN: { value: 1 },
      uTan: { value: new THREE.Vector2() }, uZ: { value: new THREE.Vector2() }, uFull: { value: new THREE.Vector2() }, uHalfPx: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() },
      uCamM: { value: new THREE.Matrix4() },
      uWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4(0, 0, 0, 0)) }, uAspect: { value: 1 }, uLens: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uLensZ: { value: new THREE.Vector3() },
      uGrade: { value: new THREE.Vector4(1, 0, 0, 0) }, uCold: { value: 0 }, uHurt: { value: 0 }, uWhite: { value: 0 }, uFade: { value: 0 }, uSharp: { value: 0.35 }, uVolK: { value: 1 }, uAOk: { value: 1 }, uGlowK: { value: 1 }, uEase: { value: 1 }, uRewind: { value: 0 }, uStage: { value: new THREE.Vector4(0, 0, 0, 0) },
      uIris: { value: new THREE.Vector4(0, 0, 0, 0) }, uIrisK: { value: new THREE.Vector4(0, 0, 0, 0) },   // the white that closes into the ball: middle on the screen, size in heights, turn · there, how round, how much one sees that it is paper, 1: the other way round, leaves that shut round a hole
      uDawn: { value: new THREE.Vector4(0, 0, 0, 0) }, uDawnK: { value: new THREE.Vector4(0, 0, 0, 0) },   // the light that opens the world again: where it began, how far it is · how much is still hidden, its strength, direction of an arm, how far the lines have run
    };
    const u = { ...U, ...this.u };
    const LIN = 'uniform vec2 uZ; float lin(float d){ return uZ.x*uZ.y/(uZ.y-d*(uZ.y-uZ.x)); }';
    this.mHalf = pass(`varying vec2 vUv; uniform highp sampler2D uDepth; uniform vec2 uFull; ${LIN}
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy)*2; float a=texelFetch(uDepth,p,0).r,b=texelFetch(uDepth,p+ivec2(1,0),0).r,c=texelFetch(uDepth,p+ivec2(0,1),0).r,d=texelFetch(uDepth,p+ivec2(1,1),0).r;
        // near and far taps in turn, so that both sides of an edge survive
        float n=min(min(a,b),min(c,d)), f=max(max(a,b),max(c,d)); gl_FragColor=vec4(lin(((int(gl_FragCoord.x)+int(gl_FragCoord.y))&1)==0?n:f)); }`, u);
    this.mAO = pass(`varying vec2 vUv; uniform highp sampler2D uHalf; uniform vec2 uTan,uHalfPx;
      vec3 vp(vec2 uv){ float z=textureLod(uHalf,uv,0.).r; return vec3((uv*2.-1.)*uTan*z,z); }
      void main(){ vec3 P=vp(vUv); if(P.z>150.){ gl_FragColor=vec4(1.); return; }
        vec2 px=uHalfPx*2.; /* neighbours of the same kind, near or far tap */ vec3 a=P-vp(vUv-vec2(px.x,0.)),b=vp(vUv+vec2(px.x,0.))-P,c=P-vp(vUv-vec2(0.,px.y)),d=vp(vUv+vec2(0.,px.y))-P;
        if(vUv.x<px.x) a=b; if(vUv.x>1.-px.x) b=a; if(vUv.y<px.y) c=d; if(vUv.y>1.-px.y) d=c;
        vec3 dx=abs(a.z)<abs(b.z)?a:b, dy=abs(c.z)<abs(d.z)?c:d; vec3 N=normalize(cross(dy,dx)); if(N.z>0.) N=-N; ivec2 me=ivec2(gl_FragCoord.xy), sz=textureSize(uHalf,0);
        ivec2 ip=ivec2(gl_FragCoord.xy)&3; float n=float((ip.x*5+ip.y*3+((ip.x^ip.y)&1)*7)&15)/16.; float occ=0.,wide=0.; float bias=.012+P.z*.0022;
        for(int i=0;i<14;i++){ float f=(float(i)+n+.12)/14.; float an=f*6.2831853*3.+n*6.2831853; float R=mix(.12,2.3,f*f); vec2 o=vec2(cos(an),sin(an))*R/(P.z*uTan*2.); float s=min(1.,.22/max(max(abs(o.x),abs(o.y)),1e-5)); o*=s; R*=s;
          ivec2 k=ivec2(floor((vUv+o)/uHalfPx)); k.x+=(k.x+k.y+me.x+me.y)&1; if(k.x<0||k.y<0||k.x>=sz.x||k.y>=sz.y) continue; // the same kind of tap as this one
          float z=texelFetch(uHalf,k,0).r; vec3 v=vec3(((vec2(k)+.5)*uHalfPx*2.-1.)*uTan*z,z)-P; float q=dot(v,v),h=dot(v,N)-bias*(1.+f*2.); occ+=max(h,0.)/(q+.03)*smoothstep(5.5,1.2,q)*R*.62; }
        float ao=clamp(1.-occ/14.*2.3,0.,1.); gl_FragColor=vec4(mix(ao,1.,smoothstep(90.,150.,P.z))); }`, u);
    this.mBlur = pass(`varying vec2 vUv; uniform highp sampler2D uHalf; uniform sampler2D uCol; uniform vec2 uHalfPx;
      void main(){ float z=textureLod(uHalf,vUv,0.).r,s=0.,w=0.; for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){ vec2 p=vUv+(vec2(x,y)+.5)*uHalfPx; float k=exp(-abs(textureLod(uHalf,p,0.).r-z)*7./(.25+z*.03)); s+=texture2D(uCol,p).r*k; w+=k; } gl_FragColor=vec4(w>.01?s/w:texture2D(uCol,vUv).r); }`, u);
    this.mVol = pass(`${HEAD}${LIGHT} varying vec2 vUv; uniform highp sampler2D uHalf; uniform vec2 uTan; uniform mat4 uCamM;
      // In the closed hall: the column of light that comes down through the star, six-pointed in section, soft at its edges, and beside it clear air.
      // Only the piece of the ray inside the column is walked along, so few steps are enough and nothing grains.
      float inStar(vec2 q){ vec2 m; float u,w,c=foldSheet(q,m,u,w); int a=int(c)%${FOLD_COL}; return mix(texelFetch(uFoldT,ivec2(${FOLD_N},a),0).x,texelFetch(uFoldT,ivec2(${FOLD_N},(a+1)%${FOLD_COL}),0).x,fract(c))*(1.-.30*clamp((uFoldA.w-.6)*2.5,0.,1.))-u; }
      vec3 column(vec3 rd,float L,float j){
        vec3 s=uSun; if(s.y<.03) return vec3(0.); float zs=max(uFoldS.w,1e-3), R=(uFoldA.y*.44+3.)*zs; vec3 C=uFoldS.xyz+(vec3(uFold.x+uFoldL.x,uFold.z+uFoldC.w,uFold.y+uFoldL.y)-uFoldS.xyz)*zs, o=uCam-C;
        float a=dot(o,s), b=dot(rd,s); vec3 p=o-s*a, d=rd-s*b; float A=max(dot(d,d),1e-5), B=dot(p,d), Q=B*B-A*(dot(p,p)-R*R); if(Q<=0.) return vec3(0.); Q=sqrt(Q);
        float t0=max((-B-Q)/A,0.), t1=min((-B+Q)/A,L); if(rd.y>1e-3) t1=min(t1,(C.y-uCam.y)/rd.y); if(t1<=t0) return vec3(0.);
        vec3 e1=normalize(cross(s,vec3(0.,0.,1.))), e2=cross(s,e1); const int N=26; float dt=(t1-t0)/float(N), S=0.;
        for(int i=0;i<N;i++){ vec3 P=uCam+rd*(t0+(float(i)+j)*dt); float l=(C.y-P.y)/s.y, q=inStar((P.xz-C.xz+s.xz*l)/zs), v=smoothstep(-.7,1.1,q); if(v<=0.) continue; v*=.20+1.45*exp(-q*q*.11); v*=smoothstep(-6.,58.*zs,l); /* its skin is brighter than its heart: so one sees its edges, and what stands in it stays clear; and it does not veil the star */
          vec3 h=(uShM0*vec4(P,1.)).xyz; vec2 e=abs(h.xy-.5); if(max(e.x,e.y)<.485&&h.z<1.) v*=.25+.75*texture(uShT0,h); // whoever stands in it draws his shade through it
          vec2 y=vec2(dot(P,e1),dot(P,e2)); S+=v*(.80+.34*nz(y*.11+vec2(l*.010+uTime*.05,-l*.007))+.14*nz(y*.42-vec2(l*.02,uTime*.09))); }
        S=1.-exp(-S*dt/zs*.085); return uSunCol*vec3(.94,.98,1.05)*S*(.46+.20*pow(sat(b),4.))*(1.-.25*uNight.x);
      }
      void main(){ vec2 q=vUv*2.-1.; vec3 vd=vec3(q*uTan,-1.); float k=length(vd); vec3 rd=normalize(mat3(uCamM)*vd); float in_=uFold.w*uFoldA.w, shut=smoothstep(.55,.95,in_), L=min(textureLod(uHalf,vUv,0.).r*k,mix(120.,330.,in_));
        if(shut>=1.){ gl_FragColor=vec4(column(rd,L,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))),1.); return; }
        float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); float s=0.,pt=0.; const int N=26;
        for(int i=0;i<N;i++){ float f=(float(i)+j)/float(N); float t=f*f*L; vec3 P=uCam+rd*t; float d=.35+.65*exp(-max(P.y+2.,0.)*.055); d*=.75+.5*nz(P.xz*.06+vec2(uTime*.12,P.y*.09)); d=mix(d,.55+.30*nz(P.xz*.05+vec2(uTime*.05,P.y*.04)),in_); s+=sunQuick(P)*d*(t-pt); pt=t; }
        float c=max(dot(rd,uSun),0.); float ph=.10+.9*pow(c,6.)+.55*c*c; vec3 o=uFogSun*s*.0034*ph*(1.-shut); if(shut>0.) o+=column(rd,L,j)*shut; gl_FragColor=vec4(o,1.); }`, u, { defines: { LIVE: 1 } });
    this.mVolBlur = pass(`varying vec2 vUv; uniform sampler2D uCol; uniform vec2 uPx; void main(){ vec3 c=vec3(0.); for(int y=-2;y<=1;y++) for(int x=-2;x<=1;x++) c+=texture2D(uCol,vUv+(vec2(x,y)+.5)*uPx).rgb; gl_FragColor=vec4(c/16.,1.); }`, u);
    // Drawn over the solid scene: shade multiplied in, shafts and powder laid on top.
    this.mShade = pass(`varying vec2 vUv; uniform sampler2D uAO; uniform float uAOk; void main(){ float a=texture2D(uAO,vUv).r; a=mix(1.,a,uAOk); gl_FragColor=vec4(mix(vec3(.10,.11,.20),vec3(1.),a),1.); }`, u, { blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, transparent: true });
    this.mLay = pass(`varying vec2 vUv; uniform sampler2D uSoft,uVol; uniform highp sampler2D uHalf,uDepth; uniform vec2 uHalfPx; uniform float uVolK; ${LIN}
      void main(){ float z=lin(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r); vec2 p=vUv/uHalfPx-.5,b=floor(p),f=p-b; vec4 s=vec4(0.); float w=0.;
        for(int y=0;y<2;y++) for(int x=0;x<2;x++){ vec2 o=vec2(x,y); vec2 uv=(b+o+.5)*uHalfPx; float k=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)+.02; k/=1e-3+abs(textureLod(uHalf,uv,0.).r-z)/(.2+z*.02)+.05; s+=texture2D(uSoft,uv)*k; w+=k; }
        s/=w; gl_FragColor=vec4(s.rgb+textureLod(uVol,vUv,0.).rgb*uVolK*(1.-s.a*.6),s.a); }`, u, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
    this.mDown = pass(`varying vec2 vUv; uniform sampler2D uCol; uniform vec2 uPx; uniform vec4 uGrade; uniform float uFirst;
      vec3 g(vec2 o){ vec3 c=texture2D(uCol,vUv+o*uPx).rgb; if(uFirst>.5){ c=min(c*uGrade.x,vec3(40.)); float l=max(c.r,max(c.g,c.b)); if(!(c.r+c.g+c.b>=0.)){ c=vec3(0.); l=0.; } c*=smoothstep(1.02,2.7,l)*.8; c/=1.+l*.06; } return c; }
      void main(){ vec3 a=g(vec2(-2.,2.)),b=g(vec2(0.,2.)),c=g(vec2(2.,2.)),d=g(vec2(-2.,0.)),e=g(vec2(0.)),f=g(vec2(2.,0.)),h=g(vec2(-2.,-2.)),i=g(vec2(0.,-2.)),j=g(vec2(2.,-2.)),k=g(vec2(-1.,1.)),l=g(vec2(1.,1.)),m=g(vec2(-1.,-1.)),n=g(vec2(1.,-1.));
        gl_FragColor=vec4(e*.125+(a+c+h+j)*.03125+(b+d+f+i)*.0625+(k+l+m+n)*.125,1.); }`, { ...u, uFirst: { value: 0 } });
    this.mUp = pass(`varying vec2 vUv; uniform sampler2D uCol; uniform vec2 uPx; uniform float uK; void main(){ vec3 c=texture2D(uCol,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?1.:-1.,(i&1)==0?1.:-1.); c+=texture2D(uCol,vUv+o*uPx).rgb; c+=2.*texture2D(uCol,vUv+(i<2?vec2(o.y,0.):vec2(0.,o.y))*uPx).rgb; } gl_FragColor=vec4(c/16.*uK,1.); }`, { ...u, uK: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.mGrade = pass(`${HEAD} varying vec2 vUv; varying float vG; uniform sampler2D uCol,uBloom,uWide; uniform float uWideN; uniform vec4 uWave[${WAVES}]; uniform float uAspect,uCold,uHurt,uWhite,uFade,uGlowK,uEase,uRewind; uniform vec4 uStage, uIris, uIrisK, uDawn, uDawnK; uniform vec2 uTan; uniform mat4 uCamM; uniform vec4 uGrade; uniform vec4 uLens[3]; uniform vec3 uLensZ; uniform highp sampler2D uDepth; ${LIN}
      // Straight through the middle, a soft toe, a long shoulder; bright colours lean to white late.
      vec3 film(vec3 x){ float pk=max(x.r,max(x.g,x.b)); x=mix(x,vec3(dot(x,vec3(.3,.55,.15))),smoothstep(1.4,9.,pk)*.55);
        const float m=.22,S0=.532,S1=.532,C2=1./(1.-.532); vec3 w0=1.-smoothstep(vec3(0.),vec3(m),x),w2=step(vec3(S0),x),w1=1.-w0-w2; vec3 T=m*pow(max(x,vec3(1e-6))/m,vec3(1.30)),S=1.-(1.-S1)*exp(-C2*(x-S0)); x=T*w0+x*w1+S*w2;
        float l=dot(x,vec3(.2126,.7152,.0722)); return clamp(l+(x-l)*1.10,0.,1.); }
      void main(){ vec2 uv=vUv,d=vec2(0.); float edge=0.;
        for(int i=0;i<${WAVES};i++){ vec4 w=uWave[i]; if(w.w<=.001) continue; vec2 v=(vUv-w.xy)*vec2(uAspect,1.); float l=length(v),q=(l-w.z)/(.03+w.z*.16); float k=exp(-q*q)*w.w; d-=v/(l+1e-4)*k*.035/vec2(uAspect,1.); edge+=k; }
        // light bends round the hole
        vec2 bent=vec2(0.); float zb=1e9,zp=uLens[0].w+uLens[1].w+uLens[2].w>.001?lin(textureLod(uDepth,vUv,0.).r):0.;
        for(int i=0;i<3;i++){ vec4 w=uLens[i]; if(w.w<=.001) continue; float hz=uLensZ[i]; w.w*=smoothstep(hz+.4,hz+3.5,zp); if(w.w<=.001) continue; zb=min(zb,hz); vec2 v=(vUv-w.xy)*vec2(uAspect,1.); float l=length(v)+1e-4,q=w.z*1.05; float far=min(q*9.,.26+q*1.5); float k=q*q/(l*l)*smoothstep(q*1.2,q*1.9,l)*smoothstep(far,min(q*2.2,far*.75),l)*w.w; float an=k*2.4; vec2 u=mat2(cos(an),sin(an),-sin(an),cos(an))*v; bent+=(u*(1.+k*.95)-v)/vec2(uAspect,1.); } // everything leans in and turns, the black middle stays black
        if(zb<1e8&&lin(textureLod(uDepth,vUv+bent,0.).r)<zb+.4) bent=vec2(0.); // what stands in front of it is not bent, and not seen twice
        uv+=d+bent; float ca=uHurt*.004+uRewind*.004+edge*.003; vec2 cv=(vUv-.5)*ca*2.;
        vec3 c; c.r=texture2D(uCol,uv+cv).r; c.g=texture2D(uCol,uv).g; c.b=texture2D(uCol,uv-cv).b;
        c*=uGrade.x; vec3 gl=texture2D(uBloom,uv).rgb*uGlowK*(1.-uStage.x*.72);
        // when much of the picture is far too bright the eye closes, most of all where it is brightest, so that one still sees what is in it
        float A=0.; if(vG>.01){ vec2 o=1./vec2(textureSize(uWide,0)); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) A+=dot(texture2D(uWide,vUv+vec2(i,j)*o).rgb,vec3(.3,.5,.2))*(i==0?2.:1.)*(j==0?2.:1.); A=max(A/16.*uWideN-.3,0.)*vG*uEase; }
        c=(c+gl/(1.+A*1.6))/(1.+A*2.1);
        // the mage's picture: whatever lies behind and before falls into the night
        if(uStage.x>.0){ float z=lin(textureLod(uDepth,vUv,0.).r); vec3 P=(uCamM*vec4((vUv*2.-1.)*uTan*z,-z,1.)).xyz-uStage.yzw; float q=smoothstep(1.05,2.7,length(P.xz)), l=dot(c,vec3(.25,.6,.15)); c=mix(c*mix(1.,.86,uStage.x*smoothstep(.5,1.,l)),vec3(.0045,.0078,.0265)+min(l,1.2)*vec3(.0105,.0185,.053),q*uStage.x); }
        // Where the small world has touched the snow the light runs out along six lines of frost. What it has not reached yet is still outside of the world.
        if(uDawnK.x+uDawnK.y>.0){ float dz=textureLod(uDepth,vUv,0.).r; if(dz<.9999995){ float z=lin(dz); vec3 P=(uCamM*vec4((vUv*2.-1.)*uTan*z,-z,1.)).xyz-uDawn.xyz; float l=length(P), h=length(P.xz), an=atan(P.x,P.z)-uDawnK.z, a=an-floor(an*.95492966+.5)*1.04719755, x=h*cos(a), y=abs(h*sin(a));
          float ra=uDawn.w*(1.+.9*pow(.5+.5*cos(an*6.),7.)), in_=max(smoothstep(ra*1.03,ra*.66,l),smoothstep(3.6,2.6,h)*smoothstep(.16,.42,P.y)), w=max(.011,z*.00115), run=uDawnK.w, gr=max(smoothstep(.34,.12,P.y),smoothstep(3.5,6.,l));
          float s=(exp(-y*y/(w*w))+.10/(1.+y*y/(w*w*30.)))*smoothstep(run,run*.86,x)*(1.+3.*exp(-max(run-x,0.)/(run*.05+.2))), rt=x-y*.57735, q=log(max(rt,.02)/.55)/.36, i=max(floor(q+.5),0.), xn=.55*exp(i*.36), Lb=xn*(mod(i,2.)<.5?.26:.44)*smoothstep(xn,xn*1.45,run), al=y*1.1547, r2=(rt-xn)*.866/w;
          s+=exp(-r2*r2)*smoothstep(Lb,Lb*.93,al)*.75; c=mix(c,mix(vec3(.0026,.0044,.0115),c,in_),uDawnK.x); float f=(l-ra*.93)/(ra*.13+.12); c+=vec3(.62,.86,1.28)*(s*1.7+exp(-f*f)*.42)*uDawnK.y*gr*smoothstep(uDawn.w*7.,uDawn.w*2.,l); } }
        vec2 e=(vUv-.5)*vec2(min(uAspect/1.6,1.),1.); float vg=1.-dot(e,e)*.62; c*=vg;
        // stopped time: colour drains to a cold glassy blue away from the middle
        float g=dot(c,vec3(.25,.6,.15)); c=mix(c,g*vec3(.62,.82,1.22)+vec3(0.,.004,.012),uCold*.82);
        c=mix(c,g*vec3(1.16,.98,.78),uRewind*.6);
        c*=1.+uWhite*(1.4+uWhite*8.)/(1.+dot(c,vec3(.25,.6,.15))*1.1+vG*2.); // a flash is too much light, not white paint, and what is bright already gets little of it
        c=film(c);
        // blue lifts into the shadows, a little warmth into the lights
        float l=dot(c,vec3(.2126,.7152,.0722)); c+=vec3(-.004,.000,.012)*(1.-smoothstep(0.,.35,l)); c*=mix(vec3(1.),vec3(1.025,1.,.968),smoothstep(.4,.95,l));
        c=mix(c,vec3(.75,.06,.03),uHurt*smoothstep(.22,.85,dot(e,e)*2.2)*.66); c=mix(c,vec3(1.),uWhite*.22); c=mix(c,vec3(.90,.95,1.),uFoldC.z);
        // The white closes like an iris: a sheet with six sides, folded six times, turns and runs together into the ball in his hand. Outside of its edge it is night already.
        if(uIrisK.x>.0){ vec2 v=(vUv-uIris.xy)*vec2(uAspect,1.); float l=length(v)+1e-5, R=uIris.z, an=atan(v.x,v.y)-uIris.w, s=floor(an*.95492966+.5), a=an-s*1.04719755, b=.5235988-abs(a), hx=mix(l*cos(a),l,uIrisK.y), px=1.3/float(textureSize(uCol,0).y), k=uIrisK.z, ho=uIrisK.w, in_=smoothstep(px,-px,(hx-R)*(1.-2.*ho)), R0=mix(R,.62,ho);
          float x=l*cos(b), y=l*sin(b), rt=x-y*.57735, w1=R0*.006+px, cr=exp(-y*y/(w1*w1)), br=0.; for(int i=0;i<4;i++){ float xn=R0*(.30+.19*float(i))*(1.+ho*.6), d=(rt-xn)*.866/(R0*.0035+px*.8); br+=exp(-d*d)*smoothstep(R0*.20,R0*.19,y*1.1547); }
          float f=.5+.5*cos(s*1.04719755+uIris.w-2.3); f=f*.72+.28*step(0.,a); vec3 w=vec3(.90,.95,1.)*mix(vec3(1.),mix(vec3(.60,.74,.95),vec3(1.05,1.03,1.),f),k); w=mix(w,vec3(.36,.56,.92),(cr*.75+br*.45)*k); w+=(1.-w)*exp(-pow((hx-R+mix(R*.015,-.009,ho))/(mix(R*.016,.008,ho)+px),2.))*mix(k,1.,ho);
          vec3 o=ho>.5?c*(1.-.5*exp(-max(R-hx,0.)/.030)):c+vec3(.34,.56,1.)*(.55*exp(-max(hx-R,0.)/(R*.020+px*2.))+.22*exp(-max(hx-R,0.)/(R*.13+.004)))*step(.001,k); c=mix(c,mix(o,w,in_),uIrisK.x); }
        c*=1.-uFade;
        vec3 s=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
        s+=(h21(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.; gl_FragColor=vec4(s,dot(s,vec3(.299,.587,.114))); }`, u, {
      // how much of the picture is too bright
      vertexShader: 'varying vec2 vUv; varying float vG; uniform sampler2D uWide; uniform float uWideN; void main(){ vUv=position.xy*.5+.5; float g=0.; for(int i=0;i<9;i++) for(int j=0;j<5;j++) g+=smoothstep(.25,1.1,dot(textureLod(uWide,vec2((float(i)+.5)/9.,(float(j)+.5)/5.),0.).rgb,vec3(.3,.5,.2))*uWideN); vG=smoothstep(.16,.46,g/45.); gl_Position=vec4(position.xy,0.,1.); }' });
    this.mAA = pass(`varying vec2 vUv; uniform sampler2D uCol; uniform vec2 uPx; uniform float uSharp;
      float L(vec2 o){ return textureLod(uCol,vUv+o*uPx,0.).a; }
      void main(){ vec4 m=textureLod(uCol,vUv,0.); float n=L(vec2(0.,1.)),s=L(vec2(0.,-1.)),e=L(vec2(1.,0.)),w=L(vec2(-1.,0.)),M=m.a; float hi=max(max(max(n,s),max(e,w)),M),lo=min(min(min(n,s),min(e,w)),M),r=hi-lo;
        if(r<max(.035,hi*.11)){ vec3 a=textureLod(uCol,vUv+vec2(0.,1.)*uPx,0.).rgb+textureLod(uCol,vUv-vec2(0.,1.)*uPx,0.).rgb+textureLod(uCol,vUv+vec2(1.,0.)*uPx,0.).rgb+textureLod(uCol,vUv-vec2(1.,0.)*uPx,0.).rgb; gl_FragColor=vec4(clamp(m.rgb+(m.rgb-a*.25)*uSharp,0.,1.),1.); return; }
        float nw=L(vec2(-1.,1.)),ne=L(vec2(1.,1.)),sw=L(vec2(-1.,-1.)),se=L(vec2(1.,-1.));
        float hz=abs(nw+sw-2.*w)+2.*abs(n+s-2.*M)+abs(ne+se-2.*e), vt=abs(nw+ne-2.*n)+2.*abs(w+e-2.*M)+abs(sw+se-2.*s); bool H=hz>=vt;
        float a=H?n:e,b=H?s:w,ga=abs(a-M),gb=abs(b-M); float st=ga>=gb?1.:-1.; float lm=.5*((ga>=gb?a:b)+M),g=max(ga,gb)*.25;
        vec2 off=H?vec2(0.,st*.5):vec2(st*.5,0.), dr=H?vec2(1.,0.):vec2(0.,1.); vec2 p1=off-dr,p2=off+dr; float d1=L(p1)-lm,d2=L(p2)-lm; bool e1=abs(d1)>=g,e2=abs(d2)>=g; float k=1.;
        for(int i=0;i<7&&!(e1&&e2);i++){ k=i<3?1.5:i<5?2.:4.; if(!e1){ p1-=dr*k; d1=L(p1)-lm; e1=abs(d1)>=g; } if(!e2){ p2+=dr*k; d2=L(p2)-lm; e2=abs(d2)>=g; } }
        float l1=H?-p1.x:-p1.y,l2=H?p2.x:p2.y; bool c1=l1<l2; float dst=min(l1,l2),pf=.5-dst/(l1+l2); bool good=((c1?d1:d2)<0.)!=(M-lm<0.); float o1=good?pf:0.;
        float av=(2.*(n+s+e+w)+nw+ne+sw+se)/12.; float sp=clamp(abs(av-M)/r,0.,1.); sp=smoothstep(0.,1.,sp); float f=max(o1,sp*sp*.6);
        gl_FragColor=vec4(textureLod(uCol,vUv+(H?vec2(0.,st*f):vec2(st*f,0.))*uPx,0.).rgb,1.); }`, u);
    this.waves = [];
  }

  resize(w, h, samples = 4) {
    for (const k of ['scene', 'half', 'aoA', 'aoB', 'soft', 'volA', 'volB', 'ldr']) this[k]?.dispose();
    this.bloom?.forEach((b) => { b.d.dispose(); b.u?.dispose(); });
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.w = w; this.h = h;
    const hw = Math.floor(w / 2), hh = Math.floor(h / 2);
    this.scene = rt(w, h, { depthBuffer: true, depthTexture: depth, samples });
    this.half = rt(hw, hh, { type: THREE.FloatType, format: THREE.RedFormat, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    this.aoA = rt(hw, hh, { type: THREE.UnsignedByteType, format: THREE.RedFormat }); this.aoB = rt(hw, hh, { type: THREE.UnsignedByteType, format: THREE.RedFormat });
    this.soft = rt(hw, hh);
    this.volA = rt(w / 4, h / 4); this.volB = rt(w / 4, h / 4);
    this.ldr = rt(w, h, { type: THREE.UnsignedByteType });
    this.bloom = [];
    for (let i = 0, bw = w / 2, bh = h / 2; i < 6 && bh > 12; i++, bw /= 2, bh /= 2) this.bloom.push({ d: rt(bw, bh) });
    this.u.uFull.value.set(w, h); this.u.uHalfPx.value.set(1 / hw, 1 / hh); this.u.uAspect.value = w / h;
    this.u.uDepth.value = depth; this.u.uHalf.value = this.half.texture; this.u.uAO.value = this.aoB.texture; this.u.uSoft.value = this.soft.texture; this.u.uVol.value = this.volB.texture; this.u.uBloom.value = this.bloom[0].d.texture;
    const wide = Math.max(this.bloom.length - 2, 0); this.u.uWide.value = this.bloom[wide].d.texture; this.u.uWideN.value = 1 / (this.bloom.length > 1 ? 1.74 : 1);
  }

  camera(cam) {
    const t = Math.tan((cam.fov * Math.PI) / 360);
    this.u.uTan.value.set(t * cam.aspect, t); this.u.uZ.value.set(cam.near, cam.far); this.u.uCamM.value.copy(cam.matrixWorld);
  }

  // After the solid things: depth at half size, shade, shafts.
  between(q) {
    const { r, quad, u } = this;
    quad.draw(r, this.mHalf, this.half);
    if (q.ao) { quad.draw(r, this.mAO, this.aoA); u.uCol.value = this.aoA.texture; quad.draw(r, this.mBlur, this.aoB); }
    if (q.shafts) { quad.draw(r, this.mVol, this.volA); u.uCol.value = this.volA.texture; u.uPx.value.set(1 / this.volA.width, 1 / this.volA.height); quad.draw(r, this.mVolBlur, this.volB); }
  }

  finish(target) {
    const { r, quad, u, bloom } = this;
    this.mDown.uniforms.uFirst.value = 1;
    let src = this.scene;
    for (const b of bloom) { u.uCol.value = src.texture; u.uPx.value.set(1 / src.width, 1 / src.height); quad.draw(r, this.mDown, b.d); src = b.d; this.mDown.uniforms.uFirst.value = 0; }
    const auto = r.autoClear;
    r.autoClear = false;
    for (let i = bloom.length - 1; i > 0; i--) { const s = bloom[i].d; u.uCol.value = s.texture; u.uPx.value.set(1 / s.width, 1 / s.height); this.mUp.uniforms.uK.value = 0.74; quad.draw(r, this.mUp, bloom[i - 1].d); }
    r.autoClear = auto;
    u.uCol.value = this.scene.texture;
    quad.draw(r, this.mGrade, this.ldr);
    u.uCol.value = this.ldr.texture; u.uPx.value.set(1 / this.w, 1 / this.h);
    quad.draw(r, this.mAA, target);
  }
}
