import RAPIER from '@dimforge/rapier3d-compat'
import { BUILTINS } from '../contracts/builtins'
import { DEFAULT_BUDGET } from '../contracts/runtime'
import { vec3 } from '../contracts/values'
import type { EntityHandle, Value, Vec3 } from '../contracts/values'
import type { HostAPI, HostName, SceneBody, Simulation, WorldEffect, WorldFrame } from '../contracts/world'
import { DT, MAX_FORCE, MAX_SPEED, SCENE, canControl, checkSpawnDensity, movingTarget, snapshot, spawn } from './arena'
import type { Body } from './arena'
import { Constraints } from './constraints'
import { collectContacts } from './contacts'
import { copyFieldOptions, type FieldCastContext, type FieldOptions, type FieldWorld } from './field'
import { copy, handle, limitMagnitude, particles, scalar, shape, tint, vector } from './guards'
import { querySphere, raycast } from './queries'

export type { FieldCastContext, FieldOptions, FieldWorld } from './field'

const ARITY = new Map(BUILTINS.filter(b => b.kind === 'host').map(b => [b.name, b.params.length]))
const MAX_EFFECTS = 1024
const MAX_BODIES = DEFAULT_BUDGET.entities
let initialization: Promise<void> | undefined
let nextGeneration = 1

export async function createWorld(): Promise<Simulation> {
  await (initialization ??= RAPIER.init())
  return new Laboratory()
}

export async function createFieldWorld(options: FieldOptions): Promise<FieldWorld> {
  const field = copyFieldOptions(options)
  await (initialization ??= RAPIER.init())
  return new MagicWorld(field)
}

interface Cast extends FieldCastContext {
  owned: Set<Body>
  forces: Map<Body, Vec3>
  finishing: boolean
}

class MagicWorld implements FieldWorld {
  private physics!: RAPIER.World
  private queue!: RAPIER.EventQueue
  private constraints!: Constraints
  private readonly bodies = new Map<number, Body>()
  private readonly colliders = new Map<number, Body>()
  private readonly casts = new Map<number, Cast>()
  private readonly summoned = new Map<Body, Cast>()
  private readonly effectOwners = new WeakMap<WorldEffect, Cast>()
  private readonly netForces = new Map<Body, Vec3>()
  private effects: WorldEffect[] = []
  private last!: WorldFrame
  private serial = 0
  private generation = 0
  private tick = 0
  private disposed = false

  constructor(private readonly field?: FieldOptions) {
    this.initialize()
  }

  get frame() { return this.last }
  get entityCount() { return this.summoned.size }

  private initialize() {
    this.generation = nextGeneration++
    this.serial = 0
    this.tick = 0
    this.physics = new RAPIER.World(vec3(0, -9.81, 0))
    this.physics.timestep = DT
    this.physics.maxCcdSubsteps = 2
    this.queue = new RAPIER.EventQueue(true)
    this.constraints = new Constraints(this.physics)
    if (this.field) {
      this.add('floor', 'Stone', vec3(0, -0.4, 0), { halfX: 45, halfZ: 45, height: 0.8 })
      for (const o of this.field.obstacles) {
        this.add('obstacle', 'Stone', vec3(o.x, o.height / 2, o.z), o)
      }
      for (const spec of this.field.props) {
        const body = this.add(spec.role, spec.shape, spec.position)
        if (spec.color) body.color = spec.color
      }
    } else {
      for (const spec of SCENE) this.add(...spec)
    }
    this.last = { tick: 0, bodies: this.snapshotBodies(), effects: [], collisions: [] }
  }

  private add(...spec: typeof SCENE[number]) {
    // Terrain is inserted first. Reserve 0 for the ground and negative IDs for buildings.
    const id = spec[0] === 'obstacle' ? -this.bodies.size : this.serial++
    const entity: EntityHandle = Object.freeze({ kind: 'Entity', id, generation: this.generation })
    const body = spawn(this.physics, entity, ...spec)
    this.bodies.set(entity.id, body)
    this.colliders.set(body.collider.handle, body)
    return body
  }

  private removeSummon(body: Body) {
    this.constraints.remove(body)
    const cast = this.summoned.get(body)!
    cast.forces.delete(body)
    cast.owned.delete(body)
    this.summoned.delete(body)
    this.bodies.delete(body.handle.id)
    this.colliders.delete(body.collider.handle)
    this.physics.removeRigidBody(body.rigid)
  }

  private snapshotBodies(): SceneBody[] {
    const result: SceneBody[] = []
    for (const body of this.bodies.values()) {
      if (body.role === 'floor' || body.role === 'obstacle') continue
      const item = snapshot(body)
      if (this.field && body.role === 'summoned') item.castId = this.summoned.get(body)!.id
      result.push(item)
    }
    return result
  }

  private assertOpen() {
    if (this.disposed) throw new Error('物理世界已经释放')
  }

  private valid(entity: EntityHandle): boolean {
    return !this.disposed && entity?.kind === 'Entity'
      && entity.generation === this.generation && this.bodies.has(entity.id)
  }

  private resolve(value: Value): Body {
    const entity = handle(value)
    const body = this.bodies.get(entity.id)
    if (!body || entity.generation !== this.generation) throw new Error('实体句柄已失效')
    return body
  }

  private controlled(cast: Cast, value: Value, usage: 'dynamic' | 'anchor' = 'dynamic'): Body {
    const body = this.resolve(value)
    if (!canControl(body, cast.owned)) throw new Error('只能控制本次施法召唤的实体')
    if (usage === 'dynamic' && !body.dynamic) throw new Error('此操作只能用于动态实体')
    return body
  }

  private reserveEffect() {
    if (this.effects.length >= MAX_EFFECTS) throw new Error('单步视觉效果数量已达上限 1024')
  }

  private emit(cast: Cast, effect: WorldEffect) {
    if (this.field) this.effectOwners.set(effect, cast)
    this.effects.push(effect)
  }

  openCast(context: FieldCastContext): HostAPI {
    this.assertOpen()
    const { id, origin, aim, caster, ground } = context
    if (!Number.isSafeInteger(id) || this.casts.has(id)) throw new Error('施法编号无效或已占用')
    if (typeof caster !== 'function' || typeof ground !== 'boolean') throw new TypeError('施法上下文无效')
    const cast: Cast = {
      id, origin: vector(origin), aim: vector(aim), caster, ground,
      owned: new Set(), forces: new Map(), finishing: false,
    }
    this.casts.set(id, cast)
    // A reused display ID never revives an old host, even after a reset.
    const active = () => this.casts.get(id) === cast && (!this.field || !cast.finishing)
    return {
      get entityCount() { return cast.owned.size },
      isAlive: entity => active() && this.valid(entity),
      call: (name, args) => {
        this.assertOpen()
        if (!active()) throw new Error('施法句柄已失效')
        return this.invoke(cast, name, args)
      },
      clearCast: () => { if (active()) this.cancel(cast) },
      finishCast: () => { if (active()) cast.finishing = true },
    }
  }

  // VM instruction order is the commit order. Only forces and visual effects
  // wait for the next fixed step. Reads never depend on render interpolation.
  private invoke(cast: Cast, name: HostName, args: readonly Value[]): Value | undefined {
    const count = ARITY.get(name)
    if (count === undefined) throw new TypeError('未知的世界操作')
    if (args.length !== count) throw new TypeError(`${name} 需要 ${count} 个参数`)
    const [a, b, c, d] = args
    switch (name) {
      case 'cast_origin':
        return copy(cast.origin)
      case 'cast_aim':
        return copy(cast.aim)
      case 'caster_position':
        return vector(cast.caster())
      case 'ground_cast':
        return cast.ground
      case 'is_alive':
        return this.valid(handle(a))
      case 'is_dynamic': {
        const entity = handle(a)
        const body = this.bodies.get(entity.id)
        return this.valid(entity) && !!body?.dynamic && canControl(body, cast.owned)
      }
      case 'position_of':
        return copy(this.resolve(a).position)
      case 'velocity_of':
        return copy(this.resolve(a).rigid.linvel())
      case 'summon': {
        if (this.entityCount >= MAX_BODIES) throw new Error(`召唤实体数量已达上限 ${MAX_BODIES}`)
        this.reserveEffect()
        const kind = shape(a), site = vector(b, 64)
        checkSpawnDensity(this.summoned.keys(), kind, site)
        const body = this.add('summoned', kind, site)
        cast.owned.add(body)
        this.summoned.set(body, cast)
        this.emit(cast, { type: 'summon', position: copy(body.position), color: body.color, strength: body.size })
        return body.handle
      }
      case 'destroy': {
        const body = this.resolve(a)
        if (!cast.owned.has(body)) throw new Error('只能销毁本次施法召唤的实体')
        this.reserveEffect()
        this.emit(cast, { type: 'destroy', position: copy(body.position), color: body.color, strength: body.size })
        this.removeSummon(body)
        return
      }
      case 'apply_force': {
        const body = this.controlled(cast, a)
        const force = vector(b), prior = cast.forces.get(body)
        cast.forces.set(body, prior ? vec3(prior.x + force.x, prior.y + force.y, prior.z + force.z) : force)
        return
      }
      case 'apply_impulse': {
        const body = this.controlled(cast, a)
        const impulse = limitMagnitude(vector(b), 80)
        this.reserveEffect()
        body.rigid.applyImpulse(impulse, true)
        this.limitSpeed(body)
        this.emit(cast, {
          type: 'impulse', position: copy(body.position), color: body.color,
          strength: Math.hypot(impulse.x, impulse.y, impulse.z),
        })
        return
      }
      case 'set_velocity':
        this.controlled(cast, a).rigid.setLinvel(limitMagnitude(vector(b), MAX_SPEED), true)
        return
      case 'query_sphere':
        return querySphere(this.bodies.values(), vector(a, 128), scalar(b, '查询半径', 0, 128), cast.owned)
      case 'raycast':
        return raycast(this.bodies.values(), vector(a, 128), vector(b), scalar(c, '射线长度', 0, 256))
      case 'set_color':
        this.controlled(cast, a).color = tint(b)
        return
      case 'set_gravity':
        this.controlled(cast, a).rigid.setGravityScale(scalar(b, '重力倍率', -8, 8), true)
        return
      case 'emit_particles':
      case 'emit_light': {
        const position = vector(a, 128), color = tint(b)
        const strength = name === 'emit_light' ? scalar(c, '光强', 0, 32) : particles(c)
        if (strength > 0) {
          this.reserveEffect()
          this.emit(cast, { type: name === 'emit_light' ? 'light' : 'particles', position, color, strength })
        }
        return
      }
      case 'attach_constraint':
        this.constraints.attach(cast.id, this.controlled(cast, a), this.controlled(cast, b, 'anchor'),
          scalar(c, '绳长', 0.05, 64))
        return
      case 'orbit':
        this.constraints.orbit(cast.id, this.controlled(cast, a), this.controlled(cast, b, 'anchor'),
          scalar(c, '轨道半径', 0.05, 32), scalar(d, '角速度', -16, 16))
        return
    }
  }

  private limitSpeed(body: Body) {
    const v = body.rigid.linvel()
    if (!(Math.hypot(v.x, v.y, v.z) <= MAX_SPEED)) {
      body.rigid.setLinvel(limitMagnitude(v, MAX_SPEED), true)
    }
  }

  step(): WorldFrame {
    this.assertOpen()
    const tick = ++this.tick
    for (const body of this.bodies.values()) {
      if (body.dynamic) body.incoming = copy(body.rigid.linvel())
      if (body.role === 'moving') {
        const { x, y, z } = body.start
        const next = this.field ? vec3(x + 2 * Math.sin(tick * DT * 0.9), y, z) : movingTarget(tick * DT)
        body.rigid.setNextKinematicTranslation(next)
        body.incoming = vec3((next.x - body.position.x) / DT, 0, 0)
      }
    }
    this.constraints.drive()
    // Stop can cancel a cast before this point. Bound the combined force once per body.
    for (const cast of this.casts.values()) {
      for (const [body, f] of cast.forces) {
        const sum = this.netForces.get(body)
        this.netForces.set(body, sum ? vec3(sum.x + f.x, sum.y + f.y, sum.z + f.z) : f)
      }
      cast.forces.clear()
    }
    for (const [body, force] of this.netForces) body.rigid.addForce(limitMagnitude(force, MAX_FORCE), true)
    this.physics.step(this.queue)
    // Rapier user forces persist until reset. A spell force lasts exactly dt.
    for (const body of this.netForces.keys()) body.rigid.resetForces(false)
    this.netForces.clear()
    const { collisions, impacts, droppedCollisions } = collectContacts(this.physics, this.queue, this.colliders)
    for (const body of this.bodies.values()) {
      if (body.role === 'moving' || body.dynamic) body.position = copy(body.rigid.translation())
      if (!body.dynamic) continue
      this.limitSpeed(body)
      const { x, y, z } = body.position
      if (!Number.isFinite(x + y + z)) throw new RangeError('物理位置超出有限数范围')
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 96) {
        // No invisible walls at the platform edge. Keep persistent props
        // recoverable if a spell sends them beyond the simulation volume.
        if (body.role === 'summoned') {
          this.removeSummon(body)
        } else {
          this.constraints.remove(body)
          body.rigid.setTranslation(body.start, true)
          body.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
          body.rigid.setLinvel(vec3(0, 0, 0), true)
          body.rigid.setAngvel(vec3(0, 0, 0), true)
          body.position = copy(body.rigid.translation())
          this.physics.propagateModifiedBodyPositionsToColliders()
        }
      }
    }
    for (const cast of this.casts.values()) {
      if (cast.finishing) this.releaseCast(cast)
    }
    this.last = {
      tick, bodies: this.snapshotBodies(), effects: this.effects.concat(impacts),
      collisions, droppedCollisions,
    }
    this.effects = []
    return this.last
  }

  private releaseCast(cast: Cast) {
    this.constraints.clear(cast.id)
    for (const body of cast.owned) this.removeSummon(body)
    cast.forces.clear()
    cast.finishing = false
    if (this.field) this.casts.delete(cast.id)
  }

  private cancel(cast: Cast) {
    this.releaseCast(cast)
    if (!this.field) {
      this.effects = []
      this.queue.clear()
      this.last = { tick: this.tick, bodies: this.snapshotBodies(), effects: [], collisions: [] }
      return
    }
    // Preserve the previous step's collisions. Other VMs may still consume them.
    const keep = (effect: WorldEffect) => this.effectOwners.get(effect) !== cast
    this.effects = this.effects.filter(keep)
    this.last = {
      ...this.last, bodies: this.last.bodies.filter(body => body.castId !== cast.id),
      effects: this.last.effects.filter(keep),
    }
  }

  private free() {
    this.constraints.clear()
    for (const cast of this.casts.values()) {
      cast.owned.clear()
      cast.forces.clear()
    }
    this.casts.clear()
    this.summoned.clear()
    this.netForces.clear()
    this.colliders.clear()
    this.bodies.clear()
    this.effects = []
    this.queue.free()
    this.physics.free()
  }

  reset() {
    this.assertOpen()
    this.free()
    this.initialize()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.free()
    this.last = { tick: 0, bodies: [], effects: [], collisions: [] }
  }
}

// The workbench keeps its one reusable HostAPI across VM restarts and resets.
class Laboratory extends MagicWorld implements Simulation {
  private crystal!: EntityHandle
  private host = this.prepare()

  private prepare() {
    const focus = this.frame.bodies.find(body => body.role === 'focus')!
    this.crystal = focus.handle
    return this.openCast({
      id: 0, origin: vec3(0, 1.4, 4), aim: focus.position, caster: () => vec3(0, 0, 4), ground: false,
    })
  }

  get focus() { return this.crystal }
  isAlive(entity: EntityHandle) { return this.host.isAlive(entity) }
  call(name: HostName, args: readonly Value[]) { return this.host.call(name, args) }
  finishCast() { this.host.finishCast!() }
  clearCast() { this.host.clearCast() }
  reset() {
    super.reset()
    this.host = this.prepare()
  }
}
