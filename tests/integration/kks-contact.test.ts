import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { kksDynamics } from '../../src/field/avatar/kksDynamics'
import { ContactSurface, hairContact, relaxPleats, separateEdges } from '../../src/field/avatar/kksContact'

describe('角色软接触', () => {
  it('前后表面分别响应局部凸起，下一帧能随肩部移走', () => {
    const surface = new ContactSurface()
    surface.clear()
    surface.add(0, 1.38, .07)
    surface.add(0, 1.38, -.13)
    surface.close()
    expect(surface.limit(0, 1.38, 1)).toBeCloseTo(.07)
    expect(surface.limit(0, 1.38, -1)).toBeCloseTo(.13)
    expect(surface.limit(0, 1.40, -1)).toBeGreaterThan(.11)
    surface.clear()
    surface.add(.2, 1.38, -.13)
    surface.close()
    expect(surface.limit(0, 1.38, -1)).toBeLessThan(.02)
    expect(surface.limit(.2, 1.38, -1)).toBeCloseTo(.13)
  })

  it('交叉边对称退让，已分离的边不产生额外位移', () => {
    const a = new T.Vector3(-1, 0, 0), b = new T.Vector3(1, 0, 0)
    const c = new T.Vector3(0, 0, -1), d = new T.Vector3(0, 0, 1)
    expect(separateEdges(a,b,c,d,.018)).toBe(true)
    expect(Math.abs(a.y-c.y)).toBeCloseTo(.018)
    expect(a.y+b.y+c.y+d.y).toBeCloseTo(0)
    expect(separateEdges(a,b,c,d,.017)).toBe(false)
  })

  it('腰部锚点固定，退化边不引入非有限坐标', () => {
    const a = new T.Vector3(-1, 0, 0), b = new T.Vector3(1, 0, 0)
    const c = new T.Vector3(0, .003, -1), d = new T.Vector3(0, .003, 1)
    expect(separateEdges(a,b,c,d,.018,true,true)).toBe(true)
    expect(a.y).toBe(0)
    expect(c.y).toBe(.003)
    expect((c.y+d.y-a.y-b.y)/2).toBeCloseTo(.018)
    expect(separateEdges(a,a,c,d,.018)).toBe(false)
  })

  it('松弛只移动位置，缝合点一致，位移限制在导入空间四毫米内', () => {
    const g = new T.BufferGeometry()
    const pos = new T.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0,0,0, 0,0,1], 3)
    g.setAttribute('position', pos)
    g.setIndex([0,1,2,3,1,4])
    const before = pos.clone()
    relaxPleats(g)
    const vertex = (i: number) => new T.Vector3().fromBufferAttribute(pos, i)
    expect(vertex(0).distanceTo(vertex(3))).toBeLessThan(1e-7)
    expect(vertex(0).length()).toBeGreaterThan(0)
    for (let i = 0; i < 5; ++i) {
      expect(vertex(i).distanceTo(new T.Vector3().fromBufferAttribute(before, i))).toBeLessThan(.004001)
    }
    expect(Array.from(g.index!.array)).toEqual([0,1,2,3,1,4])
  })

  it('旋转父级下的发片避让真实蒙皮肩部，撤走后可回复且没有偏移积累', () => {
    const model = new T.Group(), shoulder = new T.Bone(), lock = new T.Bone()
    model.add(shoulder, lock)
    const skin = new T.Skeleton([shoulder, lock])
    function sample(name: string, index: number, z: number) {
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute([0, 1.28, z], 3))
      geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute([index,0,0,0], 4))
      geometry.setAttribute('skinWeight', new T.Float32BufferAttribute([1,0,0,0], 4))
      geometry.computeBoundingBox()
      const mesh = new T.SkinnedMesh(geometry)
      mesh.name = name
      mesh.bind(skin, new T.Matrix4())
      model.add(mesh)
      return mesh
    }
    sample('Elaina__cf_m_body', 0, -.1)
    const hair = sample('Elaina__cf_m_hair_b_aurora_al_00_6254_01', 1, -.08)
    const contact = hairContact(model)!
    const depth = () => {
      contact.prepare()
      contact.finish()
      return hair.geometry.getAttribute('position').getZ(0)
    }
    model.rotation.y = 1.09
    model.position.set(8,1,3)
    const pushed = depth()
    expect(pushed).toBeLessThan(-.1)
    expect(depth()).toBeCloseTo(pushed, 7)
    shoulder.position.x = .45
    expect(depth()).toBeCloseTo(-.08, 6)
    shoulder.position.x = 0
    expect(depth()).toBeCloseTo(pushed, 7)

    model.userData.kksCharacter = 'elaina'
    const pos = hair.geometry.getAttribute('position') as T.BufferAttribute
    pos.setZ(0, -.08)
    const dynamics = kksDynamics(model, lock, shoulder)
    const version = pos.version
    // Intermediate poses still move the shoulder. Write the current hair
    // mesh exactly once when the renderer eventually draws.
    shoulder.position.x = .45
    for (let i = 0; i < 3; i++) dynamics(i/60, true)
    shoulder.position.x = 0
    dynamics(3/60, true)
    expect(pos.version).toBe(version)
    expect(pos.getZ(0)).toBeCloseTo(-.08, 6)
    dynamics.present()
    dynamics.present()
    expect(pos.version).toBe(version + 1)
    expect(pos.getZ(0)).toBeCloseTo(pushed, 7)
    shoulder.position.x = .45
    dynamics(4/60)
    expect(pos.getZ(0)).toBeCloseTo(-.08, 6)
  })

  const equipment = ['VillageCuirass','VillageGorget','AstralYoke','AstralBelt','AstralCuffL','AstralCuffR']
  it.each(equipment)('%s 稀疏衣片内部也能推开头发，根部过渡并在卸装后复位', name => {
    const model = new T.Group(), bone = new T.Bone()
    model.add(bone)
    const skin = new T.Skeleton([bone])
    function part(name: string, vertices: number[]) {
      const g = new T.BufferGeometry(), count = vertices.length/3
      g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
      g.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(count*4), 4))
      g.setAttribute('skinWeight', new T.Float32BufferAttribute(
        Array.from({ length: count*4 }, (_,i) => +(i%4 === 0)), 4))
      g.computeBoundingBox()
      const mesh = new T.SkinnedMesh(g)
      mesh.name = name
      mesh.bind(skin, new T.Matrix4())
      model.add(mesh)
      return g.getAttribute('position')
    }
    part('Elaina__cf_m_body', [.45,.8,0])
    const pos = part('Elaina__cf_m_hair_lock', [0,1.36,.09, 0,1.555,.09, 0,1.615,.09, 0,1.36,.015])
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-.16,1.3,.15, .16,1.3,.15, 0,1.68,.15], 3))
    g.setIndex([0,1,2])
    const plate = new T.Mesh(g)
    plate.name = name
    bone.add(plate)
    const contact = hairContact(model)!
    contact.prepare()
    contact.finish()
    expect(pos.getZ(0)).toBeGreaterThan(.15)
    // Even under deep compression two locks sharing the same projected
    // point must stay ordered, otherwise their colours alternate per pixel.
    expect(pos.getZ(3)).toBeGreaterThan(.15)
    expect(pos.getZ(0) - pos.getZ(3)).toBeGreaterThan(.0005)
    expect(pos.getZ(1)).toBeGreaterThan(.09)
    expect(pos.getZ(1)).toBeLessThan(pos.getZ(0))
    expect(pos.getZ(2)).toBeCloseTo(.09)
    plate.visible = false
    contact.prepare()
    contact.finish()
    expect(pos.getZ(0)).toBeCloseTo(.09)
    expect(pos.getZ(3)).toBeCloseTo(.015)
  })
})
