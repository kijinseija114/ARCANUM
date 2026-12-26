import { describe, expect, it } from 'vitest'
import { filmSpell, filmTarget, measureFilm, pilotTick } from '../../src/app/oil'

describe('油水分层实测',()=>{
  it('暖油推流，空气热脉冲前无火焰，关闭脉冲后只有蒸发与扩散',async()=>{
    const run=await measureFilm()
    expect(run.first).toBe(pilotTick)
    expect(run.contact).toBeGreaterThan(0)
    expect(run.frames[pilotTick-1].vapor).toBeGreaterThan(0)
    expect(run.frames[pilotTick-1].heat).toBe(0)
    expect(run.frames.at(-1)!.burned).toBeGreaterThan(0)
    expect(run.outcome).toBe('burn')
    for(const f of run.frames) expect(f.kg+f.spilled+f.escaped+f.burned+f.vapor).toBeCloseTo(.1,9)
    const control=await measureFilm({...run.plan,pulse:false})
    expect(control.frames[pilotTick-1]).toEqual(run.frames[pilotTick-1])
    expect(control.first).toBe(-1)
    expect(control.mana+9200).toBe(run.mana)
  },20000)
  it('过缓与过快的石球均弱于中速推流，冷油可达标',async()=>{
    for(const speed of [0,2,4]){
      const run=await measureFilm({speed,oilMP:0,pulse:true})
      expect(run.first).toBe(-1)
      expect(run.frames[run.peak].right>=filmTarget).toBe(speed===2)
      expect(run.outcome).toBe(speed===2?'passed':'short')
    }
  },20000)
  it('可提前退出并拦截不合规输入',async()=>{
    expect(()=>filmSpell({speed:Infinity,oilMP:0,pulse:true})).toThrow()
    await expect(measureFilm(undefined,AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
  })
})
