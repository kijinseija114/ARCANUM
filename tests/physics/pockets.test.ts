import {describe,expect,it} from 'vitest'
import {vec3,type WorldFrame} from '../../src/contracts'
import {createFieldWorld,type VesselSpec} from '../../src/world'
import {Cargo,Pocket,stocks} from '../../src/world/cargo'
import {HydraulicCircuit,partition} from '../../src/world/pockets'
import {emptyMatter} from '../../src/world/thermal'
import {AMBER} from '../../src/world/fuel'
import {Chamber} from '../../src/world/atmosphere'
import {liquidHeat} from '../../src/world/water-heat'

const center=vec3(0,.242,0)
const left=vec3(-.3,.39,0),right=vec3(.3,.39,0),origin=vec3(-.3,.95,0)
const trap:VesselSpec={center,dx:.15,dryKg:12,layers:[['#####'],['#...#'],['^...^']],waterKg:18,
  oilKg:.3,oilTemperatureC:90,lid:0}
const start=(extra:Partial<VesselSpec>={})=>createFieldWorld({obstacles:[],props:[],vessels:[{...trap,...extra}]})
function inventory(f:WorldFrame){
  const v=f.vessels![0],m=f.matter!
  return v.heatJ+v.gasJ!+v.oilJ!+v.gasFuelJ!+v.oilKg!*AMBER.fuel
    +m.ambientJ+(m.escapedFuelJ??0)-m.heatingJ-(m.compressionJ??0)-(m.vesselHydraulicJ??0)
}

describe('液塞分腔与动态容器气相',()=>{
  it('水逆压回流只能花掉已有动能，退回流量时水、油和焓同步退回',()=>{
    const cells=[0,1,2].map(x=>new Cargo(vec3(x*.1,0,0),.1))
    const [a,b,c]=cells,stats=emptyMatter(),pockets:Pocket[]=[]
    a.neighbors.push(b);b.neighbors.push(a,c);c.neighbors.push(b)
    for(const cell of cells){
      cell.kg=cell===b?1:.4
      cell.heatJ=liquidHeat(cell.kg,27)
    }
    a.oil.kg=.02
    a.oil.energy=240
    partition(cells,pockets)
    expect(pockets).toHaveLength(2)
    c.pocket.gas.sensible=15
    const [h]=HydraulicCircuit.build(cells),flat=()=>0
    const total=()=>cells.reduce((s,c)=>s+c.heatJ+c.oil.energy,0)
    const initial=total()
    for(const kinetic of [0,.06]){
      h.sloshJ=kinetic
      h.begin(flat)
      h.saveFlow()
      a.prepare(1)
      a.moveWater(c,.02)
      a.moveOil(c,.004)
      h.limitFlow(flat)
      expect(c.waterReceived).toBeLessThan(.02)
      if(!kinetic) expect(c.waterReceived).toBe(0)
      else expect(c.waterReceived).toBeGreaterThan(0)
      expect(c.oilReceived).toBeCloseTo(c.waterReceived*.2,11)
      expect(c.oil.energy).toBeCloseTo(c.oilReceived*12000,9)
      expect(a.kg+c.kg).toBeCloseTo(.8,11)
      expect(a.oil.kg+c.oil.kg).toBeCloseTo(.02,11)
      expect(total()).toBeCloseTo(initial,8)
      partition(cells,pockets,stats)
      h.finish(flat,stats)
      expect((stats.compressionJ??0)+h.sloshJ+total()-initial).toBeCloseTo(kinetic,8)
    }
  })
  it('密闭油面在容器内部挥发，空间增加但壶外没有活塞做功',()=>{
    const a=new Cargo(vec3(0,0,0),.1),stats=emptyMatter(),pockets:Pocket[]=[]
    a.oil.kg=.21
    a.oil.energy=70*a.oil.kg*AMBER.cp
    partition([a],pockets)
    const p=pockets[0],before=p.gas.volume
    const initial=a.oil.energy+p.gas.heat
    p.react(stats,[])
    p.resize(stats)
    expect(p.gas.fuelVaporKg).toBeGreaterThan(0)
    expect(p.gas.volume-before).toBeCloseTo(p.gas.fuelVaporKg/AMBER.density,11)
    expect(a.oil.energy+p.gas.heat).toBeCloseTo(initial,8)
    expect(stats.atmosphereWorkJ??0).toBe(0)
    expect(stats.compressionJ??0).toBe(0)
  })
  it('装液封住中格再放开，六类气体库存、潜热、压缩功、热历史均保留',()=>{
    const cells=[0,1,2].map(x=>new Cargo(vec3(x*.1,0,0),.1))
    const [a,b,c]=cells
    a.neighbors.push(b);b.neighbors.push(a,c);c.neighbors.push(b)
    const stats=emptyMatter(),pockets:Pocket[]=[]
    partition(cells,pockets)
    const g=pockets[0].gas
    g.sensible=4
    g.fuelVaporKg=.00001
    g.gasFuelJ=g.fuelVaporKg*AMBER.fuel
    g.steam=.00001
    g.smokeKg=.00002
    const sum=(key:typeof stocks[number])=>pockets.reduce((s,p)=>s+p.gas[key],0)
    const initial=stocks.map(sum)
    for(let i=0;i<30;i++) {
      b.kg=1;b.heatJ=liquidHeat(1,20)
      partition(cells,pockets,stats)
      expect(pockets.length).toBe(2)
      expect(a.pocket).not.toBe(c.pocket)
      expect(a.pocket.gas.dry).toBeCloseTo(.5*initial[0],10)
      const cold=c.pocket.gas.temperature
      a.pocket.gas.sensible+=2
      expect(c.pocket.gas.temperature).toBe(cold)
      b.kg=0;b.heatJ=0
      partition(cells,pockets,stats)
      expect(pockets.length).toBe(1)
      expect(a.pocket).toBe(c.pocket)
      stocks.forEach((key,k)=>expect(sum(key)).toBeCloseTo(initial[k]+(key==='sensible'?2*(i+1)+stats.compressionJ!:0),9))
    }
  })
  it('U 形管单侧升温，液塞先阻隔火焰，压差推动液体后气室连通',async()=>{
    const w=await start()
    try{
      const h=w.openCast({id:1,origin,ground:true,aim:left,caster:()=>origin})
      expect(h.call('pockets_at',[left])).toBe(2n)
      const energy=inventory(w.frame)
      for(let i=0;i<120;i++) w.step()
      expect(h.call('fuel_vapor_at',[left])).toBeGreaterThan(.01)
      expect(h.call('vessel_flame_at',[left])).toBe(false)
      const gasBefore=h.call('gas_volume_at',[left]) as number
      const oxygen=h.call('oxygen_at',[left]) as number
      h.call('heat_air',[left,320n])
      const first=w.step()
      expect(first.vessels![0].sloshJ).toBeGreaterThan(0)
      expect(first.matter!.vesselHydraulicJ).toBeGreaterThan(0)
      expect(first.effects.some(e=>e.type==='deflagration'&&e.position.x<0)).toBe(true)
      expect(h.call('vessel_flame_at',[left])).toBe(true)
      expect(h.call('vessel_flame_at',[right])).toBe(false)
      expect(h.call('gas_volume_at',[left])).toBeGreaterThan(gasBefore)
      expect(h.call('oxygen_at',[left])).toBeLessThan(oxygen)
      expect(h.call('vessel_pressure_at',[right])).toBeLessThan(h.call('vessel_pressure_at',[left]) as number)
      let joined=false,peakError=0
      for(let i=0;i<180;i++){
        const f=w.step(),v=f.vessels![0]
        joined ||= v.pockets!.length===1
        peakError=Math.max(peakError,Math.abs(inventory(f)-energy))
        expect(v.oilKg!+v.fuelVaporKg!+v.burnedOilKg!).toBeCloseTo(.3,9)
        expect(v.spilledOilKg).toBe(0)
        expect(v.kg+v.vaporKg!).toBeCloseTo(18,9)
        expect(v.pockets!.every(p=>p.oxygen>0 && p.dryKg>=p.fuelVaporKg && p.pressurePa>0)).toBe(true)
      }
      expect(joined).toBe(true)
      expect(peakError).toBeLessThan(1e-6)
      expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(1)
    }finally{w.dispose()}
  })
  it('未达到点火温度时同一液塞只被压差推动，无气相燃烧',async()=>{
    const w=await start()
    try{
      const h=w.openCast({id:2,origin,ground:true,aim:left,caster:()=>origin})
      for(let i=0;i<120;i++) w.step()
      h.call('heat_air',[left,100n])
      for(let i=0;i<120;i++)w.step()
      const v=w.frame.vessels![0]
      expect(v.fuelVaporKg).toBeGreaterThan(0)
      expect(v.burnedOilKg).toBe(0)
      expect(v.pockets!.length).toBe(2)
      expect(h.call('gas_volume_at',[left])).toBeGreaterThan(h.call('gas_volume_at',[right]) as number)
    }finally{w.dispose()}
  })
  it('密闭燃烧耗氧后熄灭，仍有液态油和可燃蒸气，开盖重新供氧并向外散热',async()=>{
    const w=await start({oilTemperatureC:300})
    try{
      const h=w.openCast({id:3,origin,ground:true,aim:left,caster:()=>origin})
      const initial=inventory(w.frame)
      for(let i=0;i<300;i++)w.step()
      const f=w.frame,v=f.vessels![0]
      expect(v.gasBurnJ).toBe(0)
      expect(v.burnedOilKg).toBeGreaterThan(.0005)
      expect(v.fuelVaporKg).toBeGreaterThan(0)
      expect(f.matter!.oxygenUsedKg).toBeGreaterThan(0)
      expect(h.call('oxygen_at',[left])).toBeLessThan(.15)
      expect(inventory(f)).toBeCloseTo(initial,5)
      h.call('set_lid',[left,1])
      for(let i=0;i<90;i++)w.step()
      const post=w.frame.vessels![0]
      expect(post.escapedOilKg).toBeGreaterThan(0)
      expect(post.pressurePa).toBeLessThan(v.pressurePa!)
      expect(post.oilKg!+post.fuelVaporKg!+post.burnedOilKg!+post.escapedOilKg!).toBeCloseTo(.3,9)
      expect(h.call('oxygen_at',[left])).toBeGreaterThan(.15)
      expect(inventory(w.frame)).toBeCloseTo(initial,5)
    }finally{w.dispose()}
  })
  it('冷油表面吸收过饱和蒸气并返回潜热，室内开口输运组分而不计室外流失',()=>{
    const cell=new Cargo(center,.1)
    cell.oil.kg=.2
    const p=new Pocket([cell]),stats=emptyMatter()
    cell.pocket=p
    const gas=p.gas
    gas.fuelVaporKg=.00005
    gas.dry+=gas.fuelVaporKg
    gas.gasFuelJ=gas.fuelVaporKg*AMBER.fuel
    const sum=cell.oil.energy+gas.heat
    p.react(stats,[])
    expect(cell.oil.kg).toBeGreaterThan(.2)
    expect(stats.fuelCondensedKg).toBeGreaterThan(0)
    expect(cell.oil.energy+gas.heat).toBeCloseTo(sum,9)
    const room=new Chamber({center,half:vec3(1,1,1),burstPa:1e6})
    const before=stocks.map(key=>gas[key]+room[key])
    p.ports.set(room,{dry:.01,wet:0})
    p.vent(1,stats)
    expect(room.fuelVaporKg).toBeGreaterThan(0)
    stocks.forEach((key,i)=>expect(gas[key]+room[key]).toBeCloseTo(before[i],9))
    expect(stats.escapedFuelKg??0).toBe(0)
  })
})
