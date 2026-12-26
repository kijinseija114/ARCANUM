import {expect,it} from 'vitest'
import {vec3,type AirFrame,type WorldFrame} from '../../src/contracts'
import {Character} from '../../src/field/character'
import {defaultLoadout} from '../../src/field/equipment'
import {exposureAt,breathingAir} from '../../src/field/exposure'
import {spawnTraveller,still} from '../../src/field/motion'

const clear=()=>true
const air=(opts:Partial<AirFrame>):AirFrame=>({
  center:vec3(.86,1.5,-.4),half:vec3(.5,.49,.16),yaw:Math.PI/2,
  velocity:vec3(0,.01,.02),pressurePa:101325,oxygen:.209,temperatureC:23,steamKg:0,sealed:true,...opts,
})
function sample(...layers:AirFrame[]):WorldFrame {
  return {tick:0,air:layers,bodies:[],effects:[],collisions:[]}
}
const feet=vec3(.86,0,0)
it('只吸入实际呼吸高度的空气，考虑旋转过的房间和烟气体积分数',()=>{
  const layer=air({smokeKg:.0007})
  const hot=air({temperatureC:390,center:vec3(.86,2.56,-.4)})
  const cold=sample(layer,hot)
  expect(breathingAir(cold,feet)).toBe(layer)
  expect(exposureAt(cold,feet,clear).heat).toBe(0)
  expect(exposureAt(cold,feet,clear).breath).toBeGreaterThan(.5)
  expect(exposureAt(cold,vec3(1.15,0,-.4),clear)).toEqual({heat:0,breath:0})
  expect(exposureAt(cold,vec3(.86,1.1,0),clear).heat).toBe(1)
  const dry=exposureAt(sample(air({temperatureC:91})),feet,clear)
  const wet=exposureAt(sample(air({temperatureC:91,steamKg:.045})),feet,clear)
  expect(wet.heat).toBeGreaterThan(dry.heat)
})

it('缺氧先耗体力，离开烟气能恢复，持续滞留才损伤生命',()=>{
  const hero=new Character(defaultLoadout),actor=spawnTraveller()
  const healthy=hero.health,rested=hero.stamina
  const step=(c:AirFrame,n:number)=>{
    const f=sample(c)
    for(let i=0;i<n;i++) {
      hero.move(actor,still,0,undefined,[])
      hero.expose(exposureAt(f,feet,clear))
    }
  }
  const thin=air({oxygen:.059})
  step(thin,60)
  expect(hero.stamina).toBeLessThan(rested)
  expect(hero.health).toBe(healthy)
  step(air({}),200)
  expect(hero.stamina).toBe(rested)
  step(thin,360)
  expect(hero.stamina).toBe(0)
  expect(hero.health).toBeLessThan(healthy)
  step(air({}),600)
  expect(hero.stamina).toBe(rested)
  expect(hero.health).toBe(healthy)
})
