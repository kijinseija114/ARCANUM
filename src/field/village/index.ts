import * as T from 'three'
import { addGround } from './ground'
import { addHorizon } from './horizon'
import { addLanternLight } from './lights'
import { addOrchard } from './orchard'
import { addVillageShops } from './shops'
import type { Glow } from './shops'
import { addSky } from './sky'

export function createVillage(scene: T.Scene, low: boolean) {
  const prior = { fog: scene.fog, background: scene.background }
  const root = new T.Group()
  root.name = '星栖村'
  scene.add(root)
  scene.background = new T.Color(0x9184c4)
  scene.fog = new T.FogExp2(0x9184c4, .0168)
  const key = new T.DirectionalLight(0xffcfab, 2.2)
  key.position.set(-.62, .78, -.45)
  const fill = new T.DirectionalLight(0xb9d9ff, .87)
  fill.position.set(.42, .31, .59)
  root.add(new T.HemisphereLight(0xdee2ff, 0xad85bf, 1.92), key, fill)
  const glows: Glow[] = []
  addVillageShops(root, glows, low)
  const shadow = addGround(root, low)
  const time = { value: 0 }
  addHorizon(root, time, glows, low)
  const updateCanopies = addOrchard(root, time, low, shadow)
  addLanternLight(root, time, glows, low)
  const eclipse = { value: 0 }
  addSky(root, low, time, eclipse)
  const daylight = new Map<T.MeshBasicMaterial, T.Color>()
  const tint = new T.Color()
  const night = new T.Color(.25, .31, .59)
  const fog = scene.fog
  const dawn = fog.color.clone()
  const dusk = new T.Color(0x4f4d91)
  root.traverse(node => {
    if (!(node instanceof T.Mesh)) return
    const mat = node.material
    if (mat instanceof T.MeshBasicMaterial) daylight.set(mat, mat.color.clone())
    if (mat instanceof T.ShaderMaterial && mat.uniforms.uCanopyTint) mat.uniforms.uCanopyTint.value = tint
  })
  return {
    update(dt: number, elapsed: number, camera: T.PerspectiveCamera, strength = 0) {
      time.value = elapsed
      updateCanopies(camera)
      const fade = 1 - Math.exp(-dt * (strength > eclipse.value ? 3.1 : 2.6))
      eclipse.value = elapsed === 0 ? 0 : T.MathUtils.lerp(eclipse.value, strength, fade)
      const amount = eclipse.value
      tint.setRGB(1, 1, 1).lerp(night, amount)
      for (const [material, color] of daylight) material.color.copy(color).multiply(tint)
      fog.color.copy(dawn).lerp(dusk, amount)
    },
    dispose() {
      root.removeFromParent()
      scene.fog = prior.fog
      scene.background = prior.background
      const materials = new Set<T.Material>()
      root.traverse(child => {
        if (!(child instanceof T.Mesh)) return
        child.geometry.dispose()
        materials.add(child.material)
      })
      for (const mat of materials) {
        if (mat instanceof T.MeshBasicMaterial) mat.map?.dispose()
        if (mat instanceof T.ShaderMaterial) {
          for (const { value } of Object.values(mat.uniforms)) if (value instanceof T.Texture) value.dispose()
        }
        mat.dispose()
      }
    },
  }
}
