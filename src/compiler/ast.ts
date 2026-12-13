import type { SourceSpan, ValueType } from '../contracts'
import type { Token } from './lexer'

export interface Module { functions: FunctionDecl[]; span: SourceSpan }
export interface FunctionDecl {
  kind: 'spell' | 'function'
  name: Token
  params: { name: Token; type: ValueType }[]
  result: ValueType
  body: Block
  span: SourceSpan
}

export interface Block { kind: 'block'; statements: Statement[]; span: SourceSpan }
export interface IfStatement {
  kind: 'if'
  test: Expr
  yes: Block
  no?: Block | IfStatement
  span: SourceSpan
}
export interface ForStatement {
  kind: 'for'
  parallel: boolean
  name: Token
  first: Expr
  end?: Expr
  body: Block
  span: SourceSpan
}
export type Statement = Block | IfStatement | ForStatement | ({
  span: SourceSpan
} & (
  | { kind: 'declare'; name: Token; type?: ValueType; mutable: boolean; init: Expr }
  | { kind: 'assign'; target: Expr; op: Token; value: Expr }
  | { kind: 'while'; test: Expr; body: Block }
  | { kind: 'break' }
  | { kind: 'return'; value?: Expr }
  | { kind: 'expr'; value: Expr }
))

export interface Argument { name?: Token; value: Expr }
export interface Call { kind: 'call'; callee: Expr; args: Argument[]; span: SourceSpan }
export type Expr = Call | ({
  span: SourceSpan
} & (
  | { kind: 'name' | 'literal'; token: Token }
  | { kind: 'array'; items: Expr[]; repeat?: number }
  | { kind: 'member'; receiver: Expr; name: Token }
  | { kind: 'index'; receiver: Expr; index: Expr }
  | { kind: 'lambda'; param: Token; body: Block }
  | { kind: 'unary'; op: Token; operand: Expr }
  | { kind: 'binary'; op: Token; left: Expr; right: Expr }
))
