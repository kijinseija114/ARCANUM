import {
  BODY_KINDS, FIELD_TYPES, arrayType, binaryResult, elementType, unaryResult,
  type BodyKind, type Opcode, type ScalarType, type SourceSpan, type ValueType,
} from '../contracts'
import type { Block, Expr } from './ast'
import { Frame, type Binding, type Operand, type Scope } from './builder'
import { call } from './calls'
import { MAX_DEPTH } from './diagnostics'
import type { Token } from './lexer'

const binaryOps: Record<string, Opcode> = {
  '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', '%': 'MOD',
  '==': 'EQ', '!=': 'NE', '<': 'LT', '<=': 'LE', '>': 'GT', '>=': 'GE',
}
const vector = (type: ValueType) => type === 'Vec2' || type === 'Vec3'
export const convertible = (from: ValueType, to: ValueType) => from === to || (from === 'Int' && to === 'Float')

/** Expressions are visited in source order. Only type-checked values reach an IR instruction. */
export abstract class Expressions {
  private depth = 0
  constructor(readonly frame: Frame, readonly scope: Scope) {}
  get builder() { return this.frame.builder }
  abstract closure(kind: 'event' | 'parallel', param: Token, type: ValueType, body: Block, input: Operand, span: SourceSpan): Operand

  private find(name: Token): Binding | undefined {
    for (let scope: Scope | undefined = this.scope; scope; scope = scope.parent) {
      const binding = scope.locals.get(name.text)
      if (binding) {
        binding.info.uses.push(name.span)
        return this.frame.capture(binding)
      }
    }
  }
  protected assignable(name: Token): Binding {
    const binding = this.find(name)
    if (!binding) return this.builder.fail('E_NAME', '找不到变量“' + name.text + '”。', name.span)
    if (!binding.mutable) {
      return this.builder.fail('E_IMMUTABLE', '“' + name.text + '”不可重新赋值。可用 var 声明可变变量。', name.span)
    }
    return binding
  }
  private read(name: Token) {
    const binding = this.find(name)
    if (binding) return this.frame.load(binding.slot, name.span)
    if (name.text === 'PI' || name.text === 'TAU') {
      return this.frame.emit('CONST', 'Float', name.span, [], { literal: name.text === 'PI' ? Math.PI : 2 * Math.PI })
    }
    if (BODY_KINDS.includes(name.text as BodyKind)) {
      return this.frame.emit('CONST', 'BodyKind', name.span, [], { literal: name.text })
    }
    return this.builder.fail('E_NAME', '找不到变量或常量“' + name.text + '”。', name.span)
  }
  as(value: Operand, type: ValueType): Operand {
    if (value.type === type) return value
    if (convertible(value.type, type)) {
      return this.frame.emit('BUILTIN', 'Float', value.span, [value], { name: 'to_float' })
    }
    return this.builder.fail('E_TYPE', '需要 ' + type + '，实际得到 ' + value.type + '。', value.span)
  }
  value(expr: Expr, expected?: ValueType): Operand {
    const value = this.expression(expr, expected)
    if (value.type === 'Void') return this.builder.fail('E_VOID', '此操作没有返回值，不能在这里使用。', expr.span)
    return expected ? this.as(value, expected) : value
  }
  protected expression(expr: Expr, expected?: ValueType): Operand {
    // A flat left-associative chain can have a deep AST despite shallow parser recursion.
    if (++this.depth > MAX_DEPTH) this.builder.diagnostics.limit('表达式嵌套超过 ' + MAX_DEPTH + ' 层。', expr.span)
    try { return this.visit(expr, expected) } finally { this.depth-- }
  }
  private visit(expr: Expr, expected?: ValueType): Operand {
    const span = expr.span
    switch (expr.kind) {
      case 'name': return this.read(expr.token)
      case 'literal': {
        const text = expr.token.text.replaceAll('_', '')
        if (expr.token.kind === 'int') {
          return this.frame.emit('CONST', 'Int', span, [], { literal: text.replace(/^0+(?=\d)/, '') })
        }
        if (expr.token.kind === 'float') return this.frame.emit('CONST', 'Float', span, [], { literal: Number(text) })
        return this.frame.emit('CONST', 'Bool', span, [], { literal: text === 'true' })
      }
      case 'unary': {
        const operand = this.value(expr.operand)
        if (expr.op.text === '+' && (operand.type === 'Int' || operand.type === 'Float')) return operand
        const op = expr.op.text === '!' ? 'NOT' : 'NEG'
        const type = expr.op.text !== '+' && unaryResult(op, operand.type)
        if (!type) return this.builder.fail('E_OPERATOR', '无法对 ' + operand.type + ' 使用 ' + expr.op.text + '。', expr.op.span)
        return this.frame.emit(op, type, span, [operand])
      }
      case 'binary': {
        if (expr.op.text === '&&' || expr.op.text === '||') return this.shortCircuit(expr)
        return this.binary(expr.op, this.value(expr.left), this.value(expr.right), span)
      }
      case 'array': return this.array(expr, expected)
      case 'index': {
        const { array, index, type } = this.index(expr)
        return this.frame.emit('GET', type, span, [array, index])
      }
      case 'member': {
        const receiver = this.value(expr.receiver)
        const name = expr.name.text
        if (receiver.type === 'Entity' && (name === 'position' || name === 'velocity')) {
          return this.frame.emit('HOST', 'Vec3', span, [receiver], { name: name + '_of' })
        }
        if (elementType(receiver.type) && (name === 'len' || name === 'length')) {
          return this.frame.emit('LEN', 'Int', span, [receiver])
        }
        const fields = FIELD_TYPES[receiver.type]
        if (fields && Object.hasOwn(fields, name)) return this.frame.emit('FIELD', fields[name], span, [receiver], { name })
        return this.builder.fail('E_FIELD', receiver.type + ' 没有字段“' + name + '”。', expr.name.span)
      }
      case 'call': return call(this, expr)
      case 'lambda': return this.builder.fail('E_CALLBACK', '回调只能作为 on_collision 的处理函数。', span)
    }
  }

  protected binary(token: Token, left: Operand, right: Operand, span: SourceSpan): Operand {
    const op = binaryOps[token.text.length === 2 && '+-*/%'.includes(token.text[0]) ? token.text[0] : token.text]
    if (left.type === 'Int' && (right.type === 'Float' || vector(right.type))) left = this.as(left, 'Float')
    if (right.type === 'Int' && (left.type === 'Float' || vector(left.type))) right = this.as(right, 'Float')
    const type = binaryResult(op, left.type, right.type)
    if (!type) {
      return this.builder.fail('E_OPERATOR', '不能计算 ' + left.type + ' ' + token.text + ' ' + right.type + '。', token.span)
    }
    return this.frame.emit(op, type, span, [left, right])
  }
  private shortCircuit(expr: Extract<Expr, { kind: 'binary' }>) {
    const frame = this.frame
    const first = this.value(expr.left, 'Bool')
    const slot = frame.slot('Bool')
    frame.store(slot, first, expr.left.span)
    const right = frame.block(this.scope)
    const done = frame.block(this.scope)
    const and = expr.op.text === '&&'
    frame.branch(first, and ? right : done, and ? done : right, expr.op.span)
    frame.current = right
    frame.store(slot, this.value(expr.right, 'Bool'), expr.right.span)
    frame.jump(done, expr.span)
    frame.current = done
    return frame.load(slot, expr.span)
  }
  protected index(expr: Extract<Expr, { kind: 'index' }>) {
    const array = this.value(expr.receiver)
    const type = elementType(array.type)
    if (!type) return this.builder.fail('E_ARRAY', '下标访问需要数组，实际得到 ' + array.type + '。', expr.receiver.span)
    const index = this.value(expr.index, 'Int')
    return { array, index, type }
  }
  private array(expr: Extract<Expr, { kind: 'array' }>, expected?: ValueType) {
    let type = expected && elementType(expected)
    let values = expr.items.map(item => this.value(item))
    if (!type) {
      const first = values[0]?.type
      if (!first) return this.builder.fail('E_INFER', '空数组需要明确类型，例如 let a: Array<Int> = [];', expr.span)
      if (elementType(first)) return this.builder.fail('E_ARRAY', '不支持嵌套数组。', expr.span)
      type = first === 'Int' && values.some(v => v.type === 'Float') ? 'Float' : first as ScalarType
    }
    const itemType = type
    values = values.map(value => this.as(value, itemType))
    if (expr.repeat !== undefined) values = Array<Operand>(expr.repeat).fill(values[0])
    return this.frame.emit('ARRAY', arrayType(type), expr.span, values)
  }
}
