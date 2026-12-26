import * as THREE from 'three'
import type { River } from '../world/river'
import { GLSL_ZC, zc } from '../world/river'
import { ENV_GLSL, U } from './env'

/** The stretch covered by the current map, and how far it reaches either side of the middle. */
const X0 = -170, X1 = 90, NH = 13
export const MAX_RINGS = 28

/** River surface: currents, reflections, refraction, foam and rings. */
export class Water {
  readonly scene = new THREE.Scene()
  readonly uniforms = {
    ...U,
    tOpaque: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tRefl: { value: null as THREE.Texture | null },
    tWN: { value: null as THREE.Texture | null },
    tFlow: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2() },
    uInvVP: { value: new THREE.Matrix4() },
    uRefM: { value: new THREE.Matrix4() },
    uAbs: { value: new THREE.Vector3() },
    uScat: { value: new THREE.Color() },
    /** Start, length and half-width of the current map. */
    uMap: { value: new THREE.Vector3(X0, X1 - X0, NH) },
    uReveal: { value: 0 },
    uRings: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector4(0, 0, 99, 0)) },
    uRingN: { value: 0 },
  }
  private mesh: THREE.Mesh
  private ringI = 0
  private rings: { x: number; z: number; age: number; s: number; sp: number }[] = []

  constructor(normals: THREE.Texture) {
    this.uniforms.tWN.value = normals
    const geo = new THREE.PlaneGeometry(1500, 1300)
    geo.rotateX(-Math.PI / 2)
    geo.translate(-560, 0, -420)
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vW; uniform mat4 uRefM; varying vec4 vR;
        void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vR=uRefM*w; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vW; varying vec4 vR;
        ${ENV_GLSL}
        ${GLSL_ZC}
        uniform sampler2D tOpaque,tDepth,tRefl,tWN,tFlow;
        uniform vec2 uRes; uniform vec3 uMap; uniform mat4 uInvVP; uniform vec3 uAbs,uScat; uniform float uReveal; uniform int uRingN;
        uniform vec4 uRings[${MAX_RINGS}];
        vec3 wpos(vec2 uv,float d){ vec4 p=uInvVP*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
        vec3 wn(vec2 p,float s){ return texture2D(tWN,p*s).xyz; }
        void main(){
          vec2 suv=gl_FragCoord.xy/uRes;
          float d0=texture2D(tDepth,suv).r;
          if(d0<gl_FragCoord.z) discard;
          vec3 toCam=cameraPosition-vW; float dist=length(toCam); vec3 V=toCam/dist;

          // river-straightened coordinates, so ripples run with the current around bends
          vec2 p=vec2(vW.x,vW.z-zc(vW.x));
          vec4 fl=texture2D(tFlow,vec2((p.x-uMap.x)/uMap.y,(p.y+uMap.z)/(uMap.z*2.)));
          vec2 v=fl.xy; float turb=fl.z;

          // two overlapping advection phases hide the reset
          float jit=texture2D(tNoise,p*.031).r*1.3, T=1.7;
          float a0=fract(uTime/T+jit), a1=fract(uTime/T+jit+.5);
          vec2 q0=p-v*(a0-.5)*T, q1=p-v*(a1-.5)*T+vec2(3.7,1.9);
          float w1=abs(a0*2.-1.), w0=1.-w1;
          vec2 st=vec2(.72,1.);
          vec3 big=wn(q0*st+uTime*vec2(.03,.01),.13)*w0+wn(q1*st+uTime*vec2(.03,.01),.13)*w1;
          vec3 mid=wn(q0*st,.43)*w0+wn(q1*st,.43)*w1;
          vec3 fin=wn(q0+uTime*.05,1.35)*w0+wn(q1+uTime*.05,1.35)*w1;
          // breaths of wind ruffle some patches and leave others slick
          float air=texture2D(tNoise,p*vec2(.009,.021)+uTime*vec2(-.0045,.002)).r, ruf=mix(.55,1.5,smoothstep(.36,.62,air));
          vec2 g=big.xy*mix(.05,.15,turb)+mid.xy*mix(.022*ruf,.17,turb)+fin.xy*mix(.017*ruf,.1,turb);
          // quick water stands in waves that hold their place while the river runs through them
          float hold=smoothstep(.16,.55,turb)*smoothstep(.42,.62,texture2D(tNoise,p*vec2(.05,.09)+.3).g);
          if(hold>.01){
            // rounded humps about a forearm long, shoved out of line by the stones below, steeper on the upstream side
            vec2 bumpy=texture2D(tNoise,p*vec2(.19,.13)).rg-.5; float t=uTime;
            float a1=p.x*5.1+p.y*1.3+bumpy.x*13.+sin(t*1.7+p.y*2.)*.4, a2=p.x*3.7-p.y*2.9+bumpy.y*15.+sin(t*1.3-p.x)*.5, a3=p.x*9.7+p.y*4.3+bumpy.x*21.-t*1.1;
            vec2 h=vec2(5.1,1.3)*cos(a1+.45*sin(a1))*.026+vec2(3.7,-2.9)*cos(a2+.45*sin(a2))*.026+vec2(9.7,4.3)*cos(a3)*.006;
            g=mix(g,g*.62+h,hold);
          }
          g*=mix(1.,.55,smoothstep(20.,110.,dist));
          vec2 g0=g;

          for(int i=0;i<uRingN;i++){
            vec4 r=uRings[i]; vec2 dv=vW.xz-r.xy; float dd=length(dv);
            if(dd>r.z+1.) continue;
            float k=(dd-r.z)*5.; g-=dv/max(dd,.02)*cos((dd-r.z)*26.)*exp(-k*k)*r.w;
          }
          vec3 N=normalize(vec3(g.x,1.,g.y));

          // what is under the surface, bent by it
          vec3 b0=wpos(suv,d0); float vd=max(-b0.y,0.);
          // the long, smooth waves bend the view; fine chop would only scramble it
          vec2 gs=(texture2D(tWN,q0*st*.21,3.5).xy*w0+texture2D(tWN,q1*st*.21,3.5).xy*w1)*mix(.075,.15,turb)+(g-g0);
          vec2 off=gs*vec2(.42,.42)*min(vd*.3+.03,.27)/(1.+dist*.12);
          float d1=texture2D(tDepth,suv+off).r;
          vec2 ruv=d1<gl_FragCoord.z?suv:suv+off; d1=d1<gl_FragCoord.z?d0:d1;
          vec3 bot=wpos(ruv,d1); vec3 under=texture2D(tOpaque,ruv).rgb;
          float path=length(bot-vW); path=min(path,max(-bot.y,0.)*4.5);
          vec3 light=uAmb*.9+uSunCol*(.25+.5*max(uSunDir.y,0.));
          under*=exp(-path*uAbs);
          under+=uScat*light*(1.-exp(-path*.21));

          // reflection; polarised glasses cut some of the glare close in, but each ripple still tips up some sky
          vec3 Nr=normalize(vec3(g.x*1.5,1.,g.y*1.5));
          float fr=.02+.98*pow(1.-max(dot(Nr,V),0.),5.);
          fr*=mix(.5,1.,smoothstep(5.,34.,dist));
          vec2 rv=vR.xy/vR.w+g*vec2(.16,.34)*mix(1.,.45,smoothstep(8.,70.,dist));
          vec3 refl=min(texture2D(tRefl,clamp(rv,.002,.998)).rgb,vec3(3.2));
          vec3 H=normalize(V+uSunDir);
          // the sun breaks into sparks, thick along the middle of its path and scattered at the edges
          vec2 gg=g*1.25+fin.xy*.05*(1.-smoothstep(25.,80.,dist)); float hn=max(dot(normalize(vec3(gg.x,1.,gg.y)),H),0.);
          float glint=pow(hn,340.)*.2+pow(max(dot(normalize(vec3(gg.x*1.5+fin.y*.06,1.,gg.y*1.5-fin.x*.06)),H),0.),2600.)*24.;
          vec3 col=mix(under,refl,clamp(fr,0.,1.))+uSunCol*glint*smoothstep(0.,.12,vd);

          // foam: strings of bubbles drawn out along the current, tearing into lace as they go
          float rush=max(turb,hold*.75*smoothstep(-.2,.9,-g.x*5.));
          if(rush>.09||vd<.06){
          vec2 fs=vec2(.13,.24);
          float fn=(texture2D(tNoise,q0*fs).g*.6+texture2D(tNoise,q0*fs*2.9).r*.4)*w0+(texture2D(tNoise,q1*fs).g*.6+texture2D(tNoise,q1*fs*2.9).r*.4)*w1;
          // bubbles gather into webs with clear holes between
          float c0=texture2D(tNoise,q0*vec2(.42,.55)+g*.3).r, c1=texture2D(tNoise,q1*vec2(.42,.55)+g*.3).r;
          float web=pow(1.-abs(c0*2.-1.),2.5)*w0+pow(1.-abs(c1*2.-1.),2.5)*w1;
          float bub=texture2D(tNoise,q0*2.6).a*w0+texture2D(tNoise,q1*2.6).a*w1;
          float foam=smoothstep(1.06-rush*.52,1.5-rush*.52,fn+web*.32)*(.45+.75*smoothstep(.3,.65,bub));
          foam+=smoothstep(.05,.0,vd)*.3*smoothstep(.35,.7,fn);
          foam*=smoothstep(.0,.03,vd);
          col=mix(col,(uAmb*.85+uSunCol*.5)*vec3(.92,.96,1.),clamp(foam,0.,1.)*.62*max(smoothstep(.09,.16,rush),smoothstep(.06,.03,vd)));
          }

          if(uReveal>.003){
            float sp=length(v), s=smoothstep(.12,1.35,sp);
            vec3 cc=mix(vec3(.05,.42,.62),mix(vec3(.12,.62,.45),vec3(1.,.55,.12),smoothstep(.35,1.,s)),smoothstep(0.,.45,s));
            vec2 ls=vec2(.09,1.1);
            float l=texture2D(tNoise,q0*ls).g*w0+texture2D(tNoise,q1*ls).g*w1;
            float near=1.-smoothstep(16.,42.,dist);
            col=mix(col,cc*(.35+1.5*smoothstep(.5,.68,l))*(uAmb+uSunCol*.4),uReveal*near*(.3+.35*smoothstep(.5,.66,l)));
          }
          gl_FragColor=vec4(mix(texture2D(tOpaque,suv).rgb,aerial(col,vW),smoothstep(.0,.06,vd)),1.);
        }`,
    }))
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  setRiver(river: River) {
    const long = river.beat.reach, x0 = long ? -long.up - 120 : X0, x1 = long ? long.down + 120 : X1, nh = long ? 25 : NH
    const w = long ? 1800 : 512, h = long ? 150 : 96
    this.uniforms.uMap.value.set(x0, x1 - x0, nh)
    this.mesh.scale.x = long ? 1.7 : 1; this.mesh.position.set(0, 0, 0)
    const d = new Uint16Array(w * h * 4)
    const f = { x: 0, z: 0, speed: 0 }
    const H = THREE.DataUtils.toHalfFloat
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / w, n = -nh + (2 * nh * (j + 0.5)) / h
      river.flow(x, n + zc(x), f)
      const o = (j * w + i) * 4
      const slope = zc(x + 0.5) - zc(x - 0.5)
      d[o] = H(f.x); d[o + 1] = H(f.z - f.x * slope); d[o + 2] = H(river.foam(x, n)); d[o + 3] = H(1)
    }
    this.uniforms.tFlow.value?.dispose()
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType)
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.needsUpdate = true
    this.uniforms.tFlow.value = t
    const l = river.beat.light
    this.uniforms.uAbs.value.set(...l.absorb)
    this.uniforms.uScat.value.set(l.scatter)
    this.rings.length = 0
  }

  /** A ring spreading from (x, z). Strength around 0.1 is a dimple, 0.5 a splash. */
  ring(x: number, z: number, s: number, sp = 0.55) {
    const r = { x, z, age: 0, s, sp }
    if (this.rings.length < MAX_RINGS) this.rings.push(r)
    else { this.ringI = (this.ringI + 1) % MAX_RINGS; this.rings[this.ringI] = r }
  }

  update(dt: number, river: River) {
    if (river.beat.reach) { const x = U.uEye.value.x; this.mesh.position.set(x + 560 * 1.7, 0, zc(x) - 80) } // the sheet of water comes along with you
    const f = { x: 0, z: 0, speed: 0 }
    this.rings = this.rings.filter((r) => r.age < 3.2)
    this.rings.forEach((r, i) => {
      r.age += dt
      river.flow(r.x, r.z, f)
      r.x += f.x * dt; r.z += f.z * dt
      this.uniforms.uRings.value[i].set(r.x, r.z, 0.04 + r.age * r.sp, r.s * Math.exp(-r.age * 1.35) * Math.min(1, (3.2 - r.age) * 2))
    })
    this.uniforms.uRingN.value = this.rings.length
  }
}
