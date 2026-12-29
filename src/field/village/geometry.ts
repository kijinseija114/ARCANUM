import * as T from 'three'
import { tau } from './paint'

export type Point = [number, number, number]
export type Patch = [number, number, number, number]
export type Ink = number | T.Color
export type Halo = { point: Point; radius: number; color: number; pool: number; support?:string }
export const white: Patch = [2036, 1012, 8, 8]

const rgb = new T.Color()
const n = new T.Vector3(), v = new T.Vector3()
const sun = new T.Vector3(-.62, .78, -.45).normalize()

export function tint(color: Ink, value: number) {
  return new T.Color(color).multiplyScalar(value)
}

// Build directly in world space. The static lighting and the timber/ceramic
// atlas let a whole building, including its trim, use a single draw call.
export class Masonry {
  constructor(readonly low = false) { }
  readonly halos: Halo[] = []

  // Local to the current building, so lights follow edits to its placement.
  glow(x: number, y: number, z: number, radius: number, color: number, pool = 0) {
    this.halos.push({ point: this.point(x,y,z), radius, color, pool, support:this.keyed?.key })
  }

  private spans:{start:number;end:number;key:string}[]=[]
  private keyed?:{start:number;key:string}
  // Ranges retain a single district draw call. Keys are shared with the
  // terrain cells or load-bearing members that own the original vertices.
  bind(key?:string){
    const start=this.vertexCount
    if(this.keyed&&this.keyed.start<start)this.spans.push({...this.keyed,end:start})
    this.keyed=key?{key,start}:undefined
  }

  private xyz: number[] = []
  private st: number[] = []
  private rgb: number[] = []
  private indices: number[] = []
  private x = 0
  private y = 0
  private z = 0
  private cs = 1
  private sn = 0

  get support(){return this.keyed?.key}
  get vertexCount() { return this.xyz.length / 3 }

  frame(x = 0, y = 0, z = 0, yaw = 0) {
    this.x = x
    this.y = y
    this.z = z
    this.cs = Math.cos(yaw)
    this.sn = Math.sin(yaw)
  }

  point(x: number, y: number, z: number): Point {
    return [this.x + x * this.cs + z * this.sn, y + this.y, this.z + z * this.cs - x * this.sn]
  }

  private vertex([x, y, z]: Point, u: number, v: number, color: Ink, light: number) {
    this.xyz.push(this.x + x * this.cs + z * this.sn, y + this.y, this.z + z * this.cs - x * this.sn)
    this.st.push(u / 2048, 1 - v / 1024)
    rgb.set(color).multiplyScalar(light)
    this.rgb.push(rgb.r, rgb.g, rgb.b)
  }

  quad(a: Point, b: Point, c: Point, d: Point, ink: Ink, patch = white, top: Ink = ink,
    lit = false, vLeft = patch[1], vRight = patch[1]) {
    const [x, y, w, h] = patch
    const i = this.xyz.length / 3
    let light = 1
    if (lit) {
      n.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      v.set(d[0] - a[0], d[1] - a[1], d[2] - a[2])
      n.cross(v).normalize()
      n.set(n.x * this.cs + n.z * this.sn, n.y, n.z * this.cs - n.x * this.sn)
      light = .61 + .24 * n.y + Math.max(0, sun.dot(n)) * .51
    }
    this.vertex(a, x, y + h, ink, light)
    this.vertex(b, x + w, y + h, ink, light)
    this.vertex(c, x + w, vRight, top, light)
    this.vertex(d, x, vLeft, top, light)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  panel(x: number, y: number, z: number, w: number, h: number, color: Ink, patch = white, top = color) {
    this.quad([x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z], color, patch, top)
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, ink: Ink, patch = white) {
    const l = x - w / 2, r = x + w / 2, a = y - h / 2, b = y + h / 2, f = z + d / 2, k = z - d / 2
    this.quad([l, a, f], [r, a, f], [r, b, f], [l, b, f], ink, patch, ink, true)
    this.quad([r, a, k], [l, a, k], [l, b, k], [r, b, k], ink, patch, ink, true)
    this.quad([r, a, f], [r, a, k], [r, b, k], [r, b, f], ink, patch, ink, true)
    this.quad([l, a, k], [l, a, f], [l, b, f], [l, b, k], ink, patch, ink, true)
    this.quad([l, b, f], [r, b, f], [r, b, k], [l, b, k], ink, patch, ink, true)
    this.quad([r, a, f], [l, a, f], [l, a, k], [r, a, k], ink, patch, ink, true)
  }

  // A tapered, arbitrarily oriented branch, beam, lantern or circular wall.
  beam(a: Point, b: Point, r: number, end: number, ink: Ink, sides = 5, top = ink, lit = true) {
    if (this.low && r < .14) sides = 3
    const axis = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
    const right = (Math.abs(axis.z) < .98 ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0))
      .cross(axis).normalize()
    const other = axis.clone().cross(right)
    const edge = (p: Point, radius: number, t: number): Point => {
      const c = radius * Math.cos(t), s = radius * Math.sin(t)
      return [p[0] + right.x * c + other.x * s, p[1] + right.y * c + other.y * s, p[2] + right.z * c + other.z * s]
    }
    let u = edge(a, r, 0), v = edge(b, end, 0)
    for (let i = 1; i <= sides; i++) {
      const angle = i * tau / sides
      const next = edge(a, r, angle), upper = edge(b, end, angle)
      this.quad(u, next, upper, v, ink, white, top, lit)
      u = next
      v = upper
    }
  }

  add(parent: T.Object3D, material: T.Material) {
    const mesh = this.mesh(material)
    parent.add(mesh)
    return mesh.geometry
  }

  mesh<M extends T.Material>(material: M) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.st, 2))
    this.bind()
    if(this.spans.length)g.userData.spans=this.spans
    this.spans=[]
    g.setIndex(this.indices)
    this.xyz = []
    this.st = []
    this.rgb = []
    this.indices = []
    return new T.Mesh(g, material)
  }
}
