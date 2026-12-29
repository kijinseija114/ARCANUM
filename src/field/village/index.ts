import * as T from 'three'
import type {WorldFrame} from '../../contracts'
import type { Sky } from '../calendar'
import { regions, type RegionId } from '../atlas/routes'
import type { Region } from '../regions'
import {createVergeView} from '../regions/vergeView'
import type {Verge} from '../regions/verge'
import { addDistrict } from '../regions/scenery'
import { ScenerySight } from '../regions/occlusion'
import { addWaystones } from '../regions/waystones'
import { nameplates, streetTrail } from '../regions/imperial/signage'
import type { Corner } from '../regions/imperial/navigation'
import { createDaylight } from './daylight'
import { addGround } from './ground'
import { addHorizon } from './horizon'
import { addLanternLight } from './lights'
import { addOrchard } from './orchard'
import { addPrecipitation } from './precipitation'
import {Breeze} from './breeze'
import { addSunShadows } from './shadows'
import { addVillageShops } from './shops'
import type { Glow } from './shops'
import { addSky } from './sky'

function release(root: T.Group) {
  root.removeFromParent()
  const materials = new Set<T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  root.traverse(child => {
    if (child instanceof T.DirectionalLight) child.shadow.dispose()
    if (child instanceof T.Sprite) materials.add(child.material)
    if (!(child instanceof T.Mesh || child instanceof T.Points)) return
    geometries.add(child.geometry)
    materials.add(child.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const mat of materials) {
    if (mat instanceof T.MeshBasicMaterial || mat instanceof T.SpriteMaterial) mat.map?.dispose()
    if (mat instanceof T.ShaderMaterial) {
      for (const { value } of Object.values(mat.uniforms)) if (value instanceof T.Texture) value.dispose()
    }
    mat.dispose()
  }
}

export function createVillage(scene: T.Scene, low: boolean, structure?:(mat:T.Material)=>void) {
  const prior = { fog: scene.fog, background: scene.background }
  const root = new T.Group()
  root.name = '旅途'
  scene.add(root)
  scene.background = new T.Color(0x9184c4)
  scene.fog = new T.FogExp2(0x9184c4, .0168)
  const skyLight = createDaylight(root, scene.fog)
  const { light } = skyLight
  const time = { value: 0 }
  const breeze=new Breeze()
  const far=createVergeView(scene,structure)
  const precipitation = addPrecipitation(root, low,breeze)
  addSky(root, low, time, light)
  let painted = new Map<T.MeshBasicMaterial, T.Color>()
  const fog = scene.fog
  let active: RegionId | undefined
  let address: string | undefined
  let layer = new T.Group()
  let regrade:ReturnType<typeof addGround>['regrade']|undefined
  let updateShadows:ReturnType<typeof addSunShadows>|undefined
  let updateShops:ReturnType<typeof addVillageShops>|undefined
  let updateLamps:ReturnType<typeof addLanternLight>|undefined
  let updateCanopies: ReturnType<typeof addOrchard> | undefined
  let updateDistrict: ReturnType<typeof addDistrict> | undefined
  let signs: ReturnType<typeof addWaystones> | undefined
  let showTrail: ReturnType<typeof streetTrail> | undefined
  let next: RegionId | undefined
  let sight: ScenerySight | undefined
  // Keep at most the street immediately outside the current doorway. It is
  // detached from the scene while inside and released on inter-region travel.
  let street: {
    layer: T.Group; painted: typeof painted; updateDistrict: typeof updateDistrict
    signs: typeof signs; sight?: ScenerySight
  } | undefined

  function enter(region: Region) {
    const room = region.model?.room
    if (active === region.id && room?.door.id === address) return sight
    if (active === region.id && room && !address) {
      layer.removeFromParent()
      street = { layer, painted, updateDistrict, signs, sight }
    } else release(layer)
    if (street && region.id !== active) {
      release(street.layer)
      street = undefined
    }
    address = room?.door.id
    if (region.id !== 'capital') showTrail = undefined
    if (street && !room) {
      ;({ layer, painted, updateDistrict, signs, sight } = street)
      root.add(layer)
      street = undefined
      return sight
    }
    layer = new T.Group()
    root.add(layer)
    active = region.id
    sight = active === 'capital' ? new ScenerySight() : undefined
    layer.name = room?.door.name ?? regions[active].name
    painted = new Map()
    regrade=updateShops=updateLamps=updateShadows=undefined
    updateCanopies = updateDistrict = undefined
    if (region.id === 'village') {
      const glows: Glow[] = []
      updateShops=addVillageShops(layer, glows, low, light)
      const groundStart=layer.children.length
      const shadow = addGround(layer, low)
      regrade=shadow.regrade
      updateShadows=addSunShadows(layer, light.uSun, light.uDirect)
      const groundEnd=layer.children.length
      addHorizon(layer, time, glows, low, light)
      updateCanopies = addOrchard(layer, time, low, shadow, light)
      updateLamps=addLanternLight(layer, time, glows, low, light,breeze)
      if(structure)layer.children.forEach((part,i)=>{
        if(i>=groundStart && i<groundEnd)return
        part.traverse(node=>{
          if(node instanceof T.Mesh && node.material instanceof T.Material)structure(node.material)
        })
      })
    } else {
      updateDistrict = addDistrict(layer, region.id, region.model, low,breeze,sight)
    }
    layer.traverse(node => {
      if (node instanceof T.Mesh && node.material instanceof T.MeshBasicMaterial) {
        painted.set(node.material, node.material.color.clone())
      }
    })
    // Give the door seals, names and directions the same constant light as
    // waystones. Night and eclipse tints would hide them on dark paving.
    if (region.model?.doors?.length) {
      const plaques = nameplates(layer,region.model,region.area.height)
      if (plaques) sight?.add(plaques)
      if (region.id === 'capital' && !room) showTrail = streetTrail(layer,region.area.height)
    }
    signs = room ? undefined : addWaystones(layer, active, low)
    return sight
  }
  return {
    light, enter,
    trail: (path: readonly Corner[], quiet: boolean) => showTrail?.(path,quiet),
    guide(to?: RegionId) { next = to },
    update(dt: number, elapsed: number, camera: T.PerspectiveCamera, sky: Sky, strength: number, reduced: boolean, quiet: boolean,frame?:WorldFrame,banks:readonly Verge[]=[]) {
      time.value = elapsed
      breeze.update(elapsed,frame?.wind??sky.wind,reduced)
      regrade?.(frame?.outdoors?.earth,banks)
      updateCanopies?.(camera,frame)
      updateShops?.(reduced?0:elapsed,frame)
      updateLamps?.(frame)
      updateShadows?.(frame)
      signs?.(camera, quiet, next)
      const eclipse = light.uEclipse.value
      const fade = 1 - Math.exp(-dt * (strength > eclipse ? 3.1 : 2.6))
      skyLight.update(sky, elapsed === 0 ? 0 : T.MathUtils.lerp(eclipse, strength, fade))
      updateDistrict?.(elapsed, fog, reduced, light,frame,banks)
      const exposure = !updateDistrict || address ? 1 : 1 - light.uDay.value *
        (active === 'sanctum' || active === 'snow' ? .29 : active === 'desert' ? .22 : .15)
      far.update(banks,reduced?0:elapsed,light.uAmbient.value,exposure,camera.position)
      for (const [material, color] of painted) {
        material.color.copy(color).multiply(light.uAmbient.value).multiplyScalar(exposure)
      }
      precipitation(elapsed, camera, address ? 0 : sky.rain, address ? 0 : sky.snow, reduced)
    },
    dispose() {
      far.dispose()
      if (street) release(street.layer)
      release(root)
      scene.fog = prior.fog
      scene.background = prior.background
      painted.clear()
    },
  }
}
