import * as THREE from 'three'
import { type FlyId, flyMatch } from '../game/flies'
import { clamp, damp, lerp, smooth } from '../world/noise'
import type { LieSpec } from '../world/beats'
import { zc, type Flow, type River } from '../world/river'
import { TroutModel } from './model'
import { SPECIES, weightLb, type Species } from './species'

/** Trout are drawn a bit over life size so you can read them through moving water. */
export const VIS = 1.55

export type TroutState = 'hold' | 'natural' | 'inspect' | 'track' | 'rise' | 'take' | 'refuse' | 'hooked' | 'spooked' | 'gone'

/** `y` is only below the surface for a nymph. */
export interface FlyInfo { x: number; y: number; z: number; nymph: boolean; onWater: boolean; drag: number; free: number; id: FlyId; active: boolean }
export interface TroutEvents {
  rise(t: Trout, big: boolean): void
  take(t: Trout): void
  refuse(t: Trout, why: 'drag' | 'pattern'): void
  spat(t: Trout): void
}

export class Trout {
  readonly spec: Species
  readonly inches: number
  readonly lb: number
  readonly model: TroutModel
  readonly pos = new THREE.Vector3()
  readonly lie: THREE.Vector3
  readonly len: number
  /** Feeds near the bottom and never rises. */
  readonly low: boolean
  yaw = Math.PI
  pitch = 0
  roll = 0
  state: TroutState = 'hold'
  t = 0
  wary = 0
  private next = 2 + Math.random() * 9
  private from = new THREE.Vector3()
  private target = new THREE.Vector3()
  private dur = 1
  private judged = false
  private fled = false
  private nerves = 0
  private seen = false
  /** How brightly the flank should catch the light. Eased in `animate`, so it also fades on a hooked fish. */
  private flash = 0
  /** Which way it bolts: -1 upstream, 1 downstream. */
  away: 1 | -1 = -1
  private f: Flow = { x: 0, z: 0, speed: 0 }
  private wob = Math.random() * 9
  private lastYaw = Math.PI

  constructor(l: LieSpec, river: River, env: THREE.Texture | null) {
    this.spec = SPECIES[l.species]
    this.inches = Math.round(lerp(l.inches[0], l.inches[1], Math.pow(Math.random(), 1.4)) * 4) / 4
    this.lb = weightLb(this.inches)
    this.len = this.inches * 0.0254 * VIS
    const z = l.n + zc(l.x), d = river.depthAt(l.x, l.n)
    this.low = !!l.low
    this.lie = new THREE.Vector3(l.x, this.low ? -Math.min(d * 0.56, 0.95) : -Math.max(0.17, Math.min(d - 0.14, d * 0.5, 0.34)), z)
    this.pos.copy(this.lie)
    this.model = new TroutModel(l.species, env)
    this.model.root.scale.setScalar(this.len)
    this.model.setLayer(1)
  }

  get mouth() {
    const c = Math.cos(this.pitch) * this.len * 0.49
    return new THREE.Vector3(this.pos.x + Math.cos(this.yaw) * c, this.pos.y + Math.sin(this.pitch) * this.len * 0.49, this.pos.z - Math.sin(this.yaw) * c)
  }
  get busy() { return this.state === 'inspect' || this.state === 'track' || this.state === 'rise' || this.state === 'take' || this.state === 'hooked' }

  /** True while it is leaving or hiding. */
  get gone() { return this.state === 'spooked' }
  /** Something is making it more nervous right now. */
  get pressed() { return this.nerves > 0 }
  private go(s: TroutState) { this.state = s; this.t = 0 }
  spook(amount = 1) {
    if (this.state === 'hooked' || this.state === 'gone') return
    this.nerves = 0.4
    this.wary = clamp(this.wary + amount * (0.6 + this.spec.wary * 0.6), 0, 1.4)
    if (this.wary > 0.9 && this.state !== 'spooked') { this.go('spooked'); this.from.copy(this.pos); this.fled = true }
  }
  /** Someone is still standing over its lie, so it stays gone. */
  stayAway() { if (this.state === 'spooked') this.t = Math.min(this.t, 13.5) }
  hook() { this.go('hooked'); this.flash = 0 }
  release(at: THREE.Vector3) { this.pos.copy(at); this.from.copy(at); this.go('spooked'); this.wary = 1.3; this.fled = true; this.model.root.visible = true; this.roll = 0 }

  update(dt: number, river: River, fly: FlyInfo, ev: TroutEvents) {
    this.t += dt; this.nerves -= dt
    const sw = this.model.swim
    let effort = 0.4, jaw = 0
    this.flash = 0
    river.flow(this.pos.x, this.pos.z, this.f)
    const up = Math.atan2(this.f.z, -this.f.x) // face into the current
    if (this.state !== 'spooked') this.wary = Math.max(0, this.wary - dt * 0.035)

    switch (this.state) {
      case 'hold': {
        this.wob += dt
        const tx = this.lie.x + Math.sin(this.wob * 0.43) * 0.09, tz = this.lie.z + Math.sin(this.wob * 0.61 + 1) * 0.14
        this.pos.x += (tx - this.pos.x) * damp(1.6, dt); this.pos.z += (tz - this.pos.z) * damp(1.6, dt); this.pos.y += (this.lie.y - this.pos.y) * damp(1.4, dt)
        this.face(up + Math.sin(this.wob * 0.61 + 1) * 0.1, 3, dt); this.pitch += (0.02 - this.pitch) * damp(4, dt)
        effort = 0.3 + this.f.speed * 0.5
        jaw = Math.max(0, Math.sin(this.wob * 2.4)) * 0.13
        // now and then it tips over for a nymph and the flank flashes
        this.roll = this.low ? 1.05 * smooth(0.86, 1, Math.sin(this.wob * 1.05)) * Math.sign(Math.sin(this.wob * 0.31))
          : 0.75 * smooth(0.965, 1, Math.sin(this.wob * 0.83)) * Math.sign(Math.sin(this.wob * 0.31))
        if (this.low) this.flash = smooth(0.45, 1.05, Math.abs(this.roll)) // the giveaway for a fish you cannot otherwise see
        this.watch(fly, dt, river)
        if (this.state === 'hold' && !this.low && this.t > this.next && this.wary < 0.4 && !(fly.active && Math.hypot(fly.x - this.pos.x, fly.z - this.pos.z) < 5)) {
          // sip a natural
          this.from.copy(this.pos); this.dur = 0.75
          this.target.set(this.lie.x - 0.35 - Math.random() * 0.5, -0.02, this.lie.z + (Math.random() - 0.5) * 0.7)
          this.go('natural')
        }
        break
      }
      case 'natural': case 'rise': {
        const real = this.state === 'rise'
        if (real) { river.flow(fly.x, fly.z, this.f); const left = Math.max(0, this.dur - this.t); this.target.set(fly.x + this.f.x * left, -0.02, fly.z + this.f.z * left) }
        const k = clamp(this.t / this.dur), e = k * k * (3 - 2 * k)
        const half = this.len * 0.49
        const dx = this.target.x - this.from.x, dz = this.target.z - this.from.z
        const yaw = Math.atan2(-dz * 0.8, Math.min(-0.25, dx))
        this.face(yaw, 7, dt)
        this.pitch = 0.62 * Math.sin(Math.PI * Math.min(1, k * 0.86)) * (real ? 1 : 0.8)
        const gx = this.target.x - Math.cos(this.yaw) * half * Math.cos(this.pitch), gz = this.target.z + Math.sin(this.yaw) * half * Math.cos(this.pitch)
        this.pos.set(lerp(this.from.x, gx, e), lerp(this.from.y, this.target.y - Math.sin(this.pitch) * half, e), lerp(this.from.z, gz, e))
        effort = 0.95; jaw = smooth(0.72, 0.98, k)
        if (real && (fly.drag > 0.24 || !fly.onWater) && k < 0.86) { ev.refuse(this, 'drag'); this.from.copy(this.pos); this.wary += 0.22; this.go('refuse'); break }
        if (k >= 1) {
          ev.rise(this, real)
          this.from.copy(this.pos)
          if (real) { this.go('take'); ev.take(this) } else { this.go('refuse'); this.next = 7 + Math.random() * 14 }
        }
        break
      }
      case 'inspect': {
        // drift back under the fly, looking up
        river.flow(fly.x, fly.z, this.f)
        const want = { x: fly.x + this.len * 0.6 + 0.12, z: fly.z }
        this.pos.x += clamp(want.x - this.pos.x, -1.2 * dt, 1.2 * dt); this.pos.z += clamp(want.z - this.pos.z, -0.9 * dt, 0.9 * dt)
        this.pos.y += (-0.16 - this.len * 0.14 - this.pos.y) * damp(3.4, dt)
        this.pitch += (0.42 - this.pitch) * damp(4, dt); this.face(up, 4, dt); effort = 0.6
        if (!fly.onWater || fly.drag > 0.2) { ev.refuse(this, 'drag'); this.from.copy(this.pos); this.wary += 0.18; this.go('refuse'); break }
        if (this.t > this.dur) {
          if (Math.random() < flyMatch(fly.id, river.beat) * 1.12 - this.wary * 0.3) { this.from.copy(this.pos); this.dur = 0.36; this.go('rise') }
          else { ev.refuse(this, 'pattern'); this.from.copy(this.pos); this.go('refuse') }
        }
        break
      }
      case 'track': {
        // slides over to meet a nymph on its own level
        river.flow(fly.x, fly.z, this.f)
        const k = clamp(this.t / this.dur), e = k * k * (3 - 2 * k), left = Math.max(0, this.dur - this.t), half = this.len * 0.49
        const tx = fly.x + this.f.x * 0.7 * left, tz = fly.z + this.f.z * 0.7 * left
        this.face(Math.atan2(-(tz - this.from.z) * 0.8, -0.7), 7, dt)
        this.pitch += (clamp((fly.y - this.from.y) * 1.1, -0.6, 0.4) - this.pitch) * damp(7, dt)
        const cp = Math.cos(this.pitch) * half
        this.pos.set(lerp(this.from.x, tx - Math.cos(this.yaw) * cp, e), lerp(this.from.y, fly.y - Math.sin(this.pitch) * half, e), lerp(this.from.z, tz + Math.sin(this.yaw) * cp, e))
        effort = 0.95; jaw = smooth(0.7, 0.95, k)
        if (fly.drag > 0.26 || !fly.onWater) { ev.refuse(this, 'drag'); this.from.copy(this.pos); this.wary += 0.12; this.go('refuse'); break }
        if (k >= 1) {
          this.from.copy(this.pos)
          if (Math.random() < flyMatch(fly.id, river.beat) * 1.15 - this.wary * 0.3) { this.go('take'); ev.take(this) }
          else { ev.refuse(this, 'pattern'); this.go('refuse') }
        }
        break
      }
      case 'take': {
        if (fly.nymph) {
          // turns back to its lie with the nymph and the flank flashes; it feels the bead and spits it sooner
          const k = clamp(this.t / 1.2)
          this.pos.lerpVectors(this.from, this.lie, 0.6 * smooth(0, 1, k)); this.pitch *= 1 - damp(4, dt); this.face(up, 4, dt)
          this.roll = Math.sin(Math.PI * k) * (this.lie.z > this.from.z ? 1 : -1); this.flash = Math.sin(Math.PI * k); effort = 0.8; jaw = 1 - smooth(0.05, 0.3, k)
          if (this.t > 1.2) { ev.spat(this); this.from.copy(this.pos); this.wary += 0.2; this.go('refuse') }
          break
        }
        // turns down with the fly; it lets go if you wait too long
        const k = clamp(this.t / 1.1)
        this.pitch = lerp(this.pitch, -0.5, damp(5, dt)); this.pos.y = Math.max(this.lie.y, this.pos.y - dt * 0.55 * smooth(0, 0.35, k)); this.pos.x += this.f.x * dt * 0.4
        effort = 0.9; jaw = 1 - smooth(0.05, 0.3, k)
        if (this.t > 1.45) { ev.spat(this); this.from.copy(this.pos); this.wary += 0.3; this.go('refuse') }
        break
      }
      case 'refuse': {
        const k = smooth(0, 1.5, this.t)
        this.roll *= 1 - damp(5, dt)
        this.pos.lerpVectors(this.from, this.lie, k); this.pitch = lerp(this.pitch, k < 0.6 ? -0.35 : 0, damp(5, dt)); this.face(up, 3, dt); effort = 0.65
        jaw = this.t < 0.18 ? 0.5 : 0
        if (this.t > 1.55) { this.judged = true; this.go('hold') }
        break
      }
      case 'spooked': {
        const out = this.lie.x + this.away * 9
        if (this.t < 2.4) {
          const k = Math.pow(clamp(this.t / 2.2), 0.55)
          this.pos.set(lerp(this.from.x, out, k), lerp(this.from.y, this.lie.y - 0.1, k), this.from.z + zc(lerp(this.from.x, out, k)) - zc(this.from.x))
          this.face(this.away < 0 ? Math.PI : 0, 9, dt); effort = 1.9 - k; this.pitch *= 1 - damp(4, dt)
        } else {
          this.wary = Math.max(0, this.wary - dt * 0.05)
          const k = smooth(14, 22, this.t)
          this.pos.set(lerp(out, this.lie.x, k), this.lie.y, lerp(this.lie.z + zc(out) - zc(this.lie.x), this.lie.z, k)); this.face(up, 2, dt)
          if (k >= 1) { this.go('hold'); this.fled = false; this.next = 5 + Math.random() * 8 }
        }
        break
      }
    }
    if (this.state === 'hold' && (!fly.active || fly.x > this.pos.x + 1.5)) this.judged = this.seen = false
    const bed = river.height(this.pos.x, this.pos.z)
    if (this.state !== 'hooked' && this.pos.y < bed + 0.07 + this.len * 0.1) this.pos.y = bed + 0.07 + this.len * 0.1
    this.animate(dt, effort, jaw, sw)
  }

  /** Decide whether a fly drifting overhead is worth a look. */
  private watch(fly: FlyInfo, dt: number, river: River) {
    if (!fly.active || !fly.onWater || this.judged || this.fled) return
    const dx = this.pos.x - fly.x, dz = Math.abs(fly.z - this.pos.z)
    if (fly.nymph) {
      // it will drop down for a nymph, but hardly come up for one
      const below = this.pos.y - fly.y
      if (dx > 1.5 || dx < -0.3 || dz > 1 || below < -0.16 || below > 0.8) return
      if (fly.drag > 0.22) { if (dx < 0.8 && dz < 0.6) { this.judged = true; this.wary += 0.08 } return }
      if (fly.free < 0.5) return
      // a trout looking up for its food lets most nymphs go by
      if (!this.seen) { this.seen = true; if (Math.random() < (this.low ? 0.12 : 0.6)) { this.judged = true; return } }
      const keen = (1.4 - dz) * (1.15 - this.wary) * (fly.id === river.beat.nymph ? 1.25 : 0.85) * 0.95
      if (Math.random() < keen * dt * 1.7) { this.from.copy(this.pos); this.dur = 0.3 + 0.3 * Math.hypot(dx, dz, below); this.go('track') }
      return
    }
    if (this.low) return
    if (dx > 2.3 || dx < -0.25 || dz > 1.15) return
    if (fly.drag > 0.16) { if (dx < 1 && dz < 0.7) { this.judged = true; this.wary += 0.12 } return }
    if (fly.free < 0.5) return
    const keen = (1.5 - dz) * (1.15 - this.wary) * (fly.id === river.beat.hatch ? 1.25 : 0.85)
    if (Math.random() < keen * dt * 1.9) { this.from.copy(this.pos); this.dur = 0.45 + Math.random() * 0.55; this.go('inspect') }
  }

  face(yaw: number, k: number, dt: number) {
    let d = yaw - this.yaw
    d = Math.atan2(Math.sin(d), Math.cos(d))
    this.yaw += d * damp(k, dt)
  }

  animate(dt: number, effort: number, jaw: number, sw = this.model.swim) {
    sw.uFlash.value += (this.flash - sw.uFlash.value) * damp(10, dt)
    sw.uAmp.value += (0.022 + 0.05 * Math.min(effort, 1.5) - sw.uAmp.value) * damp(5, dt)
    sw.uPhase.value += dt * (4 + effort * 13)
    let dy = this.yaw - this.lastYaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    this.lastYaw = this.yaw
    sw.uCurve.value += (clamp((dy / Math.max(dt, 1e-3)) * 0.12, -0.5, 0.5) - sw.uCurve.value) * damp(7, dt)
    sw.uJaw.value += (jaw - sw.uJaw.value) * damp(18, dt)
    sw.uGill.value = 0.5 + 0.5 * Math.sin(sw.uPhase.value * 0.45)
    const r = this.model.root
    r.position.copy(this.pos)
    r.rotation.set(this.roll, this.yaw, this.pitch)
  }
}
