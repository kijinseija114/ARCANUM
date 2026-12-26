import { InstancedMesh, Matrix4, Scene, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import { color, type SceneBody, vec3, type WorldEffect, type WorldFrame } from '../../src/contracts'
import { createBodies } from '../../src/rendering/bodies'
import { createReactions } from '../../src/rendering/reactions'
import { sharedUniforms } from '../../src/rendering/shared'
import { surfaceState } from '../../src/rendering/surface'
import { createBodies as fieldBodies } from '../../src/field/magic/bodies'
import { createLighting } from '../../src/field/magic/lighting'
import { createPaths } from '../../src/field/magic/trails'

function sample(id: number, opts: Partial<SceneBody> = {}): SceneBody {
  return {
    handle: { kind: 'Entity', id, generation: 1 }, shape: 'Cube', role: 'test',
    size: .42, position: vec3(0, .42, 0), velocity: vec3(0, 0, 0), color: color(.68, .38, .21),
    rotation: { x: 0, y: 0, z: 0, w: 1 }, material: 'Wood', ...opts,
  }
}
function frame(tick: number, bodies: SceneBody[], effects: WorldEffect[] = []): WorldFrame {
  return { tick, bodies, effects, collisions: [], wind: vec3(4, 0, 0) }
}

describe('温度、燃烧与相变的渲染', () => {
  it('减少动态效果时保留风向和火源，静止时不飘移，熄火后不残留烟团',()=>{
    const motion={matches:false},scene=new Scene(),fx=createReactions(scene,false,false,motion)
    const mesh=scene.getObjectByName('Material reactions') as InstancedMesh
    const patch={position:vec3(0,.1,0),velocity:vec3(0,0,0),radius:.17,depth:.004,
      kg:.12,heatJ:0,temperatureC:120,burning:true,floating:true,oilPowerW:240000}
    const draw=(t:number,wind=4)=>{
      fx.tick({...frame(t,[]),wind:vec3(wind,0,0),groundOil:[patch]})
      fx.upload()
      const m=new Matrix4()
      if(mesh.count)mesh.getMatrixAt(mesh.count-1,m)
      return m
    }
    draw(16)
    motion.matches=true
    const a=draw(16)
    expect(mesh.count).toBe(3)
    expect(a.elements[12]).toBeGreaterThan(0)
    expect(draw(47).elements).toEqual(a.elements)
    expect(draw(48,-4).elements[12]).toBeLessThan(0)
    patch.burning=false
    draw(49)
    expect(mesh.count).toBe(0)
    motion.matches=false
    draw(49)
    expect(mesh.visible).toBe(false)
    fx.dispose()
  })

  it('燃着的地表油向下风方排烟，熄灭后已有烟团继续抬升再淡出', () => {
    const scene=new Scene(),effects=createReactions(scene,false)
    const mesh=scene.getObjectByName('Material reactions') as InstancedMesh
    const patch={position:vec3(.4,.13,-.22),velocity:vec3(0,0,0),radius:.175,depth:.002,
      kg:.12,heatJ:0,temperatureC:100,burning:true,floating:true,oilPowerW:210000}
    const draw=(t:number)=>{
      effects.tick({...frame(t,[]),groundOil:[patch]})
      effects.upload()
    }
    draw(16)
    expect(mesh.count).toBeGreaterThan(0)
    const start=new Matrix4(),drift=new Matrix4()
    mesh.getMatrixAt(0,start)
    patch.burning=false
    draw(40)
    mesh.getMatrixAt(0,drift)
    expect(drift.elements[12]).toBeGreaterThan(start.elements[12]+.42)
    expect(drift.elements[13]).toBeGreaterThan(start.elements[13]+.28)
    draw(170)
    expect(mesh.visible).toBe(false)
    effects.dispose()
  })

  it('低温和缺少温度读数时不发红，熔化、碳化、裂纹互相独立', () => {
    const state = (opts: Partial<SceneBody>) => surfaceState(sample(1, opts), new Vector4()).toArray()
    expect(state({ thermalJ: 1000000 })).toEqual([0, 0, 0, 0])
    expect(state({ material: 'Metal', temperatureC: 232, thermalJ: 65000, meltFraction: .75, fuelFraction: 0 }))
      .toEqual([0, 0, .75, 0])
    expect(state({ temperatureC: 400, fuelFraction: .25, integrity: .5 })).toEqual([0, .5, 0, .75])
    expect(state({ temperatureC: 985 })[0]).toBeCloseTo(.5)
    expect(state({ temperatureC: 2400 })[0]).toBe(1)
  })

  it('工坊和旅途按半高绘制半融冰块，保留原编号的主体和副碎片不占用法术轨迹', () => {
    const lab = new Scene(), common = sharedUniforms(), bodies = createBodies(lab, common)
    const ice = sample(1, { material: 'Ice', halfHeight: .17, meltFraction: .71, role: 'summoned' })
    const chip = sample(2, { role: 'summoned', size: .07, fragment: true, integrity: 0 })
    const debris = sample(3, { role: 'debris', size: .05, fragment: true, integrity: 0 })
    const list = [ice, chip, debris]
    bodies.update(list, null)
    bodies.commit()
    const field = new Scene(), light = createLighting(field), visible = fieldBodies(field, true, light)
    const paths = createPaths(field, true)
    paths.tick(frame(1, list))
    expect([...paths.active.keys()]).toEqual([1])
    visible.upload(paths.active, 1, 0, [chip, debris])
    for (const scene of [lab, field]) {
      const mesh = scene.children.find(m => m instanceof InstancedMesh && m.visible
        && m.geometry.hasAttribute('surfaceState')) as InstancedMesh
      expect(mesh.count).toBe(3)
      const matrix = new Matrix4()
      mesh.getMatrixAt(0, matrix)
      expect(matrix.elements[5]).toBeCloseTo(.17)
      expect(matrix.elements[0]).toBeCloseTo(.42)
      expect(mesh.geometry.getAttribute('surfaceState').getZ(0)).toBeCloseTo(.71)
      expect(mesh.geometry.getAttribute('surfaceDetails').getW(1)).toBe(1)
      mesh.getMatrixAt(2, matrix)
      expect(matrix.elements[0]).toBeCloseTo(.05)
    }
    visible.dispose()
    light.dispose()
    paths.dispose()
    expect(field.children).toHaveLength(0)
    common.uNoise.value.dispose()
  })

  it('翻转的木箱仍然向上燃烧，熄火后停止出火，烟尘衰减，重置和销毁回收实例', () => {
    const scene = new Scene(), effects = createReactions(scene, true)
    const mesh = scene.getObjectByName('Material reactions') as InstancedMesh
    const b = sample(2, { burning: true, rotation: { x: 1, y: 0, z: 0, w: 0 } })
    effects.tick(frame(2, [b]))
    effects.upload()
    expect(mesh.count).toBe(4)
    const matrix = new Matrix4()
    mesh.getMatrixAt(0, matrix)
    expect(matrix.elements[13]).toBeCloseTo(.42 * 1.7)
    expect(mesh.instanceColor?.getX(0)).toBeGreaterThan(0)
    b.burning = false
    effects.tick(frame(3, [b], [{ type: 'extinguish', strength: 1, position: b.position, color: b.color }]))
    effects.upload()
    expect(mesh.visible).toBe(true)
    expect(mesh.geometry.getAttribute('behavior').getX(0)).toBe(1)
    effects.tick(frame(140, [b]))
    effects.upload()
    expect(mesh.visible).toBe(false)
    const burst = Array.from({ length: 1000 }, (_, i): WorldEffect => ({
      type: i % 3 === 0 ? 'ignite' : i % 3 === 1 ? 'fracture' : 'melt',
      strength: 1, position: b.position, color: b.color,
    }))
    effects.tick(frame(141, [], burst))
    effects.upload()
    expect(mesh.count).toBeLessThanOrEqual(96)
    expect(mesh.count).toBeGreaterThan(0)
    effects.reset()
    expect(mesh.visible).toBe(false)
    effects.dispose()
    expect(scene.children).toHaveLength(0)
  })
})
