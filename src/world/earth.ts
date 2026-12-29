import { soilOffset, type EarthFrame } from '../contracts/outdoors'
import type { Vec3 } from '../contracts/values'
import type { FieldOptions } from './field'
import type { OutdoorGrid } from './outdoor-grid'
import {EROSION_FRACTION} from './flood'
import { SATURATION_WEAKENING, SOIL_CAPACITY, type Overland } from './overland'

// A shallow till cut, with its spoil divided between the two shoulders.
// The signed weights sum to zero. No matter is summoned or erased.
// Soil height is integrated on the same columns as surface water. The
// triangle centres are interpolated onto the 0.5 m Rapier mesh on commit.
const G=9.81
const profiles={
  loam:{rho:1450,resistance:36000,cut:.32,bank:.24,repose:.64},
  sand:{rho:1600,resistance:21400,cut:.27,bank:.21,repose:.54},
}

export class SoilBlocked extends Error {}

export class Earthworks {
  private readonly rest:Float32Array
  private readonly original:Float64Array
  private readonly locked:Uint8Array
  private readonly material:typeof profiles.loam
  private value:EarthFrame
  get frame(){return this.value}
  constructor(private readonly field:FieldOptions,private readonly g:OutdoorGrid,private readonly water:Overland){
    this.rest=field.elevation!.slice()
    this.original=g.bed.slice()
    this.material=profiles[field.outdoors!.soil!]
    this.locked=new Uint8Array(g.count)
    water.earth=this
    for(const i of field.outdoors?.paving??[])this.locked[i]=1
    for(let i=0;i<g.count;i++){
      const x=g.x[i],z=g.z[i]
      // Keep surveyed water-column beds and the outer mesh ring fixed.
      if(Math.max(Math.abs(x),Math.abs(z))>=g.radius-1||
        field.basins?.some(b=>Math.abs(x-b.center.x)<b.dx*b.nx/2+1&&Math.abs(z-b.center.z)<b.dx*b.nz/2+1)||
        field.obstacles.some(b=>{
          const dx=x-b.x,dz=z-b.z,c=Math.cos(b.yaw??0),s=Math.sin(b.yaw??0)
          return (b.base??0)<g.bed[i]+.2&&Math.abs(dx*c-dz*s)<b.halfX+.63&&Math.abs(dx*s+dz*c)<b.halfZ+.63
        }))this.locked[i]=1
    }
    const flat=Object.freeze(Array<number>(g.count).fill(0))
    this.value=Object.freeze({heights:flat,disturbed:flat,radius:g.radius,bulkDensityKgM3:this.material.rho,
      movedKg:0,mechanicalJ:0,paved:Object.freeze(Array.from(this.locked))})
  }
  restore(){this.field.elevation!.set(this.rest)}

  private duration=0
  private readonly forcing=new Map<number,{toe:number;peak:number;work:number;hit:number}>()
  // Work held for sediment pickup belongs to the bed until the next
  // terrain solve. It is never delivered twice as heat and lifting work.
  private budget={reservedJ:0,heldJ:0,spentJ:0,releasedJ:0}
  get erosionWork(){return {...this.budget}}
  get mechanicalJ(){return this.value.mechanicalJ+this.budget.heldJ}
  private readonly mobile=new Map<number,number>()
  private removed=0
  private added=0

  // Integrate the short-lived impact of the wave over a morphodynamic
  // interval. A still pool, even a deep one, has no erosive power.
  entrain(i:number,toe:number,tau:number,joules:number,dt:number){
    if(tau<.5&&this.water.sediment[i]<1e-10)return 0
    const pulse=this.forcing.get(i)??{toe:-1,peak:0,work:0,hit:0}
    pulse.peak=Math.max(pulse.peak,tau)
    // A paved approach can lift a soft bank, but a paved reach with
    // no erodible toe has no reason to retain an erosion budget.
    const held=tau>=.5&&(this.resistance(i)||this.resistance(toe))?joules*EROSION_FRACTION:0
    pulse.work+=held
    this.budget.reservedJ+=held
    this.budget.heldJ+=held
    if(toe>=0&&tau*dt>pulse.hit){pulse.toe=toe;pulse.hit=tau*dt}
    this.forcing.set(i,pulse)
    return held
  }

  private change(i:number,kg:number){
    if(!kg)return
    this.mobile.set(i,(this.mobile.get(i)??0)+kg)
  }
  private displacement(i:number){
    return this.value.heights[i]+(this.mobile.get(i)??0)/this.material.rho
  }
  private remove(i:number,wanted:number){
    if(i<0||this.locked[i]||this.g.channel[i])return 0
    const depth=this.field.outdoors!.soil==='sand'?.63:.84
    const kg=Math.min(wanted,Math.max(0,depth+this.displacement(i))*this.material.rho)
    this.change(i,-kg)
    return kg
  }

  // Roots reinforce a bank even after the tops have burned. Digging or
  // severe scour can pull the remaining mat away. Wet loam softens.
  resistance(i:number){
    if(i<0||i>=this.g.count||this.locked[i]||this.g.channel[i])return 0
    const f=this.water.vegetation?.[i]
    const roots=f?7*f.initialKg*f.exposed*(.68+.32*f.fuelFraction):0
    const loose=Math.min(1,this.value.disturbed[i]*9)
    const dry=this.field.outdoors!.soil==='sand'?2.6:6.2
    return (dry+roots)*(1-.31*this.water.soil[i]/SOIL_CAPACITY)*(1-.34*loose)
  }

  // Exchange mass between a finite soil bed and one water column. The
  // excess-shear closure is bounded independently by carrying capacity,
  // remaining soil and kinetic work. Retained pore water is not sediment.
  private exchange(i:number,toe:number,tau:number,work:number,t:number){
    const {water:w,material:p}=this
    const sand=this.field.outdoors!.soil==='sand'
    const mass=w.kg[i],load=w.sediment[i],depth=mass*.001
    const resistance=this.resistance(i)
    // A jet can scour a soft toe even from a paved approach.
    const threshold=toe<0?resistance:this.resistance(toe)||resistance
    const excess=threshold?Math.max(0,tau-threshold):0
    // A bed-load stream and a stagnating jet have different carrying
    // capacities. Vortices at the foot of a pier suspend additional
    // grains. When the stream spreads out they settle in the lee.
    const pickup=excess*(sand?.0017:.00072)*(toe>=0?3:1)
    const capacity=mass*.38*(1-Math.exp(-pickup/.38))
    if(load>capacity){
      if(this.locked[i]||this.g.channel[i])return
      const settle=1-Math.exp(-(sand?.125:.081)*t/Math.max(.001,depth))
      const amount=depth<.0005?load:(load-capacity)*settle
      const kg=Math.min(amount,Math.max(0,(.58-this.displacement(i))*p.rho))
      if(kg<.0001&&mass>.01)return
      w.sediment[i]-=kg
      this.added+=kg
      this.change(i,kg)
      return
    }
    if(!excess||work<=0||mass<.25)return
    const unit=(sand?1.45:2.25)+G*(depth*.5+.022)
    const limit=work/unit
    const kg=Math.min(capacity-load,t*excess*(sand?2.1:1.34),limit)
    if(kg<.0003)return
    // The jet can scour an adjacent bank even if that face is still
    // structurally impassable. Moving grains uphill costs potential work.
    const point=toe>=0?.68*kg:0
    const climb=point?G*Math.max(0,this.g.bed[i]-this.g.bed[toe]):0
    const under=point?this.remove(toe,Math.min(point/(1+climb/2),work/(unit+climb))):0
    const remaining=Math.max(0,work-under*(unit+climb))
    const taken=under+this.remove(i,Math.min(kg-under,remaining/unit))
    w.sediment[i]+=taken
    this.removed+=taken
    return Math.min(work,taken*unit+under*climb)
  }

  // Gravity slumps a newly exposed bank. Relax only slopes made worse
  // by the current displacement. Existing cliffs and foundations are
  // never flattened as a side effect of a distant discharge.
  private slump(){
    const {g,material:p}=this
    for(let pass=0;pass<5;pass++){
      const seen=new Set<number>()
      for(const i of [...this.mobile.keys()]){
        for(const j of [i-1,i+1,i-g.n,i+g.n]){
          if(this.locked[j]||seen.has(j))continue
          const base=this.original[i]-this.original[j]
          const delta=base+this.displacement(i)-this.displacement(j)
          const rest=Math.max(Math.abs(base),p.repose*(1-.19*Math.min(1,(this.water.soil[i]+this.water.soil[j])/SOIL_CAPACITY)))
          if(Math.abs(delta)<=rest+.0001)continue
          const kg=.43*p.rho*(Math.abs(delta)-rest)*Math.sign(delta)
          this.change(i,-kg)
          this.change(j,kg)
          this.removed+=Math.abs(kg)
          this.added+=Math.abs(kg)
        }
        seen.add(i)
      }
    }
  }

  settle(dt:number){
    if(!this.forcing.size){this.duration=0;return}
    this.duration+=dt
    if(this.duration<.199)return
    const {g,value,material:p}=this
    for(const [i,f] of this.forcing){
      const spent=this.exchange(i,f.toe,f.peak,f.work,this.duration)??0
      const released=f.work-spent
      this.budget.spentJ+=spent
      this.budget.releasedJ+=released
      if(released>0)this.water.releaseBedWork(i,released)
    }
    this.budget.heldJ=0
    this.forcing.clear()
    this.duration=0
    if(!this.mobile.size)return
    this.slump()
    const heights=value.heights.slice(),disturbed=value.disturbed.slice()
    let mechanicalJ=value.mechanicalJ
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
    for(const [i,kg] of this.mobile){
      const d=kg/p.rho
      mechanicalJ+=G*kg*(g.bed[i]+.5*d)
      heights[i]+=d
      disturbed[i]+=Math.abs(d)
      g.bed[i]=this.original[i]+heights[i]
      x0=Math.min(x0,g.x[i])
      x1=Math.max(x1,g.x[i])
      z0=Math.min(z0,g.z[i])
      z1=Math.max(z1,g.z[i])
    }
    this.mobile.clear()
    this.value=Object.freeze({...value,heights:Object.freeze(heights),disturbed:Object.freeze(disturbed),
      erodedKg:(value.erodedKg??0)+this.removed,depositedKg:(value.depositedKg??0)+this.added,
      movedKg:value.movedKg+this.removed+this.added,mechanicalJ})
    this.removed=this.added=0
    this.resample(x0,x1,z0,z1)
    return {x0,x1,z0,z1}
  }

  private resample(x0=-44,x1=44,z0=-44,z1=44){
    const terrain=this.field.elevation!
    for(let u=Math.max(0,2*(44+x0));u<=Math.min(180,2*(46+x1));u++)
      for(let v=Math.max(0,2*(44+z0));v<=Math.min(180,2*(46+z1));v++){
        const k=u*181+v
        terrain[k]=this.rest[k]+soilOffset(this.value,u*.5-45,v*.5-45)
      }
  }

  cut(point:Vec3,axis:Vec3,budget:number,commit:boolean){
    const {g,material:p,water,value}=this
    const i=g.at(point.x,point.z)
    if(i<0||this.locked[i]||Math.hypot(axis.x,axis.z)<1e-6)throw new SoilBlocked('请选择松软的地面和开沟方向')
    // Select the closest of eight terrain axes. Each section conserves
    // its own mass, including when truncated by a masonry foundation.
    const angle=Math.round(Math.atan2(axis.z,axis.x)*4/Math.PI)*Math.PI/4
    const dx=Math.round(Math.cos(angle)),dz=Math.round(Math.sin(angle))
    const pattern=new Map<number,number>()
    const put=(k:number,v:number)=>pattern.set(k,(pattern.get(k)??0)+v)
    for(const t of [0,-1,1]){
      const x=g.x[i]+dx*t,z=g.z[i]+dz*t,j=g.at(x,z)
      if(j<0||this.locked[j])continue
      const banks=[g.at(x+dz,z-dx),g.at(x-dz,z+dx)].filter(k=>k>=0&&!this.locked[k]&&!g.canopy[k])
      if(!banks.length)continue
      const weight=t?.61:1
      put(j,-weight)
      for(const k of banks)put(k,weight/banks.length)
    }
    if(!pattern.has(i))throw new SoilBlocked('沟沿两侧没有地方堆土')
    let bound=.24,volume=0,gravity=0,curvature=0,shear=0,lift=0
    const tiles=new Set<number>()
    for(const [j,w] of pattern){
      const a=value.heights[j],h=g.bed[j]
      bound=Math.min(bound,w>0?(p.bank-a)/w:(-p.cut-a)/w)
      tiles.add(j)
      tiles.add(j-1)
      tiles.add(j-g.n)
      tiles.add(j-g.n-1)
      gravity+=G*p.rho*w*h
      curvature+=G*p.rho*.5*w*w
      lift+=G*(water.kg[j]+water.soil[j]+water.sediment[j])*w
      if(w<0){
        volume-=w
        shear-=w*p.resistance*(1-SATURATION_WEAKENING*Math.min(1,water.soil[j]/SOIL_CAPACITY))
      }
    }
    // Both triangles of every affected metre, including the neighbours
    // outside the cut. Checking each axis separately permits an unstable
    // diagonal bank, and misses a high, unmodified lip above a dug end.
    // Solve |grad h + t grad w|² <= tan²(repose) for the common stroke.
    const slope=(a:number,b:number,c:number)=>{
      const x=g.bed[b]-g.bed[a],z=g.bed[c]-g.bed[a],w=pattern.get(a)??0
      const u=(pattern.get(b)??0)-w,v=(pattern.get(c)??0)-w
      const square=u*u+v*v
      if(!square)return
      const dot=x*u+z*v
      // A pre-existing cliff can be eased but cannot be made steeper.
      const room=Math.max(0,p.repose**2-x*x-z*z)
      if(bound*(2*dot+bound*square)>room)
        bound=Math.min(bound,(Math.sqrt(dot*dot+square*room)-dot)/square)
    }
    for(const k of tiles){
      slope(k,k+1,k+g.n)
      slope(k+g.n+1,k+g.n,k+1)
    }
    const cost=(t:number)=>t*(shear+gravity+lift+t*curvature)
    if(cost(bound)>budget){
      let lo=0
      for(let k=0;k<28;k++){
        const mid=(lo+bound)*.5
        if(cost(mid)<=budget)lo=mid
        else bound=mid
      }
      bound=lo
    }
    if(bound<.0001)throw new SoilBlocked('坡面已接近稳定极限')
    const kg=bound*volume*p.rho,work=cost(bound),loss=bound*shear
    if(commit){
      const heights=value.heights.slice(),disturbed=value.disturbed.slice()
      for(const [j,w] of pattern){
        heights[j]+=bound*w
        disturbed[j]+=Math.abs(bound*w)
        g.bed[j]=this.original[j]+heights[j]
      }
      this.value=Object.freeze({...value,radius:g.radius,heights:Object.freeze(heights),disturbed:Object.freeze(disturbed),
        movedKg:value.movedKg+kg,mechanicalJ:value.mechanicalJ+bound*(gravity+bound*curvature)})
      this.resample()
    }
    const samples=commit?[]:Array.from(pattern,([j,w])=>({j,w})).filter(a=>a.w<0).map(a=>a.j)
    return {kg,work,loss,samples}
  }
}
