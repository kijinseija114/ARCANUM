import type { BodyKind } from './values'

export const MATTER = ['Wood', 'Rock', 'Ice', 'Glass', 'Metal'] as const
export type Substance = typeof MATTER[number]
export type Material = Substance | 'Field' | 'Plasma'
export const AMBIENT_C = 20
export const WOOD_DENSITY = 600 // kg/m³ of solid timber, excluding air between logs
export const AMBIENT_OXYGEN = .2095
export const WATER_LATENT_VAPOR_J_KG = 2256000

// Effective game materials. cp and liquidCp in J/(kg K), latent, fuel and
// formation in J/kg. Strength is the fracture work of a 1 kg specimen.
export const PROPERTIES = {
  Wood:  { cp: 1600, initial: 20, melt: Infinity, latent: 0, liquidCp: 1600, strength: 245, conductivity: .2, fuel: 14e6, formation: 1536 },
  Rock:  { cp: 800, initial: 20, melt: 1200, latent: 400000, liquidCp: 1100, strength: 560, conductivity: 2, fuel: 0, formation: 1280 },
  Ice:   { cp: 2100, initial: -10, melt: 0, latent: 334000, liquidCp: 4180, strength: 80, conductivity: 2.2, fuel: 0, formation: 1200 },
  Glass: { cp: 840, initial: 20, melt: 800, latent: 120000, liquidCp: 1000, strength: 30, conductivity: 1, fuel: 0, formation: 3600 },
  Metal: { cp: 450, initial: 20, melt: 232, latent: 60000, liquidCp: 510, strength: 720, conductivity: 56, fuel: 0, formation: 4800 },
} as const

export const SUBSTANCE: Record<BodyKind, Material> = {
  Plasma: 'Plasma', Light: 'Field', Shard: 'Field', Stone: 'Rock', Cube: 'Wood',
  Crystal: 'Glass', Glass: 'Glass', Metal: 'Metal', Ice: 'Ice',
}

export interface MatterStats {
  formationJ: number
  liftJ: number
  creationMana: number
  heatingJ: number
  transferJ: number
  chemicalJ: number
  ambientJ: number // net energy lost to surroundings, negative when warmed by air
  precipitationJ: number // part of ambientJ carried away by rain and snow
  fractures: number
  ignitions: number
  melts: number
  coolingJ: number // cold stock prepared below ambient
  fuelImportedJ: number // chemical energy in transported wood
  fuelReturnedJ: number // unused chemical energy sent back on dismissal
  fuelStockJ: number // remaining combustible feedstock in this scene
  removedHeatJ: number // sensible and phase energy exported with dismissed solids
  contactJ: number
  diffusionJ?: number
  impactJ: number
  vaporJ: number
  evaporatedKg: number
  escapedSteamKg: number
  condensateKg: number
  oxygenUsedKg: number
  gasJ: number
  gasWorkJ: number
  /** Resolved hydraulic work returned to the river as heat. */
  riverHeatJ?: number
  /** Air mixing heat, already deducted from gasWorkJ. */
  airMixJ?: number
  breachJ?: number
  bucklingWorkJ?:number // mechanical work released at a yielding support
  pyrolysisJ?: number // chemical energy moved from wood to gas
  gasBurnJ?: number // cumulative oxidation of combustible gas, included in chemicalJ
  escapedFuelJ?: number
  fuelEvaporatedKg?: number
  oilSpilledKg?: number
  oilSpilledJ?: number
  compressionJ?: number
  vesselHydraulicJ?: number // signed hydraulic work returned as heat to vessel cargo
  atmosphereWorkJ?: number // reference pressure work on displaced free volume
  tippingJ?: number
  fuelBurnedKg?: number
  fuelCondensedKg?: number
  escapedFuelKg?: number
  extractedJ?: number // heat pumped out of the basin
  facadeSmokeInKg?:number
  facadeSmokeOutKg?:number
  /** Condensed into the moving ground inventory, excluded from wall condensate. */
  dewKg?:number
  facadeSteamInKg?:number
  facadeSteamOutKg?:number
  facadeVaporInKg?:number
  facadeVaporOutKg?:number
  facadeFuelInJ?:number
  facadeFuelOutJ?:number
  facadeHeatInJ?:number
  facadeHeatOutJ?:number
  draftJ?: number // work delivered by an aperture actuator, J
  coolingWorkJ?: number // work supplied to refrigeration (also heats its sink)
  smokeProducedKg?: number
  /** Directly to unmodelled air. Street and field exhaust are counted at their own boundaries. */
  escapedSmokeKg?: number
  deflagrations?: number // distinct flame fronts, not cells
  ruptures: number
}
