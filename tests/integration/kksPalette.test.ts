import { afterEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { elainaEquipment } from '../../src/field/avatar/kksEquipment'
import { eyelidProfiles, irisCap } from '../../src/field/avatar/kksPortrait'
import { paintArea } from '../../src/field/avatar/kksSurface'
import { areaColour, bindWardrobe, colourArea, followGear, resolvePieces, wardrobe } from '../../src/field/avatar/wardrobe'
import { defaultLoadout } from '../../src/field/equipment'

const legacy = 'arcanum.village.wardrobe.v1', key = 'arcanum.village.wardrobe.v2'
const first = { style:{ coat:'robe', crown:'wizard' }, fabric:'rose' } as const
const second = { style:{ ...followGear, waist:'astral', dyes:{ waist:'jade' } }, fabric:'indigo' } as const

function fakeBrowser() {
  const data = new Map<string,string>()
  const localStorage = {
    getItem:(k: string) => data.get(k) ?? null,
    setItem:(k: string, v: string) => data.set(k,v),
  }
  vi.stubGlobal('window', { location:{ search:'?avatar=kks' }, localStorage })
  return data
}
const wear = vi.fn(), dye = vi.fn()
let exit: (() => void) | undefined
async function enter() {
  exit?.()
  exit = bindWardrobe(async () => {}, vi.fn(), dye, wear)
  await Promise.resolve()
}
afterEach(() => {
  exit?.()
  exit = undefined
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('loads the legacy look read-only and keeps three independent try-ons across slot changes', async () => {
  const storage = fakeBrowser()
  storage.set(legacy,JSON.stringify(first))
  await enter()
  expect(wardrobe.read()).toMatchObject({ ...first, slot:'first' })
  expect(storage.has(key)).toBe(false)
  wardrobe.switchSlot('second')
  expect(wear).toHaveBeenLastCalledWith(first.style)
  wardrobe.wear(second.style)
  wardrobe.dye(second.fabric)
  wardrobe.save()
  wardrobe.switchSlot('first')
  wardrobe.dye('jade')
  wardrobe.switchSlot('third')
  wardrobe.dye('original')
  wardrobe.wear({ ...followGear, cuffs:'plate' })
  wardrobe.save()
  wardrobe.switchSlot('first')
  expect(dye).toHaveBeenLastCalledWith('jade')
  wardrobe.restore()
  expect(dye).toHaveBeenLastCalledWith('rose')
  expect(storage.get(legacy)).toBe(JSON.stringify(first))
  expect(JSON.parse(storage.get(key)!)).toEqual({ active:'third', looks:{
    first, second, third:{ style:{ ...followGear, cuffs:'plate' }, fabric:'original' },
  } })
  await enter()
  expect(wardrobe.read()).toMatchObject({ slot:'third', style:{ cuffs:'plate' } })
  wardrobe.switchSlot('second')
  expect(wardrobe.read()).toMatchObject(second)
  wardrobe.save()
  await enter()
  expect(wardrobe.read().slot).toBe('second')
  expect(wear).toHaveBeenLastCalledWith(second.style)
  expect(dye).toHaveBeenLastCalledWith(second.fabric)
})

it('discards malformed slots individually and rejects non-palette properties', async () => {
  const storage = fakeBrowser()
  storage.set(key,JSON.stringify({ active:'first', looks:{
    first:{ ...first,style:{ ...first.style,dyes:{ boots:'constructor' } } },
    second,
    third:{ ...first,style:{ ...first.style,dyes:{ path:'other' } } },
  } }))
  await enter()
  expect(wardrobe.read().book).toEqual({ active:'second', looks:{ second } })
})

it('inherits pre-split colours and restores child overrides independently in v2', async () => {
  const storage = fakeBrowser()
  const style = { ...followGear, dyes:{ cuffs:'jade', hem:'rose', boots:'indigo' } } as const
  storage.set(key,JSON.stringify({ active:'first', looks:{ first:{ style, fabric:'rose' } } }))
  await enter()
  const inherited = wardrobe.read().style!
  const colours = (s: typeof inherited) => (['staffCuff','skirt','hosiery','rightBoot'] as const)
    .map(id => areaColour(1,id,s))
  expect(colours(inherited)).toEqual([3,1,2,2])
  const split = { ...style, hosiery:'astral', rightBoot:'none',
    dyes:{ ...style.dyes, staffCuff:'rose', skirt:'original', hosiery:'jade', rightBoot:'rose' } } as const
  wardrobe.wear(split)
  wardrobe.save()
  await enter()
  expect(wardrobe.read().style).toEqual(split)
  expect(colours(wardrobe.read().style!)).toEqual([1,0,3,1])
  expect(colours(colourArea(split,'rightBoot'))).toEqual([1,0,3,2])
  expect(colours(colourArea(split,'boots','original'))).toEqual([1,0,3,1])
  expect(paintArea('Elaina__cf_m_bot_skirt03_11284')).toBe('skirt')
  expect(paintArea('Elaina__cf_m_body')).toBe('hosiery')
  expect(paintArea('Elaina__mf_m_shoes4_11744')).toBe('boots')
})

it('separates the right greave and gem tint without recolouring the opposite leg', () => {
  const hips = new T.Bone(), spine = new T.Bone(), skull = new T.Bone()
  for (const id of ['L','R']) {
    const shin = new T.Bone()
    shin.name = 'cf_j_leg01_' + id
    hips.add(shin)
  }
  const equip = elainaEquipment(skull, spine, hips,
    { tip:new T.Vector3(), flash:{ value:0 }, tint:{ value:new T.Matrix3() } })
  const legs = ['L','R'].map(id => hips.getObjectByName('VillageGreave' + id) as T.Mesh)
  const visible = () => legs.map(leg => leg.visible)
  const colours = () => legs.map(leg => leg.geometry.getAttribute('pigment').array.slice())
  const left = { ...followGear, boots:'plate', rightBoot:'none', hosiery:'robe' } as const
  expect(equip(defaultLoadout,0,false,left).hosiery).toBe('robe')
  expect(visible()).toEqual([true,false])
  const [l,r] = colours()
  equip(defaultLoadout,0,false,{ ...left, boots:'none', rightBoot:'plate', dyes:{ rightBoot:'jade' } })
  expect(visible()).toEqual([false,true])
  expect(colours()[0]).toEqual(l)
  expect(colours()[1]).not.toEqual(r)
  equip({ ...defaultLoadout, body:'plate' })
  expect(visible()).toEqual([true,true])
  expect(colours()).toEqual([l,r])
  expect(resolvePieces('travel',true,{ hosiery:'auto' }).hosiery).toBe('astral')
  expect(resolvePieces('plate',false,{ hosiery:'travel' }).hosiery).toBe('travel')
})

it('fits corneal reflections to each iris card and skips degenerate cards', () => {
  for (const side of [-1,1]) {
    const mesh = new T.PlaneGeometry(.04,.036).translate(side*.037,1.447,.05)
    const cap = irisCap(mesh)
    expect(cap.x).toBeCloseTo(side*.037,5)
    expect(cap.y).toBeCloseTo(1.447,5)
    expect(cap.z).toBeCloseTo(.02,5)
    expect(cap.w).toBeCloseTo(.018,5)
    mesh.dispose()
  }
  expect(irisCap(new T.PlaneGeometry(0,.01)).z).toBe(0)
})

it('locks a dye or clears it independently of the cut, other dyes and the main fabric', () => {
  const first = colourArea(followGear,'cuffs','jade')
  const locked = colourArea(first,'waist','original')
  expect(areaColour(1,'waist',locked)).toBe(0)
  expect(areaColour(2,'cuffs',locked)).toBe(3)
  expect(areaColour(1,'hem',locked)).toBe(1)
  expect(colourArea(locked,'waist')).toEqual(first)
  expect(colourArea(first,'cuffs')).toEqual(followGear)
  const root = new T.Group(), hips = new T.Bone(), spine = new T.Bone(), skull = new T.Bone()
  root.add(hips)
  hips.add(spine)
  spine.add(skull)
  const equip = elainaEquipment(skull, spine, hips,
    { tip:new T.Vector3(),flash:{ value:0 },tint:{ value:new T.Matrix3() } }, root)
  const sample = (id: string) => (root.getObjectByName(id) as T.Mesh).geometry.getAttribute('pigment').array.slice()
  const original = sample('VillageSash')
  const coat = { ...defaultLoadout, body:'robe' } as const
  equip(coat,1,false,locked)
  expect(sample('VillageSash')).toEqual(original)
  const robe = sample('VillageMantle')
  equip(coat,1,false,colourArea(locked,'waist','jade'))
  expect(sample('VillageSash')).not.toEqual(original)
  expect(sample('VillageMantle')).toEqual(robe)
  equip(coat,2,false,locked)
  expect(sample('VillageSash')).toEqual(original)
  expect(sample('VillageMantle')).not.toEqual(robe)
  expect(paintArea('Elaina__cf_m_top_jacket_usagiP_11124')).toBe('upper')
  expect(paintArea('Elaina__cf_m_top_jacket_usagiP_11134')).toBe('hem')
  expect(paintArea('Elaina__astral_train')).toBe('hem')
  expect(paintArea('Elaina__acs_m_ribon01_7474')).toBe('collar')
  expect(paintArea('Elaina__cf_m_face_00')).toBeUndefined()
})

it('measures both boundaries of the moving sclera and leaves empty columns invalid', () => {
  const model = new T.Group(), g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([
    .02,1.43,.05, .05,1.43,.05, .05,1.46,.05, .02,1.46,.05,
  ],3))
  g.setIndex([0,1,2,0,2,3])
  const blink = new T.Float32BufferAttribute([0,0,0,0,0,0,0,-.03,0,0,-.03,0],3)
  blink.name = 'Blink'
  g.morphAttributes.position = [blink]
  g.morphTargetsRelative = true
  const eye = new T.SkinnedMesh(g)
  eye.name = 'Elaina__cf_m_sirome_00'
  model.add(eye)
  const map = eyelidProfiles(model)
  const {data, width} = map.image
  const gap = (row:number, col:number) => {
    const i = 2*(row*width+col)
    return .056*(data[i+1]-data[i])/255
  }
  expect(gap(0,145)).toBeCloseTo(.03,3)
  expect(gap(8,145)).toBeCloseTo(.015,3)
  expect(gap(16,145)).toBe(0)
  expect(gap(0,96)).toBeLessThan(0)
  map.dispose()
})

it('switches the casting arm independently and restores both original sleeve index ranges', () => {
  const root = new T.Group(), hips = new T.Bone(), spine = new T.Bone(), skull = new T.Bone()
  root.add(hips)
  hips.add(spine)
  spine.add(skull)
  for (const side of ['L','R']) {
    const forearm = new T.Bone()
    forearm.name = 'cf_j_forearm01_' + side
    spine.add(forearm)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([
    .2,1,0,.3,1,0,.2,1,.02, -.2,1,0,-.3,1,0,-.2,1,.02,
  ],3))
  g.setIndex([0,1,2,3,4,5])
  const mesh = new T.SkinnedMesh(g)
  mesh.name = 'Elaina__cf_m_magic_gloves_11594'
  root.add(mesh)
  const equip = elainaEquipment(skull, spine, hips,
    { tip:new T.Vector3(), flash:{ value:0 }, tint:{ value:new T.Matrix3() } }, root)
  equip(defaultLoadout,0,false,{ ...followGear, staffCuff:'plate' })
  expect(g.drawRange).toEqual({ start:0, count:3 })
  expect(root.getObjectByName('VillageBracerR')?.visible).toBe(true)
  expect(root.getObjectByName('VillageBracerL')?.visible).toBe(false)
  equip(defaultLoadout,0,false,{ ...followGear, cuffs:'astral', staffCuff:'travel' })
  expect(g.drawRange).toEqual({ start:3, count:3 })
  expect(root.getObjectByName('AstralCuffL')?.visible).toBe(true)
  expect(root.getObjectByName('AstralCuffR')?.visible).toBe(false)
  equip(defaultLoadout)
  expect(g.drawRange).toEqual({ start:0, count:6 })
  expect(g.index!.array).toEqual(new Uint16Array([0,1,2,3,4,5]))
})
