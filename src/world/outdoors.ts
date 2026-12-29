import type { MatterStats } from '../contracts/materials'
import {airBand,type MemberSpec,type OutdoorFrame,type OutdoorSpec} from '../contracts/outdoors'
import {AirInlet,WaterInlet} from './inflow'
import type { Vec3 } from '../contracts/values'
import type { WaterCell } from '../contracts/world'
import { DT, type Body } from './arena'
import type { EnergyLedger } from './energy'
import { phase, substance } from './enthalpy'
import type { FieldCharacter, FieldOptions } from './field'
import { OutdoorAir } from './outdoor-air'
import { OutdoorGrid } from './outdoor-grid'
import { Earthworks } from './earth'
import { Overland } from './overland'
import { Structures } from './structures'
import { Wildfire, type FuelElement } from './wildfire'
import { applyWaterHeat, waterState } from './water-heat'
import type { WaterBarrier } from './water-geometry'

const EVERY=4
export class Outdoors {
  readonly grid:OutdoorGrid
  readonly water:Overland
  readonly earth?:Earthworks
  readonly air:OutdoorAir
  readonly fire:Wildfire
  readonly structures:Structures
  private sampledAir?:ReturnType<OutdoorAir['snapshot']>
  private sampledWind?:Vec3
  private sampledAt=-1
  private dirty=true
  constructor(field:FieldOptions,spec:OutdoorSpec,create:(spec:MemberSpec)=>Body){
    this.grid=new OutdoorGrid(spec.radius,field)
    this.air=new OutdoorAir(this.grid)
    this.water=new Overland(this.grid)
    this.water.initialize(spec)
    this.grid.frontier.needsField=this.water.present
    this.air.waterline(this.water,true)
    if(spec.soil)this.earth=new Earthworks(field,this.grid,this.water)
    this.fire=new Wildfire(this.grid,spec,this.air,this.water)
    this.structures=new Structures(this.grid,this.air,spec.members??[],this.fire.members,create)
  }
  invalidateAir(){this.dirty=true}
  receive(m:MatterStats,e:EnergyLedger,bodies?:ReadonlyMap<number,Body>){
    const g=this.grid
    if(!g.frontier.waiting)return
    const air=new Map<number,AirInlet>(),river=new Map<number,WaterInlet>()
    const embers:import('./frontier').Ash[]=[]
    const pressureJ=g.frontier.take(d=>{
      if(d.type==='ash')embers.push(d.parcel)
      if(d.type==='radiant')this.fire.radiation(d.index,d.parcel.heatJ,m)
      if(d.type==='water'||d.type==='oil'||d.type==='solid')e.exchangeWork(d.parcel.mechanicalJ)
      if(d.type==='water'){
        let inlet=river.get(d.index)
        if(!inlet)river.set(d.index,inlet=new WaterInlet())
        inlet.add(d.side,d.parcel)
      }
      if(d.type==='oil'){
        g.frontier.oilPort!.accept(d.parcel)
      }
      if(d.type==='air'){
        const key=d.index+g.count*airBand(d.parcel.height),inlet=air.get(key)
        if(inlet)inlet.add(d.parcel)
        else air.set(key,new AirInlet(d.parcel))
      }
    },(parcel,side,coupled)=>g.frontier.bank!.accept(parcel,side,coupled),()=>{
      for(const [key,a] of air)this.air.receive(key%g.count,a.parcel,e,a.kineticJ,m)
      if(river.size)e.recordLoss('waterInletJ',this.water.arriveTogether(river,bodies,
        (i,q)=>this.water.dissipate(i,q,m,this.air)))
    })
    if(pressureJ)e.exchangeWork(pressureJ)
    // Incoming ash sees the same bore and received hulls regardless of
    // which neighbouring region finished its previous tick first.
    this.fire.embers.loads=bodies
    for(const ash of embers)this.fire.arrive(ash,m)
    this.dirty=true
  }
  barriers(walls:Body[],barriers:WaterBarrier[],rebuild:boolean){
    const fixed=this.structures.barriers(walls,barriers)
    this.grid.barriers(barriers,fixed,rebuild)
  }
  emit(p:Vec3,smoke:number,mist:number,watts=0){
    const i=this.grid.at(p.x,p.z)
    this.air.emit(i,smoke,mist,watts,i>=0?p.y-this.grid.bed[i]:0)
    this.dirty=true
  }
  // Only draw from radiant heat already leaving an ordinary body/film.
  // This function reports the captured portion; the caller books the rest.
  firebrand(p:Vec3,available:number,total:number,m:MatterStats,oil=false){
    const smoke=total*(oil?1.8e-9:1.55e-9)
    m.smokeProducedKg=(m.smokeProducedKg??0)+smoke
    this.emit(p,smoke,0)
    const i=this.grid.at(p.x,p.z)
    this.air.ignite(i,p.y-this.grid.bed[i])
    const air=this.air.warm(i,p.y-this.grid.bed[i],Math.min(total*.055,available*.3))
    return air+this.radiate(p,available-air)
  }

  radiate(p:Vec3,available:number){
    if(!available)return 0
    const receivers:{f:FuelElement;weight:number}[]=[]
    let sum=0,captured=0
    this.fire.nearby(p,1.32,(f,d)=>{
      const weight=.58*f.exposed/(1+9*d*d)
      receivers.push({f,weight})
      sum+=weight
    })
    // Allocate a single finite flux by view factor, irrespective of
    // planting order. Any surplus remains in the outgoing radiation.
    for(const {f,weight} of receivers){
      const q=Math.min(available*weight/Math.max(1,sum),Math.max(0,3400*f.capacity-f.heat))
      f.heat+=q
      captured+=q
    }
    return captured
  }
  wick(p:Vec3){
    if(!this.fire.burning)return false
    let lit=false
    this.fire.nearby(p,.32,(f,d)=>{
      if(f.watts>0&&d<Math.min(.30,.03+.00045*Math.sqrt(f.watts)))lit=true
    })
    return lit
  }

  // Bidirectional contact with hot rigid bodies and individually owned
  // water parcels. Never create another copy of a summoned liquid.
  private exchange(bodies:ReadonlyMap<number,Body>,parcels:readonly WaterCell[],dt:number,m:MatterStats){
    if(!this.fire.all.length)return
    for(const b of bodies.values()){
      if(!b.dynamic||b.flowing||b.role==='focus'||!substance(b.material)) continue
      for(const f of this.fire.all){
        if(!f.exposed||f.absent||!b.heat&&!f.heat||Math.abs(f.center.x-b.position.x)>b.size+f.half.x+f.half.z+.05||
          Math.abs(f.center.z-b.position.z)>b.size+f.half.x+f.half.z+.05)continue
        if(f.distance(b.position)>b.size+.045||this.grid.geometry.blocked(b.position,f.center,true))continue
        const state=phase(b)
        const difference=state.temperatureC-f.temperatureAfter(0)
        const limit=Math.abs(difference)/(1/state.capacity+1/f.capacity)
        const budget=Math.min(difference>0?b.heat:f.heat,limit)*(1-Math.exp(-dt*(b.burning?6.4:2.1)))
        const q=this.fire.conduct(f,budget,d=>phase(b,b.heat+d).temperatureC)
        b.heat-=q
        f.heat+=q
        m.contactJ+=Math.abs(q)
      }
    }
    for(const p of parcels){
      if(!p.kg)continue
      const f=this.fire.at(p.position)
      const b=bodies.get(p.source.id)
      if(!f||!b)continue
      const water=waterState(p)
      const delta=f.temperatureAfter(0)-phase(water).temperatureC
      const limit=Math.min(delta>0?f.heat:water.heat,Math.abs(delta)*1450*dt)
      const q=this.fire.conduct(f,limit,d=>phase(water,water.heat+d).temperatureC)
      if(!q)continue
      applyWaterHeat(b,p,-q)
      f.heat+=q
      m.contactJ+=Math.abs(q)
    }
  }

  regraded?:{x0:number;x1:number;z0:number;z1:number}
  advance(tick:number,wind:Vec3,rain:number,m:MatterStats,e:EnergyLedger,bodies:ReadonlyMap<number,Body>,
    parcels:readonly WaterCell[],actor?:FieldCharacter,snow=0){
    const update=this.grid.frontier.fieldTick(tick)%EVERY===0
    const warm=(i:number,q:number)=>this.water.dissipate(i,q,m,this.air)
    let changed=false
    if(update){
      // Re-evaluate displacement on the new stage before booking the
      // water's mechanical drop. Otherwise the next rigid tick invents
      // the work required to lift the rising surface past a stationary hull.
      this.water.layout(bodies.values())
      const dt=EVERY*DT
      this.air.condense(dt,this.water,m)
      this.water.surface(dt,this.air,wind,m,e)
      const vaporBefore=this.water.vaporWorkJ
      const before=this.water.mechanical()
      const prior=before+(this.earth?.mechanicalJ??0)
      this.water.advance(dt,m,before)
      const bounds=this.earth?.settle(dt)
      if(bounds&&this.earth){
        this.regraded=bounds
        this.fire.regrade(this.earth.frame)
        this.structures.regrade(this.earth.frame,bounds)
      }
      this.exchange(bodies,parcels,dt,m)
      this.fire.embers.loads=bodies
      this.fire.advance(dt,wind,rain,m,snow)
      this.air.react(dt,m,(p,j)=>this.radiate(p,j))
      this.structures.flood(this.water,!!this.earth)
      // A moving beam can transfer tens of litres between adjacent
      // columns. Finish its wake before resolving displaced volumes,
      // buoyancy and the atmospheric lower boundary on that same stage.
      changed=this.resolveStructures(wind,m,e,actor)
      const tow=this.structures.tow(this.water,dt,e,warm)
      const contacts=this.water.layout(bodies.values())
      const drop=prior+(this.water.vaporWorkJ-vaporBefore)-this.water.mechanical()-(this.earth?.mechanicalJ??0)-this.water.carriedJ-tow
      // Survey the water, bed and suspended grains together. Kinetic and
      // gravitational energy at an outlet leave the control volume once.
      e.exchangeWork(-this.water.transferredJ)
      e.transportJ-=this.water.carriedJ-this.water.transferredJ
      // Any excess mechanical energy remains visible as an error in
      // the ledger. It must never be booked as a fictitious inflow.
      if(drop>0)e.recordLoss('runoffJ',Math.max(0,drop-this.water.bedHeat(drop,m,this.air)))
      this.water.float(bodies.values(),this.air,m,e,contacts)
      this.air.waterline(this.water)
      e.recordLoss('airJ',this.air.advance(dt,wind,m,e))
      this.dirty=true
    }else{
      this.water.float(bodies.values(),this.air,m,e)
      changed=this.resolveStructures(wind,m,e,actor)
    }
    if(actor)this.water.wade(actor,e,DT,warm)
    if(update){
      this.structures.blow(EVERY*DT,wind,e)
      this.grid.frontier.needsField=false
    }
    return changed
  }

  private resolveStructures(wind:Vec3,m:MatterStats,e:EnergyLedger,actor?:FieldCharacter){
    this.structures.resolve(wind,m)
    const before=this.structures.mechanical()
    const changed=this.structures.refresh(actor)
    if(changed)e.transportJ+=this.structures.mechanical()-before
    return changed
  }

  snapshot(wind:Vec3):OutdoorFrame{
    const field=this.fire.snapshot(),water=this.water.snapshot()
    const was=this.sampledWind
    if(this.dirty||!this.sampledAir||this.sampledAt!==this.air.version||!was||
      was.x!==wind.x||was.y!==wind.y||was.z!==wind.z||this.sampledAir.windMask!==this.grid.windMask(wind)){
      this.sampledAir=this.air.snapshot(wind)
      this.sampledWind={...wind}
      this.sampledAt=this.air.version
      this.dirty=false
    }
    return {...water,...field,...this.sampledAir,transfer:this.grid.frontier.snapshot(),earth:this.earth?.frame,
      erosionWork:this.earth?.erosionWork,radius:this.grid.radius,members:this.structures.snapshot(),
      thermalJ:water.thermalJ+field.thermalJ+this.air.heatJ+this.air.latentJ,airHeatJ:this.air.heatJ,
      chemicalJ:field.chemicalJ+this.air.chemicalJ,
      mechanicalJ:this.structures.mechanical()+this.air.kineticJ+water.mechanicalJ+(this.earth?.mechanicalJ??0)}
  }
}
