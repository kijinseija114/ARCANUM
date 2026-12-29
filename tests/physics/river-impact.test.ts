import {expect,it} from 'vitest'
import {boreImpact,type MovingMass} from '../../src/world/river-impact'

const mass=(kg:number,speed:number)=>({kg,speed})
const momentum=(p:MovingMass)=>p.kg*p.speed
const energy=(p:MovingMass)=>.5*p.kg*p.speed**2

it('对冲水柱与木箱只用相对动能排水，作用前后河道轴线动量不变',()=>{
  for(const upstream of [mass(1300,1.2),mass(800,.1),mass(400,.9)]){
    for(const down of [mass(850,-.25),mass(1130,-1.2)]){
      for(const load of [mass(8,1.65),mass(40,.5)]){
        const p=momentum(upstream)+momentum(down)+momentum(load)
        const k=energy(upstream)+energy(down)+energy(load)
        const free=k-.5*p*p/(upstream.kg+down.kg+load.kg)
        expect(boreImpact([upstream],[down],load,free+.0001)).toBeUndefined()
        for(const share of [1e-6,.1,.85,.999999]){
          const work=free*share
          const hit=boreImpact([upstream],[down],load,work)!
          const a=mass(upstream.kg,hit.upstream[0]),b=mass(down.kg,hit.downstream[0]),c=mass(load.kg,hit.hull)
          expect(momentum(a)+momentum(b)+momentum(c)).toBeCloseTo(p,9)
          expect(energy(a)+energy(b)+energy(c)+work).toBeCloseTo(k,9)
          expect(energy(upstream)-energy(a)).toBeCloseTo(hit.transferJ,9)
          expect(energy(b)+energy(c)+work-energy(down)-energy(load)).toBeCloseTo(hit.transferJ,9)
        }
      }
    }
  }
})

it('顺流、背离或任意一侧断水时没有对冲功',()=>{
  const f=(a:number,b:number,kg=1000)=>boreImpact([mass(kg,a)],[mass(1000,b)],mass(8,1),1)
  expect(f(1,1)).toBeUndefined()
  expect(f(-1,-1)).toBeUndefined()
  expect(f(-1,1)).toBeUndefined()
  expect(f(1,-1,0)).toBeUndefined()
})

it('大箱子跨三列来水，按浸入体积分摊压力，不能把整股水的功算给每个底面',()=>{
  const up=[{kg:1050,speed:.2,weight:.06},mass(1070,.21),{kg:1040,speed:.19,weight:.06}]
  const down=up.map(c=>({...c,speed:-c.speed}))
  const load=mass(44,1.23),work=85
  expect(boreImpact([up[1]],[down[1]],load,work)).toBeUndefined()
  const hit=boreImpact(up,down,load,work)!
  const before=[...up,...down,load]
  const speed=[...hit.upstream,...hit.downstream,hit.hull]
  expect(Math.abs(speed[1]-up[1].speed)).toBeGreaterThan(Math.abs(speed[0]-up[0].speed))
  expect(before.reduce((s,p,i)=>s+p.kg*(speed[i]-p.speed),0)).toBeCloseTo(0,9)
  expect(before.reduce((s,p,i)=>s+.5*p.kg*(p.speed**2-speed[i]**2),0)).toBeCloseTo(work,9)
})

it('只有极小的边角浸水时，接近极限的压力冲量仍只花所需的功',()=>{
  const bank=[mass(1000,.24),{kg:1140,speed:.9,weight:1e-12}]
  const other=bank.map(p=>({...p,speed:-p.speed}))
  const e=bank.reduce((s,p)=>s+2*energy(p),0)
  for(const fraction of [.001,.5,.999999]){
    const hit=boreImpact(bank,other,mass(36,0),fraction*e)!
    const remaining=bank.reduce((s,p,i)=>s+.5*p.kg*(hit.upstream[i]**2+hit.downstream[i]**2),0)
    expect(remaining+fraction*e).toBeCloseTo(e,8)
    expect(hit.hull).toBeCloseTo(0,10)
  }
})
