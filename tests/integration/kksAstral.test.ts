import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { astralTrain } from '../../src/field/avatar/kksAstral'
import { elainaEquipment } from '../../src/field/avatar/kksEquipment'
import { fringeShadows } from '../../src/field/avatar/kksPortrait'
import { bindWardrobe, followGear, silhouette, wardrobe } from '../../src/field/avatar/wardrobe'
import { defaultLoadout } from '../../src/field/equipment'

const driver = { tip: new T.Vector3(), flash: { value: 0 }, tint: { value: new T.Matrix3() } }
const style = { coat: 'astral', crown: 'none' } as const

it('keeps the cosmetic coat and hat independent from the saved equipment and each other', async () => {
  vi.stubGlobal('window', { location: { search: '?avatar=kks' } })
  const wear = vi.fn()
  const unbind = bindWardrobe(async () => {}, vi.fn(), vi.fn(), wear)
  try {
    const tank = Object.freeze({ ...defaultLoadout, body: 'plate', head: 'helm' } as const)
    expect(silhouette(tank, followGear)).toEqual(tank)
    expect(silhouette(tank, { coat: 'travel', crown: 'auto' })).toMatchObject({ body: 'travel', head: 'helm' })
    expect(silhouette(tank, { coat: 'auto', crown: 'wizard' })).toMatchObject({ body: 'plate', head: 'wizard' })
    expect(silhouette(tank, style)).toMatchObject({ body: 'travel', head: 'none' })
    expect(tank).toMatchObject({ body: 'plate', head: 'helm' })
    await Promise.resolve()
    wardrobe.wear(style)
    wardrobe.dye('indigo')
    expect(wardrobe.read().style).toEqual(style)
    wardrobe.select('native')
    await Promise.resolve()
    wardrobe.wear(followGear)
    wardrobe.select('elaina')
    await Promise.resolve()
    expect(wear).toHaveBeenLastCalledWith(style)
    expect(wardrobe.read()).toEqual({ current: 'elaina', fabric: 'indigo', style })
    wardrobe.wear(followGear)
    expect(wardrobe.read()).toEqual({ current: 'elaina', fabric: 'indigo' })
  } finally {
    unbind()
    vi.unstubAllGlobals()
  }
  expect(wardrobe.read()).toEqual({ current: 'native' })
})

it('swaps the train and arm pieces while following the live cloth corrections on the same skeleton', () => {
  const root = new T.Group(), hips = new T.Bone(), spine = new T.Bone(), skull = new T.Bone()
  root.add(hips)
  hips.add(spine)
  spine.add(skull)
  for (const side of ['L','R']) {
    const arm = new T.Bone()
    arm.name = 'cf_j_forearm01_' + side
    spine.add(arm)
  }
  const coat = new T.SkinnedMesh(new T.PlaneGeometry(), new T.MeshStandardMaterial({ map:new T.Texture() }))
  coat.name = 'Elaina__cf_m_top_jacket_usagiP_11134'
  coat.bind(new T.Skeleton([hips, spine, skull]))
  root.add(coat)
  const equip = elainaEquipment(skull, spine, hips, driver, root)
  const wear = astralTrain(root, [], driver, { value:3, fabric:{ value:0 } })!
  const train = root.getObjectByName('AstralTrain') as T.SkinnedMesh
  expect(train.skeleton).toBe(coat.skeleton)
  expect(train.material).not.toBe(coat.material)
  expect(train.geometry.groups).toHaveLength(2)
  expect(coat.geometry.groups).toHaveLength(0)
  coat.geometry.getAttribute('position').setX(1,.057)
  expect(train.geometry.getAttribute('position').getX(1)).toBeCloseTo(.057)
  for (const formal of [false,true,false]) {
    wear(formal)
    equip(defaultLoadout, 0, formal)
    expect(coat.visible).toBe(!formal)
    for (const part of ['Yoke','CuffL','CuffR','Belt','Train']) {
      expect(root.getObjectByName('Astral'+part)?.visible).toBe(formal)
    }
  }
})

it('projects skinned side hair in head space only at portrait range and invalidates on motion', () => {
  const root = new T.Group(), skull = new T.Bone(), lock = new T.Bone()
  skull.add(lock)
  root.add(skull)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([-.02,1.44,.05,.02,1.44,.05,0,1.52,.05],3))
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(Array(3).fill([1,0,0,0]).flat(),4))
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(Array(3).fill([1,0,0,0]).flat(),4))
  const strand = new T.SkinnedMesh(geo)
  strand.name = 'Elaina__cf_m_hair_s_02_00_5854'
  root.add(strand)
  strand.bind(new T.Skeleton([skull,lock]))
  const { map, refresh, invalidate } = fringeShadows(root, skull)
  const depth = () => map.image.data[96*192 + 96]
  expect(depth()).toBe(0)
  skull.rotation.y = Math.PI/2
  skull.position.set(.15,.46,.11)
  root.updateMatrixWorld()
  refresh(true)
  expect(depth()).toBe(100)
  const version = map.version
  refresh(true)
  expect(map.version).toBe(version)
  lock.position.z = .02
  root.updateMatrixWorld()
  invalidate()
  refresh(true)
  expect(depth()).toBe(140)
  refresh(false)
  expect(depth()).toBe(0)
  map.dispose()
})
