import { clamp, smooth } from './noise'
import { zc, type River } from './river'

export type MooseKind = 'bull' | 'cow' | 'calf'

/** One moose: where it is and how it is holding itself. No rendering in here, so it can be tested. */
export interface Moose {
  kind: MooseKind
  /** Which party it belongs to. */
  party: number
  x: number
  z: number
  /** Heading in radians: 0 faces +x, and it turns toward -z. */
  yaw: number
  speed: number
  /** 0 head up, 1 muzzle at its feet. */
  down: number
  /** Where the head is turned, relative to the body. */
  look: number
  gait: number
  /** Metres of water it is standing in. */
  wet: number
  doing: 'feed' | 'look' | 'walk' | 'leave'
  t: number
  tx: number
  tz: number
  mother: Moose | null
}
export interface Party { who: MooseKind[]; /** Middle of its home ground: along the river, and metres back from the far waterline. */ x: number; back: number; /** How often it goes for a paddle, 0..1. */ paddles: number }

/** Closer than this and they walk off; closer than `BOLT` and they trot. */
export const WARY = 25, BOLT = 15
/** The deepest a grown moose here will wade, up to its belly. */
export const BELLY = 0.85
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Moose about their day on the far side of the river: feeding, wading, looking up, wandering on. */
export class Herd {
  readonly moose: Moose[] = []
  constructor(private river: River, private parties: Party[], private trunks: { x: number; z: number }[] = [], private r: () => number = Math.random) {
    parties.forEach((p, party) => {
      let mother: Moose | null = null
      for (const kind of p.who) {
        const m: Moose = { kind, party, x: 0, z: 0, yaw: r() * 6.283, speed: 0, down: 1, look: 0, gait: r() * 6, wet: 0, doing: 'feed', t: 3 + r() * 12, tx: 0, tz: 0, mother: kind === 'calf' ? mother : null }
        this.aim(m, undefined, true); m.x = m.tx; m.z = m.tz
        if (kind === 'cow') mother = m
        this.moose.push(m)
      }
    })
  }

  private depth(x: number, z: number) { return Math.max(0, -this.river.height(x, z)) }
  /** No tree stands in the way between two places. */
  private open(m: { x: number; z: number }, x: number, z: number) {
    const dx = x - m.x, dz = z - m.z, l = dx * dx + dz * dz || 1
    return this.trunks.every((t) => { const k = clamp(((t.x - m.x) * dx + (t.z - m.z) * dz) / l); return Math.hypot(m.x + dx * k - t.x, m.z + dz * k - t.z) > 1.7 })
  }
  /** Picks somewhere to go next: away from `from` if something is there, or anywhere at all if it is new here. */
  private aim(m: Moose, from?: { x: number; z: number }, fresh = false) {
    const { r, river } = this, home = this.parties[m.party]
    for (let i = 0; i < 24; i++) {
      let x: number, back: number
      if (m.mother) { const a = r() * 6.283; x = m.mother.x + Math.cos(a) * 2.6; back = -river.toN(x, m.mother.z + Math.sin(a) * 1.8) - river.halfWidth(x) }
      else if (from) { x = m.x + (Math.sign(m.x - from.x) || 1) * (8 + r() * 16); back = 38 + r() * 34 }
      else { x = home.x + (r() - 0.5) * 24; back = r() < home.paddles ? -1.2 - r() * 5 : home.back * (0.3 + r() * 1.4) + 1.5 }
      let z = zc(x) - river.halfWidth(x) - back
      // back out until it can stand; calves stay at the edge
      for (let k = 0; k < 40 && this.depth(x, z) > (m.kind === 'calf' ? 0.22 : BELLY); k++) z -= 0.4
      m.tx = x; m.tz = z
      if (this.open(fresh ? { x, z } : m, x, z)) return
    }
  }

  update(dt: number, eye: { x: number; z: number }) {
    for (const m of this.moose) {
      const d = Math.hypot(m.x - eye.x, m.z - eye.z), togo = Math.hypot(m.tx - m.x, m.tz - m.z)
      m.t -= dt
      if (d < WARY && m.doing !== 'leave') { m.doing = 'leave'; m.t = 14; this.aim(m, eye) }
      else if (m.mother && m.doing !== 'leave' && Math.hypot(m.mother.x - m.x, m.mother.z - m.z) > (m.mother.wet > 0.2 ? 10 : m.doing === 'walk' ? 3 : 6) && (m.doing !== 'walk' || m.t < 0)) { m.doing = 'walk'; m.t = 1.5; this.aim(m) }
      else if (m.doing === 'walk' || m.doing === 'leave') {
        if (togo < 0.7 || (m.t < -40)) { m.doing = m.doing === 'leave' ? 'look' : 'feed'; m.t = m.doing === 'look' ? 5 : 9 + this.r() * 16 }
      } else if (m.t <= 0) {
        // a few mouthfuls, a look about, a few more, then on to the next patch
        if (m.doing === 'feed') { m.doing = 'look'; m.t = 2.5 + this.r() * 4 }
        else if (this.r() < 0.55) { m.doing = 'feed'; m.t = 7 + this.r() * 14 }
        else { m.doing = 'walk'; m.t = 0; this.aim(m) }
      }

      const going = m.doing === 'walk' || m.doing === 'leave'
      const off = going ? wrap(Math.atan2(-(m.tz - m.z), m.tx - m.x) - m.yaw) : 0
      const catchUp = m.mother && Math.hypot(m.mother.x - m.x, m.mother.z - m.z) > 7 ? 1.9 : 1
      const want = going ? (m.doing === 'leave' ? (d < BOLT ? 3.1 : 1.5) : 0.85 * catchUp) * Math.max(0, Math.cos(off)) * (1 - 0.45 * smooth(0.2, 0.8, m.wet)) * smooth(0, 1.2, togo + 0.35) : 0
      m.speed += clamp(want - m.speed, -1.6 * dt, 1.3 * dt)
      if (going) m.yaw = wrap(m.yaw + clamp(off, -1.1 * dt, 1.1 * dt))
      m.x += Math.cos(m.yaw) * m.speed * dt; m.z -= Math.sin(m.yaw) * m.speed * dt
      m.wet = this.depth(m.x, m.z)
      m.gait += (m.speed * dt * 6.283) / (m.kind === 'calf' ? 1.05 : 1.75)
      m.down += ((m.doing === 'feed' ? 1 : m.doing === 'walk' ? 0.16 : 0) - m.down) * (1 - Math.exp(-dt * 1.9))
      // head up and close enough to notice you: it stares
      const stare = m.doing === 'look' && d < 80 ? clamp(wrap(Math.atan2(-(eye.z - m.z), eye.x - m.x) - m.yaw), -1.25, 1.25) : 0
      m.look += (stare - m.look) * (1 - Math.exp(-dt * 2.2))
    }
  }

  /** What to call a party when you spot it. */
  name(party: number) {
    const w = this.parties[party].who
    return w.includes('calf') ? 'A cow moose and her calf' : w.length > 1 ? 'A pair of moose' : w[0] === 'bull' ? 'A bull moose' : 'A cow moose'
  }
}
