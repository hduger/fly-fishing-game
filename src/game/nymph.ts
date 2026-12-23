import { clamp, damp } from '../world/noise'
import type { Flow, River } from '../world/river'

export const MIN_TETHER = 0.4, MAX_TETHER = 2, TETHER_STEP = 0.2

/** Water near the bed is slowed by the stones. `h` is height off the bed as a share of the depth. */
export const bedSpeed = (h: number) => 0.5 + 0.5 * Math.pow(clamp(h), 0.4)

export type NymphEvent = 'plop' | 'tick' | 'snag' | null

/**
 * A weighted nymph hung under a floating indicator. It sinks at its own rate and is carried by the slower
 * water down there, so it trails the indicator. Anything that drags the indicator also lifts the nymph.
 */
export class NymphRig {
  x = 0; y = 0; z = 0
  /** Distance from indicator to nymph, as set by the player. */
  tether = 1
  /** Tether in use: held short in the air, and let out on the water. */
  len = 0.45
  /** Depth of the water under the nymph. */
  bed = 0
  onBed = false
  snagged = false
  /** Seconds since it last bumped the bottom. */
  since = 9
  private vx = 0; private vy = 0; private vz = 0
  private off = 0
  private acc = 0
  private wet = false
  private f: Flow = { x: 0, z: 0, speed: 0 }

  constructor(private rand: () => number = Math.random) {}

  get depth() { return Math.max(0, -this.y) }
  /** How far down it is, 0 at the surface and 1 on the bed. */
  get frac() { return this.bed > 0.05 ? clamp(this.depth / this.bed) : 0 }

  adjust(dir: number) { this.tether = Math.round(clamp(this.tether + dir * TETHER_STEP, MIN_TETHER, MAX_TETHER) * 10) / 10 }
  free() { this.snagged = false; this.since = 9 }
  hang(end: { x: number; y: number; z: number }) {
    this.len = Math.min(0.45, this.tether)
    this.x = end.x; this.y = end.y - this.len; this.z = end.z
    this.vx = this.vy = this.vz = 0; this.wet = this.onBed = false; this.off = 0; this.free()
  }

  /** `end` is the indicator. `afloat` is true once it is sitting on the water. */
  update(dt: number, end: { x: number; y: number; z: number }, afloat: boolean, river: River, sink: number): NymphEvent {
    const want = afloat ? this.tether : Math.min(0.45, this.tether)
    this.len += clamp(want - this.len, -4 * dt, 1.6 * dt)
    this.since += dt
    if (!afloat) this.snagged = false
    let ev: NymphEvent = null
    this.acc = Math.min(this.acc + dt, 0.05)
    const h = 1 / 120
    while (this.acc >= h) { this.acc -= h; ev = this.step(h, end, afloat, river, sink) ?? ev }
    return ev
  }

  private step(h: number, end: { x: number; y: number; z: number }, afloat: boolean, river: River, sink: number): NymphEvent {
    let ev: NymphEvent = null
    const floor = river.height(this.x, this.z)
    this.bed = Math.max(0, -floor)
    if (this.snagged) return null
    const ox = this.x, oy = this.y, oz = this.z
    if (this.y < 0 && floor < 0) {
      if (!this.wet) { this.wet = true; this.vy *= 0.3; if (afloat) ev = 'plop' }
      river.flow(this.x, this.z, this.f)
      const s = this.onBed ? 0.3 : bedSpeed(1 - this.frac), k = damp(10, h)
      this.vx += (this.f.x * s - this.vx) * k
      this.vz += (this.f.z * s - this.vz) * k
      this.vy += (-sink - this.vy) * k
    } else {
      this.wet = false
      const k = damp(1.4, h)
      this.vy -= 9 * h
      this.vx -= this.vx * k; this.vy -= this.vy * k; this.vz -= this.vz * k
    }
    this.x += this.vx * h; this.y += this.vy * h; this.z += this.vz * h
    const dx = this.x - end.x, dy = this.y - end.y, dz = this.z - end.z, d = Math.hypot(dx, dy, dz)
    if (d > this.len) { const k = this.len / d; this.x = end.x + dx * k; this.y = end.y + dy * k; this.z = end.z + dz * k }
    const min = floor + 0.02
    if (this.y <= min) {
      this.y = min
      if (!this.onBed && this.off > 0.35 && floor < 0) { ev = 'tick'; this.since = 0 }
      this.onBed = floor < 0; this.off = 0
      // the more spare tether there is, the more it wedges between stones
      if (this.onBed && afloat && this.rand() < (0.03 + 0.45 * Math.max(0, this.len - this.bed - 0.12)) * h) { this.snagged = true; ev = 'snag' }
    } else { this.off += h; if (this.off > 0.05) this.onBed = false }
    const m = 14
    this.vx = clamp((this.x - ox) / h, -m, m); this.vy = clamp((this.y - oy) / h, -m, m); this.vz = clamp((this.z - oz) / h, -m, m)
    return ev
  }
}
