import { vec3, type Color, type EntityHandle, type SceneBody, type Vec3, type VirtualMachine, type WorldFrame } from '../contracts'
import { createVM } from '../vm'
import type { FieldWorld } from '../world/field'
import type { MagePose } from './avatar'
import { tintOf, type Inscription } from './grimoire'
import { Journey, type CastReading } from './journey'
import type { FieldSeal } from './magic'
import { horizontal, REACH, sight, siteError, spawnTraveller, STEP, still, walk, type WalkInput } from './motion'

export const CAPACITY = 65536
const RESUME = 108
const REGEN = 48
export const MAX_PER_MODE = 3

export interface Presentation {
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

interface InscribedSpell {
  id: number
  spell: Inscription
  origin: Vec3
  aim: Vec3
  target?: EntityHandle
}

interface Cast extends CastReading {
  vm: VirtualMachine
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
  slot: number
  mana = CAPACITY
  spent = 0
  lastCost = 0
  lastTitle = ''
  gesture?: Gesture
  private queued?: Omit<Gesture, 'age' | 'duration'>
  notice?: { message: string; until: number }
  private recharge = 0
  private nextId = 1
  private lastId = 0
  private casts: Cast[] = []
  private laid: InscribedSpell[] = []
  private ignition = false

  constructor(readonly world: FieldWorld, chapter: number, readonly book: readonly Inscription[],
    private view: Presentation, slot?: number) {
    this.journey = new Journey(chapter)
    this.slot = slot !== undefined && book[slot]?.program ? slot : this.journey.chapter.slot
    this.view.reset()
    this.updatePose(0)
    this.view.tick(world.frame)
  }

  get frame() { return this.world.frame }
  get tick() { return this.frame.tick }
  get elapsed() { return this.tick * STEP }
  get spell() { return this.book[this.slot] }
  get active(): readonly CastReading[] { return this.casts }
  get prepared(): readonly InscribedSpell[] { return this.laid }
  get reserved() {
    return this.casts.reduce((sum, c) => sum + c.remaining, 0) +
      this.laid.reduce((sum, c) => sum + c.spell.mana, 0)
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

  inform(message: string, seconds = 2.3) {
    this.notice = { message, until: this.tick + Math.round(seconds * 60) }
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
    return horizontal(p, point) <= REACH && sight(vec3(p.x, 1.5, p.z), point, .06) === 1
  }

  // Keyboard and touch casting prefer open objectives. A pointer can always
  // specify another point, with no dependency on the equipped spell's name.
  autoAim(yaw: number, ground: boolean): Aim {
    const p = this.actor.position, dx = -Math.sin(yaw), dz = -Math.cos(yaw)
    const marks = this.journey.landmarks(this.frame).filter(m => m.primary && m.kind !== 'gate' &&
      (!m.mode || m.mode === (ground ? 'ground' : 'staff')))
    const score = (a: Vec3) => {
      const distance = horizontal(a, p)
      const dot = ((a.x - p.x) * dx + (a.z - p.z) * dz) / Math.max(distance, .1)
      return distance + (1 - dot) * 7
    }
    if (ground) {
      const sites = marks.filter(m => m.kind !== 'lantern' && !siteError(p, m.position) &&
        !(this.gesture?.ground && horizontal(this.gesture.at.point, m.position) < 1.75) &&
        !this.laid.some(c => horizontal(c.origin, m.position) < 1.75) &&
        !this.casts.some(c => c.ground && horizontal(c.origin, m.position) < 1.75))
      if (sites.length) return { point: sites[0].position }
      for (const d of [6, 4, 2, 1, 0]) {
        const point = vec3(p.x + dx * d, 0, p.z + dz * d)
        if (!siteError(p, point)) return { point }
      }
      return { point: p }
    }
    const candidates = marks.filter(m => this.inView(m.position))
      .sort((a, b) => score(a.position) - score(b.position))
    if (candidates.length) {
      const best = candidates[0]
      return best.prop ? aimProp(best.prop) : { point: best.position }
    }
    const visible = this.frame.bodies.filter(b => b.role !== 'summoned' && this.inView(b.position)
      && (b.position.x - p.x) * dx + (b.position.z - p.z) * dz > horizontal(p, b.position) * .55)
      .sort((a, b) => score(a.position) - score(b.position))
    if (visible.length) return aimProp(visible[0])
    return { point: vec3(p.x + dx * 8, .15, p.z + dz * 8) }
  }

  cast(ground: boolean, at: Aim, hold = false, spell = this.spell) {
    hold = hold && ground
    if (ground) {
      const error = siteError(this.actor.position, at.point)
      if (error) { this.inform(error); return false }
    }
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
    if (!spell.program) return false
    const occupied = this.casts.filter(c => c.ground === ground).length + (ground ? this.laid.length : 0)
    if (occupied >= MAX_PER_MODE) {
      this.inform(ground ? '已有三座法阵。等一座消散，或按 X 解除全部。' : '三道杖术都在运行，请稍候。')
      return false
    }
    if (this.available < spell.mana) {
      this.inform('可用法力还差 ' + numberText(spell.mana - this.available) + ' MP，稍等法力恢复。')
      return false
    }
    this.notice = undefined
    this.gesture = { spell, at, ground, hold, age: 0, duration: ground ? 48 : 33 }
    return true
  }

  private updatePose(dt: number) {
    const a = this.actor, g = this.gesture
    return this.view.pose({
      x: a.position.x, z: a.position.z, speed: a.speed, moveX: a.moveX, moveZ: a.moveZ,
      yaw: a.yaw, elapsed: this.elapsed + dt, dt, cast: g ? g.age / g.duration : -1, ritual: !!g?.ground,
    })
  }

  private release(g: Gesture, tip: Vec3) {
    const p = g.at.point
    if (g.ground) {
      const error = siteError(this.actor.position, p)
      if (error) { this.inform(error); return }
    }
    const origin = g.ground ? vec3(p.x, .12, p.z) : tip
    const targets = this.frame.bodies.filter(b => b.role !== 'summoned')
      .sort((a, b) => horizontal(p, a.position) - horizontal(p, b.position))
    const locked = targets.find(b => b.handle.id === g.at.propId)
    const subject = locked ?? targets[0]
    let aim = locked?.position ?? p
    if (g.ground) {
      if (subject && horizontal(p, subject.position) <= 10) aim = subject.position
      else aim = vec3(p.x - Math.sin(this.actor.yaw) * 6, 1.2, p.z - Math.cos(this.actor.yaw) * 6)
    }
    // A short lead for the wind lanterns. The VM still fires a physical
    // projectile, which can miss or hit an obstruction along the way.
    if (locked?.role === 'moving' && !g.ground) {
      const lead = Math.min(.65, horizontal(origin, aim) / 18.5)
      aim = vec3(aim.x + locked.velocity.x * lead, aim.y, aim.z + locked.velocity.z * lead)
    }
    const imprint = { id: this.nextId++, spell: g.spell, origin, aim, target: subject?.handle }
    if (g.hold) {
      this.laid.push(imprint)
      this.inform('已留阵 · ' + this.laid.length + ' 座待启动', 1.4)
    } else this.begin(imprint, g.ground)
  }

  // The dormant seal keeps its compiled graph, position and aim. No VM,
  // actor handle or simulated time is consumed until the player activates it.
  ignite() {
    if (!this.laid.length && !this.gesture?.hold && !this.queued?.hold) return false
    this.ignition = true
    return true
  }

  private begin({ id, spell, origin, aim, target }: InscribedSpell, ground: boolean) {
    const host = this.world.openCast({ id, origin, aim, ground, caster: () => this.actor.position })
    const vm = createVM(spell.program!.code, host)
    vm.start(target)
    this.casts.push({
      id, vm, origin, aim, speed: this.actor.speed, ground, spell, spent: 0,
      entities: 0, remaining: vm.budget.mana, age: 0,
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
    walk(this.actor, input, yaw, g?.at.point, this.frame.bodies)
    if (g) g.age++
    const tip = this.updatePose(STEP)
    if (g) {
      if (g.age === Math.ceil(.4 * g.duration)) this.release(g, tip)
      if (g.age >= g.duration) this.gesture = undefined
    }
    if (this.ignition && !this.queued?.hold && (!g?.hold || g.age >= Math.ceil(.4 * g.duration))) {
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
      const cost = c.remaining - state.mana
      c.age = state.tick
      c.remaining = state.mana
      c.spent += cost
      c.entities = state.entities
      this.spent += cost
      this.mana -= cost
      if (c.id === this.lastId) this.lastCost = c.spent
      if (state.trap) this.inform(c.spell.title + ' · ' + state.trap.message, 4)
    }
    const frame = this.world.step()
    const message = this.journey.observe(frame, this.actor.position, this.casts)
    if (message) this.inform(message)
    this.casts = this.casts.filter(c => c.vm.status === 'running')
    if (!this.gesture && this.queued) {
      const { ground, at, hold, spell } = this.queued
      this.queued = undefined
      this.cast(ground, at, hold, spell)
    }
    if (this.recharge > 0) this.recharge--
    else this.mana = Math.min(CAPACITY, this.mana + REGEN)
    this.view.tick(frame)
  }

  dispel() {
    for (const cast of this.casts) cast.vm.stop()
    this.casts = []
    this.laid = []
    this.ignition = false
    this.gesture = undefined
    this.queued = undefined
    this.view.reset()
    this.updatePose(0)
  }

  dispose() {
    this.dispel()
    this.world.dispose()
  }
}
