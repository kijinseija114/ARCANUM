import { expect, it } from 'vitest'
import { ArcanaLanguageServer } from '../../src/ide/language-service/server'
import type { Incoming, Outgoing } from '../../src/ide/language-service/protocol'

it('语言服务握手、文档版本、UTF-16 跳转、动态诊断、补全和关闭', () => {
  const server = new ArcanaLanguageServer()
  const send = (request: Omit<Incoming, 'jsonrpc'>) => {
    const out: Outgoing[] = []
    server.receive({ jsonrpc: '2.0', ...request } as Incoming, response => out.push(response))
    return out
  }
  const uri = 'inmemory://arcanum/main.arc'
  const textDocument = { uri }
  const text = 'spell Test(target: Entity) {\n  /* ⭐ 🪄 */ let 高度 = 3.0;\n  apply_impulse(target, vec3(0, 高度, 0));\n}'
  const lines = text.split('\n')
  const reply = send({ method: 'initialize', id: 1, params: { capabilities: {}, processId: null, rootUri: null } })
  expect(reply[0]).toMatchObject({ jsonrpc: '2.0', id: 1, result: { capabilities: { positionEncoding: 'utf-16', definitionProvider: true } } })
  const errors = send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'arcana', version: 1, text } } })
  expect(errors[0]).toMatchObject({ method: 'textDocument/publishDiagnostics', params: { version: 1, diagnostics: [] } })
  const params = { textDocument, position: { line: 2, character: lines[2].indexOf('高度') } }
  const definition = send({ method: 'textDocument/definition', id: 2, params })
  expect(definition[0]).toMatchObject({ result: { uri, range: { start: { line: 1, character: lines[1].indexOf('高度') } } } })
  expect(JSON.stringify(send({ method: 'textDocument/hover', id: 3, params }))).toContain('高度: Float')
  expect(JSON.stringify(send({ method: 'textDocument/completion', id: 4, params }))).toContain('apply_impulse')
  const source = 'spell Bad(target: Entity) { target. }'
  const change = { textDocument: { uri, version: 3 }, contentChanges: [{ text: source }] }
  const problems = send({ method: 'textDocument/didChange', params: change })
  expect(problems[0]).toMatchObject({ params: { version: 3, diagnostics: [expect.objectContaining({ severity: 1 })] } })
  const member = send({ method: 'textDocument/completion', id: 5,
    params: { textDocument, position: { line: 0, character: source.indexOf('.') + 1 } } })
  expect(JSON.stringify(member)).toContain('velocity')
  const stale = send({ method: 'textDocument/didChange', params: { ...change, textDocument: { uri, version: 2 } } })
  expect(stale).toHaveLength(0)
  send({ method: 'textDocument/didClose', params: { textDocument } })
  expect(send({ method: 'arcana/compile', id: 6, params: { textDocument } })[0]).toHaveProperty('error')
})
