import { vec3 } from '../../../contracts'
import { crossingRadius, exits, type Exit } from '../../atlas/routes'
import { clamp, horizontal, sight, type Terrain } from '../../motion'
import type { Obstacle } from '../../village/map'

export interface Corner { x: number; z: number }
const scale = 2, clearance = .43
const gates = exits('capital')
const nearGround = (p: Corner) => vec3(p.x,.05,p.z)

// A small reverse flood from the destination lets the same route recover if
// the player takes a side alley. Rasterise each rotated obstacle only inside
// its own bounding rectangle. No scene objects or per-frame path search.
export class Footpaths {
  private readonly radius: number
  private readonly side: number
  private readonly free: Uint8Array
  private readonly walls: readonly Obstacle[]
  private readonly steps: Int32Array
  private goal?: Corner
  private gate?: Exit

  constructor(area: Pick<Terrain,'edge' | 'walls'>, obstacles: readonly Obstacle[] = []) {
    const r = this.radius = area.edge*scale
    const size = this.side = 2*r+1
    this.walls = [...area.walls,...obstacles]
    this.free = new Uint8Array(size*size).fill(1)
    this.steps = new Int32Array(size*size)
    // Gate triggers are walkable, but a local itinerary cannot leave town.
    for (let i=0;i<this.free.length;i++) {
      const cell=this.point(i)
      if (gates.some(g=>horizontal(cell,g)<crossingRadius+clearance)) this.free[i]=0
    }
    for (const w of this.walls) {
      const c = Math.cos(w.yaw ?? 0), s = Math.sin(w.yaw ?? 0)
      const a = w.halfX + clearance, b = w.halfZ + clearance
      const rx = Math.abs(a*c)+Math.abs(b*s), rz = Math.abs(a*s)+Math.abs(b*c)
      const left = Math.max(-r,Math.floor((w.x-rx)*scale)), right = Math.min(r,(w.x+rx)*scale)
      const top = Math.max(-r,Math.floor((w.z-rz)*scale)), bottom = Math.min(r,(w.z+rz)*scale)
      for (let z=top;z<=bottom;z++) for (let x=left;x<=right;x++) {
        const dx = x/scale-w.x, dz = z/scale-w.z
        if (Math.abs(dx*c-dz*s)<=a && Math.abs(dx*s+dz*c)<=b) this.free[(z+r)*size+x+r]=0
      }
    }
  }

  private point(i: number) {
    return { x: (i%this.side-this.radius)/scale, z: (Math.floor(i/this.side)-this.radius)/scale }
  }

  private clear(a: Corner,b: Corner,padding: number) {
    const x=b.x-a.x, z=b.z-a.z, length2=x*x+z*z
    for (const g of gates) {
      // Test the whole shortcut, including diagonal cuts across the gate.
      // A traveller already on the rim can still turn back into the city.
      const t = length2 ? clamp(((g.x-a.x)*x+(g.z-a.z)*z)/length2,0,1) : 0
      const distance = Math.hypot(a.x+t*x-g.x,a.z+t*z-g.z)
      if (distance<Math.min(crossingRadius+padding,horizontal(a,g)-.001)) return false
    }
    return sight(nearGround(a),nearGround(b),padding,this.walls)===1
  }

  private closest(from: Corner) {
    const { radius:r,side,free } = this
    const x = clamp(Math.round(from.x*scale),-r,r)+r
    const z = clamp(Math.round(from.z*scale),-r,r)+r
    let best = -1, distance = Infinity
    for (let row=z-2;row<=z+2;row++) for (let col=x-2;col<=x+2;col++) {
      const i = row*side+col
      if (col<0 || col>=side || !free[i]) continue
      const p = this.point(i), d = horizontal(p,from)
      if (d<distance && this.clear(from,p,.08)) {
        distance=d
        best=i
      }
    }
    return best
  }

  guide(to?: Corner) {
    this.gate = gates.find(g => g.x===to?.x && g.z===to.z)
    this.goal = to
    if (!this.goal) return
    // Only the final segment of an explicit cross-region trip may enter a
    // gate's trigger. Find a path to its inner apron using the ordinary grid.
    if (this.gate) {
      const inset = crossingRadius+1
      const { x,z,direction } = this.gate
      this.goal = {
        x: x + (direction==='西' ? inset : direction==='东' ? -inset : 0),
        z: z + (direction==='北' ? inset : direction==='南' ? -inset : 0),
      }
    }
    const { steps,free,side } = this
    steps.fill(-1)
    const end = this.closest(this.goal)
    if (end < 0) return
    steps[end] = end
    const queue = [end]
    for (const i of queue) {
      for (const k of [i-side,i+side,i-1,i+1]) {
        if (!free[k] || steps[k]!==-1 || Math.abs(k%side-i%side)>1) continue
        steps[k]=i
        queue.push(k)
      }
    }
  }

  route(from: Corner) {
    if (!this.goal) return []
    if (this.gate && horizontal(from,this.gate)<crossingRadius+2 &&
      sight(nearGround(from),nearGround(this.gate),.33,this.walls)===1) return [from,this.gate]
    let i = this.closest(from)
    if (i<0 || this.steps[i]<0) return []
    const path: Corner[] = [from]
    let last = from
    // Keep corners that protect the capsule, discard intermediate grid cells.
    while (i!==this.steps[i]) {
      const next = this.point(this.steps[i])
      if (!this.clear(last,next,clearance-.015)) {
        last = this.point(i)
        path.push(last)
      }
      i=this.steps[i]
    }
    if (!this.clear(last,this.goal,.33)) path.push(this.point(i))
    path.push(this.goal)
    if (this.gate) path.push(this.gate)
    return path
  }
}
