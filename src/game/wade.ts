import { clamp, damp, lerp, smooth } from '../world/noise'
import { zc, type Flow, type River } from '../world/river'

/** Past these you cannot stand: chest-deep water, or a current that takes your feet. */
export const MAX_DEPTH = 1.12, MAX_PUSH = 1.15

export type WadeEvent = 'step' | 'slip' | 'deep' | 'fast' | null

/**
 * The angler's feet. Works in river coordinates (x downstream, n across), so it follows the bends.
 * Hold a direction and your stride lengthens: quicker, but louder and easier to lose your footing.
 */
export class Wader {
  x = 0
  n: number
  depth = 0
  /** 0..1: how much of a wave you are pushing. Trout feel this. */
  noise = 0
  /** 0..1: how far into a full stride you are. */
  stride = 0
  /** Depth times current speed: how hard the river leans on you. */
  push = 0
  steps = 0
  private vx = 0
  private vn = 0
  private walked = 0
  private stumble = 0
  private told = 0
  private f: Flow = { x: 0, z: 0, speed: 0 }

  constructor(private river: River, private rand: () => number = Math.random) { this.n = river.anglerN; this.sense() }

  get z() { return this.n + zc(this.x) }
  get speed() { return Math.hypot(this.vx, this.vn) }
  get gait() { return this.walked }
  private depthAt(x: number, n: number) { return Math.max(0, -this.river.height(x, n + zc(x))) }
  private pushAt(x: number, n: number) { return this.depthAt(x, n) * this.river.flow(x, n + zc(x), this.f).speed }
  private sense() { this.depth = this.depthAt(this.x, this.n); this.push = this.pushAt(this.x, this.n) }

  /** Why you cannot stand here, or null if you can. Backing out of trouble is always allowed. */
  private blocked(x: number, n: number): 'deep' | 'fast' | null {
    const d = this.depthAt(x, n), p = this.pushAt(x, n)
    if (d > MAX_DEPTH && d > this.depth) return 'deep'
    if (p > MAX_PUSH && p > this.push) return 'fast'
    return null
  }

  /** `along` +1 is downstream, `out` +1 is away from your bank. */
  update(dt: number, along: number, out: number): WadeEvent {
    const { river } = this
    const l = Math.hypot(along, out), moving = l > 0.01 && this.stumble <= 0
    this.stumble = Math.max(0, this.stumble - dt)
    this.told = Math.max(0, this.told - dt)
    this.stride = clamp(this.stride + (moving ? dt / 1.7 : -dt * 3))
    const grip = clamp(1 - this.push / (MAX_PUSH * 1.25))
    const pace = moving ? lerp(0.5, 1.55, this.stride) * (1 - 0.5 * smooth(0.15, 1, this.depth)) * (0.35 + 0.65 * grip) : 0
    const k = damp(6, dt), m = Math.max(l, 1)
    this.vx += ((along / m) * pace - this.vx) * k
    this.vn += ((-out / m) * pace - this.vn) * k

    let ev: WadeEvent = null
    if (this.speed > 0.02) {
      // each lifted foot gets carried a little way downstream
      let x = clamp(this.x + (this.vx + this.push * 0.13 * Math.min(1, this.speed * 2)) * dt, -11, 9)
      let n = clamp(this.n + this.vn * dt, -1.2, river.halfWidth(x) + 0.4)
      for (const r of river.beat.rocks) {
        const dx = x - r.x, dn = n - r.n, d = Math.hypot(dx, dn) || 1e-3, min = r.r * 1.15 + 0.35
        if (d < min) { x = r.x + (dx / d) * min; n = r.n + (dn / d) * min }
      }
      const why = this.blocked(x, n)
      if (why) {
        // slide along the edge of what you can stand in, if either axis allows it
        if (!this.blocked(x, this.n)) { n = this.n; this.vn = 0 }
        else if (!this.blocked(this.x, n)) { x = this.x; this.vx = 0 }
        else { x = this.x; n = this.n; this.vx = this.vn = 0 }
        if (moving && this.told <= 0) { this.told = 3; ev = why }
      }
      this.walked += Math.hypot(x - this.x, n - this.n)
      this.x = x; this.n = n
      this.sense()
      const steps = Math.floor(this.walked / 0.55)
      if (steps > this.steps) { this.steps = steps; ev ??= 'step' }
      if (this.stride > 0.8 && this.push > 0.55 && this.rand() < (this.push - 0.45) * 0.9 * dt) {
        this.stumble = 0.7; this.stride = 0; this.vx *= 0.3; this.vn *= 0.3; this.noise = 1; ev = 'slip'
      }
    }
    // it is the length of the stride that pushes water, however slowly the river lets you move
    const loud = clamp(this.stride ** 1.3 * Math.min(1, this.speed / 0.3) * (0.15 + 0.85 * smooth(0.02, 0.4, this.depth)))
    this.noise += (loud - this.noise) * damp(loud > this.noise ? 5 : 1.1, dt)
    return ev
  }
}

/**
 * How far off a trout can notice you, in metres. They face upstream, so walking up from behind is safest.
 * (dx, dz) runs from the fish to you; `foam` is how broken the water over it is.
 */
export function noticeRange(dx: number, dz: number, noise: number, foam: number, wary: number) {
  const d = Math.hypot(dx, dz) || 1
  return (3.2 - 1.6 * (dx / d) + 4.2 * noise) * (1 - 0.35 * foam) * (0.8 + 0.4 * wary)
}

export const depthName = (d: number) => d < 0.02 ? 'On the bank' : d < 0.18 ? 'Ankle deep' : d < 0.38 ? 'Shin deep' : d < 0.58 ? 'Knee deep' : d < 0.85 ? 'Thigh deep' : 'Waist deep'
