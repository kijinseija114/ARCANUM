import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts/values'
import {WaterHammer} from '../../src/world/water-hammer'
import {createFieldWorld} from '../../src/world'
import {TravelWorlds} from '../../src/field/travelWorlds'

const spec={center:vec3(0,0,0),nx:6,nz:6,dx:.2,rimM:1.4,depthM:1}
const line={lengthM:4.8,diameterM:.054,opening:.8}

it.each([0,.034])('反复收阀，按两端实际水位复算机械能，初始自由落差 %s m',gap=>{
  const p=new WaterHammer({...line,target:0},spec)
  // Two finite water columns of different widths. Recompute the
  // gravitational potential directly from both masses, even as the
  // tailwater crosses the outlet. No energy read from world counters.
  const fall=1/48.4,rise=1/36,initial=.71+gap
  const potential=(kg:number)=>.5*9.81*((initial/fall-kg)**2*fall+kg*kg*rise)
  let total=0,worst=0,closed=0
  for(let i=0;i<460;i++){
    p.opening=i%46<27?line.opening:0
    const supply=initial-total*fall,tail=total*rise
    const kg=p.advance(supply-Math.max(gap,tail),.45*supply/fall,fall,rise,Math.max(0,gap-tail))
    if(!p.opening){
      expect(kg).toBe(0)
      if(Math.abs(p.surgePa)>1000)closed++
    }
    total+=kg
    const loss=p.diffusionJ+p.dissipatedJ+p.valveLossJ
    worst=Math.max(worst,Math.abs(potential(0)-potential(total)-p.energyJ-loss))
  }
  expect(closed).toBeGreaterThan(5)
  expect(total*rise).toBeGreaterThan(gap)
  expect(worst).toBeLessThan(1e-9)
})

it('自由射流按质量携带动量，限流、反射和余波均不增能',()=>{
  const p=new WaterHammer({...line,speedMps:110},spec)
  let total=0,kinetic=0,limited=0
  const fall=.05,h=.76
  for(let i=0;i<90;i++){
    const cap=i%6===2?.0002:.5
    const kg=p.advance(h-fall*total,cap,fall)
    expect(kg).toBeLessThanOrEqual(cap)
    if(kg===.0002)limited++
    total+=kg
    kinetic+=.5*kg*p.jetSpeed**2
    const drop=9.81*total*(h-.5*fall*total)
    expect(p.energyJ+p.diffusionJ+p.dissipatedJ+p.valveLossJ+kinetic).toBeCloseTo(drop,9)
  }
  expect(limited).toBeGreaterThan(0)
  expect(kinetic).toBeGreaterThan(0)
  const last=p.energyJ+p.dissipatedJ
  expect(p.advance(0,0)).toBe(0)
  expect(p.energyJ).toBe(0)
  expect(p.dissipatedJ).toBeCloseTo(last,12)
})

it('管壁、阀口和压力波扩散可从两段管道逐步汇总，重开后不重计',async()=>{
  const travel=new TravelWorlds()
  try{
    const original=await travel.visit('works',()=>createFieldWorld({
      props:[],obstacles:[],basins:[-1,1].map(x=>({...spec,center:vec3(x,0,0),pipe:{...line,speedMps:110}}))
    }))
    const p=vec3(-1,.14,0)
    const wand=original.openCast({id:1,ground:true,origin:p,aim:p,caster:()=>p})
    const start=travel.balance()
    const initial=original.frame.energy!.control.losses
    for(let t=0;t<134;t++){
      if(t===64)wand.call('set_gate',[p,0])
      const f=original.step(),e=f.energy!,b=travel.balance()
      const pipes=f.basins!.map(s=>s.pipe!)
      const read=(key:'waveJ'|'resistanceJ'|'valveLossJ'|'diffusionJ')=>pipes.reduce((s,p)=>s+p[key]!,0)
      expect(read('waveJ')).toBeCloseTo(e.waveJ,10)
      expect(read('resistanceJ')).toBeCloseTo(b.losses.pipeResistanceJ,10)
      expect(read('valveLossJ')).toBeCloseTo(b.losses.pipeValveJ,10)
      expect(read('diffusionJ')).toBeCloseTo(b.losses.pipeDiffusionJ,10)
      expect(Object.values(b.losses).reduce((s,v)=>s+v,0)).toBeCloseTo(b.dissipatedJ,8)
    }
    wand.clearCast()
    const end=travel.balance()
    expect(end.losses.pipeResistanceJ).toBeGreaterThan(0)
    expect(end.losses.pipeValveJ).toBeGreaterThan(0)
    expect(end.losses.pipeDiffusionJ).toBeGreaterThan(0)
    expect(initial).toEqual(start.losses)
    expect(initial.pipeDiffusionJ).toBe(0)
    const replacement=await travel.visit('works',()=>createFieldWorld({props:[],obstacles:[]}),true)
    replacement.step()
    expect(travel.balance().losses).toEqual(end.losses)
    expect(travel.balance().dissipatedJ).toBe(end.dissipatedJ)
  }finally{travel.dispose()}
})
