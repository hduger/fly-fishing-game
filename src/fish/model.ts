import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { patch } from '../render/env'
import { lerp } from '../world/noise'
import { MOUTH, troutSkin } from './skin'
import type { SpeciesId } from './species'

/*
 * One trout, one unit long, nose at +x (0.5), tail fork at -0.5, back up.
 * The outline comes from measured proportions; swimming is a travelling wave in the vertex shader.
 */
const S = [0, 0.008, 0.025, 0.055, 0.1, 0.16, 0.215, 0.3, 0.4, 0.5, 0.6, 0.7, 0.78, 0.84, 0.885, 0.91]
const TOP = [0.002, 0.0125, 0.022, 0.034, 0.05, 0.067, 0.078, 0.092, 0.099, 0.095, 0.084, 0.067, 0.052, 0.043, 0.041, 0.042]
const BOT = [0.004, 0.015, 0.023, 0.034, 0.05, 0.068, 0.081, 0.098, 0.105, 0.1, 0.085, 0.063, 0.047, 0.039, 0.037, 0.038]
const WID = [0.003, 0.0125, 0.02, 0.0285, 0.0395, 0.0495, 0.0535, 0.0565, 0.0575, 0.055, 0.047, 0.035, 0.0245, 0.0165, 0.0085, 0.002]

function at(a: number[], s: number) {
  let i = 0
  while (i < S.length - 2 && S[i + 1] < s) i++
  const t = Math.min(1, Math.max(0, (s - S[i]) / (S[i + 1] - S[i])))
  // Catmull-Rom through uneven stations
  const g = (k: number) => k <= 0 || k >= S.length - 1 ? (a[Math.min(k + 1, S.length - 1)] - a[Math.max(k - 1, 0)]) / (S[Math.min(k + 1, S.length - 1)] - S[Math.max(k - 1, 0)]) : (a[k + 1] - a[k - 1]) / (S[k + 1] - S[k - 1])
  const h = S[i + 1] - S[i], t2 = t * t, t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * a[i] + (t3 - 2 * t2 + t) * h * g(i) + (-2 * t3 + 3 * t2) * a[i + 1] + (t3 - t2) * h * g(i + 1)
}
const pow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e)

function bodyGeo() {
  const ns = 108, vs: number[] = []
  for (let i = 0; i <= 15; i++) vs.push((i / 15) * (MOUTH - 0.004))
  vs.push(MOUTH + 0.018)
  for (let i = 1; i <= 13; i++) vs.push(lerp(MOUTH + 0.018, 1, i / 13))
  const nv = vs.length
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (const side of [1, -1]) {
    const base = pos.length / 3
    for (let i = 0; i <= ns; i++) {
      const s = 0.91 * Math.pow(i / ns, 1.35)
      const T = at(TOP, s), B = at(BOT, s), Wd = at(WID, s) * (1 + 0.05 * Math.exp(-(((s - 0.196) / 0.02) ** 2)))
      for (let j = 0; j < nv; j++) {
        const th = vs[j] * Math.PI
        const cy = Math.cos(th), sz = Math.sin(th)
        // the wrist runs out over the tail in a curve
        const over = Math.max(0, (s - 0.83) / 0.08) ** 2 * 0.026 * sz * sz
        pos.push(0.5 - s - over, cy > 0 ? pow(cy, 0.94) * T : pow(cy, 0.9) * B, side * pow(sz, 0.86) * Wd)
        uv.push(s / 0.91, vs[j])
      }
    }
    for (let i = 0; i < ns; i++) for (let j = 0; j < nv - 1; j++) {
      const a = base + i * nv + j, b = a + 1, c = a + nv, d = c + 1
      if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  // weld normals along back and belly, where the two flanks meet
  const n = g.attributes.normal, half = pos.length / 6
  for (let i = 0; i <= ns; i++) for (const j of [0, nv - 1]) { const k = i * nv + j; for (const q of [k, k + half]) { n.setXYZ(q, 0, j ? -1 : 1, 0) } }
  return g
}

type Ray = { x: number; y: number; z: number; dx: number; dy: number; dz: number; l: number }
/** Membrane stretched over rays. `f(t)` gives the ray at t along the fin base. */
function fin(nu: number, f: (t: number) => Ray, curve = 0) {
  const nvv = 6, pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let i = 0; i <= nu; i++) {
    const q = f(i / nu), m = 1 / Math.hypot(q.dx, q.dy, q.dz)
    for (let j = 0; j <= nvv; j++) {
      const v = j / nvv, l = q.l * v
      pos.push(q.x + q.dx * m * l - curve * v * v * q.l * 0.35, q.y + q.dy * m * l, q.z + q.dz * m * l)
      uv.push(i / nu, v)
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nvv; j++) { const a = i * (nvv + 1) + j, b = a + 1, c = a + nvv + 1, d = c + 1; idx.push(a, b, c, b, d, c) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}
const edge = (t: number, a: number, b: number) => Math.min(1, Math.pow(t / a, 0.7)) * Math.min(1, Math.pow((1 - t) / b, 0.6))

function finGeos() {
  const top = (s: number) => at(TOP, s) * 0.95, bot = (s: number) => -at(BOT, s) * 0.95
  const dorsal = fin(18, (t) => { const s = lerp(0.415, 0.555, t); return { x: 0.5 - s, y: top(s), z: 0, dx: -0.55 - 0.45 * t, dy: 1, dz: 0, l: 0.103 * (1 - 0.5 * t) * (0.12 + 0.88 * edge(t, 0.22, 0.05)) } }, 0.3)
  const tail = fin(26, (t) => { const k = t * 2 - 1, a = k * 0.66; return { x: 0.5 - 0.898, y: -k * 0.0385, z: 0, dx: -Math.cos(a), dy: -Math.sin(a) * 1.08, dz: 0, l: (0.092 + 0.05 * k * k) * (0.5 + 0.5 * Math.pow(Math.min(1, (1 - Math.abs(k)) / 0.16), 0.6)) } })
  const adipose = fin(6, (t) => { const s = lerp(0.755, 0.785, t); return { x: 0.5 - s, y: top(s), z: 0, dx: -1.3, dy: 1, dz: 0, l: 0.034 * (0.35 + 0.65 * edge(t, 0.5, 0.2)) } }, 0.4)
  const anal = fin(12, (t) => { const s = lerp(0.685, 0.768, t); return { x: 0.5 - s, y: bot(s), z: 0, dx: -0.6 - 0.4 * t, dy: -1, dz: 0, l: 0.083 * (1 - 0.52 * t) * (0.15 + 0.85 * edge(t, 0.2, 0.05)) } }, 0.3)
  const pair: THREE.BufferGeometry[] = [anal]
  for (const z of [1, -1]) {
    // pelvic and pectoral fins open like a fan from a narrow root, longest a little behind the front ray, with round tips
    const fan = (s0: number, base: number, drop: number, out: number, L: number, from: number, to: number, y: (s: number) => number) => fin(16, (t) => {
      const s = s0 + base * t, a = lerp(from, to, t), round = Math.pow(Math.sin(Math.PI * (0.2 + 0.74 * t)), 0.55)
      return { x: 0.5 - s, y: y(s), z: z * drop, dx: -Math.cos(a), dy: -Math.sin(a), dz: z * out * (1 - 0.35 * t), l: L * (1 - 0.34 * t) * round }
    }, 0.16)
    pair.push(fan(0.505, 0.022, 0.018, 0.42, 0.082, 0.95, 0.2, (s) => bot(s) * 0.92))
    pair.push(fan(0.226, 0.014, 0.037, 0.55, 0.118, 0.78, 0.12, (s) => bot(s) * 0.74))
  }
  return { upper: mergeGeometries([dorsal, tail, adipose]), lower: mergeGeometries(pair) }
}

function eyeGeo() {
  const parts: THREE.BufferGeometry[] = []
  for (const z of [1, -1]) {
    const g = new THREE.SphereGeometry(0.0142, 28, 20)
    g.rotateX((z * Math.PI) / 2) // pole faces out, so v is distance from the pupil
    g.scale(1.06, 1, 0.55)
    g.rotateY(z * 0.2); g.rotateX(-z * 0.12)
    g.translate(0.5 - 0.0685, 0.0178, z * 0.0268)
    parts.push(g)
  }
  return mergeGeometries(parts)
}

function eyeTex() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256
  const c = cv.getContext('2d')!
  const g = c.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#020203'); g.addColorStop(0.2, '#020203'); g.addColorStop(0.225, '#e9c768'); g.addColorStop(0.27, '#b98a36'); g.addColorStop(0.38, '#6e5122'); g.addColorStop(0.43, '#1c140a'); g.addColorStop(1, '#120c06')
  c.fillStyle = g; c.fillRect(0, 0, 128, 256)
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${i % 2 ? '30,18,6' : '255,226,150'},.25)`; c.fillRect(Math.random() * 128, 60 + Math.random() * 26, 1.5, 8 + Math.random() * 18) }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace
  return t
}

const BEND = /* glsl */ `
uniform float uPhase,uAmp,uCurve,uJaw,uGill;
vec3 swim(vec3 p, out float ang){
  float s=.5-p.x;
  float env=.12+.1*s+1.15*s*s;
  float k=5.4;
  float z=uAmp*env*sin(uPhase-k*s)+uCurve*(s-.3)*(s-.3)*sign(s-.3)*1.1;
  float dz=uAmp*(env*-k*cos(uPhase-k*s)+(.1+2.3*s)*sin(uPhase-k*s))+uCurve*2.2*abs(s-.3);
  ang=atan(dz); float c=cos(ang),n=sin(ang);
  return vec3(p.x+n*p.z,p.y,z+c*p.z);
}`

export interface SwimUniforms { uPhase: { value: number }; uAmp: { value: number }; uCurve: { value: number }; uJaw: { value: number }; uGill: { value: number }; uFlash: { value: number } }

let shared: { body: THREE.BufferGeometry; upper: THREE.BufferGeometry; lower: THREE.BufferGeometry; eye: THREE.BufferGeometry; eyeT: THREE.Texture } | null = null

/** Water eats most of the light on a holding fish. Give some back so it can be spotted from the bank. */
const LIFT = `outgoingLight*=1.+uLift*(.3*smoothstep(.02,-.3,vW.y)+.7*smoothstep(-.4,-1.1,vW.y));
  // seen from the bank a trout is a dim olive shape: the water takes the shine off its sides
  { float sunk=smoothstep(.0,-.22,vW.y), lm=dot(outgoingLight,vec3(.35,.5,.15)); vec3 dim=mix(outgoingLight,lm*vec3(.98,.96,.6),.42); dim*=1./(1.+2.1*lm); outgoingLight=mix(outgoingLight,dim,sunk); }
  // a turning flank catches the light: brighter skin, not a new color, and only under water
  float fl=uFlash*smoothstep(-.12,-.45,vW.y); outgoingLight+=fl*(uSunCol*.5+uAmb*1.1)*(diffuseColor.rgb*1.25+.07);`

export class TroutModel {
  readonly root = new THREE.Group()
  readonly swim: SwimUniforms = { uPhase: { value: Math.random() * 6 }, uAmp: { value: 0.03 }, uCurve: { value: 0 }, uJaw: { value: 0 }, uGill: { value: 0 }, uFlash: { value: 0 } }
  private mats: THREE.Material[] = []

  constructor(id: SpeciesId, env: THREE.Texture | null) {
    shared ??= { body: bodyGeo(), ...finGeos(), eye: eyeGeo(), eyeT: eyeTex() }
    const skin = troutSkin(id)
    const vn = /* glsl */ `float sa; vec3 sp=swim(position,sa); { float c=cos(sa),n=sin(sa); objectNormal=vec3(objectNormal.x*c+objectNormal.z*n,objectNormal.y,-objectNormal.x*n+objectNormal.z*c); }`
    const mk = <T extends THREE.Material>(m: T, key: string, extra = '', light = '') => {
      patch(m, { key: 'trout-' + key, uniforms: this.swim as unknown as Record<string, THREE.IUniform>, vertPars: BEND, fragPars: 'uniform float uFlash,uLift;', vertNormal: vn, vert: `transformed=sp;${extra}`, light: light + LIFT })
      this.mats.push(m)
      return m
    }
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.Mesh(g, m)
      o.castShadow = o.receiveShadow = true
      o.frustumCulled = false
      this.root.add(o)
      return o
    }
    const jaw = /* glsl */ `{ float s=.5-position.x; float lo=smoothstep(${(MOUTH - 0.003).toFixed(3)},${(MOUTH + 0.018).toFixed(3)},uv.y);
      float w=lo*(1.-smoothstep(.0,.118,s)); float a=uJaw*.62; vec2 h=vec2(.5-.112,-.004); vec2 d=transformed.xy-h;
      transformed.xy=mix(transformed.xy,h+vec2(d.x*cos(a)+d.y*sin(a),d.y*cos(a)-d.x*sin(a)),w);
      float gl=smoothstep(.13,.19,s)*(1.-smoothstep(.2,.215,s))*smoothstep(.25,.4,uv.y); transformed.z+=sign(position.z)*gl*uGill*.012; }`
    add(shared.body, mk(new THREE.MeshPhysicalMaterial({
      map: skin.map, bumpMap: skin.bump, bumpScale: 0.7, roughnessMap: skin.rough, roughness: 1, metalness: 0.12,
      clearcoat: 0.55, clearcoatRoughness: 0.22, envMap: env, envMapIntensity: 0.75, side: THREE.DoubleSide,
    }), 'body', jaw))
    const through = 'outgoingLight+=diffuseColor.rgb*(uSunCol*.3+uAmb*.12)*(.6+.8*smoothstep(.2,1.,vMapUv.y));'
    const f = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.42, side: THREE.DoubleSide, transparent: true, envMap: env, envMapIntensity: 0.4 })
    add(shared.upper, mk(f(skin.dorsal), 'fin', '', through))
    add(shared.lower, mk(f(skin.fin), 'fin2', 'transformed.z+=sign(position.z)*abs(position.z)*.35*sin(uTime*3.1+position.x*9.)*step(.03,abs(position.z));', through))
    add(shared.eye, mk(new THREE.MeshPhysicalMaterial({ map: shared.eyeT, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMap: env, envMapIntensity: 1 }), 'eye'))
    this.root.rotation.order = 'YZX'
  }

  setLayer(n: number) { this.root.traverse((o) => o.layers.set(n)) }
  setEnv(env: THREE.Texture | null) { for (const m of this.mats) (m as THREE.MeshStandardMaterial).envMap = env }
  dispose() { this.mats.forEach((m) => m.dispose()) }
}
