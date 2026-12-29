import { AMBIENT_OXYGEN, PROPERTIES, type MatterStats } from '../contracts/materials'
import { airBand, airDepth, airMid, openDepth, openMid, windFraction, type AirColumn, type AirSlice, type VapourLoad } from '../contracts/outdoors'
import { vec3, type Vec3 } from '../contracts/values'
import type { EnergyLedger } from './energy'
import type { AirLoad, Side } from './frontier'
import {airKinetic} from './inflow'
import {AirWaterline} from './air-waterline'
import type { OutdoorGrid } from './outdoor-grid'
import {flowDrive} from './flow-drive'
import { AirProjection } from './air-projection'
import { Vapours, ambient, latent, groundDew } from './air-mixture'
import type {Overland} from './overland'
import { STEAM_CP } from './enthalpy'
import { AMBER } from './fuel'
import { gasReaction,PER_OXYGEN_KG } from './smoke'
import type {DragParcel} from './dynamics'

const rho=1.2,cp=1005,oxygen=.232*rho
const M=airDepth.map(h=>rho*h)
const layers=M.length
// Outgoing face order is -X, +X, -Z, +Z, sky. The floor is closed.
const edgeSide:readonly (Side|undefined)[]=[3,1,0,2,undefined]
// Sub-millimetre velocities are accounted for and dissipated by the
// transport step. If even putting all their energy in the lightest cell
// cannot resolve one, there is no bulk pressure or structural load.
const motion2=2.5e-7,minimumK=.5*Math.min(...M)*motion2
const step=1/15
const clamp=(v:number)=>Math.min(1,Math.max(0,v))

// A single inventory of soot, water mist, oxygen deficit and excess
// sensible heat in terrain-following voxels. The clean atmosphere is
// the reference state. Bulk velocity is background + local disturbance.
// Face fluxes are shared by every transported constituent.
export class OutdoorAir {
  readonly flow:AirProjection
  private readonly soot:Float64Array
  private readonly haze:Float64Array
  private readonly deficit:Float64Array
  private readonly heat:Float64Array
  private readonly u:Float64Array
  private readonly v:Float64Array
  private readonly w:Float64Array
  private readonly inc:Float64Array[]
  // A field tick updates every donor. Between ticks, a vent, evaporating
  // patch or spell changes only the touched column. 0 empty, 1 dirty,
  // 2 immutable reading at the current wind and terrain.
  private readonly occupied:Uint8Array
  // The 15 Hz pressure solve can redirect wind everywhere. Between
  // solves a jet, parcel or body impulse affects only its own column.
  readonly windChange:Float64Array
  windVersion=0
  projectedAt=0
  private tracerVersion=0
  // Steam, soot and enthalpy can change at 60 Hz even when a submerged
  // hull has zero aerodynamic drag and no pressure solve is due.
  get version(){return this.windVersion+this.tracerVersion}
  private readonly readings:(AirColumn|undefined)[]
  private readonly columnSmoke:Float64Array
  private readonly columnMissing:Float64Array
  // The open atmosphere transports a shortfall relative to clean air,
  // in kg of O2. Keep ventilation, reaction and entrainment distinct.
  private consumed=0
  private displaced=0
  private rooms=0
  private escaped=0
  private diluted=0
  private viewed?:Vec3
  private viewedMask?:readonly number[]
  private active=false
  private signedHeat=false
  private moving=false
  private combustionJ=0
  private previousWind?:Vec3
  private revision=-1
  private line?:AirWaterline
  // Sample once per hydraulic step, even if there is no smoke yet. A
  // resting pool is not a piston on the first fire after a long pause.
  waterline(water:Overland,initial=false){
    if(!this.line&&!water.present)return
    const line=this.line??=new AirWaterline(this.grid)
    if(line.sample(water,initial)){
      this.flow.waterline(line.peak?line.depth:undefined)
      this.revision=-1
    }
  }
  private volume(i:number,b:number){
    const water=this.line?.depth[i]
    return water?openDepth(b,water):airDepth[b]
  }
  private wet(i:number,y:number){
    const h=this.line?.depth[i]
    return h&&y<this.grid.bed[i]+h-1e-6
  }
  // A pocket swept against a closed roof has no open faces. Preserve
  // its tracers and a finite reference inertia until it can vent again.
  private mass(i:number,b:number){
    return rho*(this.volume(i,b)||airDepth[b])
  }
  private dt=step
  smokeOutKg=0
  kineticJ=0
  heatJ=0
  constructor(private readonly grid:OutdoorGrid){
    this.flow=new AirProjection(grid)
    this.occupied=new Uint8Array(grid.count)
    this.windChange=new Float64Array(grid.count)
    this.readings=new Array(grid.count)
    this.columnSmoke=new Float64Array(grid.count)
    this.columnMissing=new Float64Array(grid.count)
    const make=()=>new Float64Array(this.flow.size)
    this.soot=make()
    this.haze=make()
    this.deficit=make()
    this.heat=make()
    this.u=make()
    this.v=make()
    this.w=make()
    this.inc=Array.from({length:9},make)
  }
  get busy(){return this.active||this.moving}
  get windy(){return this.kineticJ>=minimumK||this.flow.solved}
  private mark(j:number){
    this.tracerVersion++
    this.occupied[j%this.grid.count]=1
    this.active=true
  }

  private mix?:Vapours
  private readonly pilots=new Set<number>()
  get latentJ(){return this.mix?latent(this.mix):0}
  get chemicalJ(){return this.mix?.gasFuelJ??0}
  private put(j:number,a:VapourLoad){
    if(!a.steamKg&&!a.gasFuelJ&&!a.fuelVaporKg)return
    ;(this.mix??=new Vapours(this.flow.size)).put(j,a)
    this.mark(j)
  }
  /** Capture an actual exhaust after its source has debited the inventory.
   * The remainder (e.g. a jet above the grid) retains the ambient booking. */
  retain(j:number,a:VapourLoad,m:MatterStats){
    if(j<0||j>=this.flow.size||(!a.steamKg&&!a.gasFuelJ&&!a.fuelVaporKg))return 0
    this.put(j,a)
    ambient(m,a,-1)
    return latent(a)
  }
  // Volumetric heat is metered against one occupied voxel. A concentrated
  // deposition can briefly heat a small kernel above the pilot threshold.
  thermalSite(p:Vec3){
    const j=this.layer(p)
    if(j<0)return
    const i=j%this.grid.count,b=Math.floor(j/this.grid.count)
    if(p.y<this.grid.bed[i]+(this.line?.depth[i]??0)||this.grid.interior[i]&(1<<b))return
    const capacity=this.mass(i,b)*cp
    const hot=this.heat[j]
    return {
      heatJ:hot,capacity,
      // Diffuse convection cannot create the hot kernel of a focused
      // spell. Bound a passive transfer by the voxel's sensible range.
      exchange:(q:number)=>this.exchangeHeat(i,p.y-this.grid.bed[i],q),
      apply:(q:number)=>{
        if(q>=.004*capacity*Math.max(0,526.85-hot/capacity))this.pilots.add(j)
        this.heat[j]+=q
        this.heatJ+=q
        if(q<0)this.signedHeat=true
        this.mark(j)
      }
    }
  }
  condense(dt:number,water:Overland,m:MatterStats){
    const a=this.mix
    if(!a||a.steamKg<1e-9)return
    const {count,interior,channel}=this.grid
    const steam=a.state.steam
    for(let i=0;i<count;i++){
      const b=airBand(water.depth(i)),j=i+b*count
      if(!steam[j]||channel[i]||interior[i]&(1<<b))continue
      const volume=this.volume(i,b)
      if(!volume)continue
      const film=groundDew(steam[j],this.heat[j],rho*volume*cp,volume,dt)
      if(!film)continue
      const work=water.dew(i,film.kg,film.heat)
      this.mark(j)
      steam[j]-=film.kg
      a.steamKg-=film.kg
      this.heat[j]+=film.release-work
      this.heatJ+=film.release-work
      m.gasWorkJ+=work
      m.dewKg=(m.dewKg??0)+film.kg
    }
  }
  spray(i:number,height:number,kg:number,m:MatterStats,workJ:number){
    // The pure enthalpy outlet does not own the mechanical inventory.
    // Capture it only where the gas solver accepts the vapour.
    m.gasWorkJ+=workJ
    m.ambientJ-=workJ
    this.steam(i,height,kg,m,kg*STEAM_CP*80-workJ)
  }
  // Heat, particles and tangential stress exchange at the same free
  // surface. The air is a finite voxel. The background wind is a forced
  // boundary and only pays its share of the impulse. No shear is applied
  // to a pore-water store, indoor volume or buried channel.
  surface(i:number,water:Overland,dt:number,wind:Vec3,m:MatterStats,e:EnergyLedger,
    vx:number,vz:number,inertial:boolean){
    const g=this.grid,h=water.depth(i),b=airBand(h),j=i+b*g.count
    if(!water.kg[i]||g.channel[i]||g.interior[i]&(1<<b)||h>11)return
    const volume=this.volume(i,b)
    if(!volume)return
    const area=Math.min(1,water.kg[i]),air=volume*rho,ca=air*cp,cw=4180*(water.kg[i]+water.soil[i])
    const mask=this.background(i,wind,g.bed[i]+h),bgX=wind.x*mask,bgZ=wind.z*mask
    const x=bgX+this.u[j]-vx,z=bgZ+this.w[j]-vz,speed=Math.hypot(x,z)
    const diff=20+this.heat[j]/ca-water.temperature(i)
    if(Math.abs(diff)>.00001){
      const capacity=ca*cw/(ca+cw)
      const q=diff*capacity*-Math.expm1(-(4.5+5*speed**.7)*area*dt/capacity)
      // At the boiling plateau the excess goes through the existing
      // phase solver, including a matching debit for the steam exhaust.
      const flux=q>0?water.absorb(i,Math.min(q,this.heat[j]+19*ca),m,
        (k,kg,stats,work)=>this.spray(k,h,kg,stats,work)):
        -water.release(i,Math.min(-q,340*ca-this.heat[j]),0)
      if(flux){
        this.heat[j]-=flux
        this.heatJ-=flux
        if(this.heat[j]<0)this.signedHeat=true
        m.contactJ+=Math.abs(flux)
        this.mark(j)
      }
    }
    if(this.soot[j]>0&&water.kg[i]>0){
      // Deposition velocity includes turbulent impaction and interception
      // by droplets. Return only particles, never the oxygen deficit.
      const deposition=.0015+.001*speed+.018*Math.min(1,this.haze[j]/(.005*volume))
      const q=this.soot[j]*-Math.expm1(-dt*area*deposition/volume)
      this.soot[j]-=q
      water.collectSoot(i,q)
      this.mark(j)
    }
    const kg=water.kg[i]
    if(!inertial||kg<1e-5||speed<.001)return
    // Integrate quadratic surface stress with the reduced mass. Relative
    // motion cannot reverse in one step. Its dissipation heats the air.
    const reduced=air*kg/(air+kg),drag=rho*.0018*area*speed*dt
    const k=drag/(1+drag/reduced),jx=k*x,jz=k*z
    if(jx*jx+jz*jz<1e-16)return
    const {work}=this.momentum(j,i,air,vec3(-jx,0,-jz),bgX,0,bgZ)
    e.airWorkJ+=work
    const dissipation=k*speed*speed*(1-.5*k/reduced)
    this.heat[j]+=dissipation
    this.heatJ+=dissipation
    m.gasWorkJ-=dissipation
    this.mark(j)
    return {x:jx,z:jz}
  }
  private displace(j:number,airKg:number){
    const b=Math.floor(j/this.grid.count)
    const added=Math.min(.232*airKg,Math.max(0,oxygen*this.volume(j%this.grid.count,b)-this.deficit[j]))
    this.deficit[j]+=added
    this.displaced+=added
  }
  steam(i:number,height:number,kg:number,m:MatterStats,sensible=kg*STEAM_CP*80){
    if(!kg||i<0||height>11)return
    const j=i+airBand(height)*this.grid.count
    this.retain(j,{steamKg:kg,fuelVaporKg:0,gasFuelJ:0},m)
    this.displace(j,kg*461.5/287.05)
    m.ambientJ-=this.warm(i,height,sensible)
    this.haze[j]+=kg
  }
  oil(p:Vec3,kg:number,m:MatterStats,sensible=0){
    const j=this.layer(p)
    if(!(kg>0)||j<0)return
    this.retain(j,{steamKg:0,fuelVaporKg:kg,gasFuelJ:kg*AMBER.fuel},m)
    this.displace(j,kg*AMBER.gasR/287.05)
    const i=j%this.grid.count
    m.ambientJ-=this.exchangeHeat(i,p.y-this.grid.bed[i],sensible)
  }
  dew(p:Vec3,requested:number,sensible:number){
    const j=this.layer(p),mix=this.mix
    if(j<0||!mix||requested<=0)return 0
    const {oil,gas}=mix.state
    const kg=Math.min(requested,oil[j],gas[j]/AMBER.fuel,sensible>0?this.heat[j]/sensible:Infinity)
    if(!(kg>0))return 0
    this.mark(j)
    oil[j]-=kg
    gas[j]=Math.max(0,gas[j]-kg*AMBER.fuel)
    mix.fuelVaporKg-=kg
    mix.gasFuelJ-=kg*AMBER.fuel
    this.heat[j]-=kg*sensible
    this.heatJ-=kg*sensible
    return kg
  }
  vapour(p:Vec3,kind:'steam_at'|'gas_fuel_at'|'fuel_vapor_at'){
    if(!this.mix)return 0
    const j=this.layer(p)
    if(j<0)return 0
    const {steam,gas,oil}=this.mix.state
    const i=j%this.grid.count,volume=this.volume(i,Math.floor(j/this.grid.count))
    if(!volume||this.wet(i,p.y))return 0
    return kind==='steam_at'?steam[j]:(kind==='gas_fuel_at'?gas[j]:oil[j])/volume
  }
  ignite(i:number,height:number){
    if(i>=0&&height<=11&&!this.wet(i,height+this.grid.bed[i]))this.pilots.add(i+airBand(height)*this.grid.count)
  }

  // The next ignition front depends on the previous hot cells only.
  // The same oxygen inventory is shared by plants, films and gas flames.
  react(dt:number,m:MatterStats,receive:(p:Vec3,budget:number)=>number){
    const mix=this.mix
    if(!mix?.gasFuelJ){
      if(mix)for(let j=0;j<mix.flame.length;j++)if(mix.flame[j]){this.mark(j);mix.flame[j]=0}
      this.pilots.clear()
      return
    }
    const {gas,oil,steam}=mix.state
    const {count,x,z,bed}=this.grid
    for(let j=0;j<gas.length;j++){
      const active=mix.flame[j]>0
      if(active)this.mark(j)
      mix.flame[j]=0
      if(gas[j]<1e-6||!active&&!this.pilots.has(j)&&this.heat[j]<=0)continue
      const b=Math.floor(j/count),i=j-b*count
      const volume=this.volume(i,b)
      if(!volume||this.grid.interior[i]&(1<<b))continue
      const available=oxygen*volume
      const o2=AMBIENT_OXYGEN*clamp(1-this.deficit[j]/available)
      const candidate=gasReaction(gas[j],oil[j],rho*volume+steam[j],steam[j],o2,active,
        this.pilots.has(j)||this.heat[j]>526.85*rho*volume*cp,dt)
      if(candidate<1e-6)continue
      const drawn=this.draw(j,candidate/PER_OXYGEN_KG,.14/AMBIENT_OXYGEN)
      const q=Math.min(gas[j],drawn*PER_OXYGEN_KG)
      if(!q)continue
      const used=oil[j]*(q/gas[j])
      oil[j]-=used
      gas[j]-=q
      mix.gasFuelJ-=q
      mix.fuelVaporKg-=used
      mix.flame[j]=q/dt
      m.fuelBurnedKg=(m.fuelBurnedKg??0)+used
      m.oxygenUsedKg+=drawn
      m.chemicalJ+=q
      m.gasBurnJ=(m.gasBurnJ??0)+q
      const soot=q/PROPERTIES.Wood.fuel*.006
      this.soot[j]+=soot
      m.smokeProducedKg=(m.smokeProducedKg??0)+soot
      const heat=q+used*AMBER.latent
      const h=openMid(b,this.line?.depth[i])
      const ground=receive(vec3(x[i],bed[i]+h,z[i]),.24*heat)
      m.ambientJ+=heat-ground-this.warm(i,h,.48*heat)
    }
    this.pilots.clear()
  }

  // Intersect an exterior opening with the local waterline. The gas
  // sample belongs at the centroid of the dry part of that opening.
  surfaceY(i:number){return this.grid.bed[i]+(this.line?.depth[i]??0)}
  aperture(p:Vec3,half:number){
    const i=this.grid.at(p.x,p.z),depth=this.line?.depth[i]
    if(!depth)return {point:p,open:1}
    const surface=this.grid.bed[i]+depth
    if(surface<=p.y-half)return {point:p,open:1}
    if(surface>=p.y+half)return {point:p,open:0}
    return {point:vec3(p.x,.5*(surface+p.y+half),p.z),open:(p.y+half-surface)/(2*half)}
  }
  private background(i:number,wind:Vec3,y?:number){
    const ratio=this.grid.windMask(wind)?.[i]??1
    return y===undefined?ratio:windFraction(ratio,y-this.grid.bed[i])
  }
  private index(i:number,y?:number){
    return y===undefined?i:i+airBand(y-this.grid.bed[i])*this.grid.count
  }
  windX(i:number,wind:Vec3,y?:number){
    const j=this.index(i,y)
    return wind.x*this.background(i,wind,y)+this.u[j]+this.flow.dx(j)
  }
  windY(i:number,wind:Vec3,y?:number){
    const j=this.index(i,y)
    return wind.y+this.v[j]+this.flow.dy(j)
  }
  windZ(i:number,wind:Vec3,y?:number){
    const j=this.index(i,y)
    return wind.z*this.background(i,wind,y)+this.w[j]+this.flow.dz(j)
  }
  readWind(i:number,y:number,wind:Vec3,out:Vec3){
    const j=this.index(i,y)
    const ratio=wind.x||wind.z?this.background(i,wind,y):1
    out.x=wind.x*ratio+this.u[j]+this.flow.dx(j)
    out.y=wind.y+this.v[j]+this.flow.dy(j)
    out.z=wind.z*ratio+this.w[j]+this.flow.dz(j)
    return out
  }
  sample(p:Vec3,wind:Vec3){
    const i=this.grid.at(p.x,p.z)
    if(i<0||p.y>this.grid.bed[i]+11)return wind
    return this.readWind(i,p.y,wind,vec3(0,0,0))
  }
  /** Impulse potential in Pa relative to the undisturbed atmosphere. */
  pressure(p:Vec3){
    const j=this.layer(p)
    return j>=0&&this.flow.solved?rho*this.flow.pressure[j]/this.dt:0
  }
  temperature(p:Vec3){
    const j=this.layer(p)
    return j<0||this.wet(j%this.grid.count,p.y)?20:20+this.heat[j]/(cp*this.mass(j%this.grid.count,Math.floor(j/this.grid.count)))
  }
  intake(p:Vec3,volume:number){
    const j=this.layer(p)
    if(j<0||!this.active||volume<=0)return
    const dry=this.volume(j%this.grid.count,Math.floor(j/this.grid.count))
    if(!dry||this.wet(j%this.grid.count,p.y))return
    const k=Math.min(1,volume/dry)
    const smoke=this.soot[j]*k,missing=k*this.deficit[j],heatJ=this.heat[j]*k
    if(this.occupied[j%this.grid.count])this.mark(j)
    this.soot[j]-=smoke
    this.deficit[j]-=missing
    this.rooms-=missing
    this.heat[j]-=heatJ
    this.heatJ-=heatJ
    this.haze[j]*=1-k
    return {smoke,missing,heatJ,vapours:this.mix?.withdraw(j,k)}
  }
  exhaust(p:Vec3,out:number,back:number,o2:number){
    const j=this.layer(p)
    if(j<0||out<=0)return
    const volume=this.volume(j%this.grid.count,Math.floor(j/this.grid.count))
    if(!volume||this.wet(j%this.grid.count,p.y))return
    const prior=this.deficit[j]
    const capacity=volume*oxygen,missing=Math.max(0,1-o2/AMBIENT_OXYGEN)
    const left=this.deficit[j]*Math.max(0,1-Math.max(0,out-back)/volume)
    this.deficit[j]=Math.min(capacity,left+capacity*Math.min(1,out/volume)*(missing>1e-9?missing:0))
    this.rooms+=this.deficit[j]-prior
    if(this.deficit[j]||this.occupied[j%this.grid.count])this.mark(j)
  }
  // A dormant room may ignore a plume in a different street. It must
  // wake for the first actual tracer, pressure impulse or intake deficit
  // at any of its open mouths, including invisible fuel vapour.
  reaches(p:Vec3){
    const j=this.layer(p)
    if(j<0)return false
    return !!(this.soot[j]||this.deficit[j]||this.heat[j]||this.mix?.has(j)||
      this.u[j]||this.v[j]||this.w[j]||this.flow.solved&&this.flow.pressure[j])
  }
  density(p:Vec3){
    const j=this.layer(p)
    if(j<0||p.y<this.grid.bed[j%this.grid.count]+(this.line?.depth[j%this.grid.count]??0))return 0
    const d=openDepth(Math.floor(j/this.grid.count),this.line?.depth[j%this.grid.count])
    return d?this.soot[j]/d:0
  }
  oxygen(i:number,y?:number){
    if(i<0||y!==undefined&&y>this.grid.bed[i]+11)return 1
    const j=this.index(i,y)
    const available=oxygen*this.volume(i,Math.floor(j/this.grid.count))
    if(!available||y!==undefined&&this.wet(i,y))return 0
    return clamp(1-this.deficit[j]/available)
  }
  layer(p:Vec3){
    const i=this.grid.at(p.x,p.z)
    return i<0||p.y>this.grid.bed[i]+11?-1:this.index(i,p.y)
  }
  draw(j:number,kg:number,reserve=0){
    if(j<0)return kg
    const available=this.volume(j%this.grid.count,Math.floor(j/this.grid.count))*oxygen
    const used=Math.min(kg,Math.max(0,available*(1-reserve)-this.deficit[j]))
    this.deficit[j]+=used
    this.consumed+=used
    if(used)this.mark(j)
    return used
  }
  oxidize(i:number,kg:number,y?:number){
    if(i<0||y!==undefined&&y>this.grid.bed[i]+11)return kg
    return y!==undefined&&this.wet(i,y)?0:this.draw(this.index(i,y),kg)
  }
  // Sills exchange sensible enthalpy measured relative to 20 C. A cold
  // room carries a signed deficit rather than an artificial zero flux.
  exchangeHeat(i:number,height:number,q:number){
    if(q>=0)return this.warm(i,height,q)
    if(i<0||height>11)return 0
    const b=airBand(height),j=i+b*this.grid.count
    const take=Math.max(q,Math.min(0,-19*this.mass(i,b)*cp-this.heat[j]))
    if(take){
      this.heat[j]+=take
      this.heatJ+=take
      this.signedHeat=true
      this.mark(j)
    }
    return take
  }
  // Capture only a portion of the heat already leaving the source.
  warm(i:number,height:number,q:number){
    if(i<0||height>11||q<=0)return 0
    const b=airBand(height),j=i+b*this.grid.count
    const take=Math.min(q,Math.max(0,this.mass(i,b)*cp*340-this.heat[j]))
    this.heat[j]+=take
    this.heatJ+=take
    this.mark(j)
    return take
  }
  emit(i:number,kg:number,mist=0,power=0,height=0){
    if(i<0||height>11){this.smokeOutKg+=kg;this.tracerVersion++;return}
    const j=i+airBand(height)*this.grid.count
    this.soot[j]+=kg
    this.haze[j]+=mist
    if(power>0)this.pilots.add(j)
    this.combustionJ+=this.warm(i,height,power*step*.055)
    this.mark(j)
  }
  // Transfer a limited part of the pressure release into the receiving
  // voxel. Work is integrated against its existing velocity. No second
  // copy of the discharge impulse is available to loose bodies.
  jet(p:Vec3,normal:Vec3,speed:number,volume:number,budget:number){
    const j=this.layer(p)
    if(j<0||speed<=0||volume<=0||budget<=0)return 0
    if(this.wet(j%this.grid.count,p.y))return 0
    const m=this.mass(j%this.grid.count,Math.floor(j/this.grid.count))
    const along=this.u[j]*normal.x+this.v[j]*normal.y+this.w[j]*normal.z
    const dv=Math.min(Math.max(0,16-along),speed*volume*rho/m,Math.sqrt(along*along+2*budget/m)-along)
    // Equal atmospheric pressures can differ by a few ulps. At this
    // scale the impulse is already below the advector's velocity floor.
    if(dv<=1e-10)return 0
    const change=m*dv*(along+.5*dv)
    this.windChange[j%this.grid.count]=++this.windVersion
    this.u[j]+=dv*normal.x
    this.v[j]+=dv*normal.y
    this.w[j]+=dv*normal.z
    this.kineticJ+=change
    this.moving=true
    this.occupied[j%this.grid.count]=1
    return change
  }
  receive(i:number,a:AirLoad,e:EnergyLedger,incoming=airKinetic(a),m?:MatterStats){
    const b=airBand(a.height),j=i+b*this.grid.count
    if(a.vapours)this.put(j,a.vapours)
    this.soot[j]+=a.smoke
    this.haze[j]+=a.mist
    this.deficit[j]+=a.missing
    this.heat[j]+=a.heatJ
    this.heatJ+=a.heatJ
    if(a.heatJ<0)this.signedHeat=true
    this.mark(j)
    if(a.mass<=0)return
    // Replace the arriving fraction, rather than adding velocities.
    // The difference is kinetic energy dissipated by inelastic mixing.
    const local=this.mass(i,b)
    const k=Math.min(1,a.mass/local),x=this.u[j],y=this.v[j],z=this.w[j]
    this.windChange[i]=++this.windVersion
    const u=this.u[j]=x+k*(a.u-x),v=this.v[j]=y+k*(a.v-y),w=this.w[j]=z+k*(a.w-z)
    const change=.5*local*(u*u+v*v+w*w-x*x-y*y-z*z)
    e.exchangeWork(incoming)
    const lost=Math.max(0,incoming-change)
    const absorbed=m?this.warm(i,a.height,lost):0
    if(m){
      m.airMixJ=(m.airMixJ??0)+absorbed
      m.gasWorkJ-=absorbed
    }
    e.recordLoss('airInletJ',Math.max(0,lost-absorbed))
    this.kineticJ+=change
    this.moving=true
  }

  // A horizontal stroke raises a tapered curtain. Its upper cells
  // share the same momentum/energy budget. A spatial draft instead
  // traces an occluded ellipsoid along the requested 3-D vector.
  gust(at:Vec3,direction:Vec3,budget:number,commit=true,recoil:(j:Vec3)=>number=()=>0,spatial=false){
    const {x,z,count,bed,geometry}=this.grid
    const length=Math.hypot(direction.x,spatial?direction.y:0,direction.z)
    const anchor=this.grid.at(at.x,at.z)
    if(!(length>.00001)||anchor<0)throw new Error('请朝开阔处划出风向')
    const dx=direction.x/length,dy=spatial?direction.y/length:0,dz=direction.z/length
    let mass=0,square=0,work=0
    const affected:{j:number;weight:number}[]=[]
    const surface=bed[anchor]+(this.line?.depth[anchor]??0)
    if(spatial&&this.wet(anchor,at.y))throw new Error('水下没有可借用的气流')
    const base=spatial?at:vec3(at.x,Math.max(surface,at.y),at.z)
    const start=airBand(base.y-bed[anchor])
    const source=openMid(start,this.line?.depth[anchor])
    for(let i=0;i<count;i++){
      const rx=x[i]-at.x,rz=z[i]-at.z
      if(Math.abs(rx)>6||Math.abs(rz)>6)continue
      for(let b=spatial?0:Math.max(0,start-2);b<(spatial?layers:Math.min(layers,start+3));b++){
        if(this.grid.interior[i]&(1<<b))continue
        const volume=this.volume(i,b)
        if(!volume)continue
        const mid=openMid(b,this.line?.depth[i]),top=bed[i]+mid
        const ry=spatial?top-base.y:0
        const along=rx*dx+ry*dy+rz*dz
        const across=Math.max(0,rx*rx+ry*ry+rz*rz-along*along)
        const r2=spatial?((along-.7)/4.75)**2+across/(2.15**2):
          ((along-.7)/3.86)**2+across/(1.72**2)+((mid-source)/6.5)**2
        if(r2>=1)continue
        const n=Math.ceil(Math.max(Math.abs(rx),Math.abs(rz))*2)
        let transmission=1,prev=anchor
        if(spatial||b){
          if(geometry.blocked(base,vec3(x[i],top,z[i])))continue
          for(let t=1;t<n;t++){
            const k=this.grid.at(at.x+rx*t/n,at.z+rz*t/n)
            if(bed[k]+(this.line?.depth[k]??0)>base.y+(top-base.y)*t/n+.03){transmission=0;break}
          }
        }else for(let t=1;t<=n&&transmission>.001;t++){
          const k=this.grid.at(at.x+rx*t/n,at.z+rz*t/n)
          if(this.line?.depth[k]&&bed[k]+this.line.depth[k]>base.y+(top-base.y)*t/n+.03){transmission=0;break}
          transmission*=this.grid.gap(prev,k)
          prev=k
        }
        const weight=(1-r2)**2*transmission
        if(weight<.001)continue
        const j=i+b*count
        const air=rho*volume
        mass+=weight*air
        square+=weight*weight*air
        work+=weight*air*(dx*this.u[j]+dy*this.v[j]+dz*this.w[j])
        affected.push({j,weight})
      }
    }
    if(!mass)throw new Error('风被挡住了')
    let limit=13
    for(const {j,weight} of affected){
      const a=this.u[j],b=this.v[j],c=this.w[j],along=a*dx+b*dy+c*dz
      const allowed=Math.sqrt(Math.max(0,256-a*a-b*b-c*c+along*along))
      limit=Math.min(limit,Math.max(0,allowed-along)/weight)
    }
    const result=flowDrive(vec3(dx,dy,dz),mass,square,work,budget,limit,recoil)
    const {peak,change}=result
    if(commit&&peak){
      for(const {j,weight} of affected){
        this.occupied[j%count]=1
        this.windChange[j%count]=++this.windVersion
        this.u[j]+=dx*peak*weight
        this.v[j]+=dy*peak*weight
        this.w[j]+=dz*peak*weight
      }
      this.kineticJ+=change
      this.moving=true
    }
    return result
  }

  // Every outdoor solid exchanges momentum with this same voxel. Air
  // in a vessel or resolved room has a different owner and energy budget.
  parcel(p:Vec3,wind:Vec3):DragParcel|undefined{
    const j=this.layer(p)
    if(j<0)return
    const b=Math.floor(j/this.grid.count),i=j-b*this.grid.count
    if(p.y<this.grid.bed[i]||this.wet(i,p.y)||this.grid.interior[i]&(1<<b))return
    const ratio=this.background(i,wind,p.y),bgX=wind.x*ratio,bgZ=wind.z*ratio
    const mass=this.mass(i,b)
    return {mass,velocity:vec3(this.u[j]+bgX,this.v[j]+wind.y,this.w[j]+bgZ),
      push:impulse=>this.momentum(j,i,mass,impulse,bgX,wind.y,bgZ)}
  }

  private momentum(j:number,i:number,mass:number,q:Vec3,bgX:number,bgY:number,bgZ:number){
    const x=this.u[j],y=this.v[j],z=this.w[j]
    const a=this.u[j]=x+q.x/mass,b=this.v[j]=y+q.y/mass,c=this.w[j]=z+q.z/mass
    const change=.5*mass*(a*a+b*b+c*c-x*x-y*y-z*z)
    this.kineticJ=Math.max(0,this.kineticJ+change)
    if(q.x||q.y||q.z){
      this.windChange[i]=++this.windVersion
      this.moving=true
      this.occupied[i]=1
    }
    return {change,work:-(bgX*q.x+bgY*q.y+bgZ*q.z)||0}
  }

  drag(i:number,wind:Vec3,v:Vec3,mass:number,area:number,dt:number,y?:number){
    const j=this.index(i,y),b=Math.floor(j/this.grid.count),air=rho*this.volume(i,b)
    if(!air||y!==undefined&&this.wet(i,y))return
    const ratio=this.background(i,wind,y)
    // Pressure corrections steer the face fluxes. Only the background
    // free stream is external work. The local parcel pays for its drag.
    const x=this.u[j],y0=this.v[j],z=this.w[j],bgX=wind.x*ratio,bgZ=wind.z*ratio
    const u=x+bgX-v.x,d=y0+wind.y-v.y,w=z+bgZ-v.z,speed=Math.hypot(u,d,w),reduced=mass*air/(mass+air)
    const k=reduced*(1-Math.exp(-dt*.6*area*speed/reduced))
    const jx=k*u,jy=k*d,jz=k*w
    if(jx*jx+jy*jy+jz*jz<1e-12)return
    const {change,work}=this.momentum(j,i,air,vec3(-jx,-jy,-jz),bgX,wind.y,bgZ)
    return {x:jx,y:jy,z:jz,change,work}
  }

  // Velocities were integrated against the volume before the water
  // moved. Only the receiving half of advection may use the new mass.
  private donorMass(i:number,b:number){
    const h=this.line?.previous[i]
    return h?rho*(openDepth(b,h)||airDepth[b]):M[b]
  }
  private buoy(dt:number){
    let work=0
    const {count}=this.grid
    for(let b=0;b<layers;b++)for(let j=b*count;j<(b+1)*count;j++){
      if(Math.abs(this.heat[j])<.0001)continue
      const m=this.donorMass(j-b*count,b),q=this.heat[j],t=q/(cp*m)
      const a=this.v[j],dv=9.81*dt*t/Math.max(260,293.15+t)
      // Buoyancy can brake a descending parcel. The recovered work
      // returns to its sensible store rather than disappearing.
      const k=.5*m*dv*(2*a+dv)
      this.v[j]=a+dv
      this.heat[j]-=k
      work+=k
    }
    this.kineticJ+=work
    this.heatJ-=work
    return work
  }

  private exportedK=0
  private escapedK=0
  private mixHeat=0
  private advect(dt:number,m?:MatterStats){
    const {count,n,frontier}=this.grid
    const {x,y,z,west,north,cx,cz,cy,cw,cn}=this.flow
    const {soot,haze,deficit,heat,u,v,w,inc}=this
    const [ms,mw,mo,mq,mu,mv,mz,volume,kinetic]=inc
    const mix=this.mix?.busy?this.mix:undefined
    mix?.begin()
    for(const f of inc)f.fill(0)
    let lostHeat=0
    this.exportedK=this.escapedK=this.mixHeat=0
    // Move all species concurrently from OLD donor inventories. The
    // transported disturbance is mixed with undisturbed entrained air.
    // Local volume excess can only dissipate energy (convex combination).
    for(let b=0;b<layers;b++){
      const h=airDepth[b],d=b?.29:.16
      for(let i=0,j=b*count;i<count;i++,j++){
        if(!this.occupied[i])continue
        const carries=!!mix?.has(j)
        if(!carries&&!soot[j]&&!haze[j]&&!deficit[j]&&!heat[j]&&!u[j]&&!v[j]&&!w[j])continue
        const donor=this.donorMass(i,b)
        const speed2From=u[j]**2+v[j]**2+w[j]**2
        const swept=this.line?.sweep(i,b)
        const left=i%n>0,right=i%n<n-1,back=i>=n,front=i<count-n
        const a=(left?cx[j-1]:cw[b*n+i/n])*d+Math.max(0,-(left?x[j-1]:west[j]))
        const c=cx[j]*d+Math.max(0,x[j])
        const e=(back?cz[j-n]:cn[b*n+i])*d+Math.max(0,-(back?z[j-n]:north[j]))
        const f=cz[j]*d+Math.max(0,z[j])
        // Warm smoke entrains air above. A downward pressure-driven
        // current can overturn both smoke and the local oxygen deficit.
        const entrain=heat[j]>0?Math.min(.28,heat[j]*.00015):0
        // Weak vertical eddy diffusion at rest, blocked by the very
        // same roof faces as bulk transport. The sky remains an outlet.
        const rise=Math.max(0,y[j]+(cy[j]?entrain:0))+(b<layers-1?.044*cy[j]:0)
        const fall=b?Math.max(0,-y[j-count])+.044*cy[j-count]:0
        const sum=a+c+e+f+rise+fall
        const keep=1-(swept?.fraction??0)
        const open=this.volume(i,b)
        const t=Math.min(dt/(open||h),.94/Math.max(1e-12,sum))*keep
        // One scatter per donor. Water first lifts the displaced gas,
        // then all six faces and the retained share use the same state,
        // including the velocity variance needed for mixing heat.
        const end=keep>0?7:0
        for(let face=swept?-1:0;face<end;face++){
          let dest:number,flux:number
          switch(face){
            case -1:dest=i+swept!.to*count;flux=swept!.fraction;break
            case 0:dest=left?j-1:-1;flux=a;break
            case 1:dest=right?j+1:-1;flux=c;break
            case 2:dest=back?j-n:-1;flux=e;break
            case 3:dest=front?j+n:-1;flux=f;break
            case 4:dest=b<layers-1?j+count:-1;flux=rise;break
            case 5:dest=j-count;flux=fall;break
            default:dest=j;flux=keep/t-sum
          }
          if(!(flux>0))continue
          let k=face<0?flux:t*flux
          if(dest<0){
            const side=edgeSide[face]
            let retained=0
            const vapours=carries?mix!.part(j,k):undefined
            const smoke=k*soot[j],mist=k*haze[j],missing=k*deficit[j],q=k*heat[j]
            const mass=k*donor
            const pass=side!==undefined&&frontier.connected&&(smoke+mist+missing>1e-11||Math.abs(q)>.0001||mass*speed2From>.00002||
                vapours&&(vapours.steamKg+vapours.fuelVaporKg>1e-11||vapours.gasFuelJ>.00001))?
              frontier.air(side,i,{height:airMid[b],smoke,mist,missing,vapours,heatJ:q,mass,u:u[j],v:v[j],w:w[j]},this.line?.depth[i]):undefined
            if(pass){
              this.exportedK+=.5*mass*speed2From*pass.sent
              retained=1-pass.sent-pass.sky
            }
            const escaped=pass?.sky??1
            if(escaped>0){
              if(vapours)mix!.escape({steamKg:vapours.steamKg*escaped,
                fuelVaporKg:vapours.fuelVaporKg*escaped,gasFuelJ:vapours.gasFuelJ*escaped})
              this.smokeOutKg+=smoke*escaped
              this.escaped+=missing*escaped
              this.escapedK+=.5*mass*speed2From*escaped
              lostHeat+=q*escaped
            }
            if(!(retained>0))continue
            // A partly blocked receiving side returns its share to
            // this donor. Only the sky share left the simulation.
            dest=j
            k=t*(flux*retained)
          }
          if(carries)mix!.move(j,dest,k)
          ms[dest]+=k*soot[j]
          mw[dest]+=k*haze[j]
          mo[dest]+=k*deficit[j]
          mq[dest]+=k*heat[j]
          const mass=k*donor
          mu[dest]+=mass*u[j]
          mv[dest]+=mass*v[j]
          mz[dest]+=mass*w[j]
          volume[dest]+=mass
          kinetic[dest]+=.5*mass*speed2From
        }
        // A fully submerged cell cannot receive through its faces.
        if(keep<=0)soot[j]=haze[j]=deficit[j]=heat[j]=u[j]=v[j]=w[j]=0
      }
    }
    // Update the sparse column mask once for all four 60 Hz snapshots.
    this.occupied.fill(0)
    this.readings.fill(undefined)
    mix?.end(m)
    this.signedHeat=false
    let busy=false,speed2=0,thermal=0
    const damp=Math.exp(-.30*dt),cool=Math.exp(-.38*dt),evaporate=Math.exp(-1.15*dt)
    for(let b=0;b<layers;b++)for(let j=b*count;j<(b+1)*count;j++){
      if(!volume[j])continue
      const i=j-b*count,mass=this.mass(i,b)
      const k=damp/Math.max(mass,volume[j])
      const a=mu[j]*k,c=mv[j]*k,d=mz[j]*k,s=a*a+c*c+d*d
      if(s>motion2){
        u[j]=a
        v[j]=c
        w[j]=d
        speed2+=s*mass
      }else u[j]=v[j]=w[j]=0
      const smoke=ms[j]
      if(smoke<1e-11){
        this.smokeOutKg+=smoke
        soot[j]=0
      }else soot[j]=smoke
      haze[j]=mw[j]<1e-10?0:mw[j]*evaporate
      // The reference atmosphere supplies the clean air entrained on
      // mixing. Report the excess deficit expelled with displaced gas
      // and the sub-resolution remainder rather than silently losing it.
      deficit[j]=mo[j]<1e-10?0:Math.min(.232*mass,mo[j])
      this.diluted+=mo[j]-deficit[j]
      // Momentum mixing is inelastic. Subtract the squared velocity of
      // the mixture from the sum of the incident kinetic energies. Even
      // equal and opposite inflows have work to return as sensible heat.
      const loss=kinetic[j]-(s>motion2?.5*s*mass:0)
      const thermalised=m?Math.max(0,Math.min(loss,mass*cp*340-mq[j])):0
      this.mixHeat+=thermalised
      const q=mq[j]+thermalised
      heat[j]=Math.abs(q)<.0001?0:q*cool
      lostHeat+=q-heat[j]
      thermal+=heat[j]
      if(heat[j]<0)this.signedHeat=true
      const trace=soot[j]||haze[j]||deficit[j]||heat[j]
      if(trace)busy=true
      if(trace||s>motion2||mix?.has(j)||mix?.flame[j])this.occupied[j-b*count]=1
    }
    this.active=busy||!!mix?.busy
    this.moving=speed2>0
    this.heatJ=thermal
    this.kineticJ=.5*speed2
    return lostHeat
  }

  advance(dt:number,wind:Vec3,m?:MatterStats,e?:EnergyLedger){
    const prev=this.previousWind
    const refresh=!prev||this.revision!==this.grid.revision||
      Math.abs(prev.x-wind.x)+Math.abs(prev.z-wind.z)+Math.abs(prev.y-wind.y)>.12
    if(!this.busy&&!refresh)return 0
    this.dt=dt
    this.previousWind=wind
    this.projectedAt=++this.windVersion
    this.revision=this.grid.revision
    const work=this.heatJ||this.signedHeat?this.buoy(dt):0
    if(!wind.x&&!wind.z&&!wind.y&&this.kineticJ<minimumK)this.flow.calm()
    else this.flow.project(wind,this.u,this.v,this.w)
    if(!this.busy){this.line?.settle();return 0}
    const k=this.kineticJ
    const lostHeat=this.advect(dt,m)
    this.line?.settle()
    if(!this.busy)this.previousWind=undefined
    if(m){
      m.ambientJ+=lostHeat-this.combustionJ
      m.gasWorkJ+=work-this.mixHeat
      m.airMixJ=(m.airMixJ??0)+this.mixHeat
    }
    this.combustionJ=0
    if(e){
      e.exchangeWork(-this.exportedK)
      e.transportJ-=this.escapedK
    }
    // A standalone air grid has no ledger for the open sky. Include
    // that outflow in the loss returned to its caller in this case.
    return Math.max(0,k-this.kineticJ-this.exportedK-(e?this.escapedK:0)-this.mixHeat)
  }

  snapshot(wind:Vec3){
    const air:AirColumn[]=[],windMask=this.grid.windMask(wind)
    let smokeKg=0,missingKg=0
    const mix=this.mix
    if(this.busy){
      const {x,z,bed,count}=this.grid
      const prev=this.viewed,previousMask=this.viewedMask
      const reuse=prev&&prev.x===wind.x&&prev.z===wind.z&&prev.y===wind.y
      this.viewed={...wind}
      this.viewedMask=windMask
      for(let i=0;i<count;i++){
        if(!this.occupied[i])continue
        // Rolling debris rebuilds the shelter map every rigid step.
        // Only the local wind fraction, bed and stage enter a reading.
        // A pressure or tracer update invalidates the full set in advect.
        const reading=this.readings[i],waterM=this.line?.depth[i]
        if(this.occupied[i]===2&&(!reading||reuse&&previousMask?.[i]===windMask?.[i]&&
          reading.ground===bed[i]&&reading.waterM===(waterM||undefined))){
          if(reading)air.push(reading)
          smokeKg+=this.columnSmoke[i]
          missingKg+=this.columnMissing[i]
          continue
        }
        let plume=0,moment=0,mist=0,upper=0,total=0
        let slices:AirSlice[]|undefined
        for(let b=0,j=i;b<layers;b++,j+=count){
          const smoke=this.soot[j],fog=this.haze[j]
          total+=smoke
          mist+=fog
          if(b){
            plume+=smoke
            moment+=smoke*openMid(b,waterM)
            upper+=this.deficit[j]
          }
          if(smoke<2e-7&&fog<1e-5&&this.deficit[j]<.0001&&Math.abs(this.heat[j])<12&&
            (!mix||mix.state.steam[j]<1e-6&&mix.state.gas[j]<1&&!mix.flame[j])&&
            Math.abs(this.u[j])+Math.abs(this.w[j])+Math.abs(this.v[j])<.05)continue
          const base=windFraction(windMask?.[i]??1,openMid(b,waterM)),mass=this.mass(i,b)
          const slice:AirSlice={band:b,smokeKg:smoke,mistKg:fog,oxygen:AMBIENT_OXYGEN*clamp(1-this.deficit[j]/(.232*mass)),
            temperatureC:20+this.heat[j]/(cp*mass),pressurePa:this.flow.solved?rho*this.flow.pressure[j]/this.dt:0,
            vx:wind.x*base+this.u[j]+this.flow.dx(j),vy:wind.y+this.v[j]+this.flow.dy(j),vz:wind.z*base+this.w[j]+this.flow.dz(j)}
          if(mix&&(mix.has(j)||mix.flame[j])){
            slice.steamKg=mix.state.steam[j]
            slice.fuelVaporKg=mix.state.oil[j]
            slice.gasFuelJ=mix.state.gas[j]
            if(mix.flame[j])slice.gasBurnW=mix.flame[j]
          }
          ;(slices??=[]).push(slice)
        }
        this.columnMissing[i]=this.deficit[i]+upper
        missingKg+=this.columnMissing[i]
        this.columnSmoke[i]=total
        smokeKg+=total
        this.occupied[i]=2
        if(!slices){this.readings[i]=undefined;continue}
        const base=windMask?.[i]??1
        air.push(this.readings[i]={x:x[i],z:z[i],ground:bed[i],waterM:waterM||undefined,smoke:this.soot[i],plume,mist,layers:slices,
          oxygen:AMBIENT_OXYGEN*this.oxygen(i),upperOxygen:AMBIENT_OXYGEN*clamp(1-upper/((11-Math.max(2,waterM??0))*oxygen)),
          plumeHeight:plume>1e-9?moment/plume:2,windX:wind.x*base+this.u[i]+this.flow.dx(i),windZ:wind.z*base+this.w[i]+this.flow.dz(i),
          windY:wind.y+this.v[i]+this.flow.dy(i),gustX:this.u[i],gustZ:this.w[i]})
      }
    }
    return {air,windMask,smokeKg,smokeOutKg:this.smokeOutKg,
      oxygenBalance:{missingKg,consumedKg:this.consumed,displacedKg:this.displaced,roomsKg:this.rooms,
        escapedKg:this.escaped,dilutedKg:this.diluted},
      steamKg:mix?.steamKg??0,fuelVaporKg:mix?.fuelVaporKg??0,gasFuelJ:mix?.gasFuelJ??0}
  }
}
