import { examples, momentumExample } from '../examples'
import { fieldSpells } from '../field/spells'
import type { Recipe } from './ballistics'
import type { LabRecipe } from './materials'
import { energy, temperature } from './matterReading'
import { bodyLabel, magicReading, type Session } from './experiment'

export interface StageSpell {
  text: string
  name: string
  title?: string
  recipe?: Recipe
  material?: LabRecipe
}
const samples = [...examples, momentumExample, ...fieldSpells]
const objects = { Cube: '木箱', Plasma: '等离子体', Stone: '岩石', Metal: '金属', Glass: '玻璃', Ice: '冰块' }

export function stageSpell(draft: StageSpell) {
  // A shared file name doesn't imply the same behaviour after editing.
  const sample = samples.find(item => item.source === draft.text)
  const title = draft.title ?? sample?.title ?? (draft.recipe ? objects[draft.recipe.material] + '试射' :
    draft.material ? objects[draft.material.material] + '实验' : draft.name)
  return { title, summary: sample?.summary }
}

export function stageObservation(session: Session, draft: StageSpell, dirty: boolean) {
  const { phase, selected, frame: { magic, matter }, runtime } = session
  if (dirty) return '法术有改动。下次施法会先编译新稿。'
  if (phase === 'trapped') return '施法中断。打开编辑器可以查看出错的位置。'
  if (phase === 'stopped') return '法术已停。重新施法会把场地恢复到起点。'
  if (phase !== 'ready') {
    if (selected.burning) return '火还在烧，' + bodyLabel(selected) + '正在消耗燃料。'
    if (matter?.fractures) return '有物体裂开了。点一块碎片就能跟着看它的速度。'
    if (matter?.evaporatedKg) return '已经有一部分水变成了蒸汽。'
    if (matter?.melts) return '有材料完全熔化了。打开读数查看它的温度。'
    if (selected.meltFraction && selected.meltFraction < 1) return '还有一部分没化。继续吸热，液体会越来越多。'
    if (matter?.ignitions) return '刚才有物体被点燃。读数里记录了燃烧放出的热量。'
    if (matter?.transferJ) return '法术把 ' + energy(matter.transferJ) + ' 热量从一件物体传给了另一件。'
    if (matter?.contactJ && draft.material) return '物体接触时，热量从较热的一侧传到了较冷的一侧。'
    const p = magic?.physics
    if (draft.recipe) {
      if (p?.ventedJ) return '从目标取回 ' + energy(p.ventedJ) + ' 余热，转成反推。'
      if (p?.deliveredJ) return '目标吸收了 ' + energy(p.deliveredJ) + ' 热量。'
      if (p) return '发射时，法杖受到 ' + magicReading(Math.hypot(p.recoil.x, p.recoil.y, p.recoil.z)) + ' N·s 的反冲。'
    }
    if (draft.material && selected.temperatureC !== undefined) return '所选物体现在是 ' + temperature(selected.temperatureC) + '。'
    if (magic?.explosions) return '已发生 ' + magic.explosions + ' 次爆炸。最近一次波及半径 ' + magicReading(magic.lastRadius) + ' 米。'
  }
  const { summary } = stageSpell(draft)
  if (summary) return summary
  if (runtime.status === 'running' && runtime.entities) return '场上有 ' + runtime.entities + ' 个召唤物。点选一个查看它的变化。'
  return '点选场中的测试物，决定下一次施法的目标。'
}
