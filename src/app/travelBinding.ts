import { compile } from '../compiler'
import { Diagnostics, StopCompilation } from '../compiler/diagnostics'
import { lex, type Token } from '../compiler/lexer'
import type { CompileResult, IRFunction, IRNode, ProgramIR } from '../contracts'
import sunbloom from '../field/spells/Sunbloom.arc?raw'
import jadeWard from '../field/spells/JadeWard.arc?raw'
import { parseTravelValue, type TravelParameter } from './travelParameters'

const templates = [
  { spell: 'Sunbloom', key: 'petals', label: '花瓣数', min: 1, max: 6, source: sunbloom },
  { spell: 'JadeWard', key: 'count', label: '每圈星数', min: 1, max: 9, source: jadeWard },
] as const

// A parallel task also has a capture named petals/count. Follow the sole
// STORE in the spell itself to the Int constant defining that local.
function initializer(entry: IRFunction, key: string) {
  const slots = entry.slots.filter(s => s.name === key)
  if (slots.length !== 1 || slots[0].type !== 'Int') return
  const slot = entry.slots.indexOf(slots[0])
  const nodes = entry.blocks.flatMap(b => b.nodes)
  const stores = nodes.filter(n => n.op === 'STORE' && n.slot === slot)
  if (stores.length !== 1) return
  return nodes.find(n => n.id === stores[0].args[0] && n.op === 'CONST' && n.type === 'Int')
}

// Worker only. Share the two bundled analyses with the language service, even
// when a diagram is opened first. Never cache a player's document here.
type Template = typeof templates[number]
interface Reference {
  analysis: CompileResult
  target?: IRNode
  tokens: Token[]
  index: number
}
const references = new Map<Template, Reference>()
function reference(template: Template) {
  const cached = references.get(template)
  if (cached) return cached
  const analysis = compile(template.source)
  const { ir } = analysis
  const entry = ir?.functions.find(f => f.id === ir.entry && f.name === template.spell)
  const target = entry && initializer(entry, template.key)
  const tokens = target ? lex(template.source, new Diagnostics()) : []
  const span = target?.span
  const index = tokens.findIndex(t => t.kind === 'int' && t.span.start === span?.start && t.span.end === span.end)
  const result = { analysis, target, tokens, index }
  references.set(template, result)
  return result
}

export function compileDocument(source: string) {
  const template = templates.find(t => t.source === source)
  return template ? reference(template).analysis : compile(source)
}

// Compare validated, decoded IR. The graph decoder already restored execution
// order and operand ordering regardless of node, edge and port array order.
// Ignore only positions and this particular constant's value, preserving -0.
function sameStructure(actual: unknown, expected: unknown, target: IRNode): boolean {
  if (Object.is(actual, expected)) return true
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length
      && expected.every((item, i) => sameStructure(actual[i], item, target))
  }
  const keys = Object.keys(expected).filter(k => k !== 'span')
  return keys.length === Object.keys(actual).filter(k => k !== 'span').length
    && keys.every(k => (expected === target && k === 'literal')
      || sameStructure(Reflect.get(actual, k), Reflect.get(expected, k), target))
}

// Different source expressions can lower to identical IR. Compare tokens too,
// allowing comments and spacing, and obtain the edit range from this document.
function sourceLocation(source: string, original: string, { tokens, index }: Reference, node: IRNode) {
  if (index < 0) return
  const diagnostics = new Diagnostics()
  let actual: Token[]
  try { actual = source === original ? tokens : lex(source, diagnostics) }
  catch (error) {
    if (error instanceof StopCompilation) return
    throw error
  }
  if (diagnostics.failed || actual.length !== tokens.length) return
  if (!tokens.every((t, i) => actual[i].kind === t.kind && actual[i].text === (i === index ? node.literal : t.text))) return
  const { span } = actual[index]
  if (node.span?.start === span.start && node.span.end === span.end) return { ...span }
}

export function bindTravelParameter(ir: ProgramIR, source?: string): TravelParameter | undefined {
  const entry = ir.functions.find(f => f.id === ir.entry)
  const template = templates.find(t => t.spell === entry?.name)
  if (!entry || !template) return
  const { source: original, ...spec } = template
  const expected = reference(template)
  if (!expected.target || !sameStructure(ir, expected.analysis.ir, expected.target)) return
  const node = initializer(entry, spec.key)
  if (!node || typeof node.literal !== 'string') return
  const value = parseTravelValue(spec, node.literal)
  if (value === undefined) return
  const parameter = { ...spec, value, nodeId: node.id }
  if (source === undefined) return parameter
  const sourceSpan = sourceLocation(source, original, expected, node)
  if (sourceSpan) return { ...parameter, sourceSpan }
}
