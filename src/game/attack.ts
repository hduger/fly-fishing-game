/** Rules for being jumped by a bear or a mountain lion. No rendering in here, so it can be tested. */
export type BeastId = 'bear' | 'lion'
export const BEASTS: Record<BeastId, { name: string }> = { bear: { name: 'bear' }, lion: { name: 'mountain lion' } }

/** Seconds you get to press the right key. */
export const WINDOW = 1.5
/** Something moves behind you, it hits you, then (after the window) how the ending plays out. */
export const STALK = 1.3, DOWN = 0.8, SHOT = 2.5, MAUL = 1

/** Within reach of a hand on WASD, and none of them does anything else while you fish. */
export const KEYS = ['F', 'G', 'X', 'C'] as const
export type AttackKey = (typeof KEYS)[number]

export type Phase = 'stalk' | 'down' | 'react' | 'shot' | 'maul' | 'over'

export class Attack {
  phase: Phase = 'stalk'
  /** Seconds into the current phase. */
  t = 0
  readonly key: AttackKey
  /** How it ended, once it has. */
  result: 'shot' | 'slow' | 'wrong' | null = null

  constructor(readonly kind: BeastId, rand: () => number = Math.random) { this.key = KEYS[Math.min(KEYS.length - 1, Math.floor(rand() * KEYS.length))] }

  /** 1 when the prompt appears, 0 when time is up. */
  get left() { return this.phase === 'react' ? Math.max(0, 1 - this.t / WINDOW) : this.phase === 'stalk' || this.phase === 'down' ? 1 : 0 }

  private go(p: Phase, t = 0) { this.phase = p; this.t = t }

  /** The wrong prompt key costs you the shot. Any other key is ignored, so a hand still on WASD is safe. */
  press(k: string): 'hit' | 'miss' | null {
    const key = k.toUpperCase()
    if (this.phase !== 'react' || !(KEYS as readonly string[]).includes(key)) return null
    if (key === this.key) { this.result = 'shot'; this.go('shot'); return 'hit' }
    this.result = 'wrong'; this.go('maul'); return 'miss'
  }

  /** Returns the phase it just entered, if it changed. */
  update(dt: number): Phase | null {
    if (this.phase === 'over') return null
    this.t += dt
    const len = { stalk: STALK, down: DOWN, react: WINDOW, shot: SHOT, maul: MAUL }[this.phase]
    if (this.t < len) return null
    const rest = this.t - len
    if (this.phase === 'react') this.result = 'slow'
    this.go(({ stalk: 'down', down: 'react', react: 'maul', shot: 'over', maul: 'over' } as const)[this.phase], rest)
    return this.phase
  }
}

/** Decides when one comes for you: never soon after the last, then at any moment. */
export class Prowl {
  /** Quiet fishing time that is always safe, then the average wait after that, in seconds. */
  static readonly SAFE = 80
  static readonly MEAN = 100
  private quiet = 0
  private last: BeastId | null = null
  constructor(private rand: () => number = Math.random) {}
  /** Start the safe spell again, optionally with some of it already served. */
  reset(served = 0) { this.quiet = served }
  /** `calm` is false while you are casting, fighting a fish or reading, when an attack would only be unfair. */
  update(dt: number, calm: boolean): BeastId | null {
    if (!calm) return null
    this.quiet += dt
    if (this.quiet < Prowl.SAFE || this.rand() >= dt / Prowl.MEAN) return null
    this.quiet = 0
    // leans towards the one you did not meet last time, so you see both
    const bear = this.last === 'bear' ? 0.25 : this.last === 'lion' ? 0.75 : 0.5
    return (this.last = this.rand() < bear ? 'bear' : 'lion')
  }
}
