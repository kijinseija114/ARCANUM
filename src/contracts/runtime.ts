import type { Opcode, SourceSpan } from './program'
import type { Value, EntityHandle } from './values'
import type { VMEvent } from './world'

export interface ResourceBudget {
  mana: number
  gas: number
  perTick: number
  heap: number
  tasks: number
  entities: number
  events: number
  lifetime: number
  depth: number
  intBits: number
}
export const DEFAULT_BUDGET: ResourceBudget = {
  mana: 32768, gas: 1_000_000, perTick: 20_000, heap: 4 * 1024 * 1024,
  tasks: 256, entities: 512, events: 256, lifetime: 1800, depth: 96, intBits: 4096,
}
export interface ExecutionTrace {
  tick: number
  task: number
  pc: number
  op: Opcode
  nodeId: string
  span?: SourceSpan
  gas: number // cost of this instruction
  mana: number // cost of this instruction
  value?: string // bounded display repr, never a mutable reference
}
export interface NodeProfile {
  calls: number
  mana: number
  gas: number
  last: ExecutionTrace
}
export interface RuntimeTrap {
  code: string
  message: string
  nodeId?: string
  pc?: number
  task?: number
  span?: SourceSpan
}
export interface TaskSnapshot {
  id: number
  name: string
  state: string
  pc: number
  depth: number
  wakeTick?: number
}
export interface TaskDetail extends TaskSnapshot {
  registers: (Value | undefined)[]
  locals: (Value | undefined)[]
}
export interface RuntimeSnapshot {
  status: 'ready' | 'running' | 'completed' | 'stopped' | 'trapped'
  tick: number
  mana: number // remaining
  gas: number // remaining
  heap: number // bytes in use
  entities: number
  subscriptions: number
  tasks: TaskSnapshot[]
  events: VMEvent[]
  trap?: RuntimeTrap
  instructions: number // total executed
}
export interface VirtualMachine {
  readonly budget: ResourceBudget
  readonly status: RuntimeSnapshot['status']
  readonly trace: readonly ExecutionTrace[] // bounded most recent instructions
  start(target?: EntityHandle): void
  tick(events?: readonly VMEvent[]): void
  // Debugger: executes a single instruction, or advances one empty waiting tick.
  // true when the current logical tick has closed and physics must step.
  step(events?: readonly VMEvent[]): boolean
  inspect(): RuntimeSnapshot
  profile(nodeId: string): NodeProfile | undefined
  task(id: number): TaskDetail | undefined
  stop(): void
}
