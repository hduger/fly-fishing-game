import type { SpeciesId } from '../fish/species'
import type { Beat, Lane, RockSpec } from './beats'
import { rng } from './noise'

/** What the river is like at one point along a walk. Between two stations everything blends. */
export interface Station {
  x: number
  name: string
  halfWidth: number
  depth: number
  baseSpeed: number
  lanes: [Lane, Lane]
  /** 0..1: how broken the surface is. */
  riffle: number
  /** Height of the rock wall behind the far bank, in metres. */
  cliff: number
}
/** `l` runs along the river and `w` across it, both from the middle to the waterline. */
export interface Island { x: number; n: number; l: number; w: number }
export interface Peak { x: number; z: number; r: number; h: number }

/** A river long enough to walk. `up` and `down` are how far you can go from where you start, in metres. */
export interface Reach {
  up: number
  down: number
  stations: Station[]
  islands: Island[]
  /** Which trout live here: share, and size in inches. */
  fish: { species: SpeciesId; share: number; inches: [number, number] }[]
  land: {
    /** How high the banks stand, and how many metres it takes to get up there. */
    near: { rise: number; run: number }
    far: { rise: number; run: number }
    /** Width of the gravel on your side, and how high gravel reaches before grass takes over. */
    bar: [number, number]
    /** Where the hills start and stop climbing, and how high, on your side and across. */
    hills: { near: [number, number, number]; far: [number, number, number] }
    peaks: Peak[]
    /** A skyline of sharp peaks: bearing in radians (0 = straight across), distance, and scale. */
    tetons?: { yaw: number; dist: number; scale: number }
    /** Raises the tree line and the snow line by this many metres. */
    alpine: number
    /** 0 green, 1 straw. */
    dry: number
    /** How far back distant ground turns to timber. */
    wood: [number, number]
    woods: 'cottonwood' | 'lodgepole'
    /** 0..1: weed beds growing on the bottom. */
    weed: number
    stones: number
  }
  /** Which way the menu looks, in radians. */
  menu: { yaw: number; pitch: number }
}

const st = (x: number, name: string, halfWidth: number, depth: number, baseSpeed: number, a: [number, number, number], b: [number, number, number], riffle = 0, cliff = 0): Station =>
  ({ x, name, halfWidth, depth, baseSpeed, lanes: [{ n: a[0], w: a[1], speed: a[2] }, { n: b[0], w: b[1], speed: b[2] }], riffle, cliff })

const southFork: Reach = {
  up: 330, down: 330,
  stations: [
    st(-345, 'Cliff Hole', 13, 1.85, 0.3, [0, 2.5, 0.85], [8, 3, -0.16], 0.05, 23),
    st(-245, 'Canyon Run', 13.5, 1.45, 0.45, [2, 2.6, 0.95], [-8, 3, -0.1], 0.2, 15),
    st(-155, 'The Braids', 19.5, 0.95, 0.5, [8, 2.8, 0.8], [-7, 4, 0.15], 0.45),
    st(-72, 'Cottonwood Flat', 16, 1.25, 0.4, [4, 2.5, 0.9], [11, 2.4, -0.16], 0.1),
    st(0, 'The Landing', 15.5, 1.15, 0.38, [5.5, 2.2, 0.92], [-4, 3, -0.12], 0.15),
    st(85, 'Cutbank Run', 14, 1.5, 0.42, [2, 2.5, 1], [9, 2.6, -0.18], 0.12),
    st(170, 'Willow Island', 19.5, 0.95, 0.48, [8.5, 2.6, 0.75], [-6, 4, 0.2], 0.4),
    st(250, 'The Long Riffle', 17, 0.78, 0.62, [6, 4.5, 0.6], [13, 1.6, -0.25], 0.85),
    st(345, 'Tailout Bend', 14.5, 1.6, 0.28, [2, 3, 0.7], [9, 3, -0.1], 0, 13),
  ],
  islands: [{ x: -158, n: -9.5, l: 27, w: 4.4 }, { x: -112, n: -9, l: 11, w: 2.6 }, { x: 172, n: -9.5, l: 24, w: 4.2 }],
  fish: [
    { species: 'cutthroat', share: 0.55, inches: [12, 20] },
    { species: 'brown', share: 0.29, inches: [13, 25] },
    { species: 'rainbow', share: 0.16, inches: [12, 21] },
  ],
  land: {
    near: { rise: 0.55, run: 6.5 }, far: { rise: 0.85, run: 1.5 }, bar: [4.4, 0.62],
    hills: { near: [230, 1500, 330], far: [130, 1150, 380] },
    peaks: [{ x: -1750, z: -900, r: 620, h: 330 }],
    alpine: 95, dry: 0.62, wood: [55, 130], woods: 'cottonwood', weed: 0, stones: 1,
  },
  menu: { yaw: -1.2, pitch: -0.03 },
}

const henrysFork: Reach = {
  up: 330, down: 330,
  stations: [
    st(-345, 'Below Box Canyon', 15, 1, 0.55, [4, 2.6, 0.6], [-6, 3, 0.15], 0.6),
    st(-250, 'Last Chance', 17, 0.88, 0.48, [7, 2.4, 0.42], [-2, 2.4, -0.12], 0.3),
    st(-150, 'Upper Meadow', 20, 0.92, 0.36, [10, 2.2, 0.32], [4, 2, -0.12]),
    st(-70, 'Swan Islands', 23, 0.8, 0.36, [11, 2.6, 0.3], [2, 3, 0.1]),
    st(0, 'Ranch Water', 20, 0.95, 0.34, [9, 2, 0.34], [3, 2.2, -0.1]),
    st(90, 'The Long Flat', 21, 0.98, 0.3, [10, 2.2, 0.28], [4, 2.4, -0.08]),
    st(180, 'Bonefish Flat', 23, 0.72, 0.28, [12, 2.4, 0.22], [5, 2.6, -0.06]),
    st(262, 'Millionaire’s Bend', 18, 1.35, 0.3, [6, 2.2, 0.4], [12, 2.4, -0.1]),
    st(345, 'Osborne Run', 17, 1.1, 0.42, [6, 2.6, 0.42], [-3, 3, 0.1], 0.15),
  ],
  islands: [{ x: -78, n: -8, l: 15, w: 3.6 }, { x: -48, n: -11, l: 8, w: 2.4 }],
  fish: [
    { species: 'rainbow', share: 0.86, inches: [14, 24] },
    { species: 'brook', share: 0.09, inches: [8, 13] },
    { species: 'cutthroat', share: 0.05, inches: [12, 18] },
  ],
  land: {
    near: { rise: 0.36, run: 1.1 }, far: { rise: 0.42, run: 0.9 }, bar: [0.35, 0.16],
    hills: { near: [260, 1500, 60], far: [420, 1700, 50] },
    peaks: [], tetons: { yaw: 0.34, dist: 2300, scale: 0.9 },
    alpine: -80, dry: -0.32, wood: [190, 330], woods: 'lodgepole', weed: 1, stones: 0.2,
  },
  menu: { yaw: 0, pitch: -0.005 },
}

/** Scattered boulders. `odds` says how likely one is at each point along the river. */
function boulders(seed: number, r: Reach, count: number, odds: (x: number) => number): RockSpec[] {
  const q = rng(seed), out: RockSpec[] = []
  for (let i = 0; i < 4000 && out.length < count; i++) {
    const x = -r.up - 20 + q() * (r.up + r.down + 40)
    if (q() > odds(x)) continue
    const w = r.stations.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).halfWidth
    const n = -w + 2.2 + q() * (w * 2 - 5.4), s = 0.4 + q() * q() * 0.95
    if (Math.hypot(x, n - w + 1.5) < 5) continue // not where you walk in
    if (out.some((o) => Math.hypot(o.x - x, o.n - n) < o.r + s + 3)) continue
    if (r.islands.some((o) => Math.hypot((o.x - x) / (o.l + 3), (o.n - n) / (o.w + 2)) < 1)) continue
    out.push({ x, n, r: s })
  }
  return out.sort((a, b) => a.x - b.x)
}

export const SNAKE: Beat[] = [
  {
    id: 'southfork', name: 'South Fork of the Snake', time: 'Fall morning', seed: 71,
    blurb: 'Swan Valley, Idaho. Big water under gold cottonwoods, with islands, cliffs and 660 m of bank to walk.',
    halfWidth: 15.5, baseSpeed: 0.38, depth: 1.15, lanes: southFork.stations[4].lanes,
    pools: [{ x: -300, n: 3, r: 9, d: 0.5 }, { x: -92, n: 8, r: 6, d: 0.35 }, { x: 14, n: 1, r: 6, d: 0.35 }, { x: 98, n: 5, r: 7, d: 0.4 }, { x: 318, n: 5, r: 9, d: 0.45 }],
    rocks: boulders(5, southFork, 44, (x) => x < -215 ? 0.9 : x > 300 ? 0.7 : 0.2), lies: [], reach: southFork,
    hatch: 'mahogany', hatchNote: 'Mahogany duns are riding the slow seams.',
    nymph: 'stonefly', nymphNote: 'Big stonefly nymphs are crawling through the riffles.',
    light: {
      sunAz: -112, sunEl: 34, sun: 0xffecd0, sunI: 3.9, sky: 0xa9caec, ground: 0x6a6546, ambI: 1.3,
      zenith: 0x2a66ae, horizon: 0xcfe0e8, fog: 0xa9c2d6, fogSun: 0xffe9c8, fogD: 0.00062,
      mist: 0.22, clouds: 0.34, exposure: 1.2, absorb: [0.27, 0.115, 0.13], scatter: 0x1f504c, aspen: 0.55,
    },
  },
  {
    id: 'henrysfork', name: "Henry's Fork of the Snake", time: 'June afternoon', seed: 83,
    blurb: 'Island Park, Idaho. Wide, clear and slow over weed beds, with the Tetons behind it. Picky rainbows, moose, and 660 m to walk.',
    halfWidth: 20, baseSpeed: 0.34, depth: 0.95, lanes: henrysFork.stations[4].lanes,
    pools: [{ x: -205, n: 8, r: 6, d: 0.3 }, { x: 40, n: 9, r: 6, d: 0.25 }, { x: 265, n: 5, r: 9, d: 0.4 }],
    rocks: boulders(9, henrysFork, 26, (x) => x < -270 ? 1 : x < -200 ? 0.35 : 0.03), lies: [], reach: henrysFork,
    moose: [
      { who: ['cow', 'calf'], x: 2, back: 7, paddles: 0.45 }, { who: ['bull'], x: -52, back: 14, paddles: 0.3 }, { who: ['bull'], x: 26, back: 58, paddles: 0 },
      { who: ['bull'], x: 128, back: 6, paddles: 0.6 }, { who: ['cow', 'cow'], x: -178, back: 12, paddles: 0.35 }, { who: ['cow', 'calf'], x: 246, back: 9, paddles: 0.4 }, { who: ['bull'], x: -300, back: 10, paddles: 0.4 },
    ],
    hatch: 'drake', hatchNote: 'Green drakes are popping up between the weed beds.',
    nymph: 'pheasant', nymphNote: 'Slim mayfly nymphs are swimming up out of the weeds.',
    light: {
      sunAz: 142, sunEl: 41, sun: 0xfff1da, sunI: 4, sky: 0xb2d2f2, ground: 0x5f7046, ambI: 1.4,
      zenith: 0x2461ad, horizon: 0xc4dcec, fog: 0xaac8e0, fogSun: 0xe9eff0, fogD: 0.00032,
      mist: 0, clouds: 0.33, exposure: 1.1, absorb: [0.22, 0.095, 0.115], scatter: 0x2b524d, aspen: 0.12, lift: -0.1,
    },
  },
]
