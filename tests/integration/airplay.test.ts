import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { assemble, importCircle } from '../../src/app/program'
import { serialize } from '../../src/circle/serialization'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { ChaseCamera } from '../../src/field/camera'
import { Expedition } from '../../src/field/expedition'
import { packAirplay, packBook, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions } from '../../src/field/journey'
import { siteError } from '../../src/field/motion'
import { Airplay } from '../../src/field/objectives/airplay'
import seal from '../../src/field/spells/SteamSeal.arc?raw'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text), text) }
const index = chapters.findIndex(c => c.id === 'airplay')
let book: Inscription[]
let game: Expedition
beforeAll(async () => {
  const source = seal.replace('SteamSeal', 'SlowSteam').replace('0..4', '0..6').replace('3000', '2000')
  const travel = await packBook(client, { name: 'SlowSteam', source, prefer: true })
  book = await packAirplay(client, travel)
  expect(book[5]).toBe(travel[5])
})
afterEach(() => game?.dispose())
const status = () => game.journey.read(game.frame).airplay!
const step = (n: number) => { for (let i = 0; i < n; i++) game.step() }
async function start(storm = false) {
  const options = fieldOptions(chapters[index])
  expect(options.chambers).toBeUndefined()
  const world = await createFieldWorld(options)
  if (storm) {
    world.setWind?.(vec3(1.52, 0, .47))
    world.setPrecipitation?.(1, 0)
  }
  game = new Expedition(world, index, book, {
    pose: p => vec3(p.x + .61, 1.72, p.z - .53), release() {}, tick() {}, reset() {},
  })
  step(35)
}
const cast = (ground = false, ticks = ground ? 55 : 45) => {
  const aim = game.autoAim(0, ground)
  expect(game.cast(ground, aim)).toBe(true)
  step(ticks)
}

describe('汽坊排险', () => {
  it('builds the two spells through the normal graph format', () => {
    expect(book.map(s => s.title).slice(0, 2)).toEqual(['启扉', '破风'])
    expect(book[5].program?.name).toBe('SlowSteam')
    for (const item of book.slice(0, 2)) expect(importCircle(serialize(item.program!.graph)).name).toBe(item.name)
  })

  it.each(['window', 'wall', 'workshop'])('accumulates steam in the actual room, then vents by %s', async route => {
    await start(route === 'wall')
    const slot = route === 'workshop' ? 5 : 0
    expect(game.select(slot)).toBe(true)
    expect(status()).toMatchObject({ door: true, window: false, sealed: false })
    expect(status().volume).toBeCloseTo(2.96 * 2.56 * 2.4)
    expect(game.frame.air!.length).toBeGreaterThan(1)
    const point = game.autoAim(0, true).point
    expect(point.z).toBeCloseTo(-1.2)
    cast(true)
    expect(game.frame.matter!.heatingJ).toBe(0)
    cast()
    expect(status().sealed).toBe(true)
    expect(siteError(game.actor.position, point, game.stats.reach, game.area)).toBeDefined()
    step(190)
    expect(status().ready).toBe(true)
    expect(game.frame.matter!.heatingJ).toBe(192000)
    expect(status().steamKg).toBeGreaterThan(.04)
    const accumulated = status().steamKg
    if (route === 'wall') expect(game.select(1)).toBe(true)
    cast()
    step(160)
    const result = status()
    expect(result).toMatchObject({ outcome: 'saved', sealed: false, broken: route === 'wall' ? 1 : 0 })
    expect(result.steamKg).toBeLessThan(accumulated)
    expect(result.peakSpeed).toBeGreaterThan(1)
    expect(result.window).toBe(route !== 'wall')
    if (route === 'wall') {
      expect(game.frame.panels!.find(p => p.broken)?.part).toBe('wall')
      expect(game.frame.matter!.breachJ).toBeGreaterThan(0)
    }
    expect(result.peakPa).toBeGreaterThan(450)
    expect(Math.abs(result.gaugePa)).toBeLessThan(100)
    expect(result.score > 700).toBe(route !== 'wall')
    expect(game.health).toBe(100)
    step(30)
    expect(status()).toBe(result)
  })

  it('interacts with a window and door by pointing, and cancels heating if opened early', async () => {
    await start()
    const camera = new ChaseCamera()
    const click = (part: 'window' | 'door') => {
      camera.area = game.area
      camera.update(1 / 60, game.actor.position, game.frame, false, false)
      const panel = game.frame.panels!.find(p => p.part === part)!
      const point = new Vector3().copy(panel.center).project(camera.camera)
      const aim = camera.pick(point.x, point.y, game.actor.position, game.frame, game.journey.landmarks(game.frame), false)
      expect(game.cast(false, aim)).toBe(true)
      step(35)
    }
    cast(true)
    click('door')
    expect(status().sealed).toBe(true)
    click('window')
    expect(status().window).toBe(true)
    step(140)
    expect(status().ready).toBe(false)
    expect(game.frame.matter!.heatingJ).toBeLessThan(192000)
  })

  it('cannot seal a breached wall and restores the building on a new run', async () => {
    await start()
    game.select(1)
    cast()
    expect(status()).toMatchObject({ outcome: 'leak', broken: 1, score: 0 })
    game.dispose()
    await start()
    expect(status()).toMatchObject({ broken: 0, sealed: false, door: true })
  })

  it('needs both real steam and pressure, then sustained ventilation, through the deadline', () => {
    const run = new Airplay()
    const sample = (tick: number, sealed: boolean, gauge: number, grams: number, oxygen = .2) => run.observe({
      tick, bodies: [], effects: [], collisions: [],
      air: [{ center: vec3(0, 1.2, -1.2), half: vec3(1.48, 1.2, 1.28), velocity: vec3(0, 0, 0),
        pressurePa: 101325 + gauge, sealed, steamKg: grams / 1000, oxygen, temperatureC: 22 }],
    }, 1000)
    for (let i = 1; i <= 90; i++) sample(i, true, 800, 0)
    expect(run.progress.ready).toBe(false)
    for (let i = 91; i <= 179; i++) sample(i, true, 800, 80)
    sample(180, false, 800, 80)
    expect(run.progress.streak).toBe(0)
    for (let i = 181; i <= 270; i++) sample(i, true, 800, 80)
    expect(run.progress.ready).toBe(true)
    for (let i = 271; i <= 359; i++) sample(i, false, 50, 70)
    sample(360, false, 50, 70, .17)
    expect(run.progress.streak).toBe(0)
    for (let i = 2311; i <= 2400; i++) sample(i, false, 50, 70)
    expect(run.progress).toMatchObject({ outcome: 'saved', seconds: 0, streak: 90 })
  })
})
