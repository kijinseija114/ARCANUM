import {WATER_LATENT_VAPOR_J_KG,type MatterStats} from '../contracts/materials'
import {liquidHeat} from './water-heat'
import type {VapourLoad} from '../contracts/outdoors'
import {ATM,STEAM_BASE} from './atmosphere'
import {AMBER} from './fuel'

export function latent(a:VapourLoad){
  return a.steamKg*STEAM_BASE+a.fuelVaporKg*AMBER.latent
}

// Same saturation curve as a chamber wall. Only the bottom air volume
// touches the ground. Latent heat warms the parcel and limits further
// condensation. A monotone solve keeps this explicit step below equilibrium.
export function groundDew(steam:number,q:number,capacity:number,volume:number,dt:number){
  if(steam<.001*volume)return
  const t=293.15+q/capacity
  const saturated=(T:number)=>ATM*Math.exp(WATER_LATENT_VAPOR_J_KG/461.5*(1/373.15-1/T))*volume/(461.5*T)
  const excess=steam-saturated(t)
  if(excess<1e-10||t>=373.15||t<273.15)return
  const liquid=liquidHeat(1,t-273.15)
  const release=STEAM_BASE-liquid
  let lo=0,hi=excess
  for(let i=0;i<19;i++){
    const kg=(lo+hi)*.5
    if(steam-kg>saturated(t+kg*release/capacity))lo=kg
    else hi=kg
  }
  const kg=lo*(1-Math.exp(-dt*2.8))
  if(kg>1e-12)return {kg,heat:kg*liquid,release:kg*release}
}

// A port or boiling film first reports discharge to the ambient reservoir.
// Reverse that booking only for material retained inside the outdoor domain.
export function ambient(m:MatterStats,a:VapourLoad,sign:1|-1){
  m.ambientJ+=sign*latent(a)
  m.escapedSteamKg+=sign*a.steamKg
  if(a.fuelVaporKg)m.escapedFuelKg=(m.escapedFuelKg??0)+sign*a.fuelVaporKg
  if(a.gasFuelJ)m.escapedFuelJ=(m.escapedFuelJ??0)+sign*a.gasFuelJ
}

class Components {
  readonly steam:Float64Array
  readonly oil:Float64Array
  readonly gas:Float64Array
  constructor(n:number){
    this.steam=new Float64Array(n)
    this.oil=new Float64Array(n)
    this.gas=new Float64Array(n)
  }
  clear(){
    this.steam.fill(0)
    this.oil.fill(0)
    this.gas.fill(0)
  }
}

// Allocated only in regions with steam, unburnt wood gases or oil vapour.
// Mist is a short-lived visual tracer. These stores have no optical decay.
export class Vapours implements VapourLoad {
  state:Components
  private next:Components
  readonly flame:Float64Array
  steamKg=0
  fuelVaporKg=0
  gasFuelJ=0
  private lost:VapourLoad={steamKg:0,fuelVaporKg:0,gasFuelJ:0}
  constructor(n:number){
    this.state=new Components(n)
    this.next=new Components(n)
    this.flame=new Float64Array(n)
  }
  get busy(){return this.steamKg>0||this.gasFuelJ>0||this.fuelVaporKg>0}
  has(j:number){return this.state.steam[j]||this.state.gas[j]||this.state.oil[j]}
  put(j:number,a:VapourLoad){
    this.state.steam[j]+=a.steamKg
    this.state.oil[j]+=a.fuelVaporKg
    this.state.gas[j]+=a.gasFuelJ
    this.steamKg+=a.steamKg
    this.fuelVaporKg+=a.fuelVaporKg
    this.gasFuelJ+=a.gasFuelJ
  }
  part(j:number,f:number){
    if(!this.has(j))return
    return {steamKg:this.state.steam[j]*f,fuelVaporKg:this.state.oil[j]*f,gasFuelJ:this.state.gas[j]*f}
  }
  withdraw(j:number,f:number){
    const a=this.part(j,f)
    if(a){
      this.state.steam[j]-=a.steamKg
      this.state.oil[j]-=a.fuelVaporKg
      this.state.gas[j]-=a.gasFuelJ
      this.steamKg-=a.steamKg
      this.fuelVaporKg-=a.fuelVaporKg
      this.gasFuelJ-=a.gasFuelJ
    }
    return a
  }
  begin(){
    this.next.clear()
    this.lost.steamKg=this.lost.fuelVaporKg=this.lost.gasFuelJ=0
  }
  move(a:number,b:number,f:number){
    this.next.steam[b]+=f*this.state.steam[a]
    this.next.oil[b]+=f*this.state.oil[a]
    this.next.gas[b]+=f*this.state.gas[a]
  }
  escape(a:VapourLoad){
    this.lost.steamKg+=a.steamKg
    this.lost.fuelVaporKg+=a.fuelVaporKg
    this.lost.gasFuelJ+=a.gasFuelJ
  }
  end(m?:MatterStats){
    const prior=this.state
    this.state=this.next
    this.next=prior
    const {steam,oil,gas}=this.state
    let water=0,fuel=0,chemical=0
    for(let j=0;j<steam.length;j++){
      // Keep even discarded traces in the boundary budget. Never round
      // oil mass independently from its share of chemical energy.
      if(steam[j]<1e-11){
        this.lost.steamKg+=steam[j]
        steam[j]=0
      }else water+=steam[j]
      if(gas[j]<1e-5&&oil[j]<1e-11){
        this.lost.gasFuelJ+=gas[j]
        this.lost.fuelVaporKg+=oil[j]
        gas[j]=oil[j]=0
      }else{
        chemical+=gas[j]
        fuel+=oil[j]
      }
    }
    this.steamKg=water
    this.fuelVaporKg=fuel
    this.gasFuelJ=chemical
    if(m)ambient(m,this.lost,1)
  }
}
