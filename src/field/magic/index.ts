import type * as T from 'three'
import type { Color, Vec3, WorldFrame } from '../../contracts'
import { STEP } from '../../rendering/shared'
import { createBodies } from './bodies'
import { createEffects } from './effects'
import { createInscriptions } from './inscriptions'
import { createLighting } from './lighting'
import { createPaths } from './trails'

export type { FieldSeal } from './inscriptions'

export function createMagic(scene: T.Scene, low: boolean) {
  const light = createLighting(scene)
  const bodies = createBodies(scene, low, light)
  const paths = createPaths(scene, low)
  const effects = createEffects(scene, low, light)
  const seals = createInscriptions(scene, low, light)
  const components = [light, bodies, paths, effects, seals]
  let step = 0
  function reset() {
    step = 0
    for (const part of components) part.reset()
  }
  return {
    tick(frame: WorldFrame) {
      if (frame.tick < step) reset()
      step = frame.tick
      paths.tick(frame)
      effects.tick(frame, paths.active, step * STEP)
    },
    release(origin: Vec3, aim: Vec3, ground: boolean, tint: Color) {
      effects.release(origin, aim, ground, tint, step * STEP)
    },
    setCircles: seals.setCircles,
    update(dt: number, elapsed: number, camera: T.PerspectiveCamera, height: number) {
      const pixels = height * .5 * camera.projectionMatrix.elements[5]
      light.reset()
      paths.upload(step * STEP)
      bodies.upload(paths.active, step, elapsed)
      effects.upload(step * STEP, pixels)
      seals.update(dt)
      light.upload()
    },
    reset,
    dispose() {
      for (const part of components) part.dispose()
    },
  }
}
