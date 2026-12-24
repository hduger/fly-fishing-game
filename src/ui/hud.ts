import type { Grade } from '../game/line'
import { BEATS, type Beat } from '../world/beats'
import { DRY, FLIES, NYMPHS, isMayfly, isNymph, type FlyId, type FlySpec } from '../game/flies'
import { SPECIES, type SpeciesId } from '../fish/species'
import { clamp } from '../world/noise'
import { BEASTS, KEYS, type Attack } from '../game/attack'

export interface Catch { species: SpeciesId; inches: number; lb: number; beat: string; fly: FlyId; at: number }

export type Ring =
  | { kind: 'none' }
  | { kind: 'cast'; x: number; perfect: number; good: number; back: boolean; out: number; need: number }
  | { kind: 'mend'; power: number; ideal: number; dir: 1 | -1 }
  | { kind: 'drift'; slack: number; drag: boolean; free: number; nymph?: { frac: number; depth: number; snag: boolean; tick: boolean } }
  | { kind: 'take' }
  | { kind: 'wade'; noise: number; depth: string; strain: number }
  | { kind: 'fight'; tension: number; danger: number; stamina: number; jump: boolean }

const CREAM = '#f6efdc', GOLD = '#f5c451', RED = '#ff6242', TEAL = '#8fd6c4'
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e }

function flyIcon(f: FlySpec) {
  if (f.sink !== undefined) {
    const grub = f.id === 'larva', w = f.id === 'stonefly' ? 9 : 7
    let s = ''
    for (let i = 0; i < 7; i++) s += `<circle cx="${29 - i * 2.9}" cy="${15 + (grub ? i * i * 0.13 : 0)}" r="${(w / 2) * (grub ? 1 - i * 0.03 : 1 - i * 0.09)}"/>`
    return `<svg viewBox="0 0 44 32" aria-hidden="true"><path d="M12 18 q-3 9 5 9 q5 0 4-5" fill="none" stroke="#c9c5ba" stroke-width="1.6" stroke-linecap="round"/>
      <g stroke="${hex(f.hackle)}" stroke-width="1.3" stroke-linecap="round"><path d="M29 17 l-3 7 M25 17 l-3 7 M21 17 l-3 6"/>${grub ? '' : '<path d="M12 15 L3 12 M12 15 L3 18"/>'}</g>
      <g fill="${hex(f.body)}">${s}</g>${grub ? '' : `<path d="M31 12 q-5-3-9 1 l9 2z" fill="${hex(f.wing)}"/>`}<circle cx="34" cy="15" r="4" fill="#d9a441"/></svg>`
  }
  const up = isMayfly(f.id)
  let h = ''
  for (let i = -5; i <= 5; i++) h += up ? `<path d="M29 15 L${29 + i * 2.5} ${13 + Math.abs(i) * 0.4}"/>` : `<path d="M30 16 L${30 + i * 0.7} ${i % 2 ? 6 : 26}"/>`
  return `<svg viewBox="0 0 44 32" aria-hidden="true"><path d="M12 17 H33 M12 17 q-3 9 5 9 q5 0 4-5" fill="none" stroke="#c9c5ba" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M12 16 h19" stroke="${hex(f.body)}" stroke-width="${f.id === 'hopper' ? 7 : 5}" stroke-linecap="round"/>
    ${up ? `<path d="M29 15 l-3-11 h6z" fill="${hex(f.wing)}"/><path d="M12 16 L2 12 M12 16 L2 17" stroke="${hex(f.hackle)}" stroke-width="1"/>` : `<path d="M30 13 L7 8 L10 15 Z" fill="${hex(f.wing)}"/>`}
    <g stroke="${hex(f.hackle)}" stroke-width="1.3" stroke-linecap="round">${h}</g></svg>`
}
const len = (i: number) => `${(Math.round(i * 4) / 4).toString().replace('.25', '¼').replace('.5', '½').replace('.75', '¾')} in`
const lbs = (w: number) => { const o = Math.round(w * 16); return o >= 16 ? `${Math.floor(o / 16)} lb ${o % 16} oz` : `${o} oz` }

const TOUCH = matchMedia('(pointer: coarse)').matches
/** The tips are written for keys and a mouse; phones have buttons instead. */
const forTouch = (t: string) => t
  .replace('Hold A to', 'Hold Mend up to').replace('Hold D to', 'Hold Mend down to')
  .replace('Hold W to feed line, hold the mouse to cast again, or press R to reel in and wade', 'Hold Feed for more line, press the water to cast again, or reel in and wade')
  .replace('wade closer with W A S D', 'wade closer with the buttons').replace('Hold A or D to walk', 'Hold Upstream or Downstream to walk')
  .replace('press Q to fish shallower', 'fish shallower with the minus button').replace('Press E to fish deeper', 'Tap plus to fish deeper').replace('Click to pop', 'Tap to pop')
  .replace('Hold the mouse', 'Press and hold').replace('Click now', 'Tap now')

export class Hud {
  readonly root = document.getElementById('ui')!
  private cv = document.getElementById('ring') as HTMLCanvasElement
  private c = this.cv.getContext('2d')!
  private menu = el('section', 'menu')
  private play = el('div', 'play')
  private coach = el('p', 'coach')
  private toast = el('p', 'toast')
  private card = el('section', 'card')
  private journal = el('section', 'journal')
  private hurtBox = el('div', 'hurt', '<i></i><i></i><i></i>')
  private danger = el('section', 'danger')
  private flyBtns = new Map<FlyId, HTMLButtonElement>()
  private place = el('div', 'place')
  private spot = el('em')
  private hatch = el('p', 'hatch')
  private rigBtns: HTMLButtonElement[] = []
  private depth = el('output')
  private beat = BEATS[0]
  private grade: { t: number; g: string; col: string } | null = null
  private toastT = 0
  private picked = BEATS[0].id
  private readBtn!: HTMLButtonElement
  private soundBtn!: HTMLButtonElement
  on = {
    start: (_: string) => {}, fly: (_: FlyId) => {}, read: () => {}, sound: () => {}, menu: () => {}, release: () => {},
    mendDown: (_: 1 | -1) => {}, mendUp: () => {}, feed: (_: number) => {}, rig: (_: boolean) => {}, depth: (_: number) => {}, reel: () => {}, walk: (_x: number, _y: number) => {}, preview: (_: string) => {}, react: (_: string) => {}, revive: () => {},
  }

  constructor() {
    this.root.append(this.hurtBox, this.menu, this.play, this.danger, this.card, this.journal)
    this.buildDanger()
    this.coach.setAttribute('role', 'status')
    this.buildMenu(); this.buildPlay()
    this.card.hidden = this.journal.hidden = this.play.hidden = true
    addEventListener('resize', () => this.size()); this.size()
  }
  private size() { const d = Math.min(devicePixelRatio, 2); this.cv.width = innerWidth * d; this.cv.height = innerHeight * d; this.c.setTransform(d, 0, 0, d, 0, 0) }

  private buildMenu() {
    this.menu.innerHTML = `<div class="menu-in"><h1>Dead Drift</h1>
      <p class="lede">Read the current. Wait for the loop. Mend before the fly drags.</p>
      <p class="slow" hidden><b>This will run slowly.</b> Your browser is not using your graphics chip. Turn on hardware acceleration (or graphics acceleration) in the browser's settings, then restart the browser.</p>
      <div class="beats" role="radiogroup" aria-label="Choose your water"></div>
      <button class="go">Wade in</button>
      <dl class="keys">${TOUCH ? `<div><dt>Hold, then release</dt><dd>back cast, forward cast</dd></div><div><dt>Hold Mend up or down</dt><dd>flip line against the drag</dd></div><div><dt>Reel in</dt><dd>then wade closer</dd></div><div><dt>Nymphs</dt><dd>fish under the surface</dd></div><div class="warn"><dt>If something attacks</dt><dd>tap the letter you see, fast</dd></div>` : `<div><dt>Hold, then release</dt><dd>back cast, forward cast</dd></div><div><dt><kbd>A</kbd> <kbd>D</kbd></dt><dd>mend up, down</dd></div><div><dt><kbd>W</kbd> <kbd>S</kbd></dt><dd>feed line, strip line</dd></div><div><dt><kbd>R</kbd></dt><dd>reel in, then wade</dd></div><div><dt><kbd>T</kbd></dt><dd>dry fly or nymph</dd></div><div><dt><kbd>Q</kbd> <kbd>E</kbd></dt><dd>nymph shallower, deeper</dd></div><div><dt><kbd>V</kbd></dt><dd>read the water</dd></div><div class="warn"><dt>If something attacks</dt><dd>press the key you see, fast</dd></div>`}</dl></div>`
    const list = this.menu.querySelector('.beats')!
    for (const b of BEATS) {
      const o = el('button', 'beat', `<span class="b-name">${b.name}</span><span class="b-time">${b.time}</span><span class="b-blurb">${b.blurb}</span>`)
      o.setAttribute('role', 'radio'); o.dataset.id = b.id
      o.onclick = () => { if (this.picked !== b.id) { this.pick(b.id); this.on.preview(b.id) } }
      list.append(o)
    }
    this.menu.querySelector<HTMLButtonElement>('.go')!.onclick = () => this.on.start(this.picked)
    this.pick(this.picked)
  }
  private pick(id: string) { this.picked = id; this.menu.querySelectorAll<HTMLElement>('.beat').forEach((e) => e.setAttribute('aria-checked', String(e.dataset.id === id))) }

  private buildPlay() {
    const tools = el('nav', 'tools')
    const b = (t: string, k: string, f: () => void) => { const x = el('button', '', `${t} <kbd>${k}</kbd>`); x.onclick = () => { f(); x.blur() }; tools.append(x); return x }
    this.readBtn = b('Read water', 'V', () => this.on.read())
    b('Journal', 'J', () => this.toggleJournal())
    this.soundBtn = b('Sound', 'M', () => this.on.sound())
    b('Change water', 'Esc', () => this.on.menu())
    const box = el('div', 'flybox'), row = el('div', 'flies')
    const rig = el('div', 'rig'), kinds = el('div', 'kinds'), deep = el('div', 'deep')
    kinds.setAttribute('role', 'group'); kinds.setAttribute('aria-label', 'Fly box')
    for (const [t, v] of [['Dry flies', false], ['Nymphs', true]] as const) { const x = el('button', '', t); x.onclick = () => { this.on.rig(v); x.blur() }; kinds.append(x); this.rigBtns.push(x) }
    kinds.append(el('kbd', '', 'T'))
    const less = el('button', '', '<kbd>Q</kbd>&minus;'), more = el('button', '', '+<kbd>E</kbd>')
    less.setAttribute('aria-label', 'Fish shallower'); more.setAttribute('aria-label', 'Fish deeper')
    less.onclick = () => { this.on.depth(-1); less.blur() }; more.onclick = () => { this.on.depth(1); more.blur() }
    deep.append(less, this.depth, more); rig.append(kinds, deep)
    for (const box of [DRY, NYMPHS]) box.forEach((f, i) => {
      const x = el('button', 'fly', `${flyIcon(f)}<span>${f.name}</span><kbd>${i + 1}</kbd>`)
      x.title = `${f.name} ${f.size}. ${f.note}.`
      x.onclick = () => { this.on.fly(f.id); x.blur() }
      this.flyBtns.set(f.id, x); row.append(x)
    })
    box.append(rig, this.hatch, row)
    const touch = el('div', 'touch line'), legs = el('div', 'touch wade')
    for (const [t, x, y] of [['Upstream', -1, 0], ['Wade out', 0, 1], ['Back', 0, -1], ['Downstream', 1, 0]] as const) {
      const b = el('button', '', t)
      b.onpointerdown = (e) => { e.preventDefault(); this.on.walk(x, y) }; b.onpointerup = b.onpointercancel = () => this.on.walk(0, 0)
      legs.append(b)
    }
    for (const [t, d] of [['Mend up', 1], ['Mend down', -1]] as const) {
      const x = el('button', '', t)
      x.onpointerdown = (e) => { e.preventDefault(); this.on.mendDown(d) }; x.onpointerup = x.onpointercancel = () => this.on.mendUp()
      touch.append(x)
    }
    for (const [t, d] of [['Feed', 1], ['Strip', -1]] as const) { const x = el('button', '', t); x.onpointerdown = (e) => { e.preventDefault(); this.on.feed(d) }; x.onpointerup = x.onpointercancel = () => this.on.feed(0); touch.append(x) }
    const reel = el('button', '', 'Reel in'); reel.onclick = () => this.on.reel(); touch.append(reel)
    this.play.append(this.place, tools, this.toast, box, this.coach, touch, legs)
  }

  /** Says so in the menu when the browser is drawing without a graphics chip, since the player can fix that. */
  noChip(v: boolean) { this.menu.querySelector<HTMLElement>('.slow')!.hidden = !v }
  showMenu(v: boolean) { this.menu.hidden = !v; this.play.hidden = v; if (v) this.journal.hidden = true }
  setBeat(b: Beat) { this.pick(b.id); this.place.innerHTML = `<b>${b.name}</b> <span>${b.time}</span>`; this.spot.textContent = ''; this.place.append(this.spot); this.beat = b; this.note() }
  /** Which stretch of a long river you are on. */
  where(t: string) { this.spot.textContent = t }
  private note() { this.hatch.textContent = this.play.dataset.rig === 'nymph' ? this.beat.nymphNote : this.beat.hatchNote }
  setFly(id: FlyId) {
    const nymph = isNymph(id)
    this.flyBtns.forEach((b, k) => { b.setAttribute('aria-pressed', String(k === id)); b.hidden = isNymph(k) !== nymph })
    this.play.dataset.rig = nymph ? 'nymph' : 'dry'
    this.rigBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === nymph)))
    this.note()
  }
  setDepth(m: number) { this.depth.textContent = `${m.toFixed(1)} m deep` }
  setMode(m: 'wade' | 'line' | '') { if (this.play.dataset.mode !== m) this.play.dataset.mode = m }
  setRead(v: boolean) { this.readBtn.setAttribute('aria-pressed', String(v)) }
  setSound(muted: boolean) { this.soundBtn.setAttribute('aria-pressed', String(!muted)) }
  busy(v: boolean) { document.body.classList.toggle('loading', v); this.menu.querySelector<HTMLButtonElement>('.go')!.textContent = v ? 'Walking in…' : 'Wade in' }
  say(text: string) { const t = TOUCH ? forTouch(text) : text; if (t && this.coach.textContent !== t) this.coach.textContent = t; /* keep the old words while it fades */ this.coach.classList.toggle('on', !!t) }
  flash(t: string, bad = false) { this.toast.textContent = t; this.toast.className = `toast on${bad ? ' bad' : ''}`; this.toastT = 2.6 }
  stroke(g: Grade) { this.word({ perfect: 'Perfect', good: 'Good', early: 'Too early', late: 'Too late' }[g], g === 'perfect' ? GOLD : g === 'good' ? CREAM : RED) }
  word(g: string, col = CREAM) { this.grade = { t: 0, g, col } }

  showCatch(c: Catch, best: boolean) {
    const s = SPECIES[c.species], f = FLIES.find((x) => x.id === c.fly)!
    this.card.innerHTML = `<h2>${s.name}</h2><p class="latin">${s.latin}</p>
      <p class="size"><b>${len(c.inches)}</b><span>${lbs(c.lb)}</span></p>
      <p class="on">Taken on a ${f.name} ${f.size}${best ? '<br><strong>Your best yet for this species</strong>' : ''}</p><button class="go">Release</button>`
    this.card.hidden = false
    this.play.classList.add('quiet')
    const b = this.card.querySelector('button')!; b.onclick = () => this.on.release()
  }
  hideCatch() { this.card.hidden = true; this.play.classList.remove('quiet') }

  // ---------- attacks ----------
  private buildDanger() {
    this.danger.setAttribute('role', 'alert'); this.danger.hidden = true
    this.danger.innerHTML = '<p>Press</p><div class="key"><b></b></div><p>to shoot</p><div class="picks"></div>'
    for (const k of KEYS) { const b = el('button', '', k); b.onpointerdown = (e) => { e.preventDefault(); this.on.react(k) }; this.danger.querySelector('.picks')!.append(b) }
  }
  /** The key to press, and how much of your time is left. Null hides it. */
  prompt(a: Attack | null) {
    const on = !!a && a.phase === 'react'
    if (this.danger.hidden === on) { this.danger.hidden = !on; if (a && on) { this.danger.querySelector('b')!.textContent = a.key; this.danger.querySelector('p')!.textContent = TOUCH ? 'Tap' : 'Press' } }
    if (a && on) { const s = this.danger.style; s.setProperty('--left', a.left.toFixed(3)); s.setProperty('--ring', a.left > 0.45 ? GOLD : RED) }
  }
  hurt(red: number, dark: number, white: number) { [red, dark, white].forEach((v, i) => { const s = (this.hurtBox.children[i] as HTMLElement).style, o = v < 0.01 ? '0' : v.toFixed(2); if (s.opacity !== o) s.opacity = o }) }
  quiet(v: boolean) { this.play.classList.toggle('quiet', v); if (v) this.toast.classList.remove('on') }
  get reading() { return !this.journal.hidden }
  showMauled(a: Attack) {
    const why = a.result === 'wrong' ? `Wrong key, and the shot went wide. It was ${a.key}.` : `Too slow. The key was ${a.key}, and you had 1.5 seconds.`
    this.card.innerHTML = `<h2>The ${BEASTS[a.kind].name} got you</h2><p class="on why">${why}<br>Every trout in your journal is safe.</p><button class="go">Get back up</button>`
    this.card.hidden = false
    this.card.querySelector('button')!.onclick = () => this.on.revive()
  }

  catches: Catch[] = []
  /** Moose sightings so far. */
  moose = 0
  toggleJournal(v = this.journal.hidden) {
    this.journal.hidden = !v
    if (!v) return
    const rows = (Object.keys(SPECIES) as SpeciesId[]).map((id) => {
      const l = this.catches.filter((c) => c.species === id), b = l.reduce<Catch | null>((a, c) => (!a || c.inches > a.inches ? c : a), null)
      return `<tr><th scope="row">${SPECIES[id].name}</th><td>${l.length || '–'}</td><td>${b ? len(b.inches) : '–'}</td><td>${b ? lbs(b.lb) : '–'}</td></tr>`
    }).join('')
    const last = this.catches.slice(-5).reverse().map((c) => `<li>${len(c.inches)} ${SPECIES[c.species].name.toLowerCase()} <span>${BEATS.find((b) => b.id === c.beat)?.name ?? ''}</span></li>`).join('')
    this.journal.innerHTML = `<header><h2>Journal</h2><button aria-label="Close journal">Close</button></header>
      <table><thead><tr><th>Species</th><th>Landed</th><th>Longest</th><th>Weight</th></tr></thead><tbody>${rows}</tbody></table>
      ${last ? `<h3>Latest</h3><ul>${last}</ul>` : '<p>No fish yet. They will be logged here when you land one.</p>'}
      ${this.moose ? `<h3>Moose sightings</h3><p>${this.moose} on the Henry’s Fork</p>` : ''}`
    this.journal.querySelector('button')!.onclick = () => this.toggleJournal(false)
  }

  /** Gauge drawn around the cursor, so your eyes stay on the water. */
  draw(dt: number, x: number, y: number, r: Ring, marks: { land?: { x: number; y: number; ok: boolean }; fly?: { x: number; y: number; drag: boolean }; wary?: { x: number; y: number; k: number }[] }) {
    const { c } = this
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.toast.classList.remove('on')
    c.clearRect(0, 0, innerWidth, innerHeight)
    c.lineCap = 'round'; c.textAlign = 'center'
    c.shadowColor = 'rgba(8,16,14,.75)'; c.shadowBlur = 5
    const R = 33, A0 = -Math.PI / 2, TAU = Math.PI * 2
    const arc = (a: number, b: number, col: string, w: number, rad = R) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, rad, a, b); c.stroke() }
    const label = (t: string, dy: number, col = CREAM, s = 14, wt = 600) => { c.font = `${wt} ${s}px "National Park Variable", system-ui, sans-serif`; c.fillStyle = col; c.fillText(t, x, y + dy) }

    if (marks.land) {
      const m = marks.land
      c.strokeStyle = m.ok ? GOLD : 'rgba(246,239,220,.8)'; c.lineWidth = 2
      c.beginPath(); c.ellipse(m.x, m.y, 13, 5, 0, 0, TAU); c.stroke()
      if (!m.ok) { c.setLineDash([2, 7]); c.beginPath(); c.moveTo(m.x, m.y); c.lineTo(x, y); c.stroke(); c.setLineDash([]) }
    }
    if (marks.fly) {
      const m = marks.fly
      c.fillStyle = m.drag ? RED : CREAM
      c.beginPath(); c.moveTo(m.x, m.y - 13); c.lineTo(m.x - 5, m.y - 21); c.lineTo(m.x + 5, m.y - 21); c.fill()
    }
    for (const m of marks.wary ?? []) { // a nervous trout: the arc closes as it makes up its mind
      c.strokeStyle = 'rgba(246,239,220,.3)'; c.lineWidth = 3; c.beginPath(); c.arc(m.x, m.y - 24, 9, 0, TAU); c.stroke()
      c.strokeStyle = m.k > 0.6 ? RED : GOLD; c.beginPath(); c.arc(m.x, m.y - 24, 9, A0, A0 + m.k * TAU); c.stroke()
    }
    if (r.kind === 'cast') {
      const span = 1.42, f = (v: number) => A0 + (clamp(v / span)) * TAU
      arc(0, TAU, 'rgba(246,239,220,.22)', 3)
      arc(f(1 - r.good), f(1 + r.good), 'rgba(246,239,220,.55)', 7)
      arc(f(1 - r.perfect), f(1 + r.perfect), GOLD, 9)
      arc(A0, f(Math.min(r.x, span)), CREAM, 3)
      const a = f(r.x)
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x + Math.cos(a) * R, y + Math.sin(a) * R, 6.5, 0, TAU); c.fill()
      label(`${r.out.toFixed(0)} of ${r.need.toFixed(0)} m`, R + 24, r.out >= r.need - 0.4 ? GOLD : CREAM)
    } else if (r.kind === 'mend') {
      // power sweeps toward the side the line will be thrown
      const s = -r.dir, f = (v: number) => A0 + s * v * TAU * 0.8
      const seg = (a: number, b: number, col: string, w: number) => arc(Math.min(f(a), f(b)), Math.max(f(a), f(b)), col, w)
      seg(0, 1, 'rgba(246,239,220,.22)', 3)
      seg(Math.max(0, r.ideal - 0.15), r.ideal + 0.15, TEAL, 9)
      seg(0, Math.max(0.01, r.power), r.power > r.ideal + 0.18 ? RED : CREAM, 4)
      const a = f(r.power); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + Math.cos(a) * R, y + Math.sin(a) * R, 6, 0, TAU); c.fill()
      label(r.dir > 0 ? 'Mend up' : 'Mend down', R + 24)
    } else if (r.kind === 'drift') {
      const s = clamp(r.slack / 1.8)
      arc(0, TAU, 'rgba(246,239,220,.2)', 2.5)
      if (s > 0.01) arc(A0, A0 + s * TAU, r.drag ? RED : s < 0.2 ? GOLD : CREAM, 3.5)
      const q = r.nymph
      if (q) { // the water column: surface at the top, bed at the bottom, trout in the lower half
        const h = 50, cx = x + R + 17, top = y - h / 2
        const bar = (a: number, b: number, col: string, w: number) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(cx, top + a * h); c.lineTo(cx, top + b * h); c.stroke() }
        bar(0, 1, 'rgba(246,239,220,.3)', 3); bar(0.5, 0.96, TEAL, 6)
        c.strokeStyle = q.tick || q.snag ? GOLD : CREAM; c.lineWidth = 3; c.beginPath(); c.moveTo(cx - 8, top + h + 4); c.lineTo(cx + 8, top + h + 4); c.stroke()
        c.fillStyle = q.snag ? RED : '#fff'; c.beginPath(); c.arc(cx, top + q.frac * h, 5.5, 0, TAU); c.fill()
      }
      label(q?.snag ? 'Snagged' : r.drag ? 'Dragging' : q ? `${q.depth.toFixed(1)} m down` : r.free > 0.8 ? `${r.free.toFixed(1)} s clean` : '', R + 23, r.drag || q?.snag ? RED : CREAM)
    } else if (r.kind === 'wade') {
      // outer arc: the noise you make. Inner arc: how hard the current leans on you.
      const a = Math.PI * 0.75, w = Math.PI * 1.5
      arc(a, a + w, 'rgba(246,239,220,.22)', 4)
      arc(a, a + w * clamp(r.noise, 0.01, 1), r.noise > 0.55 ? RED : r.noise > 0.3 ? GOLD : CREAM, 5)
      if (r.strain > 0.25) arc(a, a + w * r.strain, r.strain > 0.8 ? RED : TEAL, 2.5, R * 0.76)
      label(r.noise > 0.55 ? 'Loud' : r.depth, R + 22, r.noise > 0.55 ? RED : CREAM)
    } else if (r.kind === 'take') {
      const p = (performance.now() / 260) % 1
      arc(0, TAU, GOLD, 5); c.globalAlpha = 1 - p; arc(0, TAU, GOLD, 3, R + p * 26); c.globalAlpha = 1
      label('Set the hook', R + 30, GOLD, 17, 700)
    } else if (r.kind === 'fight') {
      const a = Math.PI * 0.75, w = Math.PI * 1.5, k = 1.25
      arc(a, a + w, 'rgba(246,239,220,.22)', 5, R * k)
      arc(a + w * r.danger, a + w, 'rgba(255,98,66,.6)', 8, R * k)
      arc(a, a + w * clamp(r.tension, 0.01, 1), r.tension > r.danger ? RED : r.tension < 0.1 ? GOLD : CREAM, 6, R * k)
      arc(a, a + w * clamp(r.stamina, 0.01, 1), TEAL, 2.5, R * 0.95)
      label(r.jump ? 'Let go!' : r.tension > r.danger ? 'Give line' : r.tension < 0.1 ? 'Going slack' : '', R + 26, r.jump || r.tension > r.danger ? RED : GOLD, 16, 700)
    }
    if (r.kind === 'none' || r.kind === 'drift') { c.fillStyle = CREAM; c.beginPath(); c.arc(x, y, 2.2, 0, TAU); c.fill() }
    if (this.grade) {
      const g = this.grade; g.t += dt
      c.globalAlpha = clamp(3.2 - g.t * 3); label(g.g, -R - 16 - g.t * 10, g.col, 20, 750); c.globalAlpha = 1
      if (g.t > 1.1) this.grade = null
    }
    c.shadowBlur = 0
  }
}
