import * as T from 'three'
import type { SceneBody, WorldFrame } from '../../contracts'
import { dynamicBuffer } from '../../rendering/shared'
import { Path } from '../../rendering/trails'
import { emit, linear, luminous } from './lighting'

const MAX_BODIES = 512
const FADING = 120
const SAMPLES = 48

// Keep the colour at each physics sample. Changing a light's colour in a
// program must not recolour the part of its orbit that it already traversed.
class Trace extends Path {
  readonly colors = new Float32Array(this.xyz.length)
  readonly tint = new T.Color()
  constructor(public body: SceneBody, public birth: number) {
    super(body.handle.generation)
  }
  sample(body: SceneBody, tick: number) {
    this.body = body
    this.append(body, tick)
    linear(body.color, this.tint).toArray(this.colors, this.head * 3)
  }
}
export type BodyTrace = Pick<Trace, 'body' | 'tint' | 'birth'>

export function createPaths(scene: T.Scene, low: boolean) {
  const active = new Map<number, Trace>()
  const tails: Trace[] = []
  const capacity = (MAX_BODIES + FADING) * SAMPLES * 2
  const geometry = new T.BufferGeometry()
  const position = dynamicBuffer(capacity, 3)
  const direction = dynamicBuffer(capacity, 3)
  const tint = dynamicBuffer(capacity, 3)
  const ribbon = dynamicBuffer(capacity, 3)
  const index = new T.BufferAttribute(new Uint16Array(capacity * 3), 1).setUsage(T.DynamicDrawUsage)
  geometry.setIndex(index)
  geometry.setAttribute('position', position)
  geometry.setAttribute('direction', direction)
  geometry.setAttribute('tint', tint)
  geometry.setAttribute('ribbon', ribbon)
  const uniforms = { clock: { value: 0 }, intensity: { value: 1 } }
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms, ...luminous, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */`
      attribute vec3 direction, tint, ribbon;
      varying vec3 vTint, vUV;
      void main(){
        vec3 axis=normalize(cross(cameraPosition-position,direction)+vec3(.00001));
        gl_Position=projectionMatrix*viewMatrix*vec4(position+axis*ribbon.x,1.);
        vTint=tint;
        vUV=vec3(sign(ribbon.x),ribbon.yz);
      }`,
    fragmentShader: /* glsl */`
      uniform float clock, intensity;
      varying vec3 vTint, vUV;
      void main(){
        float x=vUV.x, t=vUV.y;
        float tail=max(1.-t,0.);
        float silk=.43*sin(4.1*vUV.z-7.*clock)*(.32+.68*t);
        float filament=exp(-pow(abs(x-silk)*14.,2.))*.84;
        float core=exp(-68.*x*x);
        float glow=exp(-5.7*x*x);
        vec3 color=mix(vTint,vTint*vTint+.14*vTint.brg,.76*t);
        color+=core*(.088+.22*tail)+filament*vec3(.18,.14,.27);
        float alpha=(core+.29*glow+filament*(t+.09))*tail*sqrt(tail)*intensity;
        gl_FragColor=vec4(color,alpha);
        ${emit(.68)}
      }`,
  }))
  mesh.visible = mesh.frustumCulled = false
  mesh.renderOrder = 12
  scene.add(mesh)
  let last = -1
  let dirty = false
  function tick(frame: WorldFrame) {
    last = frame.tick
    dirty = true
    let count = 0
    for (const b of frame.bodies) {
      if (b.role !== 'summoned' || b.fragment || b.flowing) continue
      if (++count > MAX_BODIES) break
      const { id, generation } = b.handle
      let path = active.get(id)
      if (!path || path.generation !== generation || path.body.castId !== b.castId) {
        path = new Trace(b, last)
        active.set(id, path)
      }
      path.sample(b, last)
    }
    for (const [id, path] of active) if (path.last !== last) {
      active.delete(id)
      if (path.count > 1 && tails.length < FADING) tails.push(path)
    }
    for (let i = tails.length - 1; i >= 0; i--) {
      if (last - tails[i].last >= 19) tails.splice(i, 1)
    }
  }
  function upload(time: number) {
    uniforms.clock.value = time
    if (!dirty) return
    dirty = false
    let v = 0, k = 0
    const n = active.size + tails.length
    const stride = n > 180 ? 3 : low || n > 58 ? 2 : 1
    uniforms.intensity.value = Math.min(1.32, Math.sqrt(43 / Math.max(1, n)))
    function append(trace: Trace) {
      const { xyz, colors, body } = trace
      if (trace.count < 2) return
      const age = (last - trace.last) / 19
      const plasma = body.shape === 'Plasma'
      const bright = body.shape === 'Shard' || body.shape === 'Light' || plasma
      const width = plasma ? .065 + Math.min(.13, Math.sqrt(body.thermalJ ?? 0) * .003)
        : Math.min(.32, body.size * (bright ? 1.34 : .64))
      const span = plasma ? 10 : bright ? SAMPLES : 21
      const end = Math.min(trace.count, span) - 1
      let distance = 0, previous = trace.index(0)
      for (let i = 0; ; i = Math.min(end, i + stride)) {
        const m = trace.index(i), next = trace.index(Math.min(i + stride, end))
        const x = xyz[m], y = xyz[m + 1], z = xyz[m + 2]
        distance += Math.hypot(x - xyz[previous], y - xyz[previous + 1], z - xyz[previous + 2])
        const dx = xyz[next] - xyz[previous], dy = xyz[next + 1] - xyz[previous + 1], dz = xyz[next + 2] - xyz[previous + 2]
        const lifetime = Math.max(i / (span - 1), distance / (bright ? 9.6 : 4.2))
        const t = Math.min(1, Math.max(lifetime + age, 1 - (end - i) / 4))
        const radius = width * (1 - .71 * t)
        for (let side = -1; side <= 1; side += 2) {
          position.setXYZ(v, x, y, z)
          direction.setXYZ(v, dx, dy, dz)
          tint.setXYZ(v, colors[m], colors[m + 1], colors[m + 2])
          ribbon.setXYZ(v, side * radius, t, distance)
          v++
        }
        if (i > 0) {
          const a = index.array
          a[k++] = v - 4; a[k++] = v - 3; a[k++] = v - 2
          a[k++] = v - 3; a[k++] = v - 1; a[k++] = v - 2
        }
        if (i === end || t >= 1) break
        previous = m
      }
    }
    for (const trace of active.values()) append(trace)
    for (const trace of tails) append(trace)
    mesh.visible = !!k
    geometry.setDrawRange(0, k)
    if (!k) return
    for (const a of [position, direction, tint, ribbon, index]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, a === index ? k : v * a.itemSize)
      a.needsUpdate = true
    }
  }
  function reset() {
    active.clear()
    tails.length = 0
    mesh.visible = dirty = false
  }
  return {
    active, tick, upload, reset,
    dispose() {
      mesh.removeFromParent()
      mesh.material.dispose()
      geometry.dispose()
    },
  }
}
