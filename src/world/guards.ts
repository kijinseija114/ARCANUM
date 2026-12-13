import { BODY_KINDS, color, vec3 } from '../contracts/values'
import type { BodyKind, Color, EntityHandle, Value, Vec3 } from '../contracts/values'

// Never pass a VM number straight into a Float32 WASM binding. In particular,
// Number.isFinite(1e300) is true even though conversion to f32 overflows.
export function scalar(value: Value, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${label} 必须是 ${min} 到 ${max} 之间的有限数`)
  }
  return value
}

export function vector(value: Value, limit = 1e6): Vec3 {
  if (!value || typeof value !== 'object' || value.kind !== 'Vec3') {
    throw new TypeError('需要 Vec3 向量')
  }
  return vec3(
    scalar(value.x, 'x', -limit, limit),
    scalar(value.y, 'y', -limit, limit),
    scalar(value.z, 'z', -limit, limit),
  )
}

export function tint(value: Value): Color {
  if (!value || typeof value !== 'object' || value.kind !== 'Color') {
    throw new TypeError('需要 Color 颜色')
  }
  return Object.freeze(color(
    scalar(value.r, '红色通道', 0, 1),
    scalar(value.g, '绿色通道', 0, 1),
    scalar(value.b, '蓝色通道', 0, 1),
  ))
}

export function handle(value: Value): EntityHandle {
  if (!value || typeof value !== 'object' || value.kind !== 'Entity'
    || !Number.isSafeInteger(value.id) || !Number.isSafeInteger(value.generation)) {
    throw new TypeError('需要 Entity 实体句柄')
  }
  return value
}

export function shape(value: Value): BodyKind {
  if (typeof value !== 'string' || !BODY_KINDS.includes(value)) throw new TypeError('未知的实体形状')
  return value
}

export function particles(value: Value): number {
  if (typeof value !== 'bigint' || value < 0n || value > 256n) {
    throw new RangeError('粒子数量必须是 0 到 256 之间的整数')
  }
  return Number(value)
}

export type XYZ = { x: number; y: number; z: number }

export function copy(v: XYZ): Vec3 {
  return vec3(v.x, v.y, v.z)
}

export function limitMagnitude(v: XYZ, max: number): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z)
  if (!Number.isFinite(length)) throw new RangeError('物理向量超出有限数范围')
  const scale = length > max ? max / length : 1
  return vec3(v.x * scale, v.y * scale, v.z * scale)
}
