import {expect,it} from 'vitest'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Wildfire} from '../../src/world/wildfire'
import {Overland} from '../../src/world/overland'
import {Earthworks} from '../../src/world/earth'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'

const dt=1/15

function reach(paved=false,climb=0,temperature=20){
  const grid=new OutdoorGrid(6),water=new Overland(grid),air=new OutdoorAir(grid)
  const i=grid.at(.5,.5),toe=i+1,m=emptyMatter()
  grid.bed[toe]=-climb
  const outdoors={radius:6,soil:'loam' as const,paving:paved?Array.from({length:grid.count},(_,i)=>i):[]}
  const earth=new Earthworks({elevation:new Float32Array(181**2),obstacles:[],props:[],outdoors},grid,water)
  water.initialize(outdoors)
  water.receive(.5,.5,340,liquidHeat(340,temperature))
  const stock=()=>water.mechanical()+earth.mechanicalJ
  const heat=(available=1000)=>water.bedHeat(available,m,air)
  return {i,toe,earth,water,air,grid,stock,m,heat}
}

it('不足以剥离土粒的水流做功暂存三次水力更新，结算后只向原水柱交热一次',()=>{
  const {i,earth,water,stock,m,heat}=reach()
  const initial=stock(),cold=water.heat[i]
  // A known 30 J loss supplied to bed friction, three equal pulses.
  // Shear 1 Pa is below the yield stress of the undisturbed loam.
  for(let t=0;t<3;t++){
    const held=earth.entrain(i,-1,1,10,dt)
    expect(held).toBeCloseTo(7.6,12)
    expect(stock()-initial).toBeCloseTo(held*(t+1),10)
    expect(heat()).toBe(0)
    earth.settle(dt)
  }
  expect(earth.frame.movedKg).toBe(0)
  const budget=earth.erosionWork
  expect(budget.heldJ).toBe(0)
  expect(budget.spentJ).toBe(0)
  expect(budget.releasedJ).toBeCloseTo(22.8,12)
  expect(stock()).toBe(initial)
  expect(heat()).toBeCloseTo(22.8,12)
  expect(heat()).toBe(0)
  expect(water.heat[i]-cold).toBeCloseTo(22.8,6)
  expect(m.riverHeatJ).toBeCloseTo(22.8,12)
})

it('跨高差卷起岸脚泥沙，同一份预算先付抬升和剥离功，余量才能回热',()=>{
  const rise=2.4
  const {i,toe,earth,water,heat}=reach(false,rise)
  const reserved=earth.entrain(i,toe,340,12,.2)
  earth.settle(.2)
  const {spentJ,releasedJ,heldJ}=earth.erosionWork
  const upstream=-earth.frame.heights[toe]*earth.frame.bulkDensityKgM3!
  const removed=water.sediment[i]
  expect(removed).toBeGreaterThan(0)
  expect(upstream).toBeGreaterThan(0)
  const lift=removed*(2.25+9.81*(.34/2+.022))+upstream*9.81*rise
  expect(spentJ).toBeCloseTo(lift,9)
  expect(lift).toBeLessThanOrEqual(reserved+1e-9)
  expect(heldJ).toBe(0)
  expect(spentJ+releasedJ).toBeCloseTo(reserved,12)
  expect(heat()).toBeCloseTo(releasedJ,9)
})

it('硬铺面未掀起土粒，植被和河床摩擦回热不超过实际机械能下降',()=>{
  const {i,earth,water,grid,stock,m,heat,air}=reach(true)
  new Wildfire(grid,{radius:6,beds:[{x0:0,z0:0,x1:1,z1:1,kind:'wheat'}]},air,water)
  expect(earth.entrain(i,-1,300,100,dt)).toBe(0)
  grid.sillX.fill(Infinity)
  grid.sillZ.fill(Infinity)
  const v=grid.frontier.current!
  const speed=3.5,t=.015
  v.x[i]=speed
  const before=stock(),cold=water.heat[i]
  // One hydraulic slice, one closed face. Only the measured toe
  // vortex and form/bed drag heat the pool. The rest stays a loss.
  const impulse=.82*340*speed**2*t
  const incident=speed-impulse/340
  const stems=water.stemDrag(i,.34,incident)
  const resistance=9.81*.032**2/Math.cbrt(.34)+stems
  const outgoing=incident/(1+t*resistance*incident/.34)
  expect(stems).toBeGreaterThan(0)
  water.advance(t,m)
  earth.settle(t)
  const drop=before-stock(),used=heat(drop)
  expect(used).toBeCloseTo(.54*impulse*speed+170*(incident**2-outgoing**2),8)
  expect(used).toBeLessThanOrEqual(drop)
  expect(earth.erosionWork.reservedJ).toBe(0)
  expect(earth.frame.movedKg).toBe(0)
  expect(water.heat[i]-cold).toBeCloseTo(used,6)
})

it('沸点水柱接收上一轮未用的冲刷功，蒸汽携带潜热和实际质量',()=>{
  const {i,earth,water,heat,m,air}=reach(false,0,100)
  const before=water.heat[i]
  earth.entrain(i,-1,1,720,.2)
  earth.settle(.2)
  const used=heat()
  expect(used).toBeCloseTo(earth.erosionWork.releasedJ,9)
  const vapor=340-water.kg[i]
  expect(vapor).toBeGreaterThan(0)
  expect(water.evaporated).toBeCloseTo(vapor,10)
  expect(m.riverHeatJ).toBeCloseTo(used,9)
  expect(air.latentJ).toBeGreaterThan(0)
  expect(heat()).toBe(0)
  expect(water.heat[i]).toBeLessThan(before)
})
