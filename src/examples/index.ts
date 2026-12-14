import storm from './CelestialStorm.arc?raw'
import well from './GravityWell.arc?raw'
import blades from './AutonomousBlades.arc?raw'
import aegis from './Aegis.arc?raw'
import fractal from './FractalGenesis.arc?raw'
import life from './ArcaneLife.arc?raw'
import comet from './CometBurst.arc?raw'

export const examples = [
  { name: 'CelestialStorm', title: '天体风暴', source: storm, summary: '改变半径与角速度，让两组星体沿相反方向运行。', topics: '并行任务 · 碰撞回调' },
  { name: 'GravityWell', title: '引力井', source: well, summary: '扫描周围的物体，施加向心力与切向力。', topics: '空间查询 · 向量运算' },
  { name: 'AutonomousBlades', title: '自律剑群', source: blades, summary: '让六枚棱晶各自寻找附近的测试物并修正航向。', topics: '自主寻路 · 速度控制' },
  { name: 'Aegis', title: '神盾', source: aegis, summary: '检测物体靠近的速度，用冲量将它们弹离中心。', topics: '反馈控制 · 点积' },
  { name: 'FractalGenesis', title: '分形创生', source: fractal, summary: '递归生成一棵光树，试着调整分叉角度。', topics: '递归 · 数组传参' },
  { name: 'ArcaneLife', title: '奥术生命', source: life, summary: '根据八个邻居的状态推演康威生命游戏。', topics: '细胞自动机 · 持久状态' },
] as const

export const momentumExample = {
  name: 'CometBurst', title: '星爆术', source: comet,
  summary: '调节光球的初速和注能，在「动量与伤害」中比较耗魔和受击范围。', topics: '动量 · 注能 · 范围伤害',
} as const

export const blankSource = `spell MySpell(target: Entity) {
    mana_limit(2048);
    apply_impulse(target, vec3(0, 6, 0));
}
`
