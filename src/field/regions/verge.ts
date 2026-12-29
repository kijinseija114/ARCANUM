import {soilOffset,type SceneBody,type GroundOilFrame,type WorldFrame,type OutdoorFrame,type OutdoorSpec,type Vec3} from '../../contracts'
import {rotate,X,Z} from '../../contracts/edge'
import {joins,type Join} from '../atlas/joins'
import type {RegionId} from '../atlas/routes'
import type {RegionModel} from './types'
import type {Terrain} from '../motion'
import {groundHeight,wild} from './height'

// Geometry and visual samples beyond a road stay in the neighbour's
// custody. No extension here is an extra cell available to a spell, a
// second body or a second charge to either energy ledger.
export interface Verge {edge:Join;area:Terrain;spec?:OutdoorSpec;frame?:WorldFrame;draw?:RegionModel['buildVerge']}
export const width=7

export function farPoint(e:Join,x:number,z:number){
  const d=-e.distance(x,z)
  if(d<=0||d>width+7||Math.abs(z*X[e.from]-x*Z[e.from])>=e.radius)return
  const q=e.there(x,z,d)
  if(Math.max(Math.abs(q.x),Math.abs(q.z))>e.peer)return
  return q
}

// Continue the surveyed grade along a shared edge. Roll the hills back
// in gradually beyond the last rows of the opposing ground.
export function farGround(id:RegionId,x:number,z:number,y:number){
  for(const e of joins(id)){
    const q=farPoint(e,x,z)
    if(!q)continue
    const level=wild(e.id)||e.id==='farm'?groundHeight(e.id,q.x,q.z):0
    const depth=-e.distance(x,z)
    const f=Math.min(1,2*depth,(width+7-depth)/7)
    return y+f*(level-y)
  }
  return y
}
export function farSoil(edges:readonly Verge[],x:number,z:number,turned=false){
  for(const {edge:e,frame} of edges){
    const land=frame?.outdoors?.earth
    if(!land?.movedKg)continue
    const p=farPoint(e,x,z)
    if(p)return soilOffset(land,p.x,p.z,turned)
  }
  return 0
}
export function visible(e:Join,x:number,z:number){
  return e.near(x,z)<=width&&Math.abs(z*X[e.to]-x*Z[e.to]-e.offset)<e.radius
}

function turn(e:Join,q:SceneBody['rotation']){
  const b=Math.sin(-e.yaw*.5),c=Math.cos(e.yaw*.5)
  return {x:c*q.x+b*q.z,y:c*q.y+b*q.w,z:c*q.z-b*q.x,w:c*q.w-b*q.y}
}

// This copy belongs only to the renderer. A load still across the
// boundary must never share an aim target, highlight or trail with a
// local prop that happens to have the same allocator slot.
export function bankView(local:WorldFrame,edges:readonly Verge[]):WorldFrame{
  let bodies:SceneBody[]|undefined,oil:GroundOilFrame[]|undefined
  for(const {edge:e,frame} of edges){
    if(!frame)continue
    const move=(p:Vec3)=>({...p,...e.here(p.x,p.z)})
    const velocity=(v:Vec3)=>{
      const [x,z]=rotate(v.x,v.z,e.to,e.from)
      return {...v,x,z}
    }
    for(const b of frame.bodies){
      if((b.role!=='test'&&b.role!=='debris')||b.flowing||!visible(e,b.position.x,b.position.z))continue
      bodies??=local.bodies.slice()
      bodies.push({...b,handle:{...b.handle,id:-1-4*b.handle.id-e.from},position:move(b.position),
        rotation:turn(e,b.rotation),velocity:velocity(b.velocity),wetContact:undefined,radiantContact:undefined,
        riverContact:b.riverContact&&{...b.riverContact,slip:velocity(b.riverContact.slip)}})
    }
    for(const p of frame.groundOil??[]){
      if(!visible(e,p.position.x,p.position.z))continue
      oil??=local.groundOil?.slice()??[]
      oil.push({...p,position:move(p.position),velocity:velocity(p.velocity)})
    }
  }
  if(!bodies&&!oil)return local
  return {...local,bodies:bodies??local.bodies,groundOil:oil??local.groundOil}
}

export function alongBanks(local:OutdoorFrame,edges:readonly Verge[]):OutdoorFrame{
  if(!edges.some(({frame:f})=>f?.outdoors&&(f.outdoors.embers.length||f.outdoors.runoff.length||f.outdoors.air.length||f.outdoors.dryBurnedKg)))return local
  const runoff=local.runoff.slice(),air=local.air.slice(),embers=local.embers.slice(),members=local.members.slice(),cover=local.cover.slice()
  for(const {edge:e,frame} of edges){
    const a=frame?.outdoors
    if(!a)continue
    const move=({x,y,z}:Vec3)=>({kind:'Vec3' as const,y,...e.here(x,z)})
    const vel=(u:number,w:number)=>rotate(u,w,e.to,e.from)
    const spin=(e.from+6-e.to)%4
    for(const r of a.runoff)if(visible(e,r.x,r.z)){
      const [vx,vz]=vel(r.vx,r.vz),b=r.blocked??0
      runoff.push({...r,...e.here(r.x,r.z),vx,vz,blocked:((b<<spin)|(b>>(4-spin)))&15})
    }
    for(const c of a.air)if(visible(e,c.x,c.z)){
      const [windX,windZ]=vel(c.windX,c.windZ),[gustX,gustZ]=vel(c.gustX,c.gustZ)
      const layers=c.layers?.map(s=>{
        const [vx,vz]=vel(s.vx,s.vz)
        return {...s,vx,vz}
      })
      air.push({...c,...e.here(c.x,c.z),windX,windZ,gustX,gustZ,layers})
    }
    for(const p of a.embers)if(visible(e,p.position.x,p.position.z)){
      const [x,z]=vel(p.velocity.x,p.velocity.z)
      embers.push({...p,position:move(p.position),velocity:{...p.velocity,x,z}})
    }
    for(const c of a.cover)if((c.watts||c.fuelFraction<.999)&&visible(e,c.center.x,c.center.z))
      cover.push({...c,center:move(c.center)})
    for(const f of a.members)if(f.watts&&visible(e,f.center.x,f.center.z)){
      members.push({...f,rotation:turn(e,f.rotation),center:move(f.center)})
    }
  }
  return {...local,runoff,air,embers,cover,members}
}
