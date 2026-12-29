import { describe, expect, it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3, type SceneBody } from '../../src/contracts'
import { aimProp, Expedition, type Presentation } from '../../src/field/expedition'
import { packBook, packSalvage } from '../../src/field/grimoire'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { Salvage } from '../../src/field/objectives/salvage'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text)) }
const view: Presentation = {
  pose: p => vec3(p.x + .61, 1.72, p.z - .53),
  release() {}, tick() {}, reset() {},
}
const index = chapters.findIndex(chapter => chapter.id === 'salvage')
const field = () => createFieldWorld(fieldOptions(chapters[index]))

describe('广场抢运', () => {
  it.each([0, 1.52])('runs the two Tow modes against Rapier, wind %f', async wind => {
    const book = await packBook(client, { name: 'draft', source: 'spell A() { mana_limit(100); }', prefer: false })
    const challenge = await packSalvage(client, book)
    expect(challenge[0].title).toBe('牵星')
    expect(book[0].title).toBe('星芒')
    expect(challenge[5]).toBe(book[5])
    expect(freeIndex).toBe(6)
    const world = await field()
    world.setWind?.(vec3(wind, 0, wind * .31))
    const game = new Expedition(world, index, challenge, view)
    const progress = () => game.journey.read(game.frame).salvage!
    const cast = (ground: boolean, ticks: number) => {
      expect(game.cast(ground, game.autoAim(0, ground))).toBe(true)
      for (let i = 0; i < ticks; i++) game.step()
    }
    try {
      cast(true, 50)
      cast(false, 100)
      expect(progress().kg).toBe(1)
      cast(false, 100)
      cast(false, 225)
      // Move onto the dock, refresh the brake and pull the last stone in.
      for (let j = 0; j < 34; j++) game.step({ right: 0, forward: 1, run: true })
      cast(true, 50)
      cast(false, 225)
      expect(game.health).toBe(100)
      expect(progress()).toMatchObject({ count: 4, finished: true, kg: 4.8 })
      expect(progress().score).toBeGreaterThan(480)
      expect(progress().mana).toBeGreaterThan(0)
      expect(game.frame.bodies.every(b => b.role === 'test')).toBe(true)
    } finally { game.dispose() }
  })

  // The brake samples every six ticks. Each offset is a normal release,
  // including the one that used to leave a corner outside the ring.
  it.each([48, 49, 50, 51, 52, 53])('多云逆风下布阵后第 %i 步牵引，左右木箱作首件都能入库', async delay => {
    const book = await packSalvage(client, await packBook(client, { name: 'Empty', source: '', prefer: false }))
    for (const side of [-1, 1]) {
      const world = await field()
      world.setWind?.(vec3(-.35, 0, -1.08))
      const game = new Expedition(world, index, book, view)
      try {
        for (let i = 0; i < 10; i++) game.step()
        expect(game.cast(true, game.autoAim(0, true))).toBe(true)
        for (let i = 0; i < delay; i++) game.step()
        const crate = game.frame.bodies.find(b => b.shape === 'Cube' && b.position.x * side > 0)!
        expect(game.cast(false, aimProp(crate))).toBe(true)
        for (let i = 0; i < 100; i++) game.step()
        expect(game.journey.read(game.frame).salvage).toMatchObject({ count: 1, kg: 1 })
      } finally { game.dispose() }
    }
  })

  it('scores each original cargo once after 30 consecutive safe ticks, including tick 3600', async () => {
    const world = await field()
    const [first, stone] = world.frame.bodies
    world.dispose()
    const run = new Salvage()
    let tick = 0
    const docked = (body: SceneBody) => ({ ...body, position: vec3(0, body.size, 1.5) })
    const step = (body: SceneBody) => run.observe({
      tick: ++tick, bodies: [body], collisions: [], effects: [],
    }, 120)
    for (let i = 0; i < 30; i++) step({ ...docked(first), role: 'summoned' })
    expect(run.progress.kg).toBe(0)
    for (const invalid of [
      { position: vec3(0, 2, 1.5) },
      { position: vec3(2.5, first.size, 1.5) },
      { velocity: vec3(0, 0, .61) },
    ]) {
      for (let i = 0; i < 29; i++) step(docked(first))
      step({ ...docked(first), ...invalid })
      expect(run.progress.kg).toBe(0)
    }
    for (let i = 0; i < 60; i++) step(docked(first))
    expect(run.progress.kg).toBe(1)
    tick = 3570
    for (let i = 0; i < 30; i++) step(docked(stone))
    expect(run.progress).toMatchObject({ count: 2, kg: 2.4, finished: true, seconds: 0 })
    const ended = run.progress
    for (let i = 0; i < 30; i++) step({ ...docked(stone), handle: { ...stone.handle, id: 9 } })
    expect(run.progress).toBe(ended)
  })

  it('rewards low speed and mana economy independently of spell identity', async () => {
    const world = await field()
    const [body] = world.frame.bodies
    world.dispose()
    const score = (speed: number, mana: number) => {
      const cargo = { ...body, position: vec3(0, body.size, 1.5), velocity: vec3(speed, 0, 0) }
      const run = new Salvage()
      for (let tick = 1; tick <= 30; tick++) {
        run.observe({ tick, bodies: [cargo], collisions: [], effects: [] }, mana)
      }
      return run.progress.score
    }
    expect(score(0, 50)).toBeGreaterThan(score(.5, 50))
    expect(score(.4, 50)).toBeGreaterThan(score(.4, 500))
  })
})
