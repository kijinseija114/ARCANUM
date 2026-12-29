import { type Door, type Chamber, type HomeStyle, localPoint, residence } from '../doors'
import type { Glaze } from '../palace'
import type { Obstacle } from '../../village/map'

export interface Courtyard extends Obstacle {
  yaw: number
  tile: Exclude<Glaze, 'amber'>
  loft: boolean
  threshold: number
  door: Door
}

const east = Math.PI / 2, west = -east, south = 0, north = Math.PI

// Street, address, footprint and facing are the only placement data. The
// model, map, collision and return point use the same front step.
function street(street: string, style: HomeStyle) {
  return (id: string, name: string, x: number, z: number, yaw: number,
    width: number, depth: number, tile: Courtyard['tile'],
    kind: Extract<Chamber, 'home' | 'loft' | 'silk' | 'tea' | 'herbs'> = 'home', decor = style): Courtyard => {
    const threshold = tile === 'dusk' ? -.668 : tile === 'kingfisher' ? .57 : 0
    const loft = kind !== 'home' && kind !== 'herbs'
    const plot = { x, z, yaw, halfX: width / 2, halfZ: depth / 2 }
    const window=(side:number)=>{
      const span=plot.halfX-side*threshold-.95
      return {u:side*(.81+span/2),half:(span-.16)*.5}
    }
    return {
      ...plot, tile, loft, threshold, height: loft ? 7.24 : 4.84,
      door: { ...localPoint(plot, threshold, plot.halfZ), street, name, id, kind, halfWidth: .76,
        windows:[window(-1),window(1)],
        decor: residence(kind) ? decor : undefined },
    }
  }
}

// Every lane has a local craft. An individual household can override it
// without changing the footprint, floor plan or the street's other homes.
const silk = street('锦官坊','textiles'), tea = street('长乐坊','tea')
const market = street('铜雀市','porcelain'), water = street('曲水里','ink')
const southGate = street('南门街','strings'), flower = street('杏花巷','garden')

export const eastBlocks = [
  // Awnings along the imperial avenue, with the tea house facing spawn.
  tea('plum', '梅影居', 10.9, -6.6, west, 5.5, 4.1, 'slate', 'loft'),
  tea('teahouse', '栖霞茶楼', 10.55, 6.35, west - .06, 5.48, 4.46, 'kingfisher', 'tea'),
  tea('bell', '风铃小院', 10.5, 14.6, west, 5.6, 4.5, 'dusk', 'home', 'strings'),
  tea('swallow', '归燕楼', 10.8, 22.4, west, 5.35, 4.6, 'slate', 'loft'),
  tea('herbalist', '百草堂', 18.45, -6.8, south, 5.96, 4.42, 'dusk', 'herbs'),
  tea('dawn', '朝露居', 19.03, 6.89, west, 5.76, 4.66, 'slate'),
  tea('osmanthus', '桂月楼', 18.97, 15.3, east + .05, 6.18, 4.54, 'dusk', 'loft', 'garden'),
  tea('stone', '青石宅', 18.46, 22.46, north, 6.13, 4.52, 'kingfisher'),
  southGate('southern-star', '南星阁', 10.65, 31.01, west, 5.82, 4.63, 'kingfisher', 'loft'),
  southGate('wren', '雀鸣居', 18.6, 31.2, south, 6.61, 4.81, 'slate'),
]

export const westBlocks = [
  silk('brocade', '织云居', -11.5, -6.75, east, 5.38, 4.35, 'kingfisher'),
  silk('dyer', '春锦绸庄', -10.73, 6.26, east + .055, 5.51, 4.5, 'dusk', 'silk'),
  silk('bamboo', '竹影斋', -10.41, 14.84, east, 5.96, 4.27, 'slate', 'home', 'ink'),
  silk('waxwing', '紫檀楼', -10.7, 22.4, east, 5.86, 4.43, 'dusk', 'loft', 'strings'),
  silk('ribbon', '绯缎楼', -18.66, -6.95, south, 6.22, 4.45, 'slate', 'loft'),
  silk('lilac', '丁香院', -18.83, 6.9, east, 5.74, 4.37, 'kingfisher'),
  silk('jasper', '琼玉楼', -18.74, 15.2, west, 6.14, 4.82, 'dusk', 'loft'),
  silk('breeze', '松风居', -18.38, 22.86, east, 5.66, 4.26, 'slate'),
  southGate('pine', '青松小筑', -10.7, 31.4, east - .055, 6.04, 4.38, 'kingfisher', 'home', 'tea'),
  southGate('peach', '桃源楼', -18.67, 31, north, 6.43, 4.96, 'dusk', 'loft'),
]

export const bazaarBlocks = [
  market('pigeon', '白鸽院', -27.87, -6.85, east, 5.61, 4.47, 'slate'),
  market('marigold', '金盏楼', -27.42, 6.34, east, 5.31, 4.56, 'kingfisher', 'loft'),
  market('peony', '牡丹居', -27.63, 22.7, north, 6.15, 4.62, 'dusk', 'home', 'garden'),
  market('copper', '铜铃宅', -27.4, 31.48, west, 6.04, 4.57, 'kingfisher'),
  flower('maple', '丹枫小舍', -35.54, -6.8, east, 5.74, 4.25, 'dusk'),
  flower('apricot', '杏雨楼', -35.77, 6.5, east, 5.68, 4.81, 'slate', 'loft'),
  flower('sugar', '蜜糖宅', -35.52, 14.76, east, 5.81, 4.28, 'kingfisher'),
  flower('orchid', '兰香楼', -35.9, 22.54, east, 5.71, 4.64, 'dusk', 'loft'),
  flower('lute', '鸣琴小筑', -35.54, 31.11, east, 6.11, 4.36, 'slate', 'home', 'strings'),
]

// The eastern row faces the towpath across a narrow canal. The open
// cross streets at the three bridges remain clear of steps and shop signs.
export const canalBlocks = [
  water('reed', '蒹葭阁', 35.95, -6.74, west, 5.78, 4.3, 'kingfisher', 'loft'),
  water('carp', '锦鲤居', 36.03, 6.35, west, 5.37, 4.29, 'slate', 'home', 'porcelain'),
  water('willow', '垂柳楼', 36.14, 15.08, west, 5.7, 4.61, 'dusk', 'loft'),
  water('lotus', '莲心小院', 35.83, 22.12, west, 5.55, 4.39, 'kingfisher', 'home', 'garden'),
  water('moon', '水月阁', 36, 31.52, west, 6.08, 4.22, 'slate', 'loft'),
  water('goldfish', '游鱼居', 25.84, 31.6, south, 4.95, 4.66, 'dusk'),
]
