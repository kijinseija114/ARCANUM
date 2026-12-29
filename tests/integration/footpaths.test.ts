import {describe,expect,it} from 'vitest'
import {vec3,type WorldFrame} from '../../src/contracts'
import {rotate,X,Z} from '../../src/contracts/edge'
import {regionEdge,regionIds} from '../../src/field/atlas/routes'
import {joins} from '../../src/field/atlas/joins'
import {walkingOut,arriveAcross,continueWalk} from '../../src/field/atlas/passage'
import {occupied,spawnTraveller,still,terrain} from '../../src/field/motion'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {loadRegion} from '../../src/field/regions'
import {alongBanks,bankView} from '../../src/field/regions/verge'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import type {OutdoorFrame} from '../../src/contracts'

const toward={right:0,forward:1,run:false}
const fake={bodies:[]} as unknown as WorldFrame

describe('走出路标范围，按河岸和山坡的相对位置过境',()=>{
  it('地图十对接壤边、步行和求解器采样共用一个坐标变换',async()=>{
    let pairs=0
    for(const id of regionIds){
      const {area}=await loadRegion(id)
      const spec=fieldOptions(chapters[freeIndex],area).outdoors!
      for(const e of joins(id)){
        pairs++
        const back=joins(e.id).find(r=>r.id===id)!
        expect(back.offset).toBe(e.offset)
        expect(spec.radius,id).toBe(e.radius)
        const a=new OutdoorGrid(e.radius),b=new OutdoorGrid(e.peer)
        a.frontier.link(e.from,e.to,e.offset,()=>b.frontier)
        b.frontier.link(e.to,e.from,e.offset,()=>a.frontier)
        let matched=0
        for(let t=.5-e.radius;t<e.radius;t+=1){
          const i=a.at((e.radius-.5)*X[e.from]-t*Z[e.from],(e.radius-.5)*Z[e.from]+t*X[e.from])
          const d=a.frontier.facing(e.from,i)
          if(!d)continue
          const j=d.index
          expect(b.frontier.facing(e.to,j)?.index).toBe(i)
          expect(e.here(b.x[j],b.z[j])).toEqual({x:a.x[i]+X[e.from],z:a.z[i]+Z[e.from]})
          matched++
        }
        expect(matched).toBeGreaterThan(28)
        const [x,z]=rotate(X[e.from],Z[e.from],e.from,e.to)
        expect(x+X[e.to]).toBe(0)
        expect(z+Z[e.to]).toBe(0)
      }
    }
    expect(pairs).toBe(20)
  })

  it('沿河走能跟到对岸，落脚让开倒下的构件，不让反冲误触发过境',()=>{
    const a=spawnTraveller(-10.5,22)
    a.yaw=Math.PI
    expect(walkingOut('meadow',a.position,still,a.yaw)).toBeUndefined()
    expect(walkingOut('meadow',a.position,toward,0)).toBeUndefined()
    const e=walkingOut('meadow',a.position,toward,a.yaw)!
    expect(e.id).toBe('village')
    const bank=terrain([{x:-10.5,z:-21.75,halfX:.6,halfZ:.8,height:2,yaw:.3}])
    const p=arriveAcross(e,a,bank,fake)!
    expect(occupied(p.x,p.z,.32,bank)).toBe(false)
    expect(p.z).toBeLessThan(-21)
    expect(Math.abs(p.x+10.5)).toBeLessThan(1.81)
    expect(arriveAcross(e,a,terrain([{x:-10,z:-22,halfX:5,halfZ:1,height:2}]),fake)).toBeUndefined()
    expect(walkingOut('meadow',p,toward,p.yaw)).toBeUndefined()
  })

  it('在转角处同时旋转水流、飞火、空气和施法者的动量，视图不会重复记账',()=>{
    const e=joins('village').find(e=>e.id==='farm')!
    const a=spawnTraveller(5,regionEdge('village')),b=spawnTraveller()
    a.drift={x:1,z:2,y:.63,gaitX:0,gaitZ:2}
    continueWalk(e,a,b)
    expect(b.drift?.x).toBe(-2)
    expect(b.drift?.z).toBe(1)
    const light=new OutdoorGrid(e.radius),dark=new OutdoorGrid(e.peer)
    light.frontier.link(e.from,e.to,e.offset,()=>dark.frontier)
    const i=light.at(5.5,e.radius-.5)
    const dest=light.frontier.facing(e.from,i)!
    const flow={mass:.35,u:1,v:.2,w:2,heatJ:128,smoke:.002,mist:0,missing:.01,height:2.5}
    light.frontier.air(e.from,i,flow)
    const point=vec3(5.48,2.7,22.99)
    light.frontier.ash(point,vec3(5.5,2.7,23.05),{position:point,velocity:vec3(1,2,2),age:.37,heatJ:2170})
    light.frontier.water(dest,{kg:10,heatJ:53,mechanicalJ:29,sediment:1,speed:2,lateral:-1})
    expect(dark.frontier.waiting).toBe(false)
    expect(dark.frontier.snapshot()).toBeUndefined()
    dark.frontier.publish()
    expect(dark.frontier.waiting).toBe(true)
    let received=0
    dark.frontier.take(d=>{
      received++
      expect(d.index).toBe(dest.index)
      if(d.type==='air')expect(d.parcel).toMatchObject({u:-2,v:.2,w:1,heatJ:128})
      if(d.type==='ash'){
        expect(d.parcel.velocity).toEqual(vec3(-2,2,1))
        expect(d.parcel.age).toBe(.37)
        expect(e.here(d.parcel.position.x,d.parcel.position.z).z).toBeCloseTo(23.05,6)
      }
    })
    dark.frontier.publish()
    dark.frontier.take(()=>received++)
    expect(received).toBe(3)
    expect(dark.frontier.snapshot()!.incoming).toEqual(light.frontier.snapshot()!.outgoing)
    const x=dark.x[dest.index],z=dark.z[dest.index]
    const local={radius:23,waterKg:0,runoff:[],air:[],embers:[],members:[],cover:[]} as unknown as OutdoorFrame
    const other={...local,waterKg:10,runoff:[{x,z,ground:0,vx:-2,vz:1,depthM:.01,temperatureC:19,soilKg:0,blocked:8}]}
    const f=alongBanks(local,[{edge:e,area:terrain([]),frame:{...fake,outdoors:other}}])
    expect(local.runoff.length).toBe(0)
    expect(f.waterKg).toBe(0)
    expect(f.runoff[0]).toMatchObject({x:5.5,z:23.5,vx:1,vz:2,blocked:4})
    const path={position:vec3(x,1,z),velocity:vec3(-2,.15,1)}
    const load={...path,role:'test',handle:{kind:'Entity',id:4,generation:3},rotation:{x:0,y:0,z:0,w:1},
      shape:'Cube',size:.2,packing:'slats',color:{kind:'Color',r:.3,g:.4,b:.5}} as const
    const oil={...path,kg:.012,burning:true,floating:true,radius:.11,depth:.003,heatJ:6,temperatureC:21}
    const image=bankView(fake,[{edge:e,area:terrain([]),frame:{...fake,bodies:[load],groundOil:[oil]}}])
    expect(image.bodies[0].position).toEqual(vec3(5.5,1,23.5))
    expect(image.bodies[0].velocity).toEqual(vec3(1,.15,2))
    expect(image.bodies[0].handle.id).toBeLessThan(0)
    expect(Math.abs(image.bodies[0].rotation.y)).toBeCloseTo(Math.SQRT1_2,6)
    expect(image.groundOil![0]).toMatchObject({position:vec3(5.5,1,23.5),velocity:vec3(1,.15,2),burning:true})
    expect(fake.bodies).toHaveLength(0)
    expect(load.handle.id).toBe(4)
  })
})
