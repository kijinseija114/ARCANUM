import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { assemble, importCircle, linkCircle, type ProgramData } from '../../src/app/program'
import { buildTravelEdit, planTravelEdit } from '../../src/app/travelEditing'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { bindWork, packBook } from '../../src/field/grimoire'
import { chapters, fieldOptions } from '../../src/field/journey'
import { fieldSpells } from '../../src/field/spells'
import { createFieldWorld } from '../../src/world'

const template = fieldSpells.find(s => s.name === 'Sunbloom')!.source
const source = template.replace('let petals = 6;', 'let petals = 2;')
const compileSource = async (text: string) => assemble(compile(text), text)
const client = { build: compileSource, link: async (...args: Parameters<typeof linkCircle>) => linkCircle(...args) }
const program = assemble(compile(source), source).program!
const parameter = program.travelParameter!

describe('B3 · 旅行调参历史和构建恢复', () => {
  it('以导入时的数值为原稿，保存新值后撤销也正确标记未保存', () => {
    const first = planTravelEdit(parameter, { type: 'set', text: '3' }, false)!
    expect(first).toMatchObject({ value: 3, modified: true, history: { previous: [2], original: 2, saved: 2 } })
    const saved = { ...first.history, saved: 3 }
    const second = planTravelEdit({ ...parameter, value: 3 }, { type: 'set', text: '5' }, false, saved)!
    const undo = planTravelEdit({ ...parameter, value: 5 }, { type: 'undo' }, true, second.history)!
    expect(undo).toMatchObject({ value: 3, modified: false, history: { previous: [2] } })
    const reset = planTravelEdit({ ...parameter, value: 3 }, { type: 'original' }, false, undo.history)!
    expect(reset).toMatchObject({ value: 2, modified: true })
    expect(planTravelEdit(parameter, { type: 'undo' }, true, reset.history)).toMatchObject({ value: 3, modified: false })
    expect(planTravelEdit(parameter, { type: 'set', text: '2' }, false)).toBeUndefined()
    expect(planTravelEdit(parameter, { type: 'cancel' }, true)).toBeUndefined()
  })

  it('非法值不发请求，源码与原图均不变；未保存的其他编辑不会因回原稿被标成已保存', async () => {
    const build = vi.fn(client.build), link = vi.fn(client.link)
    const first = planTravelEdit(parameter, { type: 'set', text: '5' }, true)!
    const history = first.history
    const updated = { ...parameter, value: 5 }
    expect(planTravelEdit(updated, { type: 'original' }, true, history)?.modified).toBe(true)
    for (const value of [0, 7, 1.5, Infinity, NaN]) {
      expect(planTravelEdit(parameter, { type: 'set', text: String(value) }, true, history)).toBeUndefined()
      for (const text of [source, undefined]) {
        await expect(buildTravelEdit({ build, link }, program, text, value)).rejects.toThrow()
      }
    }
    expect(build).not.toHaveBeenCalled()
    expect(link).not.toHaveBeenCalled()
    expect(history.previous).toEqual([2])
  })

  it('编译返回诊断、Worker 失败和目标不匹配均可从上个可运行版本重试', async () => {
    const invalid = await compileSource('spell Broken(')
    const build = vi.fn(client.build)
      .mockResolvedValueOnce(invalid)
      .mockRejectedValueOnce(new Error('服务失败'))
      .mockResolvedValueOnce({ program, diagnostics: [] })
    const before = structuredClone(program)
    for (let i = 0; i < 3; i++) {
      await expect(buildTravelEdit({ ...client, build }, program, source, 4)).rejects.toThrow()
    }
    const retry = await buildTravelEdit({ ...client, build }, program, source, 4)
    expect(retry.text).toBe(source.replace('let petals = 2;', 'let petals = 4;'))
    expect(retry.program.travelParameter?.value).toBe(4)
    expect(program).toEqual(before)
  })

  it('图链接只提交一个常量，失败不能回退到随图携带的源码位置', async () => {
    const standalone = importCircle(program.svg)
    const build = vi.fn(client.build)
    const link = vi.fn(client.link).mockRejectedValueOnce(new Error('图损坏'))
    const edit = (p: ProgramData) => buildTravelEdit({ build, link }, p, undefined, 3)
    await expect(edit(standalone)).rejects.toThrow('图损坏')
    const retry = await edit(standalone)
    expect(retry.text).toBeUndefined()
    expect(retry.program.travelParameter?.value).toBe(3)
    expect(link).toHaveBeenLastCalledWith(standalone.graph, { id: parameter.nodeId, literal: '3' })
    expect(standalone.travelParameter?.value).toBe(2)
    expect(build).not.toHaveBeenCalled()
  })

  it('每次链接都重新校验输入对象，不能沿用上一次解码的有效状态', () => {
    const graph = structuredClone(program.graph)
    const change = { id: parameter.nodeId, literal: '3' }
    expect(linkCircle(graph, change).travelParameter?.value).toBe(3)
    graph.edges[0].to = 'missing'
    expect(() => linkCircle(graph, change)).toThrow()
    expect(() => linkCircle(graph)).toThrow()
    expect(() => importCircle(JSON.stringify(graph))).toThrow()
  })
})

describe('B3 · 随附的独立 SVG', () => {
  it.each([
    { file: 'Sunbloom-2', value: 2, full: 392, stable: 394, firstCost: 2116, totalCost: 10148 },
    { file: 'JadeWard-5', value: 5, full: 270, stable: 270, firstCost: 2132, totalCost: 7380 },
  ])('$file 在双生花庭两处留阵，改选其他槽后实际施法仍绑定对应的独立图', async ({ file, value, full, stable, firstCost, totalCost }) => {
    const svg = await readFile(new URL('../../docs/examples/' + file + '.svg', import.meta.url), 'utf8')
    const built = importCircle(svg)
    expect(built.graph.nodes.every(n => !n.span)).toBe(true)
    expect(built.travelParameter).toMatchObject({ value })
    const book = await packBook(client, { name: built.name, source: '', built, kind: 'graph', prefer: true })
    const chapter = chapters.findIndex(c => c.id === 'twins')
    const world = await createFieldWorld(fieldOptions(chapters[chapter]))
    const game = new Expedition(world, chapter, book, {
      pose: () => vec3(0, 1, 0), release() {}, tick() {}, reset() {},
    }, 5)
    try {
      for (let side = 0; side < 2; side++) {
        expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
        for (let step = 0; step < 50; step++) game.step()
      }
      expect(game.prepared).toHaveLength(2)
      const pads = game.journey.landmarks(world.frame).filter(mark => mark.kind === 'pad')
      const works = game.prepared.map(({ id, spell }, i) => ({ id, pad: pads[i].position, work: bindWork(spell)! }))
      expect(works[0].id).not.toBe(works[1].id)
      expect(game.select(0)).toBe(true)
      expect(game.ignite()).toBe(true)
      let duration = 0, peak = 0, streak = 0, longest = 0
      let atSixty: number | undefined
      for (let step = 0; step < 600; step++) {
        game.step()
        const counts = works.map(({ id, pad }) => world.frame.bodies.filter(({ role, castId, position: p }) =>
          role === 'summoned' && castId === id && Math.hypot(p.x - pad.x, p.y - pad.y, p.z - pad.z) <= 5.75).length)
        peak = Math.max(peak, ...counts)
        if (counts.every(count => count === 10)) duration++
        // The opening and closing layers of the flower briefly contain 8 stars.
        // Observe the design reference separately; only Journey decides the chapter.
        streak = counts.every(n => n >= 8 && n <= 12) ? streak + 1 : 0
        longest = Math.max(streak, longest)
        if (streak === 60) atSixty ??= game.spent
      }
      expect(peak).toBe(10)
      expect(duration).toBe(full)
      expect(longest).toBe(stable)
      expect(game.journey.complete).toBe(true)
      // Compare actual VM payments with the reference runs, never the
      // reserved spell budgets or the displayed balance after regeneration.
      expect(atSixty).toBe(firstCost)
      expect(game.spent).toBe(totalCost)
      expect(world.entityCount).toBe(0)
      for (const { work } of works) {
        expect(work.workRef).toMatchObject({ kind: 'graph', temporary: true })
        expect(importCircle(work.snapshotWork().text).listing).toEqual(built.listing)
      }
    } finally { game.dispose() }
  }, 30000)
})
