import {emptyMechanicalLosses,type ControlVolume,type EnergyFrame,type WorldFrame} from '../contracts/world'
import type {TransportTotals} from '../contracts/outdoors'
import type {FieldWorld} from '../world/field'
import {AMBER} from '../world/fuel'
import {emptyTransport,type Frontier} from '../world/frontier'

interface Stock extends ControlVolume {
  initialJ:number
  storedJ:number
  losses:ReturnType<typeof emptyMechanicalLosses>
  solverGainJ:number
}

type Addresses=Iterable<{world:FieldWorld}>

function emptyStock():Stock{
  return {initialJ:0,storedJ:0,solverGainJ:0,internalChangeJ:0,mechanicalChangeJ:0,outsideHeatJ:0,outsideWorkJ:0,conversionJ:0,dissipatedJ:0,losses:emptyMechanicalLosses()}
}
const lossKeys=Object.keys(emptyMechanicalLosses()) as (keyof Stock['losses'])[]
function include(s:Stock,e:EnergyFrame){
  s.initialJ+=e.initialJ
  s.storedJ+=e.totalJ
  s.solverGainJ+=e.solverGainJ??0
  const c=e.control
  s.internalChangeJ+=c.internalChangeJ
  s.mechanicalChangeJ+=c.mechanicalChangeJ
  s.outsideHeatJ+=c.outsideHeatJ
  s.outsideWorkJ+=c.outsideWorkJ
  s.conversionJ+=c.conversionJ
  s.dissipatedJ+=c.dissipatedJ
  for(const k of lossKeys)s.losses[k]+=c.losses[k]
}
function freight(t:TransportTotals){
  // heatJ already includes latent heat, airborne embers and radiation.
  const internalJ=t.heatJ+t.solidFuelJ+t.gasFuelJ+t.oilKg*AMBER.fuel
  const mechanicalJ=t.waterJ+t.kineticJ+t.solidMechanicalJ+t.oilMechanicalJ
  return {internalJ,mechanicalJ,totalJ:internalJ+mechanicalJ}
}

// Independent of local residuals and the difference between sent/received
// counters. Sum actual inventories, including packets in both mailboxes.
// A restart removes the old stock and supplies the fresh starting stock.
// Only cumulative numbers outlive the old Rapier world.
export class RouteBalance {
  private readonly retired=emptyStock()
  private readonly sent=emptyTransport()
  private readonly delivered=emptyTransport()
  private readonly discarded=emptyTransport()
  private resets=0
  retire(frame:WorldFrame,border:Frontier|undefined,next:Frontier|undefined){
    if(frame.energy)include(this.retired,frame.energy)
    this.resets++
    if(!border)return
    border.rehome(next,this.discarded)
    border.tally({sent:this.sent,delivered:this.delivered,pending:emptyTransport()})
  }
  transport(regions:Addresses){
    const totals={sent:{...this.sent},delivered:{...this.delivered},pending:emptyTransport(),discarded:{...this.discarded}}
    const carry=emptyTransport()
    for(const {world} of regions)world.frontier?.tally(totals,carry)
    return totals
  }
  read(regions:Addresses){
    const all={...this.retired,storedJ:0,losses:{...this.retired.losses}}
    const pending=emptyTransport(),carry=emptyTransport()
    let addresses=0,unmeasured=0
    for(const {world} of regions){
      addresses++
      if(world.frame.energy)include(all,world.frame.energy)
      else unmeasured++
      world.frontier?.inTransit(pending,carry)
    }
    const transit=freight(pending),removed=freight(this.discarded)
    const resetJ=this.retired.storedJ+removed.totalJ
    const externalJ=all.outsideHeatJ+all.outsideWorkJ
    const thermalErrorJ=all.internalChangeJ+transit.internalJ+removed.internalJ-all.outsideHeatJ+all.conversionJ
    const mechanicalErrorJ=all.mechanicalChangeJ+transit.mechanicalJ+removed.mechanicalJ-all.outsideWorkJ-all.conversionJ
    return {...all,addresses,unmeasured,resets:this.resets,resetJ,discardedJ:removed.totalJ,externalJ,
      transitJ:transit.totalJ,transitInternalJ:transit.internalJ,transitMechanicalJ:transit.mechanicalJ,
      thermalErrorJ,mechanicalErrorJ,errorJ:thermalErrorJ+mechanicalErrorJ}
  }
}
