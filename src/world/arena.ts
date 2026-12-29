import RAPIER from '@dimforge/rapier3d-compat'
import { color, vec3 } from '../contracts/values'
import type { BodyKind, Color, EntityHandle, Vec3 } from '../contracts/values'
import type { SceneBody, SceneRole } from '../contracts/world'
import { crystalHull } from '../contracts/crystal'
import { SUBSTANCE, type Material } from '../contracts/materials'
import { materialReading, stockFuel } from './enthalpy'
import { CHARACTER_HEIGHT, CHARACTER_RADIUS, type FieldCharacter, type FieldOptions } from './field'
import { copy } from './guards'

export {DT} from '../contracts/world'
export const MAX_SPEED = 48
export const MAX_FORCE = 600
export const FIELD_CAPACITY_J = 128

export const MATERIALS = {
  Ice:     { size: 0.22, mass: 0.25, gravity: 1, tint: color(.53, .88, 1) },
  Metal:   { size: 0.18, mass: 0.35, gravity: 1, tint: color(.58, .68, .79) },
  Glass:   { size: 0.25, mass: 0.50, gravity: 1, tint: color(.57, .96, .89) },
  Plasma:  { size: 0.045, mass: 0.008, gravity: 1, tint: color(.49, .86, 1) },
  Light:   { size: 0.16, mass: 0.25, gravity: 0, tint: color(1, 0.82, 0.46) },
  Shard:   { size: 0.19, mass: 0.35, gravity: 0, tint: color(0.64, 0.6, 1) },
  Stone:   { size: 0.35, mass: 1.4, gravity: 1, tint: color(0.44, 0.5, 0.57) },
  Cube:    { size: 0.42, mass: 1, gravity: 1, tint: color(0.48, 0.58, 0.69) },
  Crystal: { size: 0.48, mass: 1, gravity: 0, tint: color(0.39, 0.9, 1) },
}

// Rapier's upper 16 bits are membership, lower 16 are the acceptance mask.
// The two light-weight shapes ignore one another, but still hit solid scenery.
const TERRAIN = 1, SOLID = 2, SPARK = 4, CHARACTER = 8
const terrainGroup = (TERRAIN << 16) | SOLID | SPARK
export const solidGroup = (SOLID << 16) | TERRAIN | SOLID | SPARK
const sparkGroup = (SPARK << 16) | TERRAIN | SOLID
const characterGroup = (CHARACTER << 16) | SOLID | SPARK
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 }
export const isField = (shape: BodyKind) => shape === 'Light' || shape === 'Shard'
const isSpark = (shape: BodyKind) => isField(shape) || shape === 'Plasma'
export const speedLimit = (body: Body) => body.shape === 'Plasma' ? 120 : MAX_SPEED

// Dissipative contacts with the same small parcel are sequential.
// Keep their order independent of handle allocation and region rebuilds.
export function comparePosition(a:Body,b:Body){
  return a.position.x-b.position.x||a.position.z-b.position.z||a.position.y-b.position.y
}

interface PressureLoad {
  force:Vec3
  torque:Vec3
  rotation:{x:number;y:number;z:number;w:number}
}

export interface Body {
  packing?: SceneBody['packing']
  handle: EntityHandle
  role: SceneRole | 'floor' | 'obstacle' | 'character'
  character?: FieldCharacter
  shape: BodyKind
  rigid: RAPIER.RigidBody
  collider: RAPIER.Collider
  size: number
  mass: number
  material: Material
  thermalMass: number
  measuredHull?: boolean
  openStack?: boolean
  verticalGuide?: boolean
  displacedM3?: number
  airFraction?: number
  /** Centroid of the part above the free surface and its dry skin area. */
  airPort?:Vec3
  dryArea?:number
  riverContact?:SceneBody['riverContact']
  wetContact?: SceneBody['wetContact']
  radiantContact?: SceneBody['radiantContact']
  buoyancyN?: number
  /** Integrate both supports alongside gravity on the next solve. */
  basinLoad?:PressureLoad
  riverLoad?:PressureLoad
  boilingC?: number
  fuelJ: number
  burning: boolean
  liquid: boolean
  flowing?: boolean
  // Mobile architecture retains a hidden terrain handle. The outdoor
  // inventory owns its energy independently of ordinary summoned props.
  falling?: { spin: Vec3; beforeJ:number; deposit:(joules:number)=>void }
  solidHalfHeight?: number
  halfHeight: number
  integrity: number
  stressPa: number
  fragment: boolean
  conjured: boolean
  charge: number
  heat: number
  age: number
  spent: boolean
  damage: number
  motionPaid: number
  motionCredit: number
  fieldReserveJ: number
  color: Color
  dynamic: boolean
  start: Vec3
  position: Vec3
  incoming: Vec3
}

// Reads and contacts may cross casts. A foreign summon cannot be controlled,
// even indirectly through a joint connected to a shared prop.
export function canControl(body: Body, owned: ReadonlySet<Body>): boolean {
  return body.role !== 'character' && (!body.conjured || owned.has(body))
}

export function sceneRole(role: Body['role']): role is SceneRole {
  return role !== 'floor' && role !== 'obstacle' && role !== 'character'
}

// The controller moves before the VM runs. At birth check both the last
// solved pose and the release pose, then arm once clear of the actual capsule.
export function enableCharacterContact(body: Body, character: Body, release?: Vec3) {
  if (body.collider.contactCollider(character.collider, .001)) return false
  if (release && body.collider.intersectsShape(character.collider.shape, release, UPRIGHT)) return false
  body.collider.setCollisionGroups(body.collider.collisionGroups() | CHARACTER)
  return true
}

// Event truncation limits VM work only after Rapier has solved every pair.
// Bound local spawn density before insertion to avoid quadratic initial piles.
export function checkSpawnDensity(owned: Iterable<Body>, shape: BodyKind, at: Vec3) {
  const spark = isSpark(shape)
  const limit = spark ? 128 : 32
  let count = 0
  for (const body of owned) {
    if (isSpark(body.shape) !== spark) continue
    const { x, y, z } = body.position
    if ((x - at.x) ** 2 + (y - at.y) ** 2 + (z - at.z) ** 2 > 1) continue
    if (++count >= limit) {
      const group = spark ? 'Light、Shard 和 Plasma' : 'Cube、Stone 和 Crystal'
      throw new Error(`召唤点过密，半径 1 米内的 ${group} 合计最多 ${limit} 个`)
    }
  }
}

export function snapshot(body: Body): SceneBody {
  const { handle, role, shape, rigid, size, color } = body
  if (!sceneRole(role)) throw new Error('该碰撞体不属于渲染实体')
  const { x, y, z, w } = rigid.rotation()
  const velocity = copy(rigid.linvel())
  return {
    handle, role, shape, size, color,
    ...(body.packing ? {packing:body.packing}:{}),
    ...(body.riverContact ? {riverContact:body.riverContact}:{}),
    ...(body.wetContact ? {wetContact:body.wetContact}:{}),
    ...(body.radiantContact ? {radiantContact:body.radiantContact}:{}),
    ...materialReading(body),
    flowing: body.flowing,
    massKg: body.mass, thermalJ: body.heat, stressPa: body.stressPa,
    displacedM3: body.displacedM3, buoyancyN: body.buoyancyN, airFraction:body.airFraction,
    kineticJ: body.mass * (velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2) / 2,
    position: copy(body.position), velocity, rotation: { x, y, z, w },
    momentum: body.mass * Math.hypot(velocity.x, velocity.y, velocity.z),
    charge: body.charge, damage: body.damage,
  }
}

export function movingTarget(seconds: number): Vec3 {
  return vec3(5.4 + 1.8 * Math.sin(seconds * 0.9), 1.45, -5.8)
}

type Block = Pick<FieldOptions['obstacles'][number], 'halfX' | 'halfZ' | 'height' | 'yaw'> & Pick<FieldOptions, 'elevation'> & { continuousSoil?: boolean }
type Sample = Pick<FieldOptions['props'][number], 'size' | 'massKg' | 'verticalGuide'>
type Spawn = [Body['role'], BodyKind, Vec3, Block?, { mass: number; size: number; material: Material; conjured: boolean }?, Sample?]
export const SCENE: Spawn[] = [
  ['floor', 'Stone', vec3(0, -0.4, 0)],
  ['focus', 'Crystal', vec3(0, 1.65, 0)],
  ['test', 'Cube', vec3(-4.25, 0.42, 0.65)],
  ['test', 'Stone', vec3(-5.32, 0.35, 1.6)],
  ['test', 'Cube', vec3(-5.85, 0.42, -0.62)],
  ['test', 'Stone', vec3(4.1, 0.35, 0.35)],
  ['test', 'Cube', vec3(5.36, 0.42, 1.12)],
  ['test', 'Stone', vec3(4.95, 0.35, 2.55)],
  ['fixed', 'Cube', vec3(-5.4, 1.45, -5.8)],
  ['moving', 'Cube', movingTarget(0)],
]

function geometry(shape: BodyKind, size: number): RAPIER.ColliderDesc {
  if (shape === 'Cube') return RAPIER.ColliderDesc.cuboid(size, size, size)
  if (shape !== 'Crystal') return RAPIER.ColliderDesc.ball(size)
  const crystal = RAPIER.ColliderDesc.convexHull(crystalHull(size))
  if (!crystal) throw new Error('无法构建水晶碰撞体')
  return crystal
}

export function spawn(world: RAPIER.World, handle: EntityHandle, ...[role, kind, at, block, piece, sample]: Spawn): Body {
  const material = MATERIALS[kind]
  const shape = kind === 'Glass' || kind === 'Ice' || kind === 'Metal' ? 'Cube' : kind
  const character = role === 'character'
  const focus = role === 'focus'
  const target = role === 'fixed' || role === 'moving'
  const size = piece ? piece.size : block ? Math.max(block.halfX, block.halfZ, block.height / 2)
    : character ? CHARACTER_RADIUS : focus ? sample?.size ?? .76 : target ? 0.65 : sample?.size ?? material.size
  const tint = role === 'fixed' ? color(1, 0.63, 0.34)
    : role === 'moving' ? color(0.95, 0.45, 0.65) : material.tint

  const terrain = role === 'floor' || role === 'obstacle'
  const mass = piece?.mass ?? sample?.massKg ?? (focus ? 2 : material.mass)
  const substance = piece?.material ?? (target ? 'Metal' : SUBSTANCE[kind])
  const descriptor = terrain || role === 'fixed' ? RAPIER.RigidBodyDesc.fixed()
    : role === 'moving' || character ? RAPIER.RigidBodyDesc.kinematicPositionBased()
    : RAPIER.RigidBodyDesc.dynamic()
      .setGravityScale(focus ? 0 : material.gravity)
      .setLinearDamping(focus ? 0.95 : isField(shape) ? 0.22 : 0)
      .setAngularDamping(0.65)
      .setCcdEnabled(true)
  if (block?.yaw) {
    descriptor.setRotation({ x: 0, y: Math.sin(block.yaw / 2), z: 0, w: Math.cos(block.yaw / 2) })
  }
  const spark = isSpark(shape)
  const grid = block?.elevation
  const segments = grid ? Math.sqrt(grid.length) - 1 : 0
  const geometryDesc = terrain
    ? (grid ? RAPIER.ColliderDesc.heightfield(segments, segments, grid, vec3(90, 1, 90),
        block.continuousSoil ? RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES : undefined)
      : block ? RAPIER.ColliderDesc.cuboid(block.halfX, block.height / 2, block.halfZ)
      : RAPIER.ColliderDesc.cylinder(0.4, 14)).setCollisionGroups(terrainGroup)
    : character ? RAPIER.ColliderDesc.capsule(CHARACTER_HEIGHT / 2 - size, size).setCollisionGroups(characterGroup)
    : geometry(shape, size)
      .setMass(mass)
      .setCollisionGroups(spark ? sparkGroup : solidGroup)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
  geometryDesc.setFriction(0.65).setRestitution(shape === 'Plasma' ? 0 : spark ? 0.42 : 0.06)
  const rigid = world.createRigidBody(descriptor.setTranslation(at.x, at.y, at.z))
  const collider = world.createCollider(geometryDesc, rigid)
  if (sample?.verticalGuide) rigid.setEnabledTranslations(false,true,false,true)
  return {
    handle, role, shape, rigid, collider, size, color: Object.freeze(tint),
    verticalGuide: sample?.verticalGuide,
    measuredHull: sample?.massKg !== undefined || sample?.size !== undefined,
    material: substance, thermalMass: mass, fuelJ: stockFuel(substance, mass), burning: false,
    liquid: false, halfHeight: size, integrity: piece ? 0 : 1, stressPa: 0,
    fragment: !!piece, conjured: piece?.conjured ?? role === 'summoned',
    mass: rigid.isDynamic() ? mass : 0, charge: 0, heat: 0, age: 0, spent: false, damage: 0, motionPaid: 0, motionCredit: 0,
    // Set aside 8 of the 32 creation MP for the first acceleration of legacy fields.
    fieldReserveJ: role === 'summoned' && isField(shape) ? FIELD_CAPACITY_J : 0,
    dynamic: rigid.isDynamic(), start: at, position: copy(rigid.translation()), incoming: vec3(0, 0, 0),
  }
}
