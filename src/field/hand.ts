import * as T from 'three'
import {MAX_STROKE,vec3,type HeatExhaust,type Vec3} from '../contracts'
import type {ChaseCamera} from './camera'
import {clearGround,contactAt,selectContact,type Contact,type Hit} from './contact'
import type {Expedition} from './expedition'
import {clamp,horizontal} from './motion'
import {millRun,parcel,parcelBody,shelf,windlass} from './millRun'
import {actionFor,arts,canLink,landPort,shoreHit,shove,skimStrength,strokeAxis,sweptCells,traceCover,waterArc,withinStroke,type Art,type TouchBook,type TouchIntent} from './touchSpells'

interface Pointer {x:number;y:number;finger:boolean}
interface Hold {
  first:Pointer
  start:number
  hit:Hit
  intent:TouchIntent
  keyboard:boolean
  shore?:Vec3
  lastPlant?:number
  missed?:boolean
  berth?:boolean
  joined?:Contact
}
export interface Focus {
  hit?:Hit
  art:Art
  point?:Vec3
  end?:Vec3
  charging:boolean
  /** Contact closes before the independent power arc starts filling. */
  settle?:number
  finger?:boolean
  spellTint?:string
  rejected?:{point:Vec3;age:number}
  starved?:boolean
  berth?:boolean
  blocked?:boolean
  deflected?:Vec3
  heatFlow?:1|-1
  resonance?:{from:Vec3;to:Vec3;alpha:number;other:Contact;receiving?:boolean}
  exhaust?:HeatExhaust
  strength:number
  path:Vec3[]
  flight?:{points:Vec3[];impact?:Vec3}
}
export const settleMs=175
export const lockProgress=(start:number,now=performance.now())=>clamp((now-start)/settleMs,0,1)
// A long swipe always casts wind. Only a short adjustment within
// the soil guide turns the cut, even on a slow frame after a long hold.
// Distances use screen height, independent of aspect ratio and DPI.
export function soilGesture(prior:boolean|undefined,strength:number,length:number){
  if(length>.22)return false
  return prior??strength>=.82
}
const durationMs=860
const atCentre={x:0,y:0,finger:false}
const forceHandle=(hit?:Hit)=>hit && ['door','window','latch','gate'].includes(hit.surface)
const glowTicks=198
function sameEndpoint(a:Contact,b:Contact) {
  return a.id===b.id && (a.kind==='body' && b.kind==='body' && a.generation===b.generation ||
    a.kind==='basin' && b.kind==='basin' && a.cell===b.cell)
}

// Capture is per pointer. Before the short dwell, a swipe orbits as usual.
// After it, the struck body stays bound and a stroke can cross the water
// without changing the view. A release samples the latest pose, not mouseup's
// nearest object. Input is never delayed by the feedback animation.
export class FieldHand {
  art:Art='heat'
  enabled=true
  private cursor?:Pointer
  private hold?:Hold
  private empty?:{pointer:Pointer;keyboard:boolean}
  private pulse?:{point:Vec3;start:number;starved:boolean}
  private afterglow?:{ref:Contact;at:number;before:number;ice?:number;oil:boolean;other?:Contact}
  private inspectUntil=0
  focus?:Focus
  constructor(private canvas:HTMLCanvasElement,private rig:ChaseCamera,
    private game:Expedition,private book:TouchBook) {}

  get held(){return !!(this.hold || this.empty)}
  get keyboard(){return !!(this.hold?.keyboard || this.empty?.keyboard)}
  get drawing(){return !!this.hold && lockProgress(this.hold.start)===1 &&
    !!actionFor(this.hold.hit,{...this.hold.intent,end:undefined,strength:1})}

  select(art?:Art) {
    const p=this.cursor
    this.clear()
    if(!p?.finger) this.cursor=p
    this.art=art??(this.enabled?arts[(arts.indexOf(this.art)+1)%arts.length]:this.art)
    this.enabled=true
  }
  clear() {
    this.hold=undefined
    this.empty=undefined
    this.focus=undefined
    this.cursor=undefined
    this.pulse=undefined
    this.afterglow=undefined
    this.inspectUntil=0
  }
  away() { if(!this.hold) this.cursor=undefined }
  hover(e:PointerEvent) {
    if(!this.hold && e.pointerType!=='touch') this.cursor=this.relative(e)
  }
  private relative(e:PointerEvent):Pointer {
    const r=this.canvas.getBoundingClientRect()
    return {x:(e.clientX-r.left)*2/r.width-1,y:1-(e.clientY-r.top)*2/r.height,finger:e.pointerType==='touch'}
  }
  private sample(p:Pointer) {
    const g=this.game
    const from=this.hold?.intent.ref
    const hit=selectContact(this.rig.camera,p,g.frame,g.area,g.actor.position,g.stats.reach,this.canvas.clientHeight,
      p.finger,this.art==='push',from?.kind==='basin' && this.art!=='push'?from.id:undefined,this.rig.cutaway)
    // Rime and the wet line on the lower boards belong to the cell
    // underneath. The dry spool is timber. A gust grips the whole float.
    if(g.commons && hit?.prop && parcelBody(hit.prop) && this.art!=='push') {
      const run=millRun(g.frame)
      if(run?.afloat && hit.mark.y<run.level+Math.max(.036,.205*run.rime)) {
        const water=contactAt(g.frame,{kind:'basin',id:shelf.channel,cell:run.cell})
        if(water && water.surface!=='oil') return {...water,mark:hit.mark}
      }
    }
    return hit
  }
  private air(p:Pointer) {
    const v=new T.Vector3(p.x,p.y,.4).unproject(this.rig.camera)
    return vec3(v.x,v.y,v.z)
  }
  private strength() {
    if(!this.hold) return 0
    return clamp((performance.now()-this.hold.start-settleMs)/durationMs,0,1)
  }
  private grip(hit?:Hit,hold?:Hold) {
    return this.game.commons && !!hit?.prop && parcelBody(hit.prop) &&
      (!hold || lockProgress(hold.start)<1 && !hold.intent.end && !hold.intent.direction) &&
      !!millRun(this.game.frame)?.linked
  }
  // At rest a charged wand can pick up the temperature contrast across
  // one nearby gap. A local tap does not transfer heat across it.
  private resonance(hit:Hit,tip:Vec3,alpha=1,previous?:Contact) {
    const g=this.game,t=hit.temperature
    if(t===undefined || hit.prop?.fragment || !(hit.prop || hit.ref.kind==='basin'))return
    let best=0,choice:Hit|undefined
    const consider=(point:Vec3,temp:number|undefined,ref:Contact)=>{
      if(temp===undefined || Math.abs(temp-t)<68 || previous && !sameEndpoint(ref,previous))return
      const d=Math.hypot(point.x-hit.point.x,point.z-hit.point.z,point.y-hit.point.y)
      if(d<.5 || d>3.9)return
      const score=Math.abs(temp-t)/(1+d*d)
      if(score<=best)return
      const other=contactAt(g.frame,ref)
      if(!other || !canLink(hit,other,g.actor.position,tip,g.stats.reach,g.area,
        (a,b,member)=>g.world.canTouch?.(a,b,false,member)??true))return
      best=score
      choice=other
    }
    for(const b of g.frame.bodies) {
      if(b.role!=='test' || b.flowing || b.fragment || b.size<.12 || b===hit.prop || parcelBody(b))continue
      consider(b.position,b.temperatureC,{kind:'body',id:b.handle.id,generation:b.handle.generation})
    }
    if(hit.prop && t>75){
      // Sample the nearest wetted column of each basin, rather than
      // testing visibility against every cell along the bank.
      g.frame.basins?.forEach(({center,nx,nz,dx},id)=>{
        const x=clamp(Math.floor((hit.point.x-center.x)/dx+nx*.5),0,nx-1)
        const z=clamp(Math.floor((hit.point.z-center.z)/dx+nz*.5),0,nz-1)
        const ref={kind:'basin',id,cell:z*nx+x} as const
        const other=contactAt(g.frame,ref)
        if(other)consider(other.mark,other.temperature,ref)
      })
    }
    if(choice){
      const inward=choice.temperature!>t
      const source=inward?choice:hit,receiver=inward?hit:choice
      const radiation=receiver.prop?.radiantContact
      const receiving=!!radiation && radiation.joules>20 && !!source.prop &&
        horizontal(source.prop.position,radiation.from)<.01
      return {from:source.mark,to:receiver.mark,other:choice.ref,alpha,receiving}
    }
  }
  start(e?:PointerEvent) {
    if(this.held) return
    const first=e?this.relative(e):this.cursor??atCentre
    this.cursor=first
    this.pulse=undefined
    const hit=this.sample(first)
    // Only a deliberate second contact on the opposite, visibly lit
    // endpoint joins a pair. No rounding to a neighbour or replacing a
    // missing body with another generation. A fresh swipe still orbits.
    const glow=this.afterglow,r=this.focus?.resonance
    const joined=hit && glow && !this.focus?.charging && this.focus?.art===this.art &&
      this.game.tick-glow.at<glowTicks && r && r.alpha>.15 &&
      sameEndpoint(hit.ref,r.other) ? glow.ref : undefined
    this.afterglow=undefined
    if(!hit) {this.empty={pointer:first,keyboard:!e};return}
    this.hold={first,start:performance.now(),hit,keyboard:!e,joined,
      lastPlant:hit.ref.kind==='cover'?hit.ref.id:undefined,
      intent:{ref:hit.ref,strength:0,art:this.art,path:[],end:joined}}
  }
  move(e:PointerEvent) {
    const hold=this.hold
    if(!hold || !this.drawing) return
    this.cursor=this.relative(e)
    const {intent:t,first}=hold
    const dx=(this.cursor.x-first.x)*this.rig.camera.aspect,dz=first.y-this.cursor.y
    if(t.art==='push') {
      const s=Math.sin(this.rig.yaw),c=Math.cos(this.rig.yaw)
      hold.shore=undefined
      hold.berth=false
      t.spray=undefined
      const length=Math.hypot(dx,dz)
      t.direction=length>.045?vec3(dx*c+dz*s,0,dz*c-dx*s):undefined
      if(t.ref.kind==='draft'){
        // On a plume the screen is a vertical plane at the pick point.
        // A downward stroke entrains the smoke towards the ground.
        if(t.direction)t.direction=vec3(dx*c,-dz,-dx*s)
        return
      }
      if(hold.hit.soil&&t.direction)t.till=soilGesture(t.till,this.strength(),length)
      // At a low camera angle screen-down covers more ground than
      // screen-right. Prefer the actual surface the gesture points at.
      if(t.direction && (t.ref.kind==='body' || t.ref.kind==='basin' || t.ref.kind==='vessel' ||
        t.ref.kind==='cover'||t.ref.kind==='ground'||t.ref.kind==='member'||t.ref.kind==='runoff')){
        const p=contactAt(this.game.frame,t.ref)?.mark,to=this.sample(this.cursor)
        if(p&&(t.ref.kind==='cover'||t.ref.kind==='ground'||t.ref.kind==='member')){
          const rise=to?to.mark.y-p.y:0
          // An upward sweep that leaves the horizon, or a stroke from
          // one exposed height to another, gives the draft a pitch.
          if(to&&Math.abs(rise)>1.25&&Math.abs(rise)>.47*horizontal(p,to.mark)&&
            (to.ref.kind==='draft'||to.ref.kind==='member'&&t.ref.kind==='member')){
            t.direction=vec3(to.mark.x-p.x,rise,to.mark.z-p.z)
            return
          }
          if(!to&&dz<-.28){
            const ray=new T.Vector3(this.cursor.x,this.cursor.y,.5).unproject(this.rig.camera).sub(this.rig.camera.position)
            if(ray.y>0){
              t.direction=vec3(dx*c+.25*dz*s,-dz,.25*dz*c-dx*s)
              return
            }
          }
        }
        if(p && to && Math.hypot(to.mark.x-p.x,to.mark.z-p.z)>.08) {
          hold.berth=t.ref.kind==='body' && to.surface==='berth'
          const dest=hold.berth?to.point:to.mark
          t.direction=vec3(dest.x-p.x,0,dest.z-p.z)
          if(t.ref.kind==='body' && (to.ref.kind==='basin' || hold.berth))hold.shore=dest
          if(this.game.frame.outdoors && t.ref.kind==='basin' && hold.hit.surface==='water' &&
            (to.ref.kind==='cover'||to.ref.kind==='ground'||to.ref.kind==='member'||
              to.ref.kind==='body' && to.prop?.role==='test' && !parcelBody(to.prop)))t.spray=to.ref
        }
      }
      return
    }
    const hit=this.sample(this.cursor)
    if(hold.joined){
      if(Math.hypot(dx,dz)<.045 && hit && sameEndpoint(hit.ref,t.ref))return
      hold.joined=t.end=undefined
    }
    if(hit?.ref.kind!=='cover')hold.lastPlant=undefined
    if(t.ref.kind==='cover'||t.ref.kind==='member'){
      // Another structural surface closes a heat link. Two planted
      // patches still paint a continuous stroke across the row.
      const different=hit?.ref.kind==='member'&&(t.ref.kind!=='member'||hit.ref.id!==t.ref.id)
      const link=!!hit&&(shoreHit(hit)||!!hit.prop||different||t.ref.kind==='member'&&hit.ref.kind==='cover')
      t.end=link&&Math.hypot(dx,dz)>.045?hit!.ref:undefined
      if(t.end)return
    }
    if(hold.hit.surface==='oil' || hold.hit.surface==='water' || hold.hit.surface==='ice') {
      // A wet stroke ending on a solid establishes thermal contact. Moving
      // back onto the water before releasing resumes the original brush.
      const link=hit&&(hit.prop||shoreHit(hold.hit)&&(hit.surface==='cover'||hit.surface==='member'))
      t.end=link && Math.hypot(dx,dz)>.045 ? hit!.ref : undefined
      hold.missed=!t.end && Math.hypot(dx,dz)>.045 && t.ref.kind==='basin' &&
        (hit?.ref.kind!=='basin' || hit.ref.id!==t.ref.id)
      if(t.end) return
    }
    if(t.ref.kind==='body') {
      const same=hit?.ref.kind==='body' && hit.ref.id===t.ref.id
      const extended=!same && Math.hypot(dx,dz)>.045
      t.end=extended?hit?.ref:undefined
      hold.missed=extended && !t.end
    } else if(t.ref.kind==='cover'&&hit?.ref.kind==='cover'){
      traceCover(this.game.frame,t,hold.lastPlant,hit.ref.id)
      hold.lastPlant=hit.ref.id
    } else if(t.ref.kind==='basin' && hit?.ref.kind==='basin' && hit.ref.id===t.ref.id) {
      const prev=t.path.at(-1)??t.ref
      if(prev.kind!=='basin' || prev.cell===hit.ref.cell) return
      if(t.path.length<MAX_STROKE) t.path.push(hit.ref)
    }
  }
  finish(e?:PointerEvent) {
    if(this.empty && this.empty.keyboard===!e) {
      this.pulse={point:this.air(this.empty.pointer),start:performance.now(),starved:false}
      this.cursor=this.empty=undefined
      return false
    }
    const hold=this.hold
    if(!hold || hold.keyboard!==!e) return false
    if(e && this.drawing) this.move(e)
    const intent=hold.intent
    intent.strength=this.strength()
    this.hold=undefined
    if(hold.first.finger || hold.keyboard) this.cursor=undefined
    if(hold.hit.surface==='berth'){
      // A glance at the paper shade only tensions the line. Holding it
      // or touching the large wheel below actually operates the crank.
      if(hold.hit.mark.y>.56 && lockProgress(hold.start)<1){
        this.inspectUntil=performance.now()+1250
        return false
      }
      return this.reel()
    }
    // The exposed binding is a second grip. The frosted skirt still
    // selects the sheet, and a held stroke always keeps the chosen art.
    if(this.grip(hold.hit,hold))return this.reel()
    const latest=contactAt(this.game.frame,intent.ref)
    if(latest && hold.shore)intent.strength=skimStrength(latest,hold.shore,intent.strength)
    const ok=!!latest && !hold.missed && this.game.touch(this.book,intent)
    if(ok && this.game.commons && (latest.prop?.role==='test' || latest.ref.kind==='basin') &&
      latest.temperature!==undefined && intent.art!=='push' && !intent.end && !intent.path.length){
      const ref=latest.ref
      const ice=ref.kind==='basin'?this.game.frame.basins?.[ref.id]?.cells[ref.cell]?.iceM:undefined
      this.afterglow={ref,at:this.game.tick,before:latest.temperature,ice,oil:latest.surface==='oil'}
    }
    if(!ok) {
      const point=hold.missed && e?this.air(this.relative(e)):this.focus?.end??latest?.mark??hold.hit.mark
      this.pulse={point,start:performance.now(),starved:!!latest && !hold.missed && this.game.touchUnderfunded(this.book,intent)}
    }
    return ok
  }
  // The crank works through the same impulse, reach, line of sight and
  // mana accounting as a stroke. It cannot pull a body through a wall,
  // move an absent body or change the lamp state by itself.
  private reel() {
    const g=this.game,run=millRun(g.frame)
    this.inspectUntil=performance.now()+930
    if(!run?.linked || Math.hypot(run.box.velocity.x,run.box.velocity.z)>.9) {
      this.pulse={point:run?.box.position??windlass,start:performance.now(),starved:false}
      return false
    }
    const {id,generation}=run.box.handle
    const ref={kind:'body',id,generation} as const
    const from=contactAt(g.frame,ref)!
    const mouth=contactAt(g.frame,{kind:'berth',id:shelf.channel})!.point
    const dest=run.arrived?vec3(parcel.position.x,mouth.y,parcel.position.z):mouth
    const p=run.box.position
    const intent:TouchIntent={ref,art:'push',strength:skimStrength(from,dest,.5),
      direction:vec3(dest.x-p.x,0,dest.z-p.z),path:[]}
    const ok=g.touch(this.book,intent)
    if(!ok)this.pulse={point:p,start:performance.now(),starved:g.touchUnderfunded(this.book,intent)}
    return ok
  }

  /** Return true if a nearby control owns the key, even when the tap
   * is rejected. A missed pull must never turn into a spell at the feet. */
  nearby() {
    const g=this.game
    if(!g.commons)return false
    if(this.held)return true
    const ref=nearControl(g.frame,g.actor.position,this.rig.yaw)
    if(!ref)return false
    if(ref.kind==='berth'){this.reel();return true}
    const intent:TouchIntent={ref,art:'push',strength:0,path:[]}
    if(!g.touch(this.book,intent))this.pulse={point:contactAt(g.frame,ref)!.mark,
      start:performance.now(),starved:g.touchUnderfunded(this.book,intent)}
    return true
  }
  update(tip:Vec3):Focus|undefined {
    const g=this.game,h=this.hold,now=performance.now()
    if(this.pulse && now-this.pulse.start>=430) this.pulse=undefined
    if(this.afterglow && (g.tick<this.afterglow.at || g.tick-this.afterglow.at>=glowTicks))this.afterglow=undefined
    const hit=h ? contactAt(g.frame,h.hit.ref) : this.cursor ? this.sample(this.cursor) : undefined
    const deflected=g.deflected && g.deflected.until>g.tick ? g.deflected.point : undefined
    if(!hit && !h && !this.pulse && !deflected && !this.afterglow && this.inspectUntil<=now) return this.focus=undefined
    const strength=this.strength()
    const grip=this.grip(hit,h)
    const focus:Focus={hit,strength,charging:!!h,art:forceHandle(hit)||hit?.surface==='berth'||grip?'push':this.art,path:[],deflected,
      settle:h?lockProgress(h.start,now):undefined,finger:h?.first.finger,
      berth:h?.berth || hit?.surface==='berth' || this.inspectUntil>now}
    if(this.pulse) {
      focus.rejected={point:this.pulse.point,age:(now-this.pulse.start)/430}
      focus.starved=this.pulse.starved
    }
    if(h && hit?.surface==='berth')focus.point=windlass
    if(hit && hit.surface!=='berth') {
      focus.point=h && (hit.surface==='gate'||hit.ref.kind==='basin')?h.hit.mark:hit.mark
      const test:TouchIntent=grip || !h?{ref:hit.ref,art:focus.art,strength:0,path:[]}:h.intent
      const end=test.end && contactAt(g.frame,test.end)
      const action=actionFor(hit,{...test,strength:hit.ref.kind==='front'?strength:1},end)
      if(end) {
        focus.end=end.mark
        if(hit.temperature!==undefined && end.temperature!==undefined)
          focus.heatFlow=hit.temperature>end.temperature?1:-1
      }
      const port=end?landPort(hit):action==='Draft'&&hit.port?hit.port:hit.point
      const blocked=!!h?.missed || !action || g.recovering ||
        action==='Cool' && (hit.prop?.thermalJ??0)<=0 ||
        !!end && !canLink(hit,end,g.actor.position,tip,g.stats.reach,g.area,(a,b,member)=>g.world.canTouch?.(a,b,false,member)??true) ||
        action==='Vent' && g.world.canVent?.(hit.point)===false ||
        action==='Swing' && g.world.canSwing?.(hit.point)===false ||
        !clearGround(tip,port,g.area) || g.world.canTouch?.(tip,port,hit.ref.kind==='panel' || hit.ref.kind==='vent',hit.ref.kind==='member')===false
      if(h && !blocked) focus.starved=g.touchUnderfunded(this.book,{...test,strength})
      focus.blocked=blocked || !!focus.starved
      if(g.commons && h && !focus.blocked && focus.settle===1 && !end &&
        !test.path.length && focus.art!=='push'){
        if(action==='Cool')focus.exhaust=g.previewCooling(this.book,{...test,strength})
        if(!focus.exhaust?.space)focus.resonance=this.resonance(hit,tip)
      }
    }
    // A tap ends before the material responds. Let the split wisps show
    // briefly once a real change is visible, even on touchscreens. A phase
    // change can absorb energy at 0 °C. A passing oil slick isn't a valid
    // substitute for the water underneath it (or vice versa).
    if(this.afterglow && !h && !g.recovering) {
      const {ref,at,before,ice,oil,other}=this.afterglow
      const warm=contactAt(g.frame,ref)
      const layer=ref.kind==='basin'?g.frame.basins?.[ref.id]?.cells[ref.cell]:undefined
      const phaseChanged=!oil && layer && ice!==undefined && Math.abs(layer.iceM-ice)>.00065
      if(!warm || warm.prop?.fragment || oil!==(warm.surface==='oil'))this.afterglow=undefined
      else if(warm.temperature!==undefined && (phaseChanged || Math.abs(warm.temperature-before)>(layer?1.5:8)) &&
        horizontal(g.actor.position,warm.point)<=g.stats.reach && g.world.canTouch?.(tip,warm.point)){
        // The first visible pair owns the rest of this glimmer. The colder
        // neighbour can warm up, but the next tap must not jump to a rock.
        focus.resonance=this.resonance(warm,tip,1-T.MathUtils.smoothstep(g.tick-at,111,glowTicks),other)
        if(focus.resonance)this.afterglow.other=focus.resonance.other
        else if(other)this.afterglow=undefined
      }
    }
    if(h?.missed && this.cursor) {
      // Keep the pointer visible when a tether ends in thin air. This is
      // only a failed mark, never a target for the spell.
      focus.end=this.air(this.cursor)
    }
    if(h && hit) {
      const t=h.intent
      if(this.drawing && t.art==='push' && hit.prop && !focus.blocked) {
        const power=h.shore?skimStrength(hit,h.shore,strength):strength
        focus.flight=g.world.previewFlight?.(hit.prop.handle,shove(hit,g.actor.position,power,t.direction))
      }
      if(t.spray && !focus.blocked){
        const arc=waterArc(g.frame,hit,t.spray)
        if(arc)focus.flight=g.world.previewShower?.(arc.points)??arc
        else focus.blocked=true
      }
      if(hit.soil&&actionFor(hit,{...t,strength})==='Furrow'){
        const line=g.world.previewFurrow?.(hit.point,strokeAxis(hit,g.actor.position,t.direction))
        if(line?.length)focus.path=line
        else focus.blocked=true
      } else if(t.direction && !focus.flight) {
        const k=(.36+.64*strength)/Math.max(.001,Math.hypot(t.direction.x,t.direction.y,t.direction.z))
        focus.end=vec3(hit.mark.x+k*t.direction.x,hit.mark.y+.06+k*t.direction.y,hit.mark.z+k*t.direction.z)
      } else if(!t.end&&t.ref.kind==='cover'&&t.art!=='push'){
        for(const ref of t.path){
          const target=contactAt(g.frame,ref)
          if(target&&withinStroke(g.actor.position,tip,target.point,g.stats.reach,g.area,
            (a,b)=>g.world.canTouch?.(a,b)??true))focus.path.push(target.mark)
        }
      } else if(!t.end && hit.ref.kind==='basin' && t.art!=='push') {
        for(const ref of sweptCells(g.frame,{...t,strength})) {
          const c=contactAt(g.frame,ref)
          if(c) focus.path.push(c.mark)
        }
      }
    }
    return this.focus=focus
  }
}

export function nearControl(frame:Expedition['frame'],feet:Vec3,yaw:number) {
  const forwardX=-Math.sin(yaw),forwardZ=-Math.cos(yaw)
  let best=Infinity,choice:Contact|undefined
  const candidate=(key:Contact,at:Vec3,reach:number)=>{
    const d=horizontal(feet,at),ahead=forwardX*(at.x-feet.x)+forwardZ*(at.z-feet.z)
    if(d>reach||Math.abs(at.y-feet.y)>1.9||d>1.12&&ahead<-.18*d)return
    const score=d-.28*ahead
    if(score<best){best=score;choice=key}
  }
  const run=millRun(frame)
  if(run) {
    const key={kind:'berth',id:shelf.channel} as const
    candidate(key,run.box.position,2.14)
    candidate(key,windlass,1.82)
  }
  frame.basins?.forEach((b,id)=>{
    if(!b.pipe)return
    const key={kind:'gate',id} as const
    candidate(key,contactAt(frame,key)!.mark,1.72)
  })
  frame.panels?.forEach((panel,id)=>{
    if(panel.broken||panel.hidden||panel.part!=='door'&&panel.part!=='window')return
    const key={kind:'panel',id} as const
    const hit=contactAt(frame,key)!
    candidate(key,hit.mark,hit.surface==='latch'?1.18:1.58)
  })
  return choice
}

export const contactKey=(ref?:Contact)=>ref && [ref.kind,ref.id,'cell' in ref?ref.cell:undefined].filter(v=>v!==undefined).join('-')
