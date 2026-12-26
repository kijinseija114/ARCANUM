import type { FieldOptions } from '../../world/field'
import type { Room } from './doors'

type Block = FieldOptions['obstacles'][number]

// The room builder reserves the first four footprints for player / camera
// bounds. Replace them with wall segments for physical objects and gases.
// The south elevation is rendered by the dynamic building pass.
export function roomPanels(room: Room, walls: readonly Block[]) {
  const { halfX: w, halfZ: d, ceiling: h, door } = room
  const palace = ['throne', 'archive', 'feast', 'orrery'].includes(door.kind)
  const halfDoor = palace ? 1.43 : 1.05, top = palace ? 3.44 : 2.81
  const result: Block[] = [
    { part: 'roof', hidden: true, x: 0, z: 0, halfX: w+.34, halfZ: d+.34, base: h, height: h+.18 },
    { part: 'wall', hidden: true, x: 0, z: -d-.17, halfX: w+.34, halfZ: .17, height: h },
  ]
  function front(x: number, halfX: number, base: number, height: number, part: Block['part'] = 'wall') {
    result.push({ part, x, z: d+.17, halfX, halfZ: .17, base, height })
  }
  front(0, halfDoor, 0, top, 'door')
  front(0, halfDoor, top, h)
  for (const s of [-1,1]) {
    result.push({ part: 'wall', hidden: true, x: s*(w+.17), z: 0, halfX: .17, halfZ: d, height: h })
    const x = s * (halfDoor + w) / 2, r = Math.min(1.4, (w-halfDoor)*.24)
    const jamb = ((w-halfDoor)*.5 - r) / 2
    front(x - s*(r+jamb), jamb, 0, h)
    front(x + s*(r+jamb+.17), jamb+.17, 0, h)
    front(x, r, 0, 1.03)
    front(x, r, 1.03, top, 'window')
    front(x, r, top, h)
  }
  return result.concat(walls.slice(4).map(box => ({ ...box, furnishing: true })))
}
