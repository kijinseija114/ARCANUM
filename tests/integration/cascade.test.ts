import { describe, expect, it } from 'vitest'
import { cases, duration, measureCascade, rating } from '../../src/app/cascade'

describe('工坊水汽实验的闭环对照', () => {
  it('加热冰块后，融水先接触热端再汽化，最终冲破舱体', async () => {
    const frames = await measureCascade(cases[0])
    const wet = frames.findIndex(f => f.liquid.length > 0)
    const contact = frames.findIndex(f => f.contact > 0)
    const boil = frames.findIndex(f => f.vapor > .000001)
    const failure = frames.findIndex(f => f.broken)
    expect(frames.length).toBe(duration + 1)
    expect(wet).toBeGreaterThan(0)
    expect(contact).toBeGreaterThan(wet)
    expect(boil).toBeGreaterThan(contact)
    expect(failure).toBeGreaterThan(boil)
    expect(frames[failure].pressure).toBeGreaterThan(5500)
    expect(frames[failure].lid).toBeDefined()
    expect(frames.at(-1)!.pressure).toBeCloseTo(0, 4)
    for (const f of frames.slice(wet)) {
      expect(f.liquid.reduce((sum, cell) => sum + cell.kg, 0) + f.vapor).toBeCloseTo(.25, 7)
    }
  })

  it.each(cases.slice(1))('仅改变 $name 时，在观察窗口内保持完好', async setup => {
    const last = (await measureCascade(setup)).at(-1)!
    expect(last.broken).toBe(false)
    expect(last.peakPa).toBeLessThan(rating)
    if (setup.valve) {
      expect(last.vapor).toBeGreaterThan(.08)
      expect(last.peakPa).toBeLessThan(200)
    } else {
      expect(last.contact).toBe(0)
      expect(last.vapor).toBe(0)
    }
  })
})
