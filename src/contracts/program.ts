import type { Literal, ValueType } from './values'

// Offsets are zero-based UTF-16, end exclusive. Lines and columns are one-based.
export interface SourceSpan {
  start: number
  end: number
  line: number
  column: number
  endLine: number
  endColumn: number
}
export interface Diagnostic {
  severity: 'error' | 'warning'
  code: string
  message: string
  span?: SourceSpan
  nodeId?: string
}
export interface SymbolInfo {
  name: string
  kind: 'variable' | 'parameter' | 'function' | 'spell'
  type: ValueType
  definition: SourceSpan
  uses: SourceSpan[]
  scope: SourceSpan
  signature?: string
}

export const OPS = [
  'CONST', 'LOAD', 'STORE', 'NEG', 'NOT', 'ADD', 'SUB', 'MUL', 'DIV', 'MOD',
  'EQ', 'NE', 'LT', 'LE', 'GT', 'GE', 'AND', 'OR',
  'ARRAY', 'GET', 'SET', 'LEN', 'PUSH', 'FIELD',
  'BUILTIN', 'HOST', 'CALL', 'FORK', 'JOIN', 'WAIT', 'SUBSCRIBE', 'UNSUBSCRIBE',
  'JUMP', 'BRANCH', 'RET',
] as const
export type Opcode = typeof OPS[number]
export interface IRNode {
  id: string // unique throughout the program. Non-Void nodes define a value named by id.
  op: Opcode
  type: ValueType
  args: string[] // ids of earlier non-Void nodes in this block, in operand order
  literal?: Literal // CONST
  slot?: number // LOAD or STORE; index in the current function's slots
  name?: string // BUILTIN / HOST / FIELD name or CALL / FORK / SUBSCRIBE function id
  targets?: string[] // JUMP: single block id. BRANCH: [true block, false block]
  span?: SourceSpan
}
export interface IRBlock {
  id: string // globally unique
  scope: string
  nodes: IRNode[] // exactly one terminator, at the end: JUMP, BRANCH or RET
}
export interface IRScope {
  id: string
  kind: 'spell' | 'function' | 'loop' | 'branch' | 'parallel' | 'event' | 'block'
  parent?: string
  name: string
}
export interface LocalSlot { name: string; type: ValueType }
export interface IRFunction {
  id: string
  name: string
  kind: 'spell' | 'function' | 'parallel' | 'event'
  scope: string
  result: ValueType
  slots: LocalSlot[] // params are slots [0..paramCount), then locals
  paramCount: number
  entry: string // block id
  blocks: IRBlock[]
}
export interface ProgramIR {
  version: 1
  entry: string // spell function id
  mana: number // mana_limit is a declaration, not an instruction
  functions: IRFunction[]
  scopes: IRScope[]
}
export interface CompileResult {
  ir?: ProgramIR
  diagnostics: Diagnostic[]
  symbols: SymbolInfo[]
}

// FORK calls a parallel function with copies of args. JOIN waits for the current
// task's direct children. SUBSCRIBE args = [entity, ...copies of captures], its
// event function gets [CollisionEvent, ...captures]. UNSUBSCRIBE takes entity.
// SET(array,index,value), PUSH(array,value), STORE(value), WAIT(ticks) are Void.
// GET(array,index), LEN(array), ARRAY(...items), FIELD(value) return values.
// RET has zero or one arg. The spell takes zero args or one Entity and returns Void.
