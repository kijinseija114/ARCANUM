import { EnergyLedger, rigidJ, solverJ } from './energy'
import RAPIER from '@dimforge/rapier3d-compat'
import { WATER_LATENT_VAPOR_J_KG } from '../contracts/materials'
import { BUILTINS } from '../contracts/builtins'
import { DEFAULT_BUDGET } from '../contracts/runtime'
import { vec3 } from '../contracts/values'
import type { EntityHandle, Value, Vec3 } from '../contracts/values'
import { chargeAmount, JOULES_PER_MP, MAX_CHARGE, MAX_STROKE, type MaterialCommand, type HostAPI, type HostName, type MeteredAction,
  type SceneBody, type Simulation, type WorldEffect, type WorldFrame } from '../contracts/world'
import { DT, FIELD_CAPACITY_J, isField, MAX_FORCE, speedLimit, SCENE, canControl, checkSpawnDensity, enableCharacterContact,
  movingTarget, sceneRole, snapshot, spawn } from './arena'
import type { Body } from './arena'
import { Constraints } from './constraints'
import { afterImpulse, cool, drag, kinetic, minus, norm, plus, scale } from './dynamics'
import { flight } from './flight'
import { airFraction } from './buoyancy'
import { collectContacts, sweepTerrain } from './contacts'
import { CHARACTER_HEIGHT, copyFieldOptions, type FieldCastContext, type FieldCharacter, type FieldOptions,
  type FieldWorld } from './field'
import { copy, handle, limitMagnitude, particles, scalar, shape, tint, vector } from './guards'
import { hit, MagicLedger, motion, pressure, vent } from './magic'
import { querySphere, raycast } from './queries'
import { conductSensible, conductionPort, equilibrate, phase, stockFuel, substance, vaporFraction } from './enthalpy'
import { clearPath, creation, emptyMatter, impactMeter, thermalStep } from './thermal'
import { ATM, FRESH_O2, Atmosphere, type Chamber, type Failure } from './atmosphere'
import { Hydrology } from './hydrology'
import { Basin, columnTemp, solidIce, type Outflow } from './basin'
import { Vessel } from './vessel'
import { GroundOil } from './ground-oil'
export type { VesselSpec } from './vessel'
export type { BasinSpec } from './basin-spec'
export type { FuelPoolSpec } from './fuel'
import { applyBodyHeat, applyWaterHeat, waterState } from './water-heat'
import { AMBER } from './fuel'
import { Rooms } from './rooms'
import type { Panel, Box } from './enclosure'
import { resetStress, stressStep } from './stress'

export type { ChamberSpec, FieldCastContext, FieldCharacter, FieldOptions, FieldWorld } from './field'

const ARITY = new Map(BUILTINS.filter(b => b.kind === 'host').map(b => [b.name, b.params.length]))
const MAX_EFFECTS = 1024
const MAX_BODIES = DEFAULT_BUDGET.entities
let initialization: Promise<void> | undefined
let nextGeneration = 1

function characterCenter(character: FieldCharacter) {
  const p = vector(character.feet(), 96)
  // Match Rapier's precision so standing still gives zero relative velocity.
  return vec3(Math.fround(p.x), Math.fround(p.y + CHARACTER_HEIGHT / 2), Math.fround(p.z))
}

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
  forces: Map<Body, { force: Vec3; paidJ: number }>
  ledger: MagicLedger
  finishing: boolean
}

class MagicWorld implements FieldWorld {
  private physics!: RAPIER.World
  private queue!: RAPIER.EventQueue
  private constraints!: Constraints
  private readonly bodies = new Map<number, Body>()
  private readonly colliders = new Map<number, Body>()
  private readonly casts = new Map<number, Cast>()
  private readonly walls: Body[] = []
  private readonly panels = new Map<Chamber, Body[]>()
  private gas!: Atmosphere
  private rooms!: Rooms
  private readonly boundaries = new Map<Panel, Body>()
  private readonly solids = new Map<Box, Body>()
  private barriers: Box[] = []
  private water!: Hydrology
  private basins: Basin[] = []
  private vessels: Vessel[] = []
  private groundOil!:GroundOil
  private readonly debris = new Set<Body>()
  private readonly shards = new Map<Body, Set<Body>>()
  private materialStats = emptyMatter()
  private readonly summoned = new Map<Body, Cast>()
  private avatar?: Body & { character: FieldCharacter }
  private readonly awaitingExit = new Set<Body>()
  private readonly effectOwners = new WeakMap<WorldEffect, Cast>()
  private wind = vec3(0, 0, 0)
  private rain = 0
  private snow = 0
  private energy!: EnergyLedger
  private ledger!: MagicLedger
  private effects: WorldEffect[] = []
  private last!: WorldFrame
  private serial = 0
  private hiddenId = 0
  private generation = 0
  private tick = 0
  private disposed = false

  constructor(private readonly field?: FieldOptions) {
    this.initialize()
  }

  get frame() { return this.last }
  get matter() { return { ...this.materialStats } }
  get entityCount() { return this.summoned.size }
  get magic() { return this.ledger.snapshot() }

  setWind(velocity: Vec3) {
    this.assertOpen()
    this.wind = vector(velocity, 40)
  }

  setPrecipitation(rain: number, snow: number) {
    this.assertOpen()
    const r = scalar(rain, '雨量', 0, 1)
    const s = scalar(snow, '雪量', 0, 1)
    this.rain = r
    this.snow = s
  }

  private initialize() {
    this.materialStats = emptyMatter()
    this.rooms = new Rooms(this.field?.obstacles ?? [],this.field?.basins)
    this.gas = new Atmosphere(this.field?.chambers, this.rooms, this.field?.fuelPools)
    this.water = new Hydrology(this.field)
    this.generation = nextGeneration++
    this.serial = 0
    this.hiddenId = 0
    this.tick = 0
    this.ledger = new MagicLedger()
    this.energy = new EnergyLedger()
    this.physics = new RAPIER.World(vec3(0, -9.81, 0))
    this.physics.timestep = DT
    this.physics.maxCcdSubsteps = 2
    this.queue = new RAPIER.EventQueue(true)
    this.constraints = new Constraints(this.physics)
    this.basins = (this.field?.basins ?? []).map(spec => new Basin(spec,this.physics,this.rooms,this.field))
    this.groundOil=new GroundOil(this.field,this.basins)
    for(const b of this.basins) {
      const dst=b.spec.pipe?.target
      if(dst!==undefined) b.target=this.basins[dst]
    }
    this.vessels=(this.field?.vessels ?? []).map(spec=>new Vessel(spec,this.physics))
    if (this.field) {
      const { elevation } = this.field
      this.add('floor', 'Stone', vec3(0, elevation ? 0 : -0.4, 0), { halfX: 45, halfZ: 45, height: 0.8, elevation })
      for (const o of this.field.obstacles) {
        const base = o.base ?? 0
        const body = this.add('obstacle', 'Stone', vec3(o.x, (o.height + base) / 2, o.z),
          { ...o, height: o.height - base })
        this.solids.set(o, body)
        const panel = this.rooms.index.get(o)
        if (panel) this.boundaries.set(panel, body)
      }
      this.syncPanels()
      for (const cell of this.gas.cells) this.installShell(cell)
      for (const spec of this.field.props) {
        const body = this.add(spec.role, spec.shape, spec.position, undefined, undefined, spec)
        if (spec.material) body.material = spec.material
        if(spec.packing) body.packing=spec.packing
        body.heat = spec.heatJ ?? 0
        body.fuelJ = stockFuel(body.material, body.thermalMass)
        resetStress(body)
        if (spec.color) body.color = spec.color
      }
    } else {
      for (const spec of SCENE) this.add(...spec)
    }
    this.gas.displace(this.basins,undefined,this.bodies.values())
    this.last = { tick: 0, bodies: this.snapshotBodies(), effects: [], collisions: [], magic: this.magic, matter: this.matter,
      wind: copy(this.wind), water: [], chambers: this.gas.snapshot(), ...this.rooms.snapshot(), ...this.liquidFrames() }
    this.audit()
  }

  private audit() {
    this.last.energy=this.energy.read(this.last,this.bodies.values(),this.gas,this.rooms,this.basins)
  }

  private liquidFrames() {
    const groundOil=this.groundOil.snapshot()
    return {
      ...(groundOil.length ? {groundOil} : {}),
      ...(this.vessels.length ? {vessels:this.vessels.map(v=>v.snapshot())} : {}),
      ...(this.basins.length ? { basins:this.basins.map(b=>b.snapshot()) } : {}),
      ...(this.field?.fuelPools?.length ? { fuelPools:this.gas.fuel.snapshot() } : {}),
    }
  }

  private basinAt(point:Vec3) { return this.basins.find(b=>b.at(point)) }
  private cargoAt(point:Vec3) {
    for(const v of this.vessels) {
      const c=v.cellAt(point)
      if(c) return c
    }
  }
  private oilAt(p:Vec3) {
    const oil=this.cargoAt(p)?.oil
    return oil?.kg ? oil : this.groundOil.at(p) ?? this.basinAt(p)?.oil.at(p)
  }

  private syncPanels() {
    this.rooms.connect()
    this.walls.length = 0
    this.barriers = []
    for (const [box, body] of this.solids) {
      const solid = !this.rooms.index.get(box)?.passable
      body.collider.setEnabled(solid)
      if (solid) { this.walls.push(body); this.barriers.push(box) }
    }
  }

  private reachablePanel(cast: Cast, point: Vec3) {
    const panel = this.rooms.panelAt(point)
    if (!panel || panel.box.hidden) throw new Error('请指向可操作的建筑构件')
    const target = this.boundaries.get(panel)
    if (!clearPath(this.walls.filter(w => w !== target), cast.origin, point, 24)) throw new Error('构件被遮挡或超过 24 m')
    return panel
  }

  operatePanel(point: Vec3) {
    this.assertOpen()
    const p = this.rooms.panelAt(point)
    if (!this.avatar || !p || (p.part !== 'door' && p.part !== 'window')) return false
    const hand = plus(this.avatar.position, vec3(0, .45, 0))
    if (p.distance(hand) > 2.3 || !clearPath(this.walls.filter(w => w !== this.boundaries.get(p)), hand, point, 3.5)) return false
    return this.swing(p, !p.open)
  }

  canVent(point:Vec3) {
    const p=this.rooms.panelAt(point)
    return !!p && this.rooms.canDrive(p)
  }

  planTip(point:Vec3,axis:Vec3,strength:number) {
    const vessel=this.vessels.find(v=>v.contains(point))
    return vessel?.planTip(vector(axis,25),scalar(strength,'倾转力度',0,1))
  }

  canSwing(point:Vec3) {
    const p=this.rooms.panelAt(point)
    return !!p && (p.part==='door' || p.part==='window') && this.canMovePanel(p,!p.open)
  }

  private canMovePanel(p:Panel,open:boolean) {
    if (p.broken || p.open === open) return false
    if (!open) {
      if (this.avatar && p.distance(this.avatar.position) < .319) return false
      for (const b of this.bodies.values()) {
        if (b.dynamic && !b.flowing && !isField(b.shape) && p.distance(b.position) < b.size - .002) return false
      }
    }
    return true
  }

  private swing(p: Panel, open: boolean) {
    if(!this.canMovePanel(p,open)) return false
    p.open = open
    this.syncPanels()
    return true
  }

  private breakPanel(p: Panel) {
    if (p.broken || p.box.hidden) return
    p.broken = true
    p.integrity = 0
    this.materialStats.fractures++
    const body = this.boundaries.get(p)!
    this.constraints.remove(body)
    this.effects.push({ type: 'fracture', position: copy(p.center), strength: 1, color: body.color,
      radius: Math.max(p.half.x, p.half.y, p.half.z) })
    this.syncPanels()
  }

  private strain(p: Panel, joules: number) {
    if (p.passable || p.box.hidden) return
    p.integrity = Math.max(0, p.integrity - joules / p.resistance)
    if (p.integrity <= 1e-9) this.breakPanel(p)
  }

  private installShell(cell: Chamber) {
    const { center: c, half: h } = cell.spec
    const walls: Body[] = []
    const plate = (x: number, y: number, z: number, halfX: number, halfY: number, halfZ: number) =>
      walls.push(this.add('obstacle', 'Stone', vec3(c.x + x, c.y + y, c.z + z), { halfX, halfZ, height: 2 * halfY }))
    const d = .012
    for (const side of [-1, 1]) {
      plate(side * (h.x + d), 0, 0, d, h.y, h.z)
      plate(0, 0, side * (h.z + d), h.x, h.y, d)
      plate(0, side * (h.y + d), 0, h.x, d, h.z)
    }
    this.panels.set(cell, walls)
  }

  private rupture({ cell, availableJ }: Failure) {
    const { center, half } = cell.spec
    for (const wall of this.panels.get(cell) ?? []) this.removeBody(wall)
    this.panels.delete(cell)
    // The escaping gas also does work on exposed neighbors. Sum intercepted
    // solid angles first, so even crowded scenes cannot multiply the work.
    const walls = this.walls.concat(...this.panels.values())
    const exposed: { target: Body; weight: number }[] = []
    let total = 0
    for (const target of this.bodies.values()) {
      if ((!target.dynamic && !target.character) || target.liquid || isField(target.shape)) continue
      const d = norm(minus(target.position, center))
      const reach = 4 * Math.max(half.x, half.y, half.z) + target.size
      if (d > reach || !clearPath(walls, center, target.position, reach)) continue
      const weight = Math.min(1, (target.size / Math.max(.01, d)) ** 2 * .25)
      total += weight
      exposed.push({ target, weight })
    }
    let work = 0
    for (const { target, weight } of exposed) {
      const gain=pressure(target, center, .35 * availableJ * weight / Math.max(1, total))
      if(target.character)this.energy.characterWorkJ+=gain
      work+=gain
    }
    // A detached cap carries a bounded fraction of the expansion work.
    // Its reaction goes to the anchored shell. It can hit and break props.
    const site = plus(center, vec3(0, half.y + .04, 0))
    const lid = this.add('debris', 'Metal', site, undefined,
      { size: Math.min(.27, half.x, half.z), mass: .65, material: 'Metal', conjured: false })
    lid.halfHeight = lid.solidHalfHeight = .035
    lid.collider.setHalfExtents({ x: lid.size, y: lid.halfHeight, z: lid.size })
    lid.collider.setMass(lid.mass)
    lid.rigid.recomputeMassPropertiesFromColliders()
    this.debris.add(lid)
    this.energy.transportJ+=rigidJ(lid)
    const speed = Math.min(28, Math.sqrt(2 * .18 * availableJ / lid.mass))
    lid.rigid.setLinvel(vec3(0, speed, 0), true)
    work += kinetic(lid.mass, lid.rigid.linvel())
    this.materialStats.gasWorkJ += work
    this.materialStats.ambientJ -= work
  }

  private add(...spec: typeof SCENE[number]) {
    // Keep the ground at 0 and internal colliders out of the scene's ID sequence.
    const id = spec[0] === 'obstacle' || spec[0] === 'character' ? --this.hiddenId : this.serial++
    const entity: EntityHandle = Object.freeze({ kind: 'Entity', id, generation: this.generation })
    const body = spawn(this.physics, entity, ...spec)
    this.bodies.set(entity.id, body)
    this.colliders.set(body.collider.handle, body)
    return body
  }

  private removeBody(body: Body) {
    this.constraints.remove(body)
    this.water.forget(body)
    this.debris.delete(body)
    this.awaitingExit.delete(body)
    this.bodies.delete(body.handle.id)
    this.colliders.delete(body.collider.handle)
    this.physics.removeRigidBody(body.rigid)
  }

  private removeSummon(body: Body, exhausted = false) {
    const children = this.shards.get(body)
    if (children) {
      this.shards.delete(body)
      if (!exhausted) for (const piece of children) if (this.summoned.has(piece)) this.removeSummon(piece)
    }
    const cast = this.summoned.get(body)!
    this.energy.transportJ-=rigidJ(body)
    if(body.flowing) for(const p of this.water.water) if(p.source.id===body.handle.id)
      this.energy.transportJ-=kinetic(p.kg,p.velocity)+p.kg*9.81*p.position.y
    if (body.shape !== 'Plasma') this.materialStats.removedHeatJ += body.heat
    this.materialStats.fuelStockJ += body.fuelJ
    this.materialStats.fuelReturnedJ += body.fuelJ
    cast.ledger.energy('dissipatedJ', body.shape === 'Plasma' ? body.heat : body.charge * JOULES_PER_MP)
    cast.forces.delete(body)
    cast.owned.delete(body)
    this.summoned.delete(body)
    this.removeBody(body)
  }

  private snapshotBodies(): SceneBody[] {
    const result: SceneBody[] = []
    for (const body of this.bodies.values()) {
      if (!sceneRole(body.role)) continue
      const item = snapshot(body)
      if (body.conjured) {
        const cast = this.summoned.get(body)!
        cast.ledger.observe(item.momentum!)
        if (this.field) item.castId = cast.id
      }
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
    if (body.spent) throw new Error('等离子体已经消散')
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

  detachCharacter() {
    this.assertOpen()
    if (!this.avatar) return
    for (const cast of [...this.casts.values()]) this.cancel(cast)
    this.energy.radiationJ+=this.avatar.heat
    this.removeBody(this.avatar)
    this.avatar = undefined
    this.awaitingExit.clear()
  }

  attachCharacter(character: FieldCharacter) {
    this.assertOpen()
    if (!this.field || this.avatar) throw new Error('当前世界无法再加入角色')
    if (character.massKg !== undefined) scalar(character.massKg, '角色质量', 1, 10000)
    const body = this.add('character', 'Stone', characterCenter(character))
    this.avatar = Object.assign(body, { character })
    for (const summon of this.summoned.keys()) this.prepareCharacterContact(summon)
  }

  private prepareCharacterContact(body: Body) {
    const actor = this.avatar
    if (actor && !enableCharacterContact(body, actor, characterCenter(actor.character))) {
      this.awaitingExit.add(body)
    }
  }

  previewFlight(target:EntityHandle,impulse:Vec3) {
    if(!this.valid(target))return
    const body=this.bodies.get(target.id)!
    if(!body.dynamic || body.spent || body.flowing || body.verticalGuide)return
    return flight(this.physics,body,impulse,p=>this.rooms.sample(p,this.wind).velocity,p=>{
      const basin=this.basinAt(p),c=basin?.at(p)
      if(basin && c?.kg)return c.level+.083*c.iceM+basin.oil.depthAt(p)
    })
  }

  canTouch(origin:Vec3,point:Vec3,panel=false) {
    if(panel) {
      const p=this.rooms.panelAt(point)
      return !!p && !p.box.hidden && clearPath(this.walls.filter(w=>w!==this.boundaries.get(p)),origin,point,24)
    }
    return clearPath(this.walls.concat(...this.panels.values()),origin,point,24)
  }

  openCast(context: FieldCastContext): HostAPI {
    this.assertOpen()
    const { id, origin, aim, caster, ground } = context
    if (!Number.isSafeInteger(id) || this.casts.has(id)) throw new Error('施法编号无效或已占用')
    if (typeof caster !== 'function' || typeof ground !== 'boolean') throw new TypeError('施法上下文无效')
    if (context.stroke && (!Array.isArray(context.stroke) || context.stroke.length > MAX_STROKE))
      throw new RangeError('笔迹采样过多')
    const stroke = context.stroke?.map(({point,mana}) => {
      if (!Number.isSafeInteger(mana) || mana < 1 || mana > 32768) throw new RangeError('笔迹法力无效')
      return {point:vector(point,96),mana}
    })
    const cast: Cast = {
      id, origin: vector(origin), aim: vector(aim), caster, ground, stroke,
      strokeImpulse:context.strokeImpulse && vector(context.strokeImpulse,128),
      owned: new Set(), forces: new Map(), ledger: new MagicLedger(this.ledger), finishing: false,
    }
    this.casts.set(id, cast)
    // A reused display ID never revives an old host, even after a reset.
    const active = () => this.casts.get(id) === cast && (!this.field || !cast.finishing)
    const world = this
    const assertActive = () => {
      this.assertOpen()
      if (!active()) throw new Error('施法句柄已失效')
    }
    return {
      get entityCount() { return cast.owned.size },
      get magic() { return cast.ledger.snapshot() },
      get matter() { return world.matter },
      quoteMatter: (name, args) => {
        assertActive()
        return this.matterCommand(cast, name, args, false).mana
      },
      upkeepMana: () => { assertActive(); return this.constraints.upkeep(cast.id) },
      isAlive: entity => active() && this.valid(entity),
      quoteMana: (name, entity, input) => {
        assertActive()
        return this.metered(cast, name, entity, input, false)
      },
      call: (name, args) => {
        assertActive()
        return this.invoke(cast, name, args)
      },
      clearCast: () => { if (active()) this.cancel(cast) },
      finishCast: () => { if (active()) cast.finishing = true },
    }
  }

  private react(cast: Cast, body: Body, impulse: Vec3) {
    const support = cast.ground || isField(body.shape)
    const opposite = scale(impulse, -1)
    cast.ledger.react(support, opposite)
    if (!support) this.avatar?.character.impulse?.(opposite)
  }

  private waterAt(point: Vec3) {
    let nearest, best = Infinity
    for (const p of this.water.water) {
      const v = minus(point,p.position)
      const r2 = v.x*v.x + v.z*v.z, d2 = r2 + v.y*v.y
      if (p.kg > 0 && r2 <= p.radius ** 2 && Math.abs(v.y) <= p.depth/2 + .002 && d2 < best) {
        best = d2
        nearest = p
      }
    }
    return nearest
  }

  // All cold spells have a hot side. Even a fully frozen target rejects
  // compressor work, and a finite room can run out of thermal headroom.
  private pump(point:Vec3, available:number, mana:number, commit:boolean, subtract:(j:number)=>void) {
    const sink = this.gas.at(point)
    const hot = Math.max(293.15,sink?.temperature ?? 293.15)
    const cop = Math.min(4,.5*263.15/(hot-263.15))
    const work = mana*JOULES_PER_MP
    const moved = Math.max(0,Math.min(available,work*cop))
    const rejected = moved+work
    if(sink && sink.temperature+rejected/sink.capacity>3000) throw new Error('冷端上方气体无法吸收废热')
    if(commit) {
      subtract(moved)
      const stats=this.materialStats
      if(sink) sink.sensible+=rejected
      else stats.ambientJ+=rejected
      stats.extractedJ=(stats.extractedJ??0)+moved
      stats.coolingWorkJ=(stats.coolingWorkJ??0)+work
    }
    return {mana,moved}
  }

  private matterCommand(cast: Cast, name: MaterialCommand, args: readonly Value[], commit: boolean): {mana:number;moved:number;impulse?:Vec3} {
    if (name === 'summon') {
      const kind = shape(args[0]), site = vector(args[1], 64)
      const price = creation(kind, site.y)
      if (price.fuelImportedJ > this.materialStats.fuelStockJ) throw new RangeError('木料储量不足，请先回收未燃尽的木箱')
      if (commit) {
        this.materialStats.fuelStockJ -= price.fuelImportedJ
        const keys = Object.keys(price) as (keyof typeof price)[]
        for (const k of keys) this.materialStats[k] += price[k]
      }
      return { mana: price.creationMana, moved: 0 }
    }
    const amount = args.at(-1)
    if (typeof amount !== 'bigint' || amount < 1n || amount > (name === 'transfer_heat'||name==='conduct_water'||name==='conduct_fuel' ? 4096n : 32768n)) {
      throw new RangeError(name === 'breach' ? '无效破坏操作费用' : '无效热操作费用')
    }
    const mana = Number(amount)
    if(name==='push_air') {
      const p=vector(args[0],96),request=vector(args[1],128)
      const panel=this.rooms.panelAt(p)
      if(!panel || !panel.passable || panel.box.hidden || !this.canTouch(cast.origin,p,true))
        return {mana,moved:0,impulse:vec3(0,0,0)}
      const blast=this.rooms.drive(panel,request,mana*JOULES_PER_MP,
        j=>cast.ground?0:this.recoilWork(j),this.materialStats,commit)
      if(commit && blast.work>0) {
        const kick=scale(blast.impulse,-1)
        cast.ledger.react(cast.ground,kick)
        if(!cast.ground) this.avatar?.character.impulse?.(kick)
        cast.ledger.energy('workJ',blast.work)
        cast.ledger.energy('recoilJ',blast.recoil)
      }
      return {mana,moved:blast.work,impulse:blast.impulse}
    }
    if (name === 'heat_air' || name === 'heat_water' || name === 'heat_fuel' || name === 'chill_water' ||
        name === 'chill_fuel' || name === 'push_water') {
      const point = vector(args[0],96), moved = mana * JOULES_PER_MP
      const walls = this.walls.concat(...this.panels.values())
      if (!clearPath(walls, cast.origin, point, 24)) throw new Error('传热位置被遮挡或超过 24 m')
      const basin = this.basinAt(point)
      const cargo=this.cargoAt(point)
      const column = cargo?.kg ? cargo : basin?.wet(point)
      if (name === 'push_water') {
        if(!basin?.wet(point)) throw new Error('请瞄准连续水面')
        const push = basin.push(point,vector(args[1],128),moved,j=>cast.ground ? 0 : this.recoilWork(j),commit)
        if(commit) {
          this.energy.driveWorkJ+=push.work
          const kick=scale(push.impulse,-1)
          cast.ledger.react(cast.ground,kick)
          if(!cast.ground) this.avatar?.character.impulse?.(kick)
          cast.ledger.energy('workJ',push.work)
          cast.ledger.energy('recoilJ',push.recoil)
        }
        return {mana,moved:push.work,impulse:push.impulse}
      }
      if (name === 'heat_fuel' || name === 'chill_fuel') {
        const pool = this.oilAt(point) ?? this.gas.fuel.at(point)
        if (!pool) throw new Error('请选择可见的燃液')
        if(name==='chill_fuel') return this.pump(point,(pool.temperatureC+40)*pool.kg*AMBER.cp,mana,commit,
          j=>{pool.energy-=j})
        pool.heat(moved,commit)
      } else if (name === 'chill_water') {
        if(column) return this.pump('level' in column ? vec3(column.x,column.level+.01,column.z) : point,
          column.heatJ,mana,commit,j=>{column.heatJ-=j})
        const p=this.waterAt(point)
        if(!p || !clearPath(walls,cast.origin,p.position,24)) throw new Error('这里没有可见的水')
        const source=this.controlled(cast,p.source)
        return this.pump(p.position,waterState(p).heat,mana,commit,j=>applyWaterHeat(source,p,-j))
      } else if (name === 'heat_air') {
        const c = this.cargoAt(point)?.pocket.gas ?? this.gas.at(point)
        if (!c) throw new Error('请选择有限的空气单元')
        if (c.temperature + moved/c.capacity > 3000) throw new Error('空气单元热量超出求解范围')
        if (commit) c.sensible += moved
      } else {
        if (column) {
          if(commit) column.heatJ+=moved
        } else {
          const p = this.waterAt(point)
          if (!p || !clearPath(walls,cast.origin,p.position,24)) throw new Error('没有可见的水团')
          const source = this.controlled(cast,p.source)
          if (commit) applyWaterHeat(source,p,moved)
        }
      }
      if (commit) this.materialStats.heatingJ += moved
      return { mana, moved }
    }
    if (name === 'breach') {
      const p = this.reachablePanel(cast, vector(args[0], 96))
      if (p.passable) throw new Error('不能向空洞做功')
      const moved = mana * JOULES_PER_MP
      if (commit) {
        this.materialStats.breachJ = (this.materialStats.breachJ ?? 0) + moved
        this.strain(p, moved)
      }
      return { mana, moved }
    }
    const receiver = (arg: Value) => {
      const b = this.controlled(cast, arg, 'anchor')
      if (!substance(b.material) || b.role === 'obstacle' || b.role === 'floor') throw new Error('该实体不支持材料热操作')
      return b
    }
    const a = receiver(args[0])
    if (name==='conduct_water' || name==='conduct_fuel') {
      const point=vector(args[1],96),limit=mana*256
      // A line to the upper surface clears the low stone lip of a canal.
      // Do not route the link through a floor, closed door or high parapet.
      const contact=conductionPort(a)
      if(a.flowing || !this.canTouch(cast.origin,a.position) || !this.canTouch(cast.origin,point) ||
        !clearPath(this.walls.concat(...this.panels.values()),contact,point,8))
        throw new Error('传热两端需要相互可见，间距不超过 8 m')
      let moved:number
      if(name==='conduct_fuel') {
        const film=this.oilAt(point)??this.gas.fuel.at(point)
        if(!film?.kg) throw new Error('请选择可见的燃液')
        moved=conductSensible(a,film.temperatureC,film.kg*AMBER.cp,limit,-40,400)
        if(commit) film.energy+=moved
      } else {
        const cargo=this.cargoAt(point)
        const column=cargo?.kg?cargo:this.basinAt(point)?.wet(point)
        const parcel=column?undefined:this.waterAt(point)
        if(!column && !parcel?.kg) throw new Error('这里没有可见的水')
        const source=parcel && this.controlled(cast,parcel.source)
        const sample=column?{material:'Ice' as const,thermalMass:column.kg,heat:column.heatJ,
          boilingC:(cargo?.pocket.gas??this.gas.at(point))?.boilingC??100}:waterState(parcel!)
        moved=phase(a).temperatureC>=phase(sample).temperatureC ?
          equilibrate(a,sample,limit):-equilibrate(sample,a,Math.max(0,Math.min(limit,sample.heat)))
        if(commit) {
          if(column) column.heatJ+=moved
          else applyWaterHeat(source!,parcel!,moved)
        }
      }
      if(commit) {
        applyBodyHeat(a,this.water.water,-moved)
        this.materialStats.transferJ+=Math.abs(moved)
      }
      return {mana,moved}
    }
    if (name === 'heat' || name === 'chill') {
      if (!clearPath(this.walls, cast.origin, a.position, 24)) throw new Error('加热目标被遮挡或超过 24 m')
      if(name==='chill') return this.pump(a.position,a.heat,mana,commit,j=>applyBodyHeat(a,this.water.water,-j))
      const moved = mana * JOULES_PER_MP
      if (commit) {
        applyBodyHeat(a, this.water.water, moved)
        this.materialStats.heatingJ += moved
      }
      return { mana, moved }
    }
    const b = receiver(args[1])
    const moved = a !== b && clearPath(this.walls, a.position, b.position, 8)
      ? equilibrate(a, b, mana * 256) : 0
    if (commit) {
      applyBodyHeat(a, this.water.water, -moved)
      applyBodyHeat(b, this.water.water, moved)
      this.materialStats.transferJ += moved
    }
    return { mana, moved }
  }

  private recoilWork(impulse: Vec3) {
    const actor = this.avatar?.character
    if (!actor?.impulse || !actor.massKg) return 0
    const v = actor.velocity?.() ?? vec3(0, 0, 0)
    return Math.max(0, kinetic(actor.massKg, minus(v, scale(impulse, 1 / actor.massKg))) - kinetic(actor.massKg, v))
  }

  // Quote the combined force, including other live casts. After drag and
  // controllers run, the same calculation is repeated at the actual velocity.
  private forcePlan(body: Body, edit?: { cast: Cast; force: Vec3 }) {
    const group = []
    let total = vec3(0, 0, 0), sum = 0, paidJ = 0
    for (const cast of this.casts.values()) {
      const pending = cast.forces.get(body)
      const requested = cast === edit?.cast ? edit.force : pending?.force
      if (!requested) continue
      const force = limitMagnitude(requested, MAX_FORCE)
      total = plus(total, force)
      sum += norm(force)
      paidJ += pending?.paidJ ?? 0
      group.push({ cast, force })
    }
    const dt = DT * MAX_FORCE / Math.max(MAX_FORCE, norm(total))
    const before = body.rigid.linvel()
    const intended = scale(total, dt)
    const delta = minus(afterImpulse(body, before, intended), before)
    const residual = minus(scale(delta, body.mass), intended)
    let hand = vec3(0, 0, 0)
    const parts = group.map(({ cast, force }) => {
      const weight = sum ? norm(force) / sum : 0
      const impulse = plus(scale(force, dt), scale(residual, weight))
      if (!cast.ground && !isField(body.shape)) hand = plus(hand, impulse)
      return { cast, weight, impulse }
    })
    const cost = (fraction: number) => {
      const next = plus(before, scale(delta, fraction))
      const work = Math.max(0, kinetic(body.mass, next) - kinetic(body.mass, before))
      const recoil = this.recoilWork(scale(hand, fraction))
      return { next, work, recoil, joules: work + recoil }
    }
    return { parts, cost, paidJ }
  }

  private metered(cast: Cast, name: MeteredAction, entity: Value, input: Value, commit: boolean) {
    if (name === 'charge') {
      const body = this.resolve(entity)
      if (!cast.owned.has(body)) throw new Error('只能为本次施法召唤的实体注能')
      if (body.spent) throw new Error('等离子体已经消散')
      const mana = chargeAmount(input)
      if (body.charge + mana > MAX_CHARGE) throw new RangeError(`单个召唤物储量最多 ${MAX_CHARGE} MP`)
      if (commit) {
        body.charge += mana
        if (body.shape === 'Plasma') body.heat += mana * JOULES_PER_MP
        cast.ledger.charge(mana)
      }
      return mana
    }
    const body = this.controlled(cast, entity)
    const pending = cast.forces.get(body)
    const { command, base, momentum, velocity, control } = motion(body, name, vector(input), pending?.force)
    let work, recoil = 0
    if (name === 'apply_force') {
      const plan = this.forcePlan(body, { cast, force: command })
      work = plan.cost(1).joules - plan.paidJ
    } else {
      const v = body.rigid.linvel()
      if (!cast.ground && !isField(body.shape)) recoil = this.recoilWork(scale(minus(velocity, v), body.mass))
      work = Math.max(0, kinetic(body.mass, velocity) - kinetic(body.mass, v)) + recoil
    }
    const mana = Math.max(control, Math.ceil(Math.fround((work - body.fieldReserveJ) / JOULES_PER_MP)))
    if (name === 'apply_impulse') this.reserveEffect()
    if (!commit) return mana
    if (name === 'apply_force') {
      cast.forces.set(body, { force: command, paidJ: (pending?.paidJ ?? 0) + mana * JOULES_PER_MP })
    } else {
      body.fieldReserveJ = Math.max(0, body.fieldReserveJ - Math.max(0, work - mana * JOULES_PER_MP))
      const before = body.rigid.linvel()
      body.rigid.setLinvel(velocity, true)
      const after = body.rigid.linvel()
      this.react(cast, body, scale(minus(after, before), body.mass))
      cast.ledger.energy('recoilJ', recoil)
      this.energy.driveWorkJ+=kinetic(body.mass,after)-kinetic(body.mass,before)
      cast.ledger.energy('workJ', kinetic(body.mass, after) - kinetic(body.mass, before))
      if (name === 'apply_impulse') this.emit(cast, {
        type: 'impulse', position: copy(body.position), color: body.color,
        strength: Math.hypot(command.x, command.y, command.z),
      })
    }
    if (body.role === 'summoned') {
      body.motionPaid += control
      body.motionCredit += control - base
      cast.ledger.observe(momentum, Math.max(0, control - base))
    }
    return mana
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
      case 'stroke_impulse':
        return cast.strokeImpulse?copy(cast.strokeImpulse):vec3(0,0,0)
      case 'stroke_size':
        return BigInt(cast.stroke?.length??0)
      case 'stroke_point':
      case 'stroke_mana': {
        if(typeof a!=='bigint' || a<0n || a>=BigInt(cast.stroke?.length??0)) throw new RangeError('笔迹序号越界')
        const sample=cast.stroke![Number(a)]
        return name==='stroke_point' ? copy(sample.point) : BigInt(sample.mana)
      }
      case 'caster_position':
        return vector(cast.caster())
      case 'ground_cast':
        return cast.ground
      case 'is_alive':
        return this.valid(handle(a))
      case 'is_dynamic': {
        const entity = handle(a)
        const body = this.bodies.get(entity.id)
        return this.valid(entity) && !!body?.dynamic && !body.spent && canControl(body, cast.owned)
      }
      case 'position_of':
        return copy(this.resolve(a).position)
      case 'velocity_of':
        return copy(this.resolve(a).rigid.linvel())
      case 'mass_of':
        return this.resolve(a).mass
      case 'heat_of':
        return this.resolve(a).heat
      case 'creation_cost':
        return BigInt(creation(shape(a), vector(b, 64).y).creationMana)
      case 'heat':
        this.matterCommand(cast, name, args, true)
        return
      case 'conduct_water':
      case 'conduct_fuel':
      case 'transfer_heat':
        return this.matterCommand(cast, name, args, true).moved
      case 'temperature_of':
        return phase(this.resolve(a)).temperatureC
      case 'melt_of':
        return phase(this.resolve(a)).meltFraction
      case 'vapor_of':
        return vaporFraction(this.resolve(a))
      case 'fuel_stock':
        return this.materialStats.fuelStockJ
      case 'heat_capacity_of':
        return phase(this.resolve(a)).capacity
      case 'integrity_of':
        return this.resolve(a).integrity
      case 'fuel_of':
        return this.resolve(a).fuelJ
      case 'is_burning':
        return this.resolve(a).burning
      case 'vent': {
        const body = this.controlled(cast, a)
        this.reserveEffect()
        const prior=kinetic(body.mass,body.rigid.linvel())
        const thrust = vent(body, vector(b), this.gas.flowAt(body.position, this.wind), cast.ledger)
        this.energy.ventWorkJ+=kinetic(body.mass,body.rigid.linvel())-prior
        if (thrust) this.emit(cast, { type: 'impulse', position: copy(body.position), color: body.color, strength: thrust })
        return thrust
      }
      case 'kinetic_of': {
        const body = this.resolve(a)
        return kinetic(body.mass, body.rigid.linvel())
      }
      case 'wind_velocity':
        return copy(this.gas.flowAt(cast.origin, this.wind))
      case 'air_velocity_at':
        return copy(this.gas.flowAt(vector(a, 96), this.wind))
      case 'air_temp_at':
      case 'boiling_at':
      case 'oxygen_at':
      case 'steam_at': {
        const p=vector(a,96), air=this.cargoAt(p)?.pocket.gas ?? this.gas.at(p)
        if(name==='air_temp_at') return (air?.temperature??293.15)-273.15
        if(name==='boiling_at') return air?.boilingC??100
        if(name==='oxygen_at') return air?.oxygen??FRESH_O2
        return air?.steam??0
      }

      case 'sealed_at': {
        const point = vector(a, 96), vessel = this.gas.vessel(point)
        for(const shell of this.vessels) {
          const c=shell.cellAt(point)
          if(c) return !shell.opening || !c.pocket.openings
        }
        return vessel ? vessel.valve === 0 : this.rooms.at(point)?.sealed ?? false
      }
      case 'opening_at':
        return this.rooms.panelAt(vector(a, 96))?.passable ?? false
      case 'set_open': {
        const p = this.reachablePanel(cast, vector(a, 96))
        if (typeof b !== 'boolean' || (p.part !== 'door' && p.part !== 'window')) throw new Error('只能开关门窗')
        this.swing(p, b)
        return
      }
      case 'breach':
        this.matterCommand(cast, name, args, true)
        return
      case 'push_air':
      case 'push_water':
        return this.matterCommand(cast,name,args,true).impulse!
      case 'chill':
      case 'chill_fuel':
      case 'chill_water':
        return this.matterCommand(cast, name, args, true).moved
      case 'heat_fuel':
      case 'heat_water':
      case 'heat_air':
        this.matterCommand(cast, name, args, true)
        return
      case 'displaced_of':
        return this.resolve(a).displacedM3 ?? 0
      case 'buoyancy_of':
        return this.resolve(a).buoyancyN ?? 0
      case 'panel_load_at':
      case 'panel_bend_at': {
        const panel=this.rooms.panelAt(vector(a,96))
        return (name==='panel_load_at'?panel?.loadN:panel?.bendNm) ?? 0
      }
      case 'level_at':
      case 'ice_at':
      case 'ice_stress_at':
      case 'spilled_at': {
        const point=vector(a,96)
        const basin=this.basinAt(point), column=basin?.at(point)
        if (name==='spilled_at') return basin?.spilledKg ?? 0
        if (!column || !column.kg) return 0
        return name==='level_at' ? column.level : name==='ice_at' ? solidIce(column) : column.stressPa
      }
      case 'fuel_at': {
        const p=vector(a,96)
        return (this.oilAt(p) ?? this.gas.fuel.at(p))?.kg ?? 0
      }
      case 'oil_burning_at': return this.oilAt(vector(a,96))?.burning ?? false
      case 'energy_total': return this.last.energy?.totalJ??0
      case 'energy_error': return this.last.energy?.errorJ??0
      case 'pockets_at': {
        const p=vector(a,96)
        return BigInt(this.vessels.find(v=>v.contains(p))?.pocketCount??0)
      }
      case 'vessel_flame_at': return (this.cargoAt(vector(a,96))?.pocket.gas.gasBurnJ??0)>0
      case 'floe_angular_at':
      case 'floe_breaks_at':
      case 'floe_spin_at': {
        const p=vector(a,96)
        if(name==='floe_angular_at')return this.basinAt(p)?.floeAt(p)?.angularVelocity??vec3(0,0,0)
        if(name==='floe_breaks_at')return BigInt(this.basinAt(p)?.floeBreaks??0)
        return this.basinAt(p)?.spin(p) ?? 0
      }
      case 'vessel_pressure_at': return this.cargoAt(vector(a,96))?.pocket.gas.pressure ?? 0
      case 'vessel_ice_at':
      case 'vessel_oil_at':
      case 'lid_at':
      case 'set_lid':
      case 'vessel_mass_at':
      case 'vessel_spill_at':
      case 'tip_vessel': {
        const p=vector(a,96), vessel=this.vessels.find(v=>v.contains(p))
        if(name==='vessel_ice_at') return vessel?.iceKg??0
        if(name==='vessel_oil_at') return vessel?.oilKg??0
        if(name==='lid_at') return vessel?.opening??0
        if(name==='set_lid') {
          if(!cast.ground || !vessel || !clearPath(this.walls.concat(...this.panels.values()),cast.origin,p,24))
            throw new Error('开盖需要地阵和可见的动态容器')
          vessel.setLid(scalar(b,'开盖比例',0,1))
          return
        }
        if(name==='vessel_mass_at') return vessel?.kg??0
        if(name==='vessel_spill_at') return vessel?.spill??0
        if(!cast.ground || !vessel || !clearPath(this.walls,cast.origin,p,24))
          throw new Error('倾转需要地阵和可见的动态容器')
        const work=vessel.tip(vector(b,25))
        this.materialStats.tippingJ=(this.materialStats.tippingJ??0)+work
        return
      }
      case 'oil_at':
      case 'ice_load_at':
      case 'gas_volume_at':
      case 'water_velocity_at':
      case 'surge_at':
      case 'gate_at':
      case 'set_gate': {
        const p=vector(a,96), basin=this.basinAt(p)
        if(name==='oil_at') return this.cargoAt(p)?.oil.depth ?? this.groundOil.at(p)?.depth ?? basin?.oil.depthAt(p) ?? 0
        if(name==='ice_load_at') return basin?.at(p)?.loadN ?? 0
        if(name==='gas_volume_at') return this.cargoAt(p)?.pocket.gas.volume ?? this.gas.at(p)?.volume ?? 0
        if(name==='water_velocity_at') return basin?.current(p) ?? vec3(0,0,0)
        if(name==='surge_at') return basin?.pipe?.surgePa ?? 0
        if(name==='gate_at') return basin?.pipe?.opening ?? 0
        if(!basin?.pipe || Math.abs(p.y-basin.bed)>basin.spec.rimM+.15 || !clearPath(this.walls,cast.origin,p,24))
          throw new Error('请选择可见的带排水阀水槽')
        basin.pipe.opening=scalar(b,'排水阀开度',0,1)
        return
      }
      case 'fuel_vapor_at': {
        const p=vector(a,96), cell=this.cargoAt(p)?.pocket.gas??this.gas.at(p)
        return cell ? cell.fuelVaporKg/cell.volume : 0
      }
      case 'water_temp_at': {
        const point = vector(a,96)
        const cargo=this.cargoAt(point)
        if(cargo?.kg) return cargo.temperatureC
        const column=this.basinAt(point)?.wet(point)
        if (column) return columnTemp(column)
        return this.waterAt(point)?.temperatureC ?? (this.gas.at(point)?.temperature ?? 293.15) - 273.15
      }
      case 'gas_fuel_at':
      case 'smoke_at': {
        const p=vector(a,96), cell=this.cargoAt(p)?.pocket.gas??this.gas.at(p)
        return cell ? (name === 'smoke_at' ? cell.smokeKg : cell.gasFuelJ) / cell.volume : 0
      }
      case 'water_at': {
        const point=vector(a,96), basin=this.basinAt(point)
        const cargo=this.cargoAt(point)
        if(cargo) return Math.max(0,cargo.kg-cargo.ice)/(1000*cargo.dx**2)
        const c=basin?.wet(point)
        return basin && c ? Math.max(0,c.level-c.bedY-.917*c.iceM) : this.water.depthAt(point)
      }
      case 'stress_of':
        return this.resolve(a).stressPa
      case 'pressure_at':
        { const point = vector(a,96)
          const basin=this.basinAt(point)
          const cell=this.cargoAt(point)
          if(cell) return cell.pocket.gas.pressure
          return (this.gas.at(point)?.pressure ?? ATM) + (basin?.pressure(point) ?? 0) + (basin?.pipe?.pressure(point) ?? 0)
        }

      case 'valve_at':
        return this.gas.vessel(vector(a, 96))?.valve ?? 1
      case 'set_valve': {
        const cell = this.gas.vessel(vector(a, 96))
        const opening = scalar(b, '阀门开度', 0, 1)
        if (cell && clearPath(this.walls, cast.origin, cell.spec.center, 24)) cell.valve = opening
        return
      }
      case 'drag_of':
        return drag(this.resolve(a), this.gas.flowAt(this.resolve(a).position, this.wind)).force
      case 'momentum_of': {
        const { rigid, mass } = this.resolve(a)
        const v = rigid.linvel()
        return vec3(mass * v.x, mass * v.y, mass * v.z)
      }
      case 'charge_of':
        return BigInt(this.resolve(a).charge)
      case 'damage_of':
        return this.resolve(a).damage
      case 'summon': {
        if (this.entityCount >= MAX_BODIES) throw new Error(`召唤实体数量已达上限 ${MAX_BODIES}`)
        this.reserveEffect()
        const kind = shape(a), site = vector(b, 64)
        checkSpawnDensity(this.summoned.keys(), kind, site)
        this.matterCommand(cast, name, args, false)
        const body = this.add('summoned', kind, site)
        this.energy.transportJ+=rigidJ(body)
        this.matterCommand(cast, name, args, true)
        cast.owned.add(body)
        this.summoned.set(body, cast)
        this.prepareCharacterContact(body)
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
      case 'apply_force':
      case 'charge':
      case 'apply_impulse':
      case 'set_velocity':
        this.metered(cast, name, a, b, true)
        return
      case 'query_sphere':
        return querySphere(this.bodies.values(), vector(a, 128), scalar(b, '查询半径', 0, 128), cast.owned)
      case 'raycast':
        return raycast(this.bodies.values(), vector(a, 128), vector(b), scalar(c, '射线长度', 0, 256))
      case 'set_color':
        this.controlled(cast, a).color = tint(b)
        return
      case 'set_gravity': {
        const body = this.controlled(cast, a)
        if (body.shape === 'Plasma') throw new Error('等离子体遵循自然重力，请用 apply_force 施力')
        this.constraints.setGravity(cast.id, body, scalar(b, '重力倍率', -8, 8))
        return
      }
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
        if (this.controlled(cast, a).shape === 'Plasma') throw new Error('等离子体不能绑定轨道，请用 apply_force 施力')
        this.constraints.orbit(cast.id, this.controlled(cast, a), this.controlled(cast, b, 'anchor'),
          scalar(c, '轨道半径', 0.05, 32), scalar(d, '角速度', -16, 16))
        return
    }
  }

  private limitSpeed(body: Body) {
    const v = body.rigid.linvel()
    if (!(norm(v) <= speedLimit(body))) {
      body.rigid.setLinvel(limitMagnitude(v, speedLimit(body)), true)
      if(!body.flowing) this.energy.numericalLossJ+=kinetic(body.mass,v)-kinetic(body.mass,body.rigid.linvel())
    }
  }

  private fracture(body: Body) {
    const { size, mass, heat, fuelJ, position, shape, material, conjured } = body
    this.constraints.remove(body)
    this.materialStats.fractures++
    body.fragment = true
    if (body.verticalGuide) {
      body.verticalGuide=false
      body.rigid.setEnabledTranslations(true,true,true,true)
    }
    this.effects.push({ type: 'fracture', position, color: body.color, strength: mass })
    // At the global cap retain a single broken parcel. Never delete mass or
    // overflow an active VM's entity budget to obtain extra visual pieces.
    if (this.debris.size + 7 > 96 || (conjured && this.entityCount + 7 > MAX_BODIES)) return
    const owner = this.summoned.get(body)
    const children = new Set<Body>()
    if (owner) this.shards.set(body, children)
    const box = shape === 'Cube'
    const r = size * (box ? .489 : .30)
    const h = box ? body.halfHeight * .489 : r
    const rot = body.rigid.rotation()
    const velocity = body.rigid.linvel()
    const spin = body.rigid.angvel()
    const offset = size * (box ? .5 : .32)
    const yOffset = box ? body.halfHeight * .5 : offset
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? offset : -offset, y = i & 2 ? yOffset : -yOffset, z = i & 4 ? offset : -offset
      const u = 2 * (rot.y * z - rot.z * y), v = 2 * (rot.z * x - rot.x * z), w = 2 * (rot.x * y - rot.y * x)
      const d = vec3(x + rot.w * u + rot.y * w - rot.z * v, y + rot.w * v + rot.z * u - rot.x * w,
        z + rot.w * w + rot.x * v - rot.y * u)
      const at = plus(position, d)
      const piece = i === 0 ? body : this.add('debris', shape, at, undefined,
        { size: r, mass: mass / 8, material, conjured })
      if (i) {
        this.debris.add(piece)
        if (owner) {
          this.summoned.set(piece, owner)
          owner.owned.add(piece)
          children.add(piece)
        }
      }
      piece.mass = piece.thermalMass = mass / 8
      piece.heat = heat / 8
      piece.fuelJ = fuelJ / 8
      piece.burning = body.burning
      piece.color = body.color
      piece.size = r
      piece.halfHeight = h
      piece.position = at
      piece.rigid.setTranslation(at, true)
      piece.rigid.setRotation(rot, true)
      piece.collider.setShape(box ? new RAPIER.Cuboid(r, h, r) : new RAPIER.Ball(r))
      piece.collider.setMass(piece.mass)
      piece.rigid.recomputeMassPropertiesFromColliders()
      // Paired offsets cancel the orbital impulses without a random kick.
      piece.rigid.setLinvel(plus(velocity, vec3(spin.y * d.z - spin.z * d.y,
        spin.z * d.x - spin.x * d.z, spin.x * d.y - spin.y * d.x)), true)
      piece.rigid.setAngvel(spin, true)
      if (i && owner) this.prepareCharacterContact(piece)
    }
    this.physics.propagateModifiedBodyPositionsToColliders()
  }

  private integrateForces() {
    const bodies = new Set<Body>()
    for (const cast of this.casts.values()) {
      for (const body of cast.forces.keys()) bodies.add(body)
    }
    for (const body of bodies) {
      const { parts, cost, paidJ } = this.forcePlan(body)
      let fraction = 1
      const available = paidJ + body.fieldReserveJ
      if (cost(1).joules > available + 1e-6) {
        // Positive kinetic gains are convex along the requested impulse.
        // Scale both endpoints together so their momenta still cancel.
        let lo = 0, hi = 1
        for (let i = 0; i < 24; i++) {
          const mid = (lo + hi) / 2
          if (cost(mid).joules <= available) lo = mid
          else hi = mid
        }
        fraction = lo
      }
      const { next, work, recoil } = cost(fraction)
      this.energy.driveWorkJ+=kinetic(body.mass,next)-kinetic(body.mass,body.rigid.linvel())
      body.fieldReserveJ = Math.max(0, body.fieldReserveJ - Math.max(0, work - paidJ))
      body.rigid.setLinvel(next, true)
      const handheld = parts.reduce((n, p) => n + (p.cast.ground ? 0 : norm(p.impulse)), 0)
      for (const { cast, weight, impulse } of parts) {
        this.react(cast, body, scale(impulse, fraction))
        cast.ledger.energy('workJ', weight * work)
        if (!cast.ground && handheld) cast.ledger.energy('recoilJ', recoil * norm(impulse) / handheld)
      }
    }
    for (const cast of this.casts.values()) cast.forces.clear()
  }

  step(): WorldFrame {
    this.assertOpen()
    const tick = ++this.tick
    const actor = this.avatar
    if (actor) {
      const next = characterCenter(actor.character)
      const p = actor.position
      actor.rigid.setNextKinematicTranslation(next)
      actor.incoming = vec3((next.x - p.x) / DT, (next.y - p.y) / DT, (next.z - p.z) / DT)
    }
    for (const [body, cast] of this.summoned) {
      body.age++
      if (body.shape === 'Plasma' && (body.spent || body.age > 120)) {
        this.emit(cast, { type: 'destroy', position: copy(body.position), color: body.color, strength: body.size })
        this.removeSummon(body)
      } else if (body.shape === 'Plasma') {
        // Radiative loss in open air leaves the simulation. In a finite
        // volume let the local gas receive the same energy exactly once.
        const q = cool(body)
        const cell = this.gas.at(body.position)
        const accepted = cell ? Math.max(0,Math.min(q,(3000-cell.temperature)*cell.capacity)) : 0
        if (cell) cell.sensible += accepted
        cast.ledger.energy('deliveredJ', accepted)
        cast.ledger.energy('dissipatedJ', q-accepted)
      }
    }
    for(const b of this.bodies.values()){
      if(!b.dynamic || b.flowing || isField(b.shape) || b.material==='Plasma')continue
      const c=this.basinAt(b.position)?.at(b.position)
      b.airFraction=airFraction(b,c?.kg && b.position.y>=c.bedY?c.level:undefined)
    }
    this.groundOil.step(this.water.water,this.bodies,this.gas,this.barriers,this.materialStats)
    thermalStep(this.bodies.values(), this.walls, this.wind, this.effects, this.materialStats,
      this.gas, this.water.water, this.rain, this.snow)
    for (const b of this.bodies.values()) {
      if (b.material !== 'Ice' || !b.liquid) continue
      if (this.gas.evaporate(b, this.materialStats, this.effects, this.water.water)) {
        if (b.conjured) this.removeSummon(b, true)
        else {
          for (const cast of this.casts.values()) cast.forces.delete(b)
          this.removeBody(b)
        }
      }
    }
    for (const basin of this.basins) basin.prepare(this.gas,this.materialStats,this.bodies.values())
    this.gas.displace(this.basins,this.materialStats,this.bodies.values())
    this.gas.react(this.bodies.values(), this.materialStats, this.effects)
    this.materialStats.gasJ = 0
    this.materialStats.vaporJ = 0
    for (const cell of this.gas.cells) {
      const failure = cell.step(this.materialStats, this.effects)
      if (failure) this.rupture(failure)
      this.materialStats.gasJ += cell.heat
      this.materialStats.vaporJ += cell.steam * WATER_LATENT_VAPOR_J_KG
    }
    this.rooms.step(this.wind, this.materialStats, p => this.breakPanel(p),
      this.basins.length ? p=>this.basinAt(p)?.pressure(p) ?? 0 : undefined,
      this.basins.length ? p=>this.basinAt(p)?.pipe?.pressure(p) ?? 0 : undefined,
      this.basins.length ? p=>this.basinAt(p)?.pressureColumn(p) : undefined)
    this.water.prepare(this.bodies.values())
    for (const body of this.bodies.values()) {
      const owner = this.summoned.get(body)
      if (!owner || body.shape !== 'Plasma') this.energy.radiationJ+=cool(body)
      if (body.dynamic && !body.flowing) {
        const { velocity, source } = this.gas.vessel(body.position)
          ? { velocity: vec3(0,0,0), source: undefined } : this.rooms.sample(body.position, this.wind)
        const budget = source ? Math.min(source.work, .01 * source.capacity * source.temperature) : Infinity
        const beforeDrag=kinetic(body.mass,body.rigid.linvel())
        const air = drag(body, velocity, true, budget)
        this.energy.airWorkJ+=kinetic(body.mass,body.rigid.linvel())-beforeDrag-(source?air.gain:0)
        if (source && air.gain > 0) {
          source.work = Math.max(0, source.work - air.gain)
          source.sensible -= air.gain
          this.materialStats.gasJ -= air.gain
          this.materialStats.gasWorkJ += air.gain
        }
        if (!isField(body.shape)) owner?.ledger.energy('dragJ', air.loss)
      }
      if (body.dynamic) body.incoming = copy(body.rigid.linvel())
      if (body.role === 'moving') {
        const { x, y, z } = body.start
        const next = this.field ? vec3(x + 2 * Math.sin(tick * DT * 0.9), y, z) : movingTarget(tick * DT)
        body.rigid.setNextKinematicTranslation(next)
        body.incoming = vec3((next.x - body.position.x) / DT, 0, 0)
      }
    }
    const fieldWork = new Map<Body, number>()
    const impactBefore=this.materialStats.impactJ
    let solverLoss=0
    const gravityDrive = new Map<Body, Vec3>()
    this.constraints.drive((owner, body, impulse, mana, mode) => {
      const cast = this.casts.get(owner)!
      const before = body.rigid.linvel()
      // A floating field shares its 1 MP live upkeep between both drives.
      const field = isField(body.shape) && body.role === 'summoned'
      const power = field ? fieldWork.get(body) ?? JOULES_PER_MP : mana * JOULES_PER_MP
      const limit = kinetic(body.mass, before) + power
      const desired = afterImpulse(body, before, impulse)
      const next = limitMagnitude(desired, Math.sqrt(2 * limit / body.mass))
      if (mode === 'gravity') gravityDrive.set(body, minus(next, before))
      else this.energy.driveWorkJ+=kinetic(body.mass,next)-kinetic(body.mass,before)
      body.rigid.setLinvel(next, true)
      const work = Math.max(0, kinetic(body.mass, next) - kinetic(body.mass, before))
      if (field) fieldWork.set(body, Math.max(0, power - work))
      cast.ledger.energy('workJ', work)
      cast.ledger.react(true, scale(minus(before, next), body.mass))
    })
    this.integrateForces()
    // Upkeep is first charged on the step after creation. Only unused drive
    // energy can recharge a field. No braking or negative work is refunded.
    for (const body of this.summoned.keys()) if (isField(body.shape) && body.age > 1) {
      body.fieldReserveJ = Math.min(FIELD_CAPACITY_J, body.fieldReserveJ + (fieldWork.get(body) ?? JOULES_PER_MP))
    }
    // Authorization and recoil use the same capped impulse as other drives.
    // Integrate its acceleration over Rapier's substeps alongside gravity.
    // A whole-step velocity kick causes upward drift even at zero net force.
    try {
      for (const [body, dv] of gravityDrive) {
        const rigid = body.rigid
        rigid.setLinvel(minus(rigid.linvel(), dv), true)
        rigid.addForce(scale(dv, rigid.mass() / DT), true)
        if (body.flowing) this.water.driveGravity(body, scale(dv, 1 / DT))
      }
      for (const body of this.bodies.values()) if (body.dynamic) {
        // Rapier locks constrain impulses but explicit velocity changes
        // (including spell commands) must also respect the guide axis.
        const v=body.rigid.linvel()
        if (body.verticalGuide && (v.x || v.z)) body.rigid.setLinvel(vec3(0,v.y,0),true)
        body.incoming = copy(body.rigid.linvel())
      }
      const beforeSolve=solverJ(this.bodies.values(),this.vessels)
      this.physics.step(this.queue)
      if (this.field?.elevation) sweepTerrain(this.physics,this.bodies.get(0)!,this.bodies.values())
      let weightWork=0
      for(const [b,dv] of gravityDrive) if(!b.flowing)
        weightWork+=b.mass*dv.y*(b.rigid.translation().y-b.position.y)/DT
      this.energy.driveWorkJ+=weightWork
      solverLoss=beforeSolve+weightWork-solverJ(this.bodies.values(),this.vessels)
      const walker=actor?.character
      const foot=walker && this.basins.length ? {...walker.feet(),massKg:walker.massKg??65,
        speed:Math.hypot(actor?.incoming?.x??0,actor?.incoming?.z??0),...walker.footfall?.()} : undefined
      for (const basin of this.basins) basin.resolve(this.bodies.values(),this.materialStats,
        foot && basin.at(foot) ? foot : undefined)
    } finally {
      for (const body of gravityDrive.keys()) body.rigid.resetForces(false)
    }

    if (actor) for (const body of this.awaitingExit) {
      if (enableCharacterContact(body, actor)) this.awaitingExit.delete(body)
    }
    const { collisions, impacts, droppedCollisions } = collectContacts(this.physics, this.queue, this.colliders,
      (source, target, event) => {
        const cast = this.summoned.get(source)!
        const blast = hit(source, target, event, this.bodies.values(), cast.ledger,
          joules=>{this.energy.characterWorkJ+=joules})
        if (blast) {
          if (this.field) blast.castId = cast.id
          this.emit(cast, blast)
        }
      }, impactMeter(this.materialStats, (body, joules) => {
        for (const [panel, wall] of this.boundaries) if (wall === body) this.strain(panel, joules)
      }))
    for (const body of this.bodies.values()) {
      if (body.role === 'moving' || body === actor || body.dynamic) body.position = copy(body.rigid.translation())
      if (!body.dynamic) continue
      this.limitSpeed(body)
      const { x, y, z } = body.position
      if (!Number.isFinite(x + y + z)) throw new RangeError('物理位置超出有限数范围')
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 96) {
        // No invisible walls at the platform edge. Keep persistent props
        // recoverable if a spell sends them beyond the simulation volume.
        if (body.conjured) {
          this.removeSummon(body)
        } else {
          this.constraints.remove(body)
          const previousJ=rigidJ(body)
          body.rigid.setTranslation(body.start, true)
          body.rigid.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
          body.rigid.setLinvel(vec3(0, 0, 0), true)
          body.rigid.setAngvel(vec3(0, 0, 0), true)
          this.energy.transportJ+=rigidJ(body)-previousJ
          body.position = copy(body.rigid.translation())
          this.physics.propagateModifiedBodyPositionsToColliders()
        }
      }
    }
    // Only mechanical loss left after measured impact heating leaves the
    // control volume. Solver gains remain visible in the closure error.
    for(const basin of this.basins) solverLoss-=basin.refundJ
    this.energy.solverLossJ+=Math.max(0,solverLoss-(this.materialStats.impactJ-impactBefore))
    stressStep(this.bodies.values())
    for (const body of this.bodies.values()) {
      if (body.dynamic && !body.fragment && body.integrity <= 0 && !body.liquid) this.fracture(body)
    }
    for (const cast of this.casts.values()) {
      if (cast.finishing) this.releaseCast(cast)
    }
    const chambers = this.gas.snapshot()
    this.water.advance(this.bodies, chambers, this.barriers, p => this.gas.flowAt(p, this.wind))
    if (this.basins.length || this.vessels.length) this.advanceBasins()
    if(this.vessels.length) {
      // A moving vent may exchange with a room after the gas solver.
      this.materialStats.gasJ=this.materialStats.vaporJ=0
      for(const group of [this.gas.cells,this.rooms.cells]) for(const cell of group) {
        this.materialStats.gasJ+=cell.heat
        this.materialStats.vaporJ+=cell.steam*WATER_LATENT_VAPOR_J_KG
      }
    }
    if (this.water.water.length) this.physics.propagateModifiedBodyPositionsToColliders()
    this.last = {
      tick, bodies: this.snapshotBodies(), effects: this.effects.concat(impacts),
      chambers:this.vessels.length?this.gas.snapshot():chambers,
      water: this.water.snapshot(), ...this.rooms.snapshot(), ...this.liquidFrames(),
      collisions, droppedCollisions, magic: this.magic, matter: this.matter, wind: copy(this.wind),
    }
    this.effects = []
    this.audit()
    return this.last
  }

  private advanceBasins() {
    // Persistent meltwater transfers ownership once a parcel reaches the
    // surface. Conjured sources stay separate so cancellation cannot create
    // permanent mass or withdraw another cast's water.
    const changed=new Set<Body>()
    this.water.water=this.water.water.filter(p=>{
      const b=this.bodies.get(p.source.id)
      if (!b || b.conjured || !(this.vessels.some(v=>v.capture(p)) || this.basinAt(p.position)?.capture(p))) return true
      changed.add(b)
      return false
    })
    for (const b of changed) {
      const left=this.water.water.filter(p=>p.source.id===b.handle.id)
      if (!left.length) {
        for (const cast of this.casts.values()) cast.forces.delete(b)
        this.removeBody(b)
      } else {
        b.thermalMass=b.mass=left.reduce((s,p)=>s+p.kg,0)
        b.heat=left.reduce((s,p)=>s+p.heatJ!,0)
        b.collider.setMass(b.mass)
        b.rigid.recomputeMassPropertiesFromColliders()
      }
    }
    const release:Outflow=(point,velocity,kg,heat,floe)=>{
      if (this.debris.size>=96) return false
      const body=this.add('debris','Ice',point,undefined,{
        mass:kg,size:floe?floe.radius*Math.sqrt(.75):Math.cbrt(kg/1000)/2,material:'Ice',conjured:false})
      this.debris.add(body)
      body.heat=heat
      body.liquid=!floe
      if(floe) {
        body.solidHalfHeight=body.halfHeight=kg/(917*8*body.size**2)
        body.collider.setHalfExtents({x:body.size,y:body.halfHeight,z:body.size})
        body.collider.setMass(kg)
        body.rigid.recomputeMassPropertiesFromColliders()
        body.measuredHull=true
        const half=(floe.yaw??0)*.5
        body.rigid.setRotation(floe.rotation??{x:0,y:Math.sin(half),z:0,w:Math.cos(half)},true)
        body.rigid.setAngvel(floe.angularVelocity??vec3(0,floe.spin??0,0),true)
      }
      body.rigid.setLinvel(velocity,true)
      return true
    }
    for(const v of this.vessels) v.advance(release,this.materialStats,
      (p,u,kg,heat,burning)=>this.groundOil.release(p,u,kg,heat,burning),this.gas,this.effects)
    for(const basin of this.basins) if(basin.pipe) basin.drainPipe(release,this.gas)
    for(const basin of this.basins)
      this.energy.characterWorkJ-=basin.advance(this.bodies.values(),this.materialStats,release,this.avatar?.character)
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
      this.last = { tick: this.tick, bodies: this.snapshotBodies(), effects: [], collisions: [], magic: this.magic, matter: this.matter,
        water: this.water.snapshot(), chambers: this.gas.snapshot(), wind: copy(this.wind) }
      this.audit()
      return
    }
    // Preserve the previous step's collisions. Other VMs may still consume them.
    const keep = (effect: WorldEffect) => this.effectOwners.get(effect) !== cast
    this.effects = this.effects.filter(keep)
    this.last = {
      ...this.last, magic: this.magic, matter: this.matter, bodies: this.last.bodies.filter(body => body.castId !== cast.id),
      water: this.water.snapshot(), chambers: this.gas.snapshot(), ...this.rooms.snapshot(), ...this.liquidFrames(),
      effects: this.last.effects.filter(keep),
    }
    this.audit()
  }

  private free() {
    this.constraints.clear()
    for (const cast of this.casts.values()) {
      cast.owned.clear()
      cast.forces.clear()
    }
    this.casts.clear()
    this.summoned.clear()
    this.debris.clear()
    this.shards.clear()
    this.walls.length = 0
    this.panels.clear()
    this.boundaries.clear()
    this.solids.clear()
    this.avatar = undefined
    this.awaitingExit.clear()
    this.colliders.clear()
    this.bodies.clear()
    this.effects = []
    this.queue.free()
    this.physics.free()
  }

  reset() {
    this.assertOpen()
    const character = this.avatar?.character
    this.free()
    this.initialize()
    if (character) this.attachCharacter(character)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.free()
    this.ledger = new MagicLedger()
    this.energy = new EnergyLedger()
    this.materialStats = emptyMatter()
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
  quoteMatter(name: MaterialCommand, args: readonly Value[]) { return this.host.quoteMatter!(name, args) }
  upkeepMana() { return this.host.upkeepMana!() }
  isAlive(entity: EntityHandle) { return this.host.isAlive(entity) }
  quoteMana(name: MeteredAction, entity: EntityHandle, input: Value) { return this.host.quoteMana!(name, entity, input) }
  call(name: HostName, args: readonly Value[]) { return this.host.call(name, args) }
  finishCast() { this.host.finishCast!() }
  clearCast() { this.host.clearCast() }
  reset() {
    super.reset()
    this.host = this.prepare()
  }
}
