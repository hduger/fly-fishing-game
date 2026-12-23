import * as THREE from 'three'
import { U, patch } from '../render/env'
import { GLSL_ZC, type River } from './river'

/** Polar grid centred on the angler: centimetre detail at your feet, mountains at the edge. */
export function buildTerrain(river: River, cx: number, cz: number) {
  const A = 540, R = 250, arc = Math.PI * 2 // all the way round, since the angler can walk
  const pos = new Float32Array((A + 1) * (R + 1) * 3)
  const rs: number[] = []
  for (let j = 0; j <= R; j++) rs.push(0.25 * Math.pow(2700 / 0.25, Math.pow(j / R, 0.86)))
  rs[0] = 0 // close the middle: you can walk away and look back at it
  let k = 0
  for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
    const a = -Math.PI / 2 - arc / 2 + (arc * i) / A
    const x = cx + Math.cos(a) * rs[j], z = cz + Math.sin(a) * rs[j]
    pos[k++] = x; pos[k++] = river.height(x, z); pos[k++] = z
  }
  const idx = new Uint32Array(A * R * 6)
  k = 0
  for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) {
    const a = j * (A + 1) + i, b = a + 1, c = a + A + 1, d = c + 1
    idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()

  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), {
    key: 'terrain',
    uniforms: { uHW: { value: river.beat.halfWidth }, uSeed: { value: river.beat.seed }, uGold: { value: river.beat.light.aspen } },
    vertPars: 'varying vec3 vGN;',
    vert: 'vGN=objectNormal;',
    fragPars: /* glsl */ `varying vec3 vGN; uniform float uHW,uSeed,uGold; uniform sampler2D tPeb,tPebN; float gPeb; vec2 gBump; float gWet; ${GLSL_ZC}`,
    color: /* glsl */ `{
      vec2 w=vW.xz; float dist=length(vW-cameraPosition);
      float hw=uHW*(1.+.1*sin(w.x*.055+uSeed));
      float n=w.y-zc(w.x), nb=abs(n)-hw;
      float slope=1.-normalize(vGN).y;
      vec4 n1=texture2D(tNoise,w*.013), n2=texture2D(tNoise,w*.11), n3=texture2D(tNoise,w*.0021);
      vec4 pa=texture2D(tPeb,w*.31), pb=texture2D(tPeb,w.yx*.19+.3);
      float mixp=smoothstep(.42,.58,n2.r);
      vec4 peb=mix(pa,pb,mixp);
      vec2 bn=mix(texture2D(tPebN,w*.31).xy,texture2D(tPebN,w.yx*.19+.3).yx,mixp)*2.-1.;
      vec3 stone=peb.rgb*vec3(1.05,1.,.9);
      stone=mix(stone,stone*vec3(.72,.78,.5)+vec3(.015,.02,0.),smoothstep(.5,.75,n1.g)*step(vW.y,0.)*.7);
      stone=mix(stone,vec3(.34,.29,.2)*(.7+.5*n2.g),smoothstep(.55,.72,n2.g)*.45);
      float g2=texture2D(tNoise,w*.6).g;
      vec3 grass=mix(vec3(.10,.13,.04),vec3(.27,.22,.08),smoothstep(.3,.75,n1.r*.35+n2.r*.35+texture2D(tNoise,w*.045).g*.3+uGold*.22-.05));
      grass*=.62+.75*g2;
      vec3 litter=mix(vec3(.10,.085,.05),vec3(.20,.14,.055),n2.r)*(.7+.6*g2);
      vec3 land=mix(grass,litter,smoothstep(.45,.62,n1.g)*smoothstep(9.,22.,nb)*.8);
      // distance: conifer slopes, then rock, then snow
      float far=smoothstep(75.,230.,dist);
      float tex=texture2D(tNoise,w*.045).g*.6+texture2D(tNoise,w*.16).a*.4;
      vec3 forest=mix(vec3(.018,.036,.022),vec3(.07,.095,.04),tex);
      forest=mix(forest,vec3(.34,.22,.045)*(.5+tex),smoothstep(.6,.68,n3.g+n1.g*.18)*uGold*.95*smoothstep(130.,40.,vW.y));
      land=mix(land,forest,far*smoothstep(12.,40.,nb));
      vec3 rock=mix(vec3(.17,.165,.17),vec3(.33,.30,.28),texture2D(tNoise,vec2(w.x*.01+w.y*.004,vW.y*.02)).g);
      rock*=.7+.6*texture2D(tNoise,w*.02+vW.y*.013).r;
      float rk=max(smoothstep(.36,.5,slope+n1.g*.2-.1)*smoothstep(35.,110.,vW.y),smoothstep(130.,215.,vW.y+n3.r*110.-55.+n1.g*50.-25.));
      land=mix(land,rock,rk);
      float snow=smoothstep(215.,300.,vW.y+(n1.g-.5)*150.+(n3.r-.5)*90.)*smoothstep(.62,.3,slope+(n2.g-.5)*.3);
      land=mix(land,vec3(.86,.9,.96),snow);
      float bar=n>0.?smoothstep(5.6,3.2,nb+n2.r*2.4-1.2):smoothstep(1.,.1,nb+n2.r-.5);
      bar*=1.-smoothstep(.55,1.1,vW.y+n2.g*.5-.25);
      gWet=1.-smoothstep(.02,.16,vW.y+n2.g*.06);
      vec3 c=mix(land,stone*mix(1.15,.66,gWet*step(0.,vW.y)),bar);
      gPeb=bar; gBump=bn*bar*smoothstep(60.,14.,dist);
      diffuseColor.rgb=c;
    }`,
    rough: 'roughnessFactor=mix(1.,.45,gWet*gPeb*step(0.,vW.y));',
    normal: 'normal=normalize(normal-(viewMatrix*vec4(gBump.x,0.,gBump.y,0.)).xyz*.85);',
  })
  const m = new THREE.Mesh(geo, mat)
  m.receiveShadow = true
  m.renderOrder = 5 // after trees and rocks, so hidden ground is never shaded
  return m
}

export function buildSky(clouds: number, zenith: number, horizon: number) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...U, uZen: { value: new THREE.Color(zenith) }, uHor: { value: new THREE.Color(horizon) }, uCl: { value: clouds } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position=p; }',
    fragmentShader: /* glsl */ `
      varying vec3 vD; uniform float uTime,uCl; uniform vec3 uSunDir,uSunCol,uAmb,uZen,uHor,uFogCol,uFogSun; uniform sampler2D tNoise;
      float cl(vec2 p){ return texture2D(tNoise,p).r*.58+texture2D(tNoise,p*2.7+.2).g*.27+texture2D(tNoise,p*7.1).r*.15; }
      void main(){
        vec3 d=normalize(vD); float y=max(d.y,0.); float sd=max(dot(d,uSunDir),0.);
        vec3 c=mix(uHor,uZen,pow(smoothstep(0.,.72,y),.62));
        c=mix(c,mix(uFogCol,uFogSun,pow(sd,5.)*.85),exp(-y*11.)*.8);
        c+=uSunCol*(pow(sd,9.)*.13+pow(sd,90.)*.35);
        vec2 p=d.xz/(y+.17)*.105+vec2(uTime*.0009,uTime*.0004);
        float n=cl(p), th=1.-uCl*.95;
        float a=smoothstep(th-.2,th+.24,n+.12);
        float lit=clamp((n-cl(p+normalize(uSunDir.xz+1e-4)*.018))*4.5+.55,0.,1.3);
        vec3 cc=mix(uAmb*1.2+uHor*.18,uSunCol*.85+uAmb*.7,lit); cc+=uSunCol*pow(sd,7.)*(1.-a)*1.4;
        c=mix(c,cc,a*smoothstep(.015,.17,y)*.92);
        c+=uSunCol*smoothstep(.99965,.99985,sd)*24.*(1.-a*.8);
        gl_FragColor=vec4(c,1.);
      }`,
  })
  const m = new THREE.Mesh(new THREE.SphereGeometry(2900, 48, 24), mat)
  m.frustumCulled = false
  m.renderOrder = 10
  return m
}
