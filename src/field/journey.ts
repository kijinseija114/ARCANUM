import { color, vec3, type SceneBody, type Vec3, type WorldFrame } from '../contracts'
import type { FieldOptions } from '../world/field'
import { horizontal, villageTerrain } from './motion'
import { destinationFor, Glimmer, glimmerRules, isGlimmer, numberNear, type GlimmerProgress, type JourneyDestination } from './objectives/glimmer'
import { flat } from './regions/height'

export const chapters = [
  { id: 'lantern', title: '点亮星灯', goal: '用魔法触碰广场上的三盏晶灯。', hint: '点击晶灯，或按空格自动瞄准。', slot: 0, place: '星灯广场' },
  { id: 'wind', title: '踏风而行', goal: '移动中用法杖施法，分别击中两盏风灯。', hint: '按住方向键移动，同时按空格。', slot: 0, place: '风铃街口' },
  { id: 'twins', title: '双生花庭', goal: '在两处金印布阵。每座阵同时维持至少 8 颗星，持续 1 秒。', hint: '按 E 预览，再按 E 布阵，两次点亮金印。', slot: 2, place: '花信庭' },
  { id: 'pilgrim', title: '巡星之路', goal: '让至少 6 个召唤物环绕在身边，依次经过三座星门。', hint: '施放翡翠环，按住 Shift 跑向金色的门。', slot: 1, place: '西风小径' },
  { id: 'eclipse', title: '日月大祭', goal: '祭台周围同时聚集 90 个召唤物，参与的法术累计消耗 24,000 MP。', hint: '在中央金印布下日月天穹，等待天环交会。', slot: 4, place: '星见祭台' },
  { id: 'duet', title: '星海合奏', goal: '在金印布阵，向蓝印挥杖。两术同时各有 80 颗星，合计消耗 50,000 MP。', hint: '按两次 E 在金印布阵，紧接着按空格瞄准蓝印。', slot: 4, place: '双月天街' },
  { id: 'free', title: '自由漫游', goal: '从星栖村出发，沿路标探索各地。', hint: '走到路标前探索新区域，按 M 传送。', slot: 0, place: '星栖村' },
] as const
export type Chapter = typeof chapters[number]
export type ChapterId = Chapter['id']
export const touchHints: Record<ChapterId, string> = {
  lantern: '轻点三盏晶灯，也可点「施法」自动瞄准。',
  wind: '左手推摇杆，右手同时轻点「施法」。',
  twins: '点「布阵」再点「确认」，在两枚金印各放一座。',
  pilgrim: '施放翡翠环，摇杆推到外圈跑向金色星门。',
  eclipse: '点「布阵」再点「确认」，待天环交会。',
  duet: '点「布阵」和「确认」，接着点「施法」。',
  free: '滑动屏幕转向，轻点地面施法。',
}
export const freeIndex = chapters.length - 1
export const lantern = (id: ChapterId) => id === 'lantern' || id === 'wind'
export const serial = (n: number) => String(n).padStart(2, '0')
const pads = [vec3(-4.4, 0, -.65), vec3(4.4, 0, -.65)]
const route = [vec3(0, 0, -1), vec3(-6, 0, -5.4), vec3(-13, 0, -7)]
const altar = vec3(0, 0, -2.7)
const duo = [vec3(-3.35, 0, -2.85), vec3(3.35, 0, -2.85)]

export function fieldOptions(chapter: Chapter, area = villageTerrain): FieldOptions {
  const props: FieldOptions['props'][number][] = []
  if (area !== villageTerrain) {
    // Leave the practice blocks and chapter objectives at Starhaven. A
    // drifting crystal off the main road remains available for Entity spells.
    if (!area.indoors) props.push({ role: 'focus', shape: 'Crystal', position: vec3(-3.6, 1.65, -2.4), color: color(.6, .73, 1) })
    const elevation = area.height === flat ? undefined : Float32Array.from({ length: 181 ** 2 },
      (_, i) => area.height(Math.floor(i / 181) / 2 - 45, (i % 181) / 2 - 45))
    return { obstacles: area.walls, props, elevation }
  }
  const beacons = chapter.id === 'lantern' ? [[-3.85, -.65], [0, -4.25], [3.85, -.65]]
    : chapter.id === 'wind' ? [[-4.35, -1.2], [4.35, -1.2]] : []
  for (const [x, z] of beacons) {
    props.push({
      role: chapter.id === 'wind' ? 'moving' : 'fixed', shape: 'Crystal',
      position: vec3(x, 1.46, z), color: color(.44, .87, 1),
    })
  }
  // The free field also has a movable crystal and practice props for workshop
  // programs that take an Entity parameter rather than sampling the reticle.
  if (chapter.id === 'free') {
    props.push({ role: 'focus', shape: 'Crystal', position: vec3(0, 1.65, -2.7), color: color(.6, .73, 1) })
    for (const sign of [-1, 1]) {
      props.push({ role: 'test', shape: 'Cube', position: vec3(sign * 4.5, .42, -.5) })
      props.push({ role: 'test', shape: 'Stone', position: vec3(sign * 5.6, .35, -1.8) })
    }
  } else if (!beacons.length) {
    props.push({ role: 'focus', shape: 'Crystal', position: vec3(11, 1.65, 8), color: color(.6, .73, 1) })
  }
  return { obstacles: area.walls, props }
}

export interface CastReading {
  id: number
  ground: boolean
  speed: number
  origin: Vec3
  aim: Vec3
  spent: number
}
export interface Landmark {
  position: Vec3
  kind: 'lantern' | 'pad' | 'gate' | 'altar'
  done: boolean
  primary: boolean
  prop?: SceneBody
  mode?: 'ground' | 'staff'
}
export interface ChallengeProgress {
  value: number
  label: string
  finished: boolean
  marks: readonly Landmark[]
  glimmer?: GlimmerProgress
}

// Trials consume measured contacts, positions, caster motion and VM cost.
// No verdict depends on a spell name, source string or selected shortcut.
export class Journey {
  readonly chapter: Chapter
  readonly destination: JourneyDestination
  private readonly variant?: Glimmer
  private lit = new Set<number>()
  private pads = [false, false]
  private sustained = 0
  private nextGate = 0
  private peak = 0
  private offered = 0
  private stars = [0, 0]
  private pair?: { id: number; spent: number }[]
  private participants = new Set<number>()
  private previousCost = new Map<number, number>()
  private done = false
  private flashed = false
  private follow = 0

  constructor(readonly index: number, destination?: JourneyDestination) {
    this.chapter = chapters[index]
    this.destination = destinationFor(this.chapter.id, destination)
    if (isGlimmer(this.destination)) this.variant = new Glimmer(pads)
  }

  get glimmer() { return this.variant?.progress }
  clearSeals() {
    if (!this.variant) return
    this.variant.clear()
    this.pads = [false, false]
  }

  landmarks(frame: WorldFrame): Landmark[] {
    const id = this.chapter.id
    if (lantern(id)) {
      return frame.bodies.filter(b => b.role === 'fixed' || b.role === 'moving').map(prop => ({
        prop, position: prop.position, kind: 'lantern', done: this.lit.has(prop.handle.id), primary: !this.lit.has(prop.handle.id),
      }))
    }
    if (id === 'twins') return pads.map((position, i) => ({
      position, kind: 'pad', done: this.done || this.pads[i], primary: !this.pads[i],
    }))
    if (id === 'pilgrim') return route.map((position, i) => ({
      position, kind: 'gate', done: i < this.nextGate, primary: i === this.nextGate,
    }))
    if (id === 'eclipse') return [{ position: altar, kind: 'altar', done: this.done, primary: !this.done }]
    if (id === 'duet') return duo.map((position, i) => ({
      position, kind: 'pad', mode: i === 0 ? 'ground' : 'staff',
      done: this.done || !!this.pair || this.stars[i] >= 8, primary: !this.pair && this.stars[i] < 8,
    }))
    return []
  }

  read(frame: WorldFrame): ChallengeProgress {
    let label = '不限时', value = 0
    const marks = this.landmarks(frame)
    const glimmer = this.glimmer
    if (glimmer) {
      const [left, right] = glimmer.sides
      label = glimmer.finished
        ? '达标 · 左 ' + glimmer.finished.counts[0] + ' · 右 ' + glimmer.finished.counts[1] + ' 星'
        : '左 ' + left.count + ' · 右 ' + right.count + ' · ' + glimmer.streak + '/' + glimmerRules.steps
      return { label, value: this.done ? 1 : glimmer.streak / glimmerRules.steps, marks, finished: this.done, glimmer }
    }
    switch (this.chapter.id) {
      case 'lantern': case 'wind':
        label = this.lit.size + ' / ' + marks.length
        value = this.lit.size / Math.max(1, marks.length)
        break
      case 'twins': {
        const n = this.pads.filter(Boolean).length
        label = n === 2 ? (this.sustained / 60).toFixed(1) + ' / 1 s' : n + ' / 2'
        value = n * .32 + this.sustained / 60 * .36
        break
      }
      case 'pilgrim':
        label = this.nextGate + ' / 3'
        value = this.nextGate / 3
        break
      case 'eclipse':
        label = Math.min(90, this.peak) + ' / 90 星 · ' + Math.min(24000, this.offered).toLocaleString('en-US') + ' MP'
        value = .5 * Math.min(1, this.peak / 90) + .5 * Math.min(1, this.offered / 24000)
        break
      case 'duet':
        label = this.pair ? Math.min(50000, this.offered).toLocaleString('en-US') + ' / 50,000 MP'
          : '阵 ' + this.stars[0] + ' · 杖 ' + this.stars[1] + ' / 80 星'
        value = this.pair ? .5 + .5 * Math.min(1, this.offered / 50000)
          : this.stars.reduce((n, v) => n + Math.min(80, v), 0) / 320
    }
    return { label, value: this.done ? 1 : Math.min(.999, value), marks, finished: this.done }
  }

  get complete() { return this.done }

  observe(frame: WorldFrame, actor: Vec3, casts: readonly CastReading[], spent = 0) {
    if (this.variant) {
      const { sides, finished } = this.variant.observe(frame, casts, spent)
      this.pads = sides.map(s => s.reason === 'ready')
      this.done = !!finished
      return
    }
    if (this.done) return
    this.flashed = false
    const id = this.chapter.id
    if (lantern(id)) {
      for (const contact of frame.collisions) {
        if (contact.other.id <= 0 || this.lit.has(contact.other.id)) continue
        const lamp = frame.bodies.find(b => b.handle.id === contact.other.id)
        if (lamp?.role !== 'fixed' && lamp?.role !== 'moving') continue
        const body = frame.bodies.find(b => b.handle.id === contact.entity.id)
        if (body?.role !== 'summoned') continue
        const cast = casts.find(c => c.id === body.castId)
        if (!cast) continue
        if (id === 'wind' && (cast.ground || cast.speed < .9)) {
          if (!this.follow) { this.follow = 65; this.flashed = true }
          continue
        }
        this.lit.add(lamp.handle.id)
      }
      if (this.follow) this.follow--
      this.done = this.lit.size === (id === 'lantern' ? 3 : 2)
      if (this.flashed) return '风灯需要在移动中从法杖施法。'
    } else if (id === 'twins') {
      this.pads = pads.map(site => casts.some(c => c.ground && horizontal(c.origin, site) <= 1.75 &&
        numberNear(frame.bodies, site, 5.75, c.id) >= 8))
      this.sustained = this.pads.every(Boolean) ? this.sustained + 1 : 0
      this.done = this.sustained >= 60
    } else if (id === 'pilgrim') {
      const gate = route[this.nextGate]
      if (horizontal(actor, gate) <= 1.75) {
        if (numberNear(frame.bodies, actor, 4.8) >= 6) {
          this.nextGate++
          this.done = this.nextGate === route.length
          this.follow = 0
        } else if (!this.follow) {
          this.follow = 90
          return '留在星门内，施法让 6 个以上的星体环绕身边。'
        }
      }
      if (this.follow) this.follow--
    } else if (id === 'eclipse') {
      let visible = 0
      for (const b of frame.bodies) {
        if (b.role !== 'summoned' || b.castId === undefined || horizontal(b.position, altar) > 12
          || b.position.y < 0 || b.position.y > 14) continue
        visible++
        this.participants.add(b.castId)
      }
      this.peak = Math.max(this.peak, visible)
      for (const c of casts) {
        if (!this.participants.has(c.id)) continue
        this.offered += Math.max(0, c.spent - (this.previousCost.get(c.id) ?? 0))
        this.previousCost.set(c.id, c.spent)
      }
      for (const key of this.participants) {
        if (!casts.some(c => c.id === key)) { this.participants.delete(key); this.previousCost.delete(key) }
      }
      this.done = this.peak >= 90 && this.offered >= 24000
    } else if (id === 'duet') {
      // Bind the cost to the precise two casts that overlapped. Earlier
      // attempts and an unrelated third spell cannot subsidise a pair.
      if (!this.pair) {
        const best = duo.map((site, i) => {
          let winner: CastReading | undefined, score = 0
          for (const cast of casts) {
            if (cast.ground !== (i === 0) || horizontal(cast.ground ? cast.origin : cast.aim, site) > 1.75) continue
            const n = numberNear(frame.bodies, vec3(site.x, 4.5, site.z), 9.5, cast.id)
            if (n > score) { score = n; winner = cast }
          }
          this.stars[i] = score
          return winner
        })
        if (this.stars.every(n => n >= 80)) {
          this.pair = best.map(c => ({ id: c!.id, spent: c!.spent }))
        }
      }
      if (this.pair) {
        let live = false
        for (const member of this.pair) {
          const cast = casts.find(c => c.id === member.id)
          if (cast) { member.spent = cast.spent; live = true }
        }
        this.offered = this.pair[0].spent + this.pair[1].spent
        this.done = this.offered >= 50000
        if (!live && !this.done) {
          this.pair = undefined
          this.stars = [0, 0]
          this.offered = 0
          return '星体已经交会，两术的消耗尚未达到 50,000 MP。'
        }
      }
    }
  }
}

const SAVE_KEY = 'arcanum.village.journey.v1'
export function readMedals(storage: Pick<Storage, 'getItem'>) {
  const saved: unknown = JSON.parse(storage.getItem(SAVE_KEY) ?? '[]')
  return chapters.slice(0, freeIndex).map(chapter => Array.isArray(saved) && saved.includes(chapter.id))
}
export function writeMedals(storage: Pick<Storage, 'setItem'>, medals: readonly boolean[]) {
  storage.setItem(SAVE_KEY, JSON.stringify(chapters.slice(0, freeIndex).filter((_, i) => medals[i]).map(c => c.id)))
}
