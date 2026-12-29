import { BUILTINS, type BuiltinSignature } from '../contracts'

export const keywords = ['spell', 'fn', 'let', 'var', 'parallel', 'for', 'in', 'while', 'if', 'else', 'break', 'return']
export const forms = [
  ['mana_limit', 'mana_limit(amount: Int)', '声明法力上限，必须使用正整数字面量。', 'mana_limit(${1:4096});'],
  ['wait_ticks', 'wait_ticks(ticks: Int)', '挂起当前任务。60 个模拟步等于一秒。', 'wait_ticks(${1:1});'],
  ['on_collision', 'on_collision(entity: Entity, |e| { … })', '订阅碰撞事件。回调在后续模拟步内执行。', 'on_collision(${1:entity}, |e| {\n\t$0\n});'],
  ['unsubscribe', 'unsubscribe(entity: Entity)', '取消该实体的碰撞订阅。', 'unsubscribe(${1:entity});'],
  ['release', 'release(Impulse, event: CollisionEvent)', '对碰撞中可控的另一物体施加法向冲量。', 'release(Impulse, ${1:e});'],
  ['launch', 'launch(entity: Entity, direction: Vec3, joules: Float)', '用质量和已有动量求达到目标动能 J 所需的冲量。受冲量、速度和法力限制。', 'launch(${1:entity}, ${2:cast_aim() - cast_origin()}, ${3:8.1});'],
  ['len', 'len(array: Array<T>) -> Int', '读取数组长度。', 'len(${1:array})'],
  ['push', 'push(array: Array<T>, value: T)', '在数组末尾追加一个元素。', 'push(${1:array}, ${2:value});'],
] as const

export const snippets = [
  ['spell', '法术入口', 'spell ${1:MySpell}(target: Entity) {\n\tmana_limit(${2:2048});\n\t$0\n}'],
  ['fn', '函数', 'fn ${1:name}(${2:x}: ${3:Float}) -> ${3:Float} {\n\treturn ${2:x};\n}'],
  ['for', '区间循环', 'for ${1:i} in ${2:0}..${3:10} {\n\t$0\n}'],
  ['parallel', '并行任务', 'parallel for ${1:i} in 0..${2:8} {\n\t$0\n}'],
  ['while', '条件循环', 'while ${1:true} {\n\t$0\n}'],
  ['if', '条件判断', 'if ${1:condition} {\n\t$0\n}'],
] as const

export function signature(s: BuiltinSignature) {
  return s.name + '(' + s.params.map(p => p.name + ': ' + p.type).join(', ') + ')' + (s.result === 'Void' ? '' : ' -> ' + s.result)
}
export function builtinCost(s: BuiltinSignature) {
  const mana = s.name === 'charge' ? '按注能量扣除 MP'
    : ['heat','transfer_heat','conduct_water','conduct_fuel','conduct_land','conduct_shore','conduct_surfaces','breach','heat_water','heat_air','chill_air','heat_fuel','chill_water','chill','chill_fuel','push_water','push_air','heat_land','chill_land','gust_at','draft_at','drive_flow','spray_water','furrow'].includes(s.name) ? '按指定的法力额度扣除 MP'
    : s.name === 'summon' ? '基础 32 MP，另计材料与势能'
    : s.name === 'set_velocity' || s.name === 'apply_impulse' || s.name === 'apply_force' ? '基础 ' + s.mana + ' MP'
    : s.mana + ' MP'
  return mana + ' · ' + s.gas + ' Gas 起'
}
export function builtinHint(s: BuiltinSignature) {
  return s.description + (s.kind === 'host' ? '  ' + builtinCost(s) : '')
}
export const operations = Array.from(new Set(BUILTINS.map(s => s.name).concat(forms.map(f => f[0]))))
