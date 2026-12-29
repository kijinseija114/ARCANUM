import {headwaterHeight} from './headwaters'
import {shoreHeight} from './shore'
import { regionEdge, type RegionId } from '../atlas/routes'

export type Height = (x: number, z: number) => number
export const flat: Height = () => 0

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function wild(id: RegionId) {
  return id === 'meadow' || id === 'snow' || id === 'desert'
}

// Keep the crossroads and arrival clear. Walkable slopes rise continuously
// towards the rock faces. The oasis has a level bed for the shoreline.
export function groundHeight(id: RegionId, x: number, z: number) {
  const edge = Math.max(Math.abs(x), Math.abs(z))
  const limit = regionEdge(id)
  const hills = smooth(limit + 2, limit + 30, edge) * (6 + 2.8 * Math.sin(.18*x + .15*z) + 2 * Math.cos(.35*z - .12*x))
  if(id==='farm'){
    // The lower canal sits just above the planted ground. Keep the well,
    // service lane, terraces and approaches level. Both graphics and the
    // 0.5 m collision heightfield sample this same shallow grade.
    const rows=smooth(-9.45,-7.8,z)*(1-smooth(-.6,1,z))
    const slope=Math.max(0,Math.min(13.6,x-4.45))
    const furrow=.013*Math.sin((z+.14)*Math.PI)*smooth(4.5,6,x)
    return hills-rows*(.023*slope+furrow)*(1-smooth(18,20.1,x))
  }
  if (!wild(id)) return hills
  const field = smooth(2.8, 11, Math.min(Math.abs(x), Math.abs(z))) * smooth(5, 12, Math.hypot(x, z))
  const wave = .53 + .27 * Math.sin(.24*x + .32*z) + .2 * Math.cos(.35*x - .16*z)
  if (id === 'desert') {
    const pool = smooth(1.32, 3, ((x + 9) / 5) ** 2 + ((z + 9) / 3.6) ** 2)
    return Math.max(shoreHeight(id,x,z),hills + field * pool * (.57 + .93 * wave + .38 * Math.sin(.56 * x - .18*z)))
  }
  const h=Math.max(shoreHeight(id,x,z),hills + field * (id === 'snow' ? .4 + 1.84 * wave : .14 + 1.35 * wave))
  return id==='meadow'?headwaterHeight(x,z,h):h
}
