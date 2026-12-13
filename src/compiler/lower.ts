import {
  DEFAULT_BUDGET, elementType, type IRBlock, type IRScope, type SourceSpan, type ValueType,
} from '../contracts'
import type { Block, Call, ForStatement, IfStatement, Module, Statement } from './ast'
import { Builder, Frame, InvalidStatement, type Operand, type Scope } from './builder'
import { reservedCalls } from './calls'
import { Expressions } from './expressions'
import type { Token } from './lexer'

/** Collect all headers before checking any body, so forward calls and mutual recursion work. */
export function lower(module: Module, builder: Builder) {
  for (const decl of module.functions) {
    const { name, kind, result, body, params } = decl
    if (builder.functions.has(name.text) || reservedCalls.has(name.text)) {
      builder.report('E_DUPLICATE', '函数名“' + name.text + '”已被使用。', name.span)
      continue
    }
    const frame = new Frame(builder, kind, result, body.span, name.text)
    if (kind === 'spell') {
      if (builder.program.entry) builder.report('E_ENTRY', '程序只能有一个 spell 入口。', name.span)
      builder.program.entry = frame.fn.id
      if (params.length > 1 || (params.length === 1 && params[0].type !== 'Entity') || result !== 'Void') {
        builder.report('E_ENTRY', 'spell 只能接收零个参数或一个 Entity，且不返回值。', name.span)
      }
    }
    const info = builder.symbol(name, kind, result, module.span)
    const names = params.map(p => p.name.text + ': ' + p.type)
    info.signature = (kind === 'spell' ? 'spell ' : 'fn ') + name.text + '(' + names.join(', ') + ')'
      + (result === 'Void' ? '' : ' -> ' + result)
    const parameters = params.map(p => builder.symbol(p.name, 'parameter', p.type, body.span))
    for (const param of parameters) frame.bind(frame.scope, param, false)
    builder.functions.set(name.text, { decl, frame, info, parameters })
  }
  if (!builder.program.entry) builder.report('E_ENTRY', '程序需要一个 spell 入口。', module.span)
  for (const { decl, frame } of builder.functions.values()) {
    new Body(frame, frame.scope).statements(decl.body)
    frame.finish()
  }
  return builder.program
}

class Body extends Expressions {
  constructor(frame: Frame, scope: Scope, private breakTo?: IRBlock) { super(frame, scope) }
  private child(kind: IRScope['kind'], name: string, span: SourceSpan, breakTo = this.breakTo) {
    return new Body(this.frame, this.builder.scope(kind, name, span, this.scope), breakTo)
  }
  statements(block: Block) {
    let warned = false
    for (const stmt of block.statements) {
      if (!this.frame.open) this.frame.current = this.frame.block(this.scope)
      if (!this.frame.live && !warned) {
        this.builder.report('W_UNREACHABLE', '程序不会执行到这里。', stmt.span, 'warning')
        warned = true
      }
      try { this.statement(stmt) } catch (error) {
        if (!(error instanceof InvalidStatement)) throw error
      }
    }
  }
  private statement(stmt: Statement) {
    const frame = this.frame
    const span = stmt.span
    switch (stmt.kind) {
      case 'declare': {
        const value = this.value(stmt.init, stmt.type)
        const info = this.builder.symbol(stmt.name, 'variable', value.type, this.scope.span)
        const binding = frame.bind(this.scope, info, stmt.mutable)
        frame.store(binding.slot, value, span)
        break
      }
      case 'assign': this.assign(stmt); break
      case 'expr': {
        const expr = stmt.value
        if (expr.kind === 'call' && expr.callee.kind === 'name' && expr.callee.token.text === 'mana_limit') {
          this.mana(expr)
        } else this.expression(expr)
        break
      }
      case 'return': {
        const result = frame.fn.result
        if ((result === 'Void') !== !stmt.value) {
          return this.builder.fail('E_RETURN', result === 'Void' ? '这里不能返回值。' : '这里必须返回 ' + result + '。', span)
        }
        const args = stmt.value ? [this.value(stmt.value, result)] : []
        frame.emit('RET', 'Void', span, args)
        break
      }
      case 'break':
        if (!this.breakTo) return this.builder.fail('E_BREAK', 'break 只能退出当前函数内的普通循环。', span)
        frame.jump(this.breakTo, span)
        break
      case 'if': this.branch(stmt); break
      case 'for': this.forLoop(stmt); break
      case 'while': {
        const done = frame.block(this.scope)
        const loop = this.child('loop', 'while', stmt.body.span, done)
        const check = frame.block(loop.scope)
        const body = frame.block(loop.scope)
        frame.jump(check, span)
        frame.current = check
        frame.branch(loop.value(stmt.test, 'Bool'), body, done, stmt.test.span)
        frame.current = body
        loop.statements(stmt.body)
        frame.jump(check, span)
        frame.current = done
        break
      }
      case 'block': {
        const child = this.child('block', 'block', span)
        const inside = frame.block(child.scope)
        const after = frame.block(this.scope)
        frame.jump(inside, span)
        frame.current = inside
        child.statements(stmt)
        frame.jump(after, span)
        frame.current = after
        break
      }
    }
  }
  private mana(expr: Call) {
    if (this.scope !== this.frame.scope || this.frame.fn.kind !== 'spell') {
      return this.builder.fail('E_MANA', 'mana_limit 只能声明在 spell 的最外层。', expr.span)
    }
    if (this.builder.manaDeclared) return this.builder.fail('E_MANA', 'mana_limit 只能声明一次。', expr.span)
    const arg = expr.args[0]
    const input = arg?.value
    if (expr.args.length !== 1 || (arg.name && arg.name.text !== 'amount')
      || input.kind !== 'literal' || input.token.kind !== 'int') {
      return this.builder.fail('E_MANA', 'mana_limit 需要一个正整数字面量。', expr.span)
    }
    const amount = Number(input.token.text.replaceAll('_', ''))
    if (amount < 1 || amount > DEFAULT_BUDGET.mana) {
      return this.builder.fail('E_MANA', '法力上限必须在 1 到 ' + DEFAULT_BUDGET.mana + ' 之间。', input.span)
    }
    this.builder.manaDeclared = true
    this.builder.program.mana = amount
  }
  private assign(stmt: Extract<Statement, { kind: 'assign' }>) {
    const { target, op, span } = stmt
    const frame = this.frame
    const rhs = (type: ValueType, read: () => Operand) => op.text === '='
      ? this.value(stmt.value, type)
      : this.as(this.binary(op, read(), this.value(stmt.value), span), type)
    if (target.kind === 'name') {
      const binding = this.assignable(target.token)
      const value = rhs(binding.info.type, () => frame.load(binding.slot, target.span))
      frame.store(binding.slot, value, span)
    } else if (target.kind === 'index') {
      // Capture the receiver and subscript exactly once, before evaluating the right side.
      const { array, index, type } = this.index(target)
      const value = rhs(type, () => frame.emit('GET', type, target.span, [array, index]))
      frame.emit('SET', 'Void', span, [array, index, value])
    } else this.builder.fail('E_ASSIGN', '只能给 var 变量或数组元素赋值。', target.span)
  }
  private branch(stmt: IfStatement) {
    const frame = this.frame
    const test = this.value(stmt.test, 'Bool')
    const yes = this.child('branch', 'if', stmt.yes.span)
    const no = stmt.no && this.child('branch', 'else', stmt.no.span)
    const thenBlock = frame.block(yes.scope)
    const done = frame.block(this.scope)
    const elseBlock = no ? frame.block(no.scope) : done
    frame.branch(test, thenBlock, elseBlock, stmt.test.span)
    frame.current = thenBlock
    yes.statements(stmt.yes)
    frame.jump(done, stmt.yes.span)
    if (no && stmt.no) {
      frame.current = elseBlock
      if (stmt.no.kind === 'if') no.branch(stmt.no)
      else no.statements(stmt.no)
      frame.jump(done, stmt.no.span)
    }
    frame.current = done
  }
  private forLoop(stmt: ForStatement) {
    const { name, first, end, span, body } = stmt
    const frame = this.frame
    const source = this.value(first, end ? 'Int' : undefined)
    const type = end ? 'Int' : elementType(source.type)
    if (!type) return this.builder.fail('E_ITERABLE', 'for 需要数组或整数范围，例如 0..10。', first.span)
    // Evaluate both bounds (or the array reference and initial length) just once.
    const counter = frame.slot('Int')
    const limit = frame.slot('Int')
    let collection: number | undefined
    if (end) {
      frame.store(counter, source, first.span)
      frame.store(limit, this.value(end, 'Int'), end.span)
    } else {
      collection = frame.slot(source.type)
      frame.store(collection, source, first.span)
      frame.store(counter, frame.emit('CONST', 'Int', span, [], { literal: '0' }), span)
      frame.store(limit, frame.emit('LEN', 'Int', first.span, [source]), span)
    }
    const done = frame.block(this.scope)
    const loop = this.child('loop', 'for ' + name.text, body.span, done)
    const check = frame.block(loop.scope)
    const iteration = frame.block(loop.scope)
    frame.jump(check, span)
    frame.current = check
    const test = frame.emit('LT', 'Bool', span, [frame.load(counter, span), frame.load(limit, span)])
    frame.branch(test, iteration, done, span)
    frame.current = iteration
    const index = frame.load(counter, name.span)
    const value = collection === undefined ? index
      : frame.emit('GET', type, name.span, [frame.load(collection, first.span), index])
    if (stmt.parallel) loop.closure('parallel', name, type, body, value, span)
    else {
      const info = this.builder.symbol(name, 'variable', type, body.span)
      const binding = frame.bind(loop.scope, info, false)
      frame.store(binding.slot, value, name.span)
      loop.statements(body)
    }
    if (frame.open && frame.live) {
      const previous = frame.load(counter, span)
      const one = frame.emit('CONST', 'Int', span, [], { literal: '1' })
      frame.store(counter, frame.emit('ADD', 'Int', span, [previous, one]), span)
      frame.jump(check, span)
    }
    frame.current = done
    if (stmt.parallel) frame.emit('JOIN', 'Void', span)
  }

  closure(kind: 'parallel' | 'event', param: Token, type: ValueType, body: Block, input: Operand, span: SourceSpan) {
    const child = new Frame(this.builder, kind, 'Void', body.span, undefined, this.scope, this.frame)
    const info = this.builder.symbol(param, 'parameter', type, body.span)
    child.bind(child.scope, info, false)
    new Body(child, child.scope).statements(body)
    child.finish()
    const args = [input, ...child.captures.map(binding => this.frame.load(binding.slot, span))]
    return this.frame.emit(kind === 'event' ? 'SUBSCRIBE' : 'FORK', 'Void', span, args, { name: child.fn.id })
  }
}
