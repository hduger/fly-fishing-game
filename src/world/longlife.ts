import * as THREE from 'three'
import type { Level } from '../render/scaler'
import { rng, smooth } from './noise'
import { weedAt } from './longland'
import { barkTexture, broadleaf, bushKit, conifer, firTexture, grassKit, leafTexture, treeCards, treeMaterials, type TreeGeo } from './plants'
import { zc, type River } from './river'
import { boulder, driftLog, rockMaterial } from './rocks'

interface Tree { x: number; y: number; z: number; s: number; v: number; rot: number; tint: THREE.Color; d: number }
/** The scenery near you is grown in cells this long, and cleared away behind you. */
const CELL = 10, SIGHT = 62, NEAR = 36, MODELS = 26

/** Ribbons of water weed, rooted at the origin and streaming downstream (+x). */
function weedTuft(r: () => number) {
  const p: number[] = [], c: number[] = [], n: number[] = []
  for (let i = 0; i < 14; i++) {
    const z0 = (r() - 0.5) * 0.7, x0 = (r() - 0.5) * 0.5, l = 0.45 + r() * 0.75, h = 0.25 + r() * 0.5, w = 0.008 + r() * 0.012, sway = (r() - 0.5) * 0.35, tone = 0.7 + r() * 0.5
    const at = (t: number, s: number) => { p.push(x0 + l * Math.pow(t, 1.35), h * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.6), z0 + sway * t * t + Math.sin(t * 7 + i) * 0.03 + s * w * (1 - 0.6 * t)); const k = tone * (0.35 + 0.8 * t); c.push(k, k, k); n.push(-0.3, 1, s * 0.4) }
    for (let j = 0; j < 4; j++) { const a = j / 4, b = (j + 1) / 4; at(a, -1); at(a, 1); at(b, -1); at(a, 1); at(b, 1); at(b, -1) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
  return g
}

/** Trees, brush, grass, weed and stones along a river you can walk. What you see depends only on where you are. */
export function buildLongLife(renderer: THREE.WebGLRenderer, river: River) {
  const { beat } = river, reach = beat.reach!, { land } = reach, N = river.noise
  const group = new THREE.Group(), r = rng(beat.seed * 77 + 5), ranch = land.woods === 'lodgepole', green = land.dry < 0
  const fir = firTexture(), lf = leafTexture(), bark = barkTexture(false, ranch ? '#6b5442' : '#a39a8a'), white = barkTexture(true)

  // --- trees ---
  // cottonwoods: tall, wide and grey-barked. Lodgepoles: thin, with a bare trunk below the crown.
  const cotton = (seed: number, h: number, w: number): TreeGeo => ({ ...broadleaf(seed, h, w, 760), white: false })
  const vars: TreeGeo[] = ranch
    ? [conifer(1, 15, 1.9, 0.26), conifer(2, 17, 2.1, 0.32), conifer(3, 12, 1.9, 0.14), broadleaf(4, 10, 2.2, 640), broadleaf(5, 8, 2.5, 640)]
    : [conifer(1, 15, 2.5), conifer(2, 18, 2.7), conifer(3, 12, 2.7), cotton(14, 14, 4.1), cotton(15, 12, 4.6)]
  const tintOf = (broad: boolean) => {
    const c = new THREE.Color()
    if (!broad) { const v = 0.8 + r() * 0.5; return c.setRGB(v * (0.85 + r() * 0.3), v, v * (0.8 + r() * 0.3)) }
    if (green) { const v = 0.85 + r() * 0.3; return c.setRGB(0.36 * v, (0.52 + r() * 0.08) * v, 0.11 * v) }
    const t = r()
    return t < 0.66 ? c.setRGB(0.86, 0.52 + r() * 0.11, 0.05) : t < 0.94 ? c.setRGB(0.55, 0.52, 0.08) : c.setRGB(0.78, 0.36, 0.05)
  }
  const trees: Tree[] = []
  const plant = (x: number, z: number, broad: boolean, s: number, sink = 0.15) => {
    const y = river.height(x, z)
    trees.push({ x, y: y - sink, z, s, v: broad ? 3 + Math.floor(r() * 2) : Math.floor(r() * 3), rot: r() * 6.283, tint: tintOf(broad), d: 0 })
  }
  const span = reach.up + reach.down, ends = 300
  const along = () => -reach.up - ends + r() * (span + ends * 2)
  if (ranch) {
    // open meadow, with timber along its edge that closes in past both ends of the walk
    const edge = (x: number, side: number) => (side < 0 ? 215 : 74) * (1 - 0.86 * smooth(reach.up + 10, reach.up + 190, Math.abs(x))) * (1 + 0.32 * N.at(x * 0.009 + side * 5, 3))
    for (let i = 0; i < 40000 && trees.length < 9000; i++) {
      const x = along() * 1.25, side = r() < 0.62 ? -1 : 1, e = edge(x, side), nb = e + Math.pow(r(), 2.1) * 150
      if (N.at(x * 0.03, nb * 0.03) < -0.42 + 0.4 * (r() - 0.5)) continue
      plant(x, zc(x) + side * (river.halfWidth(x) + nb), r() < 0.04, 0.72 + r() * 0.42)
    }
    // a few that got away: lone pines and aspen clumps out in the grass
    for (let i = 0; i < 26; i++) {
      const x = -reach.up + r() * span, side = r() < 0.6 ? -1 : 1, nb = side < 0 ? 5 + r() * 90 : 20 + r() * 34, broad = r() < 0.45
      if (Math.abs(x) < 30 && side < 0) continue // the view across from the start
      for (let k = 0, n = broad ? 3 + Math.floor(r() * 4) : 1 + Math.floor(r() * 2.4); k < n; k++) { const px = x + (r() - 0.5) * 8; plant(px, zc(px) + side * (river.halfWidth(px) + nb + (r() - 0.5) * 6), broad, 0.6 + r() * 0.5) }
    }
  } else {
    // cottonwood bottoms, thick in places and open in others
    for (let i = 0; i < 30000 && trees.length < 4300; i++) {
      const x = along(), side = r() < 0.6 ? -1 : 1, nb = side < 0 ? 3.5 + Math.pow(r(), 1.7) * 130 : 17 + Math.pow(r(), 1.5) * 120, w = river.halfWidth(x)
      const wall = river.profile(x).cliff
      if (side < 0 && wall > 1 && nb < 13) continue
      if (r() > 0.42 + N.at(x * 0.018 + 9, nb * 0.03 + side * 7) * 1.25 + smooth(20, 90, nb) * 0.25) continue
      if (nb < 11 && r() < 0.4) continue
      const z = zc(x) + side * (w + nb), broad = r() < 0.86 - 0.55 * smooth(30, 120, nb) - 0.5 * smooth(1, 12, wall)
      plant(x, z, broad, (broad ? 0.75 + r() * 0.75 : 0.6 + r() * 0.75) * (nb < 8 ? 0.8 : 1))
    }
    // timber on the valley sides
    for (let i = 0, n = 0; i < 40000 && n < 6600; i++) {
      const x = along() * 1.35, side = r() < 0.7 ? -1 : 1, nb = 70 + Math.pow(r(), 0.85) * 560, z = zc(x) + side * (river.halfWidth(x) + nb)
      if (N.at(x * 0.01 + 3, z * 0.01) * 0.9 + N.at(x * 0.045, z * 0.045) * 0.4 + smooth(70, 200, nb) * 0.45 < 0.16) continue
      if (river.height(x, z) > 190 * (0.7 + r() * 0.5)) continue
      plant(x, z, N.at(x * 0.008 + 50, z * 0.008) > 0.16 && r() < 0.75, 0.75 + r() * 0.65, 0.4); n++
    }
  }
  // and across the river, well past either end, where the valley closes
  for (let i = 0; i < 700; i++) {
    const x = (r() < 0.5 ? -1 : 1) * (Math.max(reach.up, reach.down) + 430 + r() * 260), z = zc(x) + (r() - 0.5) * 130
    if (river.height(x, z) > 0.25) plant(x, z, !ranch && r() < 0.5, 0.75 + r() * 0.5)
  }
  // gravel islands grow a crown of young trees
  for (const o of reach.islands) for (let i = 0; i < o.l * (ranch ? 0.15 : 0.55); i++) {
    const a = r() * 6.283, q = Math.sqrt(r()) * 0.62, x = o.x + Math.cos(a) * o.l * q, n = o.n + Math.sin(a) * o.w * q
    if (river.height(x, n + zc(x)) > 0.2) plant(x, n + zc(x), !ranch || r() < 0.5, 0.32 + r() * 0.34)
  }

  const mats = treeMaterials(vars, fir, lf, bark, white), { rt, material, uModel } = treeCards(renderer, vars, fir, lf, bark, white)
  const dummy = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  const models = vars.map((v, i) => {
    const leaf = new THREE.InstancedMesh(v.leaf, mats[i].leaf, MODELS), trunk = new THREE.InstancedMesh(v.trunk, mats[i].trunk, MODELS)
    leaf.setColorAt(0, new THREE.Color())
    for (const im of [leaf, trunk]) { im.castShadow = true; im.frustumCulled = false; im.count = 0; im.visible = false; group.add(im) }
    trunk.receiveShadow = true
    return { leaf, trunk, d: [] as number[] }
  })
  const bg = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(1, 1); pl.translate(0, 0.5, 0)
  bg.index = pl.index; bg.attributes.position = pl.attributes.position; bg.attributes.uv = pl.attributes.uv
  const M = trees.length, attr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(M * n), n).setUsage(THREE.DynamicDrawUsage)
  const ip = attr(4), iq = attr(4), ic = attr(3), id = attr(1)
  bg.setAttribute('ip', ip); bg.setAttribute('iq', iq); bg.setAttribute('ic', ic); bg.setAttribute('id', id)
  const cards = new THREE.Mesh(bg, material); cards.frustumCulled = false; group.add(cards)

  /** Nearest first saves painting trees behind trees; the closest few are full models. */
  const arrange = (ex: number, ez: number) => {
    for (const t of trees) t.d = Math.hypot(t.x - ex, t.z - ez)
    trees.sort((a, b) => a.d - b.d)
    for (const m of models) { m.d.length = 0 }
    for (let i = 0; i < M; i++) {
      const t = trees[i], v = vars[t.v], m = models[t.v], solid = i < MODELS && t.d < NEAR
      ip.setXYZW(i, t.x, t.y, t.z, t.v); iq.setXYZW(i, v.w * t.s, v.h * 1.03 * t.s, t.rot > 3.14 ? 1 : -1, v.broad ? 1 : 0); ic.setXYZ(i, t.tint.r, t.tint.g, t.tint.b)
      id.setX(i, solid ? t.d : 1e4)
      if (!solid) continue
      const k = m.d.push(t.d) - 1
      dummy.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(t.s, t.s, t.s))
      m.leaf.setMatrixAt(k, dummy); m.trunk.setMatrixAt(k, dummy); m.leaf.setColorAt(k, t.tint)
    }
    for (const a of [ip, iq, ic, id]) a.needsUpdate = true
    for (const m of models) { m.leaf.instanceMatrix.needsUpdate = m.trunk.instanceMatrix.needsUpdate = m.leaf.instanceColor!.needsUpdate = true }
    solid()
  }
  let level: Level
  const solid = () => { for (const m of models) { const n = m.d.filter((d) => d < level.trees).length; for (const im of [m.leaf, m.trunk]) { im.count = n; im.visible = n > 0 } } }

  // --- what grows and lies close by, a cell at a time ---
  const { bush, bushM } = bushKit(r, lf), { gg, gm } = grassKit(r), stone = rockMaterial(), weed = weedTuft(r)
  const big = [boulder(1, 9), boulder(2, 9), boulder(3, 9)], small = [boulder(1, 4), boulder(2, 4), boulder(3, 4)], rough = [boulder(1, 2), boulder(2, 2), boulder(3, 2)]
  interface Cell { group: THREE.Group; thin: { im: THREE.InstancedMesh; n: number; kind: 'grass' | 'bushes' }[]; stones: { im: THREE.InstancedMesh; v: number }[] }
  const cells = new Map<number, Cell>()

  const mesh = (c: Cell, g: THREE.BufferGeometry, m: THREE.Material, list: [THREE.Matrix4, THREE.Color?][], shadow: boolean) => {
    const im = new THREE.InstancedMesh(g, m, list.length)
    list.forEach(([a, b], i) => { im.setMatrixAt(i, a); if (b) im.setColorAt(i, b) })
    im.castShadow = shadow; im.receiveShadow = true
    im.computeBoundingSphere(); im.boundingSphere!.radius += 1
    c.group.add(im)
    return im
  }
  const grow = (i: number): Cell => {
    const r = rng(beat.seed * 9176 + i * 7919), c: Cell = { group: new THREE.Group(), thin: [], stones: [] }, x0 = i * CELL
    const at = (x: number, y: number, z: number, turn: number, sx: number, sy: number, lean = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, lean, 'ZYX')), new THREE.Vector3(sx, sy, sx))
    // grass
    const tufts: [THREE.Matrix4, THREE.Color][] = [], tall = ranch ? 1.12 : 1
    for (let t = 0, n = ranch ? 1350 : 900; t < n; t++) {
      const x = x0 + r() * CELL, side = r() < (ranch ? 0.42 : 0.55) ? -1 : 1, w = river.halfWidth(x)
      const nb = side > 0 && !ranch ? 4.6 + Math.pow(r(), 1.4) * 13 : 0.35 + Math.pow(r(), 1.8) * (ranch ? 17 : 12), n2 = side * (w + nb), z = n2 + zc(x)
      if (side < 0 && nb > 3.4 && river.profile(x).cliff > 1) continue
      if (N.at(x * 0.25, n2 * 0.3 + 30) + (nb < 3 ? 0.4 : 0) < (ranch ? -0.35 : -0.12)) continue
      const s = (0.7 + r() * 1.05) * tall * (side > 0 && nb < 4 ? 0.62 : 1) // trodden down where people walk
      const dry = Math.min(1, Math.max(0, N.at(x * 0.09 + 3, z * 0.09) * 0.5 + 0.35 + land.dry * 0.5 + (r() - 0.5) * 0.35))
      tufts.push([at(x, river.height(x, z) - 0.04, z, r() * 6.283, s * 1.25, s), new THREE.Color(0.17, 0.26, 0.055).lerp(new THREE.Color(0.56, 0.43, 0.16), smooth(0.15, 0.8, dry))])
    }
    for (const o of reach.islands) if (Math.abs(o.x - x0 - CELL / 2) < o.l + CELL) for (let t = 0; t < 260; t++) {
      const x = x0 + r() * CELL, n = o.n + (r() * 2 - 1) * o.w, z = n + zc(x), y = river.height(x, z), s = 0.6 + r() * 0.8
      if (y > (ranch ? 0.08 : 0.24)) tufts.push([at(x, y - 0.04, z, r() * 6.283, s * 1.25, s), new THREE.Color(0.24, 0.3, 0.07).lerp(new THREE.Color(0.5, 0.4, 0.15), Math.max(0, land.dry) * r())])
    }
    if (tufts.length) { const im = mesh(c, gg, gm, tufts, false); im.layers.set(1); c.thin.push({ im, n: tufts.length, kind: 'grass' }) }
    // weed: the same tufts, laid over by the current under the surface
    if (land.weed) {
      const l: [THREE.Matrix4, THREE.Color][] = []
      for (let t = 0; t < 620; t++) {
        const x = x0 + r() * CELL, w = river.halfWidth(x), n = (r() * 2 - 1) * (w - 0.8), k = weedAt(river, x, n)
        if (r() > k * 0.75) continue
        const z = n + zc(x), d = -river.height(x, z), s = Math.min(1.5, d * 1.25) * (0.7 + r() * 0.5), g = 0.75 + r() * 0.5
        if (d < 0.2) continue
        l.push([at(x, -d - 0.02, z, (r() - 0.5) * 0.5, s * 1.5, s * 0.8), new THREE.Color(0.17 * g, 0.27 * g, 0.06 * g)])
      }
      if (l.length) { const im = mesh(c, weed, gm, l, false); im.layers.set(1); c.thin.push({ im, n: l.length, kind: 'grass' }) }
    }
    // willows and brush
    const l: [THREE.Matrix4, THREE.Color][] = []
    for (let t = 0; t < (ranch ? 9 : 30); t++) {
      const x = x0 + r() * CELL, side = r() < 0.7 ? -1 : 1, w = river.halfWidth(x), n = side * (w + (side > 0 ? 13 : 1.3) + Math.pow(r(), 2) * 12), z = n + zc(x)
      if (N.at(x * 0.13, n * 0.2 + 5) < (ranch ? 0.16 : -0.05) || (side < 0 && river.profile(x).cliff > 1 && w - n > 4)) continue
      l.push(willow(x, z, 0.55 + r() * 0.95))
    }
    function willow(x: number, z: number, s: number): [THREE.Matrix4, THREE.Color] {
      const g = r()
      return [at(x, river.height(x, z) - 0.08, z, r() * 6.283, s * 1.25, s), green ? new THREE.Color(0.2 + r() * 0.08, 0.34 + r() * 0.06, 0.1) : g < 0.45 ? new THREE.Color(0.3 + r() * 0.1, 0.36, 0.09) : g < 0.85 ? new THREE.Color(0.64, 0.44, 0.07) : new THREE.Color(0.55, 0.17, 0.06)]
    }
    for (const o of reach.islands) for (let t = 0; t < 5; t++) {
      const x = x0 + r() * CELL, n = o.n + (r() * 2 - 1) * o.w * 0.7
      if (river.island(x, n) < 0.8 && Math.abs(x - o.x) < o.l) l.push(willow(x, n + zc(x), 0.5 + r() * 0.8))
    }
    if (l.length) c.thin.push({ im: mesh(c, bush, bushM, l, true), n: l.length, kind: 'bushes' })
    // stones
    const pick = ((i % 3) + 3) % 3, s: [THREE.Matrix4][] = [], b: [THREE.Matrix4][] = []
    const turned = (x: number, y: number, z: number, k: number, flat: number): [THREE.Matrix4] => [new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.4, r() * 6.283, (r() - 0.5) * 0.4)), new THREE.Vector3(k, k * flat, k * (0.8 + r() * 0.3)))]
    for (let t = 0; t < 74 * land.stones; t++) {
      const x = x0 + r() * CELL, w = river.halfWidth(x), deep = r() < 0.42, side = r() < 0.55 ? 1 : -1
      const n = deep ? (r() * 2 - 1) * w * 0.9 : side * (w + (r() - 0.45) * (side > 0 && !ranch ? 6 : 1.8)), z = n + zc(x), y = river.height(x, z)
      const k = deep ? 0.12 + Math.pow(r(), 3) * 0.3 : 0.08 + Math.pow(r(), 4) * (side > 0 ? 0.36 : 0.62)
      if (deep ? -y < k * 0.9 : Math.abs(y) > 1.4) continue
      s.push(turned(x, y + k * 0.12, z, k, 0.6 + r() * 0.25))
    }
    const wall = river.profile(x0 + CELL / 2).cliff
    for (let t = 0; t < wall * 0.7; t++) { // broken rock at the foot of a cliff
      const x = x0 + r() * CELL, z = zc(x) - river.halfWidth(x) - (r() * 5 - 0.8), k = 0.25 + Math.pow(r(), 2) * 0.95
      b.push(turned(x, river.height(x, z) + k * 0.2, z, k, 0.65 + r() * 0.3))
    }
    for (const k of beat.rocks) if (k.x >= x0 && k.x < x0 + CELL) {
      const d = river.depthAt(k.x, k.n), top = k.h ?? 0.24 + k.r * 0.38, hh = (d + top) * 0.58, wide = Math.max(k.r * 1.12, hh * 0.72) // broad enough at the base not to look like a post
      b.push(turned(k.x, top - hh * 0.92, k.n + zc(k.x), wide, hh / wide))
    }
    if (s.length) c.stones.push({ im: mesh(c, small[pick], stone, s, true), v: pick })
    if (b.length) c.stones.push({ im: mesh(c, big[pick], stone, b, true), v: pick + 3 })
    trim(c)
    return c
  }
  const trim = (c: Cell) => {
    for (const t of c.thin) t.im.count = Math.round(t.n * (t.kind === 'grass' ? level.grass : level.bushes))
    for (const t of c.stones) t.im.geometry = t.v < 3 ? (level.ground === 1 ? small : rough)[t.v] : (level.ground === 1 ? big : small)[t.v - 3]
  }
  const clear = (c: Cell) => { c.group.removeFromParent(); for (const t of [...c.thin, ...c.stones]) t.im.dispose() }

  // logs left on the bars and islands by high water
  const { log, wood } = driftLog(), logs = new THREE.InstancedMesh(log, wood, ranch ? 5 : 15)
  for (let i = 0; i < logs.count; i++) {
    const o = reach.islands[i], x = o ? o.x - o.l * 0.75 : -reach.up + (span * (i + 0.5)) / logs.count + (r() - 0.5) * 18, far = r() < 0.75
    const w = river.halfWidth(x), n = o ? o.n + o.w * 0.4 : far ? -w - 0.5 : w + 9, a = 0.5 + r() * 0.6, z = n + zc(x), k = 0.6 + r() * 0.5
    const lies = river.profile(x).cliff > 2 && far ? 0 : k
    logs.setMatrixAt(i, dummy.compose(new THREE.Vector3(x, Math.max(0.16, river.height(x, z)) + 0.2 * k, z), q.setFromUnitVectors(up, new THREE.Vector3(o ? 0.9 : -Math.cos(a), far && !o ? -0.1 : 0.02, Math.sin(a)).normalize()), new THREE.Vector3(lies, lies, lies)))
  }
  logs.castShadow = logs.receiveShadow = true; logs.frustumCulled = false; group.add(logs)

  let ax = NaN
  return {
    group,
    /** Trees out in the open across the river, for animals to walk around. */
    trunks: trees.filter((t) => { const back = -river.toN(t.x, t.z) - river.halfWidth(t.x); return back > -12 && back < 110 }).map(({ x, z }) => ({ x, z })),
    /** Keeps the scenery around you. Grows one cell at a time while you walk, or all of it at once. */
    follow(x: number, z: number, all = false) {
      if (!(Math.abs(x - ax) < 6)) { ax = x; arrange(x, z) }
      const i0 = Math.floor((x - SIGHT) / CELL), i1 = Math.floor((x + SIGHT) / CELL)
      for (const [i, c] of cells) if (i < i0 - 1 || i > i1 + 1) { clear(c); cells.delete(i) }
      const need: number[] = []
      for (let i = i0; i <= i1; i++) if (!cells.has(i)) need.push(i)
      need.sort((a, b) => Math.abs((a + 0.5) * CELL - x) - Math.abs((b + 0.5) * CELL - x))
      for (const i of all ? need : need.slice(0, 1)) { const c = grow(i); cells.set(i, c); group.add(c.group) }
    },
    detail(l: Level) {
      level = l
      uModel.value = l.trees; bg.instanceCount = Math.round(M * l.forest)
      solid(); for (const c of cells.values()) trim(c)
    },
    dispose() {
      for (const c of cells.values()) clear(c)
      for (const m of models) { m.leaf.dispose(); m.trunk.dispose() }
      logs.dispose()
      for (const v of vars) { v.leaf.dispose(); v.trunk.dispose() }
      for (const m of mats) { m.leaf.dispose(); m.trunk.dispose() }
      for (const g of [bg, bush, gg, weed, log, ...big, ...small, ...rough]) g.dispose()
      for (const m of [material, bushM, gm, stone, wood]) m.dispose()
      rt.dispose(); for (const t of [fir, lf, bark, white]) t.dispose()
    },
  }
}
