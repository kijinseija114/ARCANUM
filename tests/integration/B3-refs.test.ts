import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { assemble, fromGraph } from '../../src/app/program'
import { deserialize, deserializeSvg, serialize } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { bindWork, packBook, type WorkshopSpell } from '../../src/field/grimoire'
import { chapters, fieldOptions } from '../../src/field/journey'
import { fieldSpells } from '../../src/field/spells'
import { createFieldWorld } from '../../src/world'

const catalog = new Map(fieldSpells.map(s => [s.source, assemble(compile(s.source))]))
const client = { build: async (source: string) => catalog.get(source) ?? assemble(compile(source)) }
const source = 'spell Sunbloom() { mana_limit(256); wait_ticks(2); }'
const revised = source.replace('ticks(2)', 'ticks(3)')
const draft: WorkshopSpell = { name: 'Sunbloom', kind: 'source', source, prefer: true, draftId: '1' }
const pack = async (input: WorkshopSpell) => (await packBook(client, input))[5]

describe('B3 · 法术书作品引用', () => {
  it('同名同内容的内置与工坊稿有独立身份，重复打包仍能找到原版', async () => {
    const original = fieldSpells.find(s => s.name === draft.name)!
    const book = await packBook(client, { ...draft, source: original.source })
    const builtins = book.slice(0, 5)
    const builtin = builtins.find(s => s.name === draft.name)!
    expect(builtin.workRef).toMatchObject({ kind: 'builtin', temporary: false })
    expect(new Set(builtins.map(s => s.workRef?.workId)).size).toBe(5)
    expect(builtin.snapshotWork?.()).toEqual({ ref: builtin.workRef, kind: 'source', text: original.source })
    expect(book[5].workRef).toMatchObject({ kind: 'source', temporary: true })
    expect(book[5].workRef?.workId).not.toBe(builtin.workRef?.workId)
    const next = await packBook(client, { ...draft, source: 'spell broken(' })
    expect(next.slice(0, 5).map(s => s.workRef)).toEqual(builtins.map(s => s.workRef))
    expect(next[5].error).toBeTruthy()
    expect(next[5].program).toBeUndefined()
    expect(next[5].workRef).toBeUndefined()
    expect(next[5].snapshotWork).toBeUndefined()
    expect(bindWork(next[5])).toBeUndefined()
  })

  it('临时稿按本次工作稿区分，异步构建中更换草稿不影响引用和按需快照', async () => {
    const input = { ...draft }
    const pending = pack(input)
    input.source = revised
    input.savedId = 'other'
    const { workRef, snapshotWork, program } = await pending
    expect(workRef).toMatchObject({ kind: 'source', temporary: true })
    expect(Object.isFrozen(workRef)).toBe(true)
    expect(Object.keys(workRef!).sort()).toEqual(['kind', 'revision', 'temporary', 'workId'])
    expect(JSON.parse(JSON.stringify(workRef))).toEqual(workRef)
    expect(JSON.stringify(workRef)).not.toContain(draft.name)
    expect(program?.listing).toEqual(assemble(compile(source)).program?.listing)
    const same = await pack({ ...draft, name: 'another title' })
    const edited = await pack({ ...draft, source: revised })
    const copy = await pack({ ...draft, draftId: '2' })
    expect(same.workRef).toEqual(workRef)
    expect(edited.workRef?.workId).toBe(workRef?.workId)
    expect(edited.workRef?.revision).not.toBe(workRef?.revision)
    expect(copy.workRef?.workId).not.toBe(workRef?.workId)
    const snapshot = snapshotWork!()
    expect(snapshot.ref).toBe(workRef)
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(snapshot).toEqual({ ref: workRef, kind: 'source', text: source })
  })

  it('同一库作品跨工作稿保持 ID，重写正文才改变修订', async () => {
    const saved = { ...draft, savedId: 'saved-1' }
    const first = await pack(saved)
    const loaded = await pack({ ...saved, draftId: '3' })
    const changed = await pack({ ...saved, source: revised })
    const fork = await pack({ ...saved, savedId: 'saved-2' })
    expect(first.workRef).toMatchObject({ kind: 'source', temporary: false, workId: 'saved-1' })
    expect(first.workRef?.revision).toBe('sha256:' + createHash('sha256').update(source).digest('hex'))
    expect(loaded.workRef).toEqual(first.workRef)
    expect(changed.workRef?.workId).toBe(first.workRef?.workId)
    expect(changed.workRef?.revision).not.toBe(first.workRef?.revision)
    expect(fork.workRef?.workId).not.toBe(first.workRef?.workId)
  })

  it('只复用与编译输入一致的缓存，旧程序不能使错误源码获得引用', async () => {
    const built = assemble(compile(source)).program!
    const cache = { ...draft, built, builtSource: source }
    expect((await pack(cache)).program).toBe(built)
    const next = await pack({ ...cache, source: revised })
    expect(next.program?.listing).toEqual(assemble(compile(revised)).program?.listing)
    expect(next.snapshotWork?.().text).toBe(revised)
    const invalid = await pack({ ...cache, source: 'spell broken(' })
    expect(invalid.program).toBeUndefined()
    expect(bindWork(invalid)).toBeUndefined()
  })

  it('工坊当前稿的构建请求失败时仍可用五份内置法术，重试只绑定成功的作品', async () => {
    const service = { build: async (text: string) => {
      if (text === source) throw new Error('worker failed')
      return client.build(text)
    } }
    const book = await packBook(service, draft)
    expect(book.slice(0, 5).every(spell => spell.program && bindWork(spell))).toBe(true)
    expect(book[5].error).toContain('重新编译')
    expect(book[5].program).toBeUndefined()
    expect(bindWork(book[5])).toBeUndefined()
    expect(bindWork(await pack(draft))?.snapshotWork().text).toBe(source)
  })

  it('出手时可只留引用和快照方法，切槽与旧式法术替换不继承错误引用', async () => {
    const book = await packBook(client, draft)
    const spell = book[5]
    const binding = bindWork(spell)!
    expect(Object.isFrozen(binding)).toBe(true)
    expect(Object.keys(binding).sort()).toEqual(['snapshotWork', 'workRef'])
    expect(Reflect.set(spell, 'workRef', book[0].workRef)).toBe(false)
    expect(Reflect.set(binding.workRef, 'revision', 'other')).toBe(false)
    expect(bindWork({ ...spell, program: book[0].program })).toBeUndefined()
    const original = spell.workRef
    spell.program = book[0].program
    expect(bindWork(spell)).toBeUndefined()
    expect(spell.snapshotWork).toBeUndefined()
    book[5] = book[0]
    expect(binding.workRef).toBe(original)
    expect(binding.snapshotWork()).toEqual({ ref: original, kind: 'source', text: source })
  })

  it('两次同名留阵都在出手前切槽，仍可按实际刻印的施法编号绑定各自的版本', async () => {
    const book = await packBook(client, draft)
    const twins = chapters.findIndex(c => c.id === 'twins')
    const world = await createFieldWorld(fieldOptions(chapters[twins]))
    const game = new Expedition(world, twins, book, {
      pose: () => vec3(0, 1, 0), release() {}, tick() {}, reset() {},
    }, 5)
    try {
      const builtin = book.findIndex(s => s.name === draft.name)
      for (const next of [builtin, 0]) {
        expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
        expect(game.select(next)).toBe(true)
        for (let step = 0; step < 50; step++) game.step()
      }
      const held = game.prepared
      expect(held).toHaveLength(2)
      const byCast = new Map(held.map(({ id, spell }) => [id, bindWork(spell)]))
      expect(byCast.size).toBe(2)
      expect(game.ignite()).toBe(true)
      game.step()
      expect(byCast.get(held[0].id)?.workRef).toBe(book[5].workRef)
      expect(byCast.get(held[1].id)?.workRef).toBe(book[builtin].workRef)
      expect(byCast.get(held[0].id)?.snapshotWork().text).toBe(source)
    } finally { game.dispose() }
  })

  it('独立 SVG 用图 JSON 建立修订，正文脱离可变图和源码，仍能单独重建', async () => {
    const svg = assemble(compile('spell Sunbloom() { let r = 0.0; }')).program!.svg
    const graph = deserializeSvg(svg)
    const literal = graph.nodes.find(n => n.literal === 0)!
    literal.literal = -0
    const built = fromGraph(graph)
    const json = serialize(graph)
    const input = { ...draft, kind: 'graph' as const, source: '', built }
    const pending = pack(input)
    literal.literal = 0
    const first = await pending
    const second = await pack({ ...input, built: fromGraph(graph) })
    expect(first.workRef).toMatchObject({ kind: 'graph', temporary: true })
    expect(first.workRef?.revision).not.toBe(second.workRef?.revision)
    const snapshot = first.snapshotWork!()
    expect(snapshot).toEqual({ ref: first.workRef, kind: 'graph', text: json })
    expect(fromGraph(deserialize(snapshot.text)).listing).toEqual(built.listing)
    const saved = await pack({ ...input, savedId: 'saved-graph', built: fromGraph(deserialize(json)) })
    expect(saved.workRef).toMatchObject({ kind: 'graph', temporary: false, revision: first.workRef?.revision })
    expect(saved.snapshotWork?.().text).toBe(json)
  })

  it('旧调用按对象区分工作稿，空源码已有程序仍作为独立图，缺图不误用备用源码', async () => {
    const legacy = { name: draft.name, source, prefer: true }
    const first = await pack(legacy)
    expect(first.workRef?.temporary).toBe(true)
    expect((await pack(legacy)).workRef).toEqual(first.workRef)
    expect((await pack({ ...legacy })).workRef?.workId).not.toBe(first.workRef?.workId)
    const graph = await pack({ ...legacy, source: '', built: first.program })
    expect(graph.workRef?.kind).toBe('graph')
    expect(graph.program).toBe(first.program)
    const missing = await pack({ ...draft, kind: 'graph' })
    expect(missing.error).toBeTruthy()
    expect(missing.program).toBeUndefined()
    expect(missing.workRef).toBeUndefined()
    expect(missing.snapshotWork).toBeUndefined()
    const broken = structuredClone(first.program!)
    broken.graph.entry = 'missing'
    const invalid = await pack({ ...draft, kind: 'graph', built: broken })
    expect(invalid.error).toBeTruthy()
    expect(invalid.program).toBeUndefined()
    expect(bindWork(invalid)).toBeUndefined()
  })

  it('局域网 HTTP 无 SubtleCrypto 时仍能区分修订', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    try {
      const first = await pack(draft)
      expect(first.workRef?.revision).toMatch(/^fnv1a128:[0-9a-f]{32}$/)
      expect((await pack({ ...draft })).workRef).toEqual(first.workRef)
      expect((await pack({ ...draft, source: revised })).workRef?.revision).not.toBe(first.workRef?.revision)
    } finally { vi.unstubAllGlobals() }
  })
})
