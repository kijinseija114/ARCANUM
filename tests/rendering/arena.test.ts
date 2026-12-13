import { describe, expect, it } from 'vitest'
import { Points, Scene, Vector4 } from 'three'
import { color, vec3, type SceneBody, type WorldEffect } from '../../src/contracts'
import { createBodies } from '../../src/rendering/bodies'
import { createEffects } from '../../src/rendering/effects'
import { sharedUniforms } from '../../src/rendering/shared'
import { Path } from '../../src/rendering/trails'

function orb(id = 1, generation = 1, x = 0): SceneBody {
  return {
    handle: { kind: 'Entity', id, generation }, role: 'summoned', shape: 'Light',
    position: vec3(x, 2, 0), velocity: vec3(3, 0, 0), color: color(1, .78, .24),
    size: .16, rotation: { x: 0, y: 0, z: 0, w: 1 },
  }
}

describe('试验场渲染状态', () => {
  it('轨迹只记录物理采样并按时间倒序访问，跨代、缺步和大位移都断开', () => {
    const path = new Path(1)
    for (let n = 0; n < 200; n++) path.append(orb(1, 1, n / 10), n)
    expect(path.count).toBe(path.xyz.length / 3)
    for (let i = 0; i < path.count; i++) expect(path.xyz[path.index(i)]).toBeCloseTo((199 - i) / 10)
    path.append(orb(1, 2, 20), 200)
    expect(path.count).toBe(1)
    path.append(orb(1, 2, 20.1), 201)
    expect(path.count).toBe(2)
    path.append(orb(1, 2, 20.2), 203)
    expect(path.count).toBe(1)
    path.append(orb(1, 2, 20.3), 204)
    path.append(orb(1, 2, 0), 205)
    expect(path.count).toBe(1)
  })

  it('高负荷下限制光照和粒子，重置后回收旧特效', () => {
    const scene = new Scene()
    const uniforms = sharedUniforms()
    const bodies = createBodies(scene, uniforms)
    const pulse = new Vector4()
    const effects = createEffects(scene, uniforms, pulse)
    const list = Array.from({ length: 512 }, (_, id) => orb(id))
    const events: WorldEffect[] = Array.from({ length: 1024 }, (_, i) => ({
      type: i % 2 ? 'particles' : 'impulse', position: vec3(1, 1, 1),
      color: color(.8, .4, 1), strength: i % 2 ? 256 : 10,
    }))
    for (let tick = 1; tick <= 12; tick++) {
      uniforms.uTime.value = tick / 60
      effects.sync({ tick, bodies: list, effects: events, collisions: [] })
    }
    bodies.update(list, null)
    effects.upload(bodies.glow, bodies.pool)
    bodies.commit()
    const particles = scene.children.find(o => o instanceof Points) as Points
    expect(particles.geometry.drawRange.count).toBe(3072)
    expect(uniforms.uLightCount.value).toBe(8)
    expect(bodies.glow.count).toBeLessThanOrEqual(bodies.glow.instanceMatrix.count)
    expect(bodies.glow.count).toBeGreaterThan(list.length)
    effects.reset()
    bodies.update([], null)
    effects.upload(bodies.glow, bodies.pool)
    bodies.commit()
    expect(particles.geometry.drawRange.count).toBe(0)
    expect(uniforms.uLightCount.value).toBe(0)
    expect(bodies.glow.visible).toBe(false)
    expect(pulse.w).toBe(0)
    uniforms.uNoise.value.dispose()
  })
})
