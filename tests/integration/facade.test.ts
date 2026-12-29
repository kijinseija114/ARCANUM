import {expect,it} from 'vitest'
import * as T from 'three'
import {selectContact} from '../../src/field/contact'
import {actionFor} from '../../src/field/touchSpells'
import {createStreetView} from '../../src/field/regions/streetView'
import {vec3} from '../../src/contracts'
import {VillageClock} from '../../src/field/calendar'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {localPoint} from '../../src/field/regions/doors'
import {createFieldWorld} from '../../src/world'
import {ambient,latent} from '../../src/world/air-mixture'
import {AMBER} from '../../src/world/fuel'
import type {FieldWorld} from '../../src/world/field'

it('从街上瞄准偏置的窗格，进屋前就能换气。门窗两面共用同一份开合和损伤',async()=>{
  const test=async (direction:number)=>{
    const travel=new TravelWorlds(),clock=new VillageClock(1000,41),sky=clock.read()
    const scene=new T.Scene(),view=createStreetView(scene,()=>{})
    clock.read=()=>({...sky,wind:vec3(0,0,0),rain:0,snow:0})
    try{
      await travel.surveyRoads()
      const place=await loadRegion('capital')
      const city=await travel.visit('capital',()=>createFieldWorld(fieldOptions(chapters[freeIndex],place.area)))
      const door=place.model!.doors!.find(d=>d.id==='bell')!
      const spot=localPoint(door,0,3.1),origin=vec3(spot.x,1.58,spot.z)
      const pane=localPoint(door,door.windows![0].u,.143)
      const faces=city.frame.fronts!,idx=faces.findIndex(f=>Math.hypot(f.center.x-pane.x,f.center.z-pane.z)<.02)
      const face=faces[idx],aim=face.center
      const camera=new T.PerspectiveCamera(56,1.6,.04,60)
      camera.position.copy(origin)
      camera.lookAt(aim.x,aim.y,aim.z)
      camera.updateMatrixWorld()
      const hit=selectContact(camera,{x:0,y:0},city.frame,place.area,origin,20,900,false,true)!
      expect(hit.ref).toEqual({kind:'front',id:idx})
      const tap={ref:hit.ref,art:'push' as const,strength:0,path:[]}
      expect(actionFor(hit,tap)).toBe('Swing')
      expect(actionFor(hit,{...tap,strength:1})).toBe('Knock')
      expect(actionFor(hit,{...tap,direction:vec3(1,0,0)})).toBe('Draft')
      const through=localPoint(door,0,-7)
      expect(city.canTouch!(vec3(through.x,1.6,through.z),aim,true)).toBe(false)
      const h=city.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
      expect(h.call('opening_at',[aim])).toBe(false)
      view.update(1,faces)
      expect(scene.children.some(p=>p.visible)).toBe(false)
      h.quoteMatter!('breach',[aim,4096n])
      expect(h.call('opening_at',[aim])).toBe(false)
      h.call('set_open',[aim,true])
      expect(h.call('opening_at',[aim])).toBe(true)
      const room=await travel.visit('capital/bell',async()=>{throw Error('重新创建了已经开窗的房间')})
      const window=()=>room.frame.panels!.find(p=>p.part==='window'&&p.center.x<0)!
      const smoke=()=>room.frame.air!.reduce((kg,c)=>kg+(c.smokeKg??0),0)
      for(const y of [.3,1.68,2.82])city.street!.outside.emit(vec3(face.port.x,y,face.port.z),.04,0)
      function advance(w:FieldWorld,ticks:number){
        for(let i=0;i<ticks;i++){
          w.step()
          travel.advanceVillage(w,clock)
          const air=city.frame.outdoors!
          expect(air.smokeKg+air.smokeOutKg+smoke()).toBeCloseTo(.12,8)
        }
      }
      advance(city,1)
      expect(face.open).toBe(false)
      expect(city.frame.fronts![idx].open).toBe(true)
      expect(window().open).toBe(true)
      expect(room.frame.panels!.filter(f=>f.open)).toHaveLength(1)
      view.update(.11,city.frame.fronts)
      const leaves=scene.children[1] as T.InstancedMesh
      expect(leaves.count).toBe(4)
      const half=leaves.instanceMatrix.array.slice(0,16)
      view.update(.3,city.frame.fronts)
      expect(leaves.instanceMatrix.array.slice(0,16)).not.toEqual(half)
      h.call('draft_at',[aim,vec3(direction,0,0),96n])
      advance(city,36)
      const entered=smoke()
      expect(entered).toBeGreaterThan(.002)
      const trace=city.frame.fronts![idx].smoke!
      expect(trace.intoRoom).toBeGreaterThan(0)
      expect(trace.intoStreet).toBeGreaterThan(0)
      expect(Math.abs(trace.inletY-face.center.y)).toBeLessThan(face.half.y)
      expect(Math.abs(trace.outletY-face.center.y)).toBeLessThan(face.half.y)
      const hand=vec3(0,1.46,window().center.z-2.1)
      const inside=room.openCast({id:2,origin:hand,aim:window().center,ground:true,caster:()=>hand})
      const landed=trace.intoRoom-trace.intoStreet
      expect(h.call('smoke_flux_at',[aim])).toBeCloseTo(landed,12)
      expect(inside.call('smoke_flux_at',[window().center])).toBeCloseTo(landed,12)
      inside.call('set_open',[window().center,false])
      advance(room,6)
      advance(city,24)
      expect(city.frame.fronts![idx].open).toBe(false)
      expect(city.frame.fronts![idx].smoke).toBeUndefined()
      expect(h.call('smoke_flux_at',[aim])).toBe(0)
      expect(inside.call('smoke_flux_at',[window().center])).toBe(0)
      expect(smoke()).toBeCloseTo(entered,9)
      const before=room.frame.matter!
      h.call('breach',[aim,4096n])
      advance(city,24)
      expect(window().broken).toBe(true)
      expect(city.frame.fronts![idx].broken).toBe(true)
      expect(city.canSwing!(aim)).toBe(false)
      view.update(.1,city.frame.fronts)
      expect(leaves.visible).toBe(false)
      expect(scene.children[2].visible).toBe(true)
      // The two streams can nearly cancel. Check both gross flows,
      // then independently reconcile them against the chamber inventory.
      const into=room.frame.matter!.facadeSmokeInKg!-before.facadeSmokeInKg!
      const out=room.frame.matter!.facadeSmokeOutKg!-before.facadeSmokeOutKg!
      expect(into).toBeGreaterThan(0)
      expect(out).toBeGreaterThan(0)
      expect(into+out).toBeGreaterThan(.0001)
      expect(smoke()-entered).toBeCloseTo(into-out,9)
      expect(city.frame.fronts![idx].smoke).toBeDefined()
      for(const w of [room,city])expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.002)
      inside.clearCast()
      h.clearCast()
      return entered
    }finally{travel.dispose();view.dispose()}
  }
  expect(await test(1)).toBeGreaterThan(1.1*await test(-1))
},40000)

it.each([false,true])('侧街的门连到真实街面，开关与离开房间只改变通量，不吞掉已有烟热 · 混合蒸气=%s',async mixed=>{
  const travel=new TravelWorlds(),clock=new VillageClock(1000,41),sky=clock.read()
  clock.read=()=>({...sky,wind:vec3(0,0,0),rain:0,snow:0})
  try{
    const place=await loadRegion('capital')
    const door=place.model!.doors!.find(d=>d.id==='bell')!
    expect(Math.abs(Math.sin(door.yaw))).toBeGreaterThan(.9)
    const inside=await loadRegion('capital',door.id)
    const city=await travel.visit('capital',()=>createFieldWorld(fieldOptions(chapters[freeIndex],place.area)))
    const room=await travel.visit('capital/'+door.id,()=>createFieldWorld(fieldOptions(chapters[freeIndex],inside.area)))
    const aim=room.frame.panels!.find(p=>p.part==='door')!.center
    const origin=vec3(aim.x,1.4,aim.z-2)
    const h=room.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    const outdoor=city.street!.outside
    const base=outdoor.grid.ground(door.x,door.z)
    // A weighed and heated tracer, not a cutscene. Deposit in the
    // *street*, at two altitudes and away from the room's local origin.
    for(const right of [-.58,.58,0])for(const dy of [.8,2.46]){
      const q=localPoint(door,right,.82)
      const p=vec3(q.x,base+dy,q.z),i=outdoor.grid.at(q.x,q.z)
      outdoor.emit(p,.012,.004)
      if(mixed){
        const m=city.street!.matter
        const load={steamKg:.0012,fuelVaporKg:.00015,gasFuelJ:.00015*AMBER.fuel+170}
        m.heatingJ+=latent(load)
        m.fuelImportedJ+=load.gasFuelJ
        ambient(m,load,1)
        outdoor.air.retain(outdoor.air.layer(p),load,m)
      }
      city.street!.matter.heatingJ+=outdoor.air.warm(i,p.y-outdoor.grid.bed[i],2700)
      outdoor.air.oxidize(i,.03,p.y)
    }
    const smoke=()=>room.frame.air!.reduce((kg,c)=>kg+(c.smokeKg??0),0)
    function steps(w:FieldWorld,n:number){
      for(let i=0;i<n;i++){
        w.step()
        travel.advanceVillage(w,clock)
        const air=city.frame.outdoors!
        expect(air.smokeKg+air.smokeOutKg+smoke()).toBeCloseTo(.072,8)
        if(mixed){
          const m=city.frame.matter!,r=room.frame.matter!
          const cells=room.frame.air!
          const water=cells.reduce((k,c)=>k+c.steamKg,0)+r.condensateKg+r.escapedSteamKg
          const gas=cells.reduce((k,c)=>k+(c.gasFuelJ??0),0)
          const oil=cells.reduce((k,c)=>k+(c.fuelVaporKg??0),0)
          expect(water+air.steamKg!+m.escapedSteamKg).toBeCloseTo(.0012*6,9)
          expect(gas+air.gasFuelJ!+(m.escapedFuelJ??0)+(r.escapedFuelJ??0)).toBeCloseTo(6*(.00015*AMBER.fuel+170),6)
          expect(oil+air.fuelVaporKg!+(m.escapedFuelKg??0)+(r.escapedFuelKg??0)).toBeCloseTo(.00015*6,9)
        }
        for(const f of [city.frame,room.frame])expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.002)
      }
    }
    steps(city,8)
    expect(smoke()).toBe(0)
    h.call('set_open',[aim,true])
    steps(room,30)
    const first=smoke()
    expect(first).toBeGreaterThan(.002)
    expect(room.frame.air!.some(c=>c.temperatureC>20.1&&c.oxygen<.209)).toBe(true)
    // Both directions stay live after the traveller returns to the street.
    steps(city,34)
    const sealed=smoke()
    expect(sealed).toBeGreaterThan(first)
    const a=room.frame.matter!,b=city.frame.matter!
    if(mixed){
      expect(a.facadeVaporInKg).toBeGreaterThan(0)
      expect(a.facadeVaporOutKg).toBeGreaterThan(0)
      expect(a.facadeVaporInKg).toBe(b.facadeVaporOutKg)
      expect(a.facadeVaporOutKg).toBe(b.facadeVaporInKg)
      expect(a.facadeFuelOutJ).toBeGreaterThan(0)
      expect(a.facadeFuelInJ).toBe(b.facadeFuelOutJ)
      expect(a.facadeSteamInKg).toBeGreaterThan(0)
      expect(a.facadeSteamOutKg).toBeGreaterThan(0)
      expect(a.facadeSteamOutKg).toBe(b.facadeSteamInKg)
    }
    expect(a.facadeHeatInJ).toBeGreaterThan(a.facadeHeatOutJ!)
    expect(a.facadeHeatOutJ).toBeGreaterThan(0)
    expect(a.facadeHeatInJ).toBe(b.facadeHeatOutJ)
    expect(a.facadeHeatOutJ).toBe(b.facadeHeatInJ)
    expect(a.facadeSmokeInKg!-a.facadeSmokeOutKg!).toBeCloseTo(sealed,9)
    h.call('set_open',[aim,false])
    steps(room,1)
    steps(city,14)
    expect(smoke()).toBeCloseTo(sealed,10)
    expect(room.frame.air!.every(c=>c.sealed)).toBe(true)
    h.clearCast()
  }finally{travel.dispose()}
},45000)

it('同一房间和均匀的街面烟层，窄窗只按与室内重合的孔口换气',async()=>{
  const citySite=await loadRegion('capital')
  const roomSite=await loadRegion('capital','bell')
  const door=citySite.model!.doors!.find(d=>d.id==='bell')!
  const trial=async(half:number)=>{
    const travel=new TravelWorlds(),clock=new VillageClock(1000,41),sky=clock.read()
    clock.read=()=>({...sky,wind:vec3(0,0,0),rain:0,snow:0})
    try{
      const city=await travel.visit('capital',()=>createFieldWorld(fieldOptions(chapters[freeIndex],citySite.area)))
      const opt=fieldOptions(chapters[freeIndex],roomSite.area)
      opt.facade={...opt.facade!,windows:door.windows!.map(w=>({...w,half}))}
      const room=await travel.visit('capital/bell',()=>createFieldWorld(opt))
      const aim=room.frame.panels!.find(p=>p.part==='window'&&p.center.x<0)!.center
      const origin=vec3(0,1.4,aim.z-2)
      const h=room.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
      h.call('set_open',[aim,true])
      const outside=city.street!.outside
      for(let u=-4;u<=1;u++)for(const y of [1,2.7]){
        const q=localPoint(door,u,.82)
        outside.emit(vec3(q.x,y,q.z),.005*(y===1?2:1.5),0)
      }
      room.step()
      travel.advanceVillage(room,clock)
      const flux=h.call('smoke_flux_at',[aim]) as number
      h.clearCast()
      expect(flux).toBeGreaterThan(0)
      expect(flux/60).toBeCloseTo(room.frame.air!.reduce((s,c)=>s+(c.smokeKg??0),0),12)
      return flux
    }finally{travel.dispose()}
  }
  const narrow=await trial(.24),wide=await trial(.84)
  expect(wide).toBeGreaterThan(narrow*2)
},30000)
