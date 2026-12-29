import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {VillageClock} from '../../src/field/calendar'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {createFieldWorld} from '../../src/world'

// A body starts partly or fully immersed, so both the first inventory
// and the transit tick must include the displaced liquid's potential.
interface Waves {
  reverse?:boolean
  east?:number
  west?:number
  resetEast?:boolean
}

async function cross(shape:'Stone'|'Cube',level:number,{reverse,east,west,resetEast}:Waves={}){
  const travel=new TravelWorlds(),clock=new VillageClock(0,41)
  const sky={...clock.read(),wind:vec3(0,0,0),rain:0,snow:0}
  clock.read=()=>sky
  const stone=shape==='Stone',kg=stone?26:8
  const pool=(x0:number,x1:number,levelM:number)=>({x0,x1,z0:-4,z1:4,levelM,temperatureC:20})
  const make=(left:boolean)=>createFieldWorld({
    props:left?[{role:'test',shape,massKg:kg,size:.15,packing:stone?undefined:'slats',
      position:vec3(4.91,stone?.62:.97,.5)}]:[],
    obstacles:[],outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),
      pools:left
        ? [pool(4,5,1),pool(0,4,west??1)]
        : [pool(-5,-4,level),pool(-4,0,east??level)]},
  })
  try{
    const a=await travel.visit('west',()=>make(true))
    let b=await travel.visit('east',()=>make(false))
    const connect=()=>{
      a.frontier!.link(1,3,0,()=>b.frontier)
      b.frontier!.link(3,1,0,()=>a.frontier)
      a.frontier!.publish()
      b.frontier!.publish()
    }
    connect()
    const steps=[]
    for(let i=0;i<6;i++){
      if(i===1){
        const body=a.frame.bodies[0],p=body.position,origin=vec3(p.x-1,p.y,p.z)
        const wand=a.openCast({id:33,origin,aim:p,ground:true,caster:()=>origin})
        try{wand.call('apply_impulse',[body.handle,vec3(2.2*kg,0,0)])}finally{wand.clearCast()}
      }
      if(i===4&&resetEast){
        b=await travel.visit('east',()=>make(false),true)
        connect()
      }
      const active=reverse?b:a
      active.step()
      travel.advanceVillage(active,clock)
      const {sent,delivered,pending}=travel.transport(),book=travel.balance()
      const left=a.frame.bodies[0],right=b.frame.bodies[0]
      expect(a.frame.bodies.length+b.frame.bodies.length+pending.solids).toBe(1)
      expect(sent.pressureJ).toBe(delivered.pressureJ)
      expect(pending.pressureJ).toBe(0)
      expect(sent.solidKg).toBeCloseTo(delivered.solidKg+pending.solidKg,9)
      expect(sent.solidFuelJ).toBeCloseTo(delivered.solidFuelJ+pending.solidFuelJ,6)
      expect(sent.solidHeadJ).toBeCloseTo(delivered.solidHeadJ+pending.solidHeadJ,9)
      expect(sent.solidMechanicalJ).toBeCloseTo(delivered.solidMechanicalJ+pending.solidMechanicalJ,9)
      expect(Math.abs(book.thermalErrorJ)).toBeLessThan(.00001)
      expect(Math.abs(book.mechanicalErrorJ)).toBeLessThan(stone?.04:.18)
      // The raw inventory is tens of GJ. Its last representable bit
      // is several microjoules. The delta ledger keeps more precision.
      const raw=book.storedJ+book.transitJ+book.resetJ-book.initialJ-book.externalJ
      expect(Math.abs(raw-book.errorJ)).toBeLessThan(4*Number.EPSILON*book.initialJ)
      steps.push({position:(right??left)?.position,velocity:(right??left)?.velocity,
        inFlight:pending.solidHeadJ,work:pending.solidMechanicalJ,arrived:delivered.solidKg,
        water:pending.waterKg,head:delivered.solidHeadJ,sent:sent.solids,side:left?'west':right?'east':'queue',
        fuel:pending.solidFuelJ,displaced:(right??left)?.displacedM3,pressure:sent.pressureJ,
        westError:a.frame.energy!.mechanicalErrorJ,eastError:b.frame.energy!.mechanicalErrorJ})
    }
    return steps
  }finally{travel.dispose()}
}

it('水下过界先带走排水势能，接收侧水位越高，剩余的法向速度越小',async()=>{
  const down=await cross('Stone',.8),flat=await cross('Stone',1),up=await cross('Stone',1.08)
  for(const log of [down,flat,up]){
    const transit=log.find(s=>s.inFlight>0)!
    expect(transit.inFlight).toBeGreaterThan(50)
    expect(transit.work).toBeGreaterThan(transit.inFlight)
    expect(transit.arrived).toBe(0)
    expect(log[4].head).toBe(transit.inFlight)
    expect(log[4].arrived).toBe(26)
  }
  expect(down[4].velocity!.x).toBeGreaterThan(flat[4].velocity!.x+.2)
  expect(up[4].velocity!.x).toBeLessThan(flat[4].velocity!.x-.1)
})

it('水面刚好挡住来箱时，玩家站在哪边都不改变通行和入水结果',async()=>{
  for(const level of [1,1.062,1.064,1.08]){
    const forward=await cross('Cube',level)
    expect(await cross('Cube',level,{reverse:true})).toEqual(forward)
    if(level===1){
      expect(forward[3].inFlight).toBeGreaterThan(5)
      expect(forward[4].arrived).toBe(8)
    }else{
      expect(forward.every(s=>!s.arrived&&!s.inFlight)).toBe(true)
      expect(forward[4].position!.x).toBeLessThan(5)
    }
  }
})

it('交接中涨水，弱浪减速，迎头强浪把木箱推回原岸，燃料和排水功只随同一只箱子走',async()=>{
  // Both charts publish a metre of water at the seam. During flight the
  // next column to the east spills onto the reserved landing at 15 Hz.
  const soft=await cross('Cube',1,{east:1.4})
  expect(soft[3].side).toBe('queue')
  expect(soft[4].side).toBe('east')
  expect(soft[4].velocity!.x).toBeGreaterThan(0)
  expect(soft[4].sent).toBe(1)
  for(const bore of [1.55,3]){
    const log=await cross('Cube',1,{east:bore})
    expect(await cross('Cube',1,{east:bore,reverse:true})).toEqual(log)
    const [out,back,land]=log.slice(3)
    expect(out.side).toBe('queue')
    expect(back.side).toBe('queue')
    expect(out.fuel).toBeGreaterThan(0)
    expect(back.fuel).toBe(out.fuel)
    expect(back.work).toBe(out.work)
    expect(back.inFlight).toBe(out.inFlight)
    expect(land.sent).toBe(2)
    expect(land.side).toBe('west')
    expect(land.inFlight).toBe(0)
    expect(land.displaced).toBeGreaterThan(0)
    expect(land.velocity!.x).toBeLessThan(-1)
    expect(land.pressure).toBe(0)
  }
})

it('两边同时涨水，水头对冲的可用功托起夹在交界的木箱，两岸分别结清压力功',async()=>{
  let last=0
  for(const level of [1.55,1.8,3]){
    const log=await cross('Cube',1,{east:level,west:level})
    expect(await cross('Cube',1,{east:level,west:level,reverse:true})).toEqual(log)
    const [before,land,next]=log.slice(3)
    expect(before.side).toBe('queue')
    expect(before.pressure).toBe(0)
    expect(land.side).toBe('east')
    expect(land.sent).toBe(1)
    expect(land.inFlight).toBe(0)
    expect(land.displaced).toBeGreaterThan(.01)
    expect(land.pressure).toBeGreaterThan(last)
    expect(next.pressure).toBe(land.pressure)
    last=land.pressure
    for(const s of log){
      expect(Math.abs(s.westError)).toBeLessThan(.02)
      expect(Math.abs(s.eastError)).toBeLessThan(.02)
    }
  }
  expect(last).toBeGreaterThan(35)
})

it('两股来水已碰头时重开接收地，货物仍到达，旧水流尚未做的功不转移',async()=>{
  const waves={east:1.8,west:1.8,resetEast:true}
  const steps=await cross('Cube',1,waves)
  expect(await cross('Cube',1,{...waves,reverse:true})).toEqual(steps)
  expect(steps[3].side).toBe('queue')
  expect(steps[4].side).toBe('east')
  expect(steps[4].pressure).toBe(0)
  expect(steps[4].arrived).toBe(8)
  expect(steps[5].arrived).toBe(8)
})
