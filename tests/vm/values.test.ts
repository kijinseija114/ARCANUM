import { describe, expect, it } from 'vitest'
import type { IRNode, ResourceBudget } from '../../src/contracts'
import { createVM, formatValue } from '../../src/vm'
import { MockHost, builtin, float, fn, ins, int, load, program, ret } from './fixture'

function run(nodes: IRNode[], limits: Partial<ResourceBudget> = {}) {
  const vm = createVM(program(fn('s', [...nodes, ret()])), new MockHost(), limits)
  vm.start()
  vm.tick()
  return vm
}

describe('instruction semantics and pricing', () => {
  it('performs exact signed integer arithmetic beyond double precision', () => {
    const vm = run([
      int('a', '-9007199254740995'), int('b', 3),
      ins('product', 'MUL', 'Int', ['a', 'b']), ins('quotient', 'DIV', 'Int', ['a', 'b']),
      ins('remainder', 'MOD', 'Int', ['a', 'b']), builtin('abs', 'abs', 'Int', 'a'),
    ])
    expect(vm.status).toBe('completed')
    expect(vm.trace.slice(2, 6).map(t => t.value)).toEqual(['-27021597764222985', '-3002399751580331', '-2', '9007199254740995'])
    expect(formatValue(1n << 4095n)).toContain('4096 bits')
  })

  it('precharges multiword arithmetic and bounds both literals and intermediate results', () => {
    const wide = (1n << 64n).toString()
    const nodes = [int('x', wide), ins('square', 'MUL', 'Int', ['x', 'x'])]
    const ok = run(nodes, { intBits: 129 })
    expect(ok.trace.map(t => t.gas)).toEqual([4, 4, 1])
    expect(ok.trace[1].value).toBe((1n << 128n).toString())
    expect(run(nodes, { gas: 7 }).inspect().trap).toMatchObject({ code: 'GAS_LIMIT', nodeId: 'square' })
    expect(run(nodes, { intBits: 128 }).inspect().trap).toMatchObject({ code: 'INT_LIMIT', nodeId: 'square' })
    expect(run(nodes, { intBits: 64 }).inspect().trap).toMatchObject({ code: 'INT_LIMIT', nodeId: 'x' })
    expect(run([int('low', -255)], { intBits: 8 }).status).toBe('completed')
    expect(run([int('low', -256)], { intBits: 8 }).inspect().trap?.code).toBe('INT_LIMIT')
  })

  it('handles zero vectors, scalar multiplication on either side and finite math', () => {
    const vm = run([
      float('zero', 0), float('unit', 1), float('k', 2),
      builtin('x', 'vec3', 'Vec3', 'unit', 'zero', 'zero'), builtin('y', 'vec3', 'Vec3', 'zero', 'unit', 'zero'),
      builtin('z', 'cross', 'Vec3', 'x', 'y'), ins('l', 'MUL', 'Vec3', ['k', 'z']),
      ins('r', 'MUL', 'Vec3', ['z', 'k']), ins('same', 'EQ', 'Bool', ['l', 'r']),
      ins('none', 'SUB', 'Vec3', ['r', 'l']), builtin('n', 'normalize', 'Vec3', 'none'),
      builtin('d', 'distance', 'Float', 'r', 'n'), builtin('t', 'tick', 'Int'), builtin('mp', 'mana_remaining', 'Int'),
    ])
    expect(vm.status).toBe('completed')
    expect(vm.trace.slice(-7, -1).map(t => t.value)).toEqual(['true', '(0, 0, 0)', '(0, 0, 0)', '2', '1', '8192'])
  })

  it('shares array values across ordinary calls and returns arrays across frame release', () => {
    const code = program(
      fn('s', [
        ins('xs', 'ARRAY', 'Array<Int>'), ins('ys', 'CALL', 'Array<Int>', ['xs'], { name: 'fn' }),
        ins('count', 'LEN', 'Int', ['xs']), int('zero', 0), ins('value', 'GET', 'Int', ['ys', 'zero']), ret(),
      ]),
      fn('fn', [
        load('array', 'Array<Int>'), int('x', 123), ins('write', 'PUSH', 'Void', ['array', 'x']),
        ins('new', 'ARRAY', 'Array<Int>', ['x']), ret('yield', 'new'),
      ], 'function', ['Array<Int>'], [], 'Array<Int>'),
    )
    const vm = createVM(code, new MockHost())
    vm.start()
    vm.tick()
    expect(vm.status).toBe('completed')
    expect(vm.trace.find(t => t.nodeId === 'count')?.value).toBe('1')
    expect(vm.trace.find(t => t.nodeId === 'value')?.value).toBe('123')
  })

  it.each([
    { code: 'ARRAY_BOUNDS', nodes: [ins('a', 'ARRAY', 'Array<Int>'), int('b', 0), ins('fail', 'GET', 'Int', ['a', 'b'])] },
    { code: 'ARRAY_BOUNDS', nodes: [ins('a', 'ARRAY', 'Array<Int>'), int('b', -1), ins('fail', 'SET', 'Void', ['a', 'b', 'b'])] },
    { code: 'DIV_BY_ZERO', nodes: [int('x', 0), ins('fail', 'MOD', 'Int', ['x', 'x'])] },
    { code: 'DIV_BY_ZERO', nodes: [float('x', 0), ins('fail', 'DIV', 'Float', ['x', 'x'])] },
    { code: 'NON_FINITE', nodes: [float('a', -1), builtin('fail', 'sqrt', 'Float', 'a')] },
    { code: 'NON_FINITE', nodes: [float('x', 1e300), ins('fail', 'MUL', 'Float', ['x', 'x'])] },
    { code: 'WAIT_RANGE', nodes: [int('a', -1), ins('fail', 'WAIT', 'Void', ['a'])] },
  ])('traps invalid operands at the originating instruction %#', ({ code, nodes }) => {
    expect(run(nodes).inspect().trap).toMatchObject({ code, nodeId: 'fail' })
  })
})
