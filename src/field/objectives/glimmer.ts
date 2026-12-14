import type { SceneBody, Vec3, WorldFrame } from '../../contracts'
import type { CastReading, ChapterId } from '../journey'
import { horizontal } from '../motion'

export type JourneyDestination = Readonly<{ chapterId: ChapterId } & (
  { variantId?: never; ruleVersion?: never } | { variantId: string; ruleVersion: number }
)>

export const GLIMMER = Object.freeze({ chapterId: 'twins', variantId: 'glimmer', ruleVersion: 1 } as const)
export const glimmerRules = Object.freeze({ min: 8, max: 12, steps: 60 })
export function isGlimmer(route?: JourneyDestination): route is typeof GLIMMER {
  return route?.chapterId === GLIMMER.chapterId && route.variantId === GLIMMER.variantId &&
    route.ruleVersion === GLIMMER.ruleVersion
}

export function destinationFor(chapterId: ChapterId, route?: JourneyDestination): JourneyDestination {
  if (route && (route.chapterId !== chapterId || route.variantId !== undefined || route.ruleVersion !== undefined)) {
    if (route.chapterId === chapterId && isGlimmer(route)) return GLIMMER
    throw new Error('无法识别这份委托的章节或规则版本。')
  }
  return Object.freeze({ chapterId })
}

export function numberNear(bodies: readonly SceneBody[], center: Vec3, range: number, castId?: number) {
  let count = 0
  for (const b of bodies) {
    if (b.role !== 'summoned' || (castId !== undefined && b.castId !== castId)) continue
    if (Math.hypot(b.position.x - center.x, b.position.z - center.z, b.position.y - center.y) <= range) count++
  }
  return count
}

export type Pair<T> = readonly [T, T]
export interface SealReading {
  readonly castId?: number
  readonly count: number
  readonly peak: number
  readonly reason: 'missing' | 'dim' | 'bright' | 'ready'
  readonly difference: number
}
export interface GlimmerProgress {
  readonly sides: Pair<SealReading>
  readonly streak: number
  readonly longest: number
  readonly finished?: Readonly<{ castIds: Pair<number>; counts: Pair<number>; tick: number; firstMana: number }>
}
const empty = (peak = 0): SealReading => ({ count: 0, peak, reason: 'missing', difference: glimmerRules.min })

// A pair is chosen from the two disjoint ground sites, never from all stars
// pooled at a site. A still eligible cast takes precedence over a new arrival.
export class Glimmer {
  private state: GlimmerProgress = { sides: [empty(), empty()], streak: 0, longest: 0 }
  constructor(private readonly pads: readonly Vec3[]) {}
  get progress() { return this.state }

  clear() {
    const { sides } = this.state
    this.state = { ...this.state, sides: [empty(sides[0].peak), empty(sides[1].peak)], streak: 0 }
  }

  observe(frame: WorldFrame, casts: readonly CastReading[], spent: number) {
    const previous = this.state
    const { min, max, steps } = glimmerRules
    const read = (side: 0 | 1): SealReading => {
      const site = this.pads[side], old = previous.sides[side]
      const locked = previous.finished?.castIds[side]
      let best = empty(old.peak), rank = 0
      for (const cast of casts) {
        if (!cast.ground || (locked !== undefined && locked !== cast.id) || horizontal(cast.origin, site) > 1.75) continue
        const count = numberNear(frame.bodies, site, 5.75, cast.id)
        const reason = count < min ? 'dim' : count > max ? 'bright' : 'ready'
        const priority = (reason === 'ready' ? 3 : 1) + Number(cast.id === old.castId)
        if (priority < rank || (priority === rank && cast.id >= best.castId!)) continue
        rank = priority
        best = { castId: cast.id, count, reason, peak: Math.max(old.peak, count), difference: Math.max(0, min - count, count - max) }
      }
      return best
    }
    const left = read(0), right = read(1)
    const same = left.castId === previous.sides[0].castId && right.castId === previous.sides[1].castId
    const valid = left.reason === 'ready' && right.reason === 'ready' && left.castId !== right.castId
    const streak = valid ? (same ? previous.streak + 1 : 1) : 0
    const finished = previous.finished ?? (streak >= steps ? Object.freeze({
      castIds: Object.freeze([left.castId!, right.castId!] as const),
      counts: Object.freeze([left.count, right.count] as const), tick: frame.tick, firstMana: spent,
    }) : undefined)
    this.state = { sides: [left, right], streak, longest: Math.max(streak, previous.longest), finished }
    return this.state
  }
}
