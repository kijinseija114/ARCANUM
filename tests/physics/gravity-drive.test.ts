import { describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { createFieldWorld } from '../../src/world'

describe('控重和自然重力同步积分', () => {
  it.each(['Stone', 'Ice'] as const)('静止 %s 悬停一秒无高度漂移，解除后立即恢复自然重力', async shape => {
    const massKg = .15, y = .34, position = vec3(0, y, 0)
    const world = await createFieldWorld({
      obstacles: [], props: [{ role: 'test', shape, position, size: .045, massKg,
        heatJ: shape === 'Ice' ? 438600 * massKg : 0 }],
    })
    try {
      const origin = vec3(0, 1, 2)
      const host = world.openCast({ id: 1, origin, caster: () => origin, aim: position, ground: true })
      const target = world.frame.bodies[0].handle
      host.call('set_gravity', [target, 0])
      for (let i = 0; i < 60; i++) {
        const frame = world.step(), body = frame.bodies[0]
        expect(Math.abs(body.position.y - y)).toBeLessThan(.00001)
        expect(Math.abs(body.velocity.y)).toBeLessThan(.00001)
        if (shape === 'Ice') {
          expect(body.flowing).toBe(true)
          const water = frame.water!
          expect(water.length).toBeGreaterThan(0)
          const center = water.reduce((s, p) => s + p.position.y * p.kg, 0) / massKg
          expect(center).toBeCloseTo(y, 5)
        }
      }
      host.call('set_gravity', [target, 1])
      const released = world.step().bodies[0]
      expect(released.position.y).toBeLessThan(y - .001)
      expect(released.velocity.y).toBeCloseTo(-9.81 / 60, 4)
    } finally { world.dispose() }
  })

  it('同一试件切换重力倍率后不累积上一帧的力', async () => {
    const origin = vec3(0, 5, 2), position = vec3(0, 5, 0)
    const world = await createFieldWorld({ obstacles: [], props: [
      { role: 'test', shape: 'Stone', size: .045, massKg: .3, position },
    ] })
    try {
      const host = world.openCast({ id: 1, origin, caster: () => origin, aim: position, ground: true })
      const target = world.frame.bodies[0].handle
      for (const gravity of [0, -.5, 0, 1, -1, .5, 1]) {
        const before = world.frame.bodies[0].velocity.y
        host.call('set_gravity', [target, gravity])
        const after = world.step().bodies[0].velocity.y
        expect(after - before).toBeCloseTo(-gravity * 9.81 / 60, 5)
      }
    } finally { world.dispose() }
  })
})
