import { afterEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { elainaEquipment } from '../../src/field/avatar/kksEquipment'
import { expression, followTip } from '../../src/field/avatar/kksPortrait'
import { bindWardrobe, followGear, resolvePieces, wardrobe } from '../../src/field/avatar/wardrobe'
import { defaultLoadout } from '../../src/field/equipment'

const mix = { coat:'astral', crown:'helm', collar:'robe', cuffs:'plate', waist:'robe',
  hem:'regular', boots:'plate' } as const
afterEach(() => vi.unstubAllGlobals())

it('mixes five mesh groups independently and returns unspecified parts to their base outfit', () => {
  const root = new T.Group(), hips = new T.Bone(), spine = new T.Bone(), skull = new T.Bone()
  root.add(hips)
  hips.add(spine)
  spine.add(skull)
  for (const limb of ['forearm01', 'leg01']) for (const side of ['L','R']) {
    const joint = new T.Bone()
    joint.name = 'cf_j_' + limb + '_' + side
    hips.add(joint)
  }
  const bow = new T.Mesh(), sleeves = new T.Mesh()
  bow.name = 'Elaina__acs_m_ribon01_7474'
  sleeves.name = 'Elaina__cf_m_magic_gloves_11594'
  root.add(bow, sleeves)
  const equip = elainaEquipment(skull, spine, hips,
    { tip:new T.Vector3(), flash:{ value:0 }, tint:{ value:new T.Matrix3() } }, root)
  const visible = (id: string) => root.getObjectByName(id)!.visible
  const plate = Object.freeze({ ...defaultLoadout, body:'plate' } as const)
  const parts = equip(defaultLoadout, 0, true, mix)
  expect(parts).toEqual({ collar:'robe', cuffs:'plate', waist:'robe', hem:'regular',
    hosiery:'astral', boots:'plate', rightBoot:'plate' })
  for (const id of ['VillageMantle','VillageSash','VillageBracerL','VillageBracerR','VillageGreaveR'])
    expect(visible(id)).toBe(true)
  for (const id of ['AstralYoke','AstralCuffL','AstralCuffR','AstralBelt','VillageCuirass',bow.name,sleeves.name])
    expect(visible(id)).toBe(false)
  expect(equip(plate, 1, false, mix)).toEqual({ ...parts, hosiery:'plate' })
  expect(equip(plate, 1, false, { ...followGear, waist:'astral', boots:'none' }))
    .toEqual({ collar:'plate', cuffs:'plate', waist:'astral', hem:'regular',
      hosiery:'plate', boots:'none', rightBoot:'none' })
  expect(visible('VillageGreaveL')).toBe(false)
  expect(visible('VillageCuirass')).toBe(false)
  expect(visible('VillageGorget')).toBe(true)
  expect(visible('VillageSash')).toBe(false)
  expect(visible('AstralBelt')).toBe(true)
  equip(plate)
  expect(visible('VillageCuirass')).toBe(true)
  expect(visible('VillageGorget')).toBe(false)
  expect(resolvePieces('robe', false, { waist:'auto' }).waist).toBe('robe')
  equip(defaultLoadout)
  expect(bow.visible && sleeves.visible).toBe(true)
})

it('persists only an explicitly saved combination and dye between village visits', async () => {
  const localStorage = { getItem:vi.fn(), setItem:vi.fn() }
  vi.stubGlobal('window', { location:{ search:'?avatar=kks' }, localStorage })
  const dye = vi.fn(), wear = vi.fn()
  const enter = () => bindWardrobe(async () => {}, vi.fn(), dye, wear)
  let exit = enter()
  try {
    await Promise.resolve()
    wardrobe.wear(mix)
    wardrobe.dye('indigo')
    expect(localStorage.setItem).not.toHaveBeenCalled()
    wardrobe.save()
    const [[key, data]] = localStorage.setItem.mock.calls
    expect(key).toBe('arcanum.village.wardrobe.v2')
    expect(JSON.parse(data)).toEqual({ active:'first', looks:{ first:{ style:mix, fabric:'indigo' } } })
    wardrobe.wear(followGear)
    wardrobe.dye('original')
    wardrobe.restore()
    expect(dye).toHaveBeenLastCalledWith('indigo')
    expect(wear).toHaveBeenLastCalledWith(mix)
    wardrobe.wear(followGear)
    exit()
    localStorage.getItem.mockReturnValue(data)
    exit = enter()
    await Promise.resolve()
    expect(wardrobe.read()).toMatchObject({ current:'elaina', style:mix, fabric:'indigo' })
    expect(wear).toHaveBeenLastCalledWith(mix)
    expect(localStorage.setItem).toHaveBeenCalledTimes(1)
  } finally { exit() }
})

it('rejects invalid IDs and keeps the session usable when storage is blocked', async () => {
  const localStorage = { getItem:vi.fn(), setItem:() => { throw Error('blocked') } }
  vi.stubGlobal('window', { location:{ search:'?avatar=kks' }, localStorage })
  for (const bogus of ['{', JSON.stringify({ style:{ ...mix, collar:'constructor' }, fabric:'rose' }),
    JSON.stringify({ style:{ ...mix, other:'x' }, fabric:'rose' })]) {
    localStorage.getItem.mockReturnValue(bogus)
    const exit = bindWardrobe(async () => {}, vi.fn(), vi.fn())
    try {
      await Promise.resolve()
      expect(wardrobe.read()).toEqual({ current:'elaina' })
      wardrobe.wear(mix)
      wardrobe.save()
      expect(wardrobe.read()).toEqual({ current:'elaina', style:mix, writeFailed:true })
      wardrobe.restore()
      expect(wardrobe.read()).toEqual({ current:'elaina' })
    } finally { exit() }
  }
})

it('tracks the staff during wind-up, respects eyelid closure and returns to centre on release', () => {
  const aim = (x: number, y: number, z: number, cast = .29, blink = 0) => {
    const gaze = expression(new T.Vector4(), .5, cast, blink)
    followTip(gaze, new T.Vector3(x,y,z),cast)
    return gaze
  }
  expect(aim(-1,1,1).x).toBeLessThan(0)
  expect(aim(1,1,1).x).toBeGreaterThan(0)
  expect(aim(0,-1,1).y).toBeLessThan(0)
  expect(aim(100,0,.01).x).toBeLessThan(.047)
  expect(aim(-1,1,1,.29,1).x).toBe(0)
  expect(aim(1,1,-1).x).toBe(0)
  expect(aim(1,1,1,.56).x).toBe(0)
})
