import type { IRFunction, Literal, LocalSlot, Opcode, ProgramIR, SourceSpan, ValueType } from '../contracts'

export { verify } from './verify'

export interface Instruction {
  op: Opcode
  type: ValueType
  dst?: number
  args: number[]
  slot?: number
  literal?: Literal
  name?: string
  callee?: number
  targets?: number[]
  nodeId: string
  span?: SourceSpan
}

export interface FunctionCode {
  id: string
  name: string
  kind: IRFunction['kind']
  entry: number
  blocks: number[] // Sorted absolute PCs. No fallthrough between blocks.
  result: ValueType
  slots: LocalSlot[]
  paramCount: number
  registers: number
}

export interface Bytecode {
  version: 1
  entry: number
  mana: number
  functions: FunctionCode[]
  instructions: Instruction[]
}

// Number functions and blocks first so loops, forward calls and recursion have exact addresses.
// An unresolved reference is always -1, never accidentally the first register or block.
export function emit(ir: ProgramIR): Bytecode {
  const ids = new Map(ir.functions.map((fn, index) => [fn.id, index]))
  const instructions: Instruction[] = []
  const functions = ir.functions.map(fn => {
    let pc = instructions.length
    const starts = new Map<string, number>()
    for (const block of fn.blocks) {
      starts.set(block.id, pc)
      pc += block.nodes.length
    }
    let registers = 0
    for (const block of fn.blocks) {
      const regs = new Map<string, number>()
      for (const node of block.nodes) {
        const ins: Instruction = {
          nodeId: node.id, op: node.op, type: node.type,
          args: node.args.map(id => regs.get(id) ?? -1),
        }
        if (node.type !== 'Void') {
          ins.dst = regs.size
          regs.set(node.id, ins.dst)
        }
        if (node.name !== undefined) {
          if (node.op === 'CALL' || node.op === 'FORK' || node.op === 'SUBSCRIBE') {
            ins.callee = ids.get(node.name) ?? -1
          } else ins.name = node.name
        }
        if (node.slot !== undefined) ins.slot = node.slot
        if (node.literal !== undefined) ins.literal = node.literal
        if (node.targets) ins.targets = node.targets.map(id => starts.get(id) ?? -1)
        if (node.span) ins.span = { ...node.span }
        instructions.push(ins)
      }
      registers = Math.max(registers, regs.size)
    }
    return {
      id: fn.id, name: fn.name, kind: fn.kind, entry: starts.get(fn.entry) ?? -1,
      blocks: [...starts.values()], result: fn.result, registers,
      slots: fn.slots.map(s => ({ ...s })), paramCount: fn.paramCount,
    }
  })
  return { version: ir.version, entry: ids.get(ir.entry) ?? -1, mana: ir.mana, functions, instructions }
}

export function disassemble(code: Bytecode): string[] {
  const reg = (index: number) => 'r' + index
  const address = (pc: number) => String(pc).padStart(4, '0')
  return code.instructions.map((ins, pc) => {
    const out = ins.dst === undefined ? '' : reg(ins.dst) + ' = '
    const operands: string[] = []
    if (ins.slot !== undefined) operands.push('s' + ins.slot)
    if (ins.callee !== undefined) operands.push('f' + ins.callee + '/' + code.functions[ins.callee]?.name)
    if (ins.name !== undefined) operands.push(ins.name)
    if (ins.literal !== undefined) operands.push(String(ins.literal))
    operands.push(...ins.args.map(reg))
    if (ins.targets) operands.push(...ins.targets.map(t => '@' + address(t)))
    const type = ins.type === 'Void' ? '' : '  · ' + ins.type
    return `${address(pc)}  ${out}${ins.op}${operands.length ? ' ' + operands.join(', ') : ''}${type}`
  })
}
