import { afterEach, describe, expect, it } from 'vitest'
import foundry from '../../docs/examples/Foundry.arc?raw'
import { compile } from '../../src/compiler'
import { encode, decode, serialize, deserialize } from '../../src/circle'
import { emit } from '../../src/bytecode'
import { createVM } from '../../src/vm'
import { vec3, type BodyKind, type EntityHandle } from '../../src/contracts'
import { createFieldWorld, createWorld, type FieldWorld, type FieldOptions } from '../../src/world'

const worlds: FieldWorld[] = []
afterEach(() => { for (const world of worlds.splice(0)) world.dispose() })

async function setup(props: FieldOptions['props'] = []) {
  const world = await createFieldWorld({ props, obstacles: [] })
  worlds.push(world)
  const origin = vec3(0, 1, 3)
  const open = (id: number) => world.openCast({ id, origin, aim: vec3(0, 1, 0), ground: true, caster: () => origin })
  const host = open(1)
  const sample = (kind: BodyKind, x = 0) => host.call('summon', [kind, vec3(x, 2, 0)]) as EntityHandle
  return { world, open, host, sample }
}

describe('材料量纲与相变', () => {
  it('露天热块只向本步落在表面的有限雨水放热，架在上面的冷块能挡雨', async () => {
    const hot = { role: 'test', shape: 'Cube', material: 'Metal', position: vec3(0, .42, 0), heatJ: 81000 } as const
    const cover = { role: 'fixed', shape: 'Cube', position: vec3(0, 2, 0) } as const
    const dry = await setup([hot])
    const wet = await setup([hot])
    const roof = await setup([hot, cover])
    wet.world.setPrecipitation!(1, 0)
    roof.world.setPrecipitation!(1, 0)
    const dryFrame = dry.world.step(), wetFrame = wet.world.step(), roofFrame = roof.world.step()
    const q = .84 ** 2 * 12 / 3600 / 60 * (80 * 4180 + 2256000)
    expect(wetFrame.matter!.precipitationJ).toBeCloseTo(q, 6)
    expect(dryFrame.bodies[0].thermalJ! - wetFrame.bodies[0].thermalJ!).toBeCloseTo(q, 6)
    expect(roofFrame.matter!.precipitationJ).toBe(0)
    expect(roofFrame.bodies[0].thermalJ).toBe(dryFrame.bodies[0].thermalJ)
    expect(wetFrame.bodies[0].thermalJ! + wetFrame.matter!.ambientJ).toBeCloseTo(hot.heatJ, 6)
  })

  it('雨水在冰面放热，落雪从常温木材取热，环境交换量可正可负', async () => {
    const { world } = await setup([{ role: 'test', shape: 'Cube', material: 'Ice', position: vec3(0, .42, 0) }])
    world.setPrecipitation!(1, 0)
    const rain = world.step()
    expect(rain.matter!.precipitationJ).toBeLessThan(0)
    expect(rain.bodies[0].thermalJ! + rain.matter!.ambientJ).toBeCloseTo(0, 6)
    const snowy = await setup([{ role: 'test', shape: 'Cube', position: vec3(0, .42, 0) }])
    snowy.world.setPrecipitation!(0, 1)
    expect(() => snowy.world.setPrecipitation!(1, NaN)).toThrow()
    const snow = snowy.world.step()
    expect(snow.matter!.precipitationJ).toBeGreaterThan(0)
    expect(snow.bodies[0].temperatureC).toBeLessThan(20)
    expect(snow.bodies[0].thermalJ! + snow.matter!.ambientJ).toBeCloseTo(0, 6)
  })

  it('铸造示例经符文图往返，燃烧、熔化、熄火和喷气后热量收支相符', async () => {
    const compiled = compile(foundry)
    expect(compiled.ir, JSON.stringify(compiled.diagnostics)).toBeDefined()
    const code = emit(decode(deserialize(serialize(encode(compiled.ir!)))))
    const world = await createWorld()
    try {
      const vm = createVM(code, world)
      const events: string[] = []
      vm.start()
      for (let i = 0; i < 600 && vm.status === 'running'; i++) {
        vm.tick(world.frame.collisions)
        for (const e of world.step().effects) {
          if (['ignite', 'extinguish', 'melt', 'impulse'].includes(e.type)) events.push(e.type)
        }
      }
      expect(vm.status).toBe('completed')
      expect(events).toEqual(['ignite', 'extinguish', 'melt', 'impulse'])
      expect(code.mana - vm.inspect().mana).toBe(30510)
      const { bodies, magic, matter } = world.frame
      expect(matter!.chemicalJ).toBe(327000)
      expect(matter!.transferJ).toBeCloseTo(240592.34, 1)
      const vented = magic!.physics!.ventedJ
      expect(vented).toBe(1024)
      const stored = bodies.reduce((total, b) => total + (b.thermalJ ?? 0), 0)
      // Heat moved between bodies is internal. Dismissal and venting export it.
      expect(stored + matter!.ambientJ + matter!.removedHeatJ + vented)
        .toBeCloseTo(matter!.heatingJ + matter!.chemicalJ + matter!.impactJ, 5)
    } finally { world.dispose() }
  })

  it('同一份热按实际质量与比热产生不同温升，查询不改变热量', async () => {
    const { host, sample } = await setup()
    const materials = [['Cube', 1600], ['Stone', 1120], ['Glass', 420], ['Metal', 157.5]] as const
    for (const [i, [kind, capacity]] of materials.entries()) {
      const b = sample(kind, i)
      host.call('heat', [b, 500n])
      expect(host.call('heat_capacity_of', [b])).toBeCloseTo(capacity)
      expect(host.call('temperature_of', [b])).toBeCloseTo(20 + 8000 / capacity)
      expect(host.call('heat_of', [b])).toBe(8000)
    }
    expect(host.matter!.heatingJ).toBe(32000)
  })

  it('冰先升温再熔化，再以水的比热升温，汽化平台有限', async () => {
    const { host, sample } = await setup()
    const ice = sample('Ice')
    const add = (mp: bigint) => host.call('heat', [ice, mp])
    expect(host.call('temperature_of', [ice])).toBe(-10)
    add(300n)
    expect(host.call('temperature_of', [ice])).toBeCloseTo(-10 + 4800 / 525)
    add(2700n)
    expect(host.call('temperature_of', [ice])).toBe(0)
    expect(host.call('melt_of', [ice])).toBeCloseTo((48000 - 5250) / 83500)
    add(3000n)
    expect(host.call('temperature_of', [ice])).toBeCloseTo((96000 - 88750) / 1045)
    expect(host.call('melt_of', [ice])).toBe(1)
    add(20000n)
    expect(host.call('temperature_of', [ice])).toBe(100)
    expect(host.call('vapor_of', [ice])).toBeCloseTo((416000 - 193250) / 564000)
    add(22000n)
    expect(host.call('vapor_of', [ice])).toBe(1)
    expect(host.call('temperature_of', [ice])).toBeGreaterThan(100)
  })

  it('生成冰块先为制冷买单，高处额外支付提升势能', async () => {
    const { host } = await setup()
    for (const [kind, kg, work] of [['Stone', 1.4, 1792], ['Ice', .25, 109650 + 300], ['Metal', .35, 1680]] as const) {
      const price = (y: number) => Number(host.call('creation_cost', [kind, vec3(0, y, 0)]))
      expect(price(0)).toBe(32 + Math.ceil(work / 16))
      expect(price(40)).toBe(32 + Math.ceil((work + kg * 9.81 * 40) / 16))
      expect(price(-40)).toBe(price(0))
      expect(price(40)).toBeGreaterThan(price(0))
    }
    expect(host.matter!.creationMana).toBe(0)
  })

  it('熔化的冰块实际降低支撑高度且无法把环境冷量当成可用余热', async () => {
    const { host, world } = await setup([{ role: 'test', shape: 'Cube', material: 'Ice', position: vec3(0, .42, 0) }])
    const ice = world.frame.bodies[0].handle
    host.call('heat', [ice, 22400n])
    expect(host.call('vent', [ice, vec3(1, 0, 0)])).toBe(0)
    for (let i = 0; i < 90; i++) world.step()
    const b = world.frame.bodies[0]
    expect(b.meltFraction).toBe(1)
    expect(b.halfHeight).toBeCloseTo(.42 * .16)
    const water = world.frame.water!.filter(p => p.source.id === b.handle.id)
    const mass = water.reduce((kg, p) => kg + p.kg, 0)
    expect(mass).toBeCloseTo(1, 10)
    expect(b.position.y).toBeCloseTo(water.reduce((sum, p) => sum + p.position.y * p.kg, 0) / mass, 9)
    expect(b.massKg).toBe(1)
    expect(world.frame.matter!.melts).toBe(1)
  })

  it('等离子体补足点火热量，另一道法术用冰吸热，熄火后不再消耗木材', async () => {
    const { host, world, open } = await setup([
      { role: 'fixed', shape: 'Cube', material: 'Wood', position: vec3(0, .65, 0), heatJ: 444000 },
      { role: 'test', shape: 'Cube', material: 'Ice', position: vec3(2.5, .42, 0) },
    ])
    const [box, ice] = world.frame.bodies.map(b => b.handle)
    const shot = host.call('summon', ['Plasma', vec3(0, .65, 1.2)]) as EntityHandle
    host.call('charge', [shot, 1024n])
    host.call('set_velocity', [shot, vec3(0, 0, -45)])
    for (let i = 0; i < 8 && !host.call('is_burning', [box]); i++) world.step()
    expect(host.call('is_burning', [box])).toBe(true)
    const second = open(2)
    const q = second.call('transfer_heat', [box, ice, 720n])
    expect(q).toBe(184320)
    const fuel = host.call('fuel_of', [box])
    for (let i = 0; i < 30; i++) world.step()
    expect(host.call('is_burning', [box])).toBe(false)
    expect(host.call('fuel_of', [box])).toBe(fuel)
    expect(host.call('melt_of', [ice])).toBeGreaterThan(.45)
    expect(world.frame.matter).toMatchObject({ ignitions: 1, transferJ: 184320 })
  })
})
