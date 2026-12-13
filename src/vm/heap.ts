import type { ArrayValue, ScalarValue, Value } from '../contracts'
import { bits, Fault } from './value'

// Byte counts are part of the VM's abstract storage model, independent of the JS engine.
function scalarBytes(value: ScalarValue): number {
  if (typeof value === 'bigint') return 8 + Math.ceil(bits(value) / 8)
  if (typeof value !== 'object') return 8
  switch (value.kind) {
    case 'Vec2':
    case 'Entity': return 16
    case 'Vec3':
    case 'Color': return 24
    case 'CollisionEvent': return 88
  }
}

export function isArray(value: Value): value is ArrayValue {
  return typeof value === 'object' && value.kind === 'Array'
}

// Mutable objects are shared through ordinary calls but never between tasks.
// Keep aliasing within a single argument list (e.g. fork(a, a)).
export function capture(values: Value[]) {
  const copies = new Map<ArrayValue, ArrayValue>()
  return values.map(v => {
    if (!isArray(v)) return v
    let copy = copies.get(v)
    if (!copy) {
      copy = { kind: 'Array', element: v.element, items: v.items.slice() }
      copies.set(v, copy)
    }
    return copy
  })
}

export function captureCost(values: Value[]) {
  let cost = values.length
  const visited = new Set<ArrayValue>()
  for (const v of values) {
    if (isArray(v) && !visited.has(v)) {
      visited.add(v)
      cost += v.items.length
    }
  }
  return cost
}

export class Heap {
  used = 0
  // Only arrays are mutable. Their items cannot themselves be arrays, so reference
  // counting deterministically reclaims all storage at block/frame/task boundaries.
  private arrays = new WeakMap<ArrayValue, { refs: number; bytes: number }>()
  constructor(private limit: number) {}

  reserve(bytes: number) {
    if (bytes + this.used > this.limit) throw new Fault('HEAP_LIMIT', '施法内存不足。')
    this.used += bytes
  }

  retain(v: Value) {
    if (!isArray(v)) return this.reserve(scalarBytes(v))
    let allocation = this.arrays.get(v)
    if (!allocation) {
      let bytes = 24
      for (const item of v.items) bytes += 8 + scalarBytes(item)
      allocation = { refs: 0, bytes }
      this.arrays.set(v, allocation)
    }
    if (allocation.refs++ === 0) this.reserve(allocation.bytes)
  }

  release(v: Value | undefined) {
    if (v === undefined) return
    if (!isArray(v)) this.used -= scalarBytes(v)
    else {
      const allocation = this.arrays.get(v)!
      if (--allocation.refs === 0) this.used -= allocation.bytes
    }
  }

  write(array: ArrayValue, item: ScalarValue, index?: number) {
    const delta = scalarBytes(item) + (index === undefined ? 8 : -scalarBytes(array.items[index]))
    this.reserve(delta)
    this.arrays.get(array)!.bytes += delta
    if (index === undefined) array.items.push(item)
    else array.items[index] = item
  }
}
