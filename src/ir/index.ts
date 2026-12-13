import {
  FIELD_TYPES, binaryResult, builtinFor, elementType, unaryResult,
  type Diagnostic, type IRFunction, type IRNode, type ProgramIR, type ValueType,
} from '../contracts'
import { LIMIT, ProgramError, atNode, check, declarations, instruction, list, terminator, validId } from './checks'

function resultOf(n: IRNode, args: ValueType[], fn: IRFunction, functions: Map<string, IRFunction>): ValueType | undefined {
  const count = args.length
  const [a, b, c] = args
  switch (n.op) {
    case 'CONST': return count === 0 ? n.type : undefined
    case 'LOAD':
    case 'STORE': {
      const slot = n.slot!
      check(Number.isInteger(slot) && slot >= 0 && slot < fn.slots.length, '引用的槽位不存在。', 'E_SLOT')
      const type = fn.slots[slot].type
      if (n.op === 'LOAD') return count === 0 ? type : undefined
      return count === 1 && a === type ? 'Void' : undefined
    }
    case 'ARRAY': {
      const item = elementType(n.type)
      return item && args.every(t => t === item) ? n.type : undefined
    }
    case 'GET': return count === 2 && b === 'Int' ? elementType(a) : undefined
    case 'SET': return count === 3 && b === 'Int' && elementType(a) === c ? 'Void' : undefined
    case 'LEN': return count === 1 && elementType(a) ? 'Int' : undefined
    case 'PUSH': return count === 2 && elementType(a) === b ? 'Void' : undefined
    case 'FIELD': {
      const fields = FIELD_TYPES[a]
      return count === 1 && fields && Object.hasOwn(fields, n.name!) ? fields[n.name!] : undefined
    }
    case 'BUILTIN':
    case 'HOST': {
      const sig = builtinFor(n.name!, args)
      return sig && sig.kind === (n.op === 'HOST' ? 'host' : 'builtin') ? sig.result : undefined
    }
    case 'CALL':
    case 'FORK':
    case 'SUBSCRIBE': {
      const callee = functions.get(n.name!)
      const kind = n.op === 'CALL' ? 'function' : n.op === 'FORK' ? 'parallel' : 'event'
      check(callee?.kind === kind, '调用目标不存在或函数种类不匹配。', 'E_CALLEE')
      return count === callee.paramCount && args.every((t, i) =>
        t === (i === 0 && kind === 'event' ? 'Entity' : callee.slots[i].type)) ? callee.result : undefined
    }
    case 'UNSUBSCRIBE': return count === 1 && a === 'Entity' ? 'Void' : undefined
    case 'WAIT': return count === 1 && a === 'Int' ? 'Void' : undefined
    case 'JOIN':
    case 'JUMP': return count === 0 ? 'Void' : undefined
    case 'BRANCH': return count === 1 && a === 'Bool' ? 'Void' : undefined
    case 'RET': return (fn.result === 'Void' ? count === 0 : count === 1 && a === fn.result) ? 'Void' : undefined
    case 'NOT':
    case 'NEG': return count === 1 ? unaryResult(n.op, a) : undefined
    default: return count === 2 ? binaryResult(n.op, a, b) : undefined
  }
}

// A load is invalid if *any* path from entry reaches it without passing a
// store. Follow paths only for slots actually read before their first local
// store. Visited marks are reused, even for loops and irreducible CFGs.
function checkPaths(fn: IRFunction, index: Map<string, number>): void {
  const entry = index.get(fn.entry)!
  const next = fn.blocks.map(b => (b.nodes.at(-1)!.targets ?? []).map(id => index.get(id)!))
  const seen = new Uint32Array(next.length)
  const work = [entry]
  const walk = (mark: number, stores?: Set<number>, loads?: Map<number, IRNode>) => {
    work.length = 0
    work.push(entry)
    while (work.length) {
      const b = work.pop()!
      if (seen[b] === mark) continue
      seen[b] = mark
      const load = loads?.get(b)
      if (load) atNode(new ProgramError('局部槽位 “' + fn.slots[load.slot!].name + '” 可能尚未初始化。', 'E_UNINITIALIZED'), load)
      if (!stores?.has(b)) for (const dest of next[b]) work.push(dest)
    }
  }
  walk(1)
  check(!seen.includes(0), '函数 “' + fn.name + '” 中存在不可达基本块。', 'E_UNREACHABLE')
  const writes = new Map<number, Set<number>>()
  const reads = new Map<number, Map<number, IRNode>>()
  fn.blocks.forEach((b, i) => {
    for (const n of b.nodes) {
      if (n.slot === undefined || n.slot < fn.paramCount) continue
      const slot = n.slot
      if (n.op === 'STORE') {
        if (!writes.has(slot)) writes.set(slot, new Set())
        writes.get(slot)!.add(i)
      } else if (!writes.get(slot)?.has(i)) {
        if (!reads.has(slot)) reads.set(slot, new Map())
        if (!reads.get(slot)!.has(i)) reads.get(slot)!.set(i, n)
      }
    }
  })
  for (const [slot, loads] of reads) walk(slot + 2, writes.get(slot), loads)
}

export function assertValidIR(ir: ProgramIR): void {
  const { fns, scopes, owners } = declarations(ir, false)
  const ids = new Set<string>()
  let operands = 0
  for (const fn of ir.functions) {
    const index = new Map(fn.blocks.map((b, i) => [b.id, i]))
    for (const block of fn.blocks) {
      list(block.nodes, LIMIT.nodes - ids.size, '指令', 1)
      const values = new Map<string, ValueType>()
      for (const [i, n] of block.nodes.entries()) {
        try {
          instruction(n, false)
          check(!ids.has(n.id), '指令标识重复。', 'E_DUPLICATE')
          ids.add(n.id)
          check(terminator(n.op) === (i === block.nodes.length - 1), '每个基本块必须且只能以一条跳转、分支或返回结尾。', 'E_CONTROL')
          if (n.targets !== undefined) {
            const arity = n.op === 'JUMP' ? 1 : 2
            list(n.targets, arity, '跳转目标', arity)
            for (const id of n.targets) {
              validId(id)
              check(index.has(id), '跳转目标不在当前函数。', 'E_CONTROL')
            }
          }
          list(n.args, LIMIT.args, '操作数')
          operands += n.args.length
          check(operands <= LIMIT.operands, '操作数总数超限。', 'E_LIMIT')
          const args = n.args.map(id => {
            validId(id)
            const type = values.get(id)
            check(type, '未定义的值 ' + id + '，输入必须来自同一基本块内的前序指令。', 'E_VALUE')
            return type
          })
          check(resultOf(n, args, fn, fns) === n.type,
            n.op + ' 的输入数量、输入类型或返回类型不匹配。', 'E_TYPE')
          if (n.op === 'FORK' || n.op === 'SUBSCRIBE') {
            const target = fns.get(n.name!)!
            const parent = scopes.get(target.scope)!.parent
            check(target.id !== fn.id && (!parent || owners.get(parent) === fn.id),
              '事件或并行任务越过了声明它的函数。', 'E_SCOPE')
          }
          if (n.type !== 'Void') values.set(n.id, n.type)
        } catch (error) {
          atNode(error, n)
        }
      }
    }
    checkPaths(fn, index)
  }
}

export function validateIR(ir: ProgramIR): Diagnostic[] {
  try {
    assertValidIR(ir)
    return []
  } catch (error) {
    const e = error instanceof ProgramError ? error : new ProgramError('IR 结构无效。')
    return [{ severity: 'error', code: e.code, message: e.message, nodeId: e.nodeId, span: e.span }]
  }
}
