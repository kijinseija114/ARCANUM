import type { ExecutionTrace } from '../contracts'
import type { MagicCircle, RuneEdge } from './model'

export function connectionIndex(graph: MagicCircle) {
  const incoming = new Map<string, RuneEdge[]>()
  const outgoing = new Map<string, RuneEdge[]>()
  for (const n of graph.nodes) {
    incoming.set(n.id, [])
    outgoing.set(n.id, [])
  }
  for (const e of graph.edges) {
    incoming.get(e.to)!.push(e)
    outgoing.get(e.from)!.push(e)
  }
  return { incoming, outgoing }
}

// Executing an instruction reads all its data inputs. Dispatch executes at
// the source. Branches must match the next instruction on the *same task*.
export function traceActivity(index: ReturnType<typeof connectionIndex>, trace: readonly ExecutionTrace[]) {
  const edges = new Set<RuneEdge>()
  const nodes = new Set<string>()
  const previous = new Map<number, string>()
  for (let i = Math.max(0, trace.length - 64); i < trace.length; i++) {
    const step = trace[i]
    const { nodeId, task } = step
    if (!index.incoming.has(nodeId)) continue
    nodes.add(nodeId)
    const prev = previous.get(task)
    for (const edge of index.incoming.get(nodeId)!) {
      if (edge.kind === 'data' || edge.fromPort === 'next' || edge.from === prev ||
          (prev === undefined && (edge.kind === 'event' || edge.fromPort === 'fork'))) edges.add(edge)
    }
    for (const edge of index.outgoing.get(nodeId)!) {
      if (edge.kind === 'event' || edge.fromPort === 'call' || edge.fromPort === 'fork') edges.add(edge)
    }
    previous.set(task, nodeId)
  }
  return { edges, nodes }
}
