import * as THREE from 'three'
import { unpackMaps } from './bake'
import { U } from './env'

// Photo-scanned stone from Poly Haven (CC0), packed by tools/pack_textures.py.
const SETS = [
  { colour: U.tStone, maps: U.tStoneM, files: [new URL('../textures/pebbles.webp', import.meta.url), new URL('../textures/pebbles_maps.webp', import.meta.url)] },
  { colour: U.tRock, maps: U.tRockM, files: [new URL('../textures/boulder.webp', import.meta.url), new URL('../textures/boulder_maps.webp', import.meta.url)] },
  { colour: U.tMoss, maps: U.tMossM, files: [new URL('../textures/moss.webp', import.meta.url), new URL('../textures/moss_maps.webp', import.meta.url)] },
]

const picture = async (url: URL) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} for ${url}`)
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

let job: Promise<void> | null = null
/** True once they are ready to draw. */
export let photos = false
/**
 * Fetches the photographs once, while the game is already running on the stone it paints for itself.
 * If they never arrive, it simply goes on looking that way.
 */
export const loadPhotos = (r: THREE.WebGLRenderer, ready: () => void, each?: (share: number) => void) => (job ??= fetchAll(r, ready, each))

async function fetchAll(r: THREE.WebGLRenderer, ready: () => void, each?: (share: number) => void) {
  let n = 0
  const one = async (url: URL) => { const p = await picture(url); each?.(++n / (SETS.length * 2)); return p }
  try {
    const all = await Promise.all(SETS.map((s) => Promise.all(s.files.map(one))))
    all.forEach(([colour, sheet], i) => {
      const t = new THREE.Texture(colour)
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true
      r.initTexture(t)
      SETS[i].colour.value = t; SETS[i].maps.value = unpackMaps(r, sheet)
      colour.close(); sheet.close()
    })
    photos = true
    ready()
  } catch (e) { console.warn('Playing without the photographed stone.', e) }
}
