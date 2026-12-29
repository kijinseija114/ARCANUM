import type { BodyKind, CollisionEvent, Color, EntityHandle, Value, Vec3 } from './values'
import type { Material, MatterStats } from './materials'

/** Fixed duration of one world tick, in seconds. */
export const DT = 1 / 60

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
  'furrow','ground_at','spray_water','gust_at','heat_land','chill_land','dry_mass_at','moisture_at','land_temp_at','support_at','load_ratio_at',
  'conduct_land','conduct_shore','conduct_surfaces',
  'soil_change_at','sediment_at','bed_shear_at','draft_at','drive_flow','chill_air','critical_shear_at',
  'smoke_flux_at','steam_rate_of','river_slip_of','washed_soot_at',
] as const
export type HostName = typeof HOST_NAMES[number]
export type VMEvent = CollisionEvent
export type MeteredAction = 'set_velocity' | 'apply_impulse' | 'apply_force' | 'charge'
export const MAX_CHARGE = 1024
export const JOULES_PER_MP = 16
export const MAX_STROKE = 48
/** Height above the free surface where lifted water becomes a free parcel. */
export const WATER_LIFT_M = .18
export type MaterialCommand = 'summon' | 'heat' | 'transfer_heat' | 'conduct_water' | 'conduct_fuel' | 'conduct_land' | 'conduct_shore' | 'conduct_surfaces' | 'breach' | 'heat_water' | 'heat_air' | 'chill_air' |
  'heat_fuel' | 'chill_water' | 'chill' | 'chill_fuel' | 'push_water' | 'push_air' | 'heat_land' | 'chill_land' | 'gust_at' | 'draft_at' | 'drive_flow' | 'spray_water' | 'furrow'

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
  /** Largest heat loss into a drop or a supporting ice tile this step. */
  wetContact?: {point:Vec3;joules:number;medium:'spray'|'ice'}
  /** Actual flood contact in this tick. Velocity is relative to the wetted hull. */
  riverContact?: {level:number;slip:Vec3;dragJ:number;vaporKg:number}
  /** Strongest share of a nearby flame actually received by unlit timber this step. */
  radiantContact?: {from:Vec3;joules:number}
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
    | 'debris' | 'fracture' | 'ignite' | 'melt' | 'extinguish' | 'rupture' | 'steam' | 'deflagration'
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

export const occupiedOil=(kg:number|undefined)=>(kg??0)>.00012
// Use the same visible film for hit testing, thermal traces and frost.
// Trace amounts still live in the physical inventory and flow solver.
export const exposedOil=(c:ColumnFrame)=>occupiedOil(c.oilKg) &&
  (!!c.oilBurning || c.oilM===undefined || c.oilM>=.000037)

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
  bankCells?:number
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
  pipe?: {
    opening:number; speed:number; surgePa:number; drainedKg:number; target?:number; diameterM?:number
    /** Wave energy is stored, the three cumulative losses are exported. */
    waveJ?:number; resistanceJ?:number; valveLossJ?:number; diffusionJ?:number
  }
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
// Clear openings between the sill and lintel of the painted facade.
export const streetAperture={
  door:{y:1.405,halfY:1.11,halfX:.714},window:{y:1.68,halfY:.67},out:.82,
}
/** Soot transported through an aperture in each direction (kg/s),
 * sampled at its own mass-weighted elevation on the street. */
export interface StreetSmoke {
  intoRoom:number
  intoStreet:number
  inletY:number
  outletY:number
}
/** Exterior view of an opening in its own local room. No second panel. */
export interface StreetFace {
  center:Vec3
  half:Vec3
  yaw:number
  part:'door'|'window'
  port:Vec3
  open:boolean
  broken:boolean
  smoke?:StreetSmoke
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
  /** Suspended soot retained through splitting and mixing. */
  smokeKg?:number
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
/** Only mechanical losses left after heat is deposited in the receiving
 * material. Values are cumulative, in joules. Keep air and surface
 * transport separate from mixing at a regional boundary. */
export function emptySolverLosses(){
  return {runoffJ:0,waterInletJ:0,waterDragJ:0,airJ:0,airInletJ:0,contactsJ:0,parcelsJ:0,fieldActionsJ:0}
}
export function emptyMechanicalLosses(){
  return {...emptySolverLosses(),basinJ:0,pipeResistanceJ:0,pipeValveJ:0,pipeDiffusionJ:0,limiterJ:0,characterJ:0}
}

/** Net subdomain changes, with transfers to other live addresses removed
 * only from the external terms. Positive conversion is heat to work. */
export interface ControlVolume {
  internalChangeJ:number
  mechanicalChangeJ:number
  outsideHeatJ:number
  /** Net work after dissipative exports. */
  outsideWorkJ:number
  /** Subset already subtracted from outsideWorkJ, never deduct again. */
  dissipatedJ:number
  /** Breakdown of dissipatedJ. Kinematic character work can be signed. */
  losses:Readonly<ReturnType<typeof emptyMechanicalLosses>>
  conversionJ:number
}
export interface EnergyFrame {
  control:ControlVolume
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
  /** Cumulative excess after contact, buoyancy and impact heat. Diagnostic
   * only. This energy stays in mechanicalErrorJ, never credited as work. */
  solverGainJ?:number
  characterWorkJ:number
  numericalLossJ:number
  airWorkJ:number
  driveWorkJ:number
  transportJ:number
  /** Buoyant work from the change of the joint displaced volume.
   * The direct integration of force and torque is a separate estimate. */
  riverWorkJ?:number
  riverImpulseJ?:number
  waveJ:number
}

/** Heat delivered to the receiving gas by a solid's heat pump. Mean
 * pressure increment over the room before flow through openings. */
export interface HeatExhaust {
  point:Vec3
  radius:number
  heatJ:number
  workJ:number
  pressureRisePa:number
  space?:{center:Vec3;half:Vec3;yaw:number;windows?:readonly number[]}
}

export interface WorldFrame {
  /** Up to 16 transfers completed this step, from the hotter endpoint.
   * Visual samples only. MatterStats.transferJ keeps the unabridged sum. */
  heatLinks?: readonly {from:Vec3;to:Vec3;joules:number}[]
  heatExhaust?:readonly HeatExhaust[]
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
  outdoors?: import('./outdoors').OutdoorFrame
  matter?: MatterStats
  water?: readonly WaterCell[]
  basins?: readonly BasinFrame[]
  fuelPools?: FuelPoolFrame[]
  chambers?: readonly ChamberFrame[]
  panels?: readonly PanelFrame[]
  fronts?:readonly StreetFace[]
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
