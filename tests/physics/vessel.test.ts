import {describe,expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld, type FieldOptions, type VesselSpec} from '../../src/world'
import {copyFieldOptions} from '../../src/world/field'
import {liquidHeat} from '../../src/world/water-heat'
import {firstPour,measurePour,setupVessel} from '../../src/app/pouring'

const center=vec3(0,.42,0), zero=vec3(0,0,0)
const cup:VesselSpec={center,layers:[['###','##.'],['###','##.'],['^##','^^.']],
  dx:.08,dryKg:1.8,waterKg:4,temperatureC:22}
const rig=(vessel=cup):FieldOptions=>({obstacles:[],props:[],vessels:[vessel]})

describe('动态容器三维内腔',()=>{
  it('非矩形层、侧孔、封闭凹腔与输入快照',()=>{
    const layers=[['.#.','###'],['.#.','##>']]
    const f=copyFieldOptions(rig({...cup,layers,waterKg:1}))
    layers[0][0]='...'
    expect(f.vessels![0].layers[0][0]).toBe('.#.')
    for(const bad of [[['#>##']],[['.']], [['^'],['#']], [['#','##']],[['?']]]) {
      expect(()=>copyFieldOptions(rig({...cup,layers:bad,waterKg:0}))).toThrow()
    }
    expect(()=>copyFieldOptions(rig({...cup,waterKg:8}))).toThrow(/装水量/)
    expect(()=>copyFieldOptions(rig({...cup,rotation:{x:0,y:0,z:0,w:0}}))).toThrow()
  })

  it('腾空平移和坠地，闭合内腔不穿漏，质量惯性与装量同步',async()=>{
    const w=await createFieldWorld(rig({...cup,layers:[['###','##.'],['###','##.']],
      angularVelocity:vec3(3,2,-1),velocity:vec3(1,0,.2)}))
    try {
      const f0=w.frame.vessels![0]
      expect(f0.totalKg).toBeCloseTo(5.8,4)
      for(let i=0;i<75;i++) {
        const v=w.step().vessels![0]
        expect(v.kg).toBeCloseTo(4,9)
        expect(v.heatJ).toBeCloseTo(liquidHeat(4,22),5)
        expect(v.spilledKg).toBe(0)
        expect(v.cells.every(c=>c.fraction>=-1e-10 && c.fraction<=1+1e-10)).toBe(true)
      }
      expect(w.frame.vessels![0].center.x).toBeGreaterThan(.08)
      expect(w.frame.vessels![0].center.y).toBeLessThan(.35)
      w.reset()
      expect(w.frame.vessels![0]).toEqual(f0)
    } finally {w.dispose()}
  })
  it('水从侧孔携热离开，封堵之后不流失，净外流与刚体质量相符',async()=>{
    const input={...cup,center:vec3(0,.14,0),waterKg:6.1}
    const w=await createFieldWorld(rig({...input,layers:[['##>','##.'],['###','##.'],['###','##.']]}))
    try {
      const h=w.openCast({id:1,origin:zero,ground:true,aim:input.center,caster:()=>zero})
      const sample=w.frame.vessels![0]
      expect(h.call('vessel_mass_at',[input.center])).toBeCloseTo(input.waterKg,7)
      expect(()=>h.call('tip_vessel',[input.center,vec3(1,2,24)])).toThrow(/做功/)
      expect(w.frame.vessels![0].angularVelocity).toEqual(sample.angularVelocity)
      for(let i=0;i<45;i++) w.step()
      const v=w.frame.vessels![0]
      expect(v.spilledKg).toBeGreaterThan(.45)
      expect(v.totalKg-v.kg).toBeCloseTo(1.8,4)
      expect(v.kg+v.spilledKg-v.capturedKg).toBeCloseTo(input.waterKg,8)
      // The intermittent air lock adds the dissipated liquid-plug work.
      expect(v.heatJ+v.spilledJ-(w.frame.matter!.vesselHydraulicJ??0))
        .toBeCloseTo(liquidHeat(input.waterKg+v.capturedKg,22),0)
    } finally {w.dispose()}
  })
  it('真实地阵施加有限角冲量，重心改变，壶口出流进入场景',async()=>{
    const r=await measurePour()
    const first=r.frames[0].v,last=r.frames.at(-1)!
    expect(r.ok).toBe(true)
    expect(r.errorKg).toBeLessThan(1e-8)
    expect(r.work).toBeGreaterThan(0)
    expect(r.work).toBeLessThan(64)
    expect(last.outside).toBeGreaterThan(1)
    expect(last.v.wetCenter).not.toEqual(first.wetCenter)
    expect(first.kg).toBeCloseTo(setupVessel(firstPour).waterKg,8)
    expect(last.v.kg+last.v.pendingKg+last.outside).toBeCloseTo(first.kg,7)
  },15000)
  it('空杯和非地阵无免费力矩，离开腔体的查询返回零',async()=>{
    const w=await createFieldWorld(rig({...cup,waterKg:0}))
    try{
      const h=w.openCast({id:7,origin:zero,ground:false,aim:center,caster:()=>zero})
      expect(h.call('vessel_mass_at',[center])).toBe(0)
      expect(h.call('vessel_spill_at',[zero])).toBe(0)
      expect(()=>h.call('tip_vessel',[center,vec3(0,0,1)])).toThrow(/地阵/)
      expect(w.step().vessels![0].totalKg).toBeCloseTo(1.8,4)
    }finally{w.dispose()}
  })
  it('自定义截面，中心空洞也能施法，零力矩水平静放',async()=>{
    const r=await measurePour({...firstPour,impulse:0,custom:'### #.# ###\n\n^^^ ^.^ ^^^'})
    expect(r.retained).toBeCloseTo(1,8)
    expect(r.frames[0].v.cells.length).toBe(16)
    expect(r.errorKg).toBeLessThan(1e-8)
  })
})
