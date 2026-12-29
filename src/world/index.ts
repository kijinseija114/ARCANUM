import { clearsTerrain } from '../contracts/outdoors'
import { SoilBlocked } from './earth'
import {Facade,type Street,type Shutter} from './facade'
import { Outdoors } from './outdoors'
import { EnergyLedger, rigidJ, solverJ } from './energy'
import RAPIER from '@dimforge/rapier3d-compat'
import { WATER_LATENT_VAPOR_J_KG } from '../contracts/materials'
import { BUILTINS } from '../contracts/builtins'
import { DEFAULT_BUDGET } from '../contracts/runtime'
import { vec3 } from '../contracts/values'
import type { EntityHandle, Value, Vec3 } from '../contracts/values'
import { chargeAmount, JOULES_PER_MP, MAX_CHARGE, MAX_STROKE, type MaterialCommand, type HostAPI, type HostName, type MeteredAction,
  type HeatExhaust, type SceneBody, type Simulation, type WorldEffect, type WorldFrame } from '../contracts/world'
import { DT, FIELD_CAPACITY_J, isField, MAX_FORCE, speedLimit, SCENE, canControl, checkSpawnDensity, enableCharacterContact,
  comparePosition, movingTarget, sceneRole, snapshot, spawn } from './arena'
import type { Body } from './arena'
import { Constraints } from './constraints'
import { afterImpulse, cool, drag, kinetic, minus, norm, plus, scale } from './dynamics'
import { flight } from './flight'
import { airContact } from './buoyancy'
import { collectContacts, sweepTerrain } from './contacts'
import { sweptContacts, meet, impactSteps, type Intercept } from './swept-contact'
import { CHARACTER_HEIGHT, copyFieldOptions, type FieldCastContext, type FieldCharacter, type FieldOptions,
  type FieldWorld } from './field'
import { copy, handle, limitMagnitude, particles, scalar, shape, tint, vector } from './guards'
import { hit, MagicLedger, motion, pressure, vent } from './magic'
import { querySphere, raycast } from './queries'
import { conductSensible, conductionPort, equilibrate, phase, stockFuel, substance, vaporFraction } from './enthalpy'
import { clearPath, creation, emptyMatter, impactMeter, thermalStep } from './thermal'
import { ATM, Atmosphere, type Chamber, type Failure } from './atmosphere'
import { exhaustAt } from './heat-exhaust'
import { Hydrology } from './hydrology'
import { Basin, columnTemp, solidIce, type Outflow } from './basin'
import { Vessel } from './vessel'
import { GroundOil } from './ground-oil'
import { freight, ReceivingBank } from './freight'
export type { VesselSpec } from './vessel'
export type { BasinSpec } from './basin-spec'
export type { FuelPoolSpec } from './fuel'
import { applyBodyHeat, applyWaterHeat, waterState } from './water-heat'
import { riverWork } from './river-pressure'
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

// A crossing is synchronous once Rapier is ready. Importing the district
// definitions does not instantiate their worlds or unlock the atlas.
export async function prepareFieldFactory(){
  await (initialization ??= RAPIER.init())
  return (options:FieldOptions):FieldWorld=>new MagicWorld(copyFieldOptions(options))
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
  // Props, summons and the traveller participate in the ordinary matter
  // solvers. Architectural members have their own mass and thermal model,
  // but remain visible to raycasts, contact routing and blast occlusion.
  private readonly samples = new Map<number, Body>()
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
  private outdoors?:Outdoors
  street?:Street
  get facade(){return this.rooms.facade}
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
  private heatLinks?: {from:Vec3;to:Vec3;joules:number}[]
  private heatExhaust?:HeatExhaust[]
  onRebuilt?:FieldWorld['onRebuilt']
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
  get frontier(){return this.outdoors?.grid.frontier}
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
    // Cleared explicitly once per tick. An impact at the first contact
    // substep must survive until collectContacts drains the whole tick.
    this.queue = new RAPIER.EventQueue(false)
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
      // Loose soil is continuous across tessellation edges. Keep the sharp
      // lips of measured stone ramps and troughs on their original profile.
      this.add('floor','Stone',vec3(0,elevation?0:-.4,0),{
        halfX:45,halfZ:45,height:.8,elevation,continuousSoil:!!this.field.outdoors?.soil&&!this.field.sharpEdges,
      })
      for (const o of this.field.obstacles) {
        const base = o.base ?? 0
        const body = this.add('obstacle', 'Stone', vec3(o.x, (o.height + base) / 2, o.z),
          { ...o, height: o.height - base })
        this.solids.set(o, body)
        const panel = this.rooms.index.get(o)
        if (panel) this.boundaries.set(panel, body)
      }
      this.outdoors=this.field.outdoors?new Outdoors(this.field,this.field.outdoors,s=>
        this.add('obstacle','Stone',s.center,{halfX:s.half.x,height:2*s.half.y,halfZ:s.half.z,yaw:s.yaw})):undefined
      this.gas.outdoors=this.rooms.outdoors=this.outdoors
      if(this.outdoors){
        this.groundOil.connect(this.outdoors,this.energy)
        const {grid}=this.outdoors
        grid.frontier.connectBodies(this.samples)
        grid.frontier.bank=new ReceivingBank(this.physics,grid,this.bodies.get(0)!.collider,p=>{
          const b=this.add(p.role,p.shape,p.position,undefined,
            {size:p.size,mass:p.mass,material:p.material,conjured:false})
          if(p.role==='debris')this.debris.add(b)
          return b
        },()=>Math.min(96-this.debris.size,160-this.samples.size),this.outdoors.water,()=>this.last.bodies)
      }
      const budget={matter:this.materialStats,energy:this.energy}
      this.street=this.outdoors&&{...budget,outside:this.outdoors,wind:()=>this.wind}
      if(this.field.facade)this.rooms.facade=new Facade(this.field.facade,budget,side=>{
        const p=this.rooms.panels.find(q=>side===0?q.part==='door':
          q.part==='window'&&Math.sign(q.center.x)===side)
        if(!p)return
        const owner=this.rooms
        return {
          part:side===0?'door':'window',
          get open(){return p.open},get broken(){return p.broken},
          get smoke(){return owner.facade?.smoke(side)},
          canMove:()=>this.canMovePanel(p,!p.open),
          swing:open=>{this.swing(p,open)},
          strike:q=>this.strain(p,q),
        }
      })
      this.outdoors?.grid.excludeRooms(this.rooms.cells)
      this.syncPanels()
      for (const cell of this.gas.cells) this.installShell(cell)
      for (const spec of this.field.props) {
        const body = this.add(spec.role, spec.shape, spec.position, undefined, undefined, spec)
        if (spec.material) body.material = spec.material
        if(spec.packing) body.packing=spec.packing
        if(spec.openStack) body.openStack=true
        body.heat = spec.heatJ ?? 0
        body.fuelJ = stockFuel(body.material, body.thermalMass)
        resetStress(body)
        if (spec.color) body.color = spec.color
      }
    } else {
      for (const spec of SCENE) this.add(...spec)
    }
    // A prop already below the waterline displaced that water before
    // the clock started. Include its potential in the initial inventory.
    for(const basin of this.basins)basin.prime(this.samples.values())
    if(this.outdoors?.water.present){
      this.outdoors.water.layout(this.samples.values(),true)
      this.outdoors.air.waterline(this.outdoors.water,true)
    }
    this.gas.displace(this.basins,undefined,this.samples.values())
    this.last = { tick: 0, bodies: this.snapshotBodies(), effects: [], collisions: [], magic: this.magic, matter: this.matter,
      wind: copy(this.wind), water: [], chambers: this.gas.snapshot(), ...this.rooms.snapshot(), ...this.liquidFrames() }
    this.audit()
  }

  // Air shared by two separately stepped addresses is committed at the
  // travel barrier. Replace the frame, never mutate an earlier snapshot.
  publishAir(){
    const outdoors=this.outdoors?.snapshot(this.wind)
    this.last={...this.last,...this.rooms.snapshot(),outdoors,matter:this.matter,fronts:this.street?.fronts?.snapshot()}
    this.audit()
  }

  private audit() {
    this.last.energy=this.energy.read(this.last,this.samples.values(),this.gas,this.rooms,this.basins)
  }

  private liquidFrames() {
    const groundOil=this.groundOil.snapshot()
    return {
      ...(this.street?.fronts?{fronts:this.street.fronts.snapshot()}:{}),
      ...(this.outdoors?{outdoors:this.outdoors.snapshot(this.wind)}:{}),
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
    this.syncWalls()
  }

  private syncWalls(rebuild=true) {
    this.walls.length = 0
    this.barriers = []
    for (const [box, body] of this.solids) {
      const solid = !this.rooms.index.get(box)?.passable
      if(rebuild)body.collider.setEnabled(solid)
      if (solid) { this.walls.push(body); this.barriers.push(box) }
    }
    this.outdoors?.barriers(this.walls,this.barriers,rebuild)
  }

  private reachablePanel(cast: Cast, point: Vec3):Pick<Shutter,'open'|'broken'|'strike'|'swing'>&{part:string} {
    const outside=this.street?.fronts?.at(point)
    if(outside){
      if(!this.canTouch(cast.origin,point,true))throw new Error('构件被遮挡或超过 24 m')
      return outside
    }
    const panel = this.rooms.panelAt(point)
    if (!panel || panel.box.hidden) throw new Error('请指向可操作的建筑构件')
    const target = this.boundaries.get(panel)
    if (!clearPath(this.walls.filter(w => w !== target), cast.origin, point, 24)) throw new Error('构件被遮挡或超过 24 m')
    return {open:panel.open,broken:panel.broken,part:panel.part,
      strike:q=>this.strain(panel,q),swing:open=>{this.swing(panel,open)}}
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
    const outside=this.street?.fronts?.at(point)
    if(outside)return outside.canMove()
    const p=this.rooms.panelAt(point)
    return !!p && (p.part==='door' || p.part==='window') && this.canMovePanel(p,!p.open)
  }

  private canMovePanel(p:Panel,open:boolean) {
    if (p.broken || p.open === open) return false
    if (!open) {
      if (this.avatar && p.distance(this.avatar.position) < .319) return false
      for (const b of this.samples.values()) {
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
    for (const target of this.samples.values()) {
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
    if(body.role!=='obstacle')this.samples.set(entity.id,body)
    this.colliders.set(body.collider.handle, body)
    return body
  }

  // A zero-head export is still a successful transfer. Keep the
  // displaced part distinct from the rigid part of the shipment.
  private passBank(body:Body,previous:Vec3):number|undefined{
    const grid=this.outdoors?.grid
    if(!grid?.frontier.connected||grid.at(body.position.x,body.position.z)>=0||
      grid.at(previous.x,previous.z)<0)return
    const parcel=freight(body)
    if(!parcel||this.constraints.constrained(body))return
    parcel.headJ=this.outdoors!.water.exitWork(body)
    parcel.mechanicalJ+=parcel.headJ
    const accepted=grid.frontier.solid(previous,parcel)
    if(accepted){
      this.energy.exchangeWork(-parcel.mechanicalJ)
      for(const cast of this.casts.values())cast.forces.delete(body)
      this.removeBody(body)
      return parcel.headJ
    }
    if(accepted===false){
      // A real barrier in the receiving chart arrests the outward
      // component only. No duplication, lost heat or extra rebound.
      const p=body.position,v=body.rigid.linvel()
      if(Math.abs(p.x)>=grid.radius){p.x=previous.x;v.x=0}
      if(Math.abs(p.z)>=grid.radius){p.z=previous.z;v.z=0}
      body.rigid.setTranslation(p,true)
      body.rigid.setLinvel(v,true)
      this.energy.recordLoss('contactsJ',Math.max(0,parcel.mechanicalJ-parcel.headJ-rigidJ(body)))
    }
    return
  }

  private removeBody(body: Body) {
    this.constraints.remove(body)
    this.water.forget(body)
    this.debris.delete(body)
    this.awaitingExit.delete(body)
    this.bodies.delete(body.handle.id)
    this.samples.delete(body.handle.id)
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
    for (const body of this.samples.values()) {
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

  previewFurrow(point:Vec3,axis:Vec3){
    const out=this.outdoors
    if(!out?.earth)return
    try{
      const {samples}=out.earth.cut(point,axis,1536*JOULES_PER_MP,false)
      return samples.map(i=>{
        const {x,z,bed}=out.grid
        const f=out.fire.at(vec3(x[i],bed[i]+.035,z[i]))
        const h=f?.patch?f.half.y*(1+f.fuelFraction)*f.exposed:0
        return vec3(x[i],bed[i]+h+.085,z[i])
      })
    }catch(e){
      if(e instanceof SoilBlocked)return
      throw e
    }
  }

  previewShower(points:Vec3[]){
    // Clip the estimated arc against solid banks and the actual poses of
    // fallen timbers. Parcel drag and moving targets still resolve in flight.
    const drop=new RAPIER.Ball(.055),q={x:0,y:0,z:0,w:1}
    for(let i=1;i<points.length;i++){
      const a=points[i-1],v=minus(points[i],a)
      const hit=this.physics.castShape(a,q,v,drop,0,1,false,undefined,undefined,undefined,undefined,c=>{
        const b=this.colliders.get(c.handle)
        return b?.role==='floor'||b?.role==='obstacle'||b?.role==='test' && !b.flowing
      })
      if(!hit)continue
      const impact=plus(a,scale(v,hit.time_of_impact))
      return {points:[...points.slice(0,i),impact],impact}
    }
    return {points,impact:points.at(-1)}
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

  canTouch(origin:Vec3,point:Vec3,panel=false,land:boolean|'pair'=false):boolean {
    if(land&&this.outdoors){
      const {grid,fire,structures}=this.outdoors
      const f=fire.at(point)
      const part=f&&structures.lookup(f)
      if(f&&!f.patch&&!part)return false
      const source=land==='pair'?fire.at(origin):undefined
      const start=source&&structures.lookup(source)
      const walls=this.walls.filter(w=>w!==part?.body&&w!==start?.body)
      return clearPath(walls.concat(...this.panels.values()),origin,point,land==='pair'?8:24)&&
        clearsTerrain(origin,point,(x,z)=>grid.ground(x,z))
    }
    if(panel) {
      if(this.street?.fronts?.at(point))return this.canTouch(origin,point)&&
        clearsTerrain(origin,point,(x,z)=>this.outdoors!.grid.ground(x,z))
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
  private heatPump(point:Vec3,available:number,mana:number) {
    const sink = this.gas.at(point)
    const hot = Math.max(293.15,sink?.temperature ?? 293.15)
    const cop = Math.min(4,.5*263.15/(hot-263.15))
    const work = mana*JOULES_PER_MP
    const moved = Math.max(0,Math.min(available,work*cop))
    const rejected = moved+work
    return {sink,work,moved,rejected,overflow:!!sink && sink.temperature+rejected/sink.capacity>3000}
  }

  previewCooling(target:EntityHandle,mana:number) {
    if(!this.valid(target) || !Number.isFinite(mana) || mana<=0)return
    const body=this.bodies.get(target.id)!
    const {sink,work,rejected,moved,overflow}=this.heatPump(body.position,body.heat,mana)
    if(!overflow && moved>0)return exhaustAt(this.rooms,body.position,body.size,sink,work,rejected)
  }

  private pump(point:Vec3, available:number, mana:number, commit:boolean, subtract:(j:number)=>void,body?:Body) {
    const {sink,work,moved,rejected,overflow}=this.heatPump(point,available,mana)
    if(overflow) throw new Error('冷端上方气体无法吸收废热')
    if(commit) {
      if(this.field && body && moved>0 && (this.heatExhaust?.length??0)<8){
        this.heatExhaust??=[]
        this.heatExhaust.push(exhaustAt(this.rooms,body.position,body.size,sink,work,rejected))
      }
      subtract(moved)
      const stats=this.materialStats
      if(sink) sink.sensible+=rejected
      else stats.ambientJ+=rejected
      stats.extractedJ=(stats.extractedJ??0)+moved
      stats.coolingWorkJ=(stats.coolingWorkJ??0)+work
    }
    return {mana,moved}
  }

  // Snapshot the actual endpoints before a quench fragments the source.
  // A quote, a failed cast or an equilibrated pair must not leave a trace.
  private traceHeat(a:Vec3,b:Vec3,moved:number) {
    if(!this.field || !moved || (this.heatLinks?.length??0)>=16)return
    this.heatLinks??=[]
    this.heatLinks.push({from:copy(moved>0?a:b),to:copy(moved>0?b:a),joules:Math.abs(moved)})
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
    if (typeof amount !== 'bigint' || amount < 1n || amount > (name === 'transfer_heat'||name==='conduct_water'||name==='conduct_fuel'||name==='conduct_land'||name==='conduct_shore'||name==='conduct_surfaces' ? 4096n : 32768n)) {
      throw new RangeError(name === 'breach' ? '无效破坏操作费用' : '无效热操作费用')
    }
    const mana = Number(amount)
    const direct=name==='gust_at'||name==='draft_at'||name==='drive_flow'
    if(name==='heat_land'||name==='chill_land'||direct||name==='breach'&&this.outdoors){
      const target=vector(args[0],96),out=this.outdoors
      const port=name==='draft_at'?this.street?.fronts?.at(target)?.port:undefined
      const p=port??target,f=out?.fire.at(p)
      if(!out) throw new Error('这里没有室外地表')
      const i=out.grid.at(p.x,p.z),moved=mana*JOULES_PER_MP
      if(direct){
        const liquid=name==='drive_flow'
        if(i<0||this.gas.at(p)||p.y<out.grid.bed[i]-.2||p.y>out.grid.bed[i]+(name==='draft_at'?11:9)||
          port&&!this.canTouch(cast.origin,target,true)||!this.canTouch(cast.origin,p,false,!liquid)||
          liquid&&!clearsTerrain(cast.origin,p,(x,z)=>out.grid.ground(x,z)))
          throw new Error(liquid?'请沿可见的地表积水划动':'请朝可见的室外空地送风')
        const recoil=(j:Vec3)=>cast.ground?0:this.recoilWork(j),dir=vector(args[1],128)
        // The reticle is just inside its hit collider. Seed the air on
        // the visible side, otherwise the entire gust is self-occluded.
        const toward=minus(cast.origin,p)
        const at=f&&!f.patch?plus(p,scale(toward,Math.min(.5,.067/Math.max(.001,norm(toward))))):p
        const a=liquid?out.water.drive(p,dir,moved,commit,recoil):out.air.gust(at,dir,moved,commit,recoil,name==='draft_at')
        if(commit){
          this.energy.driveWorkJ+=Math.max(0,a.change)
          this.energy.recordLoss('fieldActionsJ',Math.max(0,-a.change))
          const kick=scale(a.impulse,-1)
          cast.ledger.react(cast.ground,kick)
          if(!cast.ground)this.avatar?.character.impulse?.(kick)
          cast.ledger.energy('workJ',Math.max(0,a.change))
          cast.ledger.energy('recoilJ',a.recoil)
        }
        return {mana,moved:Math.max(0,a.change),impulse:a.impulse}
      }
      if(name!=='breach'||f&&!f.patch&&!this.rooms.panelAt(p)&&!this.street?.fronts?.at(p)){
        if(!f||!this.canTouch(cast.origin,p,false,true)) throw new Error('请指向 24 m 内可见的草木或构件')
        if(name==='chill_land')return this.pump(p,f.heat,mana,commit,q=>{f.heat-=q})
        if(name==='breach'){
          const support=out.structures.lookup(f)
          if(!support||support.detached) throw new Error('构件已经脱落')
          if(commit)out.structures.strike(f,moved,minus(p,cast.origin),this.materialStats)
        }else{
          const absorbed=Math.min(moved,3400*f.capacity-f.heat)
          if(f.spent||absorbed<=0)throw new Error('这里已经无法继续加热')
          if(commit){
            f.heat+=absorbed
            this.materialStats.heatingJ+=moved
            this.materialStats.ambientJ+=moved-absorbed
          }
        }
        return {mana,moved}
      }
    }
    if(name==='furrow'){
      const p=vector(args[0],96),axis=vector(args[1],128),out=this.outdoors
      if(!out?.earth||!this.field?.elevation||this.gas.at(p)||
        Math.abs(p.y-out.grid.ground(p.x,p.z))>1.06||!this.canTouch(cast.origin,p))
        throw new Error('请指向附近可见的松土')
      const result=out.earth.cut(p,axis,mana*JOULES_PER_MP,commit)
      if(commit){
        const ground=this.bodies.get(0)!
        ground.collider.setShape(new RAPIER.Heightfield(180,180,this.field.elevation,vec3(90,1,90),this.field.sharpEdges?undefined:RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES))
        out.fire.regrade(out.earth.frame)
        out.structures.regrade(out.earth.frame,p)
        this.syncPanels()
        for(const b of this.samples.values())if(b.dynamic&&Math.hypot(b.position.x-p.x,b.position.z-p.z)<4)
          b.rigid.wakeUp()
        this.energy.driveWorkJ+=result.work
        this.energy.recordLoss('fieldActionsJ',result.loss)
        cast.ledger.energy('workJ',result.work)
      }
      return {mana,moved:result.kg}
    }
    if(name==='spray_water'){
      const p=vector(args[0],96), basin=this.basinAt(p)
      if(!this.outdoors||!basin||this.gas.at(p)||this.debris.size>=96||!this.canTouch(cast.origin,p))
        throw new Error('请指向 24 m 内可见的室外水面')
      const spray=basin.spray(p,vector(args[1],16),mana*JOULES_PER_MP,
        j=>cast.ground?0:this.recoilWork(j),commit?this.releaseWater:undefined)
      if(commit){
        this.energy.driveWorkJ+=Math.max(0,spray.work)
        this.energy.recordLoss('fieldActionsJ',Math.max(0,-spray.work))
        const kick=scale(spray.impulse,-1)
        cast.ledger.react(cast.ground,kick)
        if(!cast.ground)this.avatar?.character.impulse?.(kick)
        cast.ledger.energy('workJ',Math.max(0,spray.work))
        cast.ledger.energy('recoilJ',spray.recoil)
      }
      return {mana,moved:spray.kg}
    }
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
    if (name === 'heat_air' || name==='chill_air' || name === 'heat_water' || name === 'heat_fuel' || name === 'chill_water' ||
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
      } else if (name === 'heat_air'||name==='chill_air') {
        const c = cargo?.pocket.gas ?? this.gas.at(point)
        if(c){
          if(name==='chill_air')throw new Error('请瞄准室外的潮气')
          if (c.temperature + moved/c.capacity > 3000) throw new Error('空气单元热量超出求解范围')
          if (commit) c.sensible += moved
        }else{
          const out=this.outdoors,site=out?.air.thermalSite(point)
          if(!out||!site||!this.canTouch(cast.origin,point,false,true))throw new Error('请选择有限的空气单元')
          if(name==='chill_air'){
            return this.pump(point,site.heatJ+19*site.capacity,mana,commit,j=>{
              site.apply(-j)
              out.invalidateAir()
            })
          }
          if(site.heatJ+moved>620*site.capacity)throw new Error('空气单元热量超出求解范围')
          if(commit){
            site.apply(moved)
            out.invalidateAir()
          }
        }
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
      if (p.open||p.broken) throw new Error('不能向空洞做功')
      const moved = mana * JOULES_PER_MP
      if (commit) {
        this.materialStats.breachJ = (this.materialStats.breachJ ?? 0) + moved
        p.strike(moved)
      }
      return { mana, moved }
    }
    const receiver = (arg: Value) => {
      const b = this.controlled(cast, arg, 'anchor')
      if (!substance(b.material) || b.role === 'obstacle' || b.role === 'floor') throw new Error('该实体不支持材料热操作')
      return b
    }
    if(name==='conduct_surfaces'){
      const a=vector(args[0],96),b=vector(args[1],96),fire=this.outdoors?.fire
      const start=fire?.at(a),end=fire?.at(b)
      if(!fire||!start||!end||start===end||start.spent||end.spent||!start.exposed||!end.exposed)
        throw new Error('请选择两处不同的草木或构件')
      if(!this.canTouch(cast.origin,a,false,true)||!this.canTouch(cast.origin,b,false,true)||
        !this.canTouch(a,b,false,'pair'))throw new Error('传热两端需要相互可见，间距不超过 8 m')
      const moved=fire.connect(start,end,mana*256,commit?this.materialStats:undefined)
      if(commit)this.traceHeat(a,b,moved)
      return {mana,moved}
    }
    if(name==='conduct_land'||name==='conduct_shore'){
      const point=vector(args[1],96),out=this.outdoors,f=out?.fire.at(point)
      if(!out||!f||f.spent||f.absent||!f.exposed)throw new Error('请选择可见的草木或构件')
      const body=name==='conduct_land'?receiver(args[0]):undefined
      const other=body?.position??vector(args[0],96),port=body?conductionPort(body):other
      if(body?.flowing||!this.canTouch(cast.origin,other)||!this.canTouch(cast.origin,point,false,true)||
        !this.canTouch(port,point,false,true)||Math.hypot(point.x-port.x,point.y-port.y,point.z-port.z)>8)
        throw new Error('传热两端需要相互可见，间距不超过 8 m')
      const water=body?undefined:this.basinAt(other)?.wet(other)
      if(!body&&(!water||Math.abs(water.level-other.y)>.015+.083*water.iceM))
        throw new Error('请选择露在外面的冰面或水面')
      const sample=body??{material:'Ice' as const,thermalMass:water!.kg,heat:water!.heatJ,
        boilingC:this.gas.at(other)?.boilingC??100}
      const moved=out.fire.conduct(f,mana*256,q=>phase(sample,sample.heat+q).temperatureC,
        commit?this.materialStats:undefined)
      if(commit){
        if(body)applyBodyHeat(body,this.water.water,-moved)
        else water!.heatJ-=moved
        this.traceHeat(port,point,moved)
      }
      return {mana,moved}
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
        this.traceHeat(contact,point,moved)
      }
      return {mana,moved}
    }
    if (name === 'heat' || name === 'chill') {
      if (!clearPath(this.walls, cast.origin, a.position, 24)) throw new Error('加热目标被遮挡或超过 24 m')
      if(name==='chill') return this.pump(a.position,a.heat,mana,commit,j=>applyBodyHeat(a,this.water.water,-j),a)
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
      this.traceHeat(conductionPort(a),conductionPort(b),moved)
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
      case 'conduct_land':
      case 'conduct_shore':
      case 'conduct_surfaces':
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
        if(name==='air_temp_at') return air?air.temperature-273.15:this.outdoors?.air.temperature(p)??20
        if(name==='boiling_at') return air?.boilingC??100
        if(name==='oxygen_at') return air?.oxygen??this.gas.exteriorOxygen(p)
        return air?.steam??this.outdoors?.air.vapour(p,name)??0
      }

      case 'sealed_at': {
        const point = vector(a, 96), vessel = this.gas.vessel(point)
        for(const shell of this.vessels) {
          const c=shell.cellAt(point)
          if(c) return !shell.opening || !c.pocket.openings
        }
        return vessel ? vessel.valve === 0 : this.rooms.at(point)?.sealed ?? false
      }
      case 'smoke_flux_at': {
        const point=vector(a,96),outside=this.street?.fronts?.at(point)
        if(outside){
          const f=outside.smoke
          return f&&(outside.open||outside.broken)?f.intoRoom-f.intoStreet:0
        }
        const p=this.rooms.panelAt(point)
        return p?.passable?p.smokeFlux:0
      }
      case 'opening_at': {
        const point=vector(a,96),outside=this.street?.fronts?.at(point)
        return outside?outside.open||outside.broken:this.rooms.panelAt(point)?.passable??false
      }
      case 'set_open': {
        const p = this.reachablePanel(cast, vector(a, 96))
        if (typeof b !== 'boolean' || (p.part !== 'door' && p.part !== 'window')) throw new Error('只能开关门窗')
        p.swing(b)
        return
      }
      case 'breach':
        this.matterCommand(cast, name, args, true)
        return
      case 'drive_flow':
      case 'draft_at':
      case 'gust_at':
      case 'push_air':
      case 'push_water':
        return this.matterCommand(cast,name,args,true).impulse!
      case 'chill':
      case 'furrow':
      case 'spray_water':
      case 'chill_land':
      case 'chill_fuel':
      case 'chill_water':
      case 'chill_air':
        return this.matterCommand(cast, name, args, true).moved
      case 'heat_land':
      case 'heat_fuel':
      case 'heat_water':
      case 'heat_air':
        this.matterCommand(cast, name, args, true)
        return
      case 'displaced_of':
        return this.resolve(a).displacedM3 ?? 0
      case 'steam_rate_of':
        return (this.resolve(a).riverContact?.vaporKg??0)/DT
      case 'river_slip_of':
        return copy(this.resolve(a).riverContact?.slip??vec3(0,0,0))
      case 'buoyancy_of':
        return this.resolve(a).buoyancyN ?? 0
      case 'panel_load_at':
      case 'panel_bend_at': {
        const p=vector(a,96),panel=this.rooms.panelAt(p)
        if(name==='panel_bend_at')return panel?.bendNm??0
        const f=this.outdoors?.fire.at(p)
        return panel?.loadN??(f&&this.outdoors?.structures.lookup(f)?.loadN)??0
      }
      case 'level_at':
      case 'ice_at':
      case 'ice_stress_at':
      case 'spilled_at': {
        const point=vector(a,96)
        const basin=this.basinAt(point), column=basin?.at(point)
        if (name==='spilled_at') return basin?.spilledKg ?? 0
        if(!column&&name==='level_at'&&this.outdoors){
          const i=this.outdoors.grid.at(point.x,point.z)
          return i>=0&&this.outdoors.water.kg[i]>0?this.outdoors.water.levelAt(point.x,point.z)??0:0
        }
        if (!column || !column.kg) return 0
        return name==='level_at' ? column.level : name==='ice_at' ? solidIce(column) : column.stressPa
      }
      case 'washed_soot_at':
      case 'sediment_at':
      case 'critical_shear_at':
      case 'bed_shear_at':
      case 'soil_change_at': {
        const p=vector(a,96),o=this.outdoors,i=o?.grid.at(p.x,p.z)??-1
        if(name==='washed_soot_at')return o?.water.soot?.kg[i]??0
        if(name==='soil_change_at')return o?.earth?.frame.heights[i]??0
        if(name==='critical_shear_at')return o?.earth?.resistance(i)??0
        if(!o||i<0||o.water.kg[i]<1e-8)return 0
        return name==='sediment_at'?o.water.sediment[i]*1000/o.water.kg[i]:o.water.shear[i]
      }
      case 'ground_at': {
        const p=vector(a,96)
        return this.outdoors?.grid.ground(p.x,p.z)??0
      }
      case 'dry_mass_at':
      case 'load_ratio_at':
      case 'support_at':
      case 'land_temp_at':
      case 'moisture_at': {
        const p=vector(a,96),out=this.outdoors,f=out?.fire.at(p)
        const i=out?.grid.at(p.x,p.z)??-1
        if(name==='dry_mass_at')return f?.fuelKg??0
        if(name==='land_temp_at')return f?.temperatureC??(out&&i>=0?out.water.temperature(i):20)
        if(name==='moisture_at')return (f?.moistureKg??0)+(out&&i>=0&&(!f||f.grounded)?out.water.kg[i]+out.water.soil[i]:0)
        const member=f&&out?.structures.lookup(f)
        if(!member||member.detached)return 0
        return name==='load_ratio_at'?member.loadRatio:member.strength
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
        if(name==='water_velocity_at'){
          const v=this.outdoors?.water.velocity(this.outdoors.grid.at(p.x,p.z))
          return basin?.current(p)??vec3(v?.[0]??0,0,v?.[1]??0)
        }
        if(name==='surge_at') return basin?.pipe?.surgePa ?? 0
        if(name==='gate_at') return basin?.pipe?.opening ?? 0
        if(!basin?.pipe || Math.abs(p.y-basin.bed)>basin.spec.rimM+.15 || !clearPath(this.walls,cast.origin,p,24))
          throw new Error('请选择可见的带排水阀水槽')
        basin.pipe.opening=scalar(b,'排水阀开度',0,1)
        return
      }
      case 'fuel_vapor_at': {
        const p=vector(a,96), cell=this.cargoAt(p)?.pocket.gas??this.gas.at(p)
        return cell ? cell.fuelVaporKg/cell.volume : this.outdoors?.air.vapour(p,name)??0
      }
      case 'water_temp_at': {
        const point = vector(a,96)
        const cargo=this.cargoAt(point)
        if(cargo?.kg) return cargo.temperatureC
        const column=this.basinAt(point)?.wet(point)
        if (column) return columnTemp(column)
        const i=this.outdoors?.grid.at(point.x,point.z)??-1
        if(this.outdoors?.water.kg[i])return this.outdoors.water.temperature(i)
        return this.waterAt(point)?.temperatureC ?? (this.gas.at(point)?.temperature ?? 293.15) - 273.15
      }
      case 'gas_fuel_at':
      case 'smoke_at': {
        const p=vector(a,96), cell=this.cargoAt(p)?.pocket.gas??this.gas.at(p)
        return cell ? (name === 'smoke_at' ? cell.smokeKg : cell.gasFuelJ) / cell.volume :
          name==='smoke_at'?this.outdoors?.air.density(p)??0:this.outdoors?.air.vapour(p,name)??0
      }
      case 'water_at': {
        const point=vector(a,96), basin=this.basinAt(point)
        const cargo=this.cargoAt(point)
        if(cargo) return Math.max(0,cargo.kg-cargo.ice)/(1000*cargo.dx**2)
        const c=basin?.wet(point)
        return basin && c ? Math.max(0,c.level-c.bedY-.917*c.iceM) : this.water.depthAt(point)+
          (this.outdoors?.water.depth(this.outdoors.grid.at(point.x,point.z))??0)
      }
      case 'stress_of':
        return this.resolve(a).stressPa
      case 'pressure_at':
        { const point = vector(a,96)
          const basin=this.basinAt(point)
          const cell=this.cargoAt(point)
          if(cell) return cell.pocket.gas.pressure
          const air=this.gas.at(point)?.pressure??ATM+(this.outdoors?.air.pressure(point)??0)
          const o=this.outdoors,i=o?.grid.at(point.x,point.z)??-1
          const head=!basin&&o&&i>=0?Math.max(0,o.water.depth(i)-Math.max(0,point.y-o.grid.bed[i])):0
          return air+9810*head+(basin?.pressure(point)??0)+(basin?.pipe?.pressure(point)??0)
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
        return querySphere(this.samples.values(), vector(a, 128), scalar(b, '查询半径', 0, 128), cast.owned)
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
      // The eight parcels still consist of split logs. The renderer
      // follows each parcel's pose, including pieces that roll away.
      if (body.packing === 'logs') piece.packing = body.packing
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

  private solveContacts(count:number,hits?:Intercept[]){
    const w=this.physics
    this.queue.clear()
    if(count===1&&!hits){w.step(this.queue);return}
    const motion:{r:RAPIER.RigidBody;start:RAPIER.Vector;end:RAPIER.Vector}[]=[]
    const path=(r:RAPIER.RigidBody)=>motion.push({r,start:r.translation(),end:r.nextTranslation()})
    if(this.avatar)path(this.avatar.rigid)
    for(const b of this.samples.values())if(b.role==='moving')path(b.rigid)
    // Trajectories are prescribed over one world tick. Preserve their
    // speeds and the full force duration when subdividing that interval.
    let at=0,steps=count
    const advance=(end:number)=>{
      const span=end-at
      if(span<1e-7)return
      const n=Math.max(1,Math.ceil(span*steps/DT))
      w.timestep=span/n
      for(let i=1;i<=n;i++){
        const f=(at+span*i/n)/DT
        for(const {r,start:a,end:b} of motion)
          r.setNextKinematicTranslation(vec3(a.x+f*(b.x-a.x),a.y+f*(b.y-a.y),a.z+f*(b.z-a.z)))
        w.step(this.queue)
        for(const basin of this.basins)basin.collectIceLoads(this.samples.values())
      }
      at=end
    }
    try{
      if(hits)for(const h of hits){
        advance(DT-h.time<1e-7?DT:h.time)
        meet(h)
        steps=Math.max(steps,impactSteps(h))
      }
      advance(DT)
    }finally{w.timestep=DT}
  }

  step(): WorldFrame {
    this.assertOpen()
    const tick = ++this.tick
    this.outdoors?.grid.frontier.collide(this.materialStats,this.energy,this.effects)
    this.outdoors?.receive(this.materialStats,this.energy,this.samples)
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
        // A finite gas volume or nearby surfaces intercept a share of
        // the fading projectile's radiation before it leaves the world.
        const q = cool(body)
        const cell = this.gas.at(body.position)
        const accepted = cell ? Math.max(0,Math.min(q,(3000-cell.temperature)*cell.capacity))
          : this.outdoors?.radiate(body.position,q)??0
        if (cell) cell.sensible += accepted
        cast.ledger.energy('deliveredJ', accepted)
        cast.ledger.energy('dissipatedJ', q-accepted)
      }
    }
    for(const b of this.samples.values()){
      if(!b.dynamic || b.flowing || isField(b.shape) || b.material==='Plasma')continue
      const basin=this.basinAt(b.position)
      const out=this.outdoors,i=out?.grid.at(b.position.x,b.position.z)??-1
      const surface=out&&out.water.kg[i]&&!out.grid.channel[i]?out.water.stage(i):undefined
      const contact=basin?.exposure(b)??
        out?.water.exposure(b)??airContact(b,surface)
      b.airFraction=contact.fraction
      b.airPort=contact.point
      b.dryArea=contact.area
    }
    this.groundOil.step(this.water.water,this.samples,this.gas,this.barriers,this.materialStats)
    thermalStep(this.samples.values(), this.walls, this.wind, this.effects, this.materialStats,
      this.gas, this.water.water, this.rain, this.snow)
    for (const b of this.samples.values()) {
      if (b.material !== 'Ice' || !b.liquid) continue
      if (this.gas.evaporate(b, this.materialStats, this.effects, this.water.water)) {
        if (b.conjured) this.removeSummon(b, true)
        else {
          for (const cast of this.casts.values()) cast.forces.delete(b)
          this.removeBody(b)
        }
      }
    }
    for (const basin of this.basins) basin.prepare(this.gas,this.materialStats,this.samples.values())
    this.gas.displace(this.basins,this.materialStats,this.samples.values())
    this.gas.react(this.samples.values(), this.materialStats, this.effects)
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
    this.water.prepare(this.samples.values())
    // Air sees the same spatial sweep as river drag. Two crates drying
    // above one patch can feel and slow the same gust during this step.
    const exposed=this.outdoors&&this.samples.size>1?[...this.samples.values()].sort(comparePosition):this.samples.values()
    for (const body of exposed) {
      const owner = this.summoned.get(body)
      if (!owner || body.shape !== 'Plasma') this.energy.radiationJ+=cool(body)
      if (body.dynamic && !body.flowing) {
        const port=body.airPort??body.position
        const vessel=this.gas.vessel(port)
        const { velocity, source } = vessel
          ? { velocity: vec3(0,0,0), source: undefined } : this.rooms.sample(port, this.wind)
        const budget = source ? Math.min(source.work, .01 * source.capacity * source.temperature) : Infinity
        const parcel=source||vessel?undefined:this.outdoors?.air.parcel(port,this.wind)
        const air = drag(body, velocity, true, budget,parcel)
        body.incoming=copy(air.velocity)
        if(air.work!==undefined){
          this.energy.airWorkJ+=air.work
          this.energy.recordLoss('airJ',air.loss)
          this.outdoors!.invalidateAir()
        }else this.energy.airWorkJ+=air.change-(source?air.gain:0)
        if (source && air.gain > 0) {
          source.work = Math.max(0, source.work - air.gain)
          source.sensible -= air.gain
          this.materialStats.gasJ -= air.gain
          this.materialStats.gasWorkJ += air.gain
        }
        if (!isField(body.shape)) owner?.ledger.energy('dragJ', air.loss)
      }else if(body.dynamic)body.incoming=copy(body.rigid.linvel())
      if (body.role === 'moving') {
        const { x, y, z } = body.start
        const next = this.field ? vec3(x + 2 * Math.sin(tick * DT * 0.9), y, z) : movingTarget(tick * DT)
        body.rigid.setNextKinematicTranslation(next)
        body.incoming = vec3((next.x - body.position.x) / DT, 0, 0)
      }
    }
    const fieldWork = new Map<Body, number>()
    const impactBefore=this.materialStats.impactJ
    let cargo:Body[]|undefined,hits:Intercept[]|undefined
    let solverLoss=0,exportedHeadJ=0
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
    const supported:Body[]=[]
    const riverPrediction:Body[]=[]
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
      for (const body of this.samples.values()) if (body.dynamic) {
        if(body.basinLoad||body.riverLoad){
          if(!body.flowing){
            supported.push(body)
            // An object can reach the bed and the pressure-supported
            // solver in the same step. Predict the swept gap now, or
            // contact recovery can lift a heavy stone out of the bed
            // over several following frames, adding potential energy.
            const river=this.outdoors,rigid=body.rigid
            const descent=-rigid.linvel().y*DT
            if(river&&descent>.012&&!rigid.softCcdPrediction()&&
              river.water.depth(river.grid.at(body.position.x,body.position.z))>0){
              rigid.setSoftCcdPrediction(Math.min(.45,descent*2))
              riverPrediction.push(body)
            }
            if(body.basinLoad){
              body.rigid.addForce(body.basinLoad.force,true)
              body.rigid.addTorque(body.basinLoad.torque,true)
            }
            if(body.riverLoad){
              const load=body.riverLoad
              body.rigid.addForce(load.force,true)
              body.rigid.addTorque(load.torque,true)
            }
          }else{
            body.basinLoad=undefined
            body.riverLoad=undefined
          }
        }
        // Rapier locks constrain impulses but explicit velocity changes
        // (including spell commands) must also respect the guide axis.
        let v=body.rigid.linvel()
        if (body.verticalGuide && (v.x || v.z)){
          body.rigid.setLinvel(vec3(0,v.y,0),true)
          v=body.rigid.linvel()
        }
        body.incoming = copy(v)
        if((body.role==='test'||body.role==='debris')&&!body.flowing&&!body.conjured&&!body.verticalGuide){
          cargo??=[]
          cargo.push(body)
        }
      }
      if(cargo)hits=sweptContacts(cargo)
      const beforeSolve=solverJ(this.samples.values(),this.vessels,true)+(this.outdoors?.structures.mechanical()??0)
      this.solveContacts(this.outdoors?.structures.beforeSolve()??1,hits)
      this.outdoors?.structures.contacts(this.physics,this.colliders,this.samples.values())
      if (this.field?.elevation) sweepTerrain(this.physics,this.bodies.get(0)!,this.samples.values())
      let weightWork=0
      for(const [b,dv] of gravityDrive) if(!b.flowing)
        weightWork+=b.mass*dv.y*(b.rigid.translation().y-b.position.y)/DT
      this.energy.driveWorkJ+=weightWork
      // Pressure work is internal: the liquid inventory separately
      // accounts for the rise or fall of its displaced volume. Isolate
      // it from contact losses without billing it to the caster.
      let pressureWork=0
      for(const b of supported){
        if(b.basinLoad)pressureWork+=riverWork(b,b.basinLoad)
        if(b.riverLoad)this.energy.riverImpulseJ+=riverWork(b,b.riverLoad)
      }
      solverLoss=beforeSolve+pressureWork+weightWork-solverJ(this.samples.values(),this.vessels)-(this.outdoors?.structures.mechanical()??0)
      const walker=actor?.character
      const foot=walker && this.basins.length ? {...walker.feet(),massKg:walker.massKg??65,
        speed:Math.hypot(actor?.incoming?.x??0,actor?.incoming?.z??0),...walker.footfall?.()} : undefined
      for (const basin of this.basins) basin.resolve(this.samples.values(),this.materialStats,
        foot && basin.at(foot) ? foot : undefined)
    } finally {
      for (const body of gravityDrive.keys()) body.rigid.resetForces(false)
      for(const body of riverPrediction)body.rigid.setSoftCcdPrediction(0)
      for (const b of supported){
        b.rigid.resetForces(false)
        if(b.riverLoad||b.basinLoad)b.rigid.resetTorques(false)
        b.riverLoad=undefined
        b.basinLoad=undefined
      }
    }

    if (actor) for (const body of this.awaitingExit) {
      if (enableCharacterContact(body, actor)) this.awaitingExit.delete(body)
    }
    const { collisions, impacts, droppedCollisions } = collectContacts(this.physics, this.queue, this.colliders,
      (source, target, event) => {
        const cast = this.summoned.get(source)!
        const blast = hit(source, target, event, this.bodies.values(), cast.ledger,
          joules=>{this.energy.characterWorkJ+=joules},this.outdoors?available=>{
            const out=this.outdoors!
            const f=out.structures.material(target)??(target.role==='floor'?out.fire.at(event.point):undefined)
            return f?out.fire.spot(f,available*.84,this.materialStats):0
          }:undefined)
        if (blast) {
          if (this.field) blast.castId = cast.id
          this.emit(cast, blast)
        }
      }, impactMeter(this.materialStats, (body, joules) => {
        this.outdoors?.structures.impact(body,joules)
        for (const [panel, wall] of this.boundaries) if (wall === body) this.strain(panel, joules)
      }),hits)
    for (const body of this.samples.values()) {
      const previous=body.position
      if (body.role === 'moving' || body === actor || body.dynamic) body.position = copy(body.rigid.translation())
      if (!body.dynamic) continue
      this.limitSpeed(body)
      const { x, y, z } = body.position
      if (!Number.isFinite(x + y + z)) throw new RangeError('物理位置超出有限数范围')
      const exported=this.passBank(body,previous)
      if(exported!==undefined){
        exportedHeadJ+=exported
        continue
      }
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
    // A collision may drive the hull far from its predicted path.
    // Pressure is internal to the water/rigid contact. Use the work
    // actually available from the displaced columns. Retain the rigid
    // force quadrature separately so its approximation is measurable.
    if(this.outdoors){
      const work=this.outdoors.water.pressureWork(this.samples.values())-exportedHeadJ
      solverLoss+=work
      this.energy.riverWorkJ+=work
    }
    // Only mechanical loss left after measured impact heating leaves the
    // control volume. Solver gains remain visible in the closure error.
    for(const basin of this.basins) solverLoss-=basin.refundJ
    // Heat already converted on impact is no longer mechanical loss.
    // An excess can arise during separation of compressed stacks. Report
    // it without treating it as either external work or negative drag.
    const loss=solverLoss-(this.materialStats.impactJ-impactBefore)
    if(loss<0)this.energy.solverGainJ-=loss
    else this.energy.recordLoss('contactsJ',loss)
    stressStep(this.samples.values())
    for (const body of this.samples.values()) {
      if (body.dynamic && !body.fragment && body.integrity <= 0 && !body.liquid) this.fracture(body)
    }
    for (const cast of this.casts.values()) {
      if (cast.finishing) this.releaseCast(cast)
    }
    const chambers = this.gas.snapshot()
    this.water.advance(this.samples, chambers, this.barriers, p => this.gas.flowAt(p, this.wind))
    this.energy.airWorkJ+=this.water.airWorkJ
    this.energy.recordLoss('parcelsJ',this.water.lostJ)
    if (this.basins.length || this.vessels.length || this.outdoors&&this.water.water.length) this.advanceBasins()
    const changed=this.outdoors?.advance(tick,this.wind,this.rain,this.materialStats,
      this.energy,this.samples,this.water.water,actor?.character,this.snow)
    if(this.outdoors?.regraded&&this.field?.elevation){
      const {x0,x1,z0,z1}=this.outdoors.regraded
      this.outdoors.regraded=undefined
      const floor=this.bodies.get(0)!
      floor.collider.setShape(new RAPIER.Heightfield(180,180,this.field.elevation,vec3(90,1,90),this.field.sharpEdges?undefined:RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES))
      for(const b of this.samples.values())if(b.dynamic&&b.position.x>x0-2&&b.position.x<x1+2&&
        b.position.z>z0-2&&b.position.z<z1+2)b.rigid.wakeUp()
      this.syncWalls()
    }else if(changed)this.syncWalls(false)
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
      heatLinks:this.heatLinks,
      heatExhaust:this.heatExhaust,
      chambers:this.vessels.length?this.gas.snapshot():chambers,
      water: this.water.snapshot(), ...this.rooms.snapshot(), ...this.liquidFrames(),
      collisions, droppedCollisions, magic: this.magic, matter: this.matter, wind: copy(this.wind),
    }
    this.effects = []
    this.heatLinks=undefined
    this.heatExhaust=undefined
    this.audit()
    return this.last
  }

  private readonly releaseWater:Outflow=(point,velocity,kg,heat,floe)=>{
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

  private advanceBasins() {
    // Persistent meltwater transfers ownership once a parcel reaches the
    // surface. Conjured sources stay separate so cancellation cannot create
    // permanent mass or withdraw another cast's water.
    const changed=new Set<Body>()
    this.water.water=this.water.water.filter(p=>{
      const b=this.bodies.get(p.source.id)
      if(!b||b.conjured)return true
      const {x,y,z}=p.position, basin=this.basinAt(p.position)
      if(!(this.vessels.some(v=>v.capture(p))||basin?.capture(p))){
        // Only free, persistent water reaching outdoor soil changes solver.
        // A wet roof or raised obstacle must still drain over its own edge.
        const out=this.outdoors
        if(!out||basin||!p.grounded||p.heatJ===undefined||this.gas.at(p.position)||
          y-p.depth*.5>out.grid.ground(x,z)+.015)return true
        const level=out.water.levelAt(x,z)
        if(level===undefined)return true
        out.water.receive(x,z,p.kg,p.heatJ)
        this.energy.recordLoss('parcelsJ',Math.max(0,kinetic(p.kg,p.velocity)+9.81*p.kg*(y-level-p.kg*.0005)))
      }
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
    const release=this.releaseWater
    for(const v of this.vessels) v.advance(release,this.materialStats,
      (p,u,kg,heat,burning)=>this.groundOil.release(p,u,kg,heat,burning),this.gas,this.effects)
    for(const basin of this.basins) if(basin.pipe) basin.drainPipe(release,this.gas)
    for(const basin of this.basins)
      this.energy.characterWorkJ-=basin.advance(this.samples.values(),this.materialStats,release,this.avatar?.character,
        basin.spec.bankCells?this.outdoors?.water:undefined)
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
    this.heatLinks=undefined
    this.heatExhaust=undefined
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
    this.samples.clear()
    this.bodies.clear()
    this.effects = []
    this.queue.free()
    this.physics.free()
  }

  reset() {
    this.assertOpen()
    const before=this.last,character=this.avatar?.character
    this.outdoors?.earth?.restore()
    this.free()
    this.initialize()
    if (character) this.attachCharacter(character)
    this.onRebuilt?.(before)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.onRebuilt=undefined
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
