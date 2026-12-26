import { vec3, type SceneBody, type WorldFrame } from '../../contracts'
import type { FieldOptions } from '../../world/field'
import type { Landmark } from '../journey'

const depot = vec3(0, 0, -1.2)
const deadline = 25 * 60
const hold = 2 * 60
const safe = 200
const minimum = .6

// The initial sensible heat is the only ignition input owned by this scene.
// Material combustion, propagation, damage and phase changes live in the world.
export const stores: FieldOptions['props'] = [
  { role: 'test', shape: 'Cube', material: 'Wood', position: vec3(-.43, .42, depot.z), heatJ: 500000 },
  { role: 'test', shape: 'Cube', material: 'Wood', position: vec3(.43, .42, depot.z), heatJ: 360000 },
  { role: 'test', shape: 'Cube', material: 'Ice', position: vec3(-2.4, .42, .85) },
  { role: 'test', shape: 'Cube', material: 'Ice', position: vec3(2.4, .42, .85) },
]

export interface FireProgress {
  seconds: number
  burning: number
  hottest: number
  ice: number
  condition: number
  streak: number
  mana: number
  movedJ: number
  score: number
  outcome?: 'saved' | 'lost' | 'timeout'
}

const crates = (frame: WorldFrame) => frame.bodies.filter(b => b.role === 'test' && b.material === 'Wood' && !b.fragment)
const temperature = (body: SceneBody) => body.temperatureC ?? 0
const cool = (body: SceneBody) => !body.burning && body.temperatureC !== undefined && body.temperatureC < safe

export class Firewatch {
  private lastTick = 0
  private state: FireProgress = {
    seconds: deadline / 60, burning: 0, hottest: 0, ice: 1, condition: 1, streak: 0, mana: 0, movedJ: 0, score: 0,
  }
  get progress() { return this.state }

  landmarks(frame: WorldFrame): Landmark[] {
    const running = !this.state.outcome
    const wood = crates(frame).sort((a, b) =>
      Number(!!b.burning) - Number(!!a.burning) || temperature(b) - temperature(a))
    const marks: Landmark[] = [{ position: depot, kind: 'pad', mode: 'ground', primary: running, done: !running }]
    // Space prioritises the active fire, then the hotter unsafe crate.
    // A pointer may still choose any body, e.g. to move it away with Tow.
    for (const prop of wood) {
      marks.push({ position: prop.position, kind: 'cargo', mode: 'staff', prop,
        primary: running && prop === wood[0] && !cool(prop), done: cool(prop) })
    }
    return marks
  }

  observe(frame: WorldFrame, mana: number) {
    if (this.state.outcome || frame.tick <= this.lastTick) return
    const wood = crates(frame)
    // The depot starts with 2 kg of ice. Fracture redistributes its mass.
    // Exclude summoned ice and fragments owned by a cast from the score.
    const ice = frame.bodies.reduce((sum, b) =>
      b.material === 'Ice' && (b.role === 'test' || (b.role === 'debris' && b.castId === undefined))
        ? sum + (b.massKg ?? 0) * (1 - (b.meltFraction ?? 0)) : sum, 0) / 2
    const condition = wood.length === 2 ? Math.min(...wood.map(b => b.integrity ?? 0)) : 0
    const burning = wood.filter(body => body.burning).length
    const hottest = Math.max(0, ...wood.map(temperature))
    const stable = frame.tick <= deadline && condition >= minimum && wood.every(cool)
    const previous = this.state
    const streak = stable ? (this.lastTick + 1 === frame.tick ? previous.streak + 1 : 1) : 0
    const outcome = condition < minimum ? 'lost' : streak >= hold ? 'saved' : frame.tick >= deadline ? 'timeout' : undefined
    const score = outcome === 'saved' ? Math.round(500 * condition + 300 * ice + 200 / (1 + mana / 3000)) : 0
    this.lastTick = frame.tick
    this.state = {
      seconds: Math.max(0, Math.ceil((deadline - frame.tick) / 60)), burning, hottest, ice,
      condition, streak, mana, movedJ: frame.matter?.transferJ ?? 0, score, outcome,
    }
    if (outcome) return
    if (burning > previous.burning && burning === 2) return '邻箱起火！用汲火布阵，再挥杖降温。'
    if (previous.burning && !burning) return stable ? '明火已灭，保持 2 秒。' : '明火已灭，继续降到 200°C 以下。'
    if (ice === 0 && previous.ice > 0) return '冰已融尽，汲火改用融水吸热。'
  }

  read(frame: WorldFrame) {
    const { seconds, burning, hottest, ice, streak, outcome } = this.state
    const label = seconds + 's · 火' + burning + ' · ' + Math.floor(hottest) + '°C · 冰' + Math.round(ice * 100) + '%'
    return { label, value: streak / hold, finished: !!outcome, marks: this.landmarks(frame), fire: this.state }
  }
}
