import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type SceneBody } from '../../src/contracts'
import { ChaseCamera } from '../../src/field/camera'
import { aimProp, Expedition } from '../../src/field/expedition'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { Salvage } from '../../src/field/objectives/salvage'
import { createFieldWorld } from '../../src/world'

describe('旅途碎片', () => {
  it.each([true, false])('respects ownership in camera, automatic aim and actual spell release, conjured %s', async conjured => {
    const site = vec3(0, .85, 1.2)
    const world = await createFieldWorld({
      obstacles: [],
      props: [
        { role: 'test', shape: 'Cube', position: vec3(2, .42, -4) },
        ...(conjured ? [] : [{ role: 'test' as const, shape: 'Cube' as const, material: 'Glass' as const, position: site }]),
      ],
    })
    const source = 'spell Warm(target: Entity) { mana_limit(1024); heat(target, 500); }'
    const { program } = assemble(compile(source))
    const game = new Expedition(world, freeIndex, [
      { name: 'Warm', title: 'Warm', program, mana: program!.code.mana, tint: '#ffffff', radius: 1, summary: '' },
    ], { pose: () => vec3(0, 1.6, 6), release() {}, tick() {}, reset() {} })
    try {
      const host = world.openCast({ id: 90, caster: () => game.actor.position, origin: site, aim: site, ground: true })
      const glass = conjured ? host.call('summon', ['Glass', site]) as EntityHandle : game.frame.bodies[1].handle
      host.call('set_velocity', [glass, vec3(0, -30, 0)])
      for (let i = 0; i < 5; i++) game.step()
      const piece = game.frame.bodies.find(b => b.role === 'debris')!
      expect(piece.fragment).toBe(true)
      expect(piece.castId).toBe(conjured ? 90 : undefined)
      const shared = game.frame.bodies[0]
      const rig = new ChaseCamera()
      rig.update(1 / 60, game.actor.position, game.frame, false, false)
      const at = new Vector3().copy(piece.position).project(rig.camera)
      const pointer = rig.pick(at.x, at.y, game.actor.position, game.frame, [], false)
      expect(pointer.propId).toBe(conjured ? undefined : piece.handle.id)
      const automatic = game.autoAim(0, false)
      if (conjured) expect(automatic.propId).toBe(shared.handle.id)
      else expect(game.frame.bodies.find(b => b.handle.id === automatic.propId)?.fragment).toBe(true)
      // Revalidate an explicit target at release even if the pointer is stale.
      expect(game.cast(false, aimProp(piece))).toBe(true)
      for (let i = 0; i < 25; i++) game.step()
      const heated = game.frame.bodies.find(b => b.handle.id === (conjured ? shared : piece).handle.id)!
      expect(heated.temperatureC).toBeGreaterThan(22)
      expect(game.health).toBe(100)
    } finally { game.dispose() }
  })

  it('drops an almost-complete delivery if the original handle now points to a fragment', async () => {
    const chapter = chapters.find(c => c.id === 'salvage')!
    const world = await createFieldWorld(fieldOptions(chapter))
    const [box, stone, second, last] = world.frame.bodies
    world.dispose()
    const dock = (b: SceneBody) => ({ ...b, position: vec3(0, b.size, 1.5) })
    const piece = (b: SceneBody) => dock({ ...b, fragment: true, massKg: b.massKg! / 8, size: b.size / 2 })
    const run = new Salvage()
    let tick = 0
    const frame = (...bodies: SceneBody[]) => ({ tick: ++tick, bodies, effects: [], collisions: [] })
    for (let i = 0; i < 29; i++) run.observe(frame(dock(box)), 0)
    const broken = frame(piece(box), { ...piece(box), role: 'debris' })
    expect(run.observe(broken, 0)).toContain('碎片不能入库')
    expect(run.landmarks(broken).some(m => m.kind === 'cargo')).toBe(false)
    expect(run.progress).toMatchObject({ count: 0, kg: 0, broken: 1, settling: false, finished: false })
    for (let i = 0; i < 30; i++) run.observe(frame(piece(box), dock(stone), dock(second)), 0)
    expect(run.progress).toMatchObject({ count: 2, kg: 2.4, broken: 1, finished: false })
    // Already delivered cargo keeps its credit even if broken afterwards.
    for (let i = 0; i < 30; i++) run.observe(frame(piece(box), piece(stone), dock(last)), 0)
    expect(run.progress).toMatchObject({ count: 3, kg: 3.8, broken: 1, finished: true })
  })
})
