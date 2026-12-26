import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { compile } from '../../src/compiler'
import { createVM } from '../../src/vm'
import { emit, verify } from '../../src/bytecode'
import { changeConstant, decode, deserialize, encode, serialize, type MagicCircle } from '../../src/circle'
import { createWorld } from '../../src/world'
import { examples } from '../../src/examples'
import type { Simulation, VirtualMachine } from '../../src/contracts'

function graphFrom(source: string) {
  const result = compile(source)
  expect(result.diagnostics).toEqual([])
  expect(result.ir).toBeDefined()
  return encode(result.ir!)
}

let world: Simulation
beforeEach(async () => { world = await createWorld() })
afterEach(() => world.dispose())
function start(graph: MagicCircle) {
  const code = emit(decode(graph))
  expect(verify(code)).toEqual([])
  const vm = createVM(code, world)
  vm.start(world.focus)
  return vm
}
function advance(vm: VirtualMachine) {
  vm.tick(world.frame.collisions)
  if (vm.status === 'trapped') throw new Error(JSON.stringify(vm.inspect().trap))
  return world.step()
}

describe('示例源码经符文图、字节码、VM 到 Rapier', () => {
  for (const example of examples) {
    it(example.name, () => {
      const graph = graphFrom(example.source)
      const vm = start(deserialize(serialize(graph)))
      const seen = new Set<string>()
      const populations: number[] = []
      let peak = 0, callbacks = 0, impulse = 0, closest = Infinity, tick = 0
      let before = 0
      let waterKg = 0
      while (vm.status === 'running' && tick++ < 1801) {
        const snap = advance(vm)
        if (snap.water?.length) waterKg = Math.max(waterKg, snap.water.reduce((m, p) => m + p.kg, 0))
        const live = snap.bodies.filter(b => b.role === 'summoned')
        if (before === 0 && live.length) populations.push(live.length)
        before = live.length
        peak = Math.max(peak, live.length)
        for (const body of live) seen.add(body.handle.id.toString())
        for (const effect of snap.effects) {
          if (effect.type === 'particles') callbacks++
          if (effect.type === 'impulse') impulse++
        }
        const cube = snap.bodies.find(b => b.role === 'test')!
        closest = Math.min(closest, Math.hypot(cube.position.x, cube.position.z))
      }
      expect(vm.status).toBe('completed')
      expect(vm.inspect()).toMatchObject({ heap: 0, entities: 0, tasks: [], subscriptions: 0, events: [] })
      expect(world.entityCount).toBe(0)
      expect(tick).toBeGreaterThan(30)
      switch (example.name) {
        case 'CelestialStorm': expect(peak).toBe(32); expect(callbacks).toBeGreaterThanOrEqual(32 * 14); break
        case 'GravityWell': expect(closest).toBeLessThan(2.5); break
        case 'AutonomousBlades': expect(peak).toBe(6); expect(callbacks).toBeGreaterThan(0); break
        case 'Aegis': expect(impulse).toBeGreaterThanOrEqual(10); break
        case 'FractalGenesis': expect(peak).toBe(63); break
        case 'Runoff':
          expect(waterKg).toBeCloseTo(.5, 6)
          expect(world.frame.water).toEqual([])
          expect(impulse).toBe(2)
          break
        case 'ArcaneLife':
          expect(peak).toBe(5)
          expect(seen.size).toBe(16 * 5)
          expect(populations[0]).toBe(5)
          break
      }
    }, 15000)
  }
})

it('不保留源码，重载符文图得到相同指令轨迹和物理结果，编辑 CONST 后速度改变', () => {
  const disk = serialize(graphFrom(`spell Updraft(target: Entity) {
    let power = 9.75;
    apply_impulse(target, vec3(0, power, 0));
  }`))
  expect(disk).not.toContain('let power')
  expect(disk).not.toContain('apply_impulse(target')
  const run = (graph: MagicCircle) => {
    world.reset()
    const vm = start(graph)
    advance(vm)
    const body = world.frame.bodies.find(b => b.role === 'focus')!
    return { trace: vm.trace.map(({ nodeId, op, pc, gas, mana }) => ({ nodeId, op, pc, gas, mana })), velocity: body.velocity.y }
  }
  const original = run(deserialize(disk))
  const restored = deserialize(disk)
  expect(run(restored)).toEqual(original)
  const n = restored.nodes.find(n => n.literal === 9.75)!
  const edited = run(changeConstant(restored, n.id, 19.5))
  // Doubled initial momentum, then quadratic drag and the crystal's suspension.
  const initial = 19.5 / 2
  const k = .5 * 1.225 * .53 * Math.PI * .76 ** 2 / 2
  expect(edited.velocity).toBeCloseTo(initial / (1 + k * initial / 60) / (1 + .95 / 60), 4)
  expect(edited.velocity).toBeLessThan(original.velocity * 2)
  expect(restored.nodes.find(v => v.id === n.id)?.literal).toBe(9.75)
})

it('新写的接触回调在后续 tick 执行，产生可观测的冲量和粒子', () => {
  const graph = graphFrom(`spell Pearl(target: Entity) {
    let drop = summon(Stone, vec3(1.5, 2.5, 0));
    on_collision(drop, |e| {
      apply_impulse(target, vec3(0, 3, 0));
      emit_particles(e.point, color(1, 0.5, 0), 19);
      destroy(e.entity);
    });
    wait_ticks(90);
  }`)
  const vm = start(graph)
  let hit = -1, callback = -1
  while (vm.status === 'running') {
    const frame = advance(vm)
    if (frame.collisions.some(e => e.entity.id > 9 && e.other.id === 0)) hit = frame.tick
    if (frame.effects.some(e => e.type === 'particles' && e.strength === 19)) {
      callback = frame.tick
      expect(frame.bodies.find(b => b.role === 'focus')!.velocity.y).toBeGreaterThan(1)
    }
  }
  expect(hit).toBeGreaterThan(0)
  expect(callback).toBe(hit + 1)
})

it('中途停止和资源异常均可释放世界及订阅', () => {
  for (const budget of [24576, 40]) {
    const vm = start(graphFrom(`spell Pressure() {
      mana_limit(${budget});
      let orb = summon(Light, vec3(1, 2, 3));
      on_collision(orb, |e| { wait_ticks(1); });
      while true { wait_ticks(1); }
    }`))
    advance(vm)
    expect(vm.inspect().subscriptions).toBe(1)
    if (budget === 40) {
      for (let i = 0; i < 10; i++) vm.tick()
      expect(vm.inspect().trap?.code).toMatch(/MANA/)
    } else vm.stop()
    expect(vm.inspect()).toMatchObject({ heap: 0, entities: 0, tasks: [], subscriptions: 0 })
    expect(world.entityCount).toBe(0)
    world.reset()
    expect(world.frame.tick).toBe(0)
  }
})

it('天体风暴的源参数和图常量都能控制实际轨道半径，单个符文可查询累计开销', () => {
  const script = examples[0].source
  const original = graphFrom(script)
  const edited = graphFrom(script.replace('let radius = 5.0;', 'let radius = 3.0;'))
  const radius = original.nodes.find(n => n.type === 'Float' && n.literal === 5)!
  const rune = original.nodes.find(n => n.name === 'summon')!
  const saved = deserialize(readFileSync(new URL('../../docs/examples/CelestialStorm-R3.svg', import.meta.url), 'utf8'))
  for (const [graph, expected] of [[original, 5], [edited, 3], [changeConstant(original, radius.id, 3), 3], [saved, 3]] as const) {
    world.reset()
    const vm = start(graph)
    for (let tick = 0; tick < 90; tick++) advance(vm)
    const focus = world.frame.bodies.find(b => b.role === 'focus')!.position
    const amber = world.frame.bodies.filter(b => b.role === 'summoned' && b.color.r === 1)
    expect(amber.length).toBe(16)
    for (const { position: p } of amber) {
      expect(Math.abs(Math.hypot(p.x - focus.x, p.z - focus.z) - expected)).toBeLessThan(.04)
    }
    const blue = world.frame.bodies.filter(b => b.role === 'summoned' && b.color.r !== 1)
    expect(blue).toHaveLength(16)
    for (const { position: p } of blue) {
      expect(Math.abs(Math.hypot(p.x - focus.x, p.z - focus.z) - expected - 1.2)).toBeLessThan(.04)
    }
    expect(vm.trace.some(t => t.nodeId === radius.id)).toBe(false)
    expect(vm.profile(radius.id)).toMatchObject({ calls: 1, gas: 1, mana: 0 })
    expect(vm.profile(rune.id)).toMatchObject({ calls: 32, mana: 32 * 32 })
    vm.stop()
    vm.start(world.focus)
    expect(vm.profile(rune.id)).toBeUndefined()
    vm.stop()
  }
})

it('康威滑翔机每四代沿对角线移动一格，验证实体布局而非只比较数量', () => {
  const vm = start(graphFrom(examples[5].source))
  const seeds = [[2, 1], [3, 2], [1, 3], [2, 3], [3, 3]]
  let generations = 0
  while (vm.status === 'running') {
    const frame = advance(vm)
    if (!frame.effects.some(e => e.type === 'summon')) continue
    const cells = frame.bodies.filter(b => b.role === 'summoned')
    if (generations % 4 === 0) {
      const step = generations / 4
      const expected = seeds.map(([x, y]) => ((y + step) % 7) * 7 + (x + step) % 7).sort()
      const actual = cells.map(({ position: p }) => {
        const x = Math.round(p.x / .86 + 3)
        const y = Math.round(3 - (p.y - 3.65) / .86)
        return y * 7 + x
      }).sort()
      expect(actual).toEqual(expected)
    }
    generations++
  }
  expect(generations).toBe(16)
})

it('无静态循环次数限制的二计数器程序能按输入状态分支并完全转移计数', () => {
  const vm = start(graphFrom(`spell Counters(target: Entity) {
    var a = 137;
    var b = 0;
    var pc = 0;
    while true {
      if pc == 0 {
        if a == 0 { break; }
        a -= 1;
        pc = 1;
      } else {
        b += 1;
        pc = 0;
      }
    }
    set_velocity(target, vec3(0, to_float(b) / 137.0, 0));
  }`))
  const f = advance(vm)
  expect(vm.status).toBe('completed')
  expect(f.bodies.find(b => b.role === 'focus')!.velocity.y).toBeCloseTo(1, 1)
})

it('原始 64 任务示例从同一高空位置进入轨道，维持费耗尽后释放所有碰撞订阅', () => {
  const graph = graphFrom(`spell CelestialStorm(target: Entity) {
    mana_limit(8192);
    let origin = target.position + vec3(0, 30, 0);

    parallel for i in 0..64 {
        let orb = summon(Light, origin);
        orb.orbit(target, radius: 12, speed: 2.0);
        orb.on_collision(|e| release(Impulse, e));
    }
  }`)
  const vm = start(deserialize(serialize(graph)))
  for (let i = 0; i < 60; i++) advance(vm)
  expect(vm.inspect()).toMatchObject({ entities: 64, subscriptions: 64, status: 'running' })
  const bodies = world.frame.bodies.filter(b => b.role === 'summoned')
  expect(bodies).toHaveLength(64)
  const center = world.frame.bodies.find(b => b.role === 'focus')!.position
  for (const body of bodies) {
    const p = body.position
    expect(p.y - center.y).toBeCloseTo(30, 2)
    expect(Math.hypot(p.x - center.x, p.z - center.z)).toBeCloseTo(12, 1)
  }
  for (let i = 0; i < 80 && vm.status === 'running'; i++) {
    vm.tick(world.frame.collisions)
    if (vm.status === 'running') world.step()
  }
  expect(vm.inspect()).toMatchObject({
    status: 'trapped', trap: { code: 'MANA_LIMIT' }, entities: 0, subscriptions: 0, heap: 0, tasks: [], events: [],
  })
  expect(world.entityCount).toBe(0)
})
