import type RAPIER from '@dimforge/rapier3d-compat'
import { DEFAULT_BUDGET } from '../contracts/runtime'
import type { CollisionEvent, Vec3 } from '../contracts/values'
import { vec3 } from '../contracts/values'
import type { WorldEffect } from '../contracts/world'
import { sceneRole, type Body } from './arena'
import { copy } from './guards'
import { damageable } from './magic'
import { substance } from './enthalpy'
import type { Intercept } from './swept-contact'

const MAX_EVENTS = DEFAULT_BUDGET.events
const STILL = { x: 0, y: 0, z: 0 }
interface Pair { a: Body; b: Body; event?:CollisionEvent; loss?:number }

// A thin heightfield can fall entirely between two successive poses, even
// with CCD enabled. Clamp fast objects to the first surface on their solved
// path. Rapier still owns the contact, rebound and single collision event.
export function sweepTerrain(world: RAPIER.World, floor: Body, bodies: Iterable<Body>) {
  let moved = false
  for (const body of bodies) {
    if(!body.dynamic || body.flowing || body.rigid.isSleeping()) continue
    const p = body.position, q = body.rigid.translation()
    const x = q.x - p.x, y = q.y - p.y, z = q.z - p.z
    if (x * x + y * y + z * z < body.size ** 2) continue
    const hit = floor.collider.castShape(STILL, body.collider.shape, p, body.rigid.rotation(), { x, y, z }, 0, 1, false)
    if (!hit || !(hit.time_of_impact > 0 && hit.time_of_impact < 1)) continue
    const t = hit.time_of_impact
    // A swept fall ends at the first surface. The part of the descent
    // removed by the projection must not fund impact heat or rebound.
    const rise=(t-1)*y, v=body.rigid.linvel()
    if (rise>0 && v.y<0 && body.rigid.gravityScale()>0) {
      const speed=Math.sqrt(Math.max(0,v.y*v.y-2*9.81*body.rigid.gravityScale()*rise))
      body.rigid.setLinvel({x:v.x,y:-speed,z:v.z},true)
      body.incoming={...body.incoming,y:Math.max(body.incoming.y,-speed)}
    }
    body.rigid.setTranslation({ x: p.x + t * x, y: p.y + t * y, z: p.z + t * z }, true)
    moved = true
  }
  if (moved) world.propagateModifiedBodyPositionsToColliders()
}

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
  // A toppling beam can strike at its tip with a nearly stationary
  // centre of mass. Use the local contact velocity, v + omega cross r.
  const approach=(body:Body)=>{
    const v=body.incoming,w=body.falling?.spin
    if(!w)return v
    const x=point!.x-body.position.x,y=point!.y-body.position.y,z=point!.z-body.position.z
    return vec3(v.x+w.y*z-w.z*y,v.y+w.z*x-w.x*z,v.z+w.x*y-w.y*x)
  }
  const v = approach(a), u = approach(b)
  // The normal points from b toward a. Separating contacts do no impact damage.
  const speed = Math.max(0, (u.x - v.x) * normal.x + (u.y - v.y) * normal.y + (u.z - v.z) * normal.z)
  return { kind: 'CollisionEvent', entity: a.handle, other: b.handle, point, normal, speed }
}

export function collectContacts(world: RAPIER.World, queue: RAPIER.EventQueue, colliders: Map<number, Body>,
  strike: (source: Body, target: Body, event: CollisionEvent) => void,
  impact?: (a: Body, b: Body, speed: number,loss?:number) => void,hits?:Intercept[]) {
  const pairs: Pair[] = hits?.filter(h=>h.event)??[]
  // Keep at most one impact per summon independently of the VM callback cap.
  // Simultaneous starts prefer a damageable target, then the lowest handle.
  const shots = new Map<Body, { target: Body; event?: CollisionEvent }>()
  const consider = (source: Body, target: Body) => {
    if (!source.conjured || (source.shape !== 'Plasma' && !source.charge && !damageable(target))) return
    const old = shots.get(source)?.target
    if (!old || (damageable(old) !== damageable(target) ? damageable(target) : target.handle.id < old.handle.id)) {
      shots.set(source, { target })
    }
  }
  let total = 0
  queue.drainCollisionEvents((first, second, started) => {
    if (!started) return
    let a = colliders.get(first), b = colliders.get(second)
    // A flowing sample's rigid body is only its aggregate spell handle.
    // Its individual parcels own all contacts, including impacts at height.
    if (!a || !b || a.flowing || b.flowing || (!a.dynamic && !b.dynamic && !a.falling && !b.falling)) return
    if (!a.dynamic || (b.dynamic && a.handle.id > b.handle.id)) [a, b] = [b, a]
    // Don't wake a spell for six initially resting props touching the floor.
    if (a.role === 'test' && b.role === 'floor' && Math.abs(a.incoming.y) < 0.25) return
    consider(a, b)
    consider(b, a)

    pairs.push({ a, b })
  })

  const collisions: CollisionEvent[] = []
  const impacts: WorldEffect[] = []
  pairs.sort((x, y) => x.a.handle.id - y.a.handle.id || x.b.handle.id - y.b.handle.id)
  let previous: Pair | undefined, capped = false
  for (const pair of pairs) {
    const { a, b } = pair
    if (previous?.a === a && previous.b === b) continue
    previous = pair
    if(!a.dynamic&&!b.dynamic){
      // Internal scenery pairs never consume the player's VM event quota.
      const event=contact(world,a,b)
      impact?.(a,b,event.speed)
      if(event.speed>1.15&&impacts.length<MAX_EVENTS)
        impacts.push({type:'debris',position:event.point,strength:event.speed,color:(a.falling?a:b).color})
      continue
    }
    const mirrored = sceneRole(b.role)
    total += mirrored ? 2 : 1
    capped ||= total > MAX_EVENTS
    // The VM queue can overflow without insulating physical objects from damage.
    if (capped && (!impact || !substance(a.material) || !substance(b.material))) continue
    const event = pair.event??contact(world, a, b)
    impact?.(a, b, event.speed,pair.loss)
    if (capped) continue
    const first = shots.get(a), second = shots.get(b)
    if (first?.target === b) first.event = event
    collisions.push(event)
    if (mirrored) {
      const n = event.normal
      const reverse = { ...event, entity: b.handle, other: a.handle, normal: vec3(-n.x, -n.y, -n.z) }
      if (second?.target === a) second.event = reverse
      collisions.push(reverse)
    }
    if (event.speed >= 0.5) {
      impacts.push({
        type: 'impact', position: event.point, strength: event.speed,
        color: b.role === 'summoned' ? b.color : a.color,
      })
    }
  }
  for (const [source, { target, event }] of [...shots].sort(([a], [b]) => a.handle.id - b.handle.id)) {
    strike(source, target, event ?? contact(world, source, target))
  }
  return { collisions, impacts, droppedCollisions: total - collisions.length }
}
