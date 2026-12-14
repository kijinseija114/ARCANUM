import type { IRScope } from '../contracts'
import { DecodedCircle } from './graph'
import type { MagicCircle, RuneEdge, RuneNode, RunePort } from './model'

export const TAU = Math.PI * 2
export const north = -Math.PI / 2
export const coord = (n: number) => Math.round(n * 100) / 100
interface Point { x: number; y: number }
export const center = { x: 500, y: 500 }
export function polar(radius: number, angle: number, origin = center): Point {
  return { x: coord(origin.x + radius * Math.cos(angle)), y: coord(origin.y + radius * Math.sin(angle)) }
}
export const xy = (p: Point) => p.x + ',' + p.y
export const point = (r: number, a: number) => xy(polar(r, a))
export function polygon(r: number, count: number, a: number, step = 1) {
  return Array.from({ length: count }, (_, i) => point(r, a + TAU * i * step / count)).join(' ')
}

interface Ring {
  scope: IRScope
  radius: number
  nodes: Placed[]
}
export interface Placed extends Point {
  node: RuneNode
  block: string
  angle: number
  ring: number
  size: number
  inputs: Map<string, Point>
  outputs: Map<string, Point>
}
export type Layout = ReturnType<typeof layout>

// Inputs lie counter-clockwise of each glyph, outputs clockwise. Data jacks
// face the centre, invocation/event jacks point out of the scope ring.
function contacts(ports: RunePort[], a: number, size: number, input: boolean) {
  const coords = new Map<string, Point>()
  const count = ports.reduce((n, p) => n + Number(p.kind === 'data'), 0)
  let arg = 0
  for (const p of ports) {
    let offset: number
    if (p.kind === 'data') {
      offset = Math.PI + (input ? 0.08 + 1.13 * (arg++ + 0.5) / count : -0.64)
    } else if (p.id === 'in') offset = -Math.PI / 2
    else if (p.id === 'yes') offset = 1.14
    else if (p.id === 'no') offset = 1.95
    else if (p.id === 'next' || p.id === 'jump') offset = Math.PI / 2
    else offset = input ? -0.34 : 0.34
    coords.set(p.id, polar(size, a + offset, { x: 0, y: 0 }))
  }
  return coords
}

// Allocate long circumferences to busy scopes. Within each ring, follow next
// edges from each block head, with an extra gap at block boundaries. Layout
// does not depend on the incidental order of nodes in the serialized file.
export function layout(input: MagicCircle | DecodedCircle) {
  const { graph, ir } = input instanceof DecodedCircle ? input : new DecodedCircle(input)
  const source = new Map(graph.nodes.map(n => [n.id, n]))
  const rings: Ring[] = ir.scopes.map(scope => ({ scope, radius: 0, nodes: [] }))
  const byScope = new Map(rings.map(r => [r.scope.id, r]))
  const order: Placed[] = []
  const nodes = new Map<string, Placed>()
  for (const fn of ir.functions) for (const b of fn.blocks) {
    const ring = byScope.get(b.scope)!
    for (const op of b.nodes) {
      const item: Placed = {
        node: source.get(op.id)!, block: b.id, angle: 0, size: 0, x: 0, y: 0,
        ring: 0, inputs: new Map(), outputs: new Map(),
      }
      ring.nodes.push(item)
      nodes.set(op.id, item)
      order.push(item)
    }
  }
  const spell = graph.functions.find(f => f.id === graph.entry)!
  const entry = spell.blocks.find(b => b.id === spell.entry)!.head
  rings.sort((a, b) => a.nodes.length - b.nodes.length)
  const spacing = Math.min(90, 226 / Math.max(1, rings.length - 1))
  const mid = rings.length === 1 ? 291 : 253
  rings.forEach((ring, i) => {
    ring.radius = coord(mid + (i - (rings.length - 1) / 2) * spacing)
    const blocks = new Set(ring.nodes.map(n => n.block)).size
    const pitch = TAU / (ring.nodes.length + (blocks > 1 ? 1.1 * blocks : 0))
    const size = coord(Math.max(0.1, Math.min(23, spacing * 0.34, pitch * ring.radius * 0.347)))
    let angle = north + (ring.scope.id === spell.scope ? 0 : (i % 6) * Math.PI / 6)
    for (const [j, p] of ring.nodes.entries()) {
      if (j && p.block !== ring.nodes[j - 1].block) angle += 1.1 * pitch
      const { x, y } = polar(ring.radius, angle)
      p.x = x
      p.y = y
      p.angle = angle
      p.size = size
      p.ring = i
      p.inputs = contacts(p.node.inputs, angle, size, true)
      p.outputs = contacts(p.node.outputs, angle, size, false)
      angle += pitch
    }
  })
  return { rings, byScope, order, nodes, entry }
}

function absolute(origin: Point, p: Point): Point {
  return { x: coord(origin.x + p.x), y: coord(origin.y + p.y) }
}
export function wire(diagram: Layout, edge: RuneEdge) {
  const a = diagram.nodes.get(edge.from)!
  const b = diagram.nodes.get(edge.to)!
  const start = absolute(a, a.outputs.get(edge.fromPort)!)
  const end = absolute(b, b.inputs.get(edge.toPort)!)
  const length = Math.hypot(start.x - end.x, start.y - end.y)
  const move = 'M' + xy(start)
  if (edge.kind === 'data') {
    const pull = Math.min(75, length * 0.28 + a.size * 0.67)
    return move + 'C' + xy(polar(-pull, a.angle, start)) + ' ' + xy(polar(-pull, b.angle, end)) + ' ' + xy(end)
  }
  if (edge.fromPort === 'next' && a.ring === b.ring) {
    const r = diagram.rings[a.ring].radius
    return move + 'A' + r + ' ' + r + ' 0 0 1 ' + xy(end)
  }
  const bend = Math.min(128, Math.max(a.size * 2, length * 0.39))
  return move + 'C' + xy(polar(bend, a.angle + Math.PI / 2, start))
    + ' ' + xy(polar(bend, b.angle - Math.PI / 2, end)) + ' ' + xy(end)
}
