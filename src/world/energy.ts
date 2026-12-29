import { JOULES_PER_MP, emptySolverLosses, type EnergyFrame, type WorldFrame } from '../contracts/world'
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
  return movingJ(b)
}

export function movingJ(b:Body,velocity?:Body['incoming']){
  const r=b.rigid, w=r.angvel()
  let e=kinetic(b.mass,velocity??r.linvel())+9.81*b.mass*r.gravityScale()*r.worldCom().y
  if(w.x || w.y || w.z) {
    const i=r.effectiveAngularInertia()
    e+=.5*(w.x*w.x*i.m11+w.y*w.y*i.m22+w.z*w.z*i.m33)
      +w.x*w.y*i.m12+w.x*w.z*i.m13+w.y*w.z*i.m23
  }
  return e
}

// Immediately before the contact solve 'incoming' is the just-sampled
// velocity. Afterwards impulses may have changed any of the bodies.
export function solverJ(bodies:Iterable<Body>,vessels:readonly Vessel[],before=false) {
  let e=0
  for(const b of bodies) if(b.dynamic&&!b.flowing)e+=movingJ(b,before?b.incoming:undefined)
  for(const v of vessels) e+=v.rigidEnergyJ
  return e
}

// The control volume is a single live world. A parcel's enthalpy is already
// owned by its parent body. A floe borrows its mass from the basin cells.
// Read actual inventories independently of the cumulative boundary counters.
export class EnergyLedger {
  private start?:{internal:number;outsideHeat:number;outsideFuel:number;mechanical:number}
  radiationJ=0
  driveWorkJ=0
  airWorkJ=0
  transportJ=0
  riverWorkJ=0
  riverImpulseJ=0
  private regionalJ=0
  // A neighbouring world, including a street on the other side of a
  // door, performs work on this volume but not on the whole journey.
  exchangeWork(joules:number){
    this.transportJ+=joules
    this.regionalJ+=joules
  }
  ventWorkJ=0
  private readonly channels=emptySolverLosses()
  private solverTotal=0
  get solverLossJ(){return this.solverTotal}

  // Preserve the scalar sum in the order in which the events occurred.
  // The sum of the separate columns can be used to cross-check it.
  recordLoss(kind:keyof typeof this.channels,joules:number){
    this.channels[kind]+=joules
    this.solverTotal+=joules
  }
  solverGainJ=0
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
    if(frame.outdoors)mechanicalJ+=frame.outdoors.mechanicalJ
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
    const detail={...this.channels,basinJ:losses,pipeResistanceJ:0,pipeValveJ:0,pipeDiffusionJ:0,
      limiterJ:this.numericalLossJ,characterJ:this.characterWorkJ}
    for(const b of basins) if(b.pipe) {
      detail.pipeResistanceJ+=b.pipe.dissipatedJ
      detail.pipeValveJ+=b.pipe.valveLossJ
      detail.pipeDiffusionJ+=b.pipe.diffusionJ
      waveJ+=b.pipe.energyJ
      losses+=b.pipe.dissipatedJ+b.pipe.valveLossJ+b.pipe.diffusionJ
    }
    mechanicalJ+=waveJ
    for(const v of frame.vessels??[]) {
      thermalJ+=v.heatJ+(v.oilJ??0)+(v.gasJ??0)+v.pendingJ
      chemicalJ+=(v.oilKg??0)*AMBER.fuel+(v.gasFuelJ??0)
      mechanicalJ+=v.mechanicalJ??0
    }

    // Deduct the reference inventories before summing. The unburned
    // district can store tens of GJ. Adding a change of a few joules in
    // a small vessel to that stock first loses the low bits on every sum.
    const outsideFuel=frame.outdoors?.chemicalJ??0
    const outsideHeat=frame.outdoors?.thermalJ??0
    const internal=thermalJ+chemicalJ+chargeJ
    const first=this.start??={internal,outsideHeat,outsideFuel,mechanical:mechanicalJ}
    const initialJ=first.internal+first.outsideHeat+first.outsideFuel+first.mechanical
    thermalJ+=outsideHeat
    chemicalJ+=outsideFuel
    // Combustion, latent heat, pressure and impact are internal transfers.
    // An open boundary can carry negative sensible heat, relative to 20 °C.
    const exchange=frame.outdoors?.transfer
    const supply=m.heatingJ+(m.coolingWorkJ??0)+(m.draftJ??0)+m.fuelImportedJ+(p?.injectedJ??0)
    const exhaust=m.ambientJ+m.removedHeatJ+m.fuelReturnedJ+(m.escapedFuelJ??0)+
      (p?.dissipatedJ??0)+this.radiationJ+(p?.ventedJ??0)
    const heatIn=supply+(m.facadeHeatInJ??0)+(m.facadeFuelInJ??0)+(exchange?.incoming.heatJ??0)+
      AMBER.fuel*(exchange?.incoming.oilKg??0)+(exchange?.incoming.solidFuelJ??0)+(exchange?.incoming.gasFuelJ??0)
    const heatOut=exhaust+(m.facadeHeatOutJ??0)+(m.facadeFuelOutJ??0)+(exchange?.outgoing.heatJ??0)+
      AMBER.fuel*(exchange?.outgoing.oilKg??0)+(exchange?.outgoing.solidFuelJ??0)+(exchange?.outgoing.gasFuelJ??0)
    const conversion=m.gasWorkJ+(m.bucklingWorkJ??0)+(p?.pressureJ??0)-m.impactJ-(m.riverHeatJ??0)-(m.vesselHydraulicJ??0)-(m.compressionJ??0)
    const internalChangeJ=internal-first.internal+(outsideHeat-first.outsideHeat)+(outsideFuel-first.outsideFuel)
    const thermalErrorJ=internalChangeJ+heatOut-heatIn+conversion
    const driveWorkJ=this.driveWorkJ+(m.tippingJ??0)
    const work=driveWorkJ+this.transportJ+this.airWorkJ+(m.atmosphereWorkJ??0)
    losses+=this.solverLossJ+this.characterWorkJ+this.numericalLossJ
    const mechanicalErrorJ=mechanicalJ-first.mechanical+losses-work-conversion-this.ventWorkJ
    const inputJ=heatIn+Math.max(0,work)+Math.max(0,-heatOut)
    const outputJ=Math.max(0,heatOut)+losses+Math.max(0,-work)-this.ventWorkJ
    const control={internalChangeJ,mechanicalChangeJ:mechanicalJ-first.mechanical,
      outsideHeatJ:supply-exhaust,outsideWorkJ:work-this.regionalJ+this.ventWorkJ-losses,dissipatedJ:losses,losses:detail,conversionJ:conversion}
    return {thermalJ,chemicalJ,chargeJ,mechanicalJ,totalJ:internal+outsideHeat+outsideFuel+mechanicalJ,initialJ,inputJ,outputJ,control,
      errorJ:thermalErrorJ+mechanicalErrorJ,thermalErrorJ,mechanicalErrorJ,
      riverWorkJ:this.riverWorkJ,riverImpulseJ:this.riverImpulseJ,
      characterWorkJ:this.characterWorkJ,numericalLossJ:this.numericalLossJ,
      solverLossJ:this.solverLossJ,solverGainJ:this.solverGainJ,driveWorkJ,airWorkJ:this.airWorkJ,transportJ:this.transportJ,waveJ}
  }
}
