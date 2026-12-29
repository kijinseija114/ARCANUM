import { vec3, type Vec3 } from '../contracts/values'
import type { PanelFrame } from '../contracts/world'
import type { FieldOptions } from './field'
import { minus, norm } from './dynamics'
import { panelRating } from './panel-loads'

export type Box = FieldOptions['obstacles'][number]
type Axis = 'x' | 'y' | 'z'
const axes: Axis[] = ['x', 'y', 'z']
const eps = 1e-6
export class Panel {
  readonly center: Vec3
  readonly half: Vec3
  readonly yaw: number
  readonly axis: Axis
  readonly part: PanelFrame['part']
  readonly resistance: number
  readonly rating: number
  open: boolean
  broken = false
  integrity = 1
  stressPa = 0
  loadN = 0
  momentNm = 0
  bendNm = 0
  peakPa = 0
  /** Net soot crossing the exterior boundary into this room (kg/s). */
  smokeFlux = 0
  constructor(readonly box: Box) {
    const { x, z, halfX, halfZ, base = 0, height, yaw = 0 } = box
    this.center = vec3(x, (base + height) / 2, z)
    this.half = vec3(halfX, (height - base) / 2, halfZ)
    this.yaw = yaw
    this.part = box.part ?? (base > 0 && this.half.y < Math.min(halfX, halfZ) ? 'roof' : 'wall')
    this.axis = this.part === 'roof' ? 'y' : halfX < halfZ ? 'x' : 'z'
    const area = 4 * halfX * halfZ * this.half.y / this.half[this.axis]
    this.resistance = area * ({ door: 3000, window: 1000, wall: 6000, roof: 8000 })[this.part]
    this.rating = box.strengthPa ?? panelRating(this)
    this.open = !!box.open
  }
  get passable() { return this.open || this.broken }
  distance(point: Vec3) {
    const v = rotate(minus(point, this.center), -this.yaw)
    for (const k of axes) v[k] = Math.max(0, Math.abs(v[k]) - this.half[k])
    return norm(v)
  }
  blocks(from: Vec3, to: Vec3) {
    if (this.passable) return false
    const start = rotate(minus(from, this.center), -this.yaw)
    const delta = rotate(minus(to, from), -this.yaw)
    let low = 0, high = 1
    for (const k of axes) {
      if (Math.abs(delta[k]) < eps) {
        if (Math.abs(start[k]) > this.half[k]) return false
      } else {
        const a = (-this.half[k] - start[k]) / delta[k], b = (this.half[k] - start[k]) / delta[k]
        low = Math.max(low, Math.min(a,b))
        high = Math.min(high, Math.max(a,b))
        if (low > high) return false
      }
    }
    return true
  }
  frame(): PanelFrame {
    return { center: { ...this.center }, half: { ...this.half }, yaw: this.yaw, part: this.part,
      open: this.open, broken: this.broken, integrity: this.integrity, stressPa: this.stressPa, hidden: this.box.hidden,
      ratingPa:this.rating, loadN: this.loadN, momentNm: this.momentNm, bendNm: this.bendNm, peakPa: this.peakPa }
  }
}

function rotate(p: Vec3, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s)
}

// Local cut cells follow the actual faces, including sub-grid gaps. A common
// yaw is allowed. Architecture is diced once, not rebuilt when a door moves.
export interface Volume {
  center: Vec3
  half: Vec3
  yaw: number
  area: number
}
export interface Throat {
  a: number
  b: number // negative denotes ambient
  normal: Vec3
  area: number
  length: number
  panel?: Panel
}

function cut(panels: Panel[], volumes: Volume[], links: Throat[]) {
  const yaw = panels.find(p => p.part === 'roof')!.yaw
  const boxes = panels.map(panel => {
    const center = rotate(panel.center, -yaw), d = panel.yaw - yaw
    if (Math.abs(Math.sin(d * 2)) > 1e-5) throw new Error('相连建筑构件需共用正交轴')
    const h = panel.half
    const swapped = Math.abs(Math.cos(d)) < .5
    const half = swapped ? vec3(h.z, h.y, h.x) : h
    const axis = panel.axis === 'y' || !swapped ? panel.axis : panel.axis === 'x' ? 'z' : 'x'
    return { panel, axis, min: minus(center, half), max: vec3(center.x + half.x, center.y + half.y, center.z + half.z) }
  })
  const floor = Math.min(0, ...boxes.map(b => b.min.y))
  function cuts(axis: Axis) {
    const values = boxes.flatMap(b => [b.min[axis], b.max[axis]])
    if (axis === 'y') values.push(floor)
    const stops = values.sort((a, b) => a - b).filter((v, i, list) => !i || v - list[i-1] > eps)
    const out = [stops[0] - .4]
    for (let i = 1; i < stops.length; i++) {
      const span = stops[i] - stops[i-1]
      const n = Math.min(13, Math.ceil(span / 1.35))
      for (let j = 0; j < n; j++) out.push(stops[i-1] + span * j / n)
    }
    out.push(stops.at(-1)!, stops.at(-1)! + .4)
    return out
  }
  const x = cuts('x'), y = cuts('y'), z = cuts('z')
  const nx = x.length - 1, ny = y.length - 1, nz = z.length - 1
  const n = nx * ny * nz
  if (n > 80000 || n * boxes.length > 6e6) throw new Error('建筑分区过密，请减少构件切面')
  const stride = [1, nx, nx * ny]
  const indices = (i: number) => [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
  const blocked = new Int32Array(n).fill(-1)
  const ids = new Int32Array(n).fill(-1)
  const outside = new Uint8Array(n)
  const queue: number[] = []
  for (let i = 0; i < n; i++) {
    const [u,v,w] = indices(i)
    const a = (x[u] + x[u+1]) / 2, b = (y[v] + y[v+1]) / 2, c = (z[w] + z[w+1]) / 2
    // The foundation is solid. Flood-fill only from the sky and the sides.
    if (!v) { blocked[i] = -2; continue }
    blocked[i] = boxes.findIndex(({ min, max }) =>
      min.x < a && a < max.x && min.y < b && b < max.y && min.z < c && c < max.z)
    if ((!u || !w || u === nx-1 || w === nz-1 || v === ny-1) && blocked[i] === -1) {
      outside[i] = 1
      queue.push(i)
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]
    for (const step of stride) for (const j of [i-step, i+step]) {
      if (blocked[j] === -1 && !outside[j]) { outside[j] = 1; queue.push(j) }
    }
  }
  const first = volumes.length
  for (let i = 0; i < n; i++) {
    if (outside[i] || blocked[i] !== -1) continue
    const [u,v,w] = indices(i)
    const half = vec3((x[u+1]-x[u])/2, (y[v+1]-y[v])/2, (z[w+1]-z[w])/2)
    ids[i] = volumes.length
    volumes.push({ center: rotate(vec3(x[u]+half.x, y[v]+half.y, z[w]+half.z), yaw), half, yaw, area: 0 })
  }
  if (volumes.length > 6000) throw new Error('建筑内部气体单元过多')
  // Each interior face occurs exactly once. Closed parts remain edges with
  // zero conductance, so reopening never resets either side's inventory.
  for (let i = 0; i < n; i++) {
    const a = ids[i]
    if (a < first) continue
    const cell = volumes[a], h = cell.half
    for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
      const step = stride[k] * sign, axis = axes[k]
      let j = i + step
      const area = 4 * h.x * h.y * h.z / h[axis]
      const face = boxes[blocked[j]]
      if (blocked[j] !== -1) cell.area += area
      if (blocked[j] === -2 || (face && face.axis !== axis)) continue
      if (face) {
        while (blocked[j] === blocked[i + step]) j += step
        if (blocked[j] !== -1) continue
      }
      const b = ids[j]
      if (b >= 0 && b < a) continue
      const normal = vec3(0,0,0)
      normal[axis] = sign
      const length = b >= 0 ? norm(minus(volumes[b].center, cell.center))
        : h[axis] + (face ? face.max[axis] - face.min[axis] : 0)
      links.push({ a, b, normal: rotate(normal, yaw), area, length, panel: face?.panel })
    }
  }
}

export function enclosures(obstacles: readonly Box[]) {
  const volumes: Volume[] = [], links: Throat[] = []
  const structure = obstacles.filter(b => !b.furnishing)
  const roofs = structure.filter(b => b.part === 'roof' || (!b.part && (b.base ?? 0) > 0 &&
    b.height - b.base! < 2 * Math.min(b.halfX, b.halfZ)))
  // No roof means no possible finite volume. Existing outdoor props stay
  // ordinary collisions. A tagged roof also admits unmarked walls, sills
  // and lintels, regardless of the thickness of each structural member.
  const panels = structure.filter(b => b.part || roofs.some(r =>
    Math.abs(Math.sin(2 * ((r.yaw ?? 0) - (b.yaw ?? 0)))) < 1e-5 &&
    Math.hypot(b.x-r.x, b.z-r.z) <= Math.hypot(r.halfX,r.halfZ) + Math.hypot(b.halfX,b.halfZ) + eps)).map(b => new Panel(b))
  const pending = new Set(panels)
  for (const roof of panels.filter(p => p.part === 'roof')) {
    if (!pending.delete(roof)) continue
    const group = [roof]
    for (let i = 0; i < group.length; i++) {
      const a = group[i]
      for (const b of pending) {
        const d = rotate(minus(b.center,a.center), -a.yaw)
        const c = Math.abs(Math.cos(b.yaw-a.yaw)), s = Math.abs(Math.sin(b.yaw-a.yaw))
        if (Math.abs(d.x) > a.half.x + b.half.x*c + b.half.z*s + eps ||
            Math.abs(d.z) > a.half.z + b.half.x*s + b.half.z*c + eps ||
            Math.abs(d.y) > a.half.y + b.half.y + eps) continue
        group.push(b)
        pending.delete(b)
      }
    }
    cut(group, volumes, links)
  }
  return { panels, volumes, links }
}
