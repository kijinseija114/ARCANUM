import { describe, expect, it } from 'vitest'
import { heatLimit, measureLab, presets } from '../../src/app/materials'
import { stateOf } from '../../src/app/matterReading'
import { JOULES_PER_MP } from '../../src/contracts'

describe('工坊材料实验的法术实测', () => {
  it('木箱达到燃点才消耗已有燃料，隔离预览不会把火带入下一次试验', async () => {
    const hot = await measureLab(presets.Cube)
    expect(hot.specimen.material).toBe('Wood')
    expect(hot.specimen.burning).toBe(true)
    expect(hot.specimen.fuelFraction).toBeLessThan(1)
    expect(hot.matter.creationMana).toBe(0)
    expect(hot.matter.ignitions).toBe(1)
    expect(hot.matter.chemicalJ).toBeGreaterThan(0)
    const warm = await measureLab({ ...presets.Cube, heat: 27000 })
    expect(warm.matter.ignitions).toBe(0)
    expect(warm.specimen.fuelFraction).toBe(1)
  })

  it('加热量相同，冰经历潜热平台而岩石保持固态', async () => {
    const half = await measureLab({ ...presets.Ice, heat: 3000 })
    expect(half.specimen.temperatureC).toBeCloseTo(0)
    expect(half.specimen.meltFraction).toBeGreaterThan(.4)
    expect(stateOf(half.specimen)).toBe('固液共存')
    const ice = await measureLab(presets.Ice)
    const rock = await measureLab(presets.Stone)
    expect(ice.readings).toHaveLength(420)
    expect(ice.readings[0].sample).toBeLessThan(0)
    expect(ice.matter.melts).toBe(1)
    expect(stateOf(ice.specimen)).toBe('液态')
    expect(stateOf(rock.specimen)).toBe('固态')
    expect(ice.matter.heatingJ).toBe(presets.Ice.heat * JOULES_PER_MP)
    expect(rock.matter.heatingJ).toBe(ice.matter.heatingJ)
    expect(ice.matter.coolingJ).toBeGreaterThan(0)
    expect(ice.matter.creationMana).toBeGreaterThan(rock.matter.creationMana)
    expect(ice.peak).toBeLessThan(rock.peak)
  })

  it('金属隔空搬运热量与紧贴传热可单独开启，两者分别计量', async () => {
    const linked = await measureLab(presets.Metal)
    expect(linked.source).toContain('transfer_heat(sample, sink, 96)')
    expect(linked.matter.transferJ).toBe(96 * 256)
    expect(linked.matter.contactJ).toBe(0)
    expect(linked.sink?.meltFraction).toBeGreaterThan(0)
    const contact = await measureLab({ ...presets.Metal, transfer: 0, contact: true })
    expect(contact.source).not.toContain('transfer_heat')
    expect(contact.matter.transferJ).toBe(0)
    expect(contact.matter.contactJ).toBeGreaterThan(0)
    expect(contact.sink?.meltFraction).toBeGreaterThan(0)
    const alone = await measureLab({ ...presets.Metal, transfer: 0 })
    expect(alone.sink).toBeUndefined()
    expect(alone.specimen.temperatureC).toBeGreaterThan(contact.specimen.temperatureC!)
  })

  it('玻璃撞击后保留原试样的第一块碎片，静置对照组保持完好', async () => {
    const impact = await measureLab(presets.Glass)
    expect(impact.specimen.fragment).toBe(true)
    expect(impact.specimen.integrity).toBe(0)
    expect(impact.fragments).toBeGreaterThan(1)
    expect(impact.matter.fractures).toBe(1)
    const control = await measureLab({ ...presets.Glass, speed: 0 })
    expect(control.specimen.integrity).toBe(1)
    expect(control.fragments).toBe(0)
  })

  it('加热上限预留制冰、运动和碎片的维持费', async () => {
    for (const preset of Object.values(presets)) {
      const recipe = { ...preset, speed: preset.material === 'Cube' ? 0 : 48, transfer: 512, contact: true }
      const result = await measureLab({ ...recipe, heat: heatLimit(recipe) })
      expect(result.mana).toBeLessThanOrEqual(32768)
      expect(result.mana).toBeGreaterThan(result.matter.creationMana)
    }
  })
})
