import { MAX_STROKE, WATER_LIFT_M, vec3, type EntityHandle, type HostAPI, type Vec3, type WorldFrame } from '../contracts'
import type { LanguageClient } from '../ide/language-service/client'
import type { FieldCastContext } from '../world'
import {conductionPort} from '../world/enthalpy'
import { compileBuiltin, type Inscription } from './grimoire'
import { clearGround, contactAt, exposedOil, type Contact, type Hit } from './contact'
import { clamp, horizontal, sight, type Terrain } from './motion'

export const arts=['heat','cold','push'] as const
export type Art=typeof arts[number]
export const artName={heat:'引火',cold:'凝霜',push:'御风'}
export const artTint={heat:'#ff9459',cold:'#7ce4ff',push:'#a0efc4'}
const heat=[512,4096,16384,32768]
const trace=(action:string)=>`for i in 0..${MAX_STROKE} {
    if i >= stroke_size() { return; }
    ${action}(stroke_point(i), stroke_mana(i));
  }`

// A gesture selects a small verified Arc program. No source, graph or
// bytecode is generated from user coordinates on the animation thread.
interface Formula { title:string; art:Art; fees:number[]; code:string; entity?:boolean }
const formulas={
  Warm:{title:'升温',art:'heat',fees:heat,entity:true,code:'heat(target, stroke_mana(0));'},
  Cool:{title:'抽热',art:'cold',fees:heat,entity:true,code:'chill(target, stroke_mana(0));'},
  LinkSurfaces:{title:'引热',art:'cold',fees:[512,4096],
    code:'let q = conduct_surfaces(cast_aim(), stroke_point(0), stroke_mana(0));'},
  LinkLand:{title:'引热',art:'cold',fees:[512,4096],entity:true,
    code:'let q = conduct_land(target, stroke_point(0), stroke_mana(0));'},
  LinkShore:{title:'引热',art:'cold',fees:[512,4096],
    code:'let q = conduct_shore(cast_aim(), stroke_point(0), stroke_mana(0));'},
  LinkWater:{title:'引热入水',art:'cold',fees:[512,4096],entity:true,
    code:'let q = conduct_water(target, stroke_point(0), stroke_mana(0));'},
  LinkFuel:{title:'引热入油',art:'cold',fees:[512,4096],entity:true,
    code:'let q = conduct_fuel(target, stroke_point(0), stroke_mana(0));'},
  Conduit:{title:'引热',art:'cold',fees:[4096],entity:true,code:`
    let end = stroke_point(0);
    for sink in query_sphere(end, 0.02) {
      if length(sink.position - end) < 0.001 {
        transfer_heat(target, sink, stroke_mana(0));
        return;
      }
    }`},
  Dry:{title:'引火',art:'heat',fees:heat,code:trace('heat_land')},
  Smother:{title:'退火',art:'cold',fees:heat,code:trace('chill_land')},
  Furrow:{title:'开沟',art:'push',fees:[256,1024,1536],code:'let kg = furrow(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Dew:{title:'凝露',art:'cold',fees:[256,1024,2048],code:'let q = chill_air(cast_aim(),stroke_mana(0));'},
  Plume:{title:'热涌',art:'heat',fees:[512,2048,4096],code:'heat_air(cast_aim(),stroke_mana(0));'},
  Draft:{title:'引风',art:'push',fees:[64],code:'let j = draft_at(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Stream:{title:'拨流',art:'push',fees:[64,256],code:'let j = drive_flow(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Gust:{title:'送风',art:'push',fees:[64],code:'let j = gust_at(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Thaw:{title:'融冰',art:'heat',fees:heat,code:trace('heat_water')},
  Frost:{title:'结霜',art:'cold',fees:heat,code:trace('chill_water')},
  Kindle:{title:'暖油',art:'heat',fees:heat,code:trace('heat_fuel')},
  Quench:{title:'冷油',art:'cold',fees:heat,code:trace('chill_fuel')},
  Air:{title:'暖风',art:'heat',fees:[512],code:'heat_air(cast_aim(),stroke_mana(0));'},
  Vent:{title:'引风',art:'push',fees:[768],code:`
    let p = cast_aim();
    for i in 0..32 {
      if !opening_at(p) { return; }
      let air = push_air(p, stroke_impulse(), stroke_mana(0));
      if length(air) < 0.00001 { return; }
      wait_ticks(1);
    }`},
  Shower:{title:'扬水',art:'push',fees:[32],code:'let kg = spray_water(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Wave:{title:'推浪',art:'push',fees:[32],code:'push_water(cast_aim(), stroke_impulse(), stroke_mana(0));'},
  Shove:{title:'推移',art:'push',fees:[512],entity:true,code:'apply_impulse(target, stroke_impulse());'},
  Turn:{title:'转闸',art:'push',fees:[12],code:'let p = cast_aim(); set_gate(p, 1.0 - gate_at(p));'},
  Swing:{title:'开合',art:'push',fees:[16],code:'let p = cast_aim(); set_open(p, !opening_at(p));'},
  Knock:{title:'冲击',art:'push',fees:[4096],code:'breach(cast_aim(), stroke_mana(0));'},
  Lid:{title:'启封',art:'push',fees:[12],code:'let p=cast_aim(); if lid_at(p) > 0.5 { set_lid(p, 0.0); } else { set_lid(p, 1.0); }'},
  Tilt:{title:'倾转',art:'push',fees:[4],code:'tip_vessel(cast_aim(), stroke_impulse());'},
} satisfies Record<string,Formula>

type Action=keyof typeof formulas
export type TouchBook=Map<string,Inscription>
export async function packTouch(client:Pick<LanguageClient,'build'>) {
  const book:TouchBook=new Map()
  for(const [action,f] of Object.entries<Formula>(formulas)) for(const mana of f.fees) {
    const name='Field'+action+'M'+mana
    const source=`spell ${name}(${f.entity?'target: Entity':''}) {
  mana_limit(${mana});
  ${f.code}
}`
    book.set(action+mana,await compileBuiltin(client,{name,source,title:f.title,summary:f.title,mana,tint:artTint[f.art],radius:.25}))
  }
  return book
}

export interface TouchIntent {
  ref:Contact
  art:Art
  /** [0,1] from the local hold clock. */
  strength:number
  path:Contact[]
  direction?:Vec3
  end?:Contact
  spray?:Contact
  /** The first drag after the soil mark appears orients a cut. */
  till?:boolean
}
export interface TouchCast extends TouchIntent { action:Action; limit:number; amount:number }
export interface Delivery {
  aim:Vec3
  target?:EntityHandle
  stroke:NonNullable<FieldCastContext['stroke']>
  impulse?:Vec3
  anchor?:boolean
  check?:(host:HostAPI)=>void
}

const isWater=(h:Hit)=>h.surface==='water' || h.surface==='ice'
const land=(h:Hit)=>h.surface==='cover'||h.surface==='member'
export const shoreHit=(h?:Hit)=>!!h&&h.ref.kind==='basin'&&isWater(h)
// Route a thermal link through the visible surface of a plant. A taller
// ear can reach over a low sill, a short charred stalk no longer can.
export const landPort=(h:Hit)=>h.surface==='cover'?h.mark:h.point
const pair=(hit:Hit,end:Hit)=>land(hit)?{site:hit,other:end}:land(end)?{site:end,other:hit}:undefined
export function actionFor(hit:Hit,t:TouchIntent,end?:Hit):Action|undefined {
  const {surface:s,ref}=hit
  if(t.end&&t.art!=='push'&&(land(hit)||end&&land(end))){
    const other=end&&pair(hit,end)?.other
    if(other&&land(other))return 'LinkSurfaces'
    if(shoreHit(other))return 'LinkShore'
    return other?.prop?.material&&other.prop.role!=='fixed'&&other.prop.role!=='moving'?'LinkLand':undefined
  }
  if(ref.kind==='runoff')return t.art==='push'?'Stream':undefined
  if(ref.kind==='front'){
    if(t.art!=='push')return
    if(t.direction||s==='vent')return 'Draft'
    return !hit.opened&&t.strength>=.65?'Knock':'Swing'
  }
  if(ref.kind==='draft')return t.art==='push'?'Draft':t.art==='heat'?'Plume':'Dew'
  if(t.art==='push'&&t.direction?.y&&(land(hit)||s==='ground'))return 'Draft'
  if(hit.soil&&t.art==='push'&&(!t.direction||t.till)&&t.strength>=.82)return 'Furrow'
  if(s==='ground')return t.art==='push'?'Gust':undefined
  if(s==='cover'||s==='member'){
    if(t.art==='push')return s==='member'&&!hit.detached&&t.strength>=.65&&!t.direction?'Knock':'Gust'
    return t.art==='heat'?'Dry':'Smother'
  }
  if(s==='gate') return 'Turn'
  if(t.art==='push' && (s==='vent' || hit.opened && (s==='window'||s==='door') && t.direction)) return 'Vent'
  if(s==='door' || s==='window' || s==='latch') return 'Swing'
  if(t.art==='push') {
    if(ref.kind==='vessel') return t.direction?'Tilt':'Lid'
    if(ref.kind==='basin' && s!=='ice')return t.spray?(s==='water'?'Shower':undefined):'Wave'
    if(s==='body' && hit.prop?.role!=='fixed' && hit.prop?.role!=='moving') return 'Shove'
    if(s==='wall' && t.strength>=.65) return 'Knock'
    return
  }
  if(s==='body') {
    if(!hit.prop?.material || hit.prop.role==='moving' || hit.prop.role==='fixed') return
    if(t.end) {
      if(!end) return
      if(end.ref.kind==='body' && end.ref.id!==ref.id) return 'Conduit'
      if(end.surface==='oil') return 'LinkFuel'
      if(isWater(end)) return 'LinkWater'
      return
    }
    return t.art==='heat'?'Warm':'Cool'
  }
  if(t.end && (isWater(hit) || s==='oil')) {
    if(!end?.prop?.material || end.prop.role==='fixed' || end.prop.role==='moving') return
    return s==='oil'?'LinkFuel':'LinkWater'
  }
  if(s==='oil') return t.art==='heat'?'Kindle':'Quench'
  if(isWater(hit)) return t.art==='heat'?'Thaw':'Frost'
  if(s==='gas' && t.art==='heat') return 'Air'
}

function allowance(action:Action,k:number) {
  switch(action) {
    case 'Dry': return Math.round(8192+24576*k)
    case 'Smother': return Math.round(4096+12288*k)
    case 'Furrow': return Math.round(360+1040*Math.max(0,(k-.82)/.18))
    case 'Stream': return Math.round(18+174*k*k)
    case 'Draft':
    case 'Gust': return Math.round(7+57*k)
    case 'Warm': return Math.round(4096+28672*k)
    case 'Cool': return Math.round(2048+14336*k)
    case 'LinkWater': case 'LinkFuel': case 'LinkSurfaces': case 'LinkLand': case 'LinkShore': return Math.round(256+3840*k)
    case 'Conduit': return Math.round(1024+3071*k) // query_sphere costs the last MP
    case 'Kindle': return Math.round(4096+12288*k)
    case 'Quench': return Math.round(512+3584*k)
    case 'Air': return Math.round(170+150*k)
    case 'Dew': return Math.round(240+1808*k)
    case 'Plume': return Math.round(512+3584*k)
    case 'Frost': return Math.round(4096+28672*k)
    case 'Thaw': return Math.round(4096+28672*k)
    case 'Knock': return Math.round(1024+3072*k)
    case 'Vent': return 32*Math.round(2+22*k)
    case 'Shower': return Math.round(2+23*k)
    case 'Wave': return Math.round(4+28*k)
    default: return formulas[action].fees[0]
  }
}

// The cap still comes from the equipped wand and unreserved MP. A weak
// wand can use the same gesture, with less heat available along its path.
export function touchSpell(book:TouchBook,frame:WorldFrame,input:TouchIntent,budget:number) {
  const hit=contactAt(frame,input.ref)
  if(!hit) return
  const strength=clamp(input.strength,0,1)
  const action=actionFor(hit,{...input,strength},input.end && contactAt(frame,input.end))
  if(!action) return
  const fees=formulas[action].fees,cap=fees.filter(m=>m<=budget).at(-1)
  // A short flick onto a nearby object should leave water for a second
  // throw. At long range the same work lifts less mass, as in spray_water.
  const request=action==='Shower' && input.spray?.kind==='body'
    ? 1+Math.floor(24*strength**3) : allowance(action,strength)
  const amount=Math.min(request,cap??fees[0])
  const limit=fees.find(m=>m>=amount)!
  const spell=book.get(action+limit)
  if(!spell) return
  const touch:TouchCast={...input,action,strength,amount,limit}
  return {spell,touch,point:hit.point}
}

// Aiming solves just the initial velocity. The preview is a ballistic
// estimate. After release the water can be blown aside or hit a roof.
export function waterArc(frame:WorldFrame,start:Hit,end:Contact){
  const target=contactAt(frame,end)
  if(!target||!frame.outdoors||start.surface!=='water'||start.ref.kind!=='basin'||
    !(end.kind==='cover'||end.kind==='ground'||end.kind==='member'||target.prop?.role==='test'))return
  const a=start.point,b=target.point
  const dx=b.x-a.x,dz=b.z-a.z,r=Math.hypot(dx,dz)
  if(r<.4||r>19)return
  const y=a.y+WATER_LIFT_M
  const h=b.y+(end.kind==='cover'?.04-frame.outdoors.cover[end.id].half.y:
    target.prop?.size ? target.prop.size*.6 : 0)-y
  const t=clamp(Math.sqrt(2*Math.hypot(r,h)/9.81),.69,1.85)
  const v=vec3(dx/t,h/t+4.905*t,dz/t)
  if(v.y<.15||Math.hypot(v.x,v.y,v.z)>16)return
  const points=Array.from({length:21},(_,i)=>{
    const s=i*t/20
    return vec3(a.x+s*v.x,y+s*(v.y-4.905*s),a.z+s*v.z)
  })
  return {v,points,impact:points[20]}
}

function unit(p:Vec3) {
  const r=Math.hypot(p.x,p.z)
  return r<1e-6?vec3(0,0,-1):vec3(p.x/r,0,p.z/r)
}
export const strokeAxis=(hit:Hit,feet:Vec3,direction?:Vec3)=>
  unit(direction??vec3(hit.point.x-feet.x,0,hit.point.z-feet.z))
export function shove(hit:Hit,feet:Vec3,strength:number,direction?:Vec3) {
  const dir=strokeAxis(hit,feet,direction)
  const j=Math.min(52,(hit.prop?.massKg??1)*(3.1+8*strength))
  return vec3(dir.x*j,(.16+.24*strength)*j,dir.z*j)
}
// Dragging onto a visible surface places an upper bound on the impulse.
// Solve for the bottom of the body crossing the desired water level on
// the falling branch. This is a range estimate, never a homing force.
// Wind, obstacles, the actual charge and the wand's impulse cap still win.
export function skimStrength(hit:Hit,point:Vec3,charge:number) {
  const b=hit.prop
  if(!b || b.role==='focus' || !b.massKg)return charge
  const distance=horizontal(b.position,point)
  if(distance<.08)return charge
  const dir=unit(vec3(point.x-b.position.x,0,point.z-b.position.z))
  const along=dir.x*b.velocity.x+dir.z*b.velocity.z
  const rise=point.y+(b.halfHeight??b.size)-b.position.y
  const reaches=(k:number)=>{
    const j=shove(hit,b.position,k,dir)
    const forward=along+(j.x*dir.x+j.z*dir.z)/b.massKg!
    const up=b.velocity.y+j.y/b.massKg!
    const square=up*up-2*9.81*rise
    return square>=0 && forward*(up+Math.sqrt(square))/9.81>=distance
  }
  if(!reaches(charge))return charge
  let lo=0,hi=charge
  for(let i=0;i<12;i++){
    const mid=(lo+hi)/2
    if(reaches(mid))hi=mid
    else lo=mid
  }
  return hi
}
const argument=(point:Vec3,mana:number)=>[{point,mana}]

// Coalesced touch events can jump several metres along the same row.
// Clip the segment to the actual planted rectangles, including partial
// border cells. A single shared corner is not a strip of vegetation.
export function traceCover(frame:WorldFrame,t:TouchIntent,previous:number|undefined,next:number){
  const cover=frame.outdoors?.cover,ref=t.ref
  if(!cover||ref.kind!=='cover'||previous===next||t.path.length>=MAX_STROKE-1)return
  const a=previous===undefined?undefined:cover[previous]?.center,b=cover[next]?.center
  if(!b)return
  const add=(id:number)=>{
    if(id!==ref.id&&t.path.length<MAX_STROKE-1&&!t.path.some(p=>p.id===id))
      t.path.push({kind:'cover',id})
  }
  if(a){
    const dx=b.x-a.x,dz=b.z-a.z
    const crossed:{id:number;enter:number}[]=[]
    const steps=Math.abs(Math.floor(a.x)-Math.floor(b.x))+Math.abs(Math.floor(a.z)-Math.floor(b.z))
    if(steps>1)for(let id=0;id<cover.length;id++){
      const f=cover[id]
      if(id===previous||id===next||f.fuelKg<=0||f.exposed<.025)continue
      const x=f.center.x-a.x,z=f.center.z-a.z,h=f.half
      if(dx===0&&Math.abs(x)>=h.x||dz===0&&Math.abs(z)>=h.z)continue
      const u=dx?x/dx:0,v=dz?z/dz:0
      const ex=dx?h.x/Math.abs(dx):Infinity,ez=dz?h.z/Math.abs(dz):Infinity
      const enter=Math.max(0,u-ex,v-ez),leave=Math.min(1,u+ex,v+ez)
      if(leave-enter>1e-8)crossed.push({id,enter})
    }
    for(const p of crossed.sort((a,b)=>a.enter-b.enter))add(p.id)
  }
  add(next)
}

// Dilate the player's actual line in grid space. Use centre to centre
// distances, so a motion event spanning a dozen cells cannot leave holes.
export function sweptCells(frame:WorldFrame,trace:TouchIntent) {
  const ref=trace.ref
  if(ref.kind!=='basin') return [ref]
  const b=frame.basins?.[ref.id]
  if(!b) return []
  const line=[ref,...trace.path.filter(p=>p.kind==='basin' && p.id===ref.id)]
    .map(p=>b.cells[(p as typeof ref).cell]).filter(Boolean)
  if(!line.length) return []
  const surface=contactAt(frame,ref)?.surface
  const isOil=surface==='oil' && trace.art!=='push'
  // A held point concentrates heat, a dragged path shares it over the wake.
  // This lets a small pool boil at one spot without heating an entire canal.
  if(!isOil && trace.art==='heat' && line.length===1) return [ref]
  let radius=trace.art==='push'?0:isOil?.08+trace.strength*.21:
    Math.max(b.dx*.78,.125)+trace.strength*(line.length>1?.10:trace.art==='heat'?.11:.205)
  // A first tap on free water spreads the same work into a thin flake.
  // Keep concentrated repairs, narrow strokes and oil independently aimable.
  if(surface==='water' && trace.art==='cold' && line.length===1)
    radius=Math.max(radius,Math.min(b.dx,.2))
  const cells:{index:number;d:number;along:number}[]=[]
  b.cells.forEach((c,index)=>{
    if(!c.kg || isOil!==exposedOil(c) && trace.art!=='push') return
    let d=Infinity,along=0
    for(let j=0;j<line.length;j++) {
      const a=line[j],next=line[j+1]??a
      const x=next.x-a.x,z=next.z-a.z
      const t=clamp(((c.x-a.x)*x+(c.z-a.z)*z)/Math.max(1e-9,x*x+z*z),0,1)
      const dist=(c.x-a.x-t*x)**2+(c.z-a.z-t*z)**2
      if(dist<d) {d=dist;along=j+t}
    }
    if(d<=radius*radius+1e-9) cells.push({index,d,along})
  })
  return cells.sort((a,b)=>a.d-b.d || a.along-b.along).slice(0,MAX_STROKE)
    .map(({index}):Contact=>({kind:'basin',id:ref.id,cell:index}))
}

function gather(frame:WorldFrame,t:TouchIntent,hit:Hit) {
  const ref=hit.ref
  if(ref.kind==='basin') return sweptCells(frame,t)
  if(ref.kind==='vessel' && ref.layer==='oil') {
    const v=frame.vessels![ref.id]
    // A short arc of heat on the connected exposed layer, in vessel space.
    const first=v.cells[ref.cell].center,r=v.dx*(.55+t.strength*1.08)
    const refs:Contact[]=[]
    for(let i=0;i<v.cells.length && refs.length<MAX_STROKE;i++) {
      const c=v.cells[i]
      if(c.oilFraction && Math.hypot(first.x-c.center.x,first.y-c.center.y,first.z-c.center.z)<=r)
        refs.push({...ref,cell:i})
    }
    return refs
  }
  return [ref]
}

type OpenPath=(from:Vec3,to:Vec3,member?:boolean|'pair')=>boolean

export function withinStroke(feet:Vec3,tip:Vec3,point:Vec3,reach:number,area:Terrain,exposed:OpenPath){
  return horizontal(feet,point)<=reach && clearGround(tip,point,area) &&
    sight(tip,point,0,area.walls)>=.999999 && exposed(tip,point)
}

// Both ends must be visible to the wand and to each other. This routine
// is also used while drawing, so a failed connection dims before release.
export function canLink(hit:Hit,end:Hit,feet:Vec3,tip:Vec3,reach:number,area:Terrain,open:OpenPath) {
  const body=hit.prop??end.prop
  if(end.temperature===undefined || hit.temperature===undefined ||
    Math.abs(hit.temperature-end.temperature)<.05 || horizontal(feet,end.point)>reach) return false
  if(land(hit)&&land(end)){
    const a=landPort(hit),b=landPort(end)
    return (hit.ref.kind!==end.ref.kind||hit.ref.id!==end.ref.id)&&
      Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=8&&clearGround(tip,a,area)&&clearGround(tip,b,area)&&
      clearGround(a,b,area)&&open(tip,a,true)&&open(tip,b,true)&&open(a,b,'pair')
  }
  const link=pair(hit,end)
  if(link){
    const {site,other}=link
    if(!shoreHit(other)&&(!body?.material||body.flowing||body.role==='fixed'||body.role==='moving'))return false
    const a=body?conductionPort(body):other.point,b=landPort(site)
    const visible=(from:Vec3,to:Vec3,member=false)=>clearGround(from,to,area)&&
      (member||sight(from,to,0,area.walls)>=.999999)&&open(from,to,member)
    return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=8 && visible(tip,other.point)&&
      visible(tip,b,site.surface==='member')&&visible(a,b,site.surface==='member')
  }
  if(!body || body.flowing || !body.material) return false
  if(end.surface==='body' && (!end.prop?.material || end.prop.role==='fixed' || end.prop.role==='moving')) return false
  const a=hit.prop && end.prop ? hit.point:conductionPort(body)
  const b=hit.prop?end.point:hit.point
  return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=8 &&
    clearGround(tip,end.point,area) && sight(tip,end.point,0,area.walls)>=.999999 && open(tip,end.point) &&
    clearGround(a,b,area) && sight(a,b,0,area.walls)>=.999999 && open(a,b)
}

export function deliverTouch(frame:WorldFrame,t:TouchCast,feet:Vec3,tip:Vec3,reach:number,area:Terrain,
  exposed:OpenPath=()=>true):Delivery|undefined {
  const hit=contactAt(frame,t.ref)
  const end=t.end && contactAt(frame,t.end)
  if(!hit || t.action!==actionFor(hit,t,end)) return
  const aim=t.end?landPort(hit):t.action==='Draft'&&hit.port?hit.port:hit.point,prop=hit.prop
  const visible=(point:Vec3)=>withinStroke(feet,tip,point,reach,area,exposed)
  if(horizontal(feet,aim)>reach || !clearGround(tip,aim,area)) return
  // Closed panels contain their own pivot. Their host check omits that
  // specific collider and retains every intervening wall.
  if(t.ref.kind!=='panel' && t.ref.kind!=='member' && !visible(aim)) return
  const dir=strokeAxis(hit,feet,t.direction)
  const power=t.strength,m=t.amount
  const base={aim,target:prop?.handle,stroke:argument(aim,m)}
  switch(t.action) {
    case 'Turn': case 'Swing': return base
    case 'Furrow':
      return {...base,impulse:dir,check:h=>{h.quoteMatter!('furrow',[aim,dir,BigInt(m)])}}
    case 'Plume': case 'Dew':
      return {...base,check:h=>{h.quoteMatter!(t.action==='Dew'?'chill_air':'heat_air',[aim,BigInt(m)])}}
    case 'Draft': {
      const axis=t.direction??vec3(0,1,0),n=Math.max(1e-6,Math.hypot(axis.x,axis.y,axis.z))
      const d=vec3(axis.x/n,axis.y/n,axis.z/n)
      return {...base,impulse:d,check:h=>{h.quoteMatter!('draft_at',[aim,d,BigInt(m)])}}
    }
    case 'Stream':
      return {...base,impulse:dir,check:h=>{h.quoteMatter!('drive_flow',[aim,dir,BigInt(m)])}}
    case 'Gust':
      return {...base,impulse:dir,check:h=>{h.quoteMatter!('gust_at',[aim,dir,BigInt(m)])}}
    case 'Dry': case 'Smother': {
      const command=t.action==='Dry'?'heat_land':'chill_land'
      const targets=[hit]
      if(t.ref.kind==='cover')for(const ref of t.path){
        if(ref.kind!=='cover'||targets.length>=MAX_STROKE||targets.some(h=>h.ref.id===ref.id))continue
        const f=contactAt(frame,ref)
        if(f&&visible(f.point))targets.push(f)
      }
      const active=targets.filter(h=>command==='heat_land'||(h.temperature??20)>20)
      if(!active.length)return
      const stroke=active.map((h,i)=>({point:h.point,mana:Math.floor(m/active.length)+Number(i<m%active.length)}))
      return {aim,stroke,check:host=>{
        for(const s of stroke)host.quoteMatter!(command,[s.point,BigInt(s.mana)])
      }}
    }
    case 'Knock': return {...base,check:h=>{h.quoteMatter!('breach',[aim,BigInt(m)])}}
    case 'Warm': case 'Cool': {
      if(!prop || (t.action==='Cool' && (prop.thermalJ??0)<=0)) return
      return {...base,check:h=>{h.quoteMatter!(t.action==='Warm'?'heat':'chill',[prop.handle,BigInt(m)])}}
    }
    case 'LinkSurfaces': {
      if(!end||!canLink(hit,end,feet,tip,reach,area,exposed))return
      const finish=landPort(end)
      return {aim,stroke:argument(finish,m),
        check:h=>{h.quoteMatter!('conduct_surfaces',[aim,finish,BigInt(m)])}}
    }
    case 'LinkLand': case 'LinkShore': {
      if(!end||!canLink(hit,end,feet,tip,reach,area,exposed))return
      const {site,other}=pair(hit,end)!
      const port=landPort(site)
      if(other.prop){
        const target=other.prop.handle
        return {aim,target,stroke:argument(port,m),
          check:h=>{h.quoteMatter!('conduct_land',[target,port,BigInt(m)])}}
      }
      return {aim:other.point,stroke:argument(port,m),
        check:h=>{h.quoteMatter!('conduct_shore',[other.point,port,BigInt(m)])}}
    }
    case 'LinkWater': case 'LinkFuel': {
      const body=prop??end?.prop
      if(!body || !end || !canLink(hit,end,feet,tip,reach,area,exposed)) return
      const sample=prop?end.point:hit.point
      const cmd=t.action==='LinkFuel'?'conduct_fuel':'conduct_water'
      return {aim,target:body.handle,stroke:argument(sample,m),
        check:h=>{h.quoteMatter!(cmd,[body.handle,sample,BigInt(m)])}}
    }
    case 'Conduit': {
      if(!prop || !end?.prop || !canLink(hit,end,feet,tip,reach,area,exposed)) return
      // Arc's transfer_heat is deliberately directional. Resolve the hot
      // end here, after any queued spells and just before VM delivery.
      const [hot,cold]=hit.temperature! > end.temperature! ? [prop,end.prop] : [end.prop,prop]
      return {aim,target:hot.handle,stroke:argument(cold.position,m),
        check:h=>{h.quoteMatter!('transfer_heat',[hot.handle,cold.handle,BigInt(m)])}}
    }
    case 'Air': {
      if(t.ref.kind!=='vessel') return
      const v=frame.vessels![t.ref.id],p=v.pockets?.[v.cells[t.ref.cell].pocket!]
      if(!p) return
      const available=(p.dryKg*718+p.steamKg*1800+p.fuelVaporKg*282)*(2700-p.temperatureC)
      const mana=Math.min(m,Math.floor(available/16))
      if(mana<1) return
      return {aim,stroke:argument(aim,mana),check:h=>{h.quoteMatter!('heat_air',[aim,BigInt(mana)])}}
    }
    case 'Shove': {
      const impulse=shove(hit,feet,power,t.direction)
      return {...base,impulse,check:h=>{
        if(h.quoteMana!('apply_impulse',prop!.handle,impulse)>t.limit) throw new Error('目标移动太快')
      }}
    }
    case 'Vent': {
      const p=frame.panels![t.ref.id],s=Math.sin(p.yaw),c=Math.cos(p.yaw)
      const normal=p.half.x<p.half.z?vec3(c,0,-s):vec3(s,0,c)
      const dot=dir.x*normal.x+dir.z*normal.z
      if(Math.abs(dot)<.08) return
      const j=(.67+8.7*power)*dot
      return {aim,stroke:argument(aim,m/32),impulse:vec3(j*normal.x,0,j*normal.z)}
    }
    case 'Shower': {
      const shot=t.spray&&waterArc(frame,hit,t.spray)
      if(!shot)return
      return {...base,impulse:shot.v,check:h=>{h.quoteMatter!('spray_water',[aim,shot.v,BigInt(m)])}}
    }
    case 'Wave': {
      const c=frame.basins![t.ref.id].cells[(t.ref as Extract<Contact,{kind:'basin'}>).cell]
      if(c.iceM>=.001 && !c.broken && !c.flooded) return
      const p=vec3(c.x,c.level,c.z),force=13+83*power,j=vec3(force*dir.x,0,force*dir.z)
      return {aim:p,stroke:argument(p,m),impulse:j,check:h=>{h.quoteMatter!('push_water',[p,j,BigInt(m)])}}
    }
    case 'Lid': case 'Tilt': {
      const v=frame.vessels![t.ref.id]
      const j=Math.min(4,v.totalKg*v.dx**2*(.7+power*1.35))
      const impulse=t.action==='Tilt'?vec3(j*dir.z,0,-j*dir.x):undefined
      return {...base,impulse,anchor:true}
    }
    default: {
      const action=t.action==='Thaw'?'heat_water':t.action==='Frost'?'chill_water':t.action==='Kindle'?'heat_fuel':'chill_fuel'
      const oil=action==='heat_fuel' || action==='chill_fuel'
      const points=gather(frame,t,hit).map(r=>contactAt(frame,r)).filter((s):s is Hit=>
        !!s && visible(s.point) && (oil?s.surface==='oil':isWater(s)))
      const stroke:{point:Vec3;mana:number}[]=[]
      for(let i=0;i<points.length;i++) {
        const s=points[i]
        let mana=Math.floor(m/points.length)+Number(i<m%points.length)
        // Tiny films cannot store the full pulse. Spend only what the
        // remaining mass can accept, without rounding past the solver cap.
        if(oil) {
          const delta=action==='heat_fuel'?375-(s.temperature??20):(s.temperature??20)+35
          const cap=Math.floor((s.oilKg??0)*2000*delta/(action==='heat_fuel'?16:64))
          mana=Math.min(mana,cap)
        }
        if(mana>0) stroke.push({point:s.point,mana})
      }
      if(!stroke.length) return
      return {aim,stroke,check:host=>{
        for(const s of stroke) host.quoteMatter!(action,[s.point,BigInt(s.mana)])
      }}
    }
  }
}
