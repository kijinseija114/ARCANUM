import type { ChamberFrame } from '../contracts/world'
import type { FieldOptions } from './field'
import type { TiltedBox } from './member-shape'
import type { Parcel } from './water'

export type WaterBarrier = FieldOptions['obstacles'][number]&{tilted?:TiltedBox}

// The same X-major indexing and triangle diagonal as Rapier's 90 m heightfield.
export function groundHeight(field: FieldOptions | undefined, x: number, z: number) {
  const grid = field?.elevation
  if (!grid) return 0
  const side = Math.sqrt(grid.length), n = side - 1
  const u = Math.max(0, Math.min(n, (x + 45) * n / 90))
  const v = Math.max(0, Math.min(n, (z + 45) * n / 90))
  const i = Math.min(n - 1, Math.floor(u)), j = Math.min(n - 1, Math.floor(v))
  const a = u - i, b = v - j, k = i * side + j
  if (a + b <= 1) return (1 - a - b) * grid[k] + a * grid[k + side] + b * grid[k + 1]
  return (a + b - 1) * grid[k + side + 1] + (1 - a) * grid[k + 1] + (1 - b) * grid[k + side]
}

interface Box {
  tilted?:TiltedBox
  x: number; y: number; z: number
  hx: number; hy: number; hz: number
  c: number; s: number
}

const EPS = 1e-7
const bin = (x: number, z: number) => Math.floor(x / 4) + 256 * Math.floor(z / 4)

// Broad phase is horizontal only. Every test against a candidate includes
// the lower and upper faces, even if two platforms share the same footprint.
export class WaterGeometry {
  private bins = new Map<number, Box[]>()
  private previous: WaterBarrier[] = []
  private chamberMask = -1

  constructor(private readonly field?: FieldOptions) {}

  rebuild(chambers: readonly ChamberFrame[], obstacles: readonly WaterBarrier[] = this.field?.obstacles ?? []) {
    let mask = 0
    for (let i = 0; i < chambers.length; i++) if (!chambers[i].ruptured) mask |= 1 << i
    if (mask === this.chamberMask && this.previous.length === obstacles.length &&
      obstacles.every((b, i) => {
        const p = this.previous[i]
        return b.x === p.x && b.z === p.z && b.base === p.base && b.height === p.height &&
          b.halfX === p.halfX && b.halfZ === p.halfZ && b.yaw === p.yaw && b.open === p.open && b.tilted === p.tilted
      })) return
    this.chamberMask = mask
    this.previous = obstacles.map(b => ({ ...b }))
    this.bins.clear()
    for (const b of obstacles) {
      if (b.open) continue
      // Legacy field-only callers omit base for walls sunk into sloping
      // terrain. The world supplies absolute bottom elevations, including 0.
      const base = b.base ?? -100
      if (base >= b.height) continue
      this.add(b.x, (b.height + base) / 2, b.z, b.halfX, (b.height - base) / 2, b.halfZ, b.yaw,b.tilted)
    }
    for (const { ruptured, center: c, half: h } of chambers) {
      if (ruptured) continue
      // A gas valve is not a drain. Match the actual six Rapier panels.
      const d = .012
      for (const k of [-1, 1]) {
        this.add(c.x + k * (h.x + d), c.y, c.z, d, h.y, h.z)
        this.add(c.x, c.y, c.z + k * (h.z + d), h.x, h.y, d)
        this.add(c.x, c.y + k * (h.y + d), c.z, h.x, d, h.z)
      }
    }
  }

  private add(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0,tilted?:TiltedBox) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const box = { x, y, z, hx, hy, hz, c, s, tilted }
    // Include a full step at 48 m/s plus the maximum film radius.
    const dx = Math.abs(c) * hx + Math.abs(s) * hz + 1
    const dz = Math.abs(c) * hz + Math.abs(s) * hx + 1
    for (let i = Math.floor((x - dx) / 4); i <= Math.floor((x + dx) / 4); i++) {
      for (let j = Math.floor((z - dz) / 4); j <= Math.floor((z + dz) / 4); j++) {
        const key = i + 256 * j
        const bucket = this.bins.get(key)
        if (bucket) bucket.push(box)
        else this.bins.set(key, [box])
      }
    }
  }

  // Reject pressure links crossing a plate. The three crossed slabs must
  // intersect at the same point along the segment.
  blocked(p: Pick<Parcel, 'x' | 'y' | 'z'>, q: Pick<Parcel, 'x' | 'y' | 'z'>,between=false) {
    if(!between)return this.crosses(p,q,bin(p.x,p.z),false)
    // Longer heat rays can traverse multiple spatial bins. Test the whole
    // ray in each so a blocker at a subsegment boundary is never skipped.
    const n=Math.ceil(Math.max(Math.abs(q.x-p.x),Math.abs(q.z-p.z)))||1
    let previous:number|undefined
    for(let i=0;i<=n;i++){
      const key=bin(p.x+(q.x-p.x)*i/n,p.z+(q.z-p.z)*i/n)
      if(key!==previous&&this.crosses(p,q,key,true))return true
      previous=key
    }
    return false
  }

  private crosses(p: Pick<Parcel, 'x'|'y'|'z'>,q: Pick<Parcel, 'x'|'y'|'z'>,key:number,between:boolean) {
    const boxes = this.bins.get(key)
    if (!boxes) return false
    for (const b of boxes) {
      const y = p.y - b.y, v = q.y - p.y
      if (Math.abs(y) > b.hy + Math.abs(v)) continue
      if(b.tilted){
        const cut=b.tilted.sweep(p,q.x-p.x,v,q.z-p.z)
        if(cut&&(!between||cut.first>EPS&&cut.last<1-EPS))return true
        continue
      }
      const dx = p.x - b.x, dz = p.z - b.z
      const x = dx * b.c - dz * b.s, z = dx * b.s + dz * b.c
      const u = (q.x - p.x) * b.c - (q.z - p.z) * b.s
      const w = (q.x - p.x) * b.s + (q.z - p.z) * b.c
      if (Math.abs(x) > b.hx + Math.abs(u) || Math.abs(z) > b.hz + Math.abs(w)) continue
      let lo = 0, hi = 1
      if (u) { lo = Math.max(lo, (-Math.sign(u) * b.hx - x) / u); hi = Math.min(hi, (Math.sign(u) * b.hx - x) / u) }
      if (v) { lo = Math.max(lo, (-Math.sign(v) * b.hy - y) / v); hi = Math.min(hi, (Math.sign(v) * b.hy - y) / v) }
      if (w) { lo = Math.max(lo, (-Math.sign(w) * b.hz - z) / w); hi = Math.min(hi, (Math.sign(w) * b.hz - z) / w) }
      // A ray connecting two surfaces begins/ends inside their own
      // footprints. They must not screen one another from their own heat.
      if (lo <= hi && (!between || lo>EPS&&hi<1-EPS)) return true
    }
    return false
  }

  // Swept, yaw-aligned boxes. Keep both tangential components and trace
  // the remaining time after each impact, including ceiling -> wall slides.
  move(p: Parcel, dx: number, dy: number, dz: number) {
    const boxes = this.bins.get(bin(p.x, p.z)) ?? []
    const radius = p.radius, half = p.depth / 2
    p.grounded = false
    for (let pass = 0; pass < 6; pass++) {
      let time = 1, nx = 0, ny = 0, nz = 0
      for (const b of boxes) {
        if(b.tilted){
          const cut=b.tilted.sweep(p,dx,dy,dz,radius,half)
          if(!cut)continue
          if(cut.gap>0){
            p.x+=(cut.gap+EPS)*cut.nx
            p.y+=(cut.gap+EPS)*cut.ny
            p.z+=(cut.gap+EPS)*cut.nz
            time=-1
            break
          }
          if(cut.first<0||cut.first>time)continue
          time=cut.first
          nx=cut.nx
          ny=cut.ny
          nz=cut.nz
          continue
        }
        const { c, s } = b
        const y = p.y - b.y, hy = b.hy + half
        if (Math.abs(y) > hy + Math.abs(dy)) continue
        const x = c * (p.x - b.x) - s * (p.z - b.z), z = s * (p.x - b.x) + c * (p.z - b.z)
        const u = c * dx - s * dz, w = s * dx + c * dz
        const hx = b.hx + radius, hz = b.hz + radius
        if (Math.abs(x) > hx + Math.abs(u) || Math.abs(z) > hz + Math.abs(w)) continue
        if (Math.abs(x) < hx && Math.abs(y) < hy && Math.abs(z) < hz) {
          // A changing footprint may just overlap a neighboring plate.
          const ax = hx - Math.abs(x), ay = hy - Math.abs(y), az = hz - Math.abs(z)
          if (ay <= Math.min(ax, az)) {
            p.y += (ay + EPS) * Math.sign(y || 1)
          } else if (ax <= az) {
            const d = (ax + EPS) * Math.sign(x || 1)
            p.x += c * d
            p.z -= s * d
          } else {
            const d = (az + EPS) * Math.sign(z || 1)
            p.x += s * d
            p.z += c * d
          }
          time = -1
          break
        }
        const tx = u ? (-Math.sign(u) * hx - x) / u : -Infinity
        const ty = dy ? (-Math.sign(dy) * hy - y) / dy : -Infinity
        const tz = w ? (-Math.sign(w) * hz - z) / w : -Infinity
        const hit = Math.max(tx, ty, tz)
        if (hit < 0 || hit > time || Math.abs(x + hit * u) > hx + EPS ||
          Math.abs(y + hit * dy) > hy + EPS || Math.abs(z + hit * w) > hz + EPS) continue
        time = hit
        nx = ny = nz = 0
        if (ty === hit) ny = -Math.sign(dy)
        else if (tx === hit) { nx = -Math.sign(u) * c; nz = Math.sign(u) * s }
        else { nx = -Math.sign(w) * s; nz = -Math.sign(w) * c }
      }
      if (time < 0) continue
      p.x += dx * time + nx * EPS
      p.y += dy * time + ny * EPS
      p.z += dz * time + nz * EPS
      if (!nx && !ny && !nz) break
      if (ny > 0) p.grounded = true
      const normal = Math.min(0, p.vx * nx + p.vy * ny + p.vz * nz)
      p.vx -= normal * nx
      p.vy -= normal * ny
      p.vz -= normal * nz
      const blocked = dx * nx + dy * ny + dz * nz
      dx = (dx - blocked * nx) * (1 - time)
      dy = (dy - blocked * ny) * (1 - time)
      dz = (dz - blocked * nz) * (1 - time)
    }
    if (this.field) {
      const edge = 45 - radius
      if (Math.abs(p.x) > edge) { p.x = edge * Math.sign(p.x); p.vx = 0 }
      if (Math.abs(p.z) > edge) { p.z = edge * Math.sign(p.z); p.vz = 0 }
    } else {
      const r = Math.hypot(p.x, p.z)
      if (r > 14 - radius) {
        const nx = p.x / r, nz = p.z / r
        p.x = nx * (14 - radius)
        p.z = nz * (14 - radius)
        const outward = Math.max(0, p.vx * nx + p.vz * nz)
        p.vx -= outward * nx
        p.vz -= outward * nz
      }
    }
    // Terrain is a single-valued, triangular surface. Apply only a normal
    // support impulse. Crossing an edge into free space never snaps down.
    const floor = groundHeight(this.field, p.x, p.z) + half
    if (p.y <= floor + EPS) {
      const sx = (groundHeight(this.field, p.x + .05, p.z) - groundHeight(this.field, p.x - .05, p.z)) * 10
      const sz = (groundHeight(this.field, p.x, p.z + .05) - groundHeight(this.field, p.x, p.z - .05)) * 10
      const impulse = Math.max(0, (p.vx * sx + p.vz * sz - p.vy) / (1 + sx * sx + sz * sz))
      p.vx -= impulse * sx
      p.vz -= impulse * sz
      p.vy += impulse
      p.y = floor
      p.grounded = true
    }
  }
}
