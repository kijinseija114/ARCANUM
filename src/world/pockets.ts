import type { MatterStats } from '../contracts/materials'
import { DT } from './arena'
import { Cargo, Pocket, oilRatio, rho, stocks } from './cargo'
import { ATM } from './atmosphere'

const discharge=.62

// Liquid plugs cut the air graph. A flooded voxel follows the nearest free
// surface for pressure sampling, without becoming a gas connection itself.
export function partition(cells:Cargo[],pockets:Pocket[],stats?:MatterStats) {
  let changed=!pockets.length
  for(const c of cells) {
    // Resolve only throats at least as large as Chamber's gas-volume
    // floor. A tiny trailing meniscus cannot recreate a new air pocket.
    const full=c.voidL<=.005*rho*c.dx**3
    changed ||= c.filled!==full
    c.filled=full
  }
  if(!changed) {
    for(const p of pockets) p.resize(stats)
    return
  }
  const groups:Cargo[][]=[],queue:Cargo[]=[]
  for(const c of cells){c.group=-1;c.parent=undefined}
  function explore(seed:Cargo,flooded:boolean) {
    const i=groups.length,part=[seed]
    seed.group=i
    for(const c of part) {
      if(!flooded) queue.push(c)
      for(const n of c.neighbors) if(n.group<0 && n.filled===flooded){
        n.group=i
        part.push(n)
      }
    }
    groups.push(part)
  }
  for(const c of cells) if(!c.filled && c.group<0) explore(c,false)
  for(const c of queue) for(const n of c.neighbors) if(n.group<0){
    n.group=c.group
    n.parent=c
    groups[c.group].push(n)
    queue.push(n)
  }
  // If every cell of an isolated cavity is flooded, keep its original
  // trapped charge in the same numerical minimum volume as Chamber.
  for(const c of cells) if(c.group<0) explore(c,true)
  if(pockets.length && pockets.every(p=>p.cells.every(c=>c.group===p.cells[0].group)
    && groups[p.cells[0].group].length===p.cells.length)) {
    for(const p of pockets) p.resize(stats)
    return
  }
  const next=groups.map(part=>new Pocket(part))
  if(pockets.length && stats) remap(pockets,next,stats)
  for(const c of cells) c.pocket=next[c.group]
  pockets.splice(0,pockets.length,...next)
}

// Assign each old gas inventory to its descendants by *current* free
// volume. Merge extensive quantities before the adiabatic volume step.
// Changing labels alone must neither heat gas nor import fresh air.
function remap(old:Pocket[],next:Pocket[],stats:MatterStats) {
  for(const p of next) {
    for(const key of stocks)p.gas[key]=0
    p.gas.volume=0
  }
  const empty=new Set(next)
  for(const p of old) {
    let total=0
    const targets=new Map<Pocket,number>()
    for(const c of p.cells) {
      const target=next[c.group]
      const weight=c.filled?0:c.voidL
      targets.set(target,(targets.get(target)??0)+weight)
      total+=weight
    }
    // An entire pocket may have been swept into its neighbour. Route it
    // to the nearest part of that same connected cavity, never outdoors.
    if(!total) {
      total=p.cells.length
      for(const c of p.cells) {
        const t=next[c.group]
        targets.set(t,(targets.get(t)??0)+1)
      }
    }
    for(const [target,weight] of targets) {
      if(weight<=0) continue
      const fraction=weight/total
      for(const key of stocks)target.gas[key]+=p.gas[key]*fraction
      target.gas.volume+=p.gas.volume*fraction
      target.gas.gasBurnJ+=p.gas.gasBurnJ*fraction
      target.gas.oilBurnedKg+=p.gas.oilBurnedKg*fraction
      target.evaporated+=p.evaporated*fraction
      empty.delete(target)
    }
  }
  if(empty.size) throw new Error('气室重分区丢失来源')
  for(const p of next) p.resize(stats)
}

// A pressure difference can displace an incompressible slug even if the
// trunk is completely full. Shift equal volumes along the flooded path.
// The pneumatic compliance on both sides limits the pressure impulse.
export function displacePlugs(pockets:Pocket[],stats:MatterStats) {
  if(pockets.length<2)return
  for(const pocket of pockets) for(const c of pocket.cells) for(const b of c.neighbors){
    if(c.group>=b.group || !c.parent && !b.parent) continue
    const path=[c]
    while(path.at(-1)!.parent)path.push(path.at(-1)!.parent!)
    path.reverse().push(b)
    while(path.at(-1)!.parent)path.push(path.at(-1)!.parent!)
    const cap=rho*c.dx**3
    const head=(a:Cargo)=>a.pocket.gas.pressure+rho*(a.base+a.span*(a.waterVolume+a.oil.kg)/cap)
    const dp=head(path[0])-head(path.at(-1)!)
    if(Math.abs(dp)<1e-4)continue
    if(dp<0)path.reverse()
    const from=path[0].pocket,to=path.at(-1)!.pocket
    if(path[0].mass<=1e-10)path.shift()
    const stiffness=(p:Pocket)=>p.gas.pressure*(1+p.gas.weight/p.gas.capacity)/p.gas.volume
    const available=Math.abs(dp)/(stiffness(from)+stiffness(to))
    const volumeRate=discharge*c.dx*c.dx*Math.sqrt(2*Math.abs(dp)/(rho*path.length))
    let litres=Math.min(.35*cap,.55*rho*available,rho*volumeRate*DT,path.at(-1)!.voidL)
    for(let i=0;i<path.length-1;i++) {
      const a=path[i]
      a.prepare(cap)
      litres=Math.min(litres,a.available+a.oilAvailable/oilRatio)
    }
    if(litres<1e-10)continue
    for(let i=path.length-2;i>=0;i--){
      const a=path[i],target=path[i+1]
      const water=Math.min(a.available,litres)
      a.moveWater(target,water)
      a.moveOil(target,Math.min(a.oilAvailable,(litres-water)*oilRatio))
    }
    from.resize(stats)
    to.resize(stats)
  }
}

// A flooded path is a damped hydraulic resistor. Gas expansion first
// compresses the opposite bubble and lifts/accelerates liquid in the vessel.
// The unresolved head loss is viscous heat in the *receiving* liquid, never
// a credit to the gas or to a separate compartment behind a solid baffle.
export class HydraulicCircuit {
  static build(cells:Cargo[]) {
    const seen=new Set<Cargo>(),out:HydraulicCircuit[]=[]
    for(const c of cells) if(!seen.has(c)){
      const pool=[c]
      seen.add(c)
      for(const a of pool) for(const b of a.neighbors) if(!seen.has(b)){
        seen.add(b)
        pool.push(b)
      }
      out.push(new HydraulicCircuit(pool))
    }
    return out
  }
  private active=false
  sloshJ=0
  private before=0
  private readonly previous:Float64Array
  private readonly chambers=new Set<Pocket>()
  private constructor(readonly cells:Cargo[]){this.previous=new Float64Array(cells.length*6)}
  private gasWorkState(){
    let e=0
    this.chambers.clear()
    for(const {pocket:p} of this.cells) if(!this.chambers.has(p)){
      this.chambers.add(p)
      e+=p.gas.sensible+ATM*p.gas.volume
    }
    return e
  }
  begin(specificJ:(c:Cargo)=>number) {
    this.active=this.sloshJ>0 || this.cells.some(c=>c.pocket!==this.cells[0].pocket)
    if(!this.active)return
    this.before=this.gasWorkState()
    for(const c of this.cells) {
      c.waterReceived=c.oilReceived=0
      this.before+=specificJ(c)*c.mass
    }
  }
  // The ordinary free-surface sweep can run back through a wet face in
  // the same step as a pressure-driven plug. Bound it by the available
  // pressure work and actual kinetic head, before repartitioning gas.
  saveFlow() {
    if(!this.active || this.chambers.size<2)return
    let i=0
    const a=this.previous
    for(const c of this.cells){
      a[i++]=c.kg
      a[i++]=c.heatJ
      a[i++]=c.oil.kg
      a[i++]=c.oil.energy
      a[i++]=c.waterReceived
      a[i++]=c.oilReceived
    }
  }
  limitFlow(specificJ:(c:Cargo)=>number) {
    if(!this.active || this.chambers.size<2)return
    const a=this.previous
    for(let step=0;step<16;step++) {
      let budget=this.before+this.sloshJ
      for(const p of this.chambers){
        const g=p.gas
        const next=g.freeVolume(p.occupiedM3)
        budget-=g.sensible+g.compressionWorkJ(next)+ATM*next
      }
      for(const c of this.cells)budget-=specificJ(c)*c.mass
      if(budget>=-1e-9)break
      // Scale the entire transfer, including sensible heat and the
      // receiving masses. A rejected pump stroke never changes inventory.
      let i=0
      const scale=step===15?0:.5
      for(const c of this.cells){
        c.kg=scale*c.kg+(1-scale)*a[i++]
        c.heatJ=scale*c.heatJ+(1-scale)*a[i++]
        c.oil.kg=scale*c.oil.kg+(1-scale)*a[i++]
        c.oil.energy=scale*c.oil.energy+(1-scale)*a[i++]
        c.waterReceived=scale*c.waterReceived+(1-scale)*a[i++]
        c.oilReceived=scale*c.oilReceived+(1-scale)*a[i++]
      }
    }
  }
  finish(specificJ:(c:Cargo)=>number,stats:MatterStats) {
    if(!this.active)return
    let work=this.before-this.gasWorkState(),kg=0,received=0
    for(const c of this.cells) {
      work-=specificJ(c)*c.mass
      c.waterReceived=Math.min(c.waterReceived,c.kg)
      c.oilReceived=Math.min(c.oilReceived,c.oil.kg)
      received+=c.waterReceived+c.oilReceived
      kg+=c.mass
    }
    if(!kg)return
    // The jet retains Cd² of the pressure head as unresolved circulation.
    // Reversing the flow can spend this kinetic energy, never sensible heat.
    // Speed damping is 5/s, as for transport(); kinetic energy decays twice
    // as fast. Any unpayable overshoot remains visible to the world ledger.
    const mobile=Math.max(0,this.sloshJ+work)
    const local=received>1e-10?(1-discharge**2)*Math.max(0,work):0
    this.sloshJ=(mobile-local)*Math.exp(-10*DT)
    if(this.sloshJ<1e-9)this.sloshJ=0
    const loss=mobile-this.sloshJ
    if(loss<=0)return
    // The jet thermalises at its destination. Decaying circulation warms
    // the participating mass even when the next transfer is just a drop.
    const jet=local?local/received:0,drag=(loss-local)/kg
    for(const c of this.cells) {
      c.heatJ+=jet*c.waterReceived+drag*c.kg
      c.oil.energy+=jet*c.oilReceived+drag*c.oil.kg
    }
    stats.vesselHydraulicJ=(stats.vesselHydraulicJ??0)+loss
  }
}
