import type { CompileResult, Diagnostic, SourceSpan } from '../contracts'
import { disassemble, emit, verify, type Bytecode } from '../bytecode'
import { decode, encode } from '../circle/graph'
import type { MagicCircle } from '../circle/model'
import { drawing } from '../circle/svg'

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
}
export type Program = ProgramData & { pc: Map<string, number> }
export interface BuildResult {
  program?: ProgramData
  diagnostics: Diagnostic[]
}
export function indexProgram(data: ProgramData): Program {
  const pc = new Map(data.code.instructions.map((ins, i) => [ins.nodeId, i]))
  return { ...data, pc }
}

export function fromGraph(graph: MagicCircle): ProgramData {
  if (overLimit(graph)) throw new Error(viewLimit)
  // The diagram is always the input to the emitter, including for freshly compiled source.
  const ir = decode(graph)
  const code = emit(ir)
  const problems = verify(code)
  if (problems.length) throw new Error(problems[0].code + ' · ' + problems[0].message)
  const listing = disassemble(code)
  const { markup, diagram } = drawing(graph, 'arcanum', false, 2048)
  const positions = diagram.order.map<[string, number, number]>(p => [p.node.id, p.x, p.y])
  return { name: code.functions[code.entry].name, graph, code, listing, svg: markup, positions }
}

export function assemble({ ir, diagnostics }: CompileResult): BuildResult {
  if (!ir) return { diagnostics }
  const graph = encode(ir)
  if (overLimit(graph)) {
    const node = graph.nodes[MAX_RUNES] ?? graph.nodes.find(n => n.id === graph.edges[MAX_WIRES]?.to)
    return { diagnostics: [...diagnostics, {
      code: 'E_WORKBENCH_SIZE', severity: 'error', message: viewLimit, span: node?.span,
    }] }
  }
  return { diagnostics, program: fromGraph(graph) }
}

function covers(span: SourceSpan, line: number, column: number) {
  return (line > span.line || (line === span.line && column >= span.column))
    && (line < span.endLine || (line === span.endLine && column < span.endColumn))
}
export function nodeAt(program: Program, line: number, column: number) {
  let id: string | undefined
  let best = Infinity
  for (const n of program.graph.nodes) {
    const span = n.span
    if (!span || !covers(span, line, column)) continue
    const rank = (span.end - span.start) * 2 + (n.op === 'CONST' || n.op === 'HOST' ? 0 : 1)
    if (rank < best) { id = n.id; best = rank }
  }
  return id
}
