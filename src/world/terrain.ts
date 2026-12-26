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
    shade: true,
    key: pick('terrain-long', 'terrain'),
    uniforms: { uHW: { value: beat.halfWidth }, uSeed: { value: beat.seed }, uGold: { value: beat.light.aspen },
      uDry: { value: land?.dry ?? beat.light.aspen }, uBar: { value: new THREE.Vector2(...(land?.bar ?? [4.4, 0.55])) }, uWood: { value: new THREE.Vector2(...(land?.wood ?? [12, 40])) }, uAlp: { value: land?.alpine ?? 0 },
    },
    vertPars: 'varying vec3 vGN;' + pick('attribute vec3 where; varying vec3 vWh;', ''),
    vert: 'vGN=objectNormal;' + pick('vWh=where;', ''),
    fragPars: /* glsl */ `varying vec3 vGN; ${pick('varying vec3 vWh;', '')} uniform float uHW,uSeed,uGold,uDry,uAlp; uniform vec2 uBar,uWood; uniform sampler2D tPeb,tPebN,tStone,tStoneM${pick(',tRock', '')}; float gPeb,gRough; vec3 gFar=vec3(0.); vec2 gBump; float gWet; ${GLSL_ZC}`,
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
      // under water everything wears a brown-green skin of algae, thickest where it has been left alone
      float sunk=smoothstep(.0,-.12,vW.y); stone=mix(stone,vec3(dot(stone,vec3(.35,.5,.15)))*vec3(.86,.77,.5)*(.6+.55*n2.g),sunk*(.5+.35*smoothstep(.35,.7,n1.g)));
      stone=mix(stone,vec3(.34,.29,.2)*(.7+.5*n2.g),smoothstep(.55,.72,n2.g)*.45*low);
      float g2=texture2D(tNoise,w*.6).g;
      vec3 grass=mix(vec3(.115,.16,.042),vec3(.30,.245,.095),smoothstep(.3,.75,n1.r*.35+n2.r*.35+texture2D(tNoise,w*.045).g*.3+uDry*.22-.05));
      // farther off, blades blur into streaks of light and dark that lean with the ground
      float mead=texture2D(tNoise,w*vec2(.021,.055)).g, tuss=texture2D(tNoise,w*vec2(.17,.31)).r; grass*=mix(.62+.75*g2,(.6+.55*mead+.5*tuss)*1.12,smoothstep(14.,45.,dist));
      vec3 litter=mix(vec3(.10,.085,.05),vec3(.20,.14,.055),n2.r)*(.7+.6*g2);
      land=mix(grass,litter,smoothstep(.45,.62,n1.g)*smoothstep(9.,22.,nb)*.8);
      // distance: conifer slopes, then rock, then snow
      float far=smoothstep(75.,230.,dist);
      float tex=texture2D(tNoise,w*.045).g*.6+texture2D(tNoise,w*.16).a*.4;
      vec3 forest=mix(vec3(.018,.036,.022),vec3(.07,.095,.04),tex);
      forest=mix(forest,vec3(.34,.22,.045)*(.5+tex),smoothstep(.6,.68,n3.g+n1.g*.18)*uGold*.95*smoothstep(130.,40.,vW.y));
      land=mix(land,forest,far*smoothstep(uWood.x,uWood.y,nb));
      // mountains: the mesh gives the mass, and this the crags, gullies and scree on it
      vec3 rock; float rk=0., snow=0.;
      if(dist>70.){
        vec3 gn=normalize(vGN); float hi=smoothstep(70.,190.,dist); vec2 p1=w*.0019+.13, p2=w*.0083, e=vec2(.0022,0.);
        float a0=texture2D(tNoise,p1).r, b0=texture2D(tNoise,p2).r;
        vec2 ga=vec2(texture2D(tNoise,p1+e.xy).r-a0,texture2D(tNoise,p1+e.yx).r-a0), gb=vec2(texture2D(tNoise,p2+e.xy*2.).r-b0,texture2D(tNoise,p2+e.yx*2.).r-b0);
        float steep=smoothstep(.1,.42,slope), form=a0*.55+b0*.45;
        // on the steeps the pattern is laid on from the side, so it does not run down the face like wax
        vec2 bw=pow(abs(gn.xz),vec2(4.)); bw/=bw.x+bw.y+1e-4; const float K=.0024; vec2 se=vec2(.006,0.);
        vec4 sa=texture2D(tNoise,vW.zy*K)*bw.x+texture2D(tNoise,vW.xy*K)*bw.y, sc=texture2D(tNoise,vW.zy*K*4.3+.4)*bw.x+texture2D(tNoise,vW.xy*K*4.3+.4)*bw.y;
        float su=(texture2D(tNoise,vW.zy*K+se.yx).r*bw.x+texture2D(tNoise,vW.xy*K+se.yx).r*bw.y)-sa.r, sh=(texture2D(tNoise,vW.zy*K+se).r*bw.x+texture2D(tNoise,vW.xy*K+se).r*bw.y)-sa.r;
        b0=mix(b0,sa.r*.6+sc.r*.4,steep); form=mix(form,sa.g*.5+sc.r*.5,steep*.7);
        vec3 gd=mix(vec3(ga.x*17.+gb.x*8.,0.,ga.y*17.+gb.y*8.)*.6,vec3(sh*bw.y,su*.8,sh*bw.x)*13.,steep)*hi;
        gFar=gd-gn*dot(gd,gn); vec3 bn2=normalize(gn-gFar); float sl2=1.-bn2.y;
        // beds of rock run level across the face, a little tilted
        float bed=texture2D(tNoise,vec2(w.x*.0013+w.y*.0009,vW.y*.0052+a0*.22+b0*.05)).r, grit=mix(texture2D(tNoise,w*.045).g,sc.g,steep);
        rock=mix(vec3(.115,.112,.118),vec3(.27,.25,.232),smoothstep(.34,.68,bed*.5+form*.5)); rock=mix(rock,vec3(.2,.165,.135),smoothstep(.55,.7,n3.g)*.55); rock*=.66+.68*grit;
        vec3 scree=vec3(.24,.225,.205)*(.72+.5*grit);
        float line=up+(form-.5)*130.+(n3.r-.5)*70.;
        rk=max(smoothstep(.3,.44,sl2+(grit-.5)*.12)*smoothstep(55.,150.,vW.y+form*40.-20.),smoothstep(135.,205.,line));
        rock=mix(scree,rock,smoothstep(.2,.4,sl2+(b0-.5)*.3));
        // snow lies on the ledges and fills the gullies, and slides off the ribs
        snow=smoothstep(190.,330.,up+(.5-a0)*190.+(n3.r-.5)*120.)*smoothstep(.54,.34,sl2*.55+slope*.45+(sa.g-.5)*.5*steep+(sc.g-.5)*.16);
      } else rock=mix(vec3(.17,.165,.17),vec3(.33,.30,.28),n2.g);
      ${pick('rk=max(rk,smoothstep(.3,.48,slope+(n2.r-.5)*.16)*smoothstep(1.1,2.4,vW.y)*smoothstep(60.,30.,nb)); if(nb<60.&&vW.y>1.){ vec2 cu=vec2(w.x*.11+w.y*.05,vW.y*.13); vec4 cn=texture2D(tNoise,cu*.6); if(uPhoto>.5) { rock=texture2D(tRock,cu).rgb*.55+texture2D(tRock,cu.yx*.37+.2).rgb*.45; rock=mix(vec3(dot(rock,vec3(.3,.5,.2))),rock,.38); rock=pow(rock*2.1,vec3(1.35))*vec3(.44,.42,.41); } rock*=(.55+.75*cn.g)*(.8+.4*texture2D(tNoise,vec2(w.x*.01,vW.y*.09)).r); rock=mix(rock,vec3(.3,.27,.12),smoothstep(.62,.7,cn.r)*.35); }', '')}
      land=mix(land,rock,rk);
      land=mix(land,vec3(.8,.85,.92),snow);
      }
      float bar=n>0.?${pick('smoothstep(uBar.x*1.27,uBar.x*.73,nb+(n2.r*2.4-1.2)*min(1.,uBar.x*.25))', 'smoothstep(5.6,3.2,nb+n2.r*2.4-1.2)')}${pick(':smoothstep(1.,.1,(nb+n2.r-.5)/clamp(uBar.x,.5,1.));', ':smoothstep(1.,.1,nb+n2.r-.5);')}
      bar*=1.-${pick('smoothstep(uBar.y,uBar.y+.4,vW.y+n2.g*.3-.15)', 'smoothstep(.55,1.1,vW.y+n2.g*.5-.25)')};
      // plaits of weed combed along the current, swinging slowly, dark between the strands
      ${pick('float weed=clamp(vWh.z*1.5+(n2.r-.5)*1.2,0.,1.)*step(vW.y,-.03); if(weed>.01){         float sw=.1*sin(w.x*.9+w.y*.7-uTime*.9)+.35*n2.r; vec2 wv=vec2(w.x*.13,w.y*.8+sw), wf=vec2(w.x*.45,w.y*3.1+sw*3.); float s1=texture2D(tNoise,wv).g, s2=mix(texture2D(tNoise,wf).r,.5,smoothstep(12.,34.,dist)), pl=smoothstep(.32,.7,s1*.55+s2*.45), k=smoothstep(.12,.5,weed+(s1-.5)*.7+(s2-.5)*.5); vec3 wd=mix(vec3(.016,.03,.011),vec3(.15,.2,.05),pl*pl)*(.75+.5*n1.g); wd=mix(wd,vec3(.2,.17,.06),smoothstep(.62,.75,n2.g)*.4); stone=mix(stone,wd,k); bn*=1.-k; }', '')}
      gWet=1.-smoothstep(.02,.16,vW.y+n2.g*.06);
      vec3 c=mix(land,stone*mix(1.15,.66,gWet*(1.-.62*smoothstep(-.02,-.45,vW.y))),bar);
      gPeb=bar; gBump=bn*bar*smoothstep(60.,14.,dist);
      diffuseColor.rgb=c;
    }`,
    rough: 'roughnessFactor=mix(mix(1.,gRough,gPeb),.6,gWet*gPeb*smoothstep(-.12,0.,vW.y));',
    normal: 'normal=normalize(normal-(viewMatrix*vec4(vec3(gBump.x,0.,gBump.y)*.85+gFar,0.)).xyz);',
  })
}

/** Polar grid centred on the angler: centimetre detail at your feet, mountains at the edge. */
export function buildTerrain(river: River, cx: number, cz: number) {
  const A = 540, arc = Math.PI * 2 // all the way round, since the angler can walk
  const NEAR = 84, FAR = 2700
  const near: number[] = []
  for (let j = 0; j <= 250; j++) { const d = 0.25 * Math.pow(2700 / 0.25, Math.pow(j / 250, 0.86)); if (d < NEAR) near.push(d) }
  if (near.length % 2) near.pop()
  near[0] = 0 // close the middle: you can walk away and look back at it
  near.push(NEAR)
  // the hills and peaks beyond get their own grid, twice as fine around, for a crisp skyline
  const far = [NEAR]
  for (let d = NEAR; d < FAR;) { d *= d < 260 ? 1.03 : d < 1700 ? 1.0225 : 1.06; far.push(d) }
  if (far.length % 2 === 0) far.push(FAR * 1.1)
  const ring = (rs: number[], n: number) => {
    const pos = new Float32Array((n + 1) * rs.length * 3)
    let k = 0
    for (const d of rs) for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 - arc / 2 + (arc * i) / n, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; pos[k++] = x; pos[k++] = river.height(x, z); pos[k++] = z }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return g
  }
  /** Triangles for one patch of a grid with `n` columns, taking every `st`th row and column. */
  const grid = (n: number, j0: number, j1: number, i0: number, i1: number, st: number) => {
    const o: number[] = []
    for (let j = j0; j < j1; j += st) for (let i = i0; i < i1; i += st) {
      const a = j * (n + 1) + i, b = a + st, c = a + (n + 1) * st, d = c + st
      o.push(a, b, c, b, d, c)
    }
    return new THREE.BufferAttribute(new Uint32Array(o), 1)
  }
  const inner = ring(near, A), outer = ring(far, A * 2)
  { // where the two meet, the extra corners of the fine one sit on the edges of the other
    const p = outer.attributes.position
    for (let i = 1; i < A * 2; i += 2) p.setY(i, (p.getY(i - 1) + p.getY(i + 1)) / 2)
  }
  inner.setIndex(grid(A, 0, near.length - 1, 0, A, 1)); outer.setIndex(grid(A * 2, 0, far.length - 1, 0, A * 2, 1))
  for (const g of [inner, outer]) g.computeVertexNormals()
  { // and share one normal there, so the join does not show
    const a = inner.attributes.normal, b = outer.attributes.normal, r0 = (near.length - 1) * (A + 1), v = new THREE.Vector3(), w = new THREE.Vector3()
    for (let i = 0; i <= A; i++) { v.fromBufferAttribute(a, r0 + i).add(w.fromBufferAttribute(b, i * 2)).normalize(); a.setXYZ(r0 + i, v.x, v.y, v.z); b.setXYZ(i * 2, v.x, v.y, v.z) }
    for (let i = 1; i < A * 2; i += 2) { v.fromBufferAttribute(b, i - 1).add(w.fromBufferAttribute(b, i + 1)).normalize(); b.setXYZ(i, v.x, v.y, v.z) }
  }

  const mat = groundMaterial(river)
  // cut into patches, each about as deep as it is wide, so whatever is out of sight can be skipped
  const group = new THREE.Group(), patches: { g: THREE.BufferGeometry; full: THREE.BufferAttribute; lite: THREE.BufferAttribute }[] = []
  const at = new THREE.Vector3()
  const cut = (src: THREE.BufferGeometry, rs: number[], n: number, edges: number[], split: (d: number) => number) => {
    const rings = edges.map((d) => { const j = rs.findIndex((v) => v >= d); return j - (j % 2) }).concat(rs.length - 1)
    for (let b = 0; b < rings.length - 1; b++) for (let w = 0, W = split(edges[b]); w < W; w++) {
      const j0 = rings[b], j1 = rings[b + 1], i0 = (n / W) * w, i1 = (n / W) * (w + 1)
      const g = new THREE.BufferGeometry(), full = grid(n, j0, j1, i0, i1, 1), box = new THREE.Box3()
      g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal); g.setIndex(full)
      for (let i = 0; i < full.count; i++) box.expandByPoint(at.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, full.getX(i)))
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
      patches.push({ g, full, lite: grid(n, j0, j1, i0, i1, 2) })
      const m = new THREE.Mesh(g, mat)
      m.receiveShadow = true
      m.renderOrder = 5 // after trees and rocks, so hidden ground is never shaded
      group.add(m)
    }
  }
  cut(inner, near, A, [0, 1.6, 6, 22], (d) => (d ? 10 : 1)); cut(outer, far, A * 2, [0, 300], () => 12)
  return {
    group,
    detail(step: 1 | 2) { for (const p of patches) p.g.setIndex(step === 1 ? p.full : p.lite) },
    dispose() { inner.dispose(); outer.dispose(); for (const p of patches) { p.g.setIndex(p.full); p.g.dispose() } mat.dispose() },
  }
}

export function buildSky(clouds: number, zenith: number, horizon: number) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...U, uZen: { value: new THREE.Color(zenith) }, uHor: { value: new THREE.Color(horizon) }, uCl: { value: clouds } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position=p; }',
    fragmentShader: /* glsl */ `
      varying vec3 vD; uniform float uTime,uCl,uLite; uniform vec3 uSunDir,uSunCol,uAmb,uZen,uHor,uFogCol,uFogSun; uniform sampler2D tNoise;
      float cl(vec2 p){ float a=texture2D(tNoise,p).r*.56; if(uLite>.5) return a+.22; vec2 q=p+(texture2D(tNoise,p*3.1+.6).rg-.5)*.016; float b=1.-abs(texture2D(tNoise,q*2.3+.2).g*2.-1.); return a+b*.11+.05+texture2D(tNoise,q*6.3).r*.2+texture2D(tNoise,q*17.).g*.07; }
      void main(){
        vec3 d=normalize(vD); float y=max(d.y,0.); float sd=max(dot(d,uSunDir),0.);
        vec3 c=mix(uHor,uZen,pow(smoothstep(0.,.72,y),.62));
        c=mix(c,mix(uFogCol,uFogSun,pow(sd,5.)*.85),exp(-y*11.)*.8);
        c+=uSunCol*(pow(sd,9.)*.13+pow(sd,90.)*.35);
        vec2 p=d.xz/(y+.26)*.12+vec2(uTime*.0009,uTime*.0004);
        float n=cl(p), th=1.-uCl*.95;
        float k=n+.12-th, a=smoothstep(-.1,.15,k);
        // lit from the sun's side, and greyer underneath where they are thick
        vec2 sl=normalize(uSunDir.xz+1e-4);
        float lit=clamp((n-cl(p+sl*.012))*3.6+(n-cl(p+sl*.035))*2.2+.72-smoothstep(.08,.4,k)*.42,0.,1.25);
        vec3 cc=mix(uAmb*1.05+uHor*.2,uSunCol*.88+uAmb*.7,lit); cc+=uSunCol*pow(sd,7.)*(1.-a)*1.4;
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
