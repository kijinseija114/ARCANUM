import * as T from 'three'
import {openDepth,openMid,clearsTerrain,exposedOil,occupiedOil,vec3,type BasinFrame,type PanelFrame,type SceneBody,type Vec3,type VesselFrame,type WorldFrame} from '../contracts'
import {millSeat} from './watermill'
import {lamp,landing,parcelBody,shelf,windlass} from './millRun'
import type {Cutaway} from './cutaway'
import {lanternDistance} from './lantern'
import {panelPose} from '../rendering/building'
import {trayBasin} from '../rendering/basins'
import {cutHeight} from '../rendering/vessels'
import {horizontal,sight,type Terrain} from './motion'

// Keep the identity, not a copy of a snapshot's temperature or phase.
// A container cell is in its body's local frame. Water columns are Eulerian,
// loose parcels and bodies are Lagrangian and can leave the scene.
export type Contact =
  | {kind:'body'; id:number; generation:number}
  | {kind:'cover'; id:number}
  | {kind:'member'; id:number; local:Vec3}
  | {kind:'ground'|'draft'; id:number; point:Vec3}
  | {kind:'runoff'; id:number; x:number; z:number}
  | {kind:'panel'|'front'|'vent'|'gate'|'pool'|'film'|'berth'; id:number}
  | {kind:'basin'; id:number; cell:number}
  | {kind:'vessel'; id:number; cell:number; layer:'water'|'oil'|'gas'}
  | {kind:'water'; id:number; generation:number; parcel:number}
export type Surface='air'|'cover'|'member'|'ground'|'body'|'water'|'ice'|'oil'|'gas'|'door'|'window'|'latch'|'wall'|'gate'|'vent'|'berth'
export interface Hit {
  ref:Contact
  surface:Surface
  point:Vec3   // probe inside the occupied volume
  mark:Vec3    // position on the visible face
  prop?:SceneBody
  oilKg?:number
  temperature?:number
  burning?:boolean
  opened?:boolean
  port?:Vec3
  detached?:boolean
  bank?:boolean
  soil?:boolean
}

const xyz=(p:T.Vector3)=>vec3(p.x,p.y,p.z)
const up=new T.Vector3(0,1,0)
const actual=(b:SceneBody)=>b.castId===undefined && b.role!=='summoned' && !b.flowing && b.material!=='Field' && b.material!=='Plasma'
export const isLatch=(p:PanelFrame)=>p.part==='window' && p.half.y<Math.min(p.half.x,p.half.z)
export function handlePoint(p:PanelFrame,basins?:readonly BasinFrame[]) {
  const c=p.center
  const tray=trayBasin(p,basins)
  if(tray) return vec3(c.x+tray.dx*tray.nx*.5+.052,c.y+(p.open?.038:.135),c.z+.028)
  // A brass pin protrudes from small horizontal catches, including when
  // the support has slid away. Normal doors follow the renderer's hinge.
  if(isLatch(p)) return vec3(c.x+p.half.x+.061,c.y+.018,c.z+.047)
  return xyz(new T.Vector3().setFromMatrixPosition(panelPose(p)))
}
export const gatePoint=(b:BasinFrame)=>vec3(b.center.x,b.center.y+b.rimM+.07,b.center.z)
export {exposedOil}
const atCell=(v:VesselFrame,i:number)=>xyz(new T.Vector3().copy(v.cells[i].center).applyQuaternion(v.rotation).add(v.center))

function workable(frame:WorldFrame,p:Vec3){
  const e=frame.outdoors?.earth
  if(!e||Math.max(Math.abs(p.x),Math.abs(p.z))>=e.radius)return false
  return !e.paved?.[Math.floor(p.x)+e.radius+2*e.radius*(Math.floor(p.z)+e.radius)]
}
export function contactAt(frame:WorldFrame,ref:Contact):Hit|undefined {
  const {id}=ref
  switch(ref.kind) {
    case 'berth': {
      const basin=frame.basins?.[id]
      if(!basin) return
      // Aim at the mouth of the berth. A body launched off ice retains
      // enough speed after splashdown to coast the rest of the way.
      const point=vec3(landing.x-.82,basin.meanLevel,landing.z-.22)
      return {ref,surface:'berth',point,mark:lamp}
    }
    case 'cover': {
      const f=frame.outdoors?.cover[id]
      if(!f)return
      const height=Math.max(.04,f.half.y*(1+f.fuelFraction)*f.exposed)
      const base=f.center.y-f.half.y
      return {ref,surface:'cover',point:vec3(f.center.x,base+height*.5,f.center.z),soil:workable(frame,f.center),
        mark:vec3(f.center.x,base+height,f.center.z),
        temperature:f.temperatureC,burning:f.watts>0}
    }
    case 'member': {
      const f=frame.outdoors?.members[id]
      if(!f||f.broken)return
      const point=xyz(new T.Vector3().copy(ref.local).applyQuaternion(new T.Quaternion().copy(f.rotation)).add(f.center))
      return {ref,surface:'member',point,mark:point,temperature:f.temperatureC,burning:f.watts>0,detached:f.detached}
    }
    case 'runoff': {
      const f=frame.outdoors?.runoff.find(u=>u.x===ref.x&&u.z===ref.z)
      if(!f||f.depthM<.0005)return
      const point=vec3(f.x,f.ground+f.depthM,f.z)
      return {ref,surface:'water',point,mark:point,temperature:f.temperatureC}
    }
    case 'draft': {
      if(!frame.outdoors)return
      return {ref,surface:'air',point:ref.point,mark:ref.point}
    }
    case 'ground': {
      if(!frame.outdoors)return
      return {ref,surface:'ground',point:ref.point,mark:ref.point,soil:workable(frame,ref.point)}
    }
    case 'body': {
      const prop=frame.bodies.find(b=>b.handle.id===id && b.handle.generation===ref.generation)
      if(!prop || !actual(prop)) return
      return {ref,surface:'body',prop,point:prop.position,mark:prop.position,temperature:prop.temperatureC,burning:prop.burning}
    }
    case 'front': {
      const p=frame.fronts?.[id]
      if(!p)return
      return {ref,surface:p.broken?'vent':p.part,point:p.center,mark:p.center,port:p.port,opened:p.open||p.broken}
    }
    case 'vent': {
      const p=frame.panels?.[id]
      if(!p || p.hidden || !(p.open || p.broken) || isLatch(p)) return
      return {ref,surface:'vent',point:p.center,mark:p.center,opened:true}
    }
    case 'panel': {
      const p=frame.panels?.[id]
      if(!p || p.broken || p.hidden) return
      const surface=isLatch(p)?'latch':p.part==='roof'?'wall':p.part
      return {ref,surface,point:p.center,mark:handlePoint(p,frame.basins),opened:p.open,
        bank:surface==='wall'&&p.half.y<=.09&&Math.min(p.half.z,p.half.x)<.03}
    }
    case 'gate': {
      const b=frame.basins?.[id]
      if(!b?.pipe) return
      const point=gatePoint(b)
      return {ref,surface:'gate',point,mark:point,opened:b.pipe.opening>0}
    }
    case 'basin': {
      const c=frame.basins?.[id]?.cells[ref.cell]
      if(!c || !(c.kg>0)) return
      const ice=!c.flooded && !c.broken && c.iceM>=.001
      const oil=exposedOil(c)
      const top=c.level+.083*c.iceM
      return {ref,surface:oil?'oil':ice?'ice':'water',point:vec3(c.x,oil?top+.5*(c.oilM??0):c.level,c.z),
        mark:vec3(c.x,top+(c.oilM??0),c.z),oilKg:c.oilKg,burning:c.oilBurning,
        temperature:oil?c.oilTemperatureC:c.temperatureC}
    }
    case 'vessel': {
      const v=frame.vessels?.[id],c=v?.cells[ref.cell]
      if(!v || !c) return
      const point=atCell(v,ref.cell),oil=c.oilFraction??0
      if(ref.layer==='gas') {
        if(c.fraction>.999 || c.pocket===undefined) return
        const gas=v.pockets?.[c.pocket]
        if(!gas) return
        return {ref,surface:'gas',point,mark:point,temperature:gas.temperatureC,burning:gas.gasBurnJ>0}
      }
      if(ref.layer==='oil') {
        if(!occupiedOil(oil*v.dx**3*800)) return
        return {ref,surface:'oil',point,mark:point,oilKg:oil*v.dx**3*800,temperature:c.oilTemperatureC}
      }
      if(c.fraction-oil<1e-5) return
      return {ref,surface:(c.iceFraction??0)>.02?'ice':'water',point,mark:point,temperature:c.temperatureC}
    }
    case 'water': {
      const p=frame.water?.find(w=>w.source.id===id && w.source.generation===ref.generation && (w.parcelId??0)===ref.parcel)
      if(!p || !p.kg || frame.bodies.find(b=>b.handle.id===id)?.castId!==undefined) return
      return {ref,surface:'water',point:p.position,mark:p.position,temperature:p.temperatureC}
    }
    case 'film': {
      const p=frame.groundOil?.find((d,i)=>(d.parcelId??i)===id)
      if(!p?.kg) return
      return {ref,surface:'oil',point:p.position,mark:p.position,temperature:p.temperatureC,oilKg:p.kg,burning:p.burning}
    }
    case 'pool': {
      const p=frame.fuelPools?.[id]
      if(!p?.kg) return
      const point=vec3(p.center.x,p.center.y+.5*p.depth,p.center.z)
      return {ref,surface:'oil',point,mark:point,temperature:p.temperatureC,oilKg:p.kg,burning:p.burning}
    }
  }
}

// Check hills separately from boxes. The chase camera may see over a hill
// that still hides the target from the wand. Ignore the endpoints themselves.
export function clearGround(a:Vec3,b:Vec3,area:Terrain) {
  return clearsTerrain(a,b,(x,z)=>area.height(x,z))
}

export function selectContact(camera:T.PerspectiveCamera, ndc:{x:number;y:number}, frame:WorldFrame, area:Terrain,
  feet:Vec3,reach:number, viewport=900, touch=false, wind=false, strokeBasin?:number, cutaway?:Cutaway):Hit|undefined {
  const cast=new T.Raycaster()
  cast.setFromCamera(new T.Vector2(ndc.x,ndc.y),camera)
  cutaway?.trim(cast.ray,ndc,area)
  const ray=cast.ray,eye=xyz(ray.origin),far=ray.origin.distanceTo(feet)+reach+4
  const p=new T.Vector3(),q=new T.Quaternion(),local=new T.Ray(),box=new T.Box3(),sphere=new T.Sphere()
  const end=xyz(ray.at(far,p))
  const boxes=frame.outdoors?.members.length?area.camera.filter(o=>!('living' in o&&o.living)):area.camera
  const limit=far*sight(eye,end,0,boxes)
  const slope=2*Math.tan(camera.fov*Math.PI/360)*(touch?15:6)/Math.max(1,viewport)
  let best=Infinity, ref:Contact|undefined, mark:Vec3|undefined
  let aid:{ratio:number;distance:number;ref:Contact;mark:Vec3}|undefined
  function assist(c:Vec3,r:number,key:Contact) {
    const distance=ray.origin.distanceTo(c)
    const miss=Math.max(0,ray.distanceToPoint(p.copy(c))-r),ratio=miss/Math.max(distance,.001)
    if(ratio>slope || miss>.16 || distance>limit || ray.direction.dot(p.copy(c).sub(ray.origin))<=0 ||
      aid && ratio>=aid.ratio) return
    aid={ratio,distance,ref:key,mark:c}
  }
  function take(d:number,entry:Contact,priority=0) {
    if(d<0 || d>limit+.006 || d-priority>=best) return
    best=d-priority
    ref=entry
    mark=xyz(ray.at(d,p))
  }
  function ball(c:Vec3,r:number,key:Contact,expand=false,priority=0) {
    sphere.center.copy(c)
    sphere.radius=r
    if(ray.intersectSphere(sphere,p)) take(ray.origin.distanceTo(p),key,priority)
    else if(expand) assist(c,r,key)
  }
  function slab(c:T.Vector3,h:T.Vector3,rot:T.Quaternion) {
    q.copy(rot).invert()
    local.origin.copy(ray.origin).sub(c).applyQuaternion(q)
    local.direction.copy(ray.direction).applyQuaternion(q)
    box.min.copy(h).negate()
    box.max.copy(h)
    return local.intersectBox(box,p)?p.distanceTo(local.origin):Infinity
  }
  function disc(c:Vec3,top:number,r:number,key:Contact) {
    if(ray.direction.y>=-.0001) return
    const t=(top-eye.y)/ray.direction.y
    if(t<0 || t>best+.01) return
    ray.at(t,p)
    if((p.x-c.x)**2+(p.z-c.z)**2<=r*r) take(t,key,.003)
  }
  const center=new T.Vector3(),h=new T.Vector3(),rot=new T.Quaternion()
  const land=frame.outdoors
  if(land){
    const relative=new T.Vector3()
    land.members.forEach((f,id)=>{
      if(f.broken)return
      const distance=slab(center.copy(f.center),h.copy(f.half),rot.copy(f.rotation))
      if(distance>=best||distance>limit+.006)return
      relative.copy(ray.direction).multiplyScalar(distance+.002).add(ray.origin).sub(center).applyQuaternion(q)
      take(distance,{kind:'member',id,local:xyz(relative)})
    })
    rot.identity()
    if(wind)for(const c of land.runoff){
      if(c.depthM<.025)continue
      center.set(c.x,c.ground+c.depthM-.008,c.z)
      h.set(.5,.012,.5)
      take(slab(center,h,rot),{kind:'runoff',x:c.x,z:c.z,id:Math.floor(c.x)+128*Math.floor(c.z)})
    }
  }
  if(wind)frame.fronts?.forEach((face,id)=>{
    if(ray.distanceSqToPoint(center.copy(face.center))>face.half.x**2+face.half.y**2+.01)return
    const d=slab(center,h.copy(face.half),rot.setFromAxisAngle(up,face.yaw))
    take(d,{kind:'front',id})
  })
  let aperture:number|undefined,windowDepth=Infinity
  frame.panels?.forEach((panel,id)=>{
    if(panel.hidden) return
    if(wind && (panel.open || panel.broken) && !isLatch(panel) &&
      panel.part!=='roof' && panel.half.y>.25) {
      const depth=slab(center.copy(panel.center),h.copy(panel.half),rot.setFromAxisAngle(up,panel.yaw))
      if(depth<windowDepth) {windowDepth=depth;aperture=id}
    }
    if(panel.broken) return
    const key={kind:'panel',id} as const
    if(isLatch(panel)) {
      ball(handlePoint(panel,frame.basins),.064,key,true,.022)
      if(panel.open) return
    }
    panelPose(panel).decompose(center,rot,h)
    h.copy(panel.half)
    if(wind&&panel.part==='wall'&&h.y<=.09&&Math.min(h.x,h.z)<.03){
      const ditch=frame.basins?.some(b=>b.bankCells&&Math.abs(b.center.x-panel.center.x)<b.nx*b.dx*.5+.055&&
        Math.abs(b.center.z-panel.center.z)<b.nz*b.dx*.5+.055)
      const padding=ditch?(touch?.21:.147):(touch?.088:.055)
      h.y+=ditch?.066:.023
      if(h.x<h.z)h.x=padding
      else h.z=padding
    }
    take(slab(center,h,rot),key)
  })
  if(frame.basins?.[shelf.channel] && frame.bodies.some(parcelBody)) {
    const key={kind:'berth',id:shelf.channel} as const
    ball(lamp,.214,key,true)
    ball(windlass,.238,key,true)
    take(slab(center.set(landing.x,.414,landing.z),h.set(.104,.32,.118),rot.identity()),key)
  }
  for(const b of frame.bodies) {
    if(!actual(b)) continue
    const key={kind:'body',id:b.handle.id,generation:b.handle.generation} as const
    if(b.shape==='Cube' || b.shape==='Ice' || b.shape==='Metal' || b.shape==='Glass') {
      h.set(b.size,b.halfHeight??b.size,b.size)
      take(slab(center.copy(b.position),h,rot.copy(b.rotation)),key)
    } else if(b.role==='focus' && b.shape==='Crystal') {
      q.copy(b.rotation).invert()
      local.origin.copy(ray.origin).sub(b.position).applyQuaternion(q)
      local.direction.copy(ray.direction).applyQuaternion(q)
      take(lanternDistance(local,b.size),key)
    } else ball(b.position,b.size,key,true)
  }
  // A grass patch is a sparse stand of blades. Its metre-wide selector
  // shouldn't swallow a visible crate. Resolve solid occluders first,
  // then keep wheat, brush and neighbouring grass directly aimable.
  if(land){
    const throughGrass=ref?.kind==='body'
    rot.identity()
    land.cover.forEach((f,id)=>{
      if(throughGrass&&f.kind==='grass')return
      if(f.fuelKg<=0||f.exposed<.025)return
      center.copy(f.center)
      h.copy(f.half)
      const loss=f.half.y*(1-f.exposed*(.2+.8*f.fuelFraction))
      center.y-=loss
      h.y-=loss
      if(ray.distanceSqToPoint(center)>1.18)return
      take(slab(center,h,rot),{kind:'cover',id})
    })
  }
  frame.basins?.forEach((b,id)=>{
    if(b.pipe) {
      const key={kind:'gate',id} as const
      ball(gatePoint(b),.131,key,true,.015)
      const seat=millSeat(b)
      if(seat) {
        const d=slab(center.set(seat.x,seat.y,seat.z),h.set(seat.r,seat.r,.128),rot.identity())
        if(Number.isFinite(d) && p.x*p.x+p.y*p.y<=seat.r*seat.r) take(d,key)
      }
    }
    if(ray.direction.y>=-.0001) return
    const half=b.dx*.5
    for(let cell=0;cell<b.cells.length;cell++) {
      const c=b.cells[cell]
      if(!c.kg) continue
      const t=(c.level+.083*c.iceM+(c.oilM??0)-eye.y)/ray.direction.y
      if(t<0 || t>=best || t>limit+.006) continue
      ray.at(t,p)
      if(Math.abs(p.x-c.x)<=half+.00001 && Math.abs(p.z-c.z)<=half+.00001) take(t,{kind:'basin',id,cell})
    }
  })
  frame.vessels?.forEach((v,id)=>{
    const vertical=v.up?new T.Vector3().copy(v.up).normalize():up.clone().applyQuaternion(rot.copy(v.rotation).invert())
    const height=cutHeight(vertical)
    rot.copy(v.rotation)
    h.setScalar(v.dx*.5)
    let nearest=Infinity, near:Contact|undefined, gas=Infinity, headspace:Contact|undefined
    let entered=false,film:Contact|undefined,gap=Infinity
    const pixels=viewport*v.dx/(2*Math.tan(camera.fov*Math.PI/360)*ray.origin.distanceTo(v.center))
    const tiny=pixels<(touch?12:8)
    for(let cell=0;cell<v.cells.length;cell++) {
      const c=v.cells[cell],at=atCell(v,cell)
      if(tiny && occupiedOil((c.oilFraction??0)*800*v.dx**3)) {
        const miss=ray.distanceToPoint(p.copy(at))
        const allowance=v.dx*.44+Math.min(v.dx*.64,slope*.65*ray.origin.distanceTo(at))
        if(miss<=allowance && miss<gap) {gap=miss;film={kind:'vessel',id,cell,layer:'oil'}}
      }
      const d=slab(center.copy(at),h,rot)
      if(d===Infinity) {
        const miss=ray.distanceToPoint(center)
        if(miss>=nearest || miss>Math.min(.18,v.dx*.55+slope*ray.origin.distanceTo(center))) continue
        nearest=miss
        near={kind:'vessel',id,cell,layer:occupiedOil((c.oilFraction??0)*800*v.dx**3)?'oil':c.fraction>.04?'water':'gas'}
        continue
      }
      // Transparent headspace can cover the liquid plane. Test this ray's
      // intersection with the tilted free surface, even halfway into a cell.
      // Only use a gas target if it did not actually cross liquid.
      entered=true
      const y=p.dot(vertical)/v.dx,oil=c.oilFraction??0
      const level=height(c.fraction)
      let drop=d,top=y
      if(c.fraction<.00001 || (c.fraction<.99999 && y>level)) {
        if(d<gas && c.pocket!==undefined) {gas=d;headspace={kind:'vessel',id,cell,layer:'gas'}}
        const dy=local.direction.dot(vertical)
        if(c.fraction<.00001 || dy>=-1e-7) continue
        drop+=v.dx*(level-y)/dy
        if(!box.containsPoint(local.at(drop,p))) continue
        top=level
      }
      const layer=occupiedOil(oil*800*v.dx**3) && top>=height(Math.max(0,c.fraction-oil))-.0001?'oil':'water'
      take(drop,{kind:'vessel',id,cell,layer})
    }
    if(headspace && (ref?.kind!=='vessel' || ref.id!==id)) take(gas,headspace)
    if(ref?.kind==='vessel' && ref.id===id) {
      // A three-pixel film at the neck should be selectable at arm's
      // length. Near the pot the actual fill planes regain full precision.
      if(film && ref.layer!=='oil') {ref=film;mark=contactAt(frame,film)?.mark}
    } else if(near && !entered) {
      const point=contactAt(frame,film??near)?.mark
      if(point) assist(point,v.dx*.52,film??near)
    }
  })
  frame.water?.forEach(w=>disc(w.position,w.position.y+w.depth*.5,w.radius,
    {kind:'water',id:w.source.id,generation:w.source.generation,parcel:w.parcelId??0}))
  frame.groundOil?.forEach((d,i)=>disc(d.position,d.position.y+d.depth*.5,d.radius,{kind:'film',id:d.parcelId??i}))
  frame.fuelPools?.forEach((d,id)=>disc(d.center,d.center.y+d.depth,d.radius,{kind:'pool',id}))
  // Empty space inside an open window accepts a draft. Keep solid
  // targets visible through it directly pushable.
  if(aperture!==undefined && windowDepth<best && (!ref || ref.kind==='panel' &&
      frame.panels?.[ref.id]?.part==='wall')) take(windowDepth,{kind:'vent',id:aperture})
  // Expanding the touch radius of a catch must never hide a direct hit
  // on the vessel next to it, or select through a nearer solid.
  // Once a water stroke is locked, an enlarged touch target beside the
  // stroke cannot steal its endpoint. Direct hits can still form a link.
  if(aid && aid.distance<best && (!ref || ref.kind==='basin' && ref.id!==strokeBasin) && sight(eye,aid.mark,0,area.camera)>=.99999) {
    ref=aid.ref;mark=aid.mark
  }
  // Only a clear line through visible smoke/steam can bind air. Never
  // replace a solid, latch or wet surface already under the reticle.
  if(land&&!ref)for(const c of land.air)for(const s of c.layers??[]){
    const d=openDepth(s.band,c.waterM)
    if(!d||!s.gasBurnW&&(s.smokeKg+.2*s.mistKg)/d<.00019)continue
    const {x,z}=c,point=vec3(x,c.ground+openMid(s.band,c.waterM),z)
    ball(point,.58,{kind:'draft',point,id:Math.floor(x)+128*Math.floor(z)+16384*s.band})
  }
  if(wind&&land&&!ref&&ray.direction.y<-.001){
    // Only an otherwise empty sightline can address the open air above
    // the terrain. A wall, valve or object keeps priority over this gesture.
    for(let t=.18;t<=limit;t+=.18){
      ray.at(t,p)
      const floor=area.height(p.x,p.z)
      if(p.y>floor+.04)continue
      if(Math.max(Math.abs(p.x),Math.abs(p.z))<land.radius){
        const point=vec3(p.x,floor+.12,p.z)
        mark=point
        ref={kind:'ground',point,id:Math.floor(p.x)+128*Math.floor(p.z)}
      }
      break
    }
  }
  if(!ref || !mark) return
  const hit=contactAt(frame,ref)
  if(!hit || horizontal(feet,hit.point)>reach || !clearGround(eye,mark,area)) return
  hit.mark=mark
  return hit
}
