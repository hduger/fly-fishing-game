import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CANOPY_GLSL, ENV_GLSL, U, patch } from '../render/env'
import { Noise, clamp, rng, smooth } from './noise'

/*
 * Trees, brush and grass: how each is built, painted and lit. Where they grow is decided elsewhere.
 *
 * Every leaf knows how much sky it can see and which way the open sky lies (worked out once, by looking
 * through the crown), and the full models and the far-off pictures are lit from that by the same few lines.
 */

type Ctx = CanvasRenderingContext2D
type V3 = THREE.Vector3
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const once = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()) }

function paint(w: number, h: number, draw: (c: Ctx) => void) {
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  const c = cv.getContext('2d', { willReadFrequently: true })!
  draw(c)
  return c
}

const CUT = 0.42
/**
 * A cut-out texture that keeps its cover as it shrinks. Ordinary smaller copies average the gaps into the
 * leaves, so far-off foliage either thins to nothing or clots; here each copy is adjusted to let the same
 * share of light through as the full picture. Gaps are filled with nearby leaf colour, so edges never go dark.
 */
function cutout(w: number, h: number, draw: (c: Ctx) => void) {
  const src = paint(w, h, draw).getImageData(0, 0, w, h).data
  interface Lv { w: number; h: number; p: Float32Array }
  const p0 = new Float32Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4, a = src[i + 3] / 255
    for (let k = 0; k < 3; k++) { const v = src[i + k] / 255; p0[o + k] = v * v * a }
    p0[o + 3] = a
  }
  const lv: Lv[] = [{ w, h, p: p0 }]
  for (let l = lv[0]; l.w > 1 || l.h > 1;) {
    const nw = Math.max(1, l.w >> 1), nh = Math.max(1, l.h >> 1), p = new Float32Array(nw * nh * 4)
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let k = 0; k < 4; k++) {
      const x0 = Math.min(l.w - 1, x * 2), x1 = Math.min(l.w - 1, x * 2 + 1), y0 = Math.min(l.h - 1, y * 2) * l.w, y1 = Math.min(l.h - 1, y * 2 + 1) * l.w
      p[(y * nw + x) * 4 + k] = (l.p[(y0 + x0) * 4 + k] + l.p[(y0 + x1) * 4 + k] + l.p[(y1 + x0) * 4 + k] + l.p[(y1 + x1) * 4 + k]) / 4
    }
    l = { w: nw, h: nh, p }; lv.push(l)
  }
  let n = 0
  for (let i = 3; i < p0.length; i += 4) if (p0[i] > CUT) n++
  const cover = n / (w * h)
  const out: { data: Uint8Array; width: number; height: number }[] = new Array(lv.length)
  let below: { w: number; h: number; c: Float32Array } | null = null
  for (let q = lv.length - 1; q >= 0; q--) {
    const { w: lw, h: lh, p } = lv[q], c = new Float32Array(lw * lh * 3), data = new Uint8Array(lw * lh * 4)
    let s = 1
    if (q) {
      const hist = new Uint32Array(257)
      for (let i = 3; i < p.length; i += 4) hist[Math.round(p[i] * 256)]++
      let k = 256
      for (let sum = 0; k > 8; k--) { sum += hist[k]; if (sum >= cover * lw * lh) break }
      s = clamp(CUT / (k / 256), 1, 5)
    }
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const i = (y * lw + x) * 4, o = (y * lw + x) * 3, a = p[i + 3], t = Math.min(1, a * 6)
      const b: number = below ? (Math.min(below.h - 1, y >> 1) * below.w + Math.min(below.w - 1, x >> 1)) * 3 : 0
      for (let k = 0; k < 3; k++) {
        c[o + k] = (a > 1e-4 ? (p[i + k] / a) * t : 0) + (below ? below.c[b + k] * (1 - t) : 0)
        data[i + k] = Math.sqrt(c[o + k]) * 255
      }
      data[i + 3] = Math.min(1, a * s) * 255
    }
    out[q] = { data, width: lw, height: lh }
    below = { w: lw, h: lh, c }
  }
  const t = new THREE.DataTexture(out[0].data, w, h)
  t.mipmaps = out as unknown as THREE.DataTexture['mipmaps']
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.anisotropy = 4; t.needsUpdate = true
  return t
}

/** One flat spruce bough: the twig runs along +x, with side shoots that branch again before the needles. */
export const firTexture = once(() => {
  const r = rng(5), W = 1024, H = 512, M = H / 2
  return cutout(W, H, (c) => {
    c.lineCap = 'round'
    const shoot = (x: number, y: number, a: number, len: number, dark: number, sub: boolean) => {
      const bow = (r() - 0.5) * 0.5
      for (let s = 0; s < len; s += 2.1) {
        const t = s / len, b = a + bow * t
        x += Math.cos(b) * 2.1; y += Math.sin(b) * 2.1
        const l = (7 + r() * 5) * (1 - 0.4 * t)
        for (const sg of [-1, 1]) {
          const n = b + sg * (0.55 + r() * 0.5), g = (52 + r() * 38 + 34 * t) * dark, warm = r() < 0.06 ? 1.5 : 1
          c.strokeStyle = `rgb(${g * 0.8 * warm | 0},${g * 1.04 | 0},${g * (0.64 + r() * 0.16) | 0})`
          c.lineWidth = 1.5 + r() * 0.7
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(n) * l, y + Math.sin(n) * l); c.stroke()
        }
        if (sub && s > 9 && r() < 0.2) shoot(x, y, b + (r() < 0.5 ? -1 : 1) * (0.55 + r() * 0.35), (18 + r() * 34) * (1.1 - t), dark * (0.94 + r() * 0.1), false)
      }
    }
    // a shaded layer first and a brighter one over it, so the bough has a thickness
    for (const dark of [0.62, 1]) for (let i = 0, n = dark < 1 ? 30 : 36; i < n; i++) {
      const t = (i + r() * 0.8) / n, x = 6 + t * 940, sg = i % 2 ? 1 : -1
      const l = M * 1.02 * (0.42 + 0.58 * smooth(0, 0.2, t)) * Math.pow(1 - t, 0.62) * (0.4 + r() * 0.66)
      shoot(x, M + Math.sin(t * 5) * 5, sg * (1.02 - 0.42 * t + (r() - 0.5) * 0.24), Math.max(16, l), dark, true)
    }
    shoot(8, M, 0.01, 985, 1, false)
    c.strokeStyle = 'rgba(58,46,34,.8)'
    for (let i = 0; i < 20; i++) { c.lineWidth = 5 * (1 - i / 22); c.beginPath(); c.moveTo(i * 36, M + Math.sin((i / 26) * 5) * 5); c.lineTo(i * 36 + 37, M + Math.sin(((i + 1) / 26) * 5) * 5); c.stroke() }
  })
})

/** Leaves the size of leaves: a spray of cottonwood or aspen about a metre across. Pale, to be tinted. */
export const leafTexture = once(() => {
  const r = rng(9), S = 512
  return cutout(S, S, (c) => {
    const tips: [number, number, number][] = []
    c.lineCap = 'round'; c.strokeStyle = '#6d5f4a'
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i / 8 - 0.5) * 3.5 + (r() - 0.5) * 0.3, l = 130 + r() * 105
      let x = S / 2, y = S * 0.6, b = a
      c.lineWidth = 3
      for (let k = 0; k < 9; k++) {
        const nx = x + (Math.cos(b) * l) / 9, ny = y + (Math.sin(b) * l) / 9
        c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke(); c.lineWidth *= 0.86
        x = nx; y = ny; b += (r() - 0.5) * 0.34
        tips.push([x, y, 0.45 + k / 14])
      }
    }
    const leaf = (x: number, y: number, s: number, v: number) => {
      c.save(); c.translate(x, y); c.rotate(r() * 6.283); c.scale(0.55 + r() * 0.45, 1) // seen from all angles
      const hue = r(), k = 255 * v
      c.fillStyle = `rgb(${k * (0.9 + 0.1 * hue) | 0},${k * (0.84 + 0.16 * r()) | 0},${k * (0.7 + 0.3 * hue) | 0})`
      c.beginPath(); c.moveTo(0, -s); c.bezierCurveTo(s * 0.45, -s * 0.6, s * 0.95, -s * 0.05, s * 0.62, s * 0.52); c.quadraticCurveTo(s * 0.3, s * 0.8, 0, s * 0.72)
      c.quadraticCurveTo(-s * 0.3, s * 0.8, -s * 0.62, s * 0.52); c.bezierCurveTo(-s * 0.95, -s * 0.05, -s * 0.45, -s * 0.6, 0, -s); c.fill()
      c.strokeStyle = 'rgba(90,76,40,.45)'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(0, -s * 0.8); c.lineTo(0, s); c.stroke()
      c.restore()
    }
    for (const dark of [0.56, 0.98]) for (let i = 0; i < 300; i++) {
      const [x, y, d] = tips[Math.floor(r() * tips.length)], q = 34 * Math.sqrt(r()), a = r() * 6.283
      const px = x + Math.cos(a) * q, py = y + Math.sin(a) * q
      if (px < 12 || py < 12 || px > S - 12 || py > S - 12 || r() > d + 0.35) continue
      leaf(px, py, 9 + r() * 5, dark * (0.74 + r() * 0.26))
    }
  })
})

/** Willow and dogwood: thin twigs crossing every way, crowded with small narrow leaves. */
const wandTexture = once(() => {
  const r = rng(21), S = 512
  return cutout(S, S, (c) => {
    c.lineCap = 'round'
    for (const dark of [0.56, 0.78, 1]) {
      const at: [number, number, number][] = []
      for (let i = 0; i < 13; i++) {
        let x = S / 2 + (r() - 0.5) * 230, y = S / 2 + (r() - 0.5) * 230, a = r() * 6.283
        for (let k = 0, n = 7 + Math.floor(r() * 9); k < n; k++) {
          const nx = x + Math.cos(a) * 13, ny = y + Math.sin(a) * 13
          c.strokeStyle = `rgb(${156 * dark | 0},${112 * dark | 0},${86 * dark | 0})`; c.lineWidth = 2.4 - k * 0.1; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke()
          x = nx; y = ny; a += (r() - 0.5) * 0.4; at.push([x, y, a])
        }
      }
      for (let i = 0; i < 250; i++) {
        const [x, y, a] = at[Math.floor(r() * at.length)], l = 14 + r() * 13, w = l * (0.17 + r() * 0.13), v = 255 * dark * (0.68 + r() * 0.32)
        if (x < 34 || y < 34 || x > S - 34 || y > S - 34) continue
        c.save(); c.translate(x, y); c.rotate(a + (r() - 0.5) * 3)
        c.fillStyle = `rgb(${v | 0},${v * (0.86 + r() * 0.14) | 0},${v * (0.74 + r() * 0.24) | 0})`
        c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(l * 0.4, -w * 1.5, l, 0); c.quadraticCurveTo(l * 0.4, w * 1.5, 0, 0); c.fill()
        c.restore()
      }
    }
  })
})

export type BarkKind = 'fir' | 'pine' | 'cottonwood' | 'aspen'
const barks = new Map<BarkKind, THREE.Texture>()
export function barkTexture(kind: BarkKind) {
  const hit = barks.get(kind)
  if (hit) return hit
  const r = rng(kind.length * 7 + 3), W = 256, H = 512, N = new Noise(kind.length)
  const c = paint(W, H, (c) => {
    c.fillStyle = { fir: '#5a4d42', pine: '#6e5a49', cottonwood: '#85796a', aspen: '#d3d0c0' }[kind]; c.fillRect(0, 0, W, H)
    const wrap = (f: (dx: number, dy: number) => void) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) f(dx, dy) }
    if (kind === 'aspen') {
      for (let i = 0; i < 1400; i++) { const v = r() < 0.5 ? '120,124,100' : '244,242,230'; c.fillStyle = `rgba(${v},.09)`; c.fillRect(r() * W, r() * H, 14 + r() * 50, 1 + r() * 3) }
      for (let i = 0; i < 30; i++) { const x = r() * W, y = r() * H, w = 5 + r() * 30, a = 0.3 + r() * 0.4; wrap((dx, dy) => { c.fillStyle = `rgba(38,34,30,${a})`; c.beginPath(); c.ellipse(x + dx, y + dy, w, 1 + r() * 1.6, 0, 0, 7); c.fill() }) }
      for (let i = 0; i < 7; i++) { // scars where branches fell, like eyes
        const x = r() * W, y = r() * H, s = 6 + r() * 8
        wrap((dx, dy) => { c.fillStyle = 'rgba(26,23,20,.88)'; c.beginPath(); c.ellipse(x + dx, y + dy, s, s * 0.62, 0, 0, 7); c.fill(); c.strokeStyle = 'rgba(40,36,30,.6)'; c.lineWidth = 2.5; c.beginPath(); c.arc(x + dx, y + dy + s * 0.9, s * 2.2, 3.7, 5.7); c.stroke() })
      }
    } else {
      // ridged plates: cottonwood deeply furrowed, conifers scaly
      const id = c.getImageData(0, 0, W, H), d = id.data, tall = kind === 'cottonwood' ? 0.016 : 0.045
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const a = (x / W) * 6.283, u = Math.cos(a) * 2.4, w = Math.sin(a) * 2.4, yy = Math.min(y, H - y) * tall
        const f = Math.abs(N.at(u * 2 + yy * 0.3, w * 2 + yy)) + 0.5 * Math.abs(N.at(u * 5 + 7, w * 5 + yy * 2.6)), k = (0.42 + 0.72 * smooth(0.02, 0.42, f)) * (0.88 + 0.24 * r())
        const i = (y * W + x) * 4
        for (let q = 0; q < 3; q++) d[i + q] *= k
      }
      c.putImageData(id, 0, 0)
      if (kind === 'fir') for (let i = 0; i < 50; i++) { c.fillStyle = 'rgba(150,158,120,.16)'; c.beginPath(); c.ellipse(r() * W, r() * H, 4 + r() * 12, 3 + r() * 9, 0, 0, 7); c.fill() }
    }
  })
  const t = new THREE.CanvasTexture(c.canvas)
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8
  barks.set(kind, t)
  return t
}

// ---------- geometry ----------

/** Cards gathered as they are made, with a shared tone per card. */
class Cards {
  p: number[] = []; uv: number[] = []; tone: number[] = []; idx: number[] = []; area: number[] = []
  /** A strip of quads through `mid`, `wide` across at each station, u running along it. */
  strip(mid: V3[], across: V3, wide: (t: number) => number, tone: number, uv: [number, number, number, number], fold = 0) {
    const n = mid.length - 1, base = this.p.length / 3, len = mid[0].distanceTo(mid[n]), cols = fold ? 3 : 2
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = wide(t) / 2, m = mid[i]
      for (let k = 0; k < cols; k++) {
        const s = (k / (cols - 1)) * 2 - 1
        this.p.push(m.x + across.x * s * w, m.y + across.y * s * w - fold * Math.abs(s) * w, m.z + across.z * s * w)
        this.uv.push(uv[0] + (uv[2] - uv[0]) * t, uv[1] + (uv[3] - uv[1]) * (s * 0.5 + 0.5))
        this.tone.push(tone); this.area.push((len * wide(0.4)) / ((n + 1) * cols))
      }
      if (i < n) for (let k = 0; k < cols - 1; k++) { const a = base + i * cols + k, b = a + cols; this.idx.push(a, b, a + 1, a + 1, b, b + 1) }
    }
  }
  quad(c: V3, a: V3, b: V3, tone: number, flip: boolean) {
    const base = this.p.length / 3, u = flip ? 1 : 0
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      this.p.push(c.x + a.x * i + b.x * j, c.y + a.y * i + b.y * j, c.z + a.z * i + b.z * j)
      this.uv.push(i < 0 ? u : 1 - u, j < 0 ? 0 : 1); this.tone.push(tone); this.area.push(a.length() * b.length())
    }
    this.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
  }

  /**
   * Works out, for every corner, how open it is to the sky and which way. The crown is boiled down to a grid
   * of how much leaf fills each cell, and each corner looks out through it in all directions.
   */
  finish(dense: number, cell: number, ground = true) {
    const { p } = this, n = p.length / 3, box = new THREE.Box3().setFromArray(p), o = box.min, sz = box.getSize(v3())
    const nx = Math.ceil(sz.x / cell) + 1, ny = Math.ceil(sz.y / cell) + 1, nz = Math.ceil(sz.z / cell) + 1, g = new Float32Array(nx * ny * nz)
    const at = (x: number, y: number, z: number) => {
      const i = Math.floor((x - o.x) / cell), j = Math.floor((y - o.y) / cell), k = Math.floor((z - o.z) / cell)
      return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i
    }
    for (let i = 0; i < n; i++) g[at(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])] += (this.area[i] * dense) / (cell * cell)
    const dirs: V3[] = []
    for (let i = 0; i < 22; i++) { const y = 1 - ((i + 0.5) / 22) * 1.75, a = i * 2.39996, s = Math.sqrt(Math.max(0, 1 - y * y)); dirs.push(v3(Math.cos(a) * s, y, Math.sin(a) * s)) }
    const nor = new Float32Array(n * 3), col = new Float32Array(n * 3), b = v3()
    let most = 0
    for (let i = 0; i < n; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]
      let sum = 0, all = 0; b.set(0, 0, 0)
      for (const d of dirs) {
        let k = 0
        for (let s = 1; s < 16 && k < 4; s++) { const q = at(x + d.x * s * cell, y + d.y * s * cell, z + d.z * s * cell); if (q < 0) break; k += g[q] }
        const open = Math.exp(-k), w = d.y > 0 ? 1 : ground ? 0.35 : 0.7
        sum += open * w; all += w; b.addScaledVector(d, open)
      }
      b.y += 0.6; b.normalize().toArray(nor, i * 3)
      col[i * 3] = this.tone[i]; col[i * 3 + 1] = sum / all; col[i * 3 + 2] = 1
      most = Math.max(most, sum / all)
    }
    for (let i = 0; i < n; i++) col[i * 3 + 1] = Math.min(1, col[i * 3 + 1] / (most * 0.92))
    const f = new THREE.BufferGeometry()
    f.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    f.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    /** Tone, openness to the sky, and 1 for leaf or 0 for wood. */
    f.setAttribute('lit', new THREE.BufferAttribute(col, 3))
    f.setIndex(this.idx)
    return f
  }
}

/** A tapering limb through the points given. */
function limb(path: V3[], r0: number, r1: number, sides: number, rep = 1) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], T = v3(), A = v3(), B = v3()
  let run = 0
  path.forEach((q, i) => {
    T.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)]).normalize()
    A.set(0, 0, 1).addScaledVector(T, -T.z).normalize(); B.crossVectors(T, A)
    const t = i / (path.length - 1), rad = r0 + (r1 - r0) * Math.pow(t, 0.72)
    if (i) run += q.distanceTo(path[i - 1])
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * 6.283, c = Math.cos(a), s = Math.sin(a), nx = A.x * c + B.x * s, ny = A.y * c + B.y * s, nz = A.z * c + B.z * s
      pos.push(q.x + nx * rad, q.y + ny * rad, q.z + nz * rad); nor.push(nx, ny, nz); uv.push((j / sides) * rep, run / 2.4)
      if (i && j < sides) { const e = (i - 1) * (sides + 1) + j, f = e + sides + 1; idx.push(e, e + 1, f, e + 1, f + 1, f) }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  return g
}

export interface TreeGeo { leaf: THREE.BufferGeometry; trunk: THREE.BufferGeometry; h: number; w: number; broad: boolean; bark: BarkKind }
const grown = new Map<string, TreeGeo>()
const keep = (key: string, f: () => TreeGeo) => { let t = grown.get(key); if (!t) grown.set(key, (t = f())); return t }

/** Spruce or pine. `bare` is how far up the trunk the live branches start; `rag` how uneven the crown is. */
export const conifer = (seed: number, h: number, spread: number, bare = 0.06, rag = 0.3, bark: BarkKind = 'fir') => keep(`c${[seed, h, spread, bare, rag]}`, () => {
  const r = rng(seed), N = new Noise(seed + 40), k = new Cards(), up = v3(0, 1, 0)
  const lean = (r() - 0.5) * 0.25, axis = (y: number) => v3(lean * Math.pow(y / h, 2) * 0.8, y, 0.05 * Math.sin(y * 0.7 + seed))
  let turn = r() * 6
  for (let y = h * bare; y < h * 0.992;) {
    const t = y / h, live = (t - bare) / (1 - bare)
    turn += 2.39996 + (r() - 0.5) * 0.5
    const bulge = 1 + rag * 1.3 * N.at(Math.cos(turn) * 1.6 + y * 0.45, Math.sin(turn) * 1.6 + 9)
    const l = spread * (Math.pow(1 - live, 0.78) * 0.97 + 0.035) * (0.62 + 0.38 * smooth(0, 0.12, live)) * (1 - rag * 0.5 + r() * rag) * bulge
    y += (0.026 + 0.05 * (1 - live)) * (h / 15) * (0.8 + r() * 0.4)
    if (l < 0.07 || (r() < rag * 0.22 && live < 0.9)) continue
    const a = turn, out = v3(Math.cos(a), 0, Math.sin(a)), across = v3().crossVectors(up, out), from = axis(y)
    // young branches reach up; old ones sag under their own weight, then lift at the tip
    const rise = 0.75 * smooth(0.62, 1, live) - 0.1, sag = 0.5 * smooth(1, 0.2, live) + 0.08 + r() * 0.12
    const seg = l > 1.1 ? 4 : l > 0.5 ? 3 : 2, bough = (roll: number, drop: number) => Array.from({ length: seg + 1 }, (_, i) => { const s = i / seg; return from.clone().addScaledVector(out, l * s * 0.985).addScaledVector(across, roll * s * s * l).setY(from.y + l * (rise * s - sag * Math.pow(s, 1.35) * 1.1 + 0.2 * sag * s * s * s * 1.6) - drop * (0.4 + s)) })
    const tone = 0.74 + r() * 0.46, w = Math.min(l * 0.86, 0.5 + l * 0.34), tilt = across.clone().applyAxisAngle(out, (r() - 0.5) * 0.7), s0 = r() * 0.12, flip = r() < 0.5
    k.strip(bough((r() - 0.5) * 0.24, 0), tilt, (s) => w * (1 - 0.12 * s), tone, flip ? [s0, 0, 1, 1] : [s0, 1, 1, 0], 0.22)
    // sprays hanging below give the bough its depth
    if (l > 0.4) k.strip(bough((r() - 0.5) * 0.3, w * 0.14), across.clone().applyAxisAngle(out, (r() < 0.5 ? 1 : -1) * (0.95 + r() * 0.5)), (s) => w * 0.72 * (1 - 0.25 * s), tone * 0.88, flip ? [s0, 1, 1, 0] : [s0, 0, 1, 1])
  }
  // the leader, and needles close in around the trunk so it does not show as a bare pole
  for (let i = 0; i < 3; i++) { const a = i * 1.05 + r(), top = h * 0.93; k.strip([axis(top), axis(h * 1.0)], v3(Math.cos(a), 0, Math.sin(a)), (s) => 0.34 * (1 - s * 0.75), 1, [0.45, 0, 1, 1]) }
  for (let y = h * (bare + 0.03); y < h * 0.9; y += 0.42 * (h / 15)) {
    const a = r() * 6.283, l = spread * Math.pow(1 - y / h, 0.8) * 0.5 + 0.12
    k.strip([axis(y).add(v3(0, 0.3, 0)), axis(y).add(v3(Math.cos(a + 1.5) * 0.14, -l * 0.75, Math.sin(a + 1.5) * 0.14))], v3(Math.cos(a), 0, Math.sin(a)), () => l * 1.5, 0.72, [0.1, 0, 0.8, 1])
  }
  const parts = [limb(Array.from({ length: 9 }, (_, i) => axis((i / 8) * h * 0.97)), 0.135 * Math.pow(h / 14, 1.1), 0.018, 9)]
  // dead stubs below the green, as every forest-grown conifer has
  for (let i = 0; i < 26 * bare * 3 + 4; i++) { const y = h * (0.05 + r() * (bare + 0.06)), a = r() * 6.283, l = 0.25 + r() * 0.7, q = axis(y); parts.push(limb([q, q.clone().add(v3(Math.cos(a) * l, -l * (0.05 + r() * 0.3), Math.sin(a) * l))], 0.013, 0.004, 3)) }
  return { leaf: k.finish(0.42, 0.34), trunk: mergeGeometries(parts), h, w: spread * 2.3, broad: false, bark }
})

/** Cottonwood or aspen. `clear` is where the crown starts and `lobes` how many great limbs it is built on. */
export const broadleaf = (seed: number, h: number, spread: number, o: { clear: number; lobes: number; cards: number; card: number; bark: BarkKind; thick: number }) => keep(`b${[seed, h, spread, o.clear, o.lobes, o.cards]}`, () => {
  const r = rng(seed), k = new Cards(), wood: THREE.BufferGeometry[] = [], lean = (r() - 0.5) * 0.09, bend = r() * 6
  const axis = (y: number) => v3(lean * y + 0.14 * Math.sin(y * 0.42 + bend) * Math.min(1, y / 3), y, 0.12 * Math.sin(y * 0.36 + bend * 2) * Math.min(1, y / 3))
  wood.push(limb(Array.from({ length: 12 }, (_, i) => axis((i / 11) * h * 0.86)), o.thick, 0.008, 10, o.thick > 0.2 ? 2 : 1))
  const curve = (a: V3, b: V3, lift: number, n: number, wob: number) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return a.clone().lerp(b, t).add(v3((r() - 0.5) * wob * Math.sin(t * 3.14), lift * Math.sin(t * 3.14) + (r() - 0.5) * wob * 0.5, (r() - 0.5) * wob * Math.sin(t * 3.14))) })
  const sprays: { c: V3; s: number; out: V3; tone: number }[] = []
  for (let i = 0; i < o.lobes; i++) {
    const t = (i + 0.35 + r() * 0.4) / o.lobes, y = h * (o.clear + (0.94 - o.clear) * t), a = i * 2.39996 + r() * 0.7
    // widest a third of the way up the crown, rounding over at the top
    const reach = spread * Math.pow(Math.sin(Math.PI * clamp(0.16 + 0.8 * t)), 0.75) * (0.52 + r() * 0.2) * (t > 0.9 ? 0.25 : 1)
    const c = axis(y).add(v3(Math.cos(a) * reach, 0, Math.sin(a) * reach)), size = spread * (0.5 - 0.14 * t) * (0.85 + r() * 0.35), root = axis(Math.max(h * 0.16, y - reach * (0.75 + r() * 0.5) - h * 0.04))
    const main = curve(root, c, -0.12 * reach, 5, 0.32)
    wood.push(limb(main, 0.045 + 0.02 * reach * (o.thick / 0.16), 0.02, 6))
    const n = 9, tone = 0.8 + r() * 0.4
    for (let j = 0; j < n; j++) {
      const u = 1 - ((j + 0.4) / n) * 1.5, b = j * 2.39996 + a, s = Math.sqrt(Math.max(0, 1 - u * u)), dir = v3(Math.cos(b) * s, u, Math.sin(b) * s)
      const e = c.clone().add(v3(dir.x * size, dir.y * size * 0.74, dir.z * size).multiplyScalar(0.72 + r() * 0.34)), from = main[2 + Math.floor(r() * 3.99)]
      wood.push(limb(curve(from, e, 0.08, 3, 0.2), 0.02, 0.006, 4))
      sprays.push({ c: e, s: size * 0.42, out: dir, tone: tone * (0.88 + r() * 0.24) })
    }
  }
  for (let i = 0; i < o.cards; i++) {
    const q = sprays[i % sprays.length], s = (o.card * (0.75 + r() * 0.5)) / 2, a = r() * 6.283, u = r() * 2 - 1, d = Math.cbrt(r()) * q.s, w = Math.sqrt(1 - u * u)
    const c = q.c.clone().add(v3(Math.cos(a) * w * d, u * d * 0.75, Math.sin(a) * w * d))
    // leaves hang in loose layers, turned outward, never all one way
    const nrm = q.out.clone().multiplyScalar(0.55).add(v3(r() - 0.5, (r() - 0.2) * 1.1, r() - 0.5).multiplyScalar(1.7)).normalize()
    const e1 = v3().crossVectors(nrm, v3(0, 1, 0.01)).normalize(), e2 = v3().crossVectors(e1, nrm)
    k.quad(c, e1.multiplyScalar(s), e2.multiplyScalar(s), q.tone * (0.86 + r() * 0.28), r() < 0.5)
  }
  const leaf = k.finish(0.3, 0.4), p = leaf.attributes.position, box = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute)
  // the full height and width of the crown, so its picture is never cropped
  return { leaf, trunk: mergeGeometries(wood), h: box.max.y + 0.1, w: 2 * Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) + 0.2, broad: true, bark: o.bark }
})

/** The trees of a river: three conifers, then three broadleaves. */
export const grove = (kind: 'mountain' | 'cottonwood' | 'lodgepole'): TreeGeo[] => [
  ...(kind === 'lodgepole'
    ? [conifer(1, 15, 1.55, 0.3, 0.5, 'pine'), conifer(2, 17, 1.7, 0.4, 0.55, 'pine'), conifer(3, 11, 1.75, 0.08, 0.35, 'pine')]
    : [conifer(4, 15, 2.35, 0.05, 0.3), conifer(5, 18.5, 2.6, 0.08, 0.36), conifer(6, 11, 2.2, 0.03, 0.26)]),
  ...(kind === 'cottonwood'
    ? [broadleaf(14, 14, 4.4, { clear: 0.27, lobes: 13, cards: 1150, card: 1.25, bark: 'cottonwood', thick: 0.27 }), broadleaf(15, 11.5, 4.7, { clear: 0.24, lobes: 12, cards: 1100, card: 1.25, bark: 'cottonwood', thick: 0.25 }), broadleaf(16, 8, 3, { clear: 0.12, lobes: 9, cards: 720, card: 1.1, bark: 'cottonwood', thick: 0.13 })]
    : [broadleaf(4, 11.5, 2.2, { clear: 0.36, lobes: 11, cards: 760, card: 0.95, bark: 'aspen', thick: 0.13 }), broadleaf(5, 9.5, 2.4, { clear: 0.3, lobes: 10, cards: 720, card: 0.95, bark: 'aspen', thick: 0.12 }), broadleaf(6, 7, 1.7, { clear: 0.22, lobes: 8, cards: 460, card: 0.85, bark: 'aspen', thick: 0.08 })]),
]
export const KINDS = 6, BROAD = 3

// ---------- light ----------

/**
 * `n` is the way to open sky, `open` how much of it there is, `sh` 0..1 sun getting past other things,
 * `thin` how much light comes through a leaf, `est` 1 where there are no real shadows and they must be guessed.
 */
const LEAF_GLSL = /* glsl */ `
vec3 leafLight(vec3 a,vec3 n,float open,float sh,vec3 v,float thin,float est){
  float d=dot(n,uSunDir), hit=smoothstep(-.55,.75,d);
  float self=mix(.55+.45*open,smoothstep(.12,.85,open*.72+d*.34),est);
  float back=pow(max(dot(-v,uSunDir),0.),3.);
  vec3 sun=uSunCol*sh*self*(hit*(.72-.12*thin)+thin*(.2+1.15*back)*(.35+.65*open));
  vec3 sky=uAmb*(.42+.95*open*open)*(.8+.34*n.y);
  // light that has been through leaves already comes out warmer and deeper
  vec3 deep=mix((a*a*.45+a*.62)*vec3(.95,1.,1.05),a,clamp(open*1.5,0.,1.));
  return deep*(sun+sky);
}`
const SWAY = /* glsl */ `
  vec3 iw=vec3(0.);
  #ifdef USE_INSTANCING
    iw=instanceMatrix[3].xyz;
  #endif
  float gust=.55+.45*sin(uTime*.37+iw.x*.05+iw.z*.03)*sin(uTime*.23+iw.x*.021);
  float wv=sin(uTime*1.25+iw.x*.7+position.y*.35)+.45*sin(uTime*2.7+position.x*1.3+iw.z);
  transformed+=gust*vec3(wv*.0055*position.y,sin(uTime*3.1+position.x*2.3+position.z*1.7+iw.x)*.014,cos(uTime*1.1+iw.z)*.0035*position.y);`

/** Foliage is lit by `leafLight` alone; the built-in lights are only asked how much sun gets past everything else. */
export function leafMaterial(map: THREE.Texture | null, key: string, thin: number, o: { vert?: string; vertPars?: string; cut?: boolean } = {}) {
  const m = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: o.cut === false ? 0 : CUT, alphaToCoverage: o.cut !== false })
  return patch(m, {
    key, vertPars: 'attribute vec3 lit; varying vec3 vLit,vBent;' + (o.vertPars ?? ''),
    vert: /* glsl */ `vLit=lit; vBent=normal;
      #ifdef USE_INSTANCING
        vBent=mat3(instanceMatrix)*vBent;
      #endif
      ${o.vert ?? SWAY}`,
    fragPars: 'varying vec3 vLit,vBent;' + LEAF_GLSL,
    color: 'vec3 leafA=diffuseColor.rgb*vLit.x; diffuseColor.rgb=vec3(1.);',
    normal: 'normal=normalize((viewMatrix*vec4(uSunDir,0.)).xyz);',
    light: /* glsl */ `{ float sh=clamp(reflectedLight.directDiffuse.g/max(uSunCol.g,1e-3),0.,1.);
      outgoingLight=leafLight(leafA,normalize(vBent),vLit.y,sh,normalize(cameraPosition-vW),${thin.toFixed(2)},1.-gCover); }`,
  })
}

export function treeMaterials(vars: TreeGeo[]) {
  const fir = leafMaterial(firTexture(), 'leaf-fir', 0.12), broad = leafMaterial(leafTexture(), 'leaf-broad', 0.8)
  const bark = new Map(vars.map((v) => [v.bark, patch(new THREE.MeshLambertMaterial({ map: barkTexture(v.bark) }), { key: 'bark' })]))
  return { of: vars.map((v) => ({ leaf: v.broad ? broad : fir, trunk: bark.get(v.bark)! })), dispose() { fir.dispose(); broad.dispose(); bark.forEach((m) => m.dispose()) } }
}

const VIEWS = 3
/** Photographs each kind of tree from three sides, for drawing the distant ones as flat cards that face you. */
export function treeCards(renderer: THREE.WebGLRenderer, vars: TreeGeo[]) {
  const CW = 320, CH = 640, K = vars.length, W = CW * K, H = CH * VIEWS
  const mk = () => new THREE.WebGLRenderTarget(W, H, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 })
  // the colour, and beside it which way each leaf's open sky lies, how open it is, and whether it is leaf at all
  const colour = mk(), light = mk(), bs = new THREE.Scene(), cam = new THREE.OrthographicCamera()
  const shot = (map: THREE.Texture, wood: boolean, second: boolean) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { map: { value: map } },
    vertexShader: `${wood ? '' : 'attribute vec3 lit;'} varying vec2 vUv; varying vec3 vN,vL; void main(){ vUv=uv; vN=mat3(viewMatrix)*mat3(modelMatrix)*normal; vL=${wood ? 'vec3(1.,.62,0.)' : 'lit'}; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vN,vL; void main(){ vec4 t=texture2D(map,vUv); ${wood ? '' : `if(t.a<${CUT}) discard;`}
      ${second ? 'gl_FragColor=vec4(normalize(vN)*vL.y*.5+.5,vL.z);' : 'gl_FragColor=vec4(sqrt(clamp(t.rgb*vL.x*.75,0.,1.)),1.);'} }`,
  })
  const old = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha()
  renderer.setClearColor(0x000000, 0)
  for (const [rt, second] of [[colour, false], [light, true]] as const) {
    renderer.setRenderTarget(rt); renderer.clear()
    vars.forEach((v, i) => {
      const a = shot(v.broad ? leafTexture() : firTexture(), false, second), b = shot(barkTexture(v.bark), true, second), tree = new THREE.Group()
      tree.add(new THREE.Mesh(v.leaf, a), new THREE.Mesh(v.trunk, b)); bs.add(tree)
      Object.assign(cam, { left: -v.w / 2, right: v.w / 2, top: v.h * 1.02, bottom: 0, near: -60, far: 60 }); cam.updateProjectionMatrix()
      for (let j = 0; j < VIEWS; j++) {
        tree.rotation.y = (j / VIEWS) * 6.283; tree.updateMatrixWorld()
        rt.viewport.set(i * CW, j * CH, CW, CH); rt.scissor.copy(rt.viewport); rt.scissorTest = true
        renderer.setRenderTarget(rt); renderer.render(bs, cam)
      }
      bs.clear(); a.dispose(); b.dispose()
    })
  }
  renderer.setRenderTarget(null); renderer.setClearColor(old, oa)
  const uModel = { value: 99 }
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, alphaToCoverage: true, uniforms: { ...U, tA: { value: colour.texture }, tL: { value: light.texture }, uModel },
    vertexShader: /* glsl */ `attribute vec4 ip,iq; attribute vec3 ic; attribute float id; uniform float uModel; varying vec2 vUv; varying vec3 vW,vC,vR; varying float vB,vY; uniform vec3 uEye; uniform float uTime;
      void main(){ vec3 f=uEye-ip.xyz; f.y=0.; f=normalize(f); vec3 r=vec3(f.z,0.,-f.x);
        vec3 w=ip.xyz+r*position.x*iq.x+vec3(0.,position.y*iq.y,0.); w+=r*sin(uTime*1.2+ip.x)*.02*position.y*position.y*iq.y*.1;
        float vw=floor(fract(ip.x*7.31+ip.z*3.17)*${VIEWS}.);
        vW=w; vR=r*sign(iq.z); vC=ic; vB=iq.w; vY=position.y; vUv=vec2((ip.w+.5+position.x*iq.z*.985)/${K}.,(vw+.002+position.y*.994)/${VIEWS}.);
        gl_Position=id<uModel?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vW,vC,vR; varying float vB,vY; uniform sampler2D tA,tL; ${ENV_GLSL}${CANOPY_GLSL}${LEAF_GLSL}
      void main(){ vec4 t=texture2D(tA,vUv,-.5);
        // small copies average the gaps in, so far trees would thin out to nothing without a boost
        vec2 px=vec2(${W}.,${H}.); vec2 gx=dFdx(vUv)*px,gy=dFdy(vUv)*px; float lod=max(0.,.5*log2(max(dot(gx,gx),dot(gy,gy))));
        float al=t.a*(1.+lod*.42); if(al<.3) discard;
        vec4 l=texture2D(tL,vUv,-.5); vec3 a=t.rgb/max(t.a,.08); a=a*a/.75; vec4 q=l/max(t.a,.08);
        vec3 V=normalize(cameraPosition-vW), F=normalize(vec3(V.x,0.,V.z)); vec3 e=q.xyz*2.-1.; float open=min(1.,length(e)); e/=max(open,.01);
        vec3 N=normalize(vR*e.x+vec3(0.,e.y,0.)+F*e.z);
        // neighbours stand in each other's light low down
        vec2 cs=canopy(vW.xz); float deep=cs.x*smoothstep(.75,0.,vY); open*=1.-.62*deep;
        float sh=1.-cs.y*.85*smoothstep(.55,0.,vY);
        a*=mix(vec3(1.),vC,clamp(q.w,0.,1.));
        vec3 c=leafLight(a,N,open,sh,V,mix(.12,.8,vB)*q.w,1.);
        gl_FragColor=vec4(aerial(c,vW),smoothstep(.3,.55,al)); }`,
  })
  return { material, uModel, dispose() { colour.dispose(); light.dispose(); material.dispose() } }
}

/** Willow and dogwood: arching stems that leaf out toward their ends, in three shapes. */
export const bushGeos = once(() => [31, 32, 33].map((seed) => {
  const r = rng(seed), k = new Cards(), N = new Noise(seed)
  for (let i = 0; i < 24; i++) {
    const a = i * 2.39996 + r() * 0.8, out = 0.1 + Math.pow((i + 0.5) / 24, 0.75) * (0.6 + r() * 0.34), dir = v3(Math.cos(a), 0, Math.sin(a)), foot = dir.clone().multiplyScalar(out * 0.25)
    const tall = (1.5 - out * out * 0.75) * (0.62 + r() * 0.5) * (1 + 0.5 * N.at(dir.x * 1.3 + 4, dir.z * 1.3))
    const at = (t: number) => foot.clone().addScaledVector(dir, out * (0.4 * t + 0.6 * t * t)).setY(tall * (1.15 * t - 0.15 * t * t * t))
    for (let j = 0; j < 8; j++) {
      const t = 0.16 + (j / 7) * 0.84 + (r() - 0.5) * 0.1, s = (0.15 + r() * 0.07) * (1.2 - 0.45 * t)
      const n = dir.clone().multiplyScalar(0.5).add(v3(r() - 0.5, (r() - 0.3) * 0.9, r() - 0.5).multiplyScalar(1.8)).normalize(), e1 = v3().crossVectors(n, v3(0, 1, 0.01)).normalize(), e2 = v3().crossVectors(e1, n)
      k.quad(at(t).add(v3(r() - 0.5, (r() - 0.5) * 0.7, r() - 0.5).multiplyScalar(0.3)), e1.multiplyScalar(s), e2.multiplyScalar(s), (0.76 + r() * 0.44) * (0.85 + 0.25 * t), r() < 0.5)
    }
  }
  return k.finish(0.42, 0.2)
}))
export const bushMaterial = () => leafMaterial(wandTexture(), 'bush', 0.6, { vert: /* glsl */ `vec3 iw=instanceMatrix[3].xyz; float bw=position.y*position.y;
  transformed.x+=bw*(.022*sin(uTime*1.7+iw.x*2.)+.014*sin(uTime*3.9+position.z*4.+iw.z)); transformed.z+=bw*.018*sin(uTime*1.3+iw.z*2.+position.x*3.);` })

/** One tuft of grass: a few broad blades low down, finer ones over them, and a couple of seed heads. */
export const grassGeo = once(() => {
  const r = rng(77), p: number[] = [], lit: number[] = [], nor: number[] = [], idx: number[] = []
  const blade = (a: number, d: number, h: number, l: number, wd: number, tone: number, seg: number, head: boolean) => {
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d, b = a + (r() - 0.5) * 1.6, dx = Math.cos(b) * l, dz = Math.sin(b) * l, w = a + r() * 3, sx = -Math.sin(w) * wd, sz = Math.cos(w) * wd, o = p.length / 3
    for (let j = 0; j <= seg; j++) {
      const t = j / seg, k = head ? (t > 0.72 ? 1.9 * Math.sin(((t - 0.72) / 0.28) * 2.6 + 0.4) : 0.4) : Math.pow(1 - t, 0.75) * (0.75 + 0.6 * t), x = bx + dx * t * t, y = h * (t - 0.16 * t * t), z = bz + dz * t * t, last = j === seg
      for (const s of last ? [0] : [-1, 1]) { p.push(x + sx * k * s, y, z + sz * k * s); lit.push(tone * (head && t > 0.7 ? 1.25 : 1), 0.16 + 0.84 * Math.pow(Math.min(1, y / 0.42), 0.8), 1); nor.push(dx * 0.7 + s * sx * 24, 1, dz * 0.7 + s * sz * 24) }
      if (j < seg - 1) { const q = o + j * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2) } else if (j === seg - 1) { const q = o + j * 2; idx.push(q, q + 1, q + 2) }
    }
  }
  for (let i = 0; i < 10; i++) blade(r() * 6.283, r() * 0.17, 0.14 + r() * 0.2, 0.08 + r() * 0.2, 0.0036 + r() * 0.002, 0.62 + r() * 0.35, 2, false)
  for (let i = 0; i < 10; i++) blade(r() * 6.283, r() * 0.12, 0.34 + r() * 0.34, 0.05 + r() * 0.26, 0.0022 + r() * 0.0018, 0.85 + r() * 0.35, 3, false)
  for (let i = 0; i < 2; i++) blade(r() * 6.283, r() * 0.1, 0.58 + r() * 0.26, 0.06 + r() * 0.13, 0.0034, 1.12, 5, true)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('lit', new THREE.Float32BufferAttribute(lit, 3))
  g.setIndex(idx)
  return g
})
export const grassMaterial = () => leafMaterial(null, 'grass', 0.55, {
  cut: false, vertPars: 'uniform sampler2D tNoise;',
  vert: /* glsl */ `vec3 iw=instanceMatrix[3].xyz; float gust=texture2D(tNoise,iw.xz*.02-vec2(uTime*.05,uTime*.02)).r;
    transformed.x+=position.y*position.y*(.1+gust*.5+.06*sin(uTime*4.+iw.x*3.)); transformed.z+=position.y*position.y*.1*sin(uTime*2.3+iw.z*2.);`,
})

/**
 * Where the ground lies under trees: how closed in it is, and how shaded from the sun. Real shadows only
 * reach so far from you; past that, this keeps a wood from standing on bright bare ground.
 */
export function canopyMap(trees: { x: number; z: number; s: number; v: number }[], vars: TreeGeo[], x0: number, x1: number, z0: number, z1: number) {
  const W = Math.min(2048, Math.round((x1 - x0) / 0.5)), H = Math.min(1024, Math.round((z1 - z0) / 0.5)), kx = W / (x1 - x0), kz = H / (z1 - z0), s = U.uSunDir.value
  const layer = (cast: boolean) => paint(W, H, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H)
    const dot = document.createElement('canvas'); dot.width = dot.height = 32
    const d = dot.getContext('2d')!, g = d.createRadialGradient(16, 16, 0, 16, 16, 16)
    g.addColorStop(0, `rgba(255,255,255,${cast ? 0.75 : 0.62})`); g.addColorStop(0.55, `rgba(255,255,255,${cast ? 0.5 : 0.32})`); g.addColorStop(1, 'rgba(255,255,255,0)')
    d.fillStyle = g; d.fillRect(0, 0, 32, 32)
    const flat = Math.hypot(s.x, s.z), len = Math.min(3.2, flat / Math.max(0.2, s.y)), ang = Math.atan2(-s.z * kz, -s.x * kx)
    for (const t of trees) {
      const x = (t.x - x0) * kx, z = (t.z - z0) * kz, v = vars[t.v], w = v.w * 0.5 * t.s
      if (x < -40 || z < -40 || x > W + 40 || z > H + 40) continue
      if (!cast) { c.drawImage(dot, x - w * 1.25 * kx, z - w * 1.25 * kz, w * 2.5 * kx, w * 2.5 * kz); continue }
      const h = v.h * t.s * len, mid = h * 0.5
      c.save(); c.translate(x, z); c.rotate(ang); c.drawImage(dot, (mid - h * 0.5 - w * 0.4) * kx, -w * 0.95 * kz, (h + w * 0.8) * kx, w * 1.9 * kz); c.restore()
    }
  }).getImageData(0, 0, W, H).data
  const a = layer(false), b = layer(true), data = new Uint8Array(W * H * 2)
  for (let i = 0; i < W * H; i++) { data[i * 2] = a[i * 4]; data[i * 2 + 1] = b[i * 4] }
  const t = new THREE.DataTexture(data, W, H, THREE.RGFormat)
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  U.tCanopy.value = t; U.uCanopy.value.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0))
  return t
}
