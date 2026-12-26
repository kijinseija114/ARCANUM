import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { assemble, importCircle } from '../../src/app/program'
import { serialize } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { aimProp, Expedition, type Presentation } from '../../src/field/expedition'
import { fireSpell, packBook, packFirewatch, packSalvage, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { Firewatch } from '../../src/field/objectives/firewatch'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text), text) }
const view: Presentation = {
  pose: p => vec3(p.x + .61, 1.72, p.z - .53),
  release() {}, tick() {}, reset() {},
}
const index = chapters.findIndex(chapter => chapter.id === 'firewatch')
let book: Inscription[]
let game: Expedition
beforeAll(async () => {
  const source = fireSpell.source.replace('DrawHeat', 'SmallDraw').replace('min(464,', 'min(232,')
  const travel = await packBook(client, { name: 'SmallDraw', source, prefer: true })
  book = await packFirewatch(client, await packSalvage(client, travel))
  expect(book[5]).toBe(travel[5])
})
async function start(wind = 0) {
  const world = await createFieldWorld(fieldOptions(chapters[index]))
  world.setWind?.(vec3(wind, 0, wind * .31))
  game = new Expedition(world, index, book, view)
}
afterEach(() => game?.dispose())
function step(ticks: number) {
  for (let i = 0; i < ticks; i++) game.step()
}
const status = () => game.journey.read(game.frame).fire!

describe('冰库救火', () => {
  it('assembles the editable spell and lets an altered workshop copy save both crates on its own', async () => {
    expect(freeIndex).toBe(6)
    expect(index).toBeGreaterThan(chapters.findIndex(chapter => chapter.id === 'salvage'))
    expect(book).toHaveLength(6)
    expect(book[0].name).toBe('DrawHeat')
    expect(book[1].name).toBe('Tow')
    expect(book[5].program?.name).toBe('SmallDraw')
    expect(importCircle(serialize(book[0].program!.graph)).name).toBe('DrawHeat')
    await start()
    expect(game.select(5)).toBe(true)
    for (let i = 0; i < 10 && !status().streak; i++) {
      expect(game.cast(false, game.autoAim(0, false))).toBe(true)
      step(40)
    }
    step(120)
    expect(status().outcome).toBe('saved')
    expect(game.health).toBe(100)
  })

  it.each([0, 1.52])('ignites the second box by proximity at wind %f and resets on retry', async wind => {
    await start(wind)
    step(1)
    expect(status().burning).toBe(1)
    while (game.tick < 600 && status().burning < 2) game.step()
    expect(status().burning).toBe(2)
    expect(game.tick).toBeGreaterThan(180)
    expect(game.frame.matter!.ignitions).toBe(2)
    step(1500 - game.tick)
    expect(status()).toMatchObject({ outcome: 'timeout', score: 0, mana: 0 })
    game.dispose()
    await start()
    step(1)
    expect(status()).toMatchObject({ burning: 1, seconds: 25, mana: 0, streak: 0 })
    expect(status().outcome).toBeUndefined()
  })

  it('同一风向下，降雨吸热会延迟邻箱着火，雪的水当量较小', async () => {
    const ignition = async (rain: number, snow: number) => {
      await start(1.52)
      game.world.setPrecipitation!(rain, snow)
      while (game.tick < 900 && status().burning < 2) game.step()
      expect(status().burning).toBe(2)
      const tick = game.tick
      if (rain || snow) expect(game.frame.matter!.precipitationJ).toBeGreaterThan(0)
      return tick
    }
    const dryTick = await ignition(0, 0)
    game.dispose()
    const snowTick = await ignition(0, 1)
    game.dispose()
    const rainTick = await ignition(1, 0)
    expect(dryTick).toBeLessThan(snowTick)
    expect(snowTick).toBeLessThan(rainTick)
  })

  it.each([0, 480, 720])('can recover after %i ticks, even with both boxes burning and the ice melting', async delay => {
    await start()
    step(delay)
    if (delay) {
      expect(status().burning).toBe(2)
      expect(game.cast(true, game.autoAim(0, true))).toBe(true)
      step(50)
    }
    for (let i = 0; i < 5 && !status().streak; i++) {
      expect(game.cast(false, game.autoAim(0, false))).toBe(true)
      step(45)
    }
    step(120)
    expect(status().outcome).toBe('saved')
    expect(game.health).toBe(100)
    if (delay) {
      expect(status().ice).toBe(0)
      expect(game.frame.matter!.transferJ).toBeGreaterThan(2 * 355000)
      expect(status().score).toBeLessThan(650)
    } else {
      expect(status().ice).toBeGreaterThan(.5)
      expect(status().score).toBeGreaterThan(750)
    }
  })

  it('uses Tow from slot 2 to break the chain', async () => {
    await start()
    step(30)
    game.select(1)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    step(600)
    expect(status().burning).toBe(1)
    expect(game.frame.matter!.transferJ).toBe(0)
    const [a, b] = game.frame.bodies.filter(body => body.material === 'Wood')
    expect(a.position.z - b.position.z).toBeGreaterThan(3)
    expect(b.temperatureC).toBeLessThan(200)
    expect(game.health).toBe(100)
  })

  it('fails if a high-energy collision destroys the cargo', async () => {
    await start()
    const { program } = await client.build('spell Push(target: Entity) { mana_limit(1024); apply_impulse(target, vec3(44, 0, 0)); }')
    const push = { ...book[5], program, mana: program!.code.mana }
    step(5)
    expect(game.cast(false, game.autoAim(0, false), false, push)).toBe(true)
    step(45)
    expect(game.frame.matter!.impactJ).toBeGreaterThan(0)
    expect(status()).toMatchObject({ outcome: 'lost', score: 0 })
    expect(status().condition).toBeLessThan(.6)
  })

  it.each([0, 1.52])('moves heat into ice with a ground seal and staff at wind %f', async wind => {
    await start(wind)
    step(45)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
    step(95)
    expect(status().burning).toBe(0)
    expect(status().hottest).toBeGreaterThanOrEqual(200)
    expect(status().ice).toBeLessThan(1)
    expect(game.frame.matter!.transferJ).toBeGreaterThan(0)
    for (let i = 0; i < 5 && !status().streak; i++) {
      expect(game.cast(false, game.autoAim(0, false))).toBe(true)
      step(45)
    }
    step(120)
    const result = status()
    expect(result).toMatchObject({ outcome: 'saved', streak: 120, burning: 0 })
    expect(result.hottest).toBeLessThan(200)
    expect(result.movedJ).toBe(game.frame.matter!.transferJ)
    expect(result.mana).toBeGreaterThan(0)
    expect(result.score).toBeGreaterThan(500)
    expect(game.health).toBe(100)
    step(120)
    expect(status()).toBe(result)
  })

  it('only drains the selected hot body and respects the edited budget in slot six', async () => {
    await start()
    step(5)
    const ice = game.frame.bodies.find(b => b.material === 'Ice')!
    expect(game.cast(false, aimProp(ice))).toBe(true)
    step(45)
    expect(game.frame.matter!.transferJ).toBe(0)
    expect(game.select(5)).toBe(true)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    step(45)
    expect(game.frame.matter!.transferJ).toBe(232 * 256)
    expect(game.select(0)).toBe(true)
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    step(45)
    expect(game.frame.matter!.transferJ).toBe((232 + 464) * 256)
    expect(game.health).toBe(100)
  })

  it('requires both original crates to stay safe on 120 consecutive ticks including the deadline', async () => {
    await start()
    const [a, b] = game.frame.bodies.filter(body => body.material === 'Wood')
      .map(body => ({ ...body, burning: false, temperatureC: 198, integrity: .6 }))
    const run = new Firewatch()
    const sample = (tick: number, changes = {}) => run.observe({
      tick, bodies: [a, { ...b, ...changes }], collisions: [], effects: [],
    }, 1000)
    for (let i = 1; i <= 119; i++) sample(i)
    sample(120, { temperatureC: 200 })
    expect(run.progress.streak).toBe(0)
    sample(121, { burning: true })
    expect(run.progress.streak).toBe(0)
    for (let tick = 1381; tick <= 1500; tick++) sample(tick)
    expect(run.progress).toMatchObject({ seconds: 0, outcome: 'saved', condition: .6 })
    const replacement = new Firewatch()
    replacement.observe({ tick: 1, bodies: [a, { ...b, role: 'summoned' }], collisions: [], effects: [] }, 0)
    expect(replacement.progress.outcome).toBe('lost')
  })

  it('scores actual ice mass, weaker crate and spent MP without crediting imported ice', async () => {
    await start()
    const wood = game.frame.bodies.filter(body => body.material === 'Wood')
    const ice = game.frame.bodies.find(body => body.material === 'Ice')!
    const boxes = wood.map((b, i) => ({ ...b, temperatureC: 198, burning: false, integrity: i ? .9 : .8 }))
    const run = new Firewatch()
    const bodies = [...boxes, { ...ice, massKg: 1, meltFraction: .25 },
      { ...ice, massKg: .5, meltFraction: .5, role: 'debris' as const },
      { ...ice, massKg: 1, role: 'summoned' as const }, { ...ice, massKg: .5, role: 'debris' as const, castId: 7 }]
    for (let tick = 1; tick <= 120; tick++) run.observe({ tick, bodies, collisions: [], effects: [] }, 3000)
    expect(run.progress).toMatchObject({ outcome: 'saved', ice: .5, condition: .8, score: 650 })
  })
})
