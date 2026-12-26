import { vec3, type WorldFrame } from '../../contracts'
import type { FieldOptions, FieldWorld } from '../../world/field'
import type { Landmark } from '../journey'
import { bathhouse } from './airplay'

// Same reinforced test cell as the workbench. No injected smoke, oxygen
// overrides or precomputed outcomes: let a real fuel source reach flameout.
export const testHut = bathhouse.map(b => ({
  ...b, x: b.x * .52, z: (b.z + 1.2) * .52 - 1.2, halfX: b.halfX * .52, halfZ: b.halfZ * .52,
  height: b.height * .6, base: (b.base ?? 0) * .6, open: false, strengthPa: 5e6,
}))
export const testPane = vec3(.75 * .52, 1.32 * .6, -1.2 + 1.34 * .52)
export const hotWood = { role: 'test', shape:'Cube', position: vec3(0,.42,-1.2), heatJ:520000 } as const
export const smokeProps: FieldOptions['props'] = [hotWood,
  { role:'test', shape:'Stone', position:vec3(.58,.1,-.77), massKg:14, size:.1 },
]

export async function prepareSmoke(world: FieldWorld, cancelled: () => boolean = () => false) {
  for (let i = 0; i < 1450; i++) {
    if (i % 120 === 0) {
      await new Promise(resolve => setTimeout(resolve,0))
      if (cancelled()) return
    }
    world.step()
  }
}

function measure(frame: WorldFrame) {
  const cells = frame.air ?? []
  const wood = frame.bodies.find(b => b.material === 'Wood')
  const at = wood && cells.find(c =>
    Math.abs(c.center.y - wood.position.y) <= c.half.y && Math.abs(c.center.x - wood.position.x) <= c.half.x &&
    Math.abs(c.center.z - wood.position.z) <= c.half.z)
  return {
    sealed: cells.every(c => c.sealed), broken: frame.panels?.some(p=>p.broken) ?? false,
    woodC: wood?.temperatureC ?? Infinity, oxygen: at?.oxygen ?? 0,
    energy: cells.reduce((n,c)=>n+(c.gasFuelJ ?? 0),0), released: frame.matter?.gasBurnJ ?? 0,
    pressure: (at?.pressurePa ?? 101325)-101325,
    smoke: cells.reduce((n,c)=>n+(c.smokeKg ?? 0),0),
  }
}
export interface SmokeProgress extends ReturnType<typeof measure> {
  seconds: number
  score: number
  stable: number
  outcome?: 'saved' | 'flash' | 'timeout'
}
export class SmokeRescue {
  private start?: number
  private last = -1
  private flashAt?: number
  private run?: SmokeProgress
  get finished() { return !!this.run?.outcome }

  landmarks(): Landmark[] {
    return this.finished ? [] : [{ kind:'cargo', mode:'staff', position:vec3(testPane.x,testPane.y,testPane.z+.15), primary:true, done:false }]
  }

  observe(frame: WorldFrame, spent: number) {
    if (this.finished || frame.tick <= this.last) return
    this.start ??= frame.tick
    this.last = frame.tick
    const m = measure(frame)
    const remaining = 35 * 60 - (frame.tick - this.start)
    if (m.released > 0) this.flashAt ??= frame.tick
    const safe = !m.sealed && m.oxygen >= .175 && m.woodC < 200 && m.energy < 230000 &&
      Math.abs(m.pressure) < 400 && !this.flashAt
    const stable = safe ? (this.run?.stable ?? 0) + 1 : 0
    // Allow the physical front to travel through the room before ending.
    const outcome = this.flashAt && frame.tick >= this.flashAt + 40 ? 'flash'
      : stable >= 60 ? 'saved' : remaining <= 0 ? 'timeout' : undefined
    const score = outcome === 'saved' ? Math.round(400 + (m.broken ? 0 : 200) +
      200 * remaining/(35*60) + 200/(1+spent/5000)) : 0
    const before = this.run
    this.run = { ...m, seconds: Math.max(0,Math.ceil(remaining/60)), score, stable, outcome }
    if (this.flashAt === frame.tick) return '烟气起火！观察火焰传播与压力回升。'
    if (before && before.woodC >= 200 && m.woodC < 200) return '木箱已降温。切换到启扉开窗，观察余烟。'
    if (before?.sealed && !m.sealed) return '已通风，观察烟气和氧气的变化。'
  }

  read(frame: WorldFrame) {
    const smoke: SmokeProgress = this.run ?? { ...measure(frame), seconds:35, stable:0, score:0 }
    const label = smoke.seconds + 's · 木箱 ' + Math.round(smoke.woodC) + '°C · 氧 ' + (100*smoke.oxygen).toFixed(1) + '%'
    const value = ((smoke.woodC < 200 ? 1 : 0) + (!smoke.sealed ? 1 : 0) + smoke.stable / 60) / 3
    return { label, smoke, value, marks:this.landmarks(), finished:this.finished }
  }
}
