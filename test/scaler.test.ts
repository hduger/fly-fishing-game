import { describe, expect, it } from 'vitest'
import { LEVELS, Scaler } from '../src/render/scaler'

/** Relative work at each level of detail, roughly as measured. */
const WORK = [0.15, 0.35, 0.7, 1]
/** Plays `s` seconds. `full` is the milliseconds a frame takes at full detail and scale 1; `vsync` is the least it can take. */
const play = (q: Scaler, s: number, full: number, vsync = 16.7) => { let n = 0; for (let t = 0; t < s;) { const dt = Math.max(vsync, full * WORK[q.level] * q.scale ** 1.5) / 1000; if (q.update(dt)) n++; t += dt } return n }

describe('graphics that follow the frame rate', () => {
  it('starts with the full picture and keeps it on a fast computer', () => { const q = new Scaler(1); play(q, 60, 8); expect([q.level, q.scale]).toEqual([3, 1]) })
  it('gets sharper on a fast computer with a fine screen', () => { const q = new Scaler(1.5); expect(q.scale).toBe(1); play(q, 60, 5); expect(q.scale).toBe(1.5) })
  it('rescues a computer crawling at 2 frames a second, quickly', () => {
    const q = new Scaler(1); play(q, 8, 500)
    expect(q.level).toBe(0); expect(q.rung).toBe(q.rungs.length - 1)
  })
  it('stops as soon as it is smooth enough', () => { const q = new Scaler(1); play(q, 20, 30); expect(q.level).toBeGreaterThanOrEqual(1); expect(30 * WORK[q.level] * q.scale ** 1.5).toBeLessThan(20.5) })
  it('settles instead of hunting on a computer that is only just too slow', () => { const q = new Scaler(1.5); play(q, 30, 24); expect(play(q, 300, 24)).toBeLessThan(14) })
  it('ignores one long hitch', () => { const q = new Scaler(1); play(q, 10, 8); q.update(2.5); play(q, 10, 8); expect(q.rung).toBe(0) })
  it('gives the picture back when something else is holding the rate at 30', () => { const q = new Scaler(1); play(q, 40, 8, 33.4); expect(q.level).toBe(3); expect(play(q, 120, 8, 33.4)).toBe(0) })
  it('does the same at any held rate, and when that rate changes', () => {
    const q = new Scaler(1); play(q, 20, 8, 33.4); play(q, 30, 8, 66.7); expect(q.rung).toBe(0); expect(q.suits).toBe(0)
    play(q, 30, 8); expect(q.rung).toBe(0); play(q, 20, 500); expect(q.level).toBe(0)
  })
  it('does not mistake a computer that really is slow for one held back', () => { const q = new Scaler(1); play(q, 30, 200); expect(q.level).toBe(0) })
  it('recovers after a slow spell', () => { const q = new Scaler(1); play(q, 8, 120); expect(q.level).toBeLessThan(2); play(q, 400, 8); expect(q.rung).toBe(0) })
  it('never asks for more at a lower level', () => {
    for (let i = 1; i < LEVELS.length; i++) for (const k of ['msaa', 'refl', 'grass', 'bushes', 'trees', 'forest'] as const) expect(LEVELS[i - 1][k]).toBeLessThanOrEqual(LEVELS[i][k])
  })
})
