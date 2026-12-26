import * as THREE from 'three'
import { patch } from '../render/env'
import { Flesh, skin, type Blob, type V3 } from '../beasts/sculpt'
import { clamp, lerp, smooth } from '../world/noise'

/*
 * A right hand closed round a grip, with a sun glove, and the sleeve of a wading jacket.
 * The grip runs up +y. The thumb lies along it on the +z side, the back of the hand faces +x, and the
 * fingers pass under it (-z) and come round to -x.
 */
const seg = (a: V3, b: V3, ra: number, rb: number, k = 0.004, bone = 0, sz = 1): Blob => ({ a, b, ra, rb, k, sz, bone })

export interface Hold { grip: number; wrist: V3; elbow: V3; thumb: [V3, V3, V3]; point: boolean }
export const ON_CORK: Hold = { grip: 0.0125, wrist: [0.04, -0.078, 0.002], elbow: [0.1, -0.34, -0.05], thumb: [[0.013, -0.016, 0.0275], [0.002, 0.022, 0.0235], [-0.003, 0.054, 0.0195]], point: false }

export function buildHand(h: Hold) {
  const f: Blob[] = [], on = (a: number, r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r]
  const thick = [0.0083, 0.0087, 0.0083, 0.0072], reach = [1, 1.05, 1, 0.86]
  for (let i = 0; i < 4; i++) {
    const y = 0.031 - i * 0.0192, r = thick[i], R = h.grip + r * 0.9, l = reach[i], lean = -0.004
    const knuckle = on(0.5 + i * 0.04, R + 0.011, y - 0.004), mid = on(-0.75 * l, R + 0.0075, y + lean), end = on(-2.15 * l, R + 0.001, y + lean * 1.6), tip = on(-3.15 * l, R - 0.001, y + lean * 1.8)
    if (i === 0 && h.point) { // the trigger finger lies forward instead
      f.push(seg(knuckle, [0.02, y + 0.016, -0.026], r * 1.12, r, 0.004, 1), seg([0.02, y + 0.016, -0.026], [0.008, y + 0.022, -0.043], r, r * 0.88, 0.003, 2), seg([0.008, y + 0.022, -0.043], [-0.006, y + 0.022, -0.04], r * 0.88, r * 0.78, 0.003, 3))
    } else f.push(seg(knuckle, mid, r * 1.12, r * 1.04, 0.0035, 1), seg(mid, end, r * 1.02, r * 0.92, 0.0022, 2), seg(end, tip, r * 0.92, r * 0.8, 0.0022, 3))
    // back of the hand, knuckle to wrist
    f.push(seg(knuckle, [lerp(knuckle[0], h.wrist[0], 0.85), lerp(y, h.wrist[1], 0.85), lerp(knuckle[2], h.wrist[2] + (1.5 - i) * 0.009, 0.85)], r * 1.24, 0.0118, 0.0055, 0))
  }
  const [t0, t1, t2] = h.thumb, root: V3 = [lerp(t0[0], h.wrist[0], 0.72), lerp(t0[1], h.wrist[1], 0.72), lerp(t0[2], h.wrist[2] + 0.008, 0.72)]
  f.push(seg(root, t0, 0.0165, 0.0125, 0.01, 0), seg(t0, t1, 0.0112, 0.0096, 0.004, 4), seg(t1, t2, 0.0098, 0.0078, 0.003, 5))
  f.push(seg([h.grip + 0.012, -0.03, 0.004], [lerp(0.02, h.wrist[0], 0.7), lerp(-0.03, h.wrist[1], 0.7), h.wrist[2]], 0.013, 0.017, 0.012, 0)) // the pad of the palm
  const e = new THREE.Vector3(...h.elbow).sub(new THREE.Vector3(...h.wrist)).normalize(), cuff: V3 = [h.wrist[0] + e.x * 0.06, h.wrist[1] + e.y * 0.06, h.wrist[2] + e.z * 0.06]
  f.push(seg(h.wrist, cuff, 0.0235, 0.025, 0.014, 0))
  // it closes on the grip, not through it
  const flesh = new Flesh(f), all = f.flatMap((b) => [b.a, b.b]), pad = 0.034
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((p) => p[i])) - pad) as V3, hi = [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i])) + pad) as V3
  const { pts, nor, idx } = skin(flesh, lo, hi, 0.0024), pos: number[] = [], nrm: number[] = [], col: number[] = []
  const nail = new THREE.Vector3(...t2).add(new THREE.Vector3(0, 0.001, 0.0075)), joints = f.filter((b) => b.bone >= 2 && b.bone !== 4).map((b) => new THREE.Vector3(...b.a))
  pts.forEach((p, i) => {
    const w = flesh.weights(p, 0.0012); let bare = 0
    for (const [b, v] of w) if (b === 2 || b === 3 || b === 5) bare += v // fingers of the glove stop at the middle joint
    const knuckle = Math.max(0, ...joints.map((j) => 1 - smooth(0.006, 0.0135, j.distanceTo(p)))), tip = w.reduce((a, [b, v]) => a + (b === 3 || b === 5 ? v : 0), 0)
    let c = [0.47, 0.285, 0.19]
    c = [c[0] * (1 + 0.05 * tip), c[1] * (1 - 0.13 * tip - 0.16 * knuckle), c[2] * (1 - 0.1 * tip - 0.2 * knuckle)]
    const on = (1 - smooth(0.0042, 0.0056, Math.hypot((p.x - nail.x) * 1.15, (p.y - nail.y) * 0.75))) * smooth(0.55, 0.8, nor[i].z)
    c = c.map((v, j) => lerp(v, [0.58, 0.41, 0.32][j], on))
    const cloth = 1 - smooth(0.35, 0.65, bare), hem = 1 - clamp(Math.abs(bare - 0.4) * 6)
    c = c.map((v, j) => lerp(v, [0.27, 0.262, 0.232][j], cloth) * (1 - 0.35 * hem))
    pos.push(p.x, p.y, p.z); nrm.push(nor[i].x, nor[i].y, nor[i].z); col.push(c[0], c[1], c[2], cloth + on * 0.4)
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('hue', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx)
  const hand = new THREE.Mesh(g, patch(new THREE.MeshStandardMaterial({ roughness: 0.55 }), {
    key: 'hand', vertPars: 'attribute vec4 hue; varying vec4 vHue; varying vec3 vL;', vert: 'vHue=hue; vL=position;', fragPars: 'varying vec4 vHue; varying vec3 vL;',
    color: /* glsl */ `{ float cl=smoothstep(.55,.9,vHue.a), n=texture2D(tNoise,vL.xy*9.+vL.z*6.).g, m=texture2D(tNoise,vL.yz*31.+vL.x*17.).g;
      float wy=vL.y*4200.; float knit=mix(.5+.5*sin(wy+2.*sin((vL.x+vL.z)*3600.)),.5,smoothstep(.5,1.6,fwidth(wy))); diffuseColor.rgb=vHue.rgb*mix(.84+.2*n+.16*m,(.72+.34*n)*(.8+.3*knit),cl); }`,
    rough: 'roughnessFactor=mix(.52,.95,smoothstep(.55,.9,vHue.a));',
    light: 'outgoingLight+=diffuseColor.rgb*(uAmb*.3+uSunCol*vec3(.09,.035,.02)*(1.-smoothstep(.55,.9,vHue.a)));', // light soaks into skin
  }))
  // sleeve: a loose tube with creases, gathered at the cuff
  const from = new THREE.Vector3(...h.wrist).addScaledVector(e, 0.018), len = new THREE.Vector3(...h.elbow).distanceTo(from), side = new THREE.Vector3().crossVectors(e, new THREE.Vector3(0, 0, 1)).normalize(), up = new THREE.Vector3().crossVectors(side, e)
  const sp: number[] = [], ix: number[] = [], A = 40, L = 70
  for (let i = 0; i <= L; i++) for (let j = 0; j <= A; j++) {
    const t = i / L, a = (j / A) * 6.2832, d = t * len, crease = Math.sin(d * 150 + 2.2 * Math.sin(a + d * 20)) * 0.0021 * smooth(0.03, 0.08, d) + Math.sin(d * 64 + a * 2 + 1) * 0.0024 * smooth(0.03, 0.1, d)
    const band = d < 0.03 ? 0.0295 + 0.002 * smooth(0, 0.004, d) - 0.0028 * smooth(0.024, 0.03, d) : lerp(0.0295, 0.05, Math.pow(t, 0.7)), r = (i === 0 ? 0.0215 : band) + crease * (0.6 + 0.4 * Math.cos(a * 2))
    const p = from.clone().addScaledVector(e, i === 0 ? 0.002 : d).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r); sp.push(p.x, p.y, p.z)
    if (i < L && j < A) { const q = i * (A + 1) + j; ix.push(q, q + A + 1, q + 1, q + 1, q + A + 1, q + A + 2) }
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(ix); sg.computeVertexNormals()
  const sleeve = new THREE.Mesh(sg, patch(new THREE.MeshStandardMaterial({ color: 0x5b6144, roughness: 0.82, side: THREE.DoubleSide }), {
    key: 'sleeve', vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
    color: 'diffuseColor.rgb*=(.8+.3*texture2D(tNoise,vL.xy*4.+vL.z*3.).g)*mix(.93+.1*step(.5,fract((vL.x+vL.y)*620.)),.98,smoothstep(.12,.35,fwidth((vL.x+vL.y)*620.)));', light: 'outgoingLight+=diffuseColor.rgb*uAmb*.2;',
  }))
  const out = new THREE.Group(); out.add(hand, sleeve)
  out.traverse((o) => { if (o instanceof THREE.Mesh) o.frustumCulled = false })
  return out
}
