import type { BodyKind, Color, Vec3 } from '../contracts/values'
import type { HostAPI, SceneRole, WorldFrame } from '../contracts/world'
import { scalar, shape, tint, vector } from './guards'

export interface FieldOptions {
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
  step(): WorldFrame
  reset(): void
  dispose(): void
  openCast(context: FieldCastContext): HostAPI
}

// Copy once, before creating any WASM objects. Reset uses these same spawn points.
export function copyFieldOptions(options: FieldOptions): FieldOptions {
  return {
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
