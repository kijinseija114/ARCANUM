import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Overland} from '../../src/world/overland'
import {FuelElement,Wildfire} from '../../src/world/wildfire'
import {flameK,sources,solidAngle,viewFactor} from '../../src/world/heat-view'
import {emptyMatter} from '../../src/world/thermal'

it('受火面按立体角分配。近距离看立方体一面占球面的六分之一，薄板翻转后露出窄边',()=>{
  const grid=new OutdoorGrid(8)
  const p=vec3(0,2,2)
  const b=new FuelElement(grid,{key:'screen',kind:'wall',center:vec3(0,2,0),half:vec3(1,1,1),yaw:0})
  expect(solidAngle(b,p)).toBeCloseTo(4*Math.PI/6,10)
  const half=b.half=vec3(1,1,.044)
  const front=solidAngle(b,p)
  b.yaw=Math.PI/2
  const edge=solidAngle(b,p)
  expect(edge).toBeGreaterThan(0)
  expect(edge).toBeLessThan(.2*front)
  b.pose={half,rotation:{x:Math.SQRT1_2,y:0,z:0,w:Math.SQRT1_2}}
  b.half=vec3(1,.044,1)
  expect(solidAngle(b,p)).toBeCloseTo(edge,9)
  expect(solidAngle(b,vec3(0,4,0))).toBeCloseTo(front,9)
})

it('长梁靠近墙角的一端仍照得到木墙，完整石屏挡热，缺口只让部分热量通过',()=>{
  const grid=new OutdoorGrid(10)
  const beam=new FuelElement(grid,{key:'beam',kind:'rail',center:vec3(0,.5,0),half:vec3(4,.3,.1),yaw:0})
  const wall=new FuelElement(grid,{key:'wall',kind:'wall',center:vec3(4.85,1.2,2),half:vec3(.65,1.2,.12),yaw:0})
  beam.watts=2400000
  const line=sources(beam),received=()=>viewFactor(line,wall,grid.geometry)
  expect(viewFactor([beam.center],wall,grid.geometry)).toBe(0)
  const open=received()
  expect(open).toBeGreaterThan(0)
  const flagstone={x:3,z:1,halfX:3,halfZ:.12,base:0,height:4}
  grid.barriers([flagstone])
  expect(received()).toBe(0)
  grid.barriers([{...flagstone,x:1,halfX:2.86}])
  expect(received()).toBeGreaterThan(0)
  expect(received()).toBeLessThan(open)
})

it('累计辐照受火焰温度限制，超过吸收上限的能量留在外界，不重复蒸发同一份水',()=>{
  const grid=new OutdoorGrid(4),m=emptyMatter()
  const air=new OutdoorAir(grid)
  const fire=new Wildfire(grid,{radius:4,beds:[{kind:'grass',x0:0,z0:0,x1:1,z1:1}]},air,new Overland(grid))
  const p=fire.cover[0],initial=p.thermalJ,water=p.moistureKg
  for(let i=0;i<5;i++)fire.radiation(p.index,500000,m)
  expect(p.temperatureC).toBeCloseTo(flameK-273.15,8)
  expect(fire.vaporKg).toBeCloseTo(water,10)
  expect(m.ambientJ).toBeGreaterThan(1e6)
  expect(p.thermalJ-initial+air.heatJ+air.latentJ+m.ambientJ).toBeCloseTo(2500000,5)
})
