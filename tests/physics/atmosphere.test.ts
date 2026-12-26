import { afterEach, describe, expect, it } from 'vitest'
import { vec3, type WorldFrame } from '../../src/contracts'
import { createFieldWorld, type ChamberSpec, type FieldOptions, type FieldWorld } from '../../src/world'

const worlds: FieldWorld[] = []
afterEach(() => { for (const w of worlds.splice(0)) w.dispose() })
const center = vec3(0, .5, 0)
const box: ChamberSpec = { center, half: vec3(.5, .5, .5), burstPa: 2e5 }
const ice = (heatJ: number) => ({ role: 'test', shape: 'Ice', position: vec3(0, .22, 0), heatJ }) as const
const wood = { role: 'test', shape: 'Cube', position: vec3(0, .42, 0), heatJ: 500000 } as const

async function scene(props: FieldOptions['props'], chambers: ChamberSpec[] = [box], elevation?: Float32Array) {
  const world = await createFieldWorld({ props, chambers, obstacles: [], elevation })
  worlds.push(world)
  const origin = vec3(0, 1, 3)
  const host = world.openCast({ id: 1, origin, aim: center, ground: true, caster: () => origin })
  const steps = (n: number) => {
    for (let i = 0; i < n; i++) world.step()
    return world.frame
  }
  return { world, host, steps, handle: world.frame.bodies[0]?.handle }
}

function balance(f: WorldFrame) {
  const s = f.matter!
  const liquid = f.bodies.reduce((m, b) => m + (b.material === 'Ice' ? b.massKg! : 0), 0)
  const stored = f.bodies.reduce((q, b) => q + (b.thermalJ ?? 0), 0)
  const steam = f.chambers!.reduce((m, c) => m + c.steamKg, 0)
  expect(s.evaporatedKg).toBeCloseTo(steam + s.escapedSteamKg + s.condensateKg, 8)
  expect(liquid + s.evaporatedKg).toBeCloseTo(.25, 8)
  // The 20 °C wall film carries its own enthalpy. Parcels only partition
  // the liquid, and therefore do not enter either sum a second time.
  return stored + s.ambientJ + s.gasJ + s.gasWorkJ + s.condensateKg * 438600 - s.impactJ
}

describe('蒸汽与有限容积', () => {
  it('背压抬升沸点，开阀后用水样自身的显热闪蒸', async () => {
    const { world, steps, handle } = await scene([ice(307000)], [{ ...box, portArea: .1 }])
    const host = world.openCast({ id: 2, origin: center, aim: center, caster: () => center, ground: true })
    expect(host.call('boiling_at', [center])).toBeCloseTo(100, 6)
    const first = steps(1)
    expect(host.call('boiling_at', [center])).toBeGreaterThan(102)
    // 1.6 kJ is enough to heat the remaining 200 g past 100 °C, but below
    // its new boiling point. Only the pressure release can free that energy.
    host.call('heat', [handle, 100n])
    const retained = steps(1)
    expect(retained.bodies[0].temperatureC).toBeGreaterThan(101)
    expect(retained.matter!.evaporatedKg).toBe(first.matter!.evaporatedKg)
    expect(balance(retained)).toBeCloseTo(308600, 4)
    host.call('set_valve', [center, 1])
    const released = steps(8)
    expect(host.call('boiling_at', [center])).toBeLessThan(100.5)
    expect(released.matter!.evaporatedKg).toBeGreaterThan(retained.matter!.evaporatedKg + .0004)
    expect(released.bodies[0].temperatureC).toBeLessThan(101)
    expect(balance(released)).toBeCloseTo(308600, 4)
  })

  it('封闭时按分压积累，开阀后外排，冷凝的水与气相能量都只记一次', async () => {
    const { world, steps, host } = await scene([ice(307000)])
    const first = world.step()
    const c = first.chambers![0]
    expect(c.steamKg).toBeGreaterThan(.049)
    expect(c.oxygen).toBeLessThan(.2095)
    expect(c.pressurePa).toBeCloseTo((101325 / 293.15 + 461.5 * c.steamKg) * (273.15 + c.temperatureC), 4)
    expect(balance(first)).toBeCloseTo(307000, 4)
    expect(host.call('steam_at', [center])).toBe(c.steamKg)
    expect(host.call('pressure_at', [center])).toBe(c.pressurePa)
    expect(host.call('oxygen_at', [center])).toBe(c.oxygen)
    expect(host.call('valve_at', [center])).toBe(0)
    const sealed = steps(120)
    expect(sealed.matter!.condensateKg).toBeGreaterThan(0)
    expect(sealed.matter!.escapedSteamKg).toBe(0)
    expect(balance(sealed)).toBeCloseTo(307000, 4)
    host.call('set_valve', [center, 1])
    expect(world.step().chambers![0].outflowKgS).toBeGreaterThan(0)
    const vented = steps(200)
    expect(vented.chambers![0].pressurePa).toBeLessThan(sealed.chambers![0].pressurePa)
    expect(vented.matter!.escapedSteamKg).toBeGreaterThan(0)
    expect(balance(vented)).toBeCloseTo(307000, 4)
    expect(first.chambers![0].valve).toBe(0)
    world.reset()
    expect(world.frame.chambers![0]).toMatchObject({ steamKg: 0, valve: 0, ruptured: false })
    expect(world.frame.matter!.evaporatedKg).toBe(0)
  })

  it('同一加热量在露天逸散，小容积冲开盖板，更大容积仍承压', async () => {
    const charge = 460000
    const open = await scene([ice(charge)], [])
    const closed = await scene([ice(charge)], [{ ...box, burstPa: 18000 }])
    const large = await scene([ice(charge)], [{ ...box, center: vec3(0, 1, 0), half: vec3(1, 1, 1), burstPa: 18000 }])
    const a = open.steps(1), b = closed.steps(1), c = large.steps(1)
    expect(a.matter!.escapedSteamKg).toBeGreaterThan(.11)
    expect(open.host.call('pressure_at', [center])).toBe(101325)
    expect(b.chambers![0].ruptured).toBe(true)
    expect(b.effects.filter(e => e.type === 'rupture')).toHaveLength(1)
    expect(b.bodies.some(body => body.role === 'debris' && body.velocity.y > 0)).toBe(true)
    expect(b.matter!.gasWorkJ).toBeGreaterThan(0)
    // The liquid is airborne while the melted sample loses support height.
    const landed = closed.steps(25)
    expect(landed.water!.reduce((m, p) => m + p.kg, 0)).toBeCloseTo(.25 - landed.matter!.evaporatedKg, 6)
    expect(c.chambers![0].ruptured).toBe(false)
    expect(c.chambers![0].pressurePa).toBeGreaterThan(101325)
    for (const f of [a, b, c]) expect(balance(f)).toBeCloseTo(charge, 4)
    expect(closed.steps(120).matter!.ruptures).toBe(1)
    expect(closed.host.call('valve_at', [center])).toBe(1)
  })

  it('完全汽化后取消水样句柄，不留下可重复取热的残影', async () => {
    const { host, steps, handle } = await scene([ice(920000)], [])
    const f = steps(1)
    expect(host.isAlive(handle)).toBe(false)
    expect(f.water).toHaveLength(0)
    expect(f.matter!.escapedSteamKg).toBe(.25)
    expect(balance(steps(30))).toBeCloseTo(920000, 4)
  })

  it('破裂膨胀对附近刚体做功，建筑挡住气流，动能受可用功约束', async () => {
    const w = await createFieldWorld({
      props: [ice(460000), ...[-1.4, 1.4].map(x => ({
        role: 'test' as const, shape: 'Stone' as const, position: vec3(x, .5, 0),
      }))],
      chambers: [{ ...box, burstPa: 18000 }],
      obstacles: [{ x: -.85, z: 0, halfX: .05, halfZ: 1, height: 2 }],
    })
    worlds.push(w)
    const f = w.step()
    const [, protectedRock, exposedRock] = f.bodies
    expect(exposedRock.velocity.x).toBeGreaterThan(1)
    expect(Math.abs(protectedRock.velocity.x)).toBeLessThan(.001)
    expect(f.matter!.gasWorkJ).toBeGreaterThan(254.8)
    const dp = f.effects.find(e => e.type === 'rupture')!.strength
    const limit = (101325 + dp) * Math.log1p(dp / 101325) - dp
    expect(f.matter!.gasWorkJ).toBeLessThan(limit)
    expect(balance(f)).toBeCloseTo(460000, 4)
  })

  it('阀门不能越界或从远处改变，容器不能重叠', async () => {
    const { world, host } = await scene([])
    expect(() => host.call('set_valve', [center, 2])).toThrow()
    const far = vec3(0, 0, 30)
    const remote = world.openCast({ id: 2, origin: far, aim: center, caster: () => far, ground: false })
    remote.call('set_valve', [center, 1])
    expect(host.call('valve_at', [center])).toBe(0)
    await expect(scene([], [box, box])).rejects.toThrow('重叠')
  })
})

describe('燃烧与水流耦合', () => {
  it('密闭燃烧耗氧后自行熄灭，通风可以让尚热的燃料复燃', async () => {
    const { world, host, handle, steps } = await scene([wood], [{ ...box, portArea: .18, burstPa: 1e6 }])
    expect(world.step().bodies[0].burning).toBe(true)
    const after = steps(540)
    expect(after.bodies[0].burning).toBe(false)
    expect(after.chambers![0].oxygen).toBeCloseTo(.14, 5)
    expect(after.matter!.chemicalJ).toBeCloseTo(after.matter!.oxygenUsedKg * 13.1e6, 4)
    const fuel = host.call('fuel_of', [handle])
    expect(steps(10).bodies[0].burning).toBe(false)
    expect(host.call('fuel_of', [handle])).toBe(fuel)
    host.call('set_valve', [center, 1])
    const fresh = steps(120)
    expect(fresh.matter!.ignitions).toBeGreaterThan(1)
    expect(fresh.matter!.chemicalJ).toBeGreaterThan(after.matter!.chemicalJ)
    expect(fresh.chambers![0].ruptured).toBe(false)
  })

  it('融水沿同一地形下坡，按水片实际位置读水深，水量保持不变', async () => {
    const grid = new Float32Array([9, 9, -9, -9])
    const { host, steps } = await scene([ice(98000)], [], grid)
    const f = steps(180)
    expect(f.water!.length).toBeGreaterThan(1)
    expect(f.bodies[0].position.x).toBeGreaterThan(1)
    expect(f.bodies[0].position.y).toBeLessThan(-.15)
    expect(f.water!.reduce((m, p) => m + p.kg, 0)).toBeCloseTo(.25, 6)
    expect(host.call('water_at', [f.water![0].position])).toBeGreaterThan(0)
    expect(host.call('water_at', [vec3(-3, 0, 0)])).toBe(0)
    expect(balance(f)).toBeCloseTo(98000, 4)
  })
})
