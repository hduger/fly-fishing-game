import type { Beat, Lane, LieSpec, RockSpec } from './beats'
import { Noise, clamp, rng, smooth } from './noise'

/** River centreline. Must match `GLSL_ZC`. x runs downstream; the river bends away upstream. */
export const zc = (x: number) => ((x < 0 ? -0.003 : -0.0012) * x * x) / (1 + Math.abs(x) / 140) + Math.sin(x * 0.045) * 1.1
export const GLSL_ZC = /* glsl */ `
float zc(float x){ return (x<0.?-.003:-.0012)*x*x/(1.+abs(x)/140.)+sin(x*.045)*1.1; }`

export interface Flow { x: number; z: number; speed: number }

/** The river's character at one point along it. */
interface Profile { halfWidth: number; depth: number; baseSpeed: number; lanes: Lane[]; riffle: number; cliff: number }
/** Rocks and pools are filed by stretch, so a long river costs no more to work out than a short one. */
const BIN = 8
const file = <T extends { x: number; r: number }>(all: T[], up: number, down: number) => {
  const m = new Map<number, T[]>()
  for (const o of all) for (let i = Math.floor((o.x - o.r * up) / BIN); i <= Math.floor((o.x + o.r * down) / BIN); i++) { const l = m.get(i); if (l) l.push(o); else m.set(i, [o]) }
  return m
}
const NONE: never[] = []

/** Shape of the river, how deep it is and how fast it moves. No rendering in here, so it can be tested. */
export class River {
  readonly beat: Beat
  readonly noise: Noise
  readonly anglerN: number

  constructor(beat: Beat) {
    this.beat = beat
    this.noise = new Noise(beat.seed)
    this.rocks = file(beat.rocks, 4, 9)
    this.pools = file(beat.pools, 3.6, 3.6)
    this.here = { halfWidth: beat.halfWidth, depth: beat.depth, baseSpeed: beat.baseSpeed, lanes: beat.lanes.map((l) => ({ ...l })), riffle: 0, cliff: 0 }
    this.anglerN = (beat.reach ? this.halfWidth(0) : beat.halfWidth) - 1.5
  }
  private rocks: Map<number, RockSpec[]>
  private pools: Map<number, Beat['pools']>
  private here: Profile
  private hereX = NaN
  /** Rocks close enough to `x` to matter there. */
  rocksNear(x: number): RockSpec[] { return this.rocks.get(Math.floor(x / BIN)) ?? NONE }

  /** How far you can walk: x runs downstream, n toward your bank. */
  get walk() { const r = this.beat.reach; return r ? { x0: -r.up, x1: r.down } : { x0: -11, x1: 9 } }
  /** The stretch of river you are standing in, on rivers with named water. */
  spot(x: number) { return this.beat.reach?.stations.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).name ?? '' }

  /** The result is reused: read what you need before asking again. */
  profile(x: number): Profile {
    const p = this.here, r = this.beat.reach
    if (!r || x === this.hereX) return p
    this.hereX = x
    const s = r.stations
    let i = 0
    while (i < s.length - 2 && x > s[i + 1].x) i++
    const a = s[i], b = s[i + 1], k = smooth(a.x, b.x, x), mix = (u: number, v: number) => u + (v - u) * k
    p.halfWidth = mix(a.halfWidth, b.halfWidth) * (1 + 0.03 * Math.sin(x * 0.09 + this.beat.seed)) + 0.42 * this.noise.at(x * 0.21, 5) + 0.17 * this.noise.at(x * 0.8, 9); p.depth = mix(a.depth, b.depth); p.baseSpeed = mix(a.baseSpeed, b.baseSpeed)
    p.riffle = mix(a.riffle, b.riffle); p.cliff = mix(a.cliff, b.cliff)
    for (let j = 0; j < 2; j++) { const o = p.lanes[j], u = a.lanes[j], v = b.lanes[j]; o.n = mix(u.n, v.n); o.w = mix(u.w, v.w); o.speed = mix(u.speed, v.speed) }
    return p
  }

  halfWidth(x: number) { return this.beat.reach ? this.profile(x).halfWidth : this.beat.halfWidth * (1 + 0.1 * Math.sin(x * 0.055 + this.beat.seed)) }
  /** Under 1 is on an island; it grows as you move off. 9 when none is near. */
  island(x: number, n: number) {
    let e = 9
    for (const i of this.beat.reach?.islands ?? NONE) if (Math.abs(x - i.x) < i.l * 2) e = Math.min(e, Math.hypot((x - i.x) / i.l, (n - i.n) / i.w))
    return e < 3 ? e * (1 + 0.1 * this.noise.at(x * 0.22, n * 0.3 + 11)) : e
  }
  toN(x: number, z: number) { return z - zc(x) }

  depthAt(x: number, n: number) {
    const w = this.halfWidth(x)
    const a = Math.abs(n) / w
    if (a >= 1) return 0
    let d = this.profile(x).depth * Math.pow(1 - a * a, n > 0 ? 1.15 : 0.7)
    for (const p of this.pools.get(Math.floor(x / BIN)) ?? NONE) d += p.d * Math.exp(-((x - p.x) ** 2 + (n - p.n) ** 2) / (p.r * p.r)) * (1 - a * a)
    d *= 1 + 0.16 * this.noise.at(x * 0.3, n * 0.35) + 0.07 * this.noise.at(x * 1.1, n * 1.1)
    return Math.max(0.02, d)
  }

  /** Terrain height; water surface is y = 0. */
  height(x: number, z: number) {
    const n = this.toN(x, z)
    if (this.beat.reach) return this.longHeight(x, z, n)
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
      y += Math.pow(Math.min(v, 150) / 60, 1.5) * 9 * (0.75 + 0.5 * N.at(x * 0.012, z * 0.012))
      y += N.fbm(x * 0.025, z * 0.025, 3) * Math.min(v * 0.045, 3)
      const r = Math.hypot(x, z)
      if (r > 120) {
        // valley walls, then one big massif closing the head of the valley
        const wall = smooth(150, 950, r) * smooth(35, 430, nb)
        const big = N.range(x * 0.00125 + 3.1, z * 0.00125 + 7.7)
        y += wall * (70 + 640 * Math.pow(big, 1.3))
        const d = Math.hypot(x + 1500, z + 700) / 640
        if (d < 2.4) y += 520 * Math.exp(-d * d) * (0.42 + 0.75 * N.range(x * 0.0021, z * 0.0021))
      }
    }
    return y
  }

  private longHeight(x: number, z: number, n: number) {
    const r = this.beat.reach!, l = r.land, N = this.noise, w = this.halfWidth(x), cliff = this.here.cliff
    // well past where you can walk, the hills close over the river
    const nb = Math.abs(n) - w + 60 * smooth(r.up + 230, r.up + 440, Math.abs(x))
    if (nb < 0) {
      const e = this.island(x, n), bed = -this.depthAt(x, n)
      return e < 1.4 ? bed + (0.42 + 0.22 * N.at(x * 0.3, n * 0.4) - bed) * smooth(1.4, 0.78, e) : bed
    }
    const near = n > 0, b = near ? l.near : l.far, h = near ? l.hills.near : l.hills.far
    let y = near && b.run > 3 ? 0.06 * Math.min(nb, 6) + b.rise * smooth(2.5, b.run, nb) : b.rise * smooth(-0.1, b.run, nb) + 0.03 * Math.min(nb, 10)
    y += 0.1 * smooth(0, 1.5, nb) * N.at(x * 0.7, z * 0.7)
    if (!near && cliff > 0.5) {
      // broken into buttresses, with ledges across them
      const k = smooth(3.5, 10, nb + 1.9 * N.at(x * 0.085, 3) + 0.7 * N.at(x * 0.27, nb * 0.35)), top = 0.86 + 0.34 * N.at(x * 0.03, 7) + 0.16 * N.at(x * 0.11, 2)
      y += cliff * top * (k - 0.052 * Math.sin(k * Math.PI * 6)) + 0.5 * N.at(x * 0.6, nb * 0.6) * smooth(0, 0.3, k)
    }
    const v = nb - 7
    if (v > 0) {
      y += N.fbm(x * 0.025, z * 0.025, 3) * Math.min(v * 0.03, h[2] > 100 ? 2.4 : 0.9)
      const wall = smooth(h[0], h[1], nb)
      if (wall > 0) y += wall * h[2] * (0.16 + 1.1 * Math.pow(N.range(x * 0.0013 + 3.1, z * 0.0013 + 7.7), 1.25)) + smooth(h[0], h[0] * 2.6, nb) * h[2] * 0.09 * (1 + N.at(x * 0.006, z * 0.006))
      if (nb > 120) for (const p of l.peaks) { const d = Math.hypot(x - p.x, z - p.z) / p.r; if (d < 2.6) y += p.h * Math.exp(-d * d) * (0.42 + 0.8 * N.range(x * 0.0023, z * 0.0023)) * smooth(120, 500, nb) }
    }
    return y
  }

  flow(x: number, z: number, out: Flow): Flow {
    const n = this.toN(x, z)
    const w = this.halfWidth(x), here = this.profile(x)
    const a = clamp(Math.abs(n) / w)
    const wob = 0.35 * Math.sin(x * 0.21 + this.beat.seed)
    let s = here.baseSpeed
    for (const l of here.lanes) s += l.speed * Math.exp(-(((n - l.n - wob) / l.w) ** 2))
    s = Math.max(0.05, s) * (1 - Math.pow(a, 5))
    if (this.beat.reach) s *= smooth(0.95, 1.5, this.island(x, n))
    let lat = 0
    for (const r of this.rocksNear(x)) {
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
    for (const r of this.rocksNear(x)) {
      const dx = x - r.x, dn = n - r.n
      if (dx > -r.r * 1.6 && dx < r.r * 6) {
        const e = Math.abs(dn) / r.r
        v += 0.6 * Math.exp(-Math.max(0, dx) / (r.r * 2.2)) * Math.exp(-((e - 0.75) ** 2) * 2.4)
      }
    }
    // far upstream breaks into riffle, which is what makes it sparkle in the distance
    if (this.beat.reach) v += this.profile(x).riffle * (0.3 + 0.25 * this.noise.at(x * 0.12, n * 0.3)) * smooth(0.25, 0.7, f.speed)
    else v += 0.28 * smooth(-28, -60, x) * (0.5 + 0.5 * this.noise.at(x * 0.05, n * 0.2))
    return clamp(v)
  }
}

/** Where trout would hold on a long river: soft, deep enough water beside a faster current that brings the food. */
export function findLies(river: River): LieSpec[] {
  const { beat } = river, reach = beat.reach
  if (!reach) return beat.lies
  const r = rng(beat.seed * 31 + 7), out: LieSpec[] = [], f: Flow = { x: 0, z: 0, speed: 0 }
  const speed = (x: number, n: number) => river.flow(x, n + zc(x), f).speed
  const kind = () => { let k = r(); for (const s of reach.fish) if ((k -= s.share) < 0) return s; return reach.fish[0] }
  for (let x0 = -reach.up - 6, i = 0; x0 < reach.down + 6; x0 += 8, i++) for (const low of i % 3 === 1 ? [false, true] : [false]) {
    let best: LieSpec | null = null, top = 0.12
    for (let k = 0; k < 90; k++) {
      const x = x0 + r() * 8, w = river.halfWidth(x), n = w - 3 - r() * Math.min(12.5, w * 2 - 5), d = river.depthAt(x, n), s = speed(x, n)
      if (d < (low ? 0.85 : 0.45) || d > 2 || s < 0.1 || s > (low ? 0.95 : 0.8)) continue
      if (Math.abs(x) < 5 && n > w - 4.5) continue // you are standing there
      if (river.island(x, n) < 2.2 || river.island(x - 9, n) < 1.6 || river.island(x + 9, n) < 1.6) continue
      if (river.rocksNear(x).some((q) => Math.hypot(x - q.x, n - q.n) < q.r * 1.2 + 0.45)) continue
      if (out.slice(-4).some((o) => Math.hypot(o.x - x, o.n - n) < 2.6)) continue
      const score = Math.max(speed(x, n - 1.3), speed(x, n + 1.3)) - s + Math.min(d, 1.3) * (low ? 0.7 : 0.35) + r() * 0.2
      if (score > top) { top = score; const q = kind(), [a, b] = q.inches; best = { x, n, species: q.species, inches: low ? [a + (b - a) * 0.45, b + 1] : [a, b - (b - a) * 0.2], low } }
    }
    if (best) out.push(best)
  }
  return out
}
