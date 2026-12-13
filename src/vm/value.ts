import {
  color, sameEntity, vec3, type CollisionEvent, type EntityHandle, type Opcode,
  type Value, type Vec2, type Vec3,
} from '../contracts'

export class Fault extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export function bits(n: bigint) {
  return (n < 0n ? -n : n).toString(2).length
}

export function checkInt(n: bigint, limit: number) {
  if (bits(n) > limit) throw new Fault('INT_LIMIT', '整数超出 ' + limit + ' 位的绝对值上限。')
  return n
}

export function readInt(text: string, limit: number) {
  // Reject oversized input before asking the JS engine to perform a decimal conversion.
  const digits = text.length - Number(text[0] === '-')
  if (digits > Math.ceil(limit * Math.LOG10E * Math.LN2)) throw new Fault('INT_LIMIT', '整数字面量超出位数上限。')
  return checkInt(BigInt(text), limit)
}

function displayFloat(n: number) {
  return String(Number(n.toPrecision(7)))
}

export function formatValue(value: Value | undefined): string {
  if (value === undefined) return '—'
  if (typeof value === 'bigint') {
    if (value >= (1n << 256n) || value <= -(1n << 256n)) return `${value < 0n ? '−' : ''}Int(${bits(value)} bits)`
    return String(value)
  }
  if (typeof value === 'number') return displayFloat(value)
  if (typeof value !== 'object') return String(value)
  switch (value.kind) {
    case 'Array': return `Array<${value.element}>[${value.items.length}]`
    case 'Vec2': return `(${displayFloat(value.x)}, ${displayFloat(value.y)})`
    case 'Vec3': return `(${displayFloat(value.x)}, ${displayFloat(value.y)}, ${displayFloat(value.z)})`
    case 'Color': return `rgb(${displayFloat(value.r)}, ${displayFloat(value.g)}, ${displayFloat(value.b)})`
    case 'Entity': return `#${value.id}@${value.generation}`
    case 'CollisionEvent': return `${formatValue(value.entity)} ↔ ${formatValue(value.other)} · ${displayFloat(value.speed)}`
  }
}

export function isHandle(v: Value | undefined): v is EntityHandle {
  return typeof v === 'object' && v?.kind === 'Entity' &&
    Number.isSafeInteger(v.id) && Number.isSafeInteger(v.generation) && v.generation >= 0
}

export function isVec3(v: Value | undefined): v is Vec3 {
  return typeof v === 'object' && v?.kind === 'Vec3' && [v.x, v.y, v.z].every(Number.isFinite)
}

export function copyEvent(v: CollisionEvent): CollisionEvent {
  if (!v || v.kind !== 'CollisionEvent' || !isHandle(v.entity) || !isHandle(v.other) ||
    !isVec3(v.point) || !isVec3(v.normal) || !Number.isFinite(v.speed)) {
    throw new Fault('INVALID_EVENT', '物理事件中的实体、坐标或速度无效。')
  }
  return {
    kind: 'CollisionEvent', entity: copyHandle(v.entity), other: copyHandle(v.other),
    point: vec3(v.point.x, v.point.y, v.point.z), normal: vec3(v.normal.x, v.normal.y, v.normal.z), speed: v.speed,
  }
}

export function copyHandle(v: EntityHandle): EntityHandle {
  return { kind: 'Entity', id: v.id, generation: v.generation }
}

export function checkNumber(v: Value, limit: number) {
  if (typeof v === 'bigint') checkInt(v, limit)
  if ((typeof v === 'number' && !Number.isFinite(v)) ||
    (typeof v === 'object' && ((v.kind === 'Vec2' && ![v.x, v.y].every(Number.isFinite)) ||
      (v.kind === 'Vec3' && !isVec3(v))))) throw new Fault('NON_FINITE', '浮点运算超出范围或定义域。')
}

function equal(a: Value, b: Value): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b
  switch (a.kind) {
    case 'Entity': return b.kind === 'Entity' && sameEntity(a, b)
    case 'Vec2': return b.kind === 'Vec2' && a.x === b.x && a.y === b.y
    case 'Vec3': return b.kind === 'Vec3' && a.x === b.x && a.y === b.y && a.z === b.z
    case 'Color': return b.kind === 'Color' && a.r === b.r && a.g === b.g && a.b === b.b
    case 'CollisionEvent': return b.kind === 'CollisionEvent' && sameEntity(a.entity, b.entity) &&
      sameEntity(a.other, b.other) && equal(a.point, b.point) && equal(a.normal, b.normal) && a.speed === b.speed
    case 'Array': return false // Array comparison is rejected by the verifier.
  }
}

type Vector = Vec2 | Vec3

function mapVector(v: Vector, fn: (n: number) => number): Vector {
  return v.kind === 'Vec2' ? { kind: 'Vec2', x: fn(v.x), y: fn(v.y) } : vec3(fn(v.x), fn(v.y), fn(v.z))
}

function combine(a: Vector, b: Vector, sign: number): Vector {
  const x = a.x + b.x * sign
  const y = a.y + b.y * sign
  return a.kind === 'Vec3' && b.kind === 'Vec3' ? vec3(x, y, a.z + b.z * sign) : { kind: 'Vec2', x, y }
}

function length(v: Vector) {
  return v.kind === 'Vec2' ? Math.hypot(v.x, v.y) : Math.hypot(v.x, v.y, v.z)
}

export function arithmetic(op: Opcode, a: Value, b: Value): Value {
  switch (op) {
    case 'EQ': return equal(a, b)
    case 'NE': return !equal(a, b)
    case 'LT': return a < b
    case 'LE': return a <= b
    case 'GT': return a > b
    case 'GE': return a >= b
    case 'NOT': return !a
    case 'OR': return a || b
    case 'AND': return a && b
  }
  if ((op === 'DIV' || op === 'MOD') && (b === 0 || b === 0n)) throw new Fault('DIV_BY_ZERO', '除数不能为零。')
  if (typeof a === 'bigint') {
    switch (op) {
      case 'NEG': return -a
      case 'ADD': return a + (b as bigint)
      case 'SUB': return a - (b as bigint)
      case 'MUL': return a * (b as bigint)
      case 'DIV': return a / (b as bigint)
      case 'MOD': return a % (b as bigint)
    }
  }
  if (typeof a === 'number') {
    switch (op) {
      case 'NEG': return -a
      case 'ADD': return a + (b as number)
      case 'SUB': return a - (b as number)
      case 'MUL': return typeof b === 'number' ? a * b : mapVector(b as Vector, n => a * n)
      case 'DIV': return a / (b as number)
    }
  }
  const v = a as Vector
  switch (op) {
    case 'NEG': return mapVector(v, n => -n)
    case 'ADD': return combine(v, b as Vector, 1)
    case 'SUB': return combine(v, b as Vector, -1)
    case 'MUL': return mapVector(v, n => n * (b as number))
    case 'DIV': return mapVector(v, n => n / (b as number))
    default: throw new Fault('INVALID_BYTECODE', '未知算术指令。')
  }
}

export function builtin(name: string, args: Value[], tick: number, mana: number): Value {
  const [a, b, c] = args
  const v = a as Vector
  const w = b as Vector
  switch (name) {
    case 'vec2': return { kind: 'Vec2', x: a as number, y: b as number }
    case 'vec3': return vec3(a as number, b as number, c as number)
    case 'color':
      if (args.some(n => (n as number) < 0 || (n as number) > 1)) throw new Fault('COLOR_RANGE', '颜色通道必须在 0 到 1 之间。')
      return color(a as number, b as number, c as number)
    case 'to_int': return BigInt(Math.trunc(a as number))
    case 'to_float': return Number(a)
    case 'tick': return BigInt(tick)
    case 'mana_remaining': return BigInt(mana)
    case 'sin': return Math.sin(a as number)
    case 'cos': return Math.cos(a as number)
    case 'sqrt': return Math.sqrt(a as number)
    case 'floor': return Math.floor(a as number)
    case 'ceil': return Math.ceil(a as number)
    case 'abs': return typeof a === 'bigint' ? (a < 0n ? -a : a) : Math.abs(a as number)
    case 'min': return a < b ? a : b
    case 'max': return a > b ? a : b
    case 'clamp':
      if (b > c) throw new Fault('INVALID_RANGE', 'clamp 下界不能高于上界。')
      return a < b ? b : a > c ? c : a
    case 'length': return length(v)
    case 'normalize': {
      const n = length(v)
      if (!Number.isFinite(n)) throw new Fault('NON_FINITE', '向量长度超出浮点范围。')
      return n === 0 ? v : mapVector(v, x => x / n)
    }
    case 'dot': return v.x * w.x + v.y * w.y + (v.kind === 'Vec3' && w.kind === 'Vec3' ? v.z * w.z : 0)
    case 'distance': return length(combine(v, w, -1))
    case 'cross': {
      const u = a as Vec3, t = b as Vec3
      return vec3(u.y * t.z - u.z * t.y, u.z * t.x - u.x * t.z, u.x * t.y - u.y * t.x)
    }
    default: throw new Fault('INVALID_BYTECODE', '未知内置函数。')
  }
}
