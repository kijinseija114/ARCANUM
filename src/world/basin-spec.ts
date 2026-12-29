import type { Vec3 } from '../contracts/values'
import { scalar, vector } from './guards'
import type { FieldOptions } from './field'
import { copyPipe, type PipeSpec } from './water-hammer'
import { copyOilSeeds, type OilSeed } from './oil'

/** center is the inner floor centre. Depth and rim are measured from it. */
export interface BasinSpec {
  bank?: 'stone' | 'brook' | 'shore' | 'garden' | 'forge'
  /** Per-column rise from the reference bed, up to the rim of a carved pool. */
  bedM?: readonly number[]
  /** Independent masonry spans along the two long banks, in columns. */
  bankCells?: number
  pipe?: PipeSpec
  /** Initial ice thickness by column. Float equilibrium, already included in depthM. */
  iceM?: readonly number[]
  center: Vec3
  nx: number
  nz: number
  dx: number
  rimM: number
  depthM: number
  temperatureC?: number
  strengthPa?: number
  oil?: readonly OilSeed[]
}
export const WALL = .025

// Derive both Rapier and pressure panels from the hydraulic domain. Baths
// are open on top. An absent side becomes an outlet all the way to the bed.
export function basinGeometry(specs: readonly BasinSpec[] = []) {
  const basins: BasinSpec[] = []
  const walls: FieldOptions['obstacles'][number][] = []
  let count = 0
  for (const s of specs) {
    const center = vector(s.center, 40)
    const { x, y, z } = center
    const nx = scalar(s.nx, '水槽列数', 2, 40), nz = scalar(s.nz, '水槽行数', 2, 40)
    if (!Number.isInteger(nx) || !Number.isInteger(nz) || y < 0) throw new Error('水槽网格或标高无效')
    count += nx * nz
    if (count > 2048 || basins.length >= 12) throw new Error('水槽数量或总网格数超限')
    const dx = scalar(s.dx, '水槽边长', .035, .5)
    const rimM = scalar(s.rimM, '槽沿高度', .04, 2)
    const depthM = scalar(s.depthM, '水深', 0, rimM)
    const temperatureC = scalar(s.temperatureC ?? 20, '水温', 0, 100)
    const strengthPa = scalar(s.strengthPa ?? 50000, '水槽额定压差', 1, 1e8)
    const a = nx * dx / 2, b = nz * dx / 2
    if (s.iceM && (s.iceM.length!==nx*nz || temperatureC!==0)) throw new Error('预冻水面需要逐格冰厚和零度初温')
    if(s.bedM && s.bedM.length!==nx*nz) throw new RangeError('水床需要逐格标高')
    const bedM=s.bedM && Array.from(s.bedM,h=>scalar(h,'水床标高',0,rimM))
    const iceM=s.iceM && Array.from(s.iceM,h=>scalar(h,'初始冰厚',0,depthM/.917))
    const pipe=s.pipe && copyPipe(s.pipe,s)
    const dst=pipe?.target
    if(dst!==undefined && (!Number.isInteger(dst)||dst<0||dst>=specs.length||dst===basins.length))
      throw new Error('管路必须连接另一个有效水槽')
    if (Math.abs(x)+a+WALL > 45 || Math.abs(z)+b+WALL > 45) throw new Error('水槽越过场地边界')
    if (basins.some(o => Math.abs(x-o.center.x) < a+o.nx*o.dx/2+2*WALL &&
      Math.abs(z-o.center.z) < b+o.nz*o.dx/2+2*WALL)) throw new Error('水槽平面不能重叠')
    const span = scalar(s.bankCells ?? Math.max(nx,nz),'堤段格数',1,40)
    if (!Number.isInteger(span) || s.bankCells && Math.ceil(Math.max(nx,nz)/span)>12)
      throw new RangeError('分段堤岸需要整数格数，每侧至多 12 段')
    const oil = copyOilSeeds(s.oil, center, nx, nz, dx)
    if(s.bank && !['stone','brook','shore','garden','forge'].includes(s.bank)) throw new RangeError('未知的岸边材质')
    basins.push({ center, nx, nz, dx, rimM, depthM, temperatureC, strengthPa, iceM, pipe, ...(oil ? {oil} : {}),
      ...(s.bankCells?{bankCells:span}:{}),...(bedM?{bedM}:{}),...(s.bank?{bank:s.bank}:{}) })
    // A natural bank is the existing walkable heightfield. Its exposed
    // dry rim must not add an invisible, rectangular building collider.
    if(s.bank==='shore' || s.bank==='garden') continue
    const panel = { base:y, height:y+rimM, part:'wall' as const, strengthPa }
    const sidesX = nx>nz ? Math.ceil(nx/span) : 1, sidesZ = nz>=nx ? Math.ceil(nz/span) : 1
    for (const sign of [-1,1]) for(let i=0;i<sidesZ;i++){
      const l=Math.round(i*nz/sidesZ)*dx, r=Math.round((i+1)*nz/sidesZ)*dx
      walls.push({...panel,x:x+sign*(a+WALL/2),z:sidesZ===1?z:z-b+(l+r)/2,halfX:WALL/2,halfZ:(r-l)/2})
    }
    for (const sign of [-1,1]) for(let i=0;i<sidesX;i++){
      const l=Math.round(i*nx/sidesX)*dx-(i===0 ? WALL : 0)
      const r=Math.round((i+1)*nx/sidesX)*dx+(i===sidesX-1 ? WALL : 0)
      walls.push({...panel,x:sidesX===1?x:x-a+(l+r)/2,z:z+sign*(b+WALL/2),halfX:(r-l)/2,halfZ:WALL/2})
    }
    if (y > 0) walls.push({x,z,base:y-WALL,height:y,halfX:a+WALL,halfZ:b+WALL,furnishing:true})
  }
  return { basins, walls }
}
