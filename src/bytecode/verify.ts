import {
  BODY_KINDS, FIELD_TYPES, OPS, SCALARS, arrayType, binaryResult, builtinFor, elementType, unaryResult,
  type Diagnostic, type SourceSpan, type ValueType,
} from '../contracts'
import type { Bytecode, FunctionCode, Instruction } from './index'

const valueTypes = new Set<ValueType>(['Void', ...SCALARS, ...SCALARS.map(arrayType)])
const indexIn = (x: number, limit: number) => Number.isSafeInteger(x) && x >= 0 && x < limit
const label = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 1024 && !/[\r\n]/.test(s)
const programFields = new Set(['version', 'entry', 'mana', 'functions', 'instructions'])
const functionFields = new Set(['id', 'name', 'kind', 'entry', 'blocks', 'result', 'slots', 'paramCount', 'registers'])
const instructionFields = new Set(['op', 'type', 'dst', 'args', 'slot', 'literal', 'name', 'callee', 'targets', 'nodeId', 'span'])
const slotFields = new Set(['name', 'type'])
const spanFields = new Set(['start', 'end', 'line', 'column', 'endLine', 'endColumn'])

// The executable image must be plain data. Prototypes, getters or hidden properties
// could otherwise make the editor's object differ from the VM's structured clone.
function plain(value: unknown, fields: Set<string>) {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  for (const key of Object.getOwnPropertyNames(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key)!
    if (!fields.has(key) || !desc.enumerable || !Object.hasOwn(desc, 'value')) return false
  }
  return true
}

const validSpan = (s: SourceSpan) => plain(s, spanFields) && [s.start, s.end, s.line, s.column, s.endLine, s.endColumn]
  .every(n => Number.isSafeInteger(n) && n >= 0) && s.start <= s.end && s.line > 0 &&
  s.column > 0 && s.endColumn > 0 && (s.line < s.endLine || (s.line === s.endLine && s.column <= s.endColumn))

function checkLiteral(ins: Instruction) {
  const v = ins.literal
  switch (ins.type) {
    case 'Int': return typeof v === 'string' && v.length <= 20_001 && /^(?:0|-?[1-9]\d*)$/.test(v)
    case 'Float': return typeof v === 'number' && Number.isFinite(v)
    case 'Bool': return typeof v === 'boolean'
    case 'BodyKind': return BODY_KINDS.some(k => k === v)
    default: return false
  }
}

function resultOf(code: Bytecode, fn: FunctionCode, ins: Instruction, args: ValueType[]): ValueType | undefined {
  const [a, b, c] = args
  const count = args.length
  switch (ins.op) {
    case 'CONST':
      return count === 0 && checkLiteral(ins) ? ins.type : undefined
    case 'LOAD':
    case 'STORE': {
      const slot = fn.slots[ins.slot!]
      if (ins.op === 'LOAD') return count === 0 ? slot.type : undefined
      return count === 1 && a === slot.type ? 'Void' : undefined
    }
    case 'ARRAY': {
      const element = elementType(ins.type)
      return element && args.every(t => t === element) ? ins.type : undefined
    }
    case 'GET': return count === 2 && b === 'Int' ? elementType(a) : undefined
    case 'SET': return count === 3 && b === 'Int' && c === elementType(a) ? 'Void' : undefined
    case 'LEN': return count === 1 && elementType(a) ? 'Int' : undefined
    case 'PUSH': return count === 2 && b === elementType(a) ? 'Void' : undefined
    case 'FIELD': {
      const fields = FIELD_TYPES[a]
      return count === 1 && fields && Object.hasOwn(fields, ins.name!) ? fields[ins.name!] : undefined
    }
    case 'BUILTIN':
    case 'HOST': {
      const s = builtinFor(ins.name!, args)
      return s?.kind === (ins.op === 'HOST' ? 'host' : 'builtin') ? s.result : undefined
    }
    case 'CALL':
    case 'FORK':
    case 'SUBSCRIBE': {
      const target = code.functions[ins.callee!]
      const kind = ins.op === 'CALL' ? 'function' : ins.op === 'FORK' ? 'parallel' : 'event'
      if (target.kind !== kind || target.paramCount !== count) return
      const match = args.every((t, i) => kind === 'event' && i === 0 ? t === 'Entity' : t === target.slots[i].type)
      return match ? target.result : undefined
    }
    case 'WAIT': return count === 1 && a === 'Int' ? 'Void' : undefined
    case 'UNSUBSCRIBE': return count === 1 && a === 'Entity' ? 'Void' : undefined
    case 'JOIN':
    case 'JUMP': return count === 0 ? 'Void' : undefined
    case 'BRANCH': return count === 1 && a === 'Bool' ? 'Void' : undefined
    case 'RET': return (fn.result === 'Void' ? count === 0 : count === 1 && a === fn.result) ? 'Void' : undefined
    default:
      if (count === 1) return unaryResult(ins.op, a)
      if (count === 2) return binaryResult(ins.op, a, b)
  }
}

interface Issue extends Diagnostic { pc?: number }

// Forward dataflow. A set bit means at least one path reached this block without writing
// the slot. STORE kills that bit. Loop headers are revisited only when new bits arrive.
function uninitializedRead(fn: FunctionCode, code: Bytecode, end: number): number | undefined {
  if (fn.paramCount === fn.slots.length) return
  const unset = new Uint32Array(Math.ceil(fn.slots.length / 32))
  for (let i = fn.paramCount; i < fn.slots.length; i++) unset[i >>> 5] |= 1 << (i & 31)
  const incoming = new Map([[fn.entry, unset]])
  const pending = new Set([fn.entry])
  const ends = new Map(fn.blocks.map((p, i) => [p, fn.blocks[i + 1] ?? end]))
  for (const start of pending) {
    pending.delete(start)
    const state = incoming.get(start)!.slice()
    const next = ends.get(start)!
    for (let pc = start; pc < next; pc++) {
      const { op, slot } = code.instructions[pc]
      if (slot === undefined) continue
      const mask = 1 << (slot & 31)
      if (op === 'LOAD' && (state[slot >>> 5] & mask)) return pc
      if (op === 'STORE') state[slot >>> 5] &= ~mask
    }
    for (const target of code.instructions[next - 1].targets ?? []) {
      const prev = incoming.get(target)
      if (!prev) {
        incoming.set(target, state.slice())
        pending.add(target)
      } else {
        for (let i = 0; i < state.length; i++) {
          if (state[i] & ~prev[i]) {
            prev[i] |= state[i]
            pending.add(target)
          }
        }
      }
    }
  }
}

// Fail fast on the first malformed structure. Never interpret or dereference an
// operand before checking the index and its owning table.
function validate(code: Bytecode): Issue | undefined {
  const fail = (message: string, pc?: number): Issue => {
    const ins = pc === undefined ? undefined : code.instructions[pc]
    return {
      severity: 'error', code: 'INVALID_BYTECODE', message, pc,
      nodeId: ins && label(ins.nodeId) ? ins.nodeId : undefined,
      span: ins?.span && validSpan(ins.span) ? ins.span : undefined,
    }
  }
  if (!plain(code, programFields) || code.version !== 1 || !Array.isArray(code.functions) || !Array.isArray(code.instructions) ||
    !indexIn(code.entry, code.functions.length) || code.functions.length > 1024 ||
    !code.instructions.length || code.instructions.length > 65_536 ||
    !Number.isSafeInteger(code.mana) || code.mana <= 0) {
    return fail('字节码版本、入口、程序大小或法力声明无效。')
  }
  const { functions, instructions } = code
  const ids = new Set<string>()
  let previous = -1
  let blockCount = 0
  for (const [i, fn] of functions.entries()) {
    if (!plain(fn, functionFields) || !label(fn.id) || ids.has(fn.id) || !label(fn.name) ||
      !['spell', 'function', 'parallel', 'event'].includes(fn.kind) || (fn.kind === 'spell') !== (i === code.entry) ||
      !valueTypes.has(fn.result) || (fn.kind !== 'function' && fn.result !== 'Void') ||
      !Array.isArray(fn.slots) || fn.slots.length > 4096 || !indexIn(fn.paramCount, fn.slots.length + 1) ||
      !Array.isArray(fn.blocks) || !fn.blocks.length || !indexIn(fn.registers, instructions.length + 1)) {
      return fail('函数签名或存储布局无效。')
    }
    ids.add(fn.id)
    for (const slot of fn.slots) {
      if (!plain(slot, slotFields) || !label(slot.name) || !valueTypes.has(slot.type) || slot.type === 'Void') return fail('局部变量定义无效。')
    }
    if ((fn.kind === 'spell' && (fn.paramCount > 1 || (fn.paramCount && fn.slots[0].type !== 'Entity'))) ||
      (fn.kind === 'event' && (!fn.paramCount || fn.slots[0].type !== 'CollisionEvent'))) {
      return fail('法术或事件回调的参数无效。')
    }
    blockCount += fn.blocks.length
    if (blockCount > 16_384 || (!i && fn.blocks[0] !== 0) || !fn.blocks.includes(fn.entry)) {
      return fail('基本块目录或函数入口无效。')
    }
    for (const pc of fn.blocks) {
      if (!indexIn(pc, instructions.length) || pc <= previous) return fail('基本块地址越界、重复或乱序。')
      previous = pc
    }
  }
  const nodeIds = new Set<string>()
  let operands = 0
  for (const [i, fn] of functions.entries()) {
    const starts = new Set(fn.blocks)
    const end = functions[i + 1]?.blocks[0] ?? instructions.length
    let maxRegisters = 0
    for (const [j, start] of fn.blocks.entries()) {
      const regs: ValueType[] = []
      const next = fn.blocks[j + 1] ?? end
      for (let pc = start; pc < next; pc++) {
        const ins = instructions[pc]
        if (!plain(ins, instructionFields) || !OPS.includes(ins.op) || !valueTypes.has(ins.type) || !label(ins.nodeId) ||
          nodeIds.has(ins.nodeId) || (ins.span !== undefined && !validSpan(ins.span)) ||
          !Array.isArray(ins.args) || ins.args.length > 4096 || (operands += ins.args.length) > 262_144) {
          return fail('未知指令，或节点、源位置、操作数列表无效。', pc)
        }
        nodeIds.add(ins.nodeId)
        const op = ins.op
        const branches = op === 'JUMP' ? 1 : op === 'BRANCH' ? 2 : 0
        if ((op === 'RET' || branches > 0) !== (pc === next - 1)) return fail('基本块必须且仅能以跳转、分支或返回结尾。', pc)
        if (branches) {
          if (!Array.isArray(ins.targets) || ins.targets.length !== branches) return fail('跳转目标数量无效。', pc)
          for (const t of ins.targets) if (!starts.has(t)) return fail('跳转必须指向同一函数内的基本块起点。', pc)
        } else if (ins.targets !== undefined) return fail('该指令不能附带跳转目标。', pc)
        const hasSlot = op === 'LOAD' || op === 'STORE'
        const hasName = op === 'BUILTIN' || op === 'HOST' || op === 'FIELD'
        const hasCallee = op === 'CALL' || op === 'FORK' || op === 'SUBSCRIBE'
        if ((op === 'CONST') !== (ins.literal !== undefined) ||
          (hasSlot ? !indexIn(ins.slot!, fn.slots.length) : ins.slot !== undefined) ||
          (hasName ? !label(ins.name!) : ins.name !== undefined) ||
          (hasCallee ? !indexIn(ins.callee!, functions.length) : ins.callee !== undefined)) {
          return fail('指令立即数、槽位、名称或函数索引无效。', pc)
        }
        const types: ValueType[] = []
        for (const r of ins.args) {
          if (!indexIn(r, regs.length)) return fail('读取了未定义的寄存器。', pc)
          types.push(regs[r])
        }
        if (resultOf(code, fn, ins, types) !== ins.type) return fail(op + ' 的操作数、结果类型或调用签名不匹配。', pc)
        if (ins.type === 'Void' ? ins.dst !== undefined : ins.dst !== regs.length || regs.length >= fn.registers) {
          return fail('目标寄存器越界或重复写入。', pc)
        }
        if (ins.type !== 'Void') regs.push(ins.type)
      }
      maxRegisters = Math.max(maxRegisters, regs.length)
    }
    if (maxRegisters !== fn.registers) return fail('函数寄存器数量与指令不符。', fn.entry)
    const fault = uninitializedRead(fn, code, end)
    if (fault !== undefined) return fail('存在读取未初始化局部变量的路径。', fault)
  }
}

export function verify(code: Bytecode): Issue[] {
  try {
    const issue = validate(code)
    return issue ? [issue] : []
  } catch {
    return [{ severity: 'error', code: 'INVALID_BYTECODE', message: '字节码包含无法读取的数据。' }]
  }
}
