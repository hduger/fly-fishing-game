import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { U } from './env'

const LIB = /* glsl */ `
varying vec2 vUv;
vec2 h2(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float h1(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5453); }
float gn(vec2 p,float P){ vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(normalize(h2(mod(i+o,P))-.5+1e-4),f-o)
  return mix(mix(G(vec2(0,0)),G(vec2(1,0)),u.x),mix(G(vec2(0,1)),G(vec2(1,1)),u.x),u.y)*1.4; }
float fbm(vec2 p,float P,int o){ float s=0.,a=.5; for(int i=0;i<o;i++){ s+=a*gn(p,P); p=p*2.+3.; P*=2.; a*=.5; } return s; }`

function bake(r: THREE.WebGLRenderer, size: number, body: string, type: THREE.TextureDataType = THREE.UnsignedByteType, uniforms: Record<string, THREE.IUniform> = {}) {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type, depthBuffer: false, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8,
  })
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: LIB + body,
  })
  const q = new FullScreenQuad(mat)
  r.setRenderTarget(rt)
  q.render(r)
  r.setRenderTarget(null)
  mat.dispose(); q.dispose()
  return rt.texture
}

/** Turns a grey 2 x 2 sheet into one texture holding a map in each channel. */
export function unpackMaps(r: THREE.WebGLRenderer, sheet: ImageBitmap) {
  const t = new THREE.Texture(sheet)
  t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true
  const n = sheet.width / 2
  const out = bake(r, n, `uniform sampler2D tSheet; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); const int n=${n};
    gl_FragColor=vec4(texelFetch(tSheet,p,0).r,texelFetch(tSheet,p+ivec2(n,0),0).r,texelFetch(tSheet,p+ivec2(0,n),0).r,texelFetch(tSheet,p+n,0).r); }`,
    THREE.UnsignedByteType, { tSheet: { value: t } })
  t.dispose()
  return out
}

// River cobbles: rounded Voronoi cells with the red, green and slate argillite you see in mountain streams.
const PEB = /* glsl */ `
vec4 vor(vec2 p,float P){ vec2 n=floor(p),f=fract(p); float d1=9.,d2=9.; vec2 id=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 c=mod(n+g,P); vec2 o=h2(c)*.78+.11;
    vec2 d=g+o-f; float a=h1(c)*3.14; d=mat2(cos(a),-sin(a),sin(a),cos(a))*d; d.x*=mix(.8,1.25,h1(c+7.)); float q=dot(d,d);
    if(q<d1){ d2=d1; d1=q; id=c; } else if(q<d2) d2=q; }
  return vec4(sqrt(d1),sqrt(d2),id); }
float stone(vec4 v){ float e=v.y-v.x; float r=smoothstep(.02,.42,e)*smoothstep(.78,.34,v.x); return pow(r,.8)*(.72+.28*(1.-v.x)); }
void layers(vec2 uv,out float h,out vec3 col){
  vec2 w=vec2(fbm(uv*9.,9.,3),fbm(uv*9.+4.,9.,3))*.011;
  vec4 a=vor((uv+w)*13.,13.), b=vor((uv+w*.6)*30.,30.), c=vor(uv*74.,74.);
  float ha=stone(a)*step(.34,h1(a.zw+3.)), hb=stone(b)*.55*step(.2,h1(b.zw+5.)), hc=stone(c)*.26;
  vec2 id=a.zw; h=ha; if(hb>h){h=hb;id=b.zw+40.;} if(hc>h){h=hc;id=c.zw+90.;}
  float t=h1(id+11.), v=h1(id+19.);
  col=t<.26?vec3(.30,.31,.30):t<.42?vec3(.40,.36,.29):t<.55?vec3(.23,.29,.27):t<.67?vec3(.40,.25,.20):t<.8?vec3(.50,.45,.36):t<.92?vec3(.21,.24,.29):vec3(.60,.57,.50);
  col*=.68+.6*v; col*=.86+.3*fbm(uv*64.+id*3.,64.,3);
  col*=.16+.84*smoothstep(.03,.7,h/(.001+(ha>=hb&&ha>=hc?1.:hb>=hc?.55:.26)));
}`

export function bakeTextures(r: THREE.WebGLRenderer) {
  U.tNoise.value = bake(r, 512, /* glsl */ `
    void main(){
      float a=fbm(vUv*6.,6.,6)*.75+.5, b=fbm(vUv*14.+2.,14.,5)*.75+.5;
      vec2 p=vUv*6.28318*2.-250.; vec2 i=p; float c=1.;
      for(int n=0;n<5;n++){ float t=1.7*(1.-(3.5/float(n+1))); i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x)); c+=1./length(vec2(p.x/(sin(i.x+t)/.005),p.y/(cos(i.y+t)/.005))); }
      c=1.17-pow(c/5.,1.4); c=clamp(pow(abs(c),8.),0.,1.);
      gl_FragColor=vec4(a,b,c,gn(vUv*32.,32.)*.5+.5);
    }`)
  U.tPeb.value = bake(r, 1024, PEB + `void main(){ float h; vec3 c; layers(vUv,h,c); gl_FragColor=vec4(c,h); }`)
  U.tPebN.value = bake(r, 1024, PEB + `void main(){ float h,x,y; vec3 c; float e=1./1024.; layers(vUv,h,c); layers(vUv+vec2(e,0.),x,c); layers(vUv+vec2(0.,e),y,c);
    gl_FragColor=vec4(clamp((h-x)*7.,-1.,1.)*.5+.5,clamp((h-y)*7.,-1.,1.)*.5+.5,h,1.); }`)
  const water = bake(r, 512, /* glsl */ `
    float H(vec2 u){ float a=fbm(u*5.,5.,5); return a+.35*(1.-abs(fbm(u*9.+3.,9.,4)*2.)); }
    void main(){ float e=1./512.; float h=H(vUv); gl_FragColor=vec4((h-H(vUv+vec2(e,0.)))*26.,(h-H(vUv+vec2(0.,e)))*26.,h,1.); }`, THREE.HalfFloatType)
  return { water }
}
