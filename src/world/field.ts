import type { BodyKind, Color, Vec3 } from '../contracts/values'
import type { HostAPI, SceneRole, WorldFrame } from '../contracts/world'
import { scalar, shape, tint, vector } from './guards'

// The movement controller and Rapier use the same footprint and height.
export const CHARACTER_RADIUS = .32
export const CHARACTER_HEIGHT = 1.9

export interface FieldCharacter {
  feet(): Vec3
  /** Apply one impact, including any splash, and return the HP actually lost. */
  hurt(direct: number, blast: number): number
}

export interface FieldOptions {
  /** Optional 90 m square floor, samples indexed by X then Z, both increasing. */
  elevation?: Float32Array
  obstacles: readonly {
    x: number
    z: number
    halfX: number
    halfZ: number
    height: number
    yaw?: number
  }[]
  props: readonly {
    role: Exclude<SceneRole, 'summoned'>
    shape: BodyKind
    position: Vec3
    color?: Color
  }[]
}

export interface FieldCastContext {
  id: number
  origin: Vec3
  aim: Vec3
  caster: () => Vec3
  ground: boolean
}

export interface FieldWorld {
  readonly frame: WorldFrame
  readonly entityCount: number
  attachCharacter(character: FieldCharacter): void
  step(): WorldFrame
  reset(): void
  dispose(): void
  openCast(context: FieldCastContext): HostAPI
}

// Copy once, before creating any WASM objects. Reset uses these same spawn points.
export function copyFieldOptions(options: FieldOptions): FieldOptions {
  const elevation = options.elevation?.slice()
  if (elevation) {
    const side = Math.sqrt(elevation.length)
    if (!Number.isInteger(side) || side < 2 || side > 257) throw new Error('无效的地形网格')
    for (const value of elevation) scalar(value, '地形高度', -45, 45)
  }
  return {
    elevation,
    obstacles: options.obstacles.map(o => ({
      x: scalar(o.x, '建筑 X 坐标', -96, 96),
      z: scalar(o.z, '建筑 Z 坐标', -96, 96),
      halfX: scalar(o.halfX, '建筑半宽', 0.001, 96),
      halfZ: scalar(o.halfZ, '建筑半长', 0.001, 96),
      height: scalar(o.height, '建筑高度', 0.001, 96),
      yaw: scalar(o.yaw ?? 0, '建筑朝向', -1e6, 1e6),
    })),
    props: options.props.map(p => {
      if (!['focus', 'test', 'moving', 'fixed'].includes(p.role)) throw new Error('未知的场景实体类型')
      return { role: p.role, shape: shape(p.shape), position: vector(p.position, 96), color: p.color && tint(p.color) }
    }),
  }
}
