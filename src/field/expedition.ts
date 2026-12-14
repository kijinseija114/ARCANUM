import { vec3, type Color, type EntityHandle, type SceneBody, type Vec3, type VirtualMachine, type WorldFrame } from '../contracts'
import { createVM } from '../vm'
import type { FieldWorld } from '../world/field'
import type { MagePose } from './avatar'
import { Character } from './character'
import { charge, defaultLoadout, derive, GROUND_TICKS, type Loadout, spellError, STAFF_TICKS } from './equipment'
import { captureInscription, tintOf, type Inscription, type WorkBinding } from './grimoire'
import { CommissionRun, type CommissionOptions, type Interruption } from './commissionRun'
import { isGlimmer } from './objectives/glimmer'
import type { Pose } from './regions/doors'
import { Journey, type CastReading } from './journey'
import type { FieldSeal } from './magic'
import { horizontal, sight, siteError, spawnTraveller, STEP, still, villageTerrain, type WalkInput } from './motion'

export const CAPACITY = derive(defaultLoadout).maxMana
const RESUME = 108
const REGEN = 48
export const MAX_PER_MODE = 3

export interface Presentation {
  equip?(loadout: Loadout): void
  pose(state: MagePose): Vec3
  release(origin: Vec3, aim: Vec3, ground: boolean, tint: Color): void
  tick(frame: WorldFrame): void
  reset(): void
}
export interface Aim {
  point: Vec3
  propId?: number
}

interface Gesture {
  spell: Inscription
  at: Aim
  ground: boolean
  hold: boolean
  age: number
  duration: number
}

// Haste shortens recovery only. The release tick and tip animation stay in sync.
const baseTicks = (g: Gesture) => g.ground ? GROUND_TICKS : STAFF_TICKS
const releaseTick = (g: Gesture) => Math.ceil(.4 * baseTicks(g))
function posePhase(g: Gesture) {
  const release = releaseTick(g), phase = release / baseTicks(g)
  return g.age <= release ? g.age / baseTicks(g)
    : phase + (1 - phase) * (g.age - release) / (g.duration - release)
}

interface InscribedSpell {
  id: number
  work?: WorkBinding
  spell: Inscription
  origin: Vec3
  aim: Vec3
  target?: EntityHandle
}

interface Cast extends CastReading {
  vm: VirtualMachine
  work?: WorkBinding
  spell: Inscription
  entities: number
  remaining: number
  age: number
}

export const numberText = (n: number) => n.toLocaleString('en-US')
export const aimProp = (prop: SceneBody): Aim => ({ point: prop.position, propId: prop.handle.id })

// Motion, spell release, VM ticks, collision results and challenge scoring
// advance on the same 60 Hz clock, independent of the WebGL refresh rate.
export class Expedition {
  readonly actor = spawnTraveller()
  readonly journey: Journey
  private readonly commission?: CommissionRun
  get attemptId() { return this.commission?.attemptId }
  get outcome() { return this.commission?.outcome }
  slot: number
  private readonly character: Character
  spent = 0
  lastCost = 0
  lastTitle = ''
  gesture?: Gesture
  private queued?: Omit<Gesture, 'age' | 'duration'>
  notice?: { message: string; until: number; injury?: boolean }
  private recharge = 0
  private nextId = 1
  private lastId = 0
  private casts: Cast[] = []
  private laid: InscribedSpell[] = []
  private ignition = false

  constructor(readonly world: FieldWorld, chapter: number, readonly book: readonly Inscription[],
    private view: Presentation, slot?: number, loadout: Loadout = defaultLoadout,
    readonly area = villageTerrain, continuing?: Expedition, options?: CommissionOptions & { arrival?: Pose }) {
    if (options?.arrival) {
      const { x,z,yaw } = options.arrival
      this.actor.position = vec3(x,area.height(x,z),z)
      this.actor.yaw = yaw
    }
    this.journey = new Journey(chapter, options?.destination)
    if (isGlimmer(this.journey.destination)) this.commission = new CommissionRun(this.journey.destination, options?.record)
    this.character = continuing?.character ?? new Character(loadout)
    world.attachCharacter({
      feet: () => this.actor.position,
      hurt: (direct, blast) => this.character.hurtMagic(direct, blast),
    })
    if (continuing) this.recharge = continuing.recharge
    this.slot = slot !== undefined && book[slot]?.program ? slot : this.journey.chapter.slot
    this.view.reset()
    this.view.equip?.(this.loadout)
    this.updatePose(0)
    this.view.tick(world.frame)
  }

  get frame() { return this.world.frame }
  get mana() { return this.character.mana }
  get health() { return this.character.health }
  get stamina() { return this.character.stamina }
  get recovering() { return this.character.recovering }
  get loadout() { return this.character.loadout }
  get stats() { return this.character.stats }
  get equipError() {
    if (this.gesture || this.queued || this.casts.length || this.laid.length) {
      return '施法或留阵中。请先返回旅途，等法术结束或点「解除」。'
    }
  }

  equip(loadout: Loadout) {
    const error = this.equipError ?? this.character.equip(loadout)
    if (error) { this.inform(error); return false }
    this.view.equip?.(this.loadout)
    this.updatePose(0)
    this.inform('配装已应用。', 1.2)
    return true
  }

  get tick() { return this.frame.tick }
  get elapsed() { return this.tick * STEP }
  get spell() { return this.book[this.slot] }
  get active(): readonly CastReading[] { return this.casts }
  get prepared(): readonly InscribedSpell[] { return this.laid }
  get reserved() {
    return this.casts.reduce((sum, c) => sum + c.remaining, 0) +
      this.laid.reduce((sum, c) => sum + charge(c.spell.mana, this.stats.manaRate), 0)
  }
  get available() { return this.mana - this.reserved }
  get seals(): FieldSeal[] {
    const seal = (c: InscribedSpell, active: string[], energy: number): FieldSeal => ({
      id: c.id, origin: c.origin, radius: c.spell.radius, tint: tintOf(c.spell.tint),
      svg: c.spell.program!.svg, positions: c.spell.program!.positions, active, energy,
    })
    const list = this.laid.map(c => seal(c, [], 0))
    for (const c of this.casts) {
      if (!c.ground) continue
      const tail = c.vm.trace.slice(-32).filter(t => c.age - t.tick <= 6)
      list.push(seal(c, [...new Set(tail.map(t => t.nodeId))], Math.min(1, .24 + c.entities / 48 + c.spent / 65536)))
    }
    return list
  }

  inform(message: string, seconds = 2.3, injury = false) {
    this.notice = { message, until: this.tick + Math.round(seconds * 60), injury }
  }

  select(slot: number) {
    const spell = this.book[slot]
    if (!spell?.program) {
      this.inform('第 6 格暂不可用。' + (spell?.error ?? '请检查工坊法术。'), 4)
      return false
    }
    this.slot = slot
    this.notice = undefined
    return true
  }

  private inView(point: Vec3) {
    const p = this.actor.position
    return horizontal(p, point) <= this.stats.reach && sight(vec3(p.x, p.y + 1.5, p.z), point, .06, this.area.walls) === 1
  }

  openGroundSite() {
    return this.journey.landmarks(this.frame).find(m => m.primary && m.kind !== 'gate' && m.kind !== 'lantern' &&
      (!m.mode || m.mode === 'ground') && !siteError(this.actor.position, m.position, this.stats.reach, this.area) &&
      !(this.gesture?.ground && horizontal(this.gesture.at.point, m.position) < 1.75) &&
      !this.laid.some(c => horizontal(c.origin, m.position) < 1.75) &&
      !this.casts.some(c => c.ground && horizontal(c.origin, m.position) < 1.75))?.position
  }

  // Keyboard and touch casting prefer open objectives. A pointer can always
  // specify another point, with no dependency on the equipped spell's name.
  autoAim(yaw: number, ground: boolean): Aim {
    const p = this.actor.position, dx = -Math.sin(yaw), dz = -Math.cos(yaw)
    const score = (a: Vec3) => {
      const distance = horizontal(a, p)
      const dot = ((a.x - p.x) * dx + (a.z - p.z) * dz) / Math.max(distance, .1)
      return distance + (1 - dot) * 7
    }
    if (ground) {
      const site = this.openGroundSite()
      if (site) return { point: site }
      for (const d of [6, 4, 2, 1, 0]) {
        const x = p.x + dx * d, z = p.z + dz * d
        const point = vec3(x, this.area.height(x, z), z)
        if (!siteError(p, point, this.stats.reach, this.area)) return { point }
      }
      return { point: p }
    }
    const candidates = this.journey.landmarks(this.frame).filter(m => m.primary && m.kind !== 'gate' &&
      (!m.mode || m.mode === 'staff') && this.inView(m.position))
      .sort((a, b) => score(a.position) - score(b.position))
    if (candidates.length) {
      const best = candidates[0]
      return best.prop ? aimProp(best.prop) : { point: best.position }
    }
    const visible = this.frame.bodies.filter(b => b.role !== 'summoned' && this.inView(b.position)
      && (b.position.x - p.x) * dx + (b.position.z - p.z) * dz > horizontal(p, b.position) * .55)
      .sort((a, b) => score(a.position) - score(b.position))
    if (visible.length) return aimProp(visible[0])
    const x = p.x + dx * 8, z = p.z + dz * 8
    return { point: vec3(x, this.area.height(x, z) + .15, z) }
  }

  castError(ground: boolean, point: Vec3, spell = this.spell) {
    if (this.character.recovering) return '正在恢复，生命达到 25 后可再次施法。'
    const error = spellError(this.stats, spell, ground)
    if (error) return error
    if (ground) return siteError(this.actor.position, point, this.stats.reach, this.area)
    if (horizontal(this.actor.position, point) > this.stats.reach + 1e-6) {
      return '目标超过施法距离 ' + this.stats.reach + ' m，请走近一些。'
    }
  }

  cast(ground: boolean, at: Aim, hold = false, spell = this.spell) {
    hold = hold && ground
    if (!spell.program) return false
    if (spell.program.code.mana !== spell.mana) {
      this.inform('法术声明与编译结果不符，请重新载入。')
      return false
    }
    const error = this.castError(ground, at.point, spell)
    if (error) { this.inform(error); return false }
    if (this.gesture) {
      if (!this.queued && (ground !== this.gesture.ground || horizontal(at.point, this.gesture.at.point) > 1 ||
        this.gesture.age / this.gesture.duration > .67)) {
        this.queued = { spell, at, ground, hold }
        this.inform('下一式 · ' + spell.title, .65)
        return true
      }
      this.inform('正在施法，请稍候。', .46)
      return false
    }
    const occupied = this.casts.filter(c => c.ground === ground).length + (ground ? this.laid.length : 0)
    if (occupied >= MAX_PER_MODE) {
      this.inform(ground ? '已有三座法阵。等一座消散，或按 X 解除全部。' : '三道杖术都在运行，请稍候。')
      return false
    }
    const needed = charge(spell.mana, this.stats.manaRate)
    if (this.available < needed) {
      this.inform('可用法力还差 ' + numberText(needed - this.available) + ' MP，稍等法力恢复。')
      return false
    }
    this.notice = undefined
    this.gesture = { spell, at, ground, hold, age: 0, duration: ground ? this.stats.groundTicks : this.stats.staffTicks }
    return true
  }

  private updatePose(dt: number) {
    const a = this.actor, g = this.gesture
    return this.view.pose({
      x: a.position.x, y: a.position.y, z: a.position.z, speed: a.speed, moveX: a.moveX, moveZ: a.moveZ,
      yaw: a.yaw, elapsed: this.elapsed + dt, dt, cast: g ? posePhase(g) : -1, ritual: !!g?.ground,
    })
  }

  private release(g: Gesture, tip: Vec3) {
    const p = g.at.point
    const origin = g.ground ? vec3(p.x, this.area.height(p.x, p.z) + .12, p.z) : tip
    const targets = this.frame.bodies.filter(b => b.role !== 'summoned')
      .sort((a, b) => horizontal(p, a.position) - horizontal(p, b.position))
    const locked = g.ground ? undefined : targets.find(b => b.handle.id === g.at.propId)
    const error = this.castError(g.ground, locked?.position ?? p, g.spell)
    if (error) { this.inform(error); return }
    const subject = locked ?? targets.find(b => horizontal(this.actor.position, b.position) <= this.stats.reach)
    let aim = locked?.position ?? p
    if (g.ground) {
      if (subject && horizontal(p, subject.position) <= 10) aim = subject.position
      else aim = vec3(p.x - Math.sin(this.actor.yaw) * 6, p.y + 1.2, p.z - Math.cos(this.actor.yaw) * 6)
    }
    // A short lead for the wind lanterns. The VM still fires a physical
    // projectile, which can miss or hit an obstruction along the way.
    if (locked?.role === 'moving' && !g.ground) {
      const lead = Math.min(.65, horizontal(origin, aim) / 18.5)
      aim = vec3(aim.x + locked.velocity.x * lead, aim.y, aim.z + locked.velocity.z * lead)
    }
    const imprint = { id: this.nextId++, origin, aim, target: subject?.handle,
      ...(this.commission ? captureInscription(g.spell) : { spell: g.spell }) }
    if (g.hold) {
      this.laid.push(imprint)
      this.inform('已留阵 · ' + this.laid.length + ' 座待启动', 1.4)
    } else this.begin(imprint, g.ground)
  }

  // The dormant seal keeps its compiled graph, position and aim. No VM,
  // actor handle or simulated time is consumed until the player activates it.
  ignite() {
    if (this.character.recovering && this.laid.length) {
      this.inform('正在恢复，生命达到 25 后可再次启阵。')
      return false
    }
    if (!this.laid.length && !this.gesture?.hold && !this.queued?.hold) return false
    this.ignition = true
    return true
  }

  private begin({ id, spell, origin, aim, target, work }: InscribedSpell, ground: boolean) {
    const host = this.world.openCast({ id, origin, aim, ground, caster: () => this.actor.position })
    const vm = createVM(spell.program!.code, host)
    vm.start(target)
    this.casts.push({
      id, vm, origin, aim, speed: this.actor.speed, ground, spell, work, spent: 0,
      entities: 0, remaining: charge(vm.budget.mana, this.stats.manaRate), age: 0,
    })
    this.lastId = id
    this.lastTitle = spell.title
    this.lastCost = 0
    this.recharge = RESUME
    this.view.release(origin, aim, ground, tintOf(spell.tint))
  }

  step(input: WalkInput = still, yaw = 0) {
    if (this.notice && this.tick >= this.notice.until) this.notice = undefined
    const g = this.gesture
    const impact = this.character.move(this.actor, input, yaw, g?.at.point, this.frame.bodies, this.area)
    if (impact) this.inform('疾跑碰撞 · 生命 −' + impact, 2, true)
    if (g) g.age++
    const tip = this.updatePose(STEP)
    if (g) {
      if (g.age === releaseTick(g)) this.release(g, tip)
      if (g.age >= g.duration) this.gesture = undefined
    }
    if (this.ignition && !this.recovering && !this.queued?.hold && (!g?.hold || g.age >= releaseTick(g))) {
      const group = this.laid
      this.laid = []
      this.ignition = false
      for (const spell of group) this.begin(spell, true)
      if (group.length) this.inform('已启动 ' + group.length + ' 座法阵', 1)
    }
    const prior = this.frame.collisions
    for (const c of this.casts) {
      c.vm.tick(prior)
      const state = c.vm.inspect()
      // Account for the rounded total once per cast, independent of VM tick boundaries.
      const cost = charge(c.vm.budget.mana - state.mana, this.stats.manaRate) - c.spent
      c.age = state.tick
      c.remaining -= cost
      c.spent += cost
      c.entities = state.entities
      this.spent += cost
      this.character.mana -= cost
      if (c.id === this.lastId) this.lastCost = c.spent
      if (state.trap) {
        const loss = this.character.hurt(30)
        this.inform(c.spell.title + ' · ' + state.trap.message + (loss ? ' 反噬 · 生命 −' + loss : ''), 4, loss > 0)
      }
    }
    const frame = this.world.step()
    const message = this.journey.observe(frame, this.actor.position, this.casts, this.spent)
    if (this.commission) this.commission.observe(this.journey.glimmer!, this.casts)
    if (message) this.inform(message)
    this.casts = this.casts.filter(c => c.vm.status === 'running')
    if (this.character.recovering) {
      this.gesture = this.queued = undefined
      this.ignition = false
    } else if (!this.gesture && this.queued) {
      const { ground, at, hold, spell } = this.queued
      this.queued = undefined
      this.cast(ground, at, hold, spell)
    }
    const hit = this.character.magicHit
    if (hit) {
      const cause = hit.direct ? hit.blast ? '直击与爆炸' : '魔法直击' : '范围爆炸'
      this.inform(cause + ' · 生命 −' + hit.loss + (hit.blocked ? ' · 防御减免 ' + hit.blocked : ''), 2, true)
    }
    if (this.recharge > 0) this.recharge--
    else this.character.mana = Math.min(this.stats.maxMana, this.mana + REGEN)
    this.view.tick(frame)
  }

  dispel(reason: Interruption = 'dispel') {
    this.commission?.interrupt(reason)
    this.journey.clearSeals()
    for (const cast of this.casts) cast.vm.stop()
    this.casts = []
    this.laid = []
    this.ignition = false
    this.gesture = undefined
    this.queued = undefined
    this.view.reset()
    this.updatePose(0)
  }

  dispose(reason: Interruption = 'leave') {
    this.dispel(reason)
    this.world.dispose()
  }
}
