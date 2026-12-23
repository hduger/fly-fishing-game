/**
 * Animal voices, worked out sample by sample. Loose vocal folds slap shut at uneven moments, breath
 * tears through the gap, and the throat and mouth ring as they open. The unevenness is what makes it
 * an animal: the same sound with a steady beat is a lawn mower.
 */
export interface Call {
  /** Seconds. */
  dur: number
  /** Fold rate in Hz, and how open the mouth is and how hard it blows (0..1), spread evenly over the call. */
  pitch: number[]
  mouth: number[]
  blow: number[]
  /** How uneven the folds are, in time and in strength. */
  jitter: number
  shimmer: number
  /** Torn air against voiced sound. */
  breath: number
  /** Resonances of the throat in Hz, mouth shut and mouth wide. */
  shut: number[]
  wide: number[]
  drive: number
  /** How much of the snarl above the rumble comes through, and where the hiss stops, in Hz. */
  edge: number
  top: number
}

const BEAR = { shut: [230, 720, 1450, 2250, 3100], wide: [560, 1080, 1850, 2700, 3500], edge: 1.5, top: 3000 }
const LION = { shut: [380, 1350, 2500, 3700, 5000], wide: [880, 1800, 3000, 4200, 5600], edge: 0.8, top: 6000 }

export const CALLS: Record<'bear' | 'lion', { growl: Call; roar: Call }> = {
  bear: {
    growl: { ...BEAR, dur: 1.15, pitch: [58, 84, 70, 92, 60], mouth: [0, 0.12, 0.05, 0.25, 0.05], blow: [0, 0.6, 0.45, 1, 0], jitter: 0.17, shimmer: 0.55, breath: 0.5, drive: 1.6 },
    roar: { ...BEAR, dur: 1.55, pitch: [78, 132, 158, 146, 118, 70], mouth: [0.05, 0.75, 1, 0.95, 0.6, 0.1], blow: [0, 0.85, 1, 0.9, 0.55, 0], jitter: 0.1, shimmer: 0.42, breath: 0.6, drive: 2.6 },
  },
  lion: {
    growl: { ...LION, dur: 1.05, pitch: [92, 128, 104, 150, 96], mouth: [0.05, 0.2, 0.1, 0.45, 0.1], blow: [0, 0.55, 0.4, 1, 0], jitter: 0.16, shimmer: 0.5, breath: 0.9, drive: 1.6 },
    roar: { ...LION, dur: 1.3, pitch: [240, 430, 610, 560, 380, 190], mouth: [0.2, 0.8, 1, 0.9, 0.55, 0.15], blow: [0, 0.8, 1, 0.85, 0.5, 0], jitter: 0.075, shimmer: 0.4, breath: 0.85, drive: 2.4 },
  },
}

/** Smooth curve through evenly spaced points. */
const along = (p: number[], u: number) => {
  const x = Math.min(0.99999, Math.max(0, u)) * (p.length - 1), i = Math.floor(x), f = x - i
  return p[i] + (p[i + 1] - p[i]) * f * f * (3 - 2 * f)
}
/** Rings on after the call, off the valley walls. */
const TAIL = 0.7

export function utter(v: Call, rate: number, rand: () => number = Math.random): Float32Array<ArrayBuffer> {
  const n = Math.round(v.dur * rate), out = new Float32Array(n + Math.round(TAIL * rate))
  const bell = () => rand() + rand() + rand() - 1.5 // roughly normal, spread 0.5
  /** Noise that wanders at about `hz`, never repeating. */
  const wander = (hz: number) => { const k = 1 - Math.exp((-6.283 * hz) / rate), g = Math.sqrt(1 / k) * 1.1; let a = 0, b = 0; return () => { a += k * (bell() * 2 - a); b += k * (a - b); return b * g } }
  const drift = wander(5), flutter = wander(16), tear = wander(70)
  const F = v.shut.length, y1 = new Float64Array(F), y2 = new Float64Array(F), A = new Float64Array(F), B = new Float64Array(F), C = new Float64Array(F)
  let phase = 1, step = 0, amp = 1, weak = false, split = 0, air = 0, low = 0, body = 0, t1 = 0, t2 = 0, peak = 0
  const kBody = 1 - Math.exp((-6.283 * 420) / rate), kTop = 1 - Math.exp((-6.283 * v.top) / rate)
  for (let i = 0; i < n; i++) {
    const u = i / n, blow = along(v.blow, u), d = drift(), fl = flutter(), tr = tear()
    if (phase >= 1) {
      // the folds shut: the next cycle is never quite like the last, and in bouts every other one is feeble
      phase -= Math.floor(phase)
      if (split <= 0 && rand() < 0.05) split = 3 + Math.floor(rand() * 9)
      weak = split-- > 0 && !weak
      step = (along(v.pitch, u) * Math.max(0.5, 1 + d * 0.09) * Math.max(0.45, 1 + v.jitter * 2 * bell())) / rate
      amp = Math.min(1.7, Math.max(0.1, 1 + v.shimmer * 2 * bell())) * (weak ? 0.45 : 1)
    }
    if (i % 48 === 0) {
      const m = Math.min(1, Math.max(0, along(v.mouth, u) + fl * 0.05))
      for (let k = 0; k < F; k++) {
        const f = v.shut[k] + (v.wide[k] - v.shut[k]) * m, bw = 70 + f * 0.13, r = Math.exp((-Math.PI * bw) / rate)
        C[k] = -r * r; B[k] = 2 * r * Math.cos((6.283185 * f) / rate); A[k] = 1 - B[k] - C[k]
      }
    }
    const open = 0.62, x = phase / open, folds = phase < open ? (2 * x - 3 * x * x) * amp : 0
    air += 0.55 * (rand() * 2 - 1 - air)
    const gust = v.breath * air * (0.45 + (phase < open ? 0.75 * Math.sin(Math.PI * x) : 0)) * Math.max(0.2, 1 + tr * 0.7)
    let s = (folds * 0.8 + gust * 1.5) * blow * Math.max(0.25, 1 + fl * 0.4)
    for (let k = 0; k < F; k++) { const y = A[k] * s + B[k] * y1[k] + C[k] * y2[k]; y2[k] = y1[k]; y1[k] = y; s = y }
    phase += step
    s = Math.tanh(s * v.drive)
    low += (6.283 * 55 / rate) * (s - low) // no rumble a small speaker would only rattle at
    body += kBody * (s - body)
    t1 += kTop * (s - low + v.edge * (s - body) - t1); t2 += kTop * (t1 - t2) // twice, or the hard edges crackle
    out[i] = t2
  }
  // a scatter of dull echoes, thinning out
  const dull = new Float32Array(n); let q = 0
  for (let i = 0; i < n; i++) dull[i] = q += 0.16 * (out[i] - q)
  for (let k = 0; k < 26; k++) {
    const at = 0.03 + (TAIL - 0.05) * Math.pow(rand(), 1.3), g = 0.13 * Math.exp(-at * 4.5) * (rand() < 0.5 ? -1 : 1), o = Math.round(at * rate)
    for (let i = 0; i < n && i + o < out.length; i++) out[i + o] += dull[i] * g
  }
  const fade = Math.round(0.12 * rate)
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade
  for (const s of out) peak = Math.max(peak, Math.abs(s))
  for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak
  return out
}
