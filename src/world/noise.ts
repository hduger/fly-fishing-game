export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent approach factor. */
export const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt)

/** 2D gradient noise in roughly -1..1. */
export class Noise {
  private perm = new Uint8Array(512)
  constructor(seed: number) {
    const r = rng(seed)
    const p = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[p[i], p[j]] = [p[j], p[i]]
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]
  }
  private g(h: number, x: number, y: number) {
    const a = (h & 15) * 0.392699
    return Math.cos(a) * x + Math.sin(a) * y
  }
  at(x: number, y: number) {
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = x - xi, yf = y - yi
    const X = xi & 255, Y = yi & 255
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
    const P = this.perm
    const aa = P[P[X] + Y], ab = P[P[X] + Y + 1], ba = P[P[X + 1] + Y], bb = P[P[X + 1] + Y + 1]
    return 1.5 * lerp(
      lerp(this.g(aa, xf, yf), this.g(ba, xf - 1, yf), u),
      lerp(this.g(ab, xf, yf - 1), this.g(bb, xf - 1, yf - 1), u), v)
  }
  fbm(x: number, y: number, oct = 4) {
    let s = 0, a = 0.5
    for (let i = 0; i < oct; i++) { s += a * this.at(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= 0.5 }
    return s
  }
  /** Ridged multifractal in 0..1, for mountains. */
  ridged(x: number, y: number, oct = 5) {
    let s = 0, a = 0.55, w = 1
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(this.at(x, y))
      r *= r
      s += r * a * w
      w = clamp(r * 1.4)
      x = x * 2.07 + 31.3; y = y * 2.07 + 11.9; a *= 0.48
    }
    return clamp(s)
  }
}
