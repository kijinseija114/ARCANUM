import {readFileSync} from 'node:fs'
import {expect,it} from 'vitest'
import {assemble,importCircle} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3} from '../../src/contracts'
import {createVM} from '../../src/vm'
import {createFieldWorld} from '../../src/world'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {VillageClock} from '../../src/field/calendar'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {localPoint} from '../../src/field/regions/doors'

const aim=vec3(.5,0,.5),origin=vec3(3.42,1.46,.83)
function recovered(name:string){
  const s=readFileSync('docs/examples/'+name+'.arc','utf8')
  const result=assemble(compile(s),s)
  expect(result.program,result.diagnostics.map(d=>d.message).join(' ')).toBeDefined()
  return importCircle(result.program!.svg).code
}

it.each([20,390])('拦烬的法阵随漂流物的实际汽化和温度决定是否推水，初温 %s °C',async temperature=>{
  const code=recovered('EmberBoom')
  const w=await createFieldWorld({props:[{role:'test',shape:'Cube',size:.14,massKg:2,
    position:vec3(.5,.28,.5),heatJ:(temperature-20)*3200}],obstacles:[],
    outdoors:{radius:6,pools:[{x0:-2,x1:3,z0:-2,z1:3,levelM:.26,temperatureC:20}]}})
  const h=w.openCast({id:1,origin,aim,caster:()=>origin,ground:true})
  const probe=w.openCast({id:2,origin,aim,caster:()=>origin,ground:true})
  const vm=createVM(code,h)
  try{
    const surface=vec3(.5,.26,.5)
    probe.call('drive_flow',[surface,vec3(1,0,0),256n])
    const b=w.step().bodies[0],wet=b.riverContact!
    expect(probe.call('steam_rate_of',[b.handle])).toBeCloseTo(wet.vaporKg*60,10)
    expect(probe.call('river_slip_of',[b.handle])).toEqual(wet.slip)
    const flow=()=>(probe.call('water_velocity_at',[aim]) as ReturnType<typeof vec3>).x
    const before=flow()
    expect(before).toBeGreaterThan(.45)
    vm.start()
    vm.tick()
    expect(vm.inspect().trap).toBeUndefined()
    const hot=temperature>100
    expect(vm.inspect().mana).toBe(1168-1-(hot?192:0))
    if(hot)expect(flow()).toBeLessThan(before)
    else expect(flow()).toBe(before)
    let washed=0
    for(let i=0;i<150;i++){
      const f=w.step()
      expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.00001)
      washed=Math.max(washed,probe.call('washed_soot_at',[aim]) as number)
      vm.tick()
    }
    expect(vm.inspect().trap).toBeUndefined()
    if(!hot)expect(vm.inspect().mana).toBe(1168-16)
    expect(washed>0).toBe(hot)
  }finally{probe.clearCast();h.clearCast();w.dispose()}
})

it('托烟从法阵回读。呼吸带无烟时不扣费，有烟时向上输送',async()=>{
  const code=recovered('SmokeLift')
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:7,soil:'loam'}})
  const h=w.openCast({id:1,origin,aim,caster:()=>origin,ground:true})
  const vm=createVM(code,h)
  try{
    vm.start()
    let rise=0,upper=0
    for(let t=0;t<244;t++){
      if(t===35){
        expect(vm.inspect().mana).toBe(240)
        w.street!.outside.emit(vec3(aim.x,1.44,aim.z),.08,0)
      }
      vm.tick()
      const f=w.step().outdoors!
      for(const c of f.air)for(const s of c.layers!){
        if(s.smokeKg>1e-5)rise=Math.max(s.vy,rise)
        if(s.band>=2)upper=Math.max(upper,s.smokeKg)
      }
    }
    expect(vm.inspect().trap).toBeUndefined()
    expect(vm.inspect().mana).toBeLessThan(240)
    expect(rise).toBeGreaterThan(1)
    expect(upper).toBeGreaterThan(.0001)
  }finally{h.clearCast();w.dispose()}
})

it.each([true,false])('缓流等到冲刷开始才逆推，硬铺面不触发 · 铺装 %s',async hard=>{
  const code=recovered('HoldBank')
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,soil:'loam',
    paving:hard?[8*16+8]:[],pools:[{x0:-2,x1:3,z0:-5,z1:-1,levelM:1.2,temperatureC:12}]}})
  const h=w.openCast({id:1,origin,aim,caster:()=>origin,ground:true})
  const vm=createVM(code,h)
  const probe=w.openCast({id:2,origin,aim,caster:()=>origin,ground:true})
  const velocity=()=>probe.call('water_velocity_at',[aim]) as ReturnType<typeof vec3>
  try{
    expect(h.call('critical_shear_at',[aim])).toBe(hard?0:6.2)
    vm.start()
    let wet=false,braked=false
    for(let t=0;t<722;t++){
      const before=velocity(),mana=vm.inspect().mana
      vm.tick()
      if(t===0)expect(vm.inspect().mana).toBe(3840)
      if(vm.inspect().mana<mana){
        const after=velocity()
        expect(mana-vm.inspect().mana).toBe(192)
        expect((after.x-before.x)*before.x+(after.z-before.z)*before.z).toBeLessThan(0)
        braked=true
      }
      w.step()
      if((probe.call('water_at',[aim]) as number)>.02)wet=true
    }
    expect(vm.inspect().trap).toBeUndefined()
    expect(wet).toBe(true)
    expect(braked).toBe(!hard)
  }finally{probe.clearCast();h.clearCast();w.dispose()}
},20000)

it('避烟从法阵回读。在没有烟流的空窗边等待，进烟后只关这一扇',async()=>{
  const code=recovered('SmokeLatch')
  const travel=new TravelWorlds(),clock=new VillageClock(1000,41),sky=clock.read()
  clock.read=()=>({...sky,wind:vec3(0,0,0),rain:0,snow:0})
  try{
    await travel.surveyRoads()
    const place=await loadRegion('capital')
    const w=await travel.visit('capital',()=>createFieldWorld(fieldOptions(chapters[freeIndex],place.area)))
    const door=place.model!.doors!.find(d=>d.id==='bell')!
    const p=localPoint(door,0,3.1),origin=vec3(p.x,1.55,p.z)
    const leaf=(u:number)=>{
      const a=localPoint(door,u,.143)
      return w.frame.fronts!.find(f=>Math.hypot(f.center.x-a.x,f.center.z-a.z)<.02)!
    }
    const frame=leaf(door.windows![0].u),aim=frame.center,second=leaf(0).center
    const probe=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    probe.call('set_open',[aim,true])
    probe.call('set_open',[second,true])
    const h=w.openCast({id:2,origin,aim,ground:true,caster:()=>origin})
    const vm=createVM(code,h)
    vm.start()
    let peak=0
    for(let t=0;t<48;t++){
      if(t===16){
        expect(vm.inspect().mana).toBe(16)
        expect(probe.call('opening_at',[aim])).toBe(true)
        w.street!.outside.emit(frame.port,.08,0)
      }
      vm.tick()
      w.step()
      travel.advanceVillage(w,clock)
      peak=Math.max(peak,probe.call('smoke_flux_at',[aim]) as number)
    }
    expect(peak).toBeGreaterThan(.00004)
    expect(probe.call('opening_at',[aim])).toBe(false)
    expect(probe.call('opening_at',[second])).toBe(true)
    expect(vm.inspect().trap).toBeUndefined()
    expect(vm.inspect().mana).toBe(0)
    h.clearCast()
    probe.clearCast()
  }finally{travel.dispose()}
},30000)
