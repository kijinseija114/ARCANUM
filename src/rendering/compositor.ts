import * as T from 'three'
import type { Uniforms } from './shared'

const vertex =/* glsl */`
  varying vec2 vUV;
  void main(){
    vUV=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`
const extract =/* glsl */`
  varying vec2 vUV;
  uniform sampler2D uInput;
  uniform vec2 uTexel;
  vec3 threshold(vec2 uv){
    vec3 c=texture2D(uInput,uv).rgb;
    float l=dot(c,vec3(.24,.53,.23));
    return c*c*smoothstep(.54,.94,l);
  }
  void main(){
    vec2 d=uTexel*.81;
    vec3 result=threshold(vUV-d)+threshold(vUV+d)
      +threshold(vUV+vec2(-d.x,d.y))+threshold(vUV+vec2(d.x,-d.y));
    gl_FragColor=vec4(result*.25,1.);
  }
`

// Paired linear texture samples implement a 13-tap Gaussian kernel.
const blur =/* glsl */`
  varying vec2 vUV;
  uniform sampler2D uInput;
  uniform vec2 uDelta;
  void main(){
    vec3 c=texture2D(uInput,vUV).rgb*.19648;
    c+=(texture2D(uInput,vUV+1.41176*uDelta).rgb+texture2D(uInput,vUV-1.41176*uDelta).rgb)*.29690;
    c+=(texture2D(uInput,vUV+3.29411*uDelta).rgb+texture2D(uInput,vUV-3.29411*uDelta).rgb)*.09447;
    c+=(texture2D(uInput,vUV+5.17647*uDelta).rgb+texture2D(uInput,vUV-5.17647*uDelta).rgb)*.01038;
    gl_FragColor=vec4(c,1.);
  }
`

const composite =/* glsl */`
  varying vec2 vUV;
  uniform sampler2D uInput,uBloom;
  uniform vec2 uTexel;
  uniform float uCast,uFault;
  uniform vec4 uImpact;
  void main(){
    vec2 delta=vUV-uImpact.xy;
    float r=length(delta*vec2(uTexel.y/uTexel.x,1.));
    float dr=(r-uImpact.z)*17.;
    float pulse=uImpact.w*exp(-dr*dr);
    vec2 uv=vUV+delta*pulse*.041;
    vec3 col=texture2D(uInput,uv).rgb;
    vec3 light=texture2D(uBloom,vUV).rgb;
    vec2 q=vUV-.5;
    float vignette=dot(q,q);
    col+=light*vec3(1.12,1.11,1.08)*(.735+uCast*.38)*(1.-min(col*.84,.89));
    col*=1.-.66*vignette;
    col+=vec3(.36,-.057,-.023)*uFault*(.12+vignette*1.74);
    col+=.11*light*pulse;
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    gl_FragColor=vec4(col+(grain-.5)*.012,1.);
  }
`

// Software rasterizers reuse the masonry, sky and paving while the camera is
// still. The cached depth is copied as well, so passing or falling objects can
// be occluded by the platform just as they are on the full-quality path.
export function cacheBackdrop(scene: T.Scene, scenery: T.Scene, renderer: T.WebGLRenderer) {
  const storage = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  const copy = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms: { uScene: { value: storage.texture }, uDepth: { value: storage.depthTexture } },
    depthWrite: true, depthFunc: T.AlwaysDepth,
    vertexShader: vertex,
    fragmentShader: `
      uniform sampler2D uScene, uDepth;
      varying vec2 vUV;
      void main(){
        gl_FragColor=texture2D(uScene,vUV);
        gl_FragDepth=texture2D(uDepth,vUV).x;
      }`,
  }))
  copy.frustumCulled = false
  copy.renderOrder = -8
  scene.add(copy)
  const last = new T.Matrix4()
  let stale = true
  function invalidate() { stale = true }
  renderer.domElement.addEventListener('webglcontextrestored', invalidate)
  return {
    draw(camera: T.Camera, w: number, h: number) {
      // Ignore subpixel changes after an orbit gesture settles.
      if (!stale && storage.width === w && storage.height === h) {
        const now = camera.matrixWorld.elements
        let change = 0
        for (let i = 0; i < 16; i++)change += Math.abs(now[i] - last.elements[i])
        if (change < .000025) return
      }
      stale = false
      last.copy(camera.matrixWorld)
      storage.setSize(w, h)
      renderer.setRenderTarget(storage)
      renderer.render(scenery, camera)
    },
    suspend() {
      stale = true
      storage.setSize(1, 1)
    },
    dispose() {
      renderer.domElement.removeEventListener('webglcontextrestored', invalidate)
      storage.dispose()
    },
  }
}

export function createCompositor(renderer: T.WebGLRenderer, common: Uniforms, software: boolean) {
  const frame = new T.WebGLRenderTarget(1, 1, { depthBuffer: true })
  frame.samples = software ? 0 : Math.min(renderer.capabilities.maxSamples, 4)
  const a = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const b = a.clone()
  const quad = new T.PlaneGeometry(2, 2)
  const texel = { value: new T.Vector2() }
  const impact = { value: new T.Vector4() }
  function shader(fragmentShader: string, input: T.Texture, extra: Record<string, T.IUniform> = {}) {
    return new T.ShaderMaterial({
      depthWrite: false, depthTest: false, uniforms: { ...common, uTexel: texel, uInput: { value: input }, ...extra },
      vertexShader: vertex, fragmentShader,
    })
  }
  const dx = { value: new T.Vector2() }, dy = { value: new T.Vector2() }
  const threshold = shader(extract, frame.texture)
  const horizontal = shader(blur, a.texture, { uDelta: dx })
  const vertical = shader(blur, b.texture, { uDelta: dy })
  const finish = shader(composite, frame.texture, { uBloom: { value: a.texture }, uImpact: impact })
  const pass = new T.Mesh(quad, threshold)
  pass.frustumCulled = false
  const camera = new T.Camera()
  function run(material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    pass.material = material
    renderer.setRenderTarget(target)
    renderer.render(pass, camera)
  }
  return {
    impact: impact.value,
    resize(w: number, h: number) {
      const x = Math.ceil(w / 3), y = Math.ceil(h / 3)
      frame.setSize(w, h)
      a.setSize(x, y)
      b.setSize(x, y)
      texel.value.set(1 / w, 1 / h)
      dx.value.set(1.24 / x, 0)
      dy.value.set(0, 1.24 / y)
    },
    render(scene: T.Scene, eye: T.Camera) {
      renderer.setRenderTarget(frame)
      renderer.render(scene, eye)
      run(threshold, a)
      run(horizontal, b)
      run(vertical, a)
      run(finish, null)
    },
    dispose() {
      for (const x of [frame, a, b, quad, threshold, horizontal, vertical, finish]) x.dispose()
    },
  }
}
