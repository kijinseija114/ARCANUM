import { BUILTINS, type HostName } from '../contracts'
import { builtinHint, forms, signature } from '../ide/reference'

// Short player-facing names. Signatures, fees and units still come from the
// same contracts as completion and the compiler.
const subjects = {
  '施法、瞄准与造物': {
    cast_origin: '从哪里发出法术', cast_aim: '瞄准点在哪里', caster_position: '施法者站在哪里',
    stroke_impulse: '杖尖要往哪推、多用力', lid_at: '容器的盖子开了多少',
    stroke_size: '杖尖划过了几个点', stroke_point: '这段笔迹落在哪里', stroke_mana: '这一点分到多少法力',
    ground_cast: '法术来自地面的法阵吗', summon: '生成物体', creation_cost: '预估造物费用',
    destroy: '收回自己的召唤物', query_sphere: '找附近能移动的物体', raycast: '看射线先碰到什么',
    is_alive: '物体还在吗', is_dynamic: '物体能受力移动吗',
  },
  '发射、反冲与空气阻力': {
    apply_force: '推一下物体', apply_impulse: '施加瞬间的冲量', set_velocity: '改变速度',
    attach_constraint: '用绳索连接两个物体', set_gravity: '改变物体受到的重力', orbit: '让物体绕行',
    position_of: '物体在哪里', velocity_of: '物体往哪儿飞、多快', mass_of: '可动质量有多大',
    momentum_of: '物体的动量', kinetic_of: '物体的动能', wind_velocity: '风往哪边吹',
    drag_of: '空气阻力有多大', vent: '用余热反推',
  },
  '材料、传热与相变': {
    heat: '给材料加热', chill: '从物体里抽走热量', transfer_heat: '把热量从热处送到冷处',
    conduct_surfaces:'在两处草木或构件间引热', conduct_land:'用物体给草木或构件传热', conduct_shore:'把草木或构件的余热引到冰水中',
    conduct_water:'让物体与冰水交换热量', conduct_fuel:'让物体与燃油交换热量', temperature_of: '材料有多热',
    heat_capacity_of: '升温一度需要多少热量', heat_of: '比起初始状态多了多少热量',
    melt_of: '有多少已经熔化', vapor_of: '有多少水变成了蒸汽', boiling_at: '这里的水多少度会沸腾',
    is_burning: '物体在燃烧吗', fuel_of: '还有多少燃料能量', fuel_stock: '还能取用多少木料',
  },
  '风、草木与承重': {
    heat_land:'烘干或点燃草木和梁柱', chill_land:'给草木和梁柱降温', gust_at:'沿地面送风', spray_water:'从水面扬起一捧水',
    draft_at:'把气流引向空中或压向地面',drive_flow:'沿水面推一股水流',
    critical_shear_at:'流水多急才会带走这里的泥土',bed_shear_at:'水对岸脚的冲刷力有多大',soil_change_at:'地面冲低或堆高了多少',sediment_at:'水里混了多少泥沙',
    furrow:'把松土翻到沟沿', ground_at:'这里的地面有多高',
    dry_mass_at:'还有多少干柴和麦秆', land_temp_at:'草木和梁柱有多热',
    moisture_at:'草木和土里有多少水', support_at:'梁柱还剩几成强度', load_ratio_at:'梁柱离压垮还有多远',
  },
  '水流、浮力与水锤': {
    water_at: '这里的水有多深', level_at: '槽内水面有多高', water_velocity_at: '水往哪边流',
    washed_soot_at:'水在这里留下了多少烟灰',steam_rate_of:'落水时冒出多少蒸汽',river_slip_of:'水从物体哪边冲过来',
    water_temp_at: '这里的水温', displaced_of: '排开了多少水', buoyancy_of: '水的浮力有多大',
    spilled_at: '有多少水溢出', gate_at: '水闸开了多少', set_gate: '开闸放水或关闸截流',
    surge_at: '水锤让管内压力变了多少', heat_water: '给水加热', chill_water: '从水里抽走热量',
    push_air: '顺着门窗把风送进屋或往外抽',
    push_water: '朝指定方向推开水流',
  },
  '冰面承重与碎冰': {
    ice_at: '承重冰层有多厚', ice_load_at: '冰面上压了多大的力', ice_stress_at: '冰板受到多大弯曲应力',
    floe_spin_at: '碎冰在水面转得多快', floe_angular_at: '碎冰如何翻滚', floe_breaks_at: '碎冰又裂了几次',
  },
  '通风、蒸汽与烟气复燃': {
    set_open: '开门、关门或开关窗户', opening_at: '门窗开着吗，墙上有没有破口', sealed_at: '这里密闭吗',
    smoke_flux_at:'烟正从这扇门窗进来，还是往外散',
    pressure_at: '这里的气压有多高', air_velocity_at: '空气往哪边流，流得多快', air_temp_at: '空气有多热',
    heat_air: '加热空气', chill_air:'冷却潮气，在地面结露', oxygen_at: '还有多少氧气', steam_at: '积了多少蒸汽', smoke_at: '烟有多浓',
    gas_fuel_at: '烟气还能释放多少热量', valve_at: '气阀开了多少', set_valve: '调节气阀泄压',
    gas_volume_at: '空气还能占多大空间',
  },
  '浮油、油气与起火': {
    fuel_at: '这里有多少可燃液体', heat_fuel: '加热燃油', fuel_vapor_at: '油蒸气有多浓',
    chill_fuel: '冷却油面',
    oil_at: '水面的油膜有多厚', oil_burning_at: '油面着火了吗', vessel_flame_at: '容器里的油气在燃烧吗',
  },
  '倾倒、分层与气室': {
    tip_vessel: '用地阵倾倒容器', set_lid: '用地阵调整壶口大小', vessel_mass_at: '容器里还有多少水和冰',
    vessel_spill_at: '倒出了多少水', vessel_ice_at: '容器里结了多少冰', vessel_oil_at: '容器里还剩多少油',
    pockets_at: '液塞把空气分成了几室', vessel_pressure_at: '这个气室的压力有多大',
  },
  '结构、受力与破坏': {
    stress_of: '物体内部的拉应力', integrity_of: '物体还剩多少完整度', panel_load_at: '墙板受到多大的推力',
    panel_bend_at: '墙板承受多大的弯矩', breach: '冲击建筑构件', damage_of: '物体受了多少伤害',
  },
  '注能、能量收支与光效': {
    charge: '注入碰撞时释放的能量', charge_of: '还有多少注能没有释放', energy_total: '全场存有多少能量',
    energy_error: '能量账还有多少差额', emit_light: '让一处亮起来', emit_particles: '放出一簇粒子', set_color: '改变物体颜色',
  },
} as const satisfies Record<string, Partial<Record<HostName, string>>>

const aliases: Partial<Record<HostName, string>> = {
  ice_at: '冰能承重吗 冰能站人吗 厚度', ice_stress_at: '冰能承重吗 冰会裂吗', ice_load_at: '冰能承重吗',
  chill_water: '冻结 结冰 凝固 制冷 降温', melt_of: '融冰 融化 溶化', vapor_of: '蒸发 水蒸气',
  set_open: '开窗 关窗 通风', oxygen_at: '空气 缺氧 复燃', gas_fuel_at: '爆燃 复燃', heat_air: '爆燃', chill_air:'露水 水汽 凝结 降温',
  set_gate: '关阀 水锤', set_valve: '开阀 关阀', surge_at: '急停', drag_of: '空气阻力 风阻 空气动力学',
  set_velocity: '后坐力 发射', apply_impulse: '后坐力 击退', fuel_vapor_at: '挥发 油气', tip_vessel: '倒水 翻转',
}

function builtIn(b: typeof BUILTINS[number], label = b.name) {
  return { name: b.name, label, title: signature(b), help: builtinHint(b) }
}
export const guideGroups = [
  ...Object.entries(subjects).map(([topic, group]) => ({ topic, entries: Object.entries(group).map(([name, label]) =>
    builtIn(BUILTINS.find(b => b.name === name)!, label)) })),
  { topic: '指令、事件与数组', entries: forms.map(([name, title, help]) => ({ name, title, label: name, help })) },
  { topic: '数学、向量与颜色', entries: BUILTINS.filter(b => b.kind !== 'host').map(b => builtIn(b)) },
]
export function findOperations(text: string) {
  const query = text.toLowerCase().replace(/[，。！？?]/g, ' ').trim()
  if (!query) return []
  const terms = query.split(/\s+/)
  return guideGroups.flatMap(({ entries }) => entries.filter(e => {
    const text = [e.title, e.help, e.label, aliases[e.name as HostName]].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })).sort((a, b) => Number(b.name === query) - Number(a.name === query))
}
