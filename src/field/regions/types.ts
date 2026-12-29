import type * as T from 'three'
import type {WorldFrame} from '../../contracts'
import type { WeatherOdds } from '../calendar'
import type { Masonry } from '../village/geometry'
import type { Obstacle, Overhang } from '../village/map'
import type { Height } from './height'
import type { Door, Room } from './doors'

/** One independently buildable district. +X east, -Z north. Distances in metres. */
export interface RegionModel {
  outdoors?:import('../../contracts').OutdoorSpec
  /** Authored silhouettes that can be seen across adjoining ground. */
  buildVerge?(m:Masonry,visible:(x:number,z:number)=>boolean):void
  /** Defaults to Starhaven's seasonal weather. All rows sum to 100. */
  climate?: WeatherOdds
  /** A constructed surface above the ground, such as the palace stairs. */
  walkHeight?: Height
  overhangs?: readonly Overhang[]
  obstacles: readonly Obstacle[]
  /** A room stays within the same world region and owns its own floor and walls. */
  doors?: readonly Door[]
  room?: Room
  /** Independent static batches allow frustum culling in a larger district. */
  blocks?: readonly RegionModel[]
  build(m: Masonry): void
  /** Optional small assemblies. Their origin is the pivot, in world space. */
  moving?: readonly {
    pivot: { x: number; y: number; z: number; yaw?: number }
    build(m: Masonry): void
    animate(mesh: T.Mesh, seconds: number, frame?:WorldFrame): void
  }[]
}

export function combine(blocks: readonly RegionModel[]): RegionModel {
  return {
    blocks,
    obstacles: blocks.flatMap(b => b.obstacles),
    overhangs: blocks.flatMap(b => b.overhangs ?? []),
    doors: blocks.flatMap(b => b.doors ?? []),
    moving: blocks.flatMap(b => b.moving ?? []),
    build(m) {
      for (const block of blocks) { m.frame(); block.build(m) }
      m.frame()
    },
  }
}
