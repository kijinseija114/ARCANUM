import type { IRScope, Literal, LocalSlot, SourceSpan, ValueType } from '../contracts'
import { check, LIMIT, shape } from '../ir/checks'
import type { FlowKind, MagicCircle, RuneBlock, RuneFunction, RuneNode, RunePort } from './model'

// A small, inert XML subset for our portable SVG. Never inject received markup
// into a page or ask a renderer to load it. DTDs, CSS, external references,
// scripts, images and processing instructions are outside this interchange format.
const allowed = new Set([
  'svg', 'defs', 'g', 'path', 'circle', 'polygon', 'line', 'ellipse', 'use', 'title', 'desc',
  'linearGradient', 'radialGradient', 'stop', 'marker',
])
const entities = new Map([['amp', '&'], ['quot', '"'], ['apos', "'"], ['lt', '<'], ['gt', '>']])
type Attributes = Record<string, string>
function* elements(text: string): Generator<[string, Attributes]> {
  check(typeof text === 'string' && text.length <= LIMIT.svg, '无效的 SVG 或文件过大。', 'E_LIMIT')
  const open = /<(\/?)([A-Za-z]+)\b/y
  const attribute = /\s+([\w:-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
  const end = /\s*(\/?)>/y
  const stack: string[] = []
  let cursor = 0, root = false, count = 0
  while (cursor < text.length) {
    const start = text.indexOf('<', cursor)
    const contents = text.slice(cursor, start < 0 ? undefined : start)
    check(!contents.trim() || stack.at(-1) === 'title' || stack.at(-1) === 'desc', 'SVG 含无效文本。')
    if (start < 0) break
    if (!root && start === 0 && text.startsWith('<?xml ')) {
      const tail = text.indexOf('?>')
      check(tail > 0 && tail < 256 && !text.slice(1, tail).includes('<'), '无效的 XML 声明。')
      cursor = tail + 2
      continue
    }
    open.lastIndex = start
    const tag = open.exec(text)
    check(tag && allowed.has(tag[2]), 'SVG 含不支持的元素或声明。', 'E_SVG')
    const name = tag[2]
    cursor = open.lastIndex
    if (tag[1]) {
      end.lastIndex = cursor
      const close = end.exec(text)
      check(close && !close[1] && stack.pop() === name, 'SVG 元素闭合错误。')
      cursor = end.lastIndex
      continue
    }
    check(name === 'svg' ? !root : !!stack.length, 'SVG 根元素错误。')
    root = true
    check(++count <= 1_500_000 && stack.length < 32, 'SVG 图元过多或嵌套过深。', 'E_LIMIT')
    const data: Attributes = Object.create(null)
    let attributes = 0
    while (true) {
      end.lastIndex = cursor
      const closing = end.exec(text)
      if (closing) {
        if (!closing[1]) stack.push(name)
        cursor = end.lastIndex
        break
      }
      attribute.lastIndex = cursor
      const attr = attribute.exec(text)
      check(attr && ++attributes <= 48, 'SVG 属性格式错误。')
      const key = attr[1], value = attr[2] ?? attr[3]
      check(!/^(?:on|style|xml:base)/i.test(key) && (!/href$/i.test(key) || value.startsWith('#'))
        && (!/url\(/i.test(value) || key.startsWith('data-') || /^url\(#[\w.-]+\)$/.test(value)),
      '禁止向 SVG 引入脚本、样式或外部资源。', 'E_SVG')
      if (key.startsWith('data-')) {
        const field = key.slice(5)
        check(!Object.hasOwn(data, field) && value.length <= 2048 && !/&(?!amp;|quot;|apos;|lt;|gt;)/.test(value),
          'SVG 符文属性重复、过长或转义无效。')
        data[field] = value.replace(/&(\w+);/g, (_, entity: string) => entities.get(entity)!)
      }
      cursor = attribute.lastIndex
    }
    if (name === 'svg' || Object.keys(data).length) yield [name, data]
  }
  check(root && stack.length === 0, 'SVG 文件不完整。')
}

function numeric(s: string): number {
  check(typeof s === 'string' && s.length <= 32 && /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)
    && Number.isFinite(Number(s)), 'SVG 数字属性无效。')
  return Number(s)
}

function literal(type: ValueType, s: string): Literal {
  if (type === 'Float') return numeric(s)
  if (type === 'Bool') {
    check(s === 'true' || s === 'false', 'SVG 布尔常量无效。')
    return s === 'true'
  }
  return s
}

function span(s: string): SourceSpan {
  const coords = s.split(' ')
  check(coords.length === 6, 'SVG 源码位置错误。')
  const [start, end, line, column, endLine, endColumn] = coords.map(numeric)
  return { start, end, line, column, endLine, endColumn }
}

// References on the actual glyphs, rings, polygons, port circles and wire
// paths are the only program representation in SVG. No DOM order is needed for
// instructions. Slots carry indices because their positions are semantically significant.
export function readSvg(text: string): MagicCircle {
  const graph: MagicCircle = { version: 1, entry: '', mana: 0, scopes: [], functions: [], nodes: [], edges: [] }
  const functions = new Map<string, RuneFunction>()
  const nodes = new Map<string, RuneNode>()
  const blocks: [string, RuneBlock][] = []
  const slots: [string, number, LocalSlot][] = []
  const ports: [string, string, RunePort][] = []
  for (const [name, a] of elements(text)) {
    if (name === 'svg') {
      shape(a, 'arcanum entry mana')
      check(a.arcanum === '1', '无法识别 SVG 符文图版本。', 'E_VERSION')
      graph.entry = a.entry
      graph.mana = numeric(a.mana)
    } else if (name === 'circle' && 'scope-id' in a) {
      shape(a, 'scope-id name kind', 'parent')
      const s: IRScope = { id: a['scope-id'], kind: a.kind as IRScope['kind'], name: a.name }
      if ('parent' in a) s.parent = a.parent
      graph.scopes.push(s)
    } else if (name === 'g' && 'function-id' in a) {
      shape(a, 'function-id name kind entry scope result params')
      const f: RuneFunction = {
        id: a['function-id'], name: a.name, kind: a.kind as RuneFunction['kind'], scope: a.scope,
        result: a.result as ValueType, paramCount: numeric(a.params), slots: [], entry: a.entry, blocks: [],
      }
      graph.functions.push(f)
      functions.set(f.id, f)
    } else if (name === 'path' && 'slot-index' in a) {
      shape(a, 'slot-index owner name type')
      slots.push([a.owner, numeric(a['slot-index']), { name: a.name, type: a.type as ValueType }])
    } else if (name === 'polygon' && 'block-id' in a) {
      shape(a, 'block-id scope head owner')
      blocks.push([a.owner, { id: a['block-id'], scope: a.scope, head: a.head }])
    } else if (name === 'g' && 'node-id' in a) {
      shape(a, 'node-id op scope type', 'x y name slot literal span')
      const type = a.type as ValueType
      const n: RuneNode = {
        id: a['node-id'], op: a.op as RuneNode['op'], type,
        ...('span' in a ? { span: span(a.span) } : {}),
        ...('literal' in a ? { literal: literal(type, a.literal) } : {}),
        ...('slot' in a ? { slot: numeric(a.slot) } : {}),
        ...('name' in a ? { name: a.name } : {}),
        scope: a.scope, inputs: [], outputs: [],
      }
      nodes.set(n.id, n)
      graph.nodes.push(n)
    } else if (name === 'circle' && 'port' in a) {
      shape(a, 'port side kind owner type')
      ports.push([a.owner, a.side, { id: a.port, kind: a.kind as FlowKind, type: a.type as RunePort['type'] }])
    } else if (name === 'path' && 'edge' in a) {
      shape(a, 'edge from from-port to to-port')
      graph.edges.push({
        kind: a.edge as FlowKind, from: a.from, fromPort: a['from-port'], to: a.to, toPort: a['to-port'],
      })
    } else {
      check(false, '无法识别的 SVG 符文图元。', 'E_SVG')
    }
  }
  for (const [id, b] of blocks) {
    const f = functions.get(id)
    check(f, 'SVG 基本块没有对应函数。')
    f.blocks.push(b)
  }
  for (const [id, i, s] of slots) {
    const f = functions.get(id)
    check(f && Number.isInteger(i) && i >= 0 && i < LIMIT.slots && !f.slots[i], 'SVG 局部槽位无效。')
    f.slots[i] = s
  }
  for (const [id, side, p] of ports) {
    const n = nodes.get(id)
    check(n && (side === 'in' || side === 'out'), 'SVG 端口没有对应符文或方向。')
    if (side === 'in') n.inputs.push(p)
    else n.outputs.push(p)
  }
  return graph
}
