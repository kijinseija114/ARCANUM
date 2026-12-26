import {expect,it} from 'vitest'
import {Ray,Vector3} from 'three'
import {CRYSTAL,crystalHull} from '../../src/contracts/crystal'
import {lanternDistance,lanternGlass} from '../../src/field/lantern'

it('八面灯的棱、束边和灯尖都落在拾取与物理共用的外壳上',()=>{
  const g=lanternGlass(),positions=g.getAttribute('position')
  expect(positions.count).toBeGreaterThan(150)
  const radial=new Ray()
  let error=0
  for(let i=0;i<positions.count;i++) {
    const p=new Vector3().fromBufferAttribute(positions,i)
    radial.direction.copy(p).normalize().negate()
    radial.origin.copy(p).addScaledVector(radial.direction,-2)
    error=Math.max(error,Math.abs(lanternDistance(radial,1)-2))
  }
  expect(error).toBeLessThan(.00001)
  const hull=crystalHull(.33)
  expect(hull[1]).toBeCloseTo(.33*CRYSTAL.tip)
  expect(hull[6]).toBeCloseTo(.33)
  g.dispose()
})

it('原球形包围体以外的灯尖可以选中，斜边之外的空隙不会截获光线',()=>{
  const ray=new Ray(new Vector3(0,.445,3),new Vector3(0,0,-1))
  expect(lanternDistance(ray,.33)).toBeLessThan(3)
  ray.origin.set(.25,.199,3)
  expect(lanternDistance(ray,.33)).toBeLessThan(3)
  ray.origin.set(.25,.251,3)
  expect(lanternDistance(ray,.33)).toBe(Infinity)
  ray.origin.set(.51,0,3)
  expect(lanternDistance(ray,.33)).toBe(Infinity)
})
