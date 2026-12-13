import { describe, expect, it } from 'vitest'
import { createVM } from '../../src/vm'
import { MockHost, fn, host, ins, int, load, program, ret, summon } from './fixture'

function subscription(count = 1) {
  return program(
    fn('main', [
      load('target', 'Entity'), int('one', 1), ins('xs', 'ARRAY', 'Array<Int>', ['one']),
      ...Array.from({ length: count }, (_, i) => ins('watch' + i, 'SUBSCRIBE', 'Void', ['target', 'xs'], { name: 'handle' })),
      ins('change', 'PUSH', 'Void', ['xs', 'one']), ret(),
    ], 'spell', ['Entity']),
    fn('handle', [
      load('ev', 'CollisionEvent'), ins('hit', 'FIELD', 'Float', ['ev'], { name: 'speed' }),
      load('ys', 'Array<Int>', 1), ins('size', 'LEN', 'Int', ['ys']),
      ins('grow', 'PUSH', 'Void', ['ys', 'size']), ret('end'),
    ], 'event', ['CollisionEvent', 'Array<Int>']),
  )
}

describe('deterministic scheduler', () => {
  it('waits for direct children, preserves aliases inside snapshots and isolates mutable locals', () => {
    const main = fn('main', [
      int('v', 5), ins('a', 'ARRAY', 'Array<Int>', ['v']),
      ins('fork', 'FORK', 'Void', ['a', 'a'], { name: 'parallel' }),
      ins('join', 'JOIN'), ins('original', 'LEN', 'Int', ['a']), ret(),
    ])
    const parallel = fn('parallel', [
      load('x', 'Array<Int>'), load('y', 'Array<Int>', 1),
      int('delay', 2), ins('append', 'PUSH', 'Void', ['x', 'delay']),
      ins('childSize', 'LEN', 'Int', ['y']), ins('sleep', 'WAIT', 'Void', ['delay']), ret('done'),
    ], 'parallel', ['Array<Int>', 'Array<Int>'])
    const vm = createVM(program(main, parallel), new MockHost())
    vm.start()
    vm.tick()
    expect(vm.inspect().tasks.map(t => t.state)).toEqual(['joining', 'waiting'])
    expect(vm.task(2)?.wakeTick).toBe(3)
    expect(vm.task(1)?.registers[1]).toMatchObject({ items: [5n] })
    const child = vm.task(2)!
    expect(child.locals[1]).toBe(child.locals[0])
    expect(child.locals[0]).toMatchObject({ items: [5n, 2n] })
    child.locals[0] = undefined
    expect(vm.task(2)?.locals[0]).toMatchObject({ items: [5n, 2n] })
    expect(vm.step()).toBe(true)
    vm.tick()
    expect(vm.status).toBe('completed')
    expect(vm.trace.map(t => t.task)).toEqual([1, 1, 1, 2, 1, 2, 2, 2, 2, 2, 2, 1, 1])
    expect(vm.trace.at(-2)).toMatchObject({ nodeId: 'original', value: '1', tick: 3 })
  })

  it('queues only prior physics input, once per tick, using fresh captured arrays on each delivery', () => {
    const world = new MockHost()
    const event = world.collision()
    const vm = createVM(subscription(), world)
    vm.start(world.focus)
    vm.tick([event])
    expect(vm.inspect()).toMatchObject({ tick: 1, status: 'running', tasks: [], subscriptions: 1 })
    expect(vm.trace.some(t => t.nodeId === 'hit')).toBe(false)
    expect(vm.step([event])).toBe(false)
    event.speed = 100
    expect(vm.inspect().events[0].speed).toBe(12)
    vm.tick([event])
    expect(vm.inspect().tick).toBe(2)
    vm.tick([event])
    expect(vm.trace.filter(t => t.nodeId === 'hit').map(t => t.value)).toEqual(['12', '100'])
    expect(vm.trace.filter(t => t.nodeId === 'size').map(t => t.value)).toEqual(['1', '1'])
    vm.stop()
    expect(vm.inspect()).toMatchObject({ events: [], subscriptions: 0, tasks: [], heap: 0, status: 'stopped' })
    expect(world.clearCount).toBe(1)
  })

  it.each([
    { subscriptions: 3, events: 0, code: 'EVENT_LIMIT' },
    { subscriptions: 1, events: 3, code: 'EVENT_LIMIT' },
    { subscriptions: 2, events: 2, code: 'EVENT_LIMIT' },
    { subscriptions: 2, events: 1, code: 'TASK_LIMIT' },
  ])('bounds subscriptions, input and callback fan-out %#', ({ subscriptions, events, code }) => {
    const world = new MockHost()
    const vm = createVM(subscription(subscriptions), world, { events: 2, tasks: events === 1 ? 1 : 10 })
    vm.start(world.focus)
    vm.tick()
    vm.tick(Array.from({ length: events }, () => world.collision()))
    expect(vm.inspect()).toMatchObject({ status: 'trapped', trap: { code }, events: [], heap: 0, subscriptions: 0, tasks: [] })
    expect(world.clearCount).toBe(1)
  })

  it('removes expired subscriptions and finishes when the last body disappears', () => {
    const world = new MockHost()
    const code = program(fn('main', [
      ...summon(), ins('watch', 'SUBSCRIBE', 'Void', ['orb'], { name: 'hit' }), ret(),
    ]), fn('hit', [ret('done')], 'event', ['CollisionEvent']))
    const vm = createVM(code, world)
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'running', entities: 1, subscriptions: 1 })
    const expired = world.owned.get(2)!
    world.owned.clear()
    vm.tick([world.collision(expired)])
    expect(vm.status).toBe('completed')
    expect(vm.trace.some(t => t.nodeId === 'done')).toBe(false)
  })

  it('removes subscriptions immediately on destroy', () => {
    const world = new MockHost()
    const vm = createVM(program(fn('main', [
      ...summon(), ins('watch', 'SUBSCRIBE', 'Void', ['orb'], { name: 'hit' }),
      host('remove', 'destroy', 'Void', 'orb'), ret(),
    ]), fn('hit', [ret('done')], 'event', ['CollisionEvent'])), world)
    vm.start()
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'completed', entities: 0, subscriptions: 0, heap: 0 })
  })

  it('preserves the final effects using finishCast while manual stop uses clearCast', () => {
    const world = Object.assign(new MockHost(), { finishes: 0, finishCast() { this.finishes++ } })
    const vm = createVM(program(fn('empty', [ret()])), world)
    vm.start()
    vm.tick()
    expect(world.finishes).toBe(1)
    expect(world.clearCount).toBe(0)
    vm.start()
    vm.stop()
    expect(world.clearCount).toBe(1)
  })
})
