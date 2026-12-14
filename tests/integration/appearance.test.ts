import { createHash } from 'node:crypto'
import { Scene, type BufferGeometry, type Mesh, type ShaderMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { createAvatar } from '../../src/field/avatar'
import { catalog, defaultLoadout, type Loadout } from '../../src/field/equipment'

function combinations() {
  let result: Loadout[] = [defaultLoadout]
  for (const slot of Object.keys(catalog) as (keyof Loadout)[]) {
    result = result.flatMap(set => catalog[slot].map(({ id }) => ({ ...set, [slot]: id })))
  }
  return result
}

describe('avatar equipment', () => {
  for (const low of [false, true]) {
    it(`selects distinct triangles for every combination on one rig and releases its buffers (low=${low})`, () => {
      const scene = new Scene(), avatar = createAvatar(scene, low)
      const root = scene.children[0]
      const parts = root.children as Mesh<BufferGeometry, ShaderMaterial>[]
      const model = parts.find(part => part.geometry.hasAttribute('rig'))!
      const { geometry, material } = model
      const index = geometry.getIndex()!
      const signature = () => createHash('sha256')
        .update(index.array.subarray(0, geometry.drawRange.count)).digest('hex')
      const initial = signature(), tint = material.uniforms.tint.value.clone()
      const outfits = combinations(), seen = new Set<string>()
      for (const outfit of outfits) {
        avatar.equip(outfit)
        seen.add(signature())
      }
      expect(seen.size).toBe(outfits.length)
      avatar.equip({ ...defaultLoadout, core: 'amber' })
      expect(material.uniforms.tint.value.equals(tint)).toBe(false)
      avatar.equip(defaultLoadout)
      expect(signature()).toBe(initial)
      expect(material.uniforms.tint.value.equals(tint)).toBe(true)
      const version = index.version
      avatar.equip({ ...defaultLoadout })
      expect(index.version).toBe(version)
      expect(model.geometry).toBe(geometry)
      expect(model.material).toBe(material)
      expect(geometry.getIndex()).toBe(index)

      let disposed = 0
      for (const part of parts) {
        part.geometry.addEventListener('dispose', () => disposed++)
        part.material.addEventListener('dispose', () => disposed++)
      }
      avatar.dispose()
      expect(disposed).toBe(parts.length * 2)
      expect(scene.children).toHaveLength(0)
    })
  }

  it('keeps the same release point when switching gear during a moving cast', () => {
    const scene = new Scene()
    const original = createAvatar(scene, true), equipped = createAvatar(scene, true)
    for (let i = 0; i < 60; i++) {
      const pose = { x: i / 20, z: 4 - i / 15, yaw: i / 30, speed: 5, moveX: 3, moveZ: -4,
        elapsed: i / 60, dt: 1 / 60, cast: (i % 30) / 30, ritual: i >= 30 }
      if (i === 12) equipped.equip({ body: 'plate', head: 'helm', shaft: 'reed', core: 'amber', focus: 'sun' })
      if (i === 42) equipped.equip({ body: 'robe', head: 'wizard', shaft: 'oak', core: 'sapphire', focus: 'crescent' })
      original.update(pose)
      equipped.update(pose)
      expect(equipped.tip.toArray()).toEqual(original.tip.toArray())
    }
    original.dispose()
    equipped.dispose()
  })
})
