import {
  BODY_KINDS, DEFAULT_BUDGET, OPS, SCALARS, arrayType,
  type BodyKind, type IRFunction, type IRNode, type IRScope, type Literal, type Opcode,
  type ProgramIR, type SourceSpan, type ValueType,
} from '../contracts'

export const LIMIT = {
  functions: 1024, blocks: 16_384, nodes: 65_536, scopes: 65_536, slots: 4096,
  args: 4096, operands: 262_144, json: 32 * 1024 * 1024, svg: 64 * 1024 * 1024,
}

export class ProgramError extends Error {
  nodeId?: string
  span?: SourceSpan
  constructor(message: string, readonly code = 'E_STRUCTURE') {
    super(message)
    this.name = 'ProgramError'
  }
}

export function check(ok: unknown, message: string, code?: string): asserts ok {
  if (!ok) throw new ProgramError(message, code)
}

export function atNode(error: unknown, node: Pick<IRNode, 'id' | 'span'>): never {
  if (error instanceof ProgramError && typeof node?.id === 'string' && node.id.length <= 128) {
    error.nodeId = node.id
    error.message = '符文 ' + node.id + ' · ' + error.message
    if (node.span) {
      try {
        validSpan(node.span)
        error.span = node.span
      } catch { /* A malformed location must not leak into the editor. */ }
    }
  }
  throw error
}

// Only plain data is accepted. Unknown fields cannot survive a load/save round trip.
export function shape(value: unknown, required: string, optional = ''): void {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), '结构错误，预期对象。')
  const proto = Object.getPrototypeOf(value)
  check(proto === Object.prototype || proto === null, '对象原型无效。')
  const fields = required.split(' ')
  const keys = Object.keys(value)
  check(keys.length <= fields.length + (optional ? optional.split(' ').length : 0), '对象含未声明字段。')
  for (const k of keys) {
    check(k.length <= 32 && (fields.includes(k) || (optional && optional.split(' ').includes(k))), '对象含未声明字段。')
    check(Object.hasOwn(Object.getOwnPropertyDescriptor(value, k)!, 'value'), '字段必须是普通值。')
  }
  for (const k of fields) check(keys.includes(k), '缺少必需字段 ' + k + '。')
}

export function list(value: unknown, max: number, label: string, min = 0): void {
  check(Array.isArray(value), label + '应为列表。')
  check(value.length >= min && value.length <= max, label + '数量须在 ' + min + ' 到 ' + max + ' 之间。', 'E_LIMIT')
  for (let i = 0; i < value.length; i++) check(Object.hasOwn(value, i), label + '不能有空缺。')
}

export function validId(id: unknown): asserts id is string {
  check(typeof id === 'string' && id.length <= 128 && /^[\p{ID_Continue}.:@$-]+$/u.test(id), '标识符无效。')
}

function validName(name: unknown): void {
  check(typeof name === 'string' && name.length > 0 && name.length <= 256
    && !/[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u.test(name), '名称为空、过长或含无效字符。')
}

const types = new Set<string>([...SCALARS, ...SCALARS.map(arrayType), 'Void'])
export function validType(type: ValueType, allowVoid = false): void {
  check(types.has(type) && (allowVoid || type !== 'Void'), '无效的值类型。', 'E_TYPE')
}

function validSpan(s: SourceSpan): void {
  shape(s, 'start end line column endLine endColumn')
  check(Object.values(s).every(n => Number.isSafeInteger(n) && n <= 131073)
    && s.start >= 0 && s.end >= s.start && s.line > 0 && s.column > 0 && s.endColumn > 0
    && (s.endLine > s.line || (s.line === s.endLine && s.column <= s.endColumn)),
  '源码位置无效。', 'E_SPAN')
}

function validLiteral(type: ValueType, value: Literal | undefined): void {
  if (type === 'Int') {
    check(typeof value === 'string' && value.length <= 1235 && /^(?:0|-?[1-9][0-9]*)$/.test(value)
      && BigInt(value).toString(2).replace('-', '').length <= DEFAULT_BUDGET.intBits,
    'Int 常量须为规范十进制字符串，绝对值最多 4096 位二进制。', 'E_LITERAL')
    return
  }
  const ok = (type === 'Float' && Number.isFinite(value)) || (type === 'Bool' && typeof value === 'boolean')
    || (type === 'BodyKind' && BODY_KINDS.includes(value as BodyKind))
  check(ok, '常量与 ' + type + ' 类型不符或超出范围。', 'E_LITERAL')
}

export const dispatch = (op: Opcode) => op === 'CALL' || op === 'FORK' || op === 'SUBSCRIBE'
export const terminator = (op: Opcode) => op === 'RET' || op === 'BRANCH' || op === 'JUMP'

// The operation determines which immediate fields may occur. Only IR instructions
// carry references to other instructions, blocks and functions in these fields.
export function instruction(n: Omit<IRNode, 'args'>, graph: boolean): void {
  check(n && OPS.includes(n.op), '未知操作码。', 'E_OPCODE')
  let fields = 'id op type ' + (graph ? 'scope inputs outputs' : 'args')
  const named = n.op === 'HOST' || n.op === 'BUILTIN' || n.op === 'FIELD' || (!graph && dispatch(n.op))
  if (named) fields += ' name'
  if (n.op === 'LOAD' || n.op === 'STORE') fields += ' slot'
  if (n.op === 'CONST') fields += ' literal'
  if (!graph && (n.op === 'BRANCH' || n.op === 'JUMP')) fields += ' targets'
  shape(n, fields, 'span')
  validId(n.id)
  if (n.span !== undefined) validSpan(n.span)
  validType(n.type, true)
  if (named) validId(n.name)
  if (n.op === 'CONST') validLiteral(n.type, n.literal)
}

type Signature = Omit<IRFunction, 'blocks'> & { blocks: { id: string; scope: string; head?: string }[] }
type Declarations = Omit<ProgramIR, 'functions'> & { functions: Signature[] }
const rootKinds = ['spell', 'function', 'parallel', 'event']
const scopeKinds = [...rootKinds, 'loop', 'branch', 'block']

export function declarations<P extends Declarations>(p: P, graph: boolean) {
  shape(p, 'version entry mana functions scopes' + (graph ? ' nodes edges' : ''))
  check(p.version === 1, '无法识别版本，仅支持第 1 版。', 'E_VERSION')
  validId(p.entry)
  check(Number.isSafeInteger(p.mana) && p.mana > 0 && p.mana <= DEFAULT_BUDGET.mana,
    '法力上限须为 1 到 ' + DEFAULT_BUDGET.mana + ' 的整数。', 'E_MANA')
  list(p.functions, LIMIT.functions, '函数', 1)
  list(p.scopes, LIMIT.scopes, '作用域', 1)
  const scopes = new Map<string, IRScope>()
  for (const s of p.scopes) {
    shape(s, 'id name kind', 'parent')
    validId(s.id)
    validName(s.name)
    if (s.parent !== undefined) validId(s.parent)
    check(!scopes.has(s.id) && scopeKinds.includes(s.kind), '作用域标识重复或种类无效。', 'E_SCOPE')
    scopes.set(s.id, s)
  }
  const fns = new Map<string, P['functions'][number]>()
  const roots = new Map<string, string>()
  const blocks = new Set<string>()
  let slotCount = 0
  for (const f of p.functions) {
    shape(f, 'id name kind scope result slots paramCount entry blocks')
    validId(f.id)
    validName(f.name)
    validId(f.entry)
    validId(f.scope)
    validType(f.result, true)
    check(!fns.has(f.id) && rootKinds.includes(f.kind), '函数标识重复或种类无效。', 'E_FUNCTION')
    const root = scopes.get(f.scope)
    check(root && !roots.has(f.scope) && root.kind === f.kind, '函数根作用域错误。', 'E_SCOPE')
    check((f.kind !== 'function' && f.kind !== 'spell') || root.parent === undefined,
      '顶层函数不能嵌套。', 'E_SCOPE')
    roots.set(f.scope, f.id)
    fns.set(f.id, f)
    list(f.slots, LIMIT.slots, '局部槽位')
    slotCount += f.slots.length
    check(slotCount <= LIMIT.operands, '局部槽位总数超限。', 'E_LIMIT')
    for (const s of f.slots) {
      shape(s, 'name type')
      validName(s.name)
      validType(s.type)
    }
    check(Number.isInteger(f.paramCount) && f.paramCount >= 0 && f.paramCount <= f.slots.length,
      '形参数量与槽位不匹配。', 'E_SIGNATURE')
    check(f.kind === 'function' || f.result === 'Void', '法术、事件和并行任务必须返回 Void。', 'E_SIGNATURE')
    if (f.kind === 'spell') {
      check(f.id === p.entry && (f.paramCount === 0 || (f.paramCount === 1 && f.slots[0].type === 'Entity')),
        '只能有一个法术入口，可接收一个 Entity 参数。', 'E_ENTRY')
    }
    if (f.kind === 'event') check(f.paramCount > 0 && f.slots[0].type === 'CollisionEvent',
      '事件处理器的首个参数须为 CollisionEvent。', 'E_SIGNATURE')
    list(f.blocks, LIMIT.blocks - blocks.size, '基本块', 1)
    for (const b of f.blocks) {
      shape(b, 'id scope ' + (graph ? 'head' : 'nodes'))
      validId(b.id)
      validId(b.scope)
      if (graph) validId(b.head)
      check(!blocks.has(b.id), '基本块标识重复。', 'E_BLOCK')
      blocks.add(b.id)
    }
    check(f.blocks.some(b => b.id === f.entry && b.scope === f.scope), '函数入口必须指向自身根作用域的基本块。', 'E_ENTRY')
  }
  check(fns.get(p.entry)?.kind === 'spell', '找不到法术入口。', 'E_ENTRY')

  // Resolve parents iteratively, including across captures. Each scope is visited
  // once; maliciously deep or cyclic trees never recurse on the JavaScript stack.
  const owners = new Map<string, string>()
  const pending = new Set<string>()
  for (const start of scopes.values()) {
    const path: IRScope[] = []
    let s: IRScope | undefined = start
    while (s && !owners.has(s.id)) {
      check(!pending.has(s.id), '作用域的父级引用成环。', 'E_SCOPE')
      pending.add(s.id)
      path.push(s)
      if (s.parent === undefined) break
      s = scopes.get(s.parent)
      check(s, '作用域缺少父级。', 'E_SCOPE')
    }
    while (path.length) {
      const item = path.pop()!
      check(!rootKinds.includes(item.kind) || roots.has(item.id), '函数作用域缺少对应函数。', 'E_SCOPE')
      const owner = roots.get(item.id) ?? (item.parent && owners.get(item.parent))
      check(owner, '作用域未归属任何函数。', 'E_SCOPE')
      owners.set(item.id, owner)
    }
  }
  for (const f of p.functions) for (const b of f.blocks) {
    check(owners.get(b.scope) === f.id, '基本块越过函数作用域。', 'E_SCOPE')
  }
  return { fns, scopes, owners }
}
