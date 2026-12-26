import { expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Scene } from 'three'
import { vec3, type VesselFrame, type WorldFrame } from '../../src/contracts'
import { createFlow } from '../../src/rendering/flow'

const origin = vec3(0,0,0)
const frame: WorldFrame = {tick:1,bodies:[],effects:[],collisions:[]}
function vessel(): VesselFrame {
  return {
    center:vec3(1,2,3),dx:.1,rotation:{x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2},
    velocity:origin,angularVelocity:origin,wetCenter:origin,
    walls:[{center:vec3(.1,0,0),half:vec3(.05,.05,.0055)},
      {center:vec3(.2,0,0),half:vec3(.05,.05,.0055)}],
    cells:[{center:vec3(0,.1,0),fraction:.7},{center:origin,fraction:0}],
    totalKg:2,kg:.7,heatJ:1e5,spilledKg:0,spilledJ:0,capturedKg:0,pendingJ:0,pendingKg:0,
  }
}

it('局部舱壁和液体格共用刚体位置及四元数，开口处不生面，接缝不重复描边',()=>{
  const scene=new Scene(), flow=createFlow(scene)
  flow.tick({...frame,vessels:[vessel()]})
  flow.upload()
  const walls=scene.getObjectByName('Vessel glass') as InstancedMesh
  const liquid=scene.getObjectByName('Vessel water') as InstancedMesh
  const m=new Matrix4()
  expect(walls.count).toBe(2)
  expect(walls.instanceColor?.getY(0)).toBe(13)
  expect(walls.instanceColor?.getY(1)).toBe(14)
  walls.getMatrixAt(0,m)
  expect(m.elements[13]).toBeCloseTo(2.1,5)
  expect(m.elements[1]).toBeCloseTo(.1,5)
  expect(m.elements[10]).toBeCloseTo(.011,5)
  expect(liquid.count).toBe(1)
  liquid.getMatrixAt(0,m)
  expect(m.elements[12]).toBeCloseTo(.9,5)
  expect(liquid.geometry.getAttribute('localUp').getX(0)).toBeCloseTo(1)
  expect(liquid.instanceColor?.getZ(0)).toBeCloseTo(.7)
  flow.dispose()
  expect(scene.children).toHaveLength(0)
})

it('加速时读取实际有效上方向，水排空仅保留容器，跨场景清理实例',()=>{
  const scene=new Scene(), flow=createFlow(scene,true), v=vessel()
  flow.tick({...frame,vessels:[v]})
  flow.tick({...frame,vessels:[{...v,up:vec3(0,0,1)}]})
  flow.upload()
  const liquid=scene.getObjectByName('Vessel water') as InstancedMesh
  const glass=scene.getObjectByName('Vessel glass') as InstancedMesh
  expect(liquid.geometry.getAttribute('localUp').getZ(0)).toBeCloseTo(1)
  flow.tick({...frame,vessels:[{...v,cells:[],kg:0}]})
  flow.upload()
  expect(liquid.visible).toBe(false)
  expect(glass.visible).toBe(true)
  flow.tick(frame)
  flow.upload()
  expect(glass.visible).toBe(false)
  flow.reset()
  expect(scene.children.every(o=>!o.visible)).toBe(true)
  flow.dispose()
})

it('水、冰、油共享容器的有效重力轴，倾倒后以体积分数重建相界',()=>{
  const scene = new Scene(), flow = createFlow(scene), v = vessel()
  const mixed = {center:origin,fraction:.85,oilFraction:.1,iceFraction:.25}
  const draw = () => { flow.tick({...frame,vessels:[v]}); flow.upload() }
  v.cells = [mixed,{center:vec3(.1,0,0),fraction:1,iceFraction:1},
    {center:vec3(.2,0,0),fraction:.5,oilFraction:.5}]
  v.up = vec3(0,1,0)
  draw()
  const liquid = scene.getObjectByName('Vessel water') as InstancedMesh
  const cuts = liquid.geometry.getAttribute('phaseCut')
  const top = liquid.geometry.getAttribute('topCut')
  expect(liquid.count).toBe(3)
  expect(cuts.getX(0)).toBeCloseTo(0,6)
  expect(cuts.getY(0)).toBeCloseTo(.25,6)
  expect(top.getY(0)).toBeCloseTo(-.15,6)
  expect([cuts.getX(1),cuts.getY(1)]).toEqual([-1,1])
  expect([cuts.getX(2),cuts.getY(2)]).toEqual([-1,-1])
  v.up = vec3(1,1,0)
  draw()
  // At 45 degrees the upper quarter cuts off a triangular prism of area 1/4.
  expect(cuts.getY(0)).toBeCloseTo(Math.SQRT1_2-.5,5)
  v.up = vec3(1,1,1)
  mixed.fraction = 1
  mixed.iceFraction = 2/3
  mixed.oilFraction = 1/6
  draw()
  // Each end of the body diagonal bounds exactly one 1/6-volume tetrahedron.
  expect(cuts.getX(0)).toBeCloseTo(-.5/Math.sqrt(3),5)
  expect(cuts.getY(0)).toBeCloseTo(.5/Math.sqrt(3),5)
  v.cells = [{center:origin,fraction:.5}]
  draw()
  expect([cuts.getX(0),cuts.getY(0)]).toEqual([1,1])
  flow.dispose()
})

it('地形油膜取实时厚度和水上标志，仅燃烧中的斑块显示火焰',()=>{
  const scene = new Scene(), flow = createFlow(scene,true)
  const patch = {position:vec3(.4,.13,-.22),velocity:origin,radius:.1,depth:.008,
    kg:.2,heatJ:0,temperatureC:80,burning:true,floating:true}
  const draw = () => { flow.tick({...frame,groundOil:[patch]}); flow.upload() }
  draw()
  const oil = scene.getObjectByName('Ground oil') as InstancedMesh
  const fire = scene.getObjectByName('Ground oil flame') as InstancedMesh
  const m = new Matrix4()
  oil.getMatrixAt(0,m)
  expect(m.elements[5]).toBeCloseTo(.004,6)
  expect(m.elements[13]).toBeCloseTo(.13)
  expect(oil.instanceColor?.getY(0)).toBe(1)
  const released:string[] = []
  for (const b of [oil,fire]) {
    b.geometry.addEventListener('dispose',()=>released.push('geometry'))
    b.addEventListener('dispose',()=>released.push('mesh'))
    if (!Array.isArray(b.material)) b.material.addEventListener('dispose',()=>released.push('material'))
  }
  fire.getMatrixAt(0,m)
  expect(fire.count).toBe(1)
  expect(m.elements[13]).toBeCloseTo(.134,5)
  patch.floating = patch.burning = false
  draw()
  expect(oil.instanceColor?.getY(0)).toBe(0)
  expect(fire.visible).toBe(false)
  flow.tick(frame)
  flow.upload()
  expect(oil.visible).toBe(false)
  draw()
  expect(scene.getObjectByName('Ground oil')).toBe(oil)
  flow.reset()
  expect(oil.count).toBe(0)
  expect(fire.count).toBe(0)
  flow.dispose()
  expect(scene.children).toHaveLength(0)
  expect(released.sort()).toEqual(['geometry','geometry','material','material','mesh','mesh'])
})
