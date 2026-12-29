import * as T from 'three'
import {afterEach, expect, it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld, type FieldWorld} from '../../src/world'
import {loadRegion} from '../../src/field/regions'
import type {RegionId} from '../../src/field/atlas/routes'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {occupied,panelTerrain} from '../../src/field/motion'
import {addGarlands} from '../../src/field/village/flags'
import {addSunShadows} from '../../src/field/village/shadows'
import {planted} from '../../src/field/village/grove'

let w:FieldWorld
const land=()=>w.frame.outdoors!
const part=(key:string)=>land().members.find(m=>m.key===key)!
const step=(k:number)=>{for(let i=0;i<k;i++)w.step()}
async function open(id:RegionId){
  const {area}=await loadRegion(id)
  w=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
}
afterEach(()=>w?.dispose())

it.each(['village','farm','meadow','desert','snow','academy','sanctum','mine','capital'] as const)('%s 的树干、屋檐和棚架在初始自重下稳定',async id=>{
  await open(id)
  expect(land().members.length).toBeGreaterThan(0)
  step(8)
  expect(land().members.every(m=>m.loadN>0&&!m.detached&&!m.broken)).toBe(true)
  expect(land().dryBurnedKg).toBe(0)
},20000)

it('微风下落稳的残件不爬升，强风超过地面摩擦后能掀动轻棚',async()=>{
  for(const kind of ['awning','roof'] as const){
    const a=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,members:[
      {key:'panel',kind,center:vec3(.5,2,.5),half:vec3(.31,.6,.84),yaw:.2},
    ]}})
    try{
      const origin=vec3(-2.5,1,3),aim=vec3(-.5,.35,.5)
      const cast=a.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
      const read=()=>a.frame.outdoors!.members[0]
      a.setWind!(vec3(2.7,0,.15))
      for(let i=0;i<300;i++)a.step()
      expect(read()).toMatchObject({moving:false,detached:true})
      const rest=read().center
      for(let i=0;i<130;i++)a.step()
      expect(read().center).toEqual(rest)
      cast.call('gust_at',[aim,vec3(1,0,0),48n])
      a.step()
      a.step()
      expect(read().moving).toBe(kind==='awning')
      for(let i=0;i<90;i++)a.step()
      if(kind==='awning')expect(read().center.x-rest.x).toBeGreaterThan(.6)
      else expect(read().center).toEqual(rest)
      expect(Math.abs(a.frame.energy!.mechanicalErrorJ)).toBeLessThan(.1)
    }finally{a.dispose()}
  }
},15000)

it('同一阵风吹动失去支撑的构件，轻棚比重屋顶偏移更多，动能从风场扣除',async()=>{
  const trial=async(kind:'awning'|'roof',sign:number)=>{
    const a=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,members:[
      {key:'panel',kind,center:vec3(.5,5,.5),half:vec3(.58,.34,.54),yaw:.2},
    ]}})
    try{
      const origin=vec3(.5,1,3),aim=vec3(.5,.4,.5)
      const cast=a.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
      cast.call('gust_at',[aim,vec3(sign,0,0),48n])
      for(let i=0;i<48;i++)a.step()
      const m=a.frame.outdoors!.members[0]
      expect(m.detached).toBe(true)
      expect(m.center.y).toBeGreaterThan(.5)
      expect(m.velocity.x*sign).toBeGreaterThan(.1)
      expect(a.frame.energy!.airWorkJ).toBeCloseTo(0,6)
      expect(Math.abs(a.frame.energy!.mechanicalErrorJ)).toBeLessThan(.2)
      return m.center.x-.5
    }finally{a.dispose()}
  }
  const light=await trial('awning',1),heavy=await trial('roof',1)
  expect(light).toBeGreaterThan(heavy*1.5)
  expect(await trial('awning',-1)).toBeLessThan(-.1)
},15000)

it.each([0,2])('坠落梁板撞上立柱才会破坏柱脚，平移 %s m',async x=>{
  w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,members:[
    {key:'top',kind:'roof',center:vec3(x,8,0),half:vec3(1,.4,1),yaw:.12},
    {key:'foot',kind:'post',center:vec3(0,.68,0),half:vec3(.096,.68,.096),yaw:0},
  ]}})
  step(46)
  expect(part('top').detached).toBe(true)
  expect(part('foot').detached).toBe(false)
  const hits=[]
  for(let n=0;n<63;n++)hits.push(...w.step().effects)
  expect(hits.some(e=>e.type==='debris'&&e.strength>1)).toBe(true)
  expect(hits.some(e=>e.type==='impact')).toBe(false)
  expect(w.frame.matter!.impactJ).toBeGreaterThan(0)
  expect(part('foot').detached).toBe(!x)
  expect(w.frame.collisions).toHaveLength(0)
  expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
  expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(12)
})

function kindle(key:string,id=1){
  const {center:p,yaw}=part(key)
  const origin=vec3(p.x+2*Math.sin(yaw),1.6,p.z+2*Math.cos(yaw))
  const h=w.openCast({id,origin,aim:p,ground:false,caster:()=>origin})
  h.call('heat_land',[p,32768n])
}

it('木支架把火传进坑道，落梁堵路，燃尽后可以重新通行',async()=>{
  const {area}=await loadRegion('mine')
  w=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  const blocked=()=>occupied(10,-17.85,.25,panelTerrain(area,[],land().members))
  expect(blocked()).toBe(false)
  kindle('bent0-1')
  step(780)
  expect(part('bent1-arch').watts).toBeGreaterThan(0)
  step(660)
  expect(part('bent0-arch').detached).toBe(true)
  expect(part('bent0-arch').center.y).toBeLessThan(2)
  expect(blocked()).toBe(true)
  step(2000)
  expect(part('bent0-arch').broken).toBe(true)
  expect(blocked()).toBe(false)
  expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
  expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(25)
},60000)

it.each([
  ['academy','college0-0','college0-roof','college0-base'],
  ['capital','booth0-1','booth2-top','booth4-top'],
  ['sanctum','cloister0-0','cloister0-roof','cloister0-base'],
] as const)('%s 同一次引火受可燃材质、支撑和街道宽度限制',async(id,key,top,other)=>{
  await open(id)
  kindle(key)
  step(510)
  expect(part(top).detached).toBe(id!=='sanctum')
  expect(part(other).watts).toBe(0)
  expect(part(other).detached).toBe(false)
  expect(land().dryBurnedKg>0).toBe(id!=='sanctum')
  expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
},40000)

it('广场上的火从店面传到毗邻的树和摊棚，铺装街道隔开对面商铺，彩旗失去挂点',async()=>{
  await open('village')
  const base=w.frame
  expect(land().cover.every(c=>planted(c.center.x,c.center.z))).toBe(true)
  const group=new T.Group(),material=new T.MeshBasicMaterial()
  const flags=addGarlands(group,material)
  const shadow=addSunShadows(group,{value:new T.Vector3(1,1,1)},{value:1})
  const cloth=(group.children[0] as T.Mesh).geometry.getAttribute('position')
  const atlas=(group.children[1] as T.Mesh<T.InstancedBufferGeometry>).geometry
  const rest=atlas.instanceCount
  try{
    const tip=cloth.getX(4),anchor=cloth.getX(3)
    flags(.1,{...base,tick:1,wind:vec3(1.52,0,0)})
    expect(cloth.getX(4)).toBeGreaterThan(tip+.14)
    expect(cloth.getX(3)).toBe(anchor)
    flags(.2,{...base,tick:2,wind:vec3(-1.52,0,0)})
    expect(cloth.getX(4)).toBeLessThan(tip-.14)
    flags(0,base)
    expect(cloth.getX(4)).toBe(tip)
    const {center:p,yaw}=part('shop0-0')
    const origin=vec3(p.x+2*Math.sin(yaw),1.6,p.z+2*Math.cos(yaw))
    const h=w.openCast({id:1,origin,aim:p,ground:false,caster:()=>origin})
    h.call('heat_land',[p,32768n])
    const a=cloth.getY(3),b=cloth.getY(58)
    for(let i=0;i<20;i++){
      step(30)
      flags(0,w.frame)
    }
    shadow(w.frame)
    expect(land().dryBurnedKg).toBeGreaterThan(20)
    expect(part('shop0-roof').detached).toBe(true)
    expect(part('shop0-base').detached).toBe(false)
    expect(part('bough3-leaves').fuelFraction).toBeLessThan(1)
    expect(part('stall2-roof').detached).toBe(true)
    expect(part('shop1-0').fuelFraction).toBe(1)
    expect(land().air.some(p=>p.plume>0)).toBe(true)
    expect(atlas.instanceCount).toBeGreaterThan(rest)
    expect(atlas.getAttribute('edge').getY(0)).toBe(0)
    expect(cloth.getY(3)).toBeLessThan(a-.5)
    expect(cloth.getY(58)).toBe(b)
    expect(cloth.getY(3+2*64)).toBeLessThan(.4)
    shadow(base)
    flags(0,base)
    expect(cloth.getY(3)).toBe(a)
    expect(atlas.instanceCount).toBe(rest)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.05)
  }finally{
    for(const m of group.children as T.Mesh<T.BufferGeometry,T.Material>[]){
      m.geometry.dispose()
      m.material.dispose()
    }
  }
},60000)
