import type { MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import type { GroundOilFrame, WaterCell } from '../contracts/world'
import { DT, type Body } from './arena'
import type { Atmosphere } from './atmosphere'
import type { Basin } from './basin'
import { phase } from './enthalpy'
import type { FieldOptions } from './field'
import type { Outdoors } from './outdoors'
import type { EnergyLedger } from './energy'
import { kinetic } from './dynamics'
import { AMBER } from './fuel'
import { oilContactBody, SurfaceLayer } from './surface-fire'
import { Parcel } from './water'
import { WaterGeometry, type WaterBarrier } from './water-geometry'
import { applyWaterHeat, flashBudget, waterState } from './water-heat'

const { density, cp } = AMBER
const position = (p:Parcel) => vec3(p.x,p.y,p.z)
const velocity = (p:Parcel) => vec3(p.vx,p.vy,p.vz)
const capacity = 384

class Drop extends SurfaceLayer {
  floating = false
  remainder?:Vec3
  readonly p:Parcel
  constructor(point:Vec3,u:Vec3,kg:number,heatJ:number,burning:boolean,readonly id:number) {
    super(kg,heatJ)
    this.spark=burning
    this.p=new Parcel(point.x,point.y,point.z)
    this.p.vx=u.x
    this.p.vy=u.y
    this.p.vz=u.z
    // Use the same contact kernel and volume constraint as water, with
    // a minimum film thickness so a trace cannot span a whole kernel.
    this.p.film=.0006
    this.p.resize(kg/density)
  }
  get depth() { return this.p.depth }
  get area() { return Math.PI*this.p.radius**2 }

  exchangeContact(t:number,cap:number,h:number,stats:MatterStats) {
    const limit=1/(1/(cp*this.kg)+1/cap)
    const q=(this.temperatureC-t)*Math.min(limit,h*this.area*DT)
    const transfer=Math.max(this.energy-380*cp*this.kg, q)
    this.energy-=transfer
    stats.contactJ+=Math.abs(transfer)
    return transfer
  }
}

// Oil is a separate material throughout the journey. The holder debits
// only accepted releases, and the basin receives each drop exactly once.
export class GroundOil {
  private readonly geometry:WaterGeometry
  private readonly drops:Drop[]=[]
  private nextId=1
  private reserved=0
  private outside?:Outdoors
  private ledger?:EnergyLedger
  constructor(field:FieldOptions|undefined,private readonly basins:readonly Basin[]) {
    this.geometry=new WaterGeometry(field)
    this.geometry.rebuild([])
    for (const b of basins) b.oil.outlet=(...args)=>this.release(...args)
  }

  connect(out:Outdoors,ledger:EnergyLedger){
    this.outside=out
    this.ledger=ledger
    out.grid.frontier.oilPort={
      reserve:()=>{
        if(this.drops.length+this.reserved>=capacity)return false
        this.reserved++
        return true
      },
      accept:d=>{
        this.reserved--
        const drop=new Drop(d.entry,d.velocity,d.kg,d.heatJ,d.burning,this.nextId++)
        if(d.spread){
          drop.p.grounded=true
          drop.p.reshape()
          drop.p.y=d.entry.y
        }
        drop.remainder=d.position
        this.drops.push(drop)
      },
    }
  }

  release(point:Vec3,u:Vec3,kg:number,heatJ:number,burning=false) {
    if (!(kg>0) || ![point.x,point.y,point.z,u.x,u.y,u.z,kg,heatJ].every(Number.isFinite)) return false
    // Adjacent samples from a continuous stream share a drop. Combining
    // their momenta and enthalpies avoids a spray of tiny weir discharges.
    for (const d of this.drops) {
      const p=d.p
      if (kg+d.kg>.04 || Math.hypot(p.x-point.x,p.y-point.y,p.z-point.z)>.022 ||
        Math.hypot(p.vx-u.x,p.vy-u.y,p.vz-u.z)>.55 || this.geometry.blocked(p,point)) continue
      const share=kg/(kg+d.kg)
      p.vx+=share*(u.x-p.vx)
      p.vy+=share*(u.y-p.vy)
      p.vz+=share*(u.z-p.vz)
      d.kg+=kg
      d.energy+=heatJ
      d.spark ||= burning
      p.resize(d.kg/density)
      return true
    }
    if (this.drops.length+this.reserved>=capacity) return false
    this.drops.push(new Drop(point,u,kg,heatJ,burning,this.nextId++))
    return true
  }

  at(point:Vec3) {
    return this.drops.find(({p})=>Math.abs(p.y-point.y)<=p.depth/2+.003 &&
      Math.hypot(p.x-point.x,p.z-point.z)<=p.radius && !this.geometry.blocked(p,point))
  }

  snapshot():GroundOilFrame[] {
    return this.drops.map(d=>({parcelId:d.id,position:position(d.p),velocity:velocity(d.p),radius:d.p.radius,
      depth:d.depth,kg:d.kg,heatJ:d.energy,temperatureC:d.temperatureC,burning:d.burning,floating:d.floating,oilPowerW:d.powerW}))
  }

  // Only actually touching films conduct, spread and propagate flame.
  // Read the old flame front, so array order cannot ignite a chain in one tick.
  private links(stats:MatterStats) {
    for (let i=0;i<this.drops.length;i++) {
      const a=this.drops[i], p=a.p
      for (let j=0;j<i;j++) {
        const b=this.drops[j], q=b.p
        const dx=p.x-q.x, dz=p.z-q.z, reach=p.radius+q.radius
        if (Math.abs(p.y-q.y)>(p.depth+q.depth)*.5+.003 || dx*dx+dz*dz>reach*reach ||
          this.geometry.blocked(p,q)) continue
        if (a.burning) b.spark=true
        if (b.burning) a.spark=true
        const r=Math.hypot(dx,dz), overlap=1-r/reach
        const reduced=a.kg*b.kg/(a.kg+b.kg)
        const heat=reduced*cp*(a.temperatureC-b.temperatureC)*Math.min(.5,5*overlap*DT)
        a.energy-=heat
        b.energy+=heat
        stats.diffusionJ=(stats.diffusionJ??0)+Math.abs(heat)
        if (!p.grounded || !q.grounded || !r) continue
        const impulse=reduced*DT*9.81*(a.depth+b.depth)*overlap/(reach*r)
        p.vx+=dx*impulse/a.kg
        p.vz+=dz*impulse/a.kg
        q.vx-=dx*impulse/b.kg
        q.vz-=dz*impulse/b.kg
      }
    }
  }

  private capture(d:Drop) {
    const p=d.p
    for (const b of this.basins) {
      const c=b.at(position(p))
      if (!c || p.y<c.bedY-.01 || (b.spec.bank==='shore' && !c.kg)) continue
      const top=c.level+.083*c.iceM+b.oil.depthAt(position(p))
      if (p.y-p.depth/2>top+.001 && (!p.grounded || p.y-p.depth/2>b.bed+b.spec.rimM+.03)) continue
      if (b.oil.receive(c,d.kg,d.energy,d.burning||d.spark||d.temperatureC>=290)) return true
    }
    return false
  }

  private wet(p:Parcel,water:readonly WaterCell[],previousBottom:number) {
    let support:WaterCell|undefined, height=-Infinity
    for (const w of water) {
      const t=w.position, surface=t.y+w.depth/2
      if (w.kg<=0 || surface<=height || p.y-p.depth/2>surface+.002 ||
          previousBottom<t.y-w.depth/2-.004 || Math.abs(p.x-t.x)>w.radius ||
          (p.x-t.x)**2+(p.z-t.z)**2>w.radius**2 || this.geometry.blocked(p,t)) continue
      height=surface
      support=w
    }
    if (!support) return
    p.y=height+p.depth/2
    p.grounded=true
    p.vy=support.velocity.y
    return support
  }

  private onStream(d:Drop,dt:number,stats:MatterStats){
    if(!this.outside?.water.present)return
    const {grid,water}=this.outside,p=d.p
    const i=grid.at(p.x,p.z)
    if(i<0||grid.channel[i]||water.kg[i]<.5)return
    const top=water.stage(i)
    if(p.y-p.depth/2>top+.002||this.geometry.blocked(p,vec3(p.x,top,p.z)))return
    p.grounded=true
    p.y=top+p.depth/2
    p.vy=0
    const drag=water.skim(i,p,d.kg,dt)
    this.ledger!.recordLoss('waterDragJ',Math.max(0,drag-water.dissipate(i,drag,stats,this.outside.air)))
    return i
  }

  private move(d:Drop,water:readonly WaterCell[],bodies:Map<number,Body>,stats:MatterStats) {
    const p=d.p
    const grid=this.outside?.grid
    if(d.remainder){
      const to=d.remainder
      p.radius=Math.min(.006,p.radius)
      this.geometry.move(p,to.x-p.x,to.y-p.y,to.z-p.z)
      d.remainder=undefined
    }
    const steps=Math.min(32,Math.max(1,Math.ceil(DT*Math.hypot(p.vx,p.vy,p.vz)/.045)))
    const dt=DT/steps
    let w:WaterCell|undefined
    let stream:number|undefined
    for (let n=0;n<steps;n++) {
      const bottom=p.y-p.depth/2
      const start=grid?.frontier.connected&&grid.at(p.x,p.z)>=0?position(p):undefined
      const spread=p.grounded
      p.vy-=9.81*dt
      // The deformable contact line can overlap a wall. Its centre must
      // still sweep against the wall and cannot flow through a closed gate.
      p.radius=Math.min(.006,p.radius)
      this.geometry.move(p,p.vx*dt,p.vy*dt,p.vz*dt)
      if(start&&grid&&grid.at(p.x,p.z)<0){
        const mechanicalJ=kinetic(d.kg,velocity(p))+9.81*d.kg*p.y
        const transfer=grid.frontier.oil(start,{position:position(p),velocity:velocity(p),
          kg:d.kg,heatJ:d.energy,burning:d.burning||d.spark,spread,mechanicalJ})
        if(transfer){
          this.ledger!.exchangeWork(-mechanicalJ)
          return true
        }
        if(transfer===false){
          if(Math.abs(p.x)>=grid.radius){p.vx=0;p.x=start.x}
          if(Math.abs(p.z)>=grid.radius){p.vz=0;p.z=start.z}
        }
      }
      if (this.capture(d)) return true
      w=this.wet(p,water,bottom)
      stream=w?undefined:this.onStream(d,dt,stats)
      if (w) {
        const impulse=(1-Math.exp(-18*dt))*d.kg*w.kg/(d.kg+w.kg)
        const x=(w.velocity.x-p.vx)*impulse, z=(w.velocity.z-p.vz)*impulse
        p.vx+=x/d.kg
        p.vz+=z/d.kg
        w.velocity.x-=x/w.kg
        w.velocity.z-=z/w.kg
        // Hydrology feeds the rigid sensor's velocity delta back into
        // its parcel pool next step. Persist the drag reaction there too.
        const b=bodies.get(w.source.id)
        if (b?.flowing && b.handle.generation===w.source.generation)
          b.rigid.applyImpulse(vec3(-x,0,-z),true)
      } else if (stream===undefined&&p.grounded) {
        p.vx*=Math.exp(-1.6*dt)
        p.vz*=Math.exp(-1.6*dt)
      }
      p.reshape()
    }
    d.floating=!!w||stream!==undefined
    return w??stream
  }

  private contact(d:Drop,bodies:Map<number,Body>,stats:MatterStats) {
    const p=d.p
    for (const b of bodies.values()) {
      if(!oilContactBody(b))continue
      if (Math.hypot(p.x-b.position.x,p.y-b.position.y,p.z-b.position.z)>2*b.size+p.radius+.01) continue
      const q=b.collider.projectPoint(position(p),true)?.point
      if (!q || Math.abs(q.y-p.y)>d.depth/2+.004 || Math.hypot(q.x-p.x,q.z-p.z)>p.radius+.004 ||
          this.geometry.blocked(p,q)) continue
      if(d.touchSolid(b,Math.min(d.area,4*b.size*b.size),stats)) return b
    }
  }

  step(water:WaterCell[],bodies:Map<number,Body>,gas:Atmosphere,
    barriers:readonly WaterBarrier[],stats:MatterStats) {
    if (!this.drops.length) return
    this.geometry.rebuild(gas.snapshot(),barriers)
    this.links(stats)
    let kept=0
    for (const d of this.drops) {
      const support=this.move(d,water,bodies,stats)
      if (support===true) continue
      const w=typeof support==='number'?undefined:support
      const solid=this.contact(d,bodies,stats)
      const owner=w && bodies.get(w.source.id)
      let deposit:((q:number)=>number)|undefined
      if (w && owner && owner.handle.generation===w.source.generation) {
        const s=phase(waterState(w))
        applyWaterHeat(owner,w,d.exchangeContact(s.temperatureC,s.capacity,180,stats))
        deposit=q=>{ applyWaterHeat(owner,w,q); return q }
      } else if (typeof support==='number'&&this.outside) {
        const i=support,{water:sheet,air}=this.outside
        const spray=(k:number,kg:number,m:MatterStats,work:number)=>{
          air.spray(k,sheet.depth(k),kg,m,work)
          this.outside!.invalidateAir()
        }
        deposit=q=>sheet.absorb(i,q,stats,spray)
        const hot=d.temperatureC,cold=sheet.temperature(i)
        const q=d.exchangeContact(cold,4180*(sheet.kg[i]+sheet.soil[i]),180,stats)
        const flash=flashBudget(q,hot,d.temperatureC,cold)
        const accepted=q>=0?sheet.absorb(i,q,stats,spray,flash):-sheet.release(i,-q,0)
        d.energy+=q-accepted
        stats.contactJ-=Math.abs(q-accepted)
      } else if (solid) {
        deposit=q=>{ solid.heat+=q; return q }
      }
      const p=d.p,point=vec3(p.x,p.y+d.depth/2+.0001,p.z),air=gas.at(point)
      if(!air&&gas.outdoors)d.spark ||= gas.outdoors.wick(point)
      d.react(air,stats,d.area*density*.06,deposit,
        !air&&gas.outdoors?(kg,lit)=>gas.filmOxygen(point,kg,lit):undefined,
        !air&&gas.outdoors?{point,out:gas.outdoors}:undefined)
      if(!air&&d.powerW&&gas.outdoors){
        const q=d.powerW*DT
        stats.ambientJ-=gas.outdoors.firebrand(vec3(p.x,p.y,p.z),.3*q,q,stats,true)
      }
      if (d.kg>0) {
        p.resize(d.kg/density)
        this.drops[kept++]=d
      }
    }
    this.drops.length=kept
  }
}
