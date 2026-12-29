import type RAPIER from '@dimforge/rapier3d-compat'
import { vec3, type Vec3 } from '../contracts/values'
import { PROPERTIES, WATER_LATENT_VAPOR_J_KG, type MatterStats } from '../contracts/materials'
import { WATER_LIFT_M, type BasinFrame, type FloeFrame, type WaterCell } from '../contracts/world'
import type { Atmosphere } from './atmosphere'
import { DT, isField, type Body } from './arena'
import { WALL, type BasinSpec } from './basin-spec'
import { airContact, hull, wettedArea } from './buoyancy'
import { column, rollDrag } from './river-pressure'
import { contactInv } from './floe-impact'
import { minus,norm,plus,scale } from './dynamics'
import { coldEnergy, equilibrate, latentHeat, phase, STEAM_CP, substance, waterBoiling } from './enthalpy'
import { Frost, type FrostCell, iceThickness, MIN_SHEET } from './frost'
import { liquidHeat } from './water-heat'
import type { Rooms } from './rooms'
import { OilFilm } from './oil'
import { WaterHammer } from './water-hammer'
import { Wading } from './wading'
import type { FieldCharacter,FieldOptions } from './field'
import {groundHeight} from './water-geometry'
import type { IceFoot } from './frost'

const RHO = 1000, G = 9.81
const FUSION = liquidHeat(1,0)
const STEAM = coldEnergy(1) + (4180-STEAM_CP)*80 + WATER_LATENT_VAPOR_J_KG
type Side = 0|1|2|3
interface Column extends FrostCell {
  vaporKg?:number
  bedY:number
  displacedM3: number
  displacedMoment: number
  nextKg: number
  nextJ: number
  freeKg: number
  specificJ: number
  startC: number
  startHead: number
  viewVelocity?: Vec3
}
type Face = { a:Column; b:Column; speed:number; axis:'x'|'z' }
const state = (c:Column, boilingC = 100) => ({material:'Ice' as const, thermalMass:c.kg, heat:c.heatJ, boilingC})
export const columnTemp = (c:Column) => c.kg > 0 ? phase(state(c)).temperatureC : 0
export const solidIce = (c:Column) => c.broken || c.flooded || c.iceM<MIN_SHEET ? 0 : c.iceM
export type Outflow = (point:Vec3, velocity:Vec3, kg:number, heatJ:number, floe?:FloeFrame) => boolean

/** A receiving surface outside the sill. Both sides use the same thermal datum. */
export interface Floodplain {
  levelAt(x:number,z:number):number|undefined
  drain(x:number,z:number,limit:number):{kg:number;heatJ:number}|undefined
  receive(x:number,z:number,kg:number,heatJ:number):void
}

// Integrate one effective waterplane over the coming vertical motion.
// The elevation and centroid in column() are relative to the hull.
// Each newton is the secant of displaced potential, including the
// half-rise term for a surface that moves with the hull.
function meanLift(h:ReturnType<typeof hull>,start:ReturnType<typeof column>,free:number,rise:number,
  speed:number,drift:number){
  const b=h.b,limit=4*b.mass/DT,full=h.volume*G*RHO
  const potential=(q:typeof start)=>q.fraction*(q.level-.5*q.fraction*rise-q.arm.y)
  const initial=potential(start)
  let force=Math.min(limit,full*start.fraction)
  for(let i=0;i<6;i++){
    const dy=DT*(speed+drift*DT*(force/b.mass-G*b.rigid.gravityScale()))
    if(Math.abs(dy)<1e-7)break
    const end=column(h,free-dy,rise)
    const next=Math.max(0,Math.min(limit,full*(initial-potential(end))/dy))
    if(Math.abs(next-force)<1e-4){force=next;break}
    force+=.67*(next-force)
  }
  return force
}

// Staggered face velocities, with mass and enthalpy at column centres.
// The bed supports the vertical momentum. A body entering a column takes
// away space, never water. The resulting head difference drives flux.
export class Basin {
  readonly cells: Column[] = []
  private faces: Face[] = []
  private edges: {side:Side; cell:Column; present:()=>boolean; x:number; z:number}[] = []
  private outlets = Array.from({length:4}, () => ({kg:0, heatJ:0, along:0, head:0, age:0}))
  private frost: Frost
  readonly oil: OilFilm
  readonly pipe?: WaterHammer
  target?: Basin
  private footLoadN=0
  private wading:Wading
  private drain={kg:0,heat:0,total:0,age:0,momentum:0}
  private sidePresent: (side:Side)=>boolean
  private x0: number
  private z0: number
  readonly bed: number
  private area: number
  private iceBreaks = 0
  private flowDissipation=0
  private recordedBreaks=0
  private readonly drift:number
  private readonly hullFootprints=new WeakMap<Body,Map<Column,number>>()
  private readonly thermalLevel=new WeakMap<Body,number>()
  get floeBreaks(){return this.frost.floeBreaks}
  get refundJ(){return this.frost.refundJ}
  collectIceLoads(bodies:Iterable<Body>){this.frost.collect(bodies)}
  private capturedKg = 0
  private spilledJ = 0
  spilledKg = 0
  constructor(readonly spec:BasinSpec, physics:RAPIER.World, rooms:Rooms,field?:FieldOptions) {
    const {dx,nx,nz,center,depthM,rimM} = spec
    // Position under constant acceleration for n semi-implicit
    // velocity steps. Extra contact subdivisions are only a prediction.
    this.drift=.5*(1+1/physics.numSolverIterations)
    this.area = dx*dx
    this.wading=new Wading(dx)
    this.bed = center.y
    this.x0 = center.x - nx*dx/2
    this.z0 = center.z - nz*dx/2
    const sides = [-1,1,-1,1].map((sign,i) => rooms.panelAt(vec3(
      center.x+(i<2 ? sign*(nx*dx+WALL)/2 : 0), this.bed+rimM/2,
      center.z+(i>=2 ? sign*(nz*dx+WALL)/2 : 0))))
    this.sidePresent = side => spec.bank==='shore' || spec.bank==='garden' || !sides[side]?.passable
    const edge=(cell:Column,side:Side)=>{
      const sign=side%2?1:-1, offset=sign*(dx+WALL)/2
      const x=cell.x+(side<2?offset:0), z=cell.z+(side>=2?offset:0)
      const panel = spec.bankCells && rooms.panelAt(vec3(x,this.bed+rimM/2,z))
      this.edges.push({cell,side,present:panel?()=>!panel.passable:()=>this.sidePresent(side),
        x:x+(side<2?sign*.07:0),z:z+(side>=2?sign*.07:0)})
    }
    for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) {
      const x=this.x0+(i+.5)*dx,z=this.z0+(j+.5)*dx
      const floor=this.bed+(spec.bedM?.[j*nx+i]??0)
      const bedY=spec.bank==='shore'?Math.max(floor,groundHeight(field,x,z)):floor
      const depth=Math.max(0,depthM-(bedY-this.bed)),kg=depth*this.area*RHO
      const c:Column = {x,z,kg,bedY,
        heatJ:liquidHeat(kg,spec.temperatureC ?? 20),level:bedY+depth,iceM:0,broken:false,
        stressPa:0,loadN:0,displacedM3:0,displacedMoment:0,nextKg:0,nextJ:0,freeKg:kg,specificJ:0,startC:0,startHead:0}
      const n = this.cells.length
      c.iceM=Math.min(spec.iceM?.[n]??0,depth/.917)
      c.heatJ-=c.iceM*this.area*917*334000
      if(i) this.faces.push({a:this.cells[n-1],b:c,speed:0,axis:'x'})
      if(j) this.faces.push({a:this.cells[n-nx],b:c,speed:0,axis:'z'})
      if(!i) edge(c,0)
      if(i===nx-1) edge(c,1)
      if(!j) edge(c,2)
      if(j===nz-1) edge(c,3)
      this.cells.push(c)
    }
    this.frost = new Frost(physics,nx,nz,dx,this.cells,this.sidePresent)
    this.oil = new OilFilm(spec,this.cells)
    if(spec.pipe) this.pipe=new WaterHammer(spec.pipe,spec)
  }

  at(p:Vec3) {
    const {dx,nx,nz} = this.spec
    const i = Math.floor((p.x-this.x0)/dx), j = Math.floor((p.z-this.z0)/dx)
    return i>=0 && i<nx && j>=0 && j<nz ? this.cells[i+j*nx] : undefined
  }

  wet(p:Vec3) {
    const c = this.at(p)
    return c && c.kg>0 && p.y>=c.bedY-.001 && p.y<=c.level+.083*c.iceM+.003 ? c : undefined
  }

  pressure(p:Vec3) {
    const c = this.wet(p)
    const column=c ?? this.at(p)
    return (c ? RHO*G*Math.max(0,c.level-p.y) : 0) + (column && p.y>=column.bedY ? this.oil.pressure(column,p.y) : 0)
  }

  pressureColumn(p:Vec3) {
    const c=this.at(p)
    if(!c) return
    return {bed:c.bedY,level:c.kg>0?c.level:c.bedY,
      oilBase:c.level+.083*c.iceM,oilM:this.oil.depthAt(p),oilPa:RHO*G*this.oil.head(c)}
  }

  current(p:Vec3) {
    const c=this.at(p)
    let x=0,z=0
    if(c && c.kg) for(const f of this.faces) if(f.a===c||f.b===c) {
      if(f.axis==='x') x+=.5*f.speed
      else z+=.5*f.speed
    }
    return vec3(x,0,z)
  }

  /** Divert surface liquid into the ordinary 3D particle solver. Remove the
   * slice's share of the staggered momentum and energy, including the drop
   * of the free surface. Quote and commit must use the same current. */
  spray(p:Vec3,v:Vec3,joules:number,recoil:(j:Vec3)=>number,release?:Outflow){
    const c=this.wet(p)
    if(!c||Math.abs(p.y-c.level)>.025||c.iceM>1e-6||this.oil.depthAt(p)>.00001)
      throw new Error('请从没有冰和浮油的水面取水')
    if(v.y<.15||norm(v)>16)throw new Error('扬水需要向上的初速，合速度不超过 16 m/s')
    const from=vec3(c.x,c.level+WATER_LIFT_M,c.z)
    let stored=0
    for(const face of this.faces)if(face.a===c||face.b===c) stored+=.25*face.speed**2
    const delta=minus(v,this.current(p))
    const gain=(kg:number)=>kg*(G*(WATER_LIFT_M+.5*kg/(RHO*this.area))+.5*norm(v)**2-stored)
    const cost=(kg:number)=>Math.max(0,gain(kg))+recoil(scale(delta,kg))
    let kg=Math.min(c.kg*.55,5)
    if(cost(kg)>joules){
      let upper=kg
      kg=0
      for(let i=0;i<24;i++){
        const mid=(kg+upper)/2
        if(cost(mid)<=joules)kg=mid
        else upper=mid
      }
    }
    if(kg<.005)throw new Error('水面太浅，无法取水')
    const heat=c.heatJ*kg/c.kg, impulse=scale(delta,kg)
    if(release){
      if(!release(from,v,kg,heat))throw new Error('空中水团已满')
      c.kg-=kg
      c.heatJ-=heat
      this.updateLevel(c)
      this.spilledKg+=kg
      this.spilledJ+=heat
    }
    return {kg,impulse,work:gain(kg),recoil:recoil(impulse)}
  }

  /** Couple a horizontal impulse to the same staggered masses used by
   * mechanical(). Normalise each axis separately at banks and ice edges.
   * A face's share is limited by local wave speed and the available work,
   * so that splashing a millimetre of water cannot launch a huge recoil. */
  push(p:Vec3, requested:Vec3, joules:number, recoil:(j:Vec3)=>number, commit:boolean) {
    const hit=this.wet(p)
    const zero={work:0, impulse:vec3(0,0,0), recoil:0}
    if(!hit || solidIce(hit)) return zero
    const radius=Math.max(.34,2*this.spec.dx)
    const targets:{face:Face; mass:number; weight:number; change:number}[]=[]
    const total={x:0,z:0}
    const liquid=(c:Column)=>Math.max(0,c.kg-917*this.area*c.iceM)
    for(const face of this.faces) {
      const {a,b,axis}=face
      if(!requested[axis] || solidIce(a) || solidIce(b)) continue
      const r2=(((a.x+b.x)*.5-p.x)**2+((a.z+b.z)*.5-p.z)**2)/(radius*radius)
      if(r2>=1 || !liquid(a) || !liquid(b)) continue
      const mass=.5*(liquid(a)+liquid(b)),weight=(1-r2)**2
      total[axis]+=weight*mass
      targets.push({face,mass,weight,change:0})
    }
    if(!targets.length) return zero
    let linear=0, quadratic=0
    const net=vec3(0,0,0)
    for(const t of targets) {
      const {a,b,axis,speed}=t.face
      const limit=Math.max(Math.abs(speed),Math.min(3.2,1.9*Math.sqrt(G*(liquid(a)+liquid(b))/(2*RHO*this.area))))
      const next=speed+t.weight*requested[axis]/total[axis]
      const delta=t.change=Math.max(-limit,Math.min(limit,next))-speed
      net[axis]+=t.mass*delta
      linear+=t.mass*speed*delta
      quadratic+=.5*t.mass*delta**2
    }
    const work=(s:number)=>s*(linear+quadratic*s)
    const cost=(s:number)=>Math.max(0,work(s))+recoil(scale(net,s))
    let s=1
    if(cost(s)>joules) {
      let hi=1
      s=0
      for(let i=0;i<22;i++) {
        const mid=(s+hi)/2
        if(cost(mid)<=joules) s=mid
        else hi=mid
      }
    }
    if(commit) for(const t of targets) t.face.speed+=s*t.change
    const impulse=scale(net,s)
    return {work:work(s),impulse,recoil:recoil(impulse)}
  }

  spin(p:Vec3) {
    const column=this.at(p)
    return column ? this.frost.spinAt(column,p) : 0
  }

  floeAt(p:Vec3) {
    const c=this.at(p)
    return c?this.frost.floeAt(c,p):undefined
  }

  private updateLevel(c:Column) {
    c.level = c.bedY+(c.kg/RHO+c.displacedM3)/this.area
  }

  capture(p:WaterCell) {
    const c = this.at(p.position)
    if (!c || solidIce(c)>0 || p.position.y < c.bedY-.002 ||
      p.position.y > c.level+p.depth*.5+.003 || !p.kg || p.heatJ===undefined) return false
    c.heatJ += p.heatJ
    this.capturedKg += p.kg
    c.kg += p.kg
    this.updateLevel(c)
    return true
  }

  prepare(gas:Atmosphere, stats:MatterStats, bodies?:Iterable<Body>) {
    this.oil.prepare(gas,stats,bodies)
    // Exchange with the open air once per basin. At a burning site
    // ambientJ can be several GJ. Rounding the weak heat flux of each
    // equally warm cell at that scale introduces a coherent bias.
    let coolingJ=0
    for (const c of this.cells) {
      c.vaporKg=undefined
      if (!c.kg) continue
      const air = gas.at(vec3(c.x,c.level+.001,c.z))
      const s = state(c, air?.boilingC ?? 100)
      const diff = (air ? air.temperature-273.15 : 20)-phase(s).temperatureC
      const q = diff*Math.min(8*this.area*DT*(1-this.oil.cover(c)), c.kg*1000, (air?.capacity ?? Infinity)*.1)
      c.heatJ += q
      if (air) air.sensible -= q
      else coolingJ -= q
      const excess = c.heatJ-waterBoiling(s)
      if (excess<=1e-8) continue
      const kg = Math.min(c.kg,excess/latentHeat(s))
      const heat = kg === c.kg ? c.heatJ : kg*(STEAM+STEAM_CP*(s.boilingC-20))
      if (air) {
        air.steam += kg
        air.sensible += heat-kg*STEAM
      } else {
        stats.escapedSteamKg += kg
        stats.ambientJ += heat
        const out=gas.outdoors
        if(out){
          const i=out.grid.at(c.x,c.z)
          out.air.steam(i,c.level-out.grid.bed[i],kg,stats,heat-kg*STEAM)
          out.invalidateAir()
        }
      }
      c.vaporKg=kg
      stats.evaporatedKg += kg
      c.kg -= kg
      c.heatJ -= heat
      this.updateLevel(c)
    }
    stats.ambientJ+=coolingJ
    this.frost.prepare()
  }

  resolve(bodies: Iterable<Body>, stats:MatterStats,foot?:IceFoot) {
    const before = this.cells.filter(c => c.broken).length
    this.footLoadN=this.frost.resolve(bodies,foot,(body,i,area,thinning)=>{
      const material=substance(body.material)
      if(!material || body.role==='focus')return
      const dry=140*2/(1/material.conductivity+1/PROPERTIES.Ice.conductivity)
      // As a loaded sheet melts, water fills the rough contact. The
      // column owns the latent heat, even while its collider is solid.
      const wet=Math.min(1,thinning/.00035)
      const c=this.cells[i]
      const q=this.exchange(body,c,area*(dry+(1800-dry)*wet),stats)
      if(q>(body.wetContact?.joules??0))
        body.wetContact={point:vec3(c.x,c.level+.083*c.iceM,c.z),joules:q,medium:'ice'}
    })?.loadN ?? 0
    const n = Math.max(0,this.cells.filter(c=>c.broken).length-before)
    this.iceBreaks += n
    stats.fractures += n
  }

  private exchange(b:Body,c:Column,conductance:number,stats:MatterStats) {
    if (!c.kg) return 0
    const s=state(c)
    const diff=phase(b).temperatureC-columnTemp(c)
    const limit=conductance*DT*Math.abs(diff)
    if(limit<1e-9) return 0
    const q=diff>0 ? equilibrate(b,s,limit) : -equilibrate(s,b,limit)
    b.heat-=q
    c.heatJ+=q
    stats.contactJ+=Math.abs(q)
    return q
  }

  exposure(b:Body){
    const c=this.at(b.position)
    if(c?.kg && b.position.y>=c.bedY)return airContact(b,this.thermalLevel.get(b)??c.level)
  }

  // The map can start with part of a hull below the waterline. Record
  // its submerged moment before taking the first inventory or measuring
  // the enclosing air. No impulse or heat exchange at zero elapsed time.
  prime(bodies:Iterable<Body>){
    for(const b of bodies)this.displace(b)
    for(const c of this.cells)this.updateLevel(c)
  }

  // Solve both spherical and box waterlines with the same wet footing.
  // Let Rapier share support between the ground and liquid. Applying a
  // fresh lift impulse after the bed reaction repeatedly launches a
  // grounded ball whenever the shoreline fluctuates.
  private displace(b: Body,stats?:MatterStats,loads?:(()=>void)[]) {
    const old=this.hullFootprints.get(b)
    this.hullFootprints.delete(b)
    this.thermalLevel.delete(b)
    if (!b.dynamic || b.flowing || b.material==='Plasma' || isField(b.shape) || b.role==='focus') return
    const p=b.position, center=this.at(p)
    if (!center || p.y < center.bedY) return
    const h=hull(b,p), dx=this.spec.dx
    // A squared radial taper has zero slope at the rim. Match the
    // second moment of the former hemisphere (R²/4 versus 2R²/5).
    const footprint = (h.radius+dx*.7)*Math.sqrt(1.6)
    const patch = this.cells.filter(c => c.kg>0 && (c.x-p.x)**2+(c.z-p.z)**2 < footprint**2)
    if (!patch.length) return
    const gaps=patch.map(c=>footprint**2-(p.x-c.x)**2-(p.z-c.z)**2)
    const weights=gaps.map(a=>a*a)
    const sum=weights.reduce((a,b)=>a+b,0)
    if(!(sum>1e-20))return
    // Subtract this hull's old exclusion only. A displaced volume V
    // raises the sampled waterline by V times the sum of squared weights
    // divided by the cell area. Fold the whole patch onto that column.
    let free=0,rise=0
    for(let i=0;i<patch.length;i++){
      const share=weights[i]/sum
      free+=share*(patch[i].level-(old?.get(patch[i])??0)/this.area)
      rise+=share*share*h.volume/this.area
    }
    const {fraction,arm,level}=column(h,free-p.y,rise)
    // Revisit the same footprint once after advection. A rising wave
    // can meet the hull before the next rigid step starts.
    const load=()=>{
      let reference=free
      if(stats){
        reference=0
        for(let i=0;i<patch.length;i++){
          const share=weights[i]/sum
          reference+=share*(patch[i].level-share*h.volume*fraction/this.area)
        }
      }
      // Combustion samples the surface at the start of its interval.
      // Initially that is the undisturbed fill. Subsequent intervals use
      // the advected head across this hull, including the other occupants.
      this.thermalLevel.set(b,stats?reference+rise*fraction:free)
      const start=column(h,reference-p.y,rise)
      const at=h.sphere?p:plus(p,start.arm)
      const r=minus(at,b.rigid.worldCom())
      const speed=b.rigid.velocityAtPoint(at).y
      const force=meanLift(h,start,reference-p.y,rise,speed,this.drift)
      // Differentiate the normalised footprint. A waterline sloping
      // across the hull pushes it downhill even on a still first frame.
      let fx=0,fz=0
      for(let i=0;i<patch.length;i++){
        const c=patch[i]
        const height=c.level+weights[i]/sum*h.volume*(start.fraction-(stats?fraction:0))/this.area
        const q=force*4*gaps[i]/sum*(height-p.y-start.level)
        fx+=q*(p.x-c.x)
        fz+=q*(p.z-c.z)
      }
      if(force>0)b.basinLoad={force:vec3(fx,force,fz),rotation:b.rigid.rotation(),
        torque:h.sphere?vec3(0,0,0):vec3(-r.z*force,0,r.x*force)}
    }
    if(loads)loads.push(load)
    else load()
    if (!fraction) return
    const volume = h.volume*fraction
    const footprintM3=old??new Map<Column,number>()
    footprintM3.clear()
    this.hullFootprints.set(b,footprintM3)
    const lift=RHO*G*volume
    b.displacedM3 = (b.displacedM3 ?? 0)+volume
    b.buoyancyN = (b.buoyancyN ?? 0)+lift
    for(let i=0;i<patch.length;i++){
      const c=patch[i],share=weights[i]/sum
      footprintM3.set(c,volume*share)
      c.displacedM3+=volume*share
      c.displacedMoment+=volume*share*(p.y+arm.y)
    }
    if(!stats)return
    const point=h.sphere?p:plus(p,arm)
    const area = (h.sphere ? Math.PI : 4)*h.half.x**2
    // A face carries half of the liquid mass on either side. Couple
    // horizontal drag to that finite inertia rather than a stationary bath.
    // Exchange momentum only with the wetted projection. Grow by the
    // half-diagonal of a cell for partial coverage. The pressure kernel
    // extends farther than this viscous contact patch.
    const radius=h.sphere?Math.sqrt(Math.max(0,h.radius**2-Math.min(0,level)**2)):h.radius
    const reach=radius+dx*Math.SQRT1_2
    const contact = new Map<Column,number>()
    for(const c of patch){
      const g=reach**2-(p.x-c.x)**2-(p.z-c.z)**2
      if(g>0)contact.set(c,g)
    }
    // Geometric mean of the two quadratic cell weights. Use exactly
    // the same weights for sampling, finite inertia and the reaction:
    // s_i = m_i g_i / Σ m g,  1/M_eff = Σ s_i² / m_i.
    const wet = this.faces.filter(f=>contact.has(f.a)&&contact.has(f.b))
    const weight=(f:Face)=>contact.get(f.a)!*contact.get(f.b)!
    const mass={x:0,z:0}, momentum={x:0,z:0}, square={x:0,z:0}
    for(const f of wet) {
      const g=weight(f), m=(f.a.freeKg+f.b.freeKg)*.5*g
      mass[f.axis]+=m
      square[f.axis]+=m*g
      momentum[f.axis]+=m*f.speed
    }
    const ux=mass.x>0 ? momentum.x/mass.x : 0
    const uz=mass.z>0 ? momentum.z/mass.z : 0
    // Sphere pressure acts along radial normals through the centre. For
    // boxes use the submerged centroid, including its rotational velocity.
    // Evaluate drag before lift so that buoyancy does not create slip.
    const v=b.rigid.velocityAtPoint(point)
    const slip=vec3(mass.x>0?ux-v.x:0,-v.y,mass.z>0?uz-v.z:0)
    const speed=norm(slip)
    if(speed>1e-10) {
      const direction=scale(slip,1/speed)
      const inverse=contactInv(b,minus(point,b.rigid.worldCom()),direction)+
        direction.x**2*square.x/(mass.x**2||1)+direction.z**2*square.z/(mass.z**2||1)
      const k=DT*.5*RHO*.8*area*Math.min(1,2*fraction)*speed
      const j=k*speed/(1+k*inverse)
      const impulse=scale(direction,j)
      b.rigid.applyImpulseAtPoint(impulse,point,true)
      this.flowDissipation+=j*(speed-.5*inverse*j)
      // The bed takes the vertical reaction in this depth-averaged model.
      for(const f of wet) if(mass[f.axis]>0) f.speed-=weight(f)*impulse[f.axis]/mass[f.axis]
    }
    this.flowDissipation+=rollDrag(h,wettedArea(h,level),slip.y)
    for(let i=0;i<patch.length;i++){
      this.exchange(b,patch[i],1800*area*(weights[i]/sum)*Math.min(1,2*fraction),stats)
    }
  }

  private mobile(c:Column) {
    return Math.max(0,c.kg-917*this.area*c.iceM)
  }

  private inlet() {
    const {nx,nz}=this.spec
    return this.cells[(Math.floor(nz/2)+1)*nx-1]
  }

  // The pipe runs back along the wall. A finite outflow buffer preserves
  // mass, momentum and enthalpy even if no free parcel slots remain.
  drainPipe(release:Outflow,gas:Atmosphere) {
    const pipe=this.pipe, spec=this.spec.pipe
    if(!pipe || !spec) return
    const c=this.inlet(), d=this.drain, radius=spec.diameterM/2
    const depth=c.level-this.bed
    const dst=this.target
    const port=dst?.cells[Math.floor(dst.spec.nz/2)*dst.spec.nx]
    const airHead=(s:Column)=>((gas.at(vec3(s.x,s.level+.001,s.z))?.pressure??101325)-101325)/(RHO*G)
    const tail=dst&&port ? Math.max(dst.bed+radius,port.level)+airHead(port)+dst.oil.head(port) : this.bed+radius
    const head=c.level+airHead(c)+this.oil.head(c)-tail
    const free=Math.max(0,c.kg-917*iceThickness(c.kg,c.heatJ,this.area)*this.area)
    const gap=dst&&port?Math.max(0,dst.bed+radius-port.level):0
    const kg=pipe.advance(head,this.sidePresent(1)&&depth>radius ? free*.45 : 0,
      1/(RHO*this.area),dst?1/(RHO*dst.area):0,gap)
    if(kg>0) {
      const heat=kg*Math.max(FUSION,c.heatJ/c.kg)
      // A turn into the pipe stops the donor slice's lateral motion.
      for(const f of this.faces)if(f.a===c||f.b===c)this.flowDissipation+=.25*kg*f.speed**2
      c.kg-=kg
      c.heatJ-=heat
      this.updateLevel(c)
      d.total+=kg
      this.spilledKg+=kg
      this.spilledJ+=heat
      if(dst&&port) {
        // Jet energy has been dissipated at the outlet. Entraining the
        // stationary parcel slows the receiving faces at fixed momentum.
        for(const f of dst.faces)if(f.a===port||f.b===port){
          const m=.5*(dst.mobile(f.a)+dst.mobile(f.b)), ratio=m/(m+.5*kg)
          dst.flowDissipation+=.5*m*f.speed**2*(1-ratio)
          f.speed*=ratio
        }
        port.kg+=kg
        port.heatJ+=heat
        dst.capturedKg+=kg
        dst.updateLevel(port)
        return
      }
      if(d.kg)this.flowDissipation+=.5*kg*d.kg/(kg+d.kg)*(d.momentum/d.kg-pipe.jetSpeed)**2
      d.kg+=kg
      d.momentum+=kg*pipe.jetSpeed
      d.heat+=heat
    }
    if(!d.kg || d.kg<.35 && ++d.age<12) return
    const a=Math.cbrt(d.kg/RHO)*.6
    const mouth=vec3(c.x+this.spec.dx/2+WALL+.04+a,this.bed+Math.max(radius,a),c.z)
    if(release(mouth,vec3(d.momentum/d.kg,0,0),d.kg,d.heat)) d.kg=d.heat=d.age=d.momentum=0
  }

  advance(bodies:Iterable<Body>, stats:MatterStats, release:Outflow,walker?:FieldCharacter,plain?:Floodplain) {
    for(const c of this.cells) {
      c.displacedM3=0
      c.displacedMoment=0
      c.freeKg=Math.max(0,c.kg-917*iceThickness(c.kg,c.heatJ,this.area)*this.area)
    }
    const loads:(()=>void)[]=[]
    for(const b of bodies)this.displace(b,stats,loads)
    const contact=walker && this.at(walker.feet())?walker:undefined
    const work=this.wading.step(contact,this.cells,this.faces,this.bed,DT)
    this.flowDissipation+=this.wading.lost
    let maxDepth=0
    for (const c of this.cells) {
      this.updateLevel(c)
      maxDepth=Math.max(maxDepth,c.level-c.bedY)
    }
    const dx=this.spec.dx
    const steps=Math.min(24,Math.max(2,Math.ceil(DT*Math.sqrt(G*maxDepth)/(.32*dx))))
    for(let i=0;i<steps;i++) this.flow(DT/steps,stats,plain)
    this.frost.drift(this.faces,DT,{bed:this.bed,rimM:this.spec.rimM,
      release:(point,v,kg,heatJ,floe)=>{
        if(!release(point,v,kg,heatJ,floe)) return false
        this.spilledKg+=kg
        this.spilledJ+=heatJ
        return true
      }})
    for (const c of this.cells) {
      this.updateLevel(c)
      c.iceM=iceThickness(c.kg,c.heatJ,this.area)
      if (c.iceM<1e-9) c.flooded=c.broken=false
    }
    stats.fractures+=this.floeBreaks-this.recordedBreaks
    this.recordedBreaks=this.floeBreaks
    this.flush(release)
    for(const apply of loads)apply()
    return work
  }

  private flow(dt:number,stats:MatterStats,plain?:Floodplain) {
    const {dx,rimM}=this.spec,damping=4*dt
    for (const c of this.cells) {
      // Neighbouring fluxes are evaluated on one old state. Derive its
      // temperature and oil head once per column, not per face.
      c.startC=columnTemp(c)
      c.startHead=c.level+this.oil.head(c)
      c.nextJ=c.nextKg=0
      const ice=iceThickness(c.kg,c.heatJ,this.area)
      c.freeKg=Math.max(0,c.kg-ice*917*this.area)
      c.specificJ = c.kg ? Math.max(FUSION,c.heatJ/c.kg) : 0
    }
    for(const f of this.faces) {
      const {a,b}=f
      // A dry upslope neighbour exerts no negative water pressure. Block
      // the face until the wet surface overtops the intervening bed.
      if((!a.kg && b.level<=a.bedY) || (!b.kg && a.level<=b.bedY)) {
        this.flowDissipation+=.25*(a.freeKg+b.freeKg)*f.speed**2
        f.speed=0
        continue
      }
      const head=a.startHead-b.startHead
      // A staggered shallow-water update. The pressure gradient also
      // equilibrates still water above an irregular submerged solid.
      // Only the water on the high side supplies pressure work. A
      // receding film cannot accelerate a deep receiving pool at full
      // speed merely because its bed is high.
      const faceKg=.5*(a.freeKg+b.freeKg)
      const pushing=head>0?a:b
      // Use that same mass for advection in either direction. Otherwise
      // a sloping, deep column can lose more potential energy than the
      // pressure impulse delivers to its shared face.
      const movedKg=head===0?faceKg:Math.min(faceKg,pushing.freeKg)
      const ratio=faceKg?movedKg/faceKg:0
      // Implicit midpoint for linear drag. At steady through-flow the
      // pressure impulse and friction cancel at the same velocity.
      const pressure=G*head*dt/dx*ratio
      const mean=(f.speed+.5*pressure)/(1+.5*damping)
      f.speed+=pressure-damping*mean
      this.flowDissipation+=faceKg*damping*mean**2
      const from=f.speed>0?a:b, to=from===a?b:a
      if(!from.freeKg){
        this.flowDissipation+=.5*faceKg*f.speed**2
        f.speed=0
      }
      // At most one quarter can leave via each of four faces. Avoids
      // double spending on a draining corner, including the two weirs.
      const kg=Math.min(.245*from.freeKg,movedKg*Math.abs(f.speed)*dt/dx)
      from.nextKg-=kg
      to.nextKg+=kg
      from.nextJ-=kg*from.specificJ
      to.nextJ+=kg*from.specificJ
      if(!a.kg || !b.kg) continue
      const q=(a.startC-b.startC)*Math.min(Math.min(a.kg,b.kg)*10,
        dt*(.6+Math.abs(f.speed)*12)*Math.min(a.kg,b.kg)/(RHO*this.area))
      a.nextJ-=q
      b.nextJ+=q
      stats.diffusionJ=(stats.diffusionJ ?? 0)+Math.abs(q)
    }
    const coefficient=RHO*dx*.62*(2/3)*Math.sqrt(2*G)*dt
    for(const edge of this.edges) {
      const {cell:c,side,present}=edge
      const rim=present() ? rimM : 0
      this.oil.spill(c,rim+this.bed,dt,stats,side)
      let {x,z}=edge
      if(plain&&plain.levelAt(x,z)===undefined){
        const offset=side%2?.51:-.51
        if(side<2)x+=offset
        else z+=offset
      }
      const tail=plain?.levelAt(x,z)
      const head=c.level-Math.max(this.bed+rim,tail??-Infinity)
      // Reversing the head reverses the same weir flux. Debiting the
      // shared donor immediately prevents adjacent edges spending it twice.
      if(plain&&tail!==undefined&&tail>Math.max(c.level,this.bed+rim)&&!solidIce(c)){
        const back=tail-Math.max(c.level,this.bed+rim)
        const parcel=plain.drain(x,z,Math.min(.245*back*RHO*this.area,coefficient*back**1.5))
        if(parcel){
          const {kg,heatJ}=parcel
          c.nextKg+=kg
          c.nextJ+=heatJ
          this.capturedKg+=kg
          this.flowDissipation+=G*kg*Math.max(0,tail-c.level-.5*kg*(1/this.area+1)/RHO)
        }
        continue
      }
      if(head<=0 || !c.freeKg) continue
      const kg=Math.min(.245*c.freeKg,coefficient*head**1.5)
      const heat=kg*c.specificJ
      c.nextKg-=kg
      c.nextJ-=heat
      this.spilledKg+=kg
      this.spilledJ+=heat
      if(plain && tail!==undefined) {
        // The receiving sheet has no momentum state. The jet loses
        // its hydraulic head on impact (potential retained in the sheet).
        this.flowDissipation+=G*kg*Math.max(0,c.level-tail-.5*kg*(1/this.area+1)/RHO)
        plain.receive(x,z,kg,heat)
        continue
      }
      const o=this.outlets[side]
      o.kg+=kg
      o.heatJ+=heat
      o.along+=kg*(side<2?c.z:c.x)
      o.head+=kg*head
    }
    this.oil.flow(this.faces,dt)
    for(const c of this.cells) {
      c.kg+=c.nextKg
      c.heatJ+=c.nextJ
      this.updateLevel(c)
    }
  }

  // Accumulate sub-droplet flux instead of rounding it away. Each released
  // packet becomes an ordinary source in the 3-D parcel solver.
  private flush(release:Outflow) {
    const {nx,nz,dx,rimM}=this.spec
    for(const side of [0,1,2,3] as const) {
      const o=this.outlets[side]
      if(!o.kg) continue
      const rim=this.sidePresent(side) ? rimM : 0
      const batch=Math.max(.06,nx*nz*this.area*this.spec.depthM*RHO/96)
      if(o.kg < batch && (++o.age<30 || o.kg<.006)) continue
      const sign=side%2 ? 1 : -1
      const along=o.along/o.kg, head=o.head/o.kg
      const offset=WALL+.04+Math.cbrt(o.kg/RHO)*.6
      const x=side<2 ? this.x0+(side?nx*dx:0)+sign*offset : along
      const z=side>=2 ? this.z0+(side===3?nz*dx:0)+sign*offset : along
      const speed=sign*.62*Math.sqrt(2*G*head)
      const at=vec3(x,this.bed+rim+head*.5+.015,z)
      if(release(at,vec3(side<2?speed:0,0,side>=2?speed:0),o.kg,o.heatJ))
        o.kg=o.heatJ=o.head=o.along=o.age=0
    }
  }

  // Water mass includes any ice. Account for ice's displaced share only
  // once here; the floe contributes its motion and heave/tilt energy.
  // Like the transport step, each face owns half each liquid neighbour.
  private mechanical(floes:readonly FloeFrame[]) {
    let total=0
    for(const c of this.cells){
      // Integrate the filled column then subtract the displaced volume
      // at the actual submerged centroid, not the column's midpoint.
      total+=G*((c.kg+RHO*c.displacedM3)*(c.bedY+c.level)*.5-RHO*c.displacedMoment)
      const oil=this.oil.read(c)
      if(oil.oilKg)total+=G*oil.oilKg*(c.level+.083*solidIce(c)+.5*(oil.oilM??0))
    }
    for(const {a,b,speed} of this.faces)total+=.25*(this.mobile(a)+this.mobile(b))*speed**2
    for(const p of floes) total+=(p.kineticJ??0)+(p.restoringJ??0)
    for(const side of [0,1,2,3] as const){
      const o=this.outlets[side]
      if(!o.kg)continue
      const rim=this.sidePresent(side)?this.spec.rimM:0
      total+=G*(o.kg*(this.bed+rim+.015)+o.head*(.5+.62**2))
    }
    const d=this.drain
    if(d.kg && this.spec.pipe)total+=.5*d.momentum**2/d.kg+
      G*d.kg*(this.bed+Math.max(this.spec.pipe.diameterM/2,Math.cbrt(d.kg/RHO)*.6))
    return total
  }

  snapshot():BasinFrame {
    const floes=this.frost.snapshotFloes()
    // No hash lookup per face. Start a fresh vector for each moving
    // column so later snapshots can never change an earlier reading.
    for(const c of this.cells)c.viewVelocity=undefined
    for(const {a,b,axis,speed} of this.faces)if(speed){
      const u=a.viewVelocity??=vec3(0,0,0)
      const v=b.viewVelocity??=vec3(0,0,0)
      u[axis]+=.5*speed
      v[axis]+=.5*speed
    }
    let level=0,wet=0
    for(const c of this.cells) if((this.spec.bank!=='shore' && !this.spec.bedM)||c.kg>0) {level+=c.level;wet++}
    return {...this.spec, center:{...this.spec.center},
      meanLevel:wet?level/wet:this.bed,
      spilledKg:this.spilledKg,spilledJ:this.spilledJ,capturedKg:this.capturedKg,iceBreaks:this.iceBreaks,
      footLoadN:this.footLoadN,wadedM3:this.wading.occupied,floes,floeBreaks:this.floeBreaks,
      mechanicalJ:this.mechanical(floes),floeDissipationJ:this.frost.floeDissipationJ,
      dissipatedJ:this.flowDissipation+this.frost.floeDissipationJ,
      pipe:this.pipe && {opening:this.pipe.opening,speed:this.pipe.speed,surgePa:this.pipe.surgePa,drainedKg:this.drain.total,
        target:this.spec.pipe?.target,diameterM:this.spec.pipe?.diameterM,waveJ:this.pipe.energyJ,
        resistanceJ:this.pipe.dissipatedJ,valveLossJ:this.pipe.valveLossJ,diffusionJ:this.pipe.diffusionJ},
      pendingKg:this.outlets.reduce((s,o)=>s+o.kg,this.drain.kg),pendingJ:this.outlets.reduce((s,o)=>s+o.heatJ,this.drain.heat),
      cells:this.cells.map(c=>({...this.oil.read(c),x:c.x,z:c.z,bedY:c.bedY,kg:c.kg,heatJ:c.heatJ,level:c.level,iceM:c.iceM,
        stressPa:c.stressPa,loadN:c.loadN,vaporKg:c.vaporKg,broken:c.broken,flooded:c.flooded,velocity:c.viewVelocity,
        displacedM3:c.displacedM3,temperatureC:columnTemp(c)}))}
  }
}
