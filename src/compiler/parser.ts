import { SCALARS, arrayType, type ScalarType, type SourceSpan, type ValueType } from '../contracts'
import type { Argument, Block, Expr, FunctionDecl, Module, Statement } from './ast'
import { Diagnostics, MAX_DEPTH, origin, through } from './diagnostics'
import type { Token } from './lexer'

class SyntaxFailure extends Error {}
const assignments = new Set(['=', '+=', '-=', '*=', '/=', '%='])
const priorities = new Map([
  ['||', 1], ['&&', 2], ['==', 3], ['!=', 3],
  ['<', 4], ['<=', 4], ['>', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6],
])
const statements = new Set(['let', 'var', 'if', 'while', 'parallel', 'for', 'break', 'return', '{'])

/** Recursive descent for statements, precedence climbing for expressions. */
export class Parser {
  private index = 0
  private depth = 0
  constructor(private tokens: Token[], private diagnostics: Diagnostics) {}
  private get current() { return this.tokens[this.index] }
  private is(text: string) { return this.current.text === text }
  private next() { return this.tokens[this.index++] }
  private take(text: string) { return this.is(text) ? this.next() : undefined }
  private span(start: SourceSpan) { return through(start, this.tokens[this.index - 1].span) }
  private fail(message: string): never {
    this.diagnostics.report('E_SYNTAX', message, this.current.span)
    throw new SyntaxFailure()
  }
  private want(text: string) { return this.take(text) ?? this.fail('这里需要“' + text + '”。') }
  private name() { return this.current.kind === 'name' ? this.next() : this.fail('这里需要标识符。') }
  private enter() {
    if (++this.depth > MAX_DEPTH) this.diagnostics.limit('语法嵌套超过 ' + MAX_DEPTH + ' 层。', this.current.span)
  }
  private atDeclaration() { return this.is('spell') || this.is('fn') || this.current.kind === 'eof' }

  parse(): Module {
    const functions: FunctionDecl[] = []
    while (this.current.kind !== 'eof') {
      try {
        if (!this.atDeclaration()) this.fail('顶层只能声明 spell 或 fn。')
        functions.push(this.functionDecl())
      } catch (error) {
        if (!(error instanceof SyntaxFailure)) throw error
        while (!this.atDeclaration()) this.next()
      }
    }
    return { functions, span: through(origin, this.current.span) }
  }

  private functionDecl(): FunctionDecl {
    const head = this.next()
    const name = this.name()
    const kind = head.text === 'spell' ? 'spell' : 'function'
    const params: FunctionDecl['params'] = []
    this.want('(')
    while (!this.is(')')) {
      const param = this.name()
      this.want(':')
      params.push({ name: param, type: this.type() })
      if (!this.take(',')) break
    }
    this.want(')')
    const result = this.take('->') ? this.type(true) : 'Void'
    const body = this.block()
    return { kind, name, params, result, body, span: this.span(head.span) }
  }

  private type(allowVoid = false): ValueType {
    const token = this.name()
    if (token.text === 'Void' && allowVoid) return 'Void'
    const array = token.text === 'Array'
    if (array) this.want('<')
    const element = array ? this.name() : token
    let scalar = element.text as ScalarType
    if (!SCALARS.includes(scalar)) {
      this.diagnostics.report('E_TYPE_NAME', '这里不能使用类型“' + element.text + '”。', element.span)
      scalar = 'Int' // recover with a valid type so the editor can still index the rest of the file
    }
    if (!array) return scalar
    // In Array<Int>=[] the scanner read >= as a single comparison operator.
    if (this.is('>=')) {
      const s = this.current.span
      this.tokens[this.index] = { kind: 'symbol', text: '=', span: { ...s, start: s.start + 1, column: s.column + 1 } }
    } else this.want('>')
    return arrayType(scalar)
  }

  private block(): Block {
    const start = this.want('{').span
    const body: Statement[] = []
    while (!this.is('}') && !this.atDeclaration()) {
      const mark = this.index
      try {
        body.push(this.statement())
      } catch (error) {
        if (!(error instanceof SyntaxFailure)) throw error
        // Stop before a new declaration or statement, but never retry the failing token indefinitely.
        if (this.index === mark) this.next()
        while (!this.atDeclaration() && !this.is('}') && !statements.has(this.current.text)) {
          if (this.next().text === ';') break
        }
      }
    }
    const end = this.take('}')
    if (!end) this.diagnostics.report('E_SYNTAX', '代码块缺少结束符 }。', this.current.span)
    return { kind: 'block', statements: body, span: through(start, end?.span ?? this.current.span) }
  }

  private statement(): Statement {
    this.enter()
    try { return this.readStatement() } finally { this.depth-- }
  }
  private semicolon(start: SourceSpan) {
    if (!this.take(';')) this.diagnostics.report('E_SYNTAX', '语句结尾需要分号。', this.current.span)
    return this.span(start)
  }
  private readStatement(): Statement {
    const start = this.current.span
    if (this.is('{')) return this.block()
    if (this.is('let') || this.is('var')) {
      const mutable = this.next().text === 'var'
      const name = this.name()
      const type = this.take(':') ? this.type() : undefined
      this.want('=')
      const init = this.expression()
      return { kind: 'declare', mutable, name, type, init, span: this.semicolon(start) }
    }
    if (this.take('if')) {
      const test = this.expression()
      const yes = this.block()
      const no = this.take('else') ? (this.is('if') ? this.statement() : this.block()) : undefined
      if (no && no.kind !== 'if' && no.kind !== 'block') this.fail('else 后需要 if 或代码块。')
      return { kind: 'if', test, yes, no, span: this.span(start) }
    }
    if (this.take('while')) {
      const test = this.expression()
      const body = this.block()
      return { kind: 'while', test, body, span: this.span(start) }
    }
    const parallel = !!this.take('parallel')
    if (parallel || this.is('for')) {
      this.want('for')
      const name = this.name()
      this.want('in')
      const first = this.expression()
      const end = this.take('..') ? this.expression() : undefined
      const body = this.block()
      return { kind: 'for', name, parallel, first, end, body, span: this.span(start) }
    }
    if (this.take('break')) return { kind: 'break', span: this.semicolon(start) }
    if (this.take('return')) {
      const value = this.is(';') || this.is('}') ? undefined : this.expression()
      return { kind: 'return', value, span: this.semicolon(start) }
    }
    const target = this.expression()
    if (assignments.has(this.current.text)) {
      const op = this.next()
      const value = this.expression()
      return { kind: 'assign', op, target, value, span: this.semicolon(start) }
    }
    return { kind: 'expr', value: target, span: this.semicolon(start) }
  }

  private expression(min = 1): Expr {
    this.enter()
    try {
      let left = this.primary()
      while (true) {
        const first = left.span
        if (this.take('(')) {
          const args: Argument[] = []
          while (!this.is(')')) {
            let name: Token | undefined
            if (this.current.kind === 'name' && this.tokens[this.index + 1].text === ':') {
              name = this.next()
              this.next()
            }
            args.push({ name, value: this.expression() })
            if (!this.take(',')) break
          }
          this.want(')')
          left = { kind: 'call', callee: left, args, span: this.span(first) }
        } else if (this.take('.')) {
          const name = this.name()
          left = { kind: 'member', receiver: left, name, span: this.span(first) }
        } else if (this.take('[')) {
          const index = this.expression()
          this.want(']')
          left = { kind: 'index', receiver: left, index, span: this.span(first) }
        } else {
          const priority = priorities.get(this.current.text) ?? 0
          if (priority < min) return left
          const op = this.next()
          const right = this.expression(priority + 1)
          left = { kind: 'binary', left, op, right, span: this.span(first) }
        }
      }
    } finally { this.depth-- }
  }

  private primary(): Expr {
    const token = this.current
    const start = token.span
    if (token.kind === 'name' || token.kind === 'int' || token.kind === 'float' || this.is('true') || this.is('false')) {
      this.next()
      return { kind: token.kind === 'name' ? 'name' : 'literal', token, span: start }
    }
    if (this.take('!') || this.take('-') || this.take('+')) {
      const operand = this.expression(7)
      return { kind: 'unary', op: token, operand, span: this.span(start) }
    }
    if (this.take('(')) {
      const expr = this.expression()
      this.want(')')
      return { ...expr, span: this.span(start) }
    }
    if (this.take('[')) {
      const items: Expr[] = []
      let repeat: number | undefined
      while (!this.is(']')) {
        items.push(this.expression())
        if (items.length === 1 && this.take(';')) {
          if (this.current.kind !== 'int') this.fail('重复次数需要整数字面量。')
          const count = this.next()
          repeat = Number(count.text.replaceAll('_', ''))
          if (repeat > 4096) this.diagnostics.limit('数组的重复次数不能超过 4096。', count.span)
          break
        }
        if (!this.take(',')) break
      }
      this.want(']')
      return { kind: 'array', items, repeat, span: this.span(start) }
    }
    if (this.take('|')) {
      const param = this.name()
      this.want('|')
      let body: Block
      if (this.is('{')) body = this.block()
      else {
        const value = this.expression()
        body = { kind: 'block', statements: [{ kind: 'expr', value, span: value.span }], span: value.span }
      }
      return { kind: 'lambda', param, body, span: this.span(start) }
    }
    this.fail('这里需要一个表达式。')
  }
}
