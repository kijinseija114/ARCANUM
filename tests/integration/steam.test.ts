import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { assemble, importCircle } from '../../src/app/program'
import { serialize } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { vec3, type ChamberFrame } from '../../src/contracts'
import { Expedition, type Presentation } from '../../src/field/expedition'
import { packBook, packSteam, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { boiler, Steam } from '../../src/field/objectives/steam'
import pulse from '../../src/field/spells/SteamPulse.arc?raw'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text), text) }
const view: Presentation = {
  pose: p => vec3(p.x + .61, 1.72, p.z - .53),
  release() {}, tick() {}, reset() {},
}
const index = chapters.findIndex(c => c.id === 'steam')
let book: Inscription[]
let game: Expedition
beforeAll(async () => {
  const source = pulse.replace('SteamPulse', 'Gentle').replace('3000', '1500')
  const travel = await packBook(client, { name: 'Gentle', source, prefer: true })
  book = await packSteam(client, travel)
  expect(book[5]).toBe(travel[5])
})
afterEach(() => game?.dispose())
function step(ticks: number) {
  for (let i = 0; i < ticks; i++) game.step()
}
async function start(storm = false) {
  const world = await createFieldWorld(fieldOptions(chapters[index]))
  if (storm) {
    world.setWind?.(vec3(1.52, 0, .47))
    world.setPrecipitation?.(1, 0)
  }
  game = new Expedition(world, index, book, view)
  step(30)
}
const status = () => game.journey.read(game.frame).steam!
const chamber = () => status().chamber!
const cast = (slot: number, ground = false, ticks = ground ? 55 : 45) => {
  expect(game.select(slot)).toBe(true)
  expect(game.cast(ground, game.autoAim(0, ground))).toBe(true)
  step(ticks)
}

describe('蒸汽调压', () => {
  it('assembles both editable kit spells and retains the revised workshop source in slot six', () => {
    expect(freeIndex).toBe(6)
    expect(index).toBeGreaterThan(chapters.findIndex(c => c.id === 'firewatch'))
    expect(book).toHaveLength(6)
    expect(book[0].title).toBe('汽鸣')
    expect(book[1].title).toBe('旋阀')
    expect(book[5].program?.name).toBe('Gentle')
    for (const item of book.slice(0, 2)) expect(importCircle(serialize(item.program!.graph)).name).toBe(item.name)
  })

  it.each([false, true])('uses the regulator to hold the requested pressure through real heat and flow, storm %s', async storm => {
    await start(storm)
    expect(chamber().valve).toBe(.2)
    cast(0, true)
    expect(chamber().valve).toBe(0)
    expect(chamber().steamKg).toBe(0)
    for (let i = 0; i < 3; i++) cast(0)
    step(260)
    const result = status()
    expect(result).toMatchObject({ outcome: 'saved', streak: 240 })
    expect(result.gaugePa).toBeGreaterThanOrEqual(8000)
    expect(result.gaugePa).toBeLessThanOrEqual(12000)
    expect(result.score).toBeGreaterThan(600)
    expect(game.frame.matter!.heatingJ).toBe(3 * 3000 * 16)
    expect(game.frame.matter!.escapedSteamKg).toBeGreaterThan(0)
    expect(game.frame.matter!.condensateKg).toBeGreaterThan(0)
    expect(game.frame.bodies[0].massKg).toBeLessThan(.25)
    expect(chamber().steamKg).toBeGreaterThan(0)
    expect(game.health).toBe(100)
    step(60)
    expect(status()).toBe(result)
  })

  it('closes the valve manually and tops up pressure using the low-power seal', async () => {
    await start()
    cast(1)
    expect(chamber().valve).toBe(0)
    cast(0)
    cast(0)
    cast(1, true, 160)
    step(240)
    expect(status().outcome).toBe('saved')
    expect(game.frame.matter!.heatingJ).toBeLessThan(144000)
    expect(game.health).toBe(100)
  })

  it('can recover from overpressure by starting regulation after the heat pulses', async () => {
    await start()
    cast(1)
    for (let i = 0; i < 4; i++) cast(0)
    expect(status().gaugePa).toBeGreaterThan(12000)
    expect(status().streak).toBe(0)
    cast(0, true)
    step(320)
    expect(status().outcome).toBe('saved')
    expect(chamber().integrity).toBeLessThan(1)
    expect(game.frame.matter!.escapedSteamKg).toBeGreaterThan(0)
  })

  it('can queue the first staff shot at the valve animation and complete the map route', async () => {
    await start()
    cast(0, true, 21)
    for (let i = 0; i < 3; i++) cast(0, false, 55)
    step(260)
    expect(status().outcome).toBe('saved')
    expect(game.frame.matter!.heatingJ).toBe(144000)
  })

  it('uses the edited slot-six pulse budget to do real heating', async () => {
    await start()
    cast(5, true)
    cast(5)
    expect(game.frame.matter!.heatingJ).toBe(1500 * 16)
    expect(status().gaugePa).toBeGreaterThan(0)
    for (let i = 0; i < 5; i++) cast(5)
    step(280)
    expect(status().outcome).toBe('saved')
    expect(game.health).toBe(100)
  })

  it('ruptures after excessive heating with a closed valve and starts a fresh vessel on retry', async () => {
    await start()
    cast(1)
    for (let i = 0; i < 7 && !status().outcome; i++) cast(0)
    expect(status()).toMatchObject({ outcome: 'ruptured', score: 0 })
    expect(chamber().ruptured).toBe(true)
    expect(game.frame.matter!.ruptures).toBe(1)
    game.dispose()
    await start()
    expect(status().outcome).toBeUndefined()
    expect(chamber()).toMatchObject({ steamKg: 0, ruptured: false, valve: .2, integrity: 1 })
    expect(game.spent).toBe(0)
  })

  it('can dilute oxygen while venting without ever holding the delivery pressure', async () => {
    await start()
    cast(1)
    cast(1)
    expect(chamber().valve).toBe(1)
    for (let i = 0; i < 12 && !status().outcome; i++) cast(0)
    expect(status()).toMatchObject({ outcome: 'depleted', score: 0 })
    expect(chamber().oxygen).toBeLessThan(.17)
    expect(chamber().ruptured).toBe(false)
    expect(game.frame.matter!.escapedSteamKg).toBeGreaterThan(0)
  })
})

describe('蒸汽调压的逐帧判定', () => {
  const vessel: ChamberFrame = {
    ...boiler, pressurePa: 111325, valve: 0, steamKg: .06, oxygen: .19, integrity: 1,
    temperatureC: 30, stressPa: 800000, ruptured: false, outflowKgS: 0,
  }
  const sample = (run: Steam, tick: number, dp = 10000, changes?: Partial<ChamberFrame>) =>
    run.observe({ tick, bodies: [], collisions: [], effects: [],
      chambers: [{ ...vessel, pressurePa: 101325 + dp, ...changes }] }, 10000)

  it('measures gauge pressure, resets when leaving the band and includes tick 1800', () => {
    const run = new Steam()
    for (let tick = 1; tick <= 239; tick++) sample(run, tick, tick % 2 ? 8000 : 12000)
    expect(run.progress.streak).toBe(239)
    sample(run, 240, 12001)
    expect(run.progress.streak).toBe(0)
    for (let tick = 1561; tick <= 1800; tick++) sample(run, tick)
    expect(run.progress).toMatchObject({ seconds: 0, outcome: 'saved', score: 850 })
    const timeout = new Steam()
    for (let tick = 1562; tick <= 1800; tick++) sample(timeout, tick)
    expect(timeout.progress).toMatchObject({ seconds: 0, outcome: 'timeout', score: 0 })
  })

  it('prioritises rupture and oxygen failure on the very last step', () => {
    for (const changes of [{ ruptured: true }, { oxygen: .169 }]) {
      const run = new Steam()
      for (let tick = 1; tick < 240; tick++) sample(run, tick)
      sample(run, 240, 10000, changes)
      expect(run.progress).toMatchObject({ outcome: changes.ruptured ? 'ruptured' : 'depleted', score: 0, streak: 0 })
    }
  })
})
