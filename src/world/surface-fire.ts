import type { MatterStats } from '../contracts/materials'
import { DT, type Body } from './arena'
import { conductSensible, phase } from './enthalpy'
import type { Chamber } from './atmosphere'
import { AMBER, AmberLayer, type FilmAir } from './fuel'
import { PER_OXYGEN_KG } from './smoke'

export function oilContactBody(b:Body) {
  return !b.spent && !b.flowing && b.role!=='floor' && b.role!=='obstacle' &&
    b.role!=='character' && b.material!=='Field' && !!b.thermalMass
}

// Exposed surfaces share the local outdoor oxygen stock in free roam.
// A chamber instead owns the vapour and its own combustion reaction.
export abstract class SurfaceLayer extends AmberLayer {
  spark = false
  private flame = false
  powerW?:number
  private exterior = true
  get burning() { return this.exterior ? this.kg > 0 && this.flame : super.burning }

  // A burning wick or a hot solid can ignite the air boundary layer
  // without bringing the whole bath up to its ignition temperature.
  touchSolid(b:Body,area:number,stats:MatterStats) {
    if(b.material==='Plasma') {
      this.spark ||= b.heat>=16
      return false
    }
    const t=phase(b).temperatureC
    this.spark ||= b.burning || t>=480
    const limit=100*area*DT*Math.abs(t-this.temperatureC)
    const q=conductSensible(b,this.temperatureC,AMBER.cp*this.kg,limit,-40,400)
    b.heat-=q
    this.energy+=q
    stats.contactJ+=Math.abs(q)
    return true
  }

  // Return only heat actually deposited in a receiving solid or liquid.
  // The rest, including the sensible heat carried by the evaporated oil,
  // exits in the combustion products. Vaporisation and its reversal on
  // oxidation cancel within this step, as for Chamber.heat.
  react(air:Chamber|undefined,stats:MatterStats,maxKg:number,deposit?:(available:number)=>number,
    oxygen?:(requested:number,lit:boolean)=>number,outside?:FilmAir) {
    const lit=this.burning
    const ignition = this.spark || lit || this.temperatureC >= 290
    this.spark = false
    this.exterior = !air
    this.flame = false
    this.powerW=undefined
    if (air || !this.kg || !ignition || this.temperatureC < 4) {
      this.exchange(air,stats,maxKg,outside)
      return
    }
    // Interface evaporation and oxygen replenishment both limit the rate.
    // A wet but cold surface can quench a front even with fresh air.
    const areaDt = this.area * DT
    const supply = areaDt * .20 * PER_OXYGEN_KG / AMBER.fuel
    const flux = areaDt * Math.min(.42, .08 + .0015 * (this.temperatureC - 4))
    let dm = Math.min(this.kg, supply, flux)
    if(oxygen){
      const need=dm*AMBER.fuel/PER_OXYGEN_KG
      const taken=oxygen(need,lit)
      if(!taken){
        this.exchange(undefined,stats,maxKg,outside)
        return
      }
      if(taken<need)dm*=taken/need
    }
    const carried = dm === this.kg ? this.energy : dm * (this.energy/this.kg)
    const q = dm * AMBER.fuel
    this.powerW=q/DT
    this.kg -= dm
    this.energy -= carried
    this.flame = this.kg > 0
    const self = Math.min(q*.055,Math.max(0, this.kg*AMBER.cp*90 - this.energy))
    this.energy += self
    const coupled = deposit?.(.36*q) ?? 0
    stats.fuelEvaporatedKg = (stats.fuelEvaporatedKg ?? 0) + dm
    stats.fuelBurnedKg = (stats.fuelBurnedKg ?? 0) + dm
    stats.oxygenUsedKg += q / PER_OXYGEN_KG
    stats.gasBurnJ = (stats.gasBurnJ ?? 0) + q
    stats.chemicalJ += q
    stats.ambientJ += carried + q - coupled - self
  }
}
