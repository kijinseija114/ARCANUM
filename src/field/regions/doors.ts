import type { Vec3 } from '../../contracts'

// +Z points out of the facade in the local frame, matching Masonry.frame.
// IDs survive moving a building, rotating the plot or renaming a street.
export type Chamber = 'throne' | 'archive' | 'feast' | 'orrery' | 'tea' | 'silk' | 'herbs' | 'home' | 'loft'
export type HomeStyle = 'tea' | 'strings' | 'porcelain' | 'garden' | 'ink' | 'textiles'
export interface Pose { x: number; z: number; yaw: number }
export interface Door extends Pose {
  id: string
  name: string
  street: string
  kind: Chamber
  decor?: HomeStyle
  halfWidth: number
  /** Local centres and widths of the two real street-facing lattices. */
  windows?:readonly [{u:number;half:number},{u:number;half:number}]
}
export interface Room {
  door: Door
  halfX: number
  halfZ: number
  ceiling: number
  /** Full-width landing against the north wall, reached by steps. */
  platform?: { front: number; rise: number }
}

export function localPoint(at: Pose, right: number, out: number): Pose {
  const { x, z, yaw } = at
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return { x: x + c * right + s * out, z: z - s * right + c * out, yaw }
}

// Only trigger on the front side of a door, never through a side or rear wall.
export function doorway(doors: readonly Door[], p: Pick<Vec3, 'x' | 'z'>) {
  let best = Infinity, result: Door | undefined
  for (const door of doors) {
    const dx = p.x - door.x, dz = p.z - door.z
    const c = Math.cos(door.yaw), s = Math.sin(door.yaw)
    const across = Math.abs(c * dx - s * dz), out = s * dx + c * dz
    if (across > door.halfWidth + .4 || out < 0 || out > 2.08) continue
    const distance = across * across + out * out
    if (distance < best) { best = distance; result = door }
  }
  return result
}

export const outside = (door: Door): Pose => ({
  ...localPoint(door, 0, 1.22), yaw: door.yaw + Math.PI,
})
export const inside = (room: Room): Pose => ({ x: 0, z: room.halfZ - 3.95, yaw: 0 })
export const exitDoor = (room: Room): Door => ({
  ...room.door, x: 0, z: room.halfZ, yaw: Math.PI, halfWidth: 1.25,
})
export const residence = (kind: Chamber) => kind === 'home' || kind === 'loft'
