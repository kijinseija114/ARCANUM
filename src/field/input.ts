import type { Vec3 } from '../contracts'
import type { ChaseCamera } from './camera'
import type { Aim, Expedition } from './expedition'
import { still, type WalkInput } from './motion'
import type { Preview } from './relics'

export type Panel = 'atlas' | 'journey' | 'book' | 'help' | 'pause' | 'outfit' | 'calendar' | 'commission' | 'city'

const binds = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowRight','ArrowLeft','ArrowUp','ArrowDown',
  'ShiftLeft','ShiftRight','Space','KeyE','KeyF','KeyX','KeyC','KeyB','KeyM','KeyJ','KeyQ','KeyR',
  'F2','Escape','KeyH','KeyI','KeyT','KeyG','KeyN','Digit1','Digit2','Digit3','Digit4','Digit5','Digit6'])

export class FieldInput {
  panel?: Panel
  quiet = false
  private site?: Vec3
  private target?: Aim
  private keys = new Set<string>()
  private stick: WalkInput = still
  private drag?: { id: number; x: number; y: number; dragged: boolean }
  private listeners = new AbortController()
  private stickId?: number
  private stickReset?: () => void

  constructor(private canvas: HTMLCanvasElement, readonly rig: ChaseCamera, public game: Expedition,
    private sync: () => void, private restart: () => void, private interact?: () => void) {
    const options = { signal: this.listeners.signal }
    window.addEventListener('keydown', e => this.key(e), options)
    window.addEventListener('keyup', e => this.keys.delete(e.code), options)
    window.addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.panel) this.open('pause')
    }, options)
    canvas.addEventListener('contextmenu', e => e.preventDefault(), options)
    canvas.addEventListener('wheel', e => {
      if (!this.panel && !e.ctrlKey) {
        e.preventDefault()
        rig.wheel(e.deltaY * (e.deltaMode === 1 ? 16 : 1))
        this.target = undefined
      }
    }, { ...options, passive: false })
    canvas.addEventListener('pointerdown', e => {
      if (this.panel || this.drag) return
      e.preventDefault()
      this.focus()
      canvas.setPointerCapture(e.pointerId)
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false }
    }, options)
    canvas.addEventListener('pointermove', e => {
      if (this.panel) return
      const drag = this.drag
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y
        if (!drag.dragged && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 9 : 5)) return
        rig.turn(dx, dy)
        drag.x = e.clientX
        drag.y = e.clientY
        drag.dragged = true
        this.target = undefined
      } else if (!drag && e.pointerType !== 'touch') {
        if (this.site) this.site = this.pick(e, true).point
        else this.target = this.pick(e, false)
      }
    }, options)
    canvas.addEventListener('pointerleave', () => { this.target = undefined }, options)
    canvas.addEventListener('pointerup', e => {
      if (this.drag?.id !== e.pointerId) return
      const dragged = this.drag.dragged
      this.drag = undefined
      if (dragged || this.panel) return
      if (e.button === 2) { this.cancel(); return }
      if (e.button !== 0) return
      const aim = this.pick(e, !!this.site)
      if (this.site) { this.site = aim.point; this.ground() }
      else this.staff(aim)
    }, options)
    canvas.addEventListener('lostpointercapture', e => {
      if (this.drag?.id === e.pointerId) this.drag = undefined
    }, options)
    this.focus()
  }

  get targetId() { return this.target?.propId }
  get preview(): Preview | undefined {
    if (!this.site) return
    const { spell } = this.game
    return { point: this.site, radius: spell.radius, tint: spell.tint, error: this.game.castError(true, this.site) }
  }

  focus() { this.canvas.focus({ preventScroll: true }) }

  private pick(e: PointerEvent, ground: boolean) {
    const rect = this.canvas.getBoundingClientRect()
    return this.rig.pick((e.clientX - rect.left) * 2 / rect.width - 1, 1 - (e.clientY - rect.top) * 2 / rect.height,
      this.game.actor.position, this.game.frame, this.game.journey.landmarks(this.game.frame), ground, this.game.stats.reach)
  }

  private key(e: KeyboardEvent) {
    if (!binds.has(e.code) || e.isComposing || e.metaKey || e.altKey || e.ctrlKey) return
    if (this.panel) return // Modal dialog handles Escape and focus.
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
    e.preventDefault()
    if (e.repeat) return
    this.keys.add(e.code)
    if (e.code.startsWith('Digit')) this.choose(Number(e.code.slice(-1)) - 1)
    switch (e.code) {
      case 'Space': this.staff(); break
      case 'KeyE': this.ground(); break
      case 'KeyF': this.inscribe(); break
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
      case 'KeyR': this.restart(); break
      case 'F2': this.toggleHud(); break
      case 'Escape':
        if (this.site) this.cancel()
        else if (this.quiet) this.toggleHud()
        else this.open('pause')
    }
  }

  walk(): WalkInput {
    const hit = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b))
    return {
      right: hit('KeyD', 'ArrowRight') - hit('KeyA', 'ArrowLeft') + this.stick.right,
      forward: hit('KeyW', 'ArrowUp') - hit('KeyS', 'ArrowDown') + this.stick.forward,
      run: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.stick.run,
    }
  }

  joystick(node: HTMLElement, e: PointerEvent) {
    if (this.panel) return
    if (e.type === 'pointerdown') {
      if (this.stickId !== undefined) return
      this.stickId = e.pointerId
      node.setPointerCapture(e.pointerId)
      this.stickReset = () => {
        node.style.removeProperty('--joy-x')
        node.style.removeProperty('--joy-y')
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
    this.stick = length > .14 ? { right: x, forward: -y, run: length > .86 } : still
    node.style.setProperty('--joy-x', x * max + 'px')
    node.style.setProperty('--joy-y', y * max + 'px')
  }

  private releaseStick() {
    this.stickId = undefined
    this.stick = still
    this.stickReset?.()
    this.stickReset = undefined
  }

  private clear() {
    this.keys.clear()
    this.releaseStick()
    this.drag = undefined
    this.target = undefined
  }

  open(panel?: Panel) {
    this.clear()
    this.panel = panel
    this.quiet = false
    this.sync()
    if (!panel) this.focus()
  }

  choose(slot: number) {
    if (this.game.select(slot)) {
      if (this.panel) { this.open(); return }
      // A hotbar swap may be the second touch of a two-finger gesture.
      // Keep held movement keys and the captured joystick alive.
      this.focus()
    }
    this.sync()
  }

  centre() {
    this.rig.reset()
    this.target = undefined
    this.focus()
  }

  toggleHud() {
    this.quiet = !this.quiet
    this.focus()
    this.sync()
  }

  cancel() {
    this.site = undefined
    this.game.notice = undefined
    this.sync()
    this.focus()
  }

  staff(aim?: Aim) {
    if (this.site) { this.ground(); return }
    this.game.cast(false, aim ?? this.game.autoAim(this.rig.yaw, false))
    this.focus()
    this.sync()
  }

  ground(feet = false) {
    if (feet) this.site = this.game.actor.position
    if (!this.site) {
      this.site = this.game.autoAim(this.rig.yaw, true).point
      this.game.notice = undefined
    } else if (this.game.cast(true, { point: this.site })) this.site = undefined
    this.focus()
    this.sync()
  }

  inscribe() {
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
