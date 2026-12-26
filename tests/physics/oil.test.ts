import { describe, expect, it } from 'vitest'
import { vec3, type WorldFrame } from '../../src/contracts'
import { createFieldWorld, type BasinSpec } from '../../src/world'
import { basinGeometry } from '../../src/world/basin-spec'
import { ATM } from '../../src/world/atmosphere'
import { AMBER } from '../../src/world/fuel'
import type { FrostCell } from '../../src/world/frost'
import { OilFilm } from '../../src/world/oil'
import { liquidHeat } from '../../src/world/water-heat'

const center = vec3(0,0,0), origin=vec3(0,.18,0)
const seed = {x:-.05,z:-.05,kg:.08}
const basin:BasinSpec = { center, nx:2, nz:2, dx:.1, depthM:.09, rimM:.15, oil:[seed] }
const box = {center:vec3(0,.2,0),half:vec3(.35,.2,.35),burstPa:5000000}
const point = vec3(seed.x,.096,seed.z)
const poolEnergy = (f:WorldFrame) => f.basins![0].cells.reduce((s,c)=>s+c.heatJ+(c.oilHeatJ??0),0)

function check(f:WorldFrame,kg:number,start:number) {
  const m=f.matter!, v=f.chambers![0]
  const held=f.basins![0].cells.reduce((s,c)=>s+c.oilKg!,0)
  const spilled=f.groundOil?.reduce((s,d)=>s+d.kg,0)??0, escaped=m.escapedFuelKg??0
  expect(held+spilled+escaped+(m.fuelBurnedKg??0)+(v?.fuelVaporKg??0)).toBeCloseTo(kg,10)
  expect(kg-held-spilled).toBeCloseTo((m.fuelEvaporatedKg??0)-(m.fuelCondensedKg??0),10)
  expect((held+spilled)*AMBER.fuel+(m.escapedFuelJ??0)+(v?.gasFuelJ??0)+m.chemicalJ)
    .toBeCloseTo(kg*AMBER.fuel,5)
  const spilledHeat=f.groundOil?.reduce((s,d)=>s+d.heatJ,0)??0
  expect(poolEnergy(f)+m.gasJ+m.ambientJ+m.gasWorkJ+spilledHeat)
    .toBeCloseTo(start+m.heatingJ+m.chemicalJ+(m.compressionJ??0),4)
  for (const c of f.basins![0].cells) {
    expect(c.oilKg).toBeGreaterThanOrEqual(0)
    expect(c.oilM!*.01*AMBER.density).toBeCloseTo(c.oilKg!,9)
  }
}

describe('液面上的独立油层',()=>{
  const bath:BasinSpec={center,nx:5,nz:5,dx:.2,depthM:.155,rimM:.26,
    oil:Array.from({length:9},(_,i)=>({x:(i%3-1)*.2,z:(Math.floor(i/3)-1)*.2,kg:.27}))}
  it.each([
    [.2,.07,740,1,1], [.4,.07,740,2,30], [.08,.05,740,0,0], [.2,.07,25,0,0],
  ])('落石中心 %s m、半径 %s m、%s°C，只有热表面实际碰到浮油才点燃',async(y,size,t,lo,hi)=>{
    const w=await createFieldWorld({obstacles:[],basins:[bath],props:[
      {role:'test',shape:'Stone',size,massKg:.9,position:vec3(0,y,0),heatJ:(t-20)*800*.9},
    ]})
    try {
      let first=0
      for(let i=1;i<=45;i++){
        const f=w.step()
        if(f.basins![0].cells.some(c=>c.oilBurning))first ||= i
        expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(1e-5)
      }
      expect(first).toBeGreaterThanOrEqual(lo)
      expect(first).toBeLessThanOrEqual(hi)
      expect(w.frame.matter!.heatingJ).toBe(0)
    } finally {w.dispose()}
  })
  it('油面火焰能点燃浮木，同一份燃烧热由固体、水和环境分摊',async()=>{
    const w=await createFieldWorld({obstacles:[],props:[
      {role:'test',shape:'Cube',size:.12,massKg:.14,position:vec3(0,.25,0)},
    ],basins:[{...bath,oil:bath.oil!.map((p,i)=>({...p,temperatureC:i===4?320:20}))}]})
    try {
      let first=0
      for(let i=1;i<=360;i++){
        const f=w.step()
        if(f.bodies.some(b=>b.material==='Wood' && b.burning))first ||= i
        expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(1e-5)
      }
      expect(first).toBeGreaterThan(10)
      expect(w.frame.matter!.heatingJ).toBe(0)
      expect(w.frame.matter!.fuelBurnedKg).toBeGreaterThan(.01)
      expect(w.frame.basins![0].cells.some(c=>c.temperatureC>21)).toBe(true)
    } finally {w.dispose()}
  })
  it('拒绝越界、重叠或超深的初值，场景只保留副本',()=>{
    for(const changes of [{kg:1},{x:1},{z:1},{temperatureC:Infinity}])
      expect(()=>basinGeometry([{...basin,oil:[{...seed,...changes}]}])).toThrow()
    expect(()=>basinGeometry([{...basin,oil:[seed,seed]}])).toThrow()
    expect(basinGeometry([basin]).basins[0].oil![0]).not.toBe(seed)
  })
  it('按实际面速搬运油与焓，反向流交换供体，冰盖阻断下方水流拖带',()=>{
    const sample=(speed:number,iceM=0) => {
      const cells:FrostCell[]=[-1,1,-1,1].map((sign,k)=>({
        x:sign*.05,z:k<2?-.05:.05,level:.09,kg:.9,heatJ:liquidHeat(.9,20),iceM,
        stressPa:0,loadN:0,broken:false,
      }))
      const film=new OilFilm({...basin,oil:[{...seed,temperatureC:120},{...seed,x:.05,temperatureC:-10}]},cells)
      film.flow([{a:cells[0],b:cells[1],speed}],.01)
      return cells.map(c=>film.read(c))
    }
    const [a,b]=sample(1)
    expect(a.oilKg).toBeCloseTo(.072,10)
    expect(a.oilTemperatureC).toBeCloseTo(120,9)
    expect(b.oilKg).toBeCloseTo(.088,10)
    expect(b.oilTemperatureC).toBeGreaterThan(-10)
    expect(a.oilHeatJ!+b.oilHeatJ!).toBeCloseTo(.08*AMBER.cp*70,8)
    expect(sample(-1)[0].oilKg).toBeCloseTo(.088,10)
    expect(sample(1,.01)[0].oilKg).toBeCloseTo(.08,10)
    expect(sample(100)[0].oilKg).toBeGreaterThan(0)
  })
  it('表面传感与水下测压按各相深度相加，油膜只在上层可被加热',async()=>{
    const w=await createFieldWorld({obstacles:[],props:[],basins:[basin]})
    try {
      const h=w.openCast({id:1,origin,aim:point,caster:()=>origin,ground:true})
      const deep=vec3(seed.x,.04,seed.z)
      expect(h.call('oil_at',[point])).toBeCloseTo(.01,10)
      expect(h.call('pressure_at',[point])).toBeCloseTo(ATM+9.81*800*.004,6)
      expect(h.call('pressure_at',[deep])).toBeCloseTo(ATM+9.81*(800*.01+1000*.05),6)
      expect(h.call('fuel_at',[point])).toBe(.08)
      expect(h.call('fuel_at',[deep])).toBe(0)
      expect(()=>h.call('heat_fuel',[deep,50n])).toThrow()
      expect(h.quoteMatter!('heat_fuel',[point,500n])).toBe(500)
      const first = w.frame, start=poolEnergy(first)
      h.call('heat_fuel',[point,500n])
      const f=w.step()
      expect(f.matter!.heatingJ).toBe(8000)
      expect(f.basins![0].cells[0].temperatureC).toBeGreaterThan(20)
      expect(f.basins![0].cells[1].oilKg).toBeGreaterThan(0)
      expect(first.basins![0].cells[1].oilKg).toBe(0)
      expect(f.matter!.escapedFuelKg).toBeGreaterThan(0)
      check(f,.08,start)
      w.reset()
      expect(w.frame.basins![0].cells).toEqual(first.basins![0].cells)
    } finally {w.dispose()}
  })
  it('油面越过槽沿先溢油，水面仍低于槽沿，质量和显热进入地表油膜',async()=>{
    const oil = [-.05,.05].flatMap(x=>[-.05,.05].map(z=>({x,z,kg:.08,temperatureC:65})))
    const spec={...basin,rimM:.096,oil}
    const w=await createFieldWorld({obstacles:[],props:[],basins:[spec]})
    try {
      const start=poolEnergy(w.frame)
      for(let t=0;t<80;t++) w.step()
      const f=w.frame
      expect(f.matter!.oilSpilledKg).toBeGreaterThan(.01)
      expect(f.matter!.oilSpilledJ).toBeGreaterThan(100)
      expect(f.groundOil!.length).toBeGreaterThan(0)
      expect(f.basins![0].spilledKg).toBe(0)
      check(f,.32,start)
      const probe=f.groundOil![0], p=probe.position, initial=probe.heatJ
      const above=vec3(p.x,p.y+.4,p.z)
      const h=w.openCast({id:1,origin:above,aim:p,caster:()=>above,ground:true})
      expect(h.call('fuel_at',[p])).toBeCloseTo(probe.kg,9)
      expect(h.call('oil_at',[p])).toBeCloseTo(probe.depth,9)
      expect(h.call('oil_burning_at',[p])).toBe(false)
      const mana=BigInt(Math.ceil((310-probe.temperatureC)*AMBER.cp*probe.kg/16))
      h.call('heat_fuel',[p,mana])
      const next=w.step()
      expect(next.groundOil!.some(d=>d.burning)).toBe(true)
      expect(h.call('oil_burning_at',[next.groundOil!.find(d=>d.burning)!.position])).toBe(true)
      expect(probe.heatJ).toBe(initial)
      check(next,.32,start)
    } finally {w.dispose()}
  })
  it('扣除液体占据体积，燃烧前后分别核对化学能、质量、压缩功和热量',async()=>{
    const w=await createFieldWorld({obstacles:[],props:[],basins:[basin],chambers:[box]})
    try {
      const h=w.openCast({id:1,origin,aim:point,caster:()=>origin,ground:true})
      const start=poolEnergy(w.frame)
      expect(w.frame.chambers![0].liquidM3).toBeCloseTo(.0036+.0001,8)
      h.call('heat_fuel',[point,1200n])
      for(let t=1;t<=150;t++){
        if(t===61)h.call('heat_air',[origin,6000n])
        const f=w.step()
        if(t%10===0)check(f,.08,start)
        if(t===60)expect(f.matter!.chemicalJ).toBe(0)
      }
      expect(w.frame.matter!.gasBurnJ).toBeGreaterThan(0)
      expect(w.frame.matter!.oxygenUsedKg).toBeGreaterThan(0)
    } finally {w.dispose()}
  })
})
