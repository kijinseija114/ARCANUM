import type { MatterStats } from '../contracts/materials'
import { WATER_LATENT_VAPOR_J_KG } from '../contracts/materials'
import type { MemberSpec, RunoffFrame } from '../contracts/outdoors'
import type { Floodplain } from './basin'
import {flowDrive} from './flow-drive'
import {Flood} from './flood'
import type {ContactVolume} from './river-impact'
import {RiverHulls} from './river-hulls'
import type {OutdoorAir} from './outdoor-air'
import type {Body} from './arena'
import type {Landing} from './freight'
import type {TiltedBox} from './member-shape'
import type {FieldCharacter} from './field'
import type {EnergyLedger} from './energy'
import {vec3, type Vec3} from '../contracts/values'
import {minus} from './dynamics'
import {contactInv} from './floe-impact'
import type {Earthworks} from './earth'
import type {FuelElement} from './wildfire'
import type {WaterLoad,Side} from './frontier'
import {WaterInlet} from './inflow'
import {WetSoot} from './wet-soot'
import {displacedWork,exclusion,liftHead} from './column-head'
import type { OutdoorGrid } from './outdoor-grid'
import { liquidHeat } from './water-heat'

const ICE=liquidHeat(1,0),BOILING=liquidHeat(1,100), VAPOR=BOILING+WATER_LATENT_VAPOR_J_KG
const density=1000
export const SOIL_CAPACITY=1.75, SATURATION_WEAKENING=.23
export function ventSteam(m:MatterStats,kg:number){
  m.evaporatedKg+=kg
  m.escapedSteamKg+=kg
  m.vaporJ+=kg*WATER_LATENT_VAPOR_J_KG
  m.ambientJ+=kg*VAPOR
}

// One square metre per column. Surface water is mobile, root-zone water
// stays in its pores. Exchange heat against BOTH reservoirs before boiling.
export class Overland implements Floodplain {
  readonly kg:Float64Array
  readonly soil:Float64Array
  readonly heat:Float64Array
  private readonly dx:Float64Array
  private readonly dz:Float64Array
  private readonly dm:Float64Array
  private readonly dq:Float64Array
  private readonly wet=new Set<number>()
  readonly sediment:Float64Array
  readonly shear:Float64Array
  private readonly paved:Uint8Array
  earth?:Earthworks
  vegetation?:readonly (FuelElement|undefined)[]
  // Submerged stems add form drag, not bed shear. The projected area
  // diminishes as flexible stalks flatten or lose exposed dry mass.
  stemDrag(i:number,depth:number,speed:number){
    const f=this.vegetation?.[i]
    if(!f?.fuelKg||!f.exposed)return 0
    const wet=Math.min(depth,2*f.half.y*f.exposed)
    const area=f.fuelKg*wet*f.exposed
    return .5*area/(1+1.85*speed*speed)
  }
  private wave?:Flood
  private hulls?:RiverHulls
  sedimentOutKg=0
  carriedJ=0
  transferredJ=0
  mixingJ=0
  outKg=0
  percolatedKg=0
  evaporated=0
  vaporWorkJ=0
  soot?:WetSoot
  collectSoot(i:number,kg:number){
    if(kg>0)(this.soot??=new WetSoot(this.grid.count)).kg[i]+=kg
  }
  constructor(private readonly grid:OutdoorGrid){
    const make=()=>new Float64Array(grid.count)
    this.kg=make()
    grid.frontier.waterColumn=this.kg
    this.soil=make()
    this.heat=make()
    this.dx=make()
    this.dz=make()
    this.dm=make()
    this.dq=make()
    this.sediment=make()
    grid.frontier.sedimentColumn=this.sediment
    this.shear=make()
    this.paved=new Uint8Array(grid.count)
  }

  get present(){return this.wet.size>0}

  // The reservoir has a level free surface, not a source term. The water
  // here is all the water a downstream flood can receive from it.
  initialize(spec:import('../contracts/outdoors').OutdoorSpec){
    for(const i of spec.paving??[])this.paved[i]=1
    for(const p of spec.pools??[])for(let x=p.x0;x<p.x1;x++)for(let z=p.z0;z<p.z1;z++){
      const i=this.grid.at(x,z)
      const depth=p.levelM-this.grid.bed[i]
      if(depth<=0)continue
      if(depth>3||this.grid.channel[i])throw new RangeError('地表蓄水过深或水床被占用')
      this.receive(x,z,depth*density,liquidHeat(depth*density,p.temperatureC))
    }
  }

  arrive(i:number,side:Side,parcel:WaterLoad){
    return this.mix(i,new WaterInlet().add(side,parcel))
  }
  mix(i:number,inlet:WaterInlet){
    return this.deposit(i,inlet)(0)
  }

  // First add the water on every incoming face. Re-project the SAME
  // submerged hull against that joint surface before limiting any of
  // the incoming velocities. A rising front does additional pressure
  // work even when the boat itself has not moved.
  arriveTogether(river:Map<number,WaterInlet>,bodies:ReadonlyMap<number,Body>|undefined,
    warm?:(i:number,q:number)=>number){
    const finish=new Map<number,(lift:number)=>number>()
    for(const [i,inlet] of river)finish.set(i,this.deposit(i,inlet))
    const pressure=new Map<number,number>()
    if(this.wave&&bodies?.size){
      // Compare with the fixed-displacement potential already included
      // in deposit(). Group overlapping footprints so an inlet can only
      // pay for work on a hydraulically connected hull.
      const change=new Map<number,number>()
      if(this.hulls)for(const i of this.hulls.columns)change.set(i,-this.displacedJ(i))
      const contacts=this.layout(bodies.values(),true)??[]
      const groups=new Map<number,Set<number>>()
      for(const {patch} of contacts){
        const group=new Set<number>()
        for(const {i} of patch){
          const old=groups.get(i)
          if(old&&old!==group)for(const k of old)group.add(k)
          group.add(i)
        }
        for(const i of group)groups.set(i,group)
      }
      for(const group of new Set(groups.values())){
        let kg=0,joules=0
        for(const i of group){
          kg+=river.get(i)?.kg??0
          joules+=this.displacedJ(i)+(change.get(i)??0)
        }
        if(kg&&joules)for(const i of group){
          const inlet=river.get(i)
          if(inlet)pressure.set(i,joules*inlet.kg/kg)
        }
      }
    }
    let lost=0
    for(const [i,end] of finish){
      const q=end(pressure.get(i)??0)
      lost+=q-(warm?.(i,q)??0)
    }
    return lost
  }

  private deposit(i:number,inlet:WaterInlet){
    const {kg,heatJ,sediment,mechanicalJ,px,pz}=inlet
    const old=this.kg[i],total=old+kg,solid=this.sediment[i]
    const u=this.wave?this.dx[i]:0,v=this.wave?this.dz[i]:0
    this.receive(this.grid.x[i],this.grid.z[i],kg,heatJ)
    this.sediment[i]+=sediment
    this.collectSoot(i,inlet.sootKg)
    if(!this.wave&&inlet.inertial)this.wave=new Flood(this.grid,this,this.wet,this.dx,this.dz)
    // Integrate the change in potential of BOTH inventories. An inlet
    // must first lift the resident grains and water. Its pressure impulse
    // can spend only the remaining head, including the old kinetic store.
    const lift=9.81*kg*liftHead(this.grid.bed[i],old,solid,kg,sediment/kg,this.displacement(i),this.excluded(i))
    const available=mechanicalJ+.5*old*(u*u+v*v)-lift
    return (pressureJ:number)=>{
      const head=available-pressureJ
      let loss=head
      if(this.wave){
        const x=(old*u+px)/total
        const z=(old*v+pz)/total
        const demand=.5*total*(x*x+z*z)
        const k=demand>head&&demand>0?Math.sqrt(Math.max(0,head)/demand):1
        this.dx[i]=x*k
        this.dz[i]=z*k
        loss-=demand*k*k
      }
      this.mixingJ+=Math.max(0,loss)
      return Math.max(0,loss)
    }
  }

  // Integrate hydrostatic pressure on opposing vertical strips of an
  // upright member. Sampling beyond both faces avoids a force from a
  // water column rasterised on the centreline of the wall itself.
  pressureOn(p:MemberSpec){
    const {half:h,center:a}=p,c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const foot=a.y-h.y,bottom=foot+(p.clearance??0),top=a.y+h.y
    let x=0,z=0,wet=0,count=0
    const strip=(nx:number,nz:number,depth:number,span:number)=>{
      const n=Math.ceil(span*2)
      for(let j=0;j<n;j++){
        const t=span*((2*j+1)/n-1)
        for(const side of [-1,1]){
          const arm=side*(depth+.51)
          const i=this.grid.at(a.x+nx*arm-nz*t,a.z+nz*arm+nx*t)
          if(i<0||this.grid.channel[i])continue
          const ground=this.grid.bed[i]
          if(foot<=ground+.18){
            wet+=this.soil[i]/SOIL_CAPACITY
            count++
          }
          if(!this.kg[i])continue
          const surface=this.stage(i)
          const low=Math.max(ground,bottom)
          if(surface<=low||top<=low)continue
          const approach=this.wave?Math.max(0,-side*(this.dx[i]*nx+this.dz[i]*nz)):0
          const dynamic=1.2*approach**2*(Math.min(surface,top)-low)
          const force=-side*(span/n)*density*(9.81*((surface-low)**2-Math.max(0,surface-top)**2)+dynamic)
          x+=nx*force
          z+=nz*force
        }
      }
    }
    strip(c,-s,h.x,h.z)
    strip(s,c,h.z,h.x)
    return {x,z,saturation:count?wet/count:0}
  }

  // Pressure on debris can do work only while a head difference remains.
  // Displace a slice of the upstream column into the wake. For moved
  // mass m, g*m*(head - curve*m) is exact without a submerged hull.
  // Otherwise use the same first moment as a regional inlet.
  private pushWake(i:number,j:number,body:Body,point:Vec3,nx:number,nz:number,impulse:number){
    if(j<0||i===j||this.grid.channel[j]||impulse<=0)return
    const {kg,sediment,heat,dx,dz,grid:{bed}}=this
    const a=kg[i],b=kg[j],r=body.rigid
    const s=sediment[i]/a,curve=(1+s)/density
    const da=this.displacement(i),db=this.displacement(j),ca=this.excluded(i),cb=this.excluded(j)
    const available=(m:number)=>liftHead(bed[i],a,sediment[i],-m,s,da,ca)-
      liftHead(bed[j],b,sediment[j],m,s,db,cb)
    const head=available(0)
    if(head<=1e-6)return
    const inv=contactInv(body,minus(point,r.worldCom()),vec3(nx,0,nz))+1/a
    const v=r.velocityAtPoint(point)
    const speed=nx*(dx[i]-v.x)+nz*(dz[i]-v.z)
    const cap=Math.min(.2*a,.35*head/curve)
    const limit=9.81*cap*available(cap)
    if(limit<=0)return
    const q=Math.min(impulse,(Math.sqrt(speed*speed+2*inv*limit)-speed)/inv)
    if(q<=0||r.isSleeping()&&q<.12)return
    const work=q*(speed+.5*q*inv)
    r.applyImpulseAtPoint(vec3(-nx*q,0,-nz*q),point,true)
    dx[i]+=nx*q/a
    dz[i]+=nz*q/a
    if(work<=0)return {i,loss:-work}
    let m=2*work/9.81/(head+Math.sqrt(Math.max(0,head*head-4*curve*work/9.81)))
    if(da||db){
      let lo=0,hi=cap
      for(let k=0;k<30;k++){
        const mid=(lo+hi)/2
        if(9.81*mid*available(mid)<work)lo=mid
        else hi=mid
      }
      m=(lo+hi)/2
    }
    const energy=m*heat[i]/(a+this.soil[i])
    const mixed=.5*m*b/(m+b)*((dx[i]-dx[j])**2+(dz[i]-dz[j])**2)
    dx[j]=(b*dx[j]+m*dx[i])/(m+b)
    dz[j]=(b*dz[j]+m*dz[i])/(m+b)
    this.soot?.wake(i,j,m,a+this.soil[i])
    kg[i]-=m
    kg[j]+=m
    heat[i]-=energy
    heat[j]+=energy
    sediment[i]-=m*s
    sediment[j]+=m*s
    this.wet.add(j)
    return {i:j,loss:mixed}
  }

  // Couple a loose member at the wetted centre of each projected strip.
  // Its point velocity includes rotation. Equal and opposite impulses
  // use the two effective masses, so drag cannot invert the relative flow.
  tow(body:Body,center:Vec3,h:Vec3,yaw:number,dt:number,tilted?:TiltedBox,
    warm?:(i:number,q:number)=>number){
    if(!this.wave||!this.wet.size)return
    const r=body.rigid,com=r.worldCom(),c=Math.cos(yaw),s=Math.sin(yaw)
    const bottom=center.y-h.y,top=center.y+h.y
    let lost=0,changed=false
    // A wake mixes downstream, drag heats the incident side. Finish
    // the impulse sweep before evaporation can change any donor mass.
    const heat=warm?new Map<number,number>():undefined
    const dissipate=(i:number,q:number)=>{
      if(heat&&q>0)heat.set(i,(heat.get(i)??0)+q)
      lost+=q
      changed=true
    }
    const strip=(ax:number,az:number,depth:number,span:number)=>{
      const n=Math.ceil(span*2)
      for(let stripIndex=0;stripIndex<n;stripIndex++)for(const side of [-1,1]){
        const t=span*((2*stripIndex+1)/n-1),nx=ax*side,nz=az*side
        const x=center.x+nx*depth-az*t,z=center.z+nz*depth+ax*t
        const i=this.grid.at(x+nx*.51,z+nz*.51)
        if(i<0||this.kg[i]<.25)continue
        // Only the wetted part of this strip can receive pressure.
        // A raised end spanning an open channel has no such area.
        const section=tilted?.slice(x,z,-2*nx*depth,-2*nz*depth)
        if(tilted&&!section)continue
        const low=Math.max(section?.lo??bottom,this.grid.bed[i])
        const high=Math.min(section?.hi??top,this.stage(i))
        if(high<=low)continue
        const j=this.grid.at(x-nx*(2*depth+.51),z-nz*(2*depth+.51))
        if(j>=0&&j!==i){
          const stage=this.stage(i)
          const back=Math.max(low,this.stage(j))
          if(stage>back){
            const area=(high-low)*2*span/n
            const pressure=9.81*density*Math.min(stage-back,stage-(low+high)*.5)
            const work=this.pushWake(i,j,body,vec3(x,low+(high-low)/3,z),nx,nz,pressure*area*dt)
            if(work)dissipate(work.i,work.loss)
          }
        }
        const point=vec3(x,(low+high)*.5,z),v=r.velocityAtPoint(point)
        const slip=nx*(v.x-this.dx[i])+nz*(v.z-this.dz[i])
        if(slip<=.001)continue
        const inv=contactInv(body,minus(point,com),vec3(nx,0,nz))+1/this.kg[i]
        const drag=.5*density*1.2*(2*span/n)*(high-low)*slip*dt
        const q=slip*drag/(1+drag*inv)
        if(r.isSleeping()&&q<body.mass*r.collider(0).friction()*9.81*dt/n)continue
        r.applyImpulseAtPoint(vec3(-nx*q,0,-nz*q),point,true)
        this.dx[i]+=nx*q/this.kg[i]
        this.dz[i]+=nz*q/this.kg[i]
        dissipate(i,q*(slip-.5*q*inv))
      }
    }
    strip(c,-s,h.x,h.z)
    strip(s,c,h.z,h.x)
    if(heat&&warm)for(const [i,q] of heat)lost-=warm(i,q)
    if(changed)return Math.max(0,lost)
  }

  exposure(b:Body){
    if(!this.wave||!this.wet.size)return
    this.hulls??=new RiverHulls(this.grid,this,this.dx,this.dz)
    return this.hulls.exposure(b)
  }
  exitWork(b:Body){
    if(!this.wave||!this.wet.size)return 0
    this.hulls??=new RiverHulls(this.grid,this,this.dx,this.dz)
    return this.hulls.leaving(b)
  }
  entryWork(p:Landing,published:boolean,footprint?:ContactVolume[]){
    const mark=published?this.grid.frontier.waterMark:undefined
    if(published ? !mark : !this.wave||!this.wet.size)return 0
    this.hulls??=new RiverHulls(this.grid,this,this.dx,this.dz)
    return this.hulls.entering(p,mark,footprint)
  }
  enter(b:Body){
    if(this.wave&&this.wet.size)this.hulls?.occupy(b)
  }
  layout(bodies:Iterable<Body>,prime=false){
    if(!this.wave||!this.wet.size&&!this.hulls)return
    this.hulls??=new RiverHulls(this.grid,this,this.dx,this.dz)
    return this.hulls.layout(bodies,prime)
  }
  float(bodies:Iterable<Body>,air:OutdoorAir,m:MatterStats,e:EnergyLedger,contacts=this.layout(bodies)){
    if(contacts?.length)this.hulls!.step(contacts,air,m,e)
  }
  displacement(i:number){return this.kg[i]&&this.hulls?this.hulls.displaced[i]:0}
  excluded(i:number){
    const d=this.displacement(i)
    return d?exclusion(this.grid.bed[i],d,this.hulls!.moment[i]):0
  }
  depth(i:number){return i>=0?this.kg[i]/density+this.displacement(i):0}
  stage(i:number){return this.grid.bed[i]+this.depth(i)}
  levelAt(x:number,z:number){
    const i=this.grid.at(x,z)
    return i>=0&&!this.grid.channel[i]?this.stage(i):undefined
  }
  receive(x:number,z:number,kg:number,heatJ:number){
    const i=this.grid.at(x,z)
    if(i<0||kg<=0) return
    if(!this.kg[i]&&this.hulls)this.hulls.displaced[i]=this.hulls.moment[i]=0
    this.kg[i]+=kg
    this.heat[i]+=heatJ
    this.wet.add(i)
    // Resolve inertia for a wave. A very shallow film alone uses the
    // overdamped limit, without a fictitious mobile momentum store.
    if(!this.wave&&this.kg[i]>.08*density)this.wave=new Flood(this.grid,this,this.wet,this.dx,this.dz)
  }

  // Dew arrives with negligible horizontal momentum. Mixing cannot give
  // a fast film extra kinetic energy. Return the actual change in head.
  dew(i:number,kg:number,heatJ:number){
    const before=this.columnEnergy(i,this.kg[i]/density)
    const ratio=this.kg[i]/(this.kg[i]+kg)
    this.dx[i]*=ratio
    this.dz[i]*=ratio
    this.receive(this.grid.x[i],this.grid.z[i],kg,heatJ)
    return this.columnEnergy(i,this.kg[i]/density)-before
  }

  drain(x:number,z:number,limit:number){
    const i=this.grid.at(x,z)
    if(i<0||!this.kg[i]||limit<=0)return
    // Immobile pore water retains its share of the common enthalpy.
    const kg=Math.min(this.kg[i],limit),heatJ=kg*this.heat[i]/(this.kg[i]+this.soil[i])
    this.kg[i]-=kg
    this.heat[i]-=heatJ
    return {kg,heatJ}
  }

  // Immerse the legs and then the torso in a depth-averaged current.
  // Drag acts on the relative velocity. The character is outside the
  // water ledger, so walking against still water can also do work on it.
  wade(actor:FieldCharacter,e:EnergyLedger,dt:number,warm?:(i:number,q:number)=>number){
    if(!this.wave||!actor.massKg||!actor.waterImpulse||!actor.velocity)return
    const p=actor.feet(),i=this.grid.at(p.x,p.z)
    if(i<0||this.kg[i]<15)return
    const depth=Math.min(1.65,this.depth(i)-Math.max(0,p.y-this.grid.bed[i]))
    if(depth<=.015)return
    const v=actor.velocity(),u=this.dx[i]-v.x,w=this.dz[i]-v.z
    const speed=Math.hypot(u,w)
    if(speed<.003)return
    const area=.24*Math.min(.84,depth)+.39*Math.max(0,depth-.84)
    const drag=.5*1.12*density*area*speed*dt
    const inverse=1/actor.massKg+1/this.kg[i]
    const k=drag/(1+drag*inverse)
    const j=vec3(k*u,0,k*w)
    this.dx[i]-=j.x/this.kg[i]
    this.dz[i]-=j.z/this.kg[i]
    // Some controllers expose a live velocity reference. Measure the
    // work against its value before the impulse mutates it.
    const work=j.x*v.x+j.z*v.z+.5*k*k*speed*speed/actor.massKg
    actor.waterImpulse(j)
    e.characterWorkJ+=Math.max(0,work)
    e.transportJ+=Math.max(0,-work)
    const loss=k*speed*speed*(1-.5*k*inverse)
    e.recordLoss('waterDragJ',Math.max(0,loss-(warm?.(i,loss)??0)))
  }

  // Only the connected patch under the stroke receives an impulse.
  // A dry crest or wall blocks the neighbours, irrespective of the
  // destination of the water after the next wave step.
  drive(p:Vec3,direction:Vec3,budget:number,commit:boolean,recoil:(j:Vec3)=>number){
    const {grid:g,kg}=this,i=g.at(p.x,p.z)
    const length=Math.hypot(direction.x,direction.z)
    if(i<0||kg[i]<.5||Math.abs(this.stage(i)-p.y)>.35||length<1e-5)
      throw new Error('请沿可见积水的表面划动')
    const x=direction.x/length,z=direction.z/length
    const ends=[i-g.n,i+1,i+g.n,i-1]
    const mask=this.walls(i,this.stage(i))
    let mass=0,square=0,work=0,limit=7
    const affected:{j:number;w:number}[]=[]
    for(let k=-1;k<4;k++){
      const j=k<0?i:ends[k]
      if(j<0||j>=g.count||kg[j]<.5||Math.abs(g.x[j]-g.x[i])>1)continue
      if(k>=0&&((mask&(1<<k))||this.walls(j,this.stage(j))&(1<<((k+2)%4))))continue
      const u=this.wave?this.dx[j]:0,v=this.wave?this.dz[j]:0
      const dot=x*u+z*v,w=k<0?1:.31
      const speed=Math.sqrt(Math.max(0,100-u*u-v*v+dot*dot))
      limit=Math.min(limit,(speed-dot)/w)
      mass+=kg[j]*w
      square+=kg[j]*w*w
      work+=kg[j]*w*dot
      affected.push({j,w})
    }
    const result=flowDrive(vec3(x,0,z),mass,square,work,budget,limit,recoil)
    if(commit&&result.peak){
      this.wave??=new Flood(g,this,this.wet,this.dx,this.dz)
      for(const {j,w} of affected){
        this.dx[j]+=w*x*result.peak
        this.dz[j]+=w*z*result.peak
      }
    }
    return result
  }

  velocity(i:number){
    return i>=0&&this.kg[i]?[this.dx[i],this.dz[i]]:undefined
  }
  // A floating film and its supporting column relax toward their
  // shared horizontal velocity. Momentum stays in the two inventories.
  skim(i:number,p:{vx:number;vz:number},kg:number,dt:number){
    const water=this.kg[i]
    if(water<=0||kg<=0)return 0
    this.wave??=new Flood(this.grid,this,this.wet,this.dx,this.dz)
    const reduced=kg*water/(kg+water),u=this.dx[i]-p.vx,v=this.dz[i]-p.vz
    const k=-Math.expm1(-18*dt)*reduced
    p.vx+=k*u/kg
    p.vz+=k*v/kg
    this.dx[i]-=k*u/water
    this.dz[i]-=k*v/water
    return k*(u*u+v*v)*(1-.5*k/reduced)
  }
  temperature(i:number,deltaJ=0){
    const mass=this.kg[i]+this.soil[i]
    // During an exchange, excess enthalpy boils water on a plateau.
    return mass>0?Math.min(100,((this.heat[i]+deltaJ)/mass-ICE)/4180):20
  }
  // The receiving skin's reference is 20 °C. Never cool a hot film
  // below that reference, even if the last few grams have just drained.
  release(i:number,q:number,floor=20){
    const available=this.heat[i]-liquidHeat(this.kg[i]+this.soil[i],floor)
    const taken=Math.max(0,Math.min(available,q))
    this.heat[i]-=taken
    return taken
  }
  // Same enthalpy and exhaust path for a hot hull, frictional heating
  // and the inelastic mixing of different currents at an inlet.
  dissipate(i:number,q:number,m:MatterStats,air:OutdoorAir,wake?:{vaporKg:number}){
    if(q<=1e-9)return 0
    const accepted=this.absorb(i,q,m,(k,kg,stats,work)=>{
      if(wake)wake.vaporKg+=kg
      air.spray(k,this.depth(k),kg,stats,work)
    })
    m.riverHeatJ=(m.riverHeatJ??0)+accepted
    return accepted
  }
  releaseBedWork(i:number,joules:number){this.wave?.releaseBedWork(i,joules)}
  bedHeat(joules:number,m:MatterStats,air:OutdoorAir){
    return this.wave?.bedHeat(joules,(i,q)=>this.dissipate(i,q,m,air))??0
  }
  // Do not subtract heat from the source until the receiver has accepted it.
  absorb(i:number,q:number,m:MatterStats,steam:(i:number,kg:number,m:MatterStats,workJ:number)=>void,filmJ=0){
    const mass=this.kg[i]+this.soil[i]
    if(q<=0||!mass) return 0
    const taken=Math.min(q,Math.max(0,VAPOR*mass-this.heat[i]))
    // A hot solid can boil a thin renewal film before the entire river
    // reaches saturation. Pay both for heating that mass from its actual
    // enthalpy and for vaporising it. The bulk and film draw from the
    // same budget, so only the larger required phase change is removed.
    const cost=VAPOR-this.heat[i]/mass
    const film=filmJ>0&&taken>0&&cost>0?Math.min(this.kg[i],Math.min(taken,filmJ)/cost):0
    this.heat[i]+=taken
    if(film||this.heat[i]>BOILING*mass){
      const before=this.columnEnergy(i,this.kg[i]/density)
      const kg=Math.min(mass,Math.max(film,(this.heat[i]-BOILING*mass)/WATER_LATENT_VAPOR_J_KG))
      this.heat[i]=kg===mass?0:this.heat[i]-VAPOR*kg
      this.soil[i]=Math.max(0,this.soil[i]-Math.max(0,kg-this.kg[i]))
      this.kg[i]=Math.max(0,this.kg[i]-kg)
      // The reverse of dew formation: return the removed liquid's
      // gravitational and kinetic work to the exhaust. A below-datum
      // column can instead require work to lift its vapour.
      const work=this.columnEnergy(i,this.kg[i]/density)-before
      this.vaporWorkJ+=work
      ventSteam(m,kg)
      steam(i,kg,m,work)
      this.evaporated+=kg
    }
    return taken
  }

  surface(dt:number,air:OutdoorAir,wind:Vec3,m:MatterStats,e:EnergyLedger){
    for(const i of this.wet){
      if(this.kg[i]<=1e-5)continue
      const impulse=air.surface(i,this,dt,wind,m,e,this.wave?this.dx[i]:0,this.wave?this.dz[i]:0,!!this.wave)
      if(!impulse)continue
      this.dx[i]+=impulse.x/this.kg[i]
      this.dz[i]+=impulse.z/this.kg[i]
    }
  }
  private film(dt:number,m:MatterStats){
    const {bed,n,count,sillX,sillZ}=this.grid
    // Diffusive-wave closure for a rough field. Each of the four fluxes
    // is donor-limited. Compute all face transfers from the old surface
    // before updating inventories, including completely dry receivers.
    const next:number[]=[]
    const face=(i:number,j:number,sill:number,x:number,z:number,width=1):void=>{
      if(j>=0&&this.grid.channel[j])return
      if(width===1&&j>=0&&this.grid.cuts.size){
        const edge=this.grid.cuts.get(2*Math.min(i,j)+(x?0:1))
        if(edge&&edge.crests.some(h=>h!==sill)){
          for(const h of edge.crests)face(i,j,h,x,z,1/edge.crests.length)
          return
        }
      }
      const mass=this.kg[i], head=bed[i]+mass/density
      const side=x>0?1:x<0?3:z>0?2:0
      const dest=j<0?this.grid.frontier.facing(side,i):undefined
      if(j<0)sill=Math.max(sill,this.grid.rimSill[this.grid.rim(i,side)],dest?.sill??-Infinity)
      const downstream=j>=0 ? bed[j]+this.kg[j]/density : dest?.stage??bed[i]
      const drop=head-Math.max(sill,downstream)
      if(drop<=0) return
      const h=Math.min(mass/density,head-sill)
      const speed=Math.pow(h,2/3)*Math.sqrt(drop)/.029
      const flux=width*Math.min(.24*mass,.49*drop*density,h*density*speed*dt)
      if(!(flux>1e-13)) return
      const heat=flux*this.heat[i]/(mass+this.soil[i])
      const sootKg=this.soot?.move(i,j,flux,mass+this.soil[i])
      this.dm[i]-=flux
      this.dq[i]-=heat
      this.dx[i]+=x*flux
      this.dz[i]+=z*flux
      if(j>=0){
        if(!this.wet.has(j)&&this.dm[j]===0) next.push(j)
        this.dm[j]+=flux
        this.dq[j]+=heat
        this.dx[j]+=x*flux
        this.dz[j]+=z*flux
      }else{
        const mechanicalJ=flux*9.81*(bed[i]+(mass+this.dm[i]+.5*flux)/density)
        this.carriedJ+=mechanicalJ
        if(dest){
          this.transferredJ+=mechanicalJ
          this.grid.frontier.water(dest,{kg:flux,heatJ:heat,mechanicalJ,sediment:0,sootKg,speed:flux/(h*density*dt)})
        }else{
          this.outKg+=flux
          if(sootKg)this.soot!.outKg+=sootKg
          m.ambientJ+=heat
        }
      }
    }
    this.dx.fill(0)
    this.dz.fill(0)
    for(const i of this.wet){
      if(!this.kg[i]) continue
      face(i,i%n?i-1:-1,i%n?sillX[i-1]:-Infinity,-1,0)
      face(i,i%n<n-1?i+1:-1,sillX[i],1,0)
      face(i,i>=n?i-n:-1,i>=n?sillZ[i-n]:-Infinity,0,-1)
      face(i,i<count-n?i+n:-1,sillZ[i],0,1)
    }
    for(const i of next)this.wet.add(i)
    for(const i of this.wet){
      const mid=this.kg[i]+.5*this.dm[i]
      const denom=Math.max(.05,2*mid*dt)
      this.dx[i]/=denom
      this.dz[i]/=denom
      this.kg[i]+=this.dm[i]
      this.heat[i]+=this.dq[i]
      this.soot?.commit(i)
      this.dm[i]=this.dq[i]=0
    }
  }

  advance(dt:number,m:MatterStats,waterBefore?:number){
    this.carriedJ=this.transferredJ=0
    if(!this.wet.size)return
    if(this.wave)this.wave.advance(dt,m,waterBefore)
    else this.film(dt,m)
    let drainedJ=0
    for(const i of this.wet){
      // Saturating infiltration. Paved streets carry water past the
      // occupied footprint instead of drinking through the stone.
      const soak=this.paved[i]?0:Math.min(this.kg[i],Math.max(0,SOIL_CAPACITY-this.soil[i]),.15*dt)
      this.kg[i]-=soak
      this.soil[i]+=soak
      // Gravity drains water in excess of field capacity. The retained
      // fraction can still cool a later fire. Drainage leaves at exactly
      // the local specific enthalpy and is never counted as steam.
      if(this.soil[i]>.32){
        const saturation=(this.soil[i]-.32)/(SOIL_CAPACITY-.32)
        const seep=Math.min(this.soil[i]-.32,.006*dt*saturation**3)
        const before=this.heat[i]
        this.heat[i]-=before*seep/(this.kg[i]+this.soil[i])
        this.soil[i]-=seep
        // A full square metre of pond water can store >500 MJ. Carry
        // precisely the enthalpy removed by this small drainage step.
        drainedJ+=before-this.heat[i]
        this.outKg+=seep
        this.percolatedKg+=seep
        this.carriedJ+=seep*9.81*this.grid.bed[i]
      }
      const mass=this.kg[i]+this.soil[i]
      if(mass<1e-10){
        this.outKg+=mass
        drainedJ+=this.heat[i]
        this.kg[i]=this.soil[i]=this.heat[i]=this.dx[i]=this.dz[i]=this.shear[i]=0
        if(!this.sediment[i]&&!this.soot?.kg[i])this.wet.delete(i)
      }
    }
    m.ambientJ+=drainedJ
  }

  private walls(i:number,surface:number){
    const {n,count,sillX,sillZ}=this.grid
    return (i>=n&&sillZ[i-n]>surface?1:0)|
      (i%n<n-1&&sillX[i]>surface?2:0)|
      (i<count-n&&sillZ[i]>surface?4:0)|
      (i%n&&sillX[i-1]>surface?8:0)
  }

  // The solver books work before and after each hydraulic subcycle.
  // These readings never need to tessellate the surface or copy cells.
  // At fixed mass, a fall of the displaced water's potential is work
  // available to the hulls. Resolve shared footprints once for each
  // endpoint, before any surface flow, settling or evaporation.
  pressureWork(bodies:Iterable<Body>){
    if(!this.wave||!this.wet.size&&!this.hulls)return 0
    let work=0
    if(this.hulls)for(const i of this.hulls.columns)work+=this.displacedJ(i)
    this.layout(bodies)
    if(this.hulls)for(const i of this.hulls.columns)work-=this.displacedJ(i)
    return work
  }

  private displacedJ(i:number){
    return displacedWork(this.grid.bed[i],this.kg[i],this.sediment[i],this.displacement(i),this.hulls?.moment[i]??0)
  }
  private columnEnergy(i:number,depth:number){
    const y=this.grid.bed[i]
    // Integrate the column to the raised waterline, then remove the
    // potential of the liquid volume occupied by the submerged hull.
    return 9.81*(y*(this.kg[i]+this.soil[i])+.5*depth*this.kg[i]+this.sediment[i]*(y+.5*depth))+this.displacedJ(i)+
      (this.wave?.5*this.kg[i]*(this.dx[i]**2+this.dz[i]**2):0)
  }
  mechanical(){
    let total=0
    for(const i of this.wet)total+=this.columnEnergy(i,this.kg[i]/density)
    return total
  }

  snapshot(){
    const {bed,x,z}=this.grid
    const runoff:RunoffFrame[]=[]
    let thermalJ=0,tail=0,waterKg=0,soilKg=0,mechanicalJ=0,sedimentKg=0,wetSootKg=0
    for(const i of this.wet){
      const liquid=this.kg[i]/density,displacedM3=this.displacement(i),depthM=liquid+displacedM3
      waterKg+=this.kg[i]
      soilKg+=this.soil[i]
      // Small wet patches share this sum with the entire reservoir.
      const add=this.heat[i]-tail,total=thermalJ+add
      tail=(total-thermalJ)-add
      thermalJ=total
      mechanicalJ+=this.columnEnergy(i,liquid)
      sedimentKg+=this.sediment[i]
      const sootKg=this.soot?.kg[i]??0
      wetSootKg+=sootKg
      if(depthM>.00001||this.soil[i]>.005||this.sediment[i]>.005||sootKg>.00003) runoff.push({x:x[i],z:z[i],ground:bed[i],depthM,soilKg:this.soil[i],
        temperatureC:this.temperature(i),vx:this.dx[i],vz:this.dz[i],displacedM3,sedimentKg:this.sediment[i],sootKg,shearPa:this.shear[i],
        blocked:this.walls(i,bed[i]+depthM)})
    }
    return {thermalJ,waterKg,soilKg,mechanicalJ,runoff,sedimentKg,wetSootKg,sootOutKg:this.soot?.outKg??0,mixingJ:this.mixingJ,
      currentMixJ:this.wave?.currentMixJ??0,sedimentOutKg:this.sedimentOutKg,waterOutKg:this.outKg,percolatedKg:this.percolatedKg}
  }
}
