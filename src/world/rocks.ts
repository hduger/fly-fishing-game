import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { patch } from '../render/env'
import { Noise, rng, smooth } from './noise'
import { zc, type River } from './river'

export function boulder(seed: number, detail: number) {
  const N = new Noise(seed)
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail)
  g.deleteAttribute('uv'); g.deleteAttribute('normal')
  g = mergeVertices(g, 1e-4)
  const p = g.attributes.position, v = new THREE.Vector3(), r = rng(seed)
  const cuts = Array.from({ length: 7 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() * 0.7 - 0.2, r() - 0.5).normalize(), d: 0.68 + r() * 0.24 }))
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    let k = 1
    for (const c of cuts) { const d = v.dot(c.n); if (d > c.d) k = Math.min(k, c.d / d + (1 - c.d / d) * 0.22) } // worn, not razor-cut, facets
    k += 0.15 * N.at(v.x * 1.4 + v.z, v.y * 1.4 + 5) + 0.055 * N.at(v.x * 4 + 9, v.z * 4 + v.y * 3) + 0.022 * N.at(v.x * 11, v.y * 11 + v.z * 9)
    // broad at the foot, so it sits in the bed instead of balancing on it
    const low = smooth(0.15, -0.7, v.y), foot = 1 + low * ((1.14 - 0.12 * v.y) / Math.max(0.42, Math.sqrt(1 - v.y * v.y)) - 1)
    v.multiplyScalar(k); v.x *= foot; v.z *= foot
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

/** Granite, with moss and lichen on top and a wet band at the waterline. */
export function rockMaterial() {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
    key: 'rock', shade: true, vertPars: 'varying vec3 vL; varying float vI;',
    vert: 'vL=position; vI=fract(sin(dot(instanceMatrix[3].xz,vec2(12.99,78.23)))*4375.5);',
    fragPars: 'varying vec3 vL; varying float vI; uniform sampler2D tRock,tRockM,tMoss,tMossM; float rWet,rRough; vec3 rN;',
    color: /* glsl */ `{
      vec3 q=vL*.45+vW*.02; vec3 dn=normalize(cross(dFdx(vW),dFdy(vW))); vec3 an=abs(dn);
      vec4 t=texture2D(tNoise,q.zy)*an.x+texture2D(tNoise,q.xz)*an.y+texture2D(tNoise,q.xy)*an.z; t/=an.x+an.y+an.z;
      vec3 c; rN=vec3(0.); rRough=.95;
      if(uPhoto>.5){
        // the photograph is laid on from three sides and blended, so it never stretches
        vec3 n=inverseTransformDirection(normalize(vNormal),viewMatrix), b=pow(abs(n),vec3(5.)); b/=b.x+b.y+b.z;
        vec3 p=vW*.95+vI*7.;
        vec4 mx=texture2D(tRockM,p.zy), my=texture2D(tRockM,p.xz), mz=texture2D(tRockM,p.xy);
        c=texture2D(tRock,p.zy).rgb*b.x+texture2D(tRock,p.xz).rgb*b.y+texture2D(tRock,p.xy).rgb*b.z;
        c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.55); c=pow(c*2.4,vec3(1.45))*.34; // greyer, with more bite, like granite
        float hh=mx.b*b.x+my.b*b.y+mz.b*b.z;
        c*=mix(vec3(.9,.97,1.06),vec3(1.12,1.03,.92),vI)*mix(1.,.62,step(.72,fract(vI*9.)))*(.62+.5*t.r+.36*hh);
        mx.xy=mx.xy*2.-1.; my.xy=my.xy*2.-1.; mz.xy=mz.xy*2.-1.;
        rN=vec3(my.x*b.y+mz.x*b.z,mx.y*b.x+mz.y*b.z,mx.x*b.x+my.y*b.y);
        rRough=mx.a*b.x+my.a*b.y+mz.a*b.z;
        // lichen and moss settle on top, thickest where the rock is raised
        vec4 mm=texture2D(tMossM,vW.xz*.45);
        float k=smoothstep(.42,.62,smoothstep(.2,.95,n.y)*.55+t.g*.5+(mm.b-.5)*.35-.12)*smoothstep(.12,.4,vW.y);
        c=mix(c,texture2D(tMoss,vW.xz*.45).rgb*vec3(1.35,1.5,1.2),k*.9);
        rN=mix(rN,vec3(mm.x*2.-1.,0.,mm.y*2.-1.),k); rRough=mix(rRough,mm.a,k);
      } else {
        vec4 f=texture2D(tNoise,q.zy*5.)*an.x+texture2D(tNoise,q.xz*5.)*an.y+texture2D(tNoise,q.xy*5.)*an.z; f/=an.x+an.y+an.z;
        c=mix(vec3(.19,.185,.18),vec3(.42,.39,.35),smoothstep(.3,.7,t.r)); c*=.55+.85*f.g;
        c=mix(c,vec3(.46,.47,.38),smoothstep(.6,.68,f.r*.6+t.g*.45)*.55);
        float up=smoothstep(.35,.8,dn.y);
        c=mix(c,vec3(.085,.12,.03)*(.6+.9*f.g),up*smoothstep(.5,.66,t.g+.05)*smoothstep(.2,.5,vW.y)*.85);
      }
      rWet=1.-smoothstep(.02,.13,vW.y+(t.r-.5)*.16);
      c*=mix(1.,.58,rWet*step(0.,vW.y)); c=mix(c,vec3(dot(c,vec3(.35,.5,.15)))*vec3(.74,.68,.42)*(.42+.5*t.g),smoothstep(.03,-.1,vW.y)*.9);
      diffuseColor.rgb=c;
    }`,
    rough: 'roughnessFactor=mix(rRough,.46,rWet);',
    normal: /* glsl */ `if(uPhoto>.5) normal=normalize(normal+(viewMatrix*vec4(rN,0.)).xyz*1.7); else { vec2 e=vec2(.004,0.); vec2 u=vL.xz*1.6+vL.y; float h=texture2D(tNoise,u).g; vec2 d=vec2(texture2D(tNoise,u+e.xy).g-h,texture2D(tNoise,u+e.yx).g-h);
      normal=normalize(normal-(viewMatrix*vec4(d.x,0.,d.y,0.)).xyz*5.); }`,
  })
}

/** A bleached log, 8.5 m long, standing on end. */
export function driftLog() {
  const log = new THREE.CylinderGeometry(0.13, 0.3, 8.5, 14, 24)
  const p = log.attributes.position, N = new Noise(8)
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.14 * N.at(a * 2, y * 0.8) + 0.05 * N.at(a * 9, y * 0.5)
    p.setX(i, p.getX(i) * k + Math.sin(y * 0.4) * 0.12); p.setZ(i, p.getZ(i) * k)
  }
  // broken off short at the top, with stubs where limbs were, and the root plate still on
  const lift = (x: number, z: number) => 0.22 * N.at(x * 9, z * 9) + 0.12 * N.at(x * 24, z * 24 + 3)
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 4.2) p.setY(i, p.getY(i) + lift(p.getX(i), p.getZ(i)) * 1.6)
  const parts: THREE.BufferGeometry[] = [log], r = rng(17)
  const limb = (pts: THREE.Vector3[], a: number, b: number) => {
    const n = 7, g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, 1, 7), q = g.attributes.position, c = new THREE.Vector3(), path = g.parameters.path, v = new THREE.Vector3()
    for (let i = 0; i <= n; i++) { path.getPointAt(i / n, c); for (let j = 0; j <= 7; j++) { const k = i * 8 + j; v.fromBufferAttribute(q, k).sub(c).multiplyScalar((a + (b - a) * (i / n)) * (0.85 + r() * 0.3)).add(c); q.setXYZ(k, v.x, v.y, v.z) } }
    parts.push(g)
  }
  for (let i = 0; i < 9; i++) {
    const y = -1.6 + i * 0.66 + r() * 0.3, a = i * 2.4 + r(), l = 0.14 + Math.pow(r(), 2) * 0.75, d = new THREE.Vector3(Math.cos(a), 0.55 + r() * 0.5, Math.sin(a)), o = new THREE.Vector3(Math.sin(y * 0.4) * 0.12, y, 0)
    limb([o, o.clone().addScaledVector(d, 0.12 + l * 0.5), o.clone().addScaledVector(d, 0.14 + l).add(new THREE.Vector3((r() - 0.5) * 0.1, -0.06 * l, (r() - 0.5) * 0.1))], 0.045 + r() * 0.02, 0.014)
  }
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * 6.283 + r() * 0.4, l = 0.42 + r() * 0.55, x = Math.cos(a), z = Math.sin(a), o = new THREE.Vector3(-0.12, -3.75, 0)
    limb([o, new THREE.Vector3(-0.12 + x * 0.27, -4.12, z * 0.27), new THREE.Vector3(-0.12 + x * l * 0.75, -4.32 - r() * 0.12, z * l * 0.75), new THREE.Vector3(-0.12 + x * l + (r() - 0.5) * 0.25, -4.34 - r() * 0.3, z * l + (r() - 0.5) * 0.25)], 0.11 + r() * 0.05, 0.016)
  }
  const whole = mergeGeometries(parts)
  whole.computeVertexNormals()
  const wood = patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), {
    key: 'log', vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
    color: /* glsl */ `float a=atan(vL.z,vL.x); float g=texture2D(tNoise,vec2(a*.9,vL.y*.05)).g, g2=texture2D(tNoise,vec2(a*3.,vL.y*.12)).r;
      float crack=smoothstep(.3,.24,texture2D(tNoise,vec2(a*2.2+.3,vL.y*.035)).r), bark=smoothstep(.56,.62,texture2D(tNoise,vec2(a*.22+.1,vL.y*.07)).g);
      vec3 grey=mix(vec3(.13,.115,.1),vec3(.36,.335,.3),g*.7+g2*.45)*(1.-.6*crack); vec3 rind=vec3(.1,.075,.055)*(.5+1.1*texture2D(tNoise,vec2(a*2.6,vL.y*.55)).g);
      diffuseColor.rgb=mix(grey,rind,bark*.9)*mix(1.,.4,1.-smoothstep(.02,.16,vW.y));`,
  })
  return { log: whole, wood }
}

export function buildRocks(river: River, eye: THREE.Vector3) {
  const group = new THREE.Group()
  const r = rng(river.beat.seed * 13 + 1)
  const mat = rockMaterial()

  // as many facets as you could make out from the closest you can wade to it
  const DETAIL = [15, 9, 5, 4, 2], cut = (d: number[]) => d.flatMap((n) => [boulder(1, n), boulder(2, n), boulder(3, n)])
  const geos = cut(DETAIL), rough = cut([5, 3, 2, 1, 1]), stones: THREE.InstancedMesh[] = []
  const lists: THREE.Matrix4[][] = geos.map(() => [])
  const put = (x: number, y: number, z: number, s: number, flat: number) => {
    const e = new THREE.Euler((r() - 0.5) * 0.4, r() * 6.283, (r() - 0.5) * 0.4)
    const seen = s / Math.max(1, Math.hypot(x - eye.x, z - eye.z) - 7)
    const d = s > 0.36 ? (seen > 0.09 ? 0 : seen > 0.035 ? 1 : seen > 0.014 ? 2 : 3) : seen > 0.02 ? 3 : 4
    lists[Math.floor(r() * 3) + d * 3].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(s, s * flat, s * (0.8 + r() * 0.3))))
  }
  for (const k of river.beat.rocks) {
    const z = k.n + zc(k.x), d = river.depthAt(k.x, k.n)
    const top = k.h ?? 0.24 + k.r * 0.38
    const hh = (d + top) * 0.58
    put(k.x, top - hh * 0.92, z, k.r * 1.12, hh / (k.r * 1.12))
  }
  // loose stones: bank edges, shallows and submerged cobble
  for (let i = 0; i < 620; i++) {
    const x = -70 + Math.pow(r(), 0.7) * 95, side = r() < 0.5 ? 1 : -1, w = river.halfWidth(x)
    const deep = r() < 0.36
    const n = deep ? (r() * 2 - 1) * w * 0.86 : side * (w + (r() - 0.45) * (side > 0 ? 6 : 1.8))
    const z = n + zc(x)
    if (Math.abs(x) < 1.6 && n > river.anglerN - 3) continue
    const s = deep ? 0.12 + Math.pow(r(), 3) * 0.3 : 0.08 + Math.pow(r(), 4) * 0.62
    const y = river.height(x, z)
    if (deep && -y < s * 0.9) continue
    put(x, y - s * 0.02, z, s, 0.6 + r() * 0.25)
  }
  lists.forEach((l, i) => {
    if (!l.length) return
    const im = new THREE.InstancedMesh(geos[i], mat, l.length)
    l.forEach((mm, j) => im.setMatrixAt(j, mm))
    im.castShadow = im.receiveShadow = true
    im.frustumCulled = false
    im.userData.i = i
    group.add(im); stones.push(im)
  })

  // one wind-thrown log reaching into the far seam
  const { log, wood } = driftLog()
  const lx = river.beat.id === 'boulder' ? -13.5 : 7.5, ln = -river.halfWidth(lx) - 0.6
  const m = new THREE.Mesh(log, wood)
  m.position.set(lx, 0.42, ln + zc(lx))
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.62, -0.13, 0.77).normalize())
  m.castShadow = m.receiveShadow = true
  group.add(m)
  return {
    group,
    detail(step: 1 | 2) { for (const im of stones) im.geometry = (step === 1 ? geos : rough)[im.userData.i] },
    dispose() { stones.forEach((im) => im.dispose()); geos.concat(rough).forEach((g) => g.dispose()); mat.dispose(); log.dispose(); wood.dispose() },
  }
}
