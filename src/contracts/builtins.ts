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
  host('summon', { kind: 'BodyKind', position: 'Vec3' }, 'Entity', 32, 24, '基础 32 MP，另计成形、制冷和提升势能。每步维持 1 MP。用 creation_cost 预查。'),
  host('creation_cost', { kind: 'BodyKind', position: 'Vec3' }, 'Int', 0, 4, '查询在世界位置生成指定物体的即时总费用 MP。'),
  host('temperature_of', { entity: 'Entity' }, 'Float', 0, 3, '读取材料温度 °C。光场与等离子体无固体温度。'),
  host('heat_capacity_of', { entity: 'Entity' }, 'Float', 0, 3, '读取当前物相的显热热容 J/K，相变时另计潜热。'),
  host('melt_of', { entity: 'Entity' }, 'Float', 0, 3, '读取已熔化的质量占比，包含已汽化部分。减去 vapor_of 得到液相占比。'),
  host('integrity_of', { entity: 'Entity' }, 'Float', 0, 3, '读取结构完整度，破裂后为零。'),
  host('is_burning', { entity: 'Entity' }, 'Bool', 0, 3, '检查此刻是否燃烧。'),
  host('fuel_of', { entity: 'Entity' }, 'Float', 0, 3, '读取剩余可释放的化学能 J。'),
  host('fuel_stock', {}, 'Float', 0, 3, '读取本场景可用木料的化学能储备 J，每千克木料含 14 MJ。'),
  host('vapor_of', { entity: 'Entity' }, 'Float', 0, 3, '读取水样中已汽化的质量比例，范围 0 到 1。'),
  host('stress_of', { entity: 'Entity' }, 'Float', 0, 3, '读取最近物理步的材料内部拉应力 Pa。'),
  host('water_at', { point: 'Vec3' }, 'Float', 0, 12, '读取覆盖三维采样点的最大水团厚度，单位 m。'),
  host('water_temp_at', { point: 'Vec3' }, 'Float', 0, 12, '读取覆盖采样点的最近水团温度 °C。无水时返回当地气温。'),
  host('heat_water', { point: 'Vec3', mana: 'Int' }, 'Void', 0, 16, '对 24 m 内可见的水团、水柱或动态内腔格输入热量，每 MP 16 J。'),
  host('displaced_of', { entity: 'Entity' }, 'Float', 0, 3, '读取上一步该物体排开的液体体积 m³。'),
  host('buoyancy_of', { entity: 'Entity' }, 'Float', 0, 3, '读取上一步液体对物体的浮力 N。'),
  host('smoke_at', { point: 'Vec3' }, 'Float', 0, 4, '读取当地烟尘质量浓度 kg/m³。'),
  host('gas_fuel_at', { point: 'Vec3' }, 'Float', 0, 4, '读取当地未燃烟气化学能密度 J/m³。'),
  host('heat_air', { point: 'Vec3', mana: 'Int' }, 'Void', 0, 12, '对 24 m 内可见的有限空气单元加热，每 MP 16 J，过热时拒绝。'),
  host('level_at', { point: 'Vec3' }, 'Float', 0, 6, '读取槽内该列水位的世界标高 m，无水返回 0。'),
  host('ice_at', { point: 'Vec3' }, 'Float', 0, 6, '读取该列连续承重冰面厚度 m，碎冰和淹没的冰片返回 0。'),
  host('ice_stress_at', { point: 'Vec3' }, 'Float', 0, 6, '读取上一物理步该列冰板的弯曲应力 Pa。'),
  host('spilled_at', { point: 'Vec3' }, 'Float', 0, 6, '读取该容器自创建以来越过边界的水量 kg。'),
  host('chill_water', { point: 'Vec3', mana: 'Int' }, 'Float', 0, 18, '从可见水柱、水团或动态内腔格向环境泵热，返回抽出的 J。做功与抽热均进入环境。'),
  host('chill', { entity: 'Entity', mana: 'Int' }, 'Float', 0, 16, '抽走材料中的热量，排到周围空气。返回实际抽出的 J。'),
  host('chill_fuel', { point: 'Vec3', mana: 'Int' }, 'Float', 0, 16, '冷却命中处的燃液，最多冷至 −40 °C。返回实际抽出的 J。'),
  host('push_air', { point:'Vec3', impulse:'Vec3', mana:'Int' }, 'Vec3', 0, 52, '在可见开口施加一物理步的法向冲量，返回实际 N·s。受开口面积、做功和反冲限制，闭合时为零。'),
  host('push_water', { point:'Vec3', impulse:'Vec3', mana:'Int' }, 'Vec3', 0, 56, '给连续液面施加水平冲量，返回水实际获得的 N·s。做功与反冲受输入法力限制。'),
  host('fuel_at', { point: 'Vec3' }, 'Float', 0, 6, '读取燃液盘、动态内腔格或浮油斑的质量 kg。'),
  host('fuel_vapor_at', { point: 'Vec3' }, 'Float', 0, 4, '读取当地燃液蒸气浓度 kg/m³。'),
  host('heat_fuel', { point: 'Vec3', mana: 'Int' }, 'Void', 0, 12, '向可见燃液输入热量，每 MP 16 J。'),
  host('panel_load_at', { point: 'Vec3' }, 'Float', 0, 6, '读取附近围护板的有符号法向合力 N。'),
  host('panel_bend_at', { point: 'Vec3' }, 'Float', 0, 6, '读取附近围护板的跨内峰值弯矩 N·m。'),
  host('pressure_at', { point: 'Vec3' }, 'Float', 0, 4, '读取当地绝对气压 Pa。室外参考气压为 101325 Pa。'),
  host('boiling_at', { point: 'Vec3' }, 'Float', 0, 4, '读取当地气压下水的沸点 °C。开阀降压可能引起闪蒸。'),
  host('air_velocity_at', { point: 'Vec3' }, 'Vec3', 0, 8, '读取局部气流速度 m/s，包含门窗和破口的射流。'),
  host('air_temp_at', { point: 'Vec3' }, 'Float', 0, 4, '读取局部气体温度 °C。'),
  host('sealed_at', { point: 'Vec3' }, 'Bool', 0, 4, '判断当地空气与室外是否隔绝。'),
  host('opening_at', { point: 'Vec3' }, 'Bool', 0, 6, '检查指定门窗是否开启或墙面是否已破损。'),
  host('set_open', { point: 'Vec3', open: 'Bool' }, 'Void', 16, 12, '开关视线内 24 m 以内的完好门窗。'),
  host('breach', { point: 'Vec3', mana: 'Int' }, 'Void', 0, 18, '向 24 m 内的建筑构件做破坏功，每 MP 16 J，最多 32768 MP。'),
  host('oxygen_at', { point: 'Vec3' }, 'Float', 0, 4, '读取空气中的氧气体积分数，范围 0 到 1。'),
  host('steam_at', { point: 'Vec3' }, 'Float', 0, 4, '读取采样点所在空气单元或舱内的蒸汽质量 kg。'),
  host('valve_at', { point: 'Vec3' }, 'Float', 0, 4, '读取所在舱的阀门开度，室外为 1。'),
  host('set_valve', { point: 'Vec3', opening: 'Float' }, 'Void', 12, 12, '调节 24 m 内的舱顶阀门开度 0 到 1，改变泄压与通风速度。'),
  host('heat', { entity: 'Entity', mana: 'Int' }, 'Void', 0, 8, '对视线内的材料加热，每 MP 提供 16 J，最多 32768 MP。'),
  host('conduct_water', { body: 'Entity', point: 'Vec3', mana: 'Int' }, 'Float', 0, 24, '让物体与 8 m 内的一处冰或水导热，计入相变潜热。每 MP 最多转移 256 J，至多 4096 MP。返回流入水中的 J，负数代表水在放热。'),
  host('conduct_fuel', { body: 'Entity', point: 'Vec3', mana: 'Int' }, 'Float', 0, 24, '让物体和 8 m 内的油膜或燃液导热。每 MP 最多转移 256 J，至多 4096 MP。返回流入油中的 J，负数代表油在放热。'),
  host('transfer_heat', { source: 'Entity', target: 'Entity', mana: 'Int' }, 'Float', 0, 20, '将热量从热端导向冷端，每 MP 最多转移 256 J，至多 4096 MP。返回转移的 J。'),
  host('destroy', { entity: 'Entity' }, 'Void', 0, 5, '销毁本次施法召唤的实体。'),
  host('apply_force', { entity: 'Entity', force: 'Vec3' }, 'Void', MOTION_MANA.apply_force, 6, '施力一帧，单位 N。按合力预计动量及正功预付，产生反冲。'),
  host('apply_impulse', { entity: 'Entity', impulse: 'Vec3' }, 'Void', MOTION_MANA.apply_impulse, 8, '瞬时冲量 N·s。实体增能按 16 J/MP 向上取整，取操控费和增能费的较高者。'),
  host('set_velocity', { entity: 'Entity', velocity: 'Vec3' }, 'Void', MOTION_MANA.set_velocity, 6, '按目标速度 m/s 计算冲量、正功和反冲。等离子体上限 120 m/s，其余 48 m/s。'),
  host('charge', { entity: 'Entity', mana: 'Int' }, 'Void', 0, 6, '为本次施法的召唤物注入等量 MP，储量上限 1024。下一次接触将释放全部储量。'),
  host('query_sphere', { center: 'Vec3', radius: 'Float' }, 'Array<Entity>', 1, 32, '查询球内可控的动态实体。'),
  host('raycast', { origin: 'Vec3', direction: 'Vec3', distance: 'Float' }, 'Entity', 1, 20, '检测射线上的第一个实体，用 is_alive 检查是否命中。'),
  host('emit_light', { position: 'Vec3', color: 'Color', intensity: 'Float' }, 'Void', 2, 6, '发出短暂亮光，不创建刚体。'),
  host('emit_particles', { position: 'Vec3', color: 'Color', count: 'Int' }, 'Void', 2, 10, '发出一簇视觉粒子，不参与碰撞。'),
  host('attach_constraint', { entity: 'Entity', anchor: 'Entity', length: 'Float' }, 'Void', 8, 18, '连接两个实体，绳长以米计，不能短于当前中心间距。'),
  host('position_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取世界坐标，也可以写作 entity.position。'),
  host('velocity_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取线速度，也可以写作 entity.velocity。'),
  host('momentum_of', { entity: 'Entity' }, 'Vec3', 0, 3, '读取线动量向量，单位为千克·米每秒。'),
  host('mass_of', { entity: 'Entity' }, 'Float', 0, 3, '读取可动质量 kg，固定和运动学物体返回 0。'),
  host('kinetic_of', { entity: 'Entity' }, 'Float', 0, 3, '读取平动动能 J。'),
  host('heat_of', { entity: 'Entity' }, 'Float', 0, 3, '读取相对初始固态的焓 J。低于初温可为负，等离子体读出飞行余热。'),
  host('vent', { entity: 'Entity', direction: 'Vec3' }, 'Float', 2, 12, '消耗受热目标的余热，向反方向喷气。返回目标冲量大小 N·s，无余热则为零。'),
  host('wind_velocity', {}, 'Vec3', 0, 3, '读取当地空气流速 m/s，方向为风吹向。'),
  host('drag_of', { entity: 'Entity' }, 'Vec3', 0, 5, '读取当前气动力 N，考虑风、朝向和迎风面积。'),
  host('charge_of', { entity: 'Entity' }, 'Int', 0, 3, '读取尚未释放的名义注能 MP。等离子体的实际可用热能请用 heat_of 读取。'),
  host('damage_of', { entity: 'Entity' }, 'Float', 0, 3, '读取目标在本场景中的累计承伤。'),
  host('is_alive', { entity: 'Entity' }, 'Bool', 0, 2, '检验实体句柄是否仍有效。'),
  host('is_dynamic', { entity: 'Entity' }, 'Bool', 0, 2, '判断实体当前能否受到力的作用。'),
  host('set_color', { entity: 'Entity', color: 'Color' }, 'Void', 1, 4, '设置动态实体的颜色。'),
  host('set_gravity', { entity: 'Entity', scale: 'Float' }, 'Void', 1, 4, '用竖直力调整等效重力。实体每步维持 1 MP，结束时恢复。等离子体不能改重力。'),
  host('orbit', { entity: 'Entity', target: 'Entity', radius: 'Float', speed: 'Float' }, 'Void', 6, 14, '绕 Y 轴的有功率上限的控制器，角速度 rad/s。实体每步维持 6 MP，等离子体不能绑定。'),
  host('cast_origin', {}, 'Vec3', 0, 3, '读取施法瞬间的杖尖位置或地面法阵中心。'),
  host('cast_aim', {}, 'Vec3', 0, 3, '读取施法瞬间瞄准的世界坐标，包含高度。'),
  host('stroke_impulse', {}, 'Vec3', 0, 4, '读取本次推移请求的冲量向量。倾转为角冲量，未指定时为零，实际结果仍受物理与法力限制。'),
  host('lid_at', {point:'Vec3'}, 'Float', 0, 8, '读取动态容器的开盖比例，合盖为 0，完全打开为 1。'),
  host('stroke_size', {}, 'Int', 0, 3, '本次施法的采样数，最多 48。普通单点施法没有笔迹。'),
  host('stroke_point', { index: 'Int' }, 'Vec3', 0, 4, '读取从 0 开始的笔迹世界坐标。'),
  host('stroke_mana', { index: 'Int' }, 'Int', 0, 3, '读取笔迹在这一点分配的法力。实际操作照常计费。'),
  host('caster_position', {}, 'Vec3', 0, 3, '读取施法者当前脚下的世界坐标。'),
  host('ground_cast', {}, 'Bool', 0, 3, '判断本次施法是否来自地面法阵。'),
  host('oil_at', { point:'Vec3' }, 'Float', 0, 6, '读取水槽、地表或动态内腔格的油层厚度 m。'),
  host('ice_load_at', { point:'Vec3' }, 'Float', 0, 6, '读取脚步和试件在该冰格的竖向载荷 N。'),
  host('water_velocity_at', { point:'Vec3' }, 'Vec3', 0, 8, '读取水柱水平流速 m/s。'),
  host('gas_volume_at', { point:'Vec3' }, 'Float', 0, 5, '读取当地气室或空气单元剩余容积 m³。'),
  host('surge_at', { point:'Vec3' }, 'Float', 0, 5, '读取水槽出口管的瞬态表压增量 Pa。'),
  host('gate_at', { point:'Vec3' }, 'Float', 0, 5, '读取水槽排水阀开度，未装排水阀返回 0。'),
  host('set_gate', { point:'Vec3', opening:'Float' }, 'Void', 12, 12, '调节可见水槽的排水阀。0 关，1 开，急关可能产生水锤。'),
  host('vessel_mass_at', { point:'Vec3' }, 'Float', 0, 6, '读取动态容器内水与冰总质量 kg。'),
  host('vessel_spill_at', { point:'Vec3' }, 'Float', 0, 6, '读取动态容器累计流出 kg。'),
  host('tip_vessel', { point:'Vec3', axis:'Vec3' }, 'Void', 4, 16, '用地阵施加角冲量 N·m·s，单次做功上限 64 J。'),
  host('vessel_pressure_at', { point:'Vec3' }, 'Float', 0, 6, '读取动态容器中所在连通内腔的绝对气压 Pa。'),
  host('vessel_ice_at', { point:'Vec3' }, 'Float', 0, 6, '读取动态容器内冻结质量 kg。'),
  host('vessel_oil_at', { point:'Vec3' }, 'Float', 0, 6, '读取动态容器内剩余油量 kg。'),
  host('set_lid', { point:'Vec3', opening:'Float' }, 'Void', 12, 12, '用地阵调节动态容器开口面积比例，0 到 1。'),
  host('oil_burning_at', { point:'Vec3' }, 'Bool', 0, 6, '检测当地燃液表面是否正在燃烧。'),
  host('floe_spin_at', { point:'Vec3' }, 'Float', 0, 6, '读取水槽内碎冰绕竖轴的角速度 rad/s。'),
  host('pockets_at', { point:'Vec3' }, 'Int', 0, 6, '查询容器内相互隔绝的气室总数。'),
  host('vessel_flame_at', { point:'Vec3' }, 'Bool', 0, 6, '所在内腔当前是否发生气相燃烧。'),
  host('floe_angular_at', { point:'Vec3' }, 'Vec3', 0, 6, '读取冰片的三轴角速度 rad/s。'),
  host('floe_breaks_at', { point:'Vec3' }, 'Int', 0, 6, '读取水槽内碎冰累计二次破裂次数。'),
  host('energy_total', {}, 'Float', 0, 6, '读取上一物理步结束时世界已计量的储能 J。'),
  host('energy_error', {}, 'Float', 0, 6, '读取上一物理步结束时世界能量账的累计未解释差额 J。'),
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
