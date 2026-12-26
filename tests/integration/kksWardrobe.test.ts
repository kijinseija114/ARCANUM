import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { elainaEquipment } from '../../src/field/avatar/kksEquipment'
import { expression, fringeDepth } from '../../src/field/avatar/kksPortrait'
import { bindWardrobe, wardrobe } from '../../src/field/avatar/wardrobe'
import { defaultLoadout } from '../../src/field/equipment'

it('projects only the foremost lock at the brow, ignoring the rear hair and degenerate faces', () => {
  const model = new T.Group()
  function strand(z: number, front = true) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute([
      -.04,1.44,z, .04,1.44,z, 0,1.52,z,
    ], 3))
    geo.setIndex([2,1,0,0,0,0])
    const mesh = new T.SkinnedMesh(geo)
    mesh.name = front ? 'Elaina__cf_m_hair_f_a' : 'Elaina__cf_m_hair_b_b'
    model.add(mesh)
  }
  strand(.088)
  strand(.053)
  strand(.122, false)
  const map = fringeDepth(model)
  const { data, width } = map.image
  expect(data[96*width + 96]).toBe(176)
  expect(data[0]).toBe(0)
  map.dispose()
})

it('lets the casting gaze settle before release, while a full blink always wins', () => {
  const pose = (t: number, cast: number, blink = 0) => expression(new T.Vector4(), t, cast, blink)
  const glance = pose(1.3, -1)
  expect(glance.x).toBeGreaterThan(0)
  expect(pose(4.6, -1).x).toBeLessThan(0)
  expect(pose(14, -1)).toEqual(glance)
  const focused = pose(1.3, .42)
  expect(focused.x).toBe(0)
  expect(focused.z).toBe(1)
  expect(focused.w).toBeCloseTo(.21)
  expect(pose(1.3, .42, 1).w).toBe(1)
  expect(pose(1.3, 1)).toEqual(glance)
})

it('changes sleeve geometry with the armour and resets dyed cloth and stones without changing metal', () => {
  const root = new T.Group(), hips = new T.Bone(), spine = new T.Bone(), head = new T.Bone()
  const sleeves = new T.Group()
  sleeves.name = 'Elaina__cf_m_magic_gloves_11594'
  root.add(hips, sleeves)
  hips.add(spine)
  spine.name = 'cf_j_spine01'
  spine.add(head)
  for (const side of ['L', 'R']) {
    const elbow = new T.Bone()
    elbow.name = 'cf_j_forearm01_' + side
    spine.add(elbow)
  }
  const equip = elainaEquipment(head, spine, hips, {
    tip: new T.Vector3(), flash: { value: 0 }, tint: { value: new T.Matrix3() },
  }, root)
  const belt = root.getObjectByName('VillageSash') as T.Mesh
  const trim = belt.geometry.getAttribute('pigment')
  const original = trim.array.slice()
  expect(belt.parent).toBe(spine)
  equip({ ...defaultLoadout, body: 'plate' })
  expect(sleeves.visible).toBe(false)
  for (const side of ['L', 'R']) {
    const arm = root.getObjectByName('VillageBracer' + side)!
    expect(arm.parent?.name).toBe('cf_j_forearm01_' + side)
    expect(arm.visible).toBe(true)
  }
  equip({ ...defaultLoadout, body: 'robe' }, 1)
  expect(sleeves.visible && belt.visible).toBe(true)
  expect(root.getObjectByName('VillageBracerL')!.visible).toBe(false)
  expect(trim.array).not.toEqual(original)
  for (let j = 0; j < original.length; j += 4) {
    if (original[j+3] === 1) expect(trim.array[j]).toBe(original[j])
  }
  equip(defaultLoadout, 2)
  equip(defaultLoadout)
  expect(trim.array).toEqual(original)
  expect(belt.visible).toBe(false)
})

it('remembers the fabric through a model switch, then clears it on leaving the village', async () => {
  vi.stubGlobal('window', { location: { search: '?avatar=kks' } })
  const tint = vi.fn(), draw = vi.fn()
  const unbind = bindWardrobe(async () => {}, draw, tint)
  try {
    await Promise.resolve()
    wardrobe.dye('rose')
    expect(tint).toHaveBeenLastCalledWith('rose')
    wardrobe.select('native')
    await Promise.resolve()
    wardrobe.dye('indigo')
    wardrobe.select('elaina')
    await Promise.resolve()
    expect(wardrobe.read()).toEqual({ current: 'elaina', fabric: 'rose' })
    expect(tint).toHaveBeenLastCalledWith('rose')
    const canvas = {} as HTMLCanvasElement
    wardrobe.preview(canvas, defaultLoadout, 'back', Math.PI/3)
    expect(draw).toHaveBeenCalledWith(canvas, defaultLoadout, 'back', Math.PI/3)
  } finally {
    unbind()
    vi.unstubAllGlobals()
  }
  expect(wardrobe.read()).toEqual({ current: 'native' })
})
