import { describe, expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Scene, Vector3 } from 'three'
import { vec3, type AirFrame, type PanelFrame, type WaterCell, type WorldFrame } from '../../src/contracts'
import { createFlow } from '../../src/rendering/flow'
import { createReactions } from '../../src/rendering/reactions'

const door: PanelFrame = {
  center: vec3(-.75, 1.02, .14), half: vec3(.5, 1.02, .06), yaw: 0,
  part: 'door', open: true, broken: false, integrity: 1, stressPa: 0,
}
const window: PanelFrame = { ...door, center: vec3(.75,1.32,.14), half: vec3(.5,.54,.06), part: 'window' }
const frame: WorldFrame = { tick: 10, collisions: [], effects: [], bodies: [] }
const get = (s: Scene, name: string) => s.getObjectByName(name) as InstancedMesh
const air: AirFrame = {
  center: vec3(.75, 1.32, -.35), half: vec3(.5,.54,.43), velocity: vec3(0,.01,.02),
  pressurePa: 101750, oxygen: .19, temperatureC: 36, steamKg: .004, sealed: true,
}
const jet = { center: window.center, normal: vec3(0,0,1), speed: 8, radius: .52 }

describe('建筑开口、蒸汽与水的空间定位', () => {
  it('门绕左轴外开，窗沿上轴外悬。关门和破窗后，框架保留，旧室内隐藏墙面不重复叠画', () => {
    const scene = new Scene(), flow = createFlow(scene)
    const hidden: PanelFrame = { ...door, part: 'wall', hidden: true }
    flow.tick({ ...frame, panels: [door, window, hidden] })
    flow.upload()
    expect(get(scene, 'Building wall')).toBeUndefined()
    const m = new Matrix4()
    get(scene, 'Building door').getMatrixAt(0,m)
    const edge = new Vector3(1,0,0).applyMatrix4(m)
    expect(edge.x).toBeCloseTo(-1.25)
    expect(edge.z).toBeCloseTo(1.14)
    const glass = get(scene, 'Building glass')
    glass.getMatrixAt(0,m)
    expect(edge.set(0,-1,0).applyMatrix4(m).z).toBeCloseTo(1.22)
    expect(edge.y).toBeCloseTo(1.86)
    flow.tick({ ...frame, panels: [{ ...door, open: false }, { ...window, broken: true }] })
    flow.upload()
    expect(get(scene, 'Building jamb').count).toBe(2)
    expect(glass.visible).toBe(false)
    get(scene, 'Building door').getMatrixAt(0,m)
    expect(edge.set(1,0,0).applyMatrix4(m).z).toBeCloseTo(.14)
    flow.tick({ ...frame, panels: [{ ...door, yaw: Math.PI/2 }, { ...hidden, hidden: false, broken: true }] })
    flow.upload()
    expect(get(scene, 'Building wall').instanceColor?.getY(0)).toBe(1)
    get(scene, 'Building door').getMatrixAt(0,m)
    expect(edge.set(1,0,0).applyMatrix4(m).x).toBeCloseTo(.25)
    flow.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it('玻璃反光跟随局部应力和剩余强度，开窗后立即释放，磨损仍保留',()=>{
    const scene=new Scene(),flow=createFlow(scene)
    const draw=(open:boolean)=>{
      flow.tick({...frame,panels:[{...window,integrity:.9,ratingPa:1800,stressPa:810,open}]})
      flow.upload()
      return get(scene,'Building glass').instanceColor!
    }
    expect(draw(false).getZ(0)).toBeCloseTo(-.5)
    const released=draw(true)
    expect(Math.abs(released.getZ(0))).toBe(0)
    expect(released.getY(0)).toBeCloseTo(.1)
    flow.dispose()
  })

  it('关闭时雾在气体单元内部，真实射流驱动泄压和回流方向，静止时不造风', () => {
    const scene = new Scene(), flow = createFlow(scene, true), m = new Matrix4()
    flow.tick({ ...frame, air: [air] })
    flow.upload()
    expect(get(scene, 'Air currents')).toBeUndefined()
    const fog = get(scene,'Room vapour')
    fog.getMatrixAt(0,m)
    expect(m.elements[14]).toBeCloseTo(air.center.z)
    expect(m.elements[3]).toBeCloseTo(67 * air.steamKg / (8 * air.half.x * air.half.y * air.half.z))
    flow.tick({ ...frame, air: [{ ...air, sealed: false }], jets: [jet] })
    flow.upload()
    const wind = get(scene, 'Air currents')
    expect(wind.instanceColor?.getZ(0)).toBe(8)
    const outward = wind.count
    flow.tick({ ...frame, air: [{ ...air, steamKg: 0, sealed: false }], jets: [{ ...jet, speed: -2 }] })
    flow.upload()
    expect(wind.instanceColor?.getZ(0)).toBe(-2)
    expect(wind.count).toBeLessThan(outward)
    expect(fog.visible).toBe(false)
    flow.tick({ ...frame, air: Array(6000).fill({ ...air, velocity: vec3(.9,0,.1) }), jets: Array(500).fill(jet) })
    flow.upload()
    expect(wind.count).toBeLessThanOrEqual(512)
    expect(fog.count).toBeLessThanOrEqual(256)
    flow.tick(frame)
    flow.upload()
    expect(scene.children.some(o => o.visible)).toBe(false)
    flow.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it('室内汽化交给体积雾，室外仍产生局部白汽', () => {
    const scene = new Scene(), reactions = createReactions(scene, false)
    const event = { type: 'steam' as const, position: air.center, strength: .02, color: { kind: 'Color' as const, r: 1, g: 1, b: 1 } }
    reactions.tick({ ...frame, air: [air], effects: [event] })
    reactions.upload()
    const sprites = get(scene,'Material reactions')
    expect(sprites.visible).toBe(false)
    reactions.tick({ ...frame, tick: 11, air: [air], effects: [{ ...event, position: vec3(4, .1, 4) }] })
    reactions.upload()
    expect(sprites.count).toBeGreaterThan(0)
    reactions.dispose()
  })

  it('空中液团和深水保留垂向半径与质心，薄膜不跨层合并', () => {
    const scene = new Scene(), flow = createFlow(scene), m = new Matrix4()
    const c: WaterCell = {
      source: { kind: 'Entity', id: 1, generation: 1 }, position: vec3(1,.612,1),
      velocity: vec3(.3,-2,.6), radius: .046, depth: .024, temperatureC: 71,
      grounded: false, densityKgM3: 893, kg: .01,
    }
    const layer = { ...c, grounded: true, position: vec3(1,.012,1) }
    flow.tick({ ...frame, water: [c, layer, { ...layer, position: vec3(1,.912,1) }, { ...layer, depth: .07 }] })
    flow.upload()
    const drop = get(scene,'Water volume'), film = get(scene,'Water surface')
    expect(drop.count).toBe(2)
    drop.getMatrixAt(0,m)
    expect(m.elements[13]).toBeCloseTo(.612)
    expect(m.elements[5]).toBeCloseTo(.012)
    expect(drop.geometry.getAttribute('fluid').getX(0)).toBe(-2)
    expect(drop.geometry.getAttribute('fluid').getY(0)).toBeCloseTo(.893)
    expect(film.count).toBe(2)
    film.getMatrixAt(0,m)
    expect(m.elements[13]).toBeCloseTo(.012)
    expect(film.geometry.getAttribute('near0').getZ(0)).toBe(0)
    flow.reset()
    expect(scene.children.some(o => o.visible)).toBe(false)
    flow.dispose()
  })
})
