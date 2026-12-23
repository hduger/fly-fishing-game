import { describe, expect, it } from 'vitest'
import { Attack, DOWN, KEYS, Prowl, STALK, WINDOW, type BeastId } from '../src/game/attack'
import { rng } from '../src/world/noise'

const DT = 1 / 60
/** Runs an attack to the moment the prompt appears. */
const prompted = (rand = () => 0) => { const a = new Attack('bear', rand); while (a.phase !== 'react') a.update(DT); return a }
const wait = (a: Attack, s: number) => { for (let t = 0; t < s - 1e-6; t += DT) a.update(DT) }

describe('an attack', () => {
  it('knocks you down before it asks for a key', () => {
    const a = new Attack('lion'), seen: string[] = [a.phase]
    let t = 0
    while (a.phase !== 'react') { const p = a.update(DT); if (p) seen.push(p); t += DT }
    expect(seen).toEqual(['stalk', 'down', 'react'])
    expect(t).toBeCloseTo(STALK + DOWN, 1)
  })
  it('gives you 1.5 seconds and no more', () => {
    expect(WINDOW).toBe(1.5)
    const quick = prompted(); wait(quick, 1.45)
    expect(quick.press('f')).toBe('hit')
    expect(quick.result).toBe('shot')
    const slow = prompted(); wait(slow, 1.55)
    expect(slow.phase).toBe('maul')
    expect(slow.result).toBe('slow')
    expect(slow.press('f')).toBeNull()
  })
  it('takes the right key in either case, and only that one', () => {
    for (let i = 0; i < KEYS.length; i++) {
      const at = () => (i + 0.5) / KEYS.length, right = KEYS[i], wrong = KEYS[(i + 1) % KEYS.length]
      expect(prompted(at).key).toBe(right)
      expect(prompted(at).press(right.toLowerCase())).toBe('hit')
      const a = prompted(at)
      expect(a.press(wrong)).toBe('miss')
      expect(a.result).toBe('wrong')
      expect(a.press(right)).toBeNull() // no second try
    }
  })
  it('ignores the keys you were fishing with', () => {
    const a = prompted()
    for (const k of ['w', 'a', 's', 'd', ' ', 'r', 'Shift', '1', 'ArrowUp']) expect(a.press(k)).toBeNull()
    expect(a.press('f')).toBe('hit')
  })
  it('cannot be shot before the prompt', () => {
    const a = new Attack('bear', () => 0)
    expect(a.press('f')).toBeNull(); wait(a, STALK + 0.1); expect(a.phase).toBe('down'); expect(a.press('f')).toBeNull()
  })
})

describe('when one comes', () => {
  const gaps = (seed: number, n: number) => {
    const p = new Prowl(rng(seed)), out: { s: number; k: BeastId }[] = []
    for (let t = 0; out.length < n; t += 0.05) { const k = p.update(0.05, true); if (k) { out.push({ s: t, k }); t = 0 } }
    return out
  }
  it('is never soon after the last, and about every three minutes', () => {
    const g = gaps(3, 300), mean = g.reduce((a, b) => a + b.s, 0) / g.length
    expect(Math.min(...g.map((x) => x.s))).toBeGreaterThanOrEqual(Prowl.SAFE - 0.1)
    expect(mean).toBeGreaterThan(150); expect(mean).toBeLessThan(210)
  })
  it('brings both animals', () => {
    const bears = gaps(5, 200).filter((x) => x.k === 'bear').length
    expect(bears).toBeGreaterThan(70); expect(bears).toBeLessThan(130)
  })
  it('rarely sends the same one over and over', () => {
    const g = gaps(9, 400).map((x) => x.k); let run = 1, most = 1, same = 0
    for (let i = 1; i < g.length; i++) { if (g[i] === g[i - 1]) { same++; run++ } else run = 1; most = Math.max(most, run) }
    expect(same / g.length).toBeLessThan(0.35); expect(most).toBeLessThan(8)
  })
  it('waits while you are busy', () => {
    const p = new Prowl(() => 0)
    for (let i = 0; i < 20000; i++) expect(p.update(0.05, false)).toBeNull()
  })
})
