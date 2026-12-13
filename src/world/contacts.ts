import type RAPIER from '@dimforge/rapier3d-compat'
import { DEFAULT_BUDGET } from '../contracts/runtime'
import type { CollisionEvent, Vec3 } from '../contracts/values'
import { vec3 } from '../contracts/values'
import type { WorldEffect } from '../contracts/world'
import type { Body } from './arena'
import { copy } from './guards'

const MAX_EVENTS = DEFAULT_BUDGET.events
interface Pair { a: Body; b: Body }

function contact(world: RAPIER.World, a: Body, b: Body): CollisionEvent {
  let point: Vec3 | undefined
  let normal: Vec3 | undefined
  world.contactPair(a.collider, b.collider, (manifold, flipped) => {
    if (point || !manifold.numSolverContacts()) return
    point = copy(manifold.solverContactPoint(0))
    const n = manifold.normal()
    const sign = flipped ? 1 : -1
    normal = vec3(n.x * sign, n.y * sign, n.z * sign)
  })
  // Continuous collision detection can report a start and an end in the same
  // step. Recover the closest surfaces when the solver manifold is already gone.
  if (!point || !normal) {
    const surface = a.collider.contactCollider(b.collider, 2)
    if (surface) {
      point = copy(surface.point1)
      normal = copy(surface.normal2)
    } else {
      const p = a.rigid.translation(), q = b.rigid.translation()
      const length = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
      normal = length === 0 ? vec3(0, 1, 0)
        : vec3((p.x - q.x) / length, (p.y - q.y) / length, (p.z - q.z) / length)
      point = vec3(p.x - a.size * normal.x, p.y - a.size * normal.y, p.z - a.size * normal.z)
    }
  }
  const v = a.incoming, u = b.incoming
  const speed = Math.abs((v.x - u.x) * normal.x + (v.y - u.y) * normal.y + (v.z - u.z) * normal.z)
  return { kind: 'CollisionEvent', entity: a.handle, other: b.handle, point, normal, speed }
}

export function collectContacts(world: RAPIER.World, queue: RAPIER.EventQueue, colliders: Map<number, Body>) {
  const pairs: Pair[] = []
  let total = 0
  queue.drainCollisionEvents((first, second, started) => {
    if (!started) return
    let a = colliders.get(first), b = colliders.get(second)
    if (!a || !b || (!a.dynamic && !b.dynamic)) return
    if (!a.dynamic || (b.dynamic && a.handle.id > b.handle.id)) [a, b] = [b, a]
    // Don't wake a spell for six initially resting props touching the floor.
    if (a.role === 'test' && b.role === 'floor' && Math.abs(a.incoming.y) < 0.25) return

    // Rapier may enumerate contacts in any order. Retain only the first bounded
    // set in stable entity-ID order before allocating any VM event objects.
    let lo = 0, hi = pairs.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const p = pairs[mid]
      const comparison = (p.a.handle.id - a.handle.id) || (p.b.handle.id - b.handle.id)
      if (!comparison) return
      if (comparison < 0) lo = mid + 1
      else hi = mid
    }
    total += b.role === 'floor' || b.role === 'obstacle' ? 1 : 2
    if (lo >= MAX_EVENTS) return
    pairs.splice(lo, 0, { a, b })
    if (pairs.length > MAX_EVENTS) pairs.pop()
  })

  const collisions: CollisionEvent[] = []
  const impacts: WorldEffect[] = []
  for (const { a, b } of pairs) {
    const mirrored = b.role !== 'floor' && b.role !== 'obstacle'
    if (collisions.length + (mirrored ? 2 : 1) > MAX_EVENTS) break
    const event = contact(world, a, b)
    collisions.push(event)
    if (mirrored) {
      const n = event.normal
      collisions.push({ ...event, entity: b.handle, other: a.handle, normal: vec3(-n.x, -n.y, -n.z) })
    }
    if (event.speed >= 0.5) {
      impacts.push({
        type: 'impact', position: event.point, strength: event.speed,
        color: b.role === 'summoned' ? b.color : a.color,
      })
    }
  }
  return { collisions, impacts, droppedCollisions: total - collisions.length }
}
