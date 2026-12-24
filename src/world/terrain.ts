import * as THREE from 'three'
import { U, patch } from '../render/env'
import { GLSL_ZC, type River } from './river'

/**
 * Grass, gravel, timber, rock and snow. On a long river the banks wander, so each vertex says where it is:
 * `where` holds its distance from the centreline and from the bank, and how thick the weed grows there.
 */
export function groundMaterial(river: River) {
  const { beat } = river, land = beat.reach?.land, long = !!land
  const pick = (a: string, b: string) => (long ? a : b)
  return patch(new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), {
    key: pick('terrain-long', 'terrain'),
    uniforms: { uHW: { value: beat.halfWidth }, uSeed: { value: beat.seed }, uGold: { value: beat.light.aspen },
      uDry: { value: land?.dry ?? beat.light.aspen }, uBar: { value: new THREE.Vector2(...(land?.bar ?? [4.4, 0.55])) }, uWood: { value: new THREE.Vector2(...(land?.wood ?? [12, 40])) }, uAlp: { value: land?.alpine ?? 0 },
    },
    vertPars: 'varying vec3 vGN;' + pick('attribute vec3 where; varying vec3 vWh;', ''),
    vert: 'vGN=objectNormal;' + pick('vWh=where;', ''),
    fragPars: /* glsl */ `varying vec3 vGN; ${pick('varying vec3 vWh;', '')} uniform float uHW,uSeed,uGold,uDry,uAlp; uniform vec2 uBar,uWood; uniform sampler2D tPeb,tPebN,tStone,tStoneM${pick(',tRock', '')}; float gPeb,gRough; vec2 gBump; float gWet; ${GLSL_ZC}`,
    color: /* glsl */ `{
      vec2 w=vW.xz; float dist=length(vW-cameraPosition);
      ${pick('float n=vWh.x, nb=vWh.y;', 'float hw=uHW*(1.+.1*sin(w.x*.055+uSeed)); float n=w.y-zc(w.x), nb=abs(n)-hw;')}
      float up=vW.y-uAlp;
      float slope=1.-normalize(vGN).y;
      vec4 n1=texture2D(tNoise,w*.013), n2=texture2D(tNoise,w*.11); vec2 bn=vec2(0.); vec3 stone,land; gRough=1.;
      if(uLite>.5){
        vec4 pa=texture2D(tPeb,w*.31); stone=pa.rgb*vec3(1.05,1.,.9);
        land=mix(vec3(.10,.13,.04),vec3(.27,.22,.08),smoothstep(.3,.75,n1.r*.5+n2.r*.5+uDry*.22-.05))*(.62+.75*n2.g);
        land=mix(land,mix(vec3(.03,.05,.03),vec3(.2,.15,.045),smoothstep(.45,.7,n1.g)*uGold),smoothstep(75.,230.,dist)*smoothstep(uWood.x,uWood.y,nb));
        vec3 rock=vec3(.25,.24,.235)*(.6+.8*n1.r);
        land=mix(land,rock,max(smoothstep(.36,.5,slope+n1.g*.2-.1)*smoothstep(35.,110.,vW.y),smoothstep(130.,215.,up+n1.g*70.-35.)));
        ${pick('land=mix(land,rock,smoothstep(.3,.48,slope)*smoothstep(1.1,2.4,vW.y)*smoothstep(60.,30.,nb));', '')}
        land=mix(land,vec3(.86,.9,.96),smoothstep(215.,300.,up+(n1.g-.5)*150.)*smoothstep(.62,.3,slope));
      } else {
      vec4 n3=texture2D(tNoise,w*.0021);
      float low=1.;
      if(uPhoto>.5){
        // the same stones at two sizes; where they meet, the taller stone wins
        vec2 ua=w*.34, ub=w.yx*.17+.3;
        vec4 ma=texture2D(tStoneM,ua), mb=texture2D(tStoneM,ub);
        float m=clamp((n2.r-.47)*5.+(mb.b-ma.b)*1.6+.5,0.,1.);
        stone=mix(texture2D(tStone,ua).rgb,texture2D(tStone,ub).rgb,m)*vec3(1.75,1.85,2.05);
        stone=.62*(1.-exp(-stone*1.75)); // hold back the palest stones, which glare at noon
        bn=(.5-mix(ma.xy,mb.yx,m))*2.2;
        gRough=mix(ma.a,mb.a,m); low=smoothstep(.75,.3,mix(ma.b,mb.b,m));
      } else {
        float m=smoothstep(.42,.58,n2.r);
        stone=mix(texture2D(tPeb,w*.31).rgb,texture2D(tPeb,w.yx*.19+.3).rgb,m)*vec3(1.05,1.,.9);
        bn=mix(texture2D(tPebN,w*.31).xy,texture2D(tPebN,w.yx*.19+.3).yx,m)*2.-1.;
      }
      stone=mix(stone,stone*vec3(.72,.78,.5)+vec3(.015,.02,0.),smoothstep(.5,.75,n1.g)*step(vW.y,0.)*.7);
      stone=mix(stone,vec3(.34,.29,.2)*(.7+.5*n2.g),smoothstep(.55,.72,n2.g)*.45*low);
      float g2=texture2D(tNoise,w*.6).g;
      vec3 grass=mix(vec3(.10,.13,.04),vec3(.27,.22,.08),smoothstep(.3,.75,n1.r*.35+n2.r*.35+texture2D(tNoise,w*.045).g*.3+uDry*.22-.05));
      grass*=.62+.75*g2;
      vec3 litter=mix(vec3(.10,.085,.05),vec3(.20,.14,.055),n2.r)*(.7+.6*g2);
      land=mix(grass,litter,smoothstep(.45,.62,n1.g)*smoothstep(9.,22.,nb)*.8);
      // distance: conifer slopes, then rock, then snow
      float far=smoothstep(75.,230.,dist);
      float tex=texture2D(tNoise,w*.045).g*.6+texture2D(tNoise,w*.16).a*.4;
      vec3 forest=mix(vec3(.018,.036,.022),vec3(.07,.095,.04),tex);
      forest=mix(forest,vec3(.34,.22,.045)*(.5+tex),smoothstep(.6,.68,n3.g+n1.g*.18)*uGold*.95*smoothstep(130.,40.,vW.y));
      land=mix(land,forest,far*smoothstep(uWood.x,uWood.y,nb));
      vec3 rock=mix(vec3(.17,.165,.17),vec3(.33,.30,.28),texture2D(tNoise,vec2(w.x*.01+w.y*.004,vW.y*.02)).g);
      rock*=.7+.6*texture2D(tNoise,w*.02+vW.y*.013).r;
      float rk=max(smoothstep(.36,.5,slope+n1.g*.2-.1)*smoothstep(35.,110.,vW.y),smoothstep(130.,215.,up+n3.r*110.-55.+n1.g*50.-25.));
      ${pick('rk=max(rk,smoothstep(.3,.48,slope+(n2.r-.5)*.16)*smoothstep(1.1,2.4,vW.y)*smoothstep(60.,30.,nb)); if(nb<60.&&vW.y>1.){ vec2 cu=vec2(w.x*.11+w.y*.05,vW.y*.13); vec4 cn=texture2D(tNoise,cu*.6); if(uPhoto>.5) { rock=texture2D(tRock,cu).rgb*.55+texture2D(tRock,cu.yx*.37+.2).rgb*.45; rock=mix(vec3(dot(rock,vec3(.3,.5,.2))),rock,.38); rock=pow(rock*2.1,vec3(1.35))*vec3(.44,.42,.41); } rock*=(.55+.75*cn.g)*(.8+.4*texture2D(tNoise,vec2(w.x*.01,vW.y*.09)).r); rock=mix(rock,vec3(.3,.27,.12),smoothstep(.62,.7,cn.r)*.35); }', '')}
      land=mix(land,rock,rk);
      float snow=smoothstep(215.,300.,up+(n1.g-.5)*150.+(n3.r-.5)*90.)*smoothstep(.62,.3,slope+(n2.g-.5)*.3);
      land=mix(land,vec3(.86,.9,.96),snow);
      }
      float bar=n>0.?${pick('smoothstep(uBar.x*1.27,uBar.x*.73,nb+(n2.r*2.4-1.2)*min(1.,uBar.x*.25))', 'smoothstep(5.6,3.2,nb+n2.r*2.4-1.2)')}${pick(':smoothstep(1.,.1,(nb+n2.r-.5)/clamp(uBar.x,.5,1.));', ':smoothstep(1.,.1,nb+n2.r-.5);')}
      bar*=1.-${pick('smoothstep(uBar.y,uBar.y+.4,vW.y+n2.g*.3-.15)', 'smoothstep(.55,1.1,vW.y+n2.g*.5-.25)')};
      ${pick('float weed=clamp(vWh.z*1.5+(n2.r-.5)*1.2,0.,1.)*step(vW.y,-.03); stone=mix(stone,mix(vec3(.035,.06,.018),vec3(.13,.18,.05),n2.g*.6+n1.g*.4),smoothstep(.1,.6,weed)); bn*=1.-weed;', '')}
      gWet=1.-smoothstep(.02,.16,vW.y+n2.g*.06);
      vec3 c=mix(land,stone*mix(1.15,.66,gWet*step(0.,vW.y)),bar);
      gPeb=bar; gBump=bn*bar*smoothstep(60.,14.,dist);
      diffuseColor.rgb=c;
    }`,
    rough: 'roughnessFactor=mix(mix(1.,gRough,gPeb),.45,gWet*gPeb*step(0.,vW.y));',
    normal: 'normal=normalize(normal-(viewMatrix*vec4(gBump.x,0.,gBump.y,0.)).xyz*.85);',
  })
}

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
  /** Triangles for one patch of the grid, taking every `st`th row and column. */
  const grid = (j0: number, j1: number, i0: number, i1: number, st: number) => {
    const o: number[] = []
    for (let j = j0; j < j1; j += st) for (let i = i0; i < i1; i += st) {
      const a = j * (A + 1) + i, b = a + st, c = a + (A + 1) * st, d = c + st
      o.push(a, b, c, b, d, c)
    }
    return new THREE.BufferAttribute(new Uint32Array(o), 1)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(grid(0, R, 0, A, 1))
  geo.computeVertexNormals()

  const mat = groundMaterial(river)
  // cut into patches, each about as deep as it is wide, so whatever is out of sight can be skipped
  const group = new THREE.Group(), patches: { g: THREE.BufferGeometry; full: THREE.BufferAttribute; lite: THREE.BufferAttribute }[] = []
  const rings = [0, 1.6, 6, 22, 80, 300].map((d) => { const j = rs.findIndex((v) => v >= d); return j - (j % 2) }).concat(R)
  const at = new THREE.Vector3()
  for (let b = 0; b < rings.length - 1; b++) for (let w = 0, W = b ? 10 : 1; w < W; w++) {
    const j0 = rings[b], j1 = rings[b + 1], i0 = (A / W) * w, i1 = (A / W) * (w + 1)
    const g = new THREE.BufferGeometry(), full = grid(j0, j1, i0, i1, 1), box = new THREE.Box3()
    g.setAttribute('position', geo.attributes.position); g.setAttribute('normal', geo.attributes.normal); g.setIndex(full)
    for (let i = 0; i < full.count; i++) box.expandByPoint(at.fromBufferAttribute(geo.attributes.position as THREE.BufferAttribute, full.getX(i)))
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    patches.push({ g, full, lite: grid(j0, j1, i0, i1, 2) })
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true
    m.renderOrder = 5 // after trees and rocks, so hidden ground is never shaded
    group.add(m)
  }
  return {
    group,
    detail(step: 1 | 2) { for (const p of patches) p.g.setIndex(step === 1 ? p.full : p.lite) },
    dispose() { geo.dispose(); for (const p of patches) { p.g.setIndex(p.full); p.g.dispose() } mat.dispose() },
  }
}

export function buildSky(clouds: number, zenith: number, horizon: number) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...U, uZen: { value: new THREE.Color(zenith) }, uHor: { value: new THREE.Color(horizon) }, uCl: { value: clouds } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position=p; }',
    fragmentShader: /* glsl */ `
      varying vec3 vD; uniform float uTime,uCl,uLite; uniform vec3 uSunDir,uSunCol,uAmb,uZen,uHor,uFogCol,uFogSun; uniform sampler2D tNoise;
      float cl(vec2 p){ float a=texture2D(tNoise,p).r*.58; return uLite>.5?a+.21:a+texture2D(tNoise,p*2.7+.2).g*.27+texture2D(tNoise,p*7.1).r*.15; }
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
