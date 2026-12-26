import {describe,expect,it} from 'vitest'
import {detectCavity} from '../../src/world/cavity'
import {meshSample,type SampleShape} from '../../src/app/cavity-samples'
import {firstPour,measurePour,setupVessel} from '../../src/app/pouring'

function plan(kind:SampleShape) {
  const {layers,dx}=detectCavity(meshSample(kind))
  const custom=layers.map(layer=>layer.join(' ')).join('\n\n')
  return {...firstPour,custom,dx,impulse:0}
}

describe('识别内腔后直接编译施法和试放',()=>{
  it('侧口弯壶零角冲量下从浸没侧孔排水，逐帧质量闭合',async()=>{
    const input=plan('side')
    expect(setupVessel(input).waterKg).toBeCloseTo(23*.68,8)
    const r=await measurePour(input)
    expect(r.source).toContain('tip_vessel')
    expect(r.first).toBeGreaterThan(0)
    expect(r.work).toBe(0)
    expect(r.retained).toBeLessThan(.99)
    expect(r.errorKg).toBeLessThan(1e-8)
  },30000)
  it('相同采样格距的密闭方罐在倾转中无外流，开孔状态与识别结果一致',async()=>{
    const r=await measurePour({...plan('sealed'),impulse:1})
    expect(r.work).toBeGreaterThan(0)
    expect(r.first).toBe(-1)
    expect(r.frames.every(f=>!f.v.lid && f.v.spilledKg===0)).toBe(true)
    expect(r.retained).toBeCloseTo(1,8)
    expect(r.errorKg).toBeLessThan(1e-8)
  },30000)
})
