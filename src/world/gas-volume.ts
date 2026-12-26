import type { Chamber } from './atmosphere'
import type { Vec3 } from '../contracts/values'
import type { MatterStats } from '../contracts/materials'

interface WaterColumn { bedY?:number; x:number; z:number; level:number; iceM:number }
export interface LiquidDomain {
  readonly bed: number
  readonly spec: { dx:number; nx:number; nz:number; center:Vec3 }
  readonly cells: readonly WaterColumn[]
  readonly oil?: {depthAt(p:Vec3):number}
}
interface Point { x:number; z:number }
interface Footprint { column:WaterColumn; floor:number; area:number; domain:LiquidDomain }

// Clip a square column to a rotated cell in cell coordinates. Compute the
// footprint once. Only the occupied height changes during the simulation.
function footprint(col:WaterColumn, dx:number, center:Vec3, half:Vec3, yaw:number) {
  const x = col.x-center.x, z = col.z-center.z, h = dx/2
  if (!yaw) return Math.max(0,Math.min(half.x,x+h)-Math.max(-half.x,x-h)) *
    Math.max(0,Math.min(half.z,z+h)-Math.max(-half.z,z-h))
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const local = (u:number,v:number) => ({x:u*c-v*s,z:u*s+v*c})
  let poly = [local(x-h,z-h),local(x+h,z-h),local(x+h,z+h),local(x-h,z+h)]
  for (const axis of ['x','z'] as const) for (const sign of [-1,1]) {
    if (!poly.length) return 0
    const out:Point[] = []
    let a = poly[poly.length-1]
    for (const b of poly) {
      const da = half[axis]-sign*a[axis], db = half[axis]-sign*b[axis]
      if ((da<0)!==(db<0)) {
        const t = da/(da-db)
        out.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
      }
      if (db>=0) out.push(b)
      a=b
    }
    poly=out
  }
  let area = 0
  for (let i=0;i<poly.length;i++) {
    const a=poly[i], b=poly[(i+1)%poly.length]
    area += a.x*b.z-a.z*b.x
  }
  return Math.abs(area)/2
}

export class OccupiedVolume {
  private readonly coverage: Footprint[] = []
  constructor(readonly cell: Chamber, domains: readonly LiquidDomain[], yaw = 0) {
    const {center,half} = cell.spec
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw))
    for (const b of domains) {
      const {dx,nx,nz,center:o} = b.spec
      if (Math.abs(center.x-o.x) >= nx*dx/2 + c*half.x+s*half.z ||
          Math.abs(center.z-o.z) >= nz*dx/2 + c*half.z+s*half.x || b.bed >= center.y+half.y) continue
      for (const column of b.cells) {
        const floor = Math.max(column.bedY??b.bed,center.y-half.y)
        const area = footprint(column,dx,center,half,yaw)
        if (area>1e-14) this.coverage.push({column,floor,area,domain:b})
      }
    }
  }

  update(stats?:MatterStats,drySolidM3=0) {
    if (!this.coverage.length || this.cell.ruptured) return
    const {center,half} = this.cell.spec
    const ceiling = center.y+half.y
    let occupied = 0
    for (const {column,floor,area,domain} of this.coverage) {
      // level includes the submerged displacement and the water equivalent
      // of ice. Add only its emergent volume.
      const oil = domain.oil?.depthAt({kind:'Vec3',x:column.x,z:column.z,y:column.level}) ?? 0
      const surface = column.level+.083*column.iceM+oil
      occupied += area*Math.max(0,Math.min(ceiling,surface)-floor)
    }
    this.cell.drySolidM3=drySolidM3
    this.cell.resizeGas(occupied+drySolidM3,stats)
  }
}
