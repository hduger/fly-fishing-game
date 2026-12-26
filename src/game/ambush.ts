import * as THREE from 'three'
import { Beast, REST, type Pose } from '../beasts/beast'
import type { Water } from '../render/water'
import type { Sound } from '../ui/audio'
import { clamp, damp, lerp, smooth } from '../world/noise'
import { zc } from '../world/river'
import type { World } from '../world/scene'
import { Attack, DOWN, WINDOW, type BeastId } from './attack'
import { Revolver } from './revolver'
import type { Particles } from './tackle'

/** Stages an attack: moves the animal, the camera and the revolver to match the rules in `attack.ts`. */
export class Ambush {
  readonly group = new THREE.Group()
  attack: Attack | null = null
  /** Where the camera is while you are on the ground. */
  readonly view = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 64 }
  /** 0..1: how red, how dark and how white the screen is. */
  red = 0
  dark = 0
  private flash = 0
  private beasts: Record<BeastId, Beast> = { bear: new Beast('bear'), lion: new Beast('lion') }
  private gun = new Revolver()
  private world!: World
  private pose: Pose = { ...REST }
  /** Unit direction from you to the animal. */
  private dir = new THREE.Vector2()
  private base = new THREE.Vector3()
  private from = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 }
  private yawTo = 0
  private dist = 5
  private lift = 0
  private hop = 0
  private topple = 0
  private side = 1
  private hitAt = { dist: 4, lift: 0 }
  private kick = 0
  private shake = 0
  private clock = 0
  private body: { b: Beast; t: number } | null = null
  private warm = 0
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private water: Water, private parts: Particles, private snd: Sound) { this.group.add(this.beasts.bear.root, this.beasts.lion.root, this.gun.root) }

  enter(world: World) {
    this.cancel(); this.world = world; this.warm = 3
    this.group.traverse((o) => { const m = o instanceof THREE.Mesh ? o.material : null; if (m instanceof THREE.MeshPhysicalMaterial || (m instanceof THREE.MeshStandardMaterial && m.metalness > 0.1)) { m.envMap = world.env; m.envMapIntensity = 0.9 } })
  }
  /** Draws one in `every` layers of fur. */
  coat(every: number) { this.beasts.bear.coat(every); this.beasts.lion.coat(every) }
  cancel() {
    this.snd.hush()
    this.attack = null; this.body = null; this.red = this.dark = this.flash = this.warm = 0
    this.beasts.bear.root.visible = this.beasts.lion.root.visible = this.gun.root.visible = false
  }

  start(kind: BeastId) {
    if (this.body) { this.body.b.root.visible = false; this.body = null }
    this.attack = new Attack(kind)
    this.clock = 0
    this.snd.rustle()
  }

  /** The moment it hits you. Picks the side it came from, clear of boulders and away from deep water. */
  private strike(cam: THREE.PerspectiveCamera, yaw: number, pitch: number) {
    const { eye, river } = this.world, a = this.attack!
    let best = -99
    for (let i = 0; i < 24; i++) {
      const w = i % 4 === 3 ? 1.9 + Math.random() * 0.8 : -2.7 + Math.random() * 0.95 // mostly from upstream, where the view is
      const dx = Math.sin(w), dz = -Math.cos(w)
      let room = 3
      for (const r of river.beat.rocks) {
        const rx = r.x - eye.x, rz = r.n + zc(r.x) - eye.z, h = clamp(rx * dx + rz * dz, 0, 6.5)
        room = Math.min(room, Math.hypot(rx - dx * h, rz - dz * h) - r.r * 1.2)
      }
      const wet = Math.max(0, -river.height(eye.x + dx * 4.5, eye.z + dz * 4.5))
      const score = Math.min(room, 1.2) * 2 - wet * 1.5 + Math.random() * 0.3
      if (score > best) { best = score; this.dir.set(dx, dz); this.yawTo = w }
    }
    while (this.yawTo - yaw > Math.PI) this.yawTo -= Math.PI * 2
    while (this.yawTo - yaw < -Math.PI) this.yawTo += Math.PI * 2
    const bx = eye.x - this.dir.x * 0.6, bz = eye.z - this.dir.y * 0.6
    const clear = river.beat.rocks.every((r) => Math.hypot(bx - r.x, bz - zc(r.x) - r.n) > r.r * 1.2 + 0.3)
    this.base.set(clear ? bx : eye.x, 0, clear ? bz : eye.z)
    this.base.y = Math.max(0, river.height(this.base.x, this.base.z)) + 0.52
    this.from.pos.copy(cam.position); this.from.yaw = yaw; this.from.pitch = pitch
    this.dist = 1.9; this.lift = this.topple = this.kick = 0; this.side = Math.random() < 0.5 ? 1 : -1
    this.pose = { ...REST, reach: 0.8, jaw: 1 }
    this.beasts[a.kind].root.visible = true
    this.red = 1; this.shake = 1
    this.snd.thud(); this.snd.roar(a.kind)
  }

  /** Returns true when that key fired the shot. */
  press(k: string) {
    const r = this.attack?.press(k)
    if (r !== 'hit') return false
    this.gun.fire(); this.snd.gunshot()
    this.flash = 1; this.kick = 1; this.shake = 0.6
    this.hitAt = { dist: this.dist, lift: this.lift }
    return true
  }

  /** Returns 'struck' as you go down, then 'saved' or 'mauled' at the end. */
  update(dt: number, cam: THREE.PerspectiveCamera, yaw: number, pitch: number): 'struck' | 'saved' | 'mauled' | null {
    this.clock += dt
    this.gun.update(dt)
    if (this.warm > 0) this.preload()
    if (this.body) this.linger(dt, cam)
    this.red *= Math.exp(-dt * 1.6); this.flash *= Math.exp(-dt * 16); this.kick *= Math.exp(-dt * 6.5); this.shake *= Math.exp(-dt * 3.2)
    const a = this.attack
    if (!a) return null
    const t0 = a.t, was = a.phase, now = a.update(dt)
    /** True on the frame this phase passes `s` seconds. */
    const at = (p: Attack['phase'], s: number) => a.phase === p && a.t >= s && (now === p || (was === p && t0 < s))
    if (a.phase === 'stalk') { if (at('stalk', 0.6)) this.snd.growl(a.kind); return null }
    if (now === 'down') { this.strike(cam, yaw, pitch); this.stage(a, dt); this.look(a); return 'struck' }

    if (at('down', 0.5)) this.land()
    if (at('react', 0.08)) this.snd.roar(a.kind)
    for (const s of [0, 0.42, 0.8, 1.12]) if (at('react', s)) this.snd.heart()
    if (at('maul', 0.12)) { this.snd.roar(a.kind); this.red = 1; this.shake = 1.2 }
    if (at('shot', 0.55)) { this.snd.thud(); this.shake = 0.35; if (this.wet() > 0.04) this.spray(26, 2) }
    if (now === 'over') {
      const saved = a.result === 'shot'
      this.gun.root.visible = false; this.attack = null
      if (saved) { this.body = { b: this.beasts[a.kind], t: 0 }; this.dark = 0 } else { this.beasts[a.kind].root.visible = false; this.dark = 1 }
      return saved ? 'saved' : 'mauled'
    }
    this.stage(a, dt); this.look(a)
    return null
  }
  get white() { return this.flash }

  private wet() { return Math.max(0, -this.world.river.height(this.base.x + this.dir.x * this.dist, this.base.z + this.dir.y * this.dist)) }
  private spray(n: number, p: number) { const x = this.base.x + this.dir.x * this.dist, z = this.base.z + this.dir.y * this.dist; this.parts.splash(x, 0, z, n, p); this.water.ring(x, z, 0.5, 1); this.snd.splash(0.5) }
  private land() {
    const { river } = this.world, { x, z } = this.base
    this.shake = 0.8; this.snd.thud()
    if (river.height(x, z) < -0.03) { this.parts.splash(x + this.dir.x * 0.5, 0, z + this.dir.y * 0.5, 34, 2.3); this.water.ring(x, z, 0.6, 1.1); this.snd.splash(0.9) }
  }

  /** Where the animal is, and what it is doing with itself. */
  private stage(a: Attack, dt: number) {
    const b = this.beasts[a.kind], bear = a.kind === 'bear', want: Pose = { ...REST, tail: this.clock * 3 }
    let k = 9
    this.lift = 0
    if (a.phase === 'down') { // carried past you by its own weight, then it turns
      const u = a.t / DOWN
      this.dist = lerp(1.9, bear ? 3.7 : 3.3, 1 - (1 - u) ** 2.4)
      want.stride = 1 - u; want.jaw = 0.6; want.crouch = 0.35 * u; want.look = -0.1
    } else if (a.phase === 'react') {
      const u = a.t / WINDOW, go = clamp((u - 0.56) / 0.44)
      if (bear) {
        want.rear = 1.12 * (u < 0.47 ? 1 : 0); want.jaw = 1; want.look = u < 0.5 ? -0.8 : -0.35
        want.swipe = u < 0.47 ? 0.35 * Math.sin(this.clock * 9) : 0
        want.stride = go > 0 ? 1 : 0; want.reach = 0.65 * smooth(0.75, 1, u)
      } else {
        want.crouch = u < 0.52 ? 1 : 0; want.jaw = u < 0.3 ? 0.9 : 0.75; want.look = u < 0.52 ? -0.1 : -0.25
        want.reach = u > 0.56 ? 1 : 0; k = u > 0.5 ? 13 : 10
        this.lift = 0.62 * Math.sin(Math.PI * Math.min(go, 0.96) * 0.86)
      }
      this.dist = lerp(bear ? 3.7 : 3.3, bear ? 2.05 : 1.35, bear ? go * go * 0.6 + go * 0.4 : go)
    } else if (a.phase === 'shot') { // the shot stops it, its weight carries it a little further, and it goes over
      const s = a.t
      this.dist = this.hitAt.dist + 0.22 * smooth(0, 0.16, s) - 0.3 * smooth(0.1, 0.7, s)
      this.lift = Math.max(0, this.hitAt.lift - 4.9 * s * s)
      this.topple = 1.5 * smooth(0.08, 0.62, s) - 0.05 * Math.sin(Math.PI * clamp((s - 0.62) / 0.25))
      want.limp = 1; want.jaw = s < 0.35 ? 0.9 : 0.35; k = 6
    } else { // no shot, or a wild one
      this.dist = lerp(this.dist, bear ? 1.75 : 1.2, damp(9, dt)); want.jaw = 1; want.reach = 1; want.look = -0.2; k = 14
    }
    for (const n of Object.keys(want) as (keyof Pose)[]) this.pose[n] += (want[n] - this.pose[n]) * (n === 'tail' ? 1 : damp(k, dt))
    this.hop += dt * (bear ? 11 : 14); this.pose.gait = this.hop
    if (this.pose.stride > 0.4 && this.wet() > 0.04 && Math.random() < dt * 14) this.spray(9, 1.6)
    this.settle(b, bear)
  }
  private settle(b: Beast, bear: boolean) {
    const { river } = this.world, x = this.base.x + this.dir.x * this.dist, z = this.base.z + this.dir.y * this.dist
    b.pose(this.pose)
    const s = this.topple, thick = bear ? 0.33 : 0.15
    b.root.position.set(x, Math.max(river.height(x, z), bear ? -0.42 : -0.24) + this.lift + thick * Math.sin(Math.min(s, 1.57)), z)
    b.root.rotation.set(s * this.side, Math.atan2(this.dir.y, -this.dir.x) + s * 0.35 * this.side, 0, 'YZX')
    b.root.updateMatrixWorld(true)
    // stand on the soles, however the legs are bent
    const plant = 1 - smooth(0, 0.5, s)
    if (plant > 0) { b.root.position.y += (b.root.position.y - b.sole()) * plant; b.root.updateMatrixWorld(true) }
  }

  private look(a: Attack) {
    const { view: v, from, base } = this, still = this.still ? 0.15 : 1, q = this.clock
    const down = a.phase === 'down' ? a.t / DOWN : 1
    const fall = a.phase === 'down' ? smooth(0, 0.62, down) ** 1.5 : 1
    v.pos.lerpVectors(from.pos, base, fall)
    if (a.phase === 'down') v.pos.y += 0.07 * Math.sin(Math.PI * clamp((down - 0.62) / 0.38)) * still // off the ground, once
    const face = this.beasts[a.kind].face(new THREE.Vector3()), dx = face.x - v.pos.x, dz = face.z - v.pos.z
    let yaw = Math.atan2(dx, -dz)
    while (yaw - this.yawTo > Math.PI) yaw -= Math.PI * 2
    while (yaw - this.yawTo < -Math.PI) yaw += Math.PI * 2
    const near = Math.hypot(dx, dz), up = Math.atan2(face.y - v.pos.y, near) - 0.1
    const turn = smooth(0.05, 0.9, down)
    v.yaw = lerp(from.yaw, yaw, turn)
    v.pitch = lerp(from.pitch, clamp(up, -0.5, 0.62), turn) - 0.5 * Math.sin(Math.PI * clamp(down)) * (a.phase === 'down' ? 1 : 0) * still
    v.roll = (a.phase === 'down' ? 0.85 * Math.sin(Math.PI * smooth(0, 0.9, down)) + 0.13 * down : a.phase === 'maul' ? 0.13 + 0.7 * smooth(0, 0.6, a.t) : 0.13 * (a.phase === 'shot' ? 1 - smooth(0.8, 2.2, a.t) : 1)) * this.side * still
    const j = (0.012 + this.shake * 0.05) * still
    v.yaw += j * Math.sin(q * 31) * 0.6; v.pitch += j * Math.sin(q * 37 + 1) * 0.7 + this.kick * 0.09 * still; v.roll += j * Math.sin(q * 23)
    v.fov = 64
    this.dark = a.phase === 'maul' ? smooth(0.35, 0.85, a.t) : 0
  }

  /** The revolver lives in front of the camera, so it is placed after the camera has moved. */
  hold(cam: THREE.PerspectiveCamera) {
    const a = this.attack, { root } = this.gun
    if (!a || a.phase === 'stalk') return
    const up = a.phase === 'react' ? smooth(0.08, 0.5, a.t) : a.phase === 'shot' ? 1 - smooth(1.5, 2.1, a.t) : a.phase === 'maul' ? 1 - smooth(0, 0.25, a.t) : 0
    root.visible = up > 0.01
    if (!root.visible) return
    const narrow = clamp(cam.aspect / 1.5, 0.45, 1), wob = this.still ? 0 : 0.004
    const p = new THREE.Vector3(0.175 * narrow + (1 - up) * 0.1 + Math.sin(this.clock * 19) * wob, lerp(-0.42, -0.135, up) + this.kick * 0.05 + Math.sin(this.clock * 23) * wob, -0.43 + this.kick * 0.06)
    root.position.copy(cam.localToWorld(p)); root.quaternion.copy(cam.quaternion)
    root.rotateY(0.2 * narrow + (1 - up) * 0.4); root.rotateX(this.kick * 0.62 - (1 - up) * 0.7)
  }

  /** It stays where it fell until you have turned back to the river. */
  private linger(dt: number, cam: THREE.PerspectiveCamera) {
    const q = this.body!, r = q.b.root
    if ((q.t += dt) < 6) return
    const to = r.position.clone().sub(cam.position), seen = to.normalize().dot(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)) > 0.2
    if (!seen) { r.visible = false; this.body = null }
  }

  /** Draw everything once, underground, so the first attack does not stutter while shaders compile. */
  private preload() {
    this.warm--
    const on = this.warm > 0 && !this.attack && !this.body
    for (const o of [this.beasts.bear.root, this.beasts.lion.root, this.gun.root]) { o.visible = on; if (on) o.position.set(0, -60, 0) }
    if (on) this.gun.warm()
  }
}
