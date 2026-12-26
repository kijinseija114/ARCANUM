import {
  elementType, sameEntity, type ArrayValue, type EntityHandle, type ExecutionTrace, type HostAPI,
  type ResourceBudget, type RuntimeSnapshot, type RuntimeTrap, type ScalarValue, type TaskDetail, type NodeProfile,
  type Value, type VirtualMachine, type VMEvent,
} from '../contracts'
import { verify, type Bytecode, type FunctionCode, type Instruction } from '../bytecode'
import { Frame, Task } from './frame'
import { Heap, capture, captureCost } from './heap'
import { assertAlive, invoke, liveCount, quoteMana } from './host'
import { Meter, budgetFor, frameCost } from './meter'
import { Fault, arithmetic, builtin, checkNumber, copyEvent, copyHandle, formatValue, readInt } from './value'

export { formatValue } from './value'

const TRACE_LIMIT = 1024
const TASK_BYTES = 64
const EVENT_BYTES = 96
const subscriptionBytes = (args: Value[]) => 48 + 8 * args.length

interface Site { pc: number; task: number }
interface Subscription {
  entity: EntityHandle
  fn: FunctionCode
  args: Value[]
  site: Site
}

function arrayIndex(array: ArrayValue, index: Value) {
  const n = Number(index)
  if (!Number.isSafeInteger(n) || n < 0 || n >= array.items.length) throw new Fault('ARRAY_BOUNDS', '数组索引越界。')
  return n
}

class Machine implements VirtualMachine {
  readonly budget: ResourceBudget
  status: RuntimeSnapshot['status'] = 'ready'
  private code: Bytecode
  private invalid?: RuntimeTrap
  private heap: Heap
  private meter: Meter
  private tasks = new Map<number, Task>()
  private queue: Task[] = []
  private nextId = 1
  private subscriptions: Subscription[] = []
  private events: VMEvent[] = []
  private history: ExecutionTrace[] = []
  // Each verified node contributes at most one entry, independent of the number of loop iterations.
  private profiles = new Map<string, NodeProfile>()
  private head = 0
  private clock = 0
  private instructions = 0
  private inTick = false
  private quota = 0
  private site?: Site
  private summonSite?: Site
  private trap?: RuntimeTrap

  constructor(code: Bytecode, private host: HostAPI, budget: Partial<ResourceBudget>) {
    this.code = code
    const error = verify(code)[0]
    if (error) {
      this.invalid = { code: error.code, message: error.message, pc: error.pc, span: error.span, nodeId: error.nodeId }
    } else {
      try {
        // The editor can replace or mutate its copy while execution is paused.
        this.code = structuredClone(code)
      } catch {
        this.invalid = { code: 'INVALID_BYTECODE', message: '无法载入字节码。' }
      }
    }
    this.budget = budgetFor(this.invalid ? 0 : code.mana, budget)
    this.heap = new Heap(this.budget.heap)
    this.meter = new Meter(this.budget)
  }

  get trace(): readonly ExecutionTrace[] {
    return this.head ? this.history.slice(this.head).concat(this.history.slice(0, this.head)) : this.history
  }

  profile(nodeId: string) {
    const profile = this.profiles.get(nodeId)
    return profile && structuredClone(profile)
  }

  start(target?: EntityHandle) {
    if (this.status === 'running') this.stop()
    this.status = 'running'
    this.trap = this.site = this.summonSite = undefined
    this.history = []
    this.profiles.clear()
    this.head = this.clock = this.instructions = 0
    this.nextId = 1
    this.meter = new Meter(this.budget)
    if (this.invalid) {
      this.trap = this.invalid
      this.end('trapped')
      return
    }
    try {
      const entry = this.code.functions[this.code.entry]
      this.site = { pc: entry.entry, task: this.nextId }
      if (entry.paramCount) assertAlive(this.host, target)
      this.spawn(entry, entry.paramCount ? [copyHandle(target!)] : [])
    } catch (error) { this.fail(error) }
  }

  tick(events: readonly VMEvent[] = []) { this.advance(events, false) }
  step(events: readonly VMEvent[] = []) { return this.advance(events, true) }
  stop() {
    if (this.status === 'running' || this.status === 'ready') this.end('stopped')
  }

  inspect(): RuntimeSnapshot {
    return {
      status: this.status, tick: this.clock, instructions: this.instructions,
      gas: this.meter.gas, mana: this.meter.mana, heap: this.heap.used,
      entities: this.status === 'running' ? this.host.entityCount : 0, subscriptions: this.subscriptions.length,
      tasks: Array.from(this.tasks.values(), t => t.describe()), events: this.events.map(copyEvent),
      trap: this.trap ? structuredClone(this.trap) : undefined,
    }
  }

  task(id: number): TaskDetail | undefined {
    const t = this.tasks.get(id)
    if (!t) return
    return structuredClone({ ...t.describe(), registers: t.frame.regs, locals: t.frame.locals })
  }

  private fail(error: unknown) {
    const ins = this.site && this.code.instructions[this.site.pc]
    this.trap = {
      code: error instanceof Fault ? error.code : 'HOST_ERROR',
      message: error instanceof Error ? error.message : String(error),
      ...this.site, span: ins?.span, nodeId: ins?.nodeId,
    }
    this.end('trapped')
  }

  private end(status: 'completed' | 'stopped' | 'trapped') {
    this.status = status
    this.inTick = false
    this.tasks.clear()
    this.queue = []
    this.subscriptions = []
    this.events = []
    this.heap = new Heap(this.budget.heap)
    try {
      if (status === 'completed' && this.host.finishCast) this.host.finishCast()
      else this.host.clearCast()
    } catch (error) {
      if (status !== 'trapped') {
        this.status = 'trapped'
        this.trap = { code: 'HOST_ERROR', message: String(error), ...this.site }
        if (status === 'completed' && this.host.finishCast) {
          try { this.host.clearCast() } catch { /* retain the original host failure */ }
        }
      }
    }
  }

  private spawn(fn: FunctionCode, args: Value[], parent?: Task) {
    if (this.tasks.size >= this.budget.tasks) throw new Fault('TASK_LIMIT', '并发任务数量超限。')
    if (this.budget.depth < 1) throw new Fault('DEPTH_LIMIT', '调用栈深度超限。')
    this.heap.reserve(TASK_BYTES)
    const task = new Task(this.nextId++, new Frame(this.heap, fn, args), parent?.id)
    if (parent) parent.children++
    this.tasks.set(task.id, task)
    this.queue.push(task)
  }

  private returnFrom(task: Task, result: Value) {
    const frame = task.stack.pop()!
    frame.close()
    if (task.stack.length) {
      if (frame.returnReg !== undefined) task.frame.define(frame.returnReg, result)
      return
    }
    this.tasks.delete(task.id)
    this.heap.reserve(-TASK_BYTES)
    const parent = task.parent && this.tasks.get(task.parent)
    if (parent && --parent.children === 0 && parent.state === 'joining') {
      parent.state = 'runnable'
      this.queue.push(parent)
    }
  }

  private subscribe(fn: FunctionCode, args: Value[]) {
    const entity = args[0] as EntityHandle
    assertAlive(this.host, entity)
    if (this.subscriptions.length >= this.budget.events) throw new Fault('EVENT_LIMIT', '事件订阅数量超限。')
    const saved = capture(args)
    this.heap.reserve(subscriptionBytes(saved))
    for (const v of saved) this.heap.retain(v)
    this.subscriptions.push({ entity, fn, args: saved, site: this.site! })
  }

  private prune(entity?: EntityHandle) {
    this.subscriptions = this.subscriptions.filter(s => {
      if (entity ? !sameEntity(s.entity, entity) : this.host.isAlive(s.entity)) return true
      for (const v of s.args) this.heap.release(v)
      this.heap.reserve(-subscriptionBytes(s.args))
      return false
    })
  }

  // Collision input belongs to the previous physics step. Registering a handler
  // later in this tick cannot retroactively intercept that input.
  private begin(events: readonly VMEvent[]) {
    if (this.clock >= this.budget.lifetime) throw new Fault('LIFETIME_LIMIT', '施法持续时间已达上限。')
    this.clock++
    this.quota = this.budget.perTick
    this.inTick = true
    if (!this.quota) throw new Fault('TICK_LIMIT', '每步指令配额为零。')
    const controllers = this.host.upkeepMana?.() ?? 0
    if (!Number.isSafeInteger(controllers) || controllers < 0) throw new Fault('HOST_RESULT', '宿主返回了无效的维持费。')
    const upkeep = liveCount(this.host, this.budget.entities) + controllers
    if (upkeep > this.meter.mana && this.summonSite) this.site = this.summonSite
    this.meter.pay(0, upkeep)
    this.prune()
    for (const task of this.tasks.values()) {
      if (task.state === 'waiting' && task.wakeTick! <= this.clock) {
        task.wakeTick = undefined
        task.state = 'runnable'
        this.queue.push(task)
      }
    }
    if (events.length > this.budget.events) {
      this.site = this.subscriptions[0]?.site ?? this.site
      throw new Fault('EVENT_LIMIT', '物理事件队列已满。')
    }
    this.heap.reserve((events.length - this.events.length) * EVENT_BYTES)
    this.events = events.map(copyEvent)
    let count = 0
    for (const event of this.events) {
      for (const s of this.subscriptions) {
        if (!sameEntity(s.entity, event.entity)) continue
        this.site = s.site
        if (++count > this.budget.events) throw new Fault('EVENT_LIMIT', '单步回调数量超限。')
        this.meter.pay(1 + frameCost(s.fn) + captureCost(s.args))
        const args = capture(s.args)
        args[0] = event
        this.spawn(s.fn, args)
      }
    }
  }

  private advance(events: readonly VMEvent[], single: boolean) {
    if (this.status !== 'running') return false
    try {
      if (!this.inTick) this.begin(events)
      while (this.queue.length && this.quota > 0) {
        const task = this.queue.shift()!
        this.execute(task)
        this.quota--
        if (task.stack.length && task.state === 'runnable') this.queue.push(task)
        if (single) break
      }
      if (this.queue.length && this.quota > 0) return false
      this.inTick = false
      if (!this.tasks.size && !this.subscriptions.length && liveCount(this.host, this.budget.entities) === 0) {
        this.end('completed')
      }
      return true
    } catch (error) {
      this.fail(error)
      return false
    }
  }

  private execute(task: Task) {
    const frame = task.frame
    const pc = frame.pc++
    const ins = this.code.instructions[pc]
    this.site = { pc, task: task.id }
    const args = ins.args.map(i => frame.regs[i])
    const fn = ins.callee === undefined ? undefined : this.code.functions[ins.callee]
    const { gas, mana } = this.meter
    const quotedMana = ins.op === 'HOST' ? quoteMana(this.host, ins, args) : undefined
    this.meter.instruction(ins, args, fn, quotedMana)
    this.instructions++
    let value: Value | undefined
    try {
      value = this.perform(task, frame, ins, args, fn)
      if (value !== undefined) {
        checkNumber(value, this.budget.intBits)
        frame.define(ins.dst!, value)
      }
    } finally {
      const record: ExecutionTrace = {
        tick: this.clock, task: task.id, pc, op: ins.op, nodeId: ins.nodeId, span: ins.span,
        gas: gas - this.meter.gas, mana: mana - this.meter.mana,
      }
      if (value !== undefined) record.value = formatValue(value)
      else if (ins.op === 'STORE' || (ins.op === 'RET' && args.length)) record.value = formatValue(args[0])
      const profile = this.profiles.get(ins.nodeId)
      if (profile) {
        profile.calls++
        profile.gas += record.gas
        profile.mana += record.mana
        profile.last = record
      } else {
        this.profiles.set(ins.nodeId, { calls: 1, mana: record.mana, gas: record.gas, last: record })
      }
      if (this.history.length < TRACE_LIMIT) this.history.push(record)
      else {
        this.history[this.head] = record
        this.head = (this.head + 1) % TRACE_LIMIT
      }
    }
  }

  private perform(task: Task, frame: Frame, ins: Instruction, args: Value[], fn?: FunctionCode): Value | undefined {
    const [a, b, c] = args
    switch (ins.op) {
      case 'CONST':
        return ins.type === 'Int' ? readInt(ins.literal as string, this.budget.intBits) : ins.literal as Value
      case 'LOAD': return frame.locals[ins.slot!]!
      case 'STORE': frame.store(ins.slot!, a); return
      case 'ARRAY': return { kind: 'Array', element: elementType(ins.type)!, items: args as ScalarValue[] }
      case 'LEN': return BigInt((a as ArrayValue).items.length)
      case 'GET': return (a as ArrayValue).items[arrayIndex(a as ArrayValue, b)]
      case 'SET': this.heap.write(a as ArrayValue, c as ScalarValue, arrayIndex(a as ArrayValue, b)); return
      case 'PUSH': this.heap.write(a as ArrayValue, b as ScalarValue); return
      case 'FIELD': return (a as unknown as Record<string, Value>)[ins.name!]
      case 'BUILTIN': return builtin(ins.name!, args, this.clock, this.meter.mana)
      case 'HOST': {
        const result = invoke(this.host, ins, args, this.meter, this.budget.entities)
        if (ins.name === 'summon') this.summonSite = this.site
        if (ins.name === 'destroy') this.prune(a as EntityHandle)
        return result
      }
      case 'CALL':
        if (task.stack.length >= this.budget.depth) throw new Fault('DEPTH_LIMIT', '调用栈深度超限。')
        task.stack.push(new Frame(this.heap, fn!, args, ins.dst))
        return
      case 'FORK': this.spawn(fn!, capture(args), task); return
      case 'JOIN':
        if (task.children) task.state = 'joining'
        return
      case 'WAIT':
        if ((a as bigint) < 0n) throw new Fault('WAIT_RANGE', '等待时长不能为负数。')
        task.wakeTick = Math.min(Number.MAX_SAFE_INTEGER, this.clock + Math.max(1, Number(a)))
        task.state = 'waiting'
        return
      case 'SUBSCRIBE': this.subscribe(fn!, args); return
      case 'UNSUBSCRIBE':
        assertAlive(this.host, a)
        this.prune(a as EntityHandle)
        return
      case 'JUMP': frame.jump(ins.targets![0]); return
      case 'BRANCH': frame.jump(ins.targets![a ? 0 : 1]); return
      case 'RET': this.returnFrom(task, a); return
      default: return arithmetic(ins.op, a, b)
    }
  }
}

export function createVM(code: Bytecode, host: HostAPI, budget: Partial<ResourceBudget> = {}): VirtualMachine {
  return new Machine(code, host, budget)
}
