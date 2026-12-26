import { afterEach, describe, expect, it } from 'vitest'
import { vec3, type EntityHandle } from '../../src/contracts'
import { createFieldWorld, type FieldOptions, type FieldWorld } from '../../src/world'

const worlds: FieldWorld[] = []
afterEach(() => {
  for (const world of worlds.splice(0)) world.dispose()
})

const ice = { role: 'test', shape: 'Cube', material: 'Ice', heatJ: 1800000, position: vec3(0, .42, 0) } as const
const outside = { role: 'test', shape: 'Cube', material: 'Wood', position: vec3(2, .42, 0) } as const

async function setup(props: FieldOptions['props'] = [ice, outside], burstPa = 100) {
  const center = vec3(0, 1, 0)
  const world = await createFieldWorld({
    props, obstacles: [], chambers: [{ center, half: vec3(1, 1, 1), burstPa }],
  })
  worlds.push(world)
  const origin = vec3(-3, 1, 0)
  const host = world.openCast({ id: 1, origin, aim: center, ground: true, caster: () => origin })
  const wall = host.call('raycast', [origin, vec3(1, 0, 0), 5]) as EntityHandle
  return { center, world, host, wall }
}

describe('舱壁破裂和介质边界', () => {
  it('飞出的金属盖保留薄板碰撞高度，不会在下一次热更新时膨胀成方块', async () => {
    const { world } = await setup()
    const lid = world.step().bodies.find(b => b.role === 'debris' && b.material === 'Metal')!
    expect(lid.velocity.y).toBeGreaterThan(0)
    expect(lid.halfHeight).toBeCloseTo(.035)
    expect(lid.halfHeight).toBeLessThan(lid.size)
    for (let i = 0; i < 10; i++) {
      const b = world.step().bodies.find(b => b.handle.id === lid.handle.id)!
      expect(b.halfHeight).toBe(lid.halfHeight)
      expect(b.massKg).toBe(lid.massKg)
    }
  })

  it('拆除舱壁同时解除以它为锚点的轨道，下一步不再扣费', async () => {
    const { world, host, wall } = await setup()
    const cube = world.frame.bodies[1].handle
    expect(host.isAlive(wall)).toBe(true)
    host.call('orbit', [cube, wall, 3.1, .5])
    expect(host.upkeepMana!()).toBe(6)
    expect(world.step().chambers![0].ruptured).toBe(true)
    expect(host.isAlive(wall)).toBe(false)
    expect(host.upkeepMana!()).toBe(0)
    // Include the legitimate outward impulse from the rupturing chamber.
    const baseline = await setup()
    baseline.world.step()
    const free = baseline.world.step().bodies[1].velocity
    expect(world.step().bodies.find(b => b.handle.id === cube.id)!.velocity).toEqual(free)
  })

  it('断裂帧保留舱壁应力峰值，卸压后归零，舱压读数与外界一致', async () => {
    const { world, host, center } = await setup()
    const ambient = host.call('pressure_at', [vec3(4, 1, 0)]) as number
    const burst = world.step()
    expect(burst.effects.filter(e => e.type === 'rupture')).toHaveLength(1)
    expect(burst.chambers![0].stressPa).toBeGreaterThan(0)
    const next = world.step()
    expect(next.chambers![0]).toMatchObject({ ruptured: true, stressPa: 0, integrity: 0 })
    expect(next.chambers![0].pressurePa).toBeCloseTo(ambient, 5)
    expect(host.call('pressure_at', [center])).toBe(ambient)
    expect(next.matter!.ruptures).toBe(1)
  })

  it('相同来速的石块受完整舱壁阻挡，卸压拆壁后能穿过原舱室', async () => {
    async function fire(burstPa: number) {
      // All of the water evaporates before flight. Both runs therefore
      // have the same clear path except for the pressure-rated panels.
      const { world, host } = await setup([{ ...ice, heatJ: 3300000 }], burstPa)
      const vessel = world.step().chambers![0]
      const rock = host.call('summon', ['Stone', vec3(-3, 1.2, 0)]) as EntityHandle
      host.call('set_velocity', [rock, vec3(40, 0, 0)])
      let furthest = -Infinity, hitPanel = false
      for (let i = 0; i < 9; i++) {
        const frame = world.step()
        const body = frame.bodies.find(b => b.handle.id === rock.id)!
        furthest = Math.max(furthest, body.position.x)
        if (frame.collisions.some(e => e.entity.id === rock.id && e.other.id < 0)) hitPanel = true
      }
      return { ruptured: vessel.ruptured, furthest, hitPanel }
    }
    const closed = await fire(1000000), open = await fire(100)
    expect(closed).toMatchObject({ ruptured: false, hitPanel: true })
    expect(closed.furthest).toBeLessThan(-1)
    expect(open).toMatchObject({ ruptured: true, hitPanel: false })
    expect(open.furthest).toBeGreaterThan(1)
  })

  it('透明舱壁隔离火焰，允许主动魔法传热', async () => {
    const { world, host } = await setup([
      { ...outside, position: vec3(.53, .42, 0), heatJ: 500000 },
      { ...outside, position: vec3(1.48, .42, 0) },
    ], 1000000)
    const [inside, beyond] = world.frame.bodies.map(b => b.handle)
    for (let i = 0; i < 12; i++) world.step()
    expect(host.call('is_burning', [inside])).toBe(true)
    expect(host.call('heat_of', [beyond])).toBe(0)
    expect(host.call('transfer_heat', [inside, beyond, 2n])).toBe(512)
    expect(host.call('heat_of', [beyond])).toBe(512)
  })
})
