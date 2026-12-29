import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {Outdoors} from '../../src/world/outdoors'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'
import {PER_OXYGEN_KG} from '../../src/world/smoke'

const dt=1/15,calm=vec3(0,0,0)
function plot(height=1){
  const o=new Outdoors({props:[],obstacles:[]},{radius:5,beds:[{
    kind:'wheat',x0:0,x1:1,z0:0,z1:1,height,waterRatio:0
  }]},()=>{throw Error('农田')})
  const f=o.fire.cover[0],i=f.index,m=emptyMatter()
  const add=(kg:number)=>o.water.receive(.5,.5,kg,liquidHeat(kg,20))
  return {o,f,i,m,add}
}

describe('洪水与带火植被',()=>{
  it('同一片高温麦秆露出一半只从露出部分取氧，淹没时停烧且不消耗余下的燃料',()=>{
    const run=(height:number)=>{
      const {o,f,i,m,add}=plot()
      f.heat=f.capacity*500
      add(1000*height)
      const fuel=f.fuelKg
      o.fire.advance(dt,calm,0,m)
      expect(f.exposed).toBe(1)
      expect(m.oxygenUsedKg*PER_OXYGEN_KG).toBeCloseTo(m.chemicalJ,6)
      expect(o.air.snapshot(calm).smokeKg).toBeCloseTo(m.smokeProducedKg??0,9)
      return {power:f.watts,oxygen:o.air.oxygen(i),burned:fuel-f.fuelKg,warm:o.water.temperature(i)}
    }
    const clear=run(0),half=run(.5),deep=run(1.08)
    expect(clear.power).toBeGreaterThan(0)
    expect(half.power).toBeCloseTo(.5*clear.power,5)
    expect(half.oxygen).toBeGreaterThan(clear.oxygen)
    expect(deep.oxygen).toBe(1)
    expect(deep.burned).toBe(0)
    expect(deep.power).toBe(0)
    expect(deep.warm).toBeGreaterThan(20)
  })
  it('水位退去后能否复燃取决于余热',()=>{
    const run=(steps:number)=>{
      const {o,f,i,m,add}=plot()
      f.heat=f.capacity*640
      add(1400)
      for(let n=0;n<steps;n++)o.fire.advance(dt,calm,0,m)
      expect(f.watts).toBe(0)
      const t=f.temperatureC
      // Withdraw the water with its enthalpy, without touching the stalk.
      o.water.kg[i]=o.water.heat[i]=0
      o.fire.advance(dt,calm,0,m)
      return {t,power:f.watts}
    }
    const early=run(1),late=run(120)
    expect(early.t).toBeGreaterThan(late.t)
    expect(early.power).toBeGreaterThan(0)
    expect(late.power).toBe(0)
  })
  it('辐射与落下的炭火先向上覆水层交热，不能在水底制造火种',()=>{
    const {o,f,i,m,add}=plot()
    add(2200)
    const start=o.water.heat[i]
    o.fire.radiation(i,20000,m)
    o.fire.arrive({position:vec3(.5,2,.5),velocity:vec3(0,-4,0),age:.1,heatJ:12000},m)
    expect(f.heat).toBeLessThan(2)
    expect(f.pilotJ).toBe(0)
    expect(o.water.heat[i]-start+f.heat+m.ambientJ).toBeCloseTo(32000,5)
    o.fire.advance(dt,calm,0,m)
    expect(f.watts).toBe(0)
  })
  it('小面积火星由湿边带走热量，极薄的水膜只能吸收自身容得下的那一份',()=>{
    const burn=(kg:number)=>{
      const {o,f,i,m,add}=plot()
      if(kg)add(kg)
      const initial=o.water.heat[i]
      const q=o.fire.spot(f,9600,m)
      expect(f.pilotJ).toBe(q)
      o.fire.advance(dt,calm,0,m)
      if(!f.watts)expect(f.heat+o.water.heat[i]-initial+m.ambientJ+o.air.heatJ+o.air.latentJ).toBeCloseTo(q,5)
      return {power:f.watts,bath:o.water.heat[i]-initial}
    }
    expect(burn(0).power).toBeGreaterThan(0)
    expect(burn(.0001).power).toBeGreaterThan(0)
    const film=burn(3.5)
    expect(film.power).toBe(0)
    expect(film.bath).toBeGreaterThan(7000)
  })
  it('水线越过低层时烟气在露出的穗顶高度释放',()=>{
    const {o,f,i,m,add}=plot(3)
    f.heat=f.capacity*600
    add(2100)
    const before=o.air.oxygen(i)
    o.fire.advance(dt,calm,0,m)
    expect(f.watts).toBeGreaterThan(0)
    expect(o.air.oxygen(i,2.55)).toBeLessThan(1)
    expect(o.air.oxygen(i)).toBe(before)
    expect(o.air.snapshot(calm).air[0].layers?.some(s=>s.band===1&&s.smokeKg>0)).toBe(true)
  })
})
