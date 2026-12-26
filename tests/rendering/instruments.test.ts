import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { color, type SceneBody, vec3 } from '../../src/contracts'
import { createBodies } from '../../src/rendering/bodies'
import { instrumentGeometry } from '../../src/rendering/instruments'
import { sharedUniforms } from '../../src/rendering/shared'
import { createTrails } from '../../src/rendering/trails'
import { freightCrate, veinedStone, woodLoad } from '../../src/field/cargo'

it('keeps crate fittings and mineral veins inside the unit collision envelopes', () => {
  for (const build of [freightCrate, veinedStone]) {
    const g = build()
    const p = g.getAttribute('position')
    expect(g.getAttribute('color').count).toBe(p.count)
    let bound = 0
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      bound = Math.max(bound, build === freightCrate
        ? Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) : Math.hypot(x, y, z))
    }
    expect(bound).toBeCloseTo(.5, 6)
    g.dispose()
  }
})

it.each(['logs','slats'] as const)('货物 %s 的扎带、木纹和包角始终在可选中范围内', kind => {
  const material = new MeshStandardMaterial()
  const geometry = woodLoad(kind, material)
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  for (const side of ['x','y','z'] as const) {
    expect(box.min[side]).toBeGreaterThanOrEqual(-.5)
    expect(box.max[side]).toBeLessThanOrEqual(.5)
    expect(box.max[side] - box.min[side]).toBeGreaterThan(.91)
  }
  const normals = geometry.getAttribute('normal')
  let shortest = 1
  for (let i=0;i<normals.count;i++) shortest = Math.min(shortest,
    Math.hypot(normals.getX(i),normals.getY(i),normals.getZ(i)))
  expect(shortest).toBeCloseTo(1, 5)
  geometry.dispose()
  material.dispose()
})

async function instruments() {
  const file = await readFile(new URL('../../src/rendering/assets/instruments.glb', import.meta.url))
  const model = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')
  return instrumentGeometry(model.scene)
}

function target(): SceneBody {
  return {
    role: 'test', shape: 'Cube', size: .42, damage: 48, thermalJ: 256,
    position: vec3(1, 2, 3), rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: vec3(0, 0, 0), color: color(1, .8, .4),
    handle: { kind: 'Entity', id: 4, generation: 1 },
  }
}

describe('工坊仪器与热尾迹', () => {
  it('载入真实 GLB，逐点检查边界和八棱晶体锥度', async () => {
    const { dial, cradle } = await instruments()
    for (const geo of [dial, cradle]) {
      geo.computeBoundingBox()
      expect(geo.boundingBox!.max.x).toBeCloseTo(1)
      expect(geo.boundingBox!.min.z).toBeCloseTo(-1)
      expect(geo.boundingBox!.max.y).toBeCloseTo(geo === dial ? 1 : 1.275 / .76)
      const p = geo.getAttribute('position')
      let outside = 0
      for (let i = 0; i < p.count; i++) {
        const x = Math.abs(p.getX(i)), y = Math.abs(p.getY(i)), z = Math.abs(p.getZ(i))
        const max = Math.max(x, z)
        if (geo === dial) outside = Math.max(outside, max - 1, y - 1)
        else {
          const radius = max + Math.tan(Math.PI / 8) * Math.min(x, z)
          outside = Math.max(outside, radius - 1 + Math.max(0, y - .46) / (1.275 / .76 - .46))
        }
      }
      expect(outside).toBeLessThan(.00001)
    }
  })

  it('读数取自物理帧，安装后仅替换场景靶，重置即隐藏', async () => {
    const scene = new Scene(), common = sharedUniforms(), b = createBodies(scene, common)
    const body = target()
    b.update([body], null)
    b.commit()
    const assets = await instruments()
    b.install(assets)
    b.update([body, { ...body, role: 'summoned' }], null)
    b.commit()
    const dial = scene.children.find(o => o instanceof Mesh && o.geometry === assets.dial) as InstancedMesh
    expect(dial.count).toBe(1)
    expect(dial.geometry.getAttribute('readings').getX(0)).toBe(48)
    expect(dial.geometry.getAttribute('surfaceState').getX(0)).toBe(0)
    const matrix = new Matrix4()
    dial.getMatrixAt(0, matrix)
    expect(matrix.elements[0]).toBeCloseTo(.42)
    expect(matrix.elements.slice(12, 15)).toEqual([1, 2, 3])
    b.update([], null)
    b.commit()
    expect(dial.visible).toBe(false)
    common.uNoise.value.dispose()
  })

  it('热量仅增大辉光和尾迹，等离子体保留 4.5 厘米半径，尾迹最多 8 段', () => {
    const scene = new Scene(), common = sharedUniforms(), b = createBodies(scene, common)
    const trails = createTrails(scene, common)
    const plasma: SceneBody = { ...target(), role: 'summoned', shape: 'Plasma', size: .045, thermalJ: 0 }
    b.update([plasma], null)
    const cold = b.glow.instanceMatrix.getX(0)
    plasma.thermalJ = 512
    b.update([plasma], null)
    b.commit()
    expect(b.glow.instanceMatrix.getX(0)).toBeGreaterThan(cold)
    const core = scene.children.find(o => o instanceof InstancedMesh && o.visible && !o.material.transparent) as InstancedMesh
    expect(core.instanceMatrix.getX(0)).toBeCloseTo(.045)
    for (let i = 0; i < 30; i++) {
      plasma.position = vec3(i * 2, 1, 0)
      trails.sync([plasma], i)
    }
    trails.upload([plasma])
    const trail = scene.children.find(o => o instanceof Mesh && !(o instanceof InstancedMesh)) as Mesh
    expect(trail.geometry.drawRange.count).toBe(8 * 6)
    expect(trail.geometry.getAttribute('position').getX(0)).toBe(58)
    common.uNoise.value.dispose()
  })
})
