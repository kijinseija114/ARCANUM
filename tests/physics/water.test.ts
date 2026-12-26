import { describe, expect, it } from 'vitest'
import { vec3, type ChamberFrame, type WaterCell } from '../../src/contracts'
import type { FieldOptions } from '../../src/world/field'
import { groundHeight, WaterFlow, type WaterSample } from '../../src/world/water'

function source(x = 0, z = 0, vx = 0, vz = 0, id = 1): WaterSample {
  return { source: { kind: 'Entity', id, generation: 1 }, position: vec3(x, 0, z),
    velocity: vec3(vx, 0, vz), kg: .25, temperatureC: 8 }
}

function field(height: (x: number, z: number) => number, obstacles: FieldOptions['obstacles'] = []): FieldOptions {
  return { obstacles, props: [], elevation: Float32Array.from({ length: 9 },
    (_, i) => height((Math.floor(i / 3) - 1) * 45, (i % 3 - 1) * 45)) }
}

const mass = (cells: WaterCell[]) => cells.reduce((sum, c) => sum + c.kg, 0)
const volume = (cells: WaterCell[]) => cells.reduce((sum, c) => sum + Math.PI * c.radius ** 2 * c.depth, 0)
const width = (cells: WaterCell[]) => Math.max(...cells.map(c => Math.hypot(c.position.x, c.position.z)))
const mean = (cells: WaterCell[], read: (c: WaterCell) => number) =>
  cells.reduce((sum, c) => sum + c.kg * read(c), 0) / mass(cells)

// Feed back exactly the speed the world would assign to its single liquid handle.
function advance(flow: WaterFlow, s: WaterSample, ticks: number, chambers: ChamberFrame[] = []) {
  let cells: WaterCell[] = []
  for (let i = 0; i < ticks; ++i) {
    cells = flow.step([s], chambers)
    s.velocity = vec3(mean(cells, c => c.velocity.x), mean(cells, c => c.velocity.y), mean(cells, c => c.velocity.z))
  }
  return cells
}

const wall = { x: 0, z: 0, halfX: .001, halfZ: 4, height: 2 }
const chamber: ChamberFrame = {
  center: vec3(0, .6, 0), half: vec3(.6, .6, .6), pressurePa: 101325, burstPa: 50000,
  oxygen: .21, steamKg: 0, temperatureC: 20, valve: 1, integrity: 1, stressPa: 0, ruptured: false, outflowKgS: 0,
}

describe('融水沿自由液面流动', () => {
  it('高度与 Rapier 的 X 主序网格、三角形对角线和边缘一致', () => {
    const bed = { elevation: Float32Array.from([0, 10, 20, 40]), obstacles: [], props: [] }
    expect(groundHeight(bed, 0, 0)).toBe(15)
    expect(groundHeight(bed, -22.5, -22.5)).toBe(7.5)
    expect(groundHeight(bed, 22.5, 22.5)).toBe(27.5)
    expect(groundHeight(bed, 45, -45)).toBe(20)
    expect(groundHeight(bed, -45, 45)).toBe(10)
    expect(groundHeight(bed, 45, 45)).toBe(40)
  })

  it('平地铺展时深度下降，质量、体积和零水平总动量保持不变', () => {
    const flow = new WaterFlow(), s = source()
    const initial = advance(flow, s, 1)
    const settled = advance(flow, s, 239)
    expect(width(settled)).toBeGreaterThan(2 * width(initial))
    expect(mean(settled, c => c.depth)).toBeLessThan(mean(initial, c => c.depth))
    for (const cells of [initial, settled]) {
      expect(mass(cells)).toBeCloseTo(s.kg, 12)
      expect(volume(cells)).toBeCloseTo(s.kg / 1000, 12)
      expect(mean(cells, c => c.position.x)).toBeCloseTo(0, 10)
      expect(mean(cells, c => c.position.z)).toBeCloseTo(0, 10)
      expect(mean(cells, c => c.velocity.x)).toBeCloseTo(0, 10)
      expect(mean(cells, c => c.velocity.z)).toBeCloseTo(0, 10)
      expect(cells.every(c => c.position.y === c.depth / 2 && c.depth > 0)).toBe(true)
    }
  })

  it('不同来源共用水深场，按各自剩余质量分配且保留独立温度', () => {
    const flow = new WaterFlow(), left = source(-.05), right = source(.05, 0, 0, 0, 2)
    right.kg = .09
    right.temperatureC = 98
    const mixed = flow.step([left, right])
    expect(mean(mixed, c => c.velocity.x)).toBeCloseTo(0, 10)
    for (const input of [left, right]) {
      const cells = mixed.filter(c => c.source.id === input.source.id)
      expect(mass(cells)).toBeCloseTo(input.kg, 12)
      expect(volume(cells)).toBeCloseTo(input.kg / 1000, 12)
      expect(cells.every(c => c.temperatureC === input.temperatureC)).toBe(true)
      expect(mean(cells, c => c.velocity.x) * input.position.x).toBeGreaterThan(0)
    }
    left.kg *= .3
    left.temperatureC = 100
    const reduced = flow.step([left])
    expect(mass(reduced)).toBeCloseTo(left.kg, 12)
    expect(reduced.every(c => c.source.id === 1 && c.temperatureC === 100)).toBe(true)
    expect(flow.step([{ ...left, kg: 0 }])).toEqual([])
    expect(flow.step([])).toEqual([])
  })

  it('下坡加速，靠惯性跨过谷底后汇集，不会每帧被拉回输入坐标', () => {
    const bed = field(x => .3 * Math.abs(x))
    const flow = new WaterFlow(bed), s = source(-1)
    const down = advance(flow, s, 50)
    expect(s.velocity.x).toBeGreaterThan(1)
    expect(mean(down, c => c.position.x)).toBeGreaterThan(-.6)
    expect(mean(advance(flow, s, 40), c => c.position.x)).toBeGreaterThan(.1)
    const resting = advance(flow, s, 330)
    expect(resting.every(c => Math.abs(c.position.x) < .03)).toBe(true)
    for (const c of resting) {
      expect(c.position.y - c.depth / 2).toBeCloseTo(groundHeight(bed, c.position.x, c.position.z), 10)
    }
  })

  it('只注入新速度差，阻力使水减速，句柄换代和清空后均重新释放', () => {
    const flow = new WaterFlow(), s = source()
    advance(flow, s, 30)
    s.velocity.x += 3
    advance(flow, s, 1)
    expect(s.velocity.x).toBeCloseTo(3 * Math.exp(-1.65 / 60), 8)
    const moved = advance(flow, s, 120)
    expect(mean(moved, c => c.position.x)).toBeGreaterThan(1)
    expect(s.velocity.x).toBeLessThan(.2)
    const fresh = source(-2)
    fresh.source.generation++
    expect(mean(flow.step([fresh]), c => c.position.x)).toBeCloseTo(-2, 8)
    flow.step([])
    fresh.position.x = 2
    expect(mean(flow.step([fresh]), c => c.position.x)).toBeCloseTo(2, 8)
  })

  it('快速冲击斜置薄墙时仅消除法向速度，保留沿墙动量', () => {
    const yaw = Math.PI / 4, k = Math.SQRT1_2
    const flow = new WaterFlow(field(() => 0, [{ ...wall, yaw }]))
    const s = source(-.4 * k, .4 * k, 34, -30)
    const cells = advance(flow, s, 1)
    expect(cells.every(c => k * (c.position.x - c.position.z) + c.radius <= -wall.halfX)).toBe(true)
    expect(k * (s.velocity.x - s.velocity.z)).toBeCloseTo(0, 8)
    expect(k * (s.velocity.x + s.velocity.z)).toBeGreaterThan(2)
  })

  it('沿坡面绕过墙端，在墙的范围内不穿越', () => {
    const halfZ = .65
    const flow = new WaterFlow(field((x, z) => -.12 * x - .08 * z, [{ ...wall, halfZ }]))
    const s = source(-.7)
    let cells: WaterCell[] = []
    for (let tick = 0; tick < 240; tick++) {
      cells = advance(flow, s, 1)
      expect(cells.every(c => c.position.x + c.radius <= -wall.halfX || c.position.z > halfZ)).toBe(true)
    }
    expect(cells.every(c => c.position.x > 0)).toBe(true)
  })

  it('完好舱阻挡双向流动，即使阀门开启也不通液，破裂后水能穿过原舱壁', () => {
    for (const external of [true, false]) {
      const flow = new WaterFlow(field(x => -.12 * x))
      const s = source(external ? -1 : 0, 0, 48)
      const held = advance(flow, s, 100, [chamber])
      expect(held.every(c => c.position.x + c.radius <= (external ? -.6 : .6))).toBe(true)
      expect(mass(held)).toBeCloseTo(.25, 12)
      const freed = advance(flow, s, 90, [{ ...chamber, ruptured: true }])
      expect(freed.every(c => c.position.x > (external ? -.6 : .6))).toBe(true)
    }
  })

  it('高密度水团仍保留所有来源的质量与有限读数', () => {
    const inputs = Array.from({ length: 50 }, (_, i) => source(0, 0, 0, 0, i))
    const cells = new WaterFlow().step(inputs)
    expect(new Set(cells.map(c => c.source.id)).size).toBe(50)
    expect(mass(cells)).toBeCloseTo(12.5, 10)
    expect(volume(cells)).toBeCloseTo(.0125, 10)
    expect(cells.every(c => c.depth > 0 && Number.isFinite(c.velocity.x + c.velocity.z + c.depth))).toBe(true)
  })
})
