import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld,type VesselSpec} from '../../src/world'
import {copyVessels} from '../../src/world/vessel'
import {Cargo,transport} from '../../src/world/cargo'
import {ATM} from '../../src/world/atmosphere'
import {liquidHeat} from '../../src/world/water-heat'
import {measureDelta,river} from '../../src/app/delta'

const center=vec3(0,.13,0)
const bottle:VesselSpec={center,dx:.08,dryKg:1,waterKg:.68,temperatureC:0,oilKg:.24,oilTemperatureC:0,
  layers:[['#'],['#'],['^']],lid:0}
const rig=(v:Partial<VesselSpec>={})=>createFieldWorld({obstacles:[],props:[],vessels:[{...bottle,...v}]})
describe('移动内腔多相输运',()=>{
  it('先核验油、水与冰合占的体积，拒绝非物理初值',()=>{
    for(const v of [{oilKg:1},{iceKg:1},{iceKg:.1,temperatureC:22},{oilKg:-1},{lid:1.01},{reliefPa:NaN},
      {waterKg:1.2,oilKg:.25,iceKg:1}]) expect(()=>copyVessels([{...bottle,...v}])).toThrow()
  })
  it('静置分层，冰的初始膨胀包含在气室初容中，惯量质量含油，转动时焓和质量闭合',async()=>{
    const w=await rig({iceKg:.12,angularVelocity:vec3(2,3,4)})
    try {
      const start=w.frame.vessels![0]
      expect(start.totalKg).toBeCloseTo(1.92,5)
      expect(start.iceKg).toBeCloseTo(.12,9)
      expect(start.cells[0].oilFraction).toBeCloseTo(0,10)
      expect(start.cells[1].oilFraction).toBeGreaterThan(.45)
      expect(start.airVolumeM3).toBeCloseTo(3*.08**3-.56/1000-.12/917-.24/800,11)
      expect(start.pressurePa).toBeCloseTo(ATM,6)
      for(let i=0;i<90;i++){
        const f=w.step().vessels![0]
        expect(f.spilledKg!+f.spilledOilKg!).toBe(0)
        expect(f.oilKg).toBeCloseTo(.24,8)
        expect(f.kg).toBeCloseTo(.68,8)
        expect(f.heatJ+f.oilJ!).toBeCloseTo(start.heatJ+start.oilJ!,5)
        expect(f.cells.every(c=>c.fraction<=1 && c.fraction>=0 && c.iceFraction!+c.oilFraction!<=c.fraction+1e-10)).toBe(true)
      }
    } finally {w.dispose()}
  })
  it('满格密度倒置时等体积置换，热焓随供体转移',()=>{
    const a=new Cargo(center,.1),b=new Cargo(center,.1)
    a.kg=1;a.heatJ=liquidHeat(1,40);a.base=.981
    b.oil.kg=.8;b.oil.energy=16000
    a.span=b.span=.981
    const edge={a,b,u:0,oilU:0}
    for(let i=0;i<60;i++){
      a.prepare(1);b.prepare(1);transport(edge,1/120,.1)
      expect(a.volume).toBeCloseTo(1,10)
      expect(b.volume).toBeCloseTo(1,10)
    }
    expect(b.kg).toBeCloseTo(1,9)
    expect(b.heatJ).toBeCloseTo(liquidHeat(1,40),6)
    expect(a.oil.kg).toBeCloseTo(.8,9)
    expect(a.oil.energy).toBeCloseTo(16000,7)
  })
  it('分隔双腔独立压缩，报价无副作用，实付后降温结冰，复热可融化',async()=>{
    const w=await rig({layers:[['#.#']],oilKg:0,waterKg:.75,center:vec3(0,.052,0)})
    const left=vec3(-.08,.05,0),right=vec3(.08,.05,0)
    try {
      const h=w.openCast({id:1,origin:center,ground:true,aim:left,caster:()=>center})
      expect(h.quoteMatter!('chill_water',[left,500n])).toBe(500)
      expect(h.call('vessel_ice_at',[left])).toBeCloseTo(0,9)
      expect(h.call('chill_water',[left,500n])).toBe(32000)
      const f=w.step().vessels![0]
      expect(f.iceKg).toBeCloseTo(32000/334000,8)
      const p=h.call('vessel_pressure_at',[left]) as number
      expect(p).toBeGreaterThan(ATM+7000)
      expect(h.call('vessel_pressure_at',[right])).toBeCloseTo(ATM,6)
      expect(h.call('gas_volume_at',[left])).toBeLessThan(h.call('gas_volume_at',[right]) as number)
      expect(()=>h.call('set_lid',[left,1])).toThrow(/开孔/)
      h.call('heat_water',[left,2000n])
      expect(w.step().vessels![0].iceKg).toBeCloseTo(0,8)
      expect(h.call('vessel_pressure_at',[left])).toBeCloseTo(ATM,6)
    }finally{w.dispose()}
  })
  it('封闭壶内蒸汽留在原气室，液焓、蒸汽潜热、气体显热及压缩功守恒',async()=>{
    const w=await rig({oilKg:0,temperatureC:100})
    try{
      const before=w.frame.vessels![0]
      const h=w.openCast({id:3,origin:center,aim:center,caster:()=>center,ground:true})
      h.call('heat_water',[center,100n])
      for(let i=0;i<30;i++){
        const f=w.step(),v=f.vessels![0],m=f.matter!
        expect(v.lid).toBe(0)
        expect(v.pressurePa).toBeGreaterThan(ATM+2000)
        expect(v.vaporKg).toBeCloseTo(1600/2256000,9)
        expect(v.kg+v.vaporKg!).toBeCloseTo(.68,9)
        expect(v.heatJ+v.gasJ!-before.heatJ-before.gasJ!-(m.compressionJ??0)).toBeCloseTo(1600,6)
        expect(m.escapedSteamKg).toBe(0)
      }
    }finally{w.dispose()}
  })
  it('局部汽化消耗液态质量并增加气压，达到机械阈值再开盖',async()=>{
    const w=await rig({oilKg:0,temperatureC:100,reliefPa:2000})
    try{
      const h=w.openCast({id:3,origin:center,aim:center,caster:()=>center,ground:true})
      h.call('heat_water',[center,100n])
      const f=w.step()
      expect(f.vessels![0].relief).toBe(true)
      expect(f.vessels![0].lid).toBe(1)
      expect(f.matter!.evaporatedKg).toBeCloseTo(1600/2256000,9)
      expect(f.vessels![0].kg+f.vessels![0].vaporKg!+f.matter!.escapedSteamKg).toBeCloseTo(.68,8)
    }finally{w.dispose()}
  })
  it('下孔先出水，封口后双相停止外流，油温读取和加热使用独立库存',async()=>{
    const w=await rig({layers:[['v'],['#'],['^']],lid:1})
    try{
      const h=w.openCast({id:4,origin:center,ground:true,aim:center,caster:()=>center})
      expect(h.call('vessel_oil_at',[center])).toBeCloseTo(.24,8)
      expect(h.call('oil_at',[center])).toBeCloseTo(.24/(800*.08**2),8)
      h.call('heat_fuel',[center,200n])
      const first=w.step().vessels![0]
      expect(first.oilJ).toBeGreaterThan(-9600)
      expect(first.spilledOilKg).toBe(0)
      expect(first.spilledKg).toBeGreaterThan(0)
      h.call('set_lid',[first.center,0])
      for(let i=0;i<20;i++)w.step()
      const v=w.frame.vessels![0]
      expect(v.spilledKg).toBe(first.spilledKg)
      expect(v.spilledOilKg).toBe(0)
    }finally{w.dispose()}
  })
  it('同一份抽热，改变法术的压力阈值决定是否泄压',async()=>{
    const a=await measureDelta({...river,mode:'freeze'})
    const b=await measureDelta({...river,mode:'freeze',threshold:35})
    expect(a.opened).toBe(31)
    expect(b.opened).toBe(-1)
    const peak=a.frames[a.peak], closed=b.frames.at(-1)!
    expect(peak.pressure).toBeCloseTo(closed.pressure,5)
    expect(peak.pressure).toBeCloseTo(ATM*((a.frames[0].v.airVolumeM3!/peak.v.airVolumeM3!)**(1+287.05/718)-1),5)
    expect(a.frames.at(-1)!.pressure).toBeCloseTo(0,2)
    expect(peak.v.iceKg).toBeCloseTo(520*64/334000,7)
    expect(peak.frame.matter!.compressionJ).toBeGreaterThan(0)
  })
})
