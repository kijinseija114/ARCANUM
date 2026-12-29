import {describe,expect,it} from 'vitest'
import {vec3,type Vec3} from '../../src/contracts'
import {bathhouse} from '../../src/field/objectives/airplay'
import {createFieldWorld} from '../../src/world'
import {ambient,latent} from '../../src/world/air-mixture'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'

const dt=1/15,calm=vec3(0,0,0),point=vec3(.5,.4,.5)
function site(){
  const g=new OutdoorGrid(5),a=new OutdoorAir(g),w=new Overland(g),m=emptyMatter(),i=g.at(point.x,point.z)
  a.waterline(w,true)
  const rise=(h:number)=>w.receive(.5,.5,h*1000,liquidHeat(1000*h,20))
  const advance=()=>{
    a.waterline(w)
    a.advance(dt,calm,m)
    return a.snapshot(calm)
  }
  return {g,a,w,m,i,rise,advance}
}

describe('水面和气流共享同一个开口',()=>{
  it.each([0,.5,1.95,2.1,3.9])('水位猛涨 %s 米，移动烟尘、蒸汽、油气和显热，落水后无第二份',h=>{
    const {a,w,m,i,rise,advance}=site()
    const load={steamKg:.07,fuelVaporKg:.012,gasFuelJ:135000}
    a.emit(i,.044,.009)
    ambient(m,load,1)
    a.retain(i,load,m)
    const heat=a.warm(i,.35,54000)
    rise(h)
    const f=advance(),layers=f.air.find(c=>c.x===.5&&c.z===.5)!.layers!
    expect(a.flow.cx[i]).toBeCloseTo(Math.max(0,2-h),9)
    if(h>=2){
      expect(a.flow.cy[i]).toBe(0)
      expect(layers).toHaveLength(1)
      expect(layers[0].band).toBe(h>=3.5?2:1)
      expect(layers[0].smokeKg).toBeCloseTo(.044,10)
      expect(a.thermalSite(point)).toBeUndefined()
      expect(a.density(point)).toBe(0)
    }else if(h){
      expect(layers[1].smokeKg).toBeGreaterThanOrEqual(.044*h/2)
      expect(layers[0].smokeKg).toBeLessThan(.044*(1-h/2))
    }
    // Withdraw liquid and its enthalpy together. The gas inventory has
    // no input on drawdown, even when a whole voxel reopens in one step.
    w.kg[i]=w.heat[i]=0
    for(let t=0;t<18;t++){
      const s=advance()
      expect(s.smokeKg+s.smokeOutKg).toBeCloseTo(.044,10)
      expect(s.steamKg+m.escapedSteamKg).toBeCloseTo(load.steamKg,10)
      expect(s.fuelVaporKg+(m.escapedFuelKg??0)).toBeCloseTo(load.fuelVaporKg,10)
      expect(s.gasFuelJ+(m.escapedFuelJ??0)).toBeCloseTo(load.gasFuelJ,6)
      expect(a.heatJ+a.latentJ+m.ambientJ+m.gasWorkJ).toBeCloseTo(heat+latent(load),5)
    }
    expect(a.flow.cx[i]).toBe(2)
    expect(a.density(point)).toBeGreaterThan(0)
  })
  it.each([0,.5,1.99])('水深 %s 米，氧气、热容、烟密度和风的惯性按同一干燥体积计量',h=>{
    const {a,w,m,i,rise,advance}=site()
    rise(h)
    a.waterline(w,true)
    const volume=2-h,dry=vec3(.5,2-volume/2,.5)
    const c=a.thermalSite(dry)!
    expect(c.capacity).toBeCloseTo(1.2*1005*volume,10)
    expect(a.parcel(dry,calm)!.mass).toBeCloseTo(1.2*volume,10)
    c.apply(c.capacity*12)
    a.emit(i,.021)
    expect(a.temperature(dry)).toBeCloseTo(32,9)
    expect(a.density(dry)).toBeCloseTo(.021/volume,9)
    expect(a.oxidize(i,10,dry.y)).toBeCloseTo(.232*1.2*volume,10)
    expect(a.oxygen(i,dry.y)).toBe(0)
    if(h){
      expect(a.thermalSite(point)).toBeUndefined()
      expect(a.parcel(point,calm)).toBeUndefined()
      expect(a.intake(point,volume)).toBeUndefined()
      expect(a.oxidize(i,10,point.y)).toBe(0)
      expect(()=>a.gust(point,vec3(0,1,0),100,true,()=>0,true)).toThrow(/水下/)
    }
    const part=a.intake(dry,.25*volume)!
    expect(part.smoke).toBeCloseTo(.021/4,10)
    expect(a.oxygen(i,dry.y)).toBeCloseTo(.25,10)
    a.exhaust(dry,.25*volume,.25*volume,.15)
    const impulse=a.jet(dry,vec3(1,0,0),4,volume,1e4)
    expect(impulse).toBeCloseTo(8*volume*1.2,10)
    const kinetic=a.kineticJ
    rise(2.2-h)
    const result=advance(),r=result.oxygenBalance
    expect(a.kineticJ).toBeLessThanOrEqual(kinetic+m.gasWorkJ)
    expect(r.consumedKg+r.roomsKg+r.displacedKg).toBeCloseTo(r.missingKg+r.dilutedKg+r.escapedKg,11)
  })
  it('积水涨到顶棚时，夹住的烟不能穿过屋面，退水以后恢复通风',()=>{
    const {g,a,w,i,rise,advance}=site()
    g.barriers([{x:0,z:0,halfX:5,halfZ:5,base:2.03,height:2.28}])
    a.emit(i,.018,0)
    rise(2.2)
    for(let n=0;n<12;n++){
      const f=advance()
      expect(f.smokeKg).toBeCloseTo(.018,10)
      expect(f.air.reduce((s,c)=>s+c.plume,0)).toBe(0)
      expect(a.flow.cx[i]).toBe(0)
    }
    w.kg[i]=w.heat[i]=0
    const f=advance()
    expect(f.air.some(c=>c.x!==.5&&c.smoke>0)).toBe(true)
    expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(.018,10)
  })
  it('跨区转弯只通过两边水线以上重叠的截面，低于对岸水面的部分保留在发送方',()=>{
    const {g}=site(),peer=new OutdoorGrid(5),w=new Overland(peer)
    g.frontier.link(1,0,0,()=>peer.frontier)
    const i=g.at(4.5,.5),p=g.frontier.facing(1,i)!
    w.receive(peer.x[p.index],peer.z[p.index],1500,liquidHeat(1500,20))
    peer.frontier.publish()
    const air={height:1,smoke:.03,mist:.06,mass:1.8,heatJ:2400,missing:.003,u:1,v:2,w:0}
    expect(g.frontier.air(1,i,air,.5)?.sent).toBeCloseTo(1/3,12)
    peer.frontier.publish()
    let smoke=0
    peer.frontier.take(d=>{
      if(d.type!=='air')throw Error('意外载荷')
      smoke+=d.parcel.smoke
      expect(d.parcel.missing).toBeCloseTo(.001,12)
      expect(d.parcel.heatJ).toBeCloseTo(800,10)
    })
    expect(smoke).toBeCloseTo(.01,12)
    w.receive(peer.x[p.index],peer.z[p.index],600,liquidHeat(600,20))
    peer.frontier.publish()
    expect(g.frontier.air(1,i,air,.5)?.sent).toBe(0)
    peer.frontier.publish()
    expect(peer.frontier.waiting).toBe(false)
  })
  it.each([0,1,2,2.3])('浴室开着门，门外积水 %s 米时送风只使用露出水面的门洞',async h=>{
    const w=await createFieldWorld({obstacles:bathhouse,props:[],outdoors:{radius:5,
      pools:h?[{x0:-3,x1:3,z0:0,z1:3,levelM:h,temperatureC:20}]:[]}})
    try{
      const origin=vec3(-.75,1.5,2.3),aim=w.frame.panels!.find(n=>n.part==='door')!.center
      const wand=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
      const available=2*aim.y-h
      expect(w.canVent!(aim)).toBe(available>0)
      const impulse=wand.call('push_air',[aim,vec3(0,0,80),900n]) as Vec3
      expect(impulse.z).toBeCloseTo(720/60*Math.max(0,available),7)
      const f=w.step()
      expect(!!f.jets?.length).toBe(available>0)
      expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.00001)
    }finally{w.dispose()}
  })
})
