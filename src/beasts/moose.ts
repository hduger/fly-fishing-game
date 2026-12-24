import * as THREE from 'three'
import { U, patch } from '../render/env'
import type { Herd, Moose, MooseKind } from '../world/herd'
import { Noise, clamp, lerp, smooth } from '../world/noise'
import type { River } from '../world/river'
import { Flesh, skin, type Blob, type V3 } from './sculpt'

/*
 * Moose, in metres, standing on y = 0 and facing +x. You only see them from across a river,
 * so they are one skin with painted hair, and every moose of a kind shares it.
 */
const BONES = ['hips', 'chest', 'neck', 'head', 'armL', 'foreL', 'pawL', 'armR', 'foreR', 'pawR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR', 'earL', 'earR'] as const
type Bone = (typeof BONES)[number]
const PARENT: Record<Bone, Bone | null> = {
  hips: null, chest: 'hips', neck: 'chest', head: 'neck', armL: 'chest', foreL: 'armL', pawL: 'foreL', armR: 'chest', foreR: 'armR', pawR: 'foreR',
  legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR', earL: 'head', earR: 'head',
}
const mirror = (n: string) => n.replace(/L$/, 'R') as Bone
const JOINTS: Partial<Record<Bone, V3>> = {
  hips: [-0.7, 1.36, 0], chest: [0.05, 1.36, 0], neck: [0.55, 1.5, 0], head: [1.1, 1.72, 0],
  armL: [0.44, 1.3, 0.16], foreL: [0.5, 0.66, 0.17], pawL: [0.49, 0.15, 0.17], legL: [-0.76, 1.32, 0.16], shinL: [-0.6, 0.98, 0.17], footL: [-0.92, 0.64, 0.17],
  earL: [1.06, 1.84, 0.1],
}
type Part = [bone: Bone, a: V3, b: V3, ra: number, rb: number, k?: number, sz?: number]

/** Calves are leggy, slight and short in the face. */
function flesh(kind: MooseKind): Part[] {
  const calf = kind === 'calf', f = calf ? 0.86 : 1, m = calf ? 0.72 : 1, bell = kind === 'bull' ? 1 : 0.55
  const nx = (x: number) => 1.2 + (x - 1.2) * m, ny = (y: number) => 1.7 + (y - 1.7) * m
  const parts: Part[] = [
    ['hips', [-0.74, 1.42, 0], [-0.2, 1.38, 0], 0.26 * f, 0.33 * f, 0.18, 0.8], ['chest', [-0.2, 1.38, 0], [0.4, 1.4, 0], 0.33 * f, 0.35 * f, 0.18, 0.76],
    ['chest', [0.12, 1.68, 0], [0.4, 1.76, 0], 0.13 * f, 0.17 * f, 0.22, 0.66], // the hump
    ['chest', [0.42, 1.28, 0], [0.6, 1.34, 0], 0.24 * f, 0.2 * f, 0.2, 0.75],
    ['hips', [-0.98, 1.46, 0], [-1.05, 1.32, 0], 0.07, 0.035, 0.08],
    ['neck', [0.55, 1.54, 0], [1.05, 1.7, 0], 0.25 * f, 0.16 * f, 0.16, 0.66], ['neck', [0.62, 1.4, 0], [1, 1.55, 0], 0.14 * f, 0.1 * f, 0.14, 0.6],
    ['head', [1.1, 1.74, 0], [1.28, 1.7, 0], 0.135, 0.12, 0.09, 0.9],
    ['head', [1.26, 1.69, 0], [nx(1.72), ny(1.47), 0], 0.112, 0.1, 0.08, 0.8], ['head', [nx(1.7), ny(1.5), 0], [nx(1.84), ny(1.36), 0], 0.108, 0.1, 0.07, 0.9], // the long nose, drooping at the end
    ['head', [1.2, 1.6, 0], [nx(1.68), ny(1.32), 0], 0.085, 0.055, 0.06, 0.8],
    ['earL', [1.05, 1.84, 0.1], [0.98, 1.95, 0.24], 0.042, 0.05, 0.03], ['earL', [0.98, 1.95, 0.24], [0.95, 2.02, 0.32], 0.05, 0.02, 0.03],
    ['armL', [0.43, 1.28, 0.14], [0.5, 0.68, 0.17], 0.18 * f, 0.075, 0.1], ['foreL', [0.5, 0.66, 0.17], [0.49, 0.18, 0.17], 0.068, 0.046, 0.04], ['pawL', [0.49, 0.14, 0.17], [0.54, 0.05, 0.17], 0.052, 0.062, 0.04],
    ['legL', [-0.76, 1.3, 0.13], [-0.6, 0.98, 0.17], 0.235 * f, 0.15 * f, 0.12], ['shinL', [-0.6, 0.98, 0.17], [-0.91, 0.65, 0.17], 0.14 * f, 0.072, 0.07], ['footL', [-0.92, 0.63, 0.17], [-0.85, 0.18, 0.17], 0.066, 0.046, 0.04], ['footL', [-0.84, 0.14, 0.17], [-0.79, 0.05, 0.17], 0.052, 0.062, 0.04],
  ]
  if (!calf) parts.push(['head', [1.16, 1.56, 0], [1.13, 1.52 - 0.3 * bell, 0], 0.062, 0.03, 0.05, 0.7])
  return parts
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => lerp(v, b[i], t))
function paint(kind: MooseKind, p: THREE.Vector3, n: THREE.Vector3, N: Noise) {
  const v = clamp(0.5 + N.fbm(p.x * 2.4 + 4, p.y * 2.4 + p.z * 2, 3)), calf = kind === 'calf'
  let c = calf ? mix([0.25, 0.125, 0.055], [0.36, 0.2, 0.1], v) : kind === 'bull' ? mix([0.05, 0.03, 0.02], [0.1, 0.063, 0.04], v) : mix([0.085, 0.052, 0.032], [0.15, 0.1, 0.064], v)
  c = mix(c, calf ? [0.42, 0.27, 0.15] : [0.2, 0.135, 0.085], 0.6 * smooth(0.55, 1, n.y) * smooth(1.3, 1.6, p.y)) // sun-bleached along the back
  if (!calf) c = mix(c, [0.26, 0.21, 0.165], 0.85 * smooth(0.95, 0.6, p.y)) // pale stockings
  c = mix(c, calf ? [0.1, 0.06, 0.04] : [0.17, 0.125, 0.095], 0.7 * smooth(1.48, 1.72, p.x)) // muzzle
  c = mix(c, [0.015, 0.011, 0.01], Math.max(smooth(0.085, 0.06, p.y), 0.9 * (1 - smooth(0.02, 0.045, Math.hypot(p.x - 1.3, p.y - 1.755, Math.abs(p.z) - 0.1))))) // hooves and eyes
  return c
}

/** A palmed antler still in its summer velvet, growing from the origin out along +z. */
function antler() {
  // a beam, a forked brow tine pointing forward, then a long palm: short points along the front, smooth behind
  const o = [[0, 0.04], [0.2, 0.05], [0.23, 0.2], [0.15, 0.41], [0.27, 0.3], [0.35, 0.45], [0.35, 0.22], [0.4, 0.09], [0.55, 0.17], [0.66, 0.33], [0.68, 0.17], [0.8, 0.12], [0.94, 0.22], [0.89, 0.04], [0.95, -0.08], [1.1, -0.06], [0.99, -0.2], [0.98, -0.32], [1.11, -0.4], [0.95, -0.43], [0.89, -0.54], [0.96, -0.69], [0.8, -0.61], [0.66, -0.57], [0.5, -0.43], [0.36, -0.24], [0.2, -0.06], [0, -0.04]]
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(o.map(([u, v]) => new THREE.Vector2(u, v))), { depth: 0.03, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 })
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const u = p.getX(i), v = p.getY(i), w = p.getZ(i); p.setXYZ(i, v - 0.12 * u, 0.1 * u + 0.5 * u * u + 0.35 * v * v + w, u * 0.86) }
  g.computeVertexNormals()
  return g
}

interface Sculpture { g: THREE.BufferGeometry }
const SCALE: Record<MooseKind, number> = { bull: 1.08, cow: 0.98, calf: 0.56 }
const made = new Map<MooseKind, Sculpture>()
function sculpture(kind: MooseKind): Sculpture {
  const old = made.get(kind)
  if (old) return old
  const blobs: Blob[] = []
  for (const [bone, a, b, ra, rb, k = 0.05, sz = 1] of flesh(kind)) {
    blobs.push({ a, b, ra, rb, k, sz, bone: BONES.indexOf(bone) })
    if (/L$/.test(bone)) blobs.push({ a: [a[0], a[1], -a[2]], b: [b[0], b[1], -b[2]], ra, rb, k, sz, bone: BONES.indexOf(mirror(bone)) })
  }
  const step = kind === 'calf' ? 0.046 : 0.041, body = new Flesh(blobs), { pts, nor, idx } = skin(body, [-1.2, -0.08, -0.45], [2.05, 2.12, 0.45], step), noise = new Noise(12)
  const n = pts.length, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4)
  pts.forEach((p, i) => {
    p.toArray(pos, i * 3); nor[i].toArray(nrm, i * 3); col.set(paint(kind, p, nor[i], noise), i * 3)
    body.weights(p, step * 1.5).forEach(([b, w], j) => { si[i * 4 + j] = b; sw[i * 4 + j] = w })
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setIndex(idx)
  const s = { g }
  made.set(kind, s)
  return s
}

const hide = () => patch(new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true }), {
  key: 'moose', vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
  color: 'diffuseColor.rgb*=.62+.5*texture2D(tNoise,vec2(vL.x*2.6+vL.z,vL.y*.8)).g+.3*texture2D(tNoise,vL.xy*vec2(7.,2.)).r;',
  light: 'outgoingLight+=diffuseColor.rgb*uAmb*.4;',
})

class Body {
  readonly root = new THREE.Group()
  private bones = {} as Record<Bone, THREE.Bone>
  private rest = {} as Record<Bone, THREE.Vector3>
  readonly shade: THREE.Mesh
  private ear = Math.random() * 9
  private mesh: THREE.SkinnedMesh

  constructor(readonly m: Moose, skinM: THREE.Material, horn: { g: THREE.BufferGeometry; m: THREE.Material }, shade: { g: THREE.BufferGeometry; m: THREE.Material }) {
    const joints = {} as Record<Bone, V3>
    for (const [n, p] of Object.entries(JOINTS) as [Bone, V3][]) { joints[n] = p; if (/L$/.test(n)) joints[mirror(n)] = [p[0], p[1], -p[2]] }
    const list = BONES.map((n) => (this.bones[n] = new THREE.Bone()))
    for (const n of BONES) {
      const p = PARENT[n], at = new THREE.Vector3(...joints[n])
      this.rest[n] = p ? at.sub(new THREE.Vector3(...joints[p])) : at
      this.bones[n].position.copy(this.rest[n]); (p ? this.bones[p] : this.root).add(this.bones[n])
    }
    this.root.updateMatrixWorld(true)
    this.mesh = new THREE.SkinnedMesh(sculpture(m.kind).g, skinM)
    this.mesh.bind(new THREE.Skeleton(list), new THREE.Matrix4())
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.3, 1.1, 0), 2.2)
    this.root.add(this.mesh)
    if (m.kind === 'bull') for (const s of [1, -1]) {
      const a = new THREE.Mesh(horn.g, horn.m); a.position.set(1.1 - joints.head[0], 1.84 - joints.head[1], 0.06 * s); a.scale.set(1, 1, s); this.bones.head.add(a)
    }
    this.root.scale.setScalar(SCALE[m.kind])
    this.shade = new THREE.Mesh(shade.g, shade.m); this.shade.scale.setScalar(SCALE[m.kind]); this.shade.renderOrder = 1; this.shade.layers.set(1)
  }
  drop() { this.mesh.skeleton.dispose() }

  place(dt: number, river: River) {
    const { m, bones: b, rest } = this, k = SCALE[m.kind], c = Math.cos(m.yaw), s = -Math.sin(m.yaw), at = (d: number) => river.height(m.x + c * d, m.z + s * d)
    const fore = at(0.5 * k), hind = at(-0.8 * k)
    this.root.position.set(m.x, lerp(hind, fore, 0.6), m.z)
    this.root.rotation.set(0, m.yaw, Math.atan2(fore - hind, 1.3 * k) * 0.7, 'YZX')
    const set = (n: Bone, z: number, x = 0, y = 0) => b[n].rotation.set(x, y, z)
    const st = clamp(m.speed / 0.8), run = smooth(1.6, 3, m.speed), g = m.gait, sin = Math.sin, nod = 0.035 * st * sin(g * 2)
    const chew = m.doing === 'feed' ? 0.05 * sin(U.uTime.value * 2.3 + this.ear) * m.down : 0
    set('hips', -0.03 * m.down); b.hips.position.y = rest.hips.y + (0.012 + 0.03 * run) * st * sin(g * 2 + 0.6)
    set('chest', -0.1 * m.down, 0, m.look * 0.08)
    set('neck', 0.12 - 1.2 * m.down + nod + chew + 0.1 * run, 0, m.look * 0.5)
    set('head', -0.04 - 0.12 * m.down - nod * 0.7 - chew, 0, m.look * 0.42)
    for (const [side, ph] of [['L', 0], ['R', Math.PI]] as const) {
      const f = g + ph, h = g + ph + Math.PI * lerp(0.55, 1, run), swing = 0.34 + 0.16 * run, up = Math.max(0, Math.cos(f)) * st, uh = Math.max(0, Math.cos(h)) * st
      set(`arm${side}` as Bone, swing * st * sin(f) + 0.1 * up + 0.1 * m.down); set(`fore${side}` as Bone, -(0.75 + 0.4 * run) * up); set(`paw${side}` as Bone, -0.35 * up)
      set(`leg${side}` as Bone, swing * st * sin(h) + 0.12 * uh); set(`shin${side}` as Bone, -0.5 * uh); set(`foot${side}` as Bone, 0.25 * uh)
    }
    // ears turn about on their own, more so when it is listening
    this.ear += dt
    const flick = (o: number) => 0.5 * Math.max(0, sin(this.ear * 0.9 + o) - 0.55) + 0.28 * smooth(0.96, 1, sin(this.ear * 2.1 + o * 3))
    set('earL', 0, 0, -flick(0)); set('earR', 0, 0, flick(2))
    // its shadow, thrown away from the sun; the real ones only reach a little way from you
    const sun = U.uSunDir.value, y = Math.max(at(0), 0.02) + 0.06
    this.shade.visible = m.wet < 0.15
    this.shade.position.set(m.x - (sun.x / sun.y) * 0.55 * k, y, m.z - (sun.z / sun.y) * 0.55 * k); this.shade.rotation.y = m.yaw
  }
}

/** Past this you could not make one out. */
const SIGHT = 260

/** The moose you can see. */
export function buildMoose(herd: Herd, river: River) {
  const group = new THREE.Group(), skinM = hide()
  const horn = { g: antler(), m: patch(new THREE.MeshStandardMaterial({ color: 0x5c4736, roughness: 0.9, side: THREE.DoubleSide }), { key: 'antler', light: 'outgoingLight+=diffuseColor.rgb*uAmb*.35;' }) }
  const pg = new THREE.PlaneGeometry(3.4, 2); pg.rotateX(-Math.PI / 2)
  const shade = { g: pg, m: patch(new THREE.MeshBasicMaterial({ color: 0x0b1206, transparent: true, depthWrite: false }), { key: 'mooseshade', vertPars: 'varying vec2 vP;', vert: 'vP=uv*2.-1.;', fragPars: 'varying vec2 vP;', color: 'diffuseColor.a*=.55*smoothstep(1.,.15,length(vP));' }) }
  const bodies = herd.moose.map((m) => { const b = new Body(m, skinM, horn, shade); group.add(b.root, b.shade); return b })
  return {
    group,
    update(dt: number, eye: THREE.Vector3) {
      for (const b of bodies) {
        b.root.visible = Math.hypot(b.m.x - eye.x, b.m.z - eye.z) < SIGHT
        if (b.root.visible) b.place(dt, river); else b.shade.visible = false
      }
    },
    dispose() { bodies.forEach((b) => b.drop()); for (const o of [skinM, horn.g, horn.m, shade.g, shade.m]) o.dispose() },
  }
}
