import RAPIER from '@dimforge/rapier3d-compat'
import { color, vec3 } from '../contracts/values'
import type { BodyKind, Color, EntityHandle, Vec3 } from '../contracts/values'
import type { SceneBody, SceneRole } from '../contracts/world'
import { CHARACTER_HEIGHT, CHARACTER_RADIUS, type FieldCharacter, type FieldOptions } from './field'
import { copy } from './guards'

export const DT = 1 / 60
export const MAX_SPEED = 48
export const MAX_FORCE = 600

const MATERIALS = {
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
const solidGroup = (SOLID << 16) | TERRAIN | SOLID | SPARK
const sparkGroup = (SPARK << 16) | TERRAIN | SOLID
const characterGroup = (CHARACTER << 16) | SOLID | SPARK
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 }
const isSpark = (shape: BodyKind) => shape === 'Light' || shape === 'Shard'

export interface Body {
  handle: EntityHandle
  role: SceneRole | 'floor' | 'obstacle' | 'character'
  character?: FieldCharacter
  shape: BodyKind
  rigid: RAPIER.RigidBody
  collider: RAPIER.Collider
  size: number
  mass: number
  charge: number
  damage: number
  motionPaid: number
  motionCredit: number
  color: Color
  dynamic: boolean
  start: Vec3
  position: Vec3
  incoming: Vec3
}

// Reads and contacts may cross casts. A foreign summon cannot be controlled,
// even indirectly through a joint connected to a shared prop.
export function canControl(body: Body, owned: ReadonlySet<Body>): boolean {
  return body.role !== 'character' && (body.role !== 'summoned' || owned.has(body))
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
      const group = spark ? 'Light 和 Shard' : 'Cube、Stone 和 Crystal'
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
    position: copy(body.position), velocity, rotation: { x, y, z, w },
    momentum: body.mass * Math.hypot(velocity.x, velocity.y, velocity.z),
    charge: body.charge, damage: body.damage,
  }
}

export function movingTarget(seconds: number): Vec3 {
  return vec3(5.4 + 1.8 * Math.sin(seconds * 0.9), 1.45, -5.8)
}

type Block = Pick<FieldOptions['obstacles'][number], 'halfX' | 'halfZ' | 'height' | 'yaw'> & Pick<FieldOptions, 'elevation'>
type Spawn = [Body['role'], BodyKind, Vec3, Block?]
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
  const height = size * (1.275 / 0.76)
  const vertices = [0, height, 0, 0, -height, 0]
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4
    const x = size * Math.cos(angle), z = size * Math.sin(angle)
    vertices.push(x, size * 0.46, z, x, -size * 0.46, z)
  }
  const crystal = RAPIER.ColliderDesc.convexHull(new Float32Array(vertices))
  if (!crystal) throw new Error('无法构建水晶碰撞体')
  return crystal
}

export function spawn(world: RAPIER.World, handle: EntityHandle, ...[role, shape, at, block]: Spawn): Body {
  const material = MATERIALS[shape]
  const character = role === 'character'
  const focus = role === 'focus'
  const target = role === 'fixed' || role === 'moving'
  const size = block ? Math.max(block.halfX, block.halfZ, block.height / 2)
    : character ? CHARACTER_RADIUS : focus ? 0.76 : target ? 0.65 : material.size
  const tint = role === 'fixed' ? color(1, 0.63, 0.34)
    : role === 'moving' ? color(0.95, 0.45, 0.65) : material.tint

  const terrain = role === 'floor' || role === 'obstacle'
  const mass = focus ? 2 : material.mass
  const descriptor = terrain || role === 'fixed' ? RAPIER.RigidBodyDesc.fixed()
    : role === 'moving' || character ? RAPIER.RigidBodyDesc.kinematicPositionBased()
    : RAPIER.RigidBodyDesc.dynamic()
      .setGravityScale(focus ? 0 : material.gravity)
      .setLinearDamping(focus ? 0.95 : 0.22)
      .setAngularDamping(0.65)
      .setCcdEnabled(true)
  if (block?.yaw) {
    descriptor.setRotation({ x: 0, y: Math.sin(block.yaw / 2), z: 0, w: Math.cos(block.yaw / 2) })
  }
  const spark = isSpark(shape)
  const grid = block?.elevation
  const segments = grid ? Math.sqrt(grid.length) - 1 : 0
  const geometryDesc = terrain
    ? (grid ? RAPIER.ColliderDesc.heightfield(segments, segments, grid, vec3(90, 1, 90))
      : block ? RAPIER.ColliderDesc.cuboid(block.halfX, block.height / 2, block.halfZ)
      : RAPIER.ColliderDesc.cylinder(0.4, 14)).setCollisionGroups(terrainGroup)
    : character ? RAPIER.ColliderDesc.capsule(CHARACTER_HEIGHT / 2 - size, size).setCollisionGroups(characterGroup)
    : geometry(shape, size)
      .setMass(mass)
      .setCollisionGroups(spark ? sparkGroup : solidGroup)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
  geometryDesc.setFriction(0.65).setRestitution(spark ? 0.42 : 0.06)
  const rigid = world.createRigidBody(descriptor.setTranslation(at.x, at.y, at.z))
  const collider = world.createCollider(geometryDesc, rigid)
  return {
    handle, role, shape, rigid, collider, size, color: Object.freeze(tint),
    mass: rigid.isDynamic() ? mass : 0, charge: 0, damage: 0, motionPaid: 0, motionCredit: 0,
    dynamic: rigid.isDynamic(), start: at, position: copy(rigid.translation()), incoming: vec3(0, 0, 0),
  }
}
