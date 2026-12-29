import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Outdoors} from '../../src/world/outdoors'
import {ambient,latent} from '../../src/world/air-mixture'
import {AMBER,AmberLayer} from '../../src/world/fuel'
import {EnergyLedger} from '../../src/world/energy'
import {emptyMatter} from '../../src/world/thermal'

const calm=vec3(0,0,0)
describe('不同成分随同一气团迁移',()=>{
  it('跨区转向，蒸汽、油气、未燃热值、烟尘和热量都恰好交接一次',()=>{
    const g=new OutdoorGrid(6),h=new OutdoorGrid(5)
    const a=new OutdoorAir(g),b=new OutdoorAir(h)
    const u=vec3(4,0,0),v=vec3(0,0,4)
    const e=new EnergyLedger(),m=emptyMatter()
    g.frontier.link(1,0,0,()=>h.frontier)
    h.frontier.link(0,1,0,()=>g.frontier)
    const load={steamKg:.07,fuelVaporKg:.012,gasFuelJ:135000}
    const p=vec3(5.5,4.25,.5)
    a.emit(g.at(5.5,.5),.044,.13,0,p.y)
    ambient(m,load,1)
    a.retain(a.layer(p),load,m)
    const input=a.warm(g.at(5.5,.5),p.y,54000)
    let count=0
    for(let t=0;t<32;t++){
      a.advance(1/15,u,m,e)
      b.advance(1/15,v,m,e)
      for(const [from,into] of [[g,a],[h,b]] as const){
        expect(from.frontier.waiting).toBe(false)
        from.frontier.publish()
        from.frontier.take(d=>{
          if(d.type!=='air')throw Error('非空气载荷')
          into.receive(d.index,d.parcel,e)
          count++
        })
        from.frontier.take(()=>{throw Error('重复投递')})
      }
      const x=a.snapshot(u),y=b.snapshot(v)
      expect(x.smokeKg+x.smokeOutKg+y.smokeKg+y.smokeOutKg).toBeCloseTo(.044,10)
      expect(x.steamKg+y.steamKg+m.escapedSteamKg).toBeCloseTo(.07,10)
      expect(x.fuelVaporKg+y.fuelVaporKg+(m.escapedFuelKg??0)).toBeCloseTo(.012,10)
      expect(x.gasFuelJ+y.gasFuelJ+(m.escapedFuelJ??0)).toBeCloseTo(load.gasFuelJ,6)
      expect(a.heatJ+b.heatJ+a.latentJ+b.latentJ+m.ambientJ+m.gasWorkJ).toBeCloseTo(input+latent(load),5)
    }
    const x=g.frontier.snapshot()!,y=h.frontier.snapshot()!
    expect(count).toBeGreaterThan(0)
    expect(x.outgoing).toEqual(y.incoming)
    expect(y.outgoing).toEqual(x.incoming)
    expect(y.incoming.steamKg).toBeGreaterThan(.05)
    expect(y.incoming.fuelVaporKg).toBeGreaterThan(.009)
    expect(y.incoming.gasFuelJ).toBeGreaterThan(105000)
    expect(y.incoming.heatJ).toBeGreaterThan(150000)
    expect(b.snapshot(v).air.some(c=>c.z> -1&&c.layers!.some(s=>(s.steamKg??0)>.00001))).toBe(true)
  })

  it('热液面挥发的油气能在同一格冷表面重新凝结，潜热和热值各计一次',()=>{
    const out=new Outdoors({props:[],obstacles:[]},{radius:5},()=>{throw Error('无构件')})
    const m=emptyMatter(),point=vec3(.5,1,.5)
    const film={out,point}
    class Patch extends AmberLayer { get area(){return 1} }
    const hot=new Patch(.22,.22*AMBER.cp*214)
    const cold=new Patch(.33,-.33*AMBER.cp*36)
    const mass=hot.kg+cold.kg
    const heat=hot.energy+cold.energy
    hot.exchange(undefined,m,.6,film)
    const emitted=out.air.vapour(point,'fuel_vapor_at')*2
    expect(emitted).toBeGreaterThan(.0001)
    expect(m.escapedFuelKg).toBeCloseTo(0,10)
    cold.exchange(undefined,m,.6,film)
    const a=out.air.snapshot(calm)
    expect(cold.kg).toBeGreaterThan(.33)
    expect(a.fuelVaporKg).toBeLessThan(emitted)
    expect(cold.kg+hot.kg+a.fuelVaporKg).toBeCloseTo(mass,10)
    expect(out.air.chemicalJ+AMBER.fuel*(cold.kg+hot.kg)).toBeCloseTo(mass*AMBER.fuel,6)
    expect(out.air.heatJ+out.air.latentJ+hot.energy+cold.energy+m.ambientJ).toBeCloseTo(heat,6)
  })
})
