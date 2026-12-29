// Coordinates in the illustrated chart's 900 × 600 viewBox. Keep permanent
// IDs independent of display names, geometry, and the village challenge IDs.
export const regions = {
  academy: { name: '星轨魔法学院', type: '魔法学院', x: 160, y: 126, color: '#a79bcf', detail: '穿过紫藤庭院，仰望塔顶的金色天球仪。' },
  snow: { name: '霜冠雪山', type: '雪山', x: 438, y: 86, color: '#addeef', detail: '冰川从北峰垂落，积雪压低了山道两侧的松枝。' },
  sanctum: { name: '曜白圣都', type: '圣辉教国首都', x: 739, y: 133, color: '#f5e4bb', detail: '白石长廊尽头，金色日轮照亮大圣堂的花窗。' },
  desert: { name: '琥珀沙海', type: '沙漠', x: 120, y: 300, color: '#f2b66d', detail: '沙丘间露出青金古迹，西北的棕榈林围着一片绿洲。' },
  meadow: { name: '风咏草原', type: '草地', x: 427, y: 288, color: '#96d8a0', detail: '花树与古石环之间，四条小径通向不同的国度。' },
  capital: { name: '赤霄皇城', type: '王宫与住宅区', x: 720, y: 311, color: '#ee9979', detail: '沿御道登殿，穿过两侧宫门探访内苑。城南有茶楼、绸庄和沿河民居。' },
  farm: { name: '金穗原', type: '皇室农田', x: 208, y: 467, color: '#efcf72', detail: '风车与农舍守着麦田，田埂东边的小路通往村庄。' },
  village: { name: '星栖村', type: '星灯广场', x: 452, y: 490, color: '#f4abbd', detail: '北桥通向草原，穿过南门便是连片的皇室农田。' },
  mine: { name: '晶脉矿山', type: '皇室矿山', x: 766, y: 479, color: '#a29cda', detail: '沿矿轨寻找山腹中的发光晶簇，北边的运矿道直达皇城。' },
} as const

export type RegionId = keyof typeof regions
// Half the playable width. Exits, paving, camera and movement share this limit.
export const regionEdge = (id: RegionId) => id === 'capital' ? 40 : 22
// Leave a wider simulation apron for the mine entrance and its cliff.
export const outdoorRadius = (id:RegionId) => regionEdge(id)+(id==='mine'?4:1)
export type District = Exclude<RegionId, 'village'>
export const regionIds = Object.keys(regions) as RegionId[]
export type Direction = '北' | '东' | '南' | '西'

type End = [RegionId, Direction, number?]
export interface Exit {
  to: RegionId
  direction: Direction
  x: number
  z: number
}

// Each road is bidirectional. The optional third coordinate shifts an exit
// along its edge (e.g. the farm lane behind the fields).
export const roads: [End, End][] = [
  [['village', '北'], ['meadow', '南']],
  [['village', '南'], ['farm', '东', 11.5]],
  [['meadow', '北'], ['snow', '南']],
  [['meadow', '西'], ['desert', '东']],
  [['meadow', '东'], ['capital', '西']],
  [['snow', '西'], ['academy', '东']],
  [['snow', '东'], ['sanctum', '西']],
  [['desert', '北'], ['academy', '南']],
  [['desert', '南'], ['farm', '北']],
  [['capital', '南'], ['mine', '北']],
]

function exit([id, direction, offset = 0]: End, [to]: End): Exit {
  const end = regionEdge(id) - 1
  return {
    to, direction,
    x: direction === '东' ? end : direction === '西' ? -end : offset,
    z: direction === '南' ? end : direction === '北' ? -end : offset,
  }
}

const links = new Map(regionIds.map(id => [id, roads.flatMap(([a, b]) =>
  a[0] === id ? [exit(a, b)] : b[0] === id ? [exit(b, a)] : [])]))
export const exits = (id: RegionId): readonly Exit[] => links.get(id)!

export const crossingRadius = 2.55
export function crossing(id: RegionId, point: { x: number; z: number }, radius = crossingRadius) {
  return exits(id).find(e => Math.hypot(point.x - e.x, point.z - e.z) <= radius)
}

export function route(from: RegionId, to: RegionId): Exit[] {
  const queue: [RegionId, Exit[]][] = [[from, []]]
  const seen = new Set<RegionId>([from])
  for (const [id, path] of queue) {
    if (id === to) return path
    for (const step of exits(id)) {
      if (seen.has(step.to)) continue
      seen.add(step.to)
      queue.push([step.to, [...path, step]])
    }
  }
  return []
}

export const ATLAS_KEY = 'arcanum.field.explored.v1'
export function readExplored(storage: Pick<Storage, 'getItem'>) {
  const visited = new Set<RegionId>(['village'])
  try {
    const list: unknown = JSON.parse(storage.getItem(ATLAS_KEY) ?? '[]')
    if (Array.isArray(list)) for (const id of regionIds) if (list.includes(id)) visited.add(id)
  } catch { /* Storage can be unavailable or contain a save from an older build. */ }
  return visited
}

export function saveExplored(storage: Pick<Storage, 'getItem' | 'setItem'>, visited: Set<RegionId>) {
  for (const id of readExplored(storage)) visited.add(id)
  storage.setItem(ATLAS_KEY, JSON.stringify([...visited]))
}
