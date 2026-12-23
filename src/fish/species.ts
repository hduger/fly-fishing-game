export type SpeciesId = 'brown' | 'rainbow' | 'cutthroat' | 'brook'

export interface Species { id: SpeciesId; name: string; latin: string; fight: number; jumps: number; wary: number }

export const SPECIES: Record<SpeciesId, Species> = {
  brown: { id: 'brown', name: 'Brown trout', latin: 'Salmo trutta', fight: 1.05, jumps: 0.25, wary: 0.8 },
  rainbow: { id: 'rainbow', name: 'Rainbow trout', latin: 'Oncorhynchus mykiss', fight: 1.15, jumps: 0.75, wary: 0.5 },
  cutthroat: { id: 'cutthroat', name: 'Cutthroat trout', latin: 'Oncorhynchus clarkii', fight: 0.85, jumps: 0.2, wary: 0.3 },
  brook: { id: 'brook', name: 'Brook trout', latin: 'Salvelinus fontinalis', fight: 0.8, jumps: 0.3, wary: 0.35 },
}

/** Standard length-to-weight estimate for a healthy trout. */
export const weightLb = (inches: number) => inches ** 3 / 2750
