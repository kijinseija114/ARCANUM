import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emit, verify } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type HostAPI, type ProgramIR, type Value } from '../../src/contracts'
import { validateIR } from '../../src/ir'
import { createVM } from '../../src/vm'

const target: EntityHandle = { kind: 'Entity', id: 1, generation: 1 }
const other: EntityHandle = { kind: 'Entity', id: 2, generation: 1 }
const instructions = (ir: ProgramIR) => ir.functions.flatMap(f => f.blocks.flatMap(b => b.nodes))

function checked(source: string) {
  const result = compile(source)
  expect(result.diagnostics).toEqual([])
  expect(result.ir).toBeDefined()
  const ir = result.ir!
  expect(validateIR(ir)).toEqual([])
  expect(verify(emit(ir))).toEqual([])
  return ir
}
function run(source: string, call: HostAPI['call'] = () => undefined) {
  const ir = checked(source)
  const code = emit(ir)
  const vm = createVM(code, { call, isAlive: () => true, entityCount: 0, clearCast() {} })
  vm.start(target)
  vm.tick()
  expect(vm.inspect().trap).toBeUndefined()
  const locals = vm.task(1)?.locals
  const read = (name: string) => locals?.[code.functions[code.entry].slots.findIndex(slot => slot.name === name)]
  return { vm, ir, read }
}

describe('ArcanaScript front end', () => {
  it('accepts all complete spells from the language reference', () => {
    const manual = readFileSync(new URL('../../docs/LANGUAGE.md', import.meta.url), 'utf8')
    const samples = Array.from(manual.matchAll(/```arc\r?\n([\s\S]+?)```/g))
    expect(samples.length).toBeGreaterThanOrEqual(4)
    for (const sample of samples) checked(sample[1])
  })
  const directory = new URL('../../src/examples/', import.meta.url)
  for (const path of readdirSync(directory).filter(file => file.endsWith('.arc'))) {
    it('compiles ' + path + ' deterministically through both verifiers', () => {
      const source = readFileSync(new URL(path, directory), 'utf8')
      const ir = checked(source)
      expect(compile(source).ir).toEqual(ir)
      for (const node of instructions(ir)) {
        expect(node.span?.start).toBeLessThan(node.span!.end)
        expect(node.span?.end).toBeLessThanOrEqual(source.length)
      }
    })
  }
  it('lowers mana as a declaration, named method calls as HOST, and entity fields as host reads', () => {
    const calls: [string, readonly Value[]][] = []
    const { ir } = run(`
      spell Push(target: Entity) {
        mana_limit(100);
        apply_impulse(target, vec3(0.0, 10.0, 0.0));
        let orb = summon(Light, target.position + target.velocity);
        orb.orbit(target, speed: 2, radius: 12);
      }`, (name, args) => {
      calls.push([name, args])
      if (name === 'position_of') return vec3(3, 4, 5)
      if (name === 'velocity_of') return vec3(1, 1, 1)
      if (name === 'summon') return other
    })
    expect(ir.mana).toBe(100)
    expect(instructions(ir).some(n => n.name === 'mana_limit')).toBe(false)
    expect(calls).toEqual([
      ['apply_impulse', [target, vec3(0, 10, 0)]], ['position_of', [target]], ['velocity_of', [target]],
      ['summon', ['Light', vec3(4, 5, 6)]], ['orbit', [other, target, 12, 2]],
    ])
  })
  it('retains exact integers, precedence, overloads and widening in mixed scalar/vector expressions', () => {
    const { read, ir } = run(`
      spell Calculate() {
        let enormous = 0009_007_199_254_740_993 * 10 + 7;
        let x = 2 + 4 * (7 - 2) / -3 % 5;
        let y = max(1, .25e1) + 1;
        let v = 2 * vec3(0, -1, 3) / 4;
        let z = dot(vec2(0, 1), -vec2(1, 2));
        let check = !false && 2 < 3 || false;
        let colors = [color(1, 0, .4), color(.5, .5, .5)];
        let blue = colors[0].b;
        wait_ticks(1);
      }`)
    expect(ir.mana).toBe(32768)
    expect(instructions(ir).some(node => node.literal === '9007199254740993')).toBe(true)
    expect(read('enormous')).toBe(90071992547409937n)
    expect(read('x')).toBe(1n)
    expect(read('y')).toBe(3.5)
    expect(read('v')).toEqual(vec3(0, -0.5, 1.5))
    expect(read('z')).toBe(-2)
    expect(read('check')).toBe(true)
    expect(read('blue')).toBe(0.4)
  })
  it('runs recursion, dynamic while, break, range and array loops with by-reference mutation', () => {
    const { read } = run(`
      spell Compute() {
        var n = 0;
        while true { n += 1; if n == 4 { break; } }
        let numbers: Array<Int>=[];
        for i in 0..n { numbers.push(factorial(i)); }
        var sum = 0;
        for x in numbers { sum += x; push(numbers, x); }
        let amount = numbers.len();
        change(numbers);
        let first = numbers[0];
        let last = numbers[numbers.length - 1];
        let floating: Array<Float> = [1; 3];
        floating[1] *= 2;
        wait_ticks(1);
      }
      fn change(a: Array<Int>) { a[0] += 5; a[len(a) - 1] = 9; }
      fn factorial(n: Int) -> Int {
        if n == 0 { return 1; }
        else if n < 0 { return 0; }
        else { return n * factorial(n-1); }
      }`)
    expect(read('sum')).toBe(10n)
    expect(read('amount')).toBe(8n)
    expect(read('first')).toBe(6n)
    expect(read('last')).toBe(9n)
    expect(read('floating')).toMatchObject({ element: 'Float', items: [1, 2, 1] })
  })
  it('preserves earlier operands across lazy boolean branches and evaluates subscripts once', () => {
    const { read } = run(`
      fn next(i: Array<Int>) -> Int { i[0] += 1; return i[0]-1; }
      fn choose(x: Int, a: Bool, b: Bool) -> Int { if a && !b { return x; } return 0; }
      spell Logic() {
        let i = [0];
        let flags = [true, 1 == 2 && 1 / 0 == 4, false || true];
        flags[next(i)] = false || flags[2];
        let result = choose(42, true || 1 / 0 == 0, false && next(i) == 2);
        let count = i[0];
        wait_ticks(1);
      }`)
    expect(read('flags')).toMatchObject({ items: [true, false, true] })
    expect(read('result')).toBe(42n)
    expect(read('count')).toBe(1n)
  })
  it('evaluates named arguments in source order and supports forward and mutual recursion', () => {
    const { read } = run(`
      fn even(n: Int) -> Bool { if n == 0 { return true; } return odd(n-1); }
      fn combine(x: Int, y: Int) -> Int { return x * 10 + y; }
      fn take(counter: Array<Int>) -> Int { counter[0] += 1; return counter[0]; }
      spell Demo() {
        let i = [0];
        let result = combine(y: take(i), x: take(i));
        let ok = even(result);
        wait_ticks(1);
      }
      fn odd(n: Int) -> Bool { if n == 0 { return false; } return even(n-1); }`)
    expect(read('result')).toBe(21n)
    expect(read('ok')).toBe(false)
  })
  it('passes only free variables, including transitive captures, into independent child snapshots', () => {
    const impacts: Value[] = []
    const { vm, ir } = run(`
      spell Arc(t: Entity) {
        let offset = [10];
        let unused = 32;
        parallel for i in [1, 2] {
          let twice = 2 * i;
          offset[0] += twice;
          t.on_collision(|e| {
            let x = offset[0] + i;
            apply_impulse(e.entity, vec3(x, twice, 0));
          });
        }
        offset[0] = 999;
        wait_ticks(1);
        unsubscribe(t);
      }`, (name, args) => {
      if (name === 'apply_impulse') impacts.push(args[1])
      return undefined
    })
    expect(ir.functions.map(fn => fn.kind)).toEqual(['spell', 'parallel', 'event'])
    expect(ir.functions[1].slots.slice(0, 3).map(s => s.name)).toEqual(['i', 'offset', 't'])
    expect(ir.functions[2].slots.slice(0, 4).map(s => s.name)).toEqual(['e', 'offset', 'i', 'twice'])
    expect(vm.inspect().subscriptions).toBe(2)
    vm.tick([{ kind: 'CollisionEvent', entity: target, other, point: vec3(0, 0, 0), normal: vec3(1, 0, 0), speed: 1 }])
    expect(vm.inspect().status).toBe('completed')
    expect(impacts).toEqual([vec3(13, 2, 0), vec3(16, 4, 0)])
  })
  it('expands the impulse effect into guarded and metered host calls', () => {
    const impacts: (readonly Value[])[] = []
    let dynamic = false
    const { vm } = run('spell Arc(t: Entity) { on_collision(t, |e| release(Impulse, e)); }', (name, args) => {
      if (name === 'is_dynamic') return dynamic
      if (name === 'apply_impulse') impacts.push(args)
    })
    const event = { kind: 'CollisionEvent' as const, entity: target, other, point: vec3(0, 0, 0), normal: vec3(1, 0, 0), speed: 3 }
    vm.tick([event])
    expect(impacts).toEqual([])
    dynamic = true
    vm.tick([event])
    expect(impacts).toEqual([[other, vec3(-3, -0, -0)]])
    vm.stop()
  })
})
