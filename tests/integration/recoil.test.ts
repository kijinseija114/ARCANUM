import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle } from '../../src/contracts'
import { TICKS_PER_MINUTE, VillageClock, type WeatherOdds } from '../../src/field/calendar'
import { defaultLoadout } from '../../src/field/equipment'
import { Expedition, type Presentation } from '../../src/field/expedition'
import { freeIndex } from '../../src/field/journey'
import { pushTraveller, spawnTraveller, STEP, still, terrain, walk } from '../../src/field/motion'
import { fieldSpells } from '../../src/field/spells'
import { createFieldWorld } from '../../src/world'

const view: Presentation = {
  pose: p => vec3(p.x, (p.y ?? 0) + 1.72, p.z - .53),
  release() {}, tick() {}, reset() {},
}
const yard = terrain([])
let game: Expedition
afterEach(() => game?.dispose())

async function enter() {
  const world = await createFieldWorld({ props: [], obstacles: [] })
  game = new Expedition(world, freeIndex, [], view, 0, defaultLoadout, yard)
}

function cast(id: number, ground = false) {
  const origin = vec3(0, 1, 4)
  const host = game.world.openCast({ id, origin, ground, caster: () => game.actor.position, aim: vec3(0, 1, 0) })
  const stone = host.call('summon', ['Stone', origin]) as EntityHandle
  host.call('set_velocity', [stone, vec3(0, 0, -40)])
  return host
}

describe('角色与施法反冲', () => {
  it.each([false, true])('手册重弹通过编译和远征 VM 实际发射，地阵 = %s', async ground => {
    const source = readFileSync(new URL('../../docs/RECOIL.md', import.meta.url), 'utf8').split('```arc')[1].split('```')[0]
    const { program, diagnostics } = assemble(compile(source))
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const spell = { ...fieldSpells[0], source, program, name: program!.name, mana: program!.code.mana }
    await enter()
    expect(game.cast(ground, { point: vec3(0, 0, 0) }, false, spell)).toBe(true)
    for (let i = 0; i < 120; i++) game.step()
    const record = game.frame.magic!.physics!
    expect(record[ground ? 'support' : 'recoil'].z).toBeCloseTo(56)
    expect(record.workJ).toBeCloseTo(1120)
    if (ground) expect(game.actor.position.z).toBe(6)
    else expect(game.actor.position.z).toBeGreaterThan(6.09)
    expect(game.active).toHaveLength(0)
    expect(game.world.entityCount).toBe(0)
  })

  it('同一发石弹由施法者或地面接收反冲，换装后的质量实时生效', async () => {
    await enter()
    const anchored = cast(1, true)
    game.step()
    expect(game.actor.position).toEqual(vec3(0, 0, 6))
    expect(anchored.magic?.physics?.support.z).toBeCloseTo(56)
    anchored.clearCast()

    expect(game.equip({ ...defaultLoadout, body: 'plate' })).toBe(true)
    const host = cast(2)
    game.step()
    expect(host.magic?.physics?.recoil.z).toBeCloseTo(56)
    expect(game.actor.moveZ).toBeCloseTo(56 / (65 + game.stats.weight), 7)
    expect(game.actor.position.z).toBeGreaterThan(6)
    host.clearCast()
    for (let i = 0; i < 60; i++) game.step()
    expect(game.actor.speed).toBeCloseTo(0, 8)
    expect(game.actor.position.z - 6).toBeGreaterThan(.06)
  })

  it('可见的受力提示保留实际单位，两个反向冲量同一步相消', async () => {
    await enter()
    cast(1)
    game.step()
    expect(game.notice?.message).toContain('56.0 N·s')
    const actor = spawnTraveller()
    pushTraveller(actor, vec3(700, 210, -50), 70)
    pushTraveller(actor, vec3(-700, -210, 50), 70)
    walk(actor, still, 0, undefined, [], undefined, yard)
    expect(actor.position).toEqual(vec3(0, 0, 6))
    expect(actor.speed).toBe(0)
  })

  it('同一步的第二次冲击波读取已获得的速度，两次增能合计与角色动能一致', async () => {
    await enter()
    const origin = vec3(1, .14, 6)
    const host = game.world.openCast({ id: 1, origin, ground: true, caster: () => game.actor.position, aim: origin })
    for (let i = 0; i < 2; i++) {
      const ball = host.call('summon', ['Light', origin]) as EntityHandle
      host.call('charge', [ball, 64n])
      host.call('set_velocity', [ball, vec3(0, -1, 0)])
    }
    game.step()
    expect(game.frame.magic?.explosions).toBe(2)
    const { x, y, z } = game.actor.drift!
    expect(x).toBeLessThan(0)
    expect(.5 * (65 + game.stats.weight) * (x*x + y*y + z*z)).toBeCloseTo(host.magic!.physics!.pressureJ, 6)
  })

  it('离地后按重力抛落，落地前不能靠行走改变水平动量', () => {
    const actor = spawnTraveller(0, 0)
    pushTraveller(actor, vec3(70, 210, 0), 70)
    for (let i = 1; i <= 36; i++) {
      walk(actor, { ...still, right: -1 }, 0, undefined, [], undefined, yard)
      const t = i * STEP
      expect(actor.position.y).toBeCloseTo(3 * t - 9.81 * t * t / 2, 8)
      expect(actor.position.x).toBeCloseTo(t, 8)
    }
    walk(actor, still, 0, undefined, [], undefined, yard)
    expect(actor.position.y).toBe(0)
  })

  it('大冲量不会穿过旋转薄墙，保留沿墙滑动，头顶碰到屋梁后回落', () => {
    const actor = spawnTraveller(0, 0)
    const area = terrain([{ x: 1, z: 0, halfX: .03, halfZ: 10, height: 4, yaw: Math.PI / 4 }],
      undefined, [{ x: 0, z: 0, halfX: 10, halfZ: 10, base: 2.1, height: 3 }])
    pushTraveller(actor, vec3(2800, 1400, 0), 70)
    for (let i = 0; i < 3; i++) {
      walk(actor, still, 0, undefined, [], undefined, area)
      const { x, y, z } = actor.position
      expect((1 - x + z) / Math.SQRT2).toBeGreaterThanOrEqual(.35 - 1e-8)
      expect(y).toBeLessThanOrEqual(.2 + 1e-8)
    }
    expect(actor.position.z).toBeGreaterThan(.4)
    expect(actor.position.y).toBeLessThan(.2)
  })
})

describe('历法与风场', () => {
  it('雨天风向与雨丝一致，时段过渡按模拟时间连续变化', async () => {
    await enter()
    const clock = new VillageClock(60 * TICKS_PER_MINUTE, 4)
    const rain = { clear: 0, cloudy: 0, rain: 100, fog: 0, snow: 0 }
    const weather: WeatherOdds = { spring: rain, summer: rain, autumn: rain, winter: rain }
    clock.climate = weather
    const wind = clock.read().wind
    expect(wind).toEqual(vec3(1.52, 0, .47))
    game.world.setWind!(wind)
    const host = cast(1)
    expect(host.call('wind_velocity', [])).toEqual(wind)
    for (let i = 0; i < 8; i++) game.step()
    expect(game.frame.bodies[0].position.x).toBeGreaterThan(0)

    const start = Date.UTC(2024, 2, 1) / 60000 * TICKS_PER_MINUTE - 1
    const changing = new VillageClock(start, 4)
    const before = changing.read().wind
    changing.advance(2)
    const after = changing.read().wind
    expect(before).not.toEqual(after)
    expect(Math.hypot(before.x - after.x, before.z - after.z)).toBeLessThan(.02)
  })
})
