import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { assemble, fromGraph } from '../../src/app/program'
import { deserializeSvg } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { vec3, type Vec3 } from '../../src/contracts'
import { CAPACITY, Expedition, type Presentation } from '../../src/field/expedition'
import { packBook, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions, freeIndex, readMedals, writeMedals } from '../../src/field/journey'
import { EDGE, horizontal, occupied, sight, siteError, spawnTraveller, still, walk, type WalkInput } from '../../src/field/motion'
import { fieldSpells } from '../../src/field/spells'
import { houses } from '../../src/field/village/map'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text)) }
const workshop = { name: 'MySpell', source: fieldSpells[0].source.replace('Starflare', 'MySpell'), prefer: true }
const forwards = { right: 0, forward: 1, run: true }
const right = { right: 1, forward: 0, run: false }
let game: Expedition
let book: Inscription[]
let releases: { origin: Vec3; aim: Vec3; ground: boolean }[]
const view: Presentation = {
  pose: p => vec3(p.x + .61, 1.72, p.z - .53),
  release(origin, aim, ground) { releases.push({ origin, aim, ground }) },
  tick() {}, reset() {},
}
beforeAll(async () => { book = await packBook(client, workshop) })
afterEach(() => game?.dispose())
async function enter(index: number, slot?: number, loadout = book) {
  releases = []
  game = new Expedition(await createFieldWorld(fieldOptions(chapters[index])), index, loadout, view, slot)
}
const example = (file: string) => readFileSync(new URL('../../docs/examples/' + file, import.meta.url), 'utf8')
const diagram = (name: string) => fromGraph(deserializeSvg(example(name + '.svg')))
function advance(n: number, input: WalkInput = still, yaw = 0) {
  for (let i = 0; i < n; i++) game.step(input, yaw)
}
function trigger(ground = false) {
  expect(game.cast(ground, game.autoAim(0, ground))).toBe(true)
}

describe('third-person movement', () => {
  it('keeps diagonal speed bounded, uses camera-relative input and stops at the map limits', () => {
    const actor = spawnTraveller()
    for (let i = 0; i < 40; i++) walk(actor, { ...forwards, right: 1 }, Math.PI / 4, undefined, [])
    expect(actor.speed).toBeCloseTo(7.2, 3)
    expect(actor.position.x).toBeCloseTo(0, 6)
    for (let i = 0; i < 400; i++) walk(actor, forwards, 0, undefined, [])
    expect(actor.position.z).toBe(-EDGE)
    expect(actor.speed).toBeCloseTo(0, 9)
  })

  it('slides along rotated walls and rejects out-of-reach, occupied and occluded ground', () => {
    const actor = spawnTraveller(0, 0)
    for (let i = 0; i < 170; i++) {
      walk(actor, right, 0, undefined, [])
      expect(occupied(actor.position.x, actor.position.z, .318)).toBe(false)
    }
    expect(actor.position.x).toBeLessThan(10)
    const p = vec3(0, 0, 0)
    const h = houses[0]
    expect(siteError(p, vec3(20, 0, 0))).toContain('远')
    expect(siteError(p, vec3(h.x, 0, h.z))).toContain('障碍')
    expect(siteError(p, vec3(-15, 0, -1))).toContain('遮住')
    expect(sight(vec3(0, 10, 0), vec3(-15, 10, -1))).toBe(1)
  })
})

describe('village trials with actual compiled spells and physical contacts', () => {
  it('runs the travel guide example as a moving light and a fixed seal', async () => {
    const guide = readFileSync(new URL('../../docs/FIELD.md', import.meta.url), 'utf8')
    const source = guide.split('```arc')[1].split('```')[0].trim()
    expect(example('LittleGuide.arc').trim().replaceAll('\r\n', '\n')).toBe(source.replaceAll('\r\n', '\n'))
    const { program, diagnostics } = assemble(compile(source))
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(program?.name).toBe('LittleGuide')
    const saved = diagram('LittleGuide')
    expect(saved.listing).toEqual(program!.listing)
    const custom = { ...book[5], program, name: program!.name, mana: program!.code.mana }
    await enter(freeIndex)
    expect(game.cast(false, game.autoAim(0, false), false, custom)).toBe(true)
    advance(65, right)
    const light = () => game.frame.bodies.find(b => b.role === 'summoned')!.position
    expect(horizontal(light(), game.actor.position)).toBeLessThan(.65)
    expect(light().y).toBeGreaterThan(2.3)
    game.dispel()
    const site = { ...game.actor.position }
    expect(game.cast(true, { point: site }, false, { ...custom, program: saved })).toBe(true)
    advance(85, { ...right, right: -1 })
    expect(horizontal(light(), site)).toBeLessThan(.05)
    expect(horizontal(light(), game.actor.position)).toBeGreaterThan(3)
    advance(200)
    expect(game.active).toHaveLength(0)
    expect(game.lastCost).toBeLessThan(custom.mana)
  })

  it('plays the exported orrery SVG in the workshop slot without loading its source', async () => {
    const saved = diagram('CelestialOrrery')
    expect(saved.listing).toEqual(book[4].program!.listing)
    const custom = { ...book[5], program: saved, name: saved.name, mana: saved.code.mana }
    await enter(5, 5, [...book.slice(0, 5), custom])
    expect(game.spell).toBe(custom)
    trigger(true)
    trigger()
    advance(215)
    expect(game.frame.bodies.filter(b => b.role === 'summoned')).toHaveLength(216)
    advance(215)
    expect(game.journey.complete).toBe(true)
    expect(game.spent).toBe(61725)
    expect(game.reserved).toBe(0)
  }, 15000)

  it('lets a renamed workshop spell light all three lamps, releasing from the moving tip', async () => {
    await enter(0, 5)
    expect(game.spell.program?.name).toBe('MySpell')
    trigger()
    advance(13, right)
    expect(releases).toHaveLength(0)
    advance(1, right)
    expect(releases[0].origin.x).toBeCloseTo(game.actor.position.x + .61)
    expect(releases[0].origin.y).toBe(1.72)
    advance(55)
    expect(game.journey.read(game.frame).label).toBe('1 / 3')
    for (let i = 0; i < 2; i++) { trigger(); advance(70) }
    expect(game.journey.complete).toBe(true)
    expect(game.spent).toBeGreaterThan(900)
  })

  it('rejects a stationary hit, then accepts both moving wand hits', async () => {
    await enter(1)
    trigger(); advance(60)
    expect(game.journey.read(game.frame).label).toBe('0 / 2')
    expect(game.notice?.message).toContain('移动')
    trigger(); advance(27, right); advance(43)
    trigger(); advance(27, { ...right, right: -1 }); advance(43)
    expect(game.journey.complete).toBe(true)
  })

  it('keeps both ground casts fixed while walking and checks a sustained overlap', async () => {
    await enter(2)
    expect(game.cast(true, { point: vec3(21, 0, -16) })).toBe(false)
    trigger(true)
    advance(25, right)
    const seal = game.seals[0]
    expect(seal.origin).toEqual(vec3(-4.4, .12, -.65))
    expect(seal.svg).toContain('<svg')
    expect(seal.positions.length).toBeGreaterThan(5)
    advance(30, forwards)
    expect(game.seals[0].origin).toEqual(seal.origin)
    trigger(true)
    advance(60)
    expect(game.journey.complete).toBe(false)
    expect(game.seals[1].origin.x).toBe(4.4)
    advance(60)
    expect(game.journey.complete).toBe(true)
    game.dispel()
    advance(1)
    expect(game.seals).toEqual([])
    expect(game.world.entityCount).toBe(0)
    expect(game.reserved).toBe(0)
    expect(game.journey.read(game.frame).value).toBe(1)
  })

  it('requires stars at the gates and permits a sprint through all three with one ward', async () => {
    await enter(3)
    advance(58, forwards)
    expect(game.journey.read(game.frame).value).toBe(0)
    trigger()
    advance(23)
    expect(game.journey.read(game.frame).label).toBe('1 / 3')
    for (let i = 0; i < 180 && !game.journey.complete; i++) {
      const goal = game.journey.landmarks(game.frame).find(m => m.primary)!.position
      const at = game.actor.position
      const d = Math.max(.1, horizontal(at, goal))
      game.step({ forward: (at.z - goal.z) / d, right: (goal.x - at.x) / d, run: true })
    }
    expect(game.journey.complete).toBe(true)
    expect(game.active).toHaveLength(1)
  })

  it('holds two real programs without advancing either VM and ignites both at a distance', async () => {
    await enter(2)
    for (let i = 0; i < 2; i++) {
      expect(game.cast(true, game.autoAim(0, true), true)).toBe(true)
      advance(50)
    }
    const seals = game.seals
    expect(seals.map(s => s.origin.x)).toEqual([-4.4, 4.4])
    expect(game.available).toBe(CAPACITY - 30720)
    game.select(0)
    advance(84, forwards, Math.PI)
    advance(620)
    expect(game.actor.position.z).toBeGreaterThan(13)
    expect(game.seals.map(s => s.origin)).toEqual(seals.map(s => s.origin))
    expect(game.seals.every(s => s.energy === 0 && s.active.length === 0)).toBe(true)
    expect(game.spent).toBe(0)
    expect(game.mana).toBe(CAPACITY)
    expect(game.active).toHaveLength(0)
    expect(game.journey.complete).toBe(false)
    expect(releases).toEqual([])
    expect(game.ignite()).toBe(true)
    advance(1)
    expect(releases.map(c => c.origin)).toEqual(seals.map(s => s.origin))
    expect(game.active).toHaveLength(2)
    expect(game.prepared).toHaveLength(0)
    // Each flower waits 1..5 ticks for its five rows of six stars.
    expect(game.world.entityCount).toBe(0)
    for (let row = 1; row <= 5; row++) {
      advance(1)
      expect(game.world.entityCount).toBe(row * 12)
      for (const seal of seals) {
        expect(game.frame.bodies.filter(b => b.castId === seal.id)).toHaveLength(row * 6)
      }
    }
    expect(game.available).toBe(CAPACITY - 30720)
    advance(75)
    expect(game.journey.complete).toBe(true)
  })

  it('counts dormant seals toward both limits, and clearing them restores unspent mana', async () => {
    await enter(freeIndex, 0)
    for (let i = 0; i < 3; i++) {
      expect(game.cast(true, { point: vec3(i,0,3) }, true)).toBe(true)
      advance(52)
    }
    expect(game.prepared).toHaveLength(3)
    expect(game.cast(true, game.autoAim(0, true))).toBe(false)
    expect(game.reserved).toBe(3072)
    game.dispel()
    expect(game.available).toBe(CAPACITY)
    expect(game.ignite()).toBe(false)
    expect(game.seals).toHaveLength(0)
    game.select(4)
    for (let i = 0; i < 2; i++) {
      expect(game.cast(true, { point: vec3(i,0,3) }, true)).toBe(true)
      advance(50)
    }
    expect(game.available).toBe(0)
    expect(game.cast(false, game.autoAim(0, false))).toBe(false)
    expect(game.spent).toBe(0)
    game.dispel()
    expect(game.available).toBe(CAPACITY)
  })

  it('observes a real celestial peak, actual cost, and recovery', async () => {
    await enter(4)
    trigger(true)
    advance(30)
    expect(game.available).toBe(CAPACITY - game.spell.mana)
    expect(game.mana + game.spent).toBe(CAPACITY)
    expect(game.journey.complete).toBe(false)
    advance(175)
    expect(game.world.entityCount).toBeGreaterThanOrEqual(90)
    advance(160)
    expect(game.journey.complete).toBe(true)
    expect(game.lastCost).toBe(30774)
    expect(game.active).toHaveLength(0)
    expect(game.mana).toBeLessThan(CAPACITY)
    advance(570)
    expect(game.available).toBe(CAPACITY)
  })

  it('buffers the second gesture and counts only the two overlapping casts at the paired marks', async () => {
    await enter(5)
    trigger(true)
    advance(3)
    trigger()
    advance(65)
    expect(game.available).toBe(0)
    expect(releases).toHaveLength(2)
    expect(releases[0]).toMatchObject({ ground: true, origin: { x: -3.35, z: -2.85 } })
    expect(releases[1]).toMatchObject({ ground: false, aim: { x: 3.35, z: -2.85 } })
    advance(155)
    expect(game.world.entityCount).toBe(216)
    expect(game.journey.complete).toBe(false)
    expect(game.journey.read(game.frame).label).toContain('50,000 MP')
    advance(210)
    expect(game.journey.complete).toBe(true)
    // A nearby obstacle forces some stars to accelerate again after contact.
    expect(game.spent).toBe(61725)
    expect(game.active).toHaveLength(0)
  }, 15000)

  it('does not count two fixed ground spells as a wand-and-ground combination', async () => {
    await enter(5)
    trigger(true)
    game.cast(true, { point: vec3(3.35, 0, -2.85) })
    advance(213)
    expect(game.world.entityCount).toBe(216)
    advance(220)
    expect(game.spent).toBe(61727)
    expect(game.journey.complete).toBe(false)
  }, 15000)

  it('reserves both simultaneous budgets, protects the shared pool, and refunds unused capacity', async () => {
    await enter(freeIndex, 4)
    trigger(true); advance(48)
    trigger(); advance(33)
    expect(game.available).toBe(0)
    expect(game.cast(true, game.autoAim(0, true))).toBe(false)
    expect(game.notice?.message).toContain('法力')
    expect(game.spent).toBeGreaterThan(0)
    game.dispel()
    expect(game.available).toBe(CAPACITY - game.spent)
    advance(1)
    expect(game.frame.bodies.filter(b => b.role === 'summoned')).toHaveLength(0)
  })

  it('isolates invalid workshop code and respects ready-to-run graph programs', async () => {
    const invalid = await packBook(client, { ...workshop, source: 'spell broken(' })
    expect(invalid.filter(s => s.program)).toHaveLength(5)
    expect(invalid[5].error).toBeTruthy()
    const graph = await packBook(client, { ...workshop, source: '', built: book[5].program })
    expect(graph[5].program).toBe(book[5].program)
  })

  it('stores only completed challenge ids and tolerates old or unexpected entries', () => {
    let text = '["lantern","unknown","free",null]'
    expect(readMedals({ getItem: () => text })).toEqual([true, false, false, false, false, false])
    writeMedals({ setItem: (_, value) => { text = value } }, [false, true, false, false, true, false, true])
    expect(text).toBe('["wind","eclipse"]')
  })
})
