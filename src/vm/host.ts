import { chargeAmount, vec3, type EntityHandle, type HostAPI, type HostName, type Value } from '../contracts'
import type { Instruction } from '../bytecode'
import { isArray } from './heap'
import type { Meter } from './meter'
import { copyHandle, Fault, isHandle, isVec3 } from './value'

export function assertAlive(host: HostAPI, v: Value | undefined): asserts v is EntityHandle {
  if (!isHandle(v) || !host.isAlive(v)) throw new Fault('INVALID_ENTITY', '实体句柄无效或已经过期。')
}

// Price the complete instruction before any deduction. In particular, a failed
// launch cannot pay only its base fee or start a prepaid steering balance.
export function quoteMana(host: HostAPI, ins: Instruction, args: Value[]): number | undefined {
  const name = ins.name
  if (name !== 'charge' && name !== 'set_velocity' && name !== 'apply_impulse' && name !== 'apply_force') return
  const [entity, input] = args
  assertAlive(host, entity)
  const charge = name === 'charge' ? chargeAmount(input) : undefined
  if (!host.quoteMana) return charge
  const price = host.quoteMana(name, copyHandle(entity), typeof input === 'object' ? { ...input } : input)
  if (!Number.isSafeInteger(price) || price < 0 || (charge !== undefined && price !== charge)) {
    throw new Fault('HOST_RESULT', '宿主返回了无效的法力费用。')
  }
  return price
}

export function liveCount(host: HostAPI, limit: number) {
  const n = host.entityCount
  if (!Number.isSafeInteger(n) || n < 0) throw new Fault('HOST_RESULT', '宿主返回了无效的实体数量。')
  if (n > limit) throw new Fault('ENTITY_LIMIT', '召唤实体数量超限。')
  return n
}

// Only values in the Host ABI cross this boundary. Copy vectors/handles rather than
// retaining mutable references to objects owned by the live physics engine.
export function invoke(host: HostAPI, ins: Instruction, args: Value[], meter: Meter, limit: number): Value | undefined {
  const name = ins.name as HostName
  if (name !== 'is_alive' && name !== 'is_dynamic') {
    for (const arg of args) if (isHandle(arg)) assertAlive(host, arg)
  }
  if (name === 'summon' && liveCount(host, limit) >= limit) throw new Fault('ENTITY_LIMIT', '召唤实体数量超限。')
  const result = host.call(name, args.map(arg => typeof arg === 'object' ? { ...arg } : arg))
  if (name === 'summon') liveCount(host, limit)
  switch (ins.type) {
    case 'Void': if (result === undefined) return; break
    case 'Bool': if (typeof result === 'boolean') return result; break
    case 'Int': if (typeof result === 'bigint') return result; break
    case 'Float': if (typeof result === 'number' && Number.isFinite(result)) return result; break
    case 'Entity':
      if (isHandle(result)) {
        // raycast uses an invalid handle for a miss. It can be tested with is_alive.
        if (name !== 'raycast') assertAlive(host, result)
        return copyHandle(result)
      }
      break
    case 'Vec3':
      if (isVec3(result)) return vec3(result.x, result.y, result.z)
      break
    case 'Array<Entity>':
      if (result && isArray(result) && result.element === 'Entity' && Array.isArray(result.items)) {
        meter.pay(result.items.length)
        const items = []
        for (const item of result.items) {
          if (!isHandle(item)) throw new Fault('HOST_RESULT', '空间查询返回了无效句柄。')
          assertAlive(host, item)
          items.push(copyHandle(item))
        }
        return { kind: 'Array', element: 'Entity', items }
      }
  }
  throw new Fault('HOST_RESULT', name + ' 的返回值与宿主接口声明不匹配。')
}
