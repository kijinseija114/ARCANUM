import { describe, expect, it } from 'vitest'
import { hydroSpell, measureHydro } from '../../src/app/hydraulic'

describe('管路与气室工坊',()=>{
  it('编译收阀法术逐步执行和扣费，显示压差后下一步向侧板载入',async()=>{
    const run=await measureHydro('gate',60)
    expect(run.open).toBe(-1)
    expect(run.mana).toBe(720)
    expect(run.frames[180].opening).toBe(1)
    expect(run.frames[210].opening).toBeCloseTo(.5)
    expect(run.frames[240].opening).toBe(0)
    expect(run.peak).toBe(240)
    expect(run.load).toBe(241)
    expect(run.frames[run.load].structural).toBeLessThan(5500)
  },15000)

  it('高位槽通过单向管注水压缩气室，破盖后降低背压并增加进水量',async()=>{
    const sealed=await measureHydro('lid',45,undefined,true)
    const vent=await measureHydro('lid',45)
    expect(vent.open).toBe(46)
    expect(vent.mana).toBe(560)
    expect(vent.peak).toBe(45)
    expect(vent.frames[vent.peak].volume).toBeLessThan(.594)
    expect(vent.frames[vent.peak].temp).toBeGreaterThan(21)
    expect(vent.frames[vent.peak].work).toBeGreaterThan(700)
    expect(vent.frames[45].pressure).toBeCloseTo(sealed.frames[45].pressure,6)
    expect(Math.abs(vent.frames[120].pressure)).toBeLessThan(1)
    expect(sealed.frames[120].pressure).toBeGreaterThan(6000)
    expect(vent.frames[120].speed).toBeGreaterThan(sealed.frames[120].speed)
    expect(vent.frames[120].received).toBeGreaterThan(sealed.frames[120].received+3)
    for (const trial of [sealed,vent]) {
      for (const f of trial.frames) {
        expect(f.received).toBeCloseTo(f.drained,6)
        expect(f.upperLevel+f.level).toBeCloseTo(1.82,7)
        const prior=trial.frames[Math.max(0,f.tick-1)]
        expect(f.received).toBeGreaterThanOrEqual(prior.received-1e-8)
        // Gas uses the waterline at the start of this tick. The sealed tank
        // has a 1 m² footprint and contains no other solid or liquid phase.
        expect(f.volume+prior.level).toBeCloseTo(1,7)
      }
    }
  },15000)

  it('拒绝不合法的步数，关闭窗口能中止实测',async()=>{
    expect(()=>hydroSpell('gate',0)).toThrow()
    expect(()=>hydroSpell('lid',.5)).toThrow()
    const c=new AbortController()
    c.abort()
    await expect(measureHydro('gate',1,c.signal)).rejects.toThrow()
  })
})
