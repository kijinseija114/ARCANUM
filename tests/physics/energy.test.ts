import {afterEach,describe,expect,it} from 'vitest'
import {vec3,type BodyKind,type EntityHandle,type WorldFrame} from '../../src/contracts'
import {createFieldWorld,type FieldWorld,type FieldOptions} from '../../src/world'
import {WaterHammer} from '../../src/world/water-hammer'
import {compile} from '../../src/compiler'
import {assemble} from '../../src/app/program'

const live:FieldWorld[]=[]
afterEach(()=>{for(const w of live.splice(0)) w.dispose()})
async function setup(options:Partial<FieldOptions>={}) {
  const w=await createFieldWorld({props:[],obstacles:[],...options})
  live.push(w)
  const origin=vec3(0,1,3)
  const h=w.openCast({id:1,origin,ground:true,aim:vec3(0,2,0),caster:()=>origin})
  const sample=(kind:BodyKind,x=0)=>h.call('summon',[kind,vec3(x,3,0)]) as EntityHandle
  return {w,h,sample}
}

function check(frame:WorldFrame) {
  const e=frame.energy!
  expect(e.totalJ).toBeCloseTo(e.thermalJ+e.chemicalJ+e.chargeJ+e.mechanicalJ,6)
  expect(e.errorJ).toBeCloseTo(e.totalJ-e.initialJ-e.inputJ+e.outputJ,6)
  expect(e.errorJ).toBeCloseTo(e.mechanicalErrorJ+e.thermalErrorJ,6)
  expect(Math.abs(e.thermalErrorJ)).toBeLessThan(.00001)
  return e
}

describe('全场能量',()=>{
  it('施力、制动与撤回分别结算。读数保留上个完整步且重复读取无副作用',async()=>{
    const {w,h,sample}=await setup()
    const wood=sample('Cube')
    const cold=sample('Ice',2)
    const old=w.frame.energy!
    h.call('heat',[wood,2000n])
    h.call('charge',[wood,128n])
    h.call('set_velocity',[wood,vec3(2,0,0)])
    expect(h.call('energy_total',[])).toBe(old.totalJ)
    const first=check(w.step())
    expect(first.chargeJ).toBe(2048)
    expect(first.chemicalJ).toBeGreaterThan(first.thermalJ)
    expect(first.driveWorkJ).toBeCloseTo(2)
    expect(first.transportJ).toBeCloseTo(1.25*9.81*3)
    h.call('transfer_heat',[wood,cold,256n])
    h.call('set_velocity',[wood,vec3(0,0,0)])
    const second=check(w.step())
    expect(second.driveWorkJ).toBeLessThan(first.driveWorkJ)
    expect(h.call('energy_total',[])).toBe(second.totalJ)
    expect(h.call('energy_error',[])).toBe(second.errorJ)
    h.clearCast()
    const end=check(w.frame)
    expect(end.totalJ).toBe(0)
    expect(Math.abs(end.errorJ)).toBeLessThan(.001)
    expect(old.totalJ).toBe(0)
    expect(first.chargeJ).toBe(2048)
    w.reset()
    expect(check(w.frame).errorJ).toBe(0)
    expect(()=>h.call('energy_total',[])).toThrow()
  })

  it('等离子体的储能只入热账一次，辐射和撤回均有去向',async()=>{
    const {w,h,sample}=await setup()
    const orb=sample('Plasma')
    h.call('charge',[orb,512n])
    h.call('apply_impulse',[orb,vec3(0,0,-.25)])
    const e=check(w.step())
    expect(e.chargeJ).toBe(0)
    expect(e.thermalJ).toBeGreaterThan(0)
    expect(e.thermalJ+w.frame.magic!.physics!.dissipatedJ).toBeCloseTo(8192,5)
    for(let i=0;i<15;i++)check(w.step())
    h.clearCast()
    expect(Math.abs(check(w.frame).errorJ)).toBeLessThan(.01)
  })

  it('有限空气里木材释放热量会扣减燃料，开阀不将流失烟气计为额外燃烧',async()=>{
    const center=vec3(0,.5,0)
    const {w,h}=await setup({chambers:[{center,half:vec3(.5,.5,.5),burstPa:2e5}],
      props:[{role:'test',shape:'Cube',position:vec3(0,.42,0),heatJ:500000}]})
    const stored=check(w.frame).chemicalJ
    for(let i=0;i<120;i++) {
      if(i===50) h.call('set_valve',[center,1])
      check(w.step())
    }
    expect(w.frame.energy!.chemicalJ).toBeLessThan(stored)
    expect(w.frame.matter!.oxygenUsedKg).toBeGreaterThan(0)
  })

  it('制冷的抽热与耗功分别流入环境，解除法术时保留非召唤液体变化',async()=>{
    const center=vec3(0,0,0),p=vec3(0,.06,0)
    const {w,h}=await setup({basins:[{center,nx:4,nz:4,dx:.2,rimM:.25,depthM:.1,temperatureC:0}]})
    const source=vec3(0,2,0)
    const pump=w.openCast({id:2,origin:source,aim:p,ground:false,caster:()=>source})
    pump.call('chill_water',[p,100n])
    pump.clearCast()
    h.clearCast()
    check(w.frame)
    const e=check(w.step())
    expect(e.inputJ).toBeCloseTo(1600)
    expect(e.outputJ).toBeGreaterThan(1600)
    expect(w.frame.matter!.extractedJ).toBeGreaterThan(0)
  })

  it('关闭阀门时滞留的波能随黏性和压力波扩散逐渐消散',()=>{
    const pipe=new WaterHammer({lengthM:3,diameterM:.025,opening:1,speedMps:120},
      {center:vec3(0,0,0),nx:3,nz:3,dx:.2,rimM:.3,depthM:.15,temperatureC:20})
    for(let i=0;i<100;i++)pipe.advance(.55,1)
    const running=pipe.energyJ
    expect(running).toBeGreaterThan(.1)
    expect(pipe.valveLossJ).toBeGreaterThan(0)
    pipe.opening=0
    for(let i=0;i<180;i++) expect(pipe.advance(.55,1)).toBe(0)
    expect(pipe.energyJ).toBeLessThan(running*.2)
    expect(pipe.diffusionJ).toBeGreaterThan(0)
    expect(pipe.dissipatedJ).toBeGreaterThan(0)
  })

  it('六个传感原语可从 Arc 生成可执行程序',()=>{
    const source=`spell Sense() {
      mana_limit(24);
      let p = cast_aim();
      if pockets_at(p) > 1 && vessel_flame_at(p) { return; }
      let omega = floe_angular_at(p);
      if floe_breaks_at(p) > 0 && energy_error() < energy_total() { return; }
    }`
    const result=assemble(compile(source),source)
    expect(result.program,result.diagnostics.map(d=>d.message).join(' ')).toBeDefined()
  })
})
