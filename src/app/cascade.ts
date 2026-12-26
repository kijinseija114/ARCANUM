import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3 } from '../contracts'
import { createVM } from '../vm'
import { createFieldWorld } from '../world'
import { ATM, boilingPoint } from '../world/atmosphere'

export const cases = [
  { name: '下坡闭阀', incline: .2, mana: 11500, valve: 0 },
  { name: '反转坡向', incline: -.2, mana: 11500, valve: 0 },
  { name: '停止加热', incline: .2, mana: 0, valve: 0 },
  { name: '打开阀门', incline: .2, mana: 11500, valve: 1 },
]
export type Setup = typeof cases[number]
export const duration = 175
export const rating = 5600
export type Series = Awaited<ReturnType<typeof measureCascade>>

export async function measureCascade({ incline, mana, valve }: Setup, signal?: AbortSignal) {
  const d = 45 * incline
  const center = vec3(.8, .46, 0)
  const recipe = compile(`spell Channel(target: Entity) {
    mana_limit(16384);
    set_valve(cast_aim(), ${valve.toFixed(1)});
    ${mana ? 'heat(target, ' + mana + ');' : ''}
  }`)
  if (!recipe.ir) throw new Error(recipe.diagnostics[0]?.message ?? '试验法术编译失败')
  const w = await createFieldWorld({
    obstacles: [], elevation: new Float32Array([d, d, -d, -d]),
    props: [
      { role: 'test', shape: 'Ice', position: vec3(0, .22, 0) },
      { role: 'fixed', shape: 'Stone', material: 'Metal', position: vec3(1.1, .38 - 1.1 * incline, 0), heatJ: 650000 },
    ],
    chambers: [{ center, half: vec3(1.5, .96, .76), burstPa: rating, valve: 0, portArea: .04 }],
  })
  try {
    const cast = w.openCast({ id: 1, origin: center, aim: center, ground: true, caster: () => center })
    const vm = createVM(emit(recipe.ir), cast)
    vm.start(w.frame.bodies[0].handle)
    const frames = []
    let peakPa = 0
    for (let i = 0; i <= duration; i++) {
      if (signal && i % 50 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      if (i && vm.status === 'running') vm.tick(w.frame.collisions)
      if (vm.status === 'trapped') throw new Error(vm.inspect().trap?.message)
      const f = i ? w.step() : w.frame
      const c = f.chambers![0], s = f.matter!
      const burst = f.effects.find(e => e.type === 'rupture')
      const pressure = burst?.strength ?? c.pressurePa - ATM
      peakPa = Math.max(peakPa, pressure)
      frames.push({ tick: i, pressure, peakPa, steam: c.steamKg, vapor: s.evaporatedKg, contact: s.contactJ,
        boiling: boilingPoint(ATM + pressure),
        temperature: f.bodies[1].temperatureC!, broken: c.ruptured, liquid: f.water ?? [], ice: f.bodies[0], workJ: s.gasWorkJ,
        lid: f.bodies.find(b => b.role === 'debris')?.position })
    }
    return frames
  } finally { w.dispose() }
}
