import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3, type WaterCell } from '../contracts'
import { createVM } from '../vm'
import { createFieldWorld, type FieldOptions } from '../world'
import { coldEnergy } from '../world/enthalpy'

export interface Trim { grams: number; impulse: number; brake: boolean }
export const standard: Trim = { grams: 500, impulse: .18, brake: false }
export const tank = { half: .11, height: .38, radius: .045, hold: 60, duration: 120 }
export const band = { lower: 120, upper: 200, peak: 300, seconds: .5, speed: .18 }
const release = vec3(0, .34, 0)

// Pre-melt six 1.5 kg feed samples in the same open tank. The three
// columns begin at 12, 20 and 28 °C and exchange heat as they move.
function vessel({ grams }: Trim): FieldOptions {
  const { half, height, radius } = tank
  const water = Array.from({ length: 6 }, (_, i) => {
    const column = i % 3 - 1, row = Math.floor(i / 3) - .5
    return {
      role: 'test' as const, shape: 'Ice' as const, massKg: 1.5, size: .03,
      heatJ: coldEnergy(1.5) + column * 8 * 1.5 * 4180,
      position: vec3(column * .064, .125 + row * .10, row * .052),
    }
  })
  return {
    obstacles: [-1, 1].flatMap(sign => [
      { x: sign * (half + .01), halfX: .01, z: 0, halfZ: half + .02, height },
      { z: sign * (half + .01), halfZ: .01, x: 0, halfX: half, height },
    ]),
    props: [
      { role: 'test', shape: 'Stone', material: 'Metal', size: radius, massKg: grams / 1000, position: release },
      ...water,
    ],
  }
}

// Run an actual compiled sensor spell. The tank and sample belong to
// the experiment, so this snippet expects an existing target handle.
export function trimSpell(trim: Trim) {
  const lines = [
    'spell Sounding(ball: Entity) {',
    '    mana_limit(4096);',
    '    set_gravity(ball, 0.0);',
    '    wait_ticks(' + tank.hold + ');',
    '    set_gravity(ball, 1.0);',
  ]
  if (trim.impulse > 0) lines.push('    apply_impulse(ball, vec3(0, -' + trim.impulse.toFixed(2) + ', 0));')
  if (trim.brake) lines.push(
    '    for sample in 0..60 {',
    '        let down = -ball.velocity.y;',
    '        if displaced_of(ball) > 0.00001 && buoyancy_of(ball) > 0.0 && down > 0.0 {',
    '            apply_impulse(ball, vec3(0, down * mass_of(ball) * 0.9, 0));',
    '            return;',
    '        }',
    '        wait_ticks(1);',
    '    }',
  )
  lines.push('}')
  return lines.join('\n')
}

export interface BuoyFrame {
  tick: number
  x: number
  y: number
  speed: number
  volume: number
  buoyancy: number
  water: readonly WaterCell[]
  coolest: number
  warmest: number
}
export type Trial = Awaited<ReturnType<typeof measureBuoy>>

export async function measureBuoy(trim: Trim, signal?: AbortSignal, progress?: (fraction: number) => void) {
  signal?.throwIfAborted()
  const source = trimSpell(trim)
  const spell = compile(source)
  if (!spell.ir) throw new Error(spell.diagnostics[0]?.message ?? '浮标实验编译失败')
  const world = await createFieldWorld(vessel(trim))
  try {
    const host = world.openCast({ id: 1, ground: true, origin: release, aim: release, caster: () => release })
    const vm = createVM(emit(spell.ir), host)
    const ball = world.frame.bodies[0].handle
    vm.start(ball)
    const frames: BuoyFrame[] = []
    let contact = -1, brake = -1, bottom = -1, peak = 0
    const { duration, hold, radius } = tank
    for (let tick = 1 - hold; tick <= duration; tick++) {
      if (tick % 12 === 0 && signal) {
        progress?.((tick + hold) / (hold + duration))
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      if (vm.status === 'running') vm.tick(world.frame.collisions)
      if (vm.status === 'trapped') throw new Error(vm.inspect().trap?.message)
      const frame = world.step()
      if (tick < 0) continue
      const body = frame.bodies[0], water = frame.water ?? []
      if (!water.length || body.handle.id !== ball.id || body.fragment) throw new Error('试件或水槽状态异常')
      const volume = (body.displacedM3 ?? 0) * 1e6
      if (contact < 0 && volume > 0) contact = tick
      if (bottom < 0 && body.position.y <= radius + .001) bottom = tick
      if (tick > 1 && frame.effects.some(e => e.type === 'impulse')) brake = tick
      let coolest = Infinity, warmest = -Infinity
      for (const p of water) {
        coolest = Math.min(coolest, p.temperatureC)
        warmest = Math.max(warmest, p.temperatureC)
      }
      frames.push({
        tick, x: body.position.x, y: body.position.y, speed: body.velocity.y, volume,
        buoyancy: body.buoyancyN ?? 0, water, coolest, warmest,
      })
      if (volume > frames[peak].volume) peak = tick
    }
    const tail = frames.slice(-Math.round(band.seconds * 60))
    const mean = tail.reduce((sum, f) => sum + f.volume, 0) / tail.length
    const speed = Math.sqrt(tail.reduce((sum, f) => sum + f.speed ** 2, 0) / tail.length)
    const outcome = bottom >= 0 ? 'bottom' : mean < band.lower ? 'light' : mean > band.upper ? 'heavy' :
      frames[peak].volume > band.peak ? 'surge' : speed > band.speed ? 'unstable' : 'passed'
    return { trim, frames, contact, peak, brake, bottom, mean, speed, outcome, source,
      mana: vm.budget.mana - vm.inspect().mana } as const
  } finally { world.dispose() }
}
