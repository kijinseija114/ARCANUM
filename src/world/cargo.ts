import { AMBIENT_C, PROPERTIES, type MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import { Chamber, ATM, FRESH_O2, STEAM_BASE } from './atmosphere'
import { bubble, exchangeOutside, type AirPort } from './gas-port'
import { DT } from './arena'
import { AmberLayer, AMBER } from './fuel'
import { latentHeat, phase, STEAM_CP } from './enthalpy'
import { liquidHeat } from './water-heat'
import { oxidise } from './smoke'
import type { WorldEffect } from '../contracts/world'

export const rho=1000
export const oilRatio=AMBER.density/rho
export const iceRatio=917/rho
const fusion=PROPERTIES.Ice.latent
const melt=liquidHeat(1,0)

// Extensive fields copied proportionally on splitting or advecting gas.
// The dry inventory already includes unburnt vapour and spent gases.
export const stocks=['dry','oxygenKg','smokeKg','gasFuelJ','fuelVaporKg','steam','sensible'] as const
function sendGas(from:Chamber,to:Chamber,fraction:number){
  for(const key of stocks){
    const q=from[key]*fraction
    from[key]-=q
    to[key]+=q
  }
}

// One well mixed gas phase, plus the liquid cells nearest to its surface.
export class Pocket {
  readonly gas:Chamber
  evaporated=0
  openings=0
  readonly ports=new Map<Chamber|AirPort|undefined,{dry:number;wet:number}>()
  constructor(readonly cells:Cargo[]) {
    const r=cells[0].dx*Math.cbrt(cells.length)*.5
    this.gas=new Chamber({center:vec3(0,0,0),half:vec3(r,r,r),burstPa:Infinity})
    this.resize()
  }

  get occupiedM3(){return this.cells.reduce((sum,c)=>sum+c.volume,0)/rho}
  resize(stats?:MatterStats) {
    this.gas.resizeGas(this.occupiedM3,stats)
  }

  localCenter(){
    let w=0,x=0,y=0,z=0
    for(const c of this.cells) {
      const vol=c.voidL
      w+=vol
      x+=c.p.x*vol
      y+=c.p.y*vol
      z+=c.p.z*vol
    }
    return w>0?vec3(x/w,y/w,z/w):this.cells[0].p
  }

  react(stats:MatterStats,effects:WorldEffect[]){
    const g=this.gas
    g.hot=false
    let oilChange=0
    for(const c of this.cells) {
      if(!c.oil.kg)continue
      if(c.filled && !c.neighbors.some(n=>n.pocket===this && n.base>c.base && n.volume<1e-10))continue
      const area=c.dx*c.dx
      const film=Math.min(1,c.oil.depth/.0004)
      const before=c.oil.kg
      c.oil.exchangeSkin(g,stats,c.oil.kg+c.voidL*oilRatio,area*film)
      oilChange+=before-c.oil.kg
      if(c.oil.temperatureC>=290)g.hot=true
    }
    // Exchange at the receding film is internal to a fixed-volume vessel.
    // exchangeSkin already transfers the latent and sensible energies.
    // Update the space available to the mixture without a second piston
    // stroke or fictitious work on the outside atmosphere.
    if(oilChange) g.volume=g.freeVolume(this.occupiedM3)
    oxidise(g,false,stats,effects)
  }

  vent(lid:number,stats:MatterStats) {
    this.gas.outflow=0
    if(!lid) return
    for(const [port,{dry,wet}] of this.ports){
      this.exchange(lid,stats,dry,wet,port)
      if(port&&'field' in port)bubble(this.gas,port,lid,DT,stats)
    }
  }

  private exchange(lid:number,stats:MatterStats,dry:number,wet:number,port?:Chamber|AirPort) {
    const gas=this.gas,pressure=port?.pressure??ATM
    const dp=gas.pressure-pressure
    // A submerged mouth can gulp air under suction, but cannot vent
    // the compressed gas until it is uncovered by the outgoing liquid.
    const area=lid*(dry+(dp<0 ? .28*wet : 0))
    if(!area) return
    if(port instanceof Chamber) {
      const air=port
      const from=dp>0?gas:air,to=dp>0?air:gas
      const mass=from.dry+from.steam,density=mass/from.volume
      const flow=.65*area*Math.sqrt(2*density*Math.abs(dp))*DT
      const eq=Math.abs(dp)/from.pressure/(1+from.volume/to.volume)
      const fraction=Math.min(.95,flow/mass,eq)
      sendGas(from,to,fraction)
      if(dp>0)gas.outflow+=mass*fraction/DT
      // Equal-volume turbulent mixing still transports vapour at zero
      // gauge pressure, even after a flame has used up the local oxygen.
      const sweep=Math.min(.15*lid*dry*DT,.1*Math.min(air.volume,gas.volume))
      for(const key of stocks) {
        const q=sweep*(gas[key]/gas.volume-air[key]/air.volume)
        gas[key]-=q
        air[key]+=q
      }
      return
    }
    const density=pressure/(287.05*293.15)
    const pass=(fraction:number,incoming:number,jetPa=0,speed=0)=>{
      if(!port){gas.exchange(fraction,incoming,stats);return}
      const out=gas.volume*fraction
      exchangeOutside(gas,port.field,port.point,port.normal,{
        out,back:incoming/density,incomingKg:incoming,swept:jetPa>0?out:0,speed,dp:jetPa
      },stats)
    }
    // Clean gas inside can receive smoke or vapour even when there
    // is no net through-flow. A flooded port has zero exposed area.
    const different=port&&(Math.abs(gas.sensible)>1e-8||Math.abs(gas.oxygen-FRESH_O2)>1e-10||
      port.field.air.reaches(port.point))
    if(dry&&(gas.gasFuelJ||gas.smokeKg||gas.steam||different)){
      const swept=Math.min(.1*gas.volume,.15*lid*dry*DT)
      pass(swept/gas.volume,pressure*swept/(287.05*293.15))
    }
    const delta=gas.pressure-pressure
    if(Math.abs(delta)<1e-6) return
    const upstream=delta>0?(gas.dry+gas.steam)/gas.volume:port?density:1.204
    const flow=.65*area*Math.sqrt(2*upstream*Math.abs(delta))*DT
    if(delta>0)pass(Math.min(.99,delta/gas.pressure,flow/(gas.dry+gas.steam)),0,delta,flow/(area*DT*upstream))
    else {
      // A compressed or cooled mixture need not equilibrate at room
      // temperature. Limit incoming mass by the final mixture pressure.
      let lo=0, hi=flow
      const capacity=gas.capacity
      for(let i=0;i<24;i++){
        const m=(lo+hi)*.5
        const p=(gas.weight+m*287.05)*(293.15+gas.sensible/(capacity+718*m))/gas.volume
        if(p>pressure) hi=m
        else lo=m
      }
      pass(0,lo)
    }
  }
}

class Oil extends AmberLayer {
  constructor(private dx:number){super()}
  get area(){return this.dx*this.dx}
  get depth(){return this.kg/(this.area*AMBER.density)}
}

export class Cargo {
  readonly neighbors:Cargo[]=[]
  pocket!:Pocket
  parent?:Cargo
  group=-1
  filled=false
  readonly oil:Oil
  kg=0
  heatJ=0
  base=0
  head=0
  span=0
  top=0
  available=0
  specific=0
  oilAvailable=0
  oilSpecific=0
  waterReceived=0
  oilReceived=0
  room=0
  constructor(readonly p:Vec3, readonly dx:number){this.oil=new Oil(dx)}
  get ice(){return Math.min(this.kg,Math.max(0,(melt*this.kg-this.heatJ)/fusion))}
  get waterVolume(){return this.kg+this.ice*(1/iceRatio-1)}
  // Volumes in litres, numerically equal to kg of water.
  get volume(){return this.waterVolume+this.oil.kg/oilRatio}
  get voidL(){return Math.max(0,rho*this.dx**3-this.volume)}
  get mass(){return this.kg+this.oil.kg}
  get temperatureC(){
    return this.kg>0 ? phase({material:'Ice',thermalMass:this.kg,heat:this.heatJ,
      boilingC:this.pocket.gas.boilingC}).temperatureC : 20
  }
  get mobileHeat(){return this.kg ? Math.max(melt,this.heatJ/this.kg) : 0}

  prepare(cap:number) {
    const level=this.waterVolume
    this.head=this.base+this.span*(level+this.oil.kg)/cap
    this.top=this.base+this.span*this.volume/cap
    this.available=this.kg-this.ice
    this.specific=this.mobileHeat
    this.oilAvailable=this.oil.kg
    this.oilSpecific=this.oil.kg?this.oil.energy/this.oil.kg:0
    this.room=cap-this.volume
  }

  moveWater(to:Cargo,kg:number) {
    const q=this.specific*kg
    this.available-=kg
    to.room-=kg
    this.kg-=kg
    this.heatJ-=q
    to.kg+=kg
    to.waterReceived+=kg
    to.heatJ+=q
  }
  moveOil(to:Cargo,kg:number) {
    const q=this.oilSpecific*kg
    this.oilAvailable-=kg
    to.room-=kg/oilRatio
    this.oil.kg-=kg
    this.oil.energy-=q
    to.oil.kg+=kg
    to.oilReceived+=kg
    to.oil.energy+=q
  }

  // Conduction through the oil-water contact patch, bounded by both
  // sensible capacities, followed by vaporisation on the local boiling curve.
  exchange(oily:Cargo,area:number) {
    if(!this.kg || !oily.oil.kg) return
    const a=this.kg*PROPERTIES.Ice.cp,b=oily.oil.kg*AMBER.cp
    const q=(oily.oil.temperatureC-this.temperatureC)*Math.min(a*b/(a+b),140*area*DT)
    this.heatJ+=q
    oily.oil.energy-=q
  }
  boil(stats:MatterStats) {
    const gas=this.pocket.gas
    if(!this.kg || this.heatJ<=liquidHeat(this.kg,gas.boilingC)) return
    const boilingC=gas.boilingC
    const latent=latentHeat({material:'Ice',thermalMass:this.kg,heat:this.heatJ,boilingC})
    const excess=this.heatJ-liquidHeat(this.kg,boilingC)
    if(excess<1e-9) return
    const m=Math.min(this.kg,excess/latent)
    const q=m===this.kg ? this.heatJ : m*(STEAM_BASE+STEAM_CP*(boilingC-AMBIENT_C))
    this.kg-=m
    this.heatJ-=q
    gas.steam+=m
    gas.sensible+=q-m*STEAM_BASE
    this.pocket.evaporated+=m
    stats.evaporatedKg+=m
    stats.vaporJ+=m*latent
  }
}

// An immiscible pair can invert even in a completely full bottle. Exchange
// equal volumes across a face, bounded by the reduced-gravity wave speed.
// Room released by ordinary flux is not reused until the next sweep.
export function transport(e:{a:Cargo;b:Cargo;u:number;oilU:number},dt:number,dx:number){
  const {a,b}=e
  if(a.oilAvailable || b.oilAvailable){
    const high=a.base>b.base?a:b, low=high===a?b:a
    const speed=Math.sqrt((1-oilRatio)*(high.base-low.base))
    const vol=Math.min(high.available,low.oilAvailable/oilRatio,
      rho*dx*dx*speed*dt)
    if(vol>1e-12) {
      high.moveWater(low,vol)
      low.moveOil(high,vol*oilRatio)
      high.room+=vol
      low.room+=vol
    }
    e.oilU=(e.oilU+(a.top-b.top)*dt/dx)*Math.exp(-9*dt)
    const from=e.oilU>0?a:b,to=from===a?b:a
    if(to.room>1e-12 && from.oilAvailable>1e-12)
      from.moveOil(to,Math.min(to.room*oilRatio,from.oilAvailable*Math.min(.32,Math.abs(e.oilU)*dt/dx)))
    else e.oilU=0
  } else e.oilU=0
  e.u=(e.u+(a.head-b.head)*dt/dx)*Math.exp(-5*dt)
  const from=e.u>0?a:b,to=from===a?b:a
  if(to.room>1e-12 && from.available>1e-12)
    from.moveWater(to,Math.min(to.room,from.available*Math.min(.32,Math.abs(e.u)*dt/dx)))
  else e.u=0
}
