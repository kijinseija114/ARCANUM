import { vec3, type Vec3 } from '../contracts/values'
import type { ChamberFrame, WaterCell } from '../contracts/world'
import { DT, type Body } from './arena'
import { phase } from './enthalpy'
import type { FieldOptions } from './field'
import { copy } from './guards'
import { Buoyancy } from './buoyancy'
import { WaterFlow, type WaterBarrier, type WaterSample } from './water'

// One sensor preserves spell identity. It follows the mass centre of the
// actual three-dimensional parcels without colliding at an imaginary centre.
export class Hydrology {
  private flow: WaterFlow
  get airWorkJ(){return this.flow.airWorkJ}
  get lostJ(){return this.flow.lostJ}
  private buoyancy = new Buoyancy()
  private release = new Map<Body, Vec3>()
  private gravityDrive = new Map<Body, Vec3>()
  water: WaterCell[] = []
  constructor(field?: FieldOptions) { this.flow = new WaterFlow(field) }

  // Local heating edits the live parcel ledger between physics steps.
  // Never let a spell or a later evaporation rewrite an earlier frame.
  snapshot() {
    return this.water.map(p => ({ ...p, position: copy(p.position), velocity: copy(p.velocity) }))
  }

  depthAt(point: Vec3) {
    let depth = 0
    for (const p of this.water) {
      const dx = p.position.x - point.x, dz = p.position.z - point.z
      if (Math.abs(point.y - p.position.y) <= p.depth / 2 + .002 && dx * dx + dz * dz <= p.radius ** 2) {
        depth = Math.max(depth, p.depth)
      }
    }
    return depth
  }

  forget(body: Body) {
    this.release.delete(body)
    if (body.flowing) this.water = this.water.filter(p => p.source !== body.handle)
  }

  prepare(bodies: Iterable<Body>) {
    this.gravityDrive.clear()
    for (const b of bodies) {
      this.buoyancy.prepare(b)
      if (!b.dynamic || b.material !== 'Ice') continue
      if (b.liquid && !b.flowing) {
        this.release.set(b, copy(b.position))
        b.flowing = true
        b.collider.setSensor(true)
      } else if (!b.liquid && b.flowing) {
        this.forget(b)
        b.flowing = false
        b.collider.setSensor(false)
      }
    }
  }

  driveGravity(body: Body, acceleration: Vec3) {
    this.gravityDrive.set(body, acceleration)
  }

  advance(bodies: Map<number, Body>, chambers: ChamberFrame[],
    obstacles?: readonly WaterBarrier[], wind?: (p: Vec3) => Vec3) {
    const samples: WaterSample[] = []
    const previous = new Map<number, WaterCell[]>()
    for (const p of this.water) {
      const cells = previous.get(p.source.id)
      if (cells) cells.push(p)
      else previous.set(p.source.id, [p])
    }
    for (const b of bodies.values()) {
      if (!b.flowing) continue
      const velocity = copy(b.rigid.linvel())
      // The Rapier sensor has already integrated this tick. Remove its
      // gravity so the particles apply it only once. Preserve other impulses.
      velocity.y += 9.81 * DT * b.rigid.gravityScale()
      const gravityDrive = this.gravityDrive.get(b)
      if (gravityDrive) {
        velocity.x -= gravityDrive.x * DT
        velocity.y -= gravityDrive.y * DT
        velocity.z -= gravityDrive.z * DT
      }
      samples.push({ source: b.handle, jet:b.role==='debris', position: this.release.get(b) ?? b.position, velocity, gravityDrive,
        heatJ: b.heat, boilingC: b.boilingC, previous: previous.get(b.handle.id) ?? [],
        kg: b.mass, temperatureC: phase(b).temperatureC })
    }
    this.release.clear()
    this.buoyancy.begin(bodies.values(), samples.length > 0)
    this.water = this.flow.step(samples, chambers, obstacles, wind, this.buoyancy)
    const sum = new Map<number, { x: number; y: number; z: number; u: number; v: number; w: number; kg: number }>()
    for (const p of this.water) {
      const c = sum.get(p.source.id) ?? { x: 0, y: 0, z: 0, u: 0, v: 0, w: 0, kg: 0 }
      c.x += p.kg * p.position.x
      c.y += p.kg * p.position.y
      c.z += p.kg * p.position.z
      c.u += p.kg * p.velocity.x
      c.v += p.kg * p.velocity.y
      c.w += p.kg * p.velocity.z
      c.kg += p.kg
      sum.set(p.source.id, c)
    }
    for (const [id, c] of sum) {
      const b = bodies.get(id)!
      b.position = vec3(c.x / c.kg, c.y / c.kg, c.z / c.kg)
      b.rigid.setTranslation(b.position, true)
      b.rigid.setLinvel(vec3(c.u / c.kg, c.v / c.kg, c.w / c.kg), true)
      b.rigid.setAngvel(vec3(0, 0, 0), false)
    }
  }
}
