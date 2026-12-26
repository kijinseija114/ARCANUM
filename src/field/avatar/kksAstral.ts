import * as T from 'three'
import { type Atelier, cloth, gem, gold, metal, side, silk, sun, tau } from './atelier'
import { studioOutline } from './kksOutline'
import { paintKks, type KksLight } from './kksSurface'

const midnight = 0x252144, velvet = 0x473767, amethyst = 0x9878ec

// New pieces fitted to the 04 export. The yoke uses the scaled standing
// reference frame, the belt and split cuffs use spine / forearm coordinates.
export function astralYoke(g: Atelier) {
  g.loft(0, midnight, [[1.325,.15,.134],[1.384,.16,.134],[1.423,.166,.116],
    [1.46,.155,.098,0,.009],[1.486,.073,.079,0,.009]], cloth, 32)
  for (const s of side) {
    g.cord(0, silk, [[s*.02,1.365,-.137,.008],[s*.101,1.416,-.104,.018],
      [s*.13,1.458,-.06,.015],[s*.096,1.48,.021,.012]], cloth, 12)
    g.cord(0, gold, [[s*.011,1.352,-.137,.004],[s*.112,1.409,-.101,.004],
      [s*.145,1.453,-.053,.004],[s*.111,1.477,.021,.004]], metal, 12)
  }
  g.loft(0, velvet, [[1.465,.091,.091,0,.012],[1.502,.078,.077,0,.011]], cloth, 24)
  g.loft(0, gold, [[1.492,.082,.082,0,.011],[1.5,.08,.08,0,.011]], metal, 24)
  g.star(0, sun, [0,1.369,-.143],.053,.065,.008)
  g.oval(0, amethyst, [0,1.369,-.155],.014,.023,.008,gem)
}

export function astralBelt(g: Atelier) {
  g.loft(0, velvet, [[-.008,.126,.094,0,-.009],[.046,.115,.081],[.099,.108,.087]], cloth, 32)
  for (const [y,w,d,z] of [[-.01,.129,.096,-.009],[.094,.11,.089,0]]) {
    g.loft(0, gold, [[y,w,d,0,z],[y+.006,w,d,0,z]], metal, 32)
  }
  for (const s of side) {
    g.cord(0, gold, [[s*.017,.062,.089,.003],[s*.065,.006,.078,.003],
      [s*.117,.061,.014,.003]],metal,12)
    g.cord(0, sun, [[s*.017,.023,.089,.003],[s*.06,.08,.081,.003],
      [s*.117,.024,.014,.003]],metal,12)
  }
  g.star(0, sun, [0,.045,.094],.034,.051,.008)
  g.oval(0, amethyst, [0,.045,.103],.012,.019,.006,gem)
}

export function astralCuff(g: Atelier) {
  g.loft(0, midnight, [[.026,.043],[.086,.041],[.157,.031],[.18,.034]],cloth)
  // Fold a bell around each wrist and follow its scallops with piping.
  for (const edge of [false,true]) {
    g.surface(0, edge ? sun : silk, edge ? metal : cloth, 48, edge ? 1 : 6, (u,v) => {
      const a = tau*u, t = edge ? .93 + .07*v : v
      const r = .043 + t*t*(.022+.005*Math.cos(8*a)) + (edge ? .001 : 0)
      return [r*Math.sin(a),.105+t*(.076+.007*Math.cos(8*a)),r*Math.cos(a)]
    })
  }
  g.loft(0, gold, [[.097,.045],[.113,.045]],metal)
  for (const s of side) g.star(0, gold, [0,.066,s*.044],.015,.024,.004)
}

// Replace the cutaway tailcoat with a woven, fully faced train. Keep the
// contact solver's live position and weights, including all subsequent
// corrections. The private model, inventory and original material stay intact.
export function astralTrain(model: T.Group, layers: T.Texture[], driver: KksLight,
  dye: { value: number; fabric: { value: number } }) {
  const coat = model.getObjectByName('Elaina__cf_m_top_jacket_usagiP_11134')
  if (!(coat instanceof T.SkinnedMesh) || !coat.parent) return
  const base = Array.isArray(coat.material) ? coat.material[0] : coat.material
  if (!(base instanceof T.MeshStandardMaterial) || !base.map) return
  const g = new T.BufferGeometry()
  for (const key of Object.keys(coat.geometry.attributes)) g.setAttribute(key, coat.geometry.getAttribute(key))
  g.setIndex(coat.geometry.index)
  const fabric = new T.MeshStandardMaterial({ map: base.map })
  const skirt = new T.SkinnedMesh(g,fabric)
  skirt.name = 'AstralTrain'
  skirt.position.copy(coat.position)
  skirt.quaternion.copy(coat.quaternion)
  skirt.scale.copy(coat.scale)
  skirt.bindMode = coat.bindMode
  skirt.bind(coat.skeleton, coat.bindMatrix)
  skirt.frustumCulled = false
  paintKks(fabric, 'Elaina__astral_train', layers, driver, undefined, dye)
  studioOutline(skirt, fabric)
  skirt.visible = false
  coat.parent.add(skirt)
  return (active: boolean) => {
    skirt.visible = active
    coat.visible = !active
  }
}
