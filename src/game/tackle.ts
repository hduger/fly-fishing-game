import * as THREE from 'three'
import { U, patch } from '../render/env'
import { damp, lerp } from '../world/noise'
import { GLSL_ZC } from '../world/river'
import { ON_CORK, buildHand } from './hand'
import { isMayfly, type FlySpec } from './flies'
import { N, type FlyLine } from './line'

const LEN = 2.75, SEG = 30, RAD = 9

/** Nine-foot rod that loads and springs back. */
export class Rod {
  readonly group = new THREE.Group()
  readonly tip = new THREE.Vector3()
  /** Elevation in degrees: 0 forward and level, 90 straight up, more is behind you. */
  el = 35
  az = 0
  private bend = new THREE.Vector3()
  private bendV = new THREE.Vector3()
  private geo: THREE.BufferGeometry
  private pos: Float32Array
  private nor: Float32Array
  private guides: THREE.Mesh[] = []
  private handle = new THREE.Group()

  constructor() {
    this.geo = new THREE.CylinderGeometry(1, 1, 1, RAD, SEG, true)
    this.pos = this.geo.attributes.position.array as Float32Array
    this.nor = this.geo.attributes.normal.array as Float32Array
    const blank = patch(new THREE.MeshPhysicalMaterial({ color: 0x55371a, roughness: 0.6, specularIntensity: 0.35, clearcoat: 0.22, clearcoatRoughness: 0.18, envMapIntensity: 0.25 }), { key: 'blank' })
    const m = new THREE.Mesh(this.geo, blank)
    m.frustumCulled = false
    this.group.add(m)

    const metal = patch(new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.3, metalness: 0.85 }), { key: 'metal' })
    const dark = patch(new THREE.MeshStandardMaterial({ color: 0x2f3532, roughness: 0.38, metalness: 0.7 }), { key: 'metal' })
    const thread = patch(new THREE.MeshStandardMaterial({ color: 0x54201a, roughness: 0.5 }), { key: 'metal' })
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Mesh(new THREE.TorusGeometry(0.0075 - i * 0.0005, 0.0009, 5, 14), metal)
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.022, 7), thread)
      g.add(wrap)
      wrap.name = 'w'
      this.guides.push(g)
      this.group.add(g)
    }
    // cork grip, seat and reel; local +y runs up the rod
    const cork = patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), {
      key: 'cork', vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
      color: `float an=atan(vL.z,vL.x)*.0135, ring=floor(vL.y*78.+.02); vec2 q=vec2(an*52.+ring*.37,vL.y*46.+ring*.61); float n=texture2D(tNoise,q*.34).g, h=texture2D(tNoise,q*1.35).r, k=texture2D(tNoise,q*vec2(2.2,.7)+.3).g;
        float seam=smoothstep(.95,1.,abs(fract(vL.y*78.)*2.-1.)), tone=.9+.2*fract(sin(ring*12.9)*43.7);
        diffuseColor.rgb=mix(vec3(.61,.42,.245),vec3(.49,.315,.165),smoothstep(.35,.72,n))*tone*(1.-.6*smoothstep(.66,.73,h)*smoothstep(.4,.6,k))*(1.-.2*seam)*(.86+.2*k);`,
    })
    const prof = [[0.0, 0.0], [0.0128, 0.002], [0.0142, 0.02], [0.0122, 0.055], [0.0128, 0.1], [0.0135, 0.13], [0.0108, 0.165], [0.0082, 0.178], [0, 0.18]].map((p) => new THREE.Vector2(p[0], p[1]))
    const grip = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(40), 22), cork)
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0115, 0.1, 18), dark); seat.position.y = -0.05
    this.handle.add(grip, seat)
    for (const y of [-0.012, -0.088]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.012, 18), metal); b.position.y = y; this.handle.add(b) }
    const reel = new THREE.Group(); reel.position.set(0, -0.052, 0.057); reel.rotation.z = Math.PI / 2
    const rimG = new THREE.TorusGeometry(0.043, 0.0028, 8, 36); rimG.rotateX(Math.PI / 2)
    for (const y of [-0.014, 0.014]) {
      const rim = new THREE.Mesh(rimG, metal); rim.position.y = y; reel.add(rim)
      const shape = new THREE.Shape(); shape.absarc(0, 0, 0.042, 0, 6.283)
      for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; const h = new THREE.Path(); h.absarc(Math.cos(a) * 0.031, Math.sin(a) * 0.031, 0.0052, 0, 6.283); shape.holes.push(h) }
      const pg = new THREE.ExtrudeGeometry(shape, { depth: 0.0022, bevelEnabled: false, curveSegments: 20 }); pg.rotateX(Math.PI / 2); pg.translate(0, y, 0)
      reel.add(new THREE.Mesh(pg, dark))
    }
    const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.026, 28), patch(new THREE.MeshStandardMaterial({ color: 0xd8c24a, roughness: 0.7 }), { key: 'metal' }))
    reel.add(spool)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.07, 0.012), metal); foot.position.set(0, -0.052, 0.015)
    this.handle.add(reel, foot)
    // a knob to wind with, on the face of the spool
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 20), metal); plate.position.y = 0.0175
    const knob = new THREE.Mesh(new THREE.LatheGeometry([[0.0042, 0], [0.0032, 0.003], [0.0036, 0.009], [0.005, 0.014], [0.0042, 0.0175], [0, 0.018]].map(([x, y]) => new THREE.Vector2(x, y)), 14), metal); knob.position.set(0.027, 0.0165, 0)
    reel.add(plate, knob)
    this.crank = reel
    const hand = buildHand(ON_CORK); hand.rotation.y = Math.PI; hand.position.y = 0.098; this.handle.add(hand)
    const run = new THREE.BufferGeometry(); run.setAttribute('position', new THREE.BufferAttribute(this.run, 3).setUsage(THREE.DynamicDrawUsage))
    this.string = new THREE.Line(run, patch(new THREE.MeshBasicMaterial({ color: 0xa8842a }), { key: 'string', color: 'diffuseColor.rgb*=uAmb*.9+uSunCol*.35;' })); this.string.frustumCulled = false; this.group.add(this.string)
    this.group.add(this.handle)
  }
  readonly crank: THREE.Group
  /** Fly line from the reel out through every guide. */
  private string: THREE.Line
  private run = new Float32Array(33)
  /** Where it is seen from and how much of the world a pixel covers one metre away, so the tip never thins out to nothing. */
  readonly look = new THREE.Vector3()
  px = 0.001

  /** (px,py,pz) grip position. `load` is a world-space pull on the tip, in metres of deflection. */
  update(dt: number, grip: THREE.Vector3, el: number, az: number, load: THREE.Vector3, stiff = 14) {
    this.el += (el - this.el) * damp(stiff, dt)
    this.az += (az - this.az) * damp(12, dt)
    // underdamped spring gives the tip its flex and recovery
    const n = 3, h = Math.min(dt, 0.05) / n
    for (let i = 0; i < n; i++) {
      this.bendV.addScaledVector(load.clone().sub(this.bend), 620 * h).multiplyScalar(Math.exp(-17 * h))
      this.bend.addScaledVector(this.bendV, h)
    }
    if (this.bend.length() > 1.5) this.bend.setLength(1.5)
    const e = THREE.MathUtils.degToRad(this.el)
    const d = new THREE.Vector3(Math.sin(this.az) * Math.cos(e), Math.sin(e), -Math.cos(this.az) * Math.cos(e))
    const side = new THREE.Vector3(Math.cos(this.az), 0, Math.sin(this.az))
    const P: THREE.Vector3[] = []
    const b = this.bend.length()
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG
      P.push(grip.clone().addScaledVector(d, LEN * t - b * b * 0.3 * t ** 3).addScaledVector(this.bend, Math.pow(t, 2.6)))
    }
    const T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3()
    for (let i = 0; i <= SEG; i++) {
      T.subVectors(P[Math.min(i + 1, SEG)], P[Math.max(i - 1, 0)]).normalize()
      A.copy(side).addScaledVector(T, -side.dot(T)).normalize(); B.crossVectors(T, A)
      const r = Math.max(lerp(0.0036, 0.0009, Math.pow(i / SEG, 0.8)), P[i].distanceTo(this.look) * this.px * 0.85)
      for (let j = 0; j <= RAD; j++) {
        const a = (j / RAD) * 6.283, k = (i * (RAD + 1) + j) * 3
        const nx = A.x * Math.cos(a) + B.x * Math.sin(a), ny = A.y * Math.cos(a) + B.y * Math.sin(a), nz = A.z * Math.cos(a) + B.z * Math.sin(a)
        this.nor[k] = nx; this.nor[k + 1] = ny; this.nor[k + 2] = nz
        this.pos[k] = P[i].x + nx * r; this.pos[k + 1] = P[i].y + ny * r; this.pos[k + 2] = P[i].z + nz * r
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true
    this.guides.forEach((g, i) => {
      const f = 0.27 + 0.73 * Math.pow((i + 1) / 9, 0.72), q = Math.min(SEG - 0.001, f * SEG), i0 = Math.floor(q)
      const r = lerp(0.0036, 0.0009, Math.pow(f, 0.8))
      T.subVectors(P[i0 + 1], P[i0]).normalize(); A.copy(side).addScaledVector(T, -side.dot(T)).normalize(); B.crossVectors(T, A)
      const hang = 0.0085 - i * 0.0004
      const basis = new THREE.Matrix4().makeBasis(A, B, T)
      g.quaternion.setFromRotationMatrix(basis)
      g.position.lerpVectors(P[i0], P[i0 + 1], q - i0).addScaledVector(B, hang) // B points to the underside, like the reel
      const w = g.children[0]
      w.position.set(0, -hang, 0); w.rotation.x = Math.PI / 2; w.scale.set(r * 1.16, 1, r * 1.16)
    })
    this.handle.position.copy(grip).addScaledVector(d, -0.04)
    A.copy(side).negate() // d is the rod axis; this puts the reel under the rod and keeps it there past vertical
    this.handle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(A, d, new THREE.Vector3().crossVectors(A, d)))
    this.tip.copy(P[SEG])
    this.group.updateMatrixWorld(true)
    const out = A.set(0, 0.03, 0.05); this.handle.localToWorld(out).toArray(this.run, 0)
    this.guides.forEach((g, i) => g.position.toArray(this.run, 3 + i * 3)); this.tip.toArray(this.run, 30)
    this.string.geometry.attributes.position.needsUpdate = true
  }
}

const SUB = 4

/** Fly line and leader, drawn as a camera-facing ribbon that never gets thinner than a pixel. */
export class LineRibbon {
  readonly mesh: THREE.Mesh
  private geo = new THREE.BufferGeometry()
  private a: Float32Array
  private t: Float32Array
  readonly uniforms = { uSunCol: U.uSunCol, uAmb: U.uAmb, uPx: { value: 0.001 }, uLeader: { value: 0.72 }, uHot: { value: 0 } }

  constructor() {
    const n = (N - 1) * SUB + 1
    this.a = new Float32Array(n * 6); this.t = new Float32Array(n * 6)
    const s = new Float32Array(n * 4), idx: number[] = []
    for (let i = 0; i < n; i++) { s.set([-1, i / (n - 1), 1, i / (n - 1)], i * 4); if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.a, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('tan', new THREE.BufferAttribute(this.t, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('su', new THREE.BufferAttribute(s, 2))
    this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, uniforms: this.uniforms,
      vertexShader: /* glsl */ `attribute vec3 tan; attribute vec2 su; uniform float uPx,uLeader; varying vec2 vS;
        void main(){ vS=su; vec3 d=cameraPosition-position; float l=length(d); vec3 s=normalize(cross(tan,d)); float lead=smoothstep(uLeader-.01,uLeader+.01,su.y);
          float w=max(mix(.0022,.0009,lead),uPx*l*mix(.95,.42,lead)); gl_Position=projectionMatrix*viewMatrix*vec4(position+s*su.x*w,1.); }`,
      fragmentShader: /* glsl */ `uniform vec3 uSunCol,uAmb; uniform float uLeader,uHot; varying vec2 vS;
        void main(){ float lead=smoothstep(uLeader-.01,uLeader+.01,vS.y); vec3 c=mix(vec3(.93,.72,.13),vec3(.36,.4,.37),lead); c=mix(c,vec3(.95,.2,.06),uHot*(1.-lead));
          float r=sqrt(max(0.,1.-vS.x*vS.x)); gl_FragColor=vec4(c*(uAmb*.9+uSunCol*(.28+.55*r)),mix(1.,.62,lead)); }`,
    }))
    this.mesh.frustumCulled = false
  }

  update(line: FlyLine) {
    const { p } = line, { a, t } = this
    let k = 0
    const g = (i: number, c: number) => p[Math.min(N - 1, Math.max(0, i)) * 3 + c]
    for (let i = 0; i < N; i++) for (let s = 0; s < (i === N - 1 ? 1 : SUB); s++) {
      const u = s / SUB
      for (let c = 0; c < 3; c++) {
        const p0 = g(i - 1, c), p1 = g(i, c), p2 = g(i + 1, c), p3 = g(i + 2, c)
        const v = 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u)
        const d = i === N - 1 ? p1 - p0 : 0.5 * (p2 - p0 + 2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * u + 3 * (3 * p1 - p0 - 3 * p2 + p3) * u * u)
        a[k + c] = a[k + 3 + c] = c === 1 ? Math.max(v, p1 > 0 && p2 > 0 ? 0.008 : -9) : v
        t[k + c] = t[k + 3 + c] = d + (c === 0 ? 1e-5 : 0)
      }
      k += 6
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.tan.needsUpdate = true
  }
}

/** Strike indicator: a two-tone cork ball you can follow at a distance. */
export function buildIndicator() {
  const g = new THREE.Group(), r = 0.052
  const m = (color: number) => patch(new THREE.MeshStandardMaterial({ color, roughness: 0.45 }), { key: 'metal' })
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, 6.2832, 0, Math.PI / 2), m(0xff4a14)), new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, 6.2832, Math.PI / 2, Math.PI / 2), m(0xf5efe0)))
  const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.135, 6), m(0x2a2a2a)); g.add(peg)
  g.traverse((o) => { o.castShadow = true })
  return g
}

/** Fine line from the indicator down to the nymph. */
export class Tippet {
  private a = new Float32Array(9 * 3)
  readonly line: THREE.Line
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.a, 3).setUsage(THREE.DynamicDrawUsage))
    this.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xaeb8a6, transparent: true, opacity: 0.6 }))
    this.line.frustumCulled = false
  }
  set(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, len: number) {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), sag = Math.min(0.3, Math.sqrt(Math.max(0, len * len - d * d)) * 0.3)
    for (let i = 0; i < 9; i++) { const t = i / 8; this.a.set([lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t) + sag * 4 * t * (1 - t)], i * 3) }
    this.line.geometry.attributes.position.needsUpdate = true
  }
}

/** Bead head, tapered body, a wing case and a few legs. */
function buildNymph(f: FlySpec, m: (color: number, o?: object) => THREE.Material, k: number) {
  const g = new THREE.Group()
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y = 0, z = 0) => { const q = new THREE.Mesh(geo, mat); q.position.set(x, y, z); g.add(q); return q }
  const grub = f.id === 'larva', body = m(f.body), dark = m(f.wing), legs = m(f.hackle)
  add(new THREE.SphereGeometry(k * 0.23, 12, 9), m(0xd9a441, { metalness: 0.9, roughness: 0.25 }), k * 0.62)
  for (let i = 0; i < 7; i++) { // segments taper toward the tail, except on a caddis grub
    const t = i / 6, r = k * (grub ? 0.19 - 0.03 * t : 0.22 - 0.13 * t)
    add(new THREE.SphereGeometry(r, 9, 7), body, k * (0.4 - t * 1.15), grub ? -k * 0.22 * t * t : 0)
  }
  if (!grub) add(new THREE.SphereGeometry(k * 0.2, 9, 7), dark, k * 0.28, k * 0.1).scale.set(1.3, 0.7, 1)
  for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1; add(new THREE.CylinderGeometry(k * 0.018, k * 0.01, k * 0.6, 4), legs, k * (0.4 - (i >> 1) * 0.16), -k * 0.12, s * k * 0.26).rotation.set(s * 1.1, 0, 0.5) }
  if (!grub) for (const s of [-1, 1]) add(new THREE.CylinderGeometry(k * 0.016, k * 0.01, k * 0.7, 4), legs, -k * 1.05, 0, s * k * 0.12).rotation.set(s * 0.3, 0, 1.5)
  const hook = add(new THREE.TorusGeometry(k * 0.3, k * 0.035, 5, 14, 3.4), m(0x222222, { metalness: 0.8, roughness: 0.3 }), -k * 0.6, -k * 0.28); hook.rotation.z = 1.2
  g.traverse((o) => { o.castShadow = true })
  return g
}

/** A tied fly. Drawn larger than life so you can follow it on the water. */
export function buildFly(f: FlySpec) {
  const g = new THREE.Group()
  const m = (color: number, o = {}) => patch(new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide, ...o }), { key: 'metal' })
  const k = 0.03 * f.scale
  if (f.sink !== undefined) return buildNymph(f, m, k * 1.2)
  const hook = new THREE.Mesh(new THREE.TorusGeometry(k * 0.36, k * 0.035, 5, 14, 3.6), m(0x222222, { metalness: 0.8, roughness: 0.3 }))
  hook.position.set(-k * 0.5, -k * 0.34, 0); hook.rotation.z = 1.2
  const bg = new THREE.CapsuleGeometry(k * 0.16, k * 1.05, 4, 10); bg.rotateZ(Math.PI / 2)
  const body = new THREE.Mesh(bg, m(f.body)); body.position.y = k * 0.12
  g.add(hook, body)
  const hp: number[] = []
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * 6.283, flat = isMayfly(f.id)
    const l = k * (0.75 + 0.25 * Math.sin(i * 7.7)), x = k * 0.42 + Math.sin(i * 3.1) * k * 0.08
    const d = flat ? [Math.cos(a), 0.12, Math.sin(a)] : [0.12 * Math.sin(i), Math.cos(a), Math.sin(a)]
    const w = k * 0.025
    hp.push(x - w, k * 0.18, w, x + w, k * 0.18, -w, x + d[0] * l, k * 0.18 + d[1] * l, d[2] * l)
  }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.computeVertexNormals()
  g.add(new THREE.Mesh(hg, m(f.hackle)))
  if (isMayfly(f.id)) {
    const post = new THREE.Mesh(new THREE.ConeGeometry(k * 0.2, k * 1.0, 7), m(f.wing)); post.rotation.x = Math.PI; post.position.set(k * 0.42, k * 0.7, 0)
    g.add(post)
    for (const z of [-1, 0, 1]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(k * 0.012, k * 0.012, k * 1.1, 3), m(f.hackle)); t.position.set(-k * 1.1, k * 0.2, z * k * 0.16); t.rotation.set(z * 0.3, 0, 1.45); g.add(t) }
  } else {
    for (let i = 0; i < 11; i++) {
      const w = new THREE.Mesh(new THREE.ConeGeometry(k * 0.07, k * 1.45, 4), m(f.wing))
      const q = (i / 10 - 0.5) * 2
      w.rotation.set(q * 0.45, 0, 1.25 + 0.08 * Math.abs(q)); w.position.set(-k * 0.28, k * 0.42 - Math.abs(q) * k * 0.12, q * k * 0.3)
      g.add(w)
    }
    if (f.id === 'hopper') for (const z of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(k * 0.03, k * 0.02, k * 1.2, 4), m(0xb3341f)); l.position.set(-k * 0.2, k * 0.1, z * k * 0.4); l.rotation.set(z * 0.5, 0, 1.0); g.add(l) }
  }
  g.traverse((o) => { o.castShadow = true })
  return g
}

/** Water droplets, insects and drifting seeds; drawn over the finished water. */
export class Particles {
  readonly points: THREE.Points
  private cap = 420
  private p = new Float32Array(this.cap * 3)
  private s = new Float32Array(this.cap * 2)
  private d = Array.from({ length: this.cap }, () => ({ vx: 0, vy: 0, vz: 0, life: 0, max: 1 }))
  private i = 0

  constructor() {
    const g = new THREE.BufferGeometry()
    this.p.fill(-50)
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3))
    g.setAttribute('sz', new THREE.BufferAttribute(this.s, 2))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { uSunCol: U.uSunCol, uAmb: U.uAmb, uH: { value: 900 } },
      vertexShader: 'attribute vec2 sz; varying float vA; uniform float uH; void main(){ vA=sz.y; vec4 v=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v; gl_PointSize=clamp(sz.x*uH/-v.z,1.2,26.); }',
      fragmentShader: 'varying float vA; uniform vec3 uSunCol,uAmb; void main(){ vec2 q=gl_PointCoord-.5; float r=length(q)*2.; if(r>1.) discard; float h=smoothstep(.55,.0,length(q-vec2(-.14,-.16))*2.); gl_FragColor=vec4(uAmb*.8+uSunCol*(.25+h*1.5),vA*(1.-r*r)*.85); }',
    }))
    this.points.frustumCulled = false
  }
  setHeight(h: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uH.value = h }

  splash(x: number, y: number, z: number, n: number, power: number) {
    for (let k = 0; k < n; k++) {
      const i = (this.i = (this.i + 1) % this.cap), a = Math.random() * 6.283, o = Math.random() * power
      this.p.set([x + Math.cos(a) * 0.05, y, z + Math.sin(a) * 0.05], i * 3)
      this.d[i] = { vx: Math.cos(a) * o * 0.62, vy: power * (0.5 + Math.random() * 0.9), vz: Math.sin(a) * o * 0.62, life: 0, max: 1.4 }
      this.s[i * 2] = 0.008 + Math.random() * Math.random() * 0.024
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.cap; i++) {
      const d = this.d[i]
      if (d.max <= d.life) { this.s[i * 2 + 1] = 0; continue }
      d.life += dt; d.vy -= 9.8 * dt
      this.p[i * 3] += d.vx * dt; this.p[i * 3 + 1] += d.vy * dt; this.p[i * 3 + 2] += d.vz * dt
      if (this.p[i * 3 + 1] < 0) d.life = d.max
      this.s[i * 2 + 1] = d.life >= d.max ? 0 : 1
    }
    this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.sz.needsUpdate = true
  }
}

/** The hatch: insects dancing over the water where the light catches them. */
export class Hatch {
  readonly points: THREE.Points
  /** `wide` is set on long rivers: the insects then keep station around you as you walk. */
  constructor(n: number, zOf: (x: number) => number, seed: () => number, wide = 0) {
    const p = new Float32Array(n * 3), o = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { const x = -26 + seed() * 34; p.set([x, 0.25 + seed() * seed() * 2.6, wide ? (seed() * 1.5 - 0.7) * wide : zOf(x) - 8 + seed() * 13], i * 3); o.set([seed() * 6.3, 0.6 + seed(), 0.3 + seed() * 0.7], i * 3) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('o', new THREE.BufferAttribute(o, 3))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { uTime: U.uTime, uSunCol: U.uSunCol, uAmb: U.uAmb, uSunDir: U.uSunDir, uH: { value: 900 } },
      vertexShader: `attribute vec3 o; uniform float uTime,uH; uniform vec3 uSunDir; varying float vA,vB; ${GLSL_ZC} void main(){ vec3 p=position; float t=uTime*o.y;
        ${wide ? 'p.x+=34.*floor((cameraPosition.x-9.-p.x)/34.+.5); p.z+=zc(p.x);' : ''}
        p+=vec3(sin(t*.7+o.x)*.8+sin(t*2.3+o.x*3.)*.22,sin(t*1.9+o.x*2.)*.3*o.z+sin(t*5.)*.05,cos(t*.6+o.x*1.7)*.7); vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(.017*uH/-v.z,1.3,5.); vA=.55+.45*sin(uTime*37.*o.y+o.x); vB=pow(max(dot(normalize(p-cameraPosition),uSunDir),0.),2.); }`,
      fragmentShader: 'varying float vA,vB; uniform vec3 uSunCol,uAmb; void main(){ float r=length(gl_PointCoord-.5)*2.; if(r>1.) discard; gl_FragColor=vec4((uAmb*.7+uSunCol*(.35+1.3*vB))*vec3(.95,.9,.75),(1.-r)*vA*.7); }',
    }))
    this.points.frustumCulled = false
  }
}
