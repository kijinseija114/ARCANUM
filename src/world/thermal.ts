import { movingJ } from './energy'
import RAPIER from '@dimforge/rapier3d-compat'
import { AMBIENT_C, PROPERTIES, SUBSTANCE, WATER_LATENT_VAPOR_J_KG, type MatterStats } from '../contracts/materials'
import { JOULES_PER_MP, type WorldEffect, type WaterCell } from '../contracts/world'
import type { Atmosphere, Chamber } from './atmosphere'
import { type BodyKind, type Vec3 } from '../contracts/values'
import { comparePosition, DT, MATERIALS, type Body } from './arena'
import { kinetic, minus, norm } from './dynamics'
import { ambientHeat, coldEnergy, conductionPort, conductSensible, equilibrate, phase, stockFuel, substance, waterBoiling } from './enthalpy'
import { refreshWater, waterDiffusion, waterNodes, wettedGap, type WaterNode } from './water-heat'

type HeatNode = Body | WaterNode

export function emptyMatter(): MatterStats {
  return { formationJ: 0, liftJ: 0, creationMana: 0, heatingJ: 0, transferJ: 0, chemicalJ: 0,
    ambientJ: 0, precipitationJ: 0, fractures: 0, ignitions: 0, melts: 0, coolingJ: 0, fuelImportedJ: 0,
    fuelStockJ: stockFuel('Wood', 32), fuelReturnedJ: 0, removedHeatJ: 0, contactJ: 0, diffusionJ: 0, impactJ: 0, vaporJ: 0,
    evaporatedKg: 0, escapedSteamKg: 0, condensateKg: 0, oxygenUsedKg: 0, gasJ: 0, gasWorkJ: 0, ruptures: 0 }
}

// Transport existing feedstock from the reference plane. The chemical energy
// brought in with wood is a separate input, never booked as magical work.
export function creation(kind: BodyKind, y: number) {
  const kg = MATERIALS[kind].mass
  const material = SUBSTANCE[kind]
  const p = substance(material)
  const formationJ = kg * (p?.formation ?? (material === 'Plasma' ? 8000 : 0))
  const liftJ = material === 'Field' ? 0 : kg * 9.81 * Math.max(0, y)
  const coolingJ = material === 'Ice' ? coldEnergy(kg) : 0
  const creationMana = 32 + Math.ceil((formationJ + liftJ + coolingJ) / JOULES_PER_MP)
  return { formationJ, liftJ, coolingJ, creationMana, fuelImportedJ: stockFuel(material, kg) }
}

export function clearPath(walls: readonly Body[], from: Vec3, to: Vec3, range: number) {
  const d = minus(to, from)
  const length = norm(d)
  if (length > range) return false
  if (!walls.length || length < 1e-6) return true
  const ray = new RAPIER.Ray(from, d)
  const x=(from.x+to.x)/2,y=(from.y+to.y)/2,z=(from.z+to.z)/2
  const hx=Math.abs(d.x)/2,hy=Math.abs(d.y)/2,hz=Math.abs(d.z)/2
  for(const w of walls){
    // Cuboids in any pose fit inside sqrt(3) times their largest half
    // extent. Reject distant streets without entering the physics engine.
    const p=w.position,r=1.74*w.size+.002
    if(Math.abs(p.x-x)>hx+r||Math.abs(p.z-z)>hz+r||Math.abs(p.y-y)>hy+r)continue
    if(w.collider.castRay(ray,1,true)>=0)return false
  }
  return true
}

function surface(b: HeatNode) {
  if ('cell' in b) return b.area
  return b.shape === 'Cube' ? 8 * b.size * (b.size + 2 * b.halfHeight) : 4 * Math.PI * b.size ** 2
}

function catchment(b: HeatNode) {
  if ('cell' in b) return b.footprint
  if (b.shape !== 'Cube') return Math.PI * b.size ** 2
  // Project each of the three upper faces onto the horizontal plane.
  const { x, y, z, w } = b.rigid.rotation()
  const sides = 2 * (Math.abs(x * y + w * z) + Math.abs(y * z - w * x))
  return 4 * b.size * (b.size * Math.abs(1 - 2 * (x * x + z * z)) + b.halfHeight * sides)
}

function referenceHeat(b: HeatNode) {
  return 'cell' in b ? coldEnergy(b.thermalMass) : ambientHeat(b)
}

// Incoming rain (20 °C) and snow (0 °C) leave as runoff or vapor. One
// vertical sample per collider or parcel approximates overhead shelter.
function precipitation(b: HeatNode, solids: Body[], walls: readonly Body[], rain: number, snow: number) {
  if (!snow && b.heat === referenceHeat(b)) return 0
  const ray = new RAPIER.Ray(b.position, { x: 0, y: 1, z: 0 })
  const blocks = (other: Body) => other !== b &&
    Math.abs(other.position.x - b.position.x) <= 2 * other.size &&
    Math.abs(other.position.z - b.position.z) <= 2 * other.size &&
    other.position.y >= b.position.y && other.collider.castRay(ray, 200, true) >= 0
  if (walls.some(blocks) || solids.some(blocks)) return 0
  const scale = catchment(b) * DT / 3600
  const water = rain * 12 * scale, ice = snow * 3 * scale // kg/m² per hour at full intensity
  const drop = { material: 'Ice' as const, thermalMass: water + ice,
    heat: coldEnergy(water) - ice * PROPERTIES.Ice.initial * PROPERTIES.Ice.cp }
  if (drop.thermalMass <= 0) return 0
  if (phase(drop).temperatureC > phase(b).temperatureC) return -equilibrate(drop, b, Infinity)
  const capacity = waterBoiling(drop) + drop.thermalMass * WATER_LATENT_VAPOR_J_KG - drop.heat
  return equilibrate(b, drop, capacity)
}

function air(b: HeatNode, wind: Vec3, stats: MatterStats, gas:Atmosphere, cell?: Chamber) {
  const area='cell' in b?surface(b):b.dryArea??surface(b)*(b.airFraction??1)
  if(!area)return
  const state = phase(b)
  const t = 'cell' in b ? Math.min(b.boilingC, state.temperatureC) : state.temperatureC
  if (cell) {
    // Mix heat with the local gas, limited by both sensible capacities.
    const delta = t - (cell.temperature - 273.15)
    const reduced = 1 / (1 / cell.capacity + 1 / state.capacity)
    const q = delta * Math.min(reduced, 10 * area * DT)
    cell.sensible += q
    b.heat -= q
    return
  }
  const port='cell' in b?b.position:b.airPort??b.position
  const local=gas.outdoors?.air.thermalSite(port)
  if (t===AMBIENT_C&&!local?.heatJ) return
  const velocity = 'cell' in b ? b.cell.velocity : b.rigid.linvel()
  const h = 9 + 5 * Math.sqrt(norm(minus(velocity,gas.flowAt(port,wind))))
  // The plume can heat a passing load, and a hot box can preheat the
  // next voxel. Only radiation and convection beyond the resolved air
  // leave the domain. A fully submerged body has no such exchange.
  if(local){
    const ta=AMBIENT_C+local.heatJ/local.capacity
    const capacity=1/(1/state.capacity+1/local.capacity)
    const limit=Math.abs(t-ta)*capacity*-Math.expm1(-h*area*DT/capacity)
    const desired=conductSensible(b,ta,local.capacity,t>ta?Math.min(limit,b.heat):limit,1,360)
    const moved=desired?local.exchange(desired):0
    b.heat-=moved
    stats.contactJ+=Math.abs(moved)
  }
  const radiation = .83 * 5.67e-8 * ((273.15 + t) ** 4 - (273.15 + AMBIENT_C) ** 4)
  const flux = ((local?0:h * (t - AMBIENT_C)) + radiation) * area * DT
  const q = Math.sign(flux) * Math.min(Math.abs(flux), Math.abs(b.heat - referenceHeat(b)))
  b.heat -= q
  stats.ambientJ += q
}

function transition(b: Body, effects: WorldEffect[], stats: MatterStats, gas: Atmosphere) {
  const t = phase(b).temperatureC
  const on = b.fuelJ > 0 && t >= (b.burning ? 235 : 300) && gas.canBurn(b)
  if (on !== b.burning) {
    b.burning = on
    if (on) stats.ignitions++
    effects.push({ type: on ? 'ignite' : 'extinguish', position: b.position, color: b.color, strength: b.thermalMass })
  }
}

// Change the real support height and friction, preserving total mass. A
// partially melted sample is approximated as a single deforming parcel.
function soften(b: Body, effects: WorldEffect[], stats: MatterStats) {
  const { meltFraction: f } = phase(b)
  if (f >= 1 && !b.liquid) {
    stats.melts++
    effects.push({ type: 'melt', position: b.position, color: b.color, strength: b.thermalMass })
  }
  b.liquid = f >= 1
  if (!b.dynamic || b.shape !== 'Cube') return
  const height = (b.solidHalfHeight ?? b.size) * (1 - .84 * f)
  if (Math.abs(height - b.halfHeight) < .001 && (f !== 0 && f !== 1 || height === b.halfHeight)) return
  // Avoid changing the inertia at constant angular momentum and injecting
  // rotational energy as the block flattens.
  const spin = b.rigid.angvel()
  b.halfHeight = height
  b.collider.setHalfExtents({ x: b.size, y: height, z: b.size })
  b.collider.setMass(b.mass)
  b.rigid.recomputeMassPropertiesFromColliders()
  b.rigid.setAngvel(spin, true)
  b.collider.setFriction(.65 - .57 * f)
}

// Solid contacts can turn part of the relative kinetic energy actually lost
// in the solve into damage and heat. Each body's loss may only be used once.
// Both local impacts and contacts straddling two regions are limited
// to the same share of measured loss for heating and damage.
export function depositImpact(target:Body,q:number,stats:MatterStats){
  const p=substance(target.material)
  if(!p||!(q>0))return 0
  if(target.falling)target.falling.deposit(.12*q)
  else{
    const { temperatureC, meltFraction } = phase(target)
    const soft = target.material === 'Wood' ? Math.min(.8, Math.max(0, (temperatureC - 80) / 440)) : meltFraction
    const threshold = target.thermalMass * p.strength * (1 - soft * .85)
    if (!target.fragment && meltFraction < .95 && q > threshold * .035) {
      target.integrity = Math.max(0, target.integrity - .8 * q / threshold)
    }
    target.heat += .12 * q
  }
  stats.impactJ+=.12*q
  return .12*q
}

export function impactMeter(stats: MatterStats, strike?: (b: Body, work: number) => void) {
  const remaining = new Map<Body, number>()
  const net=(b:Body)=>b.falling ? b.falling.beforeJ-movingJ(b) :
    b.dynamic ? kinetic(b.mass, b.incoming) - kinetic(b.mass, b.rigid.linvel()) : 0
  return (a: Body, b: Body, speed: number,loss=Infinity) => {
    if (speed < .8 || !substance(a.material) || !substance(b.material)) return
    const da=net(a),db=net(b)
    const la=remaining.get(a)??Math.max(0,da),lb=remaining.get(b)??Math.max(0,db)
    if (la + lb <= 0) return
    const ma = a.dynamic||a.falling?a.mass:0, mb = b.dynamic||b.falling?b.mass:0
    const reduced = ma && mb ? ma * mb / (ma + mb) : ma || mb
    const available = Math.min(loss,.5 * reduced * speed * speed, la + lb + Math.min(0,da) + Math.min(0,db))
    if (available <= 0) return
    if (a.role === 'obstacle') strike?.(a, .5 * available)
    if (b.role === 'obstacle') strike?.(b, .5 * available)
    remaining.set(a, la * (1 - available / (la + lb)))
    remaining.set(b, lb * (1 - available / (la + lb)))
    const targets = [a, b].filter(x => x.falling||x.dynamic && x.role !== 'focus' && x.shape !== 'Crystal')
    for (const target of targets)depositImpact(target,available/targets.length,stats)
  }
}

export function thermalStep(bodies: Iterable<Body>, walls: readonly Body[], wind: Vec3,
  effects: WorldEffect[], stats: MatterStats, gas: Atmosphere, water: readonly WaterCell[], rain = 0, snow = 0) {
  const solids: Body[] = []
  const streams = new Map<number, WaterCell[]>()
  for (const p of water) {
    if (p.kg <= 0) continue
    const existing = streams.get(p.source.id)
    if (existing) existing.push(p)
    else streams.set(p.source.id, [p])
  }
  const pools = new Map<Body, WaterNode[]>()
  const points: WaterNode[] = []
  let active = false
  for (const b of bodies) {
    b.riverContact=undefined
    b.wetContact=undefined
    b.radiantContact=undefined
    if (b.role === 'floor' || b.role === 'obstacle' || b.role === 'character' || !substance(b.material)) continue
    if (b.heat || b.material === 'Ice' || b.burning || b.liquid || b.halfHeight !== (b.solidHalfHeight ?? b.size)) active = true
    const stream = b.flowing && streams.get(b.handle.id)
    if (!stream) solids.push(b)
    else {
      const nodes = waterNodes(b, stream, gas)
      pools.set(b, nodes)
      points.push(...nodes)
      b.boilingC = gas.at(b.position)?.boilingC ?? 100
    }
  }
  if (!active && !snow && !gas.cells.length && !gas.rooms?.cells.length && !gas.outdoors?.air.busy) return
  // Resolve competing claims on a finite pocket of air in the same
  // order as the gas and liquid impulses on these bodies.
  if(gas.outdoors&&solids.length>1)solids.sort(comparePosition)
  // Freeze neighbor states during each exchange pass. A new flame starts
  // contributing next step; iterating two sources cannot re-spend one packet.
  const changes = new Map<HeatNode, number>()
  const deposit = (b: HeatNode, q: number) => changes.set(b, (changes.get(b) ?? 0) + q)
  const conduct = new Map<HeatNode, number>()
  const links: { from: HeatNode; to: HeatNode; proposed: number }[] = []
  function connect(from: HeatNode, to: HeatNode, watts: number) {
    // A reduced sensible capacity is exact for ordinary liquid diffusion.
    // At phase boundaries it is conservative and still bounds overshoot.
    const bothWater = 'cell' in from && 'cell' in to
    const equilibrium = bothWater ? (from.cell.temperatureC - to.cell.temperatureC) /
      (1 / phase(from).capacity + 1 / phase(to).capacity) : equilibrate(from, to, Infinity)
    if (equilibrium <= 0 || watts <= 0) return
    const proposed = Math.min(equilibrium, watts * DT)
    links.push({ from, to, proposed })
    const ratio = proposed / equilibrium
    conduct.set(from, (conduct.get(from) ?? 0) + ratio)
    conduct.set(to, (conduct.get(to) ?? 0) + ratio)
  }
  const isolated = (a: Chamber | undefined, b: Chamber | undefined) =>
    a !== b && (gas.cells.includes(a!) || gas.cells.includes(b!))
  waterDiffusion(points, (a, b, watts) => {
    if (!isolated(a.room, b.room) && clearPath(walls, a.position, b.position, Infinity)) connect(a, b, watts)
  })
  const flame = new Map<Body, number>()
  const regions = new Map<Body, Chamber | undefined>()
  const temperatures = new Map<Body, number>()
  for (const b of solids) {
    const cell = gas.at(b.airPort??b.position)
    regions.set(b, cell)
    // Sample once for all sources before any of them releases vapor.
    if (b.material === 'Ice') b.boilingC = cell?.boilingC ?? 100
    temperatures.set(b, phase(b).temperatureC)
    transition(b, effects, stats, gas)
    if (!b.burning) continue
    flame.set(b, Math.min(b.fuelJ, 180000 * b.thermalMass * DT * (b.airFraction??1)))
  }
  gas.burn(flame, stats)
  for (const [b, consumed] of flame) {
    b.fuelJ -= consumed
    stats.chemicalJ += consumed
    b.integrity = Math.min(b.integrity, b.fuelJ / stockFuel(b.material, b.thermalMass))
    deposit(b, .36 * consumed)
    flame.set(b, .64 * consumed)
  }
  for (const a of solids) {
    const ta = temperatures.get(a)!
    const chamber = regions.get(a)
    const nearby: { target: HeatNode; weight: number }[] = []
    let sum = 0
    for (const b of solids) {
      if (a === b || isolated(chamber, regions.get(b))) continue
      const tb = temperatures.get(b)!
      if (ta <= tb && !a.burning) continue
      const offset = minus(b.position, a.position)
      const distance = norm(offset)
      const reach = a.size + b.size + (a.burning ? 2.6 : 1.5)
      if (distance > reach) continue
      const contact = a.collider.contactCollider(b.collider, a.burning ? 2.6 : .008)
      if (!contact || !clearPath(walls, a.position, b.position, Infinity)) continue
      const gap = Math.max(0, contact.distance)
      if (gap < .008 && ta > tb) {
        const pa = substance(a.material)!, pb = substance(b.material)!
        const k = 2 / (1 / pa.conductivity + 1 / pb.conductivity)
        const wet = a.liquid || b.liquid
        connect(a, b, (wet ? 1800 : 140 * k) * 4 * Math.min(a.size, b.size) ** 2 * (ta - tb))
      }
      if (!a.burning || tb > 1000) continue
      const flow = gas.flowAt(a.airPort??a.position, wind)
      const drift = (offset.x * flow.x + offset.y * flow.y + offset.z * flow.z) / Math.max(.1, distance)
      const weight = .38 * (b.size / (b.size + gap)) ** 2 * Math.max(.25, Math.min(1.9, 1 + .15 * drift))
      nearby.push({ target: b, weight })
      sum += weight
    }
    for (const p of points) {
      const tb = p.cell.temperatureC
      if ((!a.burning && Math.abs(ta - tb) < 1e-8) || isolated(chamber, p.room)) continue
      const reach = a.burning ? 2.6 : .002
      const gap = wettedGap(p, a, reach)
      if (gap > reach || !clearPath(walls, a.position, p.position, Infinity)) continue
      if (gap <= .002) {
        // A moving drop flattens into a thin film across the hot face.
        // Approximate the renewing contact patch during this step. A
        // stationary puddle keeps its original footprint. The shared
        // equilibrium limiter below still bounds both heat reservoirs.
        const speed=p.cell.grounded?0:norm(minus(p.cell.velocity,a.rigid.linvel()))
        const spread=1+Math.min(42,speed*DT/.0016)
        const area=Math.min(p.footprint*spread,4*a.size**2)
        const watts = 1800 * area * Math.abs(ta - tb)
        if (ta > tb) connect(a, p, watts)
        else if (tb > ta) connect(p, a, watts)
      }
      if (!a.burning || tb > 1000) continue
      const offset = minus(p.position, a.position), flow = gas.flowAt(a.airPort??a.position, wind)
      const drift = (offset.x * flow.x + offset.y * flow.y + offset.z * flow.z) / Math.max(.1, norm(offset))
      const weight = .38 * (p.cell.radius / (a.size + gap)) ** 2 * Math.max(.25, Math.min(1.9, 1 + .15 * drift))
      nearby.push({ target: p, weight })
      sum += weight
    }
    const q = flame.get(a) ?? 0
    for (const { target, weight } of nearby) {
      const received=q * weight / Math.max(1, sum)
      deposit(target, received)
      // Use the actual share after occlusion, exposure, wind and competing
      // receivers. Nothing here ignites the neighbour or spends more heat.
      if(!('cell' in target) && target.material==='Wood' && !target.burning &&
        received>(target.radiantContact?.joules??0))
        target.radiantContact={from:conductionPort(a),joules:received}
    }
    const lost = q * Math.max(0, 1 - sum)
    if (chamber) chamber.sensible += lost * .25
    const caught=!chamber&&q&&gas.outdoors?gas.outdoors.firebrand(a.airPort??a.position,lost*.64,q/.64,stats):0
    stats.ambientJ += chamber ? lost * .75 : lost-caught
  }
  // Each node's update is a convex combination of its initial enthalpy
  // and its pairwise equilibria. A crowded cold body cannot become hotter
  // than all its neighbors, and equal contacts share the source evenly.
  for (const { from, to, proposed } of links) {
    const q = proposed / Math.max(1, conduct.get(from)!, conduct.get(to)!)
    deposit(from, -q)
    deposit(to, q)
    if(!('cell' in from) && 'cell' in to && !to.cell.grounded && q>(from.wetContact?.joules??0))
      from.wetContact={point:to.position,joules:q,medium:'spray'}
    if ('cell' in from && 'cell' in to) stats.diffusionJ = (stats.diffusionJ ?? 0) + q
    else stats.contactJ += q
  }
  function exchange(b: HeatNode, chamber?: Chamber) {
    b.heat += changes.get(b) ?? 0
    air(b, wind, stats, gas, chamber)
    if (!chamber && (rain || snow)) {
      const q = precipitation(b, solids, walls, rain, snow)
      b.heat -= q
      stats.ambientJ += q
      stats.precipitationJ += q
    }
  }
  for (const b of solids) {
    exchange(b, regions.get(b))
    transition(b, effects, stats, gas)
    soften(b, effects, stats)
  }
  for (const [b, nodes] of pools) {
    b.heat = 0
    let thawed = false
    for (const p of nodes) {
      exchange(p, p.room)
      p.cell.heatJ = p.heat
      refreshWater(p.cell)
      b.heat += p.heat
      if (p.cell.meltFraction! > 0) thawed = true
    }
    if (!thawed) soften(b, effects, stats)
  }
}
