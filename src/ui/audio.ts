/** All sound is synthesised, so there is nothing to download. */
export class Sound {
  private c: AudioContext | null = null
  private out!: GainNode
  private noise!: AudioBuffer
  private near!: GainNode
  muted = false

  start() {
    if (this.c) { void this.c.resume(); return }
    const c = (this.c = new AudioContext())
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; this.out.connect(c.destination)
    const len = c.sampleRate * 4
    this.noise = c.createBuffer(1, len, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    // river: a low rush, a bright trickle, both slowly wandering
    const layer = (type: BiquadFilterType, f: number, q: number, g: number, rate: number, lfo: number) => {
      const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate
      const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q
      const a = c.createGain(); a.gain.value = g
      const o = c.createOscillator(), og = c.createGain(); o.frequency.value = lfo; og.gain.value = f * 0.22; o.connect(og).connect(b.frequency); o.start()
      s.connect(b).connect(a).connect(this.out); s.start(0, Math.random() * 3)
      return a
    }
    layer('lowpass', 420, 0.4, 0.17, 0.8, 0.07)
    layer('bandpass', 1150, 0.7, 0.05, 1, 0.13)
    this.near = layer('bandpass', 2900, 1.6, 0.018, 1.1, 0.41)
    this.bird()
  }
  toggle() { this.muted = !this.muted; if (this.c) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.c.currentTime, 0.05); return this.muted }
  river(speed: number) { if (this.c) this.near.gain.setTargetAtTime(0.012 + speed * 0.022, this.c.currentTime, 0.8) }

  private burst(type: BiquadFilterType, f0: number, f1: number, q: number, g: number, dur: number, attack = 0.01) {
    if (!this.c || this.muted) return
    const c = this.c, t = c.currentTime
    const s = c.createBufferSource(); s.buffer = this.noise
    const b = c.createBiquadFilter(); b.type = type; b.Q.value = q
    b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const a = c.createGain(); a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + attack); a.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(b).connect(a).connect(this.out); s.start(t, Math.random() * 3, dur + 0.05)
  }
  private tone(f0: number, f1: number, g: number, dur: number, type: OscillatorType = 'sine', delay = 0) {
    if (!this.c || this.muted) return
    const c = this.c, t = c.currentTime + delay, o = c.createOscillator(), a = c.createGain()
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + 0.012); a.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(a).connect(this.out); o.start(t); o.stop(t + dur + 0.05)
  }
  swish(power: number) { this.burst('bandpass', 700, 2600 + power * 1400, 1.4, 0.1 + power * 0.1, 0.26, 0.09) }
  crack() { this.burst('highpass', 3000, 1800, 0.7, 0.3, 0.07, 0.002) }
  perfect() { this.tone(660, 662, 0.05, 0.22, 'triangle'); this.tone(990, 992, 0.03, 0.28, 'triangle', 0.05) }
  dimple() { this.burst('bandpass', 900, 420, 3, 0.14, 0.16); this.tone(420, 190, 0.05, 0.11) }
  /** Gravel on the bank, slosh in the water. */
  step(depth: number, stride: number) {
    const g = 0.5 + stride * 0.9
    if (depth < 0.05) this.burst('bandpass', 2600, 1500, 0.9, 0.05 * g, 0.12, 0.012)
    else { this.burst('lowpass', 950 + stride * 700, 320, 0.8, 0.13 * g, 0.42, 0.09); this.burst('bandpass', 1900, 900, 1.4, 0.035 * g, 0.3, 0.12) }
  }
  sip() { this.burst('bandpass', 700, 300, 2.4, 0.3, 0.24, 0.02); this.tone(300, 105, 0.12, 0.17) }
  splash(p = 1) { this.burst('lowpass', 2600, 420, 0.6, 0.42 * p, 0.55 + p * 0.3, 0.012); this.burst('bandpass', 1500, 700, 1, 0.2 * p, 0.8, 0.05) }
  click() { this.burst('bandpass', 2300, 2000, 5, 0.11, 0.022, 0.001) }
  snap() { this.burst('highpass', 1800, 900, 0.8, 0.5, 0.09, 0.001); this.tone(240, 70, 0.14, 0.2, 'triangle') }
  land() { [392, 523, 659].forEach((f, i) => this.tone(f, f, 0.055, 0.7, 'triangle', i * 0.11)) }

  // ---------- things that want to eat you ----------
  /** A throat: a buzzing source chopped rough, pushed through two formants, with breath over the top. */
  private voice(f: number[], dur: number, g: number, rough: number, formants: [number, number], breath: number) {
    if (!this.c || this.muted) return
    const c = this.c, t = c.currentTime, out = c.createGain(), chop = c.createGain(), lfo = c.createOscillator(), depth = c.createGain()
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(g, t + 0.07); out.gain.setValueAtTime(g, t + dur * 0.55); out.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    chop.gain.value = 0.6; depth.gain.value = 0.4; lfo.type = 'sawtooth'; lfo.frequency.setValueAtTime(rough, t); lfo.frequency.linearRampToValueAtTime(rough * 0.7, t + dur)
    lfo.connect(depth).connect(chop.gain); lfo.start(t); lfo.stop(t + dur + 0.05)
    const drive = c.createWaveShaper(), curve = new Float32Array(257)
    for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 3.2)
    drive.curve = curve
    for (const [mul, vol] of [[1, 0.6], [1.013, 0.5], [0.5, 0.5]]) {
      const o = c.createOscillator(), a = c.createGain(); o.type = 'sawtooth'; a.gain.value = vol
      f.forEach((v, i) => { const at = t + (dur * i) / (f.length - 1); if (i) o.frequency.linearRampToValueAtTime(v * mul, at); else o.frequency.setValueAtTime(v * mul, at) })
      o.connect(a).connect(drive); o.start(t); o.stop(t + dur + 0.05)
    }
    const s = c.createBufferSource(), sg = c.createGain(); s.buffer = this.noise; sg.gain.value = breath; s.connect(sg).connect(drive); s.start(t, Math.random() * 2, dur + 0.05)
    formants.forEach((q, i) => { const b = c.createBiquadFilter(), a = c.createGain(); b.type = 'bandpass'; b.frequency.value = q; b.Q.value = 1.3; a.gain.value = i ? 0.6 : 1; drive.connect(b).connect(a).connect(chop) })
    chop.connect(out).connect(this.out)
  }
  /** Brush moving behind you. */
  rustle() { for (let i = 0; i < 4; i++) setTimeout(() => this.burst('bandpass', 3400, 1900, 0.8, 0.07 + i * 0.03, 0.16, 0.03), i * 150 + Math.random() * 60); setTimeout(() => this.burst('highpass', 2600, 1500, 1, 0.24, 0.05, 0.001), 430) }
  growl(k: 'bear' | 'lion') { if (k === 'bear') this.voice([62, 70, 55], 0.75, 0.3, 24, [240, 620], 0.35); else this.voice([88, 105, 82], 0.75, 0.24, 31, [420, 1100], 0.5) }
  roar(k: 'bear' | 'lion') { if (k === 'bear') this.voice([95, 142, 128, 74], 1.15, 0.62, 33, [430, 1050], 0.7); else this.voice([310, 620, 540, 250], 0.95, 0.42, 46, [1150, 2700], 1.1) }
  thud() { this.tone(125, 38, 0.6, 0.28); this.burst('lowpass', 700, 120, 0.7, 0.55, 0.25, 0.004) }
  heart() { this.tone(68, 42, 0.42, 0.13); this.tone(60, 38, 0.3, 0.14, 'sine', 0.15) }
  gunshot() {
    this.burst('highpass', 1600, 500, 0.5, 0.95, 0.09, 0.001); this.burst('lowpass', 3200, 160, 0.6, 1, 0.5, 0.002); this.tone(170, 34, 0.75, 0.3)
    for (const [ms, g] of [[260, 0.2], [520, 0.12], [900, 0.06]]) setTimeout(() => this.burst('lowpass', 1100, 180, 0.6, g, 0.7, 0.05), ms) // off the valley walls
  }

  private bird() {
    const go = () => {
      if (this.c && !document.hidden) {
        const f = 2400 + Math.random() * 1500, n = 2 + Math.floor(Math.random() * 4)
        for (let i = 0; i < n; i++) this.tone(f * (1 + Math.random() * 0.12), f * (0.82 + Math.random() * 0.3), 0.0085, 0.1 + Math.random() * 0.12, 'sine', i * (0.14 + Math.random() * 0.05))
      }
      setTimeout(go, 5000 + Math.random() * 13000)
    }
    setTimeout(go, 3500)
  }
}
