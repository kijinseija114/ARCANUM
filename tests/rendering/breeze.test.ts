import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {Breeze,WindRotor} from '../../src/field/village/breeze'
import {TICKS_PER_MINUTE,VillageClock,weathers,windText} from '../../src/field/calendar'

const east=vec3(2,0,0),west=vec3(-2,0,0),calm=vec3(0,0,0)
it('风向转变时飘絮沿实际位移继续运动，不因切换天气重算整段路程',()=>{
  const drift=new Breeze()
  drift.update(800,east,false)
  drift.update(801,east,false)
  expect(drift.travel.value.x).toBe(2)
  drift.update(802,west,false)
  expect(drift.travel.value.x).toBe(2)
  drift.update(802.25,west,false)
  expect(drift.travel.value.x).toBe(1.5)
  drift.update(820,west,true)
  expect(drift.travel.value.x).toBe(1.5)
  drift.update(0,east,false)
  expect(drift.travel.value.length()).toBe(0)
})

it('风车只响应穿过叶轮的气流，逆风会反转，停风后有惯性',()=>{
  const mill=new WindRotor(),compare=new WindRotor()
  for(let t=0;t<=60;t++)mill.update(t/60,Math.PI/2,east)
  compare.update(0,Math.PI/2,east)
  compare.update(1,Math.PI/2,east)
  expect(mill.speed).toBeCloseTo(compare.speed,10)
  expect(mill.angle).toBeCloseTo(compare.angle,10)
  const before=mill.angle
  mill.update(1.5,Math.PI/2,calm)
  expect(mill.angle).toBeLessThan(before)
  expect(Math.abs(mill.speed)).toBeLessThan(Math.abs(compare.speed))
  mill.update(4,Math.PI/2,west)
  expect(mill.speed).toBeGreaterThan(0)
  mill.update(0,0,east)
  expect(mill.update(2,0,east)).toBe(0)
})

it('天气决定风向，沿用原风速，历法按当前向量写方位',()=>{
  const clock=new VillageClock(60*TICKS_PER_MINUTE,7)
  const speeds={clear:[.55,.18],snow:[.36,.13],rain:[1.52,.47],cloudy:[1.08,.35],fog:[.08,.02]}
  const headings=new Set<string>()
  for(const kind of weathers){
    const odds={clear:0,cloudy:0,rain:0,fog:0,snow:0,[kind]:100}
    const {wind}=clock.read({spring:odds,summer:odds,autumn:odds,winter:odds})
    expect(Math.hypot(wind.x,wind.z)).toBeCloseTo(Math.hypot(...speeds[kind]),8)
    headings.add(windText(wind).split(' · ')[0])
  }
  expect(headings.size).toBeGreaterThan(3)
  expect(windText(calm)).toBe('静风')
  expect(windText(east)).toBe('风吹向东 · 2.00 m/s')
  expect(windText(vec3(-1,0,-1))).toContain('西北')
  expect(windText(vec3(1,0,-2))).toContain('北偏东')
})
