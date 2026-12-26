import { Vector3 } from 'three'
import { ChaseCamera } from '../../src/field/camera'
import { afterEach, expect, it } from 'vitest'
import { vec3, type BasinFrame } from '../../src/contracts'
import { selectContact } from '../../src/field/contact'
import { occupied } from '../../src/field/motion'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { loadRegion } from '../../src/field/regions'
import { waters } from '../../src/field/regions/shore'
import { createFieldWorld, type FieldWorld } from '../../src/world'
import { iceSupport } from '../../src/world/frost'
import { groundHeight } from '../../src/world/water-geometry'

const mass=(b:BasinFrame)=>b.cells.reduce((s,c)=>s+c.kg,0)
let world:FieldWorld
afterEach(()=>world?.dispose())

async function lake(id:keyof typeof waters) {
  const {area}=await loadRegion(id)
  const field=fieldOptions(chapters[freeIndex],area)
  world=await createFieldWorld({...field,props:[],obstacles:[]})
  return field
}

it.each(['snow','meadow','desert'] as const)('%s 的干岸、浅滩和深处共用地形，无隐形矩形水槽或静水倒流',async id=>{
  const field=await lake(id)
  const b=world.frame.basins![0]
  expect(b.bank).toBe('shore')
  expect(world.frame.panels??[]).toHaveLength(0)
  const wet=b.cells.filter(c=>c.kg>0)
  expect(wet.length).toBeGreaterThan(.23*b.cells.length)
  expect(wet.length).toBeLessThan(.86*b.cells.length)
  expect(b.cells.every(c=>c.bedY===groundHeight(field,c.x,c.z))).toBe(true)
  expect(b.cells.every(c=>c.kg>0 || (!c.iceM && c.level===c.bedY))).toBe(true)
  expect(wet.some(c=>c.bedY!>.01 && c.level-c.bedY!<.05)).toBe(true)
  expect(wet.every(c=>Math.abs(c.level-waters[id].depthM)<1e-9)).toBe(true)
  for(let i=0;i<19;i++) world.step()
  const after=world.frame.basins![0]
  expect(mass(after)).toBeCloseTo(mass(b),7)
  expect(after.meanLevel).toBeCloseTo(waters[id].depthM,7)
  expect(after.spilledKg).toBe(0)
  expect(after.cells.every(c=>Math.hypot(c.velocity?.x??0,c.velocity?.z??0)<1e-8)).toBe(true)
  if(id==='snow') {
    expect(after.cells.some(c=>c.iceM>.025)).toBe(true)
    for(let i=0;i<b.cells.length;i+=11) {
      const {x,z}=b.cells[i]
      for(const t of [0,b.dx/2,-b.dx/2]) {
        expect(iceSupport(b.cells,b.dx,x+t,z-t,b.nx)).toBe(iceSupport(b.cells,b.dx,x+t,z-t))
      }
    }
  }
})

it.each(['sanctum','academy','capital','mine','farm'] as const)('%s 能站在岸边直接瞄准水，既有围栏和立柱仍能挡住射线',async id=>{
  const {area}=await loadRegion(id)
  const field=fieldOptions(chapters[freeIndex],area)
  world=await createFieldWorld(field)
  const frame=world.step(),basins=frame.basins!
  expect(basins.length).toBe(id==='capital'?6:id==='sanctum'?4:id==='farm'?3:1)
  for(const [index,b] of basins.entries()){
    let reached=false
    shore: for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]) for(const shift of [0,.83,-.83,1.57,-1.57]) {
      const d=(x?b.nx:b.nz)*b.dx/2
      const px=b.center.x+x*(d+.78)+z*shift,pz=b.center.z+z*(d+.78)+x*shift
      if(occupied(px,pz,.32,area)) continue
      const feet=vec3(px,area.height(px,pz),pz),tip=vec3(px,feet.y+1.58,pz)
      const rig=new ChaseCamera()
      rig.area=area;rig.yaw=Math.atan2(x,z);rig.pitch=.56;rig.distance=4.3;rig.shoulderView=true
      rig.resize(1440,900)
      rig.update(0,feet,frame,false,true)
      const screen=new Vector3(b.center.x+x*d*.53,b.meanLevel,b.center.z+z*d*.53).project(rig.camera)
      if(Math.max(Math.abs(screen.x),Math.abs(screen.y),Math.abs(screen.z))>1) continue
      const hit=selectContact(rig.camera,screen,frame,area,feet,18)
      if(hit?.ref.kind!=='basin' || hit.ref.id!==index || !world.canTouch!(tip,hit.point)) continue
      const h=world.openCast({id:index+1,origin:tip,aim:hit.point,ground:false,caster:()=>feet})
      expect(h.call('water_at',[hit.point])).toBeGreaterThan(0)
      h.call('chill_water',[hit.point,24000n])
      h.clearCast()
      reached=true
      break shore
    }
    expect(reached,JSON.stringify(b.center)).toBe(true)
  }
  const cooled=world.step()
  expect(cooled.basins!.every(b=>b.cells.some(c=>c.iceM>0))).toBe(true)
  expect(cooled.basins!.every(b=>b.cells.every(c=>c.kg>=0 && c.iceM>=0 && Number.isFinite(c.heatJ)))).toBe(true)
})

it('金穗原的井口通风，四面都能瞄准井心，井沿和顶棚各自挡住穿过它的法术',async()=>{
  const {area}=await loadRegion('farm')
  world=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  const frame=world.step(),well=frame.basins![2]
  const p=well.center
  expect(frame.air?.length??0).toBe(0)
  expect(frame.panels?.some(a=>Math.hypot(a.center.x-p.x,a.center.z-p.z)<1.6)).toBe(false)
  const middle=vec3(p.x,well.meanLevel,p.z)
  expect(world.canTouch!(vec3(p.x,4.4,p.z),middle)).toBe(false)
  for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const feet=vec3(p.x+x*1.59,0,p.z+z*1.59)
    const rig=new ChaseCamera()
    rig.area=area;rig.yaw=Math.atan2(x,z);rig.pitch=.56;rig.distance=4.3;rig.shoulderView=true
    rig.resize(1440,900)
    rig.update(0,feet,frame,false,true)
    const cast=(d:number)=>selectContact(rig.camera,
      new Vector3(p.x+d*x,well.meanLevel,p.z+d*z).project(rig.camera),frame,area,feet,18)
    expect(cast(0)?.surface).toBe('water')
    expect(cast(.696)?.surface).not.toBe('water')
    expect(world.canTouch!(vec3(feet.x,.9,feet.z),middle)).toBe(false)
    expect(world.canTouch!(vec3(feet.x,1.58,feet.z),middle)).toBe(true)
  }
})

it('推水会淹到原来干燥的岸边，不在斜床凭空产生液体',async()=>{
  await lake('meadow')
  const b=world.frame.basins![0]
  const banks=b.cells.map((c,i)=>({c,i})).filter(({c,i})=>
    !c.kg && i>=2*b.nx && b.cells[i-b.nx].kg>0 && b.cells[i-2*b.nx].kg>0)
  const {i}=banks.sort((a,b)=>a.c.level-b.c.level)[0]
  const p=b.cells[i-2*b.nx],aim=vec3(p.x,p.level-.001,p.z),origin=vec3(p.x,1.55,p.z-1)
  const host=world.openCast({id:1,origin,aim,caster:()=>origin,ground:false})
  host.call('push_water',[aim,vec3(0,0,120),60n])
  let rise=0
  for(let t=0;t<36;t++) {
    const after=world.step().basins![0]
    rise=Math.max(rise,after.cells[i].kg)
    expect(mass(after)+after.spilledKg).toBeCloseTo(mass(b),7)
  }
  expect(rise).toBeGreaterThan(.01)
})
