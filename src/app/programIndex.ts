import type { SourceSpan } from '../contracts'
import type { Program, ProgramData } from './program'

export function indexProgram(data: ProgramData): Program {
  const pc = new Map(data.code.instructions.map((ins, i) => [ins.nodeId, i]))
  return { ...data, pc }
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
