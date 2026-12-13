import type { Diagnostic, SourceSpan } from '../contracts'

/** Join locations without re-scanning the source. All offsets, including columns, count UTF-16 units. */
export function through(first: SourceSpan, last: SourceSpan): SourceSpan {
  return {
    start: first.start, end: last.end,
    line: first.line, column: first.column,
    endLine: last.endLine, endColumn: last.endColumn,
  }
}

export const origin: SourceSpan = { start: 0, end: 0, line: 1, column: 1, endLine: 1, endColumn: 1 }
export const MAX_DEPTH = 96
export class StopCompilation extends Error {}

export class Diagnostics {
  readonly items: Diagnostic[] = []
  get failed() { return this.items.some(item => item.severity === 'error') }

  report(code: string, message: string, span: SourceSpan, severity: Diagnostic['severity'] = 'error') {
    if (this.items.length >= 64) {
      this.items.push({ severity: 'error', code: 'E_LIMIT', message: '诊断已达 64 条，请先修复当前错误。', span })
      throw new StopCompilation()
    }
    this.items.push({ severity, code, message, span })
  }

  limit(message: string, span: SourceSpan): never {
    this.report('E_LIMIT', message, span)
    throw new StopCompilation()
  }
}
