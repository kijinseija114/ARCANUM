import { breathingAir } from './exposure'
import { packCommons, rites } from './commonsSpells'
import {packTouch, type TouchBook} from './touchSpells'
import {arriveAcross,continueWalk,walkingOut} from './atlas/passage'
import type {Join} from './atlas/joins'
import { TravelWorlds } from './travelWorlds'
import { FieldPacer } from './pacer'
import { arrival as fordArrival } from './objectives/crossing'
import { riverArrival } from './objectives/river'
import { LanguageClient } from '../ide/language-service/client'
import type { RevisionActions } from '../app/commissionRevisions'
import type { AttemptSummary, Interruption } from './commissionRun'
import { destinationFor, type JourneyDestination } from './objectives/glimmer'
import { createFieldWorld } from '../world'
import { crossing, readExplored, regions, route, saveExplored, type RegionId } from './atlas/routes'
import { chances, VillageClock } from './calendar'
import { defaultLoadout, type Loadout, readLoadout, writeLoadout } from './equipment'
import { Expedition } from './expedition'
import { packAirplay, packBook, packFirewatch, packSalvage, packSteam, packCrossing, packBridge, packSmoke, packRiver, type Inscription, type WorkshopSpell } from './grimoire'
import { prepareSmoke } from './objectives/smoke'
import { FieldInput } from './input'
import { contactKey } from './hand'
import { millRun } from './millRun'
import { HandGuide } from './handGuide'
import { chapters, fieldOptions, freeIndex, readMedals, trialOutcome, writeMedals } from './journey'
import { facing, horizontal, STEP, type Terrain } from './motion'
import { loadRegion } from './regions'
import { doorway, inside, outside, type Door, type Room } from './regions/doors'
import { Footpaths, type Corner } from './regions/imperial/navigation'
import type { Obstacle } from './village/map'
import { createScenery, villageContext } from './scene'
import { Bells } from './sound'
import type { Vec3, WorldFrame } from '../contracts'

function indoorAir(frame: WorldFrame, feet: Vec3) {
  const volumes = frame.air
  if (!volumes?.length) return
  const sample = breathingAir(frame,feet)
  if (!sample) return
  const controls = (frame.panels ?? []).filter(p => p.part === 'door' || p.part === 'window')
    .map(p => ({ name: p.part === 'door' ? '南门' : p.center.x < 0 ? '西窗' : '东窗',
      point: p.center, open: p.open, broken: p.broken })).sort((a,b) => a.point.x-b.point.x)
  return { controls, sealed: sample.sealed, pressure: Math.round(sample.pressurePa-101325),
    oxygen: (100*sample.oxygen).toFixed(1), steam: (1000*volumes.reduce((s,c) => s+c.steamKg,0)).toFixed(1) }
}

export type FieldState = ReturnType<VillageSession['snapshot']>
interface Transition {
  moving?: boolean
  join?: Join
  challenge?: JourneyDestination
  ending?: Interruption
  address?: string
}
const initialMedals = () => {
  try { return readMedals(localStorage) } catch { return chapters.slice(0, freeIndex).map(() => false) }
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
  private readonly handGuide = new HandGuide()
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
  private travelBook: Inscription[] = []
  private salvageBook: Inscription[] = []
  private fireBook: Inscription[] = []
  private steamBook: Inscription[] = []
  private airBook: Inscription[] = []
  private smokeBook: Inscription[] = []
  private bridgeBook: Inscription[] = []
  private crossingBook: Inscription[] = []
  private riverBook: Inscription[] = []
  commonsBook:Inscription[] = []
  private hands:TouchBook=new Map()
  get book() { return this.input?.game.book ?? this.travelBook }
  private bookFor(chapter: number) {
    if (chapters[chapter].id === 'smoke') return this.smokeBook
    if (chapters[chapter].id === 'bridge') return this.bridgeBook
    if (chapters[chapter].id === 'crossing') return this.crossingBook
    if (chapters[chapter].id === 'river') return this.riverBook
    if (chapters[chapter].id === 'airplay') return this.airBook
    if (chapters[chapter].id === 'steam') return this.steamBook
    if (chapters[chapter].id === 'firewatch') return this.fireBook
    return chapters[chapter].id === 'salvage' ? this.salvageBook : this.travelBook
  }
  recommended(chapter: number) {
    return this.bookFor(chapter)[chapters[chapter].slot]
  }
  input!: FieldInput
  private readonly regions = new TravelWorlds()
  private service?: LanguageClient
  private raf = 0
  private prev = 0
  private readonly pacer = new FieldPacer()
  private lastUI = 0
  private stopped = false
  private transition = 0
  private switching = false
  private walking?:{join:Join;ticks:number}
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
      this.scenery = createScenery(this.canvas, context, recovering, this.clock,()=>this.regions.verges(this.region))
      this.service = new LanguageClient(() => {})
      this.travelBook = await packBook(this.service, workshop)
      if (this.stopped) return
      this.salvageBook = await packSalvage(this.service, this.travelBook)
      if (this.stopped) return
      this.fireBook = await packFirewatch(this.service, this.salvageBook)
      if (this.stopped) return
      this.steamBook = await packSteam(this.service, this.travelBook)
      if (this.stopped) return
      this.airBook = await packAirplay(this.service, this.travelBook)
      this.smokeBook = await packSmoke(this.service, this.airBook)
      this.bridgeBook = await packBridge(this.service, this.travelBook)
      this.crossingBook = await packCrossing(this.service,this.travelBook)
      this.riverBook = await packRiver(this.service,this.travelBook)
      this.commonsBook=await packCommons(this.service)
      if (this.stopped) return
      this.hands=await packTouch(this.service)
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
    const hand=this.input.hand,focus=this.input.direct?.focus??this.input.staffFocus
    const basin=game.frame.basins?.[game.commons?2:0]
    const run=game.commons?millRun(game.frame):undefined
    const land=game.frame.outdoors
    const hint=this.region!=='village' && this.input.direct && !quiet ? this.handGuide.read(performance.now()/1000,this.input.direct.art,
      focus,!!(game.gesture || game.notice && !game.notice.reading)) : undefined
    const { position, speed, yaw } = game.actor
    const circles = game.active.filter(c => c.ground).map(c => c.origin)
    circles.push(...game.prepared.map(c => c.origin))
    return {
      hint,inspecting:this.input.inspecting,art:hand?.art,usingHand:!!hand?.enabled && !preview,charging:focus?.charging,
      locked:focus?.settle===1,blocked:!!(focus?.blocked || focus?.rejected || focus?.deflected),starved:focus?.starved,
      contact:contactKey(focus?.hit?.ref),surface:focus?.hit?.surface,
      ice:basin?.cells.filter(c=>!c.broken && !c.flooded && c.iceM>=.001).length,
      fieldFire:land?.cover.filter(c=>c.watts>0).length,soot:land?.smokeKg,
      arrivals:land?.transfer?.incoming,departures:land?.transfer?.outgoing,
      sediment:land?.sedimentKg,scour:land?.earth?.erodedKg,wetSoot:land?.wetSootKg,
      lift:land?.air.reduce((s,c)=>Math.max(s,...(c.layers?.map(l=>l.vy)??[])),0),
      indoorSmoke:game.frame.air?.reduce((s,c)=>s+(c.smokeKg??0),0),
      frontOpen:game.frame.fronts?.filter(f=>f.open&&!f.broken).length,
      frontBroken:game.frame.fronts?.filter(f=>f.broken).length,
      frontIn:game.frame.fronts?.reduce((s,f)=>s+(f.smoke?.intoRoom??0),0),
      frontOut:game.frame.fronts?.reduce((s,f)=>s+(f.smoke?.intoStreet??0),0),
      earth:land?.earth?.movedKg,soil:land?.soilKg,embers:land?.embers.length,
      scorched:land?.dryBurnedKg,flood:land?.waterKg,fallen:land?.members.filter(p=>p.detached).length,
      gust:land?.air.reduce((s,c)=>Math.max(s,Math.hypot(c.gustX,c.gustZ)),0),
      fire:game.frame.bodies.filter(b=>b.burning).length+(basin?.cells.filter(c=>c.oilBurning).length??0),
      flow:basin?.cells.reduce((s,c)=>Math.max(s,Math.hypot(c.velocity?.x??0,c.velocity?.z??0)),0),
      spring:game.commons?game.frame.basins?.[3]?.pipe?.opening:undefined,
      parcel:run && (run.arrived?'landed':run.rime?'ice':run.afloat?'water':'away'),
      westGate:game.commons?game.frame.basins?.[1]?.pipe?.opening:undefined,
      breaks:basin?.iceBreaks,spill:game.frame.vessels?.[0]?.spilledOilKg,
      transfer:game.frame.matter?.transferJ,draft:game.frame.matter?.draftJ,
      venting:game.frame.jets?.length,flames:game.frame.matter?.fuelBurnedKg,
      region: this.region, explored: [...this.explored], destination: this.destination, walls: game.area.walls,
      room: this.room, door: doorway(this.doors, position), city: this.city, address: this.address, routeLine: this.routeLine,
      roomAir: this.room ? indoorAir(game.frame, position) : undefined,
      tick: game.tick, sky: this.clock.read(), chapter: game.journey.index, progress: game.journey.read(game.frame),
      challenge: game.journey.destination, attemptId: game.attemptId, outcome: game.outcome, receiptFailed: this.receiptFailed,
      saveState: this.saveState,
      position, speed, yaw, facing: rig.yaw, marks: this.medals.slice(), panel, quiet, preview,
      loadout: game.loadout, stats: game.stats, equipError: game.equipError,
      exposure:game.exposure, health: game.health, stamina: game.stamina, recovering: game.recovering, injury: game.notice?.injury,
      mana: game.mana, available: game.available, cost: game.lastCost, title: game.lastTitle,
      total: game.spent, active: game.active.length, count: game.world.entityCount,
      circles, prepared: game.prepared.length, slot: game.slot, spell: game.spell, notice: this.input.direct && game.notice?.reading ? undefined : game.notice?.message, sound: this.bells.enabled,
      gesture: game.gesture ? (game.gesture.ground ? 'ground' : 'staff') : undefined,
      casting: game.gesture ? game.gesture.age / game.gesture.duration : 0,
    }
  }

  private sync = () => {
    if (this.stopped || !this.input) return
    this.lastUI = this.input.game.tick
    this.bells.mute(!!this.input.panel||this.switching||document.hidden)
    if (this.city && !this.room) {
      this.routeLine = this.paths?.route(this.input.game.actor.position) ?? []
      this.scenery?.trail(this.routeLine, this.input.quiet)
    }
    this.render(this.snapshot())
  }

  toggleOpening(point: Vec3) {
    const { game } = this.input
    if (!game.world.operatePanel?.(point)) game.inform('走到对应门窗旁 2.3 米内，确保开口没有被挡住。', 2.5)
    this.input.focus()
    this.sync()
  }

  sound() {
    try { this.bells.toggle() }
    catch { this.input.game.inform('此浏览器暂时无法播放音效。') }
    this.input.focus()
    this.sync()
  }

  castCommons(i:number) {
    const {game,panel}=this.input
    if(this.switching || panel || !game.commons || !this.commonsBook[i]) return
    this.input.clearAim()
    game.cast(false,{point:rites[i].point},false,this.commonsBook[i])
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
    { moving = false, challenge, ending = 'leave', address, join }: Transition = {}) {
    if (!this.scenery || !chapters[chapter] || this.stopped || this.switching) return
    const request = ++this.transition
    this.switching = true
    this.bells.mute(true)
    try {
      const destination = destinationFor(chapters[chapter].id, challenge)
      const region = await loadRegion(id,address)
      const room = region.model?.room
      const returnTo = this.region === id && this.room && !room ? this.room.door : undefined
      if (this.stopped) return
      const free = chapter === freeIndex
      const previous = this.input?.game
      const restarting = ending === 'retry' && free
      const fresh = () => createFieldWorld(fieldOptions(chapters[chapter], region.area))
      if(free)await this.regions.surveyRoads()
      if (this.stopped || request !== this.transition) return
      if (restarting) previous?.suspend(ending)
      const world = free ? await this.regions.visit(room ? id + '/' + room.door.id : id, fresh, restarting,region.model?.climate) : await fresh()
      if (chapters[chapter].id === 'smoke') {
        try { await prepareSmoke(world, () => this.stopped || request !== this.transition) }
        catch (error) { world.dispose(); throw error }
      }
      if (this.stopped || request !== this.transition) { if(!free)world.dispose(); return }

      const onFoot=join&&arriveAcross(join,previous.actor,region.area,world.frame)
      if(join&&!onFoot){
        // Remain on this bank when the opposing bank is impassable.
        this.walking={join,ticks:-30}
        this.switching=false
        this.sync()
        return
      }
      this.walking=undefined
      const held=onFoot&&previous?this.input.leaveOnFoot():undefined
      const view=join&&{yaw:this.scenery.rig.yaw+join.yaw,pitch:this.scenery.rig.pitch,distance:this.scenery.rig.distance}
      const quiet = moving && this.input.quiet
      const inspecting = restarting ? this.input.inspecting : undefined
      if (previous) {
        this.input.dispose()
        if (previous.journey.index !== freeIndex) previous.dispose(ending)
        else if (!restarting) previous.suspend(ending)
      }
      const scenery = this.scenery
      try { scenery.enter(region) }
      catch (error) { if(!free)world.dispose(); throw error }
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
      const arrival = room ? inside(room) : chapters[chapter].id === 'river' ? riverArrival : chapters[chapter].id === 'crossing'
        ? fordArrival : chapters[chapter].id === 'bridge'
        ? { x:1.4, z:1.4, yaw:0 } : chapters[chapter].id === 'smoke'
        ? { x:-1.18, z:2.6, yaw:0 } : onFoot ?? (returnTo && outside(returnTo))
      scenery.rig.frameVillage(chapters[chapter].id,free && id==='village')
      scenery.rig.shoulderView=free
      const game = new Expedition(world, chapter, this.bookFor(chapter), present, slot, this.loadout, region.area, moving ? previous : undefined,
        { destination, record: this.record, arrival })

      if (arrival) scenery.rig.yaw = arrival.yaw
      if(join&&onFoot&&previous&&view){
        continueWalk(join,previous.actor,game.actor)
        game.actor.position.y=game.area.height(onFoot.x,onFoot.z)
        Object.assign(scenery.rig,view)
      }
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
      const prior=this.input?.hand
      this.input = new FieldInput(this.canvas, scenery.rig, game, this.sync, this.retry, this.city && this.interact,this.hands)
      held?.(this.input)
      if(this.input.hand) {
        // An explicit workshop slot wins. A direct art can travel both ways
        // between the channel and the ford, unlike chapter-specific spells.
        if(prior && (moving || ending==='retry' || slot===undefined && (prior.enabled || !free))) {
          this.input.hand.art=prior.art
          this.input.hand.enabled=prior.enabled
        } else if(!moving && slot!==undefined && this.book[slot]?.program) this.input.spellMode()
      }
      this.input.quiet = quiet
      this.input.inspecting = inspecting
      this.region = id
      this.clock.climate = region.model?.climate ?? chances
      if (this.destination === id) this.destination = undefined
      this.directions(game.actor.position)
      if (slot !== undefined && !this.book[slot].program) game.inform('工坊草稿未通过编译，先使用关卡推荐的法术。', 4)
      this.passed = false
      this.prev = this.lastProgress = 0
      this.pacer.reset()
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
        else if(!onFoot) game.inform('抵达' + regions[id].name, 1.8)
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
      const outcome = trialOutcome(progress)
      if (outcome && outcome !== 'saved') this.bells.chord([0, -5, -12], .12, .82)
      else this.bells.chord([0, 4, 7, 12, 19], .148, 1.42)
      if (!progress.glimmer && game.journey.index < freeIndex) {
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
        const movement = input.walk()
        const steps = this.pacer.run(real, () => {
          // Sample each physics tick, including catch-up ticks on slow displays.
          // Indoor enclosures have no background weather forcing.
          if (!game.area.indoors) {
            const sky = this.clock.read()
            game.world.setWind?.(sky.wind)
            game.world.setPrecipitation?.(sky.rain, sky.snow)
          }
          game.step(movement, scenery.rig.yaw)
          if(this.bells.enabled)this.bells.scene(game.frame,game.actor.position,scenery.rig.yaw)
          if(game.journey.index===freeIndex) this.regions.advanceVillage(game.world,this.clock)
          this.clock.advance(1)
        })
        this.unsavedSteps += steps
        if (this.unsavedSteps >= 600) this.saveTime()
        if (steps || changed) scenery.draw(game, steps * STEP, input.preview, input.targetId, input.quiet,input)
        if (game.tick - this.lastUI >= 5 || (!this.passed && game.journey.complete)) this.announce()
        const exit = !this.room && steps && crossing(this.region, game.actor.position)
        if (exit) void this.enter(exit.to, freeIndex, game.slot, { moving: true })
        else if(steps&&!this.room&&game.journey.index===freeIndex){
          const join=walkingOut(this.region,game.actor.position,movement,scenery.rig.yaw)
          if(!join)this.walking=undefined
          else{
            if(this.walking?.join!==join)this.walking={join,ticks:0}
            this.walking.ticks+=steps
            if(this.walking.ticks>=11)void this.enter(join.id,freeIndex,game.slot,{moving:true,join})
          }
        }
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
    if (this.input?.game.journey.index === freeIndex) this.input.game.suspend(reason)
    else this.input?.game.dispose(reason)
    this.regions.dispose()
    this.scenery?.dispose()
    this.bells.dispose()
  }
}
