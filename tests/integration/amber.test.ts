import { describe, expect, it } from 'vitest'
import { amberSpell, measureAmber, observation, preheat } from '../../src/app/amber'
import { AMBER } from '../../src/world/fuel'

describe('琥珀油工坊校准', () => {
  it('先加热燃液再加热空气，实测预热、点火和释热曲线', async () => {
    const run = await measureAmber({oil:1250,air:5200})
    expect(run.outcome).toBe('passed')
    expect(run.mana).toBe(6450)
    expect(run.frames).toHaveLength(observation + 1)
    expect(run.first).toBe(preheat + 1)
    expect(run.frames[preheat].vapor).toBeGreaterThan(0)
    expect(run.frames[preheat].energyJ).toBe(0)
    expect(run.frames[run.first].flames.some(Boolean)).toBe(true)
    expect(run.frames[run.peak].gauge).toBeGreaterThan(0)
    expect(run.frames[run.peak].gauge).toBeLessThan(48000)
    for (const f of run.frames) {
      expect(f.burnedKg * AMBER.fuel).toBeCloseTo(f.energyJ, 5)
      expect(f.kg + f.burnedKg + f.vaporKg).toBeCloseTo(.1, 9)
    }
  })
  it('关掉任一项供热或全程断供，燃烧不会自动发生', async () => {
    for (const [oil, air] of [[0,5200],[1250,0],[0,0]]) {
      const r = await measureAmber({oil,air})
      expect(r.mana).toBe(oil + air)
      expect(r.first).toBe(-1)
      expect(r.heat).toBe(0)
      expect(r.outcome).toBe('cold')
    }
  })
  it('初始配方超压，限制输入并可取消实测', async () => {
    expect((await measureAmber()).outcome).toBe('pressure')
    expect(() => amberSpell({oil:99999,air:50})).toThrow()
    await expect(measureAmber(undefined, AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
  })
})
