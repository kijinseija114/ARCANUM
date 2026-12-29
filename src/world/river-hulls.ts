import type { MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import { comparePosition, DT, isField, type Body } from './arena'
import { dryContact, hull, hullShape, wettedArea, type HullShape } from './buoyancy'
import { displacedWork } from './column-head'
import { flashBudget } from './water-heat'
import type { ContactVolume } from './river-impact'
import type { Landing } from './freight'
import type { WaterMark } from './frontier'
import { column, sharedColumn, kernel, rollDrag, support, type Footprints, type Patch } from './river-pressure'
import { minus, norm, plus, scale } from './dynamics'
import type { EnergyLedger } from './energy'
import { boundedExchange, phase } from './enthalpy'
import { contactInv } from './floe-impact'
import type { OutdoorAir } from './outdoor-air'
import type { OutdoorGrid } from './outdoor-grid'
import type { Overland } from './overland'

const RHO=1000,G=9.81
type Occupancy={i:number;volume:number;moment:number}[]
interface Projection {
  // A sample of an existing surface must not displace it again.
  displace?: boolean
  ignore?: Occupancy
  mark?: WaterMark
  group?: Footprints
  joint?: Float64Array
}

// One square metre per hydraulic column. A submerged hull replaces a
// volume of liquid, never a mass of liquid. Store its vertical moment as
// well, otherwise submerging a body would not cost gravitational work.
export class RiverHulls {
  readonly displaced:Float64Array
  readonly moment:Float64Array
  private touched=new Set<number>()
  private occupied=new Map<Body,Occupancy>()
  get columns():ReadonlySet<number>{return this.touched}
  constructor(private g:OutdoorGrid,private water:Overland,
    private x:Float64Array,private z:Float64Array){
    this.displaced=new Float64Array(g.count)
    this.moment=new Float64Array(g.count)
    g.frontier.solidColumn=this.displaced
    g.frontier.solidMoment=this.moment
  }

  // Before combustion the previous displacement is still in the water
  // surface. During the force solve the old displacement has been cleared
  // and the new one must be included exactly once.
  private immersion<H extends HullShape>(h:H,p:Vec3,projection:Projection={}){
    const {displace=true,ignore,mark,group,joint}=projection
    const {g,water:w}=this
    const i=g.at(p.x,p.z)
    if(i<0||g.channel[i])return
    const bed=g.ground(p.x,p.z)
    if(p.y<bed-.01)return

    // Interpolate between adjacent *connected* wet columns. A dry
    // bank or a wall cannot pull a load on the other side of it.
    const patch:Patch[]=[]
    const first=vec3(0,0,0)
    let sum=0,head=0,area=0,firstX=0,firstZ=0
    const span=(axis:'x'|'z')=>h.sphere?h.radius:Math.abs(h.axes[0][axis])*h.half.x+
      Math.abs(h.axes[1][axis])*h.half.y+Math.abs(h.axes[2][axis])*h.half.z
    // The full axis-aligned bounding box of a turning crate grows
    // despite its volume being constant. Match the second moment of
    // the projected volume to a uniform strip instead (variance r²/3).
    // A cube then has no spurious change of head for a small rotation.
    const strip=(axis:'x'|'z')=>h.sphere?h.radius:
      Math.sqrt(h.half.x**2+(h.half.y**2-h.half.x**2)*h.axes[1][axis]**2)
    const rows=kernel(p.z,g.radius,strip('z')),cols=kernel(p.x,g.radius,strip('x'))
    for(const {x:z,w:wz,d:bz,m:mz} of rows)for(const {x,w:wx,d:bx,m:mx} of cols){
      const j=g.at(x,z)
      if(j<0||g.channel[j]||(mark??w).kg[j]<.2)continue
      const weight=wx*wz
      const stage=mark?g.bed[j]+mark.kg[j]/RHO+mark.displaced[j]:w.stage(j)
      const free=stage-(ignore?.find(c=>c.i===j)?.volume??0)
      if(free<=bed||free<g.ground(.5*(x+p.x),.5*(z+p.z)))continue
      const ray=Math.max(bed,Math.min(free,p.y))
      if(g.fixedGeometry.blocked(vec3(p.x,ray,p.z),vec3(x,ray,z),true))continue
      if(group){
        const s={h,y:p.y,max:weight*h.volume}
        const all=group.get(j)
        if(all)all.push(s)
        else group.set(j,[s])
      }
      const rise=joint?.[j]??0
      if(free+rise<p.y-h.radius)continue
      const sub=column(h,free+rise-p.y,displace?weight*h.volume:0)
      const fraction=weight*sub.fraction
      if(fraction<1e-12)continue
      const skin=weight*wettedArea(h,sub.level),level=p.y+sub.level
      patch.push({i:j,dx:bx*wz,dz:bz*wx,share:weight,level,volume:fraction*h.volume,
        arm:sub.arm,area:skin,weight:fraction})
      first.x+=fraction*sub.arm.x
      first.y+=fraction*sub.arm.y
      first.z+=fraction*sub.arm.z
      firstX+=mx*wz*sub.fraction
      firstZ+=mz*wx*sub.fraction
      head+=fraction*level
      sum+=fraction
      area+=skin
    }
    if(sum<1e-10)return
    for(const c of patch)c.weight/=sum
    const arm=scale(first,1/sum),fraction=Math.min(1,sum)
    // The footprint shifts the centres of drag and exposed skin.
    // Keep both centroids inside the bounds, even for a tiny dry cap.
    // Hydrostatic torque instead follows the moment of the clipped
    // volume in each column. A second lever from the interpolation
    // kernel would supply work absent from the column potential.
    const cap=Math.min(1,(1-fraction)/fraction)
    const bound=(q:number,axis:'x'|'z')=>{
      const r=cap*span(axis)
      return Math.max(-r,Math.min(r,q))
    }
    const skin=vec3(bound(arm.x+firstX/sum,'x'),arm.y,bound(arm.z+firstZ/sum,'z'))
    return {h,level:head/sum,patch,fraction,arm,area,skin}
  }

  exposure(b:Body){
    const p=this.immersion(hull(b,b.position),b.position,{displace:false})
    if(p)return dryContact(p.h,p.level-b.position.y,{fraction:p.fraction,arm:p.skin},p.area)
  }

  // The change in the very same column potential used by the water
  // solver. Remove this hull's OLD exclusion when projecting an exit.
  // A second hull in the same cell still contributes to the waterline.
  private exclusionWork(h:HullShape,p:Vec3,ignore?:Occupancy,mark?:WaterMark,footprint?:ContactVolume[]){
    const wet=this.immersion(h,p,{ignore,mark})
    if(!wet)return 0
    const w=mark??this.water,g=this.g
    const {displaced,moment}=mark??this
    let q=0
    for(const {i,volume:v,arm} of wet.patch){
      footprint?.push({i,volume:v})
      const old=ignore?.find(c=>c.i===i)
      const d=displaced[i]-(old?.volume??0),m=moment[i]-(old?.moment??0)
      q+=displacedWork(g.bed[i],w.kg[i],w.sediment[i],d+v,m+v*(p.y+arm.y))-
         displacedWork(g.bed[i],w.kg[i],w.sediment[i],d,m)
    }
    return q
  }

  leaving(b:Body){
    // Continue the final wet column to the plane of the boundary. The
    // vertical pose already includes gravity and this tick's pressure work.
    const half=this.g.radius-1e-6,p=b.position
    const clamp=(x:number)=>Math.max(-half,Math.min(half,x))
    return this.exclusionWork(hull(b,p),vec3(clamp(p.x),p.y,clamp(p.z)),this.occupied.get(b))
  }

  entering(p:Landing,mark?:WaterMark,footprint?:ContactVolume[]){
    return this.exclusionWork(hullShape(p,p.rotation),p.position,undefined,mark,footprint)
  }

  // Pressure acts over the next rigid step. At a fast front a crate
  // already travels several centimetres in that time. Evaluate the
  // horizontal pressure gradient at mid-travel, with the old exclusion
  // removed, instead of letting the uphill lip keep pushing from behind.
  private pressure(h:ReturnType<typeof hull>,patch:Patch[],arm:Vec3){
    const b=h.b,p=b.position,r=b.rigid,w=this.water
    const slurry=(i:number)=>w.kg[i]?1+Math.min(.38,w.sediment[i]/w.kg[i]):0
    const weight=(q:Patch[])=>q.reduce((s,c)=>s+RHO*G*c.volume*slurry(c.i),0)
    const lift=weight(patch),v=r.linvel(),half=this.g.radius-1e-6
    const clip=(q:number)=>Math.max(-half,Math.min(half,q))
    const center=vec3(clip(p.x+.5*DT*v.x),p.y,clip(p.z+.5*DT*v.z))
    const moving=Math.abs(v.x)+Math.abs(v.z)>.01
    const prior=this.occupied.get(b)
    const halfWay=moving?this.immersion(h,center,{ignore:prior}):{patch,arm}
    if(!halfWay){b.riverLoad=undefined;return lift}
    const at=h.sphere?p:plus(p,halfWay.arm),offset=minus(at,r.worldCom())
    const gravity=G*r.gravityScale()
    const force=support(h,halfWay.patch,p.y,r.velocityAtPoint(at).y,gravity,b.mass,weight(halfWay.patch))
    const dy=.5*DT*(v.y+.25*DT*(force/b.mass-gravity))
    if(Math.abs(dy)>.0001)center.y+=dy
    const mid=center.y===p.y?halfWay.patch:this.immersion(h,center,{ignore:prior})?.patch
    let fx=0,fz=0
    if(mid)for(const c of mid){
      const q=slurry(c.i)*RHO*G*c.volume/c.share*(c.level-center.y-c.arm.y)
      fx-=q*c.dx
      fz-=q*c.dz
    }
    b.riverLoad={force:vec3(fx,force,fz),rotation:r.rotation(),
      torque:h.sphere?vec3(0,0,0):vec3(-offset.z*force,0,offset.x*force)}
    return lift
  }

  // At spawn and on receipt there is no previous local force evaluation.
  // Apply the first buoyant force before the first free-fall integration.
  occupy(b:Body){
    const wet=this.immersion(hull(b,b.position),b.position)
    b.riverLoad=undefined
    if(!wet)return
    this.mark(b,wet.patch)
    this.pressure(wet.h,wet.patch,wet.arm)
  }

  private mark(b:Body,patch:Patch[]){
    const prior:Occupancy=[]
    for(const c of patch){
      const {i,volume}=c,moment=volume*(b.position.y+c.arm.y)
      this.touched.add(i)
      this.displaced[i]+=volume
      this.moment[i]+=moment
      prior.push({i,volume,moment})
    }
    this.occupied.set(b,prior)
  }

  private clear(){
    for(const i of this.touched)this.displaced[i]=this.moment[i]=0
    this.touched.clear()
    this.occupied.clear()
  }

  // Recompute the free surface at fixed hull poses. This geometric
  // operation changes no body speeds or temperatures. It is needed on
  // BOTH sides of a finite volume update, including a sudden wet front.
  private joint?:Float64Array
  layout(bodies:Iterable<Body>,prime=false){
    this.clear()
    const hulls:ReturnType<typeof hull>[]=[]
    for(const b of bodies){
      if(!b.dynamic||b.flowing||b.liquid||b.role==='focus'||isField(b.shape)||b.material==='Plasma')continue
      if(prime)b.riverLoad=undefined
      hulls.push(hull(b,b.position))
    }
    // When two hulls share a donor, the second impulse sees water
    // already slowed by the first. Sweep in spatial order so rebuilding
    // a region or receiving the loads in reverse cannot change it.
    if(hulls.length>1)hulls.sort((a,b)=>comparePosition(a.b,b.b))
    const group:Footprints|undefined=hulls.length>1?new Map():undefined
    const contacts=[]
    for(const h of hulls){
      const wet=this.immersion(h,h.b.position,{group})
      if(wet)contacts.push(wet)
    }
    if(group&&contacts.length){
      let shared=false
      for(const slices of group.values())if(slices.length>1){shared=true;break}
      if(shared){
        const joint=this.joint??=new Float64Array(this.g.count)
        for(const [i,slices] of group)joint[i]=sharedColumn(this.water.stage(i),slices)
        contacts.length=0
        for(const h of hulls){
          const wet=this.immersion(h,h.b.position,{displace:false,joint})
          if(wet)contacts.push(wet)
        }
      }
    }
    for(const wet of contacts)this.mark(wet.h.b,wet.patch)
    if(prime)for(const wet of contacts)this.pressure(wet.h,wet.patch,wet.arm)
    return contacts
  }

  step(contacts:ReturnType<RiverHulls['layout']>,air:OutdoorAir,m:MatterStats,ledger:EnergyLedger){
    const w=this.water
    for(const wet of contacts){
      const {h,level,patch,fraction,arm}=wet
      const b=h.b,p=b.position
      let inverseKg=0,ux=0,uz=0
      for(const c of patch){
        const j=c.i
        const s=c.weight
        inverseKg+=s*s/w.kg[j]
        ux+=s*this.x[j]
        uz+=s*this.z[j]
      }
      b.displacedM3=(b.displacedM3??0)+fraction*h.volume
      const area=(h.sphere?Math.PI:4)*h.half.x**2*Math.min(1,2*fraction)
      const r=b.rigid,at=h.sphere?p:plus(p,wet.skin),offset=minus(at,r.worldCom())
      const slip=minus(vec3(ux,0,uz),r.velocityAtPoint(at)),speed=norm(slip)
      const wake=b.riverContact={level,slip,dragJ:0,vaporKg:0}
      if(speed>1e-5){
        const axis=scale(slip,1/speed)
        const inverse=contactInv(b,offset,axis)+(axis.x**2+axis.z**2)*inverseKg
        // Near the waterline a floating box presents a shallow strip
        // to a horizontal current but its whole bottom to heave.
        const frontal=h.sphere?area:area+(4*h.half.x**2*Math.min(1,8*fraction)-area)*axis.y**2
        const drag=.5*RHO*.87*frontal*speed*DT
        const impulse=drag*speed/(1+drag*inverse)
        const j=scale(axis,impulse)
        r.applyImpulseAtPoint(j,at,true)
        // A depth-averaged column transfers the vertical reaction to
        // the bed. Return both horizontal components to the actual donors.
        for(const c of patch){
          this.x[c.i]-=c.weight*j.x/w.kg[c.i]
          this.z[c.i]-=c.weight*j.z/w.kg[c.i]
        }
        wake.dragJ=impulse*(speed-.5*impulse*inverse)
      }
      wake.dragJ+=rollDrag(h,wet.area,slip.y)
      if(wake.dragJ>0){
        let heated=0
        for(const c of patch){
          heated+=w.dissipate(c.i,Math.min(wake.dragJ-heated,c.weight*wake.dragJ),m,air,wake)
        }
        ledger.recordLoss('waterDragJ',Math.max(0,wake.dragJ-heated))
      }
      b.buoyancyN=(b.buoyancyN??0)+this.pressure(h,patch,arm)
      // Heat exchange follows the actual skin below the waterline. Drag
      // above uses the much smaller projection normal to the current.
      for(const {i:j,area:skin} of patch){
        const t=w.temperature(j),diff=phase(b).temperatureC-t
        if(Math.abs(diff)<1e-7)continue
        const sign=Math.sign(diff)
        const q=boundedExchange(Math.abs(diff)*1800*skin*DT,joules=>
          sign*(phase(b,b.heat-sign*joules).temperatureC-w.temperature(j,sign*joules))>=0)
        // Split the finite interfacial flux at the boiling plateau.
        // Only the part driven by residual superheat can flash a film.
        const flash=sign>0&&t+diff>100?flashBudget(q,t+diff,phase(b,b.heat-q).temperatureC,t):0
        const accepted=sign<0?-w.release(j,q,0):w.absorb(j,Math.min(q,b.heat),m,
          (k,kg,stats,work)=>{
            wake.vaporKg+=kg
            air.spray(k,w.depth(k),kg,stats,work)
          },flash)
        b.heat-=accepted
        m.contactJ+=Math.abs(accepted)
      }
    }
  }
}
