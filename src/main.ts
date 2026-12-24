import * as THREE from 'three'
import './style.css'
import { Game } from './game/game'
import { Particles } from './game/tackle'
import { bakeTextures } from './render/bake'
import { U } from './render/env'
import { loadPhotos, photos } from './render/photos'
import { Pipeline } from './render/pipeline'
import { LEVELS, Scaler } from './render/scaler'
import { Water } from './render/water'
import { Sound } from './ui/audio'
import { Hud } from './ui/hud'
import { opening } from './ui/opening'
import { BEATS } from './world/beats'
import { World } from './world/scene'

const canvas = document.getElementById('view') as HTMLCanvasElement
const hud = new Hud()

async function boot() {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }) }
  catch { document.getElementById('opening')?.remove(); document.body.classList.add('loading'); hud.root.innerHTML = '<section class="menu"><div class="menu-in"><h1>Dead Drift</h1><p class="lede">This game needs WebGL 2, and your browser has it turned off or does not support it. Turn on hardware acceleration in your browser settings, then reload.</p></div></section>'; return }
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = THREE.PCFShadowMap

  // sharp enough, without asking a small graphics chip to fill a 4K screen
  const best = Math.min(devicePixelRatio || 1, 1.5, Math.max(0.6, Math.sqrt(3.2e6 / (innerWidth * innerHeight))))
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
  const chip = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  /** The browser is drawing on the processor: hardware acceleration is off or missing. */
  const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(chip)
  let kept = NaN
  try { kept = Number(localStorage.getItem('dead-drift-rung') ?? NaN) } catch { /* private window */ }
  const res = new Scaler(best, software ? 99 : Number.isInteger(kept) ? kept : undefined)
  hud.noChip(software)
  /** The photographed stone: fetched while everything else is being built, if this computer is up to using it. */
  let stones = 0
  const getStones = () => loadPhotos(renderer, () => { U.uPhoto.value = LEVELS[res.level].photo ? 1 : 0; res.settle() }, (s) => { stones = s; if (waiting) void opening.step(0.6 + 0.15 * s) })
  let waiting = false
  const wanted = LEVELS[res.level].photo && !software
  if (wanted) void getStones()
  const drag = software ? 7 : 1 // everything takes about this much longer without a graphics chip
  await opening.step(0.38, 'Tying on a fly', 1.3 * drag)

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
    dress()
    res.settle() // building the scene is not a slow frame
  }
  const bake = () => {
    if (!world) return
    // shadows of the full scenery, without anything that moves
    world.detail(LEVELS[LEVELS.length - 1])
    const out = [game.group, ...world.trout.map((t) => t.model.root)], was = out.map((o) => o.visible)
    out.forEach((o) => { o.visible = false }); cam.updateMatrixWorld(); pipe.bakeShadows(scene, cam); out.forEach((o, i) => { o.visible = was[i] })
  }
  /** Puts the present level of detail to work. */
  const dress = () => {
    const l = LEVELS[res.level]
    if (!world) return
    game.coat(l.fur); U.uLite.value = res.level ? 0 : 1
    if (!l.shadow) bake()
    world.detail(l); pipe.setLevel(l)
    U.uPhoto.value = l.photo && photos ? 1 : 0
    if (l.photo && !software) void getStones()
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
    renderer.setSize(Math.round(innerWidth * res.scale), Math.round(innerHeight * res.scale), false)
    cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix()
    pipe.resize(innerWidth * res.scale, innerHeight * res.scale)
  }
  addEventListener('resize', resize); resize()
  addEventListener('visibilitychange', () => res.settle()) // a pause is not a slow frame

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
    // while developing, Shift+B and Shift+L send for a bear or a lion
    if (import.meta.env.DEV && e.shiftKey && (k === 'b' || k === 'l')) { game.startAttack(k === 'b' ? 'bear' : 'lion'); return }
    if (DIR[k]) { down.add(k); steer() }
    if (game.mode === 'attack' || game.mode === 'mauled') { if (k === ' ') e.preventDefault(); if (k === 'escape') hud.on.menu(); else game.react(k); return }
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
    else if (/^[1-6]$/.test(k)) game.pick(+k - 1)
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
    release: () => game.letGo(), react: (k) => game.react(k), revive: () => game.revive(),
    mendDown: (d) => game.mendDown(d), mendUp: () => game.mendUp(), feed: (d) => { game.feed = d }, reel: () => game.reelIn(), walk: (x, y) => { game.walk.x = x; game.walk.y = y },
  }
  hud.setSound(false)

  hud.root.inert = true // nothing to press until the river is there
  await opening.step(0.58, 'Filling the river', 1.2 * drag)
  load(BEATS[0].id)
  hud.showMenu(true)

  const step = (dt: number) => { U.uTime.value += dt; game.update(dt) }
  const draw = () => {
    const quick = game.mode === 'attack'
    if (pipe.quick && !quick && !LEVELS[res.level].shadow) dress() // the animal's shadow should not stay behind
    if (world?.shifted) { world.shifted = false; if (!LEVELS[res.level].shadow) { bake(); world.detail(LEVELS[res.level]) } }
    pipe.quick = quick; pipe.render(scene, overlay, cam)
  }
  if (wanted && stones < 1) {
    waiting = true
    await opening.step(0.6 + 0.15 * stones, 'Setting the stones')
    await opening.upTo(6000, getStones())
    waiting = false
  }
  await opening.step(0.97, software ? 'Letting the mist in. This can take half a minute on this computer.' : 'Letting the mist in', 3 * drag)
  step(1 / 60); draw() // the first picture takes longest, so take it behind the curtain
  let last = performance.now()
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const dt = (now - last) / 1000
    last = now
    if (!world || dt <= 0 || (import.meta.env.DEV && (window as unknown as { dd: { hold: boolean } }).dd?.hold)) return
    const was = res.level
    if (!document.hidden && res.update(dt)) { // before drawing: a resized canvas is blank until the next draw
      if (res.level !== was) dress()
      resize()
    }
    if (res.suits !== null && res.suits !== kept) { kept = res.suits; try { localStorage.setItem('dead-drift-rung', String(kept)) } catch { /* private window */ } }
    // several short steps for one long frame, so a slow computer plays at the right speed
    for (let left = Math.min(dt, 0.4); left > 1e-4; left -= 0.05) step(Math.min(left, 0.05))
    draw()
  }
  requestAnimationFrame(frame)
  res.settle()
  hud.root.inert = false
  void opening.done()

  // dev-only handle for stepping the game without waiting on real time
  if (import.meta.env.DEV) Object.assign(window, { dd: { U, hold: false, game, step, pipe, load, renderer, cam, scene, water, hud, THREE, res, resize, dress, get scale() { return res.scale }, get ms() { return res.ms }, draw } })
}
boot().catch((e) => { console.error(e); opening.fail('Something went wrong while opening the river. Reload the page to try again.') })
