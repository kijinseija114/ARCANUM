import type { Masonry } from '../../../village/geometry'
import type { Obstacle, Overhang } from '../../../village/map'
import { type Chamber, type Door, exitDoor, type Room } from '../../doors'
import type { Height } from '../../height'
import type { RegionModel } from '../../types'

export const gold = 0xffcc68, dark = 0x382336, wood = 0x773632, honey = 0xc17946
export const jade = 0x215866, mint = 0x59ad98, red = 0xb42532, cream = 0xffe2ac
export const royal = (kind: Chamber) => ['throne','archive','feast','orrery'].includes(kind)

export type Draw = (m: Masonry) => void

// Dimensions are interior half-width, half-depth and clear height. The
// larger walkable sets leave room for the player and their chase camera.
export interface Blueprint {
  size: [number,number,number]
  furnish(plan: Layout): void
}

export class Layout {
  readonly room: Room
  readonly walls: Obstacle[] = []
  readonly overhangs: Overhang[] = []
  readonly moving: NonNullable<RegionModel['moving']>[number][] = []
  readonly paint: Draw[] = []
  readonly seed: number
  readonly accent: number
  readonly imperial: boolean
  walkHeight?: Height

  constructor(door: Door, [halfX,halfZ,ceiling]: Blueprint['size']) {
    this.room = { door,halfX,halfZ,ceiling }
    this.seed = [...door.id].reduce((n,s) => (n*31+s.charCodeAt(0))>>>0, 17)
    this.imperial = royal(door.kind)
    this.accent = ({
      throne: 0xa51e37, archive: 0x14636c, feast: 0xb42e40, orrery: 0x344479,
      tea: 0x25796f, silk: 0xb93863, herbs: 0x52713e,
      home: [0xad443a,0x386e80,0x93476c,0x397465][this.seed%4],
      loft: [0x484e86,0x196c70,0x9c343a,0x824677][this.seed%4],
    })[door.kind]
  }

  // A footprint and its local geometry move together. Furniture on a raised
  // floor inherits its height from the very same function used by walking.
  place(x: number,z: number,w: number,d: number,h: number,draw: Draw,yaw=0,base?: number) {
    this.walls.push({ x,z,halfX: w/2,halfZ: d/2,height: h,yaw })
    this.detail(x,z,draw,yaw,base)
  }

  detail(x: number,z: number,draw: Draw,yaw=0,y?: number) {
    this.paint.push(m => {
      m.frame(x,y ?? this.walkHeight?.(x,z) ?? 0,z,yaw)
      draw(m)
    })
  }

  model(): RegionModel {
    const { room,walls,overhangs,paint,moving,walkHeight } = this
    return {
      room, obstacles: walls, overhangs, moving, walkHeight, doors: [exitDoor(room)],
      build(m) {
        for (const draw of paint) draw(m)
        m.frame()
      },
    }
  }
}
