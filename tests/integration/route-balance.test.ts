import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {VillageClock} from '../../src/field/calendar'
import {createFieldWorld} from '../../src/world'

const p=vec3(4.84,1.4,.5)
const fresh=(blocked=false,radius=5)=>createFieldWorld({
  props:[],obstacles:blocked?[{x:-.5,z:-4.92,halfX:1,halfZ:.03,height:2}]:[],outdoors:{radius}
})
const cargo=()=>createFieldWorld({props:[{role:'test',shape:'Cube',packing:'slats',massKg:1.42,
  size:.135,heatJ:1015000,position:p}],obstacles:[],outdoors:{radius:5}})

it.each([.21,1.5])('水流停下后离开，原岸仍会结清待用冲刷功再休眠，脉冲 %s m/s',async speed=>{
  const travel=new TravelWorlds(),clock=new VillageClock(0,42)
  const sky={...clock.read(),wind:vec3(0,0,0),rain:0,snow:0}
  clock.read=()=>sky
  try{
    const bank=await travel.visit('upstream',()=>createFieldWorld({
      props:[],obstacles:[],elevation:new Float32Array(181**2),
      outdoors:{radius:6,soil:'loam',pools:[{x0:0,x1:1,z0:0,z1:1,levelM:.34,temperatureC:20}]}
    }))
    const active=await travel.visit('other',fresh)
    const {grid,current}=bank.frontier!
    const i=grid.at(.5,.5)
    // Apply a single shear pulse in an isolated pool, then stop it.
    // There is no residual flow or neighbouring delivery to wake it.
    grid.sillX.fill(Infinity)
    grid.sillZ.fill(Infinity)
    // The weaker toe vortex cannot erode loam. The stronger one
    // spends the full reserve on dislodging and raising sediment.
    current!.x[i]=speed
    const advance=(world:typeof bank)=>{
      world.step()
      travel.advanceVillage(world,clock)
    }
    for(let k=0;k<4;k++)advance(bank)
    current!.x[i]=0
    for(let k=0;k<4;k++)advance(bank)
    const shore=bank.frame.outdoors!
    expect(shore.runoff.every(q=>Math.abs(q.vx)+Math.abs(q.vz)<.001)).toBe(true)
    const pending=shore.erosionWork!
    expect(pending.heldJ).toBeGreaterThan(0)
    const heat=bank.frame.matter!.riverHeatJ??0
    for(let k=0;k<4;k++)advance(active)
    const paid=bank.frame.outdoors!.erosionWork!
    expect(paid.heldJ).toBe(0)
    expect(paid.spentJ).toBeCloseTo(speed>1?pending.heldJ:0,9)
    expect(paid.releasedJ).toBeCloseTo(speed>1?0:pending.heldJ,9)
    expect(bank.frame.matter!.riverHeatJ!-heat).toBeCloseTo(paid.releasedJ,7)
    expect(bank.frame.tick).toBe(12)
    for(let k=0;k<8;k++)advance(active)
    expect(bank.frame.tick).toBe(12)
  }finally{travel.dispose()}
})

function verify(travel:TravelWorlds){
  const {sent,pending,delivered,discarded}=travel.transport()
  for(const key of Object.keys(sent) as (keyof typeof sent)[])
    expect(sent[key]).toBeCloseTo(pending[key]+delivered[key]+discarded[key],7)
  const b=travel.balance()
  expect(b.unmeasured).toBe(0)
  expect(Object.values(b.losses).reduce((a,v)=>a+v,0)).toBeCloseTo(b.dissipatedJ,8)
  expect(b.storedJ+b.transitJ+b.resetJ-b.initialJ-b.externalJ).toBeCloseTo(b.errorJ,6)
  expect(Math.abs(b.thermalErrorJ)).toBeLessThan(.001)
  expect(Math.abs(b.mechanicalErrorJ)).toBeLessThan(.01)
  return {...b,sent,pending,delivered,discarded}
}

it.each(['source','receiver','in-place','wall','resize','after'] as const)(
  '转弯中的燃烧木箱和烟气在重开前后只算一次，重开 %s',async kind=>{
    const travel=new TravelWorlds(),clock=new VillageClock(1000,41)
    try{
      let a=await travel.visit('a',cargo)
      let b=await travel.visit('b',fresh)
      a.frontier!.link(1,0,0,()=>b.frontier)
      b.frontier!.link(0,1,0,()=>a.frontier)
      const step=()=>{
        a.step()
        travel.advanceVillage(a,clock)
        return verify(travel)
      }
      step()
      const origin=vec3(3,1,.5)
      const wand=a.openCast({id:33,origin,aim:p,ground:true,caster:()=>origin})
      wand.call('apply_impulse',[a.frame.bodies[0].handle,vec3(5.2,.3,0)])
      wand.clearCast()
      let flight=step()
      for(let t=0;t<8&&!flight.pending.solids;t++)flight=step()
      expect(flight.pending.solids).toBe(1)
      expect(flight.transitInternalJ).toBeGreaterThan(1e7)
      expect(flight.transitMechanicalJ).toBeGreaterThan(25)
      const blocked=kind==='wall'||kind==='resize'
      if(kind==='source')a=await travel.visit('a',fresh,true)
      else if(kind==='in-place')b.reset()
      else if(kind==='after')step()
      else b=await travel.visit('b',()=>fresh(kind==='wall',kind==='resize'?7:5),true)
      const restart=verify(travel)
      if(kind!=='after'){
        expect(restart.resets).toBe(1)
        expect(restart.pending.solids).toBe(+!blocked)
        expect(restart.discarded.solids).toBe(+blocked)
        expect(restart.transitJ+restart.discardedJ).toBeCloseTo(flight.transitJ,5)
      }
      // Select the receiving side before executing the next tick.
      b.step()
      travel.advanceVillage(b,clock)
      const landed=verify(travel)
      expect(landed.pending.solids).toBe(0)
      expect(landed.delivered.solids).toBe(+!blocked)
      expect(landed.sent.solids).toBe(1)
      if(!blocked){
        expect(b.frame.bodies[0]).toMatchObject({massKg:1.42,burning:true})
        expect(b.frame.bodies[0].velocity.z).toBeGreaterThan(3)
      }else{
        expect(b.frame.bodies).toHaveLength(0)
        expect(landed.discardedJ).toBeGreaterThan(1e7)
      }
      if(kind==='after'){
        b.reset()
        const old=verify(travel)
        expect(old.resets).toBe(1)
        expect(old.resetJ).toBeGreaterThan(1e7)
        expect(old.delivered.solids).toBe(1)
        expect(old.discardedJ).toBe(0)
        expect(b.frame.bodies).toHaveLength(0)
      }
    }finally{travel.dispose()}
  })

it('同一地址在异步装载期间已被唤醒时保留先到的场景',async()=>{
  const travel=new TravelWorlds()
  try{
    const first=await cargo(),spare=await fresh()
    let open!:(w:typeof first)=>void
    const slow=travel.visit('bank',()=>new Promise(resolve=>{open=resolve}))
    await travel.visit('bank',async()=>first)
    open(spare)
    expect(await slow).toBe(first)
    expect(verify(travel).resets).toBe(0)
    expect(first.frame.bodies.length).toBe(1)
    expect(()=>spare.step()).toThrow()
  }finally{travel.dispose()}
})

// Start one box just touching the bed and another 2 mm into it. Only
// penetration recovery can add energy here. A diagnostic credit on the
// work side would cancel the very residual this test is meant to expose.
it.each([.101,.098])('接触增能留在残差里，换区重开时只保留一次，高度 %s m',async y=>{
  const travel=new TravelWorlds()
  try{
    const w=await travel.visit('bank',()=>createFieldWorld({obstacles:[],outdoors:{radius:5},
      props:[{role:'test',shape:'Cube',size:.1,massKg:4,position:vec3(0,y,0)}]}))
    let total=0
    for(let t=0;t<60;t++){
      const f=w.step().energy!
      expect(f.solverGainJ).toBeGreaterThanOrEqual(total)
      total=f.solverGainJ!
      expect(f.mechanicalErrorJ).toBeCloseTo(total,8)
    }
    if(y<.1)expect(total).toBeGreaterThan(.001)
    else expect(total).toBeLessThan(1e-6)
    const snapshot=travel.balance()
    expect(snapshot.solverGainJ).toBe(total)
    // Even during a short fall, drag and rigid contact are distinct
    // sources. Compare like with like before checking the scalar sum.
    const local=w.frame.energy!
    expect(snapshot.losses).toEqual(local.control.losses)
    const {contactsJ,airJ}=snapshot.losses
    expect(airJ).toBeGreaterThan(0)
    expect(contactsJ).toBeGreaterThanOrEqual(0)
    if(y>.1)expect(contactsJ).toBeGreaterThan(.01)
    expect(contactsJ+airJ).toBeCloseTo(local.solverLossJ,12)
    const restored=await travel.visit('bank',fresh,true)
    for(let k=0;k<2;k++){
      expect(restored.step().energy!.solverGainJ).toBe(0)
      const retired=travel.balance()
      expect(retired.resets).toBe(1)
      expect(retired.solverGainJ).toBe(total)
      expect(retired.losses).toEqual(snapshot.losses)
      expect(retired.losses).not.toBe(snapshot.losses)
      expect(retired.mechanicalErrorJ).toBeCloseTo(total,8)
    }
  }finally{travel.dispose()}
})
