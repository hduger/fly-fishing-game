export type FlyId = 'adams' | 'olive' | 'caddis' | 'hopper'

export interface FlySpec {
  id: FlyId
  name: string
  size: string
  note: string
  body: number
  hackle: number
  wing: number
  scale: number
}

export const FLIES: FlySpec[] = [
  { id: 'adams', name: 'Parachute Adams', size: '#14', note: 'Passes for most mayflies', body: 0x6b6a66, hackle: 0x7a5536, wing: 0xf4f2ea, scale: 1 },
  { id: 'olive', name: 'Blue-Winged Olive', size: '#18', note: 'Small, for cool mornings', body: 0x6d7a3a, hackle: 0x8a8f94, wing: 0xaab4bd, scale: 0.85 },
  { id: 'caddis', name: 'Elk Hair Caddis', size: '#16', note: 'Evening staple', body: 0x8a6a3c, hackle: 0x9b6433, wing: 0xd8b880, scale: 1 },
  { id: 'hopper', name: 'Foam Hopper', size: '#8', note: 'A big meal by the bank', body: 0xc9a43a, hackle: 0x5b3a1e, wing: 0xc27a3a, scale: 1.55 },
]

/** How convincing a fly is while `hatch` is on the water. */
export const flyMatch = (fly: FlyId, hatch: FlyId) => (fly === hatch ? 1 : fly === 'adams' ? 0.62 : 0.3)
