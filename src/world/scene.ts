import * as THREE from 'three'
import { Trout } from '../fish/trout'
import { Hatch } from '../game/tackle'
import { buildMoose } from '../beasts/moose'
import { applyLight } from '../render/env'
import { LEVELS, type Level } from '../render/scaler'
import type { Beat } from './beats'
import { rng } from './noise'
import { buildPlants } from './plants'
import { buildLongLand } from './longland'
import { buildLongLife } from './longlife'
import { Herd } from './herd'
import { River, findLies, zc } from './river'
import { buildRocks } from './rocks'
import { buildSky, buildTerrain } from './terrain'

export const EYE_H = 2.55

/** Everything that belongs to one stretch of river. */
export class World {
  readonly river: River
  readonly group = new THREE.Group()
  readonly overlay = new THREE.Group()
  /** The trout about. On a long river they come and go as you walk. */
  readonly trout: Trout[] = []
  /** Where the angler stands. Wading moves it. */
  readonly eye: THREE.Vector3
  readonly env: THREE.Texture
  /** The shadows have been moved to a new stretch, so any that were drawn once need drawing again. */
  shifted = false
  /** Brings the ground, plants, light and trout along with you. Does nothing on the short rivers. */
  follow: (all?: boolean) => void = () => {}
  /** Moose across the river, on the rivers that have them. */
  readonly herd: Herd | null = null
  /** Lets the moose get on with their day. */
  graze: (dt: number) => void = () => {}
  private off: (() => void)[] = []
  /** Thins out or fills in the scenery. */
  detail: (l: Level) => void

  constructor(renderer: THREE.WebGLRenderer, beat: Beat) {
    applyLight(beat)
    const river = (this.river = new River(beat))
    this.eye = new THREE.Vector3(0, EYE_H, river.anglerN + zc(0))
    const l = beat.light

    const sky = buildSky(l.clouds, l.zenith, l.horizon)
    const es = new THREE.Scene(); es.add(sky)
    const pm = new THREE.PMREMGenerator(renderer)
    const ert = pm.fromScene(es, 0.01, 1, 6000)
    pm.dispose()
    this.env = ert.texture
    es.remove(sky)

    this.group.add(sky)
    let scenery: (() => void)[], walkOn: ((x: number, z: number, all: boolean) => void) | null = null
    if (beat.reach) {
      const land = buildLongLand(river), life = buildLongLife(renderer, river)
      this.detail = (l) => { land.detail(l.ground); life.detail(l) }
      walkOn = (x, z, all) => { land.follow(x); life.follow(x, z, all) }
      this.group.add(land.group, life.group)
      scenery = [() => land.dispose(), () => life.dispose()]
      if (beat.moose) {
        const herd = (this.herd = new Herd(river, beat.moose, life.trunks)), seen = buildMoose(herd, river)
        this.graze = (dt) => { herd.update(dt, this.eye); seen.update(dt, this.eye) }
        this.group.add(seen.group); scenery.push(() => seen.dispose())
      }
    } else {
      const terrain = buildTerrain(river, this.eye.x, this.eye.z), rocks = buildRocks(river, this.eye), plants = buildPlants(renderer, river, this.eye)
      this.detail = (l) => { terrain.detail(l.ground); rocks.detail(l.ground); plants.detail(l) }
      this.group.add(terrain.group, rocks.group, plants.group)
      scenery = [() => terrain.dispose(), () => rocks.dispose(), () => plants.dispose()]
    }
    this.detail(LEVELS[LEVELS.length - 1])

    const sun = new THREE.DirectionalLight(l.sun, l.sunI)
    const az = THREE.MathUtils.degToRad(l.sunAz), el = THREE.MathUtils.degToRad(l.sunEl)
    const c = new THREE.Vector3(-5, 0, this.eye.z - 10)
    sun.target.position.copy(c)
    sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(85).add(c)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const s = sun.shadow.camera
    s.left = s.bottom = -29; s.right = s.top = 29; s.near = 1; s.far = 175
    s.layers.enable(1)
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.035
    this.group.add(sun, sun.target, new THREE.HemisphereLight(l.sky, l.ground, l.ambI))

    const home = new Map<Trout, number>(), lies = findLies(river)
    const settle = (i: number) => { const t = new Trout(lies[i], river, this.env); home.set(t, i); this.trout.push(t); this.group.add(t.model.root) }
    if (walkOn) {
      const go = walkOn, ray = sun.position.clone().sub(c).normalize(), side = new THREE.Vector3(0, 1, 0).cross(ray).normalize(), top = ray.clone().cross(side), texel = (s.right - s.left) / 2048
      let lit = NaN, looked = NaN
      this.follow = (all = false) => {
        const { x, z } = this.eye
        go(x, z, all)
        if (all || !(Math.abs(x - lit) < 5)) {
          // in whole steps of the shadow map, so shadows do not crawl as the light moves with you
          lit = x; c.set(x - 5, 0, z - 10)
          const a = c.dot(side), b = c.dot(top)
          c.addScaledVector(side, Math.round(a / texel) * texel - a).addScaledVector(top, Math.round(b / texel) * texel - b)
          sun.target.position.copy(c); sun.position.copy(ray).multiplyScalar(85).add(c); this.shifted = true
        }
        if (!all && Math.abs(x - looked) < 2) return
        looked = x
        for (let i = this.trout.length - 1; i >= 0; i--) {
          const t = this.trout[i]
          if (t.busy || Math.abs(t.lie.x - x) < 52) continue
          t.model.root.removeFromParent(); t.model.dispose(); home.delete(t); this.trout.splice(i, 1)
        }
        const here = new Set(home.values())
        lies.forEach((k, i) => { if (!here.has(i) && Math.abs(k.x - x) < 40) settle(i) })
      }
      this.follow(true)
    } else lies.forEach((_, i) => settle(i))

    const r = rng(beat.seed)
    const hatch = new Hatch(beat.hatch === 'hopper' ? 60 : 190, zc, r, beat.reach ? beat.halfWidth : 0)
    this.overlay.add(hatch.points)

    this.off = [...scenery, () => ert.dispose(), () => sun.shadow.map?.dispose(),
      () => { sky.geometry.dispose(); (sky.material as THREE.Material).dispose() },
      () => { hatch.points.geometry.dispose(); (hatch.points.material as THREE.Material).dispose() },
      () => this.trout.forEach((t) => t.model.dispose())]
  }
  dispose() { this.group.removeFromParent(); this.overlay.removeFromParent(); this.off.forEach((f) => f()) }
}
