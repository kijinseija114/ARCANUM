import {
  DEFAULT_BUDGET, type Diagnostic, type IRBlock, type IRFunction, type IRNode,
  type IRScope, type Opcode, type ProgramIR, type SourceSpan, type SymbolInfo, type ValueType,
} from '../contracts'
import type { FunctionDecl } from './ast'
import type { Diagnostics } from './diagnostics'
import type { Token } from './lexer'

export class InvalidStatement extends Error {}

export interface Binding {
  frame: Frame
  slot: number
  info: SymbolInfo
  mutable: boolean
}
export interface Scope {
  id: string
  parent?: Scope
  span: SourceSpan
  locals: Map<string, Binding>
}
export interface Operand {
  id: string
  type: ValueType
  block: IRBlock
  span: SourceSpan
  spill?: number
}
export interface FunctionBinding {
  decl: FunctionDecl
  frame: Frame
  info: SymbolInfo
  parameters: SymbolInfo[]
}
type NodeExtra = Pick<IRNode, 'slot' | 'name' | 'targets' | 'literal'>
const terminators = new Set<Opcode>(['JUMP', 'BRANCH', 'RET'])

/** Program-wide IDs and budgets are local to one compilation, including all generated closures. */
export class Builder {
  readonly program: ProgramIR = { version: 1, mana: DEFAULT_BUDGET.mana, entry: '', functions: [], scopes: [] }
  readonly functions = new Map<string, FunctionBinding>()
  manaDeclared = false
  private operands = 0
  private nodes = 0
  private blocks = 0
  constructor(readonly diagnostics: Diagnostics, readonly symbols: SymbolInfo[]) {}

  fail(code: string, message: string, span: SourceSpan): never {
    this.diagnostics.report(code, message, span)
    throw new InvalidStatement()
  }
  report(code: string, message: string, span: SourceSpan, severity?: Diagnostic['severity']) {
    this.diagnostics.report(code, message, span, severity)
  }
  symbol(token: Token, kind: SymbolInfo['kind'], type: ValueType, scope: SourceSpan): SymbolInfo {
    const info: SymbolInfo = { kind, name: token.text, type, definition: token.span, scope, uses: [] }
    this.symbols.push(info)
    return info
  }
  scope(kind: IRScope['kind'], name: string, span: SourceSpan, parent?: Scope): Scope {
    const id = 's' + this.program.scopes.length
    this.program.scopes.push({ id, kind, name, ...(parent ? { parent: parent.id } : {}) })
    return { id, parent, span, locals: new Map() }
  }
  block(scope: Scope): IRBlock {
    if (this.blocks >= 16384) this.diagnostics.limit('控制流块数量超过 16384。', scope.span)
    return { id: 'b' + this.blocks++, scope: scope.id, nodes: [] }
  }
  node(op: Opcode, type: ValueType, span: SourceSpan, args: string[], extra?: NodeExtra): IRNode {
    if (this.nodes >= 65536) this.diagnostics.limit('指令数量超过 65536。', span)
    this.operands += args.length
    if (args.length > 4096 || this.operands > 262144) this.diagnostics.limit('程序的操作数过多。', span)
    return { id: 'n' + this.nodes++, op, type, span, args, ...extra }
  }
}

/** Per-function lexical storage and CFG construction. A Frame never owns a VM value. */
export class Frame {
  readonly fn: IRFunction
  readonly scope: Scope
  readonly captures: Binding[] = []
  private capturesBySymbol = new Map<SymbolInfo, Binding>()
  private reachable = new Set<string>()
  current: IRBlock

  constructor(
    readonly builder: Builder, kind: IRFunction['kind'], result: ValueType, span: SourceSpan,
    name?: string, parentScope?: Scope, private enclosing?: Frame,
  ) {
    const functions = builder.program.functions
    if (functions.length >= 1024) builder.diagnostics.limit('函数和回调总数超过 1024。', span)
    const id = 'f' + functions.length
    if (!name) {
      name = '__' + kind + functions.length
      while (builder.functions.has(name)) name += '_'
    }
    this.scope = builder.scope(kind, name, span, parentScope)
    this.current = builder.block(this.scope)
    this.reachable.add(this.current.id)
    this.fn = {
      id, name, kind, result, scope: this.scope.id, entry: this.current.id,
      paramCount: 0, slots: [], blocks: [this.current],
    }
    functions.push(this.fn)
  }
  get live() { return this.reachable.has(this.current.id) }
  get open() {
    const last = this.current.nodes.at(-1)
    return !last || !terminators.has(last.op)
  }
  block(scope: Scope) {
    const block = this.builder.block(scope)
    this.fn.blocks.push(block)
    return block
  }
  slot(type: ValueType, name = '__tmp' + this.fn.slots.length) {
    if (this.fn.slots.length + this.captures.length >= 4096) {
      this.builder.diagnostics.limit('单个函数的局部变量和临时值超过 4096。', this.scope.span)
    }
    return this.fn.slots.push({ name, type }) - 1
  }
  bind(scope: Scope, info: SymbolInfo, mutable: boolean): Binding {
    if (scope.locals.has(info.name)) {
      this.builder.report('E_DUPLICATE', '当前作用域已声明“' + info.name + '”。', info.definition)
    }
    const binding = { frame: this, slot: this.slot(info.type, info.name), info, mutable }
    scope.locals.set(info.name, binding)
    if (info.kind === 'parameter') this.fn.paramCount++
    return binding
  }

  // Discover free variables on demand. Negative slots are temporary capture references. Recursing
  // through the enclosing frame forwards variables used only in a deeper, nested callback.
  capture(binding: Binding): Binding {
    if (binding.frame === this) return binding
    const previous = this.capturesBySymbol.get(binding.info)
    if (previous) return previous
    if (this.captures.length >= 32 || this.fn.slots.length + this.captures.length >= 4096) {
      this.builder.diagnostics.limit('回调最多捕获 32 个变量，函数最多使用 4096 个局部位置。', this.scope.span)
    }
    const outer = this.enclosing!.capture(binding)
    const local = { ...binding, frame: this, slot: -this.captures.push(outer) }
    this.capturesBySymbol.set(binding.info, local)
    return local
  }

  // Evaluating a later operand can split a block (e.g. a short-circuit argument). Store the
  // earlier value immediately before its block terminator and reload it at the point of use.
  private idHere(value: Operand): string {
    if (value.block === this.current) return value.id
    if (value.spill === undefined) {
      value.spill = this.slot(value.type)
      const store = this.builder.node('STORE', 'Void', value.span, [value.id], { slot: value.spill })
      value.block.nodes.splice(-1, 0, store)
    }
    return this.load(value.spill, value.span).id
  }
  emit(op: Opcode, type: ValueType, span: SourceSpan, args: Operand[] = [], extra?: NodeExtra): Operand {
    const node = this.builder.node(op, type, span, args.map(arg => this.idHere(arg)), extra)
    this.current.nodes.push(node)
    if (this.live) for (const target of node.targets ?? []) this.reachable.add(target)
    return { id: node.id, type, span, block: this.current }
  }
  load(slot: number, span: SourceSpan) {
    const type = slot < 0 ? this.captures[-1 - slot].info.type : this.fn.slots[slot].type
    return this.emit('LOAD', type, span, [], { slot })
  }
  store(slot: number, value: Operand, span: SourceSpan) {
    this.emit('STORE', 'Void', span, [value], { slot })
  }
  jump(target: IRBlock, span: SourceSpan) {
    if (this.open) this.emit('JUMP', 'Void', span, [], { targets: [target.id] })
  }
  branch(test: Operand, yes: IRBlock, no: IRBlock, span: SourceSpan) {
    this.emit('BRANCH', 'Void', span, [test], { targets: [yes.id, no.id] })
  }
  finish() {
    const fn = this.fn
    if (this.live && this.open) {
      if (fn.result !== 'Void') {
        this.builder.report('E_RETURN', '函数“' + fn.name + '”的所有执行路径都需要返回 ' + fn.result + '。', this.scope.span)
      }
      this.emit('RET', 'Void', this.scope.span)
    }
    fn.blocks = fn.blocks.filter(block => this.reachable.has(block.id))
    const count = this.captures.length
    if (!count) return
    const first = fn.paramCount
    fn.slots.splice(first, 0, ...this.captures.map(({ info }) => ({ name: info.name, type: info.type })))
    fn.paramCount += count
    for (const block of fn.blocks) {
      for (const node of block.nodes) {
        if (node.slot === undefined) continue
        if (node.slot < 0) node.slot = first - node.slot - 1
        else if (node.slot >= first) node.slot += count
      }
    }
  }
}
