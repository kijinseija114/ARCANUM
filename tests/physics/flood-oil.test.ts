import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {Outdoors} from '../../src/world/outdoors'
import {Atmosphere} from '../../src/world/atmosphere'
import {EnergyLedger} from '../../src/world/energy'
import {GroundOil} from '../../src/world/ground-oil'
import {AMBER} from '../../src/world/fuel'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'
import {emptyTransport} from '../../src/world/frontier'

const still=vec3(0,0,0)
function reach(){
  const field={obstacles:[],props:[]}
  const out=new Outdoors(field,{radius:5},()=>{throw Error('河道上没有构件')})
  const air=new Atmosphere(),oil=new GroundOil(field,[])
  const m=emptyMatter(),e=new EnergyLedger(),edge=out.grid.frontier
  air.outdoors=out
  oil.connect(out,e)
  const step=()=>oil.step([],new Map(),air,[],m)
  return {out,oil,m,e,edge,step}
}
function bend(){
  const a=reach(),b=reach()
  a.edge.link(1,0,0,()=>b.edge)
  b.edge.link(0,1,0,()=>a.edge)
  a.out.water.receive(4.5,.5,300,liquidHeat(300,25))
  b.out.water.receive(-.5,-4.5,300,liquidHeat(300,25))
  a.edge.publish()
  b.edge.publish()
  return {a,b}
}

describe('河面的浮油',()=>{
  it('油水靠相对速度牵引，静水不送油，流动时反冲与混合损失都能复算',()=>{
    const {a}=bend(),w=a.out.water,i=a.out.grid.at(4.5,.5)
    const p={vx:0,vz:0}
    expect(w.skim(i,p,.2,1/60)).toBe(0)
    w.drive(vec3(4.5,.3,.5),vec3(1,0,1),1350,true,()=>0)
    const v=w.velocity(i)!,before=w.mechanical()
    const loss=w.skim(i,p,.2,1/60)
    expect(loss).toBeGreaterThan(0)
    const u=w.velocity(i)!
    expect(u[0]).toBeLessThan(v[0])
    expect(.2*p.vx+300*u[0]).toBeCloseTo(300*v[0],10)
    expect(.2*p.vz+300*u[1]).toBeCloseTo(300*v[1],10)
    expect(w.mechanical()+.1*(p.vx**2+p.vz**2)+loss).toBeCloseTo(before,9)
  })

  it('油水剪切耗散回到河水，局部汽化由实际接触热支付，整格水仍凉',()=>{
    const touch=(temperature:number)=>{
      const {a}=bend(),kg=.032,p=vec3(4.5,.30,.5)
      const i=a.out.grid.at(p.x,p.z),w=a.out.water
      const fuel=kg*AMBER.fuel,heat=(temperature-20)*AMBER.cp*kg
      a.oil.release(p,vec3(.55,0,-.25),kg,heat,false)
      const start=a.out.snapshot(still)
      a.step()
      const d=a.oil.snapshot()[0],f=a.out.snapshot(still),m=a.m
      expect(d.floating).toBe(true)
      expect(m.riverHeatJ).toBeGreaterThan(0)
      expect(a.e.solverLossJ).toBeLessThan(1e-9)
      expect(w.temperature(i)).toBeLessThan(26)
      expect(f.waterKg+f.steamKg!).toBeCloseTo(300,10)
      expect(f.steamKg).toBeCloseTo(m.evaporatedKg,11)
      expect(d.kg+f.chemicalJ/AMBER.fuel+(m.fuelBurnedKg??0)).toBeCloseTo(kg,11)
      const total=f.thermalJ+d.heatJ+m.ambientJ+f.chemicalJ+d.kg*AMBER.fuel+m.gasWorkJ-m.riverHeatJ!
      expect(total).toBeCloseTo(start.thermalJ+start.chemicalJ+heat+fuel,6)
      return {steam:f.steamKg!,burning:d.burning}
    }
    expect(touch(79).steam).toBe(0)
    const hot=touch(155),fire=touch(400)
    expect(hot.steam).toBeGreaterThan(0)
    expect(hot.burning).toBe(false)
    expect(fire.burning).toBe(true)
    expect(fire.steam).toBeGreaterThan(hot.steam)
  })

  it('燃烧油膜随洪水过弯，途中属于队列，入境后仍放热且只交付一次',()=>{
    const {a,b}=bend()
    const kg=.032
    a.oil.release(vec3(4.45,.30,.5),still,kg,kg*AMBER.cp*70,true)
    a.out.water.drive(vec3(4.5,.3,.5),vec3(1,0,0),1350,true,()=>0)
    a.step()
    const first=a.oil.snapshot()[0]
    expect(first).toMatchObject({floating:true,burning:true})
    expect(first.velocity.x).toBeGreaterThan(.1)
    for(let i=0;i<50&&a.oil.snapshot().length;i++)a.step()
    expect(a.oil.snapshot()).toHaveLength(0)
    expect(b.oil.snapshot()).toHaveLength(0)
    const book={sent:emptyTransport(),delivered:emptyTransport(),pending:emptyTransport()}
    a.edge.tally(book)
    b.edge.tally(book)
    expect(book.pending.oilKg+a.m.fuelBurnedKg!).toBeCloseTo(kg,10)
    expect(book.pending.oilKg).toBe(book.sent.oilKg)
    expect(book.pending.heatJ).toBeGreaterThan(0)
    expect(book.pending.oilMechanicalJ).toBeGreaterThan(0)
    b.edge.publish()
    b.out.receive(b.m,b.e)
    b.out.receive(b.m,b.e)
    expect(b.oil.snapshot()).toHaveLength(1)
    expect(b.oil.snapshot()[0].heatJ).toBeCloseTo(book.pending.heatJ,10)
    expect(b.e.transportJ+a.e.transportJ).toBeCloseTo(0,10)
    const before=b.out.water.heat[b.out.grid.at(-.5,-4.5)]
    b.step()
    const d=b.oil.snapshot()[0]
    expect(d.burning&&d.floating).toBe(true)
    expect(d.velocity.z).toBeGreaterThan(1)
    expect(d.position.x).toBeCloseTo(-.5,5)
    expect(d.position.z).toBeGreaterThan(-5)
    expect(d.kg+a.m.fuelBurnedKg!+b.m.fuelBurnedKg!).toBeCloseTo(kg,10)
    expect(b.out.water.heat[b.out.grid.at(-.5,-4.5)]).toBeGreaterThan(before)
  })

  it('接收区拒绝新油滴时，上游保留原滴，不送出油或凭空产生热',()=>{
    const {a,b}=bend()
    b.edge.oilPort!.reserve=()=>false
    a.oil.release(vec3(4.994,.3,.5),vec3(1.6,0,0),.022,0)
    a.step()
    const d=a.oil.snapshot()[0]
    expect(d.position.x).toBeLessThan(5)
    const vapor=a.out.air.chemicalJ/AMBER.fuel
    expect(vapor).toBeGreaterThan(0)
    expect(d.kg+vapor).toBeCloseTo(.022,12)
    const heat=a.out.water.snapshot().thermalJ+d.heatJ+a.out.air.heatJ+a.out.air.latentJ+a.m.ambientJ
    expect(heat).toBeCloseTo(liquidHeat(300,25),6)
    b.edge.publish()
    expect(b.edge.waiting).toBe(false)
    expect(a.edge.snapshot()).toBeUndefined()
  })
})
