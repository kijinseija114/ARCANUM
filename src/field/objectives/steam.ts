import { vec3, type ChamberFrame, type WorldFrame } from '../../contracts'
import type { ChamberSpec, FieldOptions } from '../../world/field'
import type { Landmark } from '../journey'

const pad = vec3(0, 0, -1.2)
export const boiler: ChamberSpec = {
  center: vec3(pad.x, .54, pad.z), half: vec3(.48, .54, .48),
  burstPa: 18000, valve: .2, portArea: .001,
}
export const feed: FieldOptions['props'] = [
  { role: 'test', shape: 'Ice', material: 'Ice', heatJ: 190000, position: vec3(pad.x, .22, pad.z) },
]
export const steamRules = {
  ambientPa: 101325, lowPa: 8000, highPa: 12000, oxygen: .17, hold: 4 * 60, deadline: 30 * 60,
}
const { ambientPa, lowPa, highPa, oxygen, hold, deadline } = steamRules
const targetPa = (lowPa + highPa) / 2

export interface SteamProgress {
  seconds: number
  gaugePa: number
  chamber?: ChamberFrame
  streak: number
  mana: number
  score: number
  outcome?: 'saved' | 'ruptured' | 'depleted' | 'timeout'
}

// No pre-scripted heating or leakage. A pressure sample comes directly from
// the chamber solver, regardless of how the player handled the water and valve.
export class Steam {
  private lastTick = 0
  private deviation = 0
  private state: SteamProgress = {
    seconds: deadline / 60, gaugePa: 0, streak: 0, mana: 0, score: 0,
  }
  get progress() { return this.state }

  landmarks(frame: WorldFrame): Landmark[] {
    const done = !!this.state.outcome
    const marks: Landmark[] = [{ position: pad, kind: 'pad', mode: 'ground', primary: !done, done }]
    const prop = frame.bodies.find(b => b.role === 'test' && b.material === 'Ice' && !b.fragment)
    if (prop) marks.push({ prop, position: prop.position, kind: 'cargo', mode: 'staff', primary: !done, done })
    return marks
  }

  observe(frame: WorldFrame, mana: number) {
    if (this.state.outcome || frame.tick <= this.lastTick) return
    const chamber = frame.chambers?.[0]
    const gaugePa = chamber ? chamber.pressurePa - ambientPa : 0
    const previous = this.state
    const continuous = frame.tick === this.lastTick + 1
    const intact = chamber && !chamber.ruptured && chamber.integrity > 0
    const stable = intact && chamber.oxygen >= oxygen && frame.tick <= deadline && gaugePa >= lowPa && gaugePa <= highPa
    const streak = stable ? (continuous ? previous.streak + 1 : 1) : 0
    this.deviation = stable ? (continuous ? this.deviation : 0) + Math.abs(gaugePa - targetPa) : 0
    const outcome = chamber && !intact ? 'ruptured' : chamber && chamber.oxygen < oxygen ? 'depleted'
      : streak >= hold ? 'saved' : frame.tick >= deadline ? 'timeout' : undefined
    const precision = 1 - this.deviation / (hold * (highPa - targetPa))
    const score = outcome === 'saved' && chamber
      ? Math.round(400 * precision + 300 * chamber.integrity + 300 / (1 + mana / 10000)) : 0
    this.lastTick = frame.tick
    this.state = {
      seconds: Math.max(0, Math.ceil((deadline - frame.tick) / 60)), chamber, gaugePa, streak, mana, score, outcome,
    }
    if (outcome || !chamber) return
    if (gaugePa > highPa && previous.gaugePa <= highPa) return '压力偏高！停火，用汽鸣布阵泄压。'
    if (streak === 1) return '进入稳压区，暂停加热。'
    if (previous.streak && gaugePa < lowPa) return '压力下降，关阀后补热。'
  }

  read(frame: WorldFrame) {
    const { seconds, gaugePa, streak, outcome } = this.state
    const chamber = this.state.chamber ?? frame.chambers?.[0]
    const kPa = Math.round(gaugePa / 100) / 10
    const label = seconds + 's · ' + kPa.toFixed(1) + ' kPa · 阀' + Math.round((chamber?.valve ?? 0) * 100) + '%'
    return { label, value: streak / hold, finished: !!outcome, marks: this.landmarks(frame),
      steam: chamber === this.state.chamber ? this.state : { ...this.state, chamber } }
  }
}
