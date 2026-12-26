import { describe, expect, it } from 'vitest'
import guide from '../../docs/STRESS.md?raw'
import { emit } from '../../src/bytecode'
import { decode, deserialize, encode, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { vec3, type Substance } from '../../src/contracts'
import { createVM } from '../../src/vm'
import { createFieldWorld, createWorld } from '../../src/world'
import { resetStress, stressStep } from '../../src/world/stress'

type Specimen = Parameters<typeof resetStress>[0]

function specimen(heat: number, material: Substance = 'Glass'): Specimen {
  const sample: Specimen = {
    role: 'test', shape: 'Cube', material, size: .42, thermalMass: 1, heat,
    integrity: 1, dynamic: true, fragment: false, stressPa: 0,
  }
  resetStress(sample)
  return sample
}

const glassJ = (tempC: number) => (tempC - 20) * 840
const glassPaPerK = 70e9 * 9e-6 / .78

describe('表层与芯部之间的热应力', () => {
  it('等温玻璃即使预热到 600 °C 也没有拉应力，冷暖试样互不影响', () => {
    const hot = specimen(glassJ(600)), cold = specimen(glassJ(0))
    for (let i = 0; i < 120; i++) stressStep([hot, cold])
    for (const b of [hot, cold]) {
      expect(b.stressPa).toBe(0)
      expect(b.integrity).toBe(1)
    }
  })

  it('升温时芯部受拉，恒焓时按两层热容与导热率指数松弛', () => {
    const glass = specimen(0)
    glass.heat = glassJ(50)
    stressStep([glass])
    const initial = glass.stressPa
    expect(initial).toBeCloseTo(glassPaPerK * 30 * 2 / 3, 5)
    const area = 6 * .84 ** 2 * .6 ** (2 / 3)
    const tau = .4 * .6 * 840 / (area / (.4 * .42))
    for (let i = 0; i < 60; i++) stressStep([glass])
    expect(glass.stressPa).toBeCloseTo(initial * Math.exp(-1 / tau), 4)
    expect(glass.heat).toBe(glassJ(50))
    expect(glass.integrity).toBe(1)
  })

  it('相同初末温度与总移热量下，急冷使表面断裂，缓冷保留完整性', () => {
    const fast = specimen(glassJ(200)), slow = specimen(glassJ(200))
    fast.heat = glassJ(120)
    stressStep([fast])
    let peak = 0
    for (let i = 1; i <= 1800; i++) {
      slow.heat = glassJ(200 - 80 * i / 1800)
      stressStep([slow])
      peak = Math.max(peak, slow.stressPa)
    }
    expect(slow.heat).toBe(fast.heat)
    expect(fast.stressPa).toBeCloseTo(glassPaPerK * 80, 4)
    expect(fast.integrity).toBe(0)
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThan(42e6)
    expect(slow.integrity).toBe(1)
  })

  it('一步大幅淬冷保留表层触及下限时的峰值，后续碎片不会反复开裂', () => {
    const b = specimen(glassJ(200))
    b.heat = glassJ(0)
    stressStep([b])
    // The skin hits -10 °C when the mean reaches 95 °C. Its final
    // offset of -10 K alone would miss the fracture during the step.
    expect(b.stressPa).toBeCloseTo(105 * glassPaPerK, 4)
    expect(b.integrity).toBe(0)
    b.fragment = true
    stressStep([b])
    expect(b.stressPa).toBe(0)
    expect(b.heat).toBe(glassJ(0))
  })

  it('熔化和再凝固释放旧应力，正常木箱升温不会因脆断提前解体', () => {
    const metal = specimen(0, 'Metal'), wood = specimen(0, 'Wood')
    metal.heat = 45000
    wood.heat = 500000
    stressStep([metal, wood])
    expect(metal.stressPa).toBeGreaterThan(0)
    expect(wood.stressPa).toBeGreaterThan(0)
    expect(wood.integrity).toBe(1)
    for (const heat of [120000, 180000, 0]) {
      metal.heat = heat
      stressStep([metal])
      expect(metal.stressPa).toBe(0)
      expect(metal.integrity).toBe(1)
    }
  })
})

describe('工坊接口与物理世界', () => {
  it.each([
    [300, 154.97, 38.34, false],
    [720, 107.93, 47.12, true],
    [1440, 65.16, 39.24, false],
  ] as const)('直接运行手册示例，等待 %i 步后急冷', async (delay, beforeC, peakMPa, breaks) => {
    const source = guide.split('```arc')[1].split('```')[0]
    const result = compile(source.replace('wait_ticks(720)', `wait_ticks(${delay})`))
    expect(result.diagnostics).toEqual([])
    const world = await createWorld()
    try {
      const vm = createVM(emit(decode(deserialize(serialize(encode(result.ir!))))), world)
      vm.start()
      let flash = false
      for (let i = 0; i < delay + 100 && vm.status === 'running'; i++) {
        vm.tick(world.frame.collisions)
        const frame = world.step()
        if (i === delay - 1 || i === delay) {
          const pane = frame.bodies.find(b => b.role === 'summoned' && b.material === 'Glass')!
          if (i === delay - 1) {
            expect(pane.position.y).toBeCloseTo(1,5)
            expect(pane.temperatureC).toBeCloseTo(beforeC, 1)
          } else expect(pane.stressPa! / 1e6).toBeCloseTo(peakMPa, 1)
        }
        if (frame.effects.some(e => e.type === 'light')) flash = true
      }
      expect(vm.status).toBe('completed')
      expect(world.entityCount).toBe(0)
      expect(world.frame.matter!.fractures).toBe(Number(breaks))
      expect(flash).toBe(breaks)
    } finally { world.dispose() }
  })

  it('预热玻璃在第一步保留等温基准，常规散热和小幅热扰动不造成破裂', async () => {
    const world = await createFieldWorld({ obstacles: [], props: [
      { role: 'test', shape: 'Cube', material: 'Glass', position: vec3(0, .42, 0), heatJ: glassJ(250) },
    ] })
    try {
      const origin = vec3(0, 1, 2)
      const host = world.openCast({ id: 1, origin, aim: vec3(0, .42, 0), caster: () => origin, ground: false })
      const glass = world.frame.bodies[0].handle
      expect(host.call('stress_of', [glass])).toBe(0)
      expect(world.step().bodies[0].stressPa).toBeLessThan(1e6)
      host.call('heat', [glass, 64n])
      const frame = world.step()
      expect(frame.bodies[0].stressPa).toBeGreaterThan(0)
      expect(frame.bodies[0].integrity).toBe(1)
      expect(frame.matter!.fractures).toBe(0)
    } finally { world.dispose() }
  })

  it('真实字节码移热后读到破裂帧峰值，保留主体句柄、质量与热收支', async () => {
    const result = compile(`spell Quench(target: Entity) {
      let ice = query_sphere(vec3(2, 0.42, 0), 0.1)[0];
      transfer_heat(target, ice, 600);
      wait_ticks(1);
      if stress_of(target) >= 42000000.0 && integrity_of(target) == 0.0 {
        emit_light(target.position, color(1, 0.5, 0.1), 3);
      }
    }`)
    expect(result.diagnostics).toEqual([])
    const code = emit(decode(deserialize(serialize(encode(result.ir!)))))
    const world = await createFieldWorld({ obstacles: [], props: [
      { role: 'test', shape: 'Cube', material: 'Glass', position: vec3(0, .42, 0), heatJ: glassJ(200) },
      { role: 'test', shape: 'Cube', material: 'Ice', position: vec3(2, .42, 0) },
    ] })
    try {
      const origin = vec3(0, 1, 2)
      const host = world.openCast({ id: 1, origin, aim: vec3(0, .42, 0), caster: () => origin, ground: true })
      const glass = world.frame.bodies[0].handle
      const vm = createVM(code, host)
      vm.start(glass)
      vm.tick()
      expect(vm.inspect().trap).toBeUndefined()
      expect(host.call('stress_of', [glass])).toBe(0)
      const frame = world.step()
      const parts = frame.bodies.filter(b => b.material === 'Glass')
      expect(frame.matter!.fractures).toBe(1)
      expect(frame.effects.filter(e => e.type === 'fracture')).toHaveLength(1)
      expect(parts.length).toBeGreaterThan(1)
      expect(parts.reduce((m, b) => m + b.massKg!, 0)).toBeCloseTo(1, 6)
      expect(parts.every(b => b.fragment && b.integrity === 0)).toBe(true)
      const peak = parts.find(b => b.handle.id === glass.id)!.stressPa!
      expect(peak).toBeGreaterThan(42e6)
      expect(host.call('stress_of', [glass])).toBe(peak)
      const total = frame.bodies.reduce((q, b) => q + b.thermalJ!, 0)
      expect(total + frame.matter!.ambientJ).toBeCloseTo(glassJ(200) + frame.matter!.impactJ, 5)
      vm.tick(frame.collisions)
      expect(vm.inspect().status).toBe('completed')
      const next = world.step()
      expect(next.effects.some(e => e.type === 'light' && e.strength === 3)).toBe(true)
      expect(next.bodies.find(b => b.handle.id === glass.id)!.stressPa).toBe(0)
    } finally { world.dispose() }
  })
})
