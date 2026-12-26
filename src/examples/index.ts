import storm from './CelestialStorm.arc?raw'
import well from './GravityWell.arc?raw'
import blades from './AutonomousBlades.arc?raw'
import aegis from './Aegis.arc?raw'
import fractal from './FractalGenesis.arc?raw'
import life from './ArcaneLife.arc?raw'
import comet from './CometBurst.arc?raw'
import runoff from './Runoff.arc?raw'

export const examples = [
  { name: 'CelestialStorm', title: '天体风暴', source: storm, summary: '两列星光绕着目标反向旋转。', topics: '并行任务 · 碰撞回调' },
  { name: 'GravityWell', title: '引力井', source: well, summary: '把附近的物体拉到一起，让它们绕着中心打转。', topics: '空间查询 · 向量运算' },
  { name: 'AutonomousBlades', title: '自律剑群', source: blades, summary: '六枚棱晶各自追踪附近的测试物。', topics: '自主寻路 · 速度控制' },
  { name: 'Aegis', title: '神盾', source: aegis, summary: '物体冲得越快，护盾就把它推得越用力。', topics: '反馈控制 · 点积' },
  { name: 'FractalGenesis', title: '分形创生', source: fractal, summary: '从一点光长出一棵树，每根枝条都再分出新枝。', topics: '递归 · 数组传参' },
  { name: 'ArcaneLife', title: '奥术生命', source: life, summary: '星光的明灭取决于身边亮着几颗星。', topics: '细胞自动机 · 持久状态' },
  { name: 'Runoff', title: '融泉', source: runoff, summary: '把两块冰熔成水。带进村庄后在坡顶布阵，看水沿地形流动。', topics: '相变 · 水深 · 地形' },
] as const

export const momentumExample = {
  name: 'CometBurst', title: '星爆术', source: comet,
  summary: '向目标投出一颗彗星。注入的魔力会影响爆炸范围。', topics: '动量 · 注能 · 范围伤害',
} as const

export const blankSource = `spell MySpell(target: Entity) {
    mana_limit(2048);
    apply_impulse(target, vec3(0, 6, 0));
}
`
