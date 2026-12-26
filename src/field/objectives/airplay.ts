import { vec3, type WorldFrame } from '../../contracts'
import type { FieldOptions } from '../../world/field'
import type { Landmark } from '../journey'

type Panel = FieldOptions['obstacles'][number]
const front = (left: number, right: number, base: number, height: number, part: Panel['part'] = 'wall'): Panel => ({
  x: (left + right) / 2, halfX: (right - left) / 2, z: .14, halfZ: .06, base, height, part,
  open: part === 'door', strengthPa: part === 'window' ? 1800 : 3500,
})

// Twelve ordinary building panels, including the lintels and sill. No gas
// volume is registered here. The world discovers it from the geometry.
export const bathhouse: readonly Panel[] = [
  front(-1.6, -1.25, 0, 2.4),
  front(-1.25, -.25, 0, 2.04, 'door'), front(-1.25, -.25, 2.04, 2.4),
  front(-.25, .25, 0, 2.4),
  front(.25, 1.25, 0, .78), front(.25, 1.25, .78, 1.86, 'window'), front(.25, 1.25, 1.86, 2.4),
  front(1.25, 1.6, 0, 2.4),
  { part: 'wall', x: 0, z: -2.54, halfX: 1.6, halfZ: .06, height: 2.4 },
  { part: 'wall', x: -1.54, z: -1.2, halfX: .06, halfZ: 1.28, height: 2.4 },
  { part: 'wall', x: 1.54, z: -1.2, halfX: .06, halfZ: 1.28, height: 2.4 },
  { part: 'roof', x: 0, z: -1.2, halfX: 1.6, halfZ: 1.4, base: 2.4, height: 2.52 },
]
const hearth = vec3(-.75, 0, -1.2)
export const bathWater: FieldOptions['props'] = [
  { role: 'test', shape: 'Ice', material: 'Ice', heatJ: 190000, position: vec3(hearth.x, .22, hearth.z) },
]
const doorway = vec3(-.75, 1.02, .31)
const windowAim = vec3(.75, 1.32, .31)
const sill = vec3(.75, .39, .31)
const deadline = 40 * 60, hold = 90

function sample(frame: WorldFrame) {
  let volume = 0, pressure = 0, oxygen = 0, steamKg = 0, speed = 0, temperature = 0, sealed = true
  for (const c of frame.air ?? []) {
    if (Math.abs(c.center.x) > 1.48 || Math.abs(c.center.z + 1.2) > 1.28 ||
      c.center.y < 0 || c.center.y > 2.4) continue
    const v = 8 * c.half.x * c.half.y * c.half.z
    volume += v
    pressure += v * (c.pressurePa - 101325)
    temperature += v * c.temperatureC
    oxygen += v * c.oxygen
    steamKg += c.steamKg
    speed = Math.max(speed, Math.hypot(c.velocity.x, c.velocity.y, c.velocity.z))
    sealed &&= c.sealed
  }
  for (const jet of frame.jets ?? []) {
    if (Math.abs(jet.center.x) <= 1.6 && Math.abs(jet.center.z + 1.2) <= 1.4 && jet.center.y <= 2.52) {
      speed = Math.max(speed, Math.abs(jet.speed))
    }
  }
  const panels = frame.panels ?? []
  return {
    volume, sealed: volume > 0 && sealed, steamKg, speed,
    gaugePa: volume ? pressure / volume : 0,
    oxygen: volume ? oxygen / volume : 0,
    temperatureC: volume ? temperature / volume : 0,
    door: panels.some(p => p.part === 'door' && p.open),
    window: panels.some(p => p.part === 'window' && p.open),
    broken: panels.filter(p => p.broken && !p.hidden).length,
  }
}

export interface AirProgress extends ReturnType<typeof sample> {
  seconds: number
  ready: boolean
  streak: number
  peakSpeed: number
  peakPa: number
  mana: number
  score: number
  outcome?: 'saved' | 'leak' | 'timeout'
}

export class Airplay {
  private lastTick = 0
  private state: AirProgress = {
    ...sample({ tick: 0, bodies: [], effects: [], collisions: [] }),
    seconds: deadline / 60, ready: false, streak: 0, peakSpeed: 0, peakPa: 0, mana: 0, score: 0,
  }
  get progress() { return this.state }

  target(wall: boolean) {
    if (wall) return sill
    return this.state.ready || this.state.window ? windowAim : doorway
  }

  landmarks(): Landmark[] {
    if (this.state.outcome) return []
    const point = this.state.ready ? vec3(.75, 0, .92) : hearth
    return [
      { position: point, kind: 'pad', mode: 'ground', primary: !this.state.sealed || this.state.ready, done: false },
      { position: this.target(false), kind: 'cargo', mode: 'staff', primary: true, done: false },
    ]
  }

  observe(frame: WorldFrame, mana: number) {
    if (this.state.outcome || frame.tick <= this.lastTick) return
    const air = sample(frame)
    const old = this.state
    const delivering = air.sealed && air.steamKg >= .04 && air.gaugePa >= 450 && air.gaugePa <= 1500
    const vented = air.volume > 0 && !air.sealed && Math.abs(air.gaugePa) < 100 && air.oxygen >= .18
    const ok = old.ready ? vented : delivering
    const streak = ok && frame.tick <= deadline ? (frame.tick === this.lastTick + 1 ? old.streak + 1 : 1) : 0
    const ready = old.ready || streak >= hold
    const outcome = !ready && air.broken ? 'leak' : old.ready && streak >= hold ? 'saved'
      : frame.tick >= deadline ? 'timeout' : undefined
    const score = outcome === 'saved' ? Math.round(300 + (air.broken ? 0 : 300)
      + 200 * (1 - frame.tick / deadline) + 200 / (1 + mana / 12000)) : 0
    this.lastTick = frame.tick
    this.state = {
      ...air, ready, mana, score, outcome, seconds: Math.max(0, Math.ceil((deadline - frame.tick) / 60)),
      streak: ready !== old.ready ? 0 : streak, peakSpeed: Math.max(old.peakSpeed, air.speed),
      peakPa: Math.max(old.peakPa, air.gaugePa),
    }
    if (outcome) return
    if (ready && !old.ready) return '蒸制完成！开右窗泄压，或击穿窗下墙板。'
    if (ready && old.sealed && !air.sealed) return '气流正在排出，保持通风。'
    if (air.sealed && !old.sealed) return '门窗已闭合，观察蒸汽与表压。'
  }

  read(frame: WorldFrame) {
    const airplay = this.lastTick ? this.state : { ...this.state, ...sample(frame) }
    const { seconds, gaugePa, steamKg, streak, ready, outcome } = airplay
    const label = seconds + 's · ' + Math.round(gaugePa) + ' Pa · 汽 ' + Math.round(steamKg * 1000) + ' g'
    return { label, value: (Number(ready) + streak / hold) / 2, finished: !!outcome, marks: this.landmarks(), airplay }
  }
}
