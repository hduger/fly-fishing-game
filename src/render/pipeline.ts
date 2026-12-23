import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { U } from './env'
import { LEVELS, type Level } from './scaler'
import type { Water } from './water'

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false }))

/** Reflection -> scene -> water -> bloom and grade. Layer 1 is left out of reflections. */
export class Pipeline {
  private r: THREE.WebGLRenderer
  private water: Water
  private refl: THREE.WebGLRenderTarget
  private main: THREE.WebGLRenderTarget
  private comp: THREE.WebGLRenderTarget
  private b: THREE.WebGLRenderTarget[]
  private rcam = new THREE.PerspectiveCamera()
  private frame = 0
  private level: Level = LEVELS[LEVELS.length - 1]
  private size: [number, number] = [8, 8]
  private stale = true
  private copy = quad('uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor=texture2D(t,vUv); }', { t: { value: null } })
  private bright = quad(/* glsl */ `uniform sampler2D t; uniform vec2 px; varying vec2 vUv; void main(){ vec3 c=vec3(0.);
    for(int i=0;i<4;i++){ vec2 o=vec2(i%2==0?-1.:1.,i<2?-1.:1.)*px; vec3 s=min(texture2D(t,vUv+o).rgb,vec3(14.)); c+=s*max(0.,max(s.r,max(s.g,s.b))-.92)/(1.+max(s.r,max(s.g,s.b))); } gl_FragColor=vec4(c*.25,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } })
  private blur = quad(/* glsl */ `uniform sampler2D t; uniform vec2 px; varying vec2 vUv; void main(){ vec3 c=texture2D(t,vUv).rgb*.227;
    c+=(texture2D(t,vUv+px*1.385).rgb+texture2D(t,vUv-px*1.385).rgb)*.316; c+=(texture2D(t,vUv+px*3.231).rgb+texture2D(t,vUv-px*3.231).rgb)*.0703; gl_FragColor=vec4(c,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } })
  readonly grade = {
    t: { value: null as THREE.Texture | null }, b1: { value: null as THREE.Texture | null }, b2: { value: null as THREE.Texture | null },
    uExp: { value: 1 }, uSun: { value: new THREE.Vector3() }, uTime: U.uTime, uVig: { value: 1 }, uRays: { value: 1 },
  }
  private final = quad(/* glsl */ `uniform sampler2D t,b1,b2; uniform float uExp,uTime,uVig,uRays; uniform vec3 uSun; varying vec2 vUv;
    vec3 aces(vec3 v){ v=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.432951)+.238081;
      return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
    void main(){ vec3 c=texture2D(t,vUv).rgb+texture2D(b1,vUv).rgb*.42+texture2D(b2,vUv).rgb*.4;
      if(uSun.z>0.){ vec3 s=vec3(0.); vec2 d=(uSun.xy-vUv)/14.; vec2 p=vUv; float w=1.; for(int i=0;i<12;i++){ p+=d; s+=texture2D(b2,clamp(p,0.,1.)).rgb*w; w*=.9; } c+=s*.05*uSun.z*uRays; }
      c=aces(c*uExp*1.55);
      float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.12);
      c=pow(c,vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.16);
      vec2 q=vUv-.5; c*=1.-uVig*dot(q,q)*.62;
      c+=(fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.012;
      gl_FragColor=vec4(c,1.); }`, this.grade)

  constructor(r: THREE.WebGLRenderer, water: Water) {
    this.r = r
    this.water = water
    const hf = { type: THREE.HalfFloatType }
    this.refl = new THREE.WebGLRenderTarget(4, 4, hf)
    this.main = new THREE.WebGLRenderTarget(4, 4, { ...hf, samples: 4 })
    this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)
    this.comp = new THREE.WebGLRenderTarget(4, 4, { ...hf, depthBuffer: false })
    this.b = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, { ...hf, depthBuffer: false }))
    this.rcam.layers.set(0)
  }

  setLevel(l: Level) {
    this.level = l
    if (this.main.samples !== l.msaa) { this.main.samples = l.msaa; this.main.dispose() }
    this.resize(...this.size)
  }

  /** Draws the shadows once, off screen, for levels that then leave them alone. */
  bakeShadows(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    this.r.shadowMap.needsUpdate = true
    this.reflect(cam)
    this.r.setRenderTarget(this.refl); this.r.render(scene, this.rcam); this.r.setRenderTarget(null)
    this.stale = true
  }

  resize(w: number, h: number) {
    w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h))
    this.size = [w, h]; this.stale = true
    this.refl.setSize(Math.max(8, Math.round(w * this.level.refl)), Math.max(8, Math.round(h * this.level.refl)))
    this.main.setSize(w, h)
    this.comp.setSize(w, h)
    this.b[0].setSize(w >> 2, h >> 2); this.b[1].setSize(w >> 2, h >> 2)
    this.b[2].setSize(w >> 4, h >> 4); this.b[3].setSize(w >> 4, h >> 4)
    this.water.uniforms.uRes.value.set(w, h)
  }

  private reflect(cam: THREE.PerspectiveCamera) {
    const { rcam } = this
    const n = new THREE.Vector3(0, 1, 0)
    const pos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld)
    const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld)
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(pos)
    rcam.position.set(pos.x, -pos.y, pos.z)
    rcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n)
    rcam.lookAt(look.x, -look.y, look.z)
    rcam.far = cam.far
    rcam.updateMatrixWorld()
    rcam.projectionMatrix.copy(cam.projectionMatrix)
    this.water.uniforms.uRefM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(rcam.projectionMatrix).multiply(rcam.matrixWorldInverse)
    // near plane laid on the water so nothing below it gets reflected
    const pl = new THREE.Plane(n, 0.0).applyMatrix4(rcam.matrixWorldInverse)
    const c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant)
    const e = rcam.projectionMatrix.elements
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14])
    c.multiplyScalar(2 / c.dot(q))
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w
    rcam.projectionMatrixInverse.copy(rcam.projectionMatrix).invert()
  }

  /** Redraw shadows more often: on something big and fast, late shadows flicker. */
  quick = false

  render(scene: THREE.Scene, overlay: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const { r, water } = this
    const wu = water.uniforms
    cam.updateMatrixWorld()
    U.uEye.value.copy(cam.position)
    this.frame++
    const { shadow, shadowQuick, reflEvery } = this.level, due = this.quick ? shadowQuick : shadow
    r.shadowMap.needsUpdate = due > 0 && this.frame % due === 0
    if (this.stale || this.frame % reflEvery === 0) {
      this.stale = false
      this.reflect(cam)
      r.setRenderTarget(this.refl); r.clear(); r.render(scene, this.rcam)
    }
    r.setRenderTarget(this.main); r.clear(); r.render(scene, cam)

    r.setRenderTarget(this.comp)
    this.set(this.copy, this.main.texture)
    this.copy.render(r)
    wu.tOpaque.value = this.main.texture; wu.tDepth.value = this.main.depthTexture; wu.tRefl.value = this.refl.texture
    wu.uInvVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert()
    r.render(water.scene, cam)
    r.render(overlay, cam)

    const [a, a2, b, b2] = this.b
    this.pass(this.bright, this.comp.texture, a, 1 / a.width / 2, 1 / a.height / 2)
    this.pass(this.blur, a.texture, a2, 1 / a.width, 0); this.pass(this.blur, a2.texture, a, 0, 1 / a.height)
    this.pass(this.blur, a.texture, b, 1 / b.width, 0); this.pass(this.blur, b.texture, b2, 0, 1 / b.height)
    this.pass(this.blur, b2.texture, b, 2 / b.width, 0); this.pass(this.blur, b.texture, b2, 0, 2 / b.height)

    const s = new THREE.Vector3().copy(U.uSunDir.value).multiplyScalar(1000).add(cam.position).project(cam)
    const front = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).dot(U.uSunDir.value) > 0
    const off = Math.max(Math.abs(s.x), Math.abs(s.y))
    this.grade.uSun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, front ? Math.max(0, 1.6 - off) : 0)
    this.grade.t.value = this.comp.texture; this.grade.b1.value = a.texture; this.grade.b2.value = b2.texture
    r.setRenderTarget(null)
    this.final.render(r)
  }

  private set(q: FullScreenQuad, t: THREE.Texture) { (q.material as THREE.ShaderMaterial).uniforms.t.value = t }
  private pass(q: FullScreenQuad, src: THREE.Texture, dst: THREE.WebGLRenderTarget, x: number, y: number) {
    this.set(q, src)
    ;(q.material as THREE.ShaderMaterial).uniforms.px.value.set(x, y)
    this.r.setRenderTarget(dst)
    q.render(this.r)
  }
}
