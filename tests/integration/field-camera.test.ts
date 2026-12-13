import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { color, vec3, type SceneBody, type Vec3, type WorldFrame } from '../../src/contracts'
import { ChaseCamera } from '../../src/field/camera'
import { occupied, sight } from '../../src/field/motion'
import { cameraObstacles } from '../../src/field/village/map'

const start = vec3(0, 0, 6)
const frame: WorldFrame = { tick: 8, bodies: [], collisions: [], effects: [] }
const viewOf = (p: Vec3, rig: ChaseCamera) => new Vector3(p.x, p.y, p.z).project(rig.camera)
const body = (at: Vec3, id: number, role: SceneBody['role']): SceneBody => ({
  handle: { kind: 'Entity', id, generation: 1 }, position: at, role, velocity: vec3(0, 0, 0),
  size: .65, rotation: { x: 0, y: 0, z: 0, w: 1 }, shape: 'Crystal', color: color(.4,.9,1),
})

describe('third-person camera, framing and picking', () => {
  for (const [w, h] of [[1440, 900], [1280,720], [1024,768], [960,800], [840,800], [800,850],
    [800,960], [768,1024], [390,844], [320,568]]) {
    it('keeps the player and three objectives visible at ' + w + ' × ' + h, () => {
      const rig = new ChaseCamera()
      rig.resize(w, h)
      rig.update(0, start, frame, false, false)
      expect(viewOf(start, rig).y).toBeGreaterThan(-.66)
      const lamps = [-3.85, 0, 3.85].map((x, id) => body(vec3(x, 1.46, x === 0 ? -4.25 : -.65), id + 1, 'fixed'))
      for (const lamp of lamps) {
        const ndc = viewOf(lamp.position, rig)
        expect(Math.abs(ndc.x)).toBeLessThan(.94)
        expect(Math.abs(ndc.y)).toBeLessThan(.6)
        expect(rig.pick(ndc.x, ndc.y, start, { ...frame, bodies: lamps }, [], false).propId).toBe(lamp.handle.id)
      }
      const mark = vec3(1, 0, -2.7)
      const ndc = viewOf(mark, rig)
      const hit = rig.pick(ndc.x, ndc.y, start, frame, [], true)
      expect(hit.point.x).toBeCloseTo(1, 5)
      expect(hit.point.z).toBeCloseTo(-2.7, 5)
    })

    it('frames two expanding star clusters without cutting off their flanks at ' + w + ' × ' + h, () => {
      const rig = new ChaseCamera()
      rig.resize(w, h)
      rig.update(0, start, frame, false, false)
      const bodies: SceneBody[] = []
      for (const x of [-3.35, 3.35]) for (let i = 0; i < 108; i++) {
        const a = i * Math.PI / 54
        bodies.push(body(vec3(x + Math.cos(a) * 7.43, 4.9 + 2.5 * Math.sin(2 * a), -2.85 + 7.43 * Math.sin(a)), bodies.length + 1, 'summoned'))
      }
      for (let i = 0; i < 125; i++) rig.update(1 / 60, start, { ...frame, bodies }, false, false)
      const points = bodies.map(b => viewOf(b.position, rig))
      expect(Math.max(...points.map(p => Math.abs(p.x)))).toBeLessThan(1)
      expect(Math.max(...points.map(p => Math.abs(p.y)))).toBeLessThan(1)
    })
  }

  it('retracts at buildings and the four outer banks', () => {
    const rig = new ChaseCamera()
    rig.resize(1360, 768)
    for (const [x, z] of [[0,22], [0,-22], [-22,0], [22,0], [7.8,-1], [-7.75,-1], [6.5, 9]]) {
      expect(occupied(x, z, .32)).toBe(false)
      for (let i = 0; i < 12; i++) {
        rig.reset()
        rig.yaw = i * Math.PI / 6
        rig.update(0, vec3(x,0,z), frame, false, false)
        const eye = rig.camera.position
        expect(sight(vec3(x,1.63,z), vec3(eye.x,eye.y,eye.z), .05, cameraObstacles)).toBe(1)
      }
    }
  })
  it('respects reduced motion and a manual camera turn during a large spell', () => {
    const rig = new ChaseCamera()
    rig.resize(1280,720)
    rig.update(0, start, frame, false, false)
    const initial = rig.camera.position.clone()
    const full = { ...frame, bodies: Array.from({ length: 112 }, (_, i) => body(vec3(1,6,-1), i, 'summoned')) }
    rig.update(1, start, full, false, true)
    expect(rig.camera.position.distanceTo(initial)).toBeLessThan(.001)
    rig.turn(180, 5)
    rig.update(1, start, full, false, false)
    expect(rig.camera.position.y).toBeLessThan(4)
    expect(rig.camera.position.distanceTo(initial)).toBeGreaterThan(1)
    rig.reset()
    rig.update(0, start, frame, false, false)
    expect(rig.camera.position.distanceTo(initial)).toBeLessThan(.001)
  })
})
