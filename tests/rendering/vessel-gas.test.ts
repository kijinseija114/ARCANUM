import {expect,it} from 'vitest'
import {InstancedMesh,Matrix4,Scene,type ShaderMaterial} from 'three'
import {vec3,type VesselFrame} from '../../src/contracts'
import {createVessels} from '../../src/rendering/vessels'

const zero=vec3(0,0,0)
const clear={
  center:zero,volumeM3:.004,pressurePa:101325,temperatureC:20,oxygen:.209,
  steamKg:0,fuelVaporKg:0,gasFuelJ:0,gasJ:0,gasBurnJ:0,dryKg:.005,oxygenKg:.001,openings:0,
}
function tube():VesselFrame {
  return {
    center:vec3(2,1,-3),dx:.15,rotation:{x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2},
    velocity:zero,angularVelocity:zero,wetCenter:zero,walls:[],
    totalKg:5,kg:4,heatJ:0,spilledKg:0,spilledJ:0,capturedKg:0,pendingJ:0,pendingKg:0,
    pockets:[clear,clear],
    cells:[
      {center:vec3(-.15,0,0),pocket:0,fraction:.6,oilFraction:.1,iceFraction:.1},
      {center:zero,pocket:0,fraction:1},
      {center:vec3(.15,0,0),pocket:1,fraction:0},
    ],
  }
}

it('清洁常压空气不分配气相批次，汽雾与局部油气互不串色，液塞格不生成气相',()=>{
  const scene=new Scene(),v=tube(),view=createVessels(scene,true,{value:0})
  view.upload([v])
  expect(scene.getObjectByName('Vessel gas')).toBeUndefined()
  v.pockets=[{...clear,steamKg:.0006},{...clear,fuelVaporKg:.00015,gasBurnJ:620}]
  view.upload([v])
  const gas=scene.getObjectByName('Vessel gas') as InstancedMesh
  const water=scene.getObjectByName('Vessel water') as InstancedMesh
  expect(gas.count).toBe(2)
  expect(water.count).toBe(2)
  expect(gas.renderOrder).toBeLessThan(water.renderOrder)
  expect((gas.material as ShaderMaterial).depthWrite).toBe(false)
  expect(gas.instanceColor!.getX(0)).toBeGreaterThan(0)
  expect(gas.instanceColor!.getY(0)).toBe(0)
  expect(gas.instanceColor!.getX(1)).toBe(0)
  expect(gas.instanceColor!.getY(1)).toBeGreaterThan(0)
  const optics=gas.geometry.getAttribute('phaseCut')
  expect(optics.getY(0)).toBe(0)
  expect(optics.getY(1)).toBeGreaterThan(0)
  // Gas and liquid share the exact rotated transform and complementary cuts.
  const a=new Matrix4(),b=new Matrix4()
  water.getMatrixAt(0,a)
  gas.getMatrixAt(0,b)
  expect(a.elements).toEqual(b.elements)
  gas.getMatrixAt(1,b)
  expect(b.elements[13]).toBeCloseTo(1.15)
  expect(gas.geometry.getAttribute('localUp').getX(0)).toBeCloseTo(1)
  for(const key of ['bottomCut','topCut']){
    const g=gas.geometry.getAttribute(key),w=water.geometry.getAttribute(key)
    for(let i=0;i<4;i++){
      expect(g.array[i]).toBeCloseTo(-w.array[i])
      expect(g.array[i+4]).toBe(1)
    }
  }
  view.dispose()
  expect(scene.children).toHaveLength(0)
})

it('两端压差和再连通逐帧更新，回复常压后清空所有气相实例',()=>{
  const scene=new Scene(),v=tube(),view=createVessels(scene,false,{value:0})
  v.pockets=[{...clear,pressurePa:123000},{...clear,pressurePa:84300}]
  view.upload([v])
  const gas=scene.getObjectByName('Vessel gas') as InstancedMesh
  expect(gas.instanceColor!.getZ(0)).toBeGreaterThan(0)
  expect(gas.instanceColor!.getZ(1)).toBeLessThan(0)
  v.pockets=[{...clear,pressurePa:161000}]
  v.cells=v.cells.map(c=>({...c,pocket:0,fraction:.3}))
  v.up=vec3(0,0,1)
  view.upload([v])
  expect(gas.count).toBe(3)
  expect(gas.geometry.getAttribute('localUp').getZ(2)).toBe(1)
  expect(gas.instanceColor!.getZ(0)).toBe(gas.instanceColor!.getZ(2))
  v.pockets=[{...clear,pressurePa:101555}]
  view.upload([v])
  expect(gas.visible).toBe(false)
  expect(gas.count).toBe(0)
  view.dispose()
})
