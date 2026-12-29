import {afterEach,describe,expect,it} from 'vitest'
import {vec3,type Vec3} from '../../src/contracts'
import {createFieldWorld,type FieldWorld} from '../../src/world'
import {loadRegion} from '../../src/field/regions'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {exposureAt} from '../../src/field/exposure'
import {panelTerrain,terrain} from '../../src/field/motion'
import {ChaseCamera} from '../../src/field/camera'
import {bathhouse} from '../../src/field/objectives/airplay'
import {selectContact,contactAt} from '../../src/field/contact'
import {actionFor,deliverTouch,traceCover,waterArc,type TouchIntent} from '../../src/field/touchSpells'
import {belongs} from '../../src/rendering/basins'

let w:FieldWorld
let serial=0
async function open(){
  const {area}=await loadRegion('farm')
  w=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  return area
}
const stand=vec3(3.9,1.6,1.3),ear=vec3(6.5,.47,-1.5)
const cast=(origin=stand)=>w.openCast({id:++serial,origin,aim:ear,ground:false,caster:()=>origin})
const land=()=>w.frame.outdoors!
const part=(name:string)=>land().members.find(p=>p.key===name)!
const front=()=>land().cover.find(c=>c.key==='@6,-2')!
const step=(n:number)=>{for(let i=0;i<n;i++)w.step()}
afterEach(()=>w?.dispose())

describe('金穗原自由施法',()=>{
  it('快速横划和逐行慢划覆盖相同的麦穗，折返不重复计费，遮挡处不分走热量',async()=>{
    w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:8,beds:[
      {kind:'wheat',x0:0,x1:6.25,z0:0,z1:6},
    ]}})
    const ref={kind:'cover' as const,id:0}
    const sweep=(...ids:number[])=>{
      const t:TouchIntent={ref,path:[],strength:1,art:'heat'}
      let from=0
      for(const id of ids){
        traceCover(w.frame,t,from,id)
        from=id
      }
      return t
    }
    const fast=sweep(6),slow=sweep(1,2,3,4,5,6,5,4,0)
    expect(fast.path.map(p=>p.id)).toEqual([1,2,3,4,5,6])
    expect(slow.path).toEqual(fast.path)
    // A diagonal stroke only touches the corner of the adjacent square.
    expect(sweep(32).path.map(p=>p.id)).toEqual([8,16,24,32])
    const feet=vec3(3.5,0,-3),tip=vec3(3.5,1.6,-3)
    const release=(t:TouchIntent)=>deliverTouch(w.frame,{...t,action:'Dry',limit:32768,amount:32768},
      feet,tip,18,terrain([]),(_,b)=>b.x!==2.5)!.stroke
    const targets=release(fast)
    expect(targets).toEqual(release(slow))
    expect(targets.map(t=>t.point.x)).toEqual([.5,1.5,3.5,4.5,5.5,6.125])
    expect(targets.reduce((n,p)=>n+p.mana,0)).toBe(32768)
    const gap:TouchIntent={ref,path:[],art:'heat',strength:1}
    traceCover(w.frame,gap,undefined,6)
    expect(gap.path.map(p=>p.id)).toEqual([6])
  })
  it.each([false,true])('渠水和着火麦穗之间导热，划线先选水面 %s',async reverse=>{
    const area=await open(),h=cast()
    h.call('heat_land',[ear,16384n])
    step(8)
    const warmed=w.frame.matter!.heatingJ
    expect(front().watts).toBeGreaterThan(0)
    const cell=w.frame.basins![0].cells.findIndex(c=>Math.abs(c.x-4)<.01&&Math.abs(c.z+1.71)<.01)
    const water={kind:'basin' as const,id:0,cell},site={kind:'cover' as const,id:land().cover.indexOf(front())}
    const input={ref:reverse?water:site,end:reverse?site:water,art:'heat' as const,strength:1,path:[]}
    const hit=contactAt(w.frame,input.ref)!,end=contactAt(w.frame,input.end)!
    expect(actionFor(hit,input,end)).toBe('LinkShore')
    const delivery=deliverTouch(w.frame,{...input,action:'LinkShore',amount:4096,limit:4096},
      vec3(0,0,6),stand,18,area,(a,b,l)=>w.canTouch!(a,b,false,l))!
    expect(delivery).toBeDefined()
    expect(delivery.stroke[0].point).toEqual(contactAt(w.frame,site)!.mark)
    const temp=contactAt(w.frame,water)!.temperature!
    delivery.check!(h)
    expect(h.matter!.transferJ).toBe(0)
    const moved=Number(h.call('conduct_shore',[delivery.aim,delivery.stroke[0].point,4096n]))
    expect(moved).toBeLessThan(-100000)
    expect(h.matter!.transferJ).toBeCloseTo(-moved,6)
    step(15)
    expect(w.frame.matter!.heatingJ).toBe(warmed)
    expect(front().watts).toBe(0)
    expect(contactAt(w.frame,water)!.temperature!).toBeGreaterThan(temp+.5)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  })
  it.each(['grain','reverse','stone','barrier','far'] as const)('从木柱取热，隔开街道引燃麦穗或导入石座 · %s',async variant=>{
    const source=vec3(-2.5,1,.5),sink=vec3(variant==='far'?6.5:2.5,1,.5)
    const pillar={kind:'post' as const,key:'post',center:source,half:vec3(.18,1,.18),yaw:0}
    const rock={...pillar,kind:'masonry' as const,key:'base',center:sink}
    const stone=variant==='stone',reverse=variant==='reverse'
    const walls=variant==='barrier'?[{x:0,z:.5,halfX:.09,halfZ:.42,height:2.4}]:[]
    w=await createFieldWorld({props:[],obstacles:walls,outdoors:{radius:10,
      members:stone?[pillar,rock]:[pillar],beds:stone?[]:[
        {kind:'wheat',x0:sink.x-.5,x1:sink.x+.5,z0:0,z1:1},
      ]}})
    const origin=vec3(0,1.6,4),h=cast(origin)
    h.call('heat_land',[source,32768n])
    step(4)
    const a={kind:'member' as const,id:0,local:vec3(0,0,.18)}
    const b=stone?{...a,id:1}:{kind:'cover' as const,id:0}
    const input={ref:reverse?b:a,end:reverse?a:b,art:'cold' as const,strength:1,path:[]}
    const hit=contactAt(w.frame,input.ref)!,end=contactAt(w.frame,input.end)!
    expect(actionFor(hit,input,end)).toBe('LinkSurfaces')
    const before=part('post').temperatureC,heated=h.matter!.heatingJ
    const delivery=deliverTouch(w.frame,{...input,action:'LinkSurfaces',amount:4096,limit:4096},
      vec3(0,0,4),origin,18,terrain(walls),(u,v,l)=>w.canTouch!(u,v,false,l))
    expect(()=>h.call('conduct_surfaces',[source,source,1n])).toThrow()
    if(variant==='barrier'||variant==='far'){
      expect(delivery).toBeUndefined()
      expect(()=>h.call('conduct_surfaces',[hit.mark,end.mark,4096n])).toThrow()
      expect(h.matter!.transferJ).toBe(0)
      return
    }
    delivery!.check!(h)
    expect(h.matter!.transferJ).toBe(0)
    expect(h.call('land_temp_at',[source])).toBe(before)
    const first=delivery!.aim,last=delivery!.stroke[0].point
    const moved=Number(h.call('conduct_surfaces',[first,last,4096n]))
    expect(moved*(reverse?-1:1)).toBeGreaterThan(100000)
    expect(h.matter!.transferJ).toBeCloseTo(Math.abs(moved),6)
    expect(h.call('land_temp_at',[first])).toBeCloseTo(Number(h.call('land_temp_at',[last])),4)
    step(12)
    expect(h.matter!.heatingJ).toBe(heated)
    expect(part('post').temperatureC).toBeLessThan(before)
    if(stone){
      expect(part('post').watts).toBe(0)
      expect(part('base').temperatureC).toBeGreaterThan(24)
    }else expect(land().cover[0].watts).toBeGreaterThan(0)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  })
  it.each(['touch','wall','remote'] as const)('热石烘干草木，不能跨墙或远距离引热 · %s',async variant=>{
    const stone=vec3(variant==='remote'?-6:0,.28,0),site=vec3(3.5,.5,.5)
    w=await createFieldWorld({props:[{role:'test',shape:'Stone',size:.24,position:stone,massKg:9,heatJ:5904000}],
      obstacles:variant==='wall'?[{x:2,z:0,height:1.1,halfX:.08,halfZ:1}]:[],
      outdoors:{radius:10,beds:[{kind:'wheat',x0:3,z0:0,x1:4,z1:1,waterRatio:.24}]}})
    const src=vec3(2,2.3,4)
    const f=()=>land().cover[0],a=()=>w.frame.bodies.find(p=>p.material==='Rock')!
    const h=cast(src),dry=f().moistureKg,hot=a().temperatureC!
    const args=[a().handle,site,4096n]
    if(variant!=='touch'){
      expect(()=>h.quoteMatter!('conduct_land',args)).toThrow()
      expect(()=>h.call('conduct_land',args)).toThrow()
      expect(h.matter!.transferJ).toBe(0)
      return
    }
    expect(h.quoteMatter!('conduct_land',args)).toBe(4096)
    expect(h.call('moisture_at',[site])).toBe(dry)
    const first=Number(h.call('conduct_land',[a().handle,site,420n]))
    expect(first).toBeCloseTo(420*256,5)
    expect(h.call('land_temp_at',[site])).toBeCloseTo(100,5)
    expect(Number(h.call('moisture_at',[site]))).toBeGreaterThan(0)
    const rest=Number(h.call('conduct_land',args))
    expect(rest).toBeGreaterThan(100000)
    expect(h.call('land_temp_at',[site])).toBeCloseTo(Number(h.call('temperature_of',[a().handle])),4)
    step(8)
    expect(a().temperatureC!).toBeLessThan(hot)
    expect(f().watts).toBeGreaterThan(0)
    expect(w.frame.matter!.transferJ).toBeCloseTo(first+rest,4)
    expect(w.frame.matter!.heatingJ).toBe(0)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  })

  it('只开一段堤，低处火苗被灌水压灭，水量没有重复生成',async()=>{
    await open()
    const panel=()=>w.frame.panels!.filter(p=>belongs(p,w.frame.basins![0])&&p.center.x>4.3)
    const h=cast(),water=()=>w.frame.basins![0]
    const moisture=Number(h.call('moisture_at',[ear]))
    const bound=()=>[...land().cover,...land().members].reduce((s,f)=>s+f.moistureKg,0)
    const initial=bound()
    expect(panel()).toHaveLength(5)
    expect(h.quoteMatter!('heat_land',[ear,16384n])).toBe(16384)
    expect(h.call('land_temp_at',[ear])).toBe(20)
    expect(h.call('dry_mass_at',[ear])).toBeGreaterThan(0)
    h.call('heat_land',[ear,16384n])
    step(12)
    expect(front().watts).toBeGreaterThan(0)
    expect(exposureAt(w.frame,vec3(ear.x,0,ear.z),()=>true).heat).toBeGreaterThan(.2)
    const p=panel().find(p=>Math.abs(p.center.z-ear.z)<.1)!
    h.call('breach',[p.center,4096n])
    step(168)
    expect(panel().filter(p=>p.broken)).toHaveLength(1)
    expect(front().watts).toBe(0)
    expect(land().cover.filter(p=>p.fuelFraction<1)).toHaveLength(1)
    expect(Number(h.call('moisture_at',[ear]))).toBeGreaterThan(moisture)
    expect(Number(h.call('water_at',[ear]))).toBeGreaterThan(0)
    expect(Number(h.call('water_temp_at',[ear]))).toBeGreaterThan(6)
    expect(land().waterKg+land().soilKg+land().waterOutKg+land().vaporKg+bound()-initial).toBeCloseTo(water().spilledKg,6)
    expect(water().pendingKg).toBe(0)
    expect(land().runoff.some(r=>r.x>6&&r.depthM>.0001&&r.ground<0)).toBe(true)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(10)
  },20000)
  it.each([false,true])('御风把真实的渠水抛向麦地，扣除质量与热焓，中途有墙 %s',async wall=>{
    const {area}=await loadRegion('farm')
    const opts=fieldOptions(chapters[freeIndex],area)
    if(wall)opts.obstacles=[...opts.obstacles,{x:5,z:-1.5,halfX:.1,halfZ:1.6,height:3}]
    w=await createFieldWorld(opts)
    const source=()=>w.frame.basins![0]
    const cell=source().cells.findIndex(c=>Math.abs(c.x-3.78)<.01&&Math.abs(c.z+1.49)<.01)
    const ref={kind:'basin' as const,id:0,cell}
    const spray={kind:'cover' as const,id:land().cover.indexOf(front())}
    const h=cast(),hit=contactAt(w.frame,ref)!
    const hand={ref,art:'push' as const,strength:1,path:[]}
    expect(actionFor(hit,hand)).toBe('Wave')
    expect(actionFor(hit,{...hand,spray})).toBe('Shower')
    const arc=waterArc(w.frame,hit,spray)!
    const shot=deliverTouch(w.frame,{...hand,spray,action:'Shower',limit:32,amount:20},
      vec3(0,0,6),vec3(.7,1.5,6),18,area)!
    expect(shot.impulse).toEqual(arc.v)
    const v=arc.v
    expect(()=>h.quoteMatter!('spray_water',[hit.point,vec3(0,-3,0),1n])).toThrow()
    shot.check!(h)
    expect(source().spilledKg).toBe(0)
    cast(vec3(7,1,-1)).call('heat_land',[ear,16384n])
    step(12)
    const preview=w.previewShower!(arc.points)
    expect(preview.impact!.x<5.1).toBe(wall)
    if(wall)expect(preview.points.length).toBeLessThan(arc.points.length)
    const kg=Number(h.call('spray_water',[hit.point,v,20n]))
    expect(kg).toBeGreaterThan(2)
    step(22)
    expect(w.frame.water!.reduce((s,p)=>s+p.kg,0)).toBeCloseTo(kg,6)
    expect(w.frame.water![0].position.y).toBeGreaterThan(.55)
    expect(w.frame.water![0].temperatureC).toBeCloseTo(6,1)
    expect(source().spilledKg).toBeCloseTo(kg,6)
    step(61)
    expect(w.frame.water).toHaveLength(0)
    expect(land().waterKg+land().soilKg).toBeCloseTo(kg,5)
    expect(land().runoff.some(p=>p.x>6&&p.depthM>.00001)).toBe(!wall)
    expect(front().watts>0).toBe(wall)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(5)
  },20000)
  it.each(['weak','dry','wet'])('弹丸只靠实际余热在表面形成局部火种 %s',async variant=>{
    await open()
    const h=cast()
    if(variant==='wet'){
      const p=w.frame.panels!.find(p=>p.center.x>4.3&&Math.abs(p.center.z-ear.z)<.1)!
      h.call('breach',[p.center,4096n])
      step(158)
    }
    const shot=h.call('summon',['Plasma',vec3(6.5,.8,-1.5)])!
    h.call('charge',[shot,variant==='weak'?32n:1024n])
    h.call('apply_impulse',[shot,vec3(0,-.125,0)])
    step(22)
    expect(front().temperatureC).toBeLessThan(100)
    expect(front().watts>0).toBe(variant==='dry')
    if(variant==='dry'){
      // A pilot first heats its own stalks. Measure the live front as it
      // develops instead of assuming a single predetermined arrival tick.
      let active=0
      for(let i=0;i<160;i++){
        step(4)
        active=Math.max(active,land().cover.filter(f=>f.watts>0).length)
      }
      expect(active).toBeGreaterThan(4)
      expect(land().dryBurnedKg).toBeGreaterThan(.44)
    }else{
      step(75)
      expect(land().dryBurnedKg).toBe(0)
    }
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
  },20000)
  it.each([false,true])('草火可以点着近岸油膜，竖墙阻断火焰 %s',async wall=>{
    w=await createFieldWorld({props:[],obstacles:wall?[{x:-.03,z:.5,height:2,halfX:.018,halfZ:.9}]:[],
      outdoors:{radius:5,beds:[{kind:'wheat',x0:0,x1:1,z0:0,z1:1}]},
      basins:[{bank:'garden',center:vec3(-.36,0,.5),dx:.2,nx:3,nz:3,depthM:.1,rimM:.2,
        oil:[{x:-.16,z:.5,kg:.14}]}]})
    cast(vec3(.5,1.5,2)).call('heat_land',[vec3(.5,.3,.5),16384n])
    step(30)
    expect(land().dryBurnedKg).toBeGreaterThan(0)
    expect(w.frame.basins![0].cells.some(c=>c.oilBurning)).toBe(!wall)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
  })
  it('木楼受热软化后失稳，石座传热却不参与燃烧，塔顶在石座上停住',async()=>{
    await open()
    const foot=()=>part('mill-base'),loft=()=>part('mill-loft'),roof=()=>part('mill-cap')
    const start=roof().center.y
    const {center:p,yaw}=loft()
    const face=(r:number,y:number)=>vec3(p.x+r*Math.sin(yaw),y,p.z+r*Math.cos(yaw))
    const h=cast(face(4,2))
    expect(foot().loadN).toBeGreaterThan(loft().loadN)
    expect(h.call('dry_mass_at',[foot().center])).toBe(0)
    h.call('heat_land',[face(1.64,p.y),32768n])
    step(90)
    expect(roof().temperatureC).toBeGreaterThan(290)
    expect(land().air.some(c=>c.plumeHeight>4&&c.plume>0)).toBe(true)
    expect(loft().detached).toBe(false)
    step(334)
    expect(loft().detached).toBe(true)
    expect(roof().detached).toBe(true)
    expect(roof().center.y).toBeLessThan(start-1.8)
    expect(foot()).toMatchObject({watts:0,detached:false,fuelKg:0})
    expect(foot().temperatureC).toBeGreaterThan(32)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(20)
  },20000)
  it('墙体按实际承重接力，失去相邻支撑后屋顶下降，原位解除遮挡',async()=>{
    const area=await open()
    const key='cottage0-',roof=()=>part(key+'roof')
    const initial=roof().center.y
    const supports=()=>[0,1,2,3].map(i=>part(key+i))
    const start=supports()[1].loadN
    function strike(id:number){
      const {center:p,yaw}=part(key+id)
      const pos=vec3(p.x+2*Math.sin(yaw),1.45,p.z+2*Math.cos(yaw))
      const h=cast(pos)
      expect(h.call('panel_load_at',[p])).toBeGreaterThan(100)
      h.call('breach',[p,4096n])
      step(1)
      expect(h.call('support_at',[p])).toBe(0)
    }
    strike(0)
    expect(supports()[1].loadN).toBeGreaterThan(start)
    expect(roof().detached).toBe(false)
    strike(1)
    step(156)
    expect(roof().detached).toBe(true)
    expect(roof().center.y).toBeLessThan(initial-1.55)
    const next=panelTerrain(area,[],land().members)
    const base=area.walls.find(p=>p.x===9.4&&p.z===-16.6)!
    expect(next.walls.some(p=>p.x===base.x&&p.z===base.z&&p.height===base.height)).toBe(false)
    expect(next.camera.some(p=>p.x===roof().center.x&&p.z===roof().center.z)).toBe(true)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(25)
  },20000)
  it('草缝里能直接瞄准木箱，旁边仍能选中草叶，实体墙不会被穿透',async()=>{
    w=await createFieldWorld({obstacles:[],props:[
      {role:'test',shape:'Cube',packing:'slats',size:.145,massKg:1.2,position:vec3(.5,.156,.5)},
    ],outdoors:{radius:6,beds:[{kind:'grass',x0:0,x1:1,z0:0,z1:1}]}})
    const camera=new ChaseCamera().camera
    camera.position.set(.5,1.52,3.5)
    const feet=vec3(.5,0,2.5)
    const aim=(x:number,area=terrain([]))=>{
      camera.lookAt(x,.15,.5)
      camera.updateMatrixWorld()
      return selectContact(camera,{x:0,y:0},w.frame,area,feet,18)
    }
    expect(aim(.5)?.prop?.packing).toBe('slats')
    expect(aim(.14)?.surface).toBe('cover')
    expect(aim(.5,terrain([{x:.5,z:1.5,halfX:.8,halfZ:.08,height:2}]))).toBeUndefined()
  })
  it('第三人称相机能分开选取狭窄堤岸、浅水和麦穗，御风不穿过墙体',async()=>{
    const area=await open()
    const feet=vec3(0,0,6),camera=new ChaseCamera()
    camera.shoulderView=true
    camera.area=panelTerrain(area,w.frame.panels!.filter(p=>p.center.y+p.half.y>.22),land().members)
    camera.resize(1440,900)
    camera.update(0,feet,w.frame,false,true)
    const ray=(x:number,y:number)=>selectContact(camera.camera,{x:x/720-1,y:1-y/450},w.frame,camera.area,feet,18,900,false,true)
    expect(ray(998,480)?.surface).toBe('water')
    expect(ray(1032,480)?.bank).toBe(true)
    expect(ray(1160,414)?.surface).toBe('cover')
    expect(ray(745,542)?.surface).toBe('ground')
    const side=part('cottage0-0')
    const x=Math.sin(side.yaw),z=Math.cos(side.yaw)
    const h=cast(vec3(side.center.x+2*x,1.45,side.center.z+2*z))
    expect(()=>h.call('gust_at',[vec3(side.center.x-2*x,.5,side.center.z-2*z),vec3(1,0,0),60n])).toThrow()
  })

  it.each([true,false])('室外近地烟随门洞交换，进屋的部分从室外扣除 · 门开 %s',async open=>{
    const walls=bathhouse.map(p=>({...p,open:p.part==='door'&&open}))
    w=await createFieldWorld({obstacles:walls,props:[],outdoors:{radius:6,
      beds:[{kind:'wheat',x0:-1,x1:0,z0:.35,z1:1}]}})
    cast(vec3(-.75,1.54,2)).call('heat_land',[vec3(-.5,.51,.69),14000n])
    step(135)
    const indoor=w.frame.air!.reduce((s,c)=>s+(c.smokeKg??0),0)
    expect(indoor>1e-8).toBe(open)
    expect(land().smokeKg+land().smokeOutKg+indoor).toBeCloseTo(w.frame.matter!.smokeProducedKg!,10)
  })

  it('推倒挡风墙让烟和火向下风处走得更快，地上残板仍挡住一部分风',async()=>{
    const trial=async(breach:boolean)=>{
      const center=vec3(0,1.5,.5),wind=vec3(4,0,0)
      const world=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:11,
        beds:[{kind:'wheat',x0:1,x1:8,z0:-1,z1:2}],
        members:[{key:'screen',kind:'wall',center,half:vec3(2.2,1.5,.1),yaw:Math.PI/2}]}})
      try{
        const step=(n:number)=>{for(let i=0;i<n;i++)world.step()}
        const act=(origin:Vec3)=>world.openCast({id:++serial,origin,aim:center,ground:true,caster:()=>origin})
        world.setWind!(wind)
        const h=act(vec3(-3,1.6,.5))
        const speed=()=>(h.call('air_velocity_at',[vec3(.5,.8,.5)]) as Vec3).x
        step(4)
        const start=speed()
        expect(start).toBeGreaterThan(0)
        expect(start).toBeLessThan(1)
        if(breach)h.call('breach',[center,4096n])
        step(240)
        const slab=world.frame.outdoors!.members[0]
        expect(slab.detached).toBe(breach)
        expect(slab.broken).toBe(false)
        if(breach){
          expect(slab.center.y).toBeLessThan(.25)
          expect(speed()).toBeGreaterThan(3)
          expect(speed()).toBeLessThan(3.99)
        }else expect(speed()).toBe(start)
        act(vec3(2,1.4,3)).call('heat_land',[vec3(1.5,.5,.5),16384n])
        step(180)
        const f=world.frame.outdoors!
        const mass=f.air.reduce((s,c)=>s+c.smoke,0)
        expect(mass).toBeGreaterThan(0)
        const smokeX=f.air.reduce((s,c)=>s+c.x*c.smoke,0)/mass
        expect(Math.abs(world.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
        return {smokeX,burned:f.dryBurnedKg}
      }finally{world.dispose()}
    }
    const closed=await trial(false),opened=await trial(true)
    expect(opened.burned).toBeGreaterThan(closed.burned*1.2)
    expect(opened.smokeX).toBeGreaterThan(closed.smokeX+.16)
  })
  it('同一棵树失去树根后树冠和树干分别受重力，瞄点跟随旋转',async()=>{
    await open()
    const trunk=part('fruit3'),p=trunk.center
    const ref={kind:'member' as const,id:land().members.indexOf(trunk),local:vec3(0,.91,0)}
    const tip=contactAt(w.frame,ref)!.point
    cast(vec3(p.x+2,1.5,p.z)).call('breach',[p,4096n])
    step(155)
    expect(part('fruit3').center.y).toBeLessThan(.55)
    expect(part('fruit3-leaves').center.y).toBeLessThan(2.6)
    expect(contactAt(w.frame,ref)!.point.y).toBeLessThan(tip.y-.6)
  },20000)
  it('御风预检无副作用，施放扣除反冲预算并移动烟团，遮挡仍有效',async()=>{
    await open()
    let recoil:Vec3|undefined
    w.attachCharacter({massKg:62,feet:()=>vec3(3.9,0,1.3),hurt:()=>0,impulse:v=>{recoil=v}})
    const h=cast()
    const before=h.call('air_velocity_at',[ear])
    expect(h.quoteMatter!('gust_at',[ear,vec3(1,0,0),141n])).toBe(141)
    expect(h.call('air_velocity_at',[ear])).toEqual(before)
    expect(recoil).toBeUndefined()
    const j=h.call('gust_at',[ear,vec3(1,0,0),141n]) as Vec3
    expect(j.x).toBeGreaterThan(0)
    expect(recoil!.x).toBeCloseTo(-j.x)
    const v=h.call('air_velocity_at',[ear]) as Vec3
    expect(v.x).toBeGreaterThan(2)
    h.call('heat_land',[ear,16384n])
    step(90)
    const air=land().air
    expect(air.reduce((s,c)=>s+(c.x-ear.x)*c.smoke,0)).toBeGreaterThan(0)
    expect(air.some(c=>c.plume>0)).toBe(true)
    expect(Number(h.call('smoke_at',[ear]))).toBeGreaterThan(0)
    expect(h.call('oxygen_at',[ear])).toBeLessThan(.2095)
    expect(()=>h.call('gust_at',[ear,vec3(0,1,0),1n])).toThrow()
    expect(()=>cast(vec3(-16,1,-18)).call('heat_land',[ear,100n])).toThrow()
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
  },20000)
})
