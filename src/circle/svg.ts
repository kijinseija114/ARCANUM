import { LIMIT, check } from '../ir/checks'
import { bezel, compass, definitions, foundation, glyphs } from './art'
import { DecodedCircle } from './graph'
import { TAU, coord, layout, north, point, polygon, wire, type Layout, type Placed } from './layout'
import type { FlowKind, MagicCircle, RuneNode, RunePort } from './model'

const ink = { data: '#57c9ff', control: '#f9bd61', event: '#ce95ff' }
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')

function data(fields: Record<string, string | number | boolean | undefined>) {
  return Object.entries(fields).map(([key, value]) =>
    value === undefined ? '' : ' data-' + key + '="' + escape(Object.is(value, -0) ? '-0' : String(value)) + '"').join('')
}

export function describe(n: RuneNode) {
  const info = n.literal ?? n.name ?? (n.slot === undefined ? '' : '槽位 ' + n.slot)
  return n.id + ' · ' + n.op + (info !== '' ? ' ' + info : '') + ' · ' + n.type
}

function boundaries(graph: MagicCircle, diagram: Layout) {
  const scopes = graph.scopes.map(s => {
    const ring = diagram.byScope.get(s.id)!
    const color = s.kind === 'event' ? ink.event : '#efbc67'
    const attrs = data({ 'scope-id': s.id, name: s.name, kind: s.kind, parent: s.parent })
    return `<circle${attrs} cx="500" cy="500" r="${ring.radius}" fill="none" stroke="${color}" stroke-width="1.4" opacity=".5"/>`
  }).join('')
  const functions = graph.functions.map(f => {
    const attrs = data({
      'function-id': f.id, name: f.name, kind: f.kind, scope: f.scope, result: f.result, params: f.paramCount, entry: f.entry,
    })
    const r = diagram.byScope.get(f.scope)!.radius
    const slots = f.slots.map((s, i) => {
      const angle = north + (i + 0.5) * TAU / f.slots.length
      const props = data({ 'slot-index': i, name: s.name, type: s.type, owner: f.id })
      const length = i < f.paramCount ? 14 : 8
      return `<path${props} d="M${point(r, angle)}L${point(r + length, angle)}" stroke="#ffe0a1" stroke-width="2" opacity=".76"/>`
    }).join('')
    const blocks = f.blocks.map((b, i) => {
      const p = diagram.nodes.get(b.head)!
      const ring = diagram.rings[p.ring]
      const parallel = f.kind === 'parallel'
      const color = f.kind === 'event' ? ink.event : parallel ? '#ffda88' : '#e6a149'
      const sides = parallel ? 5 : 3 + i % 5
      const points = polygon(ring.radius, sides, p.angle, parallel ? 2 : 1)
      const props = data({ 'block-id': b.id, scope: b.scope, head: b.head, owner: f.id })
      return `<polygon${props} points="${points}" stroke="${color}" stroke-width="${parallel ? 2.2 : 1.45}" opacity="${parallel ? 0.48 : 0.25}" fill="none"/>`
    }).join('')
    return `<g${attrs}>${slots}${blocks}</g>`
  }).join('')
  return `<g class="arc-boundaries">${scopes}${functions}</g>`
}

function links(graph: MagicCircle, diagram: Layout) {
  const widths: Record<FlowKind, number> = { data: 1.9, control: 2.3, event: 4.5 }
  const opacities: Record<FlowKind, number> = { data: 0.69, control: 0.92, event: 1 }
  const paths = graph.edges.map(e => {
    const attrs = data({ edge: e.kind, from: e.from, 'from-port': e.fromPort, to: e.to, 'to-port': e.toPort })
    const style = e.kind === 'event' ? ' stroke-dasharray="12 6"' : ''
    return `<path${attrs} d="${wire(diagram, e)}" stroke="${ink[e.kind]}" stroke-width="${widths[e.kind]}" opacity="${opacities[e.kind]}"${style}/>`
  }).join('')
  return `<g class="arc-wires" fill="none" stroke-linecap="round">${paths}</g>`
}

function rune(p: Placed, entry: boolean, uid: string, index: number, interactive: boolean) {
  const n = p.node, s = n.span, r = p.size
  const attrs = data({
    'node-id': n.id, x: p.x, y: p.y, op: n.op, type: n.type, scope: n.scope,
    name: n.name, slot: n.slot, literal: n.literal,
    span: s && [s.start, s.end, s.line, s.column, s.endLine, s.endColumn].join(' '),
  })
  const event = n.op === 'SUBSCRIBE' || n.op === 'UNSUBSCRIBE'
  const strong = event || n.op === 'HOST' || n.op === 'FORK' || n.op === 'CALL' || entry
  const constant = n.op === 'CONST'
  const accent = event ? ink.event : constant ? '#ffe29f' : strong ? '#fff5c9' : '#f3c672'
  const label = escape(describe(n))
  const option = interactive ? ` id="${uid}-n${index}" role="option" aria-selected="false" aria-label="${label}"` : ''
  const badges = strong
    ? `<circle r="16" fill="url(#${uid}-aura)" opacity=".7"/><circle r="12" stroke="${accent}" stroke-width="1.4" fill="none"/>`
    : ''
  function port(port: RunePort, side: 'in' | 'out') {
    const position = (side === 'in' ? p.inputs : p.outputs).get(port.id)!
    const info = data({ port: port.id, owner: n.id, side, kind: port.kind, type: port.type })
    const color = ink[port.kind]
    const input = side === 'in'
    return `<circle${info} cx="${position.x}" cy="${position.y}" r="${coord(r * 0.142)}" fill="${input ? '#0c1626' : color}" stroke="${color}" stroke-width="${coord(r * (input ? 0.1 : 0.035))}"/>`
  }
  return `<g${attrs}${option} transform="translate(${p.x} ${p.y})">
    ${interactive ? '' : '<title>' + label + '</title>'}
    <g transform="scale(${coord(r / 10)})">
      ${interactive ? '<circle r="14" class="arc-focus" fill="transparent"/>' : ''}
      ${constant ? `<circle r="22" fill="url(#${uid}-aura)" opacity=".66"/>` : badges}
      <circle r="9.9" class="arc-disc" fill="#0c1626" stroke="${accent}" stroke-opacity="${strong || constant ? 0.86 : 0.48}" stroke-width="${strong ? 1.35 : 0.88}"/>
      <path class="arc-stroke" d="${glyphs[n.op]}" fill="none" stroke="${accent}" stroke-width="${constant ? 2.5 : 1.95}"/>
    </g>
    ${n.inputs.map(v => port(v, 'in')).join('')}${n.outputs.map(v => port(v, 'out')).join('')}
  </g>`
}

export function drawing(input: MagicCircle | DecodedCircle, uid: string, interactive: boolean, size: 1000 | 2048 = 1000) {
  const graph = input instanceof DecodedCircle ? input.graph : input
  const diagram = layout(input)
  const attrs = data({ arcanum: graph.version, entry: graph.entry, mana: graph.mana })
  const nodes = graph.nodes.map((n, i) => rune(diagram.nodes.get(n.id)!, n.id === diagram.entry, uid, i, interactive)).join('')
  const role = interactive ? 'role="listbox" tabindex="0"' : 'role="img"'
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000" ${role} aria-label="符文魔法阵"${attrs}>
    ${definitions(uid)}
    ${foundation(uid)}
    ${boundaries(graph, diagram)}
    ${links(graph, diagram)}
    ${compass(uid)}
    <g class="arc-nodes" stroke-linecap="round" stroke-linejoin="round">${nodes}</g>
    ${bezel(uid)}
  </svg>`.replace(/>\s+</g, '><')
  check(markup.length <= LIMIT.svg, '符文数量过多，超出 SVG 长度上限。', 'E_LIMIT')
  return { markup, diagram }
}

export function renderSvg(graph: MagicCircle): string {
  return drawing(graph, 'arcanum', false).markup
}
