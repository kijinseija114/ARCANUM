export const BODY_KINDS = ['Light', 'Stone', 'Crystal', 'Shard', 'Cube', 'Plasma', 'Ice', 'Glass', 'Metal'] as const
export type BodyKind = typeof BODY_KINDS[number]
export const SCALARS = [
  'Int', 'Float', 'Bool', 'Vec2', 'Vec3', 'Color', 'Entity', 'BodyKind', 'CollisionEvent',
] as const
export type ScalarType = typeof SCALARS[number]
export type ValueType = ScalarType | `Array<${ScalarType}>` | 'Void'
export type Literal = string | number | boolean // Int is a canonical base-10 string. BodyKind uses a name.
export interface Vec2 { kind: 'Vec2'; x: number; y: number }
export interface Vec3 { kind: 'Vec3'; x: number; y: number; z: number }
export interface Color { kind: 'Color'; r: number; g: number; b: number }
export interface EntityHandle { kind: 'Entity'; id: number; generation: number }
export interface CollisionEvent {
  kind: 'CollisionEvent'
  entity: EntityHandle
  other: EntityHandle
  point: Vec3
  normal: Vec3
  speed: number
}
export interface ArrayValue { kind: 'Array'; element: ScalarType; items: ScalarValue[] }
export type ScalarValue = bigint | number | boolean | BodyKind | Vec2 | Vec3 | Color | EntityHandle | CollisionEvent
export type Value = ScalarValue | ArrayValue
export interface TypedValue { type: ValueType; value: Value }
export const vec3 = (x: number, y: number, z: number): Vec3 => ({ kind: 'Vec3', x, y, z })
export const color = (r: number, g: number, b: number): Color => ({ kind: 'Color', r, g, b })
export const sameEntity = (a: EntityHandle, b: EntityHandle) => a.id === b.id && a.generation === b.generation
export const arrayType = (element: ScalarType): ValueType => `Array<${element}>`
export function elementType(type: ValueType): ScalarType | undefined {
  return type.startsWith('Array<') ? type.slice(6, -1) as ScalarType : undefined
}
