import { AMBIENT_C, PROPERTIES } from '../contracts/materials'
import type { WaterCell } from '../contracts/world'
import type { Body } from './arena'
import type { Atmosphere, Chamber } from './atmosphere'
import { coldEnergy, phase } from './enthalpy'

const CP = PROPERTIES.Ice.liquidCp
export const liquidHeat = (kg: number, temperatureC: number) =>
  coldEnergy(kg) + kg * CP * (temperatureC - AMBIENT_C)

// A newly wetted skin can flash a thin film before the whole column
// boils. Only the part of the actual flux still driven by superheat
// after contact is available. The water then pays both sensible and
// latent costs from that one budget in Overland.absorb.
export function flashBudget(q:number,hot:number,after:number,cold:number){
  return q>0&&hot>cold&&after>100?q*Math.min(1,(after-100)/(hot-cold)):0
}

// A parcel uses the same enthalpy datum as its original block. Heat and
// mass are authoritative; all temperature and phase readings are derived.
export function waterState(p: WaterCell) {
  return { material: 'Ice' as const, thermalMass: p.kg, boilingC: p.boilingC ?? 100,
    heat: p.heatJ ?? liquidHeat(p.kg, p.temperatureC) }
}

export function refreshWater(p: WaterCell) {
  if (p.kg <= 0) return
  const s = phase(waterState(p))
  // Extra enthalpy beyond dry-out belongs to the released gas. Do not
  // radiate it away as if a superheated dry parcel still had a liquid skin.
  p.temperatureC = Math.min(s.temperatureC, p.boilingC ?? 100)
  p.meltFraction = s.meltFraction
}

export function applyWaterHeat(b: Body, p: WaterCell, joules: number) {
  if (!(p.kg > 0) || p.source.id !== b.handle.id || p.source.generation !== b.handle.generation)
    throw new Error('水团已经消失或不属于此实体')
  p.heatJ = (p.heatJ ?? liquidHeat(p.kg, p.temperatureC)) + joules
  b.heat += joules
  refreshWater(p)
}

// Whole-entity commands have no point of application. Their mass share
// must be immediately visible even to another read within the same VM tick.
export function applyBodyHeat(b: Body, water: readonly WaterCell[], joules: number) {
  b.heat += joules
  if (!b.flowing || !joules) return
  const cells = water.filter(p => p.source.id === b.handle.id &&
    p.source.generation === b.handle.generation && p.kg > 0)
  // Remove heat from tiny cold parcels only as far as the reference ice
  // permits, then share the remaining withdrawal among the warmer parcels.
  if (joules < 0) cells.sort((a,b) => waterState(a).heat / a.kg - waterState(b).heat / b.kg)
  let mass = b.thermalMass, remaining = joules
  for (const p of cells) {
    const before = p.heatJ ?? liquidHeat(p.kg, p.temperatureC)
    const share = remaining * p.kg / mass
    const change = share < 0 ? Math.max(share, -Math.max(0, before)) : share
    p.heatJ = before + change
    refreshWater(p)
    remaining -= change
    mass -= p.kg
  }
}

export interface WaterNode extends ReturnType<typeof waterState> {
  cell: WaterCell
  room?: Chamber
  position: WaterCell['position']
  area: number
  footprint: number
}

// The handle is an aggregate, never a second thermal reservoir. Only the
// difference from calls targeting the whole entity is shared by mass.
export function waterNodes(body: Body, cells: WaterCell[], gas: Atmosphere) {
  let known = 0, kg = 0
  for (const p of cells) {
    known += p.heatJ ?? liquidHeat(p.kg, p.temperatureC)
    kg += p.kg
  }
  const change = (body.heat - known) / kg
  return cells.map((p): WaterNode => {
    const room = gas.at(p.position)
    p.boilingC = room?.boilingC ?? 100
    const sample = waterState(p)
    sample.heat += change * p.kg
    p.heatJ = sample.heat
    refreshWater(p)
    const footprint = Math.PI * p.radius ** 2
    const area = p.grounded ? footprint + 2 * Math.PI * p.radius * p.depth : 4 * footprint
    return { ...sample, cell: p, room, position: p.position, footprint, area }
  })
}

// Collider distance is anisotropic: a millimetre-deep puddle cannot heat a
// solid suspended a full horizontal radius above its surface.
export function wettedGap(node: WaterNode, body: Body, reach: number) {
  const { position: p, depth, radius } = node.cell
  const span = 2 * body.size + Math.max(radius, depth / 2) + reach
  if (Math.abs(p.x - body.position.x) > span || Math.abs(p.y - body.position.y) > span ||
    Math.abs(p.z - body.position.z) > span) return Infinity
  const closest = body.collider.projectPoint(p, true)?.point
  if (!closest) return Infinity
  return Math.hypot(Math.max(0, Math.abs(closest.y - p.y) - depth / 2),
    Math.max(0, Math.hypot(closest.x - p.x, closest.z - p.z) - radius))
}

const offsets: number[] = []
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++)
  offsets.push(x + y * 8192 + z * 67108864)

// Contact exchange in a uniform grid. Probe each unordered pair once,
// including pairs from one source. Account for molecular conduction and
// unresolved stirring from the local relative velocity. The shared thermal
// solver limits the sum of all competing exchanges at each endpoint.
export function waterDiffusion(points: WaterNode[], pair: (a: WaterNode, b: WaterNode, watts: number) => void) {
  if (points.length < 2) return
  let spacing = .024
  for (const { cell: p } of points) spacing = Math.max(spacing, p.radius * 2, p.depth)
  spacing += .001
  const grid = new Map<number, WaterNode[]>()
  for (const a of points) {
    const p = a.cell
    const { x, y, z } = p.position
    const key = Math.floor(x / spacing) + 8192 * Math.floor(y / spacing) + 67108864 * Math.floor(z / spacing)
    for (const offset of offsets) {
      const nearby = grid.get(key + offset)
      if (!nearby) continue
      // Bound pathological co-located releases without merging inventories.
      for (let i = nearby.length - 1; i >= Math.max(0, nearby.length - 48); i--) {
        const b = nearby[i], q = b.cell
        const dy = y - q.position.y
        if (Math.abs(dy) > .5 * (p.depth + q.depth) + .001) continue
        const rr = (x - q.position.x) ** 2 + (z - q.position.z) ** 2
        if (rr > (p.radius + q.radius) ** 2) continue
        const dt = p.temperatureC - q.temperatureC
        if (Math.abs(dt) < 1e-8) continue
        const u = p.velocity, v = q.velocity
        const stir = Math.min(3, Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z))
        const length = Math.max(.001, Math.cbrt(.0005 * (p.kg + q.kg)))
        const diffusivity = .6 / (1000 * CP) + .018 * stir * length
        const capacity = CP * p.kg * q.kg / (p.kg + q.kg)
        const watts = capacity * diffusivity * Math.abs(dt) / Math.max(.25 * length ** 2, rr + dy * dy)
        if (dt > 0) pair(a, b, watts)
        else pair(b, a, watts)
      }
    }
    const bin = grid.get(key)
    if (bin) bin.push(a)
    else grid.set(key, [a])
  }
}
