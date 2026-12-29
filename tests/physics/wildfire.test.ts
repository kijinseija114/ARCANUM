import {describe,expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import { OutdoorAir } from '../../src/world/outdoor-air'
import { OutdoorGrid } from '../../src/world/outdoor-grid'
import { Overland } from '../../src/world/overland'
import { emptyMatter } from '../../src/world/thermal'
import { liquidHeat } from '../../src/world/water-heat'
import { Wildfire } from '../../src/world/wildfire'

function plot(split=false){
  const grid=new OutdoorGrid(10),air=new OutdoorAir(grid),plain=new Overland(grid),m=emptyMatter()
  const fire=new Wildfire(grid,{radius:10,beds:split?[
    {kind:'wheat',x0:-7,x1:1,z0:-5,z1:6},{kind:'wheat',x0:3,x1:8,z0:-5,z1:6}
  ]:[{kind:'wheat',x0:-7,x1:8,z0:-5,z1:6}]},air,plain)
  const tip=vec3(.5,.5,.5),center=fire.at(tip)!
  const start=fire.snapshot()
  const heat=(q=260000)=>{center.heat+=q;m.heatingJ+=q}
  const run=(seconds:number,velocity=0)=>{
    const wind=vec3(velocity,0,0)
    for(let i=0;i<seconds*15;i++){
      fire.advance(1/15,wind,0,m)
      air.advance(1/15,wind,m)
      plain.advance(1/15,m)
    }
    const s=fire.snapshot()
    const error=s.thermalJ+s.chemicalJ-start.thermalJ-start.chemicalJ-m.heatingJ+m.ambientJ+plain.snapshot().thermalJ+air.heatJ+air.latentJ+m.gasWorkJ
    expect(error).toBeCloseTo(0,3)
    const a=air.snapshot(wind)
    expect(a.smokeKg+a.smokeOutKg).toBeCloseTo(m.smokeProducedKg??0,8)
    return s.cover.filter(f=>f.fuelFraction<.999)
  }
  return {center,heat,run,m,fire,tip,air,plain}
}

describe('干燥、燃烧与热通量',()=>{
  it.each(['sheltered','wet','still','breeze'] as const)('麦穗截留雨水，在风中干得更快 · %s',variant=>{
    const g=new OutdoorGrid(4),air=new OutdoorAir(g),water=new Overland(g),m=emptyMatter()
    if(variant==='sheltered')g.barriers([{x:.5,z:.5,halfX:1,halfZ:1,base:2.6,height:3}])
    const fire=new Wildfire(g,{radius:4,beds:[{kind:'wheat',x0:0,z0:0,x1:1,z1:1}]},air,water)
    const f=fire.cover[0],start=f.thermalJ
    const wind=vec3(variant==='breeze'?9:0,0,0)
    for(let k=0;k<30;k++)fire.advance(1/15,wind,1,m)
    expect(fire.precipitationKg).toBeCloseTo(variant==='sheltered'?0:2*12/3600,10)
    if(variant==='still'||variant==='breeze')for(let k=0;k<825;k++)fire.advance(1/15,wind,0,m)
    expect(f.moistureKg).toBeGreaterThanOrEqual(f.equilibriumKg)
    expect(f.moistureKg+fire.vaporKg).toBeCloseTo(f.equilibriumKg+fire.precipitationKg,10)
    expect(f.thermalJ+m.ambientJ).toBeCloseTo(start,6)
    // Identical source, no wind and the same atmospheric oxygen at ignition.
    f.heat=m.heatingJ=8000+f.capacity*(f.ignition-20)+f.equilibriumKg*(80*4180+2257000)
    fire.advance(1/15,vec3(0,0,0),0,m)
    // The boiled fraction now owns its latent heat in the air. Book
    // advective escape and buoyancy work at the same integration time.
    air.advance(1/15,vec3(0,0,0),m)
    expect(f.watts>0).toBe(variant==='sheltered'||variant==='breeze')
    expect(f.moistureKg+fire.vaporKg).toBeCloseTo(f.equilibriumKg+fire.precipitationKg,10)
    expect(f.thermalJ+m.ambientJ+air.latentJ+air.heatJ+m.gasWorkJ).toBeCloseTo(start+m.heatingJ+m.chemicalJ,6)
  })
  it('雪落在热木上先从木头取熔化热，融水计入材料库存',()=>{
    const {center:f,fire,tip,m}=plot()
    const base=f.moistureKg,start=fire.snapshot().thermalJ
    f.heat=7500
    for(let i=0;i<15;i++)fire.advance(1/15,vec3(0,0,0),0,m,1)
    const snow=3/3600
    expect(fire.at(tip)!.moistureKg).toBeCloseTo(base+snow,9)
    expect(m.precipitationJ).toBeCloseTo(snow*(334000+4180*20),5)
    expect(fire.snapshot().thermalJ+m.ambientJ).toBeCloseTo(start+7500,4)
  })
  it('余热可累积，单点火源会蔓延到整片旱田',()=>{
    const p=plot()
    p.heat(47000)
    expect(p.run(.5)).toHaveLength(0)
    p.heat(210000)
    const burning=p.run(36)
    expect(burning.length).toBe(165)
    expect(p.m.oxygenUsedKg).toBeGreaterThan(0)
    expect(p.fire.dryBurnedKg).toBeGreaterThan(52)
  })
  it('同种、同质量的植株矮于火线时，截获的热量较少',()=>{
    const g=new OutdoorGrid(6),air=new OutdoorAir(g),water=new Overland(g)
    const fire=new Wildfire(g,{radius:6,beds:[
      {kind:'wheat',x0:0,x1:1,z0:0,z1:1},
      {kind:'wheat',x0:-1,x1:0,z0:0,z1:1,height:.33},
      {kind:'wheat',x0:1,x1:2,z0:0,z1:1,height:1.12},
    ]},air,water)
    const [center,short,tall]=fire.cover
    center.heat=260000
    fire.advance(1/15,vec3(0,0,0),0,emptyMatter())
    expect(short.initialKg).toBe(tall.initialKg)
    expect(short.heat).toBeGreaterThan(0)
    expect(tall.heat).toBeGreaterThan(short.heat*1.7)
  })
  it('背风处受墙遮蔽，火头向下一行传热变慢，打开缺口后恢复',()=>{
    function trial(gap:boolean){
      const g=new OutdoorGrid(8),air=new OutdoorAir(g),water=new Overland(g),m=emptyMatter()
      const wall={x:0,z:0,halfX:.08,halfZ:6,height:3}
      g.barriers([wall])
      const fire=new Wildfire(g,{radius:8,beds:[{kind:'wheat',x0:0,x1:2,z0:0,z1:1}]},air,water)
      const [source,downwind]=fire.cover
      source.heat=240000
      if(gap)g.barriers([{...wall,base:2.5}])
      fire.advance(1/15,vec3(5,0,0),0,m)
      return downwind.heat
    }
    expect(trial(true)).toBeGreaterThan(1.55*trial(false))
  })
  it('田间空带不传火',()=>{
    const p=plot(true)
    p.heat()
    const burning=p.run(30)
    expect(burning.length).toBe(88)
    expect(burning.every(f=>f.center.x<1)).toBe(true)
  })
  it('同一法力和着火点，御风换向带来不同火线',()=>{
    for(const d of [-1,1]){
      const p=plot()
      p.heat()
      p.air.gust(p.tip,vec3(d,0,0),2000)
      const f=p.run(5)
      const side=f.reduce((a,b)=>a+(b.center.x-.5)*d*(1-b.fuelFraction),0)
      expect(side).toBeGreaterThan(1)
    }
  })
  it.each(['gust','crosswind','reverse','wall','wet','rain'])('飞火越过裸地时逐段碰撞，落地只交出剩余的热 · %s',variant=>{
    const grid=new OutdoorGrid(10),air=new OutdoorAir(grid),plain=new Overland(grid),m=emptyMatter()
    if(variant==='wall')grid.barriers([{x:2.139,z:.5,halfX:.015,halfZ:4,height:2.2}])
    const fire=new Wildfire(grid,{radius:10,beds:[
      {kind:'wheat',x0:0,x1:1,z0:0,z1:1},{kind:'wheat',x0:3,x1:9,z0:-1,z1:2}
    ]},air,plain)
    const source=fire.at(vec3(.5,.48,.5))!,initial=fire.snapshot()
    if(variant==='wet')for(let z=-2;z<=2;z++)for(let x=3;x<=9;x++){
      plain.receive(x,z,2,liquidHeat(2,12))
      m.ambientJ-=liquidHeat(2,12)
    }
    source.heat=260000
    const wind=variant==='wall'?vec3(5,0,0):vec3(0,0,0)
    if(variant!=='wall')air.gust(source.center,variant==='reverse'?vec3(-1,0,0):
      variant==='crosswind'?vec3(0,0,1):vec3(1,0,0),320)
    let maxX=0,peak=0
    for(let t=0;t<150;t++){
      fire.advance(1/15,wind,variant==='rain'&&peak>1.15?1:0,m)
      air.advance(1/15,wind,m)
      plain.advance(1/15,m)
      const state=fire.snapshot()
      const error=state.thermalJ+state.chemicalJ-initial.thermalJ-initial.chemicalJ-260000+
        m.ambientJ+plain.snapshot().thermalJ+air.heatJ+air.latentJ+m.gasWorkJ
      expect(Math.abs(error)).toBeLessThan(.001)
      for(const p of state.embers){
        maxX=Math.max(maxX,p.position.x)
        peak=Math.max(peak,p.position.y)
      }
    }
    expect(peak).toBeGreaterThan(1.1)
    if(variant==='wall')expect(maxX).toBeLessThan(2.14)
    if(variant==='gust'||variant==='wet')expect(maxX).toBeGreaterThan(3)
    expect(fire.cover.some(p=>p.center.x>3&&p.fuelFraction<1)).toBe(variant==='gust')
  })

  it.each([.035,.81,9])('热水向冷麦秆传热，双方都不越过平衡温度 · %f kg',kg=>{
    const g=new OutdoorGrid(4),air=new OutdoorAir(g),plain=new Overland(g),m=emptyMatter()
    const fire=new Wildfire(g,{radius:4,beds:[{kind:'wheat',x0:0,x1:1,z0:0,z1:1}]},air,plain)
    const f=fire.cover[0],i=f.index
    plain.receive(.5,.5,kg,liquidHeat(kg,93))
    const before=f.thermalJ+plain.snapshot().thermalJ
    const capacity=f.capacity+4180*f.moistureKg
    const balance=(4180*kg*93+20*capacity)/(4180*kg+capacity)
    fire.advance(1/15,vec3(0,0,0),0,m)
    expect(f.temperatureC).toBeGreaterThan(20)
    expect(f.temperatureC).toBeLessThanOrEqual(balance+1e-7)
    expect(plain.temperature(i)).toBeGreaterThanOrEqual(balance-1e-7)
    expect(plain.temperature(i)).toBeLessThan(93)
    expect(f.watts).toBe(0)
    expect(f.thermalJ+plain.snapshot().thermalJ+m.ambientJ).toBeCloseTo(before,6)
    expect(m.contactJ).toBeGreaterThan(0)
    expect(m.transferJ).toBe(0)
  })
  it('热水顺坡预热低处麦秆，石坎阻断水流时下游保持原温',()=>{
    for(const closed of [true,false]){
      const g=new OutdoorGrid(4),air=new OutdoorAir(g),plain=new Overland(g),m=emptyMatter()
      g.bed[g.at(-.5,.5)]=.5
      if(closed)g.barriers([{x:0,z:0,halfX:.1,halfZ:4,height:1}])
      const fire=new Wildfire(g,{radius:4,beds:[{kind:'wheat',x0:0,x1:1,z0:0,z1:1}]},air,plain)
      const f=fire.cover[0]
      plain.receive(-.5,.5,20,liquidHeat(20,81))
      const initial=f.thermalJ+plain.snapshot().thermalJ
      for(let j=0;j<8;j++){
        plain.advance(1/15,m)
        fire.advance(1/15,vec3(0,0,0),0,m)
      }
      if(closed)expect(f.temperatureC).toBe(20)
      else expect(f.temperatureC).toBeGreaterThan(42)
      const end=plain.snapshot()
      expect(end.thermalJ+f.thermalJ+m.ambientJ).toBeCloseTo(initial,5)
      expect(end.waterKg+end.waterOutKg+end.soilKg).toBeCloseTo(20,8)
    }
  })
  it('足量进水使燃点降温，余热变成水的显热和汽化焓',()=>{
    const p=plot()
    p.heat()
    p.run(.2)
    expect(p.center.watts).toBeGreaterThan(0)
    p.plain.receive(.5,.5,8,liquidHeat(8,6))
    p.m.ambientJ-=liquidHeat(8,6)
    expect(p.run(12).length).toBe(1)
    expect(p.center.watts).toBe(0)
    expect(p.center.temperatureC).toBeLessThan(100)
    expect(p.plain.snapshot().thermalJ).toBeGreaterThan(liquidHeat(8,6))
  })
})
