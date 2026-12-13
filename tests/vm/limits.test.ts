import { describe, expect, it } from 'vitest'
import { createVM } from '../../src/vm'
import { MockHost, fn, host, ins, int, jump, load, program, ret, source, store, summon } from './fixture'

describe('limits and lifecycle with an independent host', () => {
  it('preserves the instruction cursor across steps and preempts infinite loops', () => {
    const code = program(fn('spin', [jump('again', 'spin0')]))
    const world = new MockHost()
    const vm = createVM(code, world, { gas: 8, perTick: 3 })
    expect(vm.status).toBe('ready')
    vm.start()
    expect(vm.step()).toBe(false)
    expect(vm.inspect()).toMatchObject({ instructions: 1, tick: 1 })
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'running', instructions: 3, tick: 1 })
    expect(vm.step()).toBe(false)
    expect(vm.step()).toBe(false)
    expect(vm.step()).toBe(true)
    vm.tick()
    expect(vm.inspect()).toMatchObject({
      status: 'trapped', tick: 3, gas: 0, instructions: 8, heap: 0, tasks: [],
      trap: { code: 'GAS_LIMIT', pc: 0, nodeId: 'again', task: 1, span: source },
    })
    expect(vm.trace.map(t => t.tick)).toEqual([1, 1, 1, 2, 2, 2, 3, 3])
    expect(world.clearCount).toBe(1)
  })

  it('keeps only the most recent 1024 traces in execution order', () => {
    const vm = createVM(program(fn('spin', [jump('next', 'spin0')])), new MockHost(), { perTick: 600 })
    vm.start()
    vm.tick()
    vm.tick()
    expect(vm.trace.length).toBe(1024)
    expect(vm.trace[423].tick).toBe(1)
    expect(vm.trace[424].tick).toBe(2)
  })

  it('interrupts recursion at the declared frame limit', () => {
    const main = fn('main', [ins('enter', 'CALL', 'Void', [], { name: 'rec' }), ret()])
    const recurse = fn('rec', [ins('call', 'CALL', 'Void', [], { name: 'rec' }), ret('leave')], 'function')
    const vm = createVM(program(main, recurse), new MockHost(), { depth: 4 })
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({
      status: 'trapped', instructions: 4, heap: 0, trap: { code: 'DEPTH_LIMIT', nodeId: 'call', pc: 2 },
    })
  })

  it('bounds simultaneous children including sleeping descendants', () => {
    const main = fn('main', [ins('fork', 'FORK', 'Void', [], { name: 'child' }), jump('more', 'main0')])
    const child = fn('child', [int('delay', 10), ins('sleep', 'WAIT', 'Void', ['delay']), ret('done')], 'parallel')
    const vm = createVM(program(main, child), new MockHost(), { tasks: 4 })
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ heap: 0, tasks: [], trap: { code: 'TASK_LIMIT', nodeId: 'fork' } })
  })

  it('tracks a growing array across block boundaries and reclaims the heap on trap', () => {
    const main = fn('main', [
      ins('arr', 'ARRAY', 'Array<Int>'), store('save', 'arr'), jump('enter', 'loop'),
    ], 'spell', [], ['Array<Int>'])
    main.blocks.push({ id: 'loop', scope: 'main', nodes: [
      load('ref', 'Array<Int>'), int('x', 7), ins('write', 'PUSH', 'Void', ['ref', 'x']), jump('again', 'loop'),
    ] })
    const vm = createVM(program(main), new MockHost(), { heap: 1024 })
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'trapped', heap: 0, trap: { code: 'HEAP_LIMIT', nodeId: 'write' } })
    expect(vm.inspect().instructions).toBeGreaterThan(100)
  })

  it('frees nonescaping arrays and registers when jumping', () => {
    const main = fn('m', [int('x', 1), ins('xs', 'ARRAY', 'Array<Int>', ['x']), jump('loop', 'm0')])
    const vm = createVM(program(main), new MockHost(), { heap: 220, perTick: 600 })
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'running', heap: 144, instructions: 600 })
  })

  it('limits a long wait even with no runnable work', () => {
    const vm = createVM(program(fn('m', [
      int('delay', '1234567890123456789012345678'), ins('wait', 'WAIT', 'Void', ['delay']), ret(),
    ])), new MockHost(), { lifetime: 2 })
    vm.start()
    vm.tick()
    expect(vm.step()).toBe(true)
    vm.tick()
    expect(vm.inspect()).toMatchObject({ tick: 2, instructions: 2, trap: { code: 'LIFETIME_LIMIT', nodeId: 'wait' } })
  })

  it('retains summoned bodies and charges them exactly once per tick until stopped', () => {
    const code = program(fn('s', [...summon(), int('n', 1), ins('sleep', 'WAIT', 'Void', ['n']), ret()]))
    code.mana = 80
    const world = new MockHost()
    const vm = createVM(code, world)
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ tick: 1, entities: 1, mana: 48 })
    expect(vm.trace.find(e => e.nodeId === 'orb')).toMatchObject({ mana: 32, gas: 24, value: '#2@1' })
    expect(vm.step()).toBe(true)
    expect(vm.inspect()).toMatchObject({ status: 'running', tick: 2, tasks: [], mana: 47 })
    vm.tick()
    expect(vm.inspect()).toMatchObject({ tick: 3, mana: 46 })
    vm.stop()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'stopped', tick: 3, heap: 0, entities: 0 })
    expect(world.entityCount).toBe(0)
    expect(world.clearCount).toBe(1)
    vm.start()
    expect(vm.inspect()).toMatchObject({ tick: 0, mana: 80, instructions: 0 })
    expect(vm.trace).toEqual([])
    vm.stop()
    expect(world.clearCount).toBe(2)
  })

  it.each([
    [{ mana: 31 }, 'MANA_LIMIT'],
    [{ entities: 0 }, 'ENTITY_LIMIT'],
    [{ gas: 4 }, 'GAS_LIMIT'],
  ] as const)('checks %o before invoking summon', (budget, code) => {
    const world = new MockHost()
    const vm = createVM(program(fn('m', [...summon(), ret()])), world, budget)
    vm.start()
    vm.tick()
    expect(vm.inspect().trap).toMatchObject({ code, nodeId: 'orb', span: source })
    expect(world.calls).toEqual([])
    expect(world.clearCount).toBe(1)
  })

  it('honors the IR mana declaration and traps passive upkeep', () => {
    const code = program(fn('s', [...summon(), ret()]))
    code.mana = 32
    const world = new MockHost()
    const vm = createVM(code, world, { mana: 99 })
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'running', entities: 1, mana: 0 })
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'trapped', trap: { code: 'MANA_LIMIT', nodeId: 'orb', span: source } })
    expect(world.entityCount).toBe(0)
  })

  it('rejects stale entity references even with a familiar id', () => {
    const world = new MockHost()
    const vm = createVM(program(fn('s', [ret()], 'spell', ['Entity'])), world)
    vm.start({ ...world.focus, generation: 2 })
    expect(vm.inspect().trap).toMatchObject({ code: 'INVALID_ENTITY', pc: 0 })
    expect(world.calls).toEqual([])
  })

  it('allows a liveness test after destruction but prevents use in a physical action', () => {
    const world = new MockHost()
    const vm = createVM(program(fn('m', [
      ...summon(), host('kill', 'destroy', 'Void', 'orb'), host('alive', 'is_alive', 'Bool', 'orb'),
      host('bad', 'apply_force', 'Void', 'orb', 'p'), ret(),
    ])), world)
    vm.start()
    vm.tick()
    expect(vm.trace.find(t => t.nodeId === 'alive')?.value).toBe('false')
    expect(vm.inspect().trap).toMatchObject({ code: 'INVALID_ENTITY', nodeId: 'bad' })
    expect(world.calls.map(c => c.name)).toEqual(['summon', 'destroy', 'is_alive'])
  })

  it('checks host results and handles host exceptions as located traps', () => {
    const code = program(fn('s', [...summon(), ret()]))
    for (const fault of ['HOST_RESULT', 'HOST_ERROR']) {
      const world = new MockHost()
      world.call = () => {
        if (fault === 'HOST_ERROR') throw new Error('refused')
        return 1n
      }
      const vm = createVM(code, world)
      vm.start()
      vm.tick()
      expect(vm.inspect().trap).toMatchObject({ code: fault, nodeId: 'orb' })
      expect(world.clearCount).toBe(1)
    }
  })
})
