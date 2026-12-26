import * as THREE from 'three'
import { patch } from '../render/env'
import type { BeastId } from '../game/attack'
import { Noise, clamp, lerp, smooth } from '../world/noise'
import { Flesh, skin, type Blob, type V3 } from './sculpt'

/*
 * A bear and a mountain lion, in metres, standing on y = 0 and facing +x.
 * The body is one skin over soft shapes, bent by a small skeleton and covered in shells of fur.
 */
const BONES = ['hips', 'chest', 'neck', 'head', 'jaw', 'armL', 'foreL', 'pawL', 'armR', 'foreR', 'pawR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR', 'tail1', 'tail2', 'tail3'] as const
type Bone = (typeof BONES)[number]
const PARENT: Record<Bone, Bone | null> = {
  hips: null, chest: 'hips', neck: 'chest', head: 'neck', jaw: 'head', armL: 'chest', foreL: 'armL', pawL: 'foreL', armR: 'chest', foreR: 'armR', pawR: 'foreR',
  legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR', tail1: 'hips', tail2: 'tail1', tail3: 'tail2',
}
/** Left side is written once and mirrored. */
const mirror = (n: string) => n.replace(/L$/, 'R') as Bone

interface Plan {
  joints: Partial<Record<Bone, V3>>
  flesh: [bone: Bone, a: V3, b: V3, ra: number, rb: number, k?: number, sz?: number][]
  mouth: [a: V3, b: V3, ra: number, rb: number]
  lo: V3; hi: V3; step: number; fur: number; strands: number
  eye: { from: V3; to: V3; r: number; iris: number; slit: boolean }
  nose: { at: V3; s: V3 }
  teeth: { up: V3; down: V3; len: number; r: number }
  tongue: { a: V3; b: V3; r: number }
  claws: { n: number; len: number; r: number; color: number }
  /** Colour, and how long the fur is here: 1 is normal, 0 is bare. */
  paint: (p: THREE.Vector3, n: THREE.Vector3, noise: Noise) => [number, number, number, number]
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => lerp(v, b[i], t))
const ball = (p: THREE.Vector3, c: V3, r0: number, r1: number) => 1 - smooth(r0, r1, Math.hypot(p.x - c[0], p.y - c[1], Math.abs(p.z) - c[2]))

const BEAR: Plan = {
  joints: {
    hips: [-0.6, 0.84, 0], chest: [0.05, 0.84, 0], neck: [0.46, 0.9, 0], head: [0.82, 0.95, 0], jaw: [0.88, 0.885, 0],
    armL: [0.36, 0.78, 0.2], foreL: [0.33, 0.42, 0.21], pawL: [0.34, 0.1, 0.21], legL: [-0.6, 0.72, 0.19], shinL: [-0.46, 0.42, 0.21], footL: [-0.62, 0.13, 0.21],
    tail1: [-0.95, 0.88, 0], tail2: [-1, 0.86, 0], tail3: [-1.03, 0.85, 0],
  },
  flesh: [
    ['hips', [-0.62, 0.79, 0], [-0.2, 0.75, 0], 0.35, 0.37, 0.15, 0.92], ['chest', [-0.2, 0.75, 0], [0.34, 0.79, 0], 0.36, 0.33, 0.13, 0.86],
    ['chest', [0.18, 0.99, 0], [0.4, 1.02, 0], 0.17, 0.19, 0.16], // the hump
    ['neck', [0.42, 0.87, 0], [0.76, 0.93, 0], 0.28, 0.2, 0.14],
    ['head', [0.84, 0.965, 0], [0.96, 0.965, 0], 0.165, 0.125, 0.08], ['head', [0.86, 0.91, 0.085], [0.9, 0.91, 0.085], 0.085, 0.07, 0.07], ['head', [0.86, 0.91, -0.085], [0.9, 0.91, -0.085], 0.085, 0.07, 0.07],
    ['head', [1, 0.945, 0], [1.19, 0.915, 0], 0.08, 0.062, 0.07, 0.95],
    ['jaw', [0.9, 0.86, 0], [1.13, 0.785, 0], 0.075, 0.042, 0.035, 0.95],
    ['head', [0.8, 1.115, 0.125], [0.795, 1.135, 0.135], 0.052, 0.046, 0.035], ['head', [0.8, 1.115, -0.125], [0.795, 1.135, -0.135], 0.052, 0.046, 0.035],
    ['armL', [0.34, 0.76, 0.18], [0.33, 0.44, 0.21], 0.2, 0.125, 0.07], ['foreL', [0.33, 0.44, 0.21], [0.34, 0.12, 0.21], 0.12, 0.09, 0.05], ['pawL', [0.35, 0.075, 0.21], [0.47, 0.055, 0.215], 0.085, 0.068, 0.04, 1.15],
    ['legL', [-0.6, 0.72, 0.17], [-0.47, 0.42, 0.21], 0.255, 0.145, 0.07], ['shinL', [-0.47, 0.42, 0.21], [-0.6, 0.15, 0.21], 0.13, 0.088, 0.05], ['footL', [-0.61, 0.075, 0.21], [-0.41, 0.055, 0.215], 0.082, 0.07, 0.04, 1.1],
    ['tail1', [-0.93, 0.86, 0], [-1, 0.82, 0], 0.06, 0.045, 0.06],
  ],
  mouth: [[0.93, 0.885, 0], [1.24, 0.84, 0], 0.022, 0.036],
  lo: [-1.15, -0.08, -0.48], hi: [1.35, 1.32, 0.48], step: 0.026, fur: 0.062, strands: 165,
  eye: { from: [1.25, 1.06, 0.2], to: [0.93, 0.975, 0.045], r: 0.0185, iris: 0x5a2c0c, slit: false },
  nose: { at: [1.236, 0.938, 0], s: [0.02, 0.023, 0.033] },
  teeth: { up: [1.165, 0.872, 0.036], down: [1.125, 0.815, 0.03], len: 0.052, r: 0.0105 },
  tongue: { a: [0.95, 0.858, 0], b: [1.12, 0.822, 0], r: 0.03 },
  claws: { n: 5, len: 0.085, r: 0.0095, color: 0x2b2018 },
  paint(p, n, N) {
    const v = N.fbm(p.x * 2.2 + 4, p.y * 2.2 + p.z * 2, 3)
    let c = mix([0.115, 0.066, 0.036], [0.21, 0.128, 0.07], clamp(0.5 + v))
    c = mix(c, [0.27, 0.185, 0.105], 0.7 * smooth(0.85, 1.15, p.y) * smooth(0.95, 0.5, p.x) * smooth(-0.5, 0.2, p.x)) // grizzled over the hump
    c = mix(c, [0.06, 0.034, 0.02], smooth(0.5, 0.12, p.y)) // dark legs
    c = mix(c, [0.22, 0.145, 0.085], smooth(0.98, 1.1, p.x) * smooth(0.7, 0.8, p.y)) // pale muzzle
    c = mix(c, [0.03, 0.017, 0.012], 0.8 * ball(p, [1.0, 1, 0.07], 0.02, 0.05))
    let f = lerp(1, 0.3, smooth(0.86, 1.02, p.x) * smooth(0.65, 0.75, p.y)) * lerp(0.45, 1, smooth(0.05, 0.35, p.y))
    f *= 1 - 0.75 * smooth(1.06, 1.18, p.x)
    if (p.y > 1.08 && Math.abs(p.z) > 0.08) f *= 0.5
    return mouthPaint(BEAR, p, n, c, f)
  },
}

const LION: Plan = {
  joints: {
    hips: [-0.5, 0.63, 0], chest: [0.02, 0.62, 0], neck: [0.4, 0.68, 0], head: [0.66, 0.8, 0], jaw: [0.69, 0.75, 0],
    armL: [0.36, 0.6, 0.1], foreL: [0.31, 0.32, 0.105], pawL: [0.33, 0.07, 0.105], legL: [-0.48, 0.56, 0.1], shinL: [-0.34, 0.35, 0.11], footL: [-0.54, 0.2, 0.11],
    tail1: [-0.68, 0.66, 0], tail2: [-0.93, 0.42, 0], tail3: [-1.16, 0.25, 0],
  },
  flesh: [
    ['hips', [-0.5, 0.6, 0], [-0.15, 0.59, 0], 0.16, 0.145, 0.1, 0.8], ['chest', [-0.15, 0.59, 0], [0.33, 0.565, 0], 0.145, 0.185, 0.09, 0.68],
    ['chest', [0.28, 0.72, 0.045], [0.36, 0.66, 0.07], 0.06, 0.07, 0.05], ['chest', [0.28, 0.72, -0.045], [0.36, 0.66, -0.07], 0.06, 0.07, 0.05], // shoulder blades
    ['neck', [0.38, 0.65, 0], [0.62, 0.77, 0], 0.15, 0.105, 0.1],
    ['head', [0.65, 0.8, 0], [0.745, 0.803, 0], 0.092, 0.07, 0.05, 1.12], ['head', [0.69, 0.768, 0.07], [0.72, 0.762, 0.068], 0.05, 0.042, 0.04], ['head', [0.69, 0.768, -0.07], [0.72, 0.762, -0.068], 0.05, 0.042, 0.04],
    ['head', [0.79, 0.841, 0.03], [0.768, 0.858, 0.076], 0.02, 0.015, 0.018], ['head', [0.79, 0.841, -0.03], [0.768, 0.858, -0.076], 0.02, 0.015, 0.018], // brow, drawn down
    ['head', [0.765, 0.818, 0], [0.858, 0.79, 0], 0.041, 0.031, 0.03], // bridge of the nose
    ['head', [0.79, 0.768, 0.022], [0.852, 0.762, 0.02], 0.038, 0.031, 0.02], ['head', [0.79, 0.768, -0.022], [0.852, 0.762, -0.02], 0.038, 0.031, 0.02], // whisker pads
    ['jaw', [0.7, 0.728, 0], [0.832, 0.664, 0], 0.05, 0.033, 0.022, 1.2],
    ['head', [0.625, 0.865, 0.076], [0.59, 0.892, 0.1], 0.03, 0.02, 0.02], ['head', [0.625, 0.865, -0.076], [0.59, 0.892, -0.1], 0.03, 0.02, 0.02], // ears laid back
    ['armL', [0.35, 0.59, 0.09], [0.31, 0.33, 0.108], 0.112, 0.066, 0.06], ['foreL', [0.31, 0.33, 0.108], [0.33, 0.1, 0.108], 0.058, 0.037, 0.03], ['pawL', [0.335, 0.055, 0.108], [0.42, 0.036, 0.11], 0.05, 0.05, 0.022, 1.3],
    ['legL', [-0.48, 0.56, 0.08], [-0.35, 0.36, 0.105], 0.145, 0.082, 0.07], ['shinL', [-0.35, 0.36, 0.11], [-0.53, 0.21, 0.11], 0.07, 0.042, 0.035], ['footL', [-0.535, 0.2, 0.11], [-0.5, 0.05, 0.11], 0.04, 0.038, 0.025], ['footL', [-0.49, 0.045, 0.11], [-0.395, 0.036, 0.112], 0.048, 0.048, 0.025, 1.25],
    ['tail1', [-0.6, 0.66, 0], [-0.93, 0.42, 0], 0.05, 0.034, 0.06], ['tail2', [-0.93, 0.42, 0], [-1.16, 0.25, 0], 0.034, 0.03, 0.02], ['tail3', [-1.16, 0.25, 0], [-1.4, 0.26, 0], 0.03, 0.034, 0.02],
  ],
  mouth: [[0.735, 0.734, 0], [0.9, 0.704, 0], 0.013, 0.025],
  lo: [-1.5, -0.06, -0.3], hi: [0.98, 1.04, 0.3], step: 0.0165, fur: 0.0095, strands: 430,
  eye: { from: [1.1, 0.83, 0.075], to: [0.755, 0.819, 0.043], r: 0.0135, iris: 0x7d6a26, slit: true },
  nose: { at: [0.884, 0.8, 0], s: [0.011, 0.0125, 0.02] },
  teeth: { up: [0.862, 0.735, 0.027], down: [0.838, 0.69, 0.023], len: 0.044, r: 0.0072 },
  tongue: { a: [0.75, 0.722, 0], b: [0.83, 0.698, 0], r: 0.021 },
  claws: { n: 4, len: 0.032, r: 0.005, color: 0xd9ccb0 },
  paint(p, n, N) {
    const v = N.fbm(p.x * 3 + 7, p.y * 3 + p.z * 3, 3)
    let c = mix([0.33, 0.215, 0.12], [0.42, 0.285, 0.165], clamp(0.5 + v))
    c = mix(c, [0.2, 0.12, 0.062], 0.65 * smooth(0.2, 0.9, n.y)) // darker down the back
    const pale = [0.62, 0.545, 0.44]
    c = mix(c, pale, 0.9 * Math.max(smooth(0.1, -0.75, n.y), 0.55 * smooth(0.6, 1, n.x) * smooth(0.42, 0.5, p.y) * smooth(0.66, 0.56, p.y) * smooth(0.09, 0.03, Math.abs(p.z))) * smooth(0.12, 0.4, p.y))
    c = mix(c, pale, 0.9 * ball(p, [0.862, 0.752, 0.028], 0.026, 0.044)); c = mix(c, pale, 0.95 * ball(p, [0.82, 0.665, 0], 0.045, 0.085)); c = mix(c, pale, 0.7 * ball(p, [0.792, 0.856, 0.022], 0.008, 0.026))
    c = mix(c, [0.03, 0.02, 0.015], 0.92 * ball(p, [0.818, 0.778, 0.066], 0.022, 0.046)) // dark patch either side of the nose
    c = mix(c, [0.035, 0.022, 0.016], 0.9 * ball(p, [0.782, 0.818, 0.05], 0.02, 0.036)) // eye liner
    c = mix(c, [0.06, 0.036, 0.025], smooth(0.87, 0.885, p.y) * smooth(0.6, 0.585, p.x)) // backs of the ears
    c = mix(c, [0.05, 0.028, 0.018], smooth(-1.24, -1.32, p.x)) // tail tip
    let f = lerp(1, 0.45, smooth(0.6, 0.78, p.x)) * lerp(0.6, 1, smooth(0.05, 0.3, p.y))
    f *= 1 - 0.5 * smooth(0.8, 0.87, p.x); if (p.x < -0.7) f *= 1.15
    return mouthPaint(LION, p, n, c, f)
  },
}
const PLANS: Record<BeastId, Plan> = { bear: BEAR, lion: LION }

/** Inside of the mouth is wet, dark and bare; lips are black. */
function mouthPaint(pl: Plan, p: THREE.Vector3, n: THREE.Vector3, c: number[], f: number): [number, number, number, number] {
  const [a, b, ra, rb] = pl.mouth, h = clamp((p.x - a[0]) / (b[0] - a[0]))
  if (p.x > a[0] - ra * 2) {
    const mid = lerp(a[1], b[1], h), r = lerp(ra, rb, h), d = Math.abs(p.y - mid), facing = p.y > mid ? -n.y : n.y
    const inside = smooth(0.5, 0.85, facing) * smooth(r * 2, r * 1.3, d)
    const lip = smooth(0, 0.45, facing) * smooth(r * 2.4, r * 1.6, d)
    c = mix(c, [0.02, 0.012, 0.012], lip * 0.9); c = mix(c, [0.13, 0.03, 0.032], inside)
    f *= 1 - Math.max(inside, lip)
  }
  return [c[0], c[1], c[2], f]
}

const SHELLS = 15

function furMaterial(plan: Plan, shells: boolean) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.78, vertexColors: true }), {
    key: `fur${shells}${plan.strands}`,
    vertPars: 'attribute float fur,shell; varying vec3 vL; varying float vH,vF;',
    vert: /* glsl */ `vL=position; vH=shell; vF=fur; { vec3 nb=normal, comb=vec3(-1.,-.6,0.); comb-=nb*dot(comb,nb); transformed+=(nb*shell+comb*shell*1.5)*fur*${plan.fur.toFixed(4)}; }`,
    fragPars: /* glsl */ `varying vec3 vL; varying float vH,vF; float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }`,
    color: /* glsl */ `{
      vec3 q=vL*${plan.strands.toFixed(1)}; q+=.6*sin(q.yzx*.9)+.3*sin(q.zxy*2.3); vec3 id=floor(q), f=fract(q)-.5; float rnd=h31(id);
      ${shells ? 'float len=.42+.58*rnd; if(vF<.04||vH>len||length(f)>.66*(1.-.8*vH/len)) discard;' : ''}
      float tuft=texture2D(tNoise,vL.xy*1.3+vL.z*.7).g;
      float deep=mix(1.,mix(${plan.eye.slit ? '.74,1.08' : '.4,1.3'},vH),smoothstep(.02,.3,vF));
      diffuseColor.rgb*=deep*(${plan.eye.slit ? '.9+.2' : '.72+.56'}*rnd)*(${plan.eye.slit ? '.86+.28' : '.66+.68'}*tuft);${plan.eye.slit ? '' : ' diffuseColor.rgb+=vec3(.075,.052,.03)*vH*vH*step(.62,rnd)*smoothstep(.3,.7,vF);'}
    }`,
    rough: 'roughnessFactor=mix(.32,roughnessFactor,smoothstep(.0,.15,vF));',
    light: 'outgoingLight+=diffuseColor.rgb*uAmb*.55; outgoingLight+=diffuseColor.rgb*uSunCol*pow(1.-clamp(dot(normalize(vNormal),normalize(vViewPosition)),0.,1.),3.)*.28*vH;', // you usually see it against the light, and fur glows a little
  })
}

/** How the animal is holding itself. Every number is 0 at a quiet stand; angles are in radians. */
export interface Pose { rear: number; crouch: number; reach: number; jaw: number; look: number; turn: number; gait: number; stride: number; limp: number; swipe: number; tail: number }
export const REST: Pose = { rear: 0, crouch: 0, reach: 0, jaw: 0, look: 0, turn: 0, gait: 0, stride: 0, limp: 0, swipe: 0, tail: 0 }

export class Beast {
  /** Draws one in `every` layers of fur, always with the outermost. */
  coat: (every: number) => void = () => {}
  readonly root = new THREE.Group()
  private bones = {} as Record<Bone, THREE.Bone>
  private rest = {} as Record<Bone, THREE.Vector3>
  private headAt = new THREE.Vector3()
  private toes: { bone: Bone; at: THREE.Vector3; r: number }[] = []

  constructor(readonly id: BeastId) {
    const plan = PLANS[id], joints = {} as Record<Bone, V3>
    for (const [n, p] of Object.entries(plan.joints) as [Bone, V3][]) { joints[n] = p; if (/L$/.test(n)) joints[mirror(n)] = [p[0], p[1], -p[2]] }
    const list = BONES.map((n) => { const b = new THREE.Bone(); b.name = n; this.bones[n] = b; return b })
    for (const n of BONES) {
      const p = PARENT[n], at = new THREE.Vector3(...joints[n])
      this.rest[n] = p ? at.sub(new THREE.Vector3(...joints[p])) : at
      this.bones[n].position.copy(this.rest[n])
      ;(p ? this.bones[p] : this.root).add(this.bones[n])
    }
    this.root.updateMatrixWorld(true)

    const blobs: Blob[] = []
    for (const [bone, a, b, ra, rb, k = 0.05, sz = 1] of plan.flesh) {
      blobs.push({ a, b, ra, rb, k, sz, bone: BONES.indexOf(bone) })
      if (/L$/.test(bone)) blobs.push({ a: [a[0], a[1], -a[2]], b: [b[0], b[1], -b[2]], ra, rb, k, sz, bone: BONES.indexOf(mirror(bone)) })
    }
    const [ma, mb, mra, mrb] = plan.mouth
    const flesh = new Flesh(blobs, [{ a: ma, b: mb, ra: mra, rb: mrb, k: 0.012, sz: 3, bone: 0 }])
    const { pts, nor, idx } = skin(flesh, plan.lo, plan.hi, plan.step), noise = new Noise(id === 'bear' ? 3 : 8)
    const n = pts.length, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), fur = new Float32Array(n), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4)
    pts.forEach((p, i) => {
      p.toArray(pos, i * 3); nor[i].toArray(nrm, i * 3)
      const c = plan.paint(p, nor[i], noise); col.set(c.slice(0, 3), i * 3); fur[i] = c[3]
      flesh.weights(p, plan.step * 1.5).forEach(([b, w], j) => { si[i * 4 + j] = b; sw[i * 4 + j] = w })
    })
    const build = (from: number, to: number) => {
      const c = to - from, g = new THREE.BufferGeometry(), rep = <T extends Float32Array | Uint16Array>(a: T) => { const o = new (a.constructor as new (n: number) => T)(a.length * c); for (let i = 0; i < c; i++) o.set(a, i * a.length); return o }
      const sh = new Float32Array(n * c), ix = new Uint32Array(idx.length * c)
      for (let s = 0; s < c; s++) { sh.fill((from + s) / (SHELLS - 1), s * n, (s + 1) * n); for (let i = 0; i < idx.length; i++) ix[s * idx.length + i] = idx[i] + s * n }
      g.setAttribute('position', new THREE.BufferAttribute(rep(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(rep(nrm), 3)); g.setAttribute('color', new THREE.BufferAttribute(rep(col), 3))
      g.setAttribute('fur', new THREE.BufferAttribute(rep(fur), 1)); g.setAttribute('shell', new THREE.BufferAttribute(sh, 1))
      g.setAttribute('skinIndex', new THREE.BufferAttribute(rep(si), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(rep(sw), 4))
      g.setIndex(new THREE.BufferAttribute(ix, 1))
      return g
    }
    const skel = new THREE.Skeleton(list), inv = this.root.matrixWorld.clone()
    for (const [a, b] of [[0, 1], [1, SHELLS]]) {
      const m = new THREE.SkinnedMesh(build(a, b), furMaterial(plan, a > 0))
      m.bind(skel, inv); m.frustumCulled = false; m.castShadow = a === 0; m.receiveShadow = true
      if (a) {
        m.layers.set(1) // the reflection does without the fur
        const all = m.geometry.index!, one = idx.length
        this.coat = (every) => {
          const keep: number[] = []
          for (let s = SHELLS - 2; s >= 0; s -= every) keep.unshift(s)
          const ix = new Uint32Array(keep.length * one)
          keep.forEach((s, i) => ix.set((all.array as Uint32Array).subarray(s * one, (s + 1) * one), i * one))
          m.geometry.setIndex(every === 1 ? all : new THREE.BufferAttribute(ix, 1))
        }
      }
      this.root.add(m)
    }
    this.details(plan, flesh, joints)
    for (const n of ['pawL', 'pawR', 'footL', 'footR'] as Bone[]) { const [, , b, , r] = plan.flesh.filter((f) => f[0] === n.replace('R', 'L')).at(-1)!, s = n.endsWith('R') ? -1 : 1; this.toes.push({ bone: n, at: new THREE.Vector3(b[0], b[1], b[2] * s).sub(new THREE.Vector3(...joints[n])), r: r * 0.85 }) }
    this.headAt.set(plan.eye.to[0], plan.eye.to[1], 0).sub(new THREE.Vector3(...joints.head))
    this.root.visible = false
  }

  private details(plan: Plan, flesh: Flesh, joints: Record<Bone, V3>) {
    const mat = (color: number, roughness: number, metalness = 0) => patch(new THREE.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat: roughness < 0.4 ? 1 : 0, clearcoatRoughness: 0.1 }), { key: 'beast' })
    const put = (bone: Bone, g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Vector3) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.position.copy(at).sub(new THREE.Vector3(...joints[bone])); this.bones[bone].add(o); return o }
    const black = mat(0x080605, 0.16), snout = mat(plan.eye.slit ? 0x3a1f1b : 0x0b0908, 0.5), iris = mat(plan.eye.iris, 0.15), ivory = mat(0xe9dcbc, 0.3), pink = mat(0x8c4a4a, 0.35), horn = mat(plan.claws.color, 0.35)
    const up = new THREE.Vector3(0, 1, 0), e = plan.eye
    for (const s of [1, -1]) {
      const at = flesh.hit([e.from[0], e.from[1], e.from[2] * s], [e.to[0], e.to[1], e.to[2] * s]), out = new THREE.Vector3(e.from[0] - e.to[0], e.from[1] - e.to[1], (e.from[2] - e.to[2]) * s).normalize()
      const eye = put('head', new THREE.SphereGeometry(e.r, 20, 14), iris, at.clone().addScaledVector(out, -e.r * (e.slit ? 0.45 : 0.35)))
      // the pupil sits on the front of the eye, looking where the animal looks
      const fwd = new THREE.Vector3(1, e.slit ? -0.1 : 0, (e.slit ? 0.2 : 0.42) * s).normalize(), pupil = new THREE.Mesh(new THREE.SphereGeometry(e.r * (e.slit ? 0.52 : 0.62), 12, 10), black)
      pupil.position.copy(fwd).multiplyScalar(e.r * (e.slit ? 0.62 : 0.52)); eye.add(pupil)
      // canines, then a row of small teeth behind
      const tooth = (bone: Bone, x: number, y: number, z: number, len: number, r: number, dir: number) => { const g = new THREE.ConeGeometry(r, len, 9); g.translate(0, len * 0.42, 0); const o = put(bone, g, ivory, new THREE.Vector3(x, y, z)); o.rotation.set(0, 0, dir > 0 ? 0.12 : Math.PI + 0.12) }
      const t = plan.teeth
      tooth('head', t.up[0], t.up[1] + t.r, t.up[2] * s, t.len, t.r, -1); tooth('jaw', t.down[0], t.down[1] - t.r, t.down[2] * s, t.len * 0.85, t.r * 0.92, 1)
      for (let i = 0; i < 3; i++) { // incisors across the front
        tooth('head', t.up[0] + t.r * 1.6, t.up[1] + t.r, t.up[2] * s * (0.12 + i * 0.25), t.len * 0.3, t.r * 0.55, -1); tooth('jaw', t.down[0] + t.r * 1.4, t.down[1], t.down[2] * s * (0.12 + i * 0.25), t.len * 0.3, t.r * 0.5, 1)
      }
      for (let i = 1; i < 4; i++) { const b = t.len * 0.62 * i; tooth('head', t.up[0] - b - t.r, t.up[1] + b * 0.1, t.up[2] * s * 1.12, t.len * 0.4, t.r * 0.95, -1); tooth('jaw', t.down[0] - b, t.down[1] + b * 0.3, t.down[2] * s * 1.15, t.len * 0.36, t.r * 0.9, 1) }
      for (const [bone, side] of [['pawL', 1], ['pawR', -1], ['footL', 1], ['footR', -1]] as const) {
        if (side !== s) continue
        const c = plan.claws, front = bone.startsWith('paw'), toe = plan.flesh.filter((f) => f[0] === bone.replace('R', 'L')).at(-1)!, [, , b, , rb] = toe
        for (let i = 0; i < c.n; i++) {
          const a = (i / (c.n - 1) - 0.5) * 1.5, len = c.len * (front ? 1 : 0.6)
          const g = new THREE.TorusGeometry(len * 0.75, c.r, 7, 8, 1.3), q = g.attributes.position // a curved spike: a slice of ring, thinned to a point
          for (let v = 0; v < q.count; v++) { const an = Math.atan2(q.getY(v), q.getX(v)), k = 1 - 0.85 * clamp(1 - an / 1.3), cx = Math.cos(an) * len * 0.75, cy = Math.sin(an) * len * 0.75; q.setXYZ(v, cx + (q.getX(v) - cx) * k, cy + (q.getY(v) - cy) * k, q.getZ(v) * k) }
          g.translate(-Math.cos(1.3) * len * 0.75, -Math.sin(1.3) * len * 0.75, 0); g.computeVertexNormals()
          const o = put(bone, g, horn, new THREE.Vector3(b[0] + Math.cos(a) * rb * 0.85, b[1] + rb * 0.25, b[2] * side + Math.sin(a) * rb * 1.05)); o.rotation.y = -a * 0.6
        }
      }
    }
    const ns = put('head', new THREE.SphereGeometry(1, 18, 12), snout, new THREE.Vector3(...plan.nose.at)); ns.scale.set(...plan.nose.s)
    const ta = new THREE.Vector3(...plan.tongue.a), tb = new THREE.Vector3(...plan.tongue.b), td = tb.clone().sub(ta), tg = new THREE.CapsuleGeometry(plan.tongue.r, td.length(), 6, 14)
    const tongue = put('jaw', tg, pink, ta.clone().add(tb).multiplyScalar(0.5)); tongue.quaternion.setFromUnitVectors(up, td.normalize()); tongue.scale.set(0.5, 1, 1.1)
  }

  /** World position of the face, for the camera to stare at. */
  face(out: THREE.Vector3) { return this.bones.head.localToWorld(out.copy(this.headAt)) }

  /** Height of the lowest sole, in the world, as it is posed now. */
  sole() { const v = new THREE.Vector3(); return Math.min(...this.toes.map((t) => this.bones[t.bone].localToWorld(v.copy(t.at)).y - t.r)) }

  pose(p: Pose) {
    const { bones: b, rest } = this, bear = this.id === 'bear'
    const set = (n: Bone, z: number, x = 0, y = 0) => { b[n].rotation.set(x, y, z); b[n].position.copy(rest[n]) }
    const live = 1 - p.limp, st = p.stride * live, g = p.gait, s = Math.sin
    const flex = 0.22 * st * s(g + 0.6)
    set('hips', p.rear - 0.12 * p.crouch - flex * 0.6); b.hips.position.y -= (bear ? 0.2 : 0.17) * p.crouch - 0.05 * st * s(g * 2)
    b.hips.position.x -= p.rear * 0.12
    set('chest', flex + 0.1 * p.rear + 0.05 * p.crouch, 0, p.turn * 0.25)
    set('neck', -0.32 * p.rear - (bear ? -0.16 : 0.34) * p.crouch + p.look * 0.5 - flex * 0.6 - 0.5 * p.limp, 0, p.turn * 0.35)
    set('head', -0.42 * p.rear + (bear ? 0.05 : 0.3) * p.crouch + p.look * 0.5 + 0.16 * p.jaw - flex * 0.4 - 0.2 * p.limp, 0.12 * s(g * 0.5) * st, p.turn * 0.4)
    set('jaw', 0.34 - 0.62 * p.jaw) // it was sculpted half open
    for (const [side, ph] of [['L', 0], ['R', 0.55]] as const) {
      const sw = side === 'R' ? p.swipe : 0, sg = side === 'L' ? 1 : -1
      const swing = 0.75 * st * s(g + ph), fold = Math.max(0, Math.cos(g + ph)) * st
      set(`arm${side}` as Bone, swing - 0.55 * p.rear + 0.95 * p.reach + 0.5 * p.crouch + sw * 1.5 + 0.35 * p.limp, sg * (-0.12 * p.reach - 0.1 * p.rear))
      set(`fore${side}` as Bone, -fold * 1.2 + 0.25 * p.reach + 0.55 * p.rear - 0.95 * p.crouch - 0.5 * p.limp + sw * 0.2)
      set(`paw${side}` as Bone, fold * 0.7 - 0.5 * p.rear + 0.35 * p.reach + 0.55 * p.crouch - 0.4 * p.limp)
      const sh = 0.8 * st * s(g + Math.PI * 0.85 + ph * 0.6), fh = Math.max(0, Math.cos(g + Math.PI * 0.85 + ph * 0.6)) * st
      set(`leg${side}` as Bone, sh - p.rear * 0.72 + 0.62 * p.crouch - 0.7 * p.reach + 0.25 * p.limp)
      set(`shin${side}` as Bone, -fh * 0.9 - 0.28 * p.rear - 0.95 * p.crouch - 0.35 * p.reach - 0.3 * p.limp)
      set(`foot${side}` as Bone, fh * 0.8 + 0.45 * p.crouch - 0.4 * p.reach + 0.1 * p.limp)
    }
    set('tail1', 0.5 * st - 0.35 * p.crouch + 0.55 * p.reach, 0, s(p.tail) * 0.25); set('tail2', 0.3 * st + 0.35 * p.reach, 0, s(p.tail - 0.8) * 0.35); set('tail3', 0.25 + 0.2 * s(p.tail * 1.7), 0, s(p.tail - 1.6) * 0.5)
  }
}
