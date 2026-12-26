import * as T from 'three'
import {MAX_STROKE,vec3,type Vec3} from '../contracts'
import type {ChaseCamera} from './camera'
import {clearGround,contactAt,selectContact,type Contact,type Hit} from './contact'
import type {Expedition} from './expedition'
import {clamp} from './motion'
import {actionFor,arts,canLink,shove,skimStrength,sweptCells,type Art,type TouchBook,type TouchIntent} from './touchSpells'

interface Pointer {x:number;y:number;finger:boolean}
interface Hold {
  first:Pointer
  start:number
  hit:Hit
  intent:TouchIntent
  keyboard:boolean
  shore?:Vec3
  missed?:boolean
}
export interface Focus {
  hit?:Hit
  art:Art
  point?:Vec3
  end?:Vec3
  charging:boolean
  blocked?:boolean
  deflected?:Vec3
  heatFlow?:1|-1
  strength:number
  path:Vec3[]
  flight?:{points:Vec3[];impact?:Vec3}
}
export const settleMs=175
const durationMs=860
const atCentre={x:0,y:0,finger:false}
const forceHandle=(hit?:Hit)=>hit && ['door','window','latch','gate'].includes(hit.surface)

// Capture is per pointer. Before the short dwell, a swipe orbits as usual.
// After it, the struck body stays bound and a stroke can cross the water
// without changing the view. A release samples the latest pose, not mouseup's
// nearest object. Input is never delayed by the feedback animation.
export class FieldHand {
  art:Art='heat'
  enabled=true
  private cursor?:Pointer
  private hold?:Hold
  private pulse?:{hit:Hit;until:number;blocked:boolean}
  focus?:Focus
  constructor(private canvas:HTMLCanvasElement,private rig:ChaseCamera,
    private game:Expedition,private book:TouchBook) {}

  get held(){return !!this.hold}
  get keyboard(){return !!this.hold?.keyboard}
  get drawing(){return !!this.hold && performance.now()-this.hold.start>=settleMs}

  select(art?:Art) {
    const p=this.cursor
    this.clear()
    if(!p?.finger) this.cursor=p
    this.art=art??(this.enabled?arts[(arts.indexOf(this.art)+1)%arts.length]:this.art)
    this.enabled=true
  }
  clear() {
    this.hold=undefined
    this.focus=undefined
    this.cursor=undefined
    this.pulse=undefined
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
    return selectContact(this.rig.camera,p,g.frame,g.area,g.actor.position,g.stats.reach,this.canvas.clientHeight,p.finger,this.art==='push')
  }
  private strength() {
    if(!this.hold) return 0
    return clamp((performance.now()-this.hold.start-settleMs)/durationMs,0,1)
  }
  start(e?:PointerEvent) {
    if(this.hold) return
    const first=e?this.relative(e):this.cursor??atCentre
    this.cursor=first
    this.pulse=undefined
    const hit=this.sample(first)
    if(!hit) return
    this.hold={first,start:performance.now(),hit,keyboard:!e,
      intent:{ref:hit.ref,strength:0,art:this.art,path:[]}}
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
      t.direction=Math.hypot(dx,dz)>.045?vec3(dx*c+dz*s,0,dz*c-dx*s):undefined
      // At a low camera angle screen-down covers more ground than
      // screen-right. Prefer the actual surface the gesture points at.
      if(t.direction && (t.ref.kind==='body' || t.ref.kind==='basin' || t.ref.kind==='vessel')){
        const p=contactAt(this.game.frame,t.ref)?.mark,to=this.sample(this.cursor)
        if(p && to && Math.hypot(to.mark.x-p.x,to.mark.z-p.z)>.08) {
          t.direction=vec3(to.mark.x-p.x,0,to.mark.z-p.z)
          if(t.ref.kind==='body' && to.ref.kind==='basin')hold.shore=to.mark
        }
      }
      return
    }
    const hit=this.sample(this.cursor)
    if(hold.hit.surface==='oil' || hold.hit.surface==='water' || hold.hit.surface==='ice') {
      // A wet stroke ending on a solid establishes thermal contact. Moving
      // back onto the water before releasing resumes the original brush.
      t.end=hit?.prop && Math.hypot(dx,dz)>.045 ? hit.ref : undefined
      if(t.end) return
    }
    if(t.ref.kind==='body') {
      const same=hit?.ref.kind==='body' && hit.ref.id===t.ref.id
      const extended=!same && Math.hypot(dx,dz)>.045
      t.end=extended?hit?.ref:undefined
      hold.missed=extended && !t.end
    } else if(t.ref.kind==='basin' && hit?.ref.kind==='basin' && hit.ref.id===t.ref.id) {
      const prev=t.path.at(-1)??t.ref
      if(prev.kind!=='basin' || prev.cell===hit.ref.cell) return
      if(t.path.length<MAX_STROKE) t.path.push(hit.ref)
    }
  }
  finish(e?:PointerEvent) {
    const hold=this.hold
    if(!hold || hold.keyboard!==!e) return false
    if(e && this.drawing) this.move(e)
    const intent=hold.intent
    intent.strength=this.strength()
    this.hold=undefined
    if(hold.first.finger || hold.keyboard) this.cursor=undefined
    const latest=contactAt(this.game.frame,intent.ref)
    if(!latest) return false
    if(hold.shore)intent.strength=skimStrength(latest,hold.shore,intent.strength)
    const ok=!hold.missed && this.game.touch(this.book,intent)
    this.pulse={hit:latest,blocked:!ok,until:performance.now()+340}
    return ok
  }
  update(tip:Vec3):Focus|undefined {
    const g=this.game,h=this.hold,now=performance.now()
    if(this.pulse && now>=this.pulse.until) this.pulse=undefined
    const hit=h ? contactAt(g.frame,h.hit.ref) : this.cursor ? this.sample(this.cursor) : this.pulse?.hit
    const deflected=g.deflected && g.deflected.until>g.tick ? g.deflected.point : undefined
    if(!hit && !h && !this.cursor && !deflected) return this.focus=undefined
    const strength=this.strength()
    const focus:Focus={hit,strength,charging:!!h,art:forceHandle(hit)?'push':this.art,path:[],deflected}
    if(hit) {
      focus.point=hit.mark
      const test=h?.intent??{ref:hit.ref,art:this.art,strength:0,path:[]}
      const end=test.end && contactAt(g.frame,test.end)
      const action=actionFor(hit,{...test,strength:1},end)
      if(end) {
        focus.end=end.mark
        if(hit.temperature!==undefined && end.temperature!==undefined)
          focus.heatFlow=hit.temperature>end.temperature?1:-1
      }
      const blocked=!!h?.missed || !action ||
        !!end && !canLink(hit,end,g.actor.position,tip,g.stats.reach,g.area,(a,b)=>g.world.canTouch?.(a,b)??true) ||
        action==='Vent' && g.world.canVent?.(hit.point)===false ||
        action==='Swing' && g.world.canSwing?.(hit.point)===false ||
        !clearGround(tip,hit.point,g.area) || g.world.canTouch?.(tip,hit.point,hit.ref.kind==='panel' || hit.ref.kind==='vent')===false
      focus.blocked=blocked || !!(this.pulse?.blocked && contactKey(this.pulse.hit.ref)===contactKey(hit.ref))
    }
    if(h?.missed && this.cursor) {
      // Keep the pointer visible when a tether ends in thin air. This is
      // only a failed mark, never a target for the spell.
      const p=new T.Vector3(this.cursor.x,this.cursor.y,.4).unproject(this.rig.camera)
      focus.end=vec3(p.x,p.y,p.z)
    }
    if(h && hit) {
      const t=h.intent
      if(this.drawing && t.art==='push' && hit.prop && !focus.blocked) {
        const power=h.shore?skimStrength(hit,h.shore,strength):strength
        focus.flight=g.world.previewFlight?.(hit.prop.handle,shove(hit,g.actor.position,power,t.direction))
      }
      if(t.direction && !focus.flight) {
        const k=(.36+.64*strength)/Math.max(.001,Math.hypot(t.direction.x,t.direction.z))
        focus.end=vec3(hit.mark.x+k*t.direction.x,hit.mark.y+.06,hit.mark.z+k*t.direction.z)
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

export const contactKey=(ref?:Contact)=>ref && [ref.kind,ref.id,'cell' in ref?ref.cell:undefined].filter(v=>v!==undefined).join('-')
