export type FlyId = 'adams' | 'olive' | 'caddis' | 'hopper' | 'mahogany' | 'drake' | 'hares' | 'pheasant' | 'larva' | 'stonefly'

export interface FlySpec {
  id: FlyId
  name: string
  size: string
  note: string
  body: number
  hackle: number
  wing: number
  scale: number
  /** Nymphs only: how fast it sinks, m/s. */
  sink?: number
}

export const FLIES: FlySpec[] = [
  { id: 'adams', name: 'Parachute Adams', size: '#14', note: 'Passes for most mayflies', body: 0x6b6a66, hackle: 0x7a5536, wing: 0xf4f2ea, scale: 1 },
  { id: 'olive', name: 'Blue-Winged Olive', size: '#18', note: 'Small, for cool mornings', body: 0x6d7a3a, hackle: 0x8a8f94, wing: 0xaab4bd, scale: 0.85 },
  { id: 'caddis', name: 'Elk Hair Caddis', size: '#16', note: 'Evening staple', body: 0x8a6a3c, hackle: 0x9b6433, wing: 0xd8b880, scale: 1 },
  { id: 'hopper', name: 'Foam Hopper', size: '#8', note: 'A big meal by the bank', body: 0xc9a43a, hackle: 0x5b3a1e, wing: 0xc27a3a, scale: 1.55 },
  { id: 'mahogany', name: 'Mahogany Dun', size: '#16', note: 'Fall mayfly, for slow seams', body: 0x5a2c1c, hackle: 0x6e4a34, wing: 0x8d98a2, scale: 0.95 },
  { id: 'drake', name: 'Green Drake', size: '#10', note: 'The big mayfly of early summer', body: 0x7d8a2e, hackle: 0x4c4a26, wing: 0x59626a, scale: 1.35 },
  { id: 'hares', name: "Hare's Ear", size: '#14', note: 'Looks like most things on the bottom', body: 0x8b7350, hackle: 0x5a4630, wing: 0x3d3226, scale: 1.05, sink: 0.36 },
  { id: 'pheasant', name: 'Pheasant Tail', size: '#16', note: 'A slim mayfly nymph. Light, so give it time', body: 0x6a3a1e, hackle: 0x8a5a34, wing: 0x2c211a, scale: 0.9, sink: 0.31 },
  { id: 'larva', name: 'Caddis Larva', size: '#14', note: 'Green grub that lives under the stones', body: 0x6f8a3a, hackle: 0x3a2c1c, wing: 0x2a2018, scale: 1.05, sink: 0.4 },
  { id: 'stonefly', name: 'Golden Stonefly', size: '#8', note: 'Big and heavy. Gets down fast', body: 0xb58a34, hackle: 0x5c4018, wing: 0x4a3214, scale: 1.5, sink: 0.5 },
]

export const flySpec = (id: FlyId) => FLIES.find((f) => f.id === id)!
export const isNymph = (id: FlyId) => flySpec(id).sink !== undefined
/** Tied like a mayfly: an upright wing, and hackle that lies flat. */
export const isMayfly = (id: FlyId) => id === 'adams' || id === 'olive' || id === 'mahogany' || id === 'drake'
/** The two boxes, in key order. */
export const DRY = FLIES.filter((f) => f.sink === undefined), NYMPHS = FLIES.filter((f) => f.sink !== undefined)

/** How convincing a fly is, given what the trout are eating on top and underneath. */
export const flyMatch = (fly: FlyId, food: { hatch: FlyId; nymph: FlyId }) =>
  fly === food.hatch || fly === food.nymph ? 1 : fly === 'adams' || fly === 'hares' ? 0.62 : 0.3
