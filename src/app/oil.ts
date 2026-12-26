import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3 } from '../contracts'
import { createVM } from '../vm'
import { createFieldWorld } from '../world'
import { ATM } from '../world/atmosphere'

export interface FilmPlan { speed: number; oilMP: number; pulse: boolean }
export const initialFilm: FilmPlan = { speed: 2, oilMP: 1250, pulse: true }
export const filmDuration = 180
export const pilotTick = 61
const origin = vec3(-.09,.185,0)
const aim = vec3(-.09,.091,0)
export const filmTarget = .020

export function filmSpell({ speed, oilMP, pulse }: FilmPlan) {
  if (!Number.isFinite(speed) || speed < 0 || speed > 4 || !Number.isInteger(oilMP) || oilMP < 0 || oilMP > 2000)
    throw new RangeError('浮油实验参数超出量程')
  return [
    'spell Drift(ball: Entity) {',
    '    mana_limit(12000);',
    '    let surface = cast_aim();',
    '    if oil_at(surface) <= 0.0 { return; }',
    ...(oilMP ? ['    heat_fuel(surface, ' + oilMP + ');'] : []),
    ...(speed ? ['    set_velocity(ball, vec3(' + speed.toFixed(2) + ', 0, 0));'] : []),
    ...(pulse ? [
      '    wait_ticks(' + (pilotTick - 1) + ');',
      '    heat_air(cast_origin(), 9200);',
    ] : []),
    '}',
  ].join('\n')
}

export type FilmRun = Awaited<ReturnType<typeof measureFilm>>
export async function measureFilm(plan:FilmPlan = initialFilm, signal?:AbortSignal) {
  signal?.throwIfAborted()
  const source = filmSpell(plan)
  const built = compile(source)
  if (!built.ir) throw new Error(built.diagnostics[0]?.message ?? '浮油实验编译失败')
  const basin = { center:vec3(0,0,0), nx:16, nz:5, dx:.06, rimM:.155, depthM:.09,
    oil:[{x:aim.x, z:0, kg:.1}] }
  const w = await createFieldWorld({basins:[basin],obstacles:[],
    chambers:[{center:vec3(0,.24,0),half:vec3(.64,.24,.24),burstPa:5000000}],
    props:[{role:'test',shape:'Stone',size:.068,massKg:.75,position:vec3(-.31,.19,0)}]})
  try {
    const host = w.openCast({id:1,origin,aim,caster:()=>origin,ground:true})
    const vm = createVM(emit(built.ir),host)
    vm.start(w.frame.bodies[0].handle)
    let peak = 0, first = -1, contact = -1
    const frames = []
    for (let t=0;t<=filmDuration;t++) {
      if (t%30===0 && signal) {
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
      }
      if (t && vm.status==='running') vm.tick(w.frame.collisions)
      if (vm.status==='trapped') throw new Error(vm.inspect().trap?.message)
      const f=t ? w.step() : w.frame
      const air=f.chambers![0], cells=f.basins![0].cells, ball=f.bodies[0]
      const right = cells.reduce((s,c)=>c.x>0?s+(c.oilKg??0):s,0)
      const kg = cells.reduce((s,c)=>s+(c.oilKg??0),0)
      const temp = kg ? cells.reduce((s,c)=>s+(c.oilKg??0)*(c.oilTemperatureC??0),0)/kg : 0
      const heat = f.matter?.gasBurnJ ?? 0
      frames.push({t, right, kg, temp, heat, x:ball.position.x, y:ball.position.y, z:ball.position.z,
        depth: Float32Array.from(cells,c=>c.oilM??0), level: Float32Array.from(cells,c=>c.level),
        vapor:air.fuelVaporKg??0, oxygen:air.oxygen, gauge:air.pressurePa-ATM,
        burning:!!air.gasBurnJ, burned:f.matter?.fuelBurnedKg??0,
        spilled:f.matter?.oilSpilledKg??0, escaped:f.matter?.escapedFuelKg??0})
      if (heat && first<0) first=t
      if (contact<0 && ball.displacedM3) contact=t
      if (right>frames[peak].right) peak=t
    }
    const outcome = first>=0 ? 'burn' : !plan.pulse ? 'control' : frames[peak].right<filmTarget ? 'short' : 'passed'
    return {plan,peak,first,contact,source,frames,outcome,basin,mana:vm.budget.mana-vm.inspect().mana} as const
  } finally { w.dispose() }
}
