import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { assemble, fromGraph } from '../../src/app/program'
import { deserializeSvg } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { DEFAULT_BUDGET, vec3 } from '../../src/contracts'
import { Character } from '../../src/field/character'
import {
  catalog, charge, defaultLoadout, derive, type Loadout, readLoadout, spellError, writeLoadout,
} from '../../src/field/equipment'
import { Expedition, type Presentation } from '../../src/field/expedition'
import { packBook, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { spawnTraveller, still } from '../../src/field/motion'
import { fieldSpells } from '../../src/field/spells'
import { createFieldWorld } from '../../src/world'

const client = { build: async (source: string) => assemble(compile(source)) }
const workshop = { name: 'Fault', source: 'spell Fault() { mana_limit(1); let s = summon(Light, cast_origin()); }', prefer: true }
const robe = { ...defaultLoadout, body: 'robe', core: 'amber' } as const
const heavy = { ...defaultLoadout, body: 'plate', head: 'helm', shaft: 'oak' } as const
const fast = { ...defaultLoadout, shaft: 'reed', focus: 'crescent' } as const
const run = { right: 1, forward: 0, run: true }
const releases: number[] = []
let game: Expedition
let book: Inscription[]
const view: Presentation = {
  pose: p => vec3(p.x + .61, 1.72, p.z - .53),
  release() { releases.push(game.tick + 1) },
  tick() {}, reset() {},
}
beforeAll(async () => { book = await packBook(client, workshop) })
afterEach(() => { game?.dispose(); releases.length = 0 })
async function enter(loadout = defaultLoadout, slot = 0, index = freeIndex) {
  game = new Expedition(await createFieldWorld(fieldOptions(chapters[index])), index, book, view, slot, loadout)
}
function advance(steps: number, input = still) {
  for (let i = 0; i < steps; i++) game.step(input)
}

describe('travel equipment and wand assemblies', () => {
  it('keeps the original starter values and each valid combination within the VM and animation limits', () => {
    expect(derive(defaultLoadout)).toMatchObject({
      maxHealth: 100, maxStamina: 120, maxMana: 65536, weight: 4.7, wandWeight: 2.4,
      reach: 18, radius: 6, castLimit: 32768, manaRate: 100, staffTicks: 33, groundTicks: 48,
      walkSpeed: 4.25, runSpeed: 7.2,
    })
    let count = 0
    for (const body of catalog.body) for (const head of catalog.head) for (const shaft of catalog.shaft)
      for (const core of catalog.core) for (const focus of catalog.focus) {
        const kit = { body: body.id, head: head.id, shaft: shaft.id, core: core.id, focus: focus.id }
        const stats = derive(kit)
        const hero = new Character(kit)
        if (stats.weight > stats.capacity) {
          expect(hero.loadout).toEqual(defaultLoadout)
          continue
        }
        count++
        expect(hero.loadout).toEqual(kit)
        expect(stats.wandWeight).toBeCloseTo(shaft.weight + core.weight + focus.weight)
        expect(stats.weight).toBeCloseTo(stats.wandWeight + body.weight + head.weight)
        expect(stats.maxMana).toBe(57344 + stats.manaBonus)
        expect(stats.castLimit).toBeLessThanOrEqual(DEFAULT_BUDGET.mana)
        expect(stats.groundTicks).toBeGreaterThan(20)
        expect(stats.staffTicks).toBeGreaterThan(14)
        expect(stats.manaRate).toBeGreaterThan(0)
      }
    expect(count).toBeGreaterThan(200)
    expect(count).toBeLessThan(243)
  })

  it('saves only stable IDs and falls back safely for blocked storage, invalid IDs and overweight kits', () => {
    let key = '', data = ''
    writeLoadout({ setItem(k, v) { key = k; data = v } }, { ...robe, mana: 123, health: 1 } as Loadout)
    expect(key).toBe('arcanum.village.loadout.v1')
    expect(JSON.parse(data)).toEqual(robe)
    expect(readLoadout({ getItem: () => data })).toEqual(robe)
    for (const bad of [null, '[', '{}', JSON.stringify(heavy), JSON.stringify({ ...robe, body: 'wizard' })]) {
      expect(readLoadout({ getItem: () => bad })).toEqual(defaultLoadout)
    }
    expect(readLoadout({ getItem: () => { throw new Error() } })).toEqual(defaultLoadout)
  })

  it('rejects overloading atomically, accepts exactly 21 kg, prevents refills by switching', async () => {
    await enter()
    expect(game.equip(heavy)).toBe(false)
    expect(game.notice?.message).toContain('负重')
    expect(game.loadout).toEqual(defaultLoadout)
    expect(game.equip({ ...heavy, shaft: 'ash', core: 'sapphire' })).toBe(true)
    expect(game.stats.weight).toBe(21)
    expect(game.health).toBe(120)
    expect(game.mana).toBe(73728)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    advance(20, run)
    game.dispel()
    const { mana, stamina, loadout } = game
    expect(mana).toBeLessThan(game.stats.maxMana)
    expect(game.equip(robe)).toBe(true)
    expect(game.equip(loadout)).toBe(true)
    expect(game.mana).toBeLessThanOrEqual(mana)
    expect(game.stamina).toBeLessThanOrEqual(stamina)
  })

  it('applies plate speed, impact defense and weight-dependent sprint costs to real movement', async () => {
    await enter()
    advance(30, run)
    expect(game.actor.speed).toBeCloseTo(7.2, 3)
    const cost = game.stats.maxStamina - game.stamina
    advance(38, run)
    expect(game.health).toBe(80)
    advance(310)
    expect(game.health).toBe(100)
    expect(game.stamina).toBe(120)
    game.dispose()
    await enter({ ...defaultLoadout, body: 'plate' })
    advance(30, run)
    expect(game.actor.speed).toBeCloseTo(5.76, 3)
    expect(game.stats.maxStamina - game.stamina).toBeGreaterThan(cost)
    advance(55, run)
    expect(game.health).toBe(88)
    advance(100, run)
    expect(game.health).toBe(88)
  })

  it('walks when exhausted and only resumes sprinting after recovery', () => {
    const hero = new Character(defaultLoadout)
    const actor = spawnTraveller()
    const move = () => {
      actor.position = vec3(0, 0, 6)
      hero.move(actor, run, 0, undefined, [])
    }
    for (let i = 0; i < 500 && hero.stamina; i++) move()
    expect(hero.stamina).toBe(0)
    for (let i = 0; i < 40; i++) move()
    expect(actor.speed).toBeCloseTo(4.25)
    for (let i = 0; i < 100; i++) move()
    expect(actor.speed).toBeCloseTo(7.2)
  })

  it('applies backlash only on a VM trap, prevents casts at zero health, then recovers without restarting', async () => {
    await enter(defaultLoadout, 5)
    for (const hp of [70, 40, 10, 0]) {
      expect(game.cast(false, game.autoAim(0, false))).toBe(true)
      advance(33)
      expect(game.health).toBe(hp)
      expect(game.available).toBe(game.stats.maxMana)
    }
    expect(game.select(0)).toBe(true)
    expect(game.cast(false, game.autoAim(0, false))).toBe(false)
    expect(game.recovering).toBe(true)
    advance(310)
    expect(game.recovering).toBe(false)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
  })
})

describe('equipment in real casts', () => {
  it('extends both targeting modes with a wizard hat and rechecks the landing site on release', async () => {
    await enter()
    const distant = { point: vec3(0, 0, -17) }
    expect(game.cast(false, distant)).toBe(false)
    expect(game.cast(true, distant)).toBe(false)
    expect(game.equip({ ...defaultLoadout, head: 'wizard' })).toBe(true)
    expect(game.cast(false, distant)).toBe(true)
    advance(15)
    expect(game.active[0].aim).toEqual(distant.point)
    game.dispel()
    // The first shot has moved the mage back. Keep testing the exact 23 m
    // boundary, now measured from the actual post-recoil position.
    const { x, z } = game.actor.position
    expect(z).toBeGreaterThan(6)
    expect(game.cast(true, distant, true)).toBe(false)
    expect(game.cast(true, { point: vec3(x, 0, z - 23) }, true)).toBe(true)
    advance(50, { ...still, forward: -1 })
    expect(game.prepared).toHaveLength(0)
    expect(game.reserved).toBe(0)
    expect(game.notice?.message).toContain('太远')
  })

  it('checks raw single-cast limits before discounts, and diameter only for ground placement', async () => {
    await enter({ ...robe, shaft: 'reed' }, 4)
    expect(game.cast(false, game.autoAim(0, false))).toBe(false)
    expect(game.notice?.message).toContain('单次')
    expect(spellError(game.stats, { ...book[4], mana: 18433 }, false)).toContain('单次')
    const stale = { ...game.spell, mana: 1024 }
    expect(game.cast(false, game.autoAim(0, false), false, stale)).toBe(false)
    expect(game.notice?.message).toContain('编译结果')
    expect(game.select(3)).toBe(true)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
    game.dispel()
    expect(game.equip(fast)).toBe(true)
    expect(game.cast(true, game.autoAim(0, true), true)).toBe(false)
    expect(game.notice?.message).toContain('阵径')
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    game.dispel()
    expect(game.select(2)).toBe(true)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
  })

  it('assigns the same diameter to workshop code and source-free SVG, even under a different name', async () => {
    const svg = readFileSync(new URL('../../docs/examples/CelestialOrrery.svg', import.meta.url), 'utf8')
    const built = fromGraph(deserializeSvg(svg))
    const source = fieldSpells[4].source.replace('CelestialOrrery', 'Renamed')
    for (const input of [{ ...workshop, source }, { ...workshop, built, source: '' }]) {
      const custom = (await packBook(client, input))[5]
      expect(custom.radius).toBe(6)
      expect(spellError(derive({ ...defaultLoadout, focus: 'sun' }), custom, true)).toContain('阵径')
    }
  })

  it('shortens only recovery and honors queued casts without changing either release frame', async () => {
    await enter(fast)
    expect(game.stats).toMatchObject({ haste: 27, staffTicks: 24, groundTicks: 35 })
    expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    expect(game.equip(robe)).toBe(false)
    advance(19)
    expect(game.prepared).toHaveLength(0)
    advance(1)
    expect(game.prepared).toHaveLength(1)
    advance(28)
    expect(releases).toEqual([])
    advance(1)
    expect(releases).toEqual([49])
    advance(10)
    expect(game.gesture).toBeUndefined()
    expect(game.equip(robe)).toBe(false)
  })

  it('locks dormant budgets, bills cumulative discounted spend and releases only unspent MP', async () => {
    await enter(robe, 2)
    const budget = Math.ceil(15360 * .82)
    expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
    advance(50)
    expect(game.reserved).toBe(budget)
    expect(game.spent).toBe(0)
    expect(game.equip(defaultLoadout)).toBe(false)
    expect(game.ignite()).toBe(true)
    advance(60)
    expect(game.spent).toBeGreaterThan(0)
    expect(game.reserved + game.spent).toBe(budget)
    expect(game.available).toBe(61440 - budget)
    expect(game.equip(defaultLoadout)).toBe(false)
    game.dispel()
    expect(game.available).toBe(61440 - game.spent)
    expect(game.equip(defaultLoadout)).toBe(true)
  })

  it('does not create or lose a point to rounding when three discounted seals ignite together', async () => {
    await enter({ ...defaultLoadout, body: 'robe' }, 2, 2)
    for (const x of [-4.4, 4.4, 0]) {
      expect(game.cast(true, { point: vec3(x, 0, -.65) }, true)).toBe(true)
      advance(50)
    }
    expect(game.reserved).toBe(3 * 13517)
    const available = game.available
    expect(game.ignite()).toBe(true)
    for (let step = 0; step < 108; step++) {
      game.step()
      expect(game.available).toBe(available)
      expect(game.mana + game.spent).toBe(65536)
    }
    expect(game.journey.complete).toBe(true)
    advance(300)
    expect(game.spent).toBe(3 * 13389)
    expect(game.reserved).toBe(0)
  })

  it('keeps the festival solvable at maximum savings and scores only the MP actually charged', async () => {
    await enter(robe, 4, 5)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    advance(81)
    expect(game.available).toBe(61440 - 2 * charge(32768, 82))
    expect(game.cast(false, game.autoAim(0, false))).toBe(false)
    advance(139)
    expect(game.world.entityCount).toBe(216)
    expect(game.journey.complete).toBe(false)
    expect(game.journey.read(game.frame).label).toContain(game.spent.toLocaleString('en-US'))
    advance(210)
    expect(game.lastCost).toBe(25245)
    expect(game.spent).toBe(50615)
    expect(game.journey.complete).toBe(true)
    expect(game.reserved).toBe(0)
    advance(1200)
    expect(game.mana).toBe(61440)
  }, 15000)
})
