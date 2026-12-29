import RAPIER from '@dimforge/rapier3d-compat'
import { AMBIENT_C, type MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import { DT, type Body } from './arena'
import type { Atmosphere } from './atmosphere'
import type { BasinSpec } from './basin-spec'
import type { FrostCell } from './frost'
import { AMBER } from './fuel'
import { oilContactBody, SurfaceLayer } from './surface-fire'
import { phase } from './enthalpy'
import { scalar } from './guards'

export interface OilSeed { x: number; z: number; kg: number; temperatureC?: number }
const { cp, density } = AMBER
const G = 9.81, rhoW = 1000
const top = (c: FrostCell) => c.level + .083 * c.iceM
const supported = (c: FrostCell) => c.iceM >= .001 && !c.broken && !c.flooded
const upright={x:0,y:0,z:0,w:1}
interface Touch {b:Body;area:number}

function address(x:number, z:number, c:Vec3, nx:number, nz:number, dx:number) {
  const i = Math.floor((x - (c.x - nx * dx / 2)) / dx)
  const j = Math.floor((z - (c.z - nz * dx / 2)) / dx)
  return i >= 0 && j >= 0 && i < nx && j < nz ? j * nx + i : -1
}

export function copyOilSeeds(oil:readonly OilSeed[] | undefined, center:Vec3, nx:number, nz:number, dx:number) {
  if (!oil?.length) return
  if (oil.length > nx*nz) throw new RangeError('油膜初值数量超过网格数')
  const occupied = new Set<number>()
  return oil.map(s => {
    const x = scalar(s.x,'油膜 X',-45,45), z = scalar(s.z,'油膜 Z',-45,45)
    const index = address(x,z,center,nx,nz,dx)
    if (index < 0 || occupied.has(index)) throw new RangeError('请给油膜初值指定不同的槽内网格')
    occupied.add(index)
    const kg = scalar(s.kg,'油膜质量',1e-6,dx*dx*density*.06)
    const temperatureC = scalar(s.temperatureC ?? AMBIENT_C,'油膜温度',-40,400)
    return { x, z, kg, temperatureC }
  })
}

// The oil is immiscible and lighter than water. Mass and enthalpy live on
// the upper interface; a fixed ice sheet blocks entrainment by the current.
class Patch extends SurfaceLayer {
  deltaKg = 0
  deltaJ = 0
  constructor(readonly column: FrostCell, readonly footprint: number) { super() }
  get depth() { return this.kg / (density * this.footprint) }
  get cover() { return Math.min(1, this.depth / .0005) }
  get area() { return this.footprint * this.cover }

  private touch(bodies:readonly Body[],dx:number,stats:MatterStats) {
    const c=this.column,h=top(c)+this.depth*.5
    let sheet:RAPIER.Cuboid|undefined,contacts:Touch[]|undefined
    for(const b of bodies){
      const {x,y,z}=b.position
      const radius=b.shape==='Cube'?Math.hypot(b.size,b.size,b.halfHeight):b.size
      const edge=dx*.5+radius+.003
      if(Math.abs(x-c.x)>edge || Math.abs(z-c.z)>edge || Math.abs(y-h)>radius+this.depth*.5+.003)continue
      // Test the real hull. Hot stones below a film and crates passing
      // above it cannot ignite a patch through the intervening gap.
      sheet??=new RAPIER.Cuboid(dx*.5,Math.max(.00001,this.depth*.5),dx*.5)
      if(!b.collider.contactShape(sheet,vec3(c.x,h,c.z),upright,.002))continue
      const r=b.size
      const overlap=(d:number)=>Math.min(dx,2*r,Math.max(.001,dx*.5+r-Math.abs(d)))
      const area=overlap(x-c.x)*overlap(z-c.z)*this.cover
      if(this.touchSolid(b,area,stats)) {
        contacts??=[]
        contacts.push({b,area})
      }
    }
    return contacts
  }

  prepare(gas: Atmosphere, stats: MatterStats, bodies:readonly Body[],dx:number) {
    const c = this.column
    const contacts=this.kg && bodies.length?this.touch(bodies,dx,stats):undefined
    if (this.kg && c.kg) {
      const water = phase({material:'Ice', thermalMass:c.kg, heat:c.heatJ})
      const cap = 1 / (1 / (cp * this.kg) + 1 / water.capacity)
      const h = supported(c) ? 55 : 180
      const q = (this.temperatureC - water.temperatureC) * Math.min(cap, h * this.area * DT)
      this.energy -= q
      c.heatJ += q
      stats.contactJ += Math.abs(q)
    }
    const point=this.kg?vec3(c.x,top(c)+this.depth+.0001,c.z):undefined
    const air=point&&gas.at(point)
    const area=this.area
    if(!air&&point&&gas.outdoors)this.spark ||= gas.outdoors.wick(point)
    this.react(air, stats, density * this.footprint * .06, c.kg || contacts ? q => {
      // Share a single finite flame flux. Overlapping rigid bodies must
      // never each receive the entire heat released at this patch.
      let deposited=0
      if(contacts) {
        const total=Math.max(area,contacts.reduce((s,t)=>s+t.area,0))
        for(const t of contacts) {
          const s=phase(t.b)
          const gain=Math.min(q*t.area/total,Math.max(0,1000-s.temperatureC)*s.capacity)
          t.b.heat+=gain
          deposited+=gain
        }
      }
      if(!c.kg)return deposited
      c.heatJ+=q-deposited
      return q
    } : undefined,point&&!air&&gas.outdoors?(kg,lit)=>gas.filmOxygen(point,kg,lit):undefined,
      point&&!air&&gas.outdoors?{point,out:gas.outdoors}:undefined)
    if(!air&&this.powerW&&gas.outdoors){
      const at=vec3(c.x,top(c)+this.depth,c.z),q=this.powerW*DT
      stats.ambientJ-=gas.outdoors.firebrand(at,.25*q,q,stats,true)
    }
  }
}

interface Face { a: FrostCell; b: FrostCell; speed: number }
export class OilFilm {
  private readonly byColumn = new Map<FrostCell, Patch>()
  private readonly patches: Patch[]
  outlet?: (point:Vec3, velocity:Vec3, kg:number, heatJ:number, burning:boolean)=>boolean
  constructor(private readonly spec:BasinSpec, private readonly cells:readonly FrostCell[]) {
    const { dx, nx, nz, center, oil } = spec
    this.patches = oil?.length ? cells.map(c => {
      const p = new Patch(c, dx*dx)
      this.byColumn.set(c,p)
      return p
    }) : []
    for (const seed of oil ?? []) {
      const p = this.patches[address(seed.x,seed.z,center,nx,nz,dx)]
      p.kg = seed.kg
      p.energy = p.kg * cp * ((seed.temperatureC ?? AMBIENT_C) - AMBIENT_C)
    }
  }

  receive(c:FrostCell, kg:number, heatJ:number, burning:boolean) {
    if (!this.patches.length) {
      for (const column of this.cells) {
        const p = new Patch(column,this.spec.dx**2)
        this.byColumn.set(column,p)
        this.patches.push(p)
      }
    }
    const p = this.byColumn.get(c)
    if (!p || !(kg>0)) return false
    p.kg += kg
    p.energy += heatJ
    p.spark ||= burning
    return true
  }

  private patch(point: Vec3) {
    const { center, nx, nz, dx } = this.spec
    return this.patches[address(point.x,point.z,center,nx,nz,dx)]
  }
  at(point: Vec3) {
    const p = this.patch(point)
    if (!p?.kg) return
    const h = point.y - top(p.column)
    return h >= -.001 && h <= p.depth + .002 ? p : undefined
  }
  depthAt(point: Vec3) { return this.patch(point)?.depth ?? 0 }
  cover(c: FrostCell) { return this.byColumn.get(c)?.cover ?? 0 }
  head(c: FrostCell) { return (this.byColumn.get(c)?.depth ?? 0) * density / rhoW }
  pressure(c: FrostCell, y:number) {
    const p = this.byColumn.get(c)
    return p ? G * density * Math.max(0, p.depth - Math.max(0, y - top(c))) : 0
  }
  read(c: FrostCell) {
    const p = this.byColumn.get(c)
    return p ? {oilKg:p.kg, oilM:p.depth, oilHeatJ:p.energy, oilTemperatureC:p.temperatureC, oilBurning:p.burning, oilPowerW:p.powerW} : {}
  }
  prepare(gas:Atmosphere, stats:MatterStats,bodies?:Iterable<Body>) {
    if(!this.patches.length)return
    // Read the previous front before evolving any cell. Adjacent wetted
    // faces can pass a flame; a dry gap cannot, even in a fast current.
    const { nx } = this.spec
    for (let i=0; i<this.patches.length; i++) {
      const p=this.patches[i]
      if (!p.burning) continue
      for (const j of [i-nx,i+nx,i%nx ? i-1 : -1,(i+1)%nx ? i+1 : -1]) {
        const n=this.patches[j]
        if (n && n.depth>1e-5 && Math.abs(top(p.column)-top(n.column))<this.spec.dx) n.spark=true
      }
    }
    const near:Body[]=[]
    if(bodies) {
      const {center,nx,nz,dx}=this.spec
      for(const b of bodies)if(oilContactBody(b) &&
        Math.abs(b.position.x-center.x)<nx*dx*.5+2*b.size+.003 &&
        Math.abs(b.position.z-center.z)<nz*dx*.5+2*b.size+.003)near.push(b)
    }
    for(const p of this.patches)p.prepare(gas,stats,near,this.spec.dx)
  }

  // Read every donor once per substep. Each of its four faces may export at
  // most 24% of the snapshot. Return the same mass and specific enthalpy to
  // its neighbour, including for reversing flows and cold (negative J) oil.
  flow(faces:readonly Face[], dt:number) {
    if (!this.patches.length) return
    const dx = this.spec.dx
    for (const face of faces) {
      const a = this.byColumn.get(face.a)!, b = this.byColumn.get(face.b)!
      if (!a.kg && !b.kg) continue
      const floating = face.a.kg && face.b.kg && !supported(face.a) && !supported(face.b)
      const current = floating ? face.speed : 0
      // The water solver already accounts for the equivalent water head of
      // the oil. Only the reduced gravity term is left on a liquid surface.
      const dh = floating ? (1 - density / rhoW) * (a.depth - b.depth)
        : top(face.a) + a.depth - top(face.b) - b.depth
      const slip = .12 * G * dh / dx
      const v = current + slip
      const diffusivity = floating ? .0003 + .08 * dx * Math.abs(current) : 0
      const flux = (v * (v > 0 ? a.kg : b.kg) + diffusivity * (a.kg - b.kg) / dx) * dt / dx
      const donor = flux > 0 ? a : b, receiver = flux > 0 ? b : a
      if (!donor.kg) continue
      const kg = Math.min(.24 * donor.kg, Math.abs(flux))
      const heat = kg * donor.energy / donor.kg
      donor.deltaKg -= kg
      donor.deltaJ -= heat
      receiver.deltaKg += kg
      receiver.deltaJ += heat
      if (donor.burning && kg>1e-7) receiver.spark=true
    }
    for (const p of this.patches) {
      p.kg += p.deltaKg
      p.energy += p.deltaJ
      p.deltaKg = p.deltaJ = 0
    }
  }

  // Integrate the outlet velocity over just the oil portion of a vertical
  // weir. Export heat and mass separately from the basin's water packets.
  spill(c:FrostCell, rim:number, dt:number, stats:MatterStats, side?:number) {
    const p = this.byColumn.get(c)
    if (!p?.kg) return
    const base = top(c) - rim, head = base + p.depth
    if (head <= 0) return
    const flow = density * this.spec.dx * .62 * (2/3) * Math.sqrt(2*G) *
      (head**1.5 - Math.max(0, base)**1.5)
    const kg = Math.min(.24*p.kg, dt*flow, density*p.footprint*head)
    const heat = kg*p.energy/p.kg
    if (this.outlet && side!==undefined) {
      const d=this.spec.dx*.5+.04, sign=side%2 ? 1 : -1
      const x=side<2 ? sign : 0, z=side>=2 ? sign : 0
      const v=.62*Math.sqrt(2*G*head)
      const at=vec3(c.x+x*d, Math.max(rim,top(c))+.006, c.z+z*d)
      if (!this.outlet(at,vec3(x*v,0,z*v),kg,heat,p.burning)) return
    }
    p.kg -= kg
    p.energy -= heat
    stats.oilSpilledKg = (stats.oilSpilledKg ?? 0) + kg
    stats.oilSpilledJ = (stats.oilSpilledJ ?? 0) + heat
  }
}
