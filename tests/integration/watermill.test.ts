import {expect,it} from 'vitest'
import {Mesh,Scene} from 'three'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {villageCanal} from '../../src/field/waterways'
import {createBanks} from '../../src/field/banks'
import {gatePoint} from '../../src/field/contact'
import {millAngle,millSeat} from '../../src/field/watermill'
import {HandGuide} from '../../src/field/handGuide'
import type {Focus} from '../../src/field/hand'

it('水车只由实际过水量驱动，在同一帧重复绘制不多转，退场不留旧轮',async()=>{
  const world=await createFieldWorld({props:[],obstacles:[],basins:[villageCanal[0],
    {...villageCanal[1],pipe:{...villageCanal[1].pipe!,target:0}}]})
  const scene=new Scene(),view=createBanks(scene)
  const rotor=()=>scene.getObjectByName('水车 · 过水轮') as Mesh
  try {
    const spring=world.frame.basins![1],point=gatePoint(spring),r=millSeat(spring)!.r
    const origin=vec3(-2,1.75,3),host=world.openCast({id:1,origin,aim:point,ground:false,caster:()=>origin})
    view.update(world.frame)
    expect(rotor().rotation.z).toBe(0)
    host.call('set_gate',[point,1])
    for(let i=0;i<39;i++)view.update(world.step())
    const angle=rotor().rotation.z,flow=world.frame.basins![1]
    expect(angle).toBeCloseTo(millAngle(flow,r),9)
    expect(angle).toBeGreaterThan(.01)
    view.update(world.frame)
    expect(rotor().rotation.z).toBe(angle)
    host.call('set_gate',[point,0])
    for(let i=0;i<60;i++) view.update(world.step())
    expect(rotor().rotation.z).toBeCloseTo(millAngle(world.frame.basins![1],r),9)
    view.update({...world.frame,basins:[]})
    expect(scene.children.length).toBe(0)
  } finally {view.dispose();world.dispose()}
})

it('只在视线停留后提示新动作，已学过的动作不再轮播，蓄力时让出视野',()=>{
  const guide=new HandGuide(),point=vec3(1,0,2)
  const gate:Focus={art:'heat',charging:false,strength:0,path:[],
    hit:{surface:'gate',ref:{kind:'gate',id:1},point,mark:point}}
  expect(guide.read(0,'heat',undefined)).toContain('施法')
  expect(guide.read(7,'heat',gate)).toBeUndefined()
  expect(guide.read(7.1,'heat',undefined)).toBeUndefined()
  expect(guide.read(8,'heat',gate)).toBeUndefined()
  expect(guide.read(8.56,'heat',gate)).toContain('水车')
  expect(guide.read(8.7,'heat',{...gate,charging:true})).toBeUndefined()
  expect(guide.read(20,'heat',gate)).toBeUndefined()
  expect(guide.read(25,'heat',gate)).toBeUndefined()
  expect(guide.read(30,'cold',undefined)).toContain('冰路')
  expect(guide.read(35,'cold',undefined)).toBeUndefined()
})
