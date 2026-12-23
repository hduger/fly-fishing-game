import * as THREE from 'three'
import './style.css'
import { Game } from './game/game'
import { Particles } from './game/tackle'
import { bakeTextures } from './render/bake'
import { U } from './render/env'
import { Pipeline } from './render/pipeline'
import { Water } from './render/water'
import { Sound } from './ui/audio'
import { Hud } from './ui/hud'
import { BEATS } from './world/beats'
import { World } from './world/scene'

const canvas = document.getElementById('view') as HTMLCanvasElement
const hud = new Hud()

function boot() {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }) }
  catch { document.body.classList.add('loading'); hud.root.innerHTML = '<section class="menu"><div class="menu-in"><h1>Dead Drift</h1><p class="lede">This game needs WebGL 2, and your browser has it turned off or does not support it. Turn on hardware acceleration in your browser settings, then reload.</p></div></section>'; return }
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene(), overlay = new THREE.Scene()
  const cam = new THREE.PerspectiveCamera(54, 1, 0.12, 5000)
  cam.layers.enable(1)
  const { water: normals } = bakeTextures(renderer)
  const water = new Water(normals)
  const pipe = new Pipeline(renderer, water)
  const parts = new Particles()
  overlay.add(parts.points)
  const snd = new Sound()
  const game = new Game(cam, water, parts, hud, snd)
  scene.add(game.group)

  const best = Math.min(devicePixelRatio || 1, 1.5)
  let scale = Math.min(best, 1), ms = 16, cool = 3
  let world: World | null = null
  const load = (id: string) => {
    const beat = BEATS.find((b) => b.id === id)!
    if (world?.river.beat.id === id) return
    world?.dispose()
    world = new World(renderer, beat)
    scene.add(world.group); overlay.add(world.overlay)
    water.setRiver(world.river)
    pipe.grade.uExp.value = beat.light.exposure
    hud.setBeat(beat)
    game.enter(world)
    ms = 16; cool = 3 // building the scene is not a slow frame
  }
  /** Let the "walking in" state paint before the build blocks the thread. */
  const loadSoon = (id: string, then?: () => void) => {
    if (world?.river.beat.id === id) { then?.(); return }
    hud.busy(true)
    setTimeout(() => { load(id); hud.busy(false); then?.() }, 60)
  }

  // ---------- resolution follows frame time ----------
  const resize = () => {
    renderer.setPixelRatio(1)
    renderer.setSize(Math.round(innerWidth * scale), Math.round(innerHeight * scale), false)
    cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix()
    pipe.resize(innerWidth * scale, innerHeight * scale)
  }
  addEventListener('resize', resize); resize()
  const adapt = (dt: number) => {
    ms += (dt * 1000 - ms) * 0.05
    if ((cool -= dt) > 0) return
    const next = ms > 20.5 ? Math.max(0.55, scale * 0.87) : ms < 17.4 && scale < best ? Math.min(best, scale * 1.08) : scale
    if (Math.abs(next - scale) > 0.01) { const up = next > scale; scale = next; resize(); cool = up ? 6 : 1.5 } else cool = 1
  }

  // ---------- input ----------
  const point = (e: PointerEvent) => game.cursor.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
  addEventListener('pointermove', point)
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; point(e); snd.start(); game.press() })
  addEventListener('pointerup', (e) => { if (!e.button) game.release() })
  addEventListener('pointercancel', () => game.release())
  addEventListener('contextmenu', (e) => e.preventDefault())
  addEventListener('wheel', (e) => { if (game.mode === 'drift') game.line.length = Math.min(21, Math.max(3.5, game.line.length - e.deltaY * 0.003)) }, { passive: true })
  addEventListener('blur', () => { game.release(); game.mendUp(); game.feed = 0; down.clear(); steer() })
  // the same keys steer your feet while the line is in, and the line while it is out
  const down = new Set<string>(), DIR: Record<string, [number, number]> = { a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0], w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1] }
  const steer = () => { game.walk.x = game.walk.y = 0; for (const k of down) { game.walk.x += DIR[k][0]; game.walk.y += DIR[k][1] } }
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key.toLowerCase()
    if (game.mode === 'menu') return
    if (DIR[k]) { down.add(k); steer() }
    if (game.mode === 'landed') { if (k === 'enter' || k === ' ') { e.preventDefault(); game.letGo() } return }
    if (k === ' ') { e.preventDefault(); snd.start(); game.press() }
    else if (k === 'a' || k === 'arrowleft') game.mendDown(1)
    else if (k === 'd' || k === 'arrowright') game.mendDown(-1)
    else if (k === 'w' || k === 'arrowup') game.feed = 1
    else if (k === 's' || k === 'arrowdown') game.feed = -1
    else if (k === 'r') { game.reelIn(); steer() }
    else if (k === 'v') hud.on.read()
    else if (k === 'j') hud.toggleJournal()
    else if (k === 'm') hud.on.sound()
    else if (k === 'escape') hud.on.menu()
    else if (k === 't') game.swapRig()
    else if (k === 'q') game.setDepth(-1)
    else if (k === 'e') game.setDepth(1)
    else if (/^[1-4]$/.test(k)) game.pick(+k - 1)
  })
  addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase()
    if (down.delete(k)) steer()
    if (k === ' ') game.release()
    else if (['a', 'd', 'arrowleft', 'arrowright'].includes(k)) game.mendUp()
    else if (['w', 's', 'arrowup', 'arrowdown'].includes(k)) game.feed = 0
  })
  hud.on = {
    start: (id) => { snd.start(); loadSoon(id, () => { hud.showMenu(false); game.begin() }) },
    preview: (id) => loadSoon(id),
    fly: (id) => game.setFly(id), rig: (n) => game.swapRig(n), depth: (d) => game.setDepth(d),
    read: () => { game.read = !game.read; hud.setRead(game.read) },
    sound: () => hud.setSound(snd.toggle()),
    menu: () => { game.toMenu(); hud.showMenu(true) },
    release: () => game.letGo(),
    mendDown: (d) => game.mendDown(d), mendUp: () => game.mendUp(), feed: (d) => { game.feed = d }, reel: () => game.reelIn(), walk: (x, y) => { game.walk.x = x; game.walk.y = y },
  }
  hud.setSound(false)

  load(BEATS[0].id)
  hud.showMenu(true)

  const step = (dt: number) => { U.uTime.value += dt; game.update(dt) }
  let last = performance.now()
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const dt = (now - last) / 1000
    last = now
    if (!world || dt <= 0 || (import.meta.env.DEV && (window as unknown as { dd: { hold: boolean } }).dd?.hold)) return
    step(Math.min(dt, 0.05))
    pipe.render(scene, overlay, cam)
    if (dt < 0.1) adapt(dt)
  }
  requestAnimationFrame(frame)

  // dev-only handle for stepping the game without waiting on real time
  if (import.meta.env.DEV) Object.assign(window, { dd: { U, hold: false, game, step, pipe, load, renderer, cam, scene, water, hud, THREE, get scale() { return scale }, get ms() { return ms }, draw: () => pipe.render(scene, overlay, cam) } })
}
boot()
