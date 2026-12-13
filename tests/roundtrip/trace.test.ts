import { expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { changeConstant, decode, deserialize, encode, renderSvg, serialize } from '../../src/circle'
import { connectionIndex, traceActivity } from '../../src/circle/activity'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type HostAPI, type ProgramIR } from '../../src/contracts'
import { createVM } from '../../src/vm'

const host: HostAPI = {
  entityCount: 0, isAlive: () => true,
  clearCast() {}, call() { throw new Error('这段程序无需调用物理引擎。') },
}

it('从导出的 JSON 和 SVG 运行相同碰撞输入，逐条比对 VM 轨迹与资源快照', () => {
  const ir = compile(`
    fn scale(x: Int) -> Int { return x + 1; }
    spell Echo(t: Entity) {
      let ticks = [1, 2, 3];
      on_collision(t, |hit| { if hit.speed > 0.0 { wait_ticks(scale(ticks[0])); } });
      parallel for i in ticks { wait_ticks(i); }
      unsubscribe(t);
    }
  `).ir!
  const graph = encode(ir)
  const target: EntityHandle = { kind: 'Entity', id: 3, generation: 1 }
  const run = (program: ProgramIR) => {
    const vm = createVM(emit(program), host)
    vm.start(target)
    vm.tick()
    vm.tick([{ kind: 'CollisionEvent', entity: target, other: target, point: vec3(0, 0, 0), normal: vec3(0, 1, 0), speed: 1 }])
    for (let i = 0; i < 8 && vm.status === 'running'; i++) vm.tick()
    expect(vm.status).toBe('completed')
    expect(vm.trace.some(t => t.op === 'CALL')).toBe(true)
    return { trace: vm.trace, snapshot: vm.inspect() }
  }
  const expected = run(ir)
  expect(run(decode(deserialize(serialize(graph))))).toEqual(expected)
  expect(run(decode(deserialize(renderSvg(graph))))).toEqual(expected)
  const activity = traceActivity(connectionIndex(graph), expected.trace)
  expect([...activity.edges].some(e => e.kind === 'event')).toBe(true)
})

it('按任务跟踪交错的并行分支，只有实际执行的控制边和数据边被点亮', () => {
  const graph = encode(compile('spell S(){ parallel for i in 0..3 { if true { wait_ticks(i); } else { wait_ticks(8); } } }').ir!)
  const vm = createVM(emit(decode(graph)), host)
  vm.start()
  vm.tick()
  const branch = graph.nodes.find(n => n.op === 'BRANCH' && graph.scopes.some(s => s.id === n.scope && s.kind === 'parallel'))!
  const index = connectionIndex(graph)
  const { edges, nodes } = traceActivity(index, vm.trace)
  const [yes, no] = index.outgoing.get(branch.id)!
  expect(nodes.has(branch.id)).toBe(true)
  expect(edges.has(yes)).toBe(true)
  expect(edges.has(no)).toBe(false)
  expect([...edges].some(e => e.kind === 'data')).toBe(true)
  expect([...edges].some(e => e.fromPort === 'fork')).toBe(true)
})

it('直接修改符文常量、重新验证并运行，改变真实 VM 等待时长', () => {
  const graph = encode(compile('spell S(){ wait_ticks(2); }').ir!)
  const id = graph.nodes[0].id
  const edited = changeConstant(deserialize(serialize(graph)), id, '23')
  const run = (g: typeof graph) => {
    const vm = createVM(emit(decode(g)), host)
    vm.start()
    vm.tick()
    expect(vm.trace[0].nodeId).toBe(id)
    const wake = vm.inspect().tasks[0].wakeTick
    expect(wake).toBeDefined()
    return wake!
  }
  expect(run(edited) - run(graph)).toBe(21)
})
