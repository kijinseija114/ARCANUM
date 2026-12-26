import * as T from 'three'
import type { Loadout } from '../equipment'
import { Atelier, aqua, cloth, gem, gold, gunmetal, metal, side, silver, steel, sun, teal } from './atelier'
import type { KksLight } from './kksSurface'
import { wingedHelm, wizardHat } from './portrait'
import { illustration } from './shading'
import { astralBelt, astralCuff, astralYoke } from './kksAstral'
import { areaColour, resolvePieces, type PaintArea, type Style } from './wardrobe'

// The exported coordinate stays intact. Fit the village's gear to the
// scaled rest pose before the model is attached to a moving character.
function cuirass(g: Atelier, short = false) {
  // The separate corset sweeps up to 1.344 m in this frame on a
  // turning cast. End the breastplate above it when a belt is worn.
  const lower: [number, number, number][] = short ? [[1.354,.145,.141]] :
    [[1.22,.125,.101],[1.265,.115,.097],[1.338,.143,.14]]
  g.loft(0, steel, [...lower, [1.365, .144, .14], [1.408, .15, .118],
    [1.457, .14, .09, 0, .01], [1.486, .065, .072, 0, .012]], metal, 24)
  if (short) {
    g.loft(0, gunmetal, [[1.351,.148,.144],[1.369,.148,.144]], metal, 24)
    g.loft(0, gold, [[1.353,.15,.146],[1.36,.15,.146]], metal, 24)
  } else {
    g.loft(0, gunmetal, [[1.212, .128, .105], [1.256, .122, .103]], metal)
    g.loft(0, gold, [[1.247, .125, .105], [1.257, .123, .105]], metal)
  }
  for (const s of side) {
    g.oval(0, gunmetal, [s * .14, 1.431, .016], .076, .058, .095, metal)
    g.oval(0, silver, [s * .143, 1.451, .016], .072, .053, .093, metal)
    g.loft(0, gold, [[1.425, .078, .098, s * .14, .016],
      [1.438, .078, .098, s * .14, .016]], metal)
    if (!short) g.cord(0, silver, [[0, 1.26, -.103, .006], [s * .072, 1.347, -.123, .009],
      [s * .119, 1.425, -.067, .006]])
    g.cord(0, gold, [[0, 1.38, -.137, .006], [s * .065, 1.425, -.09, .006],
      [s * .102, 1.472, -.034, .006]])
  }
  const y = short ? 1.392 : 1.357
  g.star(0, sun, [0, y, -.141], .042, short ? .04 : .054, .009)
  g.star(0, teal, [0, y, -.15], .02, short ? .027 : .034, .008, gem)
}

function mantle(g: Atelier) {
  // Two overlapping tiers with a narrow brass hem and a set stone.
  const pine = 0x104655, jade = 0x17867e
  g.loft(0, pine, [[1.356, .218, .15], [1.42, .199, .129, 0, .012],
    [1.47, .166, .103, 0, .013], [1.501, .077, .082, 0, .015]], cloth, 24)
  g.loft(0, gold, [[1.36, .22, .151], [1.369, .217, .149, 0, .002]], metal, 24)
  g.loft(0, jade, [[1.405, .213, .137, 0, .009], [1.469, .175, .112, 0, .011],
    [1.505, .075, .081, 0, .012]], cloth, 24)
  g.loft(0, sun, [[1.405, .215, .139, 0, .009], [1.412, .212, .137, 0, .009]], metal, 24)
  g.loft(0, pine, [[1.462, .116, .112, 0, .013], [1.51, .077, .081, 0, .013]], cloth)
  g.star(0, gold, [0, 1.421, -.126], .045, .048, .01)
  g.oval(0, aqua, [0, 1.421, -.135], .014, .02, .009, gem)
  for (const s of side) {
    g.cord(0, gold, [[s*.018, 1.424, -.122, .0025], [s*.078, 1.437, -.106, .003],
      [s*.121, 1.462, -.075, .0025]], metal, 5)
    g.star(0, sun, [s*.122, 1.461, -.075], .012, .017, .003)
    for (let i = 0; i < 5; i++) {
      const a = .27 + i*.53
      g.star(0, gold, [s*.218*Math.sin(a), 1.385, .007-.149*Math.cos(a)], .006, .011, .004)
    }
  }
}

// Relative to the PMX shin joint, in native metres. The top and bottom
// rims clear the flexing knee and the two independently skinned boots.
function greave(g: Atelier) {
  g.loft(0, gunmetal, [[-.301,.035,.04,0,-.022],[-.23,.043,.049,0,-.027],
    [-.134,.05,.059,0,-.031],[-.049,.048,.056,0,-.023]], metal)
  g.loft(0, steel, [[-.27,.041,.048,0,-.025],[-.171,.052,.063,0,-.031],
    [-.112,.054,.066,0,-.03],[-.062,.052,.059,0,-.023]], metal)
  for (const [y, x, z] of [[-.283,.04,.047],[-.073,.055,.062]]) {
    g.loft(0, gold, [[y,x,z,0,-.023],[y+.012,x,z,0,-.023]], metal)
  }
  g.cord(0, silver, [[0,-.27,.024,.004],[0,-.17,.031,.006],[0,-.09,.036,.005]], metal, 4)
  g.star(0, gold, [0,-.115,.037], .025,.035,.006)
  g.oval(0, teal, [0,-.115,.042], .011,.017,.005, gem)
}

// Work along +Y, then align the axis with the left or right forearm in
// bind space. Leave the wrist and elbow joints free to turn independently.
function bracer(g: Atelier) {
  g.loft(0, gunmetal, [[.021,.036],[.048,.041],[.128,.034],[.178,.032]], metal)
  g.loft(0, steel, [[.032,.045],[.063,.043],[.124,.039],[.158,.036]], metal)
  for (const [y, radius] of [[.026,.046],[.15,.038]]) {
    g.loft(0, gold, [[y,radius],[y+.009,radius]], metal)
  }
  for (const s of side) {
    g.cord(0, silver, [[0,.033,.043*s,.004],[0,.106,.04*s,.004],[0,.153,.036*s,.003]])
    g.star(0, sun, [0,.088,.042*s], .023,.036,.005)
    g.oval(0, teal, [0,.088,.046*s], .009,.014,.005, gem)
  }
}

function sash(g: Atelier) {
  const pine = 0x0b3745, jade = 0x177472
  g.loft(0, pine, [[-.008,.13,.093,0,-.012],[.024,.116,.085,0,-.009],
    [.067,.107,.082,0,-.004]], cloth, 32)
  g.loft(0, jade, [[.009,.126,.093,0,-.01],[.039,.115,.086,0,-.007]], cloth, 32)
  g.loft(0, gold, [[-.01,.132,.096,0,-.012],[-.003,.13,.095,0,-.011]], metal, 32)
  g.loft(0, gold, [[.059,.111,.085,0,-.005],[.065,.11,.084,0,-.004]], metal, 32)
  for (const s of side) {
    g.cord(0, sun, [[s*.018,.03,.086,.002],[s*.062,.009,.075,.002],
      [s*.109,.031,.034,.002]], metal, 8)
    g.star(0, sun, [s*.061,.008,.078], .008,.017,.004)
  }
  g.star(0, gold, [0,.023,.087], .042,.055,.008)
  g.oval(0, aqua, [0,.023,.095], .012,.019,.006, gem)
}

// Outfit 04 packs the left and right bell sleeves into two contiguous
// index ranges. In the exported +Z bind pose the staff arm is on -X.
// Verify the split before touching drawRange. It clips ink and colour
// together and keeps the original skin, seams and indices intact.
function separateSleeves(mesh?: T.Object3D) {
  if (!(mesh instanceof T.SkinnedMesh)) return
  const geometry = mesh.geometry, index = geometry.index
  if (!index) return
  const p = geometry.getAttribute('position')
  let split = 0
  for (let i=0; i<index.count; i++) {
    const x = p.getX(index.getX(i))
    if (x < 0 && !split) split = i
    if (!x || (x > 0 && split)) return
  }
  if (!split || split%3 !== 0) return
  return (left: boolean, right: boolean) => {
    const start = left ? 0 : split
    geometry.setDrawRange(start,(right ? index.count : split)-start)
    mesh.visible = left || right
  }
}

export function elainaEquipment(head: T.Bone, spine: T.Bone, hips: T.Bone, { tip, flash, tint, light }: KksLight,
  model?: T.Group) {
  const trims: ((fabric: number, style?: Style) => void)[] = []
  function piece(name: string, area: PaintArea, draw: (g: Atelier) => void) {
    const g = new Atelier(false)
    draw(g)
    // Unlike the original avatar, these pieces are bone children. Convert
    // the world-space staff tip into the frame expected by illustration.
    const crystal = new T.Vector3()
    const mesh = new T.Mesh(g.geometry().geometry, illustration(g.pose, crystal, flash, tint, light))
    mesh.onBeforeRender = () => { mesh.worldToLocal(crystal.copy(tip)) }
    // Keep gilt and silver intact. Always return to the original vertex
    // colours before dyeing again, so successive changes are lossless.
    const pigment = mesh.geometry.getAttribute('pigment')
    const ink = pigment.array.slice()
    let active = 0
    trims.push((base, style) => {
      const fabric = areaColour(base, area, style)
      if (active === fabric) return
      active = fabric
      const shade = fabric === 1 ? [2.6, .32, .63] : fabric === 3 ? [.14,1.23,.84] : [.93, .56, 2.7]
      for (let i = 0; i < pigment.count; i++) {
        const j = i * 4
        if (ink[j+3] !== cloth && ink[j+3] !== gem) continue
        const value = .21*ink[j] + .72*ink[j+1] + .07*ink[j+2]
        if (fabric) pigment.setXYZ(i, value*shade[0], value*shade[1], value*shade[2])
        else pigment.setXYZ(i, ink[j], ink[j+1], ink[j+2])
      }
      pigment.needsUpdate = true
    })
    mesh.name = name
    mesh.visible = false
    return mesh
  }
  const wizard = piece('VillageWizardHat', 'crown', g => wizardHat(g, 0, 0))
  wizard.geometry.translate(0, -1.768, -.016)
  wizard.scale.setScalar(.68)
  // Tilt the hanging gems clear of the line of sight.
  wizard.rotation.set(-.09, Math.PI, 0)
  wizard.position.set(0, .146, .003)
  const helm = piece('VillageWingedHelm', 'crown', g => wingedHelm(g, 0))
  helm.geometry.translate(0, -1.664, -.021)
  // Leave room under the band for the loose side locks during a turn.
  helm.scale.set(.73, .68, .72)
  helm.rotation.y = Math.PI
  helm.position.set(0, .115, 0)
  head.add(wizard, helm)
  const plate = piece('VillageCuirass', 'collar', cuirass), robe = piece('VillageMantle', 'collar', mantle)
  const shortPlate = piece('VillageGorget', 'collar', g => cuirass(g,true))
  spine.attach(plate)
  spine.attach(shortPlate)
  spine.attach(robe)
  const belt = piece('VillageSash', 'waist', sash)
  const waist = hips.getObjectByName('cf_j_spine01') ?? hips
  // Leave 12 mm below the star's lowest tip for the flexing waistband.
  belt.position.set(0, .044, .008)
  belt.scale.set(.91, 1, 1.04)
  waist.add(belt)
  const sleeves = model?.getObjectByName('Elaina__cf_m_magic_gloves_11594')
  const separate = separateSleeves(sleeves)
  const bow = model?.getObjectByName('Elaina__acs_m_ribon01_7474')
  const yoke = piece('AstralYoke', 'collar', astralYoke)
  const corset = piece('AstralBelt', 'waist', astralBelt)
  spine.attach(yoke)
  corset.position.copy(belt.position)
  corset.scale.copy(belt.scale)
  waist.add(corset)
  const arms = ['L', 'R'].map(side => {
    const forearm = hips.getObjectByName('cf_j_forearm01_' + side)
    if (!forearm) return
    const panel = side === 'R' ? 'staffCuff' : 'cuffs'
    const guard = piece('VillageBracer' + side, panel, bracer)
    guard.rotation.z = side === 'L' ? -Math.PI/2 : Math.PI/2
    const cuff = piece('AstralCuff' + side, panel, astralCuff)
    cuff.rotation.z = guard.rotation.z
    forearm.add(guard, cuff)
    return { guard, cuff }
  })
  const greaves = ['L', 'R'].map(side => {
    const shin = hips.getObjectByName('cf_j_leg01_' + side)
    if (!shin) return
    const armour = piece('VillageGreave' + side, side === 'R' ? 'rightBoot' : 'boots', greave)
    shin.add(armour)
    return armour
  })
  return (loadout: Loadout, fabric = 0, formal = false, style?: Style) => {
    for (const tint of trims) tint(fabric, style)
    wizard.visible = loadout.head === 'wizard'
    helm.visible = loadout.head === 'helm'
    const parts = resolvePieces(loadout.body, formal, style)
    plate.visible = parts.collar === 'plate' && parts.waist === 'none'
    shortPlate.visible = parts.collar === 'plate' && parts.waist !== 'none'
    robe.visible = parts.collar === 'robe'
    yoke.visible = parts.collar === 'astral'
    if (bow) bow.visible = parts.collar === 'travel'
    belt.visible = parts.waist === 'robe'
    corset.visible = parts.waist === 'astral'
    const left = parts.cuffs
    const right = separate && style?.staffCuff && style.staffCuff !== 'auto' ? style.staffCuff : left
    if (separate) separate(left === 'travel', right === 'travel')
    else if (sleeves) sleeves.visible = left === 'travel'
    arms.forEach((arm,i) => {
      if (!arm) return
      const sleeve = i ? right : left
      arm.cuff.visible = sleeve === 'astral'
      arm.guard.visible = sleeve === 'plate'
    })
    greaves.forEach((greave,i) => {
      if (greave) greave.visible = (i ? parts.rightBoot : parts.boots) === 'plate'
    })
    return parts
  }
}
