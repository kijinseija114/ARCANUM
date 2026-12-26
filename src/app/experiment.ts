import {
  sameEntity, type EntityHandle, type ExecutionTrace, type ResourceBudget, type RuntimeSnapshot,
  type SceneBody, type Simulation, type VMEvent, type VirtualMachine, type WorldFrame,
} from '../contracts'
import { vec3 } from '../contracts/values'
import { createVM } from '../vm'
import type { ArenaView } from '../rendering'
import { Trial, type Challenge, type Progress } from './challenges'
import type { Program } from './program'
import type { LabRecipe } from './materials'
import { materialNames } from './matterReading'

export interface Entry {
  id: number
  tick: number
  type: 'build' | 'vm' | 'world' | 'info' | 'error' | 'trial'
  message: string
  nodeId?: string
}
export type Phase = RuntimeSnapshot['status'] | 'preview' | 'paused'
export interface Session {
  phase: Phase
  frame: WorldFrame
  runtime: RuntimeSnapshot
  peakEntities: number
  budget: ResourceBudget
  traces: readonly ExecutionTrace[]
  active: readonly ExecutionTrace[]
  logs: readonly Entry[]
  events: readonly { tick: number; event: VMEvent }[]
  selected: SceneBody
  target: number
  challenge?: Challenge
  progress?: Progress
  fps?: number
}

const period = 1 / 60
export const phaseTitle: Record<Phase, string> = {
  ready: '已就绪', preview: '预演', running: '运行中', paused: '已暂停',
  completed: '已完成', stopped: '已停止', trapped: '执行异常',
}

export const roleLabels = {
  focus: '中心晶体', fixed: '固定靶', moving: '移动靶', test: '测试物', summoned: '召唤物', debris: '碎片',
}
export const shapeLabels = { Light: '星光', Crystal: '晶体', Cube: '方块', Stone: '岩石', Shard: '棱晶', Plasma: '等离子体',
  Ice: '冰块', Glass: '玻璃', Metal: '金属' }
export function bodyLabel(body: SceneBody) {
  const name = body.shape === 'Cube' && body.material && body.material !== 'Wood'
    ? materialNames[body.material] : shapeLabels[body.shape]
  if (body.role === 'debris' || body.fragment) return name + '碎片 #' + body.handle.id
  return body.role === 'summoned' || body.role === 'test' ? name + ' #' + body.handle.id : roleLabels[body.role]
}
export function magicReading(value?: number) {
  if (value === undefined) return '—'
  return value > 0 && value < .01 ? '<0.01' : value.toFixed(2)
}

export class Experiment {
  private vm!: VirtualMachine
  private time = 0
  private sincePublish = 0
  private paused = false
  private preview = false
  private logs: Entry[] = []
  private logId = 0
  private selected?: EntityHandle
  private castTarget = 1
  private trial?: Trial
  private recent: Session['events'] = []
  private elapsed = 0
  private frames = 0
  private fps?: number
  private showFault = false
  private needsHighlight = true
  private lastTrace?: ExecutionTrace
  private sentTraces: readonly ExecutionTrace[] = []
  private lighted: readonly ExecutionTrace[] = []
  private dropped = 0
  private peakEntities = 0

  constructor(
    private world: Simulation,
    private arena: ArenaView,
    private publish: (session: Session) => void,
  ) {}

  load(program: Program, preview = false, crosswind = 0) {
    this.vm?.stop()
    this.logs = this.logs.map(e => e.nodeId ? { ...e, nodeId: undefined } : e)
    this.vm = createVM(program.code, this.world)
    this.world.setWind?.(vec3(crosswind, 0, 0))
    this.arena.setCircle(program.svg, program.positions)
    this.rewind()
    this.record('build', program.name + ' 编译通过 · ' + program.graph.nodes.length + ' 枚符文 · ' + program.graph.edges.length + ' 条连线')
    if (preview && !this.trial) {
      this.begin()
      // Show a real paused frame of the bundled example on first launch.
      for (let i = 0; i < 52 && this.vm.status === 'running'; i++) this.advance(false)
      this.paused = this.preview = this.vm.status === 'running'
      if (this.preview) {
        const s = this.vm.inspect()
        this.record('vm', '预演停在第 ' + s.tick + ' 步 · ' + s.entities + ' 个召唤物 · ' + s.subscriptions + ' 个碰撞订阅')
      }
    }
    this.update()
  }

  private record(type: Entry['type'], message: string, nodeId?: string) {
    const item = { id: this.logId++, tick: this.world.frame.tick, type, message, nodeId }
    this.logs = [...this.logs.slice(-119), item]
  }
  log(type: Entry['type'], message: string, nodeId?: string) {
    this.record(type, message, nodeId)
    this.update()
  }
  clearLog() { this.logs = []; this.update() }
  task(id: number) { return this.vm.task(id) }
  profile(id: string) { return this.vm.profile(id) }
  private rewind() {
    this.time = 0
    this.paused = this.preview = this.showFault = false
    this.lastTrace = undefined
    this.sentTraces = this.lighted = []
    this.needsHighlight = true
    this.dropped = 0
    this.peakEntities = 0
    this.recent = []
    this.world.reset()
    this.arena.sync(this.world.frame)
    const next = this.world.frame.bodies.find(b => b.handle.id === this.castTarget)
    this.selected = next?.handle ?? this.world.focus
    this.castTarget = this.selected.id
    if (this.castTarget !== this.world.focus.id) this.arena.select(this.selected)
    if (this.trial) this.trial = new Trial(this.trial.challenge, this.world.frame)
    this.arena.setMarkers(this.trial?.markers ?? [])
  }
  reset(program: Program) {
    this.vm.stop()
    this.castTarget = this.world.focus.id
    this.vm = createVM(program.code, this.world)
    this.rewind()
    this.arena.resetCamera()
    this.log('world', '试验场已复位，施法资源已释放。')
  }
  chooseChallenge(challenge: Challenge | undefined, program: Program) {
    this.trial = challenge && new Trial(challenge, this.world.frame)
    this.reset(program)
    this.log('trial', challenge ? challenge.name + ' · ' + challenge.detail : '已返回自由试验。')
  }
  private begin() {
    const target = this.world.frame.bodies.find(b => b.handle.id === this.castTarget)!
    this.vm.start(target.handle)
    this.record('vm', '启动施法 · 目标为' + bodyLabel(target) + ' · 预算 ' + this.vm.budget.mana.toLocaleString('en-US') + ' MP')
    this.reportFinish()
  }
  cast(sample?: LabRecipe['material']) {
    if (this.vm.status === 'running') this.vm.stop()
    this.rewind()
    this.begin()
    if (this.vm.status === 'running') this.advance(false)
    // Inspect the specimen without changing the player's next casting target.
    if (sample) {
      const body = this.world.frame.bodies.find(b => sample === 'Cube'
        ? b.role === 'test' && b.shape === 'Cube' : b.role === 'summoned')
      if (body) {
        this.selected = body.handle
        this.arena.select(body.handle)
      }
    }
    this.update()
  }
  togglePause() {
    if (this.vm.status !== 'running') return
    this.paused = !this.paused
    this.preview = false
    this.time = 0
    this.log('vm', this.paused ? '已暂停，可单步执行。' : '继续执行。')
  }
  step() {
    if (this.vm.status !== 'running') {
      this.rewind()
      this.begin()
    }
    this.paused = true
    this.preview = false
    this.time = 0
    if (this.vm.status === 'running') this.advance(true)
    this.update()
  }
  stop() {
    this.vm.stop()
    this.paused = this.preview = false
    this.recent = []
    this.lighted = []
    this.arena.sync(this.world.frame)
    this.arena.highlight([], false)
    this.log('vm', '已停止，任务、订阅与召唤物已清理。')
  }

  select(handle: EntityHandle) {
    const body = this.world.frame.bodies.find(b => sameEntity(b.handle, handle))
    if (!body) return
    this.selected = body.handle
    if (body.role === 'test' || body.role === 'focus') this.castTarget = handle.id
    this.arena.select(handle)
    this.update()
  }
  resetCamera() { this.arena.resetCamera() }
  suspendView() { this.arena.suspend() }
  private reportFinish() {
    if (this.vm.status === 'trapped') {
      const error = this.vm.inspect().trap!
      this.record('error', error.code + ' · ' + error.message, error.nodeId)
      this.arena.sync(this.world.frame)
      this.showFault = true
      this.needsHighlight = true
      this.paused = this.preview = false
    } else if (this.vm.status === 'completed') {
      const state = this.vm.inspect()
      const stats = this.world.frame.magic
      if (stats && (stats.chargedMana || stats.totalDamage)) {
        this.record('world', '动量与伤害 · 注能 ' + stats.chargedMana + ' MP · 爆炸 ' + stats.explosions +
          ' 次 · 总伤害 ' + magicReading(stats.totalDamage))
      }
      this.record('vm', '执行完成 · ' + state.instructions.toLocaleString('en-US') + ' 条指令 · 消耗 ' + (this.vm.budget.mana - state.mana) + ' MP')
      this.paused = this.preview = false
    }
  }
  private advance(single: boolean) {
    const wasRunning = this.vm.status === 'running'
    if (wasRunning) {
      const events = this.world.frame.collisions
      if (single) {
        const finishedTick = this.vm.step(events)
        if (!finishedTick && this.vm.status === 'running') return
      } else this.vm.tick(events)
      if (this.vm.status === 'trapped') { this.reportFinish(); return }
    }
    const frame = this.world.step()
    this.arena.sync(frame)
    if (wasRunning) {
      let summons = 0
      for (const body of frame.bodies) if (body.role === 'summoned') summons++
      this.peakEntities = Math.max(this.peakEntities, summons)
      if (frame.collisions.length) {
        const additions = frame.collisions.map(event => ({ tick: frame.tick, event }))
        this.recent = [...additions, ...this.recent].slice(0, 64)
      }
      if (frame.droppedCollisions) {
        if (!this.dropped) this.record('world', '碰撞队列超过上限，本步忽略 ' + frame.droppedCollisions + ' 条事件。')
        this.dropped += frame.droppedCollisions
      }
      this.reportFinish()
    }
    if (this.trial && !this.trial.progress.complete && (wasRunning || this.vm.status === 'completed')) {
      const snapshot = this.vm.inspect()
      this.trial.observe(frame, { mana: this.vm.budget.mana - snapshot.mana, gas: this.vm.budget.gas - snapshot.gas })
      if (this.trial.progress.complete) this.record('trial', this.trial.challenge.name + ' · 试炼完成！')
    }
  }

  // Never run unbounded catch-up work after the browser throttles a background tab.
  animate(dt: number) {
    const delta = Math.max(0, Math.min(.125, dt))
    if (this.vm && !this.paused && this.vm.status !== 'trapped') {
      this.time += delta
      while (this.time >= period) {
        this.time -= period
        this.advance(false)
        if (this.showFault) break
      }
    }
    this.elapsed += dt
    this.frames++
    if (this.elapsed >= .9) {
      this.fps = Math.round(this.frames / this.elapsed)
      this.elapsed = this.frames = 0
    }
    this.sincePublish += delta
    if (this.sincePublish >= .09 || (this.showFault && this.needsHighlight)) this.update()
    this.arena.render(delta)
  }

  private update() {
    if (!this.vm) return
    this.sincePublish = 0
    const runtime = this.vm.inspect()
    const phase = this.preview ? 'preview' : this.paused ? 'paused' : runtime.status
    const traces = this.vm.trace
    const last = traces.at(-1)
    if (this.needsHighlight || last !== this.lastTrace) {
      this.sentTraces = traces.slice(-160)
      this.lastTrace = last
      this.lighted = runtime.status === 'stopped' ? [] :
        this.sentTraces.filter(t => t.tick >= runtime.tick - 3).slice(-36)
      const trapped = runtime.trap?.nodeId
      const ids = trapped ? [trapped] : Array.from(new Set(this.lighted.map(t => t.nodeId)))
      this.arena.highlight(ids, this.showFault)
      this.needsHighlight = false
    } else if (!this.paused && !this.showFault && this.lighted.length && this.world.frame.tick > (last?.tick ?? 0) + 5) {
      this.lighted = []
      this.arena.highlight([], false)
    }
    const frame = this.world.frame
    const selected = frame.bodies.find(b => b.handle.id === this.selected?.id)
      ?? frame.bodies.find(b => b.handle.id === this.castTarget)!
    if (selected.handle.id !== this.selected?.id) {
      this.selected = selected.handle
      this.arena.select(selected.handle)
    }
    this.publish({
      phase, runtime, budget: this.vm.budget, frame, selected, target: this.castTarget, peakEntities: this.peakEntities,
      traces: this.sentTraces, active: this.lighted, logs: this.logs, events: this.recent, fps: this.fps,
      progress: this.trial?.progress, challenge: this.trial?.challenge,
    })
  }
  dispose() {
    this.vm?.stop()
    this.world.dispose()
    this.arena.dispose()
  }
}
