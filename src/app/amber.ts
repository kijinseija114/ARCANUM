import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3, type AirFrame } from '../contracts'
import { testHut } from '../field/objectives/smoke'
import { createVM } from '../vm'
import { createFieldWorld } from '../world'
import { ATM } from '../world/atmosphere'

export interface AmberPlan { oil: number; air: number }
export const initialAmber: AmberPlan = { oil: 2500, air: 5200 }
export const observation = 360
export const preheat = 40
const center = vec3(0, 0, -1.2)
const aim = vec3(0, .001, -1.2)
const origin = vec3(0, .09, -1.2)

export function amberSpell({ oil, air }: AmberPlan) {
  if (![oil, air].every(Number.isSafeInteger) || oil < 0 || air < 0 || oil > 2500 || air > 6000)
    throw new RangeError('琥珀油实验法力超出量程')
  return [
    'spell Amber() {',
    '    mana_limit(8500);',
    '    let film = cast_aim();',
    '    let probe = cast_origin();',
    '    if fuel_at(film) <= 0.0 { return; }',
    ...(oil ? ['    heat_fuel(film, ' + oil + ');'] : []),
    '    wait_ticks(' + preheat + ');',
    '    if fuel_vapor_at(probe) <= 0.0 { return; }',
    ...(air ? ['    heat_air(probe, ' + air + ');'] : []),
    '}',
  ].join('\n')
}

interface AmberFrame {
  tick: number
  radius: number
  kg: number
  temperatureC: number
  vapor: number
  vaporKg: number
  burnedKg: number
  energyJ: number
  gauge: number
  oxygen: number
  concentrations: Float32Array
  flames: Uint8Array
}
export type AmberRun = Awaited<ReturnType<typeof measureAmber>>
export async function measureAmber(plan: AmberPlan = initialAmber, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const source = amberSpell(plan)
  const spell = compile(source)
  if (!spell.ir) throw new Error(spell.diagnostics[0]?.message ?? '琥珀油法术编译失败')
  const world = await createFieldWorld({ obstacles: testHut, props: [], fuelPools: [
    { center, radius: .22, kg: .1 },
  ] })
  try {
    const host = world.openCast({ id: 1, ground: true, origin, aim, caster: () => origin })
    const vm = createVM(emit(spell.ir), host)
    vm.start()
    const geometry = (world.frame.air ?? []).map(({ center, half }) => ({ center, half }))
    const probe = geometry.findIndex(({ center: c, half: h }) => Math.abs(c.x - origin.x) <= h.x + 1e-7 &&
      Math.abs(c.y - origin.y) <= h.y + 1e-7 && Math.abs(c.z - origin.z) <= h.z + 1e-7)
    const frames: AmberFrame[] = []
    let peak = 0, first = -1
    const density = (a: AirFrame) => (a.fuelVaporKg ?? 0) / (8 * a.half.x * a.half.y * a.half.z)
    for (let tick = 0; tick <= observation; tick++) {
      if (tick % 40 === 0 && signal) {
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      if (tick && vm.status === 'running') vm.tick(world.frame.collisions)
      if (vm.status === 'trapped') throw new Error(vm.inspect().trap?.message)
      const frame = tick ? world.step() : world.frame
      const air = frame.air ?? [], oil = frame.fuelPools?.[0]
      if (!oil || !air[probe]) throw new Error('没有找到琥珀油盘或空气单元')
      const gauge = air[probe].pressurePa - ATM
      const energyJ = frame.matter?.gasBurnJ ?? 0
      frames.push({
        tick, radius: oil.radius, kg: oil.kg, temperatureC: oil.temperatureC,
        vapor: density(air[probe]),
        vaporKg: air.reduce((s, a) => s + (a.fuelVaporKg ?? 0), 0),
        burnedKg: frame.matter?.fuelBurnedKg ?? 0, energyJ, gauge,
        oxygen: air[probe].oxygen,
        concentrations: Float32Array.from(air, density),
        flames: Uint8Array.from(air, a => Number((a.gasBurnJ ?? 0) > 0)),
      })
      if (gauge > frames[peak].gauge) peak = tick
      if (energyJ > 0 && first < 0) first = tick
    }
    const heat = frames[observation].energyJ
    const outcome = first < 0 ? 'cold' : frames[peak].gauge > 48000 ? 'pressure' :
      heat < 200000 ? 'low' : heat > 270000 ? 'high' : 'passed'
    return { plan, source, geometry, frames, peak, first, outcome, heat,
      mana: vm.budget.mana - vm.inspect().mana } as const
  } finally { world.dispose() }
}
