import {expect,it} from 'vitest'
import {PROPERTIES,vec3} from '../../src/contracts'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {VillageClock} from '../../src/field/calendar'
import {createFieldWorld,type FieldWorld} from '../../src/world'

// No scripted flows or smoke. A finite upstream pool reaches a loose
// burning crate. Follow it through two seams while changing the active
// region on non-hydraulic ticks and leaving the other fields unattended.
async function route(order:number[]){
  const worlds:FieldWorld[]=[],travel=new TravelWorlds()
  const clock=new VillageClock(1000,41),wind=vec3(2.4,0,0)
  const sky={...clock.read(),wind,rain:0,snow:0}
  clock.read=()=>sky
  try{
    for(const i of order){
      const w=await travel.visit('reach'+i,()=>createFieldWorld({
        obstacles:[-2,2].map(z=>({x:0,z,halfX:5.2,halfZ:.04,height:3})),
        outdoors:{radius:5,soil:'loam',pools:i?[]:[{x0:-4,x1:1,z0:-2,z1:2,levelM:1.62,temperatureC:9}]},
        props:i?[]:[{role:'test',shape:'Cube',packing:'slats',size:.145,massKg:1.2,
          heatJ:1.2*PROPERTIES.Wood.cp*390,position:vec3(2.87,.155,.5)}],
      }))
      w.setWind!(wind)
      worlds[i]=w
    }
    for(let i=0;i<2;i++){
      worlds[i].frontier!.link(1,3,0,()=>worlds[i+1].frontier)
      worlds[i+1].frontier!.link(3,1,0,()=>worlds[i].frontier)
    }
    let mass=0,dust=0,oxygen=0,soil=0,wood=0,chemical=0,heat=0,mechanical=0,transit=0,closure=0,queue=0
    const crossings:number[]=[]
    for(let t=0;t<381;t++){
      const active=worlds[Math.floor(t/63)%3]
      active.step()
      travel.advanceVillage(active,clock)
      const {sent,pending:p,delivered}=travel.transport()
      const b=travel.balance()
      let water=p.waterKg+p.steamKg,soot=p.smokeKg+p.wetSootKg,bed=p.sedimentKg
      let kg=p.solidKg,fuel=p.solidFuelJ,missing=p.oxygenDeficitKg
      for(const w of worlds){
        const f=w.frame.outdoors!,m=w.frame.matter!
        const a=f.oxygenBalance!
        missing+=a.missingKg+a.escapedKg+a.dilutedKg-a.consumedKg-a.displacedKg-a.roomsKg
        water+=f.waterKg+f.soilKg+f.waterOutKg+(f.steamKg??0)+m.escapedSteamKg+m.condensateKg
        soot+=f.smokeKg+f.smokeOutKg+f.wetSootKg!+f.sootOutKg!-(m.smokeProducedKg??0)
        bed+=f.earth!.heights.reduce((s,x)=>s+x*1450,0)+f.sedimentKg!+f.sedimentOutKg!
        fuel+=m.chemicalJ
        for(const c of w.frame.bodies)if(c.packing){
          kg+=c.massKg!
          fuel+=c.fuelFraction!*c.massKg!*PROPERTIES.Wood.fuel
        }
      }
      if(p.solids)crossings.push(t)
      for(const k of Object.keys(sent) as (keyof typeof sent)[]){
        queue=Math.max(queue,Math.abs(sent[k]-delivered[k]-p[k])/(1+Math.abs(sent[k])))
      }
      mass=Math.max(mass,Math.abs(water-32400))
      dust=Math.max(dust,Math.abs(soot))
      oxygen=Math.max(oxygen,Math.abs(missing))
      soil=Math.max(soil,Math.abs(bed))
      wood=Math.max(wood,Math.abs(kg-1.2))
      chemical=Math.max(chemical,Math.abs(fuel-1.2*PROPERTIES.Wood.fuel))
      heat=Math.max(heat,Math.abs(b.thermalErrorJ))
      mechanical=Math.max(mechanical,Math.abs(b.mechanicalErrorJ))
      transit=Math.max(transit,b.transitJ)
      closure=Math.max(closure,Math.abs(b.storedJ+b.transitJ-b.initialJ-b.externalJ-b.errorJ))
    }
    expect(crossings).toHaveLength(2)
    expect(crossings[1]).toBeGreaterThan(crossings[0]+45)
    expect(mass).toBeLessThan(1e-7)
    expect(dust).toBeLessThan(1e-12)
    expect(oxygen).toBeLessThan(1e-12)
    expect(soil).toBeLessThan(1e-7)
    expect(wood).toBeLessThan(1e-10)
    expect(chemical).toBeLessThan(.0001)
    expect(queue).toBeLessThan(1e-10)
    expect(heat).toBeLessThan(.0001)
    expect(mechanical).toBeLessThan(1)
    expect(closure).toBeLessThan(.0001)
    expect(transit).toBeGreaterThan(1e7)
    const last=worlds[2].frame,arrival=last.outdoors!.transfer!.incoming
    expect(arrival.waterKg).toBeGreaterThan(1000)
    expect(arrival.sedimentKg).toBeGreaterThan(10)
    expect(arrival.smokeKg).toBeGreaterThan(.0001)
    expect(arrival.steamKg).toBeGreaterThan(0)
    expect(arrival.oxygenDeficitKg).toBeGreaterThan(0)
    expect(arrival.wetSootKg).toBeGreaterThan(1e-8)
    expect(arrival.solids).toBe(1)
    expect(last.bodies[0].burning).toBe(true)
    expect(last.bodies[0].fuelFraction).toBeLessThan(1)
    return {crossings,arrival,position:last.bodies[0].position,temperature:last.bodies[0].temperatureC}
  }finally{travel.dispose()}
}

it('同一股洪水连续越界，逐步核算水、泥、烟尘、木料和能量，倒转加载顺序不改变结果',async()=>{
  const forward=await route([0,1,2]),reverse=await route([2,1,0])
  expect(reverse).toEqual(forward)
},30000)
