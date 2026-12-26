import * as T from 'three'
import type { Loadout } from '../equipment'

export type Point = [number, number, number]
/** At most two joints per vertex. The final number is the second joint's influence. */
export type Skin = number | [number, number, number]
export type Section = [y: number, width: number, depth?: number, x?: number, z?: number]
export type Strand = [x: number, y: number, z: number, radius: number]
type Field<A> = A | ((u: number, v: number) => A)
export type Paint = Field<number>
export const tau = Math.PI * 2
export const side = [-1, 1] as const
export const { sin, cos, pow, abs, PI } = Math
export const { clamp, lerp, smoothstep } = T.MathUtils

// The painter's palette. Colours are specified in sRGB and stored in linear space.
export const ink = 0x191534, navy = 0x272558, iris = 0x3f3d86
export const teal = 0x12738e, aqua = 0x41d8e3, ice = 0xbefaff
export const bronze = 0x995746, gold = 0xf2b663, sun = 0xffdf93, silk = 0xfff1d6
export const steel = 0x7090b6, silver = 0xc7deea, gunmetal = 0x364768
export const milk = 0xf6f0ff, lace = 0xc8c8e8, boot = 0x342037

export const cloth = 0, metal = 1, hair = 2, face = 3, gem = 4, luminous = 5

/** All parts share one indexed buffer and a small joint palette.
 *  The joint pivots and authored points use the same rest-space coordinates. */
export class Atelier {
  readonly joints: T.Object3D[] = []
  readonly bind: T.Vector3[] = []
  readonly pose: T.Matrix4[] = []
  private positions: number[] = []
  private colours: number[] = []
  private indices: number[] = []
  private pieces: { slot: keyof Loadout, id: string, start: number, end: number }[] = []
  private influences: number[] = []
  private rgb = new T.Color()
  readonly low: boolean

  constructor(low: boolean) {
    this.low = low
    this.joint(-1, 0, 0, 0)
  }

  get indexCount() { return this.indices.length }

  joint(parent: number, x: number, y: number, z: number) {
    const joint = new T.Object3D()
    const index = this.joints.length
    this.bind.push(new T.Vector3(x, y, z))
    this.pose.push(new T.Matrix4())
    this.joints.push(joint)
    if (parent >= 0) {
      joint.position.set(x, y, z).sub(this.bind[parent])
      this.joints[parent].add(joint)
    }
    return index
  }

  animate() {
    this.joints[0].updateMatrixWorld()
    for (let i = 0; i < this.pose.length; i++) {
      const { x, y, z } = this.bind[i]
      this.pose[i].makeTranslation(-x, -y, -z).premultiply(this.joints[i].matrixWorld)
    }
  }

  /** Optional pieces use the same bind pose as the permanent body. Each call
   *  appends one contiguous, non-overlapping section of the triangle list. */
  piece<K extends keyof Loadout>(slot: K, id: Loadout[K], draw: () => void) {
    const start = this.indices.length
    draw()
    this.pieces.push({ slot, id, start, end: this.indices.length })
  }

  geometry() {
    const result = new T.BufferGeometry()
    result.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    result.setAttribute('pigment', new T.Float32BufferAttribute(this.colours, 4))
    result.setAttribute('rig', new T.Float32BufferAttribute(this.influences, 3))
    result.setIndex(this.indices)
    result.computeVertexNormals()
    result.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2.5)
    // Compact only the triangle indices when clothes change. Keep the animated
    // joints, vertex buffers and material alive, with one opaque draw call.
    const index = result.getIndex()!
    const all = index.array.slice()
    let current: Loadout | undefined
    let first = 0
    const select = (next: Loadout, firstIndex = 0) => {
      const previous = current
      if (previous && first === firstIndex && this.pieces.every(({ slot }) => next[slot] === previous[slot])) return false
      first = firstIndex
      let start = first, count = 0
      for (const piece of this.pieces) {
        if (piece.end <= first) continue
        if (next[piece.slot] === piece.id) continue
        index.array.set(all.subarray(start, piece.start), count)
        count += piece.start - start
        start = piece.end
      }
      index.array.set(all.subarray(start), count)
      result.setDrawRange(0, count + all.length - start)
      index.needsUpdate = true
      current = { ...next }
      return true
    }
    this.positions = []
    this.colours = []
    this.influences = []
    this.indices = []
    return { geometry: result, select }
  }

  surface(bone: Field<Skin>, paint: Paint, finish: number, cols: number, rows: number,
    point: (u: number, v: number) => Point, loop = true) {
    const start = this.positions.length / 3
    const n = loop ? cols : cols + 1
    for (let j = 0; j <= rows; j++) {
      const v = j / rows
      for (let i = 0; i < n; i++) {
        const u = i / cols
        const skin = typeof bone === 'function' ? bone(u, v) : bone
        const colour = typeof paint === 'function' ? paint(u, v) : paint
        this.rgb.setHex(colour)
        this.positions.push(...point(u, v))
        this.colours.push(this.rgb.r, this.rgb.g, this.rgb.b, finish)
        if (typeof skin === 'number') this.influences.push(skin, skin, 0)
        else this.influences.push(...skin)
        if (j === rows || i === cols) continue
        const a = start + j * n + i, b = start + j * n + (i + 1) % n
        this.indices.push(a, b, a + n, a + n, b, b + n)
      }
    }
  }

  /** Ascending horizontal cross sections, closed around the Y axis. */
  loft(bone: Field<Skin>, paint: Paint, profile: Section[], finish = cloth, sides = this.low ? 10 : 16) {
    this.surface(bone, paint, finish, sides, profile.length - 1, (u, v) => {
      const [y, w, d = w, x = 0, z = 0] = profile[Math.round(v * (profile.length - 1))]
      return [x + w * sin(tau * u), y, z + d * cos(tau * u)]
    })
  }

  oval(bone: Skin, paint: Paint, [x, y, z]: Point, w: number, h: number, d: number,
    finish = cloth, sides = this.low ? 8 : 12) {
    this.surface(bone, paint, finish, sides, sides / 2, (u, v) => {
      const b = (v - .5) * PI
      return [x + w * sin(tau * u) * cos(b), y + h * sin(b), z + d * cos(tau * u) * cos(b)]
    })
  }

  /** Swept and tapered cords, including paths whose tangent is almost vertical. */
  cord(bone: Field<Skin>, paint: Paint, path: Strand[], finish = metal,
    steps = path.length - 1, sides = this.low ? 4 : 6) {
    const points = path.map(p => new T.Vector3(p[0], p[1], p[2]))
    const curve = steps > path.length - 1 ? new T.CatmullRomCurve3(points) : undefined
    const along = new T.Vector3(), across = new T.Vector3(), normal = new T.Vector3()
    const p = new T.Vector3()
    this.surface(bone, paint, finish, sides, steps, (u, v) => {
      const i = v * (path.length - 1), j = Math.floor(i), k = Math.min(path.length - 1, j + 1)
      if (u === 0) {
        if (curve) {
          curve.getPoint(v, p)
          curve.getTangent(v, along)
        } else {
          const l = Math.round(i)
          p.copy(points[l])
          along.subVectors(points[Math.min(path.length - 1, l + 1)], points[Math.max(0, l - 1)]).normalize()
        }
        if (v === 0) {
          if (abs(along.z) > .85) normal.set(1, 0, 0)
          else normal.set(0, 0, 1)
        }
        across.crossVectors(along, normal).normalize()
        normal.crossVectors(across, along)
      }
      const r = lerp(path[j][3], path[k][3], i - j)
      const a = r * sin(tau * u), b = r * cos(tau * u)
      return [p.x + a * across.x + b * normal.x, p.y + a * across.y + b * normal.y,
        p.z + a * across.z + b * normal.z]
    })
  }

  /** A four-rayed star with a raised centre and a kite-shaped profile. */
  star(bone: Skin, paint: Paint, [x, y, z]: Point, w: number, h: number, depth = .009,
    finish = metal, inset = .32) {
    this.surface(bone, paint, finish, 8, 2, (u, v) => {
      const radius = v !== .5 ? 0 : Math.round(u * 8) % 2 === 0 ? 1 : inset
      return [x + w * sin(tau * u) * radius, y + h * cos(tau * u) * radius, z + (v * 2 - 1) * depth]
    })
  }
}
