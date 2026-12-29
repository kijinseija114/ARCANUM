import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { pleatContact, separateFaces, untanglePleats } from '../../src/field/avatar/kksPleats'
import { fitCloth } from '../../src/field/avatar/kksDynamics'

const front = [-.01,.8,0, .01,.8,0, 0,.82,0]
const fold = [0,.805,.001, 0,.805,-.001, 0,.815,-.001]

function cloth(vertices: number[], indices: number[], joint = 0) {
  const g = new T.BufferGeometry()
  const attributes = Array.from({ length: vertices.length / 3 }, (_,i) =>
    [joint || Math.floor(i/3), 0, 0, 0]).flat()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(attributes, 4))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(attributes.map((_,i) => +(i%4 === 0)), 4))
  g.setIndex(indices)
  return g
}

describe('裙褶三角面接触', () => {
  it('同一角色重载同版衣片时复用静态修整，顶点、索引、衣层或角色变化时重算', () => {
    const model = new T.Group()
    const source = cloth([...front,...fold], [0,1,2,3,4,5])
    const first = source.clone(), second = source.clone(), third = source.clone()
    expect(fitCloth(first,'inner',model)).toBe(false)
    const expected = first.getAttribute('position').clone()
    first.getAttribute('position').setX(0, 3)
    first.dispose()
    expect(fitCloth(second,'inner',model)).toBe(true)
    expect(second.getAttribute('position').array).toEqual(expected.array)
    expect(fitCloth(third,'coat',model)).toBe(false)
    expect(fitCloth(source.clone(),'inner',new T.Group())).toBe(false)
    const edited = source.clone()
    edited.getAttribute('position').setY(5,2)
    expect(fitCloth(edited,'inner',model)).toBe(false)
    const changed = source.clone()
    changed.getAttribute('position').setY(5,2)
    changed.setIndex([0,1,2,5,4,3])
    expect(fitCloth(changed,'inner',model)).toBe(false)
  })

  it('两个非相邻面反向退让，分离和退化的面不继续受力', () => {
    const [a,b,c,u,v,w] = Array.from({ length: 6 }, (_,i) =>
      new T.Vector3().fromArray([...front,...fold], 3*i))
    expect(separateFaces(a,b,c,u,v,w)).toBe(true)
    expect(a.z).toBeGreaterThan(0)
    expect(u.z).toBeLessThan(.001)
    expect(separateFaces(a,b,c,u,v,w)).toBe(false)
    expect(separateFaces(a,a,c,u,v,w)).toBe(false)
  })

  it('深褶的交线分多步缩短，修整后分离并限制焊点总位移', () => {
    // Both central panels still intersect after the ordinary 14 mm repair.
    // No single vertex can remove that crossing with the first trial.
    const vertices = [-.032,-.032,0, .032,-.032,0, 0,.032,0,
      0,-.04,.04, 0,-.04,-.04, 0,.04,0]
    const g = cloth(vertices,[0,1,2,3,4,5])
    const original = g.clone()
    function crossed(mesh: T.BufferGeometry) {
      const at = (i: number) => new T.Vector3().fromBufferAttribute(mesh.getAttribute('position'),i)
      return separateFaces(at(0),at(1),at(2),at(3),at(4),at(5))
    }
    untanglePleats(original)
    expect(crossed(original)).toBe(true)
    untanglePleats(g,true)
    expect(crossed(g)).toBe(false)
    for (let i = 0; i < 6; i++) {
      const p = new T.Vector3().fromBufferAttribute(g.getAttribute('position'),i)
      expect(p.distanceTo(new T.Vector3().fromArray(vertices,3*i))).toBeLessThan(.018001)
    }
  })

  it('未发生交叉的裙面和精细接缝不因额外的修整步骤而变形', () => {
    const rear = front.map((x,i) => i%3 === 2 ? x-.000025 : x)
    const g = cloth([...front,...rear,...front], [0,1,2,3,4,5,8,7,6])
    const rest = g.getAttribute('position').clone()
    untanglePleats(g,true)
    expect(g.getAttribute('position').array).toEqual(rest.array)
    const step = pleatContact(g,[],[new T.Matrix4(),new T.Matrix4(),new T.Matrix4()])!
    expect(step().self).toBe(0)
    expect(g.getAttribute('position').array).toEqual(rest.array)
  })

  it('两片褶边共用缝线一端，修整后合拢另一端的残余穿插并保留独立 UV', () => {
    // Two four-triangle fans share vertex 2. A tab on the first fan
    // catches in the second fan when the two tips drift apart.
    const vertices = [0,0,0, 1,0,0, 20,0,0,
      3,24,-6, -19,-6,-1, -5,-26,5, 3,16,-2, -29,3,1, 7,-24,3,
      4,-15,18, -9,-2,19].map(mm => mm * .001)
    const indices = [0,2,3, 0,3,4, 0,4,5, 0,5,2, 1,2,6, 1,6,7, 1,7,8, 1,8,2, 0,9,10]
    const g = cloth(vertices,indices)
    const uv = new T.Float32BufferAttribute(new Float32Array(22),2)
    uv.setX(1,1)
    g.setAttribute('uv',uv)
    untanglePleats(g,true)
    const at = (i: number) => new T.Vector3().fromBufferAttribute(g.getAttribute('position'),i)
    expect(at(0)).toEqual(at(1))
    expect(uv.getX(0)).toBe(0)
    expect(uv.getX(1)).toBe(1)
    expect(Array.from(g.index!.array)).toEqual(indices)
    for (let i = 0; i < indices.length; i += 3) {
      const tri = new T.Triangle(at(indices[i]),at(indices[i+1]),at(indices[i+2]))
      expect(tri.getArea()).toBeGreaterThan(1e-9)
    }
    for (let i = 0; i < vertices.length/3; i++) {
      expect(at(i).distanceTo(new T.Vector3().fromArray(vertices,i*3))).toBeLessThan(.018001)
    }
  })

  it('仅共享一个焊点的裙褶也能沿对边互穿，修整时保持接缝和共面邻面', () => {
    const corner = [0,.8,0]
    const positions = [...corner, -.02,.84,0, .02,.84,0,
      ...corner, 0,.82,-.001, 0,.82,.001, 0,.78,0]
    const g = cloth(positions,[0,1,2,3,4,5,0,2,6])
    const pos = g.getAttribute('position')
    const at = (i: number) => new T.Vector3().fromBufferAttribute(pos,i)
    function pierced() {
      const a = at(4), b = at(5)
      const hit = new T.Ray(a,b.clone().sub(a).normalize())
        .intersectTriangle(at(0),at(1),at(2),false,new T.Vector3())
      return !!hit && hit.distanceTo(a) < a.distanceTo(b)
    }
    expect(pierced()).toBe(true)
    const fixed = at(6)
    untanglePleats(g)
    expect(pierced()).toBe(false)
    expect(at(0)).toEqual(at(3))
    expect(at(6)).toEqual(fixed)
    for (let i = 0; i < pos.count; i++)
      expect(at(i).distanceTo(new T.Vector3().fromArray(positions,3*i))).toBeLessThan(.014001)
  })

  it('小片布的候选面每步刷新，衬层移近时不等下一轮', () => {
    const skirt = cloth([...front, ...front.map((x,i) => i%3 === 0 ? x+.1 : x)], [0,1,2,3,4,5], 2)
    const lining = cloth(fold,[0,1,2],1)
    const matrices = [new T.Matrix4(),new T.Matrix4().makeTranslation(.1,0,.012),new T.Matrix4()]
    const step = pleatContact(skirt,[lining],matrices)!
    expect(step().layer).toBe(0)
    expect(step().layer).toBe(0)
    matrices[1].makeTranslation(.1,0,0)
    expect(step().layer).toBe(1)
    expect(skirt.getAttribute('position').getZ(0)).toBe(0)
    expect(Math.abs(skirt.getAttribute('position').getZ(3))).toBeGreaterThan(.001)
  })

  it('蒙皮后共用焊点的两褶对边相交时修正，解除时回到初始坐标', () => {
    const corner = [0,.8,0]
    const g = cloth([...corner,-.02,.84,0,.02,.84,0,...corner,0,.82,.0003,0,.83,.0008],
      [0,1,2,3,4,5])
    // Both render copies of the common vertex follow the same fixed joint.
    g.getAttribute('skinIndex').setX(3,0)
    const matrices = [new T.Matrix4(),new T.Matrix4()]
    const step = pleatContact(g,[],matrices)!
    const pos = g.getAttribute('position'), rest = pos.clone()
    const at = (i: number) => new T.Vector3().fromBufferAttribute(pos,i)
      .applyMatrix4(matrices[g.getAttribute('skinIndex').getX(i)])
    const pierces = () => {
      const a = at(4), b = at(5)
      const hit = new T.Ray(a,b.clone().sub(a).normalize()).intersectTriangle(at(0),at(1),at(2),false,new T.Vector3())
      return !!hit && hit.distanceTo(a) < a.distanceTo(b)
    }
    expect(step().self).toBe(0)
    matrices[1].makeTranslation(0,0,-.0005)
    expect(pierces()).toBe(true)
    expect(step().self).toBeGreaterThan(0)
    expect(pierces()).toBe(false)
    expect(at(0)).toEqual(at(3))
    const corrected = pos.clone()
    step()
    expect(pos.array).toEqual(corrected.array)
    matrices[1].identity()
    expect(step().self).toBe(0)
    expect(pos.array).toEqual(rest.array)
  })

  it('大网格最多四步重查一次，衬层瞬移时立即重查', () => {
    const vertices = Array.from({length:128},(_,i) =>
      front.map((value,j) => j%3 === 0 ? value + .1*i : value)).flat()
    const skirt = cloth(vertices, Array.from({length:3*128},(_,i) => i), 2)
    const matrices = [new T.Matrix4(),new T.Matrix4().makeTranslation(0,0,.025),new T.Matrix4()]
    const step = pleatContact(skirt,[cloth(fold,[0,1,2],1)],matrices)!
    expect(step().layer).toBe(0)
    expect(step().layer).toBe(0)
    matrices[1].identity()
    expect(Array.from({length:4},() => step().layer)).toContain(1)
    // A slow display still owes all four strips the final pose.
    matrices[1].makeTranslation(0,0,.025)
    expect(step(4).layer).toBe(0)
    matrices[1].identity()
    expect(step(4).layer).toBe(1)
    matrices[1].makeTranslation(0,0,.2)
    expect(step().layer).toBe(0)
    matrices[1].identity()
    expect(step().layer).toBe(1)
  })

  it('夹层中的修正检查相邻两张布，防止在另一侧引入新交叉', () => {
    // A 0.45 mm trial would pierce the second sheet. The tip must leave
    // the first one without pushing either of the two outer sheets.
    const upper = front.map((value,i) => i%3 === 2 ? value+.00032 : value)
    const pleat = [0,.805,-.00005, 0,.806,.00022, 0,.815,.00022]
    const g = cloth([...front,...upper,...pleat],[0,1,2,3,4,5,6,7,8])
    const step = pleatContact(g,[],[new T.Matrix4(),new T.Matrix4(),new T.Matrix4()])!
    const pos = g.getAttribute('position')
    expect(step().self).toBeGreaterThan(0)
    for (const i of [6,7,8]) {
      expect(pos.getZ(i)).toBeGreaterThan(0)
      expect(pos.getZ(i)).toBeLessThan(.00032)
    }
    for (const i of [0,1,2]) {
      expect(pos.getZ(i)).toBe(0)
      expect(pos.getZ(i+3)).toBeCloseTo(.00032,8)
    }
  })

  it('褶面压近后仍检查外圈保护带，拒绝把交叉推到背面的候选', () => {
    const upper = front.map((v,i) => i%3 === 2 ? v+.0018 : v)
    const pleat = [0,.805,-.00041, 0,.806,.00022, 0,.815,.00022]
    const g = cloth([...front,...upper,...pleat],[0,1,2,3,4,5,6,7,8])
    const matrices = [new T.Matrix4(),new T.Matrix4().makeTranslation(0,0,-.00148),new T.Matrix4()]
    const step = pleatContact(g,[],matrices)!
    const pos = g.getAttribute('position')
    expect(step().self).toBeGreaterThan(0)
    // The 0.8 mm correction would clear the front but pierce the back.
    for (const i of [6,7,8]) expect(pos.getZ(i)).toBeLessThan(.00032)
    matrices[1].identity()
    step()
    expect(pos.getZ(6)).toBeGreaterThan(0)
    expect(pos.getZ(6)).toBeLessThan(.0018)
  })

  it('深陷的褶角在 2 mm 限幅内退出，固定姿态不累计位移', () => {
    const pleat = [0,.805,-.00171, 0,.806,.00022, 0,.815,.00022]
    const g = cloth([...front,...pleat],[0,1,2,3,4,5])
    const step = pleatContact(g,[],[new T.Matrix4(),new T.Matrix4()])!
    const pos = g.getAttribute('position')
    expect(step().self).toBeGreaterThan(0)
    const z = pos.getZ(3)
    expect(z).toBeGreaterThan(0)
    expect(z+.00171).toBeLessThanOrEqual(.002)
    step()
    expect(pos.getZ(3)).toBe(z)
  })

  it('只松弛交叉局部，保留背面副本、UV、索引和无关顶点', () => {
    const far = front.map((x,i) => i%3 === 0 ? x+2 : x)
    const index = [0,1,2,3,4,5,8,7,6,9,10,11]
    const g = cloth([...front,...fold,...front,...far],index)
    const pos = g.getAttribute('position'), before = pos.clone()
    const uv = new T.Float32BufferAttribute(new Float32Array(pos.count*2),2)
    uv.setX(6, .9)
    g.setAttribute('uv',uv)
    untanglePleats(g)
    const at = (i: number) => new T.Vector3().fromBufferAttribute(pos,i)
    expect(at(0).distanceTo(new T.Vector3().fromBufferAttribute(before,0))).toBeGreaterThan(0)
    for (let i = 0; i < pos.count; i++)
      expect(at(i).distanceTo(new T.Vector3().fromBufferAttribute(before,i))).toBeLessThan(.014001)
    for (let i = 0; i < 3; i++) {
      expect(at(i)).toEqual(at(i+6))
      expect(at(i+9)).toEqual(new T.Vector3().fromBufferAttribute(before,i+9))
    }
    expect(uv.getX(6)).toBeCloseTo(.9)
    expect(Array.from(g.index!.array)).toEqual(index)
  })

  it('驱动不同骨骼让原本远离的两褶接触，退回时恢复且固定姿态不漂移', () => {
    const g = cloth([...front,...fold.map((x,i) => i%3 === 0 ? x+1 : x)], [0,1,2,3,4,5])
    const matrices = [new T.Matrix4(),new T.Matrix4()]
    const step = pleatContact(g, [], matrices)!
    const z = () => g.getAttribute('position').getZ(0)
    expect(step().self).toBe(0)
    matrices[1].makeTranslation(-1,0,0)
    expect(step().self).toBe(1)
    const moved = z()
    expect(moved).toBeGreaterThan(0)
    step()
    expect(z()).toEqual(moved)
    matrices[1].identity()
    expect(step().self).toBe(0)
    expect(z()).toBe(0)
  })

  it('间隙内的候选面只在实际穿越时受力，蒙皮缩放后仍沿世界法向分离', () => {
    const skirt = cloth(front,[0,1,2]), lining = cloth(fold,[0,1,2],1)
    const matrices = [new T.Matrix4().makeScale(1,1,2), new T.Matrix4().makeTranslation(0,0,.0011)]
    const step = pleatContact(skirt,[lining],matrices)!
    const z = () => skirt.getAttribute('position').getZ(0)
    expect(step().layer).toBe(0)
    expect(z()).toBe(0)
    matrices[1].identity()
    expect(step().layer).toBe(1)
    expect(Math.abs(z()*2)).toBeCloseTo(.00125, 7)
    matrices[1].makeTranslation(0,0,.03)
    expect(step().layer).toBe(0)
    expect(z()).toBe(0)
  })

  it('衣层接触只修正裙面，奇异矩阵与空索引保持稳定', () => {
    const skirt = cloth(front,[0,1,2]), lining = cloth(fold,[0,1,2],1)
    const matrices = [new T.Matrix4(),new T.Matrix4()]
    const step = pleatContact(skirt,[lining],matrices)!
    expect(step()).toEqual({ self:0, layer:1 })
    expect(Math.abs(skirt.getAttribute('position').getZ(0))).toBeGreaterThan(.001)
    expect(lining.getAttribute('position').getZ(1)).toBeCloseTo(-.001)
    matrices[0].makeScale(1,1,0)
    step()
    expect(skirt.getAttribute('position').getZ(0)).toBe(0)
    expect(pleatContact(new T.BufferGeometry(), [], matrices)).toBeUndefined()
  })
})
