import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ENV_GLSL, U, patch } from '../render/env'
import type { Level } from '../render/scaler'
import { rng, smooth } from './noise'
import { zc, type River } from './river'

type Ctx = CanvasRenderingContext2D
function canvasTex(w: number, h: number, draw: (c: Ctx) => void) {
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** A flat conifer spray: twig, side twigs, needles. */
export function firTexture() {
  const r = rng(5)
  return canvasTex(512, 256, (c) => {
    c.clearRect(0, 0, 512, 256)
    c.lineCap = 'round'
    const needles = (x0: number, y0: number, x1: number, y1: number, len: number) => {
      const d = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0)
      for (let s = 0; s < d; s += 1.7) {
        const x = x0 + ((x1 - x0) * s) / d, y = y0 + ((y1 - y0) * s) / d
        for (const sg of [-1, 1]) {
          const b = a + sg * (0.75 + r() * 0.5), l = len * (0.7 + r() * 0.5) * (1 - 0.35 * (s / d))
          const g = 62 + r() * 66 + 26 * (s / d)
          c.strokeStyle = `rgb(${g * 0.56 | 0},${g | 0},${g * 0.5 | 0})`
          c.lineWidth = 1.7
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); c.stroke()
        }
      }
    }
    for (let i = 0; i < 13; i++) {
      const t = i / 13, x = 14 + t * 440
      for (const sg of [-1, 1]) {
        const l = (112 * Math.pow(1 - t, 0.7) + 14) * (0.6 + r() * 0.5) * Math.min(1, 0.3 + t * 4)
        const a = sg * (0.95 - t * 0.25)
        needles(x, 128, x + Math.cos(a) * l, 128 + Math.sin(a) * l, 13)
      }
    }
    needles(0, 128, 496, 128, 15)
    c.strokeStyle = '#3a2c1e'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 128); c.lineTo(380, 128); c.stroke()
  })
}

export function leafTexture() {
  const r = rng(9)
  return canvasTex(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256)
    c.strokeStyle = '#6b5a40'; c.lineWidth = 2.5
    for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(128, 210); c.quadraticCurveTo(128, 130, 30 + r() * 196, 30 + r() * 150); c.stroke() }
    for (let i = 0; i < 92; i++) {
      const a = r() * 6.283, q = Math.sqrt(r()) * 104, x = 128 + Math.cos(a) * q, y = 124 + Math.sin(a) * q
      const s = 9 + r() * 7, v = 0.72 + r() * 0.28
      c.save(); c.translate(x, y); c.rotate(r() * 6.283)
      c.fillStyle = `rgb(${255 * v | 0},${255 * v | 0},${238 * v | 0})`
      c.beginPath(); c.moveTo(0, -s); c.bezierCurveTo(s * 1.1, -s * 0.5, s * 0.9, s * 0.6, 0, s); c.bezierCurveTo(-s * 0.9, s * 0.6, -s * 1.1, -s * 0.5, 0, -s); c.fill()
      c.strokeStyle = 'rgba(120,100,40,.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -s); c.lineTo(0, s); c.stroke()
      c.restore()
    }
  })
}

export function barkTexture(white: boolean, base = '#4d3d30') {
  const r = rng(white ? 3 : 4)
  return canvasTex(128, 256, (c) => {
    c.fillStyle = white ? '#d9d5c6' : base; c.fillRect(0, 0, 128, 256)
    for (let i = 0; i < (white ? 46 : 260); i++) {
      const x = r() * 128, y = r() * 256
      if (white) { c.fillStyle = `rgba(40,36,32,${0.3 + r() * 0.5})`; c.beginPath(); c.ellipse(x, y, 4 + r() * 16, 1 + r() * 3, 0, 0, 7); c.fill() }
      else { c.fillStyle = `rgba(${r() > 0.5 ? '120,98,78' : '22,16,12'},.4)`; c.fillRect(x, y, 2 + r() * 4, 10 + r() * 34) }
    }
  })
}

/** A bent card along +x from the origin; normals are filled in by the caller. */
function card(len: number, wid: number, droop: number, seg = 2) {
  const g = new THREE.PlaneGeometry(len, wid, seg, 1)
  g.rotateX(-Math.PI / 2); g.translate(len / 2, 0, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const t = p.getX(i) / len; p.setY(i, -droop * t * t * len + 0.06 * len * Math.abs(p.getZ(i) / wid) * -1) }
  return g
}

function setNormals(g: THREE.BufferGeometry, f: (p: THREE.Vector3) => THREE.Vector3) {
  const p = g.attributes.position, n = new Float32Array(p.count * 3), v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v).normalize().toArray(n, i * 3) }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3))
}

/** Ambient occlusion and tint go in vertex colour. */
function setColor(g: THREE.BufferGeometry, f: (p: THREE.Vector3) => [number, number, number]) {
  const p = g.attributes.position, n = new Float32Array(p.count * 3), v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); n.set(f(v), i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(n, 3))
}

/** Multiply the per-card tone already in vertex colour by ambient occlusion. */
function shade(g: THREE.BufferGeometry, f: (p: THREE.Vector3) => number) {
  const p = g.attributes.position, c = g.attributes.color, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) { const a = f(v.fromBufferAttribute(p, i)); c.setXYZ(i, c.getX(i) * a, c.getY(i) * a, c.getZ(i) * a) }
}

export interface TreeGeo { leaf: THREE.BufferGeometry; trunk: THREE.BufferGeometry; h: number; w: number; broad: boolean; white?: boolean }

/** `bare` is how far up the trunk the branches start. */
export function conifer(seed: number, h: number, spread: number, bare = 0.1): TreeGeo {
  const r = rng(seed), parts: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1)
  for (let y = h * bare; y < h * 0.985;) {
    const t = y / h
    const len = spread * (Math.pow(1 - t, 0.82) * 0.94 + 0.05) * (0.72 + r() * 0.42)
    const cnt = t > 0.9 ? 4 : 6 + Math.floor(r() * 2), a0 = r() * 6.283
    for (let i = 0; i < cnt; i++) {
      const l = len * (0.78 + r() * 0.4)
      const g = card(l, Math.min(l * 0.55, 1.35), 0.26 + 0.2 * (1 - t))
      // a second card hangs below the branch, which is what gives a spruce its depth
      const hang = card(l * 0.92, Math.min(l * 0.42, 0.95), 0.26 + 0.2 * (1 - t))
      hang.rotateX(1.25); hang.translate(0, -0.1, 0)
      const tone = 0.72 + r() * 0.5
      for (const q2 of [g, hang]) setColor(q2, () => [tone, tone, tone])
      e.set((r() - 0.5) * 0.7, a0 + (i / cnt) * 6.283 + r() * 0.4, 0.32 * t + 0.08 + (r() - 0.5) * 0.18, 'YZX')
      m.compose(new THREE.Vector3(0, y + (r() - 0.5) * 0.3, 0), q.setFromEuler(e), one)
      g.applyMatrix4(m); hang.applyMatrix4(m)
      parts.push(g, hang)
    }
    y += (0.17 + 0.3 * (1 - t)) * (h / 14) * 1.2
  }
  const leaf = mergeGeometries(parts)
  setNormals(leaf, (p) => new THREE.Vector3(p.x, 0.55 * Math.hypot(p.x, p.z) + 0.3, p.z))
  shade(leaf, (p) => 0.26 + 0.95 * Math.min(1, Math.hypot(p.x, p.z) / (spread * Math.max(0.12, 1 - p.y / h))))
  const trunk = new THREE.CylinderGeometry(0.03, 0.2 * (h / 14), h * 0.97, 7, 1)
  trunk.translate(0, h * 0.485, 0)
  return { leaf, trunk, h, w: spread * 2.15, broad: false }
}

export function broadleaf(seed: number, h: number, spread: number, n: number): TreeGeo {
  const r = rng(seed), parts: THREE.BufferGeometry[] = [], limbs: THREE.BufferGeometry[] = []
  const blobs: [THREE.Vector3, number][] = []
  const lean = (r() - 0.5) * 0.6
  const top = new THREE.Vector3(lean, h * 0.93, 0)
  const tr = new THREE.CylinderGeometry(0.05, 0.17, h * 0.93, 7, 4); tr.translate(0, h * 0.465, 0)
  const tp = tr.attributes.position
  for (let i = 0; i < tp.count; i++) { const t = tp.getY(i) / h; tp.setX(i, tp.getX(i) + lean * t * t) }
  limbs.push(tr)
  for (let i = 0; i < 15; i++) {
    const t = 0.32 + 0.62 * (i / 15), a = i * 2.4 + r(), rad = spread * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, (t - 0.2) * 1.25))) * (0.6 + r() * 0.5)
    const from = new THREE.Vector3(lean * t * t, h * t * 0.86, 0)
    const to = new THREE.Vector3(Math.cos(a) * rad + lean * t, h * t + rad * 0.45, Math.sin(a) * rad)
    blobs.push([to, spread * (0.3 + r() * 0.16)])
    const d = to.clone().sub(from), g = new THREE.CylinderGeometry(0.015, 0.05, d.length(), 5)
    g.translate(0, d.length() / 2, 0)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(from.x, from.y, from.z)
    limbs.push(g)
  }
  blobs.push([top, spread * 0.4])
  const tones = blobs.map(() => r())
  for (let i = 0; i < n; i++) {
    const [c, br] = blobs[i % blobs.length], s = 0.6 + r() * 0.5
    const tone = (0.62 + 0.5 * tones[i % blobs.length]) * (0.8 + r() * 0.4)
    const g = new THREE.PlaneGeometry(s, s)
    g.rotateX(r() * 3); g.rotateY(r() * 6.283)
    const u = r() * 2 - 1, a = r() * 6.283, q = Math.cbrt(r()) * br, s2 = Math.sqrt(1 - u * u)
    g.translate(c.x + Math.cos(a) * s2 * q, c.y + u * q * 0.8, c.z + Math.sin(a) * s2 * q)
    // undersides of each clump fall into shade
    const lit = tone * (0.78 + 0.34 * u)
    setColor(g, () => [lit, lit, lit])
    parts.push(g)
  }
  const leaf = mergeGeometries(parts), mid = new THREE.Vector3(lean * 0.4, h * 0.62, 0)
  setNormals(leaf, (p) => p.clone().sub(mid).add(new THREE.Vector3(0, h * 0.14, 0)))
  shade(leaf, (p) => 0.42 + 0.72 * smooth(0, spread * 0.95, p.clone().sub(mid).multiply(new THREE.Vector3(1, 0.45, 1)).length()))
  return { leaf, trunk: mergeGeometries(limbs), h, w: spread * 2.5, broad: true, white: true }
}

const LEAF_VERT = /* glsl */ `
  vec3 iw=vec3(0.);
  #ifdef USE_INSTANCING
    iw=instanceMatrix[3].xyz;
  #endif
  float wv=sin(uTime*1.3+iw.x*.7+position.y*.4)+.5*sin(uTime*2.9+position.x*2.+iw.z);
  transformed+=vec3(wv*.012*position.y*.35,sin(uTime*3.1+position.x*3.+position.z*2.)*.012,cos(uTime*1.1+iw.z)*.006*position.y);`
const LEAF_LIGHT = (k: number) => /* glsl */ `{
  vec3 vd=normalize(vW-cameraPosition);
  outgoingLight+=diffuseColor.rgb*uSunCol*(pow(max(dot(vd,uSunDir),0.),2.5)*${k.toFixed(2)}+.1);
}`

type Tex = THREE.Texture
export function treeMaterials(vars: TreeGeo[], fir: Tex, lf: Tex, bark: Tex, white: Tex) {
  return vars.map((v) => {
    const leaf = patch(new THREE.MeshStandardMaterial({ map: v.broad ? lf : fir, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true }), {
      key: 'leaf' + v.broad, vert: LEAF_VERT, normal: 'normal=normalize(vNormal);', light: LEAF_LIGHT(v.broad ? 1.7 : 0.7),
    })
    const trunk = patch(new THREE.MeshStandardMaterial({ map: v.white ? white : bark, roughness: 1 }), { key: 'bark' })
    return { leaf, trunk }
  })
}

/** Photographs each kind of tree once, for drawing the distant ones as flat cards that face you. */
export function treeCards(renderer: THREE.WebGLRenderer, vars: TreeGeo[], fir: Tex, lf: Tex, bark: Tex, white: Tex) {
  const CELL = 384, rt = new THREE.WebGLRenderTarget(CELL * vars.length, CELL * 2, {
    type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
  })
  const bs = new THREE.Scene()
  renderer.setRenderTarget(rt)
  const old = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha()
  renderer.setClearColor(0x000000, 0); renderer.clear()
  vars.forEach((v, i) => {
    bs.clear()
    const map = (t: THREE.Texture) => new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true })
    const tg = v.trunk.clone(); setColor(tg, () => [0.42, 0.52, 0.7])
    bs.add(new THREE.Mesh(v.leaf, map(v.broad ? lf : fir)), new THREE.Mesh(tg, map(v.white ? white : bark)))
    const cam = new THREE.OrthographicCamera(-v.w / 2, v.w / 2, v.h * 1.03, 0, -50, 50)
    rt.viewport.set(i * CELL, 0, CELL, CELL * 2); rt.scissor.copy(rt.viewport); rt.scissorTest = true
    renderer.setRenderTarget(rt)
    renderer.render(bs, cam)
    tg.dispose(); bs.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose() })
  })
  renderer.setRenderTarget(null)
  renderer.setClearColor(old, oa)
  const uModel = { value: 99 }
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U, tA: { value: rt.texture }, uModel },
    vertexShader: /* glsl */ `attribute vec4 ip,iq; attribute vec3 ic; attribute float id; uniform float uModel; varying vec2 vUv,vQ; varying vec3 vW,vC,vR; varying float vB; uniform vec3 uEye; uniform float uTime;
      void main(){ vec3 f=uEye-ip.xyz; f.y=0.; f=normalize(f); vec3 r=vec3(f.z,0.,-f.x);
        vec3 w=ip.xyz+r*position.x*iq.x+vec3(0.,position.y*iq.y,0.); w+=r*sin(uTime*1.2+ip.x)*.02*position.y*position.y*iq.y*.12;
        vW=w; vQ=vec2(position.x*2.,position.y); vR=r; vC=ic; vB=iq.w; vUv=vec2((ip.w+.5+position.x*iq.z*.985)/${vars.length}.,position.y);
        gl_Position=id<uModel?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: /* glsl */ `varying vec2 vUv,vQ; varying vec3 vW,vC,vR; varying float vB; uniform sampler2D tA; ${ENV_GLSL}
      void main(){ vec4 t=texture2D(tA,vUv,-.6);
        // small mips average the gaps in, so far trees would thin out to nothing without a boost
        vec2 px=vec2(${(CELL * vars.length).toFixed(1)},${(CELL * 2).toFixed(1)}); vec2 gx=dFdx(vUv)*px,gy=dFdy(vUv)*px; float lod=max(0.,.5*log2(max(dot(gx,gx),dot(gy,gy))));
        if(t.a*(1.+lod*.55)<.38) discard;
        vec3 a=t.rgb/max(t.a,.08); a=mix(a*vec3(1.5,1.2,.9),a*vC,max(1.-vB,smoothstep(-.03,.02,a.r-a.b))); vec3 V=normalize(cameraPosition-vW);
        vec3 N=normalize(vR*vQ.x*1.1+V*.62+vec3(0.,.42,0.));
        float ao=mix(.45,1.,smoothstep(0.,.6,vQ.y));
        float df=max(dot(N,uSunDir)*.82+.18,0.);
        float tr=pow(max(dot(-V,uSunDir),0.),2.5)*mix(.55,1.5,vB);
        vec3 c=a*(uAmb*(.55+.45*N.y)*ao+uSunCol*(df*.95+tr*.8)*ao);
        gl_FragColor=vec4(aerial(c,vW),1.); }`,
  })
  return { rt, material, uModel }
}

/** Willow and brush. */
export function bushKit(r: () => number, lf: Tex) {
  const bushParts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 90; i++) {
    const s = 0.34 + r() * 0.3, g = new THREE.PlaneGeometry(s, s * 1.2), a = r() * 6.283, q2 = Math.sqrt(r()) * 0.75, y = 0.12 + r() * 1.05 * (1 - q2 * 0.5)
    g.rotateX((r() - 0.5) * 1.2); g.rotateY(r() * 6.283); g.translate(Math.cos(a) * q2, y, Math.sin(a) * q2)
    bushParts.push(g)
  }
  const bush = mergeGeometries(bushParts)
  setNormals(bush, (p) => new THREE.Vector3(p.x, p.y * 0.7 + 0.1, p.z))
  setColor(bush, (p) => { const a = 0.32 + 0.7 * Math.min(1, p.y); return [a, a, a] })
  const bushM = patch(new THREE.MeshStandardMaterial({ map: lf, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9, vertexColors: true }), {
    key: 'bush', vert: LEAF_VERT, normal: 'normal=normalize(vNormal);', light: LEAF_LIGHT(1.1),
  })
  return { bush, bushM }
}

/** One tuft of grass. */
export function grassKit(r: () => number) {
  const blades: number[] = [], bcol: number[] = [], bn: number[] = []
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.283, d = r() * 0.14, h = 0.34 + r() * 0.42, l = (r() - 0.3) * 0.42, wd = 0.007 + r() * 0.006
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d, dx = Math.cos(a) * l, dz = Math.sin(a) * l, sx = -Math.sin(a) * wd, sz = Math.cos(a) * wd
    const P = [0, 0.5, 1].map((t) => [bx + dx * t * t, h * (t - 0.12 * t * t), bz + dz * t * t, wd ? 1 - t : 0])
    const tri = (p: number[][]) => p.forEach((v) => { blades.push(v[0], v[1], v[2]); const c = 0.4 + 0.75 * (v[1] / h); bcol.push(c, c, c); bn.push(v[0] * 1.5, 1, v[2] * 1.5) })
    const L = (j: number) => [P[j][0] - sx * P[j][3], P[j][1], P[j][2] - sz * P[j][3]], Rr = (j: number) => [P[j][0] + sx * P[j][3], P[j][1], P[j][2] + sz * P[j][3]]
    tri([L(0), Rr(0), L(1)]); tri([Rr(0), Rr(1), L(1)]); tri([L(1), Rr(1), P[2]])
  }
  const gg = new THREE.BufferGeometry()
  gg.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3))
  gg.setAttribute('color', new THREE.Float32BufferAttribute(bcol, 3))
  gg.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3))
  const gm = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, vertexColors: true }), {
    key: 'grass',
    vert: /* glsl */ `vec3 iw=instanceMatrix[3].xyz; float gust=texture2D(tNoise,iw.xz*.02-vec2(uTime*.05,uTime*.02)).r;
      transformed.x+=position.y*position.y*(.12+gust*.55+.07*sin(uTime*4.+iw.x*3.)); transformed.z+=position.y*position.y*.1*sin(uTime*2.3+iw.z*2.);`,
    vertPars: 'uniform sampler2D tNoise;',
    normal: 'normal=normalize(vNormal);', light: LEAF_LIGHT(1.3),
  })
  return { gg, gm }
}

export interface Plants { group: THREE.Group; detail(l: Level): void; dispose(): void }

export function buildPlants(renderer: THREE.WebGLRenderer, river: River, eye: THREE.Vector3): Plants {
  const group = new THREE.Group()
  const { beat } = river
  const r = rng(beat.seed * 77 + 5)
  const fir = firTexture(), lf = leafTexture(), bark = barkTexture(false), white = barkTexture(true)

  const vars: TreeGeo[] = [
    conifer(1, 15, 2.5), conifer(2, 18, 2.7), conifer(3, 12, 2.7),
    broadleaf(4, 11, 2.3, 640), broadleaf(5, 9, 2.7, 640),
  ]
  const mats = treeMaterials(vars, fir, lf, bark, white)
  // autumn: each broadleaf tree gets its own point between green-gold, gold and rust
  const tintOf = (broad: boolean) => {
    const c = new THREE.Color()
    if (!broad) { const v = 0.8 + r() * 0.5; return c.setRGB(v * (0.85 + r() * 0.3), v, v * (0.8 + r() * 0.3)) }
    const t = r()
    return t < 0.68 ? c.setRGB(0.86, 0.5 + r() * 0.12, 0.045) : t < 0.86 ? c.setRGB(0.52, 0.5, 0.07) : c.setRGB(0.76, 0.27, 0.045)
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
    const v = broad ? 3 + Math.floor(r() * 2) : Math.floor(r() * 3)
    const inst = { x, y: river.height(x, z) - 0.15, z, s: (0.6 + r() * 0.7) * (nb < 8 ? 0.8 : 1), v, rot: r() * 6.283, tint: tintOf(broad) }
    ;(d < 34 && near.length < 26 ? near : far).push(inst)
  }
  // timber climbing the valley sides
  for (let i = 0, n = 0; i < 26000 && n < 5200; i++) {
    const a = -2.05 + r() * 3.7, d = 85 + Math.pow(r(), 0.8) * 560
    const x = eye.x + Math.sin(a) * d, z = eye.z - Math.cos(a) * d, nb = Math.abs(z - zc(x)) - river.halfWidth(x)
    if (nb < 14 + r() * 26) continue
    const y = river.height(x, z)
    if (y > 150 * (0.7 + r() * 0.5)) continue
    if (N.at(x * 0.012 + 3, z * 0.012) * 0.8 + N.at(x * 0.05, z * 0.05) * 0.4 + smooth(25, 90, nb) * 0.55 < 0.12) continue
    const grove = N.at(x * 0.009 + 50, z * 0.009) > 0.28 - beat.light.aspen * 0.35 && y < 60, broad = grove && r() < 0.8
    far.push({ x, y: y - 0.4, z, s: 0.75 + r() * 0.65, v: broad ? 3 + Math.floor(r() * 2) : Math.floor(r() * 3), rot: r() * 6.283, tint: tintOf(broad) })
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
      const im = new THREE.InstancedMesh(v[part], mats[vi][part], list.length)
      list.forEach((t, i) => {
        im.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(t.s, t.s, t.s)))
        if (part === 'leaf') im.setColorAt(i, t.tint)
      })
      im.castShadow = true; im.receiveShadow = part === 'trunk'
      im.frustumCulled = false
      group.add(im); models.push({ im, d: list.map(away) })
    }
  })

  // --- distant trees: billboards ---
  const { rt, material: bm, uModel } = treeCards(renderer, vars, fir, lf, bark, white)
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
  const { bush, bushM } = bushKit(r, lf)
  const bi = new THREE.InstancedMesh(bush, bushM, 210)
  let k = 0
  for (let t = 0; t < 4000 && k < 210; t++) {
    const x = -75 + r() * 110, side = r() < 0.72 ? -1 : 1, w = river.halfWidth(x)
    const n = side * (w + (side > 0 ? 6.5 : 1.3) + Math.pow(r(), 2) * 12), z = n + zc(x)
    if (Math.hypot(x - eye.x, z - eye.z) < 8 || (side > 0 && x > -14)) continue
    if (N.at(x * 0.13, n * 0.2 + 5) < -0.05) continue
    const s = 0.55 + r() * 0.95
    bi.setMatrixAt(k, m.compose(new THREE.Vector3(x, river.height(x, z) - 0.08, z), q.setFromAxisAngle(up, r() * 6.283), new THREE.Vector3(s * 1.25, s, s * 1.25)))
    const g = r()
    bi.setColorAt(k++, g < 0.5 ? new THREE.Color(0.3 + r() * 0.1, 0.36, 0.09) : g < 0.8 ? new THREE.Color(0.62, 0.42, 0.07) : new THREE.Color(0.55, 0.17, 0.06))
  }
  bi.count = k; bi.castShadow = true; bi.frustumCulled = false
  group.add(bi)

  // --- grass ---
  const { gg, gm } = grassKit(r)
  const GN = 9500, tufts: { m: THREE.Matrix4; c: THREE.Color; x: number }[] = []
  k = 0
  const gt = new THREE.Color()
  for (let t = 0; t < 60000 && k < GN; t++) {
    const x = -62 + Math.pow(r(), 0.75) * 92, side = r() < 0.6 ? -1 : 1, w = river.halfWidth(x)
    const nb = side > 0 ? 4 + Math.pow(r(), 1.4) * 12 : 0.55 + Math.pow(r(), 1.8) * 12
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
  const allBushes = bi.count

  return {
    group,
    detail(l) {
      for (const { im, d } of models) im.count = d.filter((v) => v < l.trees).length
      uModel.value = l.trees
      bg.instanceCount = Math.round(all.length * l.forest)
      bi.count = Math.round(allBushes * l.bushes)
      for (const { im, n } of lawns) im.count = Math.round(n * l.grass)
    },
    dispose() {
      group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); if (o instanceof THREE.InstancedMesh) o.dispose() } })
      rt.dispose(); for (const t of [fir, lf, bark, white]) t.dispose()
    },
  }
}
