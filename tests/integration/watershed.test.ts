import {afterEach,describe,expect,it} from 'vitest'
import {vec3,type OutdoorFrame,type Vec3} from '../../src/contracts'
import {VillageClock} from '../../src/field/calendar'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {createFieldWorld} from '../../src/world'
import type {FieldWorld} from '../../src/world/field'

const calm=vec3(0,0,0)
let worlds:TravelWorlds
afterEach(()=>worlds?.dispose())

async function enter(paved?:boolean){
  worlds=new TravelWorlds()
  const clock=new VillageClock(10000,1),sky=clock.read()
  clock.read=()=>({...sky,rain:0,snow:0,wind:calm})
  const site=async(id:'meadow'|'village')=>{
    const {area}=await loadRegion(id)
    const field=fieldOptions(chapters[freeIndex],area)
    if(paved&&id==='village')field.outdoors={...field.outdoors!,paving:Array.from({length:46**2},(_,i)=>i)}
    return worlds.visit(id,()=>createFieldWorld(field))
  }
  const above=await site('meadow')
  if(paved===undefined)await worlds.surveyRoads()
  else await site('village')
  const travel=(count:number,active=above,observe?:()=>void)=>{
    for(let t=0;t<count;t++){
      active.step()
      worlds.advanceVillage(active,clock)
      observe?.()
    }
  }
  travel(36)
  let id=0
  const cast=(origin:Vec3,aim:Vec3)=>above.openCast({id:++id,origin,aim,ground:true,caster:()=>origin})
  return {above,travel,cast}
}

// Check independent sending and receiving books against the actual buffer.
function ledger(){
  const {sent,delivered,pending}=worlds.transport()
  for(const k of Object.keys(sent) as (keyof typeof sent)[]){
    const residual=Math.abs(sent[k]-delivered[k]-pending[k])
    expect(residual,k).toBeLessThan(1e-9+1e-11*Math.abs(sent[k]))
  }
  return pending
}

const below=()=>worlds.visit('village',async()=>{throw Error('跨界运动没有唤醒未到访的村庄')})
const view=(w:FieldWorld)=>w.frame.outdoors!
const member=(w:FieldWorld,key:string)=>view(w).members.find(p=>p.key===key)!
const mass=(f:OutdoorFrame)=>f.waterKg+f.soilKg+f.waterOutKg+f.vaporKg+
  (f.transfer?.outgoing.waterKg??0)-(f.transfer?.incoming.waterKg??0)
const earth=(f:OutdoorFrame)=>f.earth!.heights.reduce((a,b)=>a+b*1450,0)+(f.sedimentKg??0)+
  (f.sedimentOutKg??0)+(f.transfer?.outgoing.sedimentKg??0)-(f.transfer?.incoming.sedimentKg??0)

describe('开放世界 · 物质随流跨越区域',()=>{
  it.each([false,true])('同一石坝和落差，下游硬铺面 = %s',async paved=>{
    const {above,travel,cast}=await enter(paved)
    const village=await below()
    const roof=()=>member(village,'granary-roof')
    const initial=mass(view(above))+mass(view(village))
    const rest=roof().center,start=rest.y
    expect(initial).toBeCloseTo(89600,1)
    expect(view(village).waterKg).toBe(0)
    const crates=(w:FieldWorld)=>w.frame.bodies.filter(p=>p.packing==='slats'&&p.size===.145)
    const dry=crates(above)
    expect(dry).toHaveLength(3)
    expect(dry.every(b=>!b.displacedM3)).toBe(true)
    expect(roof().detached).toBe(false)
    const dam=member(above,'weir2').center
    const hit=vec3(dam.x,dam.y,dam.z+.38)
    const h=cast(vec3(-7,2.99,17),hit)
    h.call('breach',[hit,4096n])
    h.clearCast()
    travel(60)
    expect(member(above,'weir2').detached).toBe(true)
    expect(view(village).waterKg).toBe(0)
    // Observe a single crate crossing the northern bank, then riding
    // the current into the village. It can already have left the first
    // bend when the deck comes to rest.
    const entry=new Map<number,number>()
    let ride=0,drift=0
    const track=()=>{
      for(const crate of crates(village)){
        const {handle:{id},position:{z}}=crate
        if(!entry.has(id))entry.set(id,z)
        if(crate.displacedM3&&crate.velocity.z>0)ride=Math.max(ride,z-entry.get(id)!)
      }
      drift=Math.max(drift,Math.hypot(roof().center.x-rest.x,roof().center.z-rest.z))
    }
    travel(180,above,track)
    const front=view(village)
    expect(front.waterKg).toBeGreaterThan(500)
    expect(front.transfer!.incoming.sedimentKg).toBeGreaterThan(0)
    expect(front.runoff.some(c=>c.vz>1.4)).toBe(true)
    expect(roof().detached).toBe(false)
    // Change active world before the bank loses bearing.
    let eaveDrop=0,partial=false
    travel(420,village,()=>{
      track()
      const {half,rotation:{x,y,z,w}}=roof()
      // Project the two local horizontal spans on the vertical. This
      // measures the actual height difference between opposite corners.
      eaveDrop=Math.max(eaveDrop,4*(half.x*Math.abs(x*y+z*w)+half.z*Math.abs(y*z-x*w)))
      const loose=view(village).members.filter(m=>m.key.startsWith('granary-pile')&&m.detached)
      if(loose.length>0&&loose.length<4)partial=true
    })
    const a=view(above),b=view(village)
    const buffer=ledger()
    expect(buffer.waterKg).toBeGreaterThan(0)
    expect(buffer.sedimentKg).toBeGreaterThan(0)
    expect(buffer.waterJ).toBeGreaterThan(0)
    // No regional counters in this sum. Physically count moving water,
    // pore water, outlet losses and material that is still on its way.
    const balance=[a,b].reduce((x,r)=>x+r.waterKg+r.soilKg+r.waterOutKg+r.vaporKg,buffer.waterKg)
    expect(Math.abs(balance-initial)).toBeLessThan(.0001)
    const grains=[a,b].reduce((x,r)=>x+r.earth!.heights.reduce((a,v)=>a+1450*v,0)+
      (r.sedimentKg??0)+(r.sedimentOutKg??0),buffer.sedimentKg)
    expect(Math.abs(grains)).toBeLessThan(.0001)
    expect(b.transfer!.incoming.waterKg).toBeGreaterThan(15000)
    expect(b.transfer!.incoming.solids).toBeGreaterThan(0)
    expect(b.transfer!.incoming.solidFuelJ).toBeGreaterThan(0)
    const delivered=crates(village)
    expect(entry.size).toBe(dry.length)
    expect(Math.max(...entry.values())).toBeLessThan(-22)
    expect(ride).toBeGreaterThan(9)
    expect(delivered.some(p=>p.position.z> -14)).toBe(true)
    expect(delivered.reduce((mass,c)=>mass+c.massKg!,0)).toBeCloseTo(
      b.transfer!.incoming.solidKg-b.transfer!.outgoing.solidKg,6)
    expect(crates(above).length+delivered.length+buffer.solids).toBe(dry.length)
    expect(Math.abs(mass(a)+mass(b)-initial)).toBeLessThan(.0001)
    for(const w of [above,village]){
      expect(Math.abs(earth(view(w)))).toBeLessThan(.0001)
      expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
      expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(5)
    }
    travel(1,village)
    expect(ledger().waterKg).toBe(0)
    if(paved){
      expect(b.earth!.movedKg).toBe(0)
      expect(roof().detached).toBe(false)
      expect(roof().center.y).toBe(start)
      expect(eaveDrop).toBe(0)
      expect(drift).toBe(0)
      expect(partial).toBe(false)
    }else{
      expect(Math.min(...front.earth!.heights)).toBeLessThan(-.004)
      expect(Math.min(...b.earth!.heights)).toBeLessThan(-.06)
      expect(member(village,'granary-pile0').detached).toBe(true)
      expect(member(village,'granary-deck').detached).toBe(true)
      // The freed deck can land on the remaining posts. Keep measuring
      // while they slip out, including a roll about either horizontal axis.
      expect(roof().detached).toBe(true)
      expect(roof().center.y).toBeLessThan(start-1)
      expect(partial).toBe(true)
      expect(eaveDrop).toBeGreaterThan(1.3)
      travel(239,village,track)
      expect(roof().center.y).toBeLessThan(start-1)
      // The roof can turn and slide back against a surviving post.
      expect(drift).toBeGreaterThan(1.5)
      ledger()
    }
  },90000)

  it.each([1,-1])('相同火源，沿南北方向送风 %i，未到访的村庄只接收实际抵达的飞火',async sign=>{
    const {above,travel,cast}=await enter()
    const aim=view(above).cover.find(c=>c.center.x===13.5&&c.center.z===20.5)!.center
    const hand=()=>cast(vec3(aim.x,aim.y+1.55,aim.z-3),aim)
    const flame=hand()
    flame.call('heat_land',[aim,16384n])
    flame.clearCast()
    travel(8)
    const gust=hand()
    gust.call('gust_at',[aim,vec3(0,0,sign),64n])
    gust.clearCast()
    travel(88)
    const village=sign===1?await below():await worlds.visit('village',()=>createFieldWorld(fieldOptions(chapters[freeIndex])))
    const a=view(above),b=view(village)
    expect(a.dryBurnedKg).toBeGreaterThan(0)
    if(sign>0){
      expect(b.embers.length).toBeGreaterThan(0)
      expect(b.embers[0].position.z).toBeLessThan(-19)
      expect(b.dryBurnedKg).toBe(0)
      expect(b.transfer!.incoming.ashJ).toBeCloseTo(a.transfer!.outgoing.ashJ,5)
      expect(b.transfer!.incoming.smokeKg).toBeGreaterThan(.0001)
    }
    travel(sign>0?440:144)
    const f=view(village)
    ledger()
    expect((f.transfer?.incoming.embers??0)>0).toBe(sign>0)
    expect(f.dryBurnedKg>0).toBe(sign>0)
    expect(f.cover.some(p=>p.center.z< -17&&p.watts>0&&p.temperatureC>200)).toBe(sign>0)
    expect(Math.abs(village.frame.energy!.thermalErrorJ)).toBeLessThan(.003)
  },90000)
})
