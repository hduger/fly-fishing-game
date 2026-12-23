import * as THREE from 'three'
import { patch } from '../render/env'

/** The bear gun you carry on your chest: a short, heavy revolver. Points down -z, grip toward +z. */
export class Revolver {
  readonly root = new THREE.Group()
  private drum: THREE.Group
  private flash: THREE.Mesh
  private flashT = 9

  constructor() {
    const m = (color: number, roughness: number, metalness: number) => patch(new THREE.MeshStandardMaterial({ color, roughness, metalness }), { key: 'metal' })
    const steel = m(0x8d9296, 0.32, 0.75), dark = m(0x2a2d2f, 0.4, 0.7), wood = m(0x5a2f18, 0.5, 0), red = m(0xff5a1f, 0.6, 0)
    const add = (g: THREE.BufferGeometry, k: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = this.root) => { const o = new THREE.Mesh(g, k); o.position.set(x, y, z); o.castShadow = false; to.add(o); return o }
    const tube = (r0: number, r1: number, l: number, n = 24, open = false) => { const g = new THREE.CylinderGeometry(r0, r1, l, n, 1, open); g.rotateX(Math.PI / 2); return g }
    add(tube(0.0135, 0.0135, 0.15), steel, 0, 0.022, -0.125) // barrel
    add(tube(0.0085, 0.0085, 0.13), steel, 0, 0.001, -0.115) // ejector shroud
    add(new THREE.BoxGeometry(0.009, 0.014, 0.15), steel, 0, 0.0365, -0.122) // rib
    add(tube(0.0075, 0.0075, 0.004), dark, 0, 0.022, -0.2005) // muzzle
    add(new THREE.BoxGeometry(0.0035, 0.011, 0.016), red, 0, 0.048, -0.184) // front sight
    add(new THREE.BoxGeometry(0.02, 0.012, 0.098), steel, 0, 0.0405, -0.008); add(new THREE.BoxGeometry(0.02, 0.014, 0.1), steel, 0, -0.029, -0.004)
    add(new THREE.BoxGeometry(0.026, 0.075, 0.022), steel, 0, 0.004, 0.038); add(new THREE.BoxGeometry(0.022, 0.06, 0.012), steel, 0, 0.006, -0.046)
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.004, 0.009, 0.007), dark, s * 0.006, 0.051, 0.034) // rear sight
    this.drum = new THREE.Group(); this.drum.position.set(0, 0.006, -0.006); this.root.add(this.drum)
    add(tube(0.0265, 0.0265, 0.056, 30), steel, 0, 0, 0, this.drum)
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; add(tube(0.0062, 0.0062, 0.04, 10), dark, Math.cos(a) * 0.0268, Math.sin(a) * 0.0268, -0.01, this.drum) }
    const ham = add(new THREE.BoxGeometry(0.008, 0.03, 0.011), dark, 0, 0.045, 0.052); ham.rotation.x = 0.55
    const guard = add(new THREE.TorusGeometry(0.02, 0.003, 7, 20, Math.PI), steel, 0, -0.034, 0.008); guard.rotation.set(0, Math.PI / 2, Math.PI)
    const trig = add(new THREE.BoxGeometry(0.004, 0.018, 0.005), dark, 0, -0.043, 0.01); trig.rotation.x = -0.3
    const grip = add(new THREE.CapsuleGeometry(0.0195, 0.066, 6, 16), wood, 0, -0.064, 0.066); grip.rotation.x = -0.42; grip.scale.set(0.82, 1, 1.12)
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
