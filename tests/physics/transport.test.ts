import {it,expect,describe} from 'vitest'
import {vec3} from '../../src/contracts'
import {emptyTransport} from '../../src/world/frontier'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Overland} from '../../src/world/overland'
import {Embers} from '../../src/world/embers'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'

const still=vec3(0,0,0)
const stone={x:-5.83,z:0,base:0,halfX:.02,halfZ:6,height:12}
function pair(){
  const a=new OutdoorGrid(6),b=new OutdoorGrid(6)
  a.frontier.link(1,3,0,()=>b.frontier)
  b.frontier.link(3,1,0,()=>a.frontier)
  return {a,b,i:a.at(5.5,.5)}
}

describe('交界面的几何与通量',()=>{
  it('大流量洪水之后的微量辐射按批次累计，三份账都保留小数',()=>{
    const {a,b,i}=pair(),dest=a.frontier.facing(1,i)!
    const initial=2**32,packet=2**-23,batch=256
    a.frontier.water(dest,{kg:10000,heatJ:initial,mechanicalJ:100,sediment:0,speed:0})
    let pulses=0
    for(let step=1;step<=8;step++){
      for(let n=0;n<batch;n++)a.frontier.warm(dest,packet)
      const expected=initial+step*batch*packet
      const pending=emptyTransport()
      b.frontier.inTransit(pending)
      expect(pending.heatJ).toBe((step===1?initial:0)+batch*packet)
      expect(a.frontier.snapshot()!.outgoing.heatJ).toBe(expected)
      b.frontier.publish()
      b.frontier.take(d=>{if(d.type==='radiant')pulses++})
      expect(b.frontier.snapshot()!.incoming.heatJ).toBe(expected)
    }
    expect(pulses).toBe(8*batch)
  })

  it('气柱按实际海拔裁剪。低处的烟不钻入高岸，热量、蒸汽和缺氧量使用相同份额',()=>{
    const {a,b,i}=pair()
    b.bed.fill(1)
    b.frontier.publish()
    const parcel={u:1,v:2,w:3,height:1,mass:2,smoke:.016,mist:.02,heatJ:200,missing:.04,
      vapours:{steamKg:.018,gasFuelJ:720,fuelVaporKg:1e-5}}
    expect(a.frontier.air(1,i,parcel)).toEqual({sent:.5,sky:0})
    expect(a.frontier.air(1,i,{...parcel,height:2.75})).toEqual({sent:1,sky:0})
    const bands:number[]=[]
    b.frontier.publish()
    b.frontier.take(d=>{
      if(d.type!=='air')throw Error('只应有气流')
      const p=d.parcel
      bands.push(p.height)
      const k=p.mass/parcel.mass
      expect(p.heatJ).toBeCloseTo(k*parcel.heatJ,8)
      expect(p.missing).toBeCloseTo(k*parcel.missing,8)
      expect(p.vapours!.steamKg).toBeCloseTo(k*parcel.vapours.steamKg,8)
      expect(p.vapours!.gasFuelJ).toBeCloseTo(k*parcel.vapours.gasFuelJ,8)
    })
    expect(bands).toEqual([1,1,2.75])
    const totals=b.frontier.snapshot()!.incoming
    expect(totals.smokeKg).toBeCloseTo(.024,9)
    expect(totals.kineticJ).toBeCloseTo(21,9)
    b.bed.fill(-1)
    b.frontier.publish()
    expect(a.frontier.air(1,i,{...parcel,height:10})).toEqual({sent:.5,sky:.5})
  })

  it.each(['left','right'])('边界任一侧的墙能阻断烟气与洪水，墙倒后才能通行 · %s',which=>{
    const {a,b,i}=pair()
    const air=new OutdoorAir(a),w=new Overland(a),m=emptyMatter()
    const wall=which==='left'?a:b
    wall.barriers([{...stone,x:which==='left'?5.83:-5.83}])
    a.frontier.publish()
    b.frontier.publish()
    air.emit(i,1)
    w.receive(5.5,.5,1000,liquidHeat(1000,14))
    const tick=()=>{
      air.advance(1/15,still,m)
      w.advance(1/15,m)
    }
    tick()
    expect(a.frontier.snapshot()).toBeUndefined()
    const f=air.snapshot(still)
    expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(1,12)
    expect(w.snapshot().waterKg+w.snapshot().soilKg).toBeCloseTo(1000,9)
    wall.barriers([])
    a.frontier.publish()
    b.frontier.publish()
    tick()
    const sent=a.frontier.snapshot()!.outgoing
    expect(sent.waterKg).toBeGreaterThan(1)
    expect(sent.smokeKg).toBeGreaterThan(.001)
    const next=air.snapshot(still)
    expect(next.smokeKg+next.smokeOutKg+sent.smokeKg).toBeCloseTo(1,12)
    const lake=w.snapshot()
    expect(lake.waterKg+lake.soilKg+lake.waterOutKg+sent.waterKg).toBeCloseTo(1000,9)
  })

  it.each([false,true])('飞火过境后继续扫描余下飞行段，不能穿过贴边的薄墙 · %s',blocked=>{
    const {a,b}=pair(),m=emptyMatter()
    if(blocked)b.barriers([stone])
    const embers=new Embers(b,new OutdoorAir(b),new Overland(b))
    const p=vec3(5.95,2,.49)
    a.frontier.ash(p,vec3(6.01,2,.51),{position:p,velocity:vec3(9,0,3),age:.7,heatJ:2600},vec3(6.47,2,.67))
    b.frontier.publish()
    b.frontier.take(d=>{
      if(d.type!=='ash')throw Error('只应有余烬')
      embers.arrive(d.parcel,m,()=>0)
    })
    const f=embers.snapshot()
    expect(f.length).toBe(blocked?0:1)
    if(!blocked){
      expect(f[0].position.x).toBeCloseTo(-5.53,6)
      expect(f[0].position.z).toBeCloseTo(.67,6)
    }
    expect(m.ambientJ+(f[0]?.heatJ??0)).toBe(2600)
  })
})
