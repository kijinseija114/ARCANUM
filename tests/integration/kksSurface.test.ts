import { expect, it } from 'vitest'
import * as T from 'three'
import { elainaEquipment } from '../../src/field/avatar/kksEquipment'
import { studioOutline } from '../../src/field/avatar/kksOutline'
import { paintKks } from '../../src/field/avatar/kksSurface'
import { defaultLoadout } from '../../src/field/equipment'

const driver = { tip: new T.Vector3(), flash: { value: 0 }, tint: { value: new T.Matrix3() } }

it('shares skinned indices between the colour and back-face ink passes and excludes facial cards', () => {
  const layers = Array.from({ length: 4 }, () => new T.Texture())
  for (const name of ['face_00', 'hair_f_02', 'eyeline_00_up', 'mayuge_00', 'hitomi_00', 'noseline_00']) {
    const surface = new T.MeshStandardMaterial({ map: new T.Texture(), transparent: true })
    const part = new T.SkinnedMesh(new T.PlaneGeometry(), surface)
    part.name = 'Elaina__cf_m_' + name
    paintKks(surface, part.name, layers, driver)
    studioOutline(part, surface)
    if (name.startsWith('face') || name.startsWith('hair')) {
      expect(part.geometry.groups.map(g => g.count)).toEqual([6, 6])
      const [, ink] = part.material as unknown as T.Material[]
      expect(ink.side).toBe(T.BackSide)
      expect(ink.depthWrite).toBe(false)
    } else {
      expect(part.material).toBe(surface)
      expect(part.renderOrder).toBe(2)
      if (!name.startsWith('hitomi')) {
        expect(surface.alphaTest).toBe(0)
        expect(surface.depthWrite).toBe(false)
      }
    }
  }
})

it('attaches each plate greave to its own shin and restores the original outfit', () => {
  const head = new T.Bone(), hips = new T.Bone(), spine = new T.Bone()
  const legs = ['L', 'R'].map(side => {
    const leg = new T.Bone()
    leg.name = 'cf_j_leg01_' + side
    hips.add(leg)
    return leg
  })
  const equip = elainaEquipment(head, spine, hips, driver)
  for (const body of ['plate', 'robe', defaultLoadout.body] as const) {
    equip({ ...defaultLoadout, body })
    for (const leg of legs) {
      const guard = leg.getObjectByName('VillageGreave' + leg.name.at(-1))
      expect(guard?.parent).toBe(leg)
      expect(guard?.visible).toBe(body === 'plate')
    }
  }
})
