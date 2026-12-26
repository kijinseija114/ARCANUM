import * as T from 'three'

export const TAU = Math.PI * 2
export const STEP = 1 / 60
// 512 live summons, 96 physical fragments and the ambient arena props.
export const MAX_BODIES = 512 + 96 + 16
export const DISC = 6.42

export const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')

// Reach the physical radius while the ring is still bright, then fade in place.
export function explosionScale(age: number) {
  return reducedMotion?.matches ? 1 : 1 - Math.max(0, 1 - age * 2.5) ** 3
}

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Three independent, seamless octaves for stone and atmospheric wisps.
// Baking this inexpensive tile avoids evaluating fractal noise per fragment.
function makeNoise() {
  const size = 256
  const values = new Uint8Array(size * size * 4)
  const rng = randomStream(4501)
  const grid = Float32Array.from({ length: size * size }, rng)
  function sample(x: number, y: number, scale: number) {
    x /= scale
    y /= scale
    const i = x | 0, j = y | 0, mask = (size / scale) - 1
    let u = x - i, v = y - j
    u *= u * (3 - 2 * u)
    v *= v * (3 - 2 * v)
    const a = j * size, b = ((j + 1) & mask) * size
    const next = (i + 1) & mask
    return (grid[a + i] * (1 - u) + grid[a + next] * u) * (1 - v)
      + (grid[b + i] * (1 - u) + grid[b + next] * u) * v
  }
  for (let y = 0, k = 0; y < size; y++) {
    for (let x = 0; x < size; x++, k += 4) {
      const stone = sample(x, y, 64) * .35 + sample(x, y, 32) * .23
        + sample(x, y, 16) * .16 + sample(x, y, 8) * .11
        + sample(x, y, 4) * .07 + sample(x, y, 2) * .05 + sample(x, y, 1) * .03
      values[k] = stone * 255
      values[k + 1] = (sample(x, y, 8) * .48 + sample(x, y, 4) * .3
        + sample(x, y, 2) * .14 + sample(x, y, 1) * .08) * 255
      values[k + 2] = grid[k / 4] * 255
      values[k + 3] = 255
    }
  }
  const texture = new T.DataTexture(values, size, size)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export function sharedUniforms() {
  const seconds = { value: 0 }
  return {
    uNoise: { value: makeNoise() },
    uTime: seconds,
    simSeconds: seconds,
    uClock: { value: 0 },
    uScale: { value: 400 },
    uCast: { value: 0 },
    uFault: { value: 0 },
    uLightCount: { value: 0 },
    uSources: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
    uTints: { value: Array.from({ length: 8 }, () => new T.Vector3()) },
  }
}
export type Uniforms = ReturnType<typeof sharedUniforms>

export const additive = {
  transparent: true, depthWrite: false, blending: T.AdditiveBlending,
}

export function dynamicBuffer(size: number, stride: number) {
  return new T.BufferAttribute(new Float32Array(size * stride), stride).setUsage(T.DynamicDrawUsage)
}

export function batch(scene: T.Scene, geometry: T.BufferGeometry, material: T.ShaderMaterial,
  limit = MAX_BODIES, order = 0) {
  const mesh = new T.InstancedMesh(geometry, material, limit)
  mesh.count = 0
  mesh.renderOrder = order
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(limit * 3), 3)
    .setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  scene.add(mesh)
  return mesh
}

export type Batch = ReturnType<typeof batch>

export function commit(batch: Batch) {
  batch.visible = batch.count > 0
  if (!batch.visible) return
  batch.instanceMatrix.clearUpdateRanges()
  batch.instanceMatrix.addUpdateRange(0, 16 * batch.count)
  batch.instanceMatrix.needsUpdate = true
  if (batch.instanceColor) {
    batch.instanceColor.clearUpdateRanges()
    batch.instanceColor.addUpdateRange(0, 3 * batch.count)
    batch.instanceColor.needsUpdate = true
  }
}

const transform = new T.Matrix4()
const rgb = new T.Color()
type XYZ = Pick<T.Vector3, 'x' | 'y' | 'z'>
type RGB = Pick<T.Color, 'r' | 'g' | 'b'>

export function addLight(uniforms: Uniforms, p: XYZ, c: RGB, power: number) {
  if (uniforms.uLightCount.value >= 8 || power <= .001) return
  const i = uniforms.uLightCount.value++
  uniforms.uSources.value[i].set(p.x, p.y, p.z, power)
  uniforms.uTints.value[i].set(c.r * c.r, c.g * c.g, c.b * c.b)
}

// A small, fixed budget for direct shading. Every other emitter can still
// project its soft ground pool and appear in the bloom pass.
export const directLights =/* glsl */`
  uniform vec4 uSources[8];
  uniform vec3 uTints[8];
  uniform int uLightCount;
  vec3 illumination(vec3 p, vec3 n, vec3 v){
    vec3 lit=vec3(0.);
    for(int i=0;i<8;++i){
      if(i>=uLightCount)break;
      vec3 d=uSources[i].xyz-p;
      float rr=dot(d,d)+.01;
      vec3 dir=d*inversesqrt(rr);
      float diffuse=max(0.,dot(n,dir));
      float glint=pow(max(dot(n,normalize(v+dir)),0.),31.);
      lit+=uTints[i]*uSources[i].w*(diffuse*.31+glint*.49)/(.71+rr);
    }
    return lit;
  }
`

export function stamp(mesh: Batch, p: XYZ, c: RGB, x: number, y = x, z = x) {
  if (mesh.count >= mesh.instanceMatrix.count) return
  transform.makeScale(x, y, z)
  transform.setPosition(p.x, p.y, p.z)
  mesh.setMatrixAt(mesh.count, transform)
  mesh.setColorAt(mesh.count++, rgb.setRGB(c.r, c.g, c.b))
}
