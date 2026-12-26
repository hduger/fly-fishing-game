import * as THREE from 'three'
import type { Beat } from '../world/beats'

/** Uniforms shared by every material in the scene, so light and haze always agree. */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color() },
  uAmb: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() },
  uFogSun: { value: new THREE.Color() },
  uFogD: { value: 0.002 },
  uMist: { value: 0 },
  /** How far trout are brightened so you can make them out through the water. */
  uLift: { value: 1 },
  uEye: { value: new THREE.Vector3() },
  /** 1 when the going is slow: shaders leave out the finer texture. */
  uLite: { value: 0 },
  tNoise: { value: null as THREE.Texture | null },
  tPeb: { value: null as THREE.Texture | null },
  tPebN: { value: null as THREE.Texture | null },
  /** 1 once the photographed stone has arrived. Each has colour, and maps: normal x and y, height, roughness. */
  uPhoto: { value: 0 },
  tStone: { value: null as THREE.Texture | null },
  tStoneM: { value: null as THREE.Texture | null },
  tRock: { value: null as THREE.Texture | null },
  tRockM: { value: null as THREE.Texture | null },
  tMoss: { value: null as THREE.Texture | null },
  tMossM: { value: null as THREE.Texture | null },
  /** Where trees stand over the ground: how closed in it is, and how shaded. `uCanopy` places it on the map. */
  tCanopy: { value: null as THREE.Texture | null },
  uCanopy: { value: new THREE.Vector4() },
}

// Real shadows only reach so far from you. Let them fade out at the edge instead of ending in a line, and
// remember in `gCover` how much they had to say, so shade from the tree map can take over beyond them.
THREE.ShaderChunk.shadowmap_pars_fragment = 'float gCover=0.;\n' + THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('return mix( 1.0, shadow, shadowIntensity );', `
  vec2 rim=abs(shadowCoord.xy-.5)*2.; float held=1.-smoothstep(.8,.99,max(rim.x,rim.y)); gCover=max(gCover,held); return mix(1.0,shadow,shadowIntensity*held);`)

export const CANOPY_GLSL = /* glsl */ `
uniform sampler2D tCanopy; uniform vec4 uCanopy;
vec2 canopy(vec2 p){ vec2 u=(p-uCanopy.xy)*uCanopy.zw; vec2 e=smoothstep(vec2(0.),vec2(.02),u)*smoothstep(vec2(1.),vec2(.98),u); return texture2D(tCanopy,u).rg*e.x*e.y; }`

export const ENV_GLSL = /* glsl */ `
uniform float uTime,uFogD,uMist,uLite,uPhoto;
uniform vec3 uSunDir,uSunCol,uAmb,uFogCol,uFogSun;
uniform sampler2D tNoise;
vec3 aerial(vec3 c, vec3 w){
  vec3 d=w-cameraPosition; float dist=length(d); d/=dist;
  float f=1.-exp(-dist*uFogD*mix(.35,1.,exp(-max(w.y,0.)*.006)));
  float s=pow(max(dot(d,uSunDir),0.),5.);
  vec3 fc=mix(uFogCol,uFogSun,s*.85);
  c=mix(c,fc,min(f,.93));
  if(uMist>.01){
    float n=texture2D(tNoise,w.xz*.011+vec2(uTime*.006,uTime*.002)).r*.75;
    n+=uLite>.5?.22:texture2D(tNoise,w.xz*.037-vec2(uTime*.009,0.)).g*.45;
    float m=exp(-max(w.y,0.)*.42)*(1.-exp(-max(dist-13.,0.)*.022))*smoothstep(.25,.85,n+.12);
    c=mix(c,mix(uFogCol,uFogSun,.35+.5*s)*1.05,min(m*uMist,.86));
  }
  return c;
}
float caustic(vec2 p){
  float a=texture2D(tNoise,p*.21+vec2(uTime*.021,uTime*.013)).b;
  float b=texture2D(tNoise,p*.17-vec2(uTime*.017,-uTime*.019)+.37).b;
  return min(a,b);
}`

interface PatchOpts {
  key: string
  uniforms?: Record<string, THREE.IUniform>
  vertPars?: string
  /** Runs before projection; may change `transformed` and `objectNormal` is already consumed. */
  vert?: string
  /** Runs before normals are transformed; may change `objectNormal`. */
  vertNormal?: string
  fragPars?: string
  color?: string
  normal?: string
  rough?: string
  light?: string
  /** Stands on the ground under the trees, so it shares their shade. */
  shade?: boolean
}

/** Adds shared haze, caustics and optional shader snippets to a built-in material. */
export function patch<T extends THREE.Material>(mat: T, o: PatchOpts): T {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\nuniform float uTime;\n${o.vertPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 w4=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          w4=instanceMatrix*w4;
        #endif
        vW=(modelMatrix*w4).xyz;`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${ENV_GLSL}\n${CANOPY_GLSL}\n${o.fragPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.color ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal ?? ''}`)
      .replace('#include <opaque_fragment>', `
        ${o.light ?? ''}
        if(vW.y<0.){ float cd=smoothstep(0.,-.18,vW.y); outgoingLight*=mix(1.,.62+1.9*caustic(vW.xz+vW.y*.3),cd); }
        ${o.shade ? 'if(vW.y>-1.6){ vec2 cs=canopy(vW.xz)*smoothstep(-1.5,-.1,vW.y); outgoingLight*=(1.-.5*cs.x)*(1.-.62*cs.y*(1.-gCover)); }' : ''}
        #include <opaque_fragment>`)
      .replace('#include <alphatest_fragment>', `
        #ifdef ALPHA_TO_COVERAGE
          diffuseColor.a=clamp((diffuseColor.a-alphaTest)/max(fwidth(diffuseColor.a),1e-4)+.5,0.,1.); if(diffuseColor.a<.04) discard;
        #else
          #include <alphatest_fragment>
        #endif`)
      .replace('#include <fog_fragment>', `gl_FragColor.rgb=aerial(gl_FragColor.rgb,vW);`)
  }
  mat.customProgramCacheKey = () => o.key
  return mat
}

export function applyLight(b: Beat) {
  const l = b.light
  const az = THREE.MathUtils.degToRad(l.sunAz), el = THREE.MathUtils.degToRad(l.sunEl)
  U.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
  U.uSunCol.value.set(l.sun).multiplyScalar(l.sunI / Math.PI)
  U.uAmb.value.set(l.sky).multiplyScalar(l.ambI / Math.PI)
  U.uFogCol.value.set(l.fog)
  U.uFogSun.value.set(l.fogSun).multiplyScalar(1.15)
  U.uFogD.value = l.fogD
  U.uMist.value = l.mist
  U.uLift.value = l.lift ?? 1
}
