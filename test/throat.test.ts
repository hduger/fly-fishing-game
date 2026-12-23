import { describe, expect, it } from 'vitest'
import { CALLS, utter } from '../src/ui/throat'
import { rng } from '../src/world/noise'

const RATE = 22050
/** How strongly the loudness repeats itself between 11 and 62 times a second. An engine is near 1. */
const steadiness = (x: Float32Array) => {
  const H = Math.round(RATE / 500), e: number[] = []
  for (let i = 0; i + H * 2 < x.length; i += H) { let r = 0; for (let j = 0; j < H * 2; j++) r += x[i + j] ** 2; e.push(Math.sqrt(r)) }
  const m = Math.max(...e), q = e.slice(e.findIndex((v) => v > m / 4), e.length - [...e].reverse().findIndex((v) => v > m / 4))
  const z = q.map((v, i) => { const w = q.slice(Math.max(0, i - 30), i + 30); return v / (w.reduce((a, b) => a + b, 0) / w.length) - 1 })
  let best = 0
  for (let L = 8; L < 45; L++) { let p = 0, a = 0, b = 0; for (let i = 0; i + L < z.length; i++) { p += z[i] * z[i + L]; a += z[i] ** 2; b += z[i + L] ** 2 } best = Math.max(best, p / Math.sqrt(a * b)) }
  return best
}

describe('animal voices', () => {
  for (const k of ['bear', 'lion'] as const) for (const w of ['growl', 'roar'] as const) it(`the ${k}'s ${w} is ragged, not an engine, and never clips`, () => {
    for (const seed of [1, 2, 3]) {
      const x = utter(CALLS[k][w], RATE, rng(seed))
      expect(steadiness(x)).toBeLessThan(0.35)
      expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.951)).toBe(true)
      expect(Math.abs(x[x.length - 1])).toBeLessThan(0.001)
    }
  })
  it('would catch the lawn mower', () => {
    const x = new Float32Array(RATE).map((_, i) => Math.sin(i * 0.05) * (1 - 0.8 * ((i * 33 / RATE) % 1)))
    expect(steadiness(x)).toBeGreaterThan(0.8)
  })
})
