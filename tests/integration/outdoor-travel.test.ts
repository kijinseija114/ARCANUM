import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {VillageClock,type WeatherOdds} from '../../src/field/calendar'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {createFieldWorld} from '../../src/world'

const odds=(wet:boolean):WeatherOdds=>{
  const same={clear:wet?0:100,cloudy:0,rain:wet?100:0,snow:0,fog:0}
  return {spring:same,summer:same,autumn:same,winter:same}
}
const newPlot=()=>createFieldWorld({props:[],obstacles:[],outdoors:{radius:7,beds:[
  {kind:'wheat',x0:-4,x1:5,z0:-3,z1:3},
]}})

it('人走后火场仍按本地天气演算，火势和留在原地一致，平静地区不空转',async()=>{
  const travel=new TravelWorlds(),clock=new VillageClock(77777,45)
  const local=odds(false)
  clock.climate=odds(true)
  const here=await newPlot()
  try{
    const away=await travel.visit('rural',newPlot,false,local)
    const quiet=await travel.visit('idle',newPlot)
    const next=await travel.visit('next',newPlot)
    const origin=vec3(1,1.6,3),aim=vec3(.5,.45,.5)
    const h=away.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    travel.advanceVillage(next,clock)
    expect(away.frame.tick).toBe(0)
    const ignite=here.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    for(const [view,cast] of [[away,h],[here,ignite]] as const){
      cast.call('heat_land',[aim,16384n])
      view.step()
      cast.clearCast()
    }
    for(let i=0;i<246;i++){
      const {wind,rain,snow}=clock.read(local)
      here.setWind?.(wind)
      here.setPrecipitation?.(rain,snow)
      here.step()
      travel.advanceVillage(next,clock)
      clock.advance(1)
    }
    const site=away.frame.outdoors!
    expect(site.dryBurnedKg).toBeGreaterThan(.3)
    expect(site.dryBurnedKg).toBeCloseTo(here.frame.outdoors!.dryBurnedKg,9)
    expect(site.smokeKg).toBeCloseTo(here.frame.outdoors!.smokeKg,9)
    expect(site.precipitationKg).toBe(0)
    expect(clock.read().rain).toBe(1)
    expect(quiet.frame.tick).toBe(0)
    expect(next.frame.tick).toBe(0)
    const returned=await travel.visit('rural',newPlot)
    expect(returned).toBe(away)
    travel.advanceVillage(returned,clock)
    expect(returned.frame.tick).toBe(247)
    const restart=await travel.visit('rural',newPlot,true,local)
    travel.advanceVillage(next,clock)
    expect(restart.frame.tick).toBe(0)
    expect(restart.frame.outdoors!.dryBurnedKg).toBe(0)
  }finally{travel.dispose();here.dispose()}
},20000)

it('金穗原堤岸刚破就离开，滞后的第一股水仍会进入田地',async()=>{
  const travel=new TravelWorlds(),clock=new VillageClock(0,42)
  try{
    const {area}=await loadRegion('farm')
    const farm=await travel.visit('farm',()=>createFieldWorld(fieldOptions(chapters[freeIndex],area)),false,odds(false))
    const next=await travel.visit('distant',newPlot)
    const origin=vec3(3.9,1.6,1.3),aim=farm.frame.panels!.find(p=>p.center.x>4.3&&Math.abs(p.center.z+1.49)<.05)!.center
    const cast=farm.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    cast.call('breach',[aim,4096n])
    farm.step()
    cast.clearCast()
    for(let i=0;i<128;i++){travel.advanceVillage(next,clock);clock.advance(1)}
    expect(farm.frame.tick).toBe(129)
    const a=farm.frame.outdoors!
    expect(a.runoff.some(p=>p.x>6&&p.depthM>0)).toBe(true)
    expect(a.waterKg+a.soilKg+a.waterOutKg).toBeCloseTo(farm.frame.basins![0].spilledKg,6)
  }finally{travel.dispose()}
},20000)
