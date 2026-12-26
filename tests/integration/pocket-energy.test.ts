import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {commonsSites} from '../../src/field/commons'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {createFieldWorld} from '../../src/world'

it.each([170n,320n])('村庄双气室注热 %s MP 后，压缩、抬升、内流和耗散的总收支闭合',async dose=>{
  const w=await createFieldWorld(fieldOptions(chapters[freeIndex]))
  try{
    const origin=vec3(.55,1.65,5.5),aim=commonsSites.left
    const h=w.openCast({id:1,origin,aim,caster:()=>origin,ground:false})
    for(let i=0;i<120;i++)w.step()
    h.call('heat_air',[aim,dose])
    let mechanical=0,thermal=0,slosh=0,joined=false,ignited=false
    for(let i=0;i<240;i++){
      const f=w.step(),e=f.energy!,v=f.vessels![1]
      mechanical=Math.max(mechanical,Math.abs(e.mechanicalErrorJ))
      thermal=Math.max(thermal,Math.abs(e.thermalErrorJ))
      slosh=Math.max(slosh,v.sloshJ!)
      joined ||= v.pockets!.length===1
      ignited ||= v.gasBurnJ!>0
    }
    expect(ignited).toBe(dose===320n)
    expect(joined).toBe(true)
    expect(slosh).toBeGreaterThan(10)
    expect(w.frame.vessels![1].sloshJ).toBeLessThan(slosh*.1)
    expect(w.frame.matter!.vesselHydraulicJ).toBeGreaterThan(100)
    expect(thermal).toBeLessThan(1e-5)
    expect(mechanical).toBeLessThan(.25)
  }finally{w.dispose()}
},30000)
