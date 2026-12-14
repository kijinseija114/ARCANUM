import type { VirtualMachine } from '../contracts'
import type { WorkBinding, WorkReference } from './grimoire'
import type { GLIMMER, GlimmerProgress, JourneyDestination, Pair } from './objectives/glimmer'

export type Interruption = 'dispel' | 'retry' | 'leave' | 'error'
export interface AttemptSummary {
  readonly attemptId: string
  readonly destination: typeof GLIMMER
  readonly tick: number
  readonly firstMana: number
  readonly castIds: Pair<number>
  readonly refs: Pair<WorkReference | undefined>
  readonly longest: number
  readonly ending: 'running' | 'completed' | 'interrupted'
  readonly finalMana?: number
  readonly reason?: Interruption
}
export interface CommissionOutcome {
  readonly summary: AttemptSummary
  readonly works: Pair<WorkBinding | undefined>
}
export interface CommissionOptions {
  destination?: JourneyDestination
  record?(summary: AttemptSummary): void
}

type Cast = { id: number; work?: WorkBinding; spent: number; vm: Pick<VirtualMachine, 'status'> }

// The fixed-step observer owns the receipt. UI frames only ever read a
// snapshot. In particular, selecting another slot cannot change either work.
export class CommissionRun {
  readonly attemptId = crypto.getRandomValues(new Uint32Array(4)).join('-')
  private pair?: Pair<Cast>
  private paid = 0
  private result?: CommissionOutcome

  constructor(private readonly destination: typeof GLIMMER, private readonly record?: CommissionOptions['record']) {}
  get outcome() { return this.result }

  observe(progress: GlimmerProgress, casts: readonly Cast[]) {
    if (!progress.finished || (this.result && this.result.summary.ending !== 'running')) return
    if (!this.result) {
      const { castIds, tick, firstMana } = progress.finished
      const left = casts.find(c => c.id === castIds[0]), right = casts.find(c => c.id === castIds[1])
      if (!left || !right) return
      this.pair = [left, right]
      this.paid = left.spent + right.spent
      const works = Object.freeze([left.work, right.work] as const)
      const refs = Object.freeze([left.work?.workRef, right.work?.workRef] as const)
      const summary: AttemptSummary = Object.freeze({
        attemptId: this.attemptId, destination: this.destination, castIds, tick, firstMana,
        longest: progress.longest, ending: 'running', refs,
      })
      this.result = Object.freeze({ summary, works })
      this.record?.(summary)
    }
    const pair = this.pair!
    if (this.result.summary.longest !== progress.longest) this.update({ longest: progress.longest })
    if (pair.every(c => c.vm.status === 'completed')) {
      this.update({ ending: 'completed', finalMana: this.result.summary.firstMana + pair[0].spent + pair[1].spent - this.paid })
    } else if (pair.some(c => c.vm.status === 'trapped' || c.vm.status === 'stopped')) this.interrupt('error')
  }

  interrupt(reason: Interruption) {
    if (this.result?.summary.ending === 'running') this.update({ ending: 'interrupted', reason })
  }

  private update(patch: Partial<AttemptSummary>) {
    const { summary, works } = this.result!
    this.result = Object.freeze({ works, summary: Object.freeze({ ...summary, ...patch }) })
    if (patch.ending) {
      this.pair = undefined
      this.record?.(this.result.summary)
    }
  }
}
