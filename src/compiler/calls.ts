import { BUILTINS, elementType, type SourceSpan, type SymbolInfo } from '../contracts'
import type { Argument, Call, Expr } from './ast'
import type { Operand } from './builder'
import type { Expressions } from './expressions'
import type { Token } from './lexer'

const forms = new Map<string, string[]>([
  ['mana_limit', ['amount']], ['wait_ticks', ['ticks']], ['unsubscribe', ['entity']],
  ['on_collision', ['entity', 'callback']], ['release', ['effect', 'event']],
  ['len', ['array']], ['push', ['array', 'value']],
  ['launch', ['entity', 'direction', 'joules']],
])
export const reservedCalls = new Set([...forms.keys(), ...BUILTINS.map(s => s.name)])

// An argument's evaluation order is its position in the source. Only its destination changes.
function positions(ctx: Expressions, name: Token, args: Argument[], params: string[], symbols?: SymbolInfo[]) {
  if (args.length !== params.length) {
    return ctx.builder.fail('E_ARITY', name.text + ' 需要 ' + params.length + ' 个实参，收到 ' + args.length + ' 个。', name.span)
  }
  const used = new Set<number>()
  const names = new Map(params.map((p, i) => [p, i]))
  let named = false
  return args.map((arg, i) => {
    if (!arg.name) {
      if (named) return ctx.builder.fail('E_ARGUMENT', '位置实参要写在命名实参之前。', arg.value.span)
      used.add(i)
      return i
    }
    named = true
    const pos = names.get(arg.name.text)
    if (pos === undefined) return ctx.builder.fail('E_ARGUMENT', '没有名为“' + arg.name.text + '”的形参。', arg.name.span)
    if (used.has(pos)) return ctx.builder.fail('E_ARGUMENT', '重复传入了“' + arg.name.text + '”。', arg.name.span)
    used.add(pos)
    symbols?.[pos].uses.push(arg.name.span)
    return pos
  })
}

export function call(ctx: Expressions, expr: Call): Operand {
  const { callee, span } = expr
  let name: Token
  let args = expr.args
  if (callee.kind === 'name') name = callee.token
  else if (callee.kind === 'member') {
    name = callee.name
    args = [{ value: callee.receiver }, ...args]
  } else return ctx.builder.fail('E_CALL', '这里只能调用具名函数或方法。', callee.span)

  const frame = ctx.frame
  const text = name.text
  const form = forms.get(text)
  if (form) {
    const dest = positions(ctx, name, args, form)
    const inputs: Expr[] = []
    args.forEach((arg, i) => { inputs[dest[i]] = arg.value })
    switch (text) {
      case 'mana_limit': return ctx.builder.fail('E_MANA', 'mana_limit 必须独立声明在 spell 的最外层。', span)
      case 'wait_ticks': return frame.emit('WAIT', 'Void', span, [ctx.value(inputs[0], 'Int')])
      case 'unsubscribe': return frame.emit('UNSUBSCRIBE', 'Void', span, [ctx.value(inputs[0], 'Entity')])
      case 'on_collision': {
        const target = ctx.value(inputs[0], 'Entity')
        const callback = inputs[1]
        if (callback.kind !== 'lambda') {
          return ctx.builder.fail('E_CALLBACK', '碰撞回调需要写成 |e| { … } 或 |e| 表达式。', callback.span)
        }
        return ctx.closure('event', callback.param, 'CollisionEvent', callback.body, target, span)
      }
      case 'release': return release(ctx, inputs[0], inputs[1], span)
      case 'launch': {
        const values: Operand[] = []
        const types = ['Entity', 'Vec3', 'Float'] as const
        args.forEach((arg, i) => { values[dest[i]] = ctx.value(arg.value, types[dest[i]]) })
        const [body, direction, energy] = values
        // p_goal = unit(direction) * sqrt(2 m K). The graph contains
        // ordinary, inspectable operations, including the correction for
        // existing momentum. The host bills only the actual bounded change.
        const m = frame.emit('HOST', 'Float', span, [body], { name: 'mass_of' })
        const p = frame.emit('HOST', 'Vec3', span, [body], { name: 'momentum_of' })
        const twice = frame.emit('ADD', 'Float', span, [energy, energy])
        const square = frame.emit('MUL', 'Float', span, [m, twice])
        const magnitude = frame.emit('BUILTIN', 'Float', span, [square], { name: 'sqrt' })
        const unit = frame.emit('BUILTIN', 'Vec3', span, [direction], { name: 'normalize' })
        const goal = frame.emit('MUL', 'Vec3', span, [unit, magnitude])
        const impulse = frame.emit('SUB', 'Vec3', span, [goal, p])
        return frame.emit('HOST', 'Void', span, [body, impulse], { name: 'apply_impulse' })
      }
      case 'push':
      case 'len': {
        const values: Operand[] = []
        args.forEach((arg, i) => { values[dest[i]] = ctx.value(arg.value) })
        const element = elementType(values[0].type)
        if (!element) return ctx.builder.fail('E_ARRAY', text + ' 需要数组。', inputs[0].span)
        if (text === 'len') return frame.emit('LEN', 'Int', span, values)
        return frame.emit('PUSH', 'Void', span, [values[0], ctx.as(values[1], element)])
      }
    }
  }

  const fn = ctx.builder.functions.get(text)
  const values: Operand[] = []
  if (fn) {
    if (fn.decl.kind === 'spell') return ctx.builder.fail('E_CALL', 'spell 是施法入口，不能作为函数调用。', name.span)
    fn.info.uses.push(name.span)
    const dest = positions(ctx, name, args, fn.parameters.map(p => p.name), fn.parameters)
    args.forEach((arg, i) => {
      const pos = dest[i]
      values[pos] = ctx.value(arg.value, fn.parameters[pos].type)
    })
    return frame.emit('CALL', fn.decl.result, span, values, { name: fn.frame.fn.id })
  }

  const candidates = BUILTINS.filter(sig => sig.name === text)
  if (!candidates.length) return ctx.builder.fail('E_CALL', '找不到函数“' + text + '”。', name.span)
  const dest = positions(ctx, name, args, candidates[0].params.map(p => p.name))
  args.forEach((arg, i) => { values[dest[i]] = ctx.value(arg.value) })
  let cost = Infinity
  let best: typeof candidates[number] | undefined
  for (const sig of candidates) {
    if (sig.params.length !== args.length) continue
    let promotions = 0
    for (const [i, p] of sig.params.entries()) {
      if (values[i].type === p.type) continue
      if (values[i].type === 'Int' && p.type === 'Float') promotions++
      else { promotions = Infinity; break }
    }
    if (promotions < cost) { best = sig; cost = promotions }
  }
  if (!best) {
    const actual = values.map(v => v.type).join(', ')
    const expected = candidates.map(sig => '(' + sig.params.map(p => p.type).join(', ') + ')').join(' 或 ')
    return ctx.builder.fail('E_TYPE', text + ' 收到 (' + actual + ')，需要 ' + expected + '。', span)
  }
  const inputs = best.params.map((p, i) => ctx.as(values[i], p.type))
  return frame.emit(best.kind === 'host' ? 'HOST' : 'BUILTIN', best.result, span, inputs, { name: text })
}

// The shorthand goes through the same host calls, ownership checks and metering as explicit code.
function release(ctx: Expressions, effect: Expr, event: Expr, span: SourceSpan) {
  if (effect.kind !== 'name' || effect.token.text !== 'Impulse') {
    return ctx.builder.fail('E_EFFECT', 'release 的第一个参数需要写作 Impulse。', effect.span)
  }
  const frame = ctx.frame
  const input = ctx.value(event, 'CollisionEvent')
  const other = frame.emit('FIELD', 'Entity', event.span, [input], { name: 'other' })
  const dynamic = frame.emit('HOST', 'Bool', span, [other], { name: 'is_dynamic' })
  const apply = frame.block(ctx.scope)
  const done = frame.block(ctx.scope)
  frame.branch(dynamic, apply, done, span)
  frame.current = apply
  const normal = frame.emit('FIELD', 'Vec3', event.span, [input], { name: 'normal' })
  const speed = frame.emit('FIELD', 'Float', event.span, [input], { name: 'speed' })
  const impulse = frame.emit('MUL', 'Vec3', span, [frame.emit('NEG', 'Vec3', span, [normal]), speed])
  const result = frame.emit('HOST', 'Void', span, [other, impulse], { name: 'apply_impulse' })
  frame.jump(done, span)
  frame.current = done
  return result
}
