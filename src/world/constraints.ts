import RAPIER from '@dimforge/rapier3d-compat'
import { vec3 } from '../contracts/values'
import { DT, MAX_SPEED } from './arena'
import type { Body } from './arena'
import { limitMagnitude } from './guards'

interface Tether {
  owner: number
  a: Body
  b: Body
  joint: RAPIER.ImpulseJoint
}

interface Orbit {
  owner: number
  center: Body
  radius: number
  speed: number
  phase: number
  height: number
}

const ORIGIN = vec3(0, 0, 0)
const MAX_TETHERS = 256

export class Constraints {
  private readonly ropes = new Map<string, Tether>()
  private readonly orbits = new Map<Body, Orbit>()

  constructor(private readonly world: RAPIER.World) {}

  attach(owner: number, a: Body, b: Body, length: number) {
    if (a === b) throw new Error('不能将实体连接到自身')
    const lo = Math.min(a.handle.id, b.handle.id), hi = Math.max(a.handle.id, b.handle.id)
    const key = `${owner}/${lo}/${hi}`
    const existing = this.ropes.get(key)
    if (existing) this.world.removeImpulseJoint(existing.joint, true)
    else if (this.ropes.size >= MAX_TETHERS) throw new Error('约束数量已达上限 256')
    const descriptor = RAPIER.JointData.rope(length, ORIGIN, ORIGIN)
    const joint = this.world.createImpulseJoint(descriptor, a.rigid, b.rigid, true)
    this.ropes.set(key, { owner, a, b, joint })
  }

  orbit(owner: number, body: Body, center: Body, radius: number, speed: number) {
    if (body === center) throw new Error('实体不能绕自身公转')
    if (Math.abs(speed * radius) > MAX_SPEED) throw new RangeError('轨道切向速度不得超过 48 m/s')
    const current = this.orbits.get(body)
    if (current && current.owner !== owner) throw new Error('其他法术正在控制该实体的轨道')
    if (current?.center === center) {
      current.speed = speed
      current.radius = radius
      return
    }
    const p = body.position, c = center.position
    this.orbits.set(body, {
      owner, center, radius, speed,
      phase: Math.atan2(p.z - c.z, p.x - c.x), height: p.y - c.y,
    })
  }

  // Drive toward a moving point on a horizontal circle. Read every anchor's
  // pre-drive velocity, so the result is independent of the order of chains.
  drive() {
    for (const [body, orbit] of this.orbits) {
      const { center, phase, speed, radius, height } = orbit
      const p = body.position, c = center.position
      const v = body.incoming, u = center.incoming
      const x = radius * Math.cos(phase), z = radius * Math.sin(phase)
      orbit.phase += speed * DT
      const vx = (radius * Math.cos(orbit.phase) - x) / DT
      const vz = (radius * Math.sin(orbit.phase) - z) / DT
      const goal = limitMagnitude(vec3(
        u.x + vx + 8 * (c.x + x - p.x),
        u.y + 8 * (c.y + height - p.y),
        u.z + vz + 8 * (c.z + z - p.z),
      ), MAX_SPEED)
      // A bounded velocity correction leaves collision response, gravity and
      // other forces in the Rapier solve. Never teleport a body onto its orbit.
      const dv = limitMagnitude(vec3(goal.x - v.x, goal.y - v.y, goal.z - v.z), 240 * DT)
      const mass = body.rigid.mass()
      body.rigid.applyImpulse(vec3(dv.x * mass, dv.y * mass, dv.z * mass), true)
    }
    for (const body of this.orbits.keys()) {
      const v = body.rigid.linvel()
      body.incoming = vec3(v.x, v.y, v.z)
    }
  }

  remove(body: Body) {
    for (const [key, rope] of this.ropes) {
      if (rope.a === body || rope.b === body) {
        this.world.removeImpulseJoint(rope.joint, true)
        this.ropes.delete(key)
      }
    }
    this.orbits.delete(body)
    for (const [child, orbit] of this.orbits) {
      if (orbit.center === body) this.orbits.delete(child)
    }
  }

  clear(owner?: number) {
    for (const [key, rope] of this.ropes) {
      if (owner === undefined || owner === rope.owner) {
        this.world.removeImpulseJoint(rope.joint, true)
        this.ropes.delete(key)
      }
    }
    for (const [body, orbit] of this.orbits) {
      if (owner === undefined || owner === orbit.owner) this.orbits.delete(body)
    }
  }
}
