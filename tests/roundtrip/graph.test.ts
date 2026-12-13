import { describe, expect, it } from 'vitest'
import { emit, verify } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { examples } from '../../src/examples'
import { changeConstant, decode, deserialize, encode, serialize, validateIR, type MagicCircle } from '../../src/circle'

function program(source: string) {
  const result = compile(source)
  expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([])
  return result.ir!
}
const sample = 'spell 观星() { mana_limit(128); let t = 7 - 2; wait_ticks(t); }'
const branch = 'spell 折光() { if true { wait_ticks(7); } else { wait_ticks(9); } }'
const events = 'spell 叠影(t: Entity) { on_collision(t, |a| { wait_ticks(1); }); on_collision(t, |b| { wait_ticks(2); }); }'

describe('可逆符文图', () => {
  it.each(examples)('$name：源码 → IR → 图 → JSON → 图 → IR → 字节码', ({ source }) => {
    const ir = program(source)
    const graph = encode(ir)
    const json = serialize(graph)
    expect(json).not.toMatch(/"(?:source|bytecode|ir|targets|args|order|index)":/)
    const recovered = deserialize(json)
    recovered.nodes.reverse()
    recovered.edges.reverse()
    recovered.nodes.forEach(n => { n.inputs.reverse(); n.outputs.reverse() })
    const restored = decode(recovered)
    expect(restored).toEqual(ir)
    expect(emit(restored)).toEqual(emit(ir))
    expect(verify(emit(restored))).toEqual([])
  })

  it('调换操作数连线改变 SUB 的输入顺序', () => {
    const ir = program(sample)
    const graph = encode(ir)
    const sub = graph.nodes.find(n => n.op === 'SUB')!
    const [a, b] = graph.edges.filter(e => e.kind === 'data' && e.to === sub.id)
    a.toPort = 'arg1'
    b.toPort = 'arg0'
    expect(decode(graph).functions[0].blocks[0].nodes.find(n => n.id === sub.id)!.args).toEqual([b.from, a.from])
  })

  it('顺序由 next 连线和块首入口决定', () => {
    const graph = encode(program(sample))
    const [a, b, sub] = graph.nodes
    graph.functions[0].blocks[0].head = b.id
    graph.edges.find(e => e.from === b.id && e.fromPort === 'next')!.to = a.id
    graph.edges.find(e => e.from === a.id && e.fromPort === 'next')!.to = sub.id
    expect(decode(graph).functions[0].blocks[0].nodes.slice(0, 2).map(n => n.id)).toEqual([b.id, a.id])
  })

  it('改变 BRANCH 目的端和事件边可以重建不同程序', () => {
    const ir = program(branch)
    const graph = encode(ir)
    const [yes, no] = graph.edges.filter(e => e.fromPort === 'yes' || e.fromPort === 'no')
    ;[yes.to, no.to] = [no.to, yes.to]
    expect(decode(graph).functions[0].blocks[0].nodes.at(-1)!.targets)
      .toEqual(ir.functions[0].blocks[0].nodes.at(-1)!.targets!.toReversed())
    const subscriptions = encode(program(events))
    const event = subscriptions.edges.filter(e => e.kind === 'event')
    expect(event).toHaveLength(2)
    event[0].to = event[1].to
    const callbacks = decode(subscriptions).functions[0].blocks[0].nodes.filter(n => n.op === 'SUBSCRIBE')
    expect(callbacks[0].name).toBe(callbacks[1].name)
  })

  it('修改常量会重新验证，原图保持不变，保留 -0 和大整数', () => {
    const graph = encode(program(sample))
    const id = graph.nodes[0].id
    const big = ((1n << 4096n) - 1n).toString()
    const edited = changeConstant(graph, id, big)
    expect(emit(decode(deserialize(serialize(edited)))).instructions[0].literal).toBe(big)
    expect(graph.nodes[0].literal).toBe('7')
    for (const bad of [1, '01', '-0', '+1', '1.5', '١', '1e2', (1n << 4096n).toString()]) {
      expect(() => changeConstant(graph, id, bad)).toThrow(/Int/)
    }
    const floating = encode(program('spell S() { let d = 2.0; }'))
    const signed = changeConstant(floating, floating.nodes[0].id, -0)
    expect(deserialize(serialize(signed)).nodes[0].literal).toBe(-0)
    expect(() => changeConstant(signed, signed.nodes[0].id, Infinity)).toThrow(/Float/)
  })
})

describe('拒绝损坏或恶意的输入', () => {
  const attacks: [string, (g: MagicCircle) => void, RegExp][] = [
    ['入口', g => { g.entry = 'missing' }, /入口/],
    ['块首', g => { g.functions[0].blocks[0].head = 'missing' }, /入口/],
    ['操作码', g => { Object.assign(g.nodes[0], { op: 'EVAL' }) }, /操作码/],
    ['悬空', g => { g.edges[0].to = 'missing' }, /悬空/],
    ['端口', g => { g.edges[0].fromPort = 'missing' }, /端口/],
    ['伪造类型', g => { g.nodes[2].inputs[1].type = 'Float' }, /端口/],
    ['重复节点', g => { g.nodes.push(g.nodes[0]) }, /重复/],
    ['重复赋值', g => { g.edges.push(g.edges.find(e => e.kind === 'data')!) }, /只能/],
    ['未定义值', g => { g.edges.splice(g.edges.findIndex(e => e.kind === 'data'), 1) }, /未定义/],
    ['数据依赖环', g => { g.edges.find(e => e.kind === 'data')!.from = g.nodes[2].id }, /成环/],
    ['顺序环', g => { g.edges[0].to = g.nodes[0].id }, /控制流/],
    ['跨作用域', g => { g.nodes[0].scope = 'missing' }, /作用域/],
    ['未初始化', g => {
      g.functions[0].slots.push({ name: 'other', type: 'Int' })
      g.nodes.find(n => n.op === 'LOAD')!.slot = 1
    }, /未初始化/],
    ['未定义槽位', g => { g.nodes.find(n => n.op === 'LOAD')!.slot = -1 }, /槽位/],
    ['额外负载', g => { Object.assign(g.nodes[1], { args: ['unused'] }) }, /字段/],
    ['法力', g => { g.mana = 32769 }, /法力/],
    ['版本', g => { Object.assign(g, { version: 0 }) }, /版本/],
  ]
  it.each(attacks)('%s', (_, tamper, expected) => {
    const g = encode(program(sample))
    tamper(g)
    expect(() => decode(g)).toThrow(expected)
    expect(() => deserialize(JSON.stringify(g))).toThrow(expected)
  })

  it('拒绝深嵌套、错误结构、作用域环和悬空事件', () => {
    for (const text of ['['.repeat(100_000), '{}', 'null', '[1]', '{"__proto__":{}}', 'not json']) {
      expect(() => deserialize(text)).toThrow(/[\u4e00-\u9fa5]/)
    }
    const graph = encode(program(events))
    graph.scopes[1].parent = graph.scopes[1].id
    expect(() => decode(graph)).toThrow(/成环/)
    const missing = encode(program(events))
    missing.edges = missing.edges.filter(e => e.kind !== 'event')
    expect(() => decode(missing)).toThrow(/事件/)
  })

  it('分支汇合点的每条可达路径都必须赋值', () => {
    const ir = program('spell S() { var t = 1; if false { t = 2; } wait_ticks(t); }')
    const block = ir.functions[0].blocks[0]
    block.nodes = block.nodes.filter(n => n.op !== 'STORE')
    expect(validateIR(ir)[0]).toMatchObject({ code: 'E_UNINITIALIZED', severity: 'error' })
  })

  it('禁止跳到其他函数或跳入块中间', () => {
    const g = encode(program('fn foo() {} ' + branch))
    const e = g.edges.find(edge => edge.fromPort === 'yes')!
    e.to = g.functions[0].blocks[0].head
    expect(() => decode(g)).toThrow(/当前函数/)
    e.to = g.nodes.find(n => n.op === 'WAIT')!.id
    expect(() => decode(g)).toThrow(/首符文/)
  })
})
