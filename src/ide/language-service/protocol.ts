import type { CompileResult, Literal, SourceSpan } from '../../contracts'
import type { BuildResult, ProgramData } from '../../app/program'
import type { MagicCircle } from '../../circle/model'

export interface Position { line: number; character: number }
export interface Range { start: Position; end: Position }
export interface Location { uri: string; range: Range }
export interface Completion {
  label: string
  kind: 2 | 3 | 5 | 6 | 14 | 15 | 21 | 22
  detail: string
  documentation?: string
  insertText: string
  insertTextFormat: 1 | 2
}
export interface Hover { contents: { kind: 'markdown'; value: string }; range?: Range }
export interface LspDiagnostic {
  code: string
  source: 'ArcanaScript'
  message: string
  range: Range
  severity: 1 | 2
}
export type TextPosition = { textDocument: { uri: string }; position: Position }
export type Request =
  | { method: 'initialize'; params: { processId: null; rootUri: null; capabilities: object } }
  | { method: 'initialized'; params: object }
  | { method: 'textDocument/didOpen'; params: { textDocument: { uri: string; text: string; languageId: string; version: number } } }
  | { method: 'textDocument/didChange'; params: { textDocument: { uri: string; version: number }; contentChanges: { text: string }[] } }
  | { method: 'textDocument/didClose' | 'arcana/compile' | 'arcana/build'; params: { textDocument: { uri: string } } }
  | { method: 'arcana/import'; params: { text: string } }
  | { method: 'arcana/link'; params: { graph: MagicCircle; edit?: { id: string; literal: Literal } } }
  | { method: 'textDocument/completion' | 'textDocument/hover' | 'textDocument/definition'; params: TextPosition }
export type Incoming = Request & { jsonrpc: '2.0'; id?: number }
export interface Publications {
  jsonrpc: '2.0'
  method: 'textDocument/publishDiagnostics'
  params: { uri: string; version?: number; diagnostics: LspDiagnostic[] }
}
export type Result = CompileResult | BuildResult | ProgramData | Completion[] | Location | Hover | { capabilities: object } | null
export type Outgoing = Publications | { jsonrpc: '2.0'; id: number; result: Result }
  | { jsonrpc: '2.0'; id: number; error: { code: number; message: string } }

export function toRange(span?: SourceSpan): Range {
  return span ? {
    start: { line: span.line - 1, character: span.column - 1 },
    end: { line: span.endLine - 1, character: span.endColumn - 1 },
  } : { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }
}
