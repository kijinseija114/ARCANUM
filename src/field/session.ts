import { LanguageClient } from '../ide/language-service/client'
import { createFieldWorld } from '../world'
import { Expedition } from './expedition'
import { packBook, type Inscription, type WorkshopSpell } from './grimoire'
import { FieldInput } from './input'
import { chapters, fieldOptions, readMedals, writeMedals } from './journey'
import { STEP } from './motion'
import { createScenery, villageContext } from './scene'
import { Bells } from './sound'

export type FieldState = ReturnType<VillageSession['snapshot']>
const initialMedals = () => {
  try { return readMedals(localStorage) } catch { return chapters.slice(0, -1).map(() => false) }
}

export class VillageSession {
  readonly medals = initialMedals()
  readonly bells = new Bells()
  book: Inscription[] = []
  input!: FieldInput
  private service?: LanguageClient
  private raf = 0
  private prev = 0
  private accumulator = 0
  private lastUI = 0
  private stopped = false
  private transition = 0
  private switching = false
  private booting = true
  private context?: WebGL2RenderingContext
  private scenery?: ReturnType<typeof createScenery>
  private lastProgress = 0
  private passed = false

  constructor(private canvas: HTMLCanvasElement, private render: (hud: FieldState) => void,
    private error: (message: string, retryEntry: boolean) => void) {
    this.canvas.addEventListener('webglcontextlost', this.lost)
  }

  private lost = (ev: Event) => {
    ev.preventDefault()
    this.fail(new Error('三维场景的图形连接中断，请重新进入村庄。'), true)
  }

  private fail = (reason: unknown, lost = this.context?.isContextLost()) => {
    if (!this.stopped) {
      this.error(reason instanceof Error ? reason.message : String(reason), this.booting && !!lost)
      this.dispose()
    }
  }

  async start(workshop: WorkshopSpell, chapter: number, recovering = false) {
    try {
      const context = await villageContext(this.canvas, recovering)
      if (this.stopped || !context) return
      this.context = context
      this.scenery = createScenery(this.canvas, context, recovering)
      this.service = new LanguageClient(() => {})
      this.book = await packBook(this.service, workshop)
      this.service.dispose()
      this.service = undefined
      if (this.stopped) return
      await this.travel(chapter, workshop.prefer ? this.book.length - 1 : undefined)
      if (this.stopped) return
      this.raf = requestAnimationFrame(this.animate)
    } catch (err) { this.fail(err) }
  }

  snapshot() {
    const { game, panel, quiet, preview, rig } = this.input
    const { position, speed, yaw } = game.actor
    const circles = game.active.filter(c => c.ground).map(c => c.origin)
    circles.push(...game.prepared.map(c => c.origin))
    return {
      tick: game.tick, chapter: game.journey.index, progress: game.journey.read(game.frame),
      position, speed, yaw, facing: rig.yaw, marks: this.medals.slice(), panel, quiet, preview,
      mana: game.mana, available: game.available, cost: game.lastCost, title: game.lastTitle,
      total: game.spent, active: game.active.length, count: game.world.entityCount,
      circles, prepared: game.prepared.length, slot: game.slot, spell: game.spell, notice: game.notice?.message, sound: this.bells.enabled,
      gesture: game.gesture ? (game.gesture.ground ? 'ground' : 'staff') : undefined,
      casting: game.gesture ? game.gesture.age / game.gesture.duration : 0,
    }
  }

  private sync = () => {
    if (this.stopped || !this.input) return
    this.lastUI = this.input.game.tick
    this.bells.mute(!!this.input.panel)
    this.render(this.snapshot())
  }

  sound() {
    try { this.bells.toggle() }
    catch { this.input.game.inform('此浏览器暂时无法播放音效。') }
    this.input.focus()
    this.sync()
  }

  retry = () => { void this.travel(this.input.game.journey.index, this.input.game.slot) }

  async travel(chapter: number, slot?: number) {
    if (!this.scenery || !chapters[chapter] || this.stopped) return
    const request = ++this.transition
    this.switching = true
    try {
      const world = await createFieldWorld(fieldOptions(chapters[chapter]))
      if (this.stopped || request !== this.transition) { world.dispose(); return }
      if (this.input) {
        this.input.dispose()
        this.input.game.dispose()
      }
      const scenery = this.scenery
      scenery.rig.reset()
      const present = {
        ...scenery.presentation,
        release: (...args: Parameters<typeof scenery.presentation.release>) => {
          scenery.presentation.release(...args)
          const large = this.input.game.gesture?.spell.mana ?? 0
          if (large >= 30000) this.bells.chord([-12, -5, 0, 4, 7, 11, 14, 19], .21, 1.95)
          else this.bells.chord(args[2] ? [-5, 0, 7, 12] : [0, 7, 14], .066)
        },
      }
      const game = new Expedition(world, chapter, this.book, present, slot)
      this.input = new FieldInput(this.canvas, scenery.rig, game, this.sync, this.retry)
      if (slot !== undefined && !this.book[slot].program) game.inform('工坊草稿未通过编译，先使用关卡推荐的法术。', 4)
      this.passed = false
      this.prev = this.accumulator = this.lastProgress = 0
      this.switching = false
      scenery.resize()
      scenery.draw(game, 0)
      if (this.context?.isContextLost()) {
        this.fail(new Error('三维场景的图形连接中断，请重新进入村庄。'), true)
        return
      }
      this.booting = false
      this.sync()
    } catch (err) { this.fail(err) }
  }

  private announce() {
    const game = this.input.game
    const progress = game.journey.read(game.frame)
    if (progress.finished && !this.passed) {
      this.passed = true
      this.medals[game.journey.index] = true
      this.bells.chord([0, 4, 7, 12, 19], .148, 1.42)
      try { writeMedals(localStorage, this.medals) }
      catch { game.inform('本次挑战已完成。浏览器限制了本地存储，刷新后记录可能丢失。', 4) }
    } else if (progress.value > this.lastProgress && ['lantern', 'wind', 'pilgrim'].includes(game.journey.chapter.id)) {
      this.bells.chord([7, 16], .065)
    }
    this.lastProgress = progress.value
    this.sync()
  }

  private animate = (now: number) => {
    if (this.stopped || !this.scenery) return
    const { input, scenery } = this
    const { game } = input
    const real = this.prev ? Math.max(0, (now - this.prev) / 1000) : 0
    this.prev = now
    try {
      const changed = scenery.resize()
      if (!input.panel && !this.switching && !document.hidden) {
        if (game.tick > 45) scenery.sample(real)
        this.accumulator += Math.min(.2, real)
        let steps = 0
        const movement = input.walk()
        while (this.accumulator >= STEP) {
          game.step(movement, scenery.rig.yaw)
          this.accumulator -= STEP
          steps++
        }
        if (steps || changed) scenery.draw(game, steps * STEP, input.preview, input.targetId)
        if (game.tick - this.lastUI >= 5 || (!this.passed && game.journey.complete)) this.announce()
      } else if (changed) scenery.draw(game, 0, input.preview, input.targetId)
      this.raf = requestAnimationFrame(this.animate)
    } catch (err) { this.fail(err) }
  }

  dispose() {
    if (this.stopped) return
    this.stopped = true
    cancelAnimationFrame(this.raf)
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.service?.dispose()
    this.input?.dispose()
    this.input?.game.dispose()
    this.scenery?.dispose()
    this.bells.dispose()
  }
}
