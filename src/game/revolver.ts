import * as THREE from 'three'
import { patch } from '../render/env'
import { clamp, smooth } from '../world/noise'
import { buildHand } from './hand'

/** The bear gun you carry on your chest: a short, heavy revolver. Points down -z, grip toward +z. */
export class Revolver {
  readonly root = new THREE.Group()
  private drum: THREE.Group
  private flash: THREE.Mesh
  private flashT = 9

  constructor() {
    // brushed steel mirrors the sky above and the dark ground below
    const metal = (color: number, roughness: number, shine: number) => patch(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.55 }), {
      key: `gun${shine}`, vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
      color: 'float bru=texture2D(tNoise,vec2(vL.z*3.,(vL.y+vL.x)*90.)).g; diffuseColor.rgb*=.82+.3*bru;',
      light: `{ vec3 e=normalize(vViewPosition), r=inverseTransformDirection(reflect(-e,normal),viewMatrix); float y=r.y+(bru-.5)*.12;
        vec3 sky=mix(uFogCol*1.05,uAmb*1.1,smoothstep(.1,.8,y)), env=mix(uAmb*.13*vec3(1.1,.95,.8),sky,smoothstep(-.12,.1,y)); env+=uSunCol*1.4*pow(max(0.,dot(r,uSunDir)),40.);
        float f=${shine.toFixed(2)}+(1.-${shine.toFixed(2)})*pow(1.-max(0.,dot(normal,e)),4.); outgoingLight=outgoingLight*.35+env*f*diffuseColor.rgb*1.5; }`,
    })
    const steel = metal(0xa9adb0, 0.35, 0.72), dark = metal(0x35383b, 0.4, 0.5), red = patch(new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6 }), { key: 'metal' })
    const wood = patch(new THREE.MeshStandardMaterial({ roughness: 0.45 }), {
      key: 'gungrip', vertPars: 'varying vec3 vL;', vert: 'vL=position;', fragPars: 'varying vec3 vL;',
      color: 'float gr=texture2D(tNoise,vec2(vL.y*3.+vL.z*2.,vL.z*22.+vL.x*8.)).g; diffuseColor.rgb=mix(vec3(.07,.03,.015),vec3(.27,.125,.055),smoothstep(.25,.75,gr));',
    })
    const add = (g: THREE.BufferGeometry, k: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = this.root) => { const o = new THREE.Mesh(g, k); o.position.set(x, y, z); o.castShadow = false; to.add(o); return o }
    /** A side view, given as points (forward, up), cut from bar stock with its edges broken. */
    const cut = (o: [number, number][], w: number, k: THREE.Material, bevel = 0.0016, hole?: [number, number][], curve = false) => {
      const V = (l: [number, number][]) => l.map(([u, v]) => new THREE.Vector2(u, v)), sh = curve ? new THREE.Shape().splineThru(V(o)) : new THREE.Shape(V(o))
      if (curve) sh.closePath()
      if (hole) sh.holes.push(new THREE.Path(V(hole)))
      const g = new THREE.ExtrudeGeometry(sh, { depth: w - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 24 }); g.translate(0, 0, -w / 2 + bevel); g.rotateY(Math.PI / 2)
      return add(g, k, 0, 0, 0)
    }
    const turned = (prof: [number, number][], k: THREE.Material, x: number, y: number, z: number) => { const g = new THREE.LatheGeometry(prof.map(([r, l]) => new THREE.Vector2(r, l)), 36); g.rotateX(-Math.PI / 2); return add(g, k, x, y, z) }
    turned([[0.0135, 0], [0.013, 0.143], [0.0118, 0.1465], [0.0078, 0.1475], [0.0068, 0.1455], [0.0062, 0.12]], steel, 0, 0.022, -0.05) // barrel, with a recessed crown
    turned([[0, 0], [0.006, 0.001], [0.006, 0.002]], dark, 0, 0.022, -0.172)
    turned([[0.0088, 0], [0.0088, 0.124], [0.0072, 0.1285], [0, 0.129]], steel, 0, 0.0005, -0.05) // ejector housing
    cut([[0.05, 0.03], [0.05, 0.0425], [0.1945, 0.0415], [0.197, 0.034], [0.197, 0.028]], 0.0085, steel) // rib
    cut([[0.166, 0.04], [0.1885, 0.0535], [0.192, 0.0535], [0.192, 0.04]], 0.0034, red, 0.0005) // front sight
    // frame, cut out for the cylinder
    cut([[0.052, 0.036], [0.05, 0.0445], [0.034, 0.047], [-0.03, 0.047], [-0.045, 0.042], [-0.051, 0.026], [-0.05, 0], [-0.062, -0.022], [-0.058, -0.04], [-0.03, -0.0365], [0.02, -0.0365], [0.052, -0.031], [0.055, -0.012]], 0.0225, steel, 0.0028, [[0.034, 0.0345], [0.034, -0.0225], [-0.0285, -0.0225], [-0.0285, 0.0345]])
    cut([[-0.024, 0.046], [-0.044, 0.046], [-0.043, 0.053], [-0.036, 0.055], [-0.026, 0.05]], 0.014, dark, 0.0008) // rear sight
    // cylinder: six flutes milled into the front of it, six chambers
    this.drum = new THREE.Group(); this.drum.position.set(0, 0.006, -0.003); this.root.add(this.drum)
    const dg = new THREE.CylinderGeometry(1, 1, 0.058, 132, 30), dp = dg.attributes.position
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i), z = dp.getZ(i), a = Math.atan2(z, x), t = dp.getY(i) / 0.058 + 0.5, q = Math.abs(((((a / 6.2832) * 6) % 1) + 1.5) % 1 - 0.5) / 0.5
      const reach = clamp((t - 0.36 - q * q * 0.16) * 12), flute = Math.sqrt(Math.max(0, 1 - (q / 0.56) ** 2)) * 0.0062 * reach, edge = 0.0012 * (smooth(0.96, 1, t) + smooth(0.04, 0, t))
      const r = Math.hypot(x, z) * (0.0268 - edge) - flute * smooth(0.6, 1, Math.hypot(x, z)); dp.setX(i, Math.cos(a) * r); dp.setZ(i, Math.sin(a) * r)
    }
    dg.rotateX(-Math.PI / 2); dg.computeVertexNormals(); add(dg, steel, 0, 0, 0, this.drum)
    for (let i = 0; i < 6; i++) { const a = ((i + 0.5) / 6) * 6.283, c = add(new THREE.CircleGeometry(0.0056, 16), dark, Math.cos(a) * 0.0172, Math.sin(a) * 0.0172, -0.0293, this.drum); c.rotation.y = Math.PI; const n = add(new THREE.BoxGeometry(0.0034, 0.0012, 0.007), dark, Math.cos(a - 0.1) * 0.0266, Math.sin(a - 0.1) * 0.0266, 0.02, this.drum); n.rotation.z = a - 0.1 + Math.PI / 2 }
    cut([[-0.045, 0.02], [-0.047, 0.043], [-0.053, 0.053], [-0.067, 0.058], [-0.071, 0.054], [-0.06, 0.044], [-0.058, 0.02]], 0.0075, dark, 0.0012) // hammer
    const guard = new THREE.CatmullRomCurve3([[0.022, -0.034], [0.02, -0.052], [0.004, -0.0625], [-0.018, -0.06], [-0.032, -0.048], [-0.038, -0.036]].map(([u, v]) => new THREE.Vector3(0, v, -u)))
    add(new THREE.TubeGeometry(guard, 40, 0.0032, 10), steel, 0, 0, 0)
    cut([[-0.004, -0.034], [0.003, -0.045], [0.003, -0.054], [-0.001, -0.055], [-0.005, -0.046], [-0.014, -0.034]], 0.005, dark, 0.0012) // trigger
    cut([[-0.046, -0.041], [-0.057, -0.026], [-0.067, -0.034], [-0.077, -0.056], [-0.094, -0.1], [-0.108, -0.136], [-0.092, -0.146], [-0.066, -0.142], [-0.056, -0.112], [-0.047, -0.082], [-0.043, -0.06]], 0.03, wood, 0.0095, undefined, true) // grip, swelling at the palm
    // the hand that holds it
    const hand = buildHand({ grip: 0.0165, wrist: [0.012, -0.045, 0.07], elbow: [0.05, -0.2, 0.3], thumb: [[-0.004, 0.012, 0.031], [-0.0235, 0.034, 0.012], [-0.0255, 0.043, -0.012]], point: true })
    hand.position.set(0, -0.078, 0.071); hand.rotation.set(-0.36, 0, 0); this.root.add(hand)
    const star = new THREE.Shape()
    for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283, r = i % 2 ? 0.035 : 0.1 + 0.055 * Math.abs(Math.sin(i * 2.7)); if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(r, 0) }
    this.flash = add(new THREE.ShapeGeometry(star), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5.4, 1.9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, 0.022, -0.23)
    this.flash.visible = false
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.frustumCulled = false; o.layers.set(1) } })
    this.root.visible = false
  }
  fire() { this.flashT = 0; this.flash.rotation.z = Math.random() * 6; this.drum.rotation.z += Math.PI / 3 }
  /** Show the flash for a frame, so its shader is ready. */
  warm() { this.flashT = 0 }
  update(dt: number) { this.flashT += dt; this.flash.visible = this.flashT < 0.07; this.flash.scale.setScalar(1 + this.flashT * 9) }
}
