import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Outdoors} from '../../src/world/outdoors'
import {emptyMatter} from '../../src/world/thermal'
import {EnergyLedger} from '../../src/world/energy'
import {liquidHeat} from '../../src/world/water-heat'
import {emptyTransport} from '../../src/world/frontier'
import {latent} from '../../src/world/air-mixture'

function corner(reverse:boolean,mass:number,depth:number,speed:number){
  const o=new Outdoors({props:[],obstacles:[]},{radius:5},()=>{throw Error('空地')})
  const border=o.grid.frontier,west=new OutdoorGrid(5),north=new OutdoorGrid(5)
  west.frontier.link(1,3,0,()=>border)
  north.frontier.link(2,0,0,()=>border)
  o.water.receive(-4.5,-4.5,100,liquidHeat(100,20))
  border.publish()
  const vault=new EnergyLedger(),matter=emptyMatter(),still=vec3(0,0,0)
  const base=o.snapshot(still)
  const vapours={steamKg:.0002,fuelVaporKg:.0003,gasFuelJ:100}
  // Both sends see the published 10 cm pool, not the bore still in the
  // neighbouring outbox. 95% of a dry two-metre column can cross.
  const share=1.9/(2-depth)
  const faces=[[west,1,9,1],[north,2,90,-1]] as const
  for(const [source,side,i,sign] of reverse?[...faces].reverse():faces){
    const f=source.frontier,dest=f.facing(side,i)!
    expect(dest.index).toBe(0)
    const sent=f.air(side,i,{height:1,mass,u:5*sign,v:3*sign,w:-5*sign,smoke:.02,mist:.004,
      missing:.015,heatJ:1200*sign,vapours},depth)
    expect(sent!.sent).toBeCloseTo(share,12)
    expect(sent!.sky).toBe(0)
    f.water(dest,{kg:40,sediment:2,heatJ:liquidHeat(40,sign>0?50:10),
      speed,lateral:speed*sign,mechanicalJ:105})
  }
  border.publish()
  o.receive(matter,vault)
  o.receive(matter,vault)
  const report={sent:emptyTransport(),delivered:emptyTransport(),pending:emptyTransport()}
  border.tally(report)
  const final=o.snapshot(still)
  expect(report.delivered.kineticJ).toBeCloseTo(59*mass*share,9)
  expect(report.delivered.heatJ).toBeCloseTo(2*share*latent(vapours)+liquidHeat(80,30),5)
  expect(final.smokeKg).toBeCloseTo(.04*share,12)
  expect(final.steamKg).toBeCloseTo(.0004*share,12)
  expect(final.gasFuelJ).toBeCloseTo(200*share,6)
  expect(o.air.oxygen(0)).toBeCloseTo(1-.03*share/(2*1.2*.232),9)
  const hydraulic=matter.riverHeatJ??0,aerodynamic=matter.airMixJ!
  expect(aerodynamic).toBeCloseTo(59*mass*share,9)
  // Insufficient head clips the jet itself. Only the slower inlet has
  // surplus mechanical energy after lifting the water and grains.
  if(speed>1)expect(hydraulic).toBeCloseTo(0,9)
  else expect(hydraulic).toBeGreaterThan(80)
  expect(final.mixingJ).toBeCloseTo(hydraulic,9)
  expect(final.thermalJ-base.thermalJ).toBeCloseTo(report.delivered.heatJ+hydraulic+aerodynamic,5)
  expect(final.mechanicalJ-base.mechanicalJ+vault.solverLossJ+hydraulic+aerodynamic).toBeCloseTo(vault.transportJ,8)
  expect(vault.transportJ).toBeCloseTo(210+59*mass*share,8)
  expect(final.sedimentKg).toBeCloseTo(4)
  expect(final.waterKg).toBeCloseTo(180)
  return {air:o.air.sample(vec3(-4.5,1,-4.5),still),current:o.water.velocity(0),loss:vault.solverLossJ}
}

describe('相邻地区同时向同一角落输送水、悬沙、烟、热量与动量',()=>{
  it.each([[.6,.1,9],[1.9,.1,9],[.6,0,9],[1.9,0,9],[.6,.1,.45],[1.9,0,.45]])(
    '每股 %s kg 气流从 %s 米水位同时进入同一格，射流速度 %s m/s',(mass,depth,speed)=>{
    const a=corner(false,mass,depth,speed)
    expect(a).toEqual(corner(true,mass,depth,speed))
    expect(a.air).toEqual(vec3(0,0,0))
    expect(a.current![0]).toBeCloseTo(a.current![1],10)
    expect(a.current![0]).toBeGreaterThan(0)
  })
})
