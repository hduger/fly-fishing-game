import * as THREE from 'three'
import { Trout } from '../fish/trout'
import { Hatch } from '../game/tackle'
import { applyLight } from '../render/env'
import { LEVELS, type Level } from '../render/scaler'
import type { Beat } from './beats'
import { rng } from './noise'
import { buildPlants } from './plants'
import { River, zc } from './river'
import { buildRocks } from './rocks'
import { buildSky, buildTerrain } from './terrain'

export const EYE_H = 2.55

/** Everything that belongs to one stretch of river. */
export class World {
  readonly river: River
  readonly group = new THREE.Group()
  readonly overlay = new THREE.Group()
  readonly trout: Trout[]
  /** Where the angler stands. Wading moves it. */
  readonly eye: THREE.Vector3
  readonly env: THREE.Texture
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

    const terrain = buildTerrain(river, this.eye.x, this.eye.z)
    const rocks = buildRocks(river, this.eye)
    const plants = buildPlants(renderer, river, this.eye)
    this.detail = (l) => { terrain.detail(l.ground); rocks.detail(l.ground); plants.detail(l) }
    this.detail(LEVELS[LEVELS.length - 1])
    this.group.add(sky, terrain.group, rocks.group, plants.group)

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

    this.trout = beat.lies.map((k) => new Trout(k, river, this.env))
    for (const t of this.trout) this.group.add(t.model.root)

    const r = rng(beat.seed)
    const hatch = new Hatch(beat.hatch === 'hopper' ? 60 : 190, zc, r)
    this.overlay.add(hatch.points)

    this.off = [() => rocks.dispose(), () => plants.dispose(), () => ert.dispose(), () => sun.shadow.map?.dispose(),
      () => { terrain.dispose(); sky.geometry.dispose(); (sky.material as THREE.Material).dispose() },
      () => { hatch.points.geometry.dispose(); (hatch.points.material as THREE.Material).dispose() },
      () => this.trout.forEach((t) => t.model.dispose())]
  }
  dispose() { this.group.removeFromParent(); this.overlay.removeFromParent(); this.off.forEach((f) => f()) }
}
