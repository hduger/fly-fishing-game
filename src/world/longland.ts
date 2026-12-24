import * as THREE from 'three'
import { Noise, clamp, smooth } from './noise'
import { zc, type River } from './river'
import { groundMaterial } from './terrain'

/** Metres from the bank for each row of the ground, close together where you walk and where cliffs rise. */
const OUT = [0.18, 0.4, 0.7, 1.05, 1.5, 2, 2.6, 3.3, 4, 4.7, 5.4, 6.1, 6.8, 7.6, 8.6, 9.8, 11.2, 13, 15.5, 18.5, 22, 26, 31, 37, 44, 52, 61, 71, 82]
const ACROSS = 44, STEP = 0.5, PIECE = 32, FAR = 2600

/** How thickly weed grows on the bottom, 0..1. Long beds, combed downstream, with bare channels between them. */
export const weedAt = (river: River, x: number, n: number) => {
  const k = river.beat.reach?.land.weed ?? 0
  return k && k * smooth(-0.02, 0.3, river.noise.at(x * 0.045 + 31, n * 0.3) + 0.4 * river.noise.at(x * 0.17, n * 0.8 + 9)) * smooth(0.6, 2.4, river.halfWidth(x) - Math.abs(n)) * (1 - 0.8 * river.profile(x).riffle)
}

/**
 * Ground for a river you can walk. A fine strip follows the water from end to end, in pieces that are drawn
 * more coarsely the further off they are, and a coarse sheet either side carries the valley.
 */
export function buildLongLand(river: River) {
  const reach = river.beat.reach!, mat = groundMaterial(river), group = new THREE.Group(), off: (() => void)[] = []
  const lo = -Math.ceil((reach.up + 80) / 16) * 16, hi = Math.ceil((reach.down + 80) / 16) * 16

  const sheet = (xs: number[], rows: number, at: (x: number, w: number, j: number) => [n: number, nb: number, drop: number]) => {
    const pos = new Float32Array(xs.length * rows * 3), where = new Float32Array(pos.length)
    let k = 0
    for (const x of xs) {
      const w = river.halfWidth(x), c = zc(x)
      for (let j = 0; j < rows; j++, k += 3) {
        const [n, nb, drop] = at(x, w, j), z = c + n
        pos[k] = x; pos[k + 1] = river.height(x, z) - drop; pos[k + 2] = z
        where[k] = n; where[k + 1] = nb; where[k + 2] = nb < 0 ? weedAt(river, x, n) : 0
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('where', new THREE.BufferAttribute(where, 3))
    return g
  }
  /** Every row is kept, so pieces drawn at different detail still meet along their edges. */
  const faces = (i0: number, i1: number, rows: number, st: number) => {
    const o: number[] = []
    for (let i = i0; i < i1; i += st) for (let j = 0; j < rows - 1; j++) { const a = i * rows + j, b = a + 1, c = Math.min(i + st, i1) * rows + j, d = c + 1; o.push(a, b, c, b, d, c) }
    return new THREE.BufferAttribute(new Uint32Array(o), 1)
  }
  const part = (src: THREE.BufferGeometry, index: THREE.BufferAttribute) => {
    const g = new THREE.BufferGeometry()
    for (const n of ['position', 'normal', 'where']) g.setAttribute(n, src.attributes[n])
    g.setIndex(index); off.push(() => g.dispose())
    return g
  }
  const piece = (src: THREE.BufferGeometry, index: THREE.BufferAttribute) => {
    const g = part(src, index), box = new THREE.Box3(), v = new THREE.Vector3()
    for (let i = 0; i < index.count; i++) box.expandByPoint(v.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, index.getX(i)))
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true; m.renderOrder = 5
    group.add(m)
    return m
  }

  // --- the strip: river, banks and the first 80 metres back ---
  const xs: number[] = [], rows = OUT.length * 2 + ACROSS + 1
  for (let x = lo; x <= hi; x += STEP) xs.push(x)
  const inner = xs.length - 1, tail: number[] = []
  for (let d = STEP * 1.13, x = hi + d; x < FAR; d *= 1.13, x += d) tail.push(x - hi)
  const line = [...tail.map((t) => lo - t).reverse(), ...xs, ...tail.map((t) => hi + t)], T = tail.length
  const strip = sheet(line, rows, (_x, w, j) => {
    const q = j - OUT.length
    if (q < 0) return [-w - OUT[OUT.length - 1 - j], OUT[OUT.length - 1 - j], 0]
    if (q > ACROSS) return [w + OUT[q - ACROSS - 1], OUT[q - ACROSS - 1], 0]
    const s = Math.sin((q / ACROSS - 0.5) * Math.PI)
    return [w * s, w * (Math.abs(s) - 1), 0]
  })
  strip.setIndex(faces(0, line.length - 1, rows, 1)); strip.computeVertexNormals()
  const pieces: { m: THREE.Mesh; x: number; lod: THREE.BufferGeometry[]; now: number }[] = []
  for (let i = 0; i < inner; i += PIECE) {
    const a = T + i, m = piece(strip, faces(a, a + PIECE, rows, 1)), lod = [m.geometry, ...[2, 4, 16].map((st) => part(strip, faces(a, a + PIECE, rows, st)))]
    for (const g of lod) { g.boundingBox = m.geometry.boundingBox; g.boundingSphere = m.geometry.boundingSphere }
    pieces.push({ m, x: line[a + PIECE / 2], lod, now: 0 })
  }
  if (T) { piece(strip, faces(0, T, rows, 1)); piece(strip, faces(T + inner, line.length - 1, rows, 1)) }

  // --- the valley either side, tucked just under the edge of the strip ---
  const wide: number[] = [], back: number[] = [76]
  for (let x = lo; x <= hi; x += 8) wide.push(x)
  const more: number[] = []
  for (let d = 8.4, t = d; t < FAR; d *= 1.055, t += d) more.push(t)
  const cols = [...more.map((t) => lo - t).reverse(), ...wide, ...more.map((t) => hi + t)]
  for (let d = 5; back[back.length - 1] < FAR; d *= 1.055) back.push(back[back.length - 1] + d)
  for (const side of [-1, 1]) {
    const g = sheet(cols, back.length, (_x, w, j) => { const q = side < 0 ? back.length - 1 - j : j; return [side * (w + back[q]), back[q], back[q] < 82 ? 0.7 : 0] })
    g.setIndex(faces(0, cols.length - 1, back.length, 1)); g.computeVertexNormals()
    const cut = 24
    for (let i = 0; i < cols.length - 1; i += cut) piece(g, faces(i, Math.min(cols.length - 1, i + cut), back.length, 1))
    off.push(() => g.dispose())
  }
  if (reach.land.tetons) {
    const g = tetons(reach.land.tetons, river.beat.seed)
    piece(g, g.index as THREE.BufferAttribute); off.push(() => g.dispose())
  }
  off.push(() => strip.dispose(), () => mat.dispose())

  let ground = 1, eye = NaN
  const refresh = (x: number) => {
    eye = x
    for (const p of pieces) {
      const d = Math.abs(p.x - x), l = clamp((d < 26 ? 0 : d < 56 ? 1 : d < 130 ? 2 : 3) + ground - 1, 0, 3)
      if (l !== p.now) { p.now = l; p.m.geometry = p.lod[l] }
    }
  }
  return {
    group,
    follow(x: number) { if (!(Math.abs(x - eye) < 4)) refresh(x) },
    detail(step: 1 | 2) { ground = step; refresh(Number.isNaN(eye) ? 0 : eye) },
    dispose() { off.forEach((f) => f()) },
  }
}

/** The Tetons from the Idaho side: Moran off to the left, then Owen, the Grand, Middle and South. Nearer and taller than life. */
function tetons(t: { yaw: number; dist: number; scale: number }, seed: number) {
  const N = new Noise(seed + 5), W = 420, D = 48, wide = 2300, deep = 700
  // each summit: place along the skyline, height, and how steeply it falls away to the left and right
  const P: [u: number, h: number, l: number, r: number][] = [[-650, 188, 0.8, 0.6], [-535, 246, 0.95, 0.35], [-500, 250, 0.35, 1.05], [-345, 186, 0.7, 0.8], [-262, 205, 0.75, 0.9], [-88, 268, 1.05, 1.2], [0, 335, 1.7, 1.25], [84, 262, 1.1, 1.05], [168, 246, 1, 0.85], [246, 208, 0.8, 0.8], [330, 182, 0.6, 0.7], [430, 196, 0.7, 0.55], [600, 158, 0.4, 0.4]]
  const crest = (u: number) => {
    let h = 132 + 26 * N.at(u * 0.011, 2)
    for (const [pu, ph, l, r] of P) h = Math.max(h, ph - Math.abs(u - pu) * (u < pu ? l : r))
    return h + 15 * (N.ridged(u * 0.021, 8, 4) - 0.45) + 5 * N.at(u * 0.11, 3)
  }
  const pos = new Float32Array((W + 1) * (D + 1) * 3), where = new Float32Array(pos.length), idx: number[] = []
  const cx = Math.sin(t.yaw) * t.dist, cz = -Math.cos(t.yaw) * t.dist, ux = Math.cos(t.yaw), uz = Math.sin(t.yaw)
  let k = 0
  for (let i = 0; i <= W; i++) for (let j = 0; j <= D; j++, k += 3) {
    const u = (i / W - 0.5) * wide, v = (j / D - 0.5) * deep // v grows away from you
    const spur = N.at(u * 0.02 + 3, v * 0.006), edge = smooth(wide / 2, wide / 2 - 420, Math.abs(u)) * smooth(deep / 2, deep / 2 - 90, Math.abs(v))
    // spurs and gullies run down from the crest toward you
    const fall = Math.pow(clamp(1 - Math.abs(v + 20 * spur) / (deep * 0.5)), 1.15), down = 1 - fall
    const h = (crest(u + 55 * down * spur) * fall + 58 * (N.ridged(u * 0.012 + 4, v * 0.004, 4) - 0.5) * smooth(0.02, 0.35, down) * fall + 14 * (N.ridged(u * 0.035, v * 0.02, 3) - 0.5) * down) * edge * t.scale
    pos[k] = cx + ux * u + Math.sin(t.yaw) * v; pos[k + 1] = h - 25 * (1 - edge) + 4; pos[k + 2] = cz + uz * u - Math.cos(t.yaw) * v
    where[k] = -2000; where[k + 1] = 2000
    if (i < W && j < D) { const a = i * (D + 1) + j, b = a + 1, c = a + D + 1, d = c + 1; idx.push(a, c, b, b, c, d) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('where', new THREE.BufferAttribute(where, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1))
  g.computeVertexNormals()
  return g
}
