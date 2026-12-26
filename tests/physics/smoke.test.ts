import { describe, expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type WorldFrame } from '../../src/contracts'
import { hotWood, smokeProps, testHut, testPane } from '../../src/field/objectives/smoke'
import { createVM } from '../../src/vm'
import { createFieldWorld } from '../../src/world'
import { Rooms } from '../../src/world/rooms'
import { emptyMatter } from '../../src/world/thermal'

const origin = vec3(0,1,-1)
const still = vec3(0,0,0)
function balance(f:WorldFrame) {
  const m=f.matter!
  const sum=(key:'gasFuelJ'|'smokeKg')=>f.air!.reduce((s,c)=>s+(c[key]??0),0)
  expect(sum('gasFuelJ')+(m.gasBurnJ??0)+(m.escapedFuelJ??0)).toBeCloseTo(m.pyrolysisJ??0,4)
  expect(sum('smokeKg')+(m.escapedSmokeKg??0)).toBeCloseTo(m.smokeProducedKg??0,8)
  expect(m.chemicalJ).toBeCloseTo(m.oxygenUsedKg*13.1e6,4)
  const heat = f.bodies.reduce((s,b)=>s+b.thermalJ!,0)+m.ambientJ+m.gasJ+m.gasWorkJ-m.impactJ
  expect(heat).toBeCloseTo(hotWood.heatJ+m.chemicalJ+m.heatingJ,3)
  const wood = f.bodies[0]
  expect(14e6*(1-wood.fuelFraction!)).toBeCloseTo(m.chemicalJ-(m.gasBurnJ??0)+(m.pyrolysisJ??0),3)
}

describe('未燃烟气的输运与点火',()=>{
  it('缺氧产气和开窗燃烧期间分别核对化学能、烟尘、显热与氧耗',async()=>{
    const w = await createFieldWorld({obstacles:testHut,props:smokeProps})
    try {
      const host = w.openCast({id:1,origin,aim:testPane,caster:()=>origin,ground:true})
      for(let t=1;t<=1900;t++){
        if(t===1701)host.call('set_open',[testPane,true])
        const f=w.step()
        if(t%150===0 || t===1700 || t===1900 || f.effects.some(e=>e.type==='deflagration')) balance(f)
        if(t===1700){
          expect(host.call('gas_fuel_at',[origin])).toBeGreaterThan(50000)
          expect(host.call('smoke_at',[origin])).toBeGreaterThan(0)
          expect(host.call('gas_fuel_at',[vec3(9,1,2)])).toBe(0)
          expect(f.matter!.escapedFuelJ??0).toBe(0)
          expect(f.matter!.gasBurnJ??0).toBe(0)
        }
      }
      expect(w.frame.matter!.escapedFuelJ).toBeGreaterThan(100000)
      expect(w.frame.matter!.gasBurnJ).toBeGreaterThan(100000)
      w.reset()
      expect(w.frame.air!.every(c=>!c.gasFuelJ&&!c.smokeKg&&!c.gasBurnJ)).toBe(true)
    } finally {w.dispose()}
  },15000)

  it('没有热点不自燃，隔断挡住扩散和火焰，打通后传播，氧气和蒸汽共同限制释热',()=>{
    const rooms = new Rooms([...testHut,{part:'door',x:0,z:-1.2,halfX:.03,halfZ:1.28*.52,height:1.44}])
    const stats=emptyMatter()
    const right=rooms.cells.filter(c=>c.spec.center.x>0)
    const left=rooms.cells.filter(c=>c.spec.center.x<0)
    const door=rooms.panelAt(vec3(0,1,-1.2))!
    for(const c of left) { c.gasFuelJ = c.dry*150000; c.smokeKg=c.dry*.001 }
    const step=()=>{rooms.react(stats,[]);rooms.step(still,stats,()=>{throw Error('unexpected rupture')})}
    for(let t=0;t<15;t++)step()
    expect(right.every(c=>c.smokeKg===0 && c.gasFuelJ===0)).toBe(true)
    expect(stats.gasBurnJ??0).toBe(0)
    for(const c of right)c.gasFuelJ=c.dry*150000
    const front=left.find(c=>c.spec.center.x>-.12)!
    front.hot=true
    step()
    expect(front.gasBurnJ).toBeGreaterThan(0)
    expect(right.every(c=>c.gasBurnJ===0)).toBe(true)
    door.open=true
    rooms.connect()
    step()
    expect(right.some(c=>c.gasBurnJ>0)).toBe(true)
    const wet=rooms.cells[0]
    wet.hot=true
    wet.steam=wet.dry*.26
    rooms.react(stats,[])
    expect(wet.gasBurnJ).toBe(0)
  })

  it('局部加热报价零副作用，热气压升可破窗，不能隔墙或对无限环境做功',async()=>{
    const w=await createFieldWorld({obstacles:testHut.map(b=>b.part==='window'?{...b,strengthPa:80}:b),
      props:[{role:'test',shape:'Stone',size:.03,massKg:.1,position:vec3(0,.03,-1.2)}]})
    try {
      const open=(id:number,p=origin)=>w.openCast({id,origin:p,aim:origin,caster:()=>p,ground:true})
      const sensor=open(1)
      const start=sensor.call('air_temp_at',[origin])
      expect(()=>open(2,vec3(0,1,1)).call('heat_air',[origin,100n])).toThrow('遮挡')
      expect(()=>open(3,vec3(5,1,5)).call('heat_air',[vec3(5,1,5),100n])).toThrow('有限')
      const result=compile('spell Warm(t: Entity) { heat_air(cast_origin(),100); }')
      expect(result.diagnostics).toEqual([])
      const run=(mana:number)=>{
        const vm=createVM(emit(result.ir!),open(mana),{mana})
        vm.start(w.frame.bodies[0].handle)
        vm.tick()
        return vm.inspect()
      }
      expect(run(99).trap?.code).toBe('MANA_LIMIT')
      expect(sensor.call('air_temp_at',[origin])).toBe(start)
      expect(run(100).mana).toBe(0)
      expect(sensor.call('air_temp_at',[origin])).toBeGreaterThan(Number(start))
      for(let i=0;i<10;i++)w.step()
      expect(w.frame.matter!.heatingJ).toBe(1600)
      expect(w.frame.panels!.find(p=>p.part==='window')!.broken).toBe(true)
      expect(w.frame.matter!.gasBurnJ??0).toBe(0)
    } finally { w.dispose() }
  })

  it('等离子体在有限气体中散失的热量只传入一次',async()=>{
    const w=await createFieldWorld({obstacles:testHut,props:[]})
    try{
      const h=w.openCast({id:1,origin,aim:origin,caster:()=>origin,ground:true})
      const plasma=h.call('summon',['Plasma',origin]) as EntityHandle
      h.call('charge',[plasma,100n])
      const f=w.step(),s=h.magic!.physics!
      expect(s.deliveredJ).toBeGreaterThan(0)
      expect(s.deliveredJ+f.bodies[0].thermalJ!).toBeCloseTo(1600,5)
      expect(f.matter!.gasJ+f.matter!.ambientJ).toBeCloseTo(s.deliveredJ,4)
    }finally{w.dispose()}
  })
})
