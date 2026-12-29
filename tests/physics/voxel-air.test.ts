import {describe,expect,it} from 'vitest'
import {airMid,vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {emptyMatter} from '../../src/world/thermal'

const still=vec3(0,0,0)
function plume(sign:number,roof=0,heat=0) {
  const grid=new OutdoorGrid(7),a=new OutdoorAir(grid),m=emptyMatter()
  const p=vec3(.5,3.8,.5),i=grid.at(p.x,p.z)
  if(roof)grid.barriers([{x:0,z:0,halfX:roof,halfZ:7,base:5.03,height:5.29}])
  a.emit(i,1,0,0,p.y)
  if(heat)a.warm(i,p.y,heat)
  let loss=0,input=0
  for(let t=0;t<36;t++){
    if(sign&&t%12===0){
      const k=a.gust(p,vec3(0,sign,0),1200,true,()=>0,true)
      expect(k.impulse.y*sign).toBeGreaterThan(0)
      input+=k.change
    }
    loss+=a.advance(1/15,still,m)
    expect(a.flow.after).toBeLessThanOrEqual(a.flow.before+1e-10)
    if(!t&&sign)expect(a.flow.after).toBeLessThan(.35*a.flow.before)
  }
  const f=a.snapshot(still)
  const mass=airMid.map(()=>0)
  for(const c of f.air)for(const s of c.layers!)mass[s.band]+=s.smokeKg
  expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(1,9)
  expect(a.kineticJ+loss-input).toBeCloseTo(m.gasWorkJ,6)
  expect(a.heatJ+m.ambientJ+m.gasWorkJ).toBeCloseTo(heat,6)
  return {low:mass[0],above:mass.slice(3).reduce((x,y)=>x+y,0),escaped:f.smokeOutKg,
    height:mass.reduce((x,y,i)=>x+airMid[i]*y,0)/f.smokeKg}
}

it('倒塌后只重读受遮蔽的烟柱，旧帧的风、烟和耗氧不变',()=>{
  const g=new OutdoorGrid(6),a=new OutdoorAir(g),wind=vec3(2,0,0)
  for(const z of [.5,4.5]){
    const i=g.at(.5,z)
    a.emit(i,.005)
    a.draw(i,.001)
  }
  const before=a.snapshot(wind)
  const barrier={x:0,z:0,halfX:.06,halfZ:1.2,base:0,height:3}
  g.barriers([barrier])
  const after=a.snapshot(wind)
  expect(after.air[1]).toBe(before.air[1])
  expect(after.air[0].windX).toBeLessThan(before.air[0].windX)
  expect(before.air[0].windX).toBe(2)
  expect(after.oxygenBalance).toEqual(before.oxygenBalance)
  expect(after.smokeKg).toBe(before.smokeKg)
  g.bed[g.at(.5,4.5)]=-.15
  g.barriers([])
  const cut=a.snapshot(wind)
  expect(cut.air[0].windX).toBe(2)
  expect(cut.air[1].ground).toBe(-.15)
  expect(before.air[1].ground).toBe(0)
  a.emit(g.at(.5,.5),.002)
  expect(a.snapshot(wind).smokeKg).toBeCloseTo(.012,12)
  expect(before.smokeKg).toBeCloseTo(.01,12)
})

describe('三维气流与屋面',()=>{
  it.each([false,true])('墙体和台基相接不漏烟，开窗和拆墙后烟从实孔排出。逆序 %s',reverse=>{
    const g=new OutdoorGrid(6),a=new OutdoorAir(g),wind=vec3(3,0,0)
    const i=g.at(1.5,.5)
    const slab={x:0,z:0,halfX:2.08,halfZ:2.08}
    const front={x:2,z:0,halfX:.06,halfZ:2.05}
    const casing=[
      {...slab,base:0,height:.32},{...slab,base:3.8,height:4},
      {...front,x:-2,base:.32,height:3.8},
      ...[-2,2].map(z=>({x:0,z,halfX:2.06,halfZ:.06,base:.32,height:3.8})),
    ]
    const lower={...front,base:.32,height:.96},upper={...front,base:1.6,height:3.8}
    const sash={...front,base:.95,height:1.6}
    const update=(parts:typeof lower[])=>{
      const all=[...casing,...parts]
      g.barriers(reverse?all.reverse():all)
      for(let t=0;t<12;t++)a.advance(1/15,wind)
      const f=a.snapshot(wind)
      expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(.05,9)
      return f.smokeOutKg+f.air.reduce((n,p)=>n+(Math.max(Math.abs(p.x),Math.abs(p.z))>2?p.smoke+p.plume:0),0)
    }
    a.emit(i,.05,0,0,1.3)
    expect(update([lower,upper,sash])).toBeCloseTo(0,10)
    expect(g.airX[i]).toBe(0)
    expect(g.sillX[i]).toBe(4)
    const vent=update([lower,upper])
    expect(vent).toBeGreaterThan(.0001)
    expect(g.airX[i]).toBeCloseTo(.32)
    expect(g.sillX[i]).toBe(.96)
    expect(update([])).toBeGreaterThan(vent)
    expect(g.sillX[i]).toBe(.32)
  })
  it('压力校正削减散度，反向引风会把同一层烟压回呼吸带',()=>{
    const up=plume(1),down=plume(-1)
    expect(up.height).toBeGreaterThan(7)
    expect(up.escaped).toBeGreaterThan(.25)
    expect(down.height).toBeLessThan(2)
    expect(down.low).toBeGreaterThan(.7)
  })
  it('实心薄屋面封住竖向通量，截短的檐板允许烟绕行',()=>{
    expect(plume(1,7).above).toBe(0)
    expect(plume(1,1).above).toBeGreaterThan(.25)
  })
  it('冷烟无风也有微弱竖向扩散，浮升要从显热支出机械功',()=>{
    const cold=plume(0),warm=plume(0,0,450000)
    expect(cold.above).toBeGreaterThan(0)
    expect(warm.height).toBeGreaterThan(cold.height+.7)
  })
  it('同一坡面顺坡和逆坡的近地风得到相反的竖向速度',()=>{
    const g=new OutdoorGrid(9),a=new OutdoorAir(g)
    for(let j=0;j<g.count;j++)g.bed[j]=.27*g.x[j]
    for(const sign of [1,-1]){
      const wind=vec3(sign*3,0,0)
      a.advance(1/15,wind)
      expect(a.sample(vec3(.5,1,.5),wind).y*sign).toBeGreaterThan(.2)
    }
    a.advance(1/15,still)
    expect(a.sample(vec3(.5,1,.5),still)).toEqual(still)
  })
})
