import { afterEach, describe, expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { decode, deserialize, encode, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type HostAPI, type SceneBody, type Substance } from '../../src/contracts'
import { createVM } from '../../src/vm'
import { createFieldWorld, type FieldOptions, type FieldWorld } from '../../src/world'

// Observe only the public VM, host calls, and completed physics frames.
const worlds: FieldWorld[] = []
afterEach(() => {
  for (const world of worlds.splice(0)) world.dispose()
})

function box(x: number, heatJ = 0, material: Substance = 'Wood') {
  return { role: 'test', shape: 'Cube', material, heatJ, position: vec3(x, .42, 0) } as const
}

async function arena(props: FieldOptions['props'], obstacles: FieldOptions['obstacles'] = []) {
  const world = await createFieldWorld({ props, obstacles })
  worlds.push(world)
  let serial = 0
  const origin = vec3(-1, 1, 1)
  const open = () => world.openCast({ id: ++serial, origin, aim: vec3(1, .42, 0), caster: () => origin, ground: false })
  const handles = world.frame.bodies.map(b => b.handle)
  return { world, open, handles }
}

function start(host: HostAPI, target: EntityHandle, body: string, mana: number) {
  const result = compile(`spell Audit(target: Entity) { ${body} }`)
  expect(result.diagnostics).toEqual([])
  const code = emit(decode(deserialize(serialize(encode(result.ir!)))))
  const vm = createVM(code, host, { mana })
  vm.start(target)
  return vm
}

const receiver = 'let sink = query_sphere(vec3(1, 0.42, 0), 0.1)[0];'

describe('材料操作的预扣和提交', () => {
  it('报价不生成实体，费用少 1 MP 不产生成形或提升功，足额才同时入账', async () => {
    const { world, handles: [target], open } = await arena([box(-1)])
    const observer = open()
    const site = vec3(0, 6, 0)
    const cost = Number(observer.call('creation_cost', ['Glass', site]))
    expect(cost).toBeGreaterThan(32)
    expect(observer.quoteMatter!('summon', ['Glass', site])).toBe(cost)
    expect(world.entityCount).toBe(0)
    const source = 'let glass = summon(Glass, vec3(0, 6, 0));'
    const short = start(open(), target, source, cost - 1)
    short.tick()
    expect(short.inspect()).toMatchObject({ mana: cost - 1, trap: { code: 'MANA_LIMIT' } })
    expect(world.entityCount).toBe(0)
    expect(world.step().effects.some(e => e.type === 'summon')).toBe(false)
    const paid = start(open(), target, source, cost)
    paid.tick()
    expect(paid.inspect()).toMatchObject({ mana: 0, status: 'running', entities: 1 })
    const ledger = world.step().matter!
    expect(ledger.liftJ).toBeGreaterThan(0)
    expect(ledger.formationJ).toBeCloseTo(1800)
    expect(ledger.liftJ + ledger.formationJ).toBeLessThanOrEqual((cost - 32) * 16)
  })

  it.each([
    ['heat(target, 5);', 4, 4],
    [receiver + 'transfer_heat(target, sink, 5);', 5, 4],
  ] as const)('预付不足时热量和账本均不变 · %s', async (source, budget, remaining) => {
    const { world, handles, open } = await arena([box(-1, 4000), box(1)])
    const observer = open()
    const vm = start(open(), handles[0], source, budget)
    vm.tick()
    expect(vm.inspect()).toMatchObject({ mana: remaining, trap: { code: 'MANA_LIMIT' } })
    expect(handles.map(h => observer.call('heat_of', [h]))).toEqual([4000, 0])
    expect(world.step().matter).toMatchObject({ transferJ: 0, heatingJ: 0 })
  })

  it('宿主拒绝零负数、越界和非整数参数，不能先改变材料再报错', async () => {
    const { open, handles: [from, to] } = await arena([box(-1, 4000), box(1)])
    const host = open()
    for (const amount of [0n, -1n, 32769n, 1.5, 1]) {
      expect(() => host.call('heat', [from, amount])).toThrow()
    }
    for (const amount of [0n, -1n, 4097n, 1.5, 1]) {
      expect(() => host.call('transfer_heat', [from, to, amount])).toThrow()
    }
    expect(host.call('heat_of', [from])).toBe(4000)
    expect(host.call('heat_of', [to])).toBe(0)
  })

  it('跨法术只读，不能用另一个法术的召唤物作为热库', async () => {
    const { handles: [to], open } = await arena([box(1)])
    const owner = open()
    const glass = owner.call('summon', ['Glass', vec3(-1, 1, 0)]) as EntityHandle
    owner.call('heat', [glass, 100n])
    const intruder = start(open(), glass, receiver + 'transfer_heat(target, sink, 3);', 8)
    intruder.tick()
    expect(intruder.inspect()).toMatchObject({ mana: 7, trap: { code: 'HOST_ERROR' } })
    expect(owner.call('heat_of', [glass])).toBe(1600)
    expect(owner.call('heat_of', [to])).toBe(0)
  })
})

describe('共享热源和外界边界', () => {
  it('两台 VM 同步唤醒只搬走平衡所需的热量，后执行者读到最新温度', async () => {
    const { world, open, handles: [from, to] } = await arena([box(-1, 1000), box(1)])
    const observer = open()
    const source = receiver + 'wait_ticks(1); transfer_heat(target, sink, 4);'
    const first = start(open(), from, source, 5), second = start(open(), from, source, 5)
    first.tick()
    second.tick()
    const frame = world.step()
    const stored = observer.call('heat_of', [from]) as number
    expect(stored).toBeGreaterThan(0)
    for (const vm of [first, second]) {
      vm.tick(frame.collisions)
      expect(vm.inspect()).toMatchObject({ status: 'completed', mana: 0 })
      expect(observer.call('heat_of', [from])).toBeCloseTo(stored / 2, 5)
      expect(observer.call('heat_of', [to])).toBeCloseTo(stored / 2, 5)
    }
    expect(world.step().matter!.transferJ).toBeCloseTo(stored / 2, 5)
  })

  it('低温端不能倒灌，搬运所得的热只能供一次喷气，计入排气动能', async () => {
    const { open, handles: [from, to] } = await arena([box(-1, 5000), box(1)])
    const host = open()
    expect(host.call('transfer_heat', [to, from, 4096n])).toBe(0)
    expect(host.call('transfer_heat', [from, to, 2n])).toBe(512)
    expect(host.call('heat_of', [from])).toBe(4488)
    expect(host.call('heat_of', [to])).toBe(512)
    const vent = () => host.call('vent', [to, vec3(1, 0, 0)]) as number
    const impulse = vent()
    expect(impulse).toBeGreaterThan(0)
    const work = host.call('kinetic_of', [to]) as number
    expect(work + impulse ** 2 / (2 * .125)).toBeLessThanOrEqual(.25 * 512 + 1e-4)
    expect(vent()).toBe(0)
    expect(host.call('heat_of', [to])).toBe(0)
    expect(host.call('kinetic_of', [to])).toBe(work)
  })

  it('相对初温焓为零的木箱仍比冰热，转移热量后两端都不能对环境做喷气功', async () => {
    const { world, open, handles: [wood, ice] } = await arena([box(-1), box(1, 0, 'Ice')])
    const host = open()
    // Cooling 1 kg of wood from 20 °C to 0 °C gives 32 kJ. The first
    // 21 kJ raises the ice from -10 °C to 0 °C, the rest melts part of it.
    expect(host.call('transfer_heat', [wood, ice, 4096n])).toBeCloseTo(32000, 2)
    expect(host.call('melt_of', [ice])).toBeCloseTo(11000 / 334000, 6)
    for (const h of [wood, ice]) {
      expect(host.call('temperature_of', [h])).toBeCloseTo(0, 5)
      expect(host.call('vent', [h, vec3(1, 0, 0)])).toBe(0)
    }
    const frame = world.step()
    expect(frame.bodies[0].thermalJ).toBeLessThan(0)
    const net = frame.bodies.reduce((sum, b) => sum + b.thermalJ!, 0)
    expect(net + frame.matter!.ambientJ).toBeCloseTo(0, 5)
  })

  it('同一热源隔墙或超过八米无法传热，近侧等距目标可以接收', async () => {
    const { open, handles: [from, behind, far, near] } = await arena(
      [box(-1, 5000), box(1), box(-10), box(-3)],
      [{ x: 0, z: 0, halfX: .05, halfZ: 3, height: 3 }],
    )
    const host = open()
    for (const to of [behind, far]) {
      expect(host.call('transfer_heat', [from, to, 1n])).toBe(0)
      expect(host.call('heat_of', [to])).toBe(0)
    }
    expect(host.call('transfer_heat', [from, near, 1n])).toBe(256)
    expect(host.call('heat_of', [from])).toBe(4744)
  })

  it.each([true, false])('六面同时接触的金属对称导热，不会被比熔点冷的热源熔化 · 中心较热 %s', async hotCore => {
    // A 1 kg metal cube with 90 kJ starts at 220 °C. No power is
    // supplied and all seven start at rest, so this is a strict ceiling.
    const centres = [
      vec3(0, 4, 0), vec3(-.84, 4, 0), vec3(.84, 4, 0),
      vec3(0, 3.16, 0), vec3(0, 4.84, 0), vec3(0, 4, -.84), vec3(0, 4, .84),
    ]
    const { world } = await arena(centres.map((position, i) => ({
      ...box(0, hotCore === (i === 0) ? 90000 : 0, 'Metal'), position,
    })))
    const frame = world.step()
    const [core, ...neighbors] = frame.bodies
    expect(frame.matter!.contactJ).toBeGreaterThan(0)
    for (const b of frame.bodies) {
      expect(b.temperatureC).toBeLessThanOrEqual(220)
      expect(b.meltFraction).toBe(0)
    }
    for (const b of neighbors) {
      expect(b.thermalJ).toBeCloseTo(neighbors[0].thermalJ!, 4)
      if (hotCore) expect(core.temperatureC).toBeGreaterThanOrEqual(b.temperatureC!)
      else expect(core.temperatureC).toBeLessThanOrEqual(b.temperatureC!)
    }
    const total = frame.bodies.reduce((q, b) => q + b.thermalJ!, 0)
    expect(total + frame.matter!.ambientJ).toBeCloseTo(hotCore ? 90000 : 540000, 4)
  })

  it('火势只蔓延到无遮挡的邻箱，释放的化学能由燃料逐帧承担', async () => {
    const { world, open, handles } = await arena(
      [box(0, 500000), box(.9, 340000), box(-.9, 340000)],
      [{ x: -.45, z: 0, halfX: .01, halfZ: 2, height: 3 }],
    )
    const host = open()
    const fuel = () => handles.reduce((sum, h) => sum + Number(host.call('fuel_of', [h])), 0)
    const initial = fuel()
    const ignited = [0, 0, 0]
    for (let tick = 1; tick <= 1200; tick++) {
      const frame = world.step()
      frame.bodies.forEach((b, i) => { if (b.burning && !ignited[i]) ignited[i] = tick })
      if (tick % 60 === 0) {
        const { chemicalJ, ambientJ, impactJ } = frame.matter!
        expect(initial - fuel()).toBeCloseTo(chemicalJ, 3)
        const stored = frame.bodies.reduce((q, b) => q + b.thermalJ!, 0)
        expect(stored + ambientJ).toBeCloseTo(500000 + 2 * 340000 + chemicalJ + impactJ, 3)
      }
    }
    expect(ignited[0]).toBeGreaterThan(0)
    expect(ignited[1]).toBeGreaterThan(ignited[0])
    expect(ignited[2]).toBe(0)
    expect(world.frame.matter!.chemicalJ).toBeGreaterThan(0)
  })

  it('最后一份冷源同帧销毁，已完全冷却的金属仍需恢复固体碰撞高度', async () => {
    const { world, open, handles: [metal] } = await arena([box(0, 180000, 'Metal')])
    const host = open()
    const molten = world.step().bodies[0]
    expect(molten.meltFraction).toBe(1)
    expect(molten.halfHeight).toBeLessThan(molten.size)
    for (let i = 0; i < 2; i++) {
      const ice = host.call('summon', ['Ice', vec3(-2, 1, 0)]) as EntityHandle
      host.call('transfer_heat', [metal, ice, 4096n])
      host.call('destroy', [ice])
    }
    expect(host.call('temperature_of', [metal])).toBeLessThanOrEqual(20)
    // Bring the now 0 °C metal back to its exact reference enthalpy.
    // Removing the final few joules leaves no other active heat source.
    host.call('heat', [metal, 563n])
    host.call('vent', [metal, vec3(1, 0, 0)])
    expect(host.call('heat_of', [metal])).toBe(0)
    const solid = world.step().bodies[0]
    expect(solid.meltFraction).toBe(0)
    expect(solid.halfHeight).toBeCloseTo(solid.size)
  })
})

describe('碎裂守恒', () => {
  it('燃烧的木箱碎裂后先单收一片再撤术，只归还未燃尽部分且不重复记热', async () => {
    const { world, open } = await arena([])
    const owner = open(), observer = open()
    const stock = () => Number(observer.call('fuel_stock', []))
    const initial = stock()
    const cube = owner.call('summon', ['Cube', vec3(0, .41, 0)]) as EntityHandle
    const imported = Number(owner.call('fuel_of', [cube]))
    expect(initial - stock()).toBe(imported)
    owner.call('heat', [cube, 31250n])
    owner.call('set_velocity', [cube, vec3(0, -48, 0)])
    const frame = world.step()
    const spent = frame.matter!.chemicalJ
    expect(spent).toBeGreaterThan(0)
    expect(frame.matter!.fractures).toBe(1)
    const hot = frame.bodies.reduce((sum, b) => sum + b.thermalJ!, 0)
    const shard = frame.bodies.find(b => b.role === 'debris')!.handle
    const returned = Number(owner.call('fuel_of', [shard]))
    expect(returned).toBeGreaterThan(0)
    owner.call('destroy', [shard])
    expect(stock()).toBeCloseTo(initial - imported + returned)
    owner.clearCast()
    expect(stock()).toBeCloseTo(initial - spent)
    expect(world.entityCount).toBe(0)
    const ledger = world.step().matter!
    expect(ledger.fuelReturnedJ).toBeCloseTo(imported - spent)
    expect(ledger.removedHeatJ).toBeCloseTo(hot)
  })

  it('回调队列溢出只能省略通知，玻璃仍须发生撞击、放热和破碎', async () => {
    async function impact(count: number) {
      const { world, open } = await arena([])
      const host = open()
      // Three disjoint clusters of non-interacting lights touch the floor
      // before the glass in entity order and exhaust the VM event quota.
      for (let i = 0; i < count; i++) {
        host.call('summon', ['Light', vec3(6 + Math.floor(i / 100) * 2, .14, 5)])
      }
      const glass = host.call('summon', ['Glass', vec3(0, .24, 0)]) as EntityHandle
      host.call('set_velocity', [glass, vec3(0, -40, 0)])
      return world.step()
    }
    const alone = await impact(0), crowded = await impact(256)
    expect(alone.matter!.fractures).toBe(1)
    expect(alone.matter!.impactJ).toBeGreaterThan(0)
    expect(crowded.droppedCollisions).toBeGreaterThan(0)
    expect(crowded.matter!.fractures).toBe(1)
    expect(crowded.matter!.impactJ).toBeCloseTo(alone.matter!.impactJ, 3)
  })

  it('只有原法术可给次碎片注能，下一次触地只释放一份注能', async () => {
    const { world, open } = await arena([{ ...box(0, 0, 'Rock'), position: vec3(0, 3, 0) }])
    const owner = open(), other = open()
    const glass = owner.call('summon', ['Glass', vec3(-2, 3, 0)]) as EntityHandle
    owner.call('set_velocity', [glass, vec3(40, 0, 0)])
    for (let i = 0; i < 12 && !world.frame.matter!.fractures; i++) world.step()
    const shard = world.frame.bodies.find(b => b.role === 'debris' && b.position.y < 3)!.handle
    expect(other.call('is_dynamic', [shard])).toBe(false)
    expect(() => other.call('charge', [shard, 20n])).toThrow()
    expect(owner.call('charge_of', [shard])).toBe(0n)
    owner.call('charge', [shard, 20n])
    owner.call('set_velocity', [shard, vec3(-8, -30, 0)])
    let grounded = false
    for (let i = 0; i < 48; i++) {
      const frame = world.step()
      if (frame.collisions.some(c => c.entity.id === shard.id && c.other.id === 0)) grounded = true
    }
    expect(grounded).toBe(true)
    expect(owner.call('charge_of', [shard])).toBe(0n)
    expect(owner.magic!.explosions).toBe(1)
    const stats = owner.magic!.physics!
    expect(stats.deliveredJ + stats.pressureJ + stats.dissipatedJ).toBeCloseTo(320, 5)
    owner.call('destroy', [glass])
    expect(other.isAlive(shard)).toBe(false)
    expect(world.entityCount).toBe(0)
  })

  it('和同高度自由飞行对照，碎片继承原句柄且不复制质量、动量或热量', async () => {
    // Equal air drag and gravity until contact. Move only the receiver in
    // the reference run so external impulses cancel in the comparison.
    async function launch(z: number) {
      const { world, open } = await arena([{ ...box(0, 0, 'Rock'), position: vec3(0, 3, z) }])
      const host = open()
      const glass = host.call('summon', ['Glass', vec3(-2, 3, 0)]) as EntityHandle
      host.call('heat', [glass, 1000n])
      host.call('set_velocity', [glass, vec3(40, 0, 0)])
      return { world, host, glass }
    }
    const { world, host, glass } = await launch(0)
    const control = await launch(6)
    for (let tick = 0; tick < 12; tick++) {
      control.world.step()
      if (world.step().matter!.fractures) break
    }
    const { bodies, matter } = world.frame
    expect(matter!.fractures).toBe(1)
    expect(bodies.find(b => b.handle.id === glass.id)).toMatchObject({
      role: 'summoned', fragment: true, integrity: 0, handle: glass,
    })
    expect(host.call('integrity_of', [glass])).toBe(0)
    const shards = bodies.filter(b => b.material === 'Glass')
    expect(shards.some(b => b.role === 'debris')).toBe(true)
    expect(shards.every(b => b.massKg! > 0 && b.thermalJ! >= 0)).toBe(true)
    expect(shards.reduce((m, b) => m + b.massKg!, 0)).toBeCloseTo(.5, 6)
    const reference = control.world.frame.bodies
    for (const axis of ['x', 'y', 'z'] as const) {
      const momentum = (items: readonly SceneBody[]) =>
        items.reduce((p, b) => p + b.massKg! * b.velocity[axis], 0)
      expect(momentum(bodies)).toBeCloseTo(momentum(reference), 3)
    }
    const energy = (items: readonly SceneBody[]) => items.reduce((e, b) => e + b.thermalJ! + b.kineticJ!, 0)
    expect(energy(bodies)).toBeLessThanOrEqual(energy(reference) + .01)
    expect(shards.reduce((q, b) => q + b.thermalJ!, 0)).toBeGreaterThan(15000)
  })
})
