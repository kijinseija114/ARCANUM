import { expect, it } from 'vitest'
import { assemble, indexProgram } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { encode, serialize } from '../../src/circle'
import { ArcanaLanguageServer } from '../../src/ide/language-service/server'
import type { Incoming, Outgoing, Request } from '../../src/ide/language-service/protocol'

function server() {
  const service = new ArcanaLanguageServer()
  let id = 0
  return (request: Request) => {
    const replies: Outgoing[] = []
    service.receive({ ...request, id: ++id, jsonrpc: '2.0' } as Incoming, reply => replies.push(reply))
    return replies.at(-1)!
  }
}

it('后台重新组装程序，导入的几何坐标不能影响投影位置，常量编辑保持输入图不变', () => {
  const call = server()
  const uri = 'inmemory://arcanum/main.arc'
  const text = 'spell Beacon() { wait_ticks(12); }'
  call({ method: 'textDocument/didOpen', params: { textDocument: { text, uri, languageId: 'arcana', version: 1 } } })
  const expected = assemble(compile(text)).program!
  expect(call({ method: 'arcana/build', params: { textDocument: { uri } } })).toMatchObject({
    result: { program: expected, diagnostics: [] },
  })
  const forged = expected.svg.replace(/data-x="[^"]+"/g, 'data-x="90000"')
  expect(forged).not.toBe(expected.svg)
  // Start another worker protocol instance without opening any source document.
  expect(server()({ method: 'arcana/import', params: { text: forged } })).toEqual({ id: 1, jsonrpc: '2.0', result: expected })
  expect(expected.positions).toHaveLength(expected.code.instructions.length)
  for (const [id, x, y] of expected.positions) {
    expect(expected.svg).toContain('data-node-id="' + id + '" data-x="' + x + '" data-y="' + y + '"')
  }
  const graph = expected.graph
  const id = graph.nodes.find(n => n.op === 'CONST')!.id
  const pc = indexProgram(expected).pc.get(id)!
  const result = call({ method: 'arcana/link', params: { graph, edit: { id, literal: '7' } } })
  if (!('result' in result) || !result.result || !('code' in result.result)) throw Error('未生成字节码')
  expect(result.result.code.instructions[pc].literal).toBe('7')
  expect(expected.code.instructions[pc].literal).toBe('12')
  expect(graph.nodes.find(n => n.id === id)!.literal).toBe('12')
  expect(call({ method: 'arcana/link', params: { graph, edit: { id, literal: '3.5' } } })).toHaveProperty('error')
})

it('视图上限独立于语言与序列化上限，源码超限返回位置，图超限拒绝装载', () => {
  const source = 'spell Many() { var a = 0;\n' + 'a += 1;\n'.repeat(1024) + '}'
  const result = compile(source)
  expect(result.diagnostics).toEqual([])
  const graph = encode(result.ir!)
  expect(graph.nodes.length).toBeGreaterThan(4096)
  const built = assemble(result)
  expect(built.program).toBeUndefined()
  expect(built.diagnostics[0]).toMatchObject({ severity: 'error', code: 'E_WORKBENCH_SIZE', span: { line: 1025 } })
  expect(server()({ method: 'arcana/import', params: { text: serialize(graph) } })).toMatchObject({
    error: { message: expect.stringContaining('4096') },
  })
})
