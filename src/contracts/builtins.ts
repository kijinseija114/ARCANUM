import type { Opcode } from './program'
import type { ValueType } from './values'
import type { HostName } from './world'

export interface BuiltinSignature {
  name: string
  params: { name: string; type: ValueType }[]
  result: ValueType
  kind: 'builtin' | 'host'
  mana: number
  gas: number
  description: string
}

type Params = Record<string, ValueType>
function primitive(name: string, inputs: Params, result: ValueType, description: string, gas = 2): BuiltinSignature {
  const params = Object.entries(inputs).map(([name, type]) => ({ name, type }))
  return { name, params, result, description, kind: 'builtin', mana: 0, gas }
}
function host(name: HostName, inputs: Params, result: ValueType, mana: number, gas: number, description: string): BuiltinSignature {
  return { ...primitive(name, inputs, result, description, gas), kind: 'host', mana }
}
const numerics = ['Int', 'Float'] as const
const vectors = ['Vec2', 'Vec3'] as const
export const MOTION_MANA = { set_velocity: 1, apply_impulse: 4, apply_force: 1 } as const
export const BUILTINS: readonly BuiltinSignature[] = [
  primitive('vec2', { x: 'Float', y: 'Float' }, 'Vec2', '创建二维向量。'),
  primitive('vec3', { x: 'Float', y: 'Float', z: 'Float' }, 'Vec3', '创建三维向量，Y 轴朝上。'),
  primitive('color', { r: 'Float', g: 'Float', b: 'Float' }, 'Color', '创建 sRGB 颜色，通道范围为 0 到 1。'),
  primitive('to_float', { value: 'Int' }, 'Float', '把整数转成浮点数，可能损失精度。'),
  primitive('to_int', { value: 'Float' }, 'Int', '向零截断为整数。'),
  primitive('mana_remaining', {}, 'Int', '读取本次施法剩余的法力。'),
  primitive('tick', {}, 'Int', '读取施法开始后当前的模拟时钟。'),
  ...Object.entries({
    sin: '正弦，角度以弧度为单位。', cos: '余弦，角度以弧度为单位。',
    sqrt: '非负数的平方根。', floor: '向下取整，结果为浮点数。', ceil: '向上取整，结果为浮点数。',
  }).map(([name, description]) => primitive(name, { value: 'Float' }, 'Float', description, 4)),
  ...numerics.flatMap(t => [
    primitive('abs', { value: t }, t, '求绝对值。'),
    primitive('min', { a: t, b: t }, t, '选取较小值。'),
    primitive('max', { a: t, b: t }, t, '选取较大值。'),
    primitive('clamp', { value: t, low: t, high: t }, t, '将数值限制在给定区间内。'),
  ]),
  ...vectors.flatMap(t => [
    primitive('length', { v: t }, 'Float', '求向量的欧几里得长度。', 4),
    primitive('normalize', { v: t }, t, '求单位向量，零向量保持为零。', 4),
    primitive('dot', { a: t, b: t }, 'Float', '计算两个向量的点积。', 3),
    primitive('distance', { a: t, b: t }, 'Float', '求两点间的直线距离。', 4),
  ]),
  primitive('cross', { a: 'Vec3', b: 'Vec3' }, 'Vec3', '计算两个三维向量的叉积。', 4),
  host('summon', { kind: 'BodyKind', position: 'Vec3' }, 'Entity', 32, 24, '召唤一个物理实体，每个模拟步另消耗 1 MP。'),
  host('destroy', { entity: 'Entity' }, 'Void', 0, 5, '销毁本次施法召唤的实体。'),
  host('apply_force', { entity: 'Entity', force: 'Vec3' }, 'Void', MOTION_MANA.apply_force, 6, '当前步施力，单位为牛顿。召唤物按合力预计产生的动量预付操控费。'),
  host('apply_impulse', { entity: 'Entity', impulse: 'Vec3' }, 'Void', MOTION_MANA.apply_impulse, 8, '施加瞬时冲量，单位为牛顿秒。召唤物按动量峰值预付操控费。'),
  host('set_velocity', { entity: 'Entity', velocity: 'Vec3' }, 'Void', MOTION_MANA.set_velocity, 6, '设置速度，单位为米每秒。召唤物按动量峰值预付操控费。'),
  host('charge', { entity: 'Entity', mana: 'Int' }, 'Void', 0, 6, '为本次施法的召唤物注入等量 MP，储量上限 1024。下一次接触将释放全部储量。'),
  host('query_sphere', { center: 'Vec3', radius: 'Float' }, 'Array<Entity>', 1, 32, '查询球内可控的动态实体。'),
  host('raycast', { origin: 'Vec3', direction: 'Vec3', distance: 'Float' }, 'Entity', 1, 20, '检测射线上的第一个实体，用 is_alive 检查是否命中。'),
  host('emit_light', { position: 'Vec3', color: 'Color', intensity: 'Float' }, 'Void', 2, 6, '发出短暂亮光，不创建刚体。'),
  host('emit_particles', { position: 'Vec3', color: 'Color', count: 'Int' }, 'Void', 2, 10, '发出一簇视觉粒子，不参与碰撞。'),
  host('attach_constraint', { entity: 'Entity', anchor: 'Entity', length: 'Float' }, 'Void', 8, 18, '连接两个实体，长度单位为米。'),
  host('position_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取世界坐标，也可以写作 entity.position。'),
  host('velocity_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取线速度，也可以写作 entity.velocity。'),
  host('momentum_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取线动量向量，单位为千克·米每秒。'),
  host('charge_of', { entity: 'Entity' }, 'Int', 0, 3, '读取当前储存的注能 MP。'),
  host('damage_of', { entity: 'Entity' }, 'Float', 0, 3, '读取目标在本场景中的累计承伤。'),
  host('is_alive', { entity: 'Entity' }, 'Bool', 0, 2, '检验实体句柄是否仍有效。'),
  host('is_dynamic', { entity: 'Entity' }, 'Bool', 0, 2, '判断实体当前能否受到力的作用。'),
  host('set_color', { entity: 'Entity', color: 'Color' }, 'Void', 1, 4, '设置动态实体的颜色。'),
  host('set_gravity', { entity: 'Entity', scale: 'Float' }, 'Void', 1, 4, '设置动态实体的重力倍率。'),
  host('orbit', { entity: 'Entity', target: 'Entity', radius: 'Float', speed: 'Float' }, 'Void', 6, 14, '建立绕 Y 轴的运动约束，角速度为弧度每秒。'),
  host('cast_origin', {}, 'Vec3', 0, 3, '读取施法瞬间的杖尖位置或地面法阵中心。'),
  host('cast_aim', {}, 'Vec3', 0, 3, '读取施法瞬间瞄准的世界坐标，包含高度。'),
  host('caster_position', {}, 'Vec3', 0, 3, '读取施法者当前脚下的世界坐标。'),
  host('ground_cast', {}, 'Bool', 0, 3, '判断本次施法是否来自地面法阵。'),
]

export function builtinFor(name: string, args: readonly ValueType[]): BuiltinSignature | undefined {
  return BUILTINS.find(s => s.name === name && s.params.length === args.length && s.params.every((p, i) => p.type === args[i]))
}

export const FIELD_TYPES: Partial<Record<ValueType, Readonly<Record<string, ValueType>>>> = {
  Vec2: { x: 'Float', y: 'Float' },
  Vec3: { x: 'Float', y: 'Float', z: 'Float' },
  Color: { r: 'Float', g: 'Float', b: 'Float' },
  CollisionEvent: { entity: 'Entity', other: 'Entity', point: 'Vec3', normal: 'Vec3', speed: 'Float' },
}
export function unaryResult(op: Opcode, type: ValueType): ValueType | undefined {
  if (op === 'NOT' && type === 'Bool') return 'Bool'
  if (op === 'NEG' && (type === 'Int' || type === 'Float' || type === 'Vec2' || type === 'Vec3')) return type
}
export function binaryResult(op: Opcode, left: ValueType, right: ValueType): ValueType | undefined {
  const lv = left === 'Vec2' || left === 'Vec3'
  const rv = right === 'Vec2' || right === 'Vec3'
  if (lv && right === 'Float' && (op === 'MUL' || op === 'DIV')) return left
  if (rv && left === 'Float' && op === 'MUL') return right
  if (left !== right || left === 'Void' || left.startsWith('Array<')) return
  if (op === 'EQ' || op === 'NE') return 'Bool'
  if (left === 'Bool' && (op === 'AND' || op === 'OR')) return 'Bool'
  if (lv && (op === 'ADD' || op === 'SUB')) return left
  if (left === 'Int' || left === 'Float') {
    if (op === 'ADD' || op === 'SUB' || op === 'MUL' || op === 'DIV') return left
    if (op === 'MOD' && left === 'Int') return left
    if (op === 'LT' || op === 'LE' || op === 'GT' || op === 'GE') return 'Bool'
  }
}
