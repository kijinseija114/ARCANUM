import { vec3, type SceneBody, type WorldFrame } from '../../contracts'
import type { FieldOptions } from '../../world/field'
import type { Landmark } from '../journey'
import { horizontal } from '../motion'

const dock = vec3(0, 0, 1.5)
const duration = 60 * 60
const maxSpeed = .6
const settle = 30

export const freight: FieldOptions['props'] = [-1, 1].flatMap(sign => [
  // Allow the whole first crate to clear the rim even when the next
  // braking pulse lands immediately after a pull into a headwind.
  { role: 'test', shape: 'Cube', position: vec3(sign * 1.55, .42, -2.42) },
  { role: 'test', shape: 'Stone', position: vec3(sign * 3.55, .35, -3.2) },
])

export interface SalvageProgress {
  seconds: number
  count: number
  broken: number
  kg: number
  mana: number
  score: number
  finished: boolean
  settling: boolean
  fastest: number
}

const speed = (b: SceneBody) => Math.hypot(b.velocity.x, b.velocity.y, b.velocity.z)
const key = (b: SceneBody) => b.handle.generation + '/' + b.handle.id

// Deliveries are locked individually. They remain physical after credit and
// can roll back through the gate, but cannot score twice.
export class Salvage {
  private delivered = new Set<string>()
  private broken = new Set<string>()
  private holds = new Map<string, { ticks: number; peak: number }>()
  private precision = 0
  private lastTick = 0
  private state: SalvageProgress = {
    seconds: 60, count: 0, broken: 0, kg: 0, mana: 0, score: 0, finished: false, settling: false, fastest: 0,
  }
  get progress() { return this.state }

  landmarks(frame: WorldFrame): Landmark[] {
    const marks: Landmark[] = [{
      position: dock, kind: 'altar', mode: 'ground', primary: !this.state.finished, done: this.state.finished,
    }]
    for (const prop of frame.bodies) {
      if (prop.role !== 'test' || prop.fragment || this.broken.has(key(prop))) continue
      const done = this.delivered.has(key(prop))
      marks.push({ position: prop.position, kind: 'cargo', mode: 'staff', prop, done,
        primary: !done && !this.state.finished && !this.holds.has(key(prop)) })
    }
    return marks
  }

  observe(frame: WorldFrame, mana: number) {
    if (this.state.finished || frame.tick <= this.lastTick) return
    const next = new Map<string, { ticks: number; peak: number }>()
    let kg = this.state.kg, fastest = 0
    for (const body of frame.bodies) {
      if (body.role !== 'test' || !body.massKg || this.delivered.has(key(body))) continue
      // The first piece of a fractured crate keeps its role and handle.
      // Do not let it complete an existing dock hold or count as a whole box.
      if (body.fragment) this.broken.add(key(body))
      if (this.broken.has(key(body))) continue
      const v = speed(body)
      fastest = Math.max(fastest, v)
      // The outer line on the altar is 2.56 m from its centre. Require the
      // entire cargo footprint inside it and its base near the plaza floor.
      const radius = body.size * (body.shape === 'Cube' ? Math.SQRT2 : 1)
      if (frame.tick > duration || horizontal(body.position, dock) + radius > 2.56 ||
        Math.abs(body.position.y - body.size) > .06 || v > maxSpeed) continue
      const old = frame.tick === this.lastTick + 1 ? this.holds.get(key(body)) : undefined
      const ticks = (old?.ticks ?? 0) + 1, peak = Math.max(v, old?.peak ?? 0)
      if (ticks < settle) next.set(key(body), { ticks, peak })
      else {
        kg += body.massKg
        this.precision += 20 * body.massKg * (1 - peak / maxSpeed)
        this.delivered.add(key(body))
      }
    }
    this.lastTick = frame.tick
    this.holds = next
    const count = this.delivered.size
    const broken = this.broken.size
    const damaged = broken > this.state.broken
    const added = kg - this.state.kg
    this.state = {
      seconds: Math.max(0, Math.ceil((duration - frame.tick) / 60)), count, broken, kg, mana,
      score: Math.round(100 * kg + this.precision + 10 * kg / (1 + mana / 300)),
      finished: count + broken >= freight.length || frame.tick >= duration, settling: !!next.size, fastest,
    }
    if (damaged) return '货物破碎，碎片不能入库。已入库的货物照常计分。'
    if (added) return '货物入库 · +' + added.toFixed(1) + ' kg'
  }
}
