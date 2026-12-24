/** What each level of detail draws. 3 is the full picture; 0 is for a computer with no graphics chip to speak of. */
export interface Level {
  /** Samples per pixel along edges. */
  msaa: number
  /** The reflection's size as a fraction of the screen, and how many frames it lasts. */
  refl: number
  reflEvery: number
  /** Frames between shadow updates, normally and during an attack. 0 keeps the first ones. */
  shadow: number
  shadowQuick: number
  grass: number
  bushes: number
  /** Trees within this many metres are modelled leaf by leaf; the rest are pictures. */
  trees: number
  /** Share of the painted trees drawn, nearest first. */
  forest: number
  /** Draw one in this many ground triangles' rows and columns, and one in this many layers of fur. */
  ground: 1 | 2
  /** Uses the photographed stone. */
  photo: boolean
  fur: number
}
export const LEVELS: Level[] = [
  { msaa: 0, refl: 0.2, reflEvery: 6, shadow: 0, shadowQuick: 0, grass: 0.15, bushes: 0.35, trees: 0, forest: 0.45, ground: 2, photo: false, fur: 4 },
  { msaa: 0, refl: 0.25, reflEvery: 3, shadow: 0, shadowQuick: 3, grass: 0.35, bushes: 0.65, trees: 19, forest: 0.8, ground: 2, photo: false, fur: 2 },
  { msaa: 2, refl: 0.34, reflEvery: 2, shadow: 6, shadowQuick: 2, grass: 0.65, bushes: 1, trees: 99, forest: 1, ground: 1, photo: true, fur: 1 },
  { msaa: 4, refl: 0.5, reflEvery: 1, shadow: 3, shadowQuick: 1, grass: 1, bushes: 1, trees: 99, forest: 1, ground: 1, photo: true, fur: 1 },
]

interface Rung { level: number; scale: number }
const LADDER: Rung[] = [
  ...[1.5, 1.3, 1.13, 1, 0.87].map((scale) => ({ level: 3, scale })), ...[0.87, 0.76].map((scale) => ({ level: 2, scale })),
  ...[0.76, 0.66].map((scale) => ({ level: 1, scale })), ...[0.66, 0.55, 0.45, 0.35].map((scale) => ({ level: 0, scale })),
]
/** Frame times, in milliseconds, that are too slow, and that leave room for more. */
const SLOW = 20.5, FAST = 17.4

/**
 * Picks resolution and detail from how long frames take: a ladder, best picture at the top. A rung that
 * proves too much is remembered, so the picture settles instead of hunting up and down.
 */
export class Scaler {
  rung: number
  /** Median frame time of the last batch, in milliseconds. */
  ms = 16
  readonly rungs: Rung[]
  private times: number[] = []
  private sum = 0
  private cool = 1.5
  private cap = 0
  private retry = 0
  private patience = 60
  /** The last change was up, so a slow-down now means that was too much. */
  private climbed = false
  /** Where the present slide down began. */
  private slide: { rung: number; ms: number } | null = null
  /** A frame time that detail makes no difference to, when something else is holding the rate down. */
  private held = 0
  /** The rung last found to suit, worth starting from next time. */
  suits: number | null = null

  constructor(best: number, start?: number) {
    this.rungs = LADDER.filter((r) => r.scale < best - 0.04)
    this.rungs.unshift({ level: 3, scale: best })
    const usual = Math.max(0, this.rungs.findIndex((r) => r.scale <= 1))
    this.rung = Math.min(this.rungs.length - 1, Math.max(0, start ?? usual))
  }
  get scale() { return this.rungs[this.rung].scale }
  get level() { return this.rungs[this.rung].level }

  /** Forget recent timings, after a pause that was not a slow frame. */
  settle(wait = 1) { this.times.length = 0; this.sum = 0; this.cool = wait }

  /** Returns true when the rung changed. Call it before drawing: resizing a canvas wipes it. */
  update(dt: number) {
    if ((this.retry -= dt) <= 0) this.cap = 0
    if ((this.cool -= Math.min(dt, 0.5)) > 0) return false
    this.times.push(dt * 1000); this.sum += dt
    const n = this.times.length, q = [...this.times].sort((a, b) => a - b), mid = q[(n - 1) >> 1]
    // enough to go on: a second and a half, or a handful of frames when it is plainly crawling
    if (!(this.sum >= 1.5 && n >= 4) && !(n >= 4 && mid > 50) && !(n >= 2 && mid > 300)) return false
    this.ms = mid; this.times.length = 0; this.sum = 0

    let next = this.rung
    if (this.held && Math.abs(mid / this.held - 1) > 0.2) this.held = 0
    if (mid > SLOW && !this.held) {
      this.slide ??= { rung: this.rung, ms: mid }
      const last = this.rung === this.rungs.length - 1
      if (mid > this.slide.ms * 0.9 && this.rung > this.slide.rung && (last || this.rung - this.slide.rung >= 6)) {
        // nothing it gave up made any difference, so a battery saver or the browser is holding the rate down
        this.held = mid; next = this.slide.rung; this.cap = 0
      } else next = Math.min(this.rungs.length - 1, this.rung + (mid > 110 ? 5 : mid > 60 ? 3 : mid > 30 ? 2 : 1))
    } else {
      this.slide = null
      if (mid < FAST) next = Math.min(this.rung, Math.max(this.cap, this.rung - 1, 0))
    }
    if (next === this.rung) { this.suits = this.rung; return false }
    const down = next > this.rung
    if (down) {
      if (this.climbed) this.patience = Math.min(600, this.patience * 2)
      this.cap = next; this.retry = this.patience
    } else this.slide = null
    this.climbed = !down
    this.rung = next
    this.cool = down ? 0.4 : this.patience > 60 ? 5 : 1.5 // climb briskly until a climb has failed
    return true
  }
}
