import { describe, expect, it } from 'vitest'
import RAPIER from '@dimforge/rapier3d-compat'
import { Basin } from '../../src/world/basin'
import { basinGeometry } from '../../src/world/basin-spec'
import { Rooms } from '../../src/world/rooms'
import { vec3, WATER_LATENT_VAPOR_J_KG } from '../../src/contracts'
import { OutdoorGrid } from '../../src/world/outdoor-grid'
import { OutdoorAir } from '../../src/world/outdoor-air'
import { Overland } from '../../src/world/overland'
import { emptyMatter } from '../../src/world/thermal'
import { liquidHeat } from '../../src/world/water-heat'

const still=vec3(0,0,0)
describe('室外守恒输运',()=>{
  it('从水头差出发，水量和焓随下坡流动，土壤吸收后仍可汽化',()=>{
    const m=emptyMatter(),g=new OutdoorGrid(9)
    for(let i=0;i<g.count;i++) g.bed[i]=-.04*g.x[i]
    const plain=new Overland(g)
    plain.receive(0,0,44,liquidHeat(44,8))
    for(let i=0;i<60;i++) plain.advance(1/15,m)
    const s=plain.snapshot()
    expect(s.runoff.some(p=>p.x>2&&p.depthM>0)).toBe(true)
    expect(s.runoff.some(p=>p.x< -1)).toBe(false)
    expect(s.waterKg+s.soilKg+s.waterOutKg).toBeCloseTo(44,10)
    expect(s.thermalJ+m.ambientJ).toBeCloseTo(liquidHeat(44,8),5)
    expect(s.soilKg).toBeGreaterThan(0)
    let steam=0,q=0
    for(let i=0;i<g.count;i++) q+=plain.absorb(i,1e10,m,(_,kg)=>{steam+=kg})
    expect(steam+s.waterOutKg).toBeCloseTo(44,9)
    expect(q).toBeCloseTo(steam*(4180*92+WATER_LATENT_VAPOR_J_KG),4)
    expect(plain.snapshot().thermalJ+m.ambientJ).toBeCloseTo(liquidHeat(44,8)+q,4)
  })
  it('沿墙宽积分两面水头，同水位抵消，篱笆下沿和浸没上沿截断水压',()=>{
    const g=new OutdoorGrid(5),plain=new Overland(g)
    const wall={key:'wall',kind:'wall' as const,center:vec3(0,.35,0),half:vec3(1,.35,.07),yaw:Math.PI/2}
    for(const z of [-.5,.5])plain.receive(-.5,z,220,liquidHeat(220,20))
    expect(plain.pressureOn(wall).x).toBeCloseTo(9810*.22**2,6)
    expect(plain.pressureOn(wall).z).toBeCloseTo(0,7)
    expect(plain.pressureOn({...wall,clearance:.26}).x).toBe(0)
    expect(plain.pressureOn({...wall,clearance:.14}).x).toBeCloseTo(9810*.08**2,6)
    for(const z of [-.5,.5])plain.receive(.5,z,220,liquidHeat(220,20))
    expect(plain.pressureOn(wall).x).toBeCloseTo(0,7)
    for(const z of [-.5,.5])plain.receive(.5,z,600,liquidHeat(600,20))
    expect(plain.pressureOn(wall).x).toBeCloseTo(-9810*(.82**2-.12**2-.22**2),6)
  })
  it('地下排水带走同温焓，孔隙留水依旧能冷却根部',()=>{
    const g=new OutdoorGrid(4),m=emptyMatter(),plain=new Overland(g)
    const i=g.at(.5,.5)
    g.bed[i]=-1
    plain.receive(.5,.5,1.5,liquidHeat(1.5,43))
    for(let step=0;step<900;step++)plain.advance(1/15,m)
    const s=plain.snapshot()
    expect(s.waterOutKg).toBe(s.percolatedKg)
    expect(s.percolatedKg).toBeGreaterThan(.05)
    expect(s.soilKg).toBeGreaterThan(.32)
    expect(s.soilKg+s.percolatedKg).toBeCloseTo(1.5,10)
    expect(plain.temperature(i)).toBeCloseTo(43,8)
    expect(m.ambientJ).toBeCloseTo(liquidHeat(s.percolatedKg,43),5)
    expect(s.thermalJ+m.ambientJ).toBeCloseTo(liquidHeat(1.5,43),5)
  })
  it('岸外水头反超时只有破口接受回流，不把孔隙水抽回渠内',async()=>{
    await RAPIER.init()
    const physics=new RAPIER.World(vec3(0,-9.81,0))
    const {basins,walls}=basinGeometry([{center:vec3(.5,0,.5),dx:.2,nx:5,nz:5,depthM:.028,rimM:.22,bankCells:5}])
    const rooms=new Rooms(walls,basins),m=emptyMatter()
    const g=new OutdoorGrid(5,{props:[],obstacles:walls,basins})
    const b=new Basin(basins[0],physics,rooms)
    const plain=new Overland(g)
    try{
      plain.receive(1.5,.5,110,liquidHeat(110,78))
      const energy=()=>plain.snapshot().thermalJ+b.cells.reduce((s,c)=>s+c.heatJ,0)
      const initial=energy()
      const run=()=>{for(let i=0;i<15;i++)b.advance([],m,()=>false,undefined,plain)}
      run()
      expect(b.snapshot().capturedKg).toBe(0)
      const wall=rooms.panelAt(vec3(1.0125,.09,.5))!
      wall.broken=true
      run()
      const captured=b.snapshot().capturedKg
      expect(captured).toBeGreaterThan(2)
      expect(captured+plain.snapshot().waterKg).toBeCloseTo(110,8)
      expect(energy()).toBeCloseTo(initial,5)
      plain.advance(1/15,m)
      const before=plain.snapshot().soilKg
      plain.drain(1.5,.5,10000)
      expect(plain.snapshot().soilKg).toBe(before)
      expect(plain.snapshot().runoff.some(p=>p.x===.5&&p.z===.5)).toBe(false)
    }finally{physics.free()}
  })
  it('窄墙阻断低层横向通量和浅水，烟先越顶再随背风侧下沉气流回落',()=>{
    const m=emptyMatter(),g=new OutdoorGrid(8)
    g.barriers([{x:0,z:0,halfX:.045,halfZ:8,height:3}])
    const air=new OutdoorAir(g),plain=new Overland(g)
    plain.receive(-.5,.5,85,liquidHeat(85,20))
    air.emit(g.at(-.5,.5),1,0,600000)
    const downwind=()=>air.snapshot(still).air.filter(p=>p.x>0)
    const wind=vec3(2,0,0)
    const face=g.at(-.5,.5)
    for(let i=0;i<36;i++){
      plain.advance(1/15,m)
      air.advance(1/15,wind)
      expect(air.flow.x[face]).toBe(0)
      expect(air.flow.cx[face]).toBe(0)
      if(i===3){
        expect(downwind().some(p=>p.plume>0)).toBe(true)
        expect(downwind().every(p=>p.smoke===0)).toBe(true)
      }
    }
    expect(air.sample(vec3(.5,1,.5),wind).y).toBeLessThan(0)
    expect(downwind().some(p=>p.smoke>0)).toBe(true)
    const tall=new OutdoorAir(g)
    g.barriers([{x:0,z:0,halfX:.045,halfZ:8,height:12}])
    tall.emit(face,1,0,600000)
    for(let i=0;i<36;i++)tall.advance(1/15,wind)
    expect(tall.snapshot(wind).air.filter(p=>p.x>0).every(p=>p.smoke===0&&p.plume===0)).toBe(true)
    expect(plain.snapshot().runoff.every(p=>p.x<0)).toBe(true)
  })
  it('墙后近地常风减速，高处仍有风。改变来向和拆墙立即重算，不能误判为御风',()=>{
    const g=new OutdoorGrid(10),air=new OutdoorAir(g)
    const wall={x:0,z:0,halfX:.055,halfZ:5,base:0,height:3}
    const wind=vec3(4,0,0),point=vec3(.5,.75,.5)
    const speed=(x:number,y=1)=>air.sample(vec3(x,y,.5),wind).x
    g.barriers([wall])
    const blocked=speed(.5)
    expect(blocked).toBeGreaterThan(0)
    expect(blocked).toBeLessThan(1)
    expect(speed(3.5)).toBeGreaterThan(blocked)
    expect(speed(3.5)).toBeLessThan(4)
    expect(speed(-.5)).toBe(4)
    expect(speed(.5,6)).toBe(4)
    expect(air.sample(point,vec3(-4,0,0)).x).toBe(-4)
    expect(air.sample(point,vec3(4,0,4)).x).toBeGreaterThan(blocked)
    const near=g.at(.5,.5),mask=g.windMask(wind)!
    expect(mask[near]*4).toBeCloseTo(blocked,10)
    air.emit(near,.02)
    const col=air.snapshot(wind).air[0]
    expect(col.windX).toBeCloseTo(blocked,10)
    expect(col.gustX).toBe(0)
    expect(air.kineticJ).toBe(0)
    g.barriers([{...wall,base:1}])
    expect(speed(.5)).toBeGreaterThan(blocked)
    expect(speed(.5)).toBeLessThan(4)
    g.barriers([])
    expect(speed(.5)).toBe(4)
    expect(mask[near]*4).toBeCloseTo(blocked,10)
  })
  it('只有迎风面几何改变，背风处的烟团扩散距离就会改变，烟量仍闭合',()=>{
    function trial(shelter:boolean){
      const g=new OutdoorGrid(12),air=new OutdoorAir(g)
      if(shelter)g.barriers([{x:0,z:0,halfX:.08,halfZ:9,base:0,height:3}])
      air.emit(g.at(.5,.5),1)
      const wind=vec3(4,0,0)
      for(let i=0;i<15;i++)air.advance(1/15,wind)
      const f=air.snapshot(wind)
      expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(1,9)
      return f.air.reduce((s,c)=>s+c.x*c.smoke,0)/f.air.reduce((s,c)=>s+c.smoke,0)
    }
    expect(trial(true)).toBeLessThan(trial(false)-1)
  })
  it('屋脊拦下尚未爬高的烟，拆掉墙体后烟能穿过拱下',()=>{
    const g=new OutdoorGrid(10),air=new OutdoorAir(g)
    const wall={x:0,z:0,halfX:.045,halfZ:10,base:0,height:5}
    const beam={...wall,base:5,height:8.1}
    const wind=vec3(3,0,0)
    const across=()=>air.snapshot(wind).air.filter(p=>p.x>0).reduce((s,p)=>s+p.plume,0)
    const step=(n:number)=>{
      for(let i=0;i<n;i++)air.advance(1/15,wind)
      const s=air.snapshot(wind)
      expect(s.smokeKg+s.smokeOutKg).toBeCloseTo(1,9)
      expect(s.air.every(p=>p.plumeHeight<=10.01&&p.plumeHeight>=1.99)).toBe(true)
    }
    g.barriers([beam,wall])
    air.emit(g.at(-.5,.5),1,0,0,2.5)
    step(14)
    expect(across()).toBe(0)
    g.barriers([beam])
    step(8)
    expect(across()).toBeGreaterThan(.34)
  })
  it('横杆有净空时浅水流过，坍落在地后挡住下一股水',()=>{
    const m=emptyMatter(),g=new OutdoorGrid(8)
    const across=(base:number)=>{
      const plain=new Overland(g)
      g.barriers([{x:0,z:0,halfX:.11,halfZ:8,base,height:base+.24}])
      plain.receive(-.5,.5,75,liquidHeat(75,20))
      for(let i=0;i<20;i++)plain.advance(1/15,m)
      return plain.snapshot().runoff.filter(p=>p.x>0).reduce((s,p)=>s+p.depthM*1000,0)
    }
    expect(across(.401)).toBeGreaterThan(4)
    expect(across(0)).toBe(0)
  })
  it('同一股风驱动有界质量的烟，换向后质心镜像，涡耗散与剩余动能闭合',()=>{
    for(const sign of [-1,1]){
      const g=new OutdoorGrid(12),air=new OutdoorAir(g)
      const work=air.gust(still,vec3(sign,0,0),1800)
      expect(work.change).toBeLessThanOrEqual(1800+1e-7)
      expect(work.impulse.x*sign).toBeGreaterThan(0)
      air.emit(g.at(-.5,.5),.5)
      air.emit(g.at(.5,.5),.5)
      let loss=0
      for(let i=0;i<33;i++) loss+=air.advance(1/15,still)
      const s=air.snapshot(still)
      expect(s.air.reduce((a,p)=>a+p.x*p.smoke*sign,0)).toBeGreaterThan(1)
      expect(s.smokeKg+s.smokeOutKg).toBeCloseTo(1,10)
      expect(air.kineticJ+loss).toBeCloseTo(work.change,9)
    }
  })
})
