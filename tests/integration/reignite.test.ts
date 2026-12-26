import { describe, expect, it } from 'vitest'
import { changeStep, lastStep, measureReignition } from '../../src/app/reignite'

describe('通风复燃', () => {
  it.each(['closed', 'open', 'break'] as const)('measures the same depletion followed by %s', async mode => {
    const run = await measureReignition(mode)
    const { frames, extinguished, opened, reignited } = run
    const before = frames[changeStep - 1]
    expect(run.geometry.length).toBeGreaterThan(1)
    expect(run.peakPa).toBeGreaterThanOrEqual(before.gaugePa)
    expect(frames).toHaveLength(lastStep + 1)
    expect(frames[1].burning).toBe(true)
    expect(extinguished).toBeGreaterThan(1)
    expect(extinguished).toBeLessThan(changeStep)
    expect(before).toMatchObject({ sealed: true, burning: false, broken: false })
    expect(before.oxygen).toBeLessThan(.155)
    expect(before.temperatureC).toBeGreaterThan(300)
    expect(before.gaugePa).toBeGreaterThan(0)
    expect(before.gasFuelJ).toBeGreaterThan(100000)
    expect(before.smokeKg).toBeGreaterThan(0)
    expect(before.burnedJ).toBe(0)
    if (mode === 'closed') {
      expect(run.flash).toBe(-1)
      expect(opened).toBe(-1)
      expect(reignited).toBe(-1)
      expect(frames[lastStep].sealed).toBe(true)
    } else {
      expect(opened).toBe(changeStep)
      expect(frames[opened]).toMatchObject({ sealed: false, broken: mode === 'break', burning: false })
      expect(reignited).toBeGreaterThan(opened)
      expect(run.flash).toBeGreaterThan(opened)
      expect(run.flash).toBeLessThan(reignited)
      expect(frames[run.flash].burning).toBe(false)
      expect(frames[run.flash].front.filter(q=>q>0)).toHaveLength(1)
      expect(frames.some(f=>f.front.filter(q=>q>0).length>=4)).toBe(true)
      expect(run.pulsePa).toBeGreaterThan(1000)
      expect(frames[reignited].burning).toBe(true)
      expect(frames[reignited].oxygen).toBeGreaterThan(before.oxygen)
      expect(frames[reignited].gaugePa).toBeLessThan(before.gaugePa)
      const field = frames[opened + 8].cells
      expect(field.length).toBe(run.geometry.length)
      expect(Math.max(...field) - Math.min(...field)).toBeGreaterThan(.001)
    }
  }, 15000)

  it('room ventilation with enough cooling supplies oxygen without igniting smoke', async () => {
    const run = await measureReignition('cool')
    expect(run.transferJ).toBeGreaterThan(700000)
    expect(run.opened).toBe(changeStep)
    const end = run.frames[lastStep]
    expect(end.oxygen).toBeGreaterThan(.17)
    expect(end.gasFuelJ).toBeGreaterThan(0)
    expect(end.temperatureC).toBeLessThan(200)
    expect(end.burnedJ).toBe(0)
    expect(run.flash).toBe(-1)
    expect(run.reignited).toBe(-1)
  },15000)

  it('stops between chunks when leaving an experiment', async () => {
    const controller = new AbortController()
    const recording = measureReignition('open', controller.signal, tick => {
      if (tick === 60) controller.abort()
    })
    await expect(recording).rejects.toMatchObject({ name: 'AbortError' })
  })
})
