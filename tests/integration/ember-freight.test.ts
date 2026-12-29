import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {liquidHeat} from '../../src/world/water-heat'

const start=-4.46
async function arrival(temperature:number,heatJ:number,y:number,baffle=false,bore?:'first'|'last'){
  const g=new OutdoorGrid(5)
  const w=await createFieldWorld({
    props:[start,start+.39].map(x=>({role:'test',shape:'Cube',size:.14,massKg:.6,
      position:vec3(x,1.05,.5),heatJ:(temperature-20)*960})),
    outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),
      pools:[{x0:-5,x1:-3,z0:0,z1:1,levelM:.98,temperatureC:20}]},
    obstacles:baffle?[{x:-4.83,z:.5,halfX:.04,halfZ:.5,height:1.65}]:[],
  })
  try{
    const f=g.frontier,b=w.frontier!
    f.link(1,3,0,()=>b)
    b.publish()
    const surge=()=>f.water(f.facing(1,g.at(4.5,.5))!,{
      kg:190,sediment:0,heatJ:liquidHeat(190,20),speed:0,lateral:0,mechanicalJ:2010})
    if(bore==='first')surge()
    const at=vec3(4.94,y,.5)
    expect(f.ash(at,vec3(5.08,y,.5),{age:.05,heatJ,position:at,velocity:vec3(8,0,0)},vec3(6.22,y,.5))).toBe(true)
    if(bore==='last')surge()
    b.publish()
    const frame=w.step(),out=frame.outdoors!
    expect(out.transfer!.incoming.ashJ).toBe(heatJ)
    expect(out.embers).toHaveLength(0)
    expect(Math.abs(frame.energy!.thermalErrorJ)).toBeLessThan(.00001)
    return {t:frame.bodies.map(b=>b.temperatureC!),fire:frame.bodies.map(b=>b.burning),
      water:out.thermalJ-out.airHeatJ!,air:out.airHeatJ!,used:frame.matter!.oxygenUsedKg}
  }finally{w.dispose()}
}

describe('越界飞火与同一条水路里的漂浮物',()=>{
  it('先碰到的露出水面的木箱从火星接热，只有预热足够的木材会有火焰',async()=>{
    const cold=await arrival(20,7200,1.12)
    expect(cold.t[0]).toBeGreaterThan(25)
    expect(cold.t[1]).toBeCloseTo(20,3)
    expect(cold.fire).toEqual([false,false])
    const hot=await arrival(298,7200,1.12)
    expect(hot.fire).toEqual([true,false])
    expect(hot.used).toBeGreaterThan(0)
    const cooled=await arrival(298,1700,1.12)
    expect(cooled.fire).toEqual([false,false])
    expect(cooled.t[0]).toBeLessThan(298)
  })
  it('水线与挡墙会截住火星，水和飞火同帧到达时改变收件顺序不改变热量',async()=>{
    const wet=await arrival(20,7200,.95)
    expect(wet.t[0]).toBeCloseTo(20,2)
    const stopped=await arrival(20,7200,1.17,true)
    expect(stopped.t[0]).toBeCloseTo(20,3)
    expect(wet.water-stopped.water).toBeCloseTo(7200,0)
    const a=await arrival(20,7200,1.12,false,'first'),b=await arrival(20,7200,1.12,false,'last')
    expect(a).toEqual(b)
    expect(a.t[0]).toBeCloseTo(20,2)
  })
})
