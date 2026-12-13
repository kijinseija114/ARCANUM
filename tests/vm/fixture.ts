import { emit } from '../../src/bytecode'
import {
  sameEntity, vec3, type EntityHandle, type HostAPI, type HostName, type IRFunction, type IRNode,
  type Opcode, type Value, type ValueType, type VMEvent,
} from '../../src/contracts'

export const source = { start: 1, end: 4, line: 2, column: 1, endLine: 2, endColumn: 4 }

export function ins(
  id: string, op: Opcode, type: ValueType = 'Void', args: string[] = [], extra: Partial<IRNode> = {},
): IRNode {
  return { id, op, type, args, span: source, ...extra }
}

export const int = (id: string, x: number | string) => ins(id, 'CONST', 'Int', [], { literal: String(x) })
export const float = (id: string, x: number) => ins(id, 'CONST', 'Float', [], { literal: x })
export const ret = (id = 'ret', arg?: string) => ins(id, 'RET', 'Void', arg ? [arg] : [])
export const jump = (id: string, target: string) => ins(id, 'JUMP', 'Void', [], { targets: [target] })
export const load = (id: string, type: ValueType, slot = 0) => ins(id, 'LOAD', type, [], { slot })
export const store = (id: string, value: string, slot = 0) => ins(id, 'STORE', 'Void', [value], { slot })
export const host = (id: string, name: HostName, type: ValueType, ...args: string[]) => ins(id, 'HOST', type, args, { name })
export const builtin = (id: string, name: string, type: ValueType, ...args: string[]) => ins(id, 'BUILTIN', type, args, { name })

export function fn(id: string, nodes: IRNode[], kind: IRFunction['kind'] = 'spell', params: ValueType[] = [],
  locals: ValueType[] = [], result: ValueType = 'Void'): IRFunction {
  return {
    id, name: id, kind, result, scope: id, paramCount: params.length, entry: id + '0',
    slots: [...params, ...locals].map((type, n) => ({ name: 's' + n, type })),
    blocks: [{ id: id + '0', scope: id, nodes }],
  }
}

export function program(entry: IRFunction, ...functions: IRFunction[]) {
  return emit({ version: 1, mana: 8192, entry: entry.id, functions: [entry, ...functions], scopes: [] })
}

export function summon() {
  return [
    ins('light', 'CONST', 'BodyKind', [], { literal: 'Light' }), float('x', 0),
    builtin('p', 'vec3', 'Vec3', 'x', 'x', 'x'), host('orb', 'summon', 'Entity', 'light', 'p'),
  ]
}

export class MockHost implements HostAPI {
  readonly focus: EntityHandle = { kind: 'Entity', id: 1, generation: 3 }
  readonly owned = new Map<number, EntityHandle>()
  readonly calls: { name: HostName; args: readonly Value[] }[] = []
  clearCount = 0
  private nextId = 2

  get entityCount() { return this.owned.size }

  collision(entity = this.focus): VMEvent {
    return {
      kind: 'CollisionEvent', entity, other: this.focus, normal: vec3(0, 1, 0),
      point: vec3(1, 0, -1), speed: 12,
    }
  }

  isAlive(entity: EntityHandle) {
    return sameEntity(entity, this.focus) || this.owned.get(entity.id)?.generation === entity.generation
  }

  clearCast() {
    this.clearCount++
    this.owned.clear()
  }

  call(name: HostName, args: readonly Value[]): Value | undefined {
    this.calls.push({ name, args })
    switch (name) {
      case 'summon': {
        const handle = { kind: 'Entity' as const, id: this.nextId++, generation: 1 }
        this.owned.set(handle.id, handle)
        return handle
      }
      case 'destroy': this.owned.delete((args[0] as EntityHandle).id); return
      case 'is_alive': return this.isAlive(args[0] as EntityHandle)
      case 'position_of': return vec3(0, 2, 0)
      case 'query_sphere': return { kind: 'Array', element: 'Entity', items: [...this.owned.values()] }
      case 'raycast': return { kind: 'Entity', id: -1, generation: 0 }
      default: return
    }
  }
}
