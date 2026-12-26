import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { BUILTINS, HOST_NAMES, vec3, type AirFrame, type WorldFrame } from '../../src/contracts'
import { findOperations, guideGroups } from '../../src/app/referenceIndex'
import { stageSpell } from '../../src/app/stageReading'
import { examples } from '../../src/examples'
import { forms } from '../../src/ide/reference'
import { commonsSites as sites } from '../../src/field/commons'
import { ChaseCamera } from '../../src/field/camera'
import { rites } from '../../src/field/commonsSpells'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { actionText, inspectCommons, nearestStation, stationOrder, stations } from '../../src/field/observations'
import { createFieldWorld } from '../../src/world'

describe('工坊手册与试验场', () => {
  it('按主题可以找到每个操作，且没有重复或遗漏的原型', () => {
    const entries = guideGroups.flatMap(group => group.entries)
    expect(entries).toHaveLength(forms.length + BUILTINS.length)
    expect(new Set(entries.map(e => e.title)).size).toBe(entries.length)
    for (const name of HOST_NAMES) {
      const hit = findOperations(name)[0]
      expect(hit?.name, name).toBe(name)
      expect(hit?.label).not.toBe(name)
      expect(hit?.help).toContain('MP')
    }
  })
  it('能用日常用语或类型搜索，允许中文标点和多个词', () => {
    expect(findOperations('冰能承重吗？').map(e => e.name)).toEqual(expect.arrayContaining(['ice_at', 'ice_load_at', 'ice_stress_at']))
    expect(findOperations('开窗').map(e => e.name)).toContain('set_open')
    expect(findOperations('反冲 Vec3').map(e => e.name)).toContain('set_velocity')
    expect(findOperations('水锤').map(e => e.name)).toContain('surge_at')
    expect(findOperations('不存在的魔法')).toEqual([])
  })
  it('同名自编法术不会继承示例的效果说明', () => {
    const sample = examples[0]
    expect(stageSpell({ name: sample.name, text: sample.source }).title).toBe(sample.title)
    expect(stageSpell({ name: sample.name, text: 'spell CelestialStorm() {}' }).summary).toBeUndefined()
  })
})

describe('环境施法的现场观察', () => {
  const air: AirFrame = { center: sites.wood, half: vec3(.5, .5, .5), velocity: vec3(0, 0, 0),
    oxygen: .21, pressurePa: 100000, temperatureC: 20, steamKg: 0, sealed: false }
  const frame: WorldFrame = { tick: 0, bodies: [], effects: [], collisions: [] }
  it('横屏和竖屏给面板留出空间后，点同一处地面仍命中同一位置', () => {
    const rig = new ChaseCamera()
    const feet = vec3(0, 0, 0)
    for (const [w, h, right, down] of [[667, 375, .21, 0], [320, 568, 0, .06]]) {
      rig.resize(w, h)
      rig.update(1 / 60, feet, frame, false, true)
      const project = () => new Vector3(0, 0, -2).project(rig.camera)
      const original = project()
      const aim = (p: Vector3) => rig.pick(p.x, p.y, feet, frame, [], true).point
      const before = aim(original)
      rig.frameViewport(right, down)
      const offset = project()
      expect((offset.x - original.x) / 2).toBeCloseTo(right, 6)
      expect((original.y - offset.y) / 2).toBeCloseTo(down, 6)
      expect(new Vector3().copy(aim(offset)).distanceTo(before)).toBeLessThan(.0001)
      rig.frameViewport()
      expect(project().distanceTo(original)).toBeLessThan(.000001)
    }
  })
  it('统计屋内分散的热源和烟气，排除屋外与没有空气的格子', () => {
    const cells = [
      { ...air, gasFuelJ: 1000 },
      { ...air, center: vec3(4.5, 1.2, -4.2), pressurePa: 120000, volumeM3: .25, oxygen: .12,
        gasFuelJ: 1500, gasBurnJ: 110, temperatureC: 135, sealed: true },
      { ...air, center: sites.jar, gasFuelJ: 8000, temperatureC: 250, oxygen: .04 },
      { ...air, volumeM3: 0, oxygen: 0 },
    ]
    const room = inspectCommons({ ...frame, air: cells }, 'house')!
    expect(room.headline).toContain('着火')
    expect(Object.fromEntries(room.readings)).toMatchObject({
      '平均气压': '104.0 kPa', '最低氧气占比': '12.0%', '最高气温': '135.0 °C', '烟气可释放的热量': '2.5 kJ',
    })
    expect(inspectCommons({ ...frame, air: cells.slice().reverse() }, 'house')).toEqual(room)
    expect(inspectCommons(frame, 'house')?.readings).toHaveLength(0)
  })
  it('开窗后仍有可燃烟气，只有发生放热时才报告烟气着火', () => {
    const smoke = { ...air, gasFuelJ: 200 }
    expect(inspectCommons({ ...frame, air: [smoke] }, 'house')?.headline).toContain('还有可燃烟气')
    const shut = inspectCommons({ ...frame, air: [{ ...smoke, sealed: true }] }, 'house')!
    expect(shut.headline).toContain('积了')
    expect(shut.note).toContain('可能复燃')
  })
  it('五件物体覆盖全部术式，提示按真实场地门窗、气室和冰层变化', async () => {
    const world = await createFieldWorld(fieldOptions(chapters[freeIndex]))
    try {
      for (let i = 0; i < 120; i++) world.step()
      const frame = world.frame
      expect(stationOrder.flatMap(id => stations[id].actions).sort((a, b) => a - b)).toEqual(rites.map((_, i) => i))
      for (const id of stationOrder) {
        expect(nearestStation(stations[id].point)).toBe(id)
        const result = inspectCommons(frame, id)!
        expect(result.headline).toBeTruthy()
        expect(JSON.stringify(result)).not.toMatch(/Infinity|NaN|undefined/)
        for (const i of stations[id].actions) expect(actionText(frame, i, false).label).toBeTruthy()
      }
      expect(actionText(frame, 8, false)).toEqual({ label: '关门', done: '' })
      expect(actionText(frame, 9, false)).toEqual({ label: '开窗', done: '' })
      expect(actionText(frame, 10, true).done).toBe('感应中')
      expect(inspectCommons(frame, 'house')?.readings.map(([k]) => k)).toContain('平均气压')
      expect(inspectCommons(frame, 'pipe')?.headline).toContain('隔开')
      const [ice, supply] = frame.basins!
      const thawed = { ...ice, cells: ice.cells.map(c => ({ ...c, iceM: 0, oilBurning: true })) }
      expect(inspectCommons({ ...frame, basins: [thawed, supply] }, 'ice')?.headline).toContain('水面')
      const edge = { ...ice, cells: ice.cells.map((c, i) => i ? c : { ...c, iceM: 0, oilBurning: true }) }
      expect(inspectCommons({ ...frame, basins: [edge, supply] }, 'ice')?.headline).toContain('水面')
      const [pot, tube] = frame.vessels!
      const emptySlope = { ...frame, vessels: [{ ...pot, spilledOilKg: .02 }, tube], groundOil: [] }
      expect(inspectCommons(emptySlope, 'pot')?.headline).toContain('已')
      expect(inspectCommons({ ...emptySlope, vessels: [{ ...pot, gasBurnJ: 15 }, tube] }, 'pot')?.headline).toContain('壶里')
    } finally { world.dispose() }
  })
})
