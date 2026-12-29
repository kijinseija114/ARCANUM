import type {Verge} from './regions/verge'
import type { WorldFrame } from '../contracts'
import {chances,type VillageClock,type WeatherOdds} from './calendar'
import type { FieldWorld } from '../world/field'
import { regionIds, type RegionId } from './atlas/routes'
import { joins } from './atlas/joins'
import type {Frontier} from '../world/frontier'
import {RouteBalance} from './routeBalance'
import {prepareFieldFactory} from '../world'
import {loadRegion,modelRegion} from './regions'
import {streetWindows} from './streetWindows'
import {chapters,fieldOptions,freeIndex} from './journey'

// One owner per free-roam address, including the active address. A challenge
// always owns its own world. A quiet address is suspended. An active fire,
// drifting plume, falling structure or moving flood keeps its own solver
// and climate even after the traveller has crossed a district boundary.
function unsettled(f:WorldFrame){
  const a=f.outdoors
  if(f.air?.some(c=>c.steamKg>.00001||(c.smokeKg??0)>.000001||Math.abs(c.temperatureC-20)>.02||c.oxygen<.203||
    (c.gasFuelJ??0)>1||Math.abs(c.pressurePa-101325)>1))return true
  if(!a)return !!f.bodies.some(b=>b.burning)
  if((a.steamKg??0)>1e-5||(a.gasFuelJ??0)>1||a.embers.length||a.smokeKg>1e-5||a.cover.some(c=>c.watts||c.temperatureC>100)||
     a.members.some(m=>!m.broken&&(m.watts||m.temperatureC>100||m.moving)))return true
  if(f.bodies.some(b=>b.burning||(b.role==='test'||b.role==='debris')&&
    ((b.temperatureC??20)>100||Math.hypot(b.velocity.x,b.velocity.y,b.velocity.z)>.08||b.displacedM3&&Math.abs(b.velocity.y)>.01))||
    f.groundOil?.some(o=>o.burning||
    Math.hypot(o.velocity.x,o.velocity.y,o.velocity.z)>.01))return true
  // Even if the last sheet has come to rest, the bed still owns work
  // for at most two more hydraulic stages before it settles the grains.
  if(a.erosionWork?.heldJ)return true
  if(a.waterKg>.001&&a.runoff.some(p=>p.depthM>1e-5&&Math.abs(p.vx)+Math.abs(p.vz)>.001))return true
  if(Math.abs(a.airHeatJ??0)>30||a.air.some(c=>c.mist>.0001||Math.abs(c.gustX)+Math.abs(c.gustZ)+Math.abs(c.windY??0)>.1||
     c.layers?.some(s=>Math.abs(s.vy)>.08||s.oxygen<.201||Math.abs(s.temperatureC-20)>.03)))return true
  if(f.vessels?.some(v=>v.gasBurnJ))return true
  return f.basins?.some(b=>b.cells.some(c=>c.oilBurning)||b.bankCells&&b.spilledKg>0&&a.waterKg>.001)||
    f.water?.some(p=>p.kg>.001&&(!p.grounded||Math.hypot(p.velocity.x,p.velocity.y,p.velocity.z)>.01))
}

interface Address {world:FieldWorld;climate:WeatherOdds;rest?:WorldFrame;border?:Frontier;wake?:boolean;parent?:string}
type Site=()=>Address
export class TravelWorlds {
  private readonly regions = new Map<string,Address>()
  private accounts=new RouteBalance()
  private closed=false
  private elapsed=0
  private sites=new Map<RegionId,Site>()
  private survey?:Promise<void>
  private installWindows?:(world:FieldWorld)=>void
  private charts=new Map<RegionId,Omit<Verge,'edge'|'frame'>>()
  verges(id:RegionId):Verge[]{
    const out:Verge[]=[]
    for(const edge of joins(id)){
      const q=this.charts.get(edge.id)
      if(q)out.push({edge,...q,frame:this.regions.get(edge.id)?.world.frame})
    }
    return out
  }

  // Only CPU descriptions are needed at a distance. The first incoming
  // parcel builds that neighbour, even if it has never been discovered.
  surveyRoads(){
    return this.survey??=this.prepare()
  }
  private async prepare(){
    const [create,regions,{furnish}]=await Promise.all([
      prepareFieldFactory(),Promise.all(regionIds.map(id=>loadRegion(id))),import('./regions/imperial/rooms')
    ])
    if(this.closed)return
    for(const region of regions){
      const {area,id}=region
      this.charts.set(id,{area,spec:fieldOptions(chapters[freeIndex],area).outdoors,draw:region.model?.buildVerge})
      this.sites.set(id,()=>({
        world:create(fieldOptions(chapters[freeIndex],area)),climate:region.model?.climate??chances
      }))
      if(id==='capital'&&region.model?.doors){
        const {doors}=region.model
        this.installWindows=world=>{
          const street=world.street
          if(!street||street.fronts)return
          street.fronts=streetWindows(doors,area.height,(door,side,wake)=>{
            const key=id+'/'+door.id
            let room=this.regions.get(key)
            if(!room&&wake&&!this.closed){
              const place=modelRegion(id,furnish(door))
              room={world:create(fieldOptions(chapters[freeIndex],place.area)),climate:place.model.climate??chances}
              this.regions.set(key,room)
              this.bind(key,room)
            }
            if(room&&wake)room.wake=true
            return room?.world.facade?.shutter(side)
          })
          world.publishAir?.()
        }
        const city=this.regions.get(id)
        if(city)this.installWindows(city.world)
      }
    }
  }

  private bind(address:string,a:Address){
    a.world.onRebuilt=before=>{
      this.accounts.retire(before,a.border,a.world.frontier)
      a.rest=undefined
      this.bind(address,a)
    }
    if(address==='capital')this.installWindows?.(a.world)
    if(a.world.facade&&address.includes('/')){
      const city=address.split('/')[0] as RegionId
      a.parent=city
      let street=this.regions.get(city)
      if(!street){
        street=this.sites.get(city)?.()
        if(street){
          this.regions.set(city,street)
          this.bind(city,street)
        }
      }
      a.world.facade.connect(street?.world.street)
    }
    const border=a.border=a.world.frontier,id=address as RegionId
    if(!border)return
    if(!regionIds.includes(id)){border.publish(this.elapsed);return}
    for(const e of joins(id)){
      border.link(e.from,e.to,e.offset,()=>{
        if(this.closed)return
        let target=this.regions.get(e.id)
        if(!target){
          target=this.sites.get(e.id)?.()
          if(!target)return
          this.regions.set(e.id,target)
          this.bind(e.id,target)
        }
        return target.world.frontier
      },()=>this.regions.get(e.id)?.world.frontier)
    }
    border.publish(this.elapsed)
  }

  async visit(address:string, fresh:()=>Promise<FieldWorld>, retry=false,climate=chances) {
    const old=this.regions.get(address)
    if (old && !retry) return old.world
    const next=await fresh()
    if (this.closed) { next.dispose(); throw new Error('旅途已经结束') }
    // A parcel may have woken this address during the asynchronous load.
    const current=this.regions.get(address)
    if(current?.world===next)return next
    if(current){
      if(!retry){next.dispose();return current.world}
      this.accounts.retire(current.world.frame,current.border,next.frontier)
      current.world.dispose()
    }
    const entry={world:next,climate}
    this.regions.set(address,entry)
    this.bind(address,entry)
    return next
  }

  advanceVillage(active:FieldWorld,clock:VillageClock) {
    // Don't step neighbours first created halfway through a sweep.
    const street=active.facade?.openToStreet?[...this.regions.values()].find(a=>a.world===active)?.parent:undefined
    const advance=(entry:Address)=>{
      const {world}=entry
      if(!entry.parent){
        const {wind,rain,snow}=clock.read(entry.climate)
        world.setWind?.(wind)
        world.setPrecipitation?.(rain,snow)
      }
      world.step()
    }
    for(const [id,entry] of [...this.regions]){
      const {world}=entry
      if(entry.border!==world.frontier)this.bind(id,entry)
      if(entry.parent)world.facade?.connect(this.regions.get(entry.parent)?.world.street)
      const arrival=id===street||entry.wake||entry.border?.waiting||entry.border?.seam?.pending||entry.border?.needsField||world.facade?.active
      entry.wake=false
      if(world===active){entry.rest=undefined;continue}
      if(!arrival&&entry.rest===world.frame)continue
      if(!arrival&&id!=='village'&&!unsettled(world.frame)){
        entry.rest=world.frame
        continue
      }
      advance(entry)
    }
    // A collision on the last active bank can wake a shore that was
    // asleep at the beginning of this sweep. Settle its matching impulse.
    for(const entry of this.regions.values())if(entry.border?.seam?.pending)advance(entry)
    // A distant room may share an exterior street, never another
    // room's indoor coordinates. Commit all exchanges before sampling
    // the next wind so entry order cannot grant a second inhale.
    const rooms=[...this.regions.entries()].filter(([,a])=>a.parent).sort(([a],[b])=>a<b?-1:a>b?1:0)
    const update=new Set<Address>()
    for(const [,room] of rooms){
      const city=this.regions.get(room.parent!)
      if(city&&room.world.facade?.settle()){
        update.add(city)
        update.add(room)
      }
    }
    // A door may be moved from either address, even when both volumes
    // contain clean air and no tracer has been exchanged on this step.
    const city=this.regions.get('capital')
    if(city?.world.street?.fronts&&city.world.street.fronts.snapshot()!==city.world.frame.fronts)update.add(city)
    for(const entry of update){
      entry.wake=true
      entry.world.publishAir?.()
    }
    for(const [,room] of rooms)room.world.facade?.publish()
    this.elapsed++
    for(const {border} of this.regions.values())border?.publish(this.elapsed)
  }

  // At the shared clock boundary, every shipment is either retained by a
  // receiver or owned by exactly one queue. Local losses have no shipment.
  // Include sleeping and newly awakened addresses without loading,
  // stepping or exposing a mutable simulation to diagnostics.
  *snapshots(){
    for(const [address,{world}] of this.regions)yield [address,world.frame] as const
  }
  transport(){
    return this.accounts.transport(this.regions.values())
  }
  balance(){
    return this.accounts.read(this.regions.values())
  }

  dispose() {
    this.closed=true
    for(const {world} of this.regions.values())world.dispose()
    this.regions.clear()
    this.accounts=new RouteBalance()
    this.sites.clear()
    this.installWindows=undefined
    this.charts.clear()
  }
}
