import { describe, expect, it } from 'vitest'
import { assemble, importCircle } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { color, vec3, type SceneBody, type WorldFrame } from '../../src/contracts'
import type { AttemptSummary } from '../../src/field/commissionRun'
import { Expedition } from '../../src/field/expedition'
import { packBook } from '../../src/field/grimoire'
import { chapters, fieldOptions, Journey } from '../../src/field/journey'
import { fieldSpells } from '../../src/field/spells'
import { checkedSnapshot, identifyWork } from '../../src/field/workReference'
import { mergeAttempt } from '../../src/profile/commissions'
import { createFieldWorld } from '../../src/world'

const twins = chapters.findIndex(c => c.id === 'twins')
const route = { chapterId: 'twins', variantId: 'glimmer', ruleVersion: 1 } as const
const builtins = new Map(fieldSpells.map(s => [s.source, assemble(compile(s.source), s.source)]))
const client = { build: async (text: string) => builtins.get(text) ?? assemble(compile(text), text) }
const sun = fieldSpells.find(s => s.name === 'Sunbloom')!.source.replace('let petals = 6;', 'let petals = 2;')
const jade = fieldSpells.find(s => s.name === 'JadeWard')!.source.replace('let count = 9;', 'let count = 5;')
const sky = { pose: () => vec3(0, 1, 0), release() {}, tick() {}, reset() {} }

const pad = (right: boolean) => vec3(right ? 4.4 : -4.4, 0, -.65)
function cast(id: number, right = false, offset = 0) {
  const p = pad(right)
  return { id, ground: true, origin: vec3(p.x + offset, 10, p.z), aim: p, speed: 0, spent: 0 }
}
function stars(castId: number, count: number, right = false, height = 0): SceneBody[] {
  const p = pad(right)
  return Array.from({ length: count }, (_, i) => ({
    role: 'summoned', castId, shape: 'Light', position: vec3(p.x, height, p.z), velocity: vec3(0, 0, 0),
    handle: { id: castId * 100 + i, kind: 'Entity', generation: 1 }, size: .1, color: color(1, 1, 1),
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  }))
}
const scene = (tick: number, bodies: SceneBody[]): WorldFrame => ({ bodies, tick, collisions: [], effects: [] })

async function replay(source: string, glimmer: boolean, steps: number) {
  const book = await packBook(client, { name: 'trial', source, draftId: 'replay', prefer: true })
  const world = await createFieldWorld(fieldOptions(chapters[twins]))
  const receipts: AttemptSummary[] = []
  const game = new Expedition(world, twins, book, sky, 5, undefined, undefined, undefined, {
    destination: glimmer ? route : undefined, record: s => receipts.push(s),
  })
  for (let i = 0; i < 2; i++) {
    expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
    for (let n = 0; n < 50; n++) game.step()
  }
  expect(game.ignite()).toBe(true)
  for (let n = 0; n < steps; n++) game.step()
  return { game, receipts }
}

describe('B9 · 微光委托和工坊', () => {
  it('保留章节、变体和版本，拒绝不能识别的委托而不静默退回原关', () => {
    expect(new Journey(twins, route).destination).toEqual(route)
    expect(new Journey(twins).destination).toEqual({ chapterId: 'twins' })
    expect(() => new Journey(twins, { ...route, ruleVersion: 2 })).toThrow()
    expect(() => new Journey(0, route)).toThrow()
    expect(() => new Journey(twins, { ...route, variantId: 'anything' })).toThrow()
  })

  it('不把错位、过亮、杖术或归属不同的星凑到一起，范围含边界', () => {
    const j = new Journey(twins, route)
    const left = cast(1, false, 1.75), right = cast(2, true)
    const observe = (n: number, height: number, origin = left) => {
      j.observe(scene(1, [...stars(1, n, false, height), ...stars(2, 12, true), ...stars(3, 5),
        ...stars(4, 10)]), pad(false), [origin, right, cast(3), { ...cast(4), ground: false }])
      return j.glimmer!
    }
    expect(observe(7, 0).sides[0]).toMatchObject({ count: 7, reason: 'dim', difference: 1 })
    expect(observe(8, 5.75).streak).toBe(1)
    expect(observe(12, 0).streak).toBe(2)
    expect(observe(13, 0).sides[0]).toMatchObject({ reason: 'bright', difference: 1, peak: 13 })
    expect(observe(8, 5.7501).sides[0].count).toBe(0)
    expect(observe(8, 0, cast(1, false, 1.7501)).streak).toBe(0)
    expect(j.glimmer!.longest).toBe(2)
    expect(j.complete).toBe(false)
  })

  it('同侧多阵稳定选取，换阵首步为 1，固定 60 步只冻结一次，清场保留最长值', () => {
    const j = new Journey(twins, route)
    const active = [cast(3), cast(2, true), cast(1)]
    let tick = 0
    const step = (a: number, b: number, c: number) => {
      j.observe(scene(++tick, [...stars(1, a), ...stars(2, b, true), ...stars(3, c)]), pad(false), active, tick * 2)
    }
    step(10, 0, 10)
    expect(j.glimmer!.sides[0].castId).toBe(1)
    for (let i = 0; i < 59; i++) step(10, 10, 10)
    expect(j.glimmer!.streak).toBe(59)
    expect(j.complete).toBe(false)
    step(13, 10, 10)
    expect(j.glimmer!.streak).toBe(1)
    for (let i = 0; i < 59; i++) step(10, 10, 10)
    const receipt = j.glimmer!.finished
    expect(receipt).toEqual({ castIds: [3, 2], counts: [10, 10], tick: 120, firstMana: 240 })
    step(10, 10, 10)
    step(10, 10, 7)
    expect(j.glimmer!.streak).toBe(0)
    expect(j.glimmer!.longest).toBe(61)
    j.clearSeals()
    expect(j.glimmer!.sides[0].count).toBe(0)
    expect(j.glimmer!.finished).toBe(receipt)
    expect(j.read(scene(123, [])).label).toBe('达标 · 左 10 · 右 10 星')
    expect(j.complete).toBe(true)
  })

  it('同一保留版可幂等补录，迟到的达标或保存不覆盖终态，其他修订不能混入', async () => {
    const initial = await identifyWork('source', 'a', sun, true)
    const revised = await identifyWork('source', 'a', jade, true)
    await expect(checkedSnapshot(initial.workRef, revised.snapshotWork())).rejects.toThrow()
    await expect(checkedSnapshot(initial.workRef, { ...initial.snapshotWork(), text: jade })).rejects.toThrow()
    const first: AttemptSummary = { attemptId: 'attempt1', destination: route, refs: [initial.workRef, initial.workRef],
      tick: 126, castIds: [5, 9], longest: 60, firstMana: 2116, ending: 'running' }
    const early = mergeAttempt(undefined, first)
    const final = mergeAttempt(early, { ...first, ending: 'completed', finalMana: 10148, longest: 250 })
    const save = mergeAttempt(final, first, 123)
    expect(mergeAttempt(save, first, 456)).toEqual({ ...final, savedAt: 123 })
    expect(() => mergeAttempt(final, { ...first, refs: [revised.workRef, initial.workRef] })).toThrow()
    expect(() => mergeAttempt(final, { ...first, firstMana: 0 })).toThrow()
    expect(() => mergeAttempt(final, { ...first, attemptId: 'attempt2' })).toThrow()
  })

  it('原版两座 30 星在原关完成，微光显示过亮且没有委托结算', async () => {
    for (const glimmer of [true, false]) {
      const { game, receipts } = await replay(fieldSpells[2].source, glimmer, 100)
      try {
        expect(game.journey.complete).toBe(!glimmer)
        expect(receipts).toHaveLength(0)
        if (glimmer) expect(game.journey.glimmer!.sides.map(s => s.reason)).toEqual(['bright', 'bright'])
      } finally { game.dispose() }
    }
  }, 20000)

  it.each([
    ['星花庭', sun, 2116, 10148], ['翡翠环', jade, 2132, 7380],
  ] as const)('%s 实际重放首次达标与自然结束各发送一次', async (_, source, firstMana, finalMana) => {
    const { game, receipts } = await replay(source, true, 600)
    try {
      expect(receipts).toHaveLength(2)
      expect(receipts[0]).toMatchObject({ ending: 'running', firstMana, longest: 60 })
      expect(receipts[1]).toMatchObject({ ending: 'completed', firstMana, finalMana, attemptId: receipts[0].attemptId })
      expect(receipts[1].longest).toBeGreaterThan(60)
      expect(game.spent).toBe(finalMana)
      expect(Object.isFrozen(receipts[0])).toBe(true)
      expect(Object.isFrozen(receipts[0].refs)).toBe(true)
      expect(Object.isFrozen(game.outcome?.works)).toBe(true)
      expect(receipts[0]).not.toHaveProperty('works')
      game.dispel()
      expect(receipts).toHaveLength(2)
    } finally { game.dispose() }
  }, 20000)

  it.each(['dispel', 'leave', 'retry', 'error'] as const)('达标后 %s 仅有中断记录，没有自然结束耗蓝', async reason => {
    const { game, receipts } = await replay(jade, true, 80)
    const pinned = game.outcome!.works
    if (reason === 'dispel') game.dispel()
    game.dispose(reason)
    expect(receipts).toHaveLength(2)
    expect(receipts[1]).toMatchObject({ ending: 'interrupted', reason, firstMana: receipts[0].firstMana })
    expect(receipts[1].finalMana).toBeUndefined()
    expect(game.outcome!.works).toBe(pinned)
    expect(game.outcome!.works[0]!.snapshotWork().text).toBe(jade)
  }, 20000)

  it('同名同一文档的两次修订可同时达标，留阵后修改书中程序不会换掉已留的修订', async () => {
    const pack = (source: string) => packBook(client, { name: 'JadeWard', source, draftId: 'same', kind: 'source', prefer: true })
    const book = await pack(jade), other = await pack(jade.replace('let count = 5;', 'let count = 4;'))
    const a = book[5].workRef!, b = other[5].workRef!
    expect(a.workId).toBe(b.workId)
    expect(a.revision).not.toBe(b.revision)
    const world = await createFieldWorld(fieldOptions(chapters[twins]))
    const game = new Expedition(world, twins, book, sky, 5, undefined, undefined, undefined, { destination: route })
    try {
      expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
      for (let i = 0; i < 50; i++) game.step()
      book[5].program = book[1].program
      expect(book[5].workRef).toBeUndefined()
      expect(game.cast(true, game.autoAim(0, true), true, other[5])).toBe(true)
      for (let i = 0; i < 50; i++) game.step()
      game.ignite()
      for (let i = 0; i < 80; i++) game.step()
      expect(game.journey.glimmer!.finished?.counts).toEqual([10, 8])
      expect(game.outcome!.summary.refs).toEqual([a, b])
      expect(game.outcome!.works[0]!.snapshotWork().text).toBe(jade)
      expect(game.outcome!.works[1]!.snapshotWork().text).toContain('let count = 4;')
    } finally { game.dispose() }
  })

  it('真实留阵按左右两次的修订结算，换槽、第三术和结束后重试不改写归属', async () => {
    const book = await packBook(client, { name: 'Sunbloom', source: sun, draftId: 'sun', kind: 'source', prefer: true })
    const linked = importCircle((await client.build(jade)).program!.svg)
    const other = await packBook(client, { name: 'JadeWard', source: '', built: linked, kind: 'graph', prefer: true })
    const world = await createFieldWorld(fieldOptions(chapters[twins]))
    const game = new Expedition(world, twins, book, sky, 5, undefined, undefined, undefined, { destination: route })
    const steps = (count: number) => { for (let i = 0; i < count; i++) game.step() }
    try {
      expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
      game.select(0)
      steps(50)
      expect(game.cast(true, game.autoAim(0, true), true, other[5])).toBe(true)
      steps(50)
      const ids = game.prepared.map(c => c.id)
      expect(game.ignite()).toBe(true)
      steps(65)
      expect(game.journey.complete).toBe(true)
      const first = game.outcome!
      expect(first.summary.destination).toEqual(route)
      expect(first.summary.castIds).toEqual(ids)
      expect(first.summary.refs).toEqual([book[5].workRef, other[5].workRef])
      expect(first.works[0]?.snapshotWork().text).toBe(sun)
      expect(first.works[1]?.snapshotWork().kind).toBe('graph')
      game.select(1)
      expect(game.cast(false, game.autoAim(0, false))).toBe(true)
      steps(550)
      const last = game.outcome!
      expect(last.summary.attemptId).toBe(first.summary.attemptId)
      expect(last.summary.firstMana).toBe(first.summary.firstMana)
      expect(last.summary.castIds).toEqual(ids)
      expect(last.summary.finalMana).toBe(5074 + 3690)
      expect(last.summary.finalMana).toBeLessThan(game.spent)
      expect(last.summary.longest).toBeGreaterThan(60)
      expect(last.works).toBe(first.works)
    } finally { game.dispose() }
  }, 20000)
})
