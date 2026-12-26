import type { BodyKind, CollisionEvent, Color, EntityHandle, Value, Vec3 } from './values'
import type { Material, MatterStats } from './materials'

export const HOST_NAMES = [
  'summon', 'destroy', 'apply_force', 'apply_impulse', 'set_velocity',
  'query_sphere', 'raycast', 'emit_light', 'emit_particles', 'attach_constraint',
  'position_of', 'velocity_of', 'is_alive', 'is_dynamic', 'set_color', 'set_gravity',
  'orbit', 'cast_origin', 'cast_aim', 'caster_position', 'ground_cast',
  'charge', 'momentum_of', 'charge_of', 'damage_of',
  'mass_of', 'kinetic_of', 'heat_of', 'wind_velocity', 'drag_of', 'vent',
  'temperature_of', 'melt_of', 'integrity_of', 'is_burning', 'heat', 'transfer_heat',
  'creation_cost', 'heat_capacity_of', 'fuel_of', 'fuel_stock', 'vapor_of',
  'water_at', 'pressure_at', 'oxygen_at', 'steam_at', 'valve_at', 'set_valve', 'stress_of',
  'boiling_at', 'air_velocity_at', 'air_temp_at', 'sealed_at', 'opening_at', 'set_open', 'breach',
  'water_temp_at', 'heat_water', 'buoyancy_of', 'displaced_of', 'smoke_at', 'gas_fuel_at', 'heat_air',
  'level_at', 'ice_at', 'ice_stress_at', 'spilled_at', 'chill_water', 'fuel_at', 'fuel_vapor_at', 'heat_fuel',
  'panel_load_at', 'panel_bend_at',
  'oil_at', 'ice_load_at', 'water_velocity_at', 'gas_volume_at', 'surge_at',
  'gate_at', 'set_gate', 'vessel_mass_at', 'vessel_spill_at', 'tip_vessel',
  'vessel_pressure_at', 'vessel_ice_at', 'vessel_oil_at', 'set_lid', 'oil_burning_at', 'floe_spin_at',
  'pockets_at', 'vessel_flame_at', 'floe_angular_at', 'floe_breaks_at', 'energy_total', 'energy_error',
  'stroke_size', 'stroke_point', 'stroke_mana', 'chill', 'chill_fuel', 'push_water', 'stroke_impulse', 'lid_at', 'push_air', 'conduct_water', 'conduct_fuel',
] as const
export type HostName = typeof HOST_NAMES[number]
export type VMEvent = CollisionEvent
export type MeteredAction = 'set_velocity' | 'apply_impulse' | 'apply_force' | 'charge'
export const MAX_CHARGE = 1024
export const JOULES_PER_MP = 16
export const MAX_STROKE = 48
export type MaterialCommand = 'summon' | 'heat' | 'transfer_heat' | 'conduct_water' | 'conduct_fuel' | 'breach' | 'heat_water' | 'heat_air' |
  'heat_fuel' | 'chill_water' | 'chill' | 'chill_fuel' | 'push_water' | 'push_air'

export interface PhysicalStats {
  workJ: number // positive translational work of explicit motion commands
  recoilJ: number // positive work on the traveller, separate from the projectile
  dragJ: number // dissipation relative to the surrounding air
  injectedJ: number
  dissipatedJ: number // injected energy lost to air or discarded
  deliveredJ: number // cumulative heat transferred to targets
  pressureJ: number // mechanical share used by the pressure front
  ventedJ: number // heat withdrawn from existing targets, already counted in deliveredJ
  exhaust: Vec3 // momentum given to air by heat recovery
  recoil: Vec3 // net impulse borne by the staff
  support: Vec3 // net impulse borne by the ground or a field
}

export function chargeAmount(value: Value): number {
  if (typeof value !== 'bigint' || value <= 0n || value > BigInt(MAX_CHARGE)) {
    throw new RangeError(`注能量必须是 1 到 ${MAX_CHARGE} 之间的整数`)
  }
  return Number(value)
}

export interface MagicStats {
  peakMomentum: number // largest summoned momentum magnitude, kg·m/s
  launchMana: number // cumulative prepayments above base prices, even after redemption
  chargedMana: number
  explosions: number
  totalDamage: number
  lastRadius: number // metres
  physics?: PhysicalStats
}

// VM meters calls and live entities. The host checks authority, arguments and physical limits.
export interface HostAPI {
  quoteMatter?(name: MaterialCommand, args: readonly Value[]): number
  readonly matter?: MatterStats
  call(name: HostName, args: readonly Value[]): Value | undefined
  // Read-only quote immediately before the VM pays and commits this instruction.
  quoteMana?(name: MeteredAction, entity: EntityHandle, input: Value): number
  /** Active material controllers, paid before each further integration. */
  upkeepMana?(): number
  readonly magic?: MagicStats // owned summons only
  readonly entityCount: number // live summoned bodies owned by this cast
  isAlive(entity: EntityHandle): boolean
  clearCast(): void // cancel owned bodies, constraints and transient visual effects
  finishCast?(): void // normal return: preserve final impulses and visual emissions
}

export type SceneRole = 'focus' | 'test' | 'moving' | 'fixed' | 'summoned' | 'debris'
export interface SceneBody {
  /** Appearance of a packed wood load. Geometry still follows its collider. */
  packing?:'logs'|'slats'|'straw'
  handle: EntityHandle
  role: SceneRole
  castId?: number // only summoned bodies in a shared field
  shape: BodyKind
  position: Vec3
  velocity: Vec3
  momentum?: number // kg·m/s, magnitude
  massKg?: number
  displacedM3?: number
  /** Exposed share of the body at the last combustion step. */
  airFraction?: number
  buoyancyN?: number
  thermalJ?: number
  material?: Material
  temperatureC?: number
  meltFraction?: number
  vaporFraction?: number
  halfHeight?: number
  burning?: boolean
  fuelFraction?: number
  integrity?: number
  fragment?: boolean
  stressPa?: number
  flowing?: boolean
  kineticJ?: number
  charge?: number // stored MP
  damage?: number // accumulated damage received
  rotation: { x: number; y: number; z: number; w: number }
  size: number // radius or half extent of the collider in metres
  color: Color // sRGB, 0..1
}
export interface WorldEffect {
  type: 'particles' | 'light' | 'impact' | 'summon' | 'impulse' | 'destroy' | 'explosion'
    | 'fracture' | 'ignite' | 'melt' | 'extinguish' | 'rupture' | 'steam' | 'deflagration'
  position: Vec3
  color: Color
  strength: number // count for particles, intensity for light, magnitude for impulse or impact
  radius?: number // explosion radius, in metres. Strength is the released MP.
  surfaceNormal?: Vec3 // contact plane of a plasma discharge
  castId?: number
}
export interface WaterCell {
  source: EntityHandle
  parcelId?: number
  heatJ?: number
  boilingC?: number
  meltFraction?: number
  position: Vec3
  velocity: Vec3
  kg: number
  radius: number
  depth: number
  temperatureC: number
  grounded?: boolean
  densityKgM3?: number
}
export interface FuelPoolFrame {
  center: Vec3
  radius: number
  depth: number
  kg: number
  temperatureC: number
  thermalJ: number
  chemicalJ: number
  evaporatedKg: number
  burning: boolean
}

export interface ColumnFrame {
  /** Actual terrain height under this cell, in metres. */
  bedY?:number
  /** Depth-averaged velocity interpolated from the four staggered faces. */
  velocity?: Vec3
  oilKg?: number
  oilM?: number
  oilHeatJ?: number
  oilTemperatureC?: number
  oilBurning?: boolean
  /** Chemical power of this exposed patch during the last step. */
  oilPowerW?:number
  /** Water lost as vapour during the last step, before transport. */
  vaporKg?:number
  x: number
  z: number
  level: number
  kg: number
  heatJ: number
  temperatureC: number
  iceM: number
  flooded?: boolean
  broken: boolean
  loadN: number
  stressPa: number
  displacedM3: number
}

export interface FloeFrame {
  rotation?:SceneBody['rotation']
  angularVelocity?:Vec3
  generation?:number
  kineticJ?:number
  restoringJ?:number
  yaw?:number
  spin?:number
  id:number
  position:Vec3
  velocity:Vec3
  kg:number
  heatJ:number
  radius:number
  thickness:number
  flooded:boolean
}
export interface BasinFrame {
  bank?: 'stone' | 'brook' | 'shore' | 'garden' | 'forge'
  /** mgh, staggered liquid momentum, outlet packets and floating solid motion. */
  mechanicalJ?:number
  /** Cumulative mechanical losses. Floe losses are included once. */
  dissipatedJ?:number
  floeDissipationJ?:number
  floeBreaks?:number
  floes?: readonly FloeFrame[]
  footLoadN?: number
  wadedM3?: number
  pipe?: {opening:number; speed:number; surgePa:number; drainedKg:number; target?:number; diameterM?:number}
  center: Vec3
  nx: number
  nz: number
  dx: number
  rimM: number
  cells: readonly ColumnFrame[]
  meanLevel: number
  spilledKg: number
  spilledJ: number
  pendingKg: number
  pendingJ: number
  capturedKg: number
  iceBreaks: number
}

export interface SmokeFrame {
  fuelVaporKg?: number
  smokeKg?: number // passive soot tracer in dry gas
  gasFuelJ?: number // unoxidised volatile fuel
  gasBurnJ?: number // local heat release during this step
}
export interface ChamberFrame extends SmokeFrame {
  volumeM3?:number
  liquidM3?:number
  center: Vec3
  half: Vec3
  pressurePa: number
  burstPa: number
  oxygen: number
  steamKg: number
  temperatureC: number
  valve: number
  integrity: number
  stressPa: number
  ruptured: boolean
  outflowKgS: number
}
export interface PanelFrame {
  /** Undamaged rating used by the same pressure test as the solver. */
  ratingPa?:number
  loadN?: number
  momentNm?: number
  bendNm?: number
  peakPa?: number
  center: Vec3
  half: Vec3
  yaw: number
  part: 'door' | 'window' | 'wall' | 'roof'
  open: boolean
  broken: boolean
  integrity: number
  stressPa: number
  hidden?: boolean
}
export interface AirFrame extends SmokeFrame {
  volumeM3?:number
  liquidM3?:number
  center: Vec3
  half: Vec3
  yaw?: number
  velocity: Vec3
  pressurePa: number
  oxygen: number
  temperatureC: number
  steamKg: number
  sealed: boolean
}
export interface PocketFrame {
  center:Vec3
  volumeM3:number
  pressurePa:number
  oxygen:number
  temperatureC:number
  steamKg:number
  fuelVaporKg:number
  gasFuelJ:number
  gasJ:number
  gasBurnJ:number
  dryKg:number
  oxygenKg:number
  openings:number
}
export interface VesselFrame {
  pockets?:readonly PocketFrame[]
  mechanicalJ?:number
  fuelVaporKg?:number
  gasFuelJ?:number
  gasBurnJ?:number
  burnedOilKg?:number
  escapedOilKg?:number
  sloshJ?:number
  oilKg?:number
  oilJ?:number
  spilledOilKg?:number
  spilledOilJ?:number
  iceKg?:number
  lid?:number
  pressurePa?:number
  airVolumeM3?:number
  airTemperatureC?:number
  vaporKg?:number
  evaporatedKg?:number
  gasJ?:number
  relief?:boolean
  pendingKg:number
  pendingJ:number
  up?:Vec3
  center:Vec3
  rotation:SceneBody['rotation']
  velocity:Vec3
  angularVelocity:Vec3
  dx:number
  walls:readonly {center:Vec3;half:Vec3}[]
  cells:readonly {center:Vec3;fraction:number;pocket?:number;oilFraction?:number;iceFraction?:number;temperatureC?:number;oilTemperatureC?:number}[]
  totalKg:number
  kg:number
  heatJ:number
  wetCenter:Vec3
  spilledKg:number
  spilledJ:number
  capturedKg:number
}
export interface GroundOilFrame {
  oilPowerW?:number
  parcelId?:number
  position:Vec3
  velocity:Vec3
  radius:number
  depth:number
  kg:number
  heatJ:number
  temperatureC:number
  burning:boolean
  floating:boolean
}
export interface EnergyFrame {
  thermalJ:number
  chemicalJ:number
  chargeJ:number
  mechanicalJ:number
  totalJ:number
  initialJ:number
  inputJ:number
  outputJ:number
  thermalErrorJ:number
  mechanicalErrorJ:number
  errorJ:number
  solverLossJ:number
  characterWorkJ:number
  numericalLossJ:number
  airWorkJ:number
  driveWorkJ:number
  transportJ:number
  waveJ:number
}

export interface WorldFrame {
  energy?:EnergyFrame
  groundOil?: readonly GroundOilFrame[]
  vessels?:readonly VesselFrame[]
  tick: number
  bodies: readonly SceneBody[]
  effects: readonly WorldEffect[] // only the most recent step
  collisions: readonly CollisionEvent[]
  droppedCollisions?: number
  magic?: MagicStats // world totals since reset, independent of VM event truncation
  wind?: Vec3
  matter?: MatterStats
  water?: readonly WaterCell[]
  basins?: readonly BasinFrame[]
  fuelPools?: FuelPoolFrame[]
  chambers?: readonly ChamberFrame[]
  panels?: readonly PanelFrame[]
  air?: readonly AirFrame[]
  jets?: readonly { center: Vec3; normal: Vec3; speed: number; radius: number }[]
}
export interface Simulation extends HostAPI {
  setWind?(velocity: Vec3): void
  readonly focus: EntityHandle // first controllable central crystal
  readonly frame: WorldFrame
  step(): WorldFrame
  reset(): void
  dispose(): void
}

export interface ArenaMarker {
  type: 'gate' | 'zone' | 'target'
  position: Vec3
  radius: number
  color: Color
}
