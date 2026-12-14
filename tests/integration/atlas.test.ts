import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { ATLAS_KEY, crossing, exits, readExplored, regionIds, route, saveExplored, type RegionId } from '../../src/field/atlas/routes'
import { ChaseCamera } from '../../src/field/camera'
import { chances, TICKS_PER_MINUTE, VillageClock } from '../../src/field/calendar'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { occupied, sight, siteError, spawnTraveller, walk } from '../../src/field/motion'
import { loadRegion } from '../../src/field/regions'
import { Masonry } from '../../src/field/village/geometry'
import { createFieldWorld } from '../../src/world'

describe('世界地图与地区', () => {
  it('只接受有效区名，兼容损坏和受限存档，合并其他页面的发现', () => {
    const memory = new Map<string, string>()
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, item: string) => memory.set(key, item),
    }
    for (const bad of ['null', '{', '{}', '["bogus",null,{},1]']) {
      memory.set(ATLAS_KEY, bad)
      expect([...readExplored(storage)]).toEqual(['village'])
    }
    expect([...readExplored({ getItem: () => { throw Error('disabled') } })]).toEqual(['village'])
    const found = readExplored(storage)
    found.add('meadow')
    memory.set(ATLAS_KEY, '["desert","desert","unknown"]')
    saveExplored(storage, found)
    expect(readExplored(storage)).toEqual(new Set(['village', 'meadow', 'desert']))
  })

  it('任意两地都有双向路线，路标与地图在同一地点', () => {
    for (const start of regionIds) for (const end of regionIds) {
      const path = route(start, end)
      let id: RegionId = start
      for (const e of path) {
        expect(crossing(id, e)?.to).toBe(e.to)
        expect(exits(e.to).some(back => back.to === id)).toBe(true)
        id = e.to
      }
      expect(id).toBe(end)
      expect(path.length).toBeLessThan(regionIds.length)
    }
  })

  it('跨区只改变当地天气分布，预报与切回时的时钟和天气一致', async () => {
    const alpine = (await loadRegion('snow')).model!.climate!
    const arid = (await loadRegion('desert')).model!.climate!
    for (const climate of [alpine, arid]) for (const odds of Object.values(climate)) {
      expect(Object.values(odds).reduce((a,b) => a+b)).toBe(100)
      expect(odds.rain).toBeLessThanOrEqual(4)
      expect(climate === alpine ? odds.rain : odds.snow).toBe(0)
    }
    for (const month of [2,5,8,11]) {
      const ticks = Date.UTC(2026,month,1) / 60000 * TICKS_PER_MINUTE
      const clock = new VillageClock(ticks,42)
      for (let slot = 0; slot < 20; slot++) {
        const village = clock.read()
        clock.climate = alpine
        const snow = clock.read()
        expect(snow.rain).toBe(0)
        clock.climate = arid
        const desert = clock.read()
        expect(desert.snow).toBe(0)
        clock.climate = chances
        expect(clock.read()).toEqual(village)
        clock.waitUntil(village.nextSlot)
        clock.climate = alpine
        expect(clock.read().weather).toBe(snow.next)
        clock.climate = arid
        expect(clock.read().weather).toBe(desert.next)
        clock.climate = chances
      }
    }
  })

  it.each(regionIds)('%s 所有出口从落点可步行到达，地面和镜头使用本区障碍', async id => {
    const { area } = await loadRegion(id)
    const { props } = fieldOptions(chapters[freeIndex], area)
    const world = await createFieldWorld(fieldOptions(chapters[freeIndex], area))
    try {
      expect(world.frame.bodies.length).toBe(props.length)
      expect(occupied(0,6,.32,area)).toBe(false)
      expect(crossing(id, { x: 0, z: 6 })).toBeUndefined()
      const rig = new ChaseCamera()
      rig.area = area
      rig.update(0, vec3(0,0,6), world.frame, false, true)
      expect(rig.camera.position.z).toBeGreaterThan(11)
      const wall = area.walls.find(w => Math.hypot(w.x, w.z) < 16)!
      expect(siteError(vec3(0,0,0), vec3(wall.x,0,wall.z), 18, area)).toContain('障碍')
      for (const exit of exits(id)) {
        const actor = spawnTraveller()
        // Turn at the junction. The east lane in the farmland is offset to
        // pass behind the wheat, all other exits align with the main street.
        const dz = exit.z - actor.position.z
        const step = (forward: number, right: number) =>
          walk(actor, { forward, right, run: true }, 0, undefined, world.frame.bodies, undefined, area)
        for (let i = 0; i < 380 && Math.abs(exit.z - actor.position.z) > .35; i++) {
          if (crossing(id,actor.position)) break
          step(-Math.sign(dz),0)
        }
        if (exit.x) for (let i = 0; i < 10 * area.edge + 20 && !crossing(id, actor.position); i++) step(0, Math.sign(exit.x))
        expect(crossing(id, actor.position)?.to, id+' → '+exit.to).toBe(exit.to)
      }
    } finally { world.dispose() }
  })

  it('王宫两侧石阶和中央御道均能走上露台，宫门和石栏挡住越界', async () => {
    const { area } = await loadRegion('capital')
    for (const x of [-2.4,0,2.4]) {
      const actor = spawnTraveller(x,-8)
      const step = (forward: number, right = 0) =>
        walk(actor, { forward, right, run: false }, 0, undefined, [], undefined, area)
      for (let n = 0; n < 110; n++) {
        const before = actor.position.y
        step(1)
        expect(actor.position.y).toBeGreaterThanOrEqual(before)
      }
      expect(actor.position.z).toBeLessThan(-14)
      expect(actor.position.z).toBeGreaterThan(-15)
      expect(actor.position.y).toBeCloseTo(1.54)
      for (let n = 0; n < 110; n++) step(-1)
      expect(actor.position.y).toBe(0)
    }
    expect(occupied(3.3,-11,.2,area)).toBe(true)
    expect(occupied(-3.3,-11,.2,area)).toBe(true)
  })

  it('在宫门转身看向御道，下台阶时能避开门楣并恢复跟随镜头', async () => {
    const { area } = await loadRegion('capital')
    const rig = new ChaseCamera()
    rig.area = area
    rig.yaw = Math.PI
    rig.pitch = .35
    const frame = { tick: 0, bodies: [], collisions: [], effects: [] }
    const direction = new T.Vector3()
    for (let i = 0; i <= 160; i++) {
      const z = -14.58 + i * .07
      const p = vec3(0,area.height(0,z),z)
      rig.update(1/60,p,frame,false,false)
      const eye = rig.camera.position
      expect(sight(vec3(0,p.y+1.63,z),vec3(eye.x,eye.y,eye.z),.05,area.camera)).toBe(1)
      if (i === 0) {
        expect(rig.closeView).toBe(true)
        expect(rig.camera.getWorldDirection(direction).z).toBeGreaterThan(.9)
      }
    }
    expect(rig.closeView).toBe(false)
    expect(rig.camera.position.z).toBeLessThan(-8)
  })

  it.each(regionIds.filter(id => id !== 'village'))('%s 模型高低画质均可独立生成，坐标与索引有效', async id => {
    const region = await loadRegion(id)
    if (!region.model) throw Error('区域模型缺失')
    const material = new T.MeshBasicMaterial()
    for (const low of [true, false]) {
      const m = new Masonry(low), parent = new T.Group()
      const parts = [region.model, ...region.model.moving ?? []]
      let triangles = 0
      for (const part of parts) {
        m.frame()
        part.build(m)
        const g = m.add(parent,material)
        const pos = g.getAttribute('position')
        expect(pos.count).toBeGreaterThan(0)
        expect(pos.array.every(Number.isFinite)).toBe(true)
        expect(g.getAttribute('color').array.every(Number.isFinite)).toBe(true)
        expect(g.getIndex()!.array.every(n => n < pos.count)).toBe(true)
        triangles += g.getIndex()!.count / 3
        g.dispose()
      }
      expect(triangles).toBeGreaterThan(1000)
      // The larger capital is culled per block. Keep the original budgets elsewhere.
      const budget = low ? 80000 : 165000
      expect(triangles).toBeLessThan(id === 'capital' ? 2*budget : budget)
    }
    material.dispose()
  })

  it.each(['meadow','snow','desert'] as const)('%s 坡地的角色、镜头射线和实际物理接触高度一致', async id => {
    const { area } = await loadRegion(id)
    const options = fieldOptions(chapters[freeIndex], area)
    const x = 12, z = 8, y = area.height(x,z)
    expect(y).toBeGreaterThan(.1)
    expect(area.height(x,0)).toBe(0)
    const actor = spawnTraveller(x,z)
    walk(actor, { right: 0, forward: 0, run: false }, 0, undefined, [], 0, { ...area, walls: [] })
    expect(actor.position.y).toBeCloseTo(y)
    const world = await createFieldWorld({ ...options, obstacles: [],
      props: [{ role: 'test', shape: 'Stone', position: vec3(x,y+1,z) }] })
    try {
      const rig = new ChaseCamera()
      rig.area = { ...area, camera: [] }
      rig.pitch = .68
      rig.update(0, actor.position, world.frame, false, true)
      const ndc = new T.Vector3(x,y,z).project(rig.camera)
      const hit = rig.pick(ndc.x,ndc.y,actor.position,world.frame,[],true)
      expect(hit.point.x).toBeCloseTo(x,2)
      expect(hit.point.z).toBeCloseTo(z,2)
      expect(hit.point.y).toBeCloseTo(y,2)
      for (let i = 0; i < 90; i++) world.step()
      const body = world.frame.bodies[0]
      expect(body.position.y - body.size).toBeCloseTo(area.height(body.position.x,body.position.z),1)
    } finally { world.dispose() }
  })
})
