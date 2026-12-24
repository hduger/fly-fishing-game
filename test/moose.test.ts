import { describe, expect, it } from 'vitest'
import { BEATS } from '../src/world/beats'
import { BELLY, Herd, WARY } from '../src/world/herd'
import { rng } from '../src/world/noise'
import { River, zc } from '../src/world/river'

const beat = BEATS.find((b) => b.id === 'henrysfork')!
const start = { x: 0, z: zc(0) + 18 }
const herd = (seed: number, trunks: { x: number; z: number }[] = []) => { const r = new River(beat); return { r, h: new Herd(r, beat.moose!, trunks, rng(seed)) } }
const run = (h: Herd, s: number, eye: { x: number; z: number }, each?: () => void) => { for (let t = 0; t < s; t += 1 / 20) { h.update(1 / 20, eye); each?.() } }

describe('moose', () => {
  it('live only on the Henry’s Fork, with some in sight of where you start', () => {
    expect(BEATS.filter((b) => b.moose).map((b) => b.id)).toEqual(['henrysfork'])
    for (let s = 1; s < 12; s++) expect(herd(s).h.moose.filter((m) => Math.abs(m.x) < 18 && Math.hypot(m.x, m.z - start.z) < 80).length).toBeGreaterThan(0)
  })
  it('keep to the far side and never wade past their bellies', () => {
    for (let s = 1; s < 5; s++) {
      const { r, h } = herd(s)
      let near = -99, deep = 0
      run(h, 600, start, () => { for (const m of h.moose) { near = Math.max(near, r.toN(m.x, m.z) + r.halfWidth(m.x) * 0.4); deep = Math.max(deep, m.wet) } })
      expect(near).toBeLessThan(0); expect(deep).toBeLessThan(BELLY + 0.3)
    }
  })
  it('feed, look up, wander and paddle', () => {
    const { h } = herd(3), did = new Set<string>(), from = h.moose.map((m) => ({ x: m.x, z: m.z })); let wet = false, far = 0
    run(h, 600, start, () => h.moose.forEach((m, i) => { did.add(m.doing); wet ||= m.wet > 0.2; far = Math.max(far, Math.hypot(m.x - from[i].x, m.z - from[i].z)) }))
    expect([...did].sort()).toEqual(['feed', 'look', 'walk']); expect(wet).toBe(true); expect(far).toBeGreaterThan(8)
  })
  it('calves stay by their mothers and out of deep water', () => {
    for (let s = 1; s < 5; s++) {
      const { h } = herd(s), calves = h.moose.filter((m) => m.mother); let worst = 0, deep = 0, near = 0, n = 0
      expect(calves.length).toBe(2)
      run(h, 900, start, () => { for (const c of calves) { const d = Math.hypot(c.x - c.mother!.x, c.z - c.mother!.z); worst = Math.max(worst, d); deep = Math.max(deep, c.wet); n++; if (d < 9) near++ } })
      expect(worst).toBeLessThan(26); expect(near / n).toBeGreaterThan(0.8); expect(deep).toBeLessThan(0.5)
    }
  })
  it('walk away if you wade over to them', () => {
    const { h } = herd(5), m = h.moose[0], eye = { x: m.x + 2, z: m.z + 12 }
    run(h, 40, eye)
    expect(Math.hypot(m.x - eye.x, m.z - eye.z)).toBeGreaterThan(WARY)
  })
  it('do not walk through trees', () => {
    const r = new River(beat), q = rng(9), trunks = Array.from({ length: 30 }, () => { const x = -60 + q() * 110; return { x, z: zc(x) - r.halfWidth(x) - 2 - q() * 40 } })
    const { h } = herd(2, trunks); let hits = 0, n = 0
    run(h, 900, start, () => { for (const m of h.moose) if (m.speed > 0.2) { n++; if (trunks.some((t) => Math.hypot(t.x - m.x, t.z - m.z) < 0.6)) hits++ } })
    expect(hits / n).toBeLessThan(0.01)
  })
})
