import {vec3,type Vec3} from '../contracts/values'
import {AMBIENT_OXYGEN,type MatterStats} from '../contracts/materials'
import type {OutdoorAir} from './outdoor-air'
import type {Outdoors} from './outdoors'
import type {Chamber} from './atmosphere'
import type {VapourLoad} from '../contracts/outdoors'
import {latent} from './air-mixture'
import type {EnergyLedger} from './energy'
import type {Throat} from './enclosure'
import {streetAperture as opening,type StreetFace,type StreetSmoke} from '../contracts/world'
import {DT} from './arena'

// Room coordinates can be larger than the plot on the street. Only
// clear area common to the two apertures admits flow. Face velocities
// rotate, without scaling. A small street window cannot exhaust a whole
// wall's worth of gas simply because the room is larger on the inside.
export interface FacadeSpec {
  x:number;z:number;yaw:number;scale:number
  windows?:readonly {u:number;half:number}[]
}
interface Budget {matter:MatterStats;energy:EnergyLedger}
export interface Shutter {
  readonly part:StreetFace['part']
  readonly open:boolean
  readonly broken:boolean
  readonly smoke?:StreetSmoke
  readonly port?:Vec3
  canMove():boolean
  swing(open:boolean):void
  strike(joules:number):void
}
export interface Fronts {
  snapshot():readonly StreetFace[]
  at(point:Vec3):Shutter|undefined
}
export interface Street extends Budget {outside:Outdoors;wind:()=>Vec3;fronts?:Fronts}

class Port {
  wind=vec3(0,0,0)
  pressure=0
  temperature=20
  out=0
  back=0
  oxygen=0
  smoke=0
  steam=0
  vapor=0
  gas=0
  heat=0
  volume=0
  momentum=0
  work=0
  point:Vec3
  dry=1
  private readonly centre:Vec3
  private readonly half:number
  readonly normal:Vec3
  readonly areaFactor:number
  private c:number
  private s:number

  constructor(private cell:Chamber,center:Vec3,spec:FacadeSpec,base:number,panel:Throat['panel']){
    this.c=Math.cos(spec.yaw)
    this.s=Math.sin(spec.yaw)
    this.normal=vec3(this.s,0,this.c)
    // Clear the exterior wall, including at a rotated plot corner.
    let u=center.x*spec.scale,y=center.y
    this.half=cell.spec.half.y
    this.areaFactor=Math.min(1,spec.scale)
    if(spec.windows&&panel&&(panel.part==='door'||panel.part==='window')){
      const w=panel.part==='window'?spec.windows[panel.center.x<0?0:1]:undefined
      const aperture=w?opening.window:opening.door
      const sx=(w?.half??opening.door.halfX)/panel.half.x,sy=aperture.halfY/panel.half.y
      u=(w?.u??0)+(center.x-panel.center.x)*sx
      y=aperture.y+(center.y-panel.center.y)*sy
      this.half*=sy
      this.areaFactor=Math.min(1,sx)*Math.min(1,sy)
    }
    this.centre=this.point=vec3(spec.x+this.c*u+this.s*opening.out,y+base,spec.z-this.s*u+this.c*opening.out)
  }
  waterline(air:OutdoorAir){
    const lip=air.aperture(this.centre,this.half)
    this.dry=lip.open
    this.point=lip.point
  }
  sample(air:OutdoorAir,wind:Vec3){
    this.waterline(air)
    const v=air.sample(this.point,wind)
    this.wind=vec3(this.c*v.x-this.s*v.z,v.y,this.s*v.x+this.c*v.z)
    this.pressure=air.pressure(this.point)
    this.temperature=air.temperature(this.point)
  }
  // Collect the four short room substeps. Chamber.exchange already removes
  // this material. Retaining it here until the barrier avoids a second copy.
  vent(out:number,back:number,sweep:number,speed:number,dp:number){
    const a=this.cell,k=out/a.volume
    this.out+=out
    this.back+=back
    this.oxygen+=a.oxygen*out
    this.smoke+=a.smokeKg*k
    this.steam+=a.steam*k
    this.vapor+=a.fuelVaporKg*k
    this.gas+=a.gasFuelJ*k
    this.heat+=a.sensible*k
    if(sweep>1e-12&&dp>1e-7){
      this.volume+=sweep
      this.momentum+=sweep*speed
      const work=Math.min(.2*dp*sweep,.001*a.capacity*a.temperature)
      this.work+=work
      return work
    }
    return 0
  }

  settle(st:Street,inside:Budget,flux:Map<number,StreetSmoke>,panel?:Throat['panel']){
    if(!this.out&&!this.back)return false
    const {point:p,cell:a}=this,{air,grid}=st.outside
    const i=grid.at(p.x,p.z)
    const incoming=air.intake(p,this.back)
    air.exhaust(p,this.out,this.back,this.out?this.oxygen/this.out:0)
    if(this.smoke||this.steam)st.outside.emit(p,this.smoke,this.steam)
    if(this.volume>0){
      const work=air.jet(p,this.normal,this.momentum/this.volume,this.volume,this.work)
      a.sensible-=work
      inside.matter.gasWorkJ+=work
      inside.energy.exchangeWork(-work)
      st.energy.exchangeWork(work)
    }
    const exported=air.exchangeHeat(i,p.y-grid.bed[i],this.heat)
    // The chamber books exhausted sensible enthalpy to ambient first.
    // Redirect only the amount actually accepted by the street cell.
    inside.matter.ambientJ-=exported
    if(incoming)a.inhale(incoming)
    const received=incoming?.heatJ??0,soot=incoming?.smoke??0
    if(panel)panel.smokeFlux+=(soot-this.smoke)/DT
    // Keep the two counterflows. Their difference can be zero with
    // dense smoke still pouring out above an inflowing lower layer.
    if((soot||this.smoke)&&panel&&(panel.part==='door'||panel.part==='window')){
      const side=panel.part==='door'?0:Math.sign(panel.center.x)
      let f=flux.get(side)
      if(!f){
        f={intoRoom:0,intoStreet:0,inletY:0,outletY:0}
        flux.set(side,f)
      }
      f.intoRoom+=soot
      f.intoStreet+=this.smoke
      f.inletY+=soot*p.y
      f.outletY+=this.smoke*p.y
    }
    const load=air.layer(p)>=0&&(this.steam||this.gas)?
      {steamKg:this.steam,fuelVaporKg:this.vapor,gasFuelJ:this.gas}:undefined
    if(load)air.retain(air.layer(p),load,inside.matter)
    function record(source:MatterStats,receiver:MatterStats,q:number,m:number,mix?:VapourLoad){
      if(mix){
        q+=latent(mix)
        source.facadeSteamOutKg=(source.facadeSteamOutKg??0)+mix.steamKg
        receiver.facadeSteamInKg=(receiver.facadeSteamInKg??0)+mix.steamKg
        source.facadeVaporOutKg=(source.facadeVaporOutKg??0)+mix.fuelVaporKg
        receiver.facadeVaporInKg=(receiver.facadeVaporInKg??0)+mix.fuelVaporKg
        source.facadeFuelOutJ=(source.facadeFuelOutJ??0)+mix.gasFuelJ
        receiver.facadeFuelInJ=(receiver.facadeFuelInJ??0)+mix.gasFuelJ
      }
      if(q){
        source.facadeHeatOutJ=(source.facadeHeatOutJ??0)+q
        receiver.facadeHeatInJ=(receiver.facadeHeatInJ??0)+q
      }
      if(m){
        source.facadeSmokeOutKg=(source.facadeSmokeOutKg??0)+m
        receiver.facadeSmokeInKg=(receiver.facadeSmokeInKg??0)+m
      }
    }
    record(inside.matter,st.matter,exported,this.smoke,load)
    record(st.matter,inside.matter,received,soot,incoming?.vapours)
    const deficit=this.out*AMBIENT_OXYGEN-this.oxygen
    const changed=deficit>1e-10||!!(load||incoming?.vapours||exported||received||soot||incoming?.missing||this.smoke||this.steam||this.work)
    this.out=this.back=this.oxygen=this.smoke=this.steam=this.heat=this.vapor=this.gas=0
    this.work=this.volume=this.momentum=0
    return changed
  }
}

// At a travel barrier, withdraw each accepted inlet exactly once from
// the actual street grid, then sample all ports for the next tick.
// Both frames publish the exchange together before the next step.
export class Facade {
  private ports=new Map<Throat,Port>()
  private handles=new Map<number,Shutter>()
  private flux=new Map<number,StreetSmoke>()
  private street?:Street
  private open=false
  constructor(private spec:FacadeSpec,private inside:Budget,private hinge:(side:number)=>Shutter|undefined){}
  shutter(side:number){
    const leaf=this.handles.get(side)??this.hinge(side)
    if(leaf&&!this.handles.has(side))this.handles.set(side,leaf)
    return leaf
  }
  smoke(side:number){return this.flux.get(side)}
  get openToStreet(){return this.open}
  get active(){
    if(!this.open||!this.street)return false
    const wind=this.street.wind()
    return this.street.outside.air.busy||!!(wind.x||wind.y||wind.z)
  }
  connect(street?:Street){
    if(this.street===street)return
    this.ports.clear()
    this.flux.clear()
    this.open=false
    this.street=street
  }
  face(e:Throat,a:Chamber,center:Vec3){
    if(!this.street||e.b>=0||e.normal.z<.99)return
    let p=this.ports.get(e)
    if(!p){
      const {x,z}=this.spec,g=this.street.outside.grid
      p=new Port(a,center,this.spec,g.ground(x,z),e.panel)
      if(g.at(p.point.x,p.point.z)<0)return
      p.waterline(this.street.outside.air)
      this.ports.set(e,p)
    }
    return p
  }
  settle(){
    const st=this.street
    if(!st)return false
    let changed=false
    this.flux.clear()
    for(const [e,p] of this.ports)if(p.settle(st,this.inside,this.flux,e.panel))changed=true
    for(const [side,f] of this.flux){
      if(f.intoRoom+f.intoStreet<1e-11){this.flux.delete(side);continue}
      if(f.intoRoom)f.inletY/=f.intoRoom
      if(f.intoStreet)f.outletY/=f.intoStreet
      f.intoRoom/=DT
      f.intoStreet/=DT
    }
    if(changed)st.outside.invalidateAir()
    return changed
  }
  publish(){
    if(!this.street)return
    this.open=false
    const {outside,wind}=this.street
    for(const [e,p] of this.ports){
      if(!e.panel||e.panel.passable)this.open=true
      p.sample(outside.air,wind())
    }
  }
}
