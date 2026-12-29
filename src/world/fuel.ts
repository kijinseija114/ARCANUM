import { AMBIENT_C, type MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import { DT, type FuelPoolFrame } from '../contracts/world'
import type { Body } from './arena'
import type { Atmosphere, Chamber } from './atmosphere'
import type {Outdoors} from './outdoors'
import { phase } from './enthalpy'
import { scalar, vector } from './guards'

export interface FilmAir {out:Outdoors;point:Vec3}

// Amber oil is one fictional game fluid. Gas mass is part of dry, tracked
// separately to give only the unburnt fraction its own R, heat capacity,
// latent inventory and chemical energy.
export const AMBER = {
  density: 800, cp: 2000, vaporCv: 1000, gasR: 80,
  latent: 470000, fuel: 9.8e6, boilK: 480,
} as const
const { cp, vaporCv, latent, density, gasR, fuel } = AMBER
const roomK = 273.15 + AMBIENT_C
const pressure0 = 101325
const maxDepth = .06
const maxDelta = 380
const pi = Math.PI

export interface FuelPoolSpec {
  /** Bottom centre and maximum wet radius of a shallow circular tray, in m. */
  center: Vec3
  radius: number
  kg: number
  temperatureC?: number
}

export function copyFuelPools(specs: readonly FuelPoolSpec[] = []): FuelPoolSpec[] {
  if (specs.length > 16) throw new RangeError('燃液盘上限为 16 个')
  const copy: FuelPoolSpec[] = []
  for (const spec of specs) {
    const center = vector(spec.center, 90)
    const radius = scalar(spec.radius, '燃液盘半径', .025, 4)
    const kg = scalar(spec.kg, '燃液质量', .0001, Math.min(100, density * pi * radius ** 2 * maxDepth))
    const temperatureC = scalar(spec.temperatureC ?? AMBIENT_C, '燃液初温', -40, 400)
    if (copy.some(p => Math.abs(p.center.y - center.y) < maxDepth &&
      Math.hypot(p.center.x - center.x, p.center.z - center.z) < p.radius + radius)) {
      throw new RangeError('燃液盘不能重叠')
    }
    copy.push({ center, radius, kg, temperatureC })
  }
  return copy
}

// Integrate d ln Ps / dT = L(T) / (R T²) on the same two energy curves
// used for mass transfer. Keep extrapolation inside the liquid model.
function saturation(t: number) {
  const k = Math.min(roomK + maxDelta, Math.max(180, t))
  const dc = cp - vaporCv
  const base = AMBER.boilK
  return pressure0 * Math.exp(((latent + dc * roomK) * (1 / base - 1 / k) - dc * Math.log(k / base)) / gasR)
}

// One enthalpy reservoir per wet patch. Trays and floating oil share gas
// exchange, phase changes and accounting; geometry sets their wet area.
export abstract class AmberLayer {
  private emitted = 0
  private cell?: Chamber
  abstract get area(): number
  constructor(public kg = 0, public energy = 0) {}
  get burning() { return !!this.kg && !!this.cell?.oilBurnedKg }
  get evaporated() { return this.emitted }
  get temperatureC() { return AMBIENT_C + (this.kg ? this.energy / (this.kg * cp) : 0) }

  heat(joules: number, commit: boolean) {
    if (!this.kg || !Number.isFinite(joules) || joules <= 0 || this.energy + joules > cp * this.kg * maxDelta)
      throw new RangeError('燃液加热超出求解范围')
    if (commit) this.energy += joules
  }

  private exchangeHeat(stats: MatterStats, area=this.area) {
    const air = this.cell
    const t = this.temperatureC + 273.15
    const a = air?.temperature ?? roomK
    const cap = 1 / (1 / (this.kg * cp) + (air ? 1 / air.capacity : 0))
    const h = 12 + .65 * 5.67e-8 * (a + t) * (a*a + t*t)
    const q = Math.min(this.kg * cp * maxDelta - this.energy, (a - t) * Math.min(cap, h * area * DT))
    this.energy += q
    if (air) air.sensible -= q
    else stats.ambientJ -= q
  }

  private evaporate(kg: number, delta: number, stats: MatterStats, outside?:FilmAir) {
    if (!(kg > 0)) return
    const air = this.cell
    const exhausted = kg >= this.kg - 1e-12
    if (exhausted) kg = this.kg
    const q = exhausted ? this.energy : kg * (latent + vaporCv * delta)
    this.kg -= kg
    this.energy -= q
    this.emitted += kg
    stats.fuelEvaporatedKg = (stats.fuelEvaporatedKg ?? 0) + kg
    if (air) {
      air.dry += kg
      air.fuelVaporKg += kg
      air.gasFuelJ += kg * fuel
      air.sensible += q - kg * latent
    } else {
      stats.ambientJ += q
      stats.escapedFuelJ = (stats.escapedFuelJ ?? 0) + kg * fuel
      stats.escapedFuelKg = (stats.escapedFuelKg ?? 0) + kg
      if(outside){
        outside.out.air.oil(outside.point,kg,stats,q-kg*latent)
        outside.out.invalidateAir()
      }
    }
  }

  private condense(air: Chamber, requested: number, stats: MatterStats, maxKg: number) {
    const sensible = vaporCv * (air.temperature - roomK)
    const q = latent + sensible
    const room = maxKg - this.kg
    const head = q - cp * maxDelta
    const kg = Math.min(requested, room, air.fuelVaporKg, air.gasFuelJ / fuel,
      head > 0 ? (this.kg * cp * maxDelta - this.energy) / head : Infinity)
    if (!(kg > 0)) return
    air.dry -= kg
    air.fuelVaporKg -= kg
    air.gasFuelJ = Math.max(0, air.gasFuelJ - kg * fuel)
    air.sensible -= kg * sensible
    this.kg += kg
    this.energy += kg * q
    stats.fuelCondensedKg = (stats.fuelCondensedKg ?? 0) + kg
  }

  // A moving bulk liquid has a finite boundary layer. Only its exposed
  // skin supplies vapour this step, even above the boiling plateau.
  exchangeSkin(air:Chamber,stats:MatterStats,maxKg:number,area:number) {
    this.cell=air
    if(!this.kg || area<=0) return
    const mobility=Math.min(1,Math.max(0,(this.temperatureC-4)/16))
    // At the wax point a cold film can still collect vapour. A flame
    // or superheated gas can heat that film and restore mobility.
    if(mobility || air.temperature>400) this.exchangeHeat(stats,area)
    const t=this.temperatureC+273.15
    const partial=air.fuelVaporKg*gasR*air.temperature/air.volume
    const drive=(saturation(t)-partial)/(gasR*t)
    const swept=Math.min(.022*area*DT,.2*air.volume*t/air.temperature)
    if(drive<0) this.condense(air,-drive*swept,stats,maxKg)
    else if(mobility) {
      const delta=t-roomK
      const available=(this.energy+60*cp*this.kg)/(latent+vaporCv*delta+60*cp)
      this.evaporate(Math.min(available,mobility*drive*swept,.009*area*DT),delta,stats)
    }
  }

  exchange(air: Chamber | undefined, stats: MatterStats, maxKg: number, outside?:FilmAir) {
    this.cell = air
    if (!this.kg) return
    this.exchangeHeat(stats)
    const t = this.temperatureC + 273.15
    const sat = saturation(t)
    const pressure = air?.pressure ?? pressure0+(outside?.out.air.pressure(outside.point)??0)
    if (sat > pressure) {
      // Flash only the fraction affordable above the pressure-dependent
      // boiling plateau. Excess after dryout also follows the vapour.
      let lo = 180, hi = t
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2
        if (saturation(mid) < pressure) lo = mid
        else hi = mid
      }
      const delta = hi - roomK
      this.evaporate((this.energy - this.kg * cp * delta) / (latent + (vaporCv - cp) * delta), delta, stats,outside)
      return
    }
    const exterior=outside?.out.air
    const temp=exterior?exterior.temperature(outside!.point)+273.15:roomK
    const partial = air ? air.fuelVaporKg * gasR * air.temperature / air.volume :
      exterior ? exterior.vapour(outside!.point,'fuel_vapor_at')*gasR*temp : 0
    const exchange = .22 * this.area * DT
    const drive = (sat - partial) / (gasR * t)
    const swept = air ? Math.min(exchange, .25 * air.volume * t / air.temperature) : exchange
    if (drive < 0 && air) this.condense(air, -drive * swept, stats, maxKg)
    else if(drive<0&&outside){
      const sensible=vaporCv*(temp-roomK),q=latent+sensible
      const cap=q>cp*maxDelta?(this.kg*cp*maxDelta-this.energy)/(q-cp*maxDelta):Infinity
      const kg=outside.out.air.dew(outside.point,Math.min(-drive*swept,maxKg-this.kg,cap),sensible)
      if(kg){
        this.kg+=kg
        this.energy+=kg*q
        stats.fuelCondensedKg=(stats.fuelCondensedKg??0)+kg
        outside.out.invalidateAir()
      }
    }else {
      // Evaporation cools the wet surface. Never cross the low-temperature
      // bound in one explicit step, including for the final thinning film.
      const delta = t - roomK
      const limit = (this.energy + 60 * cp * this.kg) / (latent + vaporCv * delta + 60 * cp)
      this.evaporate(Math.min(limit, drive * swept), delta, stats,outside)
    }
  }
}

class Pool extends AmberLayer {
  radius: number
  constructor(readonly spec: FuelPoolSpec) {
    super(spec.kg, spec.kg * cp * ((spec.temperatureC ?? AMBIENT_C) - AMBIENT_C))
    this.radius = Math.min(spec.radius, Math.sqrt(this.kg / (density * pi * .008)))
  }

  get area() { return pi * this.radius ** 2 }
  get depth() { return this.kg ? this.kg / (density * this.area) : 0 }

  contains(p: Vec3) {
    const c = this.spec.center
    return this.kg > 0 && p.y >= c.y - 1e-7 && p.y <= c.y + this.depth + .002 &&
      (p.x - c.x) ** 2 + (p.z - c.z) ** 2 <= this.radius ** 2
  }

  frame(): FuelPoolFrame {
    return { center: { ...this.spec.center }, radius: this.radius, depth: this.depth, kg: this.kg,
      temperatureC: this.temperatureC, thermalJ: this.energy, chemicalJ: this.kg * fuel,
      evaporatedKg: this.evaporated, burning: this.burning }
  }

  // In a shallow tray, gravity spreads the film until the rim or an
  // effective wetting thickness stops it. Volume is always mass / density.
  private spread() {
    const limit = Math.min(this.spec.radius, Math.sqrt(this.kg / (density * pi * .0005)))
    const wave = Math.sqrt(9.81 * this.depth)
    this.radius = Math.min(limit, this.radius + wave * DT)
  }

  contact(body: Body, stats: MatterStats, gas: Atmosphere) {
    if (!this.kg) return
    const c = this.spec.center, p = body.position
    const top = c.y + this.depth
    const d = Math.hypot(p.x - c.x, p.z - c.z)
    if (Math.abs(p.y - top) > 2 * body.size + .002 || d > this.radius + 2 * body.size) return
    const ratio = Math.min(1, this.radius / Math.max(1e-9, d))
    const test = vec3(c.x + ratio * (p.x - c.x), top, c.z + ratio * (p.z - c.z))
    const q = body.collider.projectPoint(test, true)?.point
    if (!q || q.y > top + .002 || q.y < c.y - .002 ||
      Math.hypot(q.x - c.x, q.z - c.z) > this.radius) return
    const point = vec3(c.x, top, c.z)
    if (gas.vessel(point) !== gas.vessel(p) || gas.rooms?.panels.some(w => w.blocks(point, p))) return
    const state = phase(body)
    const cap = 1 / (1 / state.capacity + 1 / (this.kg * cp))
    const area = Math.min(this.area, pi * body.size ** 2)
    const diff = state.temperatureC - this.temperatureC
    const transfer = Math.min(this.kg * cp * maxDelta - this.energy, diff * Math.min(cap, 650 * area * DT))
    body.heat -= transfer
    this.energy += transfer
    stats.contactJ += Math.abs(transfer)
  }

  advance(gas: Atmosphere, stats: MatterStats) {
    if (!this.kg) return
    this.spread()
    const c = this.spec.center
    const point=vec3(c.x,c.y+this.depth,c.z),air=gas.at(point)
    this.exchange(air,stats,density*pi*this.spec.radius**2*maxDepth,
      !air&&gas.outdoors?{out:gas.outdoors,point}:undefined)
    this.radius = this.kg ? Math.max(this.radius, Math.sqrt(this.kg / (pi * density * maxDepth))) : 0
  }
}

export class FuelPools {
  private readonly pools: Pool[]
  constructor(specs: readonly FuelPoolSpec[] = []) { this.pools = specs.map(spec => new Pool(spec)) }
  get active() { return this.pools.some(p => p.kg > 0) }
  at(point: Vec3) { return this.pools.find(p => p.contains(point)) }
  snapshot() { return this.pools.map(p => p.frame()) }
  contact(b: Body, stats: MatterStats, gas: Atmosphere) {
    if (b.material === 'Field' || b.material === 'Plasma' || b.material === 'Ice' || b.liquid ||
        b.role === 'character' || b.role === 'floor' || b.role === 'obstacle' || b.spent) return
    for (const pool of this.pools) pool.contact(b, stats, gas)
  }
  advance(gas: Atmosphere, stats: MatterStats) {
    for (const pool of this.pools) pool.advance(gas, stats)
  }
}
