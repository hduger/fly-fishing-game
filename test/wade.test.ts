import { describe, expect, it } from 'vitest'
import { MAX_DEPTH, MAX_PUSH, Wader, noticeRange } from '../src/game/wade'
import { BEATS } from '../src/world/beats'
import { River } from '../src/world/river'

const at = (id: string, rand = () => 1) => new Wader(new River(BEATS.find((b) => b.id === id)!), rand)
const walk = (w: Wader, s: number, along: number, out: number) => { const ev: string[] = []; for (let t = 0; t < s; t += 1 / 60) { const e = w.update(1 / 60, along, out); if (e) ev.push(e) } return ev }

describe('wading', () => {
  it('stops at water too deep or too fast to stand in, wherever you walk', () => {
    for (const b of BEATS) {
      const w = at(b.id)
      let i = 0
      const r = () => Math.sin(++i * 12.9898) // fixed wander, so a failure repeats
      for (let k = 0; k < 120; k++) {
        walk(w, 1, r(), r() + 0.4)
        expect(w.depth).toBeLessThan(MAX_DEPTH + 0.06)
        expect(w.push).toBeLessThan(MAX_PUSH + 0.12)
        for (const q of b.rocks) expect(Math.hypot(w.x - q.x, w.n - q.n)).toBeGreaterThan(q.r)
      }
    }
  })
  it('says why it stopped you', () => {
    expect(walk(at('cottonwood'), 25, 0, 1)).toContain('fast')
    expect(walk(at('cathedral'), 25, 0, 1)).toContain('deep')
  })
  it('always lets you walk back to the bank', () => {
    for (const b of BEATS) { const w = at(b.id); walk(w, 25, -0.3, 1); walk(w, 25, 0, -1); expect(w.depth).toBeLessThan(0.1) }
  })
  it('is quieter in short steps than long strides', () => {
    const slow = at('boulder'), fast = at('boulder')
    let a = 0, b = 0
    for (let i = 0; i < 12; i++) { walk(slow, 0.35, 0, 1); a = Math.max(a, slow.noise); walk(slow, 0.5, 0, 0) }
    walk(fast, 3, 0, 1); b = fast.noise
    expect(a).toBeLessThan(b * 0.5)
  })
  it('only trips you when striding through heavy current', () => {
    const slips = (w: Wader) => walk(w, 20, -0.3, 1).filter((e) => e === 'slip').length
    expect(slips(at('cottonwood', () => 0))).toBeGreaterThan(0)
    expect(slips(at('cathedral', () => 0))).toBe(0)
  })
})

describe('trout noticing you', () => {
  it('see further upstream than behind', () => expect(noticeRange(-4, 1, 0, 0, 0.5)).toBeGreaterThan(noticeRange(4, 1, 0, 0, 0.5) * 2))
  it('notice noise from further off, and less through broken water', () => {
    expect(noticeRange(2, 4, 1, 0, 0.5)).toBeGreaterThan(noticeRange(2, 4, 0, 0, 0.5) + 2)
    expect(noticeRange(2, 4, 0, 1, 0.5)).toBeLessThan(noticeRange(2, 4, 0, 0, 0.5))
  })
})
