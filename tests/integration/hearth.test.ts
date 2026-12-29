import {Vector3} from 'three'
import {afterEach,beforeAll,expect,it,vi} from 'vitest'
import {assemble} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3,type SceneBody,type WorldFrame} from '../../src/contracts'
import {ChaseCamera} from '../../src/field/camera'
import {commonsSites} from '../../src/field/commons'
import {contactAt,type Contact} from '../../src/field/contact'
import {Expedition} from '../../src/field/expedition'
import {FieldHand} from '../../src/field/hand'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {panelTerrain,spawnTraveller,still,terrain,walk} from '../../src/field/motion'
import {packTouch,skimStrength,waterArc,type TouchBook,type TouchIntent} from '../../src/field/touchSpells'
import {createFieldWorld} from '../../src/world'
import {CHARACTER_RADIUS} from '../../src/world/field'

let book:TouchBook,g:Expedition
const tip=vec3(.47,1.63,5.6)
beforeAll(async()=>{
  book=await packTouch({build:async s=>assemble(compile(s),s)})
})
afterEach(()=>g.dispose())

const body=(id:number)=>g.frame.bodies.find(b=>b.handle.id===id)!
const ref=(b:SceneBody)=>({kind:'body',id:b.handle.id,generation:b.handle.generation}) as const
const water=(column:number,row:number)=>({kind:'basin',id:2,cell:column+18*row}) as const
function step(n:number,watch?:(frame:WorldFrame)=>void){
  for(let i=0;i<n;i++){g.step();watch?.(g.frame)}
  expect(Math.abs(g.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
}
function cast(start:Contact,strength:number,extra:Partial<TouchIntent>={}){
  expect(g.touch(book,{ref:start,art:'heat',strength,path:[],...extra})).toBe(true)
}
async function start(opts:{gap?:number;outdoors?:boolean;ice?:boolean;hot?:boolean;origin?:typeof tip}={}){
  const o=fieldOptions(chapters[freeIndex])
  if(!opts.outdoors)o.outdoors=undefined
  const kindling=o.props.find(p=>p.position.x===commonsSites.kindling.x && p.packing==='logs')!
  if(opts.gap)kindling.position.x-=opts.gap
  if(opts.ice){
    kindling.position=vec3(-.88,.353,.05)
    if(opts.hot)kindling.heatJ=kindling.massKg!*1600*(430-20)
  }
  const world=await createFieldWorld(o)
  g=new Expedition(world,freeIndex,[...book.values()],{pose:()=>opts.origin??tip,release(){},tick(){},reset(){}})
  step(30)
  const at=(x:number)=>ref(g.frame.bodies.find(b=>b.role==='test' && Math.abs(b.position.x-x)<.025)!)
  return {large:at(4.5),small:at(kindling.position.x),rock:at(commonsSites.hearth.x)}
}

it.each([.3,1])('御风把屋内的木柴推向身后，角色被挤到后墙仍留在室内，力度 %s',async strength=>{
  const {wood}=commonsSites
  await start({origin:vec3(wood.x,1.63,-5.29)})
  const logs=g.frame.bodies.find(b=>b.role==='test' && Math.abs(b.position.z-wood.z)<.01 &&
    Math.abs(b.position.x-wood.x)<.01)!
  const rear=g.area.walls.find(w=>w.z<wood.z && w.halfX>1 && Math.abs(w.x-4)<.01 && w.z> -6)!
  const limit=rear.z+rear.halfZ+CHARACTER_RADIUS
  g.actor.position=vec3(wood.x,0,limit+.01)
  cast(ref(logs),strength,{art:'push',direction:vec3(0,0,-1)})
  let closest=Infinity,minWoodZ=Infinity,peak=0
  step(55,()=>{
    closest=Math.min(closest,g.actor.position.z)
    minWoodZ=Math.min(minWoodZ,body(logs.handle.id).position.z)
    peak=Math.max(peak,g.actor.speed)
  })
  expect(minWoodZ).toBeLessThan(limit+.2)
  expect(g.frame.panels!.some(w=>w.broken)).toBe(false)
  expect(closest).toBeCloseTo(limit,5)
  expect(peak).toBeLessThan(20)
})

it('挤压随实际墙面和洞口变化，门已开或墙已破时可以通过',async()=>{
  await start()
  const panel=g.frame.panels!.find(w=>w.part==='door' && w.open)!
  const log=g.frame.bodies.find(b=>b.role==='test' && Math.abs(b.position.z-commonsSites.wood.z)<.01)!
  const {x,z}=panel.center
  const distance=panel.half.z+CHARACTER_RADIUS
  for(const [open,broken] of [[false,false],[true,false],[false,true]]){
    const area=panelTerrain(terrain([]),[{...panel,open,broken}])
    const actor=spawnTraveller(x,z-distance)
    const box={...log,position:vec3(x,.42,z-distance-.18)}
    for(let i=0;i<6;i++)walk(actor,still,0,undefined,[box],0,area)
    if(open||broken)expect(actor.position.z).toBeGreaterThan(z)
    else expect(actor.position.z).toBeCloseTo(z-distance)
  }
})

it('同一次供热放在大小两捆木头上，只有小捆能烧起来',async()=>{
  const {large,small}=await start()
  cast(large,0)
  step(43)
  const input=g.frame.matter!.heatingJ
  expect(body(large.id).temperatureC).toBeGreaterThan(50)
  expect(body(large.id).burning).toBe(false)
  cast(small,0)
  step(43)
  expect(g.frame.matter!.heatingJ).toBe(2*input)
  expect(body(small.id).burning).toBe(true)
  expect(body(large.id).burning).toBe(false)
  expect(g.frame.heatLinks).toBeUndefined()
})

it.each([0,1.02])('不再施法，相邻柴捆先升温再着火，拉开距离则不着火，额外间距 %s 米',async gap=>{
  const {large,small}=await start({gap})
  cast(large,1)
  step(100)
  const cost=g.spent
  expect(body(large.id).burning).toBe(true)
  expect(body(small.id).burning).toBe(false)
  const incoming=body(small.id).radiantContact
  expect(incoming!.from.x).toBeCloseTo(body(large.id).position.x)
  expect(incoming!.joules).toBeGreaterThan(0)
  expect(incoming!.joules>100).toBe(!gap)
  expect(g.frame.heatLinks).toBeUndefined()
  if(!gap)expect(body(small.id).temperatureC).toBeGreaterThan(100)
  step(212)
  expect(body(small.id).burning).toBe(!gap)
  if(!gap)expect(body(small.id).radiantContact).toBeUndefined()
  expect(g.spent).toBe(cost)
  expect(g.frame.matter!.transferJ).toBe(0)
},15000)

it('邻火持续加热小柴捆时，已出现的余光不跳到旁边更冷的石头',async()=>{
  const {large,small}=await start()
  const rig=new ChaseCamera()
  rig.pitch=.42;rig.distance=5.4;rig.area=g.area
  rig.camera.aspect=1.6
  rig.camera.updateProjectionMatrix()
  rig.update(0,g.actor.position,g.frame,false,true)
  const canvas={clientHeight:900,getBoundingClientRect:()=>({left:0,top:0,width:1440,height:900})} as HTMLCanvasElement
  const hand=new FieldHand(canvas,rig,g,book)
  const mark=(id:number)=>{
    const p=new Vector3().copy(body(id).position).project(rig.camera)
    return {clientX:(1+p.x)*720,clientY:(1-p.y)*450,pointerType:'touch'} as PointerEvent
  }
  const first=mark(large.id)
  hand.start(first)
  const now=vi.spyOn(performance,'now').mockReturnValue(performance.now()+1100)
  try{expect(hand.finish(first)).toBe(true)}finally{now.mockRestore()}
  step(24)
  expect(hand.update(tip)?.resonance).toMatchObject({other:small,receiving:true})
  step(102)
  expect(body(small.id).temperatureC).toBeGreaterThan(220)
  expect(hand.update(tip)?.resonance?.other).toEqual(small)
  expect(g.frame.matter!.transferJ).toBe(0)
  const second=mark(small.id)
  hand.start(second)
  expect(hand.update(tip)?.end?.x).toBeCloseTo(body(large.id).position.x)
  expect(hand.finish(second)).toBe(true)
  step(45)
  expect(g.frame.matter!.transferJ).toBeGreaterThan(0)
})

it.each([false,true])('传热只在实际执行时从高温端流向低温端，先按小柴捆 %s',async reverse=>{
  const {small,rock}=await start()
  const t=body(rock.id).temperatureC!
  const intent={ref:reverse?small:rock,end:reverse?rock:small,art:'heat' as const,strength:.54,path:[]}
  expect(g.touchUnderfunded(book,intent)).toBe(false)
  expect(g.frame.heatLinks).toBeUndefined()
  expect(g.touch(book,intent)).toBe(true)
  const links:NonNullable<WorldFrame['heatLinks']>[number][]=[]
  step(45,f=>links.push(...f.heatLinks??[]))
  expect(links).toHaveLength(1)
  expect(links[0].from.x).toBeCloseTo(commonsSites.hearth.x)
  expect(links[0].to.x).toBeCloseTo(commonsSites.kindling.x)
  expect(links[0].joules).toBeCloseTo(g.frame.matter!.transferJ,4)
  expect(g.frame.matter!.heatingJ).toBe(0)
  expect(g.frame.heatLinks).toBeUndefined()
  expect(body(rock.id).temperatureC).toBeLessThan(t-60)
  expect(body(small.id).burning).toBe(true)
})

it.each([false,true])('炉石和清水接通，水吸热升温、石头骤冷开裂，水面在先 %s',async waterFirst=>{
  const {rock}=await start()
  const target=water(13,1)
  const column=()=>g.frame.basins![target.id].cells[target.cell]
  const before=column()
  expect(before.temperatureC).toBeLessThan(1)
  cast(waterFirst?target:rock,1,{art:waterFirst?'cold':'heat',end:waterFirst?rock:target})
  const links:NonNullable<WorldFrame['heatLinks']>[number][]=[]
  step(49,f=>links.push(...f.heatLinks??[]))
  expect(links).toHaveLength(1)
  expect(links[0].from.x).toBeCloseTo(commonsSites.hearth.x)
  expect(links[0].to.x).toBeCloseTo(before.x)
  expect(links[0].joules).toBeGreaterThan(900000)
  expect(column().temperatureC).toBeGreaterThan(40)
  expect(column().temperatureC).toBeLessThan(50)
  expect(g.frame.bodies.some(b=>b.fragment)).toBe(true)
  expect(g.frame.matter!.heatingJ).toBe(0)
  expect(g.frame.matter!.coolingWorkJ??0).toBe(0)
})

it('等温木柴没有热流，不产生热迹或花费',async()=>{
  const {large,small}=await start()
  cast(small,.6,{end:large})
  step(40,f=>expect(f.heatLinks).toBeUndefined())
  expect(g.spent).toBe(0)
  expect(g.frame.matter!.transferJ).toBe(0)
})

it.each(['low','full','link','outside'])('降温的热端在空气或另一件实物，室内受压只在实际排热后发生 %s',async mode=>{
  const {large}=await start()
  const outside=mode==='outside',link=mode==='link',full=mode==='full'
  const source=outside?body(large.id):g.frame.bodies.find(b=>b.role==='test' &&
    Math.abs(b.position.x-commonsSites.wood.x)<.02 && Math.abs(b.position.z-commonsSites.wood.z)<.02)!
  const origin=vec3(3.25,1.65,-2.5)
  const host=g.world.openCast({id:9,origin,aim:source.position,ground:false,caster:()=>origin})
  const broken=()=>g.frame.panels!.some(p=>p.broken)
  const gauge=()=>Math.max(0,...g.frame.air!.map(c=>c.pressurePa-101325))
  host.call('heat',[source.handle,32768n])
  step(78)
  expect(broken()).toBe(false)
  expect(gauge()).toBeLessThan(150)
  expect(body(source.handle.id).burning).toBe(true)
  const stone=g.frame.bodies.find(b=>b.role==='test' && b.position.z< -3 && b.handle.id!==source.handle.id)!
  const strong=outside || full
  const intent:TouchIntent={ref:ref(source),strength:strong?1:0,path:[],art:'cold',end:link?ref(stone):undefined}
  const frame=g.frame
  const preview=g.previewCooling(book,intent)
  expect(g.frame).toBe(frame)
  expect(g.frame.heatExhaust).toBeUndefined()
  expect(g.frame.matter!.coolingWorkJ??0).toBe(0)
  if(link){
    expect(preview).toBeUndefined()
    host.call('transfer_heat',[source.handle,stone.handle,2048n])
  }else{
    const amount=strong?16384n:2048n
    host.quoteMatter!('chill',[source.handle,amount])
    expect(preview!.workJ).toBe(Number(amount)*16)
    expect(!!preview!.space).toBe(!outside)
    if(outside)expect(preview!.pressureRisePa).toBe(0)
    else {
      expect(preview!.space!.half.y).toBeGreaterThan(1)
      const windows=preview!.space!.windows!.map(i=>frame.panels![i])
      expect(windows).toHaveLength(1)
      expect(windows[0].part).toBe('window')
      expect(windows[0].center.x).toBeCloseTo(commonsSites.window.x)
      expect(preview!.pressureRisePa).toBeGreaterThan(full?14000:1400)
      expect(preview!.pressureRisePa).toBeLessThan(full?25000:3500)
    }
    host.call('chill',[source.handle,amount])
  }
  step(1)
  expect(broken()).toBe(full)
  if(link){
    expect(g.frame.heatExhaust).toBeUndefined()
    expect(g.frame.heatLinks?.[0]?.joules).toBeGreaterThan(400000)
    expect(body(stone.handle.id).temperatureC!).toBeGreaterThan(stone.temperatureC!)
    expect(gauge()).toBeLessThan(150)
  }else{
    expect(g.frame.heatExhaust).toEqual([preview])
    expect(preview!.heatJ).toBeCloseTo(g.frame.matter!.extractedJ!+g.frame.matter!.coolingWorkJ!,3)
    if(full)expect(gauge()).toBeGreaterThan(15000)
    else expect(gauge()).toBeLessThan(3500)
  }
  step(48)
  expect(g.frame.heatExhaust).toBeUndefined()
  expect(broken()).toBe(full)
  expect(body(source.handle.id).burning).toBe(mode==='low')
},15000)

it('轻触清水摊开薄冰，在原处再施法只增厚中心，冷量按实际施法次数结算',async()=>{
  await start()
  const target=water(13,1)
  const patch=()=>[target.cell,target.cell-1,target.cell+1,target.cell-18,target.cell+18]
    .map(i=>g.frame.basins![2].cells[i].iceM)
  expect(patch()).toEqual([0,0,0,0,0])
  cast(target,0,{art:'cold'})
  step(48)
  const first=patch()
  for(const h of first){
    expect(h).toBeGreaterThan(.001)
    expect(h).toBeLessThan(.01)
  }
  expect(g.frame.matter!.coolingWorkJ).toBe(4096*16)
  cast(target,0,{art:'cold'})
  step(48)
  expect(patch()[0]).toBeGreaterThan(first[0]+.01)
  for(let i=1;i<5;i++)expect(patch()[i]).toBeCloseTo(first[i],4)
  expect(g.frame.matter!.coolingWorkJ).toBe(2*4096*16)
})

it.each([false,true])('同一片承重冰接触木柴后按温差融化，预先加热 %s',async hot=>{
  const {small}=await start({ice:true,hot})
  const patch=()=>g.frame.basins![2].cells.filter(c=>Math.abs(c.x+.88)<.28 && Math.abs(c.z-.05)<.28)
  const depth=()=>patch().reduce((n,c)=>n+c.iceM,0)
  const initial=depth()
  expect(patch().some(c=>c.loadN>0)).toBe(true)
  expect(body(small.id).burning).toBe(hot)
  let loss=0
  step(150,()=>{
    const contact=body(small.id).wetContact
    if(contact?.medium==='ice')loss+=contact.joules
  })
  expect(loss).toBeGreaterThan(0)
  if(hot)expect(initial-depth()).toBeGreaterThan(.006)
  else expect(initial-depth()).toBeLessThan(.001)
  expect(body(small.id).burning).toBe(false)
  expect(g.spent).toBe(0)
},15000)

it('御风把小捆送进渠中，真实入水和贴冰都能带走热量',async()=>{
  const {small}=await start()
  cast(small,0)
  step(57)
  const hit=contactAt(g.frame,small)!,target=contactAt(g.frame,water(12,4))!.mark
  const p=body(small.id).position
  const strength=skimStrength(hit,target,1)
  cast(small,strength,{art:'push',direction:vec3(target.x-p.x,0,target.z-p.z)})
  let exposure=1,wet=0
  step(330,()=>{
    const b=body(small.id)
    exposure=Math.min(exposure,b.airFraction??1)
    wet=Math.max(wet,b.displacedM3??0)
  })
  expect(exposure).toBeLessThan(.99)
  expect(wet).toBeGreaterThan(0)
  expect(wet).toBeLessThanOrEqual(body(small.id).massKg!/600)
  expect(body(small.id).burning).toBe(false)
  expect(body(small.id).temperatureC).toBeLessThan(200)
},15000)

it.each(['light','full','miss'])('扬水只在命中后降温，水量影响灭火结果 %s',async mode=>{
  const {small}=await start({outdoors:true})
  cast(small,.3)
  step(48)
  const miss=mode==='miss',full=mode==='full'
  const startCell=water(miss?13:14,3)
  const spray=miss?ref(g.frame.bodies.find(b=>b.role==='test'&&Math.abs(b.position.x-5.6)<.03)!):small
  const before=g.spent,frame=g.frame
  const liquid=contactAt(frame,startCell)!
  expect(liquid.surface).toBe('water')
  const shot=waterArc(frame,liquid,spray)!
  expect(g.world.previewShower!(shot.points)!.impact).toBeDefined()
  expect(g.frame).toBe(frame)
  expect(g.spent).toBe(before)
  cast(startCell,mode==='light'?0:1,{art:'push',spray,direction:vec3(1,0,0)})
  let cooling=0,kg=0
  step(140,f=>{
    const link=body(small.id).wetContact
    if(link?.medium==='spray')cooling+=link.joules
    kg=Math.max(kg,(f.water??[]).reduce((v,d)=>v+d.kg,0))
  })
  expect(kg).toBeGreaterThan(.5)
  expect(g.spent-before).toBe(mode==='light'?1:25)
  expect(cooling>0).toBe(!miss)
  const b=body(small.id)
  expect(b.burning).toBe(!full)
  if(miss)expect(b.temperatureC).toBeGreaterThan(380)
  else expect(b.temperatureC).toBeLessThan(full?200:350)
},20000)
