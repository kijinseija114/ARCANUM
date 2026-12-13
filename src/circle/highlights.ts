import type { ExecutionTrace } from '../contracts'
import { connectionIndex, traceActivity } from './activity'
import type { Layout } from './layout'
import type { MagicCircle, RuneEdge } from './model'

type Elements = Set<SVGElement>
function index(svg: SVGElement, attr: string) {
  return new Map(Array.from(svg.querySelectorAll<SVGElement>('[' + attr + ']'), el => [el.getAttribute(attr)!, el]))
}

// Cache the element references once per graph. A simulation tick only changes
// the CSS state of the affected symbols, port circles and paths.
export function highlights(svg: SVGSVGElement, graph: MagicCircle, diagram: Layout) {
  const nodes = index(svg, 'data-node-id')
  const blocks = index(svg, 'data-block-id')
  const scopes = index(svg, 'data-scope-id')
  const links = connectionIndex(graph)
  const ports = new Map<string, SVGElement>()
  for (const el of svg.querySelectorAll<SVGElement>('[data-port]')) {
    const d = el.dataset
    ports.set(d.owner + '/' + d.side + '/' + d.port, el)
  }
  const wires = new Map<RuneEdge, SVGElement[]>()
  svg.querySelectorAll<SVGElement>('[data-edge]').forEach((el, i) => {
    const e = graph.edges[i]
    wires.set(e, [el, ports.get(e.from + '/out/' + e.fromPort)!, ports.get(e.to + '/in/' + e.toPort)!])
  })
  const addEdge = (set: Elements, edge: RuneEdge) => {
    for (const el of wires.get(edge)!) set.add(el)
  }
  const states = new Map<string, Elements>()
  function apply(className: string, next: Elements) {
    const old = states.get(className)
    for (const el of old ?? []) if (!next.has(el)) el.classList.remove(className)
    for (const el of next) if (!old?.has(el)) el.classList.add(className)
    states.set(className, next)
  }
  let selection: string | undefined
  return (selected: string | undefined, active: readonly ExecutionTrace[], trap: string | undefined) => {
    if (selected !== selection) {
      if (selection) nodes.get(selection)?.setAttribute('aria-selected', 'false')
      const current = new Set<SVGElement>()
      const item = selected && diagram.nodes.get(selected)
      if (item && selected) {
        const n = nodes.get(selected)!
        n.setAttribute('aria-selected', 'true')
        svg.setAttribute('aria-activedescendant', n.id)
        current.add(n)
        current.add(scopes.get(item.node.scope)!)
        current.add(blocks.get(item.block)!)
        for (const e of links.incoming.get(selected)!) addEdge(current, e)
        for (const e of links.outgoing.get(selected)!) addEdge(current, e)
      } else svg.removeAttribute('aria-activedescendant')
      apply('is-selected', current)
      selection = selected
    }
    const live = new Set<SVGElement>()
    const trace = traceActivity(links, active)
    for (const id of trace.nodes) live.add(nodes.get(id)!)
    for (const e of trace.edges) addEdge(live, e)
    apply('is-active', live)
    const failed = new Set<SVGElement>()
    if (trap && nodes.has(trap)) {
      failed.add(nodes.get(trap)!)
      for (const e of links.incoming.get(trap)!) addEdge(failed, e)
    }
    apply('is-trap', failed)
  }
}
