import {expect,it} from 'vitest'
import {WATER_LATENT_VAPOR_J_KG} from '../../src/contracts/materials'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'

function confluence(left:number,right:number,temperature:number,first=1,limit=Infinity){
  const grid=new OutdoorGrid(5),water=new Overland(grid),air=new OutdoorAir(grid),m=emptyMatter()
  const i=grid.at(.5,.5)
  water.initialize({radius:5,paving:Array.from({length:grid.count},(_,j)=>j)})
  // Only two internal faces open. Two donors fill the same dry square
  // in one hydraulic substep. Measure the result before applying heat.
  grid.sillZ.fill(10)
  grid.sillX.fill(10)
  grid.sillX[i-1]=grid.sillX[i]=0
  for(const sign of [first,-first]){
    water.receive(.5+sign,.5,340,liquidHeat(340,temperature))
    grid.frontier.current!.x[i+sign]=sign<0?left:right
  }
  const before=water.mechanical()
  water.advance(.015,m)
  const kg=water.kg[i],initial=water.heat[i]
  const drop=before-water.mechanical()
  const used=water.bedHeat(Math.min(drop,limit),m,air)
  const receipt=water.snapshot().currentMixJ
  expect(kg).toBeGreaterThan(0)
  expect(used).toBeLessThanOrEqual(drop)
  expect(receipt).toBeLessThanOrEqual(used)
  expect(m.riverHeatJ??0).toBeCloseTo(used,9)
  expect(water.bedHeat(drop,m,air)).toBe(0)
  return {kg,receipt,heat:water.heat[i]-initial,vapor:kg-water.kg[i],used}
}

it('两股等速对流相遇，动量相消的能量在汇合点进入水体，交换网格处理顺序仍相同',()=>{
  const speed=1.2
  const a=confluence(speed,-speed,20)
  expect(a.receipt).toBeCloseTo(.5*a.kg*speed**2,9)
  expect(a.heat).toBeCloseTo(a.receipt,6)
  expect(a.vapor).toBe(0)
  expect(confluence(speed,-speed,20,-1)).toEqual(a)
})

it('同向异速、静水压驱动和只有一侧有速度时，不会把迎流摩擦当成汇流热',()=>{
  for(const [l,r] of [[.81,.2],[0,0],[1.3,0]]){
    const a=confluence(l,r,20)
    expect(a.receipt).toBe(0)
  }
})

it('没有多余的水流做功时停止汇流回热，达到沸点的水按汽化潜热扣除实际质量',()=>{
  const a=confluence(1.2,-1.2,100)
  expect(a.vapor).toBeGreaterThan(0)
  expect(a.vapor*WATER_LATENT_VAPOR_J_KG).toBeCloseTo(a.receipt,6)
  const b=confluence(1.2,-1.2,100,1,.0001)
  expect(b.used).toBeLessThanOrEqual(.0001)
  expect(b.receipt).toBe(0)
  expect(b.vapor).toBe(0)
})
