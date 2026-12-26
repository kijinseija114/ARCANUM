import RAPIER from '@dimforge/rapier3d-compat'
import type { ArrayValue, EntityHandle, Vec3 } from '../contracts/values'
import { vec3 } from '../contracts/values'
import { canControl, type Body } from './arena'

const MISS: EntityHandle = Object.freeze({ kind: 'Entity', id: -1, generation: 0 })
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }

// Rapier's broad phase only learns about new colliders on the next step.
// Filter in stable spawn order, then run narrow-phase tests on the actual
// collider. This also makes summon -> query -> apply possible in one tick.
export function querySphere(bodies: Iterable<Body>, center: Vec3, radius: number, owned: ReadonlySet<Body>): ArrayValue {
  const items: EntityHandle[] = []
  const sphere = new RAPIER.Ball(radius)
  for (const body of bodies) {
    if (!body.dynamic || body.spent || !canControl(body, owned)) continue
    const dx = body.position.x - center.x, dy = body.position.y - center.y, dz = body.position.z - center.z
    const distance2 = dx * dx + dy * dy + dz * dz
    // Twice the half-width encloses all supported shapes, including crystals.
    if (distance2 > (radius + 2 * body.size) ** 2) continue
    if (distance2 <= radius ** 2 || body.collider.intersectsShape(sphere, center, IDENTITY)) {
      items.push(body.handle)
    }
  }
  return { kind: 'Array', element: 'Entity', items }
}

export function raycast(bodies: Iterable<Body>, origin: Vec3, direction: Vec3, distance: number): EntityHandle {
  const length = Math.hypot(direction.x, direction.y, direction.z)
  if (length < 1e-8) throw new RangeError('射线方向不能为零向量')
  const unit = vec3(direction.x / length, direction.y / length, direction.z / length)
  const ray = new RAPIER.Ray(origin, unit)
  let nearest = MISS
  for (const body of bodies) {
    if (body.spent || body.role === 'floor' || body.role === 'character' || !body.collider.isEnabled()) continue
    const x = body.position.x - origin.x, y = body.position.y - origin.y, z = body.position.z - origin.z
    const along = Math.max(0, Math.min(distance, x * unit.x + y * unit.y + z * unit.z))
    if ((x - along * unit.x) ** 2 + (y - along * unit.y) ** 2
      + (z - along * unit.z) ** 2 > (2 * body.size) ** 2) continue
    const time = body.collider.castRay(ray, distance, true)
    if (time >= 0 && (nearest === MISS || time < distance)) {
      nearest = body.handle
      distance = time
    }
  }
  return nearest
}
