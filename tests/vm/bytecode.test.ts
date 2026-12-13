import { describe, expect, it } from 'vitest'
import { disassemble, verify, type Bytecode, type Instruction } from '../../src/bytecode'
import { createVM } from '../../src/vm'
import { MockHost, fn, ins, int, jump, load, program, ret, source, store } from './fixture'

function branchProgram() {
  const main = fn('main', [
    ins('yes', 'CONST', 'Bool', [], { literal: true }),
    ins('test', 'BRANCH', 'Void', ['yes'], { targets: ['then', 'else'] }),
  ], 'spell', [], ['Int'])
  main.blocks.push(
    { id: 'then', scope: 'main', nodes: [int('x', 42), store('writeX', 'x'), jump('go', 'done')] },
    { id: 'else', scope: 'main', nodes: [int('y', 0), store('writeY', 'y'), jump('also', 'done')] },
    { id: 'done', scope: 'main', nodes: [load('read', 'Int'), ret()] },
  )
  return program(main, fn('other', [ret('exit')], 'function'))
}

describe('register bytecode', () => {
  it('resolves global PCs and reuses registers across blocks', () => {
    const code = branchProgram()
    expect(verify(code)).toEqual([])
    expect(code.instructions[1].targets).toEqual([2, 5])
    expect(code.functions[0]).toMatchObject({ entry: 0, registers: 1, blocks: [0, 2, 5, 8] })
    expect(disassemble(code)).toHaveLength(code.instructions.length)
    expect(disassemble(code)[1]).toContain('BRANCH r0, @0002, @0005')
    expect(disassemble(code)[8]).toContain('r0 = LOAD s0')
    const vm = createVM(code, new MockHost())
    code.instructions[1].targets![0] = -1
    vm.start()
    vm.tick()
    expect(vm.status).toBe('completed')
    expect(vm.trace.map(r => r.pc)).toEqual([0, 1, 2, 3, 4, 8, 9])
    expect(vm.trace.at(-2)).toMatchObject({ value: '42', span: source, nodeId: 'read' })
  })

  it.each([-1, 0.5, 3, 10, 11, Number.NaN])('rejects invalid jump %s before running any instruction', target => {
    const code = branchProgram()
    code.instructions[1].targets![0] = target
    const world = new MockHost()
    const vm = createVM(code, world)
    vm.start()
    expect(vm.inspect()).toMatchObject({
      status: 'trapped', instructions: 0, heap: 0,
      trap: { code: 'INVALID_BYTECODE', pc: 1, nodeId: 'test', span: source },
    })
    expect(world.clearCount).toBe(1)
  })

  it('detects loads uninitialized on a single incoming path', () => {
    const code = branchProgram()
    code.instructions[6] = { nodeId: 'skip', op: 'JOIN', args: [], type: 'Void' }
    expect(verify(code)[0]).toMatchObject({ pc: 8, nodeId: 'read' })
  })

  it.each([
    { op: 'NOP' }, { op: 'JUMP', targets: [0] }, { op: 'MUL' }, { op: 'CALL', callee: 0 },
    { op: 'HOST', name: 'to_float' }, { op: 'BUILTIN', name: 'summon' },
    { op: 'LOAD', slot: 1 }, { op: 'LOAD', slot: -1 },
    { type: 'Void' }, { args: [0] }, { args: [undefined] }, { dst: 1 },
    { literal: '000' }, { literal: '-0' }, { literal: '+1' }, { literal: 1 }, { literal: '3.5' },
    { literal: '1'.repeat(20_002) }, { type: 'Float', literal: Infinity }, { type: 'Array<Void>' },
    { nodeId: 'ret' }, { span: { line: 1 } }, { slot: 0 },
  ])('rejects malformed instruction %#', fields => {
    const code = program(fn('main', [int('a', 1), ret()]))
    Object.assign(code.instructions[0], fields)
    expect(verify(code)[0]).toMatchObject({ code: 'INVALID_BYTECODE', pc: 'nodeId' in fields ? 1 : 0 })
  })

  it('rejects forged field access, host calls and raw malformed shapes', () => {
    const code = branchProgram()
    const broken = [undefined, null, {}, { version: 1, functions: [] },
      { ...code, instructions: [null] }, { ...code, mana: NaN }, { ...code, functions: [null] }]
    for (const data of broken) {
      const vm = createVM(data as Bytecode, new MockHost())
      vm.start()
      expect(vm.inspect().trap?.code).toBe('INVALID_BYTECODE')
    }
    const main = fn('s', [int('i', 5), ins('bad', 'HOST', 'Float', ['i'], { name: 'to_float' }), ret()])
    expect(verify(program(main))[0]?.nodeId).toBe('bad')
    const field = program(fn('s', [ret()]), fn('f', [
      load('v', 'Vec3'), ins('getter', 'FIELD', 'Float', ['v'], { name: 'constructor' }), ret('out'),
    ], 'function', ['Vec3']))
    expect(verify(field)[0]?.nodeId).toBe('getter')
  })

  it('checks a call signature even when that block will not execute', () => {
    const code = branchProgram()
    const bad: Instruction = { op: 'CALL', nodeId: 'badCall', type: 'Void', args: [0], callee: 1 }
    code.instructions[6] = bad
    expect(verify(code)[0]).toMatchObject({ pc: 6, nodeId: 'badCall' })
  })

  it('rejects hidden and inherited instructions but accepts a serialized program', () => {
    const code = branchProgram()
    expect(verify(JSON.parse(JSON.stringify(code)))).toEqual([])
    expect(verify(structuredClone(code))).toEqual([])
    const first = code.instructions[0]
    code.instructions[0] = Object.create(first)
    expect(verify(code)[0]).toMatchObject({ code: 'INVALID_BYTECODE', pc: 0 })
    code.instructions[0] = first
    Object.defineProperty(first, 'literal', { enumerable: false, value: true })
    expect(verify(code)[0]).toMatchObject({ code: 'INVALID_BYTECODE', pc: 0 })
  })
})
