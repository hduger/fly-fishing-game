import * as THREE from 'three'
import { patch } from '../render/env'
import type { Trout } from '../fish/trout'
import type { Water } from '../render/water'
import type { Sound } from '../ui/audio'
import type { Catch, Hud, Ring } from '../ui/hud'
import { clamp, damp, lerp, smooth } from '../world/noise'
import { zc, type Flow } from '../world/river'
import { EYE_H, type World } from '../world/scene'
import { Ambush } from './ambush'
import { BEASTS, Prowl, type Attack, type BeastId } from './attack'
import { DRY, FLIES, NYMPHS, flySpec, isNymph, type FlyId } from './flies'
import { NymphRig } from './nymph'
import { MAX_PUSH, Wader, depthName, noticeRange } from './wade'
import { FlyLine, N, gradeStroke, loopTime, type Grade } from './line'
import { LineRibbon, type Particles, Rod, Tippet, buildFly, buildIndicator } from './tackle'

type Mode = 'menu' | 'ready' | 'back' | 'fwd' | 'fall' | 'drift' | 'fight' | 'landed' | 'attack' | 'mauled'
const SAVE = 'dead-drift', MOOSE = 'dead-drift-moose'
const deg = THREE.MathUtils.degToRad

export class Game {
  mode: Mode = 'menu'
  readonly rod = new Rod()
  readonly line = new FlyLine()
  readonly ribbon = new LineRibbon()
  readonly group = new THREE.Group()
  world!: World
  /** Cursor in -1..1, y up. */
  cursor = new THREE.Vector2(0, -0.1)
  read = false
  /** Which way the player wants to wade: x downstream, y out from the bank. */
  readonly walk = { x: 0, y: 0 }
  feed = 0
  private fly: THREE.Group
  private flyId: FlyId = 'adams'
  private rig = new NymphRig()
  private bobber = buildIndicator()
  private tippet = new Tippet()
  /** The fly you last used from each box. */
  private last: { dry: FlyId; nymph: FlyId } = { dry: 'adams', nymph: 'hares' }
  private dip = 0
  private ticks = 0
  private nymphCasts = 0
  private net = buildNet()
  private yaw = -1.34
  private pitch = -0.035
  private fov = 54
  private aim = new THREE.Vector3()
  private aimRaw = new THREE.Vector3()
  private held = false
  private st = 0
  private T = 1
  private form = 0.55
  private falses = 0
  private kick = new THREE.Vector3()
  private free = 0
  private dragT = 0
  private charge = -1
  private chargeDir: 1 | -1 = 1
  private flick = { t: 9, dir: 1 }
  private landT = 0
  private f: Flow = { x: 0, z: 0, speed: 0 }
  private fish: Trout | null = null
  private fight = { stamina: 1, tension: 0.3, over: 0, slack: 0, run: 0, rest: 0, heading: 0, jump: -1, jumpH: 0.6, hold: 1, vx: 0, vz: 0, click: 0, bowed: false, age: 0 }
  private catches: Catch[] = []
  private casts = 0
  private mends = 0
  private bob = 0
  private hands = 0
  private wader!: Wader
  private ground = 0
  private fightClick = 0
  private waded = 0
  private wadeT = 9
  /** Turns the view the way you are walking, on rivers you can walk along. */
  private turn = 0
  private where = ''
  private spot = new THREE.Vector2()
  private wake = 0
  /** Parties of moose already pointed out, how long you have had the next in view, and time to their next ripple. */
  private spotted = new Set<number>()
  private spyT = 0
  private stir = 0
  private look = new THREE.Vector3()
  private menuT = 0
  private ambush: Ambush
  private prowl = new Prowl()
  private due: BeastId | null = null
  private fate: Attack | null = null
  private roll = 0
  /** Seconds since you last touched anything, and where the cursor was then. */
  private idle = 0
  private lastCursor = new THREE.Vector2()

  constructor(private cam: THREE.PerspectiveCamera, private water: Water, private parts: Particles, private hud: Hud, private snd: Sound) {
    this.fly = buildFly(FLIES[0])
    this.group.add(this.rod.group, this.ribbon.mesh, this.fly, this.bobber, this.tippet.line, this.net)
    this.net.visible = false
    this.ambush = new Ambush(water, parts, snd)
    this.group.add(this.ambush.group)
    try { this.catches = JSON.parse(localStorage.getItem(SAVE) ?? '[]') } catch { this.catches = [] }
    hud.catches = this.catches
    try { hud.moose = Number(localStorage.getItem(MOOSE)) || 0 } catch { /* private window */ }
    hud.setFly(this.flyId); hud.setDepth(this.rig.tether)
  }
  private get nymph() { return isNymph(this.flyId) }
  /** Rod and line are out of sight: a trout is in the net, or you are on your back. */
  private get stowed() { return this.mode === 'landed' || this.mode === 'attack' || this.mode === 'mauled' }

  enter(world: World) {
    this.world = world; this.where = ''; this.spotted.clear(); this.spyT = 0
    this.fish = null
    this.net.visible = false
    this.hud.hideCatch(); this.ambush.enter(world)
    this.snd.river(world.river.beat.baseSpeed + 0.4)
    this.aim.set(-3, 0, zc(-3) - 1)
    this.bank()
  }
  /** Back to where you walked in. */
  private bank(x = 0) {
    const { river, eye } = this.world
    this.wader = new Wader(river, Math.random, x)
    this.ground = river.height(x, this.wader.z)
    this.walk.x = this.walk.y = 0; this.wadeT = 9; this.turn = 0
    eye.set(x, EYE_H, this.wader.z)
    this.world.follow(true)
  }
  begin() { this.bank(); this.reset(); this.prowl.reset(); this.mode = 'ready'; this.casts = this.catches.length ? 9 : 0 }
  toMenu() { this.ambush.cancel(); this.due = null; this.hud.prompt(null); this.hud.hurt(0, 0, 0); this.roll = 0; this.bank(); this.mode = 'menu'; this.hud.hideCatch(); this.net.visible = false; this.fish = null; this.charge = -1 }

  private reset() {
    this.mode = 'ready'; this.held = false; this.charge = -1; this.free = 0; this.falses = 0
    this.line.hang(this.rod.tip, 2.1); this.rig.hang(this.line.fly); this.dip = 0
  }
  setFly(id: FlyId) {
    if (id === this.flyId || this.mode === 'fight' || this.stowed) return
    this.flyId = id
    this.group.remove(this.fly)
    this.fly.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.fly = buildFly(flySpec(id))
    this.last[isNymph(id) ? 'nymph' : 'dry'] = id
    this.group.add(this.fly)
    this.hud.setFly(id)
    this.snd.click()
    if (this.mode !== 'menu') { this.reset(); this.hud.flash(flySpec(id).note) }
  }
  /** Fly 1 to 4 in the box you have open. */
  pick(i: number) { const f = (this.nymph ? NYMPHS : DRY)[i]; if (f) this.setFly(f.id) }
  /** Switch between dry flies and a nymph under an indicator. */
  swapRig(to = !this.nymph) { if (to !== this.nymph) this.setFly(this.last[to ? 'nymph' : 'dry']) }
  /** Slide the indicator: + fishes deeper. */
  setDepth(dir: number) {
    if (!this.nymph || this.mode === 'fight' || this.stowed) return
    this.rig.adjust(dir); this.hud.setDepth(this.rig.tether); this.snd.click()
  }

  // ---------- input ----------
  press() {
    if (this.held) return
    this.held = true
    if (this.mode === 'ready') { this.line.length = 5.5; this.form = 0.55; this.falses = 0; this.stroke('back') }
    else if (this.mode === 'drift' || this.mode === 'fall') this.lift()
    else if (this.mode === 'fwd') { this.judge(); this.falses++; this.stroke('back') }
  }
  release() {
    if (!this.held) return
    this.held = false
    if (this.mode === 'back') { this.judge(); this.stroke('fwd') }
  }
  /** Bring the line in, which frees your hands to wade. */
  reelIn() {
    if (this.mode !== 'drift' && this.mode !== 'fall') return
    this.mode = 'ready'; this.charge = -1; this.free = 0; this.falses = 0; this.held = false
    this.snd.swish(0.2)
  }
  mendDown(dir: 1 | -1) { if ((this.mode === 'drift' || this.mode === 'fall') && this.charge < 0) { this.charge = 0; this.chargeDir = dir } }
  mendUp() {
    if (this.charge < 0) return
    const power = clamp(this.charge), dir = this.chargeDir
    this.charge = -1
    if (this.mode !== 'drift' && this.mode !== 'fall') return
    const { river } = this.world, r = this.line.read(river), mid = this.line.node(N >> 1)
    river.flow(mid.x, mid.z, this.f)
    const s = Math.max(0.05, Math.hypot(this.f.x, this.f.z))
    const right = dir === r.dir || r.need < 0.14
    this.line.startMend(power, (-this.f.x / s) * dir, (-this.f.z / s) * dir, right ? 1 : 0)
    this.flick = { t: 0, dir }
    this.snd.swish(power * 0.6)
    this.mends++
    const tooMuch = power > r.ideal + 0.2
    if (!right) this.hud.word(dir > 0 ? 'Wrong way, mend down' : 'Wrong way, mend up', '#ff6242')
    else if (tooMuch) { this.hud.word('Moved the fly', '#ff6242'); const f = this.line.fly; this.water.ring(f.x, f.z, 0.3); this.near(f.x, f.z, 2.4, 0.22) }
    else if (power < r.ideal - 0.2) this.hud.word('Too short')
    else this.hud.word('Clean mend', '#8fd6c4')
  }

  /** Picking up: a hook set if a trout has the fly, otherwise the start of a new cast. */
  private lift() {
    const f = this.line.fly
    const t = this.world.trout.find((q) => q.busy)
    if (t?.state === 'take') {
      const good = this.nymph ? t.t < 0.85 : t.t > 0.14 && t.t < 1.0
      this.startFight(t, good ? 1 : 0.6)
      this.hud.flash(good ? 'Fish on!' : 'Lightly hooked. Easy.')
      return
    }
    if (this.nymph && this.mode === 'drift') {
      if (this.rig.snagged) this.hud.word('Popped it loose')
      else if (!t && this.rig.since < 0.8) this.hud.word('Just the bottom')
      this.rig.free()
    }
    if (t) { this.hud.flash(t.state === 'rise' ? 'Too soon. Let it turn down with the fly.' : 'You pulled it away from a looker', true); t.spook(0.5) }
    if (this.mode === 'drift') { this.water.ring(f.x, f.z, 0.34, 0.8); this.parts.splash(f.x, 0, f.z, 7, 1.1); this.snd.dimple(); this.near(f.x, f.z, 1.6, 0.35) }
    this.line.length = clamp(Math.hypot(f.x - this.rod.tip.x, f.z - this.rod.tip.z), 4.5, 16)
    this.form = 0.6; this.falses = 0
    this.stroke('back')
  }
  private near(x: number, z: number, r: number, k: number) {
    for (const t of this.world.trout) { const d = Math.hypot(t.pos.x - x, t.pos.z - z); if (d < r && t.state !== 'hooked') t.spook(k * (1.3 - d / r)) }
  }

  // ---------- casting ----------
  private need() { return clamp(Math.hypot(this.aim.x - this.world.eye.x, this.aim.z - this.world.eye.z) - 1.5, 3.5, 16.5) }
  private stroke(m: 'back' | 'fwd') {
    this.mode = m; this.st = 0; this.T = loopTime(this.line.length) * (this.nymph ? 1.1 : 1); this.charge = -1; this.free = 0
    const a = this.az()
    this.kick.set(Math.sin(a), 0.1, -Math.cos(a)).multiplyScalar(m === 'back' ? 0.85 : -0.95)
    this.snd.swish(clamp(this.line.length / 15))
  }
  private judge(): Grade {
    const g = gradeStroke(this.st, this.T)
    this.hud.stroke(g)
    const need = this.need(), d = need - this.line.length
    if (g === 'perfect') { this.form = Math.min(1, this.form + 0.24); this.snd.perfect() }
    else if (g === 'good') this.form = Math.min(1, this.form + 0.07)
    else { this.form = Math.max(0.08, this.form - 0.34); if (g === 'early') this.snd.crack() }
    const shoot = g === 'perfect' ? 2.6 : g === 'good' ? 1.5 : -1
    this.line.length = clamp(this.line.length + (shoot < 0 ? shoot : clamp(d, -shoot, shoot)), 4.5, 16.5)
    if (this.falses > 4) for (const t of this.world.trout) if (Math.hypot(t.pos.x - this.aim.x, t.pos.z - this.aim.z) < 2.6) t.spook(0.12)
    return g
  }
  private az() { return Math.atan2(this.aim.x - this.world.eye.x, -(this.aim.z - this.world.eye.z)) }
  private landing() {
    const { eye } = this.world, a = this.az(), d = Math.min(this.line.length, this.need()) + 1.5
    return { x: eye.x + Math.sin(a) * d, z: eye.z - Math.cos(a) * d }
  }

  private present() {
    const { river } = this.world, p = this.landing()
    const miss = Math.pow(1 - this.form, 1.3) * 1.5, a = Math.random() * 6.283
    let x = p.x + Math.cos(a) * miss, z = p.z + Math.sin(a) * miss * 0.8
    if (this.form < 0.3) { x = lerp(this.world.eye.x, x, 0.72); z = lerp(this.world.eye.z, z, 0.72); this.hud.word('Piled up', '#ff6242') }
    const w = river.halfWidth(x) - 0.35, n = clamp(river.toN(x, z), -w, w)
    z = n + zc(x)
    // a cast onto an island falls back to the water in front of it
    if (river.beat.reach) for (let i = 0; i < 40 && river.island(x, river.toN(x, z)) < 1.35; i++) { x += (this.world.eye.x - x) * 0.04; z += (this.world.eye.z - z) * 0.04 }
    this.line.layDown(this.rod.tip, x, z, 0.16 + 0.3 * this.form + (this.form < 0.3 ? 0.7 : 0), Math.random() * 6)
    this.mode = 'fall'; this.landT = 0; this.free = 0; this.casts++; this.ticks = 0; if (this.nymph) this.nymphCasts++
  }

  private touchdown() {
    const f = this.line.fly, hard = 1 - this.form
    this.mode = 'drift'; this.landT = 0; this.free = 0; this.dragT = 0
    this.water.ring(f.x, f.z, 0.12 + hard * 0.4)
    for (let i = 8; i < N - 4; i += 7) { const q = this.line.node(i); if (q.y < 0.1) this.water.ring(q.x, q.z, 0.06 + hard * 0.16, 0.35) }
    if (hard > 0.5) { this.parts.splash(f.x, 0, f.z, 9, 1.2); this.snd.splash(0.25) } else this.snd.dimple()
    if (hard > 0.35) this.near(f.x, f.z, 2.1, hard * 0.75)
    if (this.nymph) { this.water.ring(f.x, f.z, 0.3, 0.6); this.parts.splash(f.x, 0, f.z, 5, 0.9); this.near(f.x, f.z, 1.5, 0.3) } // a bead lands with a plop
  }

  // ---------- fight ----------
  private startFight(t: Trout, hold: number) {
    this.fish = t; t.hook(); this.mode = 'fight'; this.charge = -1
    this.fight = { stamina: 1, tension: 0.45, over: 0, slack: 0, run: 1.2, rest: 0, heading: 2.6, jump: -1, jumpH: 0.6, hold, vx: 0, vz: 0, click: 0, bowed: false, age: 0 }
    this.water.ring(t.pos.x, t.pos.z, 0.55, 0.9); this.parts.splash(t.pos.x, 0, t.pos.z, 26, 2.2); this.snd.splash(0.8)
    this.kick.set(0, 0.7, 0.5)
    for (const o of this.world.trout) if (o !== t && Math.hypot(o.pos.x - t.pos.x, o.pos.z - t.pos.z) < 2.5) o.spook(0.5)
  }

  private updateFight(dt: number) {
    const t = this.fish!, k = this.fight, { river, eye } = this.world, tip = this.rod.tip
    const size = clamp(0.45 + t.lb * 0.2, 0.45, 1.35) * t.spec.fight
    const ox = t.pos.x - eye.x, oz = t.pos.z - eye.z, dist = Math.hypot(ox, oz) || 1
    const running = k.run > 0
    if (running) { k.run -= dt; if (k.run <= 0) k.rest = 0.7 + Math.random() * 1.5 + (1 - k.stamina) * 1.3 }
    else if ((k.rest -= dt) <= 0) {
      k.run = (0.8 + Math.random() * 1.7) * (0.4 + 0.6 * k.stamina)
      const roll = Math.random() // downstream, across, or up into the current
      k.heading = roll < 0.5 ? 0.25 + Math.random() * 0.5 : roll < 0.75 ? 1.2 + Math.random() * 0.7 : 2.5 + Math.random() * 0.5
      if (Math.random() < t.spec.jumps * k.stamina * 0.9 && k.stamina > 0.25) { k.jump = 0; k.jumpH = 0.45 + Math.random() * 0.45; k.bowed = !this.held; this.breach(t, 1) }
    }
    if (dist < 4 && k.stamina > 0.34 && !running) { k.run = 1.1; k.heading = 0.6 + Math.random() * 1.6 } // sees you and bolts

    // keep it in the river
    const n = river.toN(t.pos.x, t.pos.z), w = river.halfWidth(t.pos.x)
    if (n < -w + 1.3) k.heading = lerp(k.heading, -0.5, dt * 6)
    if (n > w - 2.2) k.heading = lerp(k.heading, 1.4, dt * 6)
    if (oz > -0.8) k.heading = lerp(k.heading, 1.4, dt * 7) // keep it in front of you
    if (ox > 9) k.heading = lerp(k.heading, 2.4, dt * 5)
    if (ox < -14) k.heading = lerp(k.heading, 0.6, dt * 5)

    const sp = (running ? 1.5 + size * 1.25 : 0.3) * (0.3 + 0.7 * k.stamina)
    river.flow(t.pos.x, t.pos.z, this.f)
    let vx = Math.cos(k.heading) * sp + this.f.x * 0.3 * (1 - k.stamina), vz = -Math.sin(k.heading) * sp
    const ux = ox / dist, uz = oz / dist
    let rad = vx * ux + vz * uz // speed straight away from you
    // rod low to the side opposite its run turns the fish and tires it faster
    const fx = this.toScreen(t.pos).x
    const against = running ? clamp((this.cursor.x - fx) * -Math.sign(vx) * 1.6) : 0
    const jumping = k.jump >= 0

    let want: number
    if (this.held) {
      want = 0.4 + 0.1 * size + Math.max(0, rad) * 0.3 * size + (running ? 0.2 * k.stamina : 0) + against * 0.05 + (jumping ? 0.6 : 0)
      const cut = Math.max(0, rad) * (0.62 + 0.15 * against)
      vx -= ux * cut; vz -= uz * cut; rad -= cut
      const reel = (running ? 0.25 : 1.25) * (1.25 - 0.55 * k.stamina)
      vx -= ux * reel; vz -= uz * reel
      k.click += dt * 9 * (running ? 0.4 : 1)
      this.rod.crank.rotation.x += dt * 8 // x is the spindle; this way winds line on
    } else {
      want = 0.17 + Math.max(0, rad) * 0.09 * size - Math.max(0, -rad) * 0.2 - (running ? 0 : 0.085)
      k.click += Math.max(0, rad) * dt * 17
      this.rod.crank.rotation.x -= Math.max(0, rad) * dt * 16
    }
    if (k.click > 1) { k.click %= 1; this.snd.click() }
    k.tension += (Math.max(0, want) - k.tension) * damp(jumping ? 9 : 4.2, dt)
    k.stamina = Math.max(0, k.stamina - dt * (0.012 + k.tension * 0.082 * (1 + 0.8 * against)) * (running ? 1.25 : 0.9) / Math.pow(0.55 + t.lb * 0.38, 0.62))

    k.vx += (vx - k.vx) * damp(6, dt); k.vz += (vz - k.vz) * damp(6, dt)
    t.pos.x += k.vx * dt; t.pos.z += k.vz * dt
    if (river.island(t.pos.x, river.toN(t.pos.x, t.pos.z)) < 1.4) { t.pos.x -= k.vx * dt; t.pos.z -= k.vz * dt; k.heading = -0.6 - Math.random() * 1.8; k.vx *= 0.5; k.vz *= 0.5 } // it will not beach itself
    const bed = river.height(t.pos.x, t.pos.z)

    if (jumping) {
      k.jump += dt / 0.85
      if (!this.held) k.bowed = true
      t.pos.y = 4 * k.jumpH * k.jump * (1 - k.jump) + 0.02
      t.pitch = lerp(1.0, -0.9, k.jump); t.roll = Math.sin(k.jump * 9) * 0.7
      if (k.jump >= 1) {
        k.jump = -1; this.breach(t, 1.2); k.rest = 0.5; k.run = 0
        if (k.bowed && !this.held) { k.stamina *= 0.9; this.hud.word('Good bow', '#8fd6c4') }
      }
    } else {
      const y = Math.max(bed + 0.12, lerp(-0.09, -0.3, k.stamina) - (running ? 0.05 : 0))
      t.pos.y += (y - t.pos.y) * damp(4, dt)
      t.pitch += (0.1 * (1 - k.stamina) - t.pitch) * damp(4, dt)
      t.roll += ((k.stamina < 0.25 ? 0.75 * (1 - k.stamina * 4) : 0) - t.roll) * damp(2, dt)
      if (running && t.pos.y > -0.3 && Math.random() < dt * 7) this.water.ring(t.pos.x, t.pos.z, 0.16, 0.5)
    }
    // facing: mostly along its own swimming, dragged toward the line when beaten
    const hx = lerp(Math.cos(k.heading), -ux, this.held ? 0.55 * (1 - k.stamina * 0.7) : 0), hz = lerp(-Math.sin(k.heading), -uz, this.held ? 0.55 * (1 - k.stamina * 0.7) : 0)
    t.face(Math.atan2(-hz, hx), 6, dt)
    t.animate(dt, running ? 1.4 : 0.5 + 0.3 * k.stamina, 0.15)

    // failure and success
    k.age += dt // the first moment is free: you are still holding from the hook set
    k.over = k.tension > 0.86 && k.age > 1.3 ? k.over + dt : Math.max(0, k.over - dt * 2)
    k.slack = k.tension < 0.1 ? k.slack + dt : Math.max(0, k.slack - dt * 1.5)
    if (k.over > 0.5) { this.snd.snap(); this.lose('Broke you off. Give line when it runs.'); return }
    if (k.slack > 2.4 * k.hold) { this.lose('It threw the hook. Keep the line tight.'); return }
    if (dist < 3.4 && k.stamina <= 0.36) { this.land(); return }

    const m = t.mouth
    this.line.tight(dt, tip, m, 0.45 * clamp(1 - k.tension * 1.6))
    this.line.length = dist
  }
  private breach(t: Trout, p: number) { this.water.ring(t.pos.x, t.pos.z, 0.5 * p, 1.1); this.water.ring(t.pos.x + 0.1, t.pos.z, 0.3 * p, 0.7); this.parts.splash(t.pos.x, 0, t.pos.z, 46, 2.7 * p); this.parts.splash(t.pos.x, 0, t.pos.z, 34, 1.5 * p); this.snd.splash(p) }
  private lose(msg: string) {
    const t = this.fish!
    t.release(t.pos.clone()); this.fish = null
    this.hud.flash(msg, true)
    this.reset()
  }

  private land() {
    const t = this.fish!
    this.mode = 'landed'; this.landT = 0; this.held = false; this.clearSpot()
    const c: Catch = { species: t.spec.id, inches: t.inches, lb: t.lb, beat: this.world.river.beat.id, fly: this.flyId, at: Date.now() }
    const best = this.catches.every((o) => o.species !== c.species || o.inches < c.inches)
    this.catches.push(c)
    try { localStorage.setItem(SAVE, JSON.stringify(this.catches.slice(-400))) } catch { /* private window: keep playing */ }
    this.snd.land(); this.snd.splash(0.5)
    this.hud.say('')
    this.net.visible = true
    this.net.scale.setScalar(t.len)
    this.hud.showCatch(c, best)
    this.line.hang(this.rod.tip, 1.5)
  }
  /** Open water in front of you to net the fish in, clear of boulders. */
  private clearSpot() {
    const { eye, river } = this.world
    for (const [dx, dz] of [[-0.6, -2.1], [-1.7, -2], [0.8, -2.1], [-0.6, -3], [-2.8, -1.8], [2, -2]]) {
      const x = eye.x + dx, z = eye.z + dz
      this.spot.set(x, z)
      if (river.height(x, z) < -0.12 && river.beat.rocks.every((r) => Math.hypot(x - r.x, z - zc(r.x) - r.n) > r.r * 1.2 + 0.7)) return
    }
  }
  letGo() {
    if (this.mode !== 'landed' || !this.fish) return
    const t = this.fish
    t.release(new THREE.Vector3(t.pos.x, -0.15, t.pos.z))
    this.breach(t, 0.6)
    this.fish = null; this.net.visible = false
    this.hud.hideCatch(); this.reset()
    this.hud.flash('Back it goes')
  }

  // ---------- attacks ----------
  /** Thins the fur when the going is slow. */
  coat(every: number) { this.ambush.coat(every) }
  /** Something comes for you. Called at random while you fish quietly; in the middle of a cast it waits for the fly to land. */
  startAttack(kind: BeastId) { if (!this.ambush.attack && this.mode !== 'menu') this.due = kind }
  /** A key pressed while you are on your back. */
  react(k: string) {
    if (this.mode === 'mauled') { if ((k === ' ' || k === 'enter') && this.landT > 0.6) this.revive() }
    else if (this.mode === 'attack') this.ambush.press(k)
  }
  revive() {
    if (this.mode !== 'mauled') return
    this.hud.hideCatch(); this.hud.hurt(0, 0, 0); this.ambush.cancel(); this.roll = 0
    this.bank(this.world.river.beat.reach ? this.wader.x : 0); this.reset(); this.prowl.reset()
    this.hud.flash('Back on the bank')
  }
  private updateAttack(dt: number) {
    const { ambush, hud } = this
    if (this.held || this.walk.x || this.walk.y || this.feed || this.lastCursor.distanceToSquared(this.cursor) > 1e-6) { this.idle = 0; this.lastCursor.copy(this.cursor) } else this.idle += dt
    const calm = (this.mode === 'ready' || this.mode === 'drift') && this.charge < 0 && this.idle < 25 && !hud.reading && !this.world.trout.some((t) => t.busy)
    if (!ambush.attack) { const k = this.prowl.update(dt, calm); if (k) this.startAttack(k) }
    if (this.due && (this.mode === 'ready' || this.mode === 'drift') && this.charge < 0) { ambush.start(this.due); this.due = null }
    // hooked up while it was still creeping in: it thinks better of it
    if (ambush.attack?.phase === 'stalk' && (this.mode === 'fight' || this.mode === 'landed' || this.mode === 'menu')) { ambush.cancel(); this.prowl.reset(Prowl.SAFE / 2) }
    this.fate = ambush.attack ?? this.fate
    const ev = ambush.update(dt, this.cam, this.yaw, this.pitch)
    if (ev === 'struck') {
      this.mode = 'attack'; this.held = false; this.charge = -1; this.free = 0
      hud.toggleJournal(false); hud.quiet(true); hud.say('')
      this.near(this.world.eye.x, this.world.eye.z, 8, 1)
    } else if (ev === 'saved') {
      hud.quiet(false); this.reset(); this.prowl.reset()
      hud.flash(`You shot the ${BEASTS[this.fate!.kind].name}. That was close.`)
    } else if (ev === 'mauled') { this.mode = 'mauled'; this.landT = 0; hud.showMauled(this.fate!) }
    if (this.mode === 'attack' || this.mode === 'mauled') hud.prompt(ambush.attack)
    hud.hurt(ambush.red, ambush.dark * 0.9, ambush.white)
  }

  // ---------- frame ----------
  private toScreen(p: { x: number; y: number; z: number }) { return new THREE.Vector3(p.x, p.y, p.z).project(this.cam) }
  private px(p: { x: number; y: number; z: number }) { const s = this.toScreen(p); return { x: (s.x * 0.5 + 0.5) * innerWidth, y: (-s.y * 0.5 + 0.5) * innerHeight } }

  update(dt: number) {
    const { eye, river } = this.world
    const { cam, line, rod } = this
    this.bob += dt; this.st += dt; this.landT += dt; this.flick.t += dt

    this.updateAttack(dt)
    if (this.mode !== 'menu' && !this.stowed) this.updateWade(dt)
    this.updateCamera(dt, eye)
    this.ambush.hold(cam)
    this.updateMoose(dt)
    if (this.mode !== 'menu' && !this.stowed) this.updateAim(dt, river, eye)

    // --- rod ---
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    const grip = new THREE.Vector3(0.27, -0.37 + Math.sin(this.bob * 1.1) * 0.003, -0.52)
    let elv = 34, stiff = 7, rodAz = this.az()
    const load = new THREE.Vector3()
    if (this.mode === 'back') { elv = this.st < 0.09 ? 88 : 122; stiff = 15; grip.y += 0.14 * smooth(0, 0.3, this.st) }
    else if (this.mode === 'fwd') { elv = 47; stiff = 16; grip.z -= 0.12 * smooth(0, 0.2, this.st) * (1 - smooth(0.3, 0.8, this.st)) }
    else if (this.mode === 'fall') { elv = 20; stiff = 5 }
    else if (this.mode === 'drift') { elv = 9; stiff = 4 }
    else if (this.mode === 'fight' && this.fish) {
      const top = THREE.MathUtils.radToDeg(this.pitch) + this.fov * 0.5 // the top of the view: keep the tip in it, to watch it load
      elv = top + (this.held ? 13 : 4) + 11 * this.fight.tension; stiff = 5
      const p = this.fish.pos, d = new THREE.Vector3(p.x, p.y, p.z).sub(rod.tip).normalize()
      load.copy(d).multiplyScalar(0.16 + this.fight.tension * 1.6)
      if (this.fish.pos.y < 0) load.x += Math.sin(this.bob * 17) * 0.03 * this.fight.stamina
      const fa = Math.atan2(p.x - eye.x, -(p.z - eye.z))
      rodAz = fa + clamp(this.cursor.x - this.toScreen(p).x, -1, 1) * 0.75
    } else if (this.mode === 'menu') { elv = 40; rodAz = this.yaw + 0.1 }
    if (this.flick.t < 0.5) { const q = Math.sin(Math.PI * clamp(this.flick.t / 0.5)); elv += 30 * q; rodAz += -this.flick.dir * 0.42 * q }
    if (this.charge >= 0) rodAz += this.chargeDir * 0.16 * clamp(this.charge)
    if (this.kick.lengthSq() > 1e-4) { load.add(this.kick); this.kick.multiplyScalar(Math.exp(-dt * 13)) }
    const g = new THREE.Vector3(cam.position.x + grip.x * cy - grip.z * sy, cam.position.y + grip.y, cam.position.z + grip.x * sy + grip.z * cy)
    // fighting a fish, the hands come up so the reel stays in the corner of the view at any zoom
    this.hands += ((this.mode === 'fight' ? 1 : 0) - this.hands) * damp(4, dt)
    if (this.hands > 0.002) {
      const h = 0.27, deep = h / Math.tan(deg(cam.fov) / 2)
      const up = new THREE.Vector3(h * Math.min(cam.aspect * 0.62, 1.1), -h * 0.42, -deep).applyMatrix4(cam.matrixWorld)
      g.lerp(up, this.hands)
    }
    rod.look.copy(cam.position); rod.px = (2 * Math.tan(deg(cam.fov) / 2)) / Math.max(1, innerHeight)
    rod.update(dt, g, elv, rodAz, load, stiff)
    rod.group.visible = !this.stowed

    // --- line ---
    const a = this.az(), ux = Math.sin(a), uz = -Math.cos(a)
    if (this.mode === 'back') {
      const x = this.st / this.T
      line.air(dt, rod.tip, -ux, -uz, Math.pow(clamp(x, 0, 1.02), 0.9), 0.3 + 0.5 * (1 - this.form), Math.max(0, this.st - this.T * 1.1), false, clamp(this.st / 0.22))
      if (x > 2.3) { this.form = 0.1; this.hud.word('Hit the bank behind you', '#ff6242'); this.held = false; this.snd.crack(); this.reset() }
    } else if (this.mode === 'fwd') {
      line.air(dt, rod.tip, ux, uz, Math.pow(clamp(this.st / this.T, 0, 1.02), 0.9), 0.26 + 0.55 * (1 - this.form), Math.max(0, this.st - this.T * 1.15), true, 1)
      if (this.st > this.T * 1.0 + Math.max(0.2, 0.27 * this.T)) this.present()
    } else if (this.mode === 'fall' || this.mode === 'drift') {
      if (this.feed) line.length = clamp(line.length + this.feed * 1.8 * dt, 3.5, 21)
      if (this.feed < 0 && line.length <= 3.5) { this.reelIn(); this.walk.x = this.walk.y = 0 } // still holding strip, not asking to walk
      if (this.charge >= 0) this.charge = Math.min(1, this.charge + dt / 0.8)
      const mouth = this.world.trout.find((t) => t.state === 'take')
      line.simulate(dt, rod.tip, river)
      if (this.mode === 'fall' && line.onWater) this.touchdown()
      if (this.mode === 'drift') this.updateDrift(dt)
      if (this.nymph) this.updateNymph(dt, mouth)
      else if (mouth) { const m = mouth.mouth, j = (N - 1) * 3; line.p[j] = m.x; line.p[j + 1] = Math.min(m.y, -0.02); line.p[j + 2] = m.z }
    } else if (this.mode === 'ready' || this.mode === 'menu' || this.mode === 'landed') {
      if (line.length > 2.2) { this.rod.crank.rotation.x += dt * 14; if ((this.fightClick += dt * 13) > 1) { this.fightClick = 0; this.snd.click() } }
      line.length = Math.max(2.1, line.length - dt * (3 + line.length))
      line.simulate(dt, rod.tip, river)
    } else if (this.mode === 'fight') this.updateFight(dt)

    // --- trout ---
    const f = this.nymph ? this.rig : line.fly
    const info = { x: f.x, y: f.y, z: f.z, nymph: this.nymph, onWater: line.onWater, drag: line.drag, free: this.free, id: this.flyId, active: this.mode === 'drift' }
    for (const t of this.world.trout) if (t.state !== 'hooked') t.update(dt, river, info, {
      rise: (q, big) => { const m = q.mouth; this.water.ring(m.x, m.z, big ? 0.42 : 0.24, 0.6); this.water.ring(m.x, m.z, big ? 0.26 : 0.14, 0.38); if (big) { this.parts.splash(m.x, 0, m.z, 8, 1.1); this.snd.sip() } else this.snd.dimple() },
      take: () => { if (this.nymph) this.snd.dimple() },
      refuse: (q, why) => { if (!this.nymph) this.water.ring(q.pos.x, q.pos.z, 0.16, 0.5); this.hud.flash(why === 'drag' ? `Refused: the ${this.nymph ? 'nymph' : 'fly'} was dragging` : `Refused: not eating the ${flySpec(this.flyId).name}`, true) },
      spat: () => this.hud.flash(this.nymph ? 'A trout had it. Set when the indicator dips.' : 'It spat the fly. Set sooner.', true),
    })
    if (this.mode === 'landed') this.updateLanded(dt)

    // --- fly on the end of the line ---
    const j = line.node(N - 2), ff = line.fly
    const at = this.nymph && this.mode !== 'fight' ? this.rig : ff
    this.fly.position.set(at.x, at.y + (this.mode === 'drift' && at.y > 0 ? 0.004 : 0), at.z)
    this.fly.rotation.y = Math.atan2(j.z - ff.z, ff.x - j.x) + Math.PI
    this.fly.visible = !this.stowed
    this.placeIndicator(dt)
    this.ribbon.mesh.visible = !this.stowed
    this.ribbon.uniforms.uHot.value += ((this.mode === 'drift' && line.drag > 0.16 ? 0.75 : this.mode === 'fight' ? smooth(0.7, 1, this.fight.tension) : 0) - this.ribbon.uniforms.uHot.value) * damp(6, dt)
    this.ribbon.update(line)
    this.water.uniforms.uReveal.value += ((this.read && !this.stowed && this.mode !== 'menu' ? 1 : 0) - this.water.uniforms.uReveal.value) * damp(6, dt)
    this.water.update(dt, river)
    this.parts.update(dt)
    this.updateHud(dt)
  }

  /** Everything under the indicator, and what the indicator shows of it. */
  private updateNymph(dt: number, eater?: Trout) {
    const { line, rig } = this, { river } = this.world, end = line.fly, j = (N - 1) * 3
    if (eater) { const m = eater.mouth; rig.x = m.x; rig.y = m.y; rig.z = m.z }
    else {
      const ev = rig.update(dt, end, this.mode === 'drift' || line.onWater, river, flySpec(this.flyId).sink!)
      if (ev === 'tick') { this.ticks++; this.dip = Math.max(this.dip, 0.35) }
    }
    if (eater || rig.snagged) {
      // the nymph has stopped, so the indicator stops with it and goes under
      const dx = end.x - rig.x, dz = end.z - rig.z, d = Math.hypot(dx, dz), max = Math.sqrt(Math.max(0.01, rig.len ** 2 - rig.y ** 2))
      if (d > max) { line.p[j] = rig.x + (dx / d) * max; line.p[j + 2] = rig.z + (dz / d) * max }
      const tight = eater ? smooth(0, 0.12, eater.t) : smooth(max * 0.8, max, d)
      this.dip += (tight * (eater ? 1 + 0.25 * Math.sin(this.bob * 21) : 0.7) - this.dip) * damp(16, dt)
    } else this.dip *= Math.exp(-dt * 5)
  }
  private placeIndicator(dt: number) {
    const { line, rig, bobber, tippet } = this, on = this.nymph && !this.stowed
    bobber.visible = tippet.line.visible = on
    if (!on) return
    let e = line.fly
    if (this.mode === 'fight') { // it slid up the line with the fish on
      const q = clamp(1 - rig.len / Math.max(line.length, 0.1)) * (N - 1), i = Math.min(N - 2, Math.floor(q)), a = line.node(i), b = line.node(i + 1), k = q - i
      e = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) }
      tippet.line.visible = false
    } else {
      if (this.mode !== 'drift' && this.mode !== 'fall') rig.update(dt, e, false, this.world.river, flySpec(this.flyId).sink!)
      tippet.set(e, rig, rig.len)
    }
    const afloat = this.mode === 'drift'
    bobber.position.set(e.x, e.y + (afloat ? 0.022 - this.dip * 0.13 + Math.sin(this.bob * 3.1) * 0.003 : 0), e.z)
    bobber.rotation.z = afloat ? Math.sin(this.bob * 2.3) * 0.12 + this.dip * 0.7 : 0
  }

  private updateDrift(dt: number) {
    const { line } = this, f = line.fly
    const bad = (line.drag > 0.16 || (this.nymph && this.rig.snagged)) && !line.mending
    this.dragT = bad ? this.dragT + dt : 0
    if (this.landT > 0.25) this.free = bad ? 0 : this.free + dt
    if (line.drag > 0.17 && line.onWater) { // a dragging fly cuts a little V
      this.wake += dt * (4 + line.drag * 10)
      if (this.wake > 1) { this.wake = 0; this.water.ring(f.x, f.z, clamp(line.drag * 0.3, 0.05, 0.22), 0.5) }
    }
  }

  private updateLanded(dt: number) {
    const t = this.fish!, l = t.len
    t.pos.set(this.spot.x, l * 0.052 + Math.sin(this.bob * 1.4) * 0.005, this.spot.y)
    t.yaw = Math.PI + 0.2 + Math.sin(this.bob * 0.5) * 0.16
    t.pitch = 0.03 + Math.sin(this.bob * 0.9) * 0.015; t.roll = -0.3
    const tired = Math.max(0, Math.sin(this.bob * 0.7) - 0.86) * 5
    t.animate(dt, 0.02 + tired, 0.14 + 0.12 * Math.sin(this.bob * 3.2))
    t.model.swim.uCurve.value = 0.34 + 0.05 * Math.sin(this.bob * 0.5) // it lies along the curve of the bag
    this.net.position.set(t.pos.x + l * 0.03, 0.0, t.pos.z - l * 0.015)
    if (Math.random() < dt * 5) { this.parts.splash(t.pos.x + (Math.random() - 0.5) * l * 0.6, l * 0.02, t.pos.z + 0.03, 1, 0.12); this.water.ring(t.pos.x + (Math.random() - 0.5) * l * 0.7, t.pos.z + 0.03, 0.05, 0.3) }
  }

  // ---------- wading ----------
  private updateWade(dt: number) {
    const { river, eye, trout } = this.world, w = this.wader
    const free = this.mode === 'ready'
    const ev = w.update(dt, free ? this.walk.x : 0, free ? this.walk.y : 0)
    this.wadeT = w.speed > 0.05 ? 0 : this.wadeT + dt
    if (ev === 'step') { this.waded++; this.snd.step(w.depth, w.stride); if (w.depth > 0.05) this.water.ring(w.x, w.z, 0.08 + w.noise * 0.3, 0.7) }
    else if (ev === 'slip') { this.hud.word('Slipped', '#ff6242'); this.snd.splash(0.6); this.water.ring(w.x, w.z - 0.4, 0.5, 1); this.parts.splash(w.x, 0, w.z - 0.9, 22, 1.8); this.kick.set(0, -0.3, 0.2) }
    else if (ev) this.hud.word(ev === 'deep' ? 'Too deep to stand' : 'Too fast to stand', '#ff6242')
    // knees and a short rocking step; you sink with the riverbed
    const y = EYE_H + 0.75 * (river.height(w.x, w.z) - this.ground)
    eye.x = w.x; eye.z = w.z
    if (river.beat.reach) this.updateWalk(dt)
    eye.y += (y + 0.022 * Math.min(1, w.speed) * Math.sin(w.gait * Math.PI * 2) - eye.y) * damp(7, dt)

    for (const t of trout) {
      if (t.state === 'hooked') continue
      const lie = t.state === 'spooked' ? t.lie : t.pos, dx = w.x - lie.x, dz = w.z - lie.z
      const n = river.toN(lie.x, lie.z), d = Math.hypot(dx, dz), R = noticeRange(dx, dz, w.noise, river.foam(lie.x, n), t.spec.wary)
      if (d > R) continue
      if (t.state === 'spooked') { t.stayAway(); continue }
      t.away = dx < 0 ? 1 : -1
      t.spook((0.2 + 0.9 * (1 - d / R)) * dt)
      if (t.gone) { this.hud.flash(w.noise > 0.35 ? 'It felt you coming' : 'It saw you', true); this.water.ring(t.pos.x, t.pos.z, 0.3, 0.9); this.snd.dimple() }
    }
  }

  /** Moose across the river: ripples round their legs, and a word when you spot some. */
  private updateMoose(dt: number) {
    const { herd, eye } = this.world
    this.world.graze(dt)
    if (!herd) return
    this.stir -= dt
    const splash = this.stir <= 0
    if (splash) this.stir = 0.55
    let spied = -1
    for (const m of herd.moose) {
      const d = Math.hypot(m.x - eye.x, m.z - eye.z)
      if (d > 85) continue
      if (splash && m.wet > 0.12) {
        const at = m.down > 0.8 ? 1 : 0.3 // round its muzzle while it pulls up weed
        if (m.speed > 0.3 || at === 1) this.water.ring(m.x + Math.cos(m.yaw) * at, m.z - Math.sin(m.yaw) * at, m.speed > 0.3 ? 0.4 : 0.2, 0.7)
        if (m.speed > 2) this.parts.splash(m.x, 0, m.z, 6, 1.6)
      }
      if (this.spotted.has(m.party)) continue
      this.look.set(m.x, 1.2, m.z).project(this.cam)
      if (this.look.z < 1 && Math.abs(this.look.x) < 0.8 && Math.abs(this.look.y) < 0.9) spied = m.party
    }
    const calm = (this.mode === 'ready' || this.mode === 'drift') && !this.ambush.attack && !this.world.trout.some((t) => t.busy)
    this.spyT = spied >= 0 && calm ? this.spyT + dt : 0
    if (this.spyT < 1.2) return
    this.spyT = 0; this.spotted.add(spied); this.hud.moose++
    this.hud.flash(`${herd.name(spied)}, across the river`)
    try { localStorage.setItem(MOOSE, String(this.hud.moose)) } catch { /* private window */ }
  }

  /** On a river you can walk: bring the scenery along, look where you are going, and say where that is. */
  private updateWalk(dt: number) {
    const w = this.wader, { river } = this.world, along = this.mode === 'ready' ? this.walk.x : 0
    this.turn += ((along && w.speed > 0.4 ? along * (along > 0 ? 0.95 : 0.6) * smooth(0.5, 1, w.stride) : 0) - this.turn) * damp(along ? 1.7 : 1.1, dt)
    this.world.follow()
    const m = Math.round(Math.abs(w.x) / 10) * 10, text = `${river.spot(w.x)}${m ? `, ${m} m ${w.x < 0 ? 'upstream' : 'downstream'}` : ''}`
    if (text !== this.where) { this.where = text; this.hud.where(text) }
  }

  private updateCamera(dt: number, eye: THREE.Vector3) {
    const { cam } = this
    if (this.mode === 'attack' || this.mode === 'mauled') {
      const v = this.ambush.view
      this.yaw = v.yaw; this.pitch = v.pitch; this.roll = v.roll; this.fov = v.fov
      cam.position.copy(v.pos); this.lens(); return
    }
    this.roll *= Math.exp(-dt * 5)
    let yaw = -0.44 + this.turn + this.cursor.x * 0.7, pitch = -0.19 + this.cursor.y * 0.13, fov = 54, k = 2.6
    const pos = new THREE.Vector3(eye.x, eye.y + Math.sin(this.bob * 0.9) * 0.006, eye.z)
    if (this.mode === 'menu') {
      this.menuT += dt
      const m = this.world.river.beat.reach?.menu ?? { yaw: -1.34, pitch: -0.035 }
      yaw = m.yaw + Math.sin(this.menuT * 0.07) * 0.1 + this.cursor.x * 0.05; pitch = m.pitch + this.cursor.y * 0.02; fov = 50; k = 1.2
      pos.y -= 0.7
    } else if (this.mode === 'drift' || this.mode === 'fall') fov = 45
    else if (this.mode === 'back' || this.mode === 'fwd') { fov = 60; pitch += 0.085; k = 3.2 } // look up at the loop
    else if (this.mode === 'fight' && this.fish) {
      const p = this.fish.pos
      yaw = lerp(yaw, Math.atan2(p.x - eye.x, -(p.z - eye.z)), 0.78); fov = clamp(60 - Math.hypot(p.x - eye.x, p.z - eye.z) * 1.6, 41, 52) // lean in on a far fish
      pitch = lerp(pitch, -Math.atan2(eye.y, Math.hypot(p.x - eye.x, p.z - eye.z)) + 0.13, 0.8)
    } else if (this.mode === 'landed' && this.fish) {
      const t = this.fish, l = t.len, wide = cam.aspect > 1.1
      pos.set(t.pos.x + (wide ? l * 0.2 : 0), 0.03 + l * 0.82, t.pos.z + l * (wide ? 1.65 : 2.9)); yaw = wide ? 0.03 : 0; pitch = wide ? -0.2 : -0.44; fov = 42; k = 5
    }
    this.yaw += (yaw - this.yaw) * damp(k, dt); this.pitch += (pitch - this.pitch) * damp(k, dt); this.fov += (fov - this.fov) * damp(2.2, dt)
    if (cam.position.distanceTo(pos) > 30) cam.position.copy(pos)
    cam.position.lerp(pos, damp(this.mode === 'landed' ? 3.4 : this.mode === 'ready' && cam.position.distanceTo(pos) < 0.8 ? 12 : 4.5, dt))
    this.lens()
  }
  private lens() {
    const { cam } = this
    cam.rotation.set(this.pitch, -this.yaw, this.roll, 'YXZ')
    cam.fov = cam.aspect < 1 ? this.fov * 1.25 : this.fov
    cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    this.ribbon.uniforms.uPx.value = (2 * Math.tan(deg(cam.fov) / 2)) / innerHeight
    this.parts.setHeight(innerHeight / (2 * Math.tan(deg(cam.fov) / 2)))
  }

  private updateAim(dt: number, river: World['river'], eye: THREE.Vector3) {
    const d = new THREE.Vector3(this.cursor.x, this.cursor.y, 0.5).unproject(this.cam).sub(this.cam.position).normalize()
    const t = d.y < -0.02 ? -this.cam.position.y / d.y : 60
    this.aimRaw.copy(this.cam.position).addScaledVector(d, Math.min(t, 60)); this.aimRaw.y = 0
    let dx = this.aimRaw.x - eye.x, dz = Math.min(-0.6, this.aimRaw.z - eye.z)
    const l = Math.hypot(dx, dz), c = clamp(l, 4.2, 18); dx *= c / l; dz *= c / l
    let x = eye.x + dx, z = eye.z + dz
    const w = river.halfWidth(x) - 0.3
    z = Math.max(z, zc(x) - w); x = clamp(x, eye.x - 17, eye.x + 14)
    this.aim.x += (x - this.aim.x) * damp(14, dt); this.aim.z += (z - this.aim.z) * damp(14, dt)
  }

  /** You get the hook-set cue for your first two trout on nymphs. After that, read the indicator. */
  private get learning() { return this.catches.filter((c) => isNymph(c.fly)).length < 2 }
  private nymphTip(r: { dir: 1 | -1; need: number }, slack: number, drag: boolean) {
    const { rig } = this
    if (rig.snagged) return 'Snagged on the bottom. Click to pop it loose, then press Q to fish shallower.'
    if (this.nymphCasts > 8 && !this.learning) return ''
    if (drag || (r.need > 0.14 && slack < 0.5)) return r.dir > 0 ? 'Drag lifts the nymph. Hold A to mend upstream.' : 'Drag lifts the nymph. Hold D to mend downstream.'
    if (rig.since < 1.6) return 'That tick was the bottom, so the depth is about right.'
    if (rig.len < rig.tether - 0.02 || this.landT < rig.tether / flySpec(this.flyId).sink!) return 'Let it sink.'
    if (rig.frac < 0.5) return 'The nymph is riding high. Press E to fish deeper.'
    return 'Good depth. Watch the indicator, and set the hook when it dips.'
  }

  private updateHud(dt: number) {
    const { line, world } = this
    let ring: Ring = { kind: 'none' }
    const marks: Parameters<Hud['draw']>[4] = {}
    let tip = ''
    const novice = this.casts < 6 || this.mends < 3
    const taking = this.mode === 'drift' && world.trout.some((t) => t.state === 'take')
    if (this.mode === 'back' || this.mode === 'fwd') {
      const T = this.T, need = this.need()
      ring = { kind: 'cast', x: this.st / T, perfect: Math.max(0.085, 0.11 * T) / T, good: Math.max(0.19, 0.26 * T) / T, back: this.mode === 'back', out: line.length, need }
      const p = this.landing(); marks.land = { ...this.px({ x: p.x, y: 0, z: p.z }), ok: line.length >= need - 0.4 }
      if (this.casts < 5) tip = this.mode === 'back' ? 'Line is unrolling behind you. Release in the gold.'
        : line.length < need - 0.4 ? 'Press again in the gold to false cast and shoot more line.' : 'You have the distance. Do nothing and let it land.'
    } else if (this.mode === 'fight' && this.fish) {
      const k = this.fight
      ring = { kind: 'fight', tension: k.tension, danger: 0.8, stamina: k.stamina, jump: k.jump >= 0 && this.held }
      if (this.catches.length < 3) tip = k.jump >= 0 ? 'Let go when it jumps.' : k.run > 0 ? 'It is running. Let go to give line, and pull the rod against it.' : 'It is resting. Hold to reel.'
    } else if (taking && (!this.nymph || this.learning)) { ring = { kind: 'take' }; if (this.catches.length < 3 || this.nymph) tip = this.nymph ? 'The indicator went under. Click now.' : 'It has the fly. Click now.' }
    else if (this.mode === 'drift' || this.mode === 'fall') {
      const r = line.read(world.river)
      const slack = line.slack(), drag = line.drag > 0.16 && this.landT > 0.4 && !line.mending
      ring = this.charge >= 0 ? { kind: 'mend', power: clamp(this.charge), ideal: r.ideal, dir: this.chargeDir } : { kind: 'drift', slack, drag, free: this.free, nymph: this.nymph ? { frac: this.rig.frac, depth: this.rig.depth, snag: this.rig.snagged, tick: this.rig.since < 0.5 } : undefined }
      if (this.charge >= 0) { if (this.mends < 4) tip = 'Release in the green to flip the line without moving the fly.' }
      else if (this.mode === 'drift' && novice) {
        if (r.need > 0.14 && (slack < 0.9 || drag)) tip = r.dir > 0 ? 'The current is pulling your line ahead of the fly. Hold A to mend upstream.' : 'Slow water is holding your line back. Hold D to mend downstream.'
        else if (this.landT > 1) tip = 'Good drift. Hold W to feed line, hold the mouse to cast again, or press R to reel in and wade.'
      }
      if (this.nymph && this.charge < 0 && this.mode === 'drift') tip = this.nymphTip(r, slack, drag)
      if (this.mode === 'drift' && (!this.nymph || drag)) marks.fly = { ...this.px(line.fly), drag }
    } else if (this.mode === 'ready') {
      const w = this.wader
      if (this.wadeT < 1.4) ring = { kind: 'wade', noise: w.noise, depth: depthName(w.depth), strain: clamp(w.push / MAX_PUSH) }
      if (this.waded && this.waded < 14) tip = 'Short steps are quiet. Long strides push waves that trout feel.'
      else if (this.nymph && this.nymphCasts < 3) tip = 'Cast 3 or 4 metres upstream of the fish, so the nymph has time to sink.'
      else if (world.river.beat.reach && this.walk.x && (this.walk.x < 0 ? w.x < world.river.walk.x0 + 0.05 : w.x > world.river.walk.x1 - 0.05)) tip = 'This is as far as you can walk this way.'
      else if (world.river.beat.reach && !this.waded && this.casts < 3) tip = 'Hold A or D to walk the bank, and keep holding to go faster. Trout hold all along it.'
      else if (!this.nymph && this.casts < 3) tip = this.waded ? 'Hold the mouse to cast. Aim a few feet upstream of a rising trout.' : 'Hold the mouse to cast a few feet upstream of a rising trout, or wade closer with W A S D.'
    }
    marks.wary = world.trout.filter((t) => t.wary > 0.12 && t.pressed && t.state !== 'hooked' && !t.gone).map((t) => ({ ...this.px({ x: t.pos.x, y: 0, z: t.pos.z }), k: clamp(t.wary / 0.9) }))
    this.hud.setMode(this.mode === 'ready' ? 'wade' : this.mode === 'drift' || this.mode === 'fall' ? 'line' : '')
    if (!this.stowed) this.hud.say(this.mode === 'menu' ? '' : tip)
    this.hud.draw(dt, (this.cursor.x * 0.5 + 0.5) * innerWidth, (-this.cursor.y * 0.5 + 0.5) * innerHeight, this.mode === 'menu' || this.stowed ? { kind: 'none' } : ring, marks)
    ;(document.getElementById('ring') as HTMLElement).style.visibility = this.mode === 'menu' || this.stowed ? 'hidden' : ''
  }
}

/** Landing net, one unit long to match a one-unit trout. */
function buildNet() {
  const g = new THREE.Group()
  const grain = (key: string, along: string) => patch(new THREE.MeshStandardMaterial({ roughness: 0.62 }), {
    key, vertPars: 'varying vec3 vL; varying vec2 vQ;', vert: 'vL=position; vQ=uv;', fragPars: 'varying vec3 vL; varying vec2 vQ;',
    // strips of walnut and ash glued side by side, worn at the edges
    color: `float s=${along}, ply=fract(vQ.y*3.+.12), n=texture2D(tNoise,vec2(s*.7,vQ.y*1.4)).g, f=texture2D(tNoise,vec2(s*2.6,vQ.y*7.)).r;
      vec3 c=mix(vec3(.105,.05,.024),vec3(.36,.215,.1),step(.36,ply)*step(ply,.62)); diffuseColor.rgb=c*(.5+.55*n+.45*f)*(1.-.45*smoothstep(.04,0.,abs(ply-.36))-.45*smoothstep(.04,0.,abs(ply-.62)));`,
  })
  // a teardrop, drawn in to the handle
  const rim = (a: number) => { const c = Math.cos(a), k = c > 0 ? 1 - 0.3 * c * c * c : 1; return [c * 0.68, Math.sin(a) * 0.35 * k] }
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < 48; i++) { const [x, z] = rim((i / 48) * 6.283); pts.push(new THREE.Vector3(x, 0.03, z)) }
  const hoop = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 110, 0.0125, 10, true), grain('nethoop', 'vQ.x*9.'))
  const prof = [[0.011, 0], [0.024, 0.02], [0.03, 0.07], [0.021, 0.15], [0.0235, 0.27], [0.031, 0.39], [0.027, 0.44], [0.001, 0.455]].map(([x, y]) => new THREE.Vector2(x, y))
  const handle = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(36), 18), grain('nethandle', 'vL.y*4.')); handle.rotation.z = -Math.PI / 2; handle.scale.z = 0.72; handle.position.set(0.672, 0.03, 0)
  const l: number[] = [], P = (u: number, v: number) => { const a = u * 6.283, r = 1 - v * v * 0.75; const [x, z] = rim(a); return [x * r, 0.03 - Math.sin(v * 1.5) * 0.2, z * r] }
  for (let i = 0; i < 44; i++) for (let j = 0; j < 9; j++) { const u = (i + (j % 2) * 0.5) / 44, a = P(u, j / 9); l.push(...a, ...P(u + 0.5 / 44, (j + 1) / 9), ...a, ...P(u - 0.5 / 44, (j + 1) / 9)) }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(l, 3))
  g.add(hoop, handle, new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x141a17 })))
  g.traverse((o) => { o.castShadow = true })
  return g
}
