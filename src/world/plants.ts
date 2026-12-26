import * as THREE from 'three'
import { U } from '../render/env'
import type { Level } from '../render/scaler'
import { BROAD, KINDS, bushGeos, bushMaterial, canopyMap, grassGeo, grassMaterial, grove, treeCards, treeMaterials } from './foliage'
import { rng, smooth } from './noise'
import { zc, type River } from './river'

export interface Plants { group: THREE.Group; detail(l: Level): void; dispose(): void }

export function buildPlants(renderer: THREE.WebGLRenderer, river: River, eye: THREE.Vector3): Plants {
  const group = new THREE.Group()
  const { beat } = river
  const r = rng(beat.seed * 77 + 5)
  const vars = grove('mountain'), mats = treeMaterials(vars), pick = (broad: boolean) => (broad ? BROAD : 0) + Math.floor(r() * (KINDS / 2))
  // autumn: each broadleaf tree gets its own point between green-gold, gold and rust
  const tintOf = (broad: boolean) => {
    const c = new THREE.Color()
    if (!broad) { const v = 0.8 + r() * 0.5; return c.setRGB(v * (0.85 + r() * 0.3), v, v * (0.8 + r() * 0.3)) }
    const t = r()
    return t < 0.72 ? c.setRGB(1.02, 0.7 + r() * 0.15, 0.08) : t < 0.965 ? c.setRGB(0.6, 0.57, 0.1) : c.setRGB(0.9, 0.38, 0.06)
  }

  // --- scatter ---
  interface Inst { x: number; y: number; z: number; s: number; v: number; rot: number; tint: THREE.Color }
  const near: Inst[] = [], far: Inst[] = []
  const N = river.noise
  for (let i = 0; i < 15000 && far.length < 4200; i++) {
    const x = i % 3 ? -420 + Math.pow(r(), 0.65) * 540 : -110 + r() * 190
    const side = r() < 0.66 ? -1 : 1
    const nb = 2.4 + Math.pow(r(), 1.9) * 190
    const w = river.halfWidth(x), n = side * (w + nb + (side > 0 ? 5 : 0))
    const z = n + zc(x)
    const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz)
    // keep the casting lane and the view up the valley open
    if (side > 0 && x > -26 && d < 60) continue
    if (d < 13) continue
    // a meadow opening upstream, so the peaks show above the bend
    const look = Math.atan2(dx, -dz)
    if (side < 0 && look > -1.12 && look < -0.5 && d < 95 && r() < 0.9) continue
    if (side < 0 && nb < 11 && look > -0.5 && look < 0.5 && r() < 0.6) continue
    const dens = 0.5 + N.at(x * 0.028 + 9, z * 0.028) * 0.9 + smooth(10, 70, nb) * 0.45
    if (r() > dens) continue
    if (nb < 12 && r() < 0.35) continue
    const broad = r() < beat.light.aspen * (1.25 - smooth(12, 110, nb)) + (N.at(x * 0.02, z * 0.02 + 40) > 0.32 ? 0.35 * beat.light.aspen * 2 : 0)
    const v = pick(broad)
    const inst = { x, y: river.height(x, z) - 0.15, z, s: (0.6 + r() * 0.7) * (nb < 8 ? 0.8 : 1), v, rot: r() * 6.283, tint: tintOf(broad) }
    ;(d < 34 && near.length < 26 ? near : far).push(inst)
  }
  // timber climbing the valley sides
  for (let i = 0, n = 0; i < 60000 && n < 8600; i++) {
    const a = -2.05 + r() * 3.7, d = 85 + Math.pow(r(), 0.72) * 600
    const x = eye.x + Math.sin(a) * d, z = eye.z - Math.cos(a) * d, nb = Math.abs(z - zc(x)) - river.halfWidth(x)
    if (nb < 14 + r() * 26) continue
    // dense stands, parted by slides and benches, thinning and shrinking up to the last trees
    const stand = N.at(x * 0.012 + 3, z * 0.012) * 0.8 + N.at(x * 0.05, z * 0.05) * 0.5 + smooth(25, 90, nb) * 0.5
    if (stand < 0.2 + (r() - 0.5) * 0.16) continue
    const y = river.height(x, z), top = 165 + 60 * N.at(x * 0.008 + 20, z * 0.008), high = smooth(top * 0.35, top, y)
    if (y > top * 0.9 || r() < high * 1.1 - Math.max(0, stand - 0.5) * 0.5) continue
    const grove = N.at(x * 0.009 + 50, z * 0.009) > 0.28 - beat.light.aspen * 0.35 && y < 60, broad = grove && r() < 0.8
    far.push({ x, y: y - 0.4, z, s: (0.5 + 0.35 * Math.min(1, stand) + r() * 0.62) * (1 - 0.45 * high), v: pick(broad), rot: r() * 6.283, tint: tintOf(broad) })
    n++
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  const away = (t: Inst) => Math.hypot(t.x - eye.x, t.z - eye.z)
  near.sort((a, b) => away(a) - away(b))
  const models: { im: THREE.InstancedMesh; d: number[] }[] = []
  vars.forEach((v, vi) => {
    const list = near.filter((t) => t.v === vi)
    if (!list.length) return
    for (const part of ['leaf', 'trunk'] as const) {
      const im = new THREE.InstancedMesh(v[part], mats.of[vi][part], list.length)
      list.forEach((t, i) => {
        im.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(t.s, t.s, t.s)))
        if (part === 'leaf') im.setColorAt(i, t.tint)
      })
      im.castShadow = im.receiveShadow = true
      im.frustumCulled = false
      group.add(im); models.push({ im, d: list.map(away) })
    }
  })

  // --- distant trees: billboards ---
  const { material: bm, uModel, dispose: dropCards } = treeCards(renderer, vars), shade = canopyMap([...near, ...far], vars, -420, 130, -190, 90)
  const bg = new THREE.InstancedBufferGeometry()
  const pl = new THREE.PlaneGeometry(1, 1); pl.translate(0, 0.5, 0)
  bg.index = pl.index; bg.attributes.position = pl.attributes.position; bg.attributes.uv = pl.attributes.uv
  // near trees have a picture too, to stand in for the model when the going is slow
  const all = [...far, ...near].sort((a, b) => away(a) - away(b)), modelled = new Set(near) // near first saves overdraw
  const ip = new Float32Array(all.length * 4), iq = new Float32Array(all.length * 4), ic = new Float32Array(all.length * 3), id = new Float32Array(all.length)
  all.forEach((t, i) => {
    const v = vars[t.v]
    ip.set([t.x, t.y, t.z, t.v], i * 4)
    iq.set([v.w * t.s, v.h * 1.03 * t.s, t.rot > 3.14 ? 1 : -1, v.broad ? 1 : 0], i * 4)
    ic.set([t.tint.r, t.tint.g, t.tint.b], i * 3)
    id[i] = modelled.has(t) ? away(t) : 1e4
  })
  bg.setAttribute('ip', new THREE.InstancedBufferAttribute(ip, 4))
  bg.setAttribute('iq', new THREE.InstancedBufferAttribute(iq, 4))
  bg.setAttribute('ic', new THREE.InstancedBufferAttribute(ic, 3))
  bg.setAttribute('id', new THREE.InstancedBufferAttribute(id, 1))
  bg.instanceCount = all.length
  const bb = new THREE.Mesh(bg, bm)
  bb.frustumCulled = false
  group.add(bb)

  // --- willows and brush along the banks ---
  const bushM = bushMaterial(), willows: [THREE.Matrix4, THREE.Color][][] = [[], [], []]
  let k = 0
  for (let t = 0; t < 5000 && k < 240; t++) {
    const x = -78 + r() * 114, side = r() < 0.72 ? -1 : 1, w = river.halfWidth(x)
    const n = side * (w + (side > 0 ? 6.5 : 1.2) + Math.pow(r(), 2) * 12), z = n + zc(x)
    if (Math.hypot(x - eye.x, z - eye.z) < 8 || (side > 0 && x > -14)) continue
    if (N.at(x * 0.13, n * 0.2 + 5) < -0.05) continue
    const s = 0.5 + Math.pow(r(), 1.4) * 1.25, wide = s * (0.95 + r() * 0.5), g = r()
    const c = g < 0.52 ? new THREE.Color(0.3 + r() * 0.16, 0.34 + r() * 0.06, 0.12) : g < 0.86 ? new THREE.Color(0.68, 0.48 + r() * 0.1, 0.11) : new THREE.Color(0.46, 0.14, 0.08)
    willows[k % 3].push([new THREE.Matrix4().compose(new THREE.Vector3(x, river.height(x, z) - 0.08, z), q.setFromAxisAngle(up, r() * 6.283), new THREE.Vector3(wide, s, wide)), c]); k++
  }
  const brush = willows.map((l, i) => {
    const im = new THREE.InstancedMesh(bushGeos()[i], bushM, l.length)
    l.forEach(([a, c], j) => { im.setMatrixAt(j, a); im.setColorAt(j, c) })
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; group.add(im)
    return { im, n: l.length }
  })

  // --- grass ---
  const gg = grassGeo(), gm = grassMaterial()
  const GN = 11500, tufts: { m: THREE.Matrix4; c: THREE.Color; x: number }[] = []
  k = 0
  const gt = new THREE.Color()
  for (let t = 0; t < 60000 && k < GN; t++) {
    const x = -62 + Math.pow(r(), 0.75) * 92, side = r() < 0.6 ? -1 : 1, w = river.halfWidth(x)
    const nb = side > 0 ? 4 + Math.pow(r(), 1.4) * 12 : 0.55 + Math.pow(r(), 2.1) * 24
    const n = side * (w + nb), z = n + zc(x)
    if (Math.hypot(x - eye.x, z - eye.z) < 3) continue
    if (N.at(x * 0.25, n * 0.3 + 30) + (nb < 3 ? 0.4 : 0) < -0.12) continue
    const s = 0.7 + r() * 1.05
    const mt = new THREE.Matrix4().compose(new THREE.Vector3(x, river.height(x, z) - 0.04, z), q.setFromAxisAngle(up, r() * 6.283), new THREE.Vector3(s * 1.25, s, s * 1.25))
    const dry = N.at(x * 0.09 + 3, z * 0.09) * 0.5 + 0.35 + beat.light.aspen * 0.35 + (r() - 0.5) * 0.35
    gt.setRGB(0.17, 0.24, 0.055).lerp(new THREE.Color(0.56, 0.43, 0.16), smooth(0.15, 0.8, dry))
    tufts.push({ m: mt, c: gt.clone(), x }); k++
  }
  // in stretches along the bank, so those out of sight can be skipped
  const lawns: { im: THREE.InstancedMesh; n: number }[] = []
  for (let x0 = -62; x0 < 32; x0 += 9.4) {
    const l = tufts.filter((t) => t.x >= x0 && t.x < x0 + 9.4)
    if (!l.length) continue
    const gi = new THREE.InstancedMesh(gg, gm, l.length)
    l.forEach((t, i) => { gi.setMatrixAt(i, t.m); gi.setColorAt(i, t.c) })
    gi.computeBoundingSphere(); gi.boundingSphere!.radius += 1
    gi.receiveShadow = true
    gi.layers.set(1) // too fine to matter in the reflection
    group.add(gi); lawns.push({ im: gi, n: l.length })
  }

  return {
    group,
    detail(l) {
      for (const { im, d } of models) im.count = d.filter((v) => v < l.trees).length
      uModel.value = l.trees
      bg.instanceCount = Math.round(all.length * l.forest)
      for (const { im, n } of brush) im.count = Math.round(n * l.bushes)
      for (const { im, n } of lawns) im.count = Math.round(n * l.grass)
    },
    dispose() {
      // the trees, brush and grass themselves are kept for the next river
      group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose() })
      bg.dispose(); mats.dispose(); bushM.dispose(); gm.dispose(); dropCards(); shade.dispose()
      if (U.tCanopy.value === shade) U.tCanopy.value = null
    },
  }
}
