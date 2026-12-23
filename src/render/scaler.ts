/**
 * Picks the drawing resolution from how long frames take. When a resolution proves too much it is
 * remembered, so the picture settles instead of hunting up and down.
 */
export class Scaler {
  scale: number
  /** Smoothed frame time in milliseconds. */
  ms = 16
  private cool = 3
  private cap: number
  private retry = 0
  private patience = 30
  /** The last change made it sharper, so a slow-down now means that was too much. */
  private climbed = false
  constructor(private best: number, private least = 0.55) { this.scale = Math.min(best, 1); this.cap = best }

  /** Forget recent timings, after a pause that was not a slow frame. */
  settle() { this.ms = 16; this.cool = 3 }

  /** Returns true when `scale` changed. Call it before drawing: resizing a canvas wipes it. */
  update(dt: number) {
    this.ms += (dt * 1000 - this.ms) * 0.05
    if ((this.retry -= dt) <= 0) this.cap = this.best
    if ((this.cool -= dt) > 0) return false
    this.cool = 1
    let next = this.scale
    if (this.ms > 20.5) next = Math.max(this.least, this.scale * 0.87)
    else if (this.ms < 17.4) next = Math.min(this.cap, this.scale * 1.08)
    if (Math.abs(next - this.scale) <= 0.01) return false
    if (next < this.scale) {
      if (this.climbed) this.patience = Math.min(600, this.patience * 2)
      this.cap = next; this.retry = this.patience; this.cool = 1.5
    } else this.cool = 6
    this.climbed = next > this.scale
    this.scale = next
    return true
  }
}
