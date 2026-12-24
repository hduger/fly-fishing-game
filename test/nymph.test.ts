import { describe, expect, it } from 'vitest'
import { FLIES, flyMatch, isNymph } from '../src/game/flies'
import { NymphRig } from '../src/game/nymph'
import { BEATS } from '../src/world/beats'
import { River, findLies, zc } from '../src/world/river'

const beat = (id: string) => new River(BEATS.find((b) => b.id === id)!)
/** Let an indicator ride the current from (x, n) for `secs`, optionally pulled along faster than the water. */
function drift(river: River, x: number, n: number, tether: number, sink: number, secs: number, pull = 0, rand = () => 1) {
  const rig = new NymphRig(rand), end = { x, y: 0.012, z: n + zc(x) }, f = { x: 0, z: 0, speed: 0 }
  rig.tether = tether
  rig.hang(end)
  rig.y = 0 // lands flat, next to the indicator
  const ev: string[] = []
  let sum = 0, count = 0
  for (let t = 0; t < secs; t += 1 / 60) {
    river.flow(end.x, end.z, f)
    end.x += (f.x + pull) / 60; end.z += f.z / 60
    const e = rig.update(1 / 60, end, true, river, sink)
    if (e) ev.push(e)
    if (t > secs - 1) { sum += rig.depth; count++ }
  }
  return { rig, end, ev, depth: sum / count }
}

describe('nymph rig', () => {
  const river = beat('cottonwood')
  it('takes time to sink, then rides near the length you set', () => {
    expect(drift(river, -5, -2.6, 1, 0.34, 1).depth).toBeLessThan(0.45)
    const d = drift(river, -5, -2.6, 1, 0.34, 6)
    expect(d.depth).toBeGreaterThan(0.75)
    expect(d.depth).toBeLessThanOrEqual(1.02)
    expect(d.ev[0]).toBe('plop')
  })
  it('gets deeper with more tether and more weight', () => {
    expect(drift(river, -5, -2.6, 1, 0.34, 6).depth).toBeGreaterThan(drift(river, -5, -2.6, 0.6, 0.34, 6).depth + 0.2)
    expect(drift(river, -9, 1, 1, 0.5, 4).depth).toBeGreaterThan(drift(river, -9, 1, 1, 0.3, 4).depth + 0.04)
  })
  it('trails the indicator, because the bottom water is slower', () => {
    const d = drift(river, -9, 1, 0.8, 0.34, 4)
    expect(d.end.x - d.rig.x).toBeGreaterThan(0.15)
  })
  it('is lifted by drag', () => {
    expect(drift(river, -5, -2.6, 1, 0.34, 6, 0.5).depth).toBeLessThan(drift(river, -5, -2.6, 1, 0.34, 6).depth - 0.2)
  })
  it('ticks and snags the bottom when it is set too deep', () => {
    expect(drift(river, -5, -4.5, 2, 0.34, 8).ev).toContain('tick')
    expect(drift(river, -5, -2.6, 0.8, 0.34, 8).ev).not.toContain('tick')
    const d = drift(river, -5, -4.5, 2, 0.34, 8, 0, () => 0.0001)
    expect(d.ev).toContain('snag')
    expect(d.rig.snagged).toBe(true)
  })
})

describe('fly choice', () => {
  it('has a matching dry fly and nymph for every river', () => {
    for (const b of BEATS) {
      expect(isNymph(b.hatch)).toBe(false)
      expect(isNymph(b.nymph)).toBe(true)
      for (const f of FLIES) expect(flyMatch(f.id, b)).toBe(f.id === b.hatch || f.id === b.nymph ? 1 : f.id === 'adams' || f.id === 'hares' ? 0.62 : 0.3)
    }
  })
  it('puts trout that nymphs can reach in every river', () => {
    for (const b of BEATS) {
      const r = new River(b), low = findLies(r).filter((l) => l.low)
      expect(low.length).toBeGreaterThan(1)
      for (const l of low) expect(r.depthAt(l.x, l.n)).toBeGreaterThan(b.reach ? 0.84 : 0.95)
    }
  })
})
