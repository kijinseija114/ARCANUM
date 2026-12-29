import {afterEach,beforeAll,expect,it} from 'vitest'
import {Vector3} from 'three'
import {assemble} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3,type Vec3} from '../../src/contracts'
import {ChaseCamera} from '../../src/field/camera'
import {commonsSites} from '../../src/field/commons'
import {spawnTraveller,walk,still} from '../../src/field/motion'
import {exposureAt} from '../../src/field/exposure'
import {contactAt,handlePoint,selectContact,type Contact} from '../../src/field/contact'
import {Expedition} from '../../src/field/expedition'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {millRun,shelf} from '../../src/field/millRun'
import {nearControl} from '../../src/field/hand'
import {canLink,packTouch,shove,skimStrength,sweptCells,type Art,type TouchBook} from '../../src/field/touchSpells'
import {createFieldWorld} from '../../src/world'

let book:TouchBook,g:Expedition
const tip=vec3(.47,1.63,5.6)
beforeAll(async()=>{
  book=await packTouch({build:async source=>assemble(compile(source),source)})
})
afterEach(()=>g?.dispose())
function step(n:number) {for(let i=0;i<n;i++)g.step()}
async function start(options=fieldOptions(chapters[freeIndex])) {
  const world=await createFieldWorld(options)
  g=new Expedition(world,freeIndex,[...book.values()],{pose:()=>tip,release(){},tick(){},reset(){}})
  step(50)
}
function hit(ref:Contact,art:Art,strength=0,path:Contact[]=[],end?:Contact,direction?:Vec3) {
  expect(g.touch(book,{ref,art,strength,path,end,direction})).toBe(true)
  step(36)
  expect(g.health,g.notice?.message).toBe(100)
}
const cell=(x:number,z:number):Contact=>({kind:'basin',id:2,cell:x+18*z})
function pointAt(pos:Vec3) {
  const cam=new ChaseCamera()
  cam.pitch=.42;cam.distance=5.4;cam.area=g.area
  cam.update(0,g.actor.position,g.frame,false,true)
  const p=new Vector3().copy(pos).project(cam.camera)
  return selectContact(cam.camera,p,g.frame,g.area,g.actor.position,18)
}
const refBody=(x:number,z:number):Contact=>{
  const b=g.frame.bodies.find(b=>Math.abs(b.position.x-x)<.05 && Math.abs(b.position.z-z)<.05)!
  return {kind:'body',id:b.handle.id,generation:b.handle.generation}
}

it('从相机射线选自由水、薄冰、浮油、真实闸轮与铰链，开门后的洞不会截获木箱',async()=>{
  await start()
  for(const ref of [cell(2,4),cell(13,5),cell(15,1),{kind:'gate',id:3} as const]) {
    const hit=contactAt(g.frame,ref)!
    expect(pointAt(hit.mark)?.ref).toEqual(ref)
  }
  const door=g.frame.panels!.findIndex(p=>p.part==='door')
  const ref={kind:'panel',id:door} as const
  expect(pointAt(handlePoint(g.frame.panels![door]))?.ref).toEqual(ref)
  const box=refBody(3.25,-4.34)
  const p={...contactAt(g.frame,box)!.point,x:3.53}
  expect(pointAt(p)?.ref).toEqual(box)
  hit(ref,'heat')
  expect(g.frame.panels![door].open).toBe(false)
  expect(pointAt(p)?.ref).toEqual(ref)
  const spent=g.spent
  hit(box,'heat',1)
  expect(g.spent).toBe(spent)
  expect(contactAt(g.frame,box)!.burning).toBe(false)
})

it('近身优先眼前的实物，远离器械、门窗破损时不接管操作',async()=>{
  await start()
  expect(nearControl(g.frame,g.actor.position,0)).toBeUndefined()
  expect(nearControl(g.frame,vec3(0,0,2.5),0)).toEqual({kind:'berth',id:shelf.channel})
  expect(nearControl(g.frame,vec3(0,0,2.5),Math.PI)).toBeUndefined()
  const gate=contactAt(g.frame,{kind:'gate',id:3})!
  expect(nearControl(g.frame,gate.mark,0)).toEqual(gate.ref)
  const door=g.frame.panels!.find(p=>p.part==='door')!
  const at=handlePoint(door)
  expect(nearControl({...g.frame,panels:[door]},at,0)).toEqual({kind:'panel',id:0})
  expect(nearControl({...g.frame,panels:[{...door,broken:true}]},at,0)).toBeUndefined()
})

it.each([false,true])('岸灯跟随实物浮标，不检查施法顺序，先化冰 %s',async thaw=>{
  await start()
  const run=()=>millRun(g.frame)!
  const original=run()
  expect(original.rime).toBeCloseTo(1,3)
  expect(original.arrived).toBe(false)
  const ice=cell(shelf.column,shelf.row)
  const berth=contactAt(g.frame,{kind:'berth',id:shelf.channel})!
  expect(g.touch(book,{ref:berth.ref,art:'heat',strength:1,path:[]})).toBe(false)
  expect(g.spent).toBe(0)
  if(thaw) {
    hit(ice,'heat')
    expect(run().rime).toBe(0)
    expect(run().afloat).toBe(true)
    expect(run().arrived).toBe(false)
    expect(contactAt(g.frame,ice)?.surface).toBe('water')
  }
  const {x,z}=run().box.position
  const box=refBody(x,z),from=contactAt(g.frame,box)!
  const cost=g.spent
  const to=berth.point
  hit(box,'push',skimStrength(from,to,.5),[],undefined,vec3(to.x-x,0,to.z-z))
  step(66)
  expect(g.spent-cost).toBeLessThan(10)
  expect(run().arrived).toBe(true)
  expect(run().box.handle).toEqual(original.box.handle)
  expect(g.waterEntry).toBeUndefined()
  expect(run().distance).toBeLessThan(original.distance)
  expect(run().rime).toBe(0)
  expect(g.frame.basins![shelf.channel].cells.some(c=>c.oilBurning)).toBe(false)
  // Pulling the same object away extinguishes the lamp. No latched win.
  hit(box,'push',.6,[],undefined,vec3(-1,0,0))
  step(38)
  expect(run().arrived).toBe(false)
})

it('走近时体重能压裂托冰，脚入水后箱子仍能借风靠岸',async()=>{
  await start()
  const run=()=>millRun(g.frame)!
  expect(run().rime).toBeGreaterThan(0)
  expect(g.waterEntry).toBeUndefined()
  for(let i=0;i<73;i++)g.step({right:0,forward:1,run:false})
  const entry=g.waterEntry!
  expect(entry.point.y).toBeCloseTo(g.frame.basins![shelf.channel].meanLevel,2)
  expect(g.frame.basins![shelf.channel].iceBreaks).toBeGreaterThan(0)
  step(40)
  expect(g.waterEntry).toBe(entry)
  expect(g.spent).toBe(0)
  expect(run().rime).toBe(0)
  expect(run().afloat).toBe(true)
  const {x,z}=run().box.position,box=refBody(x,z)
  const to=contactAt(g.frame,{kind:'berth',id:shelf.channel})!.point
  hit(box,'push',skimStrength(contactAt(g.frame,box)!,to,.5),[],undefined,vec3(to.x-x,0,to.z-z))
  step(96)
  expect(run().arrived).toBe(true)
  expect(g.spent).toBe(4)
})

it('横划水面时跨帧补齐命中列，法力按路径分摊，远处的水不变相',async()=>{
  await start()
  const a=cell(16,0),b=cell(16,9)
  const line=sweptCells(g.frame,{ref:a,art:'cold',path:[b],strength:1})
  expect(line.length).toBeGreaterThanOrEqual(10)
  hit(a,'cold',1,[b])
  expect(g.spent).toBe(32768)
  const w=g.frame.basins![2]
  for(let j=0;j<=9;j++) expect(w.cells[16+j*18].iceM).toBeGreaterThan(.002)
  expect(w.cells[11+9*18].iceM).toBe(0)
  expect(g.frame.matter!.coolingWorkJ).toBe(32768*16)
  hit(cell(16,5),'heat',1)
  expect(g.frame.basins![2].cells[16+5*18].iceM).toBe(0)
})

it('给一块浮油升温，燃烧消耗油和氧气。向水面施加冲量会使玩家后退',async()=>{
  await start()
  const oil=cell(13,5)
  expect(contactAt(g.frame,oil)!.surface).toBe('oil')
  hit(oil,'heat')
  expect(g.frame.matter!.fuelBurnedKg).toBeGreaterThan(0)
  expect(g.frame.matter!.oxygenUsedKg).toBeGreaterThan(0)
  expect(g.frame.basins![2].cells.some(c=>c.oilBurning)).toBe(true)
  const x=g.actor.position.x
  hit(cell(15,2),'push',1,[],undefined,vec3(1,0,0))
  expect(g.actor.position.x).toBeLessThan(x)
  expect(g.frame.basins![2].cells.some(c=>(c.velocity?.x??0)>.01)).toBe(true)
})

it('靠近油火后停留才会受伤，远离和遮挡会阻断热辐射',async()=>{
  await start()
  hit(cell(13,5),'heat')
  const bank=vec3(.91,0,1.34)
  expect(g.exposure.heat).toBe(0)
  expect(exposureAt(g.frame,bank,()=>false).heat).toBe(0)
  g.actor.position=bank
  step(6)
  expect(g.exposure.heat).toBeGreaterThan(.1)
  expect(g.health).toBe(100)
  step(62)
  expect(g.health).toBeLessThan(100)
  const left=g.health
  g.actor.position=vec3(0,0,6)
  step(20)
  expect(g.exposure.heat).toBe(0)
  expect(g.health).toBe(left)
})

it('石地和融水上的停步距离比冰面短，摩擦只来自仍在承重的冰层',async()=>{
  await start()
  const slide=(x:number,z:number)=>{
    const actor=spawnTraveller(x,z)
    actor.position.y=g.area.height(x,z)
    actor.moveX=1.24
    for(let i=0;i<20;i++) walk(actor,still,0,undefined,[],4,g.area)
    return actor.position.x-x
  }
  const dry=slide(-1,4),ice=slide(-1,.65)
  expect(ice).toBeGreaterThan(dry*5)
  const ref=cell(3,5)
  hit(ref,'heat',1)
  const point=contactAt(g.frame,ref)!
  expect(point.surface).toBe('water')
  expect(g.area.traction?.(point.point.x,point.point.z)).toBeUndefined()
  expect(slide(point.point.x,point.point.z)).toBeCloseTo(dry,5)
})

it('点柴后气流不能把柴捆吹进门缝，门合上后玻璃受载，开窗真正卸压',async()=>{
  await start()
  const wood=refBody(3.25,-4.34)
  const index=(part:'door'|'window')=>g.frame.panels!.findIndex(p=>p.part===part)
  const door={kind:'panel',id:index('door')} as const,window={kind:'panel',id:index('window')} as const
  const pane=()=>g.frame.panels![window.id]
  const pressure=()=>Math.max(...g.frame.air!.map(a=>a.pressurePa))-101325
  hit(wood,'heat',1)
  step(115)
  expect(contactAt(g.frame,wood)?.point.z).toBeLessThan(-4.1)
  expect(g.world.canSwing!(g.frame.panels![door.id].center)).toBe(true)
  hit(door,'heat')
  expect(g.frame.panels![door.id].open).toBe(false)
  step(47)
  const trapped=pressure(),loaded=pane().stressPa
  expect(trapped).toBeGreaterThan(540)
  expect(loaded/pane().ratingPa!).toBeGreaterThan(.3)
  expect(g.frame.air!.some(a=>a.sealed && a.smokeKg!>0)).toBe(true)
  hit(window,'cold')
  expect(pane().open).toBe(true)
  expect(g.frame.jets?.length).toBeGreaterThan(0)
  expect(pane().stressPa).toBeLessThan(loaded*.3)
  expect(pressure()).toBeLessThan(trapped*.55)
},15000)

it('在开门处向里送风，关门截断持续施法及后续扣费',async()=>{
  await start()
  const id=g.frame.panels!.findIndex(p=>p.part==='door' && p.open)
  expect(g.touch(book,{ref:{kind:'vent',id},art:'push',direction:vec3(0,0,-1),path:[],strength:.72})).toBe(true)
  step(15)
  expect(g.frame.matter!.draftJ).toBeGreaterThan(0)
  expect(g.actor.position.z).toBeGreaterThan(6)
  const cost=g.spent
  const door=g.frame.panels![id]
  const h=g.world.openCast({id:921,origin:tip,aim:door.center,ground:false,caster:()=>tip})
  h.call('set_open',[door.center,false])
  step(26)
  expect(g.spent).toBe(cost)
  expect(g.frame.panels![id].open).toBe(false)
  expect(g.health).toBe(100)
  h.clearCast()
})

it('门内有人时点门不会扣法力或夹住人，离开后才能关上',async()=>{
  await start()
  const id=g.frame.panels!.findIndex(p=>p.part==='door')
  const door=g.frame.panels![id]
  g.actor.position=vec3(door.center.x,0,door.center.z)
  step(3)
  const ref:Contact={kind:'panel',id}
  expect(g.touch(book,{ref,art:'push',strength:0,path:[]})).toBe(false)
  step(25)
  expect(g.spent).toBe(0)
  expect(g.frame.panels![id].open).toBe(true)
  g.actor.position=vec3(door.center.x,0,door.center.z+1)
  step(2)
  hit(ref,'push')
  expect(g.frame.panels![id].open).toBe(false)
})

it.each([0,1])('点按动态容器 %s 开合壶口，划动施加经过转动惯量和能量上限检查的角冲量',async id=>{
  await start()
  const initial=g.frame.vessels![id]
  const ref=():Contact=>{
    const v=g.frame.vessels![id]
    const cell=v.cells.findIndex(c=>c.fraction<.98 && c.pocket!==undefined)
    return {kind:'vessel',id,cell,layer:'gas'}
  }
  hit(ref(),'push')
  expect(g.frame.vessels![id].lid).toBe(initial.lid?0:1)
  if(initial.lid) hit(ref(),'push')
  expect(g.frame.vessels![id].lid).toBe(1)
  const startCost=g.spent
  // The long double-necked vessel has a much narrower front edge. A
  // sideways shove may only rock it and settle before the gesture ends.
  const direction=id===0?vec3(1,0,0):vec3(0,0,1)
  expect(g.touch(book,{ref:ref(),art:'push',strength:1,path:[],direction})).toBe(true)
  let roll=0
  for(let i=0;i<55;i++) {
    step(1)
    const q=g.frame.vessels![id].rotation
    roll=Math.max(roll,Math.hypot(q.x,q.z))
  }
  expect(g.spent-startCost).toBe(4)
  const work=g.frame.matter!.tippingJ!
  expect(work).toBeGreaterThan(0)
  expect(work).toBeLessThanOrEqual(64)
  expect(roll).toBeGreaterThan(.1)
  expect(g.health).toBe(100)
})

it.each([false,true])('双端导热不生产热量，推移作用于选中的实体，先选冷端 %s',async reverse=>{
  await start()
  const box=refBody(4.5,-.5),stone=refBody(5.6,-1.8)
  hit(box,'heat',1)
  const hot=contactAt(g.frame,box)!.temperature!
  expect(hot).toBeGreaterThan(280)
  const heated=g.frame.matter!.heatingJ
  hit(reverse?stone:box,'cold',1,[],reverse?box:stone)
  expect(g.frame.matter!.transferJ).toBeGreaterThan(100000)
  expect(contactAt(g.frame,box)!.temperature!).toBeLessThan(hot)
  expect(contactAt(g.frame,stone)!.temperature!).toBeGreaterThan(40)
  expect(g.frame.matter!.heatingJ).toBe(heated)
  const x=contactAt(g.frame,stone)!.point.x
  hit(stone,'push',.6,[],undefined,vec3(1,0,0))
  expect(contactAt(g.frame,stone)!.point.x).toBeGreaterThan(x+.24)
})

it('炉石在晴天风中自然冷却四十秒，仍是同一块完整的热石',async()=>{
  const {x,z}=commonsSites.hearth
  const props=fieldOptions(chapters[freeIndex]).props.filter(b=>b.shape==='Stone' && b.position.x===x && b.position.z===z)
  await start({props,obstacles:[]})
  const ref=refBody(x,z)
  const temperature=contactAt(g.frame,ref)!.temperature!
  g.world.setWind?.(vec3(.55,0,.18))
  step(2400)
  const stone=contactAt(g.frame,ref)!
  expect(stone.prop?.fragment).toBe(false)
  expect(stone.prop?.integrity).toBe(1)
  expect(stone.temperature).toBeLessThan(temperature)
  expect(stone.temperature).toBeGreaterThan(300)
  expect(g.spent).toBe(0)
})

it('法力耗尽时预览与松手判定一致，恢复后同一落点重新可用',async()=>{
  await start()
  const ref=cell(15,1)
  hit(ref,'cold',1)
  hit(ref,'cold',1)
  const spent=g.spent
  const next={ref,art:'cold' as const,strength:0,path:[]}
  expect(g.available).toBe(0)
  expect(g.touchUnderfunded(book,next)).toBe(true)
  expect(g.touch(book,next)).toBe(false)
  expect(g.spent).toBe(spent)
  step(145)
  expect(g.touchUnderfunded(book,next)).toBe(false)
  hit(ref,'cold')
  expect(g.spent).toBeGreaterThan(spent)
})

it('御风能把热石送过渠沿点燃油膜，预览不移动物体，不扣法力也不凭空添热',async()=>{
  await start()
  const ref=refBody(2.24,-1.37),hit=contactAt(g.frame,ref)!
  const direction=vec3(-1.34,0,2.02),before=g.frame
  const arc=(strength:number)=>g.world.previewFlight!(hit.prop!.handle,shove(hit,g.actor.position,strength,direction))!
  expect(arc(.22).impact!.z).toBeLessThan(-.5)
  const target=contactAt(g.frame,cell(13,5))!.mark
  const power=skimStrength(hit,target,1)
  expect(power).toBeGreaterThan(.48)
  expect(power).toBeLessThan(.56)
  expect(skimStrength(hit,target,.16)).toBe(.16)
  const pass=arc(power)
  expect(pass).toEqual(arc(power))
  expect(pass.impact!.y).toBeCloseTo(target.y,2)
  expect(pass.impact!.z).toBeGreaterThan(.3)
  expect(pass.impact!.z).toBeLessThan(.8)
  expect(arc(.72).impact!.z).toBeGreaterThan(2)
  expect(g.frame).toBe(before)
  expect(g.spent).toBe(0)
  expect(g.touch(book,{ref,art:'push',strength:power,direction,path:[]})).toBe(true)
  step(12)
  expect(g.frame.basins![2].cells.some(c=>c.oilBurning)).toBe(false)
  step(44)
  expect(g.frame.basins![2].cells.some(c=>c.oilBurning)).toBe(true)
  expect(g.spent).toBeLessThan(10)
  expect(g.frame.matter!.heatingJ).toBe(0)
  expect(g.frame.matter!.transferJ).toBe(0)
  expect(g.frame.matter!.fuelBurnedKg).toBeGreaterThan(.001)
  expect(Math.abs(g.frame.energy!.thermalErrorJ)).toBeLessThan(.00001)
})

it.each([false,true])('引炉石余热点油后融冰，石头失热破裂，转移不计作注热或制冷，先选油和冰 %s',async reverse=>{
  await start()
  const stone=refBody(2.24,-1.37),ice=cell(5,5),oil=cell(13,5)
  const before=contactAt(g.frame,stone)!.temperature!
  expect(before).toBeGreaterThan(500)
  expect(contactAt(g.frame,ice)!.surface).toBe('ice')
  hit(reverse?oil:stone,'heat',.4,[],reverse?stone:oil)
  const moved=g.frame.matter!.transferJ
  expect(moved).toBeGreaterThan(1000)
  expect(g.frame.matter!.fuelBurnedKg).toBeGreaterThan(0)
  expect(contactAt(g.frame,stone)!.temperature!).toBeLessThan(before)
  hit(reverse?ice:stone,'cold',.55,[],reverse?stone:ice)
  expect(contactAt(g.frame,ice)!.surface).toBe('water')
  expect(g.frame.matter!.transferJ).toBeGreaterThan(moved+200000)
  expect(contactAt(g.frame,stone)!.prop!.fragment).toBe(true)
  expect(g.frame.matter!.heatingJ).toBe(0)
  expect(g.frame.matter!.coolingWorkJ??0).toBe(0)
  expect(Math.abs(g.frame.energy!.thermalErrorJ)).toBeLessThan(.02)
})

it('反过来先给冰层大量放热，碎块落到渠沿以下后就无法隔岸向油膜传热',async()=>{
  await start()
  const stone=refBody(2.24,-1.37),ice=cell(5,5),oil=cell(13,5)
  const reachesOil=()=>canLink(contactAt(g.frame,stone)!,contactAt(g.frame,oil)!,
    g.actor.position,tip,g.stats.reach,g.area,(a,b)=>g.world.canTouch!(a,b))
  expect(reachesOil()).toBe(true)
  hit(stone,'heat',.4,[],ice)
  const moved=g.frame.matter!.transferJ,spent=g.spent
  expect(moved).toBeGreaterThan(200000)
  expect(contactAt(g.frame,stone)!.prop!.fragment).toBe(true)
  expect(reachesOil()).toBe(false)
  hit(stone,'heat',.8,[],oil)
  expect(g.frame.matter!.transferJ).toBe(moved)
  expect(g.spent).toBe(spent)
  expect(g.frame.matter!.fuelBurnedKg??0).toBe(0)
})

it('用手势给壶内表层注热再抽走支架，跨越坡岸的火油能融冰',async()=>{
  await start()
  const v=g.frame.vessels![0]
  const index=v.cells.findIndex(c=>(c.oilFraction??0)>.05)
  const oil={kind:'vessel',id:0,cell:index,layer:'oil'} as const
  expect(contactAt(g.frame,oil)!.surface).toBe('oil')
  hit(oil,'heat',1)
  expect(g.frame.vessels![0].cells.some(c=>(c.oilTemperatureC??0)>100)).toBe(true)
  const latch=g.frame.panels!.findIndex(p=>p.part==='window' && p.half.y<.01 && p.center.x< -3)
  hit({kind:'panel',id:latch},'heat')
  expect(g.frame.panels![latch].open).toBe(true)
  let melted=false,burned=false
  for(let i=0;i<156;i++) {
    step(1)
    burned ||= g.frame.basins![0].cells.some(c=>c.oilBurning)
    melted ||= g.frame.basins![0].cells.some(c=>c.iceM<.001)
  }
  expect(burned).toBe(true)
  expect(melted).toBe(true)
})
