import { JOULES_PER_MP, type EnergyFrame, type WorldFrame } from '../contracts/world'
import type { Body } from './arena'
import type { Atmosphere } from './atmosphere'
import type { Basin } from './basin'
import type { Rooms } from './rooms'
import type { Vessel } from './vessel'
import { kinetic } from './dynamics'
import { coldEnergy } from './enthalpy'
import { AMBER } from './fuel'

export function rigidJ(b:Body) {
  if (!b.dynamic || b.flowing) return 0
  const r=b.rigid, w=r.angvel()
  let e=kinetic(b.mass,r.linvel())+9.81*b.mass*r.gravityScale()*r.worldCom().y
  if(w.x || w.y || w.z) {
    const i=r.effectiveAngularInertia()
    e+=.5*(w.x*w.x*i.m11+w.y*w.y*i.m22+w.z*w.z*i.m33)
      +w.x*w.y*i.m12+w.x*w.z*i.m13+w.y*w.z*i.m23
  }
  return e
}

export function solverJ(bodies:Iterable<Body>,vessels:readonly Vessel[]) {
  let e=0
  for(const b of bodies) e+=rigidJ(b)
  for(const v of vessels) e+=v.rigidEnergyJ
  return e
}

// The control volume is a single live world. A parcel's enthalpy is already
// owned by its parent body. A floe borrows its mass from the basin cells.
// Read actual inventories independently of the cumulative boundary counters.
export class EnergyLedger {
  private start?:{internal:number;mechanical:number}
  radiationJ=0
  driveWorkJ=0
  airWorkJ=0
  transportJ=0
  ventWorkJ=0
  solverLossJ=0
  characterWorkJ=0
  numericalLossJ=0

  read(frame:WorldFrame,bodies:Iterable<Body>,gas:Atmosphere,rooms:Rooms,basins:readonly Basin[]):EnergyFrame {
    const m=frame.matter!, p=frame.magic?.physics
    let thermalJ=m.condensateKg*coldEnergy(1), chemicalJ=0, chargeJ=0, mechanicalJ=0, waveJ=0, losses=0
    for(const b of bodies) {
      thermalJ+=b.heat
      chemicalJ+=b.fuelJ
      if(b.shape!=='Plasma') chargeJ+=b.charge*JOULES_PER_MP
      mechanicalJ+=rigidJ(b)
    }
    for(const group of [gas.cells,rooms.cells]) for(const c of group) {
      thermalJ+=c.heat
      chemicalJ+=c.gasFuelJ
    }
    for(const c of frame.fuelPools??[]) {
      thermalJ+=c.thermalJ
      chemicalJ+=c.chemicalJ
    }
    for(const c of frame.water??[]) mechanicalJ+=kinetic(c.kg,c.velocity)+c.kg*9.81*c.position.y
    for(const c of frame.groundOil??[]) {
      thermalJ+=c.heatJ
      chemicalJ+=c.kg*AMBER.fuel
      mechanicalJ+=kinetic(c.kg,c.velocity)+c.kg*9.81*c.position.y
    }
    for(const b of frame.basins??[]) {
      thermalJ+=b.pendingJ
      mechanicalJ+=b.mechanicalJ??0
      losses+=b.dissipatedJ??0
      for(const c of b.cells) {
        thermalJ+=c.heatJ+(c.oilHeatJ??0)
        chemicalJ+=(c.oilKg??0)*AMBER.fuel
      }
    }
    for(const b of basins) if(b.pipe) {
      waveJ+=b.pipe.energyJ
      losses+=b.pipe.dissipatedJ+b.pipe.valveLossJ+b.pipe.diffusionJ
    }
    mechanicalJ+=waveJ
    for(const v of frame.vessels??[]) {
      thermalJ+=v.heatJ+(v.oilJ??0)+(v.gasJ??0)+v.pendingJ
      chemicalJ+=(v.oilKg??0)*AMBER.fuel+(v.gasFuelJ??0)
      mechanicalJ+=v.mechanicalJ??0
    }

    const internal=thermalJ+chemicalJ+chargeJ
    const first=this.start??={internal,mechanical:mechanicalJ}
    const initialJ=first.internal+first.mechanical
    // Combustion, latent heat, pressure and impact are internal transfers.
    // An open boundary can carry negative sensible heat, relative to 20 °C.
    const heatIn=m.heatingJ+(m.coolingWorkJ??0)+(m.draftJ??0)+m.fuelImportedJ+(p?.injectedJ??0)
    const heatOut=m.ambientJ+m.removedHeatJ+m.fuelReturnedJ+(m.escapedFuelJ??0)
      +(p?.dissipatedJ??0)+this.radiationJ+(p?.ventedJ??0)
    const conversion=m.gasWorkJ+(p?.pressureJ??0)-m.impactJ-(m.vesselHydraulicJ??0)-(m.compressionJ??0)
    const thermalErrorJ=internal-first.internal+heatOut-heatIn+conversion
    const driveWorkJ=this.driveWorkJ+(m.tippingJ??0)
    const work=driveWorkJ+this.transportJ+this.airWorkJ+(m.atmosphereWorkJ??0)
    losses+=this.solverLossJ+this.characterWorkJ+this.numericalLossJ
    const mechanicalErrorJ=mechanicalJ-first.mechanical+losses-work-conversion-this.ventWorkJ
    const inputJ=heatIn+Math.max(0,work)+Math.max(0,-heatOut)
    const outputJ=Math.max(0,heatOut)+losses+Math.max(0,-work)-this.ventWorkJ
    return {thermalJ,chemicalJ,chargeJ,mechanicalJ,totalJ:internal+mechanicalJ,initialJ,inputJ,outputJ,
      errorJ:thermalErrorJ+mechanicalErrorJ,thermalErrorJ,mechanicalErrorJ,
      characterWorkJ:this.characterWorkJ,numericalLossJ:this.numericalLossJ,
      solverLossJ:this.solverLossJ,driveWorkJ,airWorkJ:this.airWorkJ,transportJ:this.transportJ,waveJ}
  }
}
