import { regionEdge, type District, type RegionId } from '../atlas/routes'
import { terrain, villageTerrain } from '../motion'
import { groundHeight, flat, wild } from './height'
import type { RegionModel } from './types'

// The travel atlas surveys terrain before a visit. Only a visited region
// needs full scene resources. A physical arrival can wake its CPU world.
const models: Record<District, () => Promise<RegionModel>> = {
  meadow: async () => (await import('./meadow')).meadow,
  desert: async () => (await import('./desert')).desert,
  snow: async () => (await import('./snow')).snow,
  academy: async () => (await import('./academy')).academy,
  sanctum: async () => (await import('./sanctum')).sanctum,
  capital: async () => (await import('./capital')).capital,
  farm: async () => (await import('./farm')).farm,
  mine: async () => (await import('./mine')).mine,
}

export async function loadRegion(id: RegionId, address?: string) {
  if (address && id !== 'capital') throw new Error('该区域没有这处建筑。')
  if (id === 'village') return { id, area: villageTerrain,model:undefined } as const
  let model = await models[id]()
  if (address) {
    const door = model.doors?.find(d => d.id === address)
    if (!door) throw new Error('没有找到这处建筑的入口。')
    model = (await import('./imperial/rooms')).furnish(door)
  }
  return modelRegion(id,model)
}

export function modelRegion(id:District,model:RegionModel){
  const height = model.walkHeight ?? (wild(id) ? (x: number, z: number) => groundHeight(id, x, z) : flat)
  const edge = model.room ? Math.max(model.room.halfX,model.room.halfZ) : regionEdge(id)
  return { id, model, area: terrain(model.obstacles, height, model.overhangs, edge, !!model.room, model.room,id,model.outdoors) } as const
}

export type Region = Awaited<ReturnType<typeof loadRegion>>
