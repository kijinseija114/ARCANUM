import RAPIER from '@dimforge/rapier3d-compat'
import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {createFieldWorld,type FieldWorld} from '../../src/world'

// Two source reaches meet at right angles. Their rigid solvers cannot
// see one another before the shared barrier. Measure *oriented* clearance
// after each receipt, including the next tick when an edge can rotate in.
async function corner(reverse:boolean,offset:number,rise:number){
  const size=.15,massKg=1.5
  const entry=[vec3(4.98,1.5,-5+offset),vec3(-5+offset,1.5+rise,4.98)]
  const order=reverse?[2,1,0]:[0,1,2]
  const travel=new TravelWorlds(),worlds:FieldWorld[]=[]
  try{
    for(const i of order){
      worlds[i]=await travel.visit('reach'+i,()=>createFieldWorld({
        obstacles:[],outdoors:{radius:5},
        props:i===2?[]:[{role:'test',shape:'Cube',packing:'slats',size,massKg,position:entry[i]}],
      }))
    }
    const [west,north,mouth]=worlds
    west.frontier!.link(1,3,0,()=>mouth.frontier)
    mouth.frontier!.link(3,1,0,()=>west.frontier)
    north.frontier!.link(2,0,0,()=>mouth.frontier)
    mouth.frontier!.link(0,2,0,()=>north.frontier)
    const step=()=>{
      for(const i of order)worlds[i].step()
      for(const i of order)worlds[i].frontier!.publish()
    }
    step()
    for(let i=0;i<2;i++){
      const w=worlds[i],aim=entry[i],origin=vec3(aim.x-1,1,aim.z-1)
      const wand=w.openCast({id:33+i,origin,aim,ground:true,caster:()=>origin})
      const speed=rise?24:12
      try{
        wand.call('apply_impulse',[w.frame.bodies[0].handle,i?
          vec3(0,0,speed*massKg*(rise?.78:1)):vec3(speed*massKg,0,0)])
      }finally{wand.clearCast()}
    }
    const hull=new RAPIER.Cuboid(size,size,size),history=[]
    let peak=0,events=0
    for(let t=0;t<11;t++){
      step()
      const {pending:p,sent,delivered}=travel.transport(),b=travel.balance()
      const material=worlds.flatMap(w=>w.frame.bodies)
      expect(material.length+p.solids).toBe(2)
      expect(material.reduce((s,m)=>s+m.massKg!,p.solidKg)).toBeCloseTo(2*massKg,8)
      expect(sent.solidFuelJ-delivered.solidFuelJ).toBeCloseTo(p.solidFuelJ,5)
      expect(Math.abs(b.mechanicalErrorJ)).toBeLessThan(.001)
      expect(Math.abs(b.thermalErrorJ)).toBeLessThan(.00001)
      const [a,c]=mouth.frame.bodies
      if(c){
        const gap=hull.contactShape(a.position,a.rotation,hull,c.position,c.rotation,1)
        if(gap)peak=Math.max(peak,-gap.distance)
      }
      events+=mouth.frame.collisions.length
      history.push({items:worlds.map(w=>w.frame.bodies.map(o=>[o.position,o.rotation,o.velocity,o.temperatureC])),
        waiting:p.solids,heat:mouth.frame.matter!.impactJ})
    }
    expect(history[0].waiting).toBe(2)
    expect(history.at(-1)!.waiting).toBe(0)
    if(offset<2*size){
      expect(mouth.frame.bodies).toHaveLength(1)
      expect(travel.transport().delivered.solids).toBe(3)
    }else{
      expect(mouth.frame.bodies).toHaveLength(2)
      expect(history.at(-1)!.heat).toBeGreaterThan(0)
      expect(events).toBeGreaterThanOrEqual(2)
      if(!rise)expect(events).toBe(2)
    }
    expect(peak).toBeLessThan(.0075)
    return history
  }finally{travel.dispose()}
}

it.each([[.405,0],[.68,0],[.405,.13],[.265,0]])(
  '两岸同时到货，偏移 %s m、高差 %s m，接触、冲量与去向不随地区顺序改变',async(offset,rise)=>{
    const forward=await corner(false,offset,rise)
    expect(await corner(true,offset,rise)).toEqual(forward)
  })
