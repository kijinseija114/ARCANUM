import { compile } from '../../compiler'
import { assemble, fromGraph } from '../../app/program'
import { changeConstant } from '../../circle/graph'
import { deserialize } from '../../circle/serialization'
import {
  BODY_KINDS, BUILTINS, FIELD_TYPES, SCALARS, type CompileResult, type SourceSpan, type SymbolInfo,
  type ValueType,
} from '../../contracts'
import { builtinHint, forms, keywords, signature, snippets } from '../reference'
import {
  toRange, type Completion, type Hover, type Incoming, type Outgoing, type Position, type Result,
} from './protocol'

interface Document {
  version: number
  source: string
  analysis: CompileResult
  lines: number[]
}

function document(source: string, version: number): Document {
  const lines = [0]
  for (const match of source.matchAll(/\r\n|[\n\r\u2028\u2029]/gu)) lines.push(match.index + match[0].length)
  return { version, source, analysis: compile(source), lines }
}

function offset(doc: Document, at: Position) {
  const start = doc.lines[at.line] ?? doc.source.length
  return Math.min(start + at.character, doc.lines[at.line + 1] ?? doc.source.length)
}
function contains(span: SourceSpan, index: number) {
  return span.start <= index && span.end >= index
}
function lookup(doc: Document, index: number) {
  for (const symbol of doc.analysis.symbols) {
    if (contains(symbol.definition, index)) return { symbol, at: symbol.definition }
    const use = symbol.uses.find(s => contains(s, index))
    if (use) return { symbol, at: use }
  }
}

function visible(doc: Document, index: number) {
  const names = new Map<string, SymbolInfo>()
  for (const symbol of doc.analysis.symbols) {
    if (symbol.kind === 'function' || symbol.kind === 'spell'
      || (contains(symbol.scope, index) && symbol.definition.start <= index)) {
      const old = names.get(symbol.name)
      if (!old || old.scope.start <= symbol.scope.start) names.set(symbol.name, symbol)
    }
  }
  return names
}

function completion(label: string, kind: Completion['kind'], detail: string, documentation?: string, insertText?: string): Completion {
  return { label, kind, detail, documentation, insertText: insertText ?? label, insertTextFormat: insertText ? 2 : 1 }
}
function globals() {
  const items: Completion[] = []
  for (const s of BUILTINS) {
    if (items.some(i => i.label === s.name)) continue
    const args = s.params.map((p, i) => '${' + (i + 1) + ':' + p.name + '}').join(', ')
    items.push(completion(s.name, 3, signature(s), builtinHint(s), s.name + '(' + args + ')' + (s.result === 'Void' ? ';' : '')))
  }
  for (const [name, detail, help, text] of forms) items.push(completion(name, 3, detail, help, text))
  for (const [name, detail, text] of snippets) items.push(completion(name, 15, detail, undefined, text))
  for (const keyword of keywords) if (!items.some(i => i.label === keyword)) items.push(completion(keyword, 14, '关键字'))
  for (const type of [...SCALARS, 'Array', 'Void']) items.push(completion(type, 22, '类型'))
  for (const kind of BODY_KINDS) items.push(completion(kind, 21, 'BodyKind'))
  items.push(completion('Impulse', 21, '碰撞冲量，供 release 使用'))
  for (const name of ['PI', 'TAU', 'true', 'false']) items.push(completion(name, 21, name.length <= 3 ? 'Float' : 'Bool'))
  return items
}
const globalItems = globals()
function members(type?: ValueType) {
  const items: Completion[] = []
  if (!type || type === 'Entity') {
    for (const name of ['position', 'velocity']) items.push(completion(name, 5, 'Vec3'))
    for (const s of BUILTINS.filter(b => b.params[0]?.type === 'Entity')) {
      const args = s.params.slice(1).map((p, i) => '${' + (i + 1) + ':' + p.name + '}').join(', ')
      items.push(completion(s.name, 2, signature(s), builtinHint(s), s.name + '(' + args + ')' + (s.result === 'Void' ? ';' : '')))
    }
    items.push(completion('on_collision', 2, '订阅碰撞', undefined, 'on_collision(|e| {\n\t$0\n});'))
  }
  if (!type || type.startsWith('Array<')) {
    items.push(completion('len', 2, 'Int', undefined, 'len()'), completion('push', 2, '追加元素', undefined, 'push(${1:value});'))
  }
  const fields = type ? [FIELD_TYPES[type]] : Object.values(FIELD_TYPES)
  for (const set of fields) for (const [name, t] of Object.entries(set ?? {})) {
    if (!items.some(i => i.label === name)) items.push(completion(name, 5, t))
  }
  return items
}
function complete(doc: Document, index: number) {
  const symbols = visible(doc, index)
  const member = /([_\p{ID_Continue}]+)\s*\.\s*[_\p{ID_Continue}]*$/u.exec(doc.source.slice(Math.max(0, index - 256), index))
  if (member) return members(symbols.get(member[1])?.type)
  const local = Array.from(symbols.values()).map(s =>
    completion(s.name, s.kind === 'function' ? 3 : 6, s.signature ?? s.type))
  return local.concat(globalItems)
}

function hover(doc: Document, index: number): Hover | null {
  const found = lookup(doc, index)
  if (found) {
    const { symbol, at } = found
    const label = symbol.signature ?? symbol.name + ': ' + symbol.type
    return { contents: { kind: 'markdown', value: '`' + label + '`  \n定义于第 ' + symbol.definition.line + ' 行' }, range: toRange(at) }
  }
  const left = doc.source.slice(Math.max(0, index - 128), index).match(/[_\p{ID_Continue}]+$/u)?.[0] ?? ''
  const right = doc.source.slice(index, index + 128).match(/^[_\p{ID_Continue}]+/u)?.[0] ?? ''
  const name = left + right
  const item = globalItems.find(i => i.label === name)
  if (!item) return null
  const overloads = BUILTINS.filter(b => b.name === name).map(s => signature(s))
  const lines = (overloads.length ? overloads : [item.detail]).map(s => '`' + s + '`')
  if (item.documentation) lines.push(item.documentation)
  return { contents: { kind: 'markdown', value: lines.join('  \n') } }
}

// JSON-RPC over a dedicated Worker. This subset uses full-text synchronization and UTF-16 positions.
export class ArcanaLanguageServer {
  private readonly docs = new Map<string, Document>()

  receive(request: Incoming, post: (message: Outgoing) => void) {
    try {
      const result = this.handle(request, post)
      if (request.id !== undefined) post({ jsonrpc: '2.0', id: request.id, result })
    } catch (error) {
      if (request.id !== undefined) post({
        jsonrpc: '2.0', id: request.id,
        error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
      })
      else throw error
    }
  }

  private handle(request: Incoming, post: (message: Outgoing) => void): Result {
    if (request.method === 'initialize') {
      return { capabilities: {
        positionEncoding: 'utf-16', textDocumentSync: { openClose: true, change: 1 },
        completionProvider: { triggerCharacters: ['.'] }, hoverProvider: true, definitionProvider: true,
      } }
    }
    if (request.method === 'initialized') return null
    if (request.method === 'arcana/import') return fromGraph(deserialize(request.params.text))
    if (request.method === 'arcana/link') {
      const { graph, edit } = request.params
      return fromGraph(edit ? changeConstant(graph, edit.id, edit.literal) : graph)
    }
    const { uri } = request.params.textDocument
    if (request.method === 'textDocument/didClose') {
      this.docs.delete(uri)
      post({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [] } })
      return null
    }
    if (request.method === 'textDocument/didOpen' || request.method === 'textDocument/didChange') {
      const { version } = request.params.textDocument
      if (request.method === 'textDocument/didChange' && (this.docs.get(uri)?.version ?? -1) >= version) return null
      const text = request.method === 'textDocument/didOpen' ? request.params.textDocument.text : request.params.contentChanges.at(-1)?.text
      if (text === undefined) return null
      const doc = document(text, version)
      this.docs.set(uri, doc)
      post({
        jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: {
          uri, version, diagnostics: doc.analysis.diagnostics.map(d => ({
            source: 'ArcanaScript', code: d.code, message: d.message, range: toRange(d.span),
            severity: d.severity === 'error' ? 1 : 2,
          })),
        },
      })
      return null
    }
    const doc = this.docs.get(uri)
    if (!doc) throw new Error('文档未打开')
    if (request.method === 'arcana/compile') return doc.analysis
    if (request.method === 'arcana/build') return assemble(doc.analysis)
    if (!('position' in request.params)) return null
    const index = offset(doc, request.params.position)
    if (request.method === 'textDocument/completion') return complete(doc, index)
    if (request.method === 'textDocument/hover') return hover(doc, index)
    const symbol = lookup(doc, index)?.symbol
    return symbol ? { uri, range: toRange(symbol.definition) } : null
  }
}
