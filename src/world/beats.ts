import type { SpeciesId } from '../fish/species'
import type { FlyId } from '../game/flies'
import type { Party } from './herd'
import { SNAKE, type Reach } from './snake'

/** A lane of current: n is metres from the river centreline (positive = your bank). */
export interface Lane { n: number; w: number; speed: number }
export interface RockSpec { x: number; n: number; r: number; h?: number }
export interface LieSpec { x: number; n: number; species: SpeciesId; inches: [number, number]
  /** Holds near the bottom and never rises, so only a nymph will reach it. */
  low?: boolean
}

export interface Beat {
  id: string
  name: string
  time: string
  blurb: string
  seed: number
  halfWidth: number
  baseSpeed: number
  depth: number
  lanes: Lane[]
  pools: { x: number; n: number; r: number; d: number }[]
  rocks: RockSpec[]
  lies: LieSpec[]
  /** Set on rivers long enough to walk. Trout lies are then worked out from the currents (`findLies`). */
  reach?: Reach
  /** Moose that live across the river. */
  moose?: Party[]
  hatch: FlyId
  hatchNote: string
  /** What they are eating under the surface. */
  nymph: FlyId
  nymphNote: string
  light: {
    sunAz: number // degrees: 0 = straight across the river, negative = upstream (left)
    sunEl: number
    sun: number; sunI: number
    sky: number; ground: number; ambI: number
    zenith: number; horizon: number
    fog: number; fogSun: number; fogD: number
    mist: number; clouds: number; exposure: number
    absorb: [number, number, number]; scatter: number
    /** How much trout are brightened under water: 1 unless the sun already falls full on their flanks. */
    lift?: number
    aspen: number // share of golden broadleaf trees
  }
}

export const BEATS: Beat[] = [
  {
    id: 'cottonwood', name: 'Cottonwood Riffle', time: 'Early morning', seed: 11,
    blurb: 'One fast tongue down the middle, soft water on the far side. Mend upstream.',
    halfWidth: 8.6, baseSpeed: 0.38, depth: 0.95,
    lanes: [{ n: 1.3, w: 1.9, speed: 1.1 }, { n: -5, w: 2.2, speed: -0.12 }],
    pools: [{ x: -4, n: -4.2, r: 5, d: 0.5 }, { x: 5, n: -3, r: 4, d: 0.3 }],
    rocks: [{ x: -7.5, n: -1.6, r: 0.75 }, { x: 2.6, n: -5.9, r: 0.6 }, { x: -13, n: 2.2, r: 0.9 }, { x: -3.2, n: 3.7, r: 0.42 }, { x: 8, n: -0.6, r: 0.7 }, { x: -20, n: -3.4, r: 1.1 }, { x: -27, n: 1.4, r: 0.8 }],
    lies: [
      { x: -4.6, n: -2.4, species: 'rainbow', inches: [12, 18] }, { x: -1.2, n: -4.5, species: 'brown', inches: [13, 20] },
      { x: 1.8, n: -3.2, species: 'rainbow', inches: [11, 16] }, { x: -8.6, n: -4.8, species: 'brown', inches: [16, 24] },
      { x: -6.4, n: 0.2, species: 'rainbow', inches: [10, 14] }, { x: 4.6, n: -5.7, species: 'cutthroat', inches: [12, 17] },
      { x: -2.2, n: -1.1, species: 'rainbow', inches: [16, 21], low: true }, { x: 3.4, n: -1.4, species: 'brown', inches: [17, 24], low: true },
    ],
    hatch: 'olive', hatchNote: 'Blue-winged olives are coming off in the cool air.',
    nymph: 'pheasant', nymphNote: 'Slim brown mayfly nymphs are drifting along the bottom.',
    light: {
      sunAz: 62, sunEl: 27, sun: 0xffe3bd, sunI: 3.5, sky: 0xa9c4dd, ground: 0x5d5a40, ambI: 1.25,
      zenith: 0x3f74ad, horizon: 0xd9e2e2, fog: 0xb3c6d2, fogSun: 0xffe2b8, fogD: 0.0011,
      mist: 0.7, clouds: 0.42, exposure: 1.42, absorb: [0.25, 0.125, 0.15], scatter: 0x24483f, aspen: 0.5,
    },
  },
  {
    id: 'boulder', name: 'Boulder Garden', time: 'Noon', seed: 29,
    blurb: 'Pocket water. Short drifts, seams everywhere, quick mends in either direction.',
    halfWidth: 8.2, baseSpeed: 0.4, depth: 0.85,
    lanes: [{ n: 2.6, w: 1.1, speed: 0.55 }, { n: -2.6, w: 1.3, speed: 0.72 }, { n: 0, w: 0.9, speed: -0.14 }],
    pools: [{ x: -2, n: -0.2, r: 3, d: 0.35 }, { x: -6, n: -5, r: 4, d: 0.4 }],
    rocks: [{ x: -4.4, n: -0.1, r: 0.95 }, { x: 0.6, n: -4.4, r: 0.8 }, { x: -9, n: -3.9, r: 1.15 }, { x: 3.6, n: 0.9, r: 0.7 }, { x: -11.5, n: 1.6, r: 1.3 }, { x: -2.6, n: 4.1, r: 0.5 }, { x: 5.6, n: -3.1, r: 0.95 }, { x: -17, n: -1, r: 1.5 }, { x: -22, n: 3.2, r: 1.2 }, { x: -16, n: -5.8, r: 1 }, { x: -29, n: -2.6, r: 1.7 }, { x: 10, n: 1.6, r: 1.1 }],
    lies: [
      { x: -2.1, n: -0.3, species: 'brook', inches: [8, 13] }, { x: 2.8, n: -4.6, species: 'brown', inches: [12, 19] },
      { x: -6.2, n: -4.4, species: 'rainbow', inches: [13, 19] }, { x: -8.8, n: 1.1, species: 'brook', inches: [8, 12] },
      { x: 5.4, n: 0.6, species: 'cutthroat', inches: [11, 16] }, { x: -5.4, n: -6.6, species: 'brown', inches: [15, 22] },
      { x: -0.4, n: -6.4, species: 'brook', inches: [9, 14] },
      { x: -3.2, n: -2.5, species: 'rainbow', inches: [15, 20], low: true }, { x: -6.7, n: -2.2, species: 'brown', inches: [17, 23], low: true },
    ],
    hatch: 'hopper', hatchNote: 'Wind is knocking grasshoppers off the bank.',
    nymph: 'stonefly', nymphNote: 'Big golden stoneflies are crawling between the boulders.',
    light: {
      sunAz: 128, sunEl: 52, sun: 0xfff3df, sunI: 4.1, sky: 0xb4d2f0, ground: 0x66684a, ambI: 1.35,
      zenith: 0x1f5da8, horizon: 0xbcd7e8, fog: 0xa7c4da, fogSun: 0xe8eef0, fogD: 0.0008,
      mist: 0, clouds: 0.5, exposure: 1.24, absorb: [0.26, 0.105, 0.115], scatter: 0x21504e, aspen: 0.22,
    },
  },
  {
    id: 'cathedral', name: 'Cathedral Pool', time: 'Last light', seed: 47,
    blurb: 'Slow water at your feet, quicker current under the far bank. Mend downstream.',
    halfWidth: 9.4, baseSpeed: 0.24, depth: 1.35,
    lanes: [{ n: -5, w: 1.9, speed: 0.85 }, { n: 2.6, w: 3, speed: -0.12 }],
    pools: [{ x: -5, n: -1.5, r: 8, d: 0.55 }],
    rocks: [{ x: -9.4, n: -6.6, r: 0.9 }, { x: 4.4, n: -6.9, r: 0.75 }, { x: -15, n: 3.6, r: 0.8 }, { x: 9, n: 2.4, r: 0.6 }, { x: -24, n: -4.2, r: 1.2 }],
    lies: [
      { x: -5.8, n: -5.2, species: 'brown', inches: [17, 26] }, { x: -1.6, n: -4.4, species: 'cutthroat', inches: [13, 19] },
      { x: 2, n: -5.4, species: 'cutthroat', inches: [12, 17] }, { x: -8.4, n: -3.4, species: 'rainbow', inches: [15, 21] },
      { x: -3.4, n: -0.8, species: 'cutthroat', inches: [11, 15] },
      { x: -5.6, n: -2.8, species: 'brown', inches: [20, 27], low: true }, { x: 0.3, n: -2.5, species: 'rainbow', inches: [17, 22], low: true },
    ],
    hatch: 'caddis', hatchNote: 'Caddis are skittering as the light drops.',
    nymph: 'larva', nymphNote: 'Green caddis larvae are washing off the stones.',
    light: {
      sunAz: -46, sunEl: 11, sun: 0xffb46a, sunI: 3.7, sky: 0x9aa6cf, ground: 0x6b5140, ambI: 1.42,
      zenith: 0x36508c, horizon: 0xf4bd84, fog: 0xa99cae, fogSun: 0xffb673, fogD: 0.0013,
      mist: 0.28, clouds: 0.6, exposure: 1.3, absorb: [0.23, 0.14, 0.18], scatter: 0x27423a, aspen: 0.36,
    },
  },
  ...SNAKE,
]
