import * as THREE from 'three'
import type { SpeciesId } from './species'
import { clamp, rng } from '../world/noise'

/*
 * Trout skin, painted onto a canvas. u runs nose (0) to tail (1), v runs back (0) to belly (1);
 * both flanks share it. Colour, a scale bump map and a gloss map come out of the same pass.
 */
const W = 2048, H = 768
type C = CanvasRenderingContext2D

interface Look { back: string; upper: string; side: string; low: string; belly: string; head: string; cheek: string }
const LOOK: Record<SpeciesId, Look> = {
  brown: { back: '#2f2813', upper: '#5e4a1c', side: '#a07a2c', low: '#d2a850', belly: '#efe0b4', head: '#4a3c1a', cheek: '#b48a3a' },
  rainbow: { back: '#2c3a2c', upper: '#5b6c50', side: '#a9afa2', low: '#d5d6cc', belly: '#f3f1ea', head: '#3a4636', cheek: '#b9808a' },
  cutthroat: { back: '#3f3d1c', upper: '#76692c', side: '#b3933f', low: '#d9b45c', belly: '#f0dcae', head: '#4f4a22', cheek: '#c9774f' },
  brook: { back: '#1c2616', upper: '#36422a', side: '#5c5a4c', low: '#a5603a', belly: '#e0702a', head: '#28321e', cheek: '#6e6248' },
}

const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d')! }

function blob(c: C, x: number, y: number, r: number, rnd: () => number, col: string, stretch = 1) {
  c.fillStyle = col
  c.beginPath()
  const n = 9, a0 = rnd() * 6.28
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * 6.283, q = r * (0.82 + 0.3 * Math.sin(a * 2 + a0 * 3) * 0.4 + rnd() * 0.12)
    c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q * stretch, y + Math.sin(a) * q)
  }
  c.fill()
}
/** Soft-edged spot, so markings look like they sit in the skin instead of on it. */
function soft(c: C, x: number, y: number, r: number, col: string, a: number, sx = 1) {
  c.save(); c.translate(x, y); c.scale(sx, 1)
  const g = c.createRadialGradient(0, 0, r * 0.25, 0, 0, r)
  g.addColorStop(0, col); g.addColorStop(0.7, col); g.addColorStop(1, 'rgba(0,0,0,0)')
  c.globalAlpha = a; c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.restore()
}
/** Halo with no visible edge. */
function glow(c: C, x: number, y: number, r: number, col: string, a: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, col); g.addColorStop(0.45, col); g.addColorStop(1, col + '00')
  c.globalAlpha = a; c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.globalAlpha = 1
}
/** Poisson-ish scatter in pixels. */
function scatter(n: number, min: number, rnd: () => number, f: () => [number, number]) {
  const out: [number, number][] = []
  for (let t = 0; t < n * 14 && out.length < n; t++) {
    const p = f()
    if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > min * (0.7 + rnd() * 0.6))) out.push(p)
  }
  return out
}

export interface Skin { map: THREE.Texture; bump: THREE.Texture; rough: THREE.Texture; fin: THREE.Texture; dorsal: THREE.Texture }
const cache = new Map<SpeciesId, Skin>()

export function troutSkin(id: SpeciesId): Skin {
  const hit = cache.get(id)
  if (hit) return hit
  const L = LOOK[id], r = rng(id.length * 91 + id.charCodeAt(2))
  const c = mk(W, H), HEAD = 0.215 * W

  const g = c.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, L.back); g.addColorStop(0.16, L.back); g.addColorStop(0.33, L.upper); g.addColorStop(0.52, L.side)
  g.addColorStop(0.68, L.low); g.addColorStop(0.82, L.belly); g.addColorStop(1, L.belly)
  c.fillStyle = g; c.fillRect(0, 0, W, H)
  // mottling
  for (let i = 0; i < 900; i++) soft(c, r() * W, Math.pow(r(), 1.2) * H * 0.8, 14 + r() * 46, r() < 0.5 ? L.back : L.low, 0.05 + r() * 0.05, 1.7)

  // parr marks linger on brook trout and smaller fish
  if (id === 'brook' || id === 'cutthroat') for (let i = 0; i < 9; i++) soft(c, HEAD + 90 + i * 158, H * 0.5, 62, '#2b3640', id === 'brook' ? 0.2 : 0.1, 0.55)

  if (id === 'rainbow') {
    for (let i = 0; i < 190; i++) { const u = r(); soft(c, HEAD * 0.55 + u * W * 0.86, H * (0.5 + (r() + r() - 1) * 0.1), 26 + r() * 40, r() < 0.55 ? '#b8465a' : '#d98a96', 0.085, 3) }
  }
  if (id === 'cutthroat') for (let i = 0; i < 60; i++) soft(c, HEAD + r() * W * 0.7, H * (0.6 + r() * 0.14), 40 + r() * 40, '#d8683a', 0.07, 2.4)
  if (id === 'brook') {
    for (let i = 0; i < 90; i++) soft(c, HEAD * 0.8 + r() * W * 0.75, H * (0.78 + r() * 0.1), 40 + r() * 40, '#e2551c', 0.16, 2)
    // vermiculation: pale worm tracks over the back
    c.lineCap = 'round'
    for (let i = 0; i < 620; i++) {
      let x = 60 + r() * (W - 60), y = Math.pow(r(), 1.1) * H * 0.37, a = (r() - 0.5) * 1.2
      c.strokeStyle = r() < 0.5 ? '#8f9a58' : '#a8aa6a'; c.globalAlpha = 0.6 * (1 - y / (H * 0.42)); c.lineWidth = 3.5 + r() * 3.5
      c.beginPath(); c.moveTo(x, y)
      for (let k = 0; k < 6; k++) { a += (r() - 0.5) * 1.7; x += Math.cos(a) * 11; y += Math.sin(a) * 8; c.lineTo(x, y) }
      c.stroke()
    }
    c.globalAlpha = 1
  }

  // --- scales, under the spots ---
  const bump = mk(W, H)
  bump.fillStyle = '#808080'; bump.fillRect(0, 0, W, H)
  const sx = 13, sy = 11.5
  for (let j = 0; j < H / sy; j++) for (let i = 0; i < W / sx; i++) {
    const x = i * sx + (j % 2) * sx * 0.5, y = j * sy
    if (x < HEAD + 14 - Math.abs(y - H * 0.5) * 0.12) continue
    const v = y / H, lit = r(), full = clamp((x - HEAD) / 110 + 0.25)
    const gg = bump.createLinearGradient(x - 7, 0, x + 7, 0)
    gg.addColorStop(0, '#5c5c5c'); gg.addColorStop(0.75, '#c4c4c4'); gg.addColorStop(1, '#6a6a6a')
    bump.globalAlpha = full; bump.fillStyle = gg; bump.beginPath(); bump.ellipse(x, y, 7, 6.6, 0, 0, 7); bump.fill()
    c.globalAlpha = full * (0.1 + 0.16 * lit * (v > 0.2 ? 1 : 0.5))
    c.strokeStyle = v < 0.7 ? '#1c160a' : '#a89a78'; c.lineWidth = 1.2
    c.beginPath(); c.arc(x, y, 6.6, -1.15, 1.15); c.stroke()
    c.globalAlpha = full * (0.05 + 0.2 * lit * lit) * (v > 0.22 && v < 0.85 ? 1 : 0.35)
    c.fillStyle = id === 'rainbow' ? '#f4f6f4' : '#ffeec0'; c.beginPath(); c.ellipse(x + 1, y, 3.6, 4.4, 0, 0, 7); c.fill()
  }
  c.globalAlpha = bump.globalAlpha = 1
  // lateral line
  for (let x = HEAD + 10; x < W * 0.97; x += 13) { const y = H * (0.475 - 0.03 * Math.exp(-(x - HEAD) / 260)); soft(c, x, y, 4, '#2a2212', 0.3, 1.7); bump.fillStyle = '#333'; bump.fillRect(x - 3, y - 1.5, 6, 3) }

  // --- spots ---
  if (id === 'brown') {
    const pts = scatter(128, 52, r, () => [HEAD * 0.42 + r() * (W * 0.93 - HEAD * 0.42), H * (0.03 + Math.pow(r(), 0.85) * 0.58)])
    for (const [x, y] of pts) {
      const big = r()
      const s = (x < HEAD ? 7 + big * 3 : 8 + big * big * 15) * (1 - 0.2 * (y / H))
      if (x > HEAD) glow(c, x, y, s * 2.3, '#d8bd78', 0.42)
      blob(c, x, y, s, r, x < HEAD ? '#1e180c' : r() < 0.7 ? '#1b130a' : '#3a2412')
      if (big > 0.55 && x > HEAD) blob(c, x + (r() - 0.5) * s * 1.3, y + (r() - 0.5) * s, s * 0.62, r, '#1b130a') // two spots run together
    }
    for (const [x, y] of scatter(17, 104, r, () => [HEAD + 50 + r() * W * 0.68, H * (0.43 + r() * 0.17)])) {
      glow(c, x, y, 34, '#dfe2da', 0.62); blob(c, x, y, 11, r, '#b3261a'); glow(c, x - 1, y - 2, 9, '#e2543c', 0.6)
    }
  }
  if (id === 'rainbow') for (const [x, y] of scatter(620, 21, r, () => [HEAD * 0.35 + r() * (W - HEAD * 0.35), H * (0.01 + Math.pow(r(), 1.35) * 0.62)])) {
    blob(c, x, y, (x < HEAD ? 5 : 6.5) + r() * 3.5, r, 'rgba(16,18,14,.9)')
  }
  if (id === 'cutthroat') for (const [x, y] of scatter(330, 24, r, () => { const u = Math.pow(r(), 0.52); return [HEAD * 1.05 + u * (W - HEAD * 1.05), H * (0.02 + Math.pow(r(), 1.1) * (0.3 + 0.42 * u))] })) {
    blob(c, x, y, 7 + r() * 5, r, 'rgba(20,16,8,.93)')
  }
  if (id === 'brook') {
    for (const [x, y] of scatter(90, 46, r, () => [HEAD + 20 + r() * W * 0.76, H * (0.3 + r() * 0.36)])) blob(c, x, y, 8 + r() * 6, r, 'rgba(196,186,112,.75)')
    for (const [x, y] of scatter(34, 72, r, () => [HEAD + 40 + r() * W * 0.7, H * (0.4 + r() * 0.24)])) { glow(c, x, y, 33, '#7ba3d0', 0.9); blob(c, x, y, 9, r, '#cf2a20') }
  }

  head(c, bump, id, L, r, HEAD)

  // gloss: wet skin everywhere, silvery flank a little tighter
  const ro = mk(256, 128), rg = ro.createLinearGradient(0, 0, 0, 128)
  rg.addColorStop(0, '#7a7a7a'); rg.addColorStop(0.45, '#4c4c4c'); rg.addColorStop(0.8, '#5c5c5c'); rg.addColorStop(1, '#808080')
  ro.fillStyle = rg; ro.fillRect(0, 0, 256, 128)

  const tex = (x: C, srgb: boolean) => { const t = new THREE.CanvasTexture(x.canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; return t }
  const s: Skin = { map: tex(c, true), bump: tex(bump, false), rough: tex(ro, false), fin: tex(finTex(id, false, r), true), dorsal: tex(finTex(id, true, r), true) }
  cache.set(id, s)
  return s
}

function head(c: C, b: C, id: SpeciesId, L: Look, r: () => number, HEAD: number) {
  const X = (u: number) => u * W, Y = (v: number) => v * H
  // smooth skin over the skull
  const g = c.createLinearGradient(0, 0, HEAD * 1.05, 0)
  g.addColorStop(0, L.head); g.addColorStop(0.7, L.head); g.addColorStop(1, 'rgba(0,0,0,0)')
  c.globalAlpha = 0.55; c.fillStyle = g; c.fillRect(0, 0, HEAD * 1.05, H * 0.4); c.globalAlpha = 1
  // the cheek is a blush broken up by bone and pigment, not one round patch
  for (let i = 0; i < 90; i++) { const a = r() * 6.283, q = Math.sqrt(r()); soft(c, X(0.15 + Math.cos(a) * q * 0.042), Y(0.5 + Math.sin(a) * q * 0.17), 20 + r() * 34, L.cheek, 0.13 * (1.2 - 0.7 * q), 1.5) }
  soft(c, X(0.165), Y(0.44), 66, id === 'brown' ? '#d9b45e' : id === 'rainbow' ? '#d36a80' : id === 'brook' ? '#8c7a4e' : '#d2643e', 0.2, 1.3)
  soft(c, X(0.14), Y(0.6), 60, '#f2e6c4', 0.18, 1.4)
  // gill cover: rear edge, then the preopercle in front of it
  const arc = (u: number, bow: number, v0: number, v1: number) => { c.beginPath(); b.beginPath(); for (let i = 0; i <= 24; i++) { const t = i / 24, x = X(u + bow * Math.sin(Math.PI * Math.min(1, t * 1.06))), y = Y(v0 + (v1 - v0) * t); c[i ? 'lineTo' : 'moveTo'](x, y); b[i ? 'lineTo' : 'moveTo'](x, y) } }
  c.lineCap = b.lineCap = 'round'
  arc(0.182, 0.034, 0.27, 0.86); c.strokeStyle = 'rgba(18,12,6,.2)'; c.lineWidth = 24; c.stroke()
  arc(0.18, 0.034, 0.27, 0.86); c.strokeStyle = 'rgba(14,9,5,.62)'; c.lineWidth = 6; c.stroke(); b.strokeStyle = '#000'; b.lineWidth = 12; b.stroke()
  arc(0.173, 0.034, 0.29, 0.83); c.strokeStyle = 'rgba(255,240,205,.32)'; c.lineWidth = 7; c.stroke(); b.strokeStyle = '#d8d8d8'; b.lineWidth = 12; b.stroke()
  arc(0.124, 0.022, 0.34, 0.76); c.strokeStyle = 'rgba(20,14,6,.42)'; c.lineWidth = 5; c.stroke(); b.strokeStyle = '#3c3c3c'; b.lineWidth = 8; b.stroke()
  for (let i = 0; i < 4; i++) { c.strokeStyle = 'rgba(30,20,10,.25)'; c.lineWidth = 3; c.beginPath(); c.moveTo(X(0.15), Y(0.72 + i * 0.034)); c.quadraticCurveTo(X(0.18), Y(0.76 + i * 0.034), X(0.2), Y(0.73 + i * 0.034)); c.stroke() }
  if (id === 'brown') for (const [x, y] of scatter(12, 30, r, () => [X(0.12 + r() * 0.07), Y(0.36 + r() * 0.2)])) blob(c, x, y, 8, r, '#1b130a')
  // plates of the gill cover, faintly fanned, with a bronze sheen and fine freckles
  for (let i = 0; i < 34; i++) { const t = i / 34, y = 0.36 + 0.42 * t; c.strokeStyle = i % 2 ? 'rgba(255,238,200,.09)' : 'rgba(20,14,6,.12)'; c.lineWidth = 3 + r() * 5; c.beginPath(); c.moveTo(X(0.132 + r() * 0.01), Y(0.5 + (y - 0.5) * 0.5)); c.quadraticCurveTo(X(0.16), Y(0.5 + (y - 0.5) * 0.8), X(0.176 + 0.03 * Math.sin(Math.PI * t)), Y(y)); c.stroke() }
  for (let i = 0; i < 520; i++) { const u = Math.pow(r(), 0.8) * 0.2, v = 0.04 + r() * 0.62; soft(c, X(u), Y(v), 2.5 + r() * 5, r() < 0.7 ? L.back : L.low, 0.32 * (1 - v)) }
  for (let i = 0; i < 260; i++) soft(b, X(r() * 0.19), Y(0.04 + r() * 0.8), 5 + r() * 16, r() < 0.5 ? '#5a5a5a' : '#a6a6a6', 0.2)
  // pale lower jaw
  soft(c, X(0.055), Y(0.76), 96, id === 'brook' ? '#cfc6b0' : '#e9dcb8', 0.75, 1.25)
  // the slash that names the cutthroat
  if (id === 'cutthroat') for (let i = 0; i < 12; i++) soft(c, X(0.06 + i * 0.0085), Y(0.775 + 0.03 * Math.sin(i * 0.28)), 21, '#d8280f', 0.72, 1.6)
  // upper jaw plate and the mouth
  c.beginPath(); c.moveTo(X(0.02), Y(MOUTH - 0.05)); c.quadraticCurveTo(X(0.07), Y(MOUTH - 0.075), X(0.108), Y(MOUTH - 0.012)); c.quadraticCurveTo(X(0.112), Y(MOUTH + 0.02), X(0.1), Y(MOUTH + 0.022)); c.lineTo(X(0.01), Y(MOUTH)); c.closePath()
  c.fillStyle = L.cheek; c.globalAlpha = 0.55; c.fill(); c.globalAlpha = 1; c.strokeStyle = 'rgba(25,16,8,.5)'; c.lineWidth = 4; c.stroke()
  c.fillStyle = '#160c08'; c.fillRect(0, Y(MOUTH - 0.004), X(0.098), Y(0.024)); soft(c, X(0.1), Y(MOUTH + 0.01), 12, '#160c08', 0.9, 1.4)
  b.fillStyle = '#000'; b.fillRect(0, Y(MOUTH - 0.006), X(0.102), Y(0.028))
  // nostrils, eye socket
  for (const u of [0.036, 0.043]) soft(c, X(u), Y(0.29), 8, '#0c0805', 0.95)
  soft(c, X(0.075), Y(0.335), 50, '#1a130a', 0.5)
}
/** v of the mouth line; the mesh packs vertices around it so the jaw can open. */
export const MOUTH = 0.535

/** Fin membrane with branching rays. u runs along the body, v from root to edge. */
function finTex(id: SpeciesId, dorsal: boolean, r: () => number) {
  const w = 512, h = 256, c = mk(w, h)
  const base = { brown: ['#a07a34', '#c69a4e'], rainbow: ['#6f7a62', '#a8a898'], cutthroat: ['#b0793a', '#cf8f48'], brook: ['#b3481c', '#dd6224'] }[id]
  const top = { brown: ['#5b4a22', '#8e7434'], rainbow: ['#4c5a44', '#87907a'], cutthroat: ['#6a5c2a', '#a08840'], brook: ['#38402a', '#7b7a4c'] }[id]
  const [a, b] = dorsal ? top : base
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, dorsal ? LOOK[id].upper : a); g.addColorStop(0.2, a); g.addColorStop(1, b)
  c.fillStyle = g; c.fillRect(0, 0, w, h)
  // membrane thins toward the edge
  const thin = c.createLinearGradient(0, 0, 0, h)
  thin.addColorStop(0, 'rgba(0,0,0,0)'); thin.addColorStop(0.25, 'rgba(0,0,0,.12)'); thin.addColorStop(1, 'rgba(0,0,0,.6)')
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = thin; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 17; i++) {
    const x = ((i + 0.5) / 17) * w
    c.globalAlpha = 0.72; c.strokeStyle = dorsal ? '#241c0e' : '#5a3416'; c.lineWidth = 7
    c.beginPath(); c.moveTo(x, h * 0.1); c.lineTo(x, h * 0.45); c.stroke()
    c.lineWidth = 3.2
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x, h * 0.42); c.quadraticCurveTo(x + s * 3, h * 0.6, x + s * 7, h); c.stroke() }
    c.globalAlpha = 0.28; c.strokeStyle = '#fff2cf'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 6, 0); c.lineTo(x + 6, h * 0.5); c.stroke()
  }
  c.globalAlpha = 0.95
  if (dorsal && id !== 'brook') for (const [x, y] of scatter(id === 'brown' ? 34 : 70, id === 'brown' ? 44 : 30, r, () => [r() * w, r() * h * 0.9])) blob(c, x, y, id === 'brown' ? 11 : 8.5, r, '#17120a')
  if (dorsal && id === 'brook') for (let i = 0; i < 46; i++) { c.strokeStyle = '#141a0e'; c.lineWidth = 9; c.beginPath(); const x = r() * w, y = r() * h; c.moveTo(x, y); c.quadraticCurveTo(x + 22, y + 14 * (r() - 0.5), x + 44, y + 12); c.stroke() }
  if (!dorsal) {
    // leading edge: ivory on every char and trout, with the black bar behind it on brookies
    if (id === 'brook') { c.globalAlpha = 1; c.fillStyle = '#17110c'; c.fillRect(0, 0, 74, h); c.fillStyle = '#fbf6ea'; c.fillRect(0, 0, 44, h) }
    else { c.globalAlpha = 0.4; c.fillStyle = '#f2e6c6'; c.fillRect(0, 0, 11, h) }
  }
  // the web between the rays is worn back and nicked at the edge
  c.globalAlpha = 1; c.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 17; i++) { const x = (i / 17) * w, d = h * (0.03 + Math.pow(r(), 3) * 0.16), k = 5 + r() * 8; c.beginPath(); c.moveTo(x - k, h); c.quadraticCurveTo(x, h - d * 1.6, x + k, h); c.fill() }
  c.globalCompositeOperation = 'source-over'
  return c
}
