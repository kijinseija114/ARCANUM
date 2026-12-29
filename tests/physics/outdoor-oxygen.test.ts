import {expect,it} from 'vitest'
import RAPIER from '@dimforge/rapier3d-compat'
import {vec3} from '../../src/contracts'
import {spawn} from '../../src/world/arena'
import {Atmosphere,FRESH_O2} from '../../src/world/atmosphere'
import {Outdoors} from '../../src/world/outdoors'
import {PER_OXYGEN_KG} from '../../src/world/smoke'
import {emptyMatter} from '../../src/world/thermal'
import {Basin} from '../../src/world/basin'
import {basinGeometry} from '../../src/world/basin-spec'
import {Rooms} from '../../src/world/rooms'
import {exposureAt} from '../../src/field/exposure'
import {createFieldWorld} from '../../src/world'

const plot=()=>new Outdoors({props:[],obstacles:[]},{radius:6,beds:[
  {kind:'wheat',x0:0,x1:1,z0:0,z1:1},
]},()=>{throw new Error('no members')})
const p=vec3(.5,.5,.5),high=vec3(.5,3,.5)
const calm=vec3(0,0,0)

it('低处两块木料按需求分摊氧气，耗尽可用量后油膜也点不着，高层仍有空气',async()=>{
  await RAPIER.init()
  const physics=new RAPIER.World(vec3(0,-9.81,0))
  const out=plot(),g=new Atmosphere(),m=emptyMatter()
  g.outdoors=out
  try{
    const body=(id:number,x:number)=>spawn(physics,{kind:'Entity',generation:1,id},'test','Cube',vec3(x,.6,.5))
    const a=body(1,.23),b=body(2,.81)
    const {basins,walls}=basinGeometry([{center:vec3(.5,0,.5),dx:.1,nx:4,nz:4,depthM:.08,rimM:.12}])
    const bath=new Basin(basins[0],physics,new Rooms(walls,basins))
    const c=bath.cells[0]
    const demands=new Map([[a,1e6],[b,3e6]])
    g.burn(demands,m)
    expect(demands.get(a)).toBeLessThan(1e6)
    expect(demands.get(b)).toBeCloseTo(3*demands.get(a)!,7)
    expect(m.oxygenUsedKg*PER_OXYGEN_KG).toBeCloseTo(demands.get(a)!+demands.get(b)!,7)
    expect(g.exteriorOxygen(p)).toBeCloseTo(.14,9)
    expect(g.exteriorOxygen(high)).toBe(FRESH_O2)
    expect(g.canBurn(a)).toBe(false)
    const spark=()=>{
      bath.oil.receive(c,.01,0,true)
      bath.oil.prepare(g,m)
      return bath.oil.read(c).oilBurning
    }
    expect(spark()).toBe(false)
    // A horizontal current replaces the depleted air. The same spark
    // can now ignite oil, and the oil must debit the same air parcel.
    out.air.gust(p,vec3(1,0,0),420)
    for(let i=0;i<9;i++)out.air.advance(1/15,calm)
    const before=g.exteriorOxygen(p)
    expect(before).toBeGreaterThan(.155)
    expect(g.canBurn(a)).toBe(true)
    expect(spark()).toBe(true)
    expect(g.exteriorOxygen(p)).toBeLessThan(before)
    expect(g.exteriorOxygen(vec3(.5,15,.5))).toBe(FRESH_O2)
  }finally{physics.free()}
})

it('开口排出贫氧空气，没有烟也会影响附近的呼吸和复燃，阵风补入空气后恢复',async()=>{
  const out=plot(),g=new Atmosphere(),m=emptyMatter()
  g.outdoors=out
  const f=out.fire.cover[0],i=f.index
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6}})
  try{
    out.air.exhaust(p,2,0,.11)
    const field=out.snapshot(calm)
    expect(field.air).toHaveLength(1)
    expect(field.air[0].oxygen).toBeCloseTo(.11)
    expect(field.smokeKg).toBe(0)
    const breath=(y:number)=>exposureAt({...w.frame,outdoors:field},vec3(.5,y,.5),()=>true).breath
    expect(breath(0)).toBeGreaterThan(.6)
    expect(breath(2)).toBe(0)
    f.heat=295000
    out.fire.advance(1/15,calm,0,m)
    expect(f.watts).toBe(0)
    expect(out.air.intake(p,.05)!.missing).toBeGreaterThan(0)
    out.air.gust(p,vec3(1,0,0),420)
    for(let t=0;t<8;t++)out.air.advance(1/15,calm)
    const before=out.air.oxygen(i)
    out.fire.advance(1/15,calm,0,m)
    expect(f.watts).toBeGreaterThan(0)
    expect(out.air.oxygen(i)).toBeLessThan(before)
    expect(g.exteriorOxygen(p)).toBeCloseTo(out.air.oxygen(i)*FRESH_O2,8)
  }finally{w.dispose()}
})
