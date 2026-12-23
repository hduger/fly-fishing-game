import { describe, expect, it } from 'vitest'
import { Scaler } from '../src/render/scaler'

/** Plays `s` seconds on a machine whose frame time depends on the resolution. */
const play = (q: Scaler, s: number, cost: (scale: number) => number) => { let n = 0; for (let t = 0; t < s;) { const dt = Math.max(16.7, cost(q.scale)) / 1000; if (q.update(dt)) n++; t += dt } return n }

describe('resolution scaling', () => {
  it('settles instead of hunting on a machine that is only just too slow', () => {
    const q = new Scaler(1.5), cost = (s: number) => 24 * s * s
    play(q, 20, cost)
    expect(cost(q.scale)).toBeLessThan(20.5)
    expect(play(q, 300, cost)).toBeLessThan(12) // it used to change every few seconds, for ever
  })
  it('still climbs to full sharpness on a fast one', () => { const q = new Scaler(1.5); play(q, 60, () => 8); expect(q.scale).toBeCloseTo(1.5) })
  it('recovers after a slow spell', () => { const q = new Scaler(1); play(q, 8, () => 40); expect(q.scale).toBeLessThan(0.8); play(q, 400, () => 8); expect(q.scale).toBeCloseTo(1) })
})
