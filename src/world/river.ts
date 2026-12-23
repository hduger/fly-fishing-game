import type { Beat } from './beats'
import { Noise, clamp, smooth } from './noise'

/** River centreline. Must match `GLSL_ZC`. x runs downstream; the river bends away upstream. */
export const zc = (x: number) => ((x < 0 ? -0.003 : -0.0012) * x * x) / (1 + Math.abs(x) / 140) + Math.sin(x * 0.045) * 1.1
export const GLSL_ZC = /* glsl */ `
float zc(float x){ return (x<0.?-.003:-.0012)*x*x/(1.+abs(x)/140.)+sin(x*.045)*1.1; }`

export interface Flow { x: number; z: number; speed: number }

/** Shape of the river, how deep it is and how fast it moves. No rendering in here, so it can be tested. */
export class River {
  readonly beat: Beat
  readonly noise: Noise
  readonly anglerN: number

  constructor(beat: Beat) {
    this.beat = beat
    this.noise = new Noise(beat.seed)
    this.anglerN = beat.halfWidth - 1.5
  }

  halfWidth(x: number) { return this.beat.halfWidth * (1 + 0.1 * Math.sin(x * 0.055 + this.beat.seed)) }
  toN(x: number, z: number) { return z - zc(x) }

  depthAt(x: number, n: number) {
    const w = this.halfWidth(x)
    const a = Math.abs(n) / w
    if (a >= 1) return 0
    let d = this.beat.depth * Math.pow(1 - a * a, n > 0 ? 1.15 : 0.7)
    for (const p of this.beat.pools) d += p.d * Math.exp(-((x - p.x) ** 2 + (n - p.n) ** 2) / (p.r * p.r)) * (1 - a * a)
    d *= 1 + 0.16 * this.noise.at(x * 0.3, n * 0.35) + 0.07 * this.noise.at(x * 1.1, n * 1.1)
    return Math.max(0.02, d)
  }

  /** Terrain height; water surface is y = 0. */
  height(x: number, z: number) {
    const n = this.toN(x, z)
    // far upstream the river bends out of sight, so the channel closes up
    const nb = Math.abs(n) - this.halfWidth(x) + 60 * smooth(-360, -620, x)
    if (nb < 0) return -this.depthAt(x, n)
    const N = this.noise
    let y = n > 0
      ? 0.06 * Math.min(nb, 6) + 0.55 * smooth(2.5, 6.5, nb)
      : 0.75 * smooth(-0.1, 1.5, nb) + 0.03 * Math.min(nb, 10)
    y += 0.1 * smooth(0, 1.5, nb) * N.at(x * 0.7, z * 0.7)
    const v = Math.max(0, nb - 7)
    if (v > 0) {
      y += Math.pow(v / 60, 1.5) * 9 * (0.75 + 0.5 * N.at(x * 0.012, z * 0.012))
      y += N.fbm(x * 0.025, z * 0.025, 3) * Math.min(v * 0.045, 3)
      const r = Math.hypot(x, z)
      if (r > 120) {
        // valley walls, then one big massif closing the head of the valley
        const wall = smooth(150, 950, r) * smooth(35, 430, nb)
        const ridge = N.ridged(x * 0.0011 + 3.1, z * 0.0011 + 7.7, 4)
        y += wall * (90 + 430 * Math.pow(ridge, 1.35))
        const d = Math.hypot(x + 1500, z + 700) / 620
        y += 560 * Math.exp(-d * d) * (0.45 + 0.8 * N.ridged(x * 0.0019, z * 0.0019, 4))
      }
    }
    return y
  }

  flow(x: number, z: number, out: Flow): Flow {
    const n = this.toN(x, z)
    const w = this.halfWidth(x)
    const a = clamp(Math.abs(n) / w)
    const wob = 0.35 * Math.sin(x * 0.21 + this.beat.seed)
    let s = this.beat.baseSpeed
    for (const l of this.beat.lanes) s += l.speed * Math.exp(-(((n - l.n - wob) / l.w) ** 2))
    s = Math.max(0.05, s) * (1 - Math.pow(a, 5))
    let lat = 0
    for (const r of this.beat.rocks) {
      const dx = x - r.x, dn = n - r.n
      if (dx < -4 * r.r || dx > 9 * r.r || Math.abs(dn) > 4 * r.r) continue
      const q = dn / r.r
      if (dx > -r.r * 0.6) {
        const fade = Math.exp(-Math.max(0, dx) / (r.r * 3.6))
        s *= 1 - 0.85 * fade * Math.exp(-q * q * 0.9) // soft pocket behind the rock
        s *= 1 + 0.3 * fade * Math.exp(-((Math.abs(q) - 1.7) ** 2) * 2.2) // squeezed seam
      }
      const near = Math.exp(-((dx + r.r) ** 2 + dn * dn) / (r.r * r.r * 2.2))
      s *= 1 - 0.55 * near
      lat += near * Math.sign(dn || 1) * 0.35 - 0.12 * q * Math.exp(-q * q) * (dx > 0 ? Math.exp(-dx / (r.r * 4)) : 0)
    }
    const slope = zc(x + 0.5) - zc(x - 0.5)
    const inv = 1 / Math.hypot(1, slope)
    out.speed = s
    out.x = (s - lat * slope) * inv
    out.z = (s * slope + lat) * inv
    return out
  }

  /** 0..1 how broken and foamy the surface is. */
  foam(x: number, n: number) {
    const f = this.flow(x, n + zc(x), { x: 0, z: 0, speed: 0 })
    let v = smooth(0.62, 1.45, f.speed) * 0.62
    for (const r of this.beat.rocks) {
      const dx = x - r.x, dn = n - r.n
      if (dx > -r.r * 1.6 && dx < r.r * 6) {
        const e = Math.abs(dn) / r.r
        v += 0.6 * Math.exp(-Math.max(0, dx) / (r.r * 2.2)) * Math.exp(-((e - 0.75) ** 2) * 2.4)
      }
    }
    // far upstream breaks into riffle, which is what makes it sparkle in the distance
    v += 0.28 * smooth(-28, -60, x) * (0.5 + 0.5 * this.noise.at(x * 0.05, n * 0.2))
    return clamp(v)
  }
}
