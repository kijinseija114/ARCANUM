import type { BodyKind, CollisionEvent, Color, EntityHandle, Value, Vec3 } from './values'

export const HOST_NAMES = [
  'summon', 'destroy', 'apply_force', 'apply_impulse', 'set_velocity',
  'query_sphere', 'raycast', 'emit_light', 'emit_particles', 'attach_constraint',
  'position_of', 'velocity_of', 'is_alive', 'is_dynamic', 'set_color', 'set_gravity',
  'orbit', 'cast_origin', 'cast_aim', 'caster_position', 'ground_cast',
  'charge', 'momentum_of', 'charge_of', 'damage_of',
] as const
export type HostName = typeof HOST_NAMES[number]
export type VMEvent = CollisionEvent
export type MeteredAction = 'set_velocity' | 'apply_impulse' | 'apply_force' | 'charge'
export const MAX_CHARGE = 1024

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
}

// VM meters calls and live entities. The host checks authority, arguments and physical limits.
export interface HostAPI {
  call(name: HostName, args: readonly Value[]): Value | undefined
  // Read-only quote immediately before the VM pays and commits this instruction.
  quoteMana?(name: MeteredAction, entity: EntityHandle, input: Value): number
  readonly magic?: MagicStats // owned summons only
  readonly entityCount: number // live summoned bodies owned by this cast
  isAlive(entity: EntityHandle): boolean
  clearCast(): void // cancel owned bodies, constraints and transient visual effects
  finishCast?(): void // normal return: preserve final impulses and visual emissions
}

export type SceneRole = 'focus' | 'test' | 'moving' | 'fixed' | 'summoned'
export interface SceneBody {
  handle: EntityHandle
  role: SceneRole
  castId?: number // only summoned bodies in a shared field
  shape: BodyKind
  position: Vec3
  velocity: Vec3
  momentum?: number // kg·m/s, magnitude
  charge?: number // stored MP
  damage?: number // accumulated damage received
  rotation: { x: number; y: number; z: number; w: number }
  size: number // radius or half extent of the collider in metres
  color: Color // sRGB, 0..1
}
export interface WorldEffect {
  type: 'particles' | 'light' | 'impact' | 'summon' | 'impulse' | 'destroy' | 'explosion'
  position: Vec3
  color: Color
  strength: number // count for particles, intensity for light, magnitude for impulse or impact
  radius?: number // explosion radius, in metres. Strength is the released MP.
  castId?: number
}
export interface WorldFrame {
  tick: number
  bodies: readonly SceneBody[]
  effects: readonly WorldEffect[] // only the most recent step
  collisions: readonly CollisionEvent[]
  droppedCollisions?: number
  magic?: MagicStats // world totals since reset, independent of VM event truncation
}
export interface Simulation extends HostAPI {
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
