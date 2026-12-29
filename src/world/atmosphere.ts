import { AMBIENT_C, AMBIENT_OXYGEN, WATER_LATENT_VAPOR_J_KG, type MatterStats } from '../contracts/materials'
import type {VapourLoad} from '../contracts/outdoors'
import { color, vec3, type Vec3 } from '../contracts/values'
import type { ChamberFrame, WaterCell, WorldEffect } from '../contracts/world'
import { DT, isField, type Body } from './arena'
import { hull } from './buoyancy'
import { coldEnergy, latentHeat, phase, STEAM_CP as C_STEAM, waterBoiling } from './enthalpy'
import type { ChamberSpec } from './field'
import type { Rooms } from './rooms'
import { refreshWater, waterState } from './water-heat'
import { PER_OXYGEN_KG as HEAT_PER_OXYGEN_KG, evolve, exhaust, oxidise } from './smoke'
import { AMBER, FuelPools, type FuelPoolSpec } from './fuel'
import { OccupiedVolume, type LiquidDomain } from './gas-volume'

export const ATM = 101325
export const FRESH_O2 = AMBIENT_OXYGEN
const R_AIR = 287.05, R_STEAM = 461.5, R_OXYGEN = 259.84
const ROOM = 273.15 + AMBIENT_C
const CV_AIR = 718
const SATURATED_J_KG = coldEnergy(1) + (100 - AMBIENT_C) * 4180 + WATER_LATENT_VAPOR_J_KG
export const STEAM_BASE = SATURATED_J_KG - C_STEAM * (100 - AMBIENT_C)
const MIN_O2 = .14
const TINT = color(.85, .95, 1)
export interface Failure { cell: Chamber; availableJ: number }

// Invert the same saturation curve as the wall film, using total pressure
// for boiling and partial pressure for condensation. Bound extrapolation.
export function boilingPoint(pressure: number) {
  const p = Math.max(.2 * ATM, Math.min(10 * ATM, pressure))
  return 1 / (1 / 373.15 - R_STEAM / WATER_LATENT_VAPOR_J_KG * Math.log(p / ATM)) - 273.15
}

// Well mixed gas volume. Dry gas includes spent combustion gas.
// Oxygen in kg is tracked independently so dilution and consumption differ.
export class Chamber {
  readonly shellVolume: number
  volume: number
  readonly area: number
  initialAir: number
  dry: number
  oxygenKg: number
  smokeKg = 0
  gasFuelJ = 0
  gasBurnJ = 0
  fuelVaporKg = 0
  oilBurnedKg = 0
  hot = false
  steam = 0
  sensible = 0
  valve: number
  outflow = 0
  ruptured = false
  stress = 0
  integrity = 1
  constructor(readonly spec: ChamberSpec) {
    const { x, y, z } = spec.half
    this.volume = this.shellVolume = 8 * x * y * z
    this.area = 8 * (x * y + y * z + z * x)
    this.dry = this.initialAir = ATM * this.volume / (R_AIR * ROOM)
    this.oxygenKg = FRESH_O2 * this.dry * R_AIR / R_OXYGEN
    this.valve = spec.valve ?? 0
  }

  contains(p: Vec3) {
    const { center: c, half: h } = this.spec
    return Math.abs(p.x - c.x) <= h.x && Math.abs(p.y - c.y) <= h.y && Math.abs(p.z - c.z) <= h.z
  }

  get capacity() { return this.dry * CV_AIR + this.steam * C_STEAM + this.fuelVaporKg * (AMBER.vaporCv - CV_AIR) }
  get temperature() { return ROOM + this.sensible / this.capacity }
  get weight() { return this.dry * R_AIR + this.steam * R_STEAM + this.fuelVaporKg * (AMBER.gasR - R_AIR) }
  get pressure() { return this.weight * this.temperature / this.volume }
  drySolidM3=0
  get liquidM3() { return Math.max(0,this.shellVolume-this.volume-this.drySolidM3) }
  freeVolume(occupied:number) {
    // Keep a small numerical air pocket when a cut cell floods entirely.
    return Math.max(.005*this.shellVolume,this.shellVolume-Math.max(0,occupied))
  }
  compressionWorkJ(next:number) {
    return this.capacity*this.temperature*Math.expm1(Math.log(this.volume/next)*this.weight/this.capacity)
  }
  resizeGas(occupied:number, stats?:MatterStats) {
    const next = this.freeVolume(occupied)
    if (!stats) {
      // The initial charge is ambient air in the actual free volume. Starting
      // with a filled tank neither preloads the walls nor injects work.
      this.volume = next
      this.dry = this.initialAir = ATM*next/(R_AIR*ROOM)
      this.oxygenKg = FRESH_O2*this.dry*R_AIR/R_OXYGEN
      return
    }
    if (Math.abs(next-this.volume) < this.shellVolume*1e-13) return
    // Reversible adiabatic volume step at fixed composition followed by
    // wall heat transfer and port exchange. Mixture gamma - 1 = sum(mR)/Cv.
    const work = this.compressionWorkJ(next)
    stats.atmosphereWorkJ=(stats.atmosphereWorkJ??0)+ATM*(this.volume-next)
    this.sensible += work
    this.volume = next
    stats.compressionJ = (stats.compressionJ ?? 0)+work
  }
  get boilingC() { return boilingPoint(this.pressure) }
  get oxygen() { return this.oxygenKg * R_OXYGEN / this.weight }
  get steamFraction() { return this.steam * R_STEAM / this.weight }
  get burnBudget() { return Math.max(0, this.oxygenKg - MIN_O2 * this.weight / R_OXYGEN) * HEAT_PER_OXYGEN_KG }
  get gasBurnBudget() {
    if (!this.fuelVaporKg || !this.gasFuelJ) return this.burnBudget
    // Converted vapour remains as dry products. Their larger gas constant
    // changes the oxygen fraction as well as the number of kg consumed.
    const extra = (R_AIR - AMBER.gasR) * this.fuelVaporKg / this.gasFuelJ
    return this.burnBudget / (1 + MIN_O2 * extra * HEAT_PER_OXYGEN_KG / R_OXYGEN)
  }
  get heat() { return this.sensible + this.steam * STEAM_BASE + this.fuelVaporKg * AMBER.latent }

  frame(): ChamberFrame {
    const { center, half, burstPa } = this.spec
    return { center: { ...center }, half: { ...half }, burstPa, pressurePa: this.pressure,
      volumeM3:this.volume, liquidM3:this.liquidM3,
      oxygen: this.oxygen, temperatureC: this.temperature - 273.15, valve: this.valve,
      steamKg: this.steam, stressPa: this.stress, ruptured: this.ruptured,
      smokeKg: this.smokeKg, gasFuelJ: this.gasFuelJ, gasBurnJ: this.gasBurnJ, fuelVaporKg: this.fuelVaporKg,
      integrity: this.integrity, outflowKgS: this.outflow }
  }

  // exchange() has already admitted a reference mass of dry outside air.
  // Swap out its equivalent gas volume. The oxygen deficit comes from the
  // same exterior sample, so steam dilution cannot be charged a second time.
  inhale(a:{smoke:number;heatJ:number;missing:number;vapours?:VapourLoad}){
    this.smokeKg+=a.smoke
    this.sensible+=a.heatJ
    const mix=a.vapours
    if(mix){
      this.steam+=mix.steamKg
      this.fuelVaporKg+=mix.fuelVaporKg
      this.gasFuelJ+=mix.gasFuelJ
      const displaced=(mix.steamKg*R_STEAM+mix.fuelVaporKg*AMBER.gasR)/R_AIR
      this.dry=Math.max(this.fuelVaporKg,this.dry+mix.fuelVaporKg-displaced)
    }
    this.oxygenKg=Math.max(0,this.oxygenKg-a.missing)
  }

  // Remove each constituent in proportion to its partial inventory. Incoming
  // room air carries zero sensible heat on the chosen reference scale.
  exchange(fraction: number, incoming: number, stats: MatterStats, routedSmoke=false) {
    const steam = this.steam * fraction
    this.outflow += (this.steam + this.dry) * fraction / DT
    stats.escapedSteamKg += steam
    // A street cell or a facade port already owns the exhaust. It
    // counts as escaped only if it actually leaves the modelled air.
    if(!routedSmoke)stats.escapedSmokeKg=(stats.escapedSmokeKg??0)+this.smokeKg*fraction
    stats.escapedFuelJ = (stats.escapedFuelJ ?? 0) + this.gasFuelJ * fraction
    if (this.fuelVaporKg) stats.escapedFuelKg = (stats.escapedFuelKg ?? 0) + this.fuelVaporKg * fraction
    this.smokeKg *= 1 - fraction
    this.gasFuelJ *= 1 - fraction
    stats.ambientJ += this.heat * fraction
    this.fuelVaporKg *= 1 - fraction
    this.sensible *= 1 - fraction
    this.steam *= 1 - fraction
    this.dry = (1 - fraction) * this.dry + incoming
    this.oxygenKg = (1 - fraction) * this.oxygenKg + incoming * FRESH_O2 * R_AIR / R_OXYGEN
  }

  private ventilate(stats: MatterStats) {
    const port = this.valve * (this.spec.portArea ?? .001)
    if (port <= 0) return
    const dp = this.pressure - ATM
    const m = this.dry + this.steam
    const rho = (dp > 0 ? m : this.initialAir) / this.volume
    const flow = .65 * port * Math.sqrt(2 * rho * Math.abs(dp)) * DT
    if (dp > 0) this.exchange(Math.min(dp / this.pressure, flow / m), 0, stats)
    if (dp < 0) this.exchange(0, Math.min(flow, -dp * this.volume / (R_AIR * ROOM)), stats)
    // Bidirectional mixing through an open port also works at zero gauge.
    const k = 1 - Math.exp(-1.5 * port * DT / this.volume)
    this.exchange(k, this.initialAir * k, stats)
  }

  walls(stats: MatterStats, area = this.area) {
    const cooling = this.sensible * (1 - Math.exp(-6 * area * DT / this.capacity))
    this.sensible -= cooling
    stats.ambientJ += cooling
    // Cold shell captures supersaturated vapor as a stationary liquid film.
    // The rate is finite. The gas never loses more steam than is present.
    const saturation = ATM * Math.exp(WATER_LATENT_VAPOR_J_KG / R_STEAM * (1 / 373.15 - 1 / this.temperature))
    const excess = Math.max(0, this.steam - saturation * this.volume / (R_STEAM * this.temperature))
    const film = excess * (1 - Math.exp(-.006 * area * DT / this.volume))
    if (!film) return
    const q = film * C_STEAM * (this.temperature - ROOM)
    this.steam -= film
    this.sensible -= q
    stats.condensateKg += film
    stats.ambientJ += q + film * (STEAM_BASE - coldEnergy(1))
  }

  step(stats: MatterStats, effects: WorldEffect[]): Failure | undefined {
    this.outflow = 0
    if (this.ruptured) {
      this.stress = 0
      return
    }
    this.walls(stats)
    this.ventilate(stats)
    const { center, half, burstPa } = this.spec
    const dp = Math.max(0, this.pressure - ATM)
    // Thin wall equivalent hoop stress. The rating is the pressure at
    // which the corresponding tensile strength of this panel is exceeded.
    this.stress = dp * Math.min(half.x, half.z) / .006
    const utilization = dp / burstPa
    if (utilization > .85) this.integrity = Math.max(0, this.integrity - .02 * (utilization - .85) * DT)
    if (utilization < this.integrity) return
    this.ruptured = true
    this.integrity = 0
    this.valve = 1
    stats.ruptures++
    // Work upper bound for expansion against ambient pressure. The caller
    // only converts a fraction to actual kinetic work, debited from exhaust.
    const availableJ = Math.max(0, Math.min(this.heat,
      this.volume * (this.pressure * Math.log1p(dp / ATM) - dp)))
    effects.push({ type: 'rupture', position: { ...center }, radius: Math.max(half.x, half.y, half.z),
      color: TINT, strength: dp })
    this.exchange(1, this.initialAir, stats)
    return { cell: this, availableJ }
  }
}

export class Atmosphere {
  outdoors?:import('./outdoors').Outdoors
  readonly cells: Chamber[]
  readonly fuel: FuelPools
  private displacement?: OccupiedVolume[]
  constructor(specs: readonly ChamberSpec[] = [], readonly rooms?: Rooms, pools: readonly FuelPoolSpec[] = []) {
    this.cells = specs.map(spec => new Chamber(spec))
    this.fuel = new FuelPools(pools)
  }
  vessel(p: Vec3) { return this.cells.find(cell => !cell.ruptured && cell.contains(p)) }
  at(p: Vec3) { return this.vessel(p) ?? this.rooms?.at(p) }
  flowAt(p: Vec3, wind: Vec3) {
    return this.vessel(p) ? vec3(0,0,0) : this.rooms?.flowAt(p, wind) ?? wind
  }
  snapshot() { return this.cells.map(c => c.frame()) }

  displace(domains: readonly LiquidDomain[], stats?:MatterStats, bodies?:Iterable<Body>) {
    if (!domains.length) return
    if (!this.displacement || !stats) {
      this.displacement = this.cells.map(c=>new OccupiedVolume(c,domains))
      if (this.rooms) for (const c of this.rooms.cells) {
        this.displacement.push(new OccupiedVolume(c,domains,c.geometry.yaw))
      }
    }
    if(!this.displacement.length) return
    // An internal solid already occupies air before entering water. Its
    // submerged volume is included in level, so charge only the dry part.
    const dry=new Map<Chamber,number>()
    if(bodies) for(const b of bodies) {
      if(!b.dynamic || b.flowing || isField(b.shape) || b.material==='Plasma' || b.role==='focus') continue
      const owner=this.at(b.position)
      if(!owner) continue
      const volume=hull(b,b.position).volume
      dry.set(owner,(dry.get(owner)??0)+Math.max(0,volume-(b.displacedM3??0)))
    }
    for (const v of this.displacement) v.update(stats,dry.get(v.cell))
  }
  exteriorOxygen(p:Vec3){
    const out=this.outdoors
    return FRESH_O2*(out&&out.air.layer(p)>=0?out.air.oxygen(out.grid.at(p.x,p.z),p.y):1)
  }
  canBurn(b: Body) {
    const p=b.airPort??b.position
    return (b.airFraction??1)>1e-6 && (this.at(p)?.oxygen ?? this.exteriorOxygen(p)) >
      (b.burning ? MIN_O2 + 1e-8 : .155)
  }
  // Called only for an exposed film. A finite room has its own vapour
  // reaction and must never draw a second time from the exterior.
  filmOxygen(p:Vec3,requested:number,lit:boolean){
    if(!this.outdoors)return requested
    if(this.exteriorOxygen(p)<=(lit?MIN_O2+1e-8:.155))return 0
    const air=this.outdoors.air
    return air.draw(air.layer(p),requested,MIN_O2/FRESH_O2)
  }

  // Concurrent fires draw proportionally from one finite oxygen budget.
  burn(fires: Map<Body, number>, stats: MatterStats) {
    if(!fires.size)return
    const outdoor=this.outdoors?.air
    const pool=(body:Body)=>{
      const p=body.airPort??body.position
      return this.at(p)??outdoor?.layer(p)??-1
    }
    const demand=new Map<Chamber|number,number>()
    for(const [body,q] of fires){
      const c=pool(body)
      demand.set(c,(demand.get(c)??0)+q)
    }
    const ratios=new Map<Chamber|number,number>()
    for(const [cell,q] of demand){
      let used=q
      if(typeof cell==='number'){
        if(cell>=0&&outdoor){
          const need=q/HEAT_PER_OXYGEN_KG
          const taken=outdoor.draw(cell,need,MIN_O2/FRESH_O2)
          if(taken<need)used=taken*HEAT_PER_OXYGEN_KG
        }
      }else{
        used=Math.min(q,cell.burnBudget)
        cell.oxygenKg-=used/HEAT_PER_OXYGEN_KG
      }
      ratios.set(cell,q?used/q:0)
    }
    for (const [body, q] of fires) {
      const c=pool(body)
      const actual=q*ratios.get(c)!
      if (typeof c!=='number') exhaust(c, actual, stats)
      fires.set(body, actual)
      stats.oxygenUsedKg += actual / HEAT_PER_OXYGEN_KG
    }
  }

  react(bodies: Iterable<Body>, stats: MatterStats, effects: WorldEffect[]) {
    const wet = this.fuel.active
    if (!wet && !this.cells.length && !this.rooms?.cells.length) return
    for (const cell of this.cells) cell.hot = false
    if (this.rooms) for (const cell of this.rooms.cells) cell.hot = false
    for (const b of bodies) {
      if (wet) this.fuel.contact(b, stats, this)
      if (b.spent || b.liquid || b.airFraction===0 || (!b.burning && !b.heat) || b.role === 'obstacle' || b.role === 'floor') continue
      const cell = this.at(b.airPort??b.position)
      if (!cell) continue
      evolve(cell, b, stats)
      if (b.burning || phase(b).temperatureC >= 480 || (b.material === 'Plasma' && b.heat >= 16)) cell.hot = true
    }
    if (wet) this.fuel.advance(this, stats)
    for (const cell of this.cells) oxidise(cell, false, stats, effects)
    this.rooms?.react(stats, effects)
  }

  // Convert each parcel's own latent energy into vapour in its current
  // gas volume. A cold sibling cannot suppress or receive another's flash.
  evaporate(b: Body, stats: MatterStats, effects: WorldEffect[], water: readonly WaterCell[] = []) {
    const stream = b.flowing ? water.filter(p => p.source.id === b.handle.id &&
      p.source.generation === b.handle.generation && p.kg > 0) : []
    let released = 0
    const release = (sample: Pick<Body, 'heat' | 'thermalMass' | 'material' | 'boilingC'>,
      point: Vec3, radius: number) => {
      const excess = sample.heat - waterBoiling(sample)
      if (excess <= 1e-9) return
      const vapor = excess / latentHeat(sample)
      const exhausted = vapor >= sample.thermalMass - 1e-9
      const kg = exhausted ? sample.thermalMass : vapor
      const q = exhausted ? sample.heat : kg * (STEAM_BASE + C_STEAM * ((sample.boilingC ?? 100) - AMBIENT_C))
      const cell = this.at(point)
      if (cell) {
        cell.steam += kg
        cell.sensible += q - kg * STEAM_BASE
      } else {
        stats.ambientJ += q
        stats.escapedSteamKg += kg
        const out=this.outdoors
        if(out){
          const i=out.grid.at(point.x,point.z)
          out.air.steam(i,point.y-out.grid.bed[i],kg,stats,q-kg*STEAM_BASE)
          out.invalidateAir()
        }
      }
      if (kg > .000001) effects.push({ type: 'steam', position: vec3(point.x, point.y, point.z),
        strength: kg, radius, color: TINT })
      sample.heat = exhausted ? 0 : sample.heat - q
      sample.thermalMass -= kg
      released += kg
    }
    if (!stream.length) release(b, b.position, b.size)
    else {
      let left = 0, heat = 0
      for (const p of stream) {
        // Backward compatibility for frames that predate local enthalpy.
        p.heatJ ??= b.heat * p.kg / b.thermalMass
        p.boilingC ??= this.at(p.position)?.boilingC ?? 100
        const sample = waterState(p)
        release(sample, p.position, p.radius)
        p.kg = sample.thermalMass
        p.heatJ = sample.heat
        refreshWater(p)
        left += p.kg
        heat += p.heatJ
      }
      if (released) {
        b.thermalMass = left
        b.heat = heat
      }
    }
    if (!released) return false
    stats.evaporatedKg += released
    const exhausted = b.thermalMass <= 0
    if (!exhausted && b.dynamic) {
      b.mass = b.thermalMass
      b.collider.setMass(b.mass)
      b.rigid.recomputeMassPropertiesFromColliders()
    }
    return exhausted
  }
}
