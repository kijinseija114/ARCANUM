import { vec3, type Vec3 } from '../contracts'
import type { ChaseCamera } from './camera'
import type { Aim, Expedition } from './expedition'
import { contactAt, selectContact } from './contact'
import { clamp, sight, still, type Terrain, type WalkInput } from './motion'
import type { Preview } from './relics'
import { nearestStation, type Station } from './observations'
import { FieldHand, lockProgress, settleMs, type Focus } from './hand'
import type { Art, TouchBook } from './touchSpells'

export type Panel = 'atlas' | 'journey' | 'book' | 'help' | 'pause' | 'outfit' | 'calendar' | 'commission' | 'city'

const binds = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowRight','ArrowLeft','ArrowUp','ArrowDown',
  'ShiftLeft','ShiftRight','Space','KeyE','KeyF','KeyX','KeyC','KeyB','KeyM','KeyJ','KeyQ','KeyR',
  'F2','Escape','KeyV','KeyH','KeyI','KeyT','KeyG','KeyN','KeyZ','Digit1','Digit2','Digit3','Digit4','Digit5','Digit6'])

const swipeDistance=(e:PointerEvent)=>e.pointerType==='touch'?9:5

// A normal reach to the rim is a walk. Running needs a further,
// sustained extension, independent of phone size and pixel density.
export function villageStick(dx:number,dy:number,width:number):WalkInput {
  const r=Math.hypot(dx,dy)
  if(!width || r<width*.064)return still
  const amount=clamp((r/width-.064)/.46,0,1)
  return {right:dx/r*amount,forward:-dy/r*amount,run:r>width*1.15}
}

export function approachWall(input:WalkInput,feet:Vec3,yaw:number,area:Terrain):WalkInput {
  const length=Math.hypot(input.right,input.forward)
  if(!length)return input
  const s=Math.sin(yaw),c=Math.cos(yaw)
  const at=vec3(feet.x,feet.y+.67,feet.z)
  const end=vec3(at.x+1.5*(c*input.right-s*input.forward)/length,at.y,
    at.z-1.5*(s*input.right+c*input.forward)/length)
  const fraction=sight(at,end,.26,area.walls)
  if(fraction>=1)return input
  // Reduce voluntary gait only. Ice, airborne motion and outside
  // impulses still go through the ordinary movement solver.
  const scale=Math.min(1,(.32+.9*fraction)/length)
  return {right:input.right*scale,forward:input.forward*scale,run:false}
}

// Use device time, not just handler time. A slow frame can deliver the
// first thumb movement after the charge animation has already filled.
export function earlySwipe(ms:number,distance:number) {
  return ms<settleMs && distance>5 || ms<300 && distance>=24
}

export class FieldInput {
  readonly hand?:FieldHand
  // The inspector is a lens on the same world. Only choosing a spell,
  // placing a seal or opening a modal takes the current art out of hand.
  get direct(){return this.hand?.enabled && !this.site && !this.panel?this.hand:undefined}
  panel?: Panel
  quiet = false
  inspecting?: Station
  backToStation?: () => void
  private site?: Vec3
  private target?: Aim
  private keys = new Set<string>()
  private stick: WalkInput = still
  private drag?: { id: number; x: number; y: number; dragged: boolean; start:number; orbit?:boolean; drawing?:boolean
    staff?: { start:number; aim:Aim; finger:boolean } }
  private listeners = new AbortController()
  private stickId?: number
  private stickNode?:HTMLElement
  private extended?:number
  private stickReset?: () => void

  constructor(private canvas: HTMLCanvasElement, readonly rig: ChaseCamera, public game: Expedition,
    private sync: () => void, private restart: () => void, private interact?: () => void, book?:TouchBook) {
    if(book && game.allowsHand) {
      this.hand=new FieldHand(canvas,rig,game,book)
      if(game.journey.chapter.id!=='free') {
        this.hand.enabled=false
        this.hand.art='cold'
      }
    }
    const options = { signal: this.listeners.signal }
    window.addEventListener('keydown', e => this.key(e), options)
    window.addEventListener('keyup', e => {
      this.keys.delete(e.code)
      if(e.code==='Space' && this.direct?.keyboard) {this.direct.finish();this.sync()}
    }, options)
    window.addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.panel) this.open('pause')
    }, options)
    canvas.addEventListener('contextmenu', e => e.preventDefault(), options)
    // A second mouse button changes the pointer's bitmask without firing
    // pointerdown again. Cancel the pending stroke before either release.
    canvas.addEventListener('mousedown',e=>{
      if((this.hand?.held || this.drag?.staff) && e.button===2 && (e.buttons&1)) this.cancel()
    },options)
    canvas.addEventListener('wheel', e => {
      if (!this.panel && !e.ctrlKey) {
        e.preventDefault()
        if(!this.hand?.held && !this.drag?.staff) rig.wheel(e.deltaY * (e.deltaMode === 1 ? 16 : 1))
        this.target = undefined
      }
    }, { ...options, passive: false })
    canvas.addEventListener('pointerdown', e => {
      if(this.hand?.held && e.button===2) {this.cancel();return}
      if (this.panel || this.drag) return
      e.preventDefault()
      this.focus()
      canvas.setPointerCapture(e.pointerId)
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false, start:e.timeStamp }
      if(e.button===0 && !this.site) {
        if(this.direct) this.direct.start(e)
        else this.drag.staff={start:performance.now(),aim:this.pick(e,false),finger:e.pointerType==='touch'}
      }
    }, options)
    canvas.addEventListener('pointermove', e => {
      if (this.panel) return
      if((this.hand?.held || this.drag?.staff) && (e.buttons&3)===3) {this.cancel();return}
      const drag = this.drag
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y
        const length=Math.hypot(dx,dy)
        if(this.game.commons && e.pointerType==='touch' && !drag.drawing && earlySwipe(e.timeStamp-drag.start,length))
          drag.orbit=true
        if (!drag.dragged && length < swipeDistance(e)) return
        if(!drag.orbit && !drag.dragged && this.direct?.drawing && !this.direct.keyboard) {
          drag.drawing=true
          this.direct.move(e)
          return
        }
        if(!drag.orbit && drag.staff && lockProgress(drag.staff.start)===1) {
          // Prepared spells keep their authored power and area. After
          // the same dwell the gesture steers the aim, never the camera.
          drag.drawing=true
          this.target=drag.staff.aim=this.pick(e,false)
          return
        }
        drag.staff=undefined
        if(!this.hand?.keyboard) this.hand?.clear()
        rig.turn(dx, dy,e.pointerType==='touch')
        drag.x = e.clientX
        drag.y = e.clientY
        drag.dragged = true
        this.target = undefined
      } else if (!drag && e.pointerType !== 'touch') {
        if (this.site) this.site = this.pick(e, true).point
        else if(this.direct?.keyboard) this.direct.move(e)
        else if(this.direct) this.direct.hover(e)
        else this.target = this.pick(e, false)
      }
    }, options)
    canvas.addEventListener('pointerleave', () => { this.target = undefined; this.hand?.away() }, options)
    canvas.addEventListener('pointerup', e => {
      if (this.drag?.id !== e.pointerId) return
      const { dragged, x, y, staff, orbit, start, drawing } = this.drag
      this.drag = undefined
      if (dragged || this.panel) return
      if (e.button === 2) { if(this.hand && !this.site) this.art();else this.cancel(); return }
      if (e.button !== 0) return
      if(e.clientX<0 || e.clientX>innerWidth || e.clientY<0 || e.clientY>innerHeight) {
        this.hand?.clear()
        return
      }
      // A fast swipe can be coalesced into a single pointerup. Apply the
      // same movement threshold as a live pointermove before committing.
      const length=Math.hypot(e.clientX-x,e.clientY-y)
      const swipe=orbit || this.game.commons && e.pointerType==='touch' && !drawing && earlySwipe(e.timeStamp-start,length)
      if(length>=swipeDistance(e) && (swipe || !this.direct?.drawing && !(staff && lockProgress(staff.start)===1))) {
        this.hand?.clear()
        rig.turn(e.clientX-x,e.clientY-y,e.pointerType==='touch')
        this.target=undefined
        return
      }
      if(this.direct) {
        this.direct.finish(e)
        this.sync()
        return
      }
      const aim = this.pick(e, !!this.site)
      if (this.site) { this.site = aim.point; this.ground() }
      else this.staff(aim)
    }, options)
    const abort=(e:PointerEvent)=>{
      if (this.drag?.id === e.pointerId) this.clearAim()
    }
    canvas.addEventListener('lostpointercapture', abort, options)
    canvas.addEventListener('pointercancel', abort, options)
    this.focus()
  }

  get targetId() { return this.target?.propId }
  get staffFocus():Focus|undefined {
    const press=this.drag?.staff
    if(!press || this.panel || this.site) return
    const {game}=this
    const hit=press.aim.contact && contactAt(game.frame,press.aim.contact)
    const point=hit?.point??press.aim.point
    return {art:'cold',spellTint:game.spell.tint,charging:true,hit,point:hit?.mark??point,
      strength:0,path:[],settle:lockProgress(press.start),finger:press.finger,
      blocked:!!(press.aim.contact && !hit || game.castError(false,point))}
  }
  get preview(): Preview | undefined {
    if (!this.site) return
    const { spell } = this.game
    return { point: this.site, radius: spell.radius, tint: spell.tint, error: this.game.castError(true, this.site) }
  }

  focus() { this.canvas.focus({ preventScroll: true }) }

  private get surfaceSpell() {
    const g=this.game
    return g.journey.chapter.id==='free' && g.frame.outdoors && g.spell.aimSurface
  }

  private surfaceAim(x:number,y:number,finger=false):Aim|undefined {
    const g=this.game
    const hit=selectContact(this.rig.camera,{x,y},g.frame,g.area,g.actor.position,g.stats.reach,
      this.canvas.clientHeight,finger,true,undefined,this.rig.cutaway)
    if(hit)return {point:hit.point,propId:hit.prop?.handle.id,contact:hit.ref}
  }

  private pick(e: PointerEvent, ground: boolean) {
    const rect = this.canvas.getBoundingClientRect()
    const x=(e.clientX-rect.left)*2/rect.width-1, y=1-(e.clientY-rect.top)*2/rect.height
    if(!ground && this.surfaceSpell) {
      const aim=this.surfaceAim(x,y,e.pointerType==='touch')
      if(aim)return aim
    }
    return this.rig.pick(x, y, this.game.actor.position, this.game.frame, this.game.journey.landmarks(this.game.frame),
      ground, this.game.stats.reach)
  }

  private key(e: KeyboardEvent) {
    if (!binds.has(e.code) || e.isComposing || e.metaKey || e.altKey || e.ctrlKey) return
    if (this.panel) return // Modal dialog handles Escape and focus.
    if (e.code === 'Space' && e.target instanceof HTMLElement && e.target.matches('button:focus-visible, summary')) return
    if (e.code === 'KeyV' && (!this.game.commons || this.site)) return
    if (e.code === 'KeyZ' && !this.hand) return
    e.preventDefault()
    if (e.repeat) return
    this.keys.add(e.code)
    if (e.code.startsWith('Digit')) this.choose(Number(e.code.slice(-1)) - 1)
    switch (e.code) {
      case 'Space': if(this.direct) this.direct.start(); else this.staff(); break
      case 'KeyZ': this.art();break
      case 'KeyE':case 'KeyF':
        if(!this.inspecting && !this.game.prepared.length && this.direct?.nearby()) this.sync()
        else if(e.code==='KeyE')this.ground()
        else this.inscribe()
        break
      case 'KeyQ': this.ground(true); break
      case 'KeyX': this.dispel(); break
      case 'KeyC': this.centre(); break
      case 'KeyB': this.open('book'); break
      case 'KeyM': this.open('atlas'); break
      case 'KeyN': if (this.interact) this.open('city'); break
      case 'KeyG': this.interact?.(); break
      case 'KeyJ': this.open('journey'); break
      case 'KeyH': this.open('help'); break
      case 'KeyI': this.open('outfit'); break
      case 'KeyT': this.open('calendar'); break
      case 'KeyV': this.inspect(); break
      case 'KeyR': this.restart(); break
      case 'F2': this.toggleHud(); break
      case 'Escape':
        if (this.site || this.hand?.held || this.drag?.staff) this.cancel()
        else if (this.quiet) this.toggleHud()
        else if (this.backToStation) this.backToStation()
        else if (this.inspecting) this.inspect()
        else this.open('pause')
    }
  }

  walk(): WalkInput {
    const hit = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b))
    let stick=this.stick
    if(this.game.commons && this.stickNode) {
      stick=approachWall(stick,this.game.actor.position,this.rig.yaw,this.game.area)
      if(stick.run && (this.extended===undefined || performance.now()-this.extended<320))stick={...stick,run:false}
      if(this.stickNode.hasAttribute('data-running')!==stick.run)this.stickNode.toggleAttribute('data-running',stick.run)
    }
    return {
      right: hit('KeyD', 'ArrowRight') - hit('KeyA', 'ArrowLeft') + stick.right,
      forward: hit('KeyW', 'ArrowUp') - hit('KeyS', 'ArrowDown') + stick.forward,
      run: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || stick.run,
    }
  }

  joystick(node: HTMLElement, e: PointerEvent) {
    if (this.panel) return
    if (e.type === 'pointerdown') {
      if (this.stickId !== undefined) return
      this.stickId = e.pointerId
      this.stickNode=node
      node.setPointerCapture(e.pointerId)
      this.stickReset = () => {
        node.style.removeProperty('--joy-x')
        node.style.removeProperty('--joy-y')
        node.removeAttribute('data-running')
      }
    }
    if (e.pointerId !== this.stickId) return
    if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'lostpointercapture') {
      this.releaseStick()
      return
    }
    const rect = node.getBoundingClientRect()
    const dx = e.clientX - rect.left - rect.width / 2, dy = e.clientY - rect.top - rect.height / 2
    const max = rect.width * .34
    const r = Math.max(max, Math.hypot(dx, dy))
    const x = dx / r, y = dy / r, length = Math.hypot(x, y)
    this.stick = this.game.commons?villageStick(dx,dy,rect.width):
      length > .14 ? { right: x, forward: -y, run: length > .86 } : still
    if(this.stick.run)this.extended??=performance.now()
    else this.extended=undefined
    node.style.setProperty('--joy-x', x * max + 'px')
    node.style.setProperty('--joy-y', y * max + 'px')
  }

  // Keep held movement across a continuous border. Cast and camera
  // gestures belong to their original scene and are never replayed.
  leaveOnFoot(){
    const keys=[...this.keys].filter(k=>/^(Key[WASD]|Arrow(Up|Left|Right|Down)|Shift(Left|Right))$/.test(k))
    const {stick,stickId,stickNode,stickReset,extended}=this
    this.stickReset=undefined
    return (to:FieldInput)=>{
      for(const k of keys)to.keys.add(k)
      if(stickId!==undefined&&stickNode?.hasPointerCapture(stickId)){
        to.stick=stick
        to.stickId=stickId
        to.stickNode=stickNode
        to.stickReset=stickReset
        to.extended=extended
      }else stickReset?.()
    }
  }

  private releaseStick() {
    this.stickId = undefined
    this.stickNode=undefined
    this.extended=undefined
    this.stick = still
    this.stickReset?.()
    this.stickReset = undefined
  }

  // A second finger can change the selected action or inspect a station
  // while the first steers the traveller. Only abandon the uncommitted aim.
  clearAim() {
    this.hand?.clear()
    this.drag = undefined
    this.target = undefined
  }

  private clear() {
    this.clearAim()
    this.keys.clear()
    this.releaseStick()
  }

  open(panel?: Panel) {
    this.clear()
    this.inspecting = undefined
    this.panel = panel
    this.quiet = false
    this.sync()
    if (!panel) this.focus()
  }

  inspect(target?: Station) {
    this.clearAim()
    this.inspecting = target ?? (this.inspecting && !this.quiet ? undefined : nearestStation(this.game.actor.position))
    this.quiet = false
    if (!target) this.focus()
    this.sync()
  }

  choose(slot: number) {
    if (this.game.select(slot)) {
      this.spellMode()
      if (this.panel) { this.open(); return }
      // A hotbar swap may be the second touch of a two-finger gesture.
      // Keep held movement keys and the captured joystick alive.
      this.focus()
    }
    this.sync()
  }

  centre() {
    this.rig.reset(!!this.inspecting)
    this.rig.frameVillage(this.game.journey.chapter.id,this.game.commons)
    this.clearAim()
    this.focus()
  }

  toggleHud() {
    this.quiet = !this.quiet
    this.focus()
    this.sync()
  }

  cancel() {
    this.clearAim()
    this.site = undefined
    this.game.notice = undefined
    this.sync()
    this.focus()
  }

  staff(aim?: Aim) {
    if (this.site) { this.ground(); return }
    if (!aim && this.surfaceSpell) aim = this.target?.contact ? this.target : this.surfaceAim(0,0)
    this.game.cast(false, aim ?? this.game.autoAim(this.rig.yaw, false))
    this.focus()
    this.sync()
  }

  art(art?:Art) {
    if(!this.hand || this.panel) return
    this.site=this.target=this.drag=undefined
    this.hand.select(art)
    this.focus()
    this.sync()
  }

  spellMode() {
    this.clearAim()
    if(this.hand) this.hand.enabled=false
  }

  ground(feet = false) {
    this.clearAim()
    this.inspecting = undefined
    if (feet) this.site = this.game.actor.position
    if (!this.site) {
      this.site = this.game.autoAim(this.rig.yaw, true).point
      this.game.notice = undefined
    } else if (this.game.cast(true, { point: this.site })) this.site = undefined
    this.focus()
    this.sync()
  }

  inscribe() {
    this.clearAim()
    this.inspecting = undefined
    if (this.site) {
      if (this.game.cast(true, { point: this.site }, true)) this.site = undefined
    } else if (!this.game.ignite() && !this.game.prepared.length) {
      this.site = this.game.autoAim(this.rig.yaw, true).point
      this.game.inform('再按 F 留下法阵，稍后可一起启动。')
    }
    this.focus()
    this.sync()
  }

  dispel() {
    this.clearAim()
    this.game.dispel()
    this.game.inform('法术与地面法阵已解除。', 1.2)
    this.site = undefined
    this.focus()
    this.sync()
  }

  dispose() {
    this.listeners.abort()
    this.clear()
  }
}
