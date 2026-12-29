import RAPIER from '@dimforge/rapier3d-compat'
import {expect,it} from 'vitest'
import {vec3,type Vec3} from '../../src/contracts'
import {PROPERTIES} from '../../src/contracts/materials'
import {VillageClock} from '../../src/field/calendar'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {createFieldWorld,type FieldWorld} from '../../src/world'

// All applied impulses use the player-facing host. Each chart still owns
// its own Rapier solver. Only the traveller's publication barrier is shared.
function push(w:FieldWorld,j:Vec3){
  const body=w.frame.bodies[0],p=body.position,origin=vec3(p.x-1,1,p.z-1)
  const wand=w.openCast({id:33,origin,aim:p,ground:true,caster:()=>origin})
  try{wand.call('apply_impulse',[body.handle,j])}finally{wand.clearCast()}
}

interface Run {bend?:boolean;wet?:boolean;speed?:number;gap?:number;offset?:number;chase?:boolean}
async function encounter(reverse:boolean,{bend,wet,speed=12,gap=.158,offset=0,chase}:Run){
  const travel=new TravelWorlds(),worlds:FieldWorld[]=[],order=reverse?[1,0]:[0,1]
  const massKg=1.5,y=wet?1.35:1.8
  const p=[vec3(5-gap,y,.5),bend?vec3(-.5-offset,y,-5+gap):vec3(-5+gap,y,.5+offset)]
  const faces=bend?0:3
  try{
    for(const i of order)worlds[i]=await travel.visit('reach'+i,()=>createFieldWorld({
      obstacles:[],props:[{role:'test',shape:'Cube',size:.15,massKg,packing:'slats',position:p[i],
        heatJ:i?0:massKg*PROPERTIES.Wood.cp*10}],
      outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),pools:wet?
        [{x0:-5,x1:5,z0:-5,z1:5,temperatureC:20,levelM:1.25}]:[]},
    }))
    const [a,b]=worlds
    a.frontier!.link(1,faces,0,()=>b.frontier)
    b.frontier!.link(faces,1,0,()=>a.frontier)
    function step(){
      for(const i of order)worlds[i].step()
      for(const i of order)worlds[i].frontier!.publish()
    }
    step()
    const j=speed*massKg
    push(a,vec3(j,0,0))
    if(!chase)push(b,bend?vec3(0,0,-j):vec3(-j,0,0))
    const trace=[]
    let overlap=0
    for(let i=0;i<9;i++){
      step()
      const {sent,delivered,pending}=travel.transport(),energy=travel.balance()
      const left=a.frame.bodies,right=b.frame.bodies
      const bodies=[...left,...right]
      const heat=a.frame.matter!.impactJ+b.frame.matter!.impactJ
      expect(bodies.reduce((s,c)=>s+c.massKg!,pending.solidKg)).toBeCloseTo(3,8)
      expect(sent.contactJ).toBeCloseTo(delivered.contactJ,9)
      expect(sent.solids).toBe(delivered.solids+pending.solids)
      expect(pending.contactJ).toBe(0)
      expect(Math.abs(energy.thermalErrorJ)).toBeLessThan(.0001)
      expect(Math.abs(energy.mechanicalErrorJ)).toBeLessThan(wet?1.5:.001)
      // Two 125 t pools carry tens of GJ. Bound cancellation in the raw
      // inventory by its representable precision, separately from errors.
      const raw=energy.storedJ+energy.transitJ-energy.initialJ-energy.externalJ
      expect(Math.abs(raw-energy.errorJ)).toBeLessThan(4*Number.EPSILON*energy.initialJ)
      // Directly transform the far chart into the near one. Do not ask
      // the contact solver itself for the penetration we are testing.
      if(!bend)for(const u of left)for(const v of right){
        const A=new RAPIER.Cuboid(u.size,u.size,u.size),B=new RAPIER.Cuboid(v.size,v.size,v.size)
        const x={...v.position,x:10+v.position.x}
        const contact=A.contactShape(u.position,u.rotation,B,x,v.rotation,.001)
        if(contact)overlap=Math.max(overlap,-contact.distance)
      }
      trace.push({poses:worlds.map(w=>w.frame.bodies.map(o=>[o.position,o.velocity,o.rotation,o.temperatureC])),
        work:sent.contactJ,heat,shipped:sent.solids,n:bodies.length,inside:right.length,
        leader:right[0]?.velocity[bend?'z':'x'],follower:left[0]?.velocity.x})
    }
    expect(overlap).toBeLessThan(.0075)
    return trace
  }finally{travel.dispose()}
}

it.each([false,true])('跨区追撞，前箱受冲量让出落点，后箱继续随行，弯道 = %s',async bend=>{
  const run={bend,chase:true}
  const t=await encounter(false,run)
  expect(await encounter(true,run)).toEqual(t)
  const first=t[0],end=t.at(-1)!
  expect(first.leader).toBeGreaterThan(5)
  expect(first.follower).toBeLessThan(7)
  expect(first.heat).toBeGreaterThan(0)
  expect(first.work).toBeGreaterThan(50)
  expect(first.shipped).toBe(0)
  expect(end.inside).toBe(2)
  expect(end.leader).toBeGreaterThan(5)
  expect(end.shipped).toBe(1)
})

it.each([3,24,42])('半浸水木箱以 %s m/s 迎头相撞，含翻滚与破裂，不交换两岸',async speed=>{
  const run={speed,wet:true,gap:.38}
  const t=await encounter(false,run)
  expect(await encounter(true,run)).toEqual(t)
  expect(t.at(-1)!.shipped).toBe(0)
  expect(t.at(-1)!.n).toBe(speed===42?16:2)
  expect(t.at(-1)!.heat).toBeGreaterThan(0)
})

it('交错而过的箱子穿越同一边界，互不施加冲量',async()=>{
  const run={offset:.42}
  const t=await encounter(false,run)
  expect(await encounter(true,run)).toEqual(t)
  expect(t.at(-1)!.work).toBe(0)
  expect(t.at(-1)!.heat).toBe(0)
  expect(t.at(-1)!.shipped).toBe(2)
})

it('已经略过的静止岸也能在同一步接到相邻区域的撞击，玩家在第三处',async()=>{
  const travel=new TravelWorlds(),clock=new VillageClock(0,41)
  const sky={...clock.read(),wind:vec3(0,0,0),rain:0,snow:0}
  clock.read=()=>sky
  const build=(x:number,heatJ:number)=>createFieldWorld({obstacles:[],outdoors:{radius:5},
    props:[{role:'test',shape:'Cube',packing:'slats',massKg:1.5,size:.15,position:vec3(x,1,.5),heatJ}]})
  try{
    const receiver=await travel.visit('idle',()=>build(-4.842,0))
    const source=await travel.visit('hot',()=>build(4.842,1.5*PROPERTIES.Wood.cp*128))
    const active=await travel.visit('track',()=>createFieldWorld({obstacles:[],props:[]}))
    source.frontier!.link(1,3,0,()=>receiver.frontier)
    receiver.frontier!.link(3,1,0,()=>source.frontier)
    push(source,vec3(18,0,0))
    active.step()
    travel.advanceVillage(active,clock)
    expect(receiver.frame.tick).toBe(1)
    expect(source.frame.tick).toBe(1)
    expect(receiver.frame.bodies[0].velocity.x).toBeGreaterThan(5)
    const {sent,delivered}=travel.transport()
    expect(sent.contactJ).toBeGreaterThan(50)
    expect(sent.contactJ).toBe(delivered.contactJ)
    expect(Math.abs(travel.balance().errorJ)).toBeLessThan(.001)
  }finally{travel.dispose()}
})
