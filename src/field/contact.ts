import * as T from 'three'
import {vec3,type BasinFrame,type ColumnFrame,type PanelFrame,type SceneBody,type Vec3,type VesselFrame,type WorldFrame} from '../contracts'
import {millSeat} from './watermill'
import {lanternDistance} from './lantern'
import {panelPose} from '../rendering/building'
import {cutHeight} from '../rendering/vessels'
import {horizontal,sight,type Terrain} from './motion'

// Keep the identity, not a copy of a snapshot's temperature or phase.
// A container cell is in its body's local frame. Water columns are Eulerian,
// loose parcels and bodies are Lagrangian and can leave the scene.
export type Contact =
  | {kind:'body'; id:number; generation:number}
  | {kind:'panel'|'vent'|'gate'|'pool'|'film'; id:number}
  | {kind:'basin'; id:number; cell:number}
  | {kind:'vessel'; id:number; cell:number; layer:'water'|'oil'|'gas'}
  | {kind:'water'; id:number; generation:number; parcel:number}
export type Surface='body'|'water'|'ice'|'oil'|'gas'|'door'|'window'|'latch'|'wall'|'gate'|'vent'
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
}

const xyz=(p:T.Vector3)=>vec3(p.x,p.y,p.z)
const up=new T.Vector3(0,1,0)
const actual=(b:SceneBody)=>b.castId===undefined && b.role!=='summoned' && !b.flowing && b.material!=='Field' && b.material!=='Plasma'
export const isLatch=(p:PanelFrame)=>p.part==='window' && p.half.y<Math.min(p.half.x,p.half.z)
export function handlePoint(p:PanelFrame) {
  const c=p.center
  // A brass pin protrudes from small horizontal catches, including when
  // the support has slid away. Normal doors follow the renderer's hinge.
  if(isLatch(p)) return vec3(c.x+p.half.x+.061,c.y+.018,c.z+.047)
  return xyz(new T.Vector3().setFromMatrixPosition(panelPose(p)))
}
export const gatePoint=(b:BasinFrame)=>vec3(b.center.x,b.center.y+b.rimM+.07,b.center.z)
const occupiedOil=(kg:number|undefined)=>(kg??0)>.00012
// Match the optical transition of the thin-film shader. A few stray
// microlitres must not make an otherwise clear river impossible to freeze.
export const exposedOil=(c:ColumnFrame)=>occupiedOil(c.oilKg) &&
  (c.oilBurning || c.oilM===undefined || c.oilM>=.000037)
const atCell=(v:VesselFrame,i:number)=>xyz(new T.Vector3().copy(v.cells[i].center).applyQuaternion(v.rotation).add(v.center))

export function contactAt(frame:WorldFrame,ref:Contact):Hit|undefined {
  const {id}=ref
  switch(ref.kind) {
    case 'body': {
      const prop=frame.bodies.find(b=>b.handle.id===id && b.handle.generation===ref.generation)
      if(!prop || !actual(prop)) return
      return {ref,surface:'body',prop,point:prop.position,mark:prop.position,temperature:prop.temperatureC,burning:prop.burning}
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
      return {ref,surface,point:p.center,mark:handlePoint(p),opened:p.open}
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
  const n=Math.ceil(horizontal(a,b)*6)
  for(let i=1;i<n;i++) {
    const k=i/n
    if(a.y+(b.y-a.y)*k+.018 < area.height(a.x+(b.x-a.x)*k,a.z+(b.z-a.z)*k)) return false
  }
  return true
}

export function selectContact(camera:T.PerspectiveCamera, ndc:{x:number;y:number}, frame:WorldFrame, area:Terrain,
  feet:Vec3,reach:number, viewport=900, touch=false, wind=false):Hit|undefined {
  const cast=new T.Raycaster()
  cast.setFromCamera(new T.Vector2(ndc.x,ndc.y),camera)
  const ray=cast.ray,eye=xyz(ray.origin),far=ray.origin.distanceTo(feet)+reach+4
  const p=new T.Vector3(),q=new T.Quaternion(),local=new T.Ray(),box=new T.Box3(),sphere=new T.Sphere()
  const end=xyz(ray.at(far,p))
  const limit=far*sight(eye,end,0,area.camera)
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
      ball(handlePoint(panel),.058,key,true,.022)
      if(panel.open) return
    }
    panelPose(panel).decompose(center,rot,h)
    h.copy(panel.half)
    take(slab(center,h,rot),key)
  })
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
  if(aid && aid.distance<best && (!ref || ref.kind==='basin') && sight(eye,aid.mark,0,area.camera)>=.99999) {
    ref=aid.ref;mark=aid.mark
  }
  if(!ref || !mark) return
  const hit=contactAt(frame,ref)
  if(!hit || horizontal(feet,hit.point)>reach || !clearGround(eye,mark,area)) return
  hit.mark=mark
  return hit
}
