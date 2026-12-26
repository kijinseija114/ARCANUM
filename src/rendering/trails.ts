import * as T from 'three'
import type { SceneBody } from '../contracts/world'
import { additive, dynamicBuffer, type Uniforms } from './shared'

const SAMPLES = 56
const MAX_TRAILS = 256
const VERTICES = MAX_TRAILS * SAMPLES * 2

/** Paths contain actual physics samples only. Recycled entity slots, resets
 * and position discontinuities never produce a bridge across the arena. */
export class Path {
  readonly xyz = new Float32Array(SAMPLES * 3)
  head = 0
  count = 0
  last = -1
  constructor(public generation: number) { }

  append(body: SceneBody, tick: number) {
    const { x, y, z } = body.position
    if (this.count) {
      const a = this.head * 3
      const distance = Math.hypot(this.xyz[a] - x, this.xyz[a + 1] - y, this.xyz[a + 2] - z)
      if (this.generation !== body.handle.generation || this.last !== tick - 1 || distance > 3) this.count = 0
    }
    this.generation = body.handle.generation
    this.head = (this.head + 1) % SAMPLES
    this.count = Math.min(SAMPLES, this.count + 1)
    const a = this.head * 3
    this.xyz[a] = x
    this.xyz[a + 1] = y
    this.xyz[a + 2] = z
    this.last = tick
  }

  index(i: number) {
    return ((this.head - i + SAMPLES) % SAMPLES) * 3
  }
}

export function createTrails(scene: T.Scene, common: Uniforms) {
  const tracks = new Map<number, Path>()
  const geometry = new T.BufferGeometry()
  const pos = dynamicBuffer(VERTICES, 3), color = dynamicBuffer(VERTICES, 3)
  const tangent = dynamicBuffer(VERTICES, 3), data = dynamicBuffer(VERTICES, 3)
  const indices = new T.BufferAttribute(new Uint16Array(VERTICES * 3), 1).setUsage(T.DynamicDrawUsage)
  geometry.setIndex(indices)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('tint', color)
  geometry.setAttribute('tangent3', tangent)
  geometry.setAttribute('data', data)
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    ...additive, side: T.DoubleSide, forceSinglePass: true, uniforms: common,
    vertexShader: `
      attribute vec3 tangent3, tint, data;
      varying vec3 vC;
      varying vec2 vUV;
      varying float vDistance;
      void main(){
        vec3 axis=normalize(cross(cameraPosition-position, tangent3)+vec3(.00001));
        vec3 point=position+axis*data.x;
        vUV=vec2(sign(data.x),data.y);
        vDistance=data.z;
        vC=tint;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vC;
      varying vec2 vUV;
      varying float vDistance;
      void main(){
        float t=vUV.y, q=abs(vUV.x);
        float fade=pow(max(1.-t,0.),1.6);
        float core=exp(-q*q*114.);
        float halo=exp(-q*q*4.8);
        float filament=abs(vUV.x-.32*sin(3.1*vDistance-uTime*5.03));
        float silk=exp(-filament*28.)*(t+.13);
        vec3 rgb=mix(vC*vC*vC,vC,fade);
        gl_FragColor=vec4((rgb*(.33*halo+1.11*core+1.57*silk)+.19*core)*fade,1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  mesh.visible = false
  scene.add(mesh)

  function sync(bodies: readonly SceneBody[], tick: number) {
    let n = 0
    for (const b of bodies) {
      if (b.flowing || b.fragment || (b.shape !== 'Light' && b.shape !== 'Shard' && b.role !== 'summoned')) continue
      if (n++ >= MAX_TRAILS) break
      const id = b.handle.id
      let p = tracks.get(id)
      if (!p) tracks.set(id, p = new Path(b.handle.generation))
      p.append(b, tick)
    }
    for (const [id, p] of tracks) if (p.last !== tick) tracks.delete(id)
  }

  function upload(bodies: readonly SceneBody[]) {
    let v = 0, k = 0
    for (const b of bodies) {
      const p = tracks.get(b.handle.id)
      if (!p || p.count < 2) continue
      const points = p.xyz
      // The short wake follows the most recent 8 physical intervals. Only
      // its luminous width changes with heat. The collider keeps its size.
      const plasma = b.shape === 'Plasma'
      const count = plasma ? Math.min(9, p.count) : p.count
      const radius = plasma ? b.size + .006 * Math.sqrt(b.thermalJ ?? 0) : b.size * 1.81
      let distance = 0
      for (let i = 0; i < count; i++) {
        const l = p.index(Math.max(0, i - 1)), m = p.index(i), r = p.index(Math.min(count - 1, i + 1))
        const x = points[m], y = points[m + 1], z = points[m + 2]
        const dx = points[r] - points[l], dy = points[r + 1] - points[l + 1], dz = points[r + 2] - points[l + 2]
        distance += Math.hypot(x - points[l], y - points[l + 1], z - points[l + 2])
        const t = i / (count - 1)
        const width = Math.min(.315, radius) * (1 - .57 * t)
        for (let j = 0; j < 2; j++) {
          pos.setXYZ(v, x, y, z)
          tangent.setXYZ(v, dx, dy, dz)
          color.setXYZ(v, b.color.r, b.color.g, b.color.b)
          data.setXYZ(v, j ? width : -width, t, distance)
          v++
        }
        if (i) {
          const d = indices.array
          d[k++] = v - 4; d[k++] = v - 3; d[k++] = v - 1
          d[k++] = v - 4; d[k++] = v - 1; d[k++] = v - 2
        }
      }
    }
    mesh.visible = !!k
    geometry.setDrawRange(0, k)
    if (k) {
      for (const attr of [pos, color, tangent, data, indices]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, attr === indices ? k : v * attr.itemSize)
        attr.needsUpdate = true
      }
    }
  }
  return { sync, upload, reset() { tracks.clear() } }
}
