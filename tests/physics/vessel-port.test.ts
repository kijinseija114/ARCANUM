import {describe,expect,it} from 'vitest'
import {AMBIENT_OXYGEN,vec3 as v} from '../../src/contracts'
import {ATM} from '../../src/world/atmosphere'
import {createFieldWorld} from '../../src/world'

const at=v(.18,.13,.5),levelM=.55
type Water='dry'|'deep'|'receding'

async function trial(source:'fire'|'boil'|'oil',water:Water,lid=1) {
  const fire=source==='fire',boil=source==='boil',oil=source==='oil'
  const waterKg=boil?.68:0,oilKg=oil?.046:0
  const pools=water==='dry'?[]:[{
    ...water==='deep'?{x0:-5,x1:5,z0:-5,z1:5}:{x0:0,x1:1,z0:0,z1:1},levelM,temperatureC:20
  }]
  const w=await createFieldWorld({props:fire?[{role:'test',shape:'Cube',massKg:1.2,size:.14,
    position:v(.71,.151,.5),material:'Wood',heatJ:1.2*1600*390}]:[],obstacles:[],
    outdoors:{radius:5,pools},vessels:[{center:at,dx:.08,dryKg:1,waterKg,oilKg,
      layers:[['#'],['#'],['^']],lid,temperatureC:boil?100:20,oilTemperatureC:oil?300:20}]})
  try{
    if(boil){
      const h=w.openCast({id:1,origin:at,aim:at,ground:true,caster:()=>at})
      try{h.call('heat_water',[at,100n])}finally{h.clearCast()}
    }
    const fuel=w.frame.energy!.chemicalJ
    const initial=waterKg+levelM*1000*(water==='dry'?0:water==='deep'?100:1)
    let waterError=0,oilError=0,oxygenError=0,sootError=0,heat=0,work=0,chemical=0
    // The 60 Hz steps between two 15 Hz field updates count too. A
    // stale plume snapshot used to hide the first three steam releases.
    const track=Array.from({length:74},()=>{
      const f=w.step(),a=f.outdoors!,m=f.matter!,b=f.energy!,c=f.vessels![0],p=c.pockets![0],o=a.oxygenBalance!
      waterError=Math.max(waterError,Math.abs(c.kg+c.pendingKg+c.vaporKg!+a.waterKg+a.soilKg+
        a.waterOutKg+a.steamKg!+m.condensateKg+m.escapedSteamKg-initial))
      oilError=Math.max(oilError,Math.abs(c.oilKg!+c.fuelVaporKg!+a.fuelVaporKg!+
        (m.fuelBurnedKg??0)+(m.escapedFuelKg??0)-oilKg))
      oxygenError=Math.max(oxygenError,Math.abs(o.missingKg+o.escapedKg+o.dilutedKg-o.consumedKg-o.displacedKg-o.roomsKg))
      sootError=Math.max(sootError,Math.abs(p.smokeKg!+a.smokeKg+a.smokeOutKg+a.wetSootKg!+
        a.sootOutKg!+(m.escapedSmokeKg??0)-(m.smokeProducedKg??0)))
      heat=Math.max(heat,Math.abs(b.thermalErrorJ))
      work=Math.max(work,Math.abs(b.mechanicalErrorJ))
      chemical=Math.max(chemical,Math.abs(b.chemicalJ+(m.escapedFuelJ??0)+m.chemicalJ-fuel))
      return {p,steam:a.steamKg!,vapor:a.gasFuelJ!,smoke:a.smokeKg,soot:a.wetSootKg!,dew:m.dewKg??0,
        oil:c.gasFuelJ!,burn:c.burnedOilKg!,escaped:m.escapedSteamKg}
    })
    expect(waterError).toBeLessThan(2e-10)
    expect(Math.max(oilError,oxygenError,sootError)).toBeLessThan(1e-11)
    expect(heat).toBeLessThan(5e-5)
    expect(work).toBeLessThan(.45)
    expect(chemical).toBeLessThan(1e-7)
    return {first:track[0],last:track[track.length-1],track}
  }finally{w.dispose()}
}

describe('随器口升沉的局地气体交换',()=>{
  it('等压时也能吸入邻近火源的烟，合盖后停止交换',async()=>{
    const open=await trial('fire','dry'),closed=await trial('fire','dry',0)
    expect(open.last.p.smokeKg).toBeGreaterThan(1e-8)
    expect(open.last.p.oxygen).toBeLessThan(AMBIENT_OXYGEN-.001)
    expect(closed.last.smoke).toBeGreaterThan(1e-4)
    expect(closed.last.p.smokeKg).toBe(0)
    expect(closed.last.p.oxygen).toBeCloseTo(AMBIENT_OXYGEN,10)
  })
  it('水封隔绝进气，洪水流走后同一个口恢复进气',async()=>{
    const covered=await trial('fire','deep'),drained=await trial('fire','receding')
    expect(covered.first.steam).toBeGreaterThan(0)
    expect(covered.last.smoke).toBeGreaterThan(1e-4)
    expect(covered.track.every(({p})=>!p.openings&&!p.smokeKg&&!p.steamKg)).toBe(true)
    expect(drained.first.p.openings).toBe(0)
    expect(drained.last.p.openings).toBe(1)
    expect(drained.last.p.smokeKg).toBeGreaterThan(1e-8)
    expect(drained.last.p.steamKg).toBeGreaterThan(1e-6)
    expect(drained.last.p.oxygen).toBeLessThan(AMBIENT_OXYGEN-.001)
  })
  it('水下超压排汽到水柱背压，部分蒸汽凝入河水，余量到达水面',async()=>{
    const air=await trial('boil','dry'),wet=await trial('boil','deep')
    const head=(levelM-at.y-.12)*1000*9.81
    expect(Math.abs(wet.first.p.pressurePa-ATM-head)).toBeLessThan(30)
    expect(wet.last.dew).toBeGreaterThan(.0003)
    expect(wet.last.steam).toBeGreaterThan(1e-5)
    expect(wet.last.steam).toBeLessThan(.1*air.last.steam)
    expect(wet.last.p.steamKg).toBeGreaterThan(air.last.p.steamKg)
    expect(wet.last.escaped).toBeLessThan(1e-7)
  })
  it('水封先留住挥发物，超压冒泡时带出可燃气并把一部分烟尘洗入水中',async()=>{
    const air=await trial('oil','dry'),wet=await trial('oil','deep')
    expect(air.first.vapor).toBeGreaterThan(0)
    expect(wet.first.vapor).toBe(0)
    expect(wet.last.vapor).toBeGreaterThan(10)
    expect(wet.last.oil).toBeGreaterThan(air.last.oil)
    expect(wet.last.burn).toBeGreaterThan(0)
    expect(wet.last.p.oxygen).toBeLessThan(air.last.p.oxygen)
    expect(wet.last.smoke).toBeGreaterThan(1e-8)
    expect(wet.last.soot).toBeGreaterThan(1e-8)
  })
})
