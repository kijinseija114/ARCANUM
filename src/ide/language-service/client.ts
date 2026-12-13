import type { CompileResult, Literal } from '../../contracts'
import type { BuildResult, ProgramData } from '../../app/program'
import type { MagicCircle } from '../../circle/model'
import type { Completion, Hover, Location, LspDiagnostic, Outgoing, Position, Request, Result } from './protocol'
import ServiceWorker from './service.worker?worker'

export const uri = 'inmemory://arcanum/main.arc'

export class LanguageClient {
  private readonly worker = new ServiceWorker()
  private sequence = 0
  private version = 0
  private content?: string
  private failure?: Error
  private readonly pending = new Map<number, {
    resolve: (value: Result) => void
    reject: (reason: Error) => void
  }>()
  readonly ready: Promise<void>

  constructor(onDiagnostics: (items: LspDiagnostic[], text: string) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<Outgoing>) => {
      if ('method' in data) {
        if (data.params.version === this.version) onDiagnostics(data.params.diagnostics, this.content ?? '')
        return
      }
      const callbacks = this.pending.get(data.id)
      this.pending.delete(data.id)
      if ('error' in data) callbacks?.reject(new Error(data.error.message))
      else callbacks?.resolve(data.result)
    }
    this.worker.onerror = e => this.fail(new Error(e.message || '语言服务无法启动'))
    this.ready = this.ask({ method: 'initialize', params: { processId: null, rootUri: null, capabilities: {} } })
      .then(() => this.send({ method: 'initialized', params: {} }))
  }

  private fail(error: Error) {
    this.failure = error
    for (const p of this.pending.values()) p.reject(error)
    this.pending.clear()
  }
  private send(request: Request, id?: number) {
    this.worker.postMessage({ jsonrpc: '2.0', ...request, id })
  }
  private ask<T extends Result>(request: Request): Promise<T> {
    if (this.failure) return Promise.reject(this.failure)
    const id = ++this.sequence
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: result => resolve(result as T), reject })
      this.send(request, id)
    })
  }

  sync(text: string) {
    if (this.content === text) return
    const version = ++this.version
    if (this.content === undefined) {
      this.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, version, languageId: 'arcana', text } } })
    } else {
      this.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } })
    }
    this.content = text
  }
  async compile(text: string) {
    await this.ready
    this.sync(text)
    return this.ask<CompileResult>({ method: 'arcana/compile', params: { textDocument: { uri } } })
  }
  async build(text: string) {
    await this.ready
    this.sync(text)
    return this.ask<BuildResult>({ method: 'arcana/build', params: { textDocument: { uri } } })
  }
  async readCircle(text: string) {
    await this.ready
    return this.ask<ProgramData>({ method: 'arcana/import', params: { text } })
  }
  async link(graph: MagicCircle, edit?: { id: string; literal: Literal }) {
    await this.ready
    return this.ask<ProgramData>({ method: 'arcana/link', params: { graph, edit } })
  }
  complete(text: string, position: Position) {
    this.sync(text)
    return this.ask<Completion[]>({ method: 'textDocument/completion', params: { textDocument: { uri }, position } })
  }
  hover(text: string, position: Position) {
    this.sync(text)
    return this.ask<Hover | null>({ method: 'textDocument/hover', params: { textDocument: { uri }, position } })
  }
  definition(text: string, position: Position) {
    this.sync(text)
    return this.ask<Location | null>({ method: 'textDocument/definition', params: { textDocument: { uri }, position } })
  }
  dispose() {
    this.send({ method: 'textDocument/didClose', params: { textDocument: { uri } } })
    this.worker.terminate()
    this.fail(new Error('语言服务已关闭'))
  }
}
