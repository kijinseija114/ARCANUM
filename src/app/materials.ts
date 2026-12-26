import { emit } from '../bytecode'
import { compile } from '../compiler'
import type { SceneBody } from '../contracts'
import { createVM } from '../vm'
import { createWorld } from '../world'

export type Sample = 'Cube' | 'Ice' | 'Metal' | 'Glass' | 'Stone'
export interface LabRecipe {
  material: Sample
  heat: number
  transfer: number
  contact?: boolean
  speed: number
}

export const presets: Record<Sample, LabRecipe> = {
  Cube: { material: 'Cube', heat: 30000, transfer: 0, speed: 0 },
  Ice: { material: 'Ice', heat: 6000, transfer: 0, speed: 0 },
  Metal: { material: 'Metal', heat: 1800, transfer: 96, speed: 0 },
  Glass: { material: 'Glass', heat: 0, transfer: 0, speed: 24 },
  Stone: { material: 'Stone', heat: 6000, transfer: 0, speed: 0 },
}

export const specimens = {
  Cube: { size: .42, lesson: '引燃', hint: '把加热量降到 27,000 MP，木箱还会着火吗？' },
  Ice: { size: .22, lesson: '融化', hint: '慢慢增加热量。冰从哪一刻开始融化，又在什么时候冒出蒸汽？' },
  Metal: { size: .18, lesson: '传热', hint: '试着把传热调到零，让金属和冰贴在一起。' },
  Glass: { size: .25, lesson: '破裂', hint: '玻璃落地会碎吗？试着改变落下的速度。' },
  Stone: { size: .35, lesson: '对照', hint: '给冰和岩石同样多的热量，比较它们的温度。' },
}

// Reserve mana for cooling, creation and upkeep (including seven extra fragments on impact).
export function heatLimit({ material, transfer, contact }: LabRecipe) {
  const heat = material === 'Cube' ? 31000 : material === 'Ice' ? 21000 : 28000
  return transfer || contact ? heat - 8000 : heat
}

// This is also the exact source installed as a new, editable workshop draft.
export function composeLab(r: LabRecipe) {
  const wood = r.material === 'Cube'
  const y = r.speed ? 3.7 : specimens[r.material].size + .01
  const ice = r.contact || !!r.transfer
  const iceX = r.contact ? (wood ? -4.25 : -.6) + specimens[r.material].size + specimens.Ice.size + .002 : .7
  const iceZ = r.contact && wood ? .65 : 3.2
  const lines = [
    '// 工坊材料实验 · 60 步为一秒，观察七秒。',
    'spell MatterLab() {',
    '    mana_limit(32768);',
    ...(wood ? [
      '    // 取用试验场左侧木箱中已有的燃料。',
      '    let boxes = query_sphere(vec3(-4.25, 0.42, 0.65), 0.1);',
      '    if len(boxes) == 0 { return; }',
      '    let sample = boxes[0];',
    ] : [
      `    let site = vec3(-0.6, ${y.toFixed(2)}, 3.2);`,
      `    let sample = summon(${r.material}, site);`,
    ]),
    ...(ice ? ['    let sink = summon(Ice, vec3(' + iceX.toFixed(3) + ', 0.23, ' + iceZ + '));'] : []),
    '    wait_ticks(30);',
    `    let input = ${r.heat};`,
    '    if input > 0 { heat(sample, input); }',
    ...(r.speed ? [`    set_velocity(sample, vec3(0, -${r.speed}, 0));`] : []),
    ...(r.transfer ? [
      '    wait_ticks(90);',
      '    if is_alive(sample) && is_alive(sink) && temperature_of(sample) > temperature_of(sink)',
      '        && distance(sample.position, sink.position) <= 8.0 {',
      `        transfer_heat(sample, sink, ${r.transfer});`,
      '    }',
      '    wait_ticks(300);',
    ] : ['    wait_ticks(390);']),
    ...(ice ? ['    if is_alive(sink) { destroy(sink); }'] : []),
    ...(!wood ? ['    if is_alive(sample) { destroy(sample); }'] : []),
    '}',
  ]
  return lines.join('\n') + '\n'
}

type Reading = { tick: number; sample?: number; sink?: number }
export type LabResult = Awaited<ReturnType<typeof measureLab>>

export async function measureLab(recipe: LabRecipe, signal?: AbortSignal) {
  const source = composeLab(recipe)
  const result = compile(source)
  if (!result.ir) throw new Error(result.diagnostics[0]?.message ?? '实验编译失败')
  const world = await createWorld()
  try {
    const vm = createVM(emit(result.ir), world)
    vm.start()
    const readings: Reading[] = []
    let specimen: SceneBody | undefined, sink: SceneBody | undefined
    let peak = -Infinity, fragments = 0
    for (let tick = 1; tick <= 425 && vm.status === 'running'; tick++) {
      if (tick % 60 === 0 && signal) await new Promise(resolve => setTimeout(resolve, 0))
      signal?.throwIfAborted()
      vm.tick(world.frame.collisions)
      if (vm.status !== 'running') {
        const trap = vm.inspect().trap
        if (trap) throw new Error(trap.message)
      }
      const frame = world.step()
      if (tick === 1) {
        const created = frame.bodies.filter(b => b.role === 'summoned')
        specimen = recipe.material === 'Cube'
          ? frame.bodies.find(b => b.role === 'test' && b.shape === 'Cube') : created[0]
        if (recipe.transfer || recipe.contact) sink = created.at(-1)
        if (!specimen || ((recipe.transfer || recipe.contact) && !sink)) throw new Error('未找到实验样品')
      }
      // Preserve the final measurable readings when the program cleans up.
      const sample = frame.bodies.find(b => b.handle.id === specimen?.handle.id)
      const receiver: SceneBody | undefined = sink && frame.bodies.find(b => b.handle.id === sink?.handle.id)
      if (sample) specimen = sample
      if (receiver) sink = receiver
      if (sample?.temperatureC !== undefined) peak = Math.max(peak, sample.temperatureC)
      fragments = Math.max(fragments, frame.bodies.filter(b => b.fragment).length)
      if (tick <= 420) readings.push({ tick, sample: sample?.temperatureC, sink: receiver?.temperatureC })
    }
    const matter = world.frame.matter
    if (vm.status !== 'completed' || !matter || !specimen || !Number.isFinite(peak)) {
      throw new Error('没有完整的材料测量结果')
    }
    return { source, readings, specimen, sink, peak, fragments, matter, mana: vm.budget.mana - vm.inspect().mana }
  } finally { world.dispose() }
}
