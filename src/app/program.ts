import type { CompileResult, Diagnostic, Literal } from '../contracts'
import { disassemble, emit, verify, type Bytecode } from '../bytecode'
import { DecodedCircle, decodeEdit, encode } from '../circle/graph'
import type { MagicCircle } from '../circle/model'
import { decodeDocument } from '../circle/serialization'
import { drawing } from '../circle/svg'
import { bindTravelParameter } from './travelBinding'
import type { TravelParameter } from './travelParameters'
export { indexProgram, nodeAt } from './programIndex'

// The interactive canvas adds DOM elements for every port and wire. Bound the
// live view independently from the (larger) IR and file format limits.
const MAX_RUNES = 4096
const MAX_WIRES = 16384
const viewLimit = '交互法阵最多显示 ' + MAX_RUNES + ' 个符文和 ' + MAX_WIRES + ' 条连线。请用循环或函数减少重复指令。'
function overLimit(graph: MagicCircle) {
  return graph.nodes.length > MAX_RUNES || graph.edges.length > MAX_WIRES
}

export interface ProgramData {
  name: string
  graph: MagicCircle
  code: Bytecode
  listing: string[]
  svg: string
  positions: [string, number, number][]
  travelParameter?: TravelParameter
}
export type Program = ProgramData & { pc: Map<string, number> }
export interface BuildResult {
  program?: ProgramData
  diagnostics: Diagnostic[]
}

// Keep the graph and its verified IR together. Only assemble has a source
// document, even when a diagram retained spans from an earlier compilation.
function fromDecoded(circle: DecodedCircle, source?: string): ProgramData {
  const { graph, ir } = circle
  if (overLimit(graph)) throw new Error(viewLimit)
  const code = emit(ir)
  const problems = verify(code)
  if (problems.length) throw new Error(problems[0].code + ' · ' + problems[0].message)
  const listing = disassemble(code)
  const { markup, diagram } = drawing(circle, 'arcanum', false, 2048)
  const positions = diagram.order.map<[string, number, number]>(p => [p.node.id, p.x, p.y])
  const travelParameter = bindTravelParameter(ir, source)
  return { name: code.functions[code.entry].name, graph, code, listing, svg: markup, positions,
    ...(travelParameter && { travelParameter }) }
}

export function fromGraph(graph: MagicCircle): ProgramData {
  if (overLimit(graph)) throw new Error(viewLimit)
  return fromDecoded(new DecodedCircle(graph))
}

export function importCircle(text: string) {
  return fromDecoded(decodeDocument(text))
}

export function linkCircle(graph: MagicCircle, edit?: { id: string; literal: Literal }) {
  return edit ? fromDecoded(decodeEdit(graph, edit.id, edit.literal)) : fromGraph(graph)
}

export function assemble({ ir, diagnostics }: CompileResult, source?: string): BuildResult {
  if (!ir) return { diagnostics }
  const graph = encode(ir)
  if (overLimit(graph)) {
    const node = graph.nodes[MAX_RUNES] ?? graph.nodes.find(n => n.id === graph.edges[MAX_WIRES]?.to)
    return { diagnostics: [...diagnostics, {
      code: 'E_WORKBENCH_SIZE', severity: 'error', message: viewLimit, span: node?.span,
    }] }
  }
  // The diagram is always the input to the emitter, including for freshly compiled source.
  return { diagnostics, program: fromDecoded(new DecodedCircle(graph), source) }
}
