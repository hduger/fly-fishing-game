import { River, type Flow } from '../world/river'
import { clamp, damp, smooth } from '../world/noise'

export const N = 46
const FLY = N - 1
const SURF = 0.012
/** How far apart (in segments) to resist folding, and how open the bend must stay. */
const BENDS = [[2, 0.94], [5, 0.72]] as const

export interface V3 { x: number; y: number; z: number }
export type Grade = 'perfect' | 'good' | 'early' | 'late'

/** How long the loop takes to straighten. More line in the air means a longer pause. */
export const loopTime = (length: number) => 0.4 + 0.05 * length

/** Judge a stroke made `t` seconds after the last one. */
export function gradeStroke(t: number, T: number): Grade {
  const e = t - T
  if (Math.abs(e) <= Math.max(0.085, 0.11 * T)) return 'perfect'
  if (Math.abs(e) <= Math.max(0.19, 0.26 * T)) return 'good'
  return e < 0 ? 'early' : 'late'
}

/**
 * The fly line: a chain of nodes from rod tip (0) to fly (N-1).
 * In the air it follows a rolling loop. On the water every node is carried by the
 * current under it, so drag on the fly comes from the physics, not from a script.
 */
export class FlyLine {
  p = new Float32Array(N * 3)
  v = new Float32Array(N * 3)
  length = 5
  /** Speed of the fly against the water around it, m/s. */
  drag = 0
  onWater = false
  private f: Flow = { x: 0, z: 0, speed: 0 }
  private acc = 0
  private diff = new Float32Array(N)
  private old = new Float32Array(N * 3)
  private wet = new Uint8Array(N)
  private mend = { t: -1, power: 0, dx: 0, dz: 0, reach: 0 }

  node(i: number): V3 { return { x: this.p[i * 3], y: this.p[i * 3 + 1], z: this.p[i * 3 + 2] } }
  get fly(): V3 { return this.node(FLY) }

  hang(tip: V3, len: number) {
    this.length = len
    for (let i = 0; i < N; i++) this.set(i, tip.x, tip.y - (len * i) / FLY, tip.z)
    this.v.fill(0)
  }
  private set(i: number, x: number, y: number, z: number) { this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z }

  /**
   * Rolling loop. `prog` 0 = line straight behind the direction of travel, 1 = straight ahead.
   * (ux, uz) is the direction of travel. `peel` < 1 while line is still being lifted off the water.
   */
  air(dt: number, tip: V3, ux: number, uz: number, prog: number, loopH: number, over: number, forward: boolean, peel: number) {
    const L = this.length, nose = Math.min(prog, 1) * L, r = 0.25 + loopH * 0.5
    const k = damp(24, dt)
    for (let i = 0; i < N; i++) {
      const l = (L * i) / FLY, d = l - nose
      let q = nose - (Math.sqrt(d * d + r * r) - r)
      if (prog >= 1) q = l
      const upper = smooth(-r, r, d) * (prog >= 1 ? 0 : 1)
      const f = Math.abs(q) / L
      let y = tip.y + upper * loopH * 2 - (forward ? 0.1 : -0.1) * q * (q > 0 ? 1 : -1)
      y -= f * f * over * over * 5 + 0.25 * Math.sin(Math.PI * Math.min(f, 1)) * (1 - upper)
      y = Math.max(y, forward ? 0.6 : 1.2)
      const w = i === 0 ? 1 : k * smooth(0, 0.25, peel * 1.25 - i / FLY)
      const j = i * 3
      this.p[j] += (tip.x + ux * q - this.p[j]) * w
      this.p[j + 1] += (y - this.p[j + 1]) * w
      this.p[j + 2] += (tip.z + uz * q - this.p[j + 2]) * w
    }
    this.v.fill(0)
    this.onWater = false
  }

  /** Start falling to the water so the fly comes down on (tx, tz). `loose` adds S-curves of slack. */
  layDown(tip: V3, tx: number, tz: number, loose: number, seed: number) {
    const dx = tx - tip.x, dz = tz - tip.z, d = Math.hypot(dx, dz) || 1
    // enough to hang from the tip and still reach, plus the slack a good cast leaves
    this.length = d + Math.min(tip.y * 0.6, 1.1) + loose
    for (let i = 0; i < N; i++) {
      const t = i / FLY, j = i * 3
      const s = Math.sin(t * 9 + seed) * loose * 0.24 * Math.sin(Math.PI * t)
      this.p[j] = tip.x + dx * t - (dz / d) * s
      this.p[j + 2] = tip.z + dz * t + (dx / d) * s
      this.p[j + 1] = Math.max(0.35, tip.y * (1 - t) ** 1.25 + 0.75 * t)
    }
    this.v.fill(0)
    this.wet.fill(0)
    this.drag = 0
    this.mend.t = -1
  }

  /** Flip line upstream or downstream. (dx, dz) is the direction to throw it, `slack` scales how much line it feeds in. */
  startMend(power: number, dx: number, dz: number, slack = 1) {
    this.mend = { t: 0, power, dx, dz, reach: 0.3 + power * 0.78 }
    this.length += (0.35 + power * 1.1) * slack
  }
  get mending() { return this.mend.t >= 0 }

  /** Slack left before the rod tip starts pulling on the fly, in metres. */
  slack() {
    const a = this.node(0), b = this.fly
    let i0 = 0
    while (i0 < FLY && this.p[i0 * 3 + 1] > 0.05) i0++
    let arc = 0
    for (let i = i0; i < FLY; i++) arc += Math.hypot(this.p[i * 3 + 3] - this.p[i * 3], this.p[i * 3 + 5] - this.p[i * 3 + 2])
    const chord = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    const w = this.node(Math.min(i0, FLY))
    const bow = arc - Math.hypot(b.x - w.x, b.z - w.z)
    return Math.max(0, Math.min(this.length - chord, bow + 0.25 * (this.length - chord)))
  }

  /**
   * What the currents are doing to the line: which way to mend (+1 upstream, -1 downstream)
   * and how much of the line a clean mend should move.
   */
  read(river: River): { dir: 1 | -1; ideal: number; need: number } {
    const fly = this.fly
    const fs = river.flow(fly.x, fly.z, this.f).speed
    let worst = 0, at = 0.5
    for (let i = 3; i < FLY - 3; i++) {
      if (this.p[i * 3 + 1] > 0.05) continue
      const d = river.flow(this.p[i * 3], this.p[i * 3 + 2], this.f).speed - fs
      this.diff[i] = d
      if (Math.abs(d) > Math.abs(worst)) worst = d
    }
    // the mend has to reach the far edge of the problem water
    for (let i = 3; i < FLY - 3; i++) if (this.p[i * 3 + 1] <= 0.05 && this.diff[i] * Math.sign(worst) > Math.abs(worst) * 0.6) at = i / FLY
    return { dir: worst >= 0 ? 1 : -1, ideal: clamp((at + 0.1 - 0.3) / 0.78, 0.28, 0.74), need: Math.abs(worst) }
  }

  simulate(dt: number, tip: V3, river: River) {
    this.acc = Math.min(this.acc + dt, 0.05)
    // the rod carries the first few feet of line with it
    const mx = tip.x - this.p[0], my = tip.y - this.p[1], mz = tip.z - this.p[2]
    for (let i = 1; i < 16; i++) {
      const j = i * 3, k = 1 - i / 16
      if (this.p[j + 1] <= SURF + 0.02) break
      this.p[j] += mx * k; this.p[j + 1] = Math.max(SURF, this.p[j + 1] + my * k); this.p[j + 2] += mz * k
    }
    this.p[0] = tip.x; this.p[1] = tip.y; this.p[2] = tip.z
    const h = 1 / 120
    while (this.acc >= h) { this.acc -= h; this.step(h, tip, river) }
    this.set(0, tip.x, tip.y, tip.z)
  }

  private step(h: number, tip: V3, river: River) {
    const { p, v, f, mend } = this
    if (mend.t >= 0) {
      const front0 = mend.t / 0.32, front1 = (mend.t + h) / 0.32
      for (let i = 1; i < N; i++) {
        const s = i / FLY / mend.reach
        if (s >= front0 && s < front1 && s <= 1) {
          const amp = Math.sin(Math.PI * clamp(s * 0.86 + 0.1)) * (0.6 + mend.power * 1.5)
          const j = i * 3
          v[j] += mend.dx * amp * 3.3
          v[j + 2] += mend.dz * amp * 3.3
          v[j + 1] += 1.1 + amp * 0.75
          p[j + 1] += 0.02
        }
      }
      mend.t += h
      if (mend.t > 0.36) mend.t = -1
    }
    const { old, wet } = this
    old.set(p)
    const kw = damp(9, h), kd = damp(1.6, h)
    for (let i = 1; i < N; i++) {
      const j = i * 3
      if (p[j + 1] <= SURF + 1e-4 && v[j + 1] <= 1e-3) {
        river.flow(p[j], p[j + 2], f)
        const k = wet[i] ? kw : 0.85 // touching down kills most of the momentum
        wet[i] = 1
        v[j] += (f.x - v[j]) * k
        v[j + 2] += (f.z - v[j + 2]) * k
        v[j + 1] = 0
      } else {
        wet[i] = 0
        v[j + 1] -= 8 * h
        v[j] -= v[j] * kd; v[j + 2] -= v[j + 2] * kd
        v[j + 1] -= v[j + 1] * kd * 1.6
      }
      p[j] += v[j] * h; p[j + 1] += v[j + 1] * h; p[j + 2] += v[j + 2] * h
    }
    p[0] = tip.x; p[1] = tip.y; p[2] = tip.z
    const rest = this.length / FLY
    for (let it = 0; it < 12; it++) {
      for (let q = 0; q < FLY; q++) {
        const i = it & 1 ? FLY - 1 - q : q
        const a = i * 3, b = a + 3
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2]
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (d <= rest) continue // line can go slack but not stretch
        const c = (d - rest) / d
        // floating line is held by the surface, so airborne line gives way first
        const ma = i === 0 ? 0 : wet[i] ? 0.12 : 1, mb = wet[i + 1] ? 0.12 : 1
        const wa = ma / (ma + mb), wb = mb / (ma + mb)
        p[a] += dx * c * wa; p[a + 1] += dy * c * wa; p[a + 2] += dz * c * wa
        p[b] -= dx * c * wb; p[b + 1] -= dy * c * wb; p[b + 2] -= dz * c * wb
      }
    }
    // fly line will not fold flat: points a short way apart push each other out into a round bend
    for (const [span, open] of BENDS) for (let i = 1; i + span < FLY - 3; i++) {
      const a = i * 3, b = (i + span) * 3
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz), min = rest * span * open
      if (d >= min || d < 1e-4) continue
      const c = ((min - d) / d) * 0.09
      p[a] -= dx * c; p[a + 1] -= dy * c; p[a + 2] -= dz * c
      p[b] += dx * c; p[b + 1] += dy * c; p[b + 2] += dz * c
    }
    // a little stiffness keeps the belly a smooth curve
    for (let i = 2; i < FLY - 1; i++) {
      const j = i * 3
      p[j] += ((p[j - 3] + p[j + 3]) * 0.5 - p[j]) * 0.03
      p[j + 2] += ((p[j - 1] + p[j + 5]) * 0.5 - p[j + 2]) * 0.03
    }
    for (let i = 1; i < N; i++) {
      const j = i * 3
      if (p[j + 1] < SURF) p[j + 1] = SURF
      v[j] = clamp((p[j] - old[j]) / h, -14, 14)
      v[j + 1] = clamp((p[j + 1] - old[j + 1]) / h, -14, 14)
      v[j + 2] = clamp((p[j + 2] - old[j + 2]) / h, -14, 14)
    }
    const j = FLY * 3
    this.onWater = p[j + 1] <= SURF + 0.01
    if (this.onWater) {
      river.flow(p[j], p[j + 2], f)
      const rel = Math.hypot(v[j] - f.x, v[j + 2] - f.z)
      this.drag += (rel - this.drag) * damp(6, h)
    }
  }

  /** Straight, slightly sagging line to a hooked fish. */
  tight(dt: number, tip: V3, fish: V3, sag: number) {
    const k = damp(18, dt)
    for (let i = 0; i < N; i++) {
      const t = i / FLY, j = i * 3, w = i === 0 || i === FLY ? 1 : k
      p3(this.p, j, tip.x + (fish.x - tip.x) * t, tip.y + (fish.y - tip.y) * t - sag * 4 * t * (1 - t), tip.z + (fish.z - tip.z) * t, w)
    }
    this.v.fill(0)
  }
}

function p3(a: Float32Array, j: number, x: number, y: number, z: number, w: number) {
  a[j] += (x - a[j]) * w; a[j + 1] += (y - a[j + 1]) * w; a[j + 2] += (z - a[j + 2]) * w
}
