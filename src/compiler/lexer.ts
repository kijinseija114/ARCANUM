import { DEFAULT_BUDGET, type SourceSpan } from '../contracts'
import { Diagnostics, origin, through } from './diagnostics'

export interface Token {
  kind: 'name' | 'keyword' | 'int' | 'float' | 'symbol' | 'eof'
  text: string
  span: SourceSpan
}

const keywords = new Set([
  'fn', 'spell', 'let', 'var', 'if', 'else', 'while', 'parallel', 'for', 'in',
  'break', 'return', 'true', 'false',
])
const doubleSymbols = new Set(['->', '..', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%='])
const digit = (ch: string) => ch >= '0' && ch <= '9'
const intDigits = Math.ceil(DEFAULT_BUDGET.intBits * Math.LOG10E * Math.LN2)
const newline = (ch: string) => ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029'

export function lex(source: string, diagnostics: Diagnostics): Token[] {
  if (source.length > 131072) diagnostics.limit('源码长度超过 131072 个 UTF-16 代码单元。', origin)
  const tokens: Token[] = []
  let pos = 0, line = 1, column = 1
  const point = (): SourceSpan => ({ start: pos, end: pos, line, column, endLine: line, endColumn: column })
  const codePoint = () => pos < source.length ? String.fromCodePoint(source.codePointAt(pos)!) : ''
  const advance = (units = 1) => { pos += units; column += units }
  function nextLine() {
    pos += source[pos] === '\r' && source[pos + 1] === '\n' ? 2 : 1
    line++
    column = 1
  }
  function digits() {
    do { advance() } while (digit(source[pos]) || source[pos] === '_')
  }

  while (pos < source.length) {
    const ch = source[pos]
    if (newline(ch)) { nextLine(); continue }
    if (/\s/u.test(ch)) { advance(); continue }
    const pair = source.slice(pos, pos + 2)
    if (pair === '//') {
      while (pos < source.length && !newline(source[pos])) advance()
      continue
    }
    const start = point()
    if (pair === '/*') {
      advance(2)
      let depth = 1
      while (depth && pos < source.length) {
        if (source.startsWith('/*', pos)) { depth++; advance(2) }
        else if (source.startsWith('*/', pos)) { depth--; advance(2) }
        else if (newline(source[pos])) nextLine()
        else advance()
      }
      if (depth) diagnostics.report('E_COMMENT', '多行注释缺少结束符 */。', through(start, point()))
      continue
    }

    if (tokens.length >= 32768) diagnostics.limit('词法单元数量超过 32768。', start)
    let kind: Token['kind']
    if (digit(ch) || (ch === '.' && digit(source[pos + 1]))) {
      kind = 'int'
      if (ch !== '.') digits()
      // In 1..n the two dots belong to the range. In 1.abs() the dot starts a method call.
      if (source[pos] === '.' && digit(source[pos + 1])) {
        kind = 'float'
        advance()
        digits()
      }
      if (source[pos] === 'e' || source[pos] === 'E') {
        kind = 'float'
        advance()
        if (source[pos] === '+' || source[pos] === '-') advance()
        if (digit(source[pos])) digits()
      }
      const text = source.slice(start.start, pos)
      const span = through(start, point())
      if (/_(?![0-9])|__/.test(text) || !/\d$/.test(text)) {
        diagnostics.report('E_NUMBER', '数字格式无效，分隔符 _ 只能放在两个数字之间。', span)
        tokens.push({ kind, text: '0', span })
        continue
      }
      const decimal = text.replaceAll('_', '')
      if (kind === 'float') {
        if (!Number.isFinite(Number(decimal))) diagnostics.report('E_NUMBER', '浮点字面量必须是有限数。', span)
      } else {
        const normalized = decimal.replace(/^0+(?=\d)/, '')
        if (normalized.length > intDigits || BigInt(normalized).toString(2).length > DEFAULT_BUDGET.intBits) {
          diagnostics.limit('整数字面量超过 ' + DEFAULT_BUDGET.intBits + ' 位二进制上限。', span)
        }
      }
    } else if (/[_\p{ID_Start}]/u.test(codePoint())) {
      do { advance(codePoint().length) } while (/[_\p{ID_Continue}]/u.test(codePoint()))
      if (pos - start.start > 128) diagnostics.limit('标识符长度超过 128 个 UTF-16 代码单元。', through(start, point()))
      kind = keywords.has(source.slice(start.start, pos)) ? 'keyword' : 'name'
    } else if (doubleSymbols.has(pair)) {
      kind = 'symbol'
      advance(2)
    } else if ('(){}[]:;,+-*/%=<>!.|'.includes(ch)) {
      kind = 'symbol'
      advance()
    } else {
      advance(codePoint().length)
      diagnostics.report('E_CHAR', '无法识别字符“' + source.slice(start.start, pos) + '”。', through(start, point()))
      continue
    }
    tokens.push({ kind, text: source.slice(start.start, pos), span: through(start, point()) })
  }
  tokens.push({ kind: 'eof', text: '', span: point() })
  return tokens
}
