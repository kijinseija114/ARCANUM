import {describe,expect,it} from 'vitest'
import {vec3,type WorldFrame} from '../../src/contracts'
import {exposureAt} from '../../src/field/exposure'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Overland} from '../../src/world/overland'
import {EnergyLedger} from '../../src/world/energy'
import {liquidHeat} from '../../src/world/water-heat'

const site=vec3(.5,0,.5),density=1000
function pool(depth:number,temperature=20){
  const grid=new OutdoorGrid(4),water=new Overland(grid)
  const i=grid.at(site.x,site.z),kg=depth*density
  water.receive(site.x,site.z,kg,liquidHeat(kg,temperature))
  return {water,i,kg}
}

describe('涉水的双向作用',()=>{
  it.each([0,3])('初始脚速 %i m/s，接触冲量成对，混合耗散有上界',speed=>{
    const {i,water,kg}=pool(.41)
    const mass=73,v=vec3(speed,0,0),ledger=new EnergyLedger()
    if(!speed)water.drive(vec3(.5,.41,.5),vec3(1,0,0),2450,true,()=>0)
    const before=water.snapshot().mechanicalJ,u=water.velocity(i)![0]
    water.wade({massKg:mass,feet:()=>site,hurt:()=>0,velocity:()=>v,waterImpulse:j=>{v.x+=j.x/mass}},ledger,1/60)
    const after=water.snapshot().mechanicalJ,a=water.velocity(i)![0]
    expect((a-u)*kg).toBeCloseTo((speed-v.x)*mass,8)
    expect(v.x).toBeGreaterThan(0)
    expect(a).toBeGreaterThan(0)
    expect(Math.sign(speed-u)).toBe(Math.sign(v.x-a))
    expect(ledger.solverLossJ).toBeGreaterThan(0)
    expect(after-before+ledger.solverLossJ+ledger.characterWorkJ-ledger.transportJ).toBeCloseTo(0,7)
    expect(after-before+ledger.solverLossJ+.5*mass*(v.x*v.x-speed*speed)).toBeCloseTo(0,7)
  })
  it('跨过沸水不烫脚，低地积水淹到呼吸高度才憋气',()=>{
    const exposure=(depth:number,y:number)=>{
      const {water}=pool(depth,93)
      const frame={bodies:[],outdoors:{...water.snapshot(),air:[],cover:[],members:[]}} as unknown as WorldFrame
      return exposureAt(frame,vec3(.5,y,.5),()=>true)
    }
    expect(exposure(.45,.71)).toEqual({heat:0,breath:0})
    expect(exposure(.45,0).heat).toBeGreaterThan(.98)
    expect(exposure(1.49,0).breath).toBe(0)
    expect(exposure(1.51,0).breath).toBe(1)
  })
  it('入流动能只能消耗扣除水位和悬沙势能后的余量',()=>{
    const {water,i}=pool(.2)
    water.sediment[i]=30
    const start=water.snapshot().mechanicalJ
    const q=liquidHeat(10,55),incoming={kg:10,sediment:3,heatJ:q,speed:100,lateral:6,mechanicalJ:65}
    const loss=water.arrive(i,0,incoming)
    const a=water.snapshot()
    expect(a.mechanicalJ-start+loss).toBeCloseTo(incoming.mechanicalJ,7)
    expect(a.sedimentKg).toBe(33)
    expect(a.thermalJ).toBeCloseTo(liquidHeat(200,20)+q,5)
    expect(a.runoff[0].vz).toBeLessThan(1)
    const lost=water.arrive(i,2,{...incoming,speed:2})
    expect(lost).toBeGreaterThan(0)
    expect(water.snapshot().mechanicalJ-start+lost+loss).toBeCloseTo(130,7)
  })
})
