import { expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { decode, deserialize, deserializeSvg, encode, renderSvg, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { examples } from '../../src/examples'

function diagram(source = 'spell 图() { wait_ticks(2); }') {
  return encode(compile(source).ir!)
}

it.each(examples)('$name 可从独立 SVG 图元重建，保留源位置和字节码', ({ source }) => {
  const graph = diagram(source)
  const svg = renderSvg(graph)
  expect(svg).toContain('viewBox="0 0 1000 1000"')
  expect(svg).not.toMatch(/<metadata|<script|<image|<foreignObject|<text|data-(?:json|ir|args|targets|bytecode|source)=/)
  expect(svg.match(/data-node-id=/g)).toHaveLength(graph.nodes.length)
  expect(svg.match(/data-edge=/g)).toHaveLength(graph.edges.length)
  expect(svg.match(/data-port=/g)).toHaveLength(graph.nodes.reduce((sum, n) => sum + n.inputs.length + n.outputs.length, 0))
  expect(svg.match(/data-scope-id=/g)).toHaveLength(graph.scopes.length)
  expect(svg.match(/data-block-id=/g)).toHaveLength(graph.functions.reduce((sum, f) => sum + f.blocks.length, 0))
  const loaded = deserializeSvg(svg)
  expect(loaded).toEqual(graph)
  expect(serialize(loaded)).toBe(serialize(graph))
  expect(emit(decode(loaded))).toEqual(emit(decode(graph)))
})

it('常量直接取自 SVG 符文，布局和装饰不影响执行', () => {
  const graph = diagram()
  const svg = renderSvg(graph)
  expect(svg).toBe(renderSvg(structuredClone(graph)))
  const changed = svg.replace('data-literal="2"', 'data-literal="19"')
    .replace(/ data-[xy]="[^"]*"/g, '').replace(/<title>[^<]*<\/title>/g, '')
  const ir = decode(deserialize(changed))
  expect(emit(ir).instructions[0].literal).toBe('19')
})

it('SVG 属性正确转义，含数组、Unicode、布尔、名义类型和负零均可回读', () => {
  const graph = diagram('spell 图() { let a = [1, 2]; let b = false; let k = Light; let r = 0.0; }')
  graph.scopes[0].name = '日 & 月 “星” <符文> "测试"'
  graph.nodes.find(n => n.literal === 0)!.literal = -0
  const svg = renderSvg(graph)
  expect(svg).toContain('Array&lt;Int&gt;')
  expect(svg).toContain('&lt;符文&gt;')
  expect(deserializeSvg(svg)).toEqual(graph)
})

it('拒绝主动内容、外部引用、虚假端口、缺失连线和非符文 SVG', () => {
  const svg = renderSvg(diagram())
  for (const input of [
    '<svg></svg>', '<!DOCTYPE svg>' + svg, svg.replace('<svg ', '<svg onload="alert()" '),
    svg.replace('<defs>', '<defs><script/>'), svg.replace('<defs>', '<defs><use href="https://example.org"/>'),
    svg.replace('data-op="CONST"', 'data-op="CONST" data-op="JUMP"'),
    svg.replace('data-op="CONST"', 'data-op="CONST" data-source="hidden"'),
    svg.replace('data-port="arg0"', 'data-port="arg1"'),
    svg.replace(/<path data-edge="data"[^>]*\/>/, ''), svg.slice(0, -6),
  ]) {
    expect(() => deserialize(input)).toThrow(/[\u4e00-\u9fa5]/)
  }
})
