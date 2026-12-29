import { color } from '../contracts/values'
import { PROPERTIES, type MatterStats } from '../contracts/materials'
import type { WorldEffect } from '../contracts/world'
import type { Chamber } from './atmosphere'
import type { Body } from './arena'
import { DT } from './arena'
import { phase } from './enthalpy'
import { AMBER } from './fuel'

// Effective, game-scale species. Fuel travels as chemical energy, soot as a
// passive fraction of the dry gas. They are never booked as sensible heat.
export const PER_OXYGEN_KG = 13.1e6
const WOOD = PROPERTIES.Wood.fuel
const tint = color(1, .46, .11)
const clamp = (x: number) => Math.min(1, Math.max(0, x))

function soot(cell: Chamber, kg: number, stats: MatterStats) {
  cell.smokeKg += kg
  stats.smokeProducedKg = (stats.smokeProducedKg ?? 0) + kg
}

// The solid fuel reservoir is distinct from the rigid collider. Oxygen-starved
// wood gives up volatiles even after flameout if it remains hot enough.
// Heat carried by the evolving gas comes out of the solid, not its fuel twice.
export function evolve(cell: Chamber, wood: Body, stats: MatterStats) {
  if (wood.material !== 'Wood' || !wood.fuelJ) return
  const temperature = phase(wood).temperatureC
  const scarcity = clamp((.175 - cell.oxygen) / .035)
  if (!scarcity) return
  const hot = clamp((temperature - (wood.burning ? 260 : 580)) / 180)
  const q = Math.min(wood.fuelJ, hot * scarcity * DT * wood.thermalMass * (wood.airFraction??1) * (wood.burning ? 65000 : 36000))
  if (q <= 0) return
  const kg = q / WOOD
  const carried = Math.min(wood.heat, kg * 718 * Math.max(0, temperature - 20))
  wood.fuelJ -= q
  wood.integrity = Math.min(wood.integrity, wood.fuelJ / (wood.thermalMass * WOOD))
  wood.heat -= carried
  cell.sensible += carried
  cell.gasFuelJ += q
  cell.dry += kg
  stats.pyrolysisJ = (stats.pyrolysisJ ?? 0) + q
  soot(cell, kg * .06, stats)
}

export function exhaust(cell: Chamber, heat: number, stats: MatterStats) {
  if (heat > 0) soot(cell, heat / WOOD * (.008 + .04 * clamp((.19 - cell.oxygen) / .05)), stats)
}

// Gas oxidation has its own finite rate and consumes real local oxygen.
// The indoor solver and an outdoor voxel use the same game mixture.
// Soot alone carries no chemical reserve. No pilot, no new flame.
export function gasReaction(gasJ:number,oilKg:number,mass:number,steam:number,o2:number,
  active:boolean,pilot:boolean,dt:number){
  if(!(gasJ>0&&mass>0&&(active||pilot))||o2<=(active?.142:.154))return 0
  const woodGas=Math.max(0,gasJ-oilKg*AMBER.fuel)
  const mixture=oilKg?(oilKg+woodGas/WOOD)/mass:gasJ/(WOOD*mass)
  if(mixture<(active?.0007:.0045)||mixture>.14)return 0
  const dilution=clamp(1-5*steam/mass)
  const oxygen=clamp((o2-.14)/.035)
  return gasJ*(1-Math.exp(-24*dt*dilution*oxygen))
}

// Neighbour contact is read from the previous front, so iterating the mesh
// in reverse cannot burn the whole building in one tick.
export function oxidise(cell: Chamber, contact: boolean, stats: MatterStats, effects: WorldEffect[]) {
  const active = cell.gasBurnJ > 0
  cell.gasBurnJ = 0
  cell.oilBurnedKg = 0
  if (cell.gasFuelJ < 1e-6) return
  const released = Math.min(cell.gasBurnBudget,gasReaction(cell.gasFuelJ,cell.fuelVaporKg,
    cell.dry+cell.steam,cell.steam,cell.oxygen,active,contact||cell.hot||cell.temperature>820,DT))
  if (released < 1e-6) return
  const used = released / PER_OXYGEN_KG
  // Oxidise the same fraction of every constituent. Keep this mass in dry
  // as products and move the spent vapour's latent inventory to sensible.
  if (cell.fuelVaporKg) {
    const kg = cell.fuelVaporKg * (released / cell.gasFuelJ)
    cell.oilBurnedKg = kg
    cell.fuelVaporKg -= kg
    cell.sensible += kg * AMBER.latent
    stats.fuelBurnedKg = (stats.fuelBurnedKg ?? 0) + kg
  }
  cell.gasBurnJ = released
  cell.gasFuelJ -= released
  cell.oxygenKg -= used
  cell.sensible += released
  stats.oxygenUsedKg += used
  stats.chemicalJ += released
  stats.gasBurnJ = (stats.gasBurnJ ?? 0) + released
  soot(cell, released / WOOD * .006, stats)
  if (!active && !contact) {
    stats.deflagrations = (stats.deflagrations ?? 0) + 1
    effects.push({ type: 'deflagration', position: { ...cell.spec.center }, color: tint,
      strength: released, radius: Math.cbrt(cell.volume) * .5 })
  }
}
