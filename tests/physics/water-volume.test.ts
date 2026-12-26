import { describe, expect, it } from 'vitest'
import { vec3, type WaterCell } from '../../src/contracts'
import { createFieldWorld } from '../../src/world'
import { WaterFlow, type WaterBarrier, type WaterSample } from '../../src/world/water'

function sample(id: number, x: number, y: number, vx = 0, vy = 0, kg = .25): WaterSample {
  return {
    source: { kind: 'Entity', id, generation: 1 }, temperatureC: 20, kg,
    position: vec3(x, y, 0), velocity: vec3(vx, vy, 0),
  }
}

function mean(cells: readonly WaterCell[], value: (p: WaterCell) => number) {
  return cells.reduce((sum, p) => sum + p.kg * value(p), 0) / cells.reduce((sum, p) => sum + p.kg, 0)
}

function stepper(inputs: WaterSample[], obstacles: WaterBarrier[] = []) {
  const flow = new WaterFlow({ obstacles: [], props: [] })
  return (ticks: number) => {
    let cells: WaterCell[] = []
    for (let i = 0; i < ticks; i++) {
      cells = flow.step(inputs, [], obstacles)
      for (const s of inputs) {
        const own = cells.filter(c => c.source.id === s.source.id)
        s.velocity = vec3(mean(own, p => p.velocity.x), mean(own, p => p.velocity.y), mean(own, p => p.velocity.z))
      }
    }
    return cells
  }
}

describe('三维水团与垂向动量', () => {
  it('空气阻力由相对风速驱动，相同风下轻小水滴更快随风', () => {
    const speed = (kg: number, wind: number) => {
      const flow = new WaterFlow()
      const cells = flow.step([sample(1, 0, 4, 5, 0, kg)], [], [], () => vec3(wind, 0, 0))
      return mean(cells, p => p.velocity.x)
    }
    expect(speed(.25, 5)).toBeCloseTo(5, 9)
    expect(speed(.25, 0)).toBeLessThan(5)
    expect(speed(.25, 15)).toBeGreaterThan(5)
    expect(speed(.025, 15)).toBeGreaterThan(speed(.25, 15))
    expect(speed(.025, 15)).toBeLessThan(15)
  })

  it('离地释放保留初速，静止空气关闭时质心符合自由落体', () => {
    const advance = stepper([sample(1, 0, 5, 2)])
    const cells = advance(30)
    expect(cells.every(p => !p.grounded)).toBe(true)
    expect(mean(cells, p => p.velocity.x)).toBeCloseTo(2, 9)
    expect(mean(cells, p => p.position.x)).toBeCloseTo(1, 9)
    expect(mean(cells, p => p.velocity.y)).toBeCloseTo(-9.81 * .5, 9)
    expect(mean(cells, p => p.position.y)).toBeCloseTo(5 - .5 * 9.81 * .5 ** 2, 9)
  })

  it('竖直压叠的不同质量样品产生反向压力，合冲量等于重力冲量', () => {
    const bottom = sample(1, 0, 4), top = sample(2, 0, 4.027, 0, 0, .09)
    const cells = stepper([bottom, top])(1)
    expect(top.velocity.y).toBeGreaterThan(-9.81 / 60)
    expect(bottom.velocity.y).toBeLessThan(-9.81 / 60)
    expect(mean(cells, p => p.velocity.y)).toBeCloseTo(-9.81 / 60, 9)
    expect(mean(cells, p => p.velocity.x)).toBeCloseTo(0, 9)
    expect(mean(cells, p => p.velocity.z)).toBeCloseTo(0, 9)
  })

  it('狭槽中水团可以叠成多层，保留各来源的质量和总体积', () => {
    const walls = [-1, 1].flatMap(sign => [
      { x: sign * .1, z: 0, halfX: .01, halfZ: .2, height: 2 },
      { x: 0, z: sign * .1, halfX: .2, halfZ: .01, height: 2 },
    ])
    const inputs = Array.from({ length: 6 }, (_, i) => sample(i, 0, .12 * (i + 1), 0, 0, .65))
    const cells = stepper(inputs, walls)(120)
    for (const s of inputs) {
      const own = cells.filter(p => p.source.id === s.source.id)
      expect(own.reduce((m, p) => m + p.kg, 0)).toBeCloseTo(s.kg, 10)
    }
    const volume = cells.reduce((sum, p) => sum + Math.PI * p.radius ** 2 * p.depth, 0)
    expect(volume).toBeCloseTo(.0039, 10)
    const top = Math.max(...cells.map(p => p.position.y))
    expect(top).toBeGreaterThan(.06)
    expect(top).toBeLessThan(.3)
    expect(cells.some(p => p.grounded)).toBe(true)
    expect(cells.every(p => Math.max(Math.abs(p.position.x), Math.abs(p.position.z)) + p.radius <= .09001)).toBe(true)
    expect(Math.max(...cells.map(p => p.densityKgM3!))).toBeGreaterThan(700)
  })

  it('接入真实世界时重力只生效一次，施法后的速度与位置跟随水团质心', async () => {
    const world = await createFieldWorld({
      obstacles: [], props: [{ role: 'test', shape: 'Ice', position: vec3(0, 3, 0), heatJ: 110000 }],
    })
    try {
      const origin = vec3(0, 3, 1)
      const host = world.openCast({ id: 1, origin, aim: vec3(0, 3, 0), ground: true, caster: () => origin })
      const first = world.step()
      const water = first.bodies[0]
      expect(water.flowing).toBe(true)
      expect(water.velocity.y).toBeCloseTo(-9.81 / 60, 4)
      expect(water.position.y).toBeCloseTo(3 - .5 * 9.81 / 3600, 5)
      host.call('set_velocity', [water.handle, vec3(2, 5, 0)])
      const next = world.step(), cells = next.water!
      expect(next.bodies[0].velocity.y).toBeGreaterThan(4)
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(next.bodies[0].position[axis]).toBeCloseTo(mean(cells, p => p.position[axis]), 7)
        expect(next.bodies[0].velocity[axis]).toBeCloseTo(mean(cells, p => p.velocity[axis]), 5)
      }
      expect(host.call('water_at', [cells[0].position])).toBeGreaterThan(0)
      expect(host.call('water_at', [vec3(0, 0, 0)])).toBe(0)
    } finally { world.dispose() }
  })
})

describe('上下楼面和建筑开口', () => {
  const deck = { x: 0, z: 0, base: 1.95, height: 2, halfX: 1, halfZ: 2 }

  it('薄板两侧的水团在同一核半径内也无法隔墙传压', () => {
    const wall = { x: 0, z: 0, halfX: .001, halfZ: 2, height: 2 }
    const left = () => sample(1, -.09, 0)
    const right = () => sample(2, .09, 0)
    const alone = stepper([left()], [wall])(3)
    const pair = stepper([left(), right()], [wall])(3)
    expect(pair.filter(p => p.source.id === 1)).toEqual(alone)
    const together = stepper([left(), right()])(3)
    expect(mean(together.filter(p => p.source.id === 1), p => p.velocity.x)).toBeLessThan(0)
  })

  it('上层铺展后越过台阶，在空中下落，再由下层楼板接住', () => {
    const lower = { x: 2.5, z: 0, base: .95, height: 1, halfX: 1.5, halfZ: 2 }
    const advance = stepper([sample(1, -.6, 2.4, 2.3)], [deck, lower])
    const upper = advance(30)
    expect(upper.every(p => p.position.y >= 2 && p.grounded)).toBe(true)
    const mid = advance(36)
    expect(mid.some(p => !p.grounded && p.position.y < 1.9 && p.velocity.y < -1)).toBe(true)
    const bottom = advance(48)
    expect(bottom.some(p => p.grounded && p.position.y < 1.05 && p.position.x > 1)).toBe(true)
    expect(bottom.every(p => p.position.y >= 1)).toBe(true)
  })

  it('架空层下能横向穿行，向上喷射遇到板底会受阻', () => {
    const under = stepper([sample(1, -1.6, 1, 5)], [deck])(30)
    expect(under.every(p => p.position.y < deck.base && p.position.x > .5)).toBe(true)
    const up = stepper([sample(2, 0, 1, 0, 25)], [deck])(3)
    expect(up.every(p => p.position.y + p.depth / 2 <= deck.base && p.velocity.y <= 0)).toBe(true)
  })

  it.each(['door', 'window'] as const)('破开 %s 后同一批水通过开口，上下墙段依旧挡水', part => {
    const plate = { x: 0, z: 0, halfX: .001, halfZ: 3 }
    const panel = { ...plate, part, base: part === 'window' ? 1 : 0, height: 2, open: false }
    const obstacles = [panel, { ...plate, base: 2, height: 3 }]
    if (part === 'window') obstacles.push({ ...plate, base: 0, height: 1 })
    const s = sample(1, -.25, 1.5, 40)
    const advance = stepper([s], obstacles)
    expect(advance(1).every(p => p.position.x + p.radius <= -.001)).toBe(true)
    panel.open = true
    s.velocity.x = 10
    expect(advance(2).every(p => p.position.x > .1)).toBe(true)
    for (const y of part === 'window' ? [.5, 2.5] : [2.5]) {
      const blocked = stepper([sample(2, -.25, y, 40)], obstacles)(1)
      expect(blocked.every(p => p.position.x + p.radius <= -.001)).toBe(true)
    }
  })
})
