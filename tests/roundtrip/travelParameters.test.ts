import { expect, it } from 'vitest'
import { assemble, fromGraph, type BuildResult, type ProgramData } from '../../src/app/program'
import { editTravelSource, parseTravelValue, predictTravelStars } from '../../src/app/travelParameters'
import { verify } from '../../src/bytecode'
import { encode } from '../../src/circle/graph'
import { serialize } from '../../src/circle/serialization'
import { renderSvg } from '../../src/circle/svg'
import { compile } from '../../src/compiler'
import { fieldSpells } from '../../src/field/spells'
import type { Incoming, Outgoing, Request } from '../../src/ide/language-service/protocol'
import { ArcanaLanguageServer } from '../../src/ide/language-service/server'
import { createVM } from '../../src/vm'
import { createWorld } from '../../src/world'

const examples = [
  { spell: 'Sunbloom', key: 'petals', label: '花瓣数', original: 6, variant: 2 },
  { spell: 'JadeWard', key: 'count', label: '每圈星数', original: 9, variant: 5 },
] as const

function service() {
  const server = new ArcanaLanguageServer()
  let id = 0
  const request = (input: Request) => {
    const replies: Outgoing[] = []
    server.receive({ ...input, id: ++id, jsonrpc: '2.0' } as Incoming, reply => replies.push(reply))
    const reply = replies.at(-1)!
    if ('error' in reply) throw new Error(reply.error.message)
    if (!('result' in reply)) throw new Error('语言服务未返回结果')
    return reply.result
  }
  const uri = 'inmemory://arcanum/main.arc'
  let version = 0
  return {
    build(text: string) {
      if (!version) {
        request({ method: 'textDocument/didOpen', params: { textDocument: { text, uri, languageId: 'arcana', version: ++version } } })
      } else {
        request({ method: 'textDocument/didChange', params: { textDocument: { uri, version: ++version }, contentChanges: [{ text }] } })
      }
      return request({ method: 'arcana/build', params: { textDocument: { uri } } }) as BuildResult
    },
    read: (text: string) => request({ method: 'arcana/import', params: { text } }) as ProgramData,
    link: (program: ProgramData, id: string, literal: string | number) => request({
      method: 'arcana/link', params: { graph: program.graph, edit: { id, literal } },
    }) as ProgramData,
  }
}

it.each(examples)('$spell 只改绑定变量，保留同值的其他常量、注释与换行', ({ spell, key, label, original, variant }) => {
  const client = service()
  const raw = fieldSpells.find(s => s.name === spell)!.source
  const declaration = 'let ' + key + ' = ' + original + ';'
  const example = (value: number) => '// ' + declaration + '\r\n'
    + raw.replace(declaration, 'let  ' + key + ' = /* ' + original + ' */ ' + value + ';').replace(/\r?\n/g, '\r\n')
  const source = example(original)
  const before = client.build(source).program!
  const parameter = before.travelParameter!
  expect(parameter).toMatchObject({ spell, key, label, value: original, min: 1, max: original })
  expect(before.graph.nodes.filter(n => n.literal === String(original)).length).toBeGreaterThan(1)
  const edited = editTravelSource(source, parameter, variant)!
  expect(edited).toBe(example(variant))
  expect(editTravelSource(edited, parameter, original)).toBeUndefined()
  const after = client.build(edited).program!
  expect(after.travelParameter).toMatchObject({ key, value: variant, nodeId: parameter.nodeId })
  const others = (p: ProgramData) => p.graph.nodes.filter(n => n.id !== parameter.nodeId)
  expect(others(after)).toEqual(others(before))
  expect(editTravelSource(edited, after.travelParameter!, original)).toBe(source)
  expect(predictTravelStars(parameter, variant)).toBe(10)
  expect(predictTravelStars(after.travelParameter!)).toBe(10)
  expect(client.build(edited + '}').program).toBeUndefined()
  expect(client.build(source).program?.travelParameter).toEqual(parameter)
})

it.each(examples)('$spell 无源码 JSON 改图后从 SVG 重载，实际召唤 10 星', async ({ spell, key, original, variant }) => {
  const source = fieldSpells.find(s => s.name === spell)!.source
  const graph = encode(compile(source).ir!)
  graph.nodes = graph.nodes.map(({ span: _span, ...node }) => node).reverse()
  graph.edges.reverse()
  graph.nodes.forEach(n => { n.inputs.reverse(); n.outputs.reverse() })
  const client = service()
  const before = client.read(serialize(graph))
  const parameter = before.travelParameter!
  expect(parameter).toMatchObject({ spell, key, value: original })
  expect(parameter.sourceSpan).toBeUndefined()
  expect(editTravelSource(source, parameter, variant)).toBeUndefined()
  expect(() => client.link(before, parameter.nodeId, variant)).toThrow(/Int/)
  const after = client.link(before, parameter.nodeId, String(variant))
  expect(before.graph).toEqual(graph)
  expect(after.graph.nodes.every(n => n.span === undefined)).toBe(true)
  const loaded = service().read(after.svg)
  expect(loaded.travelParameter).toEqual({ ...parameter, value: variant })
  expect(verify(loaded.code)).toEqual([])
  const world = await createWorld()
  try {
    const vm = createVM(loaded.code, world)
    vm.start()
    for (let step = 0; step < 20; step++) {
      vm.tick()
      world.step()
    }
    expect(vm.inspect().trap).toBeUndefined()
    expect(world.frame.bodies.filter(b => b.role === 'summoned')).toHaveLength(10)
  } finally { world.dispose() }
})

it.each(examples)('$spell 不采信导入图位置，同值异义常量改动或操作数调换后停用具名调参', ({ spell, original }) => {
  const source = fieldSpells.find(s => s.name === spell)!.source
  const graph = encode(compile(source).ir!)
  const wrong = graph.nodes[0].span
  for (const node of graph.nodes) node.span = wrong
  const client = service()
  const imported = client.read(renderSvg(graph))
  const parameter = imported.travelParameter!
  expect(parameter.sourceSpan).toBeUndefined()
  const other = graph.nodes.find(n => n.literal === String(original) && n.id !== parameter.nodeId)!
  expect(client.link(imported, other.id, '1').travelParameter).toBeUndefined()
  const multiply = graph.nodes.find(n => n.op === 'MUL' && n.type === 'Int')!
  const [a, b] = graph.edges.filter(e => e.kind === 'data' && e.to === multiply.id)
  const port = a.toPort
  a.toPort = b.toPort
  b.toPort = port
  expect(fromGraph(graph).travelParameter).toBeUndefined()
})

it.each(examples)('$spell 同名同变量自创程序、非模板表达式及越界参数仍可通用编辑', ({ spell, key, original }) => {
  const client = service()
  const source = fieldSpells.find(s => s.name === spell)!.source
  const declaration = 'let ' + key + ' = ' + original + ';'
  const custom = 'spell ' + spell + '() { ' + declaration + ' wait_ticks(' + key + '); }'
  const ownProgram = client.build(custom).program!
  expect(ownProgram.travelParameter).toBeUndefined()
  expect(client.read(ownProgram.svg).travelParameter).toBeUndefined()
  for (const literal of ['+' + original, '0' + original, String(original) + ' + 0', '0', String(original + 1)]) {
    const text = source.replace(declaration, 'let ' + key + ' = ' + literal + ';')
    const program = client.build(text).program!
    expect(program.travelParameter).toBeUndefined()
  }
  const built = client.build(source).program!
  const parameter = built.travelParameter!
  for (const value of [1, original]) expect(parseTravelValue(parameter, String(value))).toBe(value)
  for (const text of ['', ' ', '-1', '0', '01', '1.5', '1e0', '+1', '0x1', 'NaN', 'Infinity', String(original + 1)]) {
    expect(parseTravelValue(parameter, text)).toBeUndefined()
  }
  for (const value of [0, -1, NaN, Infinity, 1.2, original + 1]) expect(editTravelSource(source, parameter, value)).toBeUndefined()
  expect(client.link(built, parameter.nodeId, '0').travelParameter).toBeUndefined()
  expect(assemble(compile(source), custom).program!.travelParameter).toBeUndefined()
})
