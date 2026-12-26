import { describe, expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Scene, type ShaderMaterial } from 'three'
import { color, vec3, type ChamberFrame, type SceneBody, type WaterCell, type WorldFrame } from '../../src/contracts'
import { createBodies } from '../../src/rendering/bodies'
import { createFlow, pressureReading } from '../../src/rendering/flow'
import { createReactions } from '../../src/rendering/reactions'
import { sharedUniforms } from '../../src/rendering/shared'
import { createPaths } from '../../src/field/magic/trails'

const chamber: ChamberFrame = {
  center: vec3(0, .54, -1.2), half: vec3(.48, .54, .48), pressurePa: 110325, burstPa: 18000,
  oxygen: .19, temperatureC: 27, steamKg: .046, valve: .4, integrity: 1,
  stressPa: 720000, ruptured: false, outflowKgS: .036,
}
const ice: SceneBody = {
  role: 'summoned', handle: { kind: 'Entity', id: 14, generation: 1 },
  shape: 'Cube', material: 'Ice', size: .22, halfHeight: .035, flowing: true, temperatureC: 97,
  position: vec3(0, .035, -1.2), velocity: vec3(0, 0, 0), color: color(.51, .91, 1),
  rotation: { x: 0, y: 0, z: 0, w: 1 },
}
const water: WaterCell = {
  source: ice.handle, kg: .018, position: vec3(0, .003, -1.2), velocity: vec3(.17, 0, -.3),
  radius: .074, depth: .003, temperatureC: 97,
}
const frame: WorldFrame = { tick: 100, bodies: [ice], effects: [], collisions: [], chambers: [chamber], water: [water] }
const get = (scene: Scene, name: string) => scene.getObjectByName(name) as InstancedMesh

describe('压力舱与流体控帧', () => {
  it('绝压先扣除环境压，仪表以破裂表压为满量程，壁面应力不直接当作表压', () => {
    expect(pressureReading({ ...chamber, pressurePa: 90000 })).toBe(0)
    expect(pressureReading({ ...chamber, pressurePa: 101325 })).toBe(0)
    expect(pressureReading(chamber)).toBe(.5)
    expect(pressureReading({ ...chamber, pressurePa: 145000 })).toBe(1)
    const scene = new Scene(), flow = createFlow(scene)
    flow.tick(frame)
    flow.upload()
    const metal = get(scene, 'Pressure fittings'), glass = get(scene, 'Pressure glass')
    expect(metal.count).toBe(1)
    expect(metal.instanceColor?.getX(0)).toBeCloseTo(.5)
    expect(metal.instanceColor?.getY(0)).toBeCloseTo(.4)
    expect(glass.instanceColor?.getX(0)).toBeGreaterThan(0)
    expect(glass.instanceColor?.getY(0)).toBe(0)
    const pose = new Matrix4()
    metal.getMatrixAt(0, pose)
    expect(pose.elements[5]).toBeCloseTo(.54)
    expect(pose.elements[14]).toBeCloseTo(-1.2)
    flow.tick({ ...frame, tick: 101, chambers: [{ ...chamber, ruptured: true, steamKg: 0 }] })
    flow.upload()
    expect(glass.instanceColor?.getX(0)).toBe(0)
    expect(glass.instanceColor?.getZ(0)).toBe(1)
    flow.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it('流动水只保留水片，位置、厚度、流速、温度和邻接随物理帧更新', () => {
    const scene = new Scene(), shared = sharedUniforms()
    const bodies = createBodies(scene, shared)
    bodies.update([ice], null)
    bodies.commit()
    expect(scene.children.some(o => o.visible)).toBe(false)
    const paths = createPaths(scene, false)
    paths.tick(frame)
    expect(paths.active.size).toBe(0)
    const flow = createFlow(scene, true)
    flow.tick({ ...frame, water: [water, { ...water, position: vec3(.09, .003, -1.2) }] })
    flow.upload()
    const mesh = get(scene, 'Water surface')
    expect(mesh.count).toBe(2)
    const pose = new Matrix4()
    mesh.getMatrixAt(0, pose)
    expect(pose.elements[0]).toBeCloseTo(.074)
    expect(pose.elements[5]).toBeCloseTo(.003)
    expect(pose.elements[13]).toBeCloseTo(.016)
    expect(mesh.instanceColor?.getX(0)).toBeCloseTo(.17)
    expect(mesh.instanceColor?.getY(0)).toBeCloseTo(-.3)
    expect(mesh.instanceColor?.getZ(0)).toBe(97)
    expect(mesh.geometry.getAttribute('near0').getX(0)).toBeCloseTo(.09)
    flow.tick({ ...frame, tick: 101 })
    flow.upload()
    expect(mesh.geometry.getAttribute('near0').getZ(0)).toBe(0)
    // Several simulation steps can elapse before the next render.
    for (const tick of [102, 103]) flow.tick({ ...frame, tick, chambers: [], water: [] })
    flow.upload()
    expect(mesh.visible).toBe(false)
    expect(get(scene, 'Pressure fittings').visible).toBe(false)
    flow.dispose()
    paths.dispose()
    shared.uNoise.value.dispose()
  })

  it('空场景不预分配，密集场景限制水片与舱体实例数，重置不泄漏状态', () => {
    const scene = new Scene(), flow = createFlow(scene)
    flow.tick({ ...frame, water: [], chambers: [] })
    flow.upload()
    expect(scene.children.length).toBe(0)
    const cells = Array.from({ length: 4100 }, (_, i) => ({ ...water, position: vec3(i % 64 * .09, 0, Math.floor(i / 64) * .09) }))
    flow.tick({ ...frame, water: cells, chambers: Array(30).fill(chamber) })
    flow.upload()
    expect(get(scene, 'Water surface').count).toBe(4096)
    expect(get(scene, 'Pressure glass').count).toBe(16)
    flow.reset()
    expect(scene.children.every(o => !o.visible)).toBe(true)
    flow.dispose()
  })

  it('阀门喷口随流量开启，闭阀停喷，破裂产生碎片、冲击环与雾，模拟时钟归零即清空', () => {
    const scene = new Scene(), effects = createReactions(scene, false)
    const mesh = get(scene, 'Material reactions'), pose = new Matrix4()
    effects.tick(frame)
    effects.upload()
    expect(mesh.count).toBe(1)
    mesh.getMatrixAt(0, pose)
    expect(pose.elements[13]).toBeCloseTo(chamber.center.y + 1.49 * chamber.half.y)
    effects.tick({ ...frame, tick: 180, chambers: [{ ...chamber, valve: 0, outflowKgS: 0 }] })
    effects.upload()
    expect(mesh.visible).toBe(false)
    effects.tick({ ...frame, tick: 181, chambers: [{ ...chamber, ruptured: true }],
      effects: [{ type: 'rupture', position: chamber.center, radius: .54, color: ice.color, strength: 18400 }] })
    effects.upload()
    const modes = mesh.geometry.getAttribute('behavior')
    expect(new Set(Array.from({ length: mesh.count }, (_, i) => modes.getX(i)))).toEqual(new Set([1, 6, 7]))
    effects.tick({ ...frame, tick: 0, chambers: [] })
    effects.upload()
    expect(mesh.visible).toBe(false)
    expect((mesh.material as ShaderMaterial).uniforms.seconds.value).toBe(0)
    effects.dispose()
    expect(scene.children).toHaveLength(0)
  })
})
