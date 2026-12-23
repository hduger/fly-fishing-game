import { describe, expect, it } from 'vitest'
import { FlyLine, gradeStroke, loopTime } from '../src/game/line'
import { BEATS } from '../src/world/beats'
import { River, zc } from '../src/world/river'

/** Seconds of drag-free drift, mending every 1.8 s with the given power and direction. */
function drift(beat: string, x: number, n: number, mend?: { dir?: 1 | -1; power?: number }) {
  const river = new River(BEATS.find((b) => b.id === beat)!)
  const line = new FlyLine()
  const an = river.anglerN, tz = n + zc(x), d = Math.hypot(x, tz - an)
  const tip = { x: (x / d) * 2.5, y: 1.8, z: an + ((tz - an) / d) * 2.5 }
  line.hang(tip, 5)
  line.layDown(tip, x, tz, 0.3, 1)
  let landed = -1, next = 0.4
  for (let t = 0; t < 14; t += 1 / 60) {
    line.simulate(1 / 60, tip, river)
    if (landed < 0) { if (line.onWater) landed = t; continue }
    const age = t - landed
    if (age > 0.8 && line.drag > 0.12) return age
    if (mend && age > next) {
      next += 1.8
      const r = line.read(river)
      const dir = mend.dir ?? r.dir
      line.startMend(mend.power ?? r.ideal, -dir, 0, dir === r.dir ? 1 : 0)
    }
  }
  return 14
}

describe('mending', () => {
  it('buys drag-free drift across a fast tongue', () => {
    const none = drift('cottonwood', -6.6, -2.4)
    expect(none).toBeLessThan(4)
    expect(drift('cottonwood', -6.6, -2.4, {})).toBeGreaterThan(none * 2.5)
  })
  it('only helps in the right direction', () => {
    expect(drift('boulder', -8.2, -4.4, { dir: -1 })).toBeLessThan(drift('boulder', -8.2, -4.4, {}))
  })
  it('drags the fly when overpowered', () => {
    expect(drift('cottonwood', -6.6, -2.4, { power: 1 })).toBeLessThan(drift('cottonwood', -6.6, -2.4, {}))
  })
})

describe('casting rhythm', () => {
  it('needs a longer pause with more line out', () => expect(loopTime(16)).toBeGreaterThan(loopTime(6) + 0.4))
  it('grades strokes around the moment the loop straightens', () => {
    const T = loopTime(10)
    expect(gradeStroke(T, T)).toBe('perfect')
    expect(gradeStroke(T * 0.8, T)).toBe('good')
    expect(gradeStroke(T * 0.4, T)).toBe('early')
    expect(gradeStroke(T * 1.6, T)).toBe('late')
  })
})
