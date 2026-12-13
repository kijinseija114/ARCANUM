import type { CompileResult, SymbolInfo } from '../contracts'
import { validateIR } from '../ir'
import { Builder } from './builder'
import { Diagnostics, StopCompilation, origin } from './diagnostics'
import { lex } from './lexer'
import { lower } from './lower'
import { Parser } from './parser'

/** Public compiler boundary. Incomplete editor buffers return diagnostics and any available symbols. */
export function compile(source: string): CompileResult {
  const diagnostics = new Diagnostics()
  const symbols: SymbolInfo[] = []
  const result: CompileResult = { diagnostics: diagnostics.items, symbols }
  try {
    if (typeof source !== 'string') {
      diagnostics.report('E_SOURCE', '源码必须是文本。', origin)
      return result
    }
    const module = new Parser(lex(source, diagnostics), diagnostics).parse()
    const ir = lower(module, new Builder(diagnostics, symbols))
    if (!diagnostics.failed) {
      result.diagnostics.push(...validateIR(ir))
      if (!diagnostics.failed) result.ir = ir
    }
  } catch (error) {
    if (!(error instanceof StopCompilation)) {
      result.diagnostics.push({
        severity: 'error', code: 'E_INTERNAL', message: '编译器未能处理这段代码，请尝试拆分表达式。', span: origin,
      })
    }
  }
  return result
}
