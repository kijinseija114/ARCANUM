import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {PER_OXYGEN_KG} from '../../src/world/smoke'

const basin={center:vec3(0,0,0),nx:6,nz:6,dx:.16,depthM:.36,rimM:.49}
function sample(y:number,massKg=.52,temperatureC=420) {
  return createFieldWorld({obstacles:[],basins:[basin],props:[
    {role:'test',shape:'Cube',packing:'logs',size:.055,massKg,
      heatJ:(temperatureC-20)*1600*massKg,position:vec3(0,y,0)},
  ]})
}

it.each([[.19,0],[.36,.5],[.55,1]])('燃料高度 %s 米，第一步耗氧和燃烧功率只按露出水面的比例 %s 计算',async(y,fraction)=>{
  const world=await sample(y)
  try {
    const f=world.step(),b=f.bodies.find(b=>b.role==='test')!
    expect(b.airFraction).toBeCloseTo(fraction,5)
    expect(b.burning).toBe(fraction>0)
    expect(f.matter!.chemicalJ).toBeCloseTo(1560*fraction,3)
    expect(f.matter!.oxygenUsedKg*PER_OXYGEN_KG).toBeCloseTo(1560*fraction,3)
    expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.00001)
  } finally {world.dispose()}
})

it('带火的重物沉底后仍有余热，失去空气即停止耗氧',async()=>{
  const w=await sample(.55,2.25)
  try {
    expect(w.step().effects.some(e=>e.type==='ignite')).toBe(true)
    let out=0
    for(let i=0;i<70;i++){
      const f=w.step()
      if(f.effects.some(e=>e.type==='extinguish'))out=f.tick
    }
    const before=w.frame.matter!.oxygenUsedKg
    expect(out).toBeGreaterThan(1)
    for(let i=0;i<45;i++)w.step()
    const wood=w.frame.bodies.find(b=>b.role==='test')!
    expect(wood.temperatureC).toBeGreaterThan(300)
    expect(wood.burning).toBe(false)
    expect(wood.airFraction).toBe(0)
    expect(w.frame.matter!.oxygenUsedKg).toBe(before)
  }finally{w.dispose()}
})

it.each([[420,true],[285,false]] as const)('温度 %s°C 的浮木重新露出水面，复燃取决于余温',async(t,burns)=>{
  const w=await sample(.19,.52,t)
  try{
    expect(w.step().matter!.oxygenUsedKg).toBe(0)
    for(let i=0;i<57;i++)w.step()
    const wood=w.frame.bodies.find(b=>b.role==='test')!
    expect(wood.airFraction).toBeGreaterThan(.2)
    expect(wood.burning).toBe(burns)
    expect(w.frame.matter!.oxygenUsedKg>0).toBe(burns)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.00001)
  }finally{w.dispose()}
})
