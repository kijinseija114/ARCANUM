import type { IRFunction, IRNode, Literal, ProgramIR, ValueType } from '../contracts'
import { assertValidIR } from '../ir'
import {
  LIMIT, ProgramError, atNode, check, declarations, dispatch, instruction, list, shape,
  terminator, validId, validType,
} from '../ir/checks'
import {
  ports, targetPort, type MagicCircle, type RuneEdge, type RuneFunction, type RuneNode, type RunePort,
} from './model'

function signature<T extends IRFunction | RuneFunction>(f: T) {
  return {
    id: f.id, name: f.name, kind: f.kind, scope: f.scope, result: f.result,
    paramCount: f.paramCount, slots: f.slots.map(s => ({ ...s })), entry: f.entry,
  }
}

// Copy just the operation and its immediate arguments. In particular, function
// IDs on dispatch operations are *only* represented by outgoing edges.
function operation(n: IRNode | RuneNode) {
  const op: Omit<IRNode, 'args' | 'targets'> = { id: n.id, op: n.op, type: n.type }
  if (n.span) op.span = { ...n.span }
  if (n.literal !== undefined) op.literal = n.literal
  if (n.slot !== undefined) op.slot = n.slot
  if (!dispatch(n.op) && n.name !== undefined) op.name = n.name
  return op
}

export function encode(ir: ProgramIR): MagicCircle {
  assertValidIR(ir)
  const heads = new Map<string, string>()
  const entries = new Map<string, string>()
  const functions = ir.functions.map(f => ({
    ...signature(f),
    blocks: f.blocks.map(b => {
      const head = b.nodes[0].id
      heads.set(b.id, head)
      if (f.entry === b.id) entries.set(f.id, head)
      return { id: b.id, scope: b.scope, head }
    }),
  }))
  const nodes: RuneNode[] = []
  const edges: RuneEdge[] = []
  for (const f of ir.functions) for (const b of f.blocks) {
    const types = new Map<string, ValueType>()
    b.nodes.forEach((n, i) => {
      const args = n.args.map(id => types.get(id)!)
      const entry = entries.get(f.id) === n.id ? f.kind : undefined
      nodes.push({ ...operation(n), scope: b.scope, ...ports(n, args, entry) })
      types.set(n.id, n.type)
      n.args.forEach((from, index) => edges.push({
        kind: 'data', from, fromPort: 'value', to: n.id, toPort: 'arg' + index,
      }))
      const control = (fromPort: string, to: string) => {
        edges.push({ kind: 'control', from: n.id, fromPort, to, toPort: 'in' })
      }
      if (n.op === 'JUMP') control('jump', heads.get(n.targets![0])!)
      else if (n.op === 'BRANCH') {
        control('yes', heads.get(n.targets![0])!)
        control('no', heads.get(n.targets![1])!)
      } else if (n.op !== 'RET') control('next', b.nodes[i + 1].id)
      if (n.op === 'CALL' || n.op === 'FORK' || n.op === 'SUBSCRIBE') {
        const port = targetPort[n.op]
        edges.push({
          kind: n.op === 'SUBSCRIBE' ? 'event' : 'control',
          from: n.id, fromPort: port, to: entries.get(n.name!)!, toPort: port,
        })
      }
    })
  }
  return {
    version: 1, entry: ir.entry, mana: ir.mana, scopes: ir.scopes.map(s => ({ ...s })), functions, nodes, edges,
  }
}

function portMap(list: RunePort[]) {
  const map = new Map<string, RunePort>()
  for (const p of list) {
    shape(p, 'id kind type')
    validId(p.id)
    check(!map.has(p.id), '同侧端口重复。', 'E_PORT')
    map.set(p.id, p)
  }
  return map
}

function comparePorts(actual: Map<string, RunePort>, expected: RunePort[]): void {
  check(actual.size === expected.length, '端口数量错误。', 'E_PORT')
  for (const p of expected) {
    const got = actual.get(p.id)
    check(got && p.kind === got.kind && p.type === got.type, '端口 ' + p.id + ' 缺失或类型不匹配。', 'E_PORT')
  }
}

function readPorts(node: RuneNode, entry?: RuneFunction['kind']) {
  list(node.inputs, LIMIT.args + 2, '输入端口', 1)
  list(node.outputs, 3, '输出端口')
  const inputs = portMap(node.inputs)
  const outputs = portMap(node.outputs)
  const argTypes: ValueType[] = []
  for (let i = 0; inputs.has('arg' + i); i++) {
    const t = inputs.get('arg' + i)!.type
    check(t !== 'Flow', '数据端口不能传递控制流。', 'E_PORT')
    validType(t)
    argTypes.push(t)
  }
  const spec = ports(node, argTypes, entry)
  comparePorts(inputs, spec.inputs)
  comparePorts(outputs, spec.outputs)
  return {
    node, inputs, outputs, args: new Array<string>(argTypes.length).fill(''),
    destinations: new Map<string, string>(), consumers: [] as string[], remaining: argTypes.length,
  }
}
type Junction = ReturnType<typeof readPorts>

function link(map: Map<string, Junction>, e: RuneEdge): void {
  shape(e, 'kind from fromPort to toPort')
  validId(e.from)
  validId(e.to)
  validId(e.fromPort)
  validId(e.toPort)
  const from = map.get(e.from)
  const to = map.get(e.to)
  check(from && to, '悬空连线 ' + e.from + ' → ' + e.to + '。', 'E_DANGLING')
  const out = from.outputs.get(e.fromPort)
  const input = to.inputs.get(e.toPort)
  check(out && input && out.type === input.type && e.kind === input.kind && out.kind === e.kind,
    '连线两端的端口不存在或类型不一致。', 'E_PORT')
  if (e.kind === 'data') {
    const i = Number(e.toPort.slice(3))
    check(!to.args[i], '数据输入端口只能连接一个值。', 'E_PORT')
    to.args[i] = e.from
    from.consumers.push(e.to)
  } else {
    const target = ['call', 'fork', 'collision'].includes(e.fromPort) ? e.fromPort : 'in'
    check(e.toPort === target, '控制流或事件流连接到了错误的入口。', 'E_CONTROL')
    check(!from.destinations.has(e.fromPort), '每个控制或事件输出端口只能连接一个目标。', 'E_CONTROL')
    from.destinations.set(e.fromPort, e.to)
  }
}

// Kahn's algorithm runs on value edges only. Loop back edges, event listeners
// and recursive calls are deliberately not treated as data dependencies.
function checkDependencies(map: Map<string, Junction>): void {
  const ready: Junction[] = []
  for (const j of map.values()) {
    check(!j.args.includes(''), '符文 ' + j.node.id + ' 有未连接的数据输入，值未定义。', 'E_VALUE')
    for (const port of j.outputs.values()) {
      check(port.kind === 'data' || j.destinations.has(port.id),
        '符文 ' + j.node.id + ' 的控制或事件端口 ' + port.id + ' 未连接。', 'E_CONTROL')
    }
    if (!j.remaining) ready.push(j)
  }
  let count = 0
  while (ready.length) {
    count++
    for (const id of ready.pop()!.consumers) {
      const next = map.get(id)!
      if (--next.remaining === 0) ready.push(next)
    }
  }
  check(count === map.size, '数据依赖成环，请检查操作数来源。', 'E_CYCLE')
}

export function decode(graph: MagicCircle): ProgramIR {
  declarations(graph, true)
  list(graph.nodes, LIMIT.nodes, '符文', 1)
  list(graph.edges, LIMIT.nodes * 2 + LIMIT.operands, '连线')
  const heads = new Map<string, string>()
  const entries = new Map<string, RuneFunction>()
  for (const f of graph.functions) for (const b of f.blocks) {
    check(!heads.has(b.head), '基本块不能共用首符文。', 'E_ENTRY')
    heads.set(b.head, b.id)
    if (f.entry === b.id) entries.set(b.head, f)
  }
  const map = new Map<string, Junction>()
  let operands = 0
  for (const n of graph.nodes) {
    try {
      instruction(n, true)
      validId(n.scope)
      check(!map.has(n.id), '符文标识重复。', 'E_DUPLICATE')
      const j = readPorts(n, entries.get(n.id)?.kind)
      operands += j.args.length
      check(operands <= LIMIT.operands, '操作数总数超限。', 'E_LIMIT')
      map.set(n.id, j)
    } catch (error) {
      atNode(error, n)
    }
  }
  for (const edge of graph.edges) link(map, edge)
  checkDependencies(map)

  const visited = new Set<string>()
  const functions = graph.functions.map(f => ({
    ...signature(f),
    blocks: f.blocks.map(b => {
      const nodes: IRNode[] = []
      let id = b.head
      while (true) {
        const j = map.get(id)
        check(j, '基本块入口没有对应的符文。', 'E_ENTRY')
        check(!visited.has(id) && (!nodes.length || !heads.has(id)), '顺序控制流成环、重复进入或跨越基本块。', 'E_CONTROL')
        check(j.node.scope === b.scope, '符文与基本块作用域不一致。', 'E_SCOPE')
        visited.add(id)
        const dest = (port: string) => j.destinations.get(port)!
        const block = (port: string) => {
          const target = heads.get(dest(port))
          check(target, '跳转只能指向基本块首符文。', 'E_CONTROL')
          return target
        }
        const n: IRNode = { ...operation(j.node), args: j.args }
        if (n.op === 'JUMP') n.targets = [block('jump')]
        if (n.op === 'BRANCH') n.targets = [block('yes'), block('no')]
        if (n.op === 'CALL' || n.op === 'FORK' || n.op === 'SUBSCRIBE') {
          const target = entries.get(dest(targetPort[n.op]))
          check(target, '调用或事件未连接到函数入口。', 'E_ENTRY')
          n.name = target.id
        }
        nodes.push(n)
        if (terminator(n.op)) break
        id = dest('next')
      }
      return { id: b.id, scope: b.scope, nodes }
    }),
  }))
  check(visited.size === map.size, '存在脱离控制流的符文。', 'E_CONTROL')
  const ir: ProgramIR = {
    version: 1, entry: graph.entry, mana: graph.mana, functions, scopes: graph.scopes.map(s => ({ ...s })),
  }
  assertValidIR(ir)
  return ir
}

// A short-lived pair for one synchronous build. No caching by graph identity:
// a caller may mutate a graph between requests, so decode every new input.
export class DecodedCircle {
  readonly ir: ProgramIR
  constructor(readonly graph: MagicCircle) {
    this.ir = decode(graph)
  }
}

export function decodeEdit(graph: MagicCircle, nodeId: string, literal: Literal) {
  const node = graph.nodes.find(n => n.id === nodeId)
  if (node?.op !== 'CONST') throw new ProgramError('仅可修改存在的常量符文。', 'E_LITERAL')
  const next = { ...graph, nodes: graph.nodes.map(n => n === node ? { ...n, literal } : n) }
  return new DecodedCircle(next)
}

export function changeConstant(graph: MagicCircle, nodeId: string, literal: Literal): MagicCircle {
  return decodeEdit(graph, nodeId, literal).graph
}
