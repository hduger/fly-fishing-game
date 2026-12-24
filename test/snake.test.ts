import { describe, expect, it } from 'vitest'
import { MAX_DEPTH, Wader } from '../src/game/wade'
import { BEATS } from '../src/world/beats'
import { River, findLies, zc } from '../src/world/river'

const LONG = BEATS.filter((b) => b.reach)
const go = (w: Wader, s: number, along: number, out = 0) => { for (let t = 0; t < s; t += 1 / 60) w.update(1 / 60, along, out) }

describe('rivers you can walk', () => {
  it('has the South Fork and the Henry’s Fork', () => expect(LONG.map((b) => b.id)).toEqual(['southfork', 'henrysfork']))
  it('lets you walk from one end to the other along the bank', () => {
    for (const b of LONG) {
      const w = new Wader(new River(b), () => 1)
      go(w, 3, 0, -1); go(w, 120, -1); expect(w.x).toBeCloseTo(-b.reach!.up, 0)
      let wet = 0
      for (let t = 0; t < 230; t += 1) { go(w, 1, 1); wet = Math.max(wet, w.depth) }
      expect(w.x).toBeCloseTo(b.reach!.down, 0)
      expect(wet).toBeLessThan(0.35) // it keeps to the edge as the river widens and narrows
    }
  }, 20000)
  it('goes faster on the bank than in the water', () => {
    const r = new River(LONG[0]), dry = new Wader(r, () => 1), wet = new Wader(r, () => 1)
    go(dry, 3, 0, -1); go(wet, 6, 0, 1); const a = dry.x, b = wet.x
    go(dry, 12, -1); go(wet, 12, -1)
    expect(a - dry.x).toBeGreaterThan((b - wet.x) * 2)
  })
  it('never lets you stand on an island or in water over your waist', () => {
    for (const b of LONG) for (const i of b.reach!.islands) {
      const r = new River(b), w = new Wader(r, () => 1, i.x)
      for (let t = 0; t < 40; t++) { go(w, 1, Math.sin(t * 1.7) * 0.4, 1); expect(w.depth).toBeLessThan(MAX_DEPTH + 0.06); expect(r.island(w.x, w.n)).toBeGreaterThan(1.05) }
    }
  })
  it('holds trout all the way along, within a cast of the bank', () => {
    for (const b of LONG) {
      const r = new River(b), lies = findLies(r), w = b.reach!
      for (let x = -w.up; x < w.down; x += 30) expect(lies.filter((l) => l.x >= x && l.x < x + 30).length).toBeGreaterThan(0)
      for (const l of lies) {
        expect(r.halfWidth(l.x) - l.n).toBeLessThan(16)
        expect(r.depthAt(l.x, l.n)).toBeGreaterThan(0.4)
        expect(r.height(l.x, l.n + zc(l.x))).toBeLessThan(-0.4)
        expect(r.island(l.x, l.n)).toBeGreaterThan(1.5)
      }
      expect(findLies(new River(b))).toEqual(lies) // the same every visit
    }
  })
  it('has the trout each place is known for', () => {
    const share = (id: string, s: string) => { const l = findLies(new River(BEATS.find((b) => b.id === id)!)); return l.filter((q) => q.species === s).length / l.length }
    expect(share('southfork', 'cutthroat')).toBeGreaterThan(0.4)
    expect(share('henrysfork', 'rainbow')).toBeGreaterThan(0.75)
  })
})
