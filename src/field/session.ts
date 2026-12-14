import { LanguageClient } from '../ide/language-service/client'
import type { RevisionActions } from '../app/commissionRevisions'
import type { AttemptSummary, Interruption } from './commissionRun'
import { destinationFor, type JourneyDestination } from './objectives/glimmer'
import { createFieldWorld } from '../world'
import { crossing, readExplored, regions, route, saveExplored, type RegionId } from './atlas/routes'
import { chances, VillageClock } from './calendar'
import { defaultLoadout, type Loadout, readLoadout, writeLoadout } from './equipment'
import { Expedition } from './expedition'
import { packBook, type Inscription, type WorkshopSpell } from './grimoire'
import { FieldInput } from './input'
import { chapters, fieldOptions, freeIndex, readMedals, writeMedals } from './journey'
import { facing, horizontal, STEP, type Terrain } from './motion'
import { loadRegion } from './regions'
import { doorway, inside, outside, type Door, type Room } from './regions/doors'
import { Footpaths, type Corner } from './regions/imperial/navigation'
import type { Obstacle } from './village/map'
import { createScenery, villageContext } from './scene'
import { Bells } from './sound'

export type FieldState = ReturnType<VillageSession['snapshot']>
interface Transition {
  moving?: boolean
  challenge?: JourneyDestination
  ending?: Interruption
  address?: string
}
const initialMedals = () => {
  try { return readMedals(localStorage) } catch { return chapters.slice(0, -1).map(() => false) }
}
const initialLoadout = () => {
  try { return readLoadout(localStorage) } catch { return defaultLoadout }
}
function initialRegions() {
  try { return readExplored(localStorage) }
  catch { return new Set<RegionId>(['village']) }
}

export class VillageSession {
  readonly medals = initialMedals()
  readonly bells = new Bells()
  private readonly clock = VillageClock.load()
  private unsavedSteps = 0
  private loadout = initialLoadout()
  private region: RegionId = 'village'
  private room?: Room
  private doors: readonly Door[] = []
  private city?: { doors: readonly Door[]; walls: Terrain['walls']; edge: number; props: readonly Obstacle[] }
  private paths?: Footpaths
  private address?: Door
  private routeLine: readonly Corner[] = []
  private readonly explored = initialRegions()
  private destination?: RegionId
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
  private receiptFailed = false
  private receiptRequest = 0
  private saveState: 'idle' | 'pending' | 'saved' | 'failed' = 'idle'

  constructor(private canvas: HTMLCanvasElement, private render: (hud: FieldState) => void,
    private error: (message: string, retryEntry: boolean) => void, readonly revisions?: RevisionActions) {
    this.canvas.addEventListener('webglcontextlost', this.lost)
    window.addEventListener('pagehide', this.saveTime)
    document.addEventListener('visibilitychange', this.saveTime)
  }

  private lost = (ev: Event) => {
    ev.preventDefault()
    this.fail(new Error('三维场景的图形连接中断，请重新进入村庄。'), true)
  }

  private fail = (reason: unknown, lost = this.context?.isContextLost()) => {
    if (!this.stopped) {
      this.error(reason instanceof Error ? reason.message : String(reason), this.booting && !!lost)
      this.dispose('error')
    }
  }

  async start(workshop: WorkshopSpell, chapter: number, recovering = false, challenge?: JourneyDestination) {
    try {
      const context = await villageContext(this.canvas, recovering)
      if (this.stopped || !context) return
      this.context = context
      this.scenery = createScenery(this.canvas, context, recovering, this.clock)
      this.service = new LanguageClient(() => {})
      this.book = await packBook(this.service, workshop)
      this.service.dispose()
      this.service = undefined
      if (this.stopped) return
      await this.travel(chapter, workshop.prefer ? this.book.length - 1 : undefined, challenge)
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
      region: this.region, explored: [...this.explored], destination: this.destination, walls: game.area.walls,
      room: this.room, door: doorway(this.doors, position), city: this.city, address: this.address, routeLine: this.routeLine,
      tick: game.tick, sky: this.clock.read(), chapter: game.journey.index, progress: game.journey.read(game.frame),
      challenge: game.journey.destination, attemptId: game.attemptId, outcome: game.outcome, receiptFailed: this.receiptFailed,
      saveState: this.saveState,
      position, speed, yaw, facing: rig.yaw, marks: this.medals.slice(), panel, quiet, preview,
      loadout: game.loadout, stats: game.stats, equipError: game.equipError,
      health: game.health, stamina: game.stamina, recovering: game.recovering, injury: game.notice?.injury,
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
    if (this.city && !this.room) {
      this.routeLine = this.paths?.route(this.input.game.actor.position) ?? []
      this.scenery?.trail(this.routeLine, this.input.quiet)
    }
    this.render(this.snapshot())
  }

  sound() {
    try { this.bells.toggle() }
    catch { this.input.game.inform('此浏览器暂时无法播放音效。') }
    this.input.focus()
    this.sync()
  }

  retry = () => {
    const { journey, slot } = this.input.game
    void this.enter(this.region, journey.index, slot, {
      challenge: journey.destination, ending: 'retry', address: this.room?.door.id,
    })
  }

  guide(id?: RegionId) {
    if (this.switching) return
    this.destination = id
    this.address = undefined
    if (this.room && id) return this.leaveRoom()
    this.directions(this.input.game.actor.position)
    this.input.open()
  }

  findAddress(id?: string) {
    if (!this.city || this.switching) return
    this.address = this.city.doors.find(d => d.id === id)
    this.destination = undefined
    if (this.room && this.address) return this.leaveRoom()
    this.directions(this.input.game.actor.position)
    this.input.open()
  }

  private directions(from: Corner) {
    const next = this.destination && route(this.region,this.destination)[0]
    this.scenery?.guide(next?.to)
    if (!this.scenery || !this.paths || this.room) return
    this.paths.guide(this.address ? outside(this.address) : next)
    // Face the first leg in town. Leave movement and turns to the player.
    const first = this.paths.route(from).find(p => horizontal(from,p)>.35)
    if (first) this.scenery.rig.yaw = facing(first.x-from.x, first.z-from.z)
  }

  interact = () => {
    if (this.switching || this.input.panel || this.input.preview || !this.city) return
    const { game } = this.input
    const door = doorway(this.doors,game.actor.position)
    if (!door) {
      game.inform(this.room ? '靠近南门按 G 离开，或从城坊图返回门外。' : '靠近门前的金印按 G 进入。按 N 查看城坊图。')
      this.sync()
      return
    }
    if (this.room) return this.leaveRoom()
    return this.enter('capital', freeIndex, game.slot, { moving: true, address: door.id })
  }

  leaveRoom() {
    if (!this.room || this.switching) return
    return this.enter('capital', freeIndex, this.input.game.slot, { moving: true })
  }

  teleport(id: RegionId) {
    if (this.switching || !this.explored.has(id) || id === this.region) return
    this.destination = undefined
    return this.enter(id, freeIndex, this.input.game.slot, { moving: true })
  }

  private saveTime = () => {
    if (!this.unsavedSteps) return
    this.clock.save()
    this.unsavedSteps = 0
  }

  waitUntil(minute: number) {
    if (this.input.panel !== 'calendar' || this.switching) return
    this.clock.waitUntil(minute)
    this.clock.save()
    this.unsavedSteps = 0
    this.input.open()
  }

  equip(loadout: Loadout) {
    const game = this.input.game
    if (!game.equip(loadout)) { this.sync(); return }
    this.loadout = game.loadout
    try { writeLoadout(localStorage, this.loadout) }
    catch { game.inform('配装已应用。浏览器限制了存储，仅本次旅途有效。', 4) }
    this.input.open()
  }

  inscribeRevision(attemptId: string, spell: Inscription) {
    const { game, panel } = this.input
    if (this.stopped || this.switching || panel !== 'commission' || game.attemptId !== attemptId || game.outcome) return
    const point = game.openGroundSite()
    if (this.input.preview) this.input.cancel()
    if (point) game.cast(true, { point }, true, spell)
    else game.inform('附近没有空闲金印。请靠近金印，或先解除已有法阵。')
    this.input.open()
  }

  // Keep the pending/saved indicator across closing the panel. A delayed
  // result can finish writing its own receipt, but never update another run.
  async saveOutcome() {
    const { game } = this.input
    if (!this.revisions || !game.outcome || this.stopped || this.switching || this.saveState === 'pending') return
    const metadataOnly = this.saveState === 'saved'
    const request = ++this.receiptRequest
    this.saveState = 'pending'
    this.sync()
    let saved = false
    try {
      if (metadataOnly) await this.revisions.record(game.outcome.summary)
      else await this.revisions.save(game.outcome)
      saved = true
    }
    catch { /* The two pinned works remain exportable without storage. */ }
    if (this.stopped || this.switching || this.input.game !== game) return
    this.saveState = saved || metadataOnly ? 'saved' : 'failed'
    if (request === this.receiptRequest && this.saveState === 'saved') this.receiptFailed = !saved
    this.sync()
  }

  travel(chapter: number, slot?: number, challenge?: JourneyDestination) {
    this.destination = undefined
    return this.enter('village', chapter, slot, { challenge })
  }

  private record = (summary: AttemptSummary) => {
    if (!this.revisions) return
    const request = ++this.receiptRequest
    const settle = (failed: boolean) => {
      if (request !== this.receiptRequest || this.stopped || this.switching ||
        this.input?.game.attemptId !== summary.attemptId || this.receiptFailed === failed) return
      this.receiptFailed = failed
      this.sync()
    }
    void this.revisions.record(summary).then(() => settle(false), () => settle(true))
  }

  private async enter(id: RegionId, chapter: number, slot?: number,
    { moving = false, challenge, ending = 'leave', address }: Transition = {}) {
    if (!this.scenery || !chapters[chapter] || this.stopped || this.switching) return
    const request = ++this.transition
    this.switching = true
    try {
      const destination = destinationFor(chapters[chapter].id, challenge)
      const region = await loadRegion(id,address)
      const room = region.model?.room
      const returnTo = this.region === id && this.room && !room ? this.room.door : undefined
      if (this.stopped) return
      const world = await createFieldWorld(fieldOptions(chapters[chapter], region.area))
      if (this.stopped || request !== this.transition) { world.dispose(); return }
      const previous = this.input?.game
      const quiet = moving && this.input.quiet
      if (previous) {
        this.input.dispose()
        previous.dispose(ending)
      }
      const scenery = this.scenery
      try { scenery.enter(region) }
      catch (error) { world.dispose(); throw error }
      scenery.rig.area = region.area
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
      this.receiptFailed = false
      this.saveState = 'idle'
      const arrival = room ? inside(room) : returnTo && outside(returnTo)
      const game = new Expedition(world, chapter, this.book, present, slot, this.loadout, region.area, moving ? previous : undefined,
        { destination, record: this.record, arrival })
      if (arrival) scenery.rig.yaw = arrival.yaw
      this.room = room
      this.doors = region.model?.doors ?? []
      this.routeLine = []
      if (id !== 'capital') {
        this.city = this.paths = this.address = undefined
      } else if (!room) {
        const props = game.frame.bodies.map(b => ({
          x: b.position.x, z: b.position.z, halfX: b.size, halfZ: b.size, height: 2,
        }))
        this.city = { doors: this.doors, walls: region.area.walls, edge: region.area.edge, props }
        this.paths = new Footpaths(region.area,props)
        scenery.trail([],true)
      } else if (this.address?.id === room.door.id) {
        this.address = undefined
      }
      this.input = new FieldInput(this.canvas, scenery.rig, game, this.sync, this.retry, this.city && this.interact)
      this.input.quiet = quiet
      this.region = id
      this.clock.climate = region.model?.climate ?? chances
      if (this.destination === id) this.destination = undefined
      this.directions(game.actor.position)
      if (slot !== undefined && !this.book[slot].program) game.inform('工坊草稿未通过编译，先使用关卡推荐的法术。', 4)
      this.passed = false
      this.prev = this.accumulator = this.lastProgress = 0
      this.switching = false
      scenery.resize()
      scenery.draw(game, 0, undefined, undefined, quiet)
      if (this.context?.isContextLost()) {
        this.fail(new Error('三维场景的图形连接中断，请重新进入村庄。'), true)
        return
      }
      this.booting = false
      if (!this.explored.has(id)) {
        this.explored.add(id)
        game.inform('发现' + regions[id].name + ' · 已解锁地图传送', 3)
        try { saveExplored(localStorage, this.explored) }
        catch { game.inform('已解锁' + regions[id].name + '，浏览器限制存储，仅本次旅途有效。', 4) }
        this.bells.chord([0, 7, 12, 16], .13, 1.4)
      } else if (moving) {
        if (room) game.inform(room.door.street + ' · ' + room.door.name, 1.8)
        else if (returnTo) game.inform('回到' + returnTo.street, 1.4)
        else game.inform('抵达' + regions[id].name, 1.8)
      }
      this.clock.save()
      this.sync()
    } catch (err) { this.fail(err) }
  }

  private announce() {
    const game = this.input.game
    const progress = game.journey.read(game.frame)
    if (progress.finished && !this.passed) {
      this.passed = true
      this.bells.chord([0, 4, 7, 12, 19], .148, 1.42)
      if (!progress.glimmer) {
        this.medals[game.journey.index] = true
        try { writeMedals(localStorage, this.medals) }
        catch { game.inform('本次挑战已完成。浏览器限制了本地存储，刷新后记录可能丢失。', 4) }
      }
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
        this.clock.advance(steps)
        this.unsavedSteps += steps
        if (this.unsavedSteps >= 600) this.saveTime()
        if (steps || changed) scenery.draw(game, steps * STEP, input.preview, input.targetId, input.quiet)
        if (game.tick - this.lastUI >= 5 || (!this.passed && game.journey.complete)) this.announce()
        const exit = !this.room && steps && crossing(this.region, game.actor.position)
        if (exit) void this.enter(exit.to, freeIndex, game.slot, { moving: true })
      } else if (changed) scenery.draw(game, 0, input.preview, input.targetId, input.quiet)
      this.raf = requestAnimationFrame(this.animate)
    } catch (err) { this.fail(err) }
  }

  dispose(reason: Interruption = 'leave') {
    if (this.stopped) return
    this.stopped = true
    this.saveTime()
    cancelAnimationFrame(this.raf)
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    window.removeEventListener('pagehide', this.saveTime)
    document.removeEventListener('visibilitychange', this.saveTime)
    this.service?.dispose()
    this.input?.dispose()
    this.input?.game.dispose(reason)
    this.scenery?.dispose()
    this.bells.dispose()
  }
}
