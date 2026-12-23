import * as THREE from 'three'
import { clamp, lerp } from '../world/noise'

export type V3 = [number, number, number]
/** A rounded cone of flesh hung on a bone. `k` is how softly it melts into its neighbours, `sz` squashes it sideways. */
export interface Blob { a: V3; b: V3; ra: number; rb: number; bone: number; k: number; sz: number }

const dist = (q: Blob, x: number, y: number, z: number) => {
  const bx = q.b[0] - q.a[0], by = q.b[1] - q.a[1], bz = (q.b[2] - q.a[2]) / q.sz
  const px = x - q.a[0], py = y - q.a[1], pz = (z - q.a[2]) / q.sz
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1))
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - lerp(q.ra, q.rb, h)) * Math.min(1, q.sz) // hypot is several times slower
}

/** Signed distance to the whole animal: everything in `add` melted together, less everything in `cut`. */
export class Flesh {
  constructor(readonly add: Blob[], private cut: Blob[] = []) {}
  at(x: number, y: number, z: number) {
    let d = 9
    for (const q of this.add) {
      const e = dist(q, x, y, z)
      if (e > d + q.k) continue
      const h = clamp(0.5 + (0.5 * (d - e)) / q.k)
      d = lerp(d, e, h) - q.k * h * (1 - h)
    }
    for (const q of this.cut) { const e = -dist(q, x, y, z), h = clamp(0.5 - (0.5 * (d - e)) / q.k); d = lerp(d, e, h) + q.k * h * (1 - h) }
    return d
  }
  normal(p: THREE.Vector3, out: THREE.Vector3, e = 0.004) {
    return out.set(this.at(p.x + e, p.y, p.z) - this.at(p.x - e, p.y, p.z), this.at(p.x, p.y + e, p.z) - this.at(p.x, p.y - e, p.z), this.at(p.x, p.y, p.z + e) - this.at(p.x, p.y, p.z - e)).normalize()
  }
  /** Where a ray from outside first meets the skin. Used to seat eyes, noses and claws. */
  hit(from: V3, to: V3) {
    const p = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(p).normalize()
    for (let i = 0; i < 80; i++) { const s = this.at(p.x, p.y, p.z); if (s < 5e-4) break; p.addScaledVector(d, s * 0.8) }
    return p
  }
  /** Bone influence at a point, from whichever blobs are nearest. */
  weights(p: THREE.Vector3, soft: number) {
    const ds = this.add.map((q) => dist(q, p.x, p.y, p.z)), m = Math.min(...ds), w = new Map<number, number>()
    this.add.forEach((q, i) => { const v = Math.exp(-(ds[i] - m) / soft); if (v > 0.02) w.set(q.bone, (w.get(q.bone) ?? 0) + v) })
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, b) => a + b[1], 0)
    return top.map(([b, v]) => [b, v / s] as const)
  }
}

/** Surface nets: one vertex per cell the skin passes through, then pulled exactly onto it. */
export function skin(f: Flesh, lo: V3, hi: V3, step: number) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / step) + 1), [nx, ny, nz] = n
  const v = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const B = 4, far = step * B * 1.15 // skip whole blocks that are nowhere near the skin
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
    const m = (B - 1) / 2, d = f.at(lo[0] + (I + m) * step, lo[1] + (J + m) * step, lo[2] + (K + m) * step), near = Math.abs(d) < far
    for (let k = K; k < Math.min(nz, K + B); k++) for (let j = J; j < Math.min(ny, J + B); j++) for (let i = I; i < Math.min(nx, I + B); i++) v[at(i, j, k)] = near ? f.at(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step) : d
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), pts: THREE.Vector3[] = [], idx: number[] = []
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0, y = 0, z = 0, c = 0
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, b = e & 1, d = (e >> 1) & 1
      const p = ax === 0 ? [0, b, d] : ax === 1 ? [b, 0, d] : [b, d, 0], q = p.slice(); q[ax] = 1
      const s = v[at(i + p[0], j + p[1], k + p[2])], t = v[at(i + q[0], j + q[1], k + q[2])]
      if (s < 0 === t < 0) continue
      const u = s / (s - t)
      x += p[0] + (q[0] - p[0]) * u; y += p[1] + (q[1] - p[1]) * u; z += p[2] + (q[2] - p[2]) * u; c++
    }
    if (c) { id[at(i, j, k)] = pts.length; pts.push(new THREE.Vector3(lo[0] + (i + x / c) * step, lo[1] + (j + y / c) * step, lo[2] + (k + z / c) * step)) }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d) }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = v[at(i, j, k)] < 0
    if (s !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s)
    if (s !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s)
    if (s !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s)
  }
  const nor = pts.map(() => new THREE.Vector3())
  pts.forEach((p, i) => { f.normal(p, nor[i]); for (let r = 0; r < 2; r++) { p.addScaledVector(nor[i], -clamp(f.at(p.x, p.y, p.z), -step * 0.5, step * 0.5)) } f.normal(p, nor[i]) })
  return { pts, nor, idx }
}
