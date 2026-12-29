import * as T from 'three'
import type { Color, SceneBody, Vec3, WorldFrame } from '../../contracts'
import { STEP } from '../../rendering/shared'
import { createReactions } from '../../rendering/reactions'
import { createFlow } from '../../rendering/flow'
import type {Verge} from '../regions/verge'
import {createOutdoorView} from './outdoors'
import { createBodies } from './bodies'
import { createEffects } from './effects'
import { createInscriptions } from './inscriptions'
import { createLighting } from './lighting'
import { createPaths } from './trails'

export type { FieldSeal } from './inscriptions'

export function createMagic(scene: T.Scene, low: boolean, structure?:(mat:T.Material)=>void) {
  const light = createLighting(scene)
  const bodies = createBodies(scene, low, light)
  const paths = createPaths(scene, low)
  const effects = createEffects(scene, low, light)
  const seals = createInscriptions(scene, low, light)
  const reactions = createReactions(scene, low)
  const flow = createFlow(scene,false,structure)
  const outdoor=createOutdoorView(scene,low,light)
  const components = [light, bodies, paths, effects, seals, reactions, flow,outdoor]
  const debris: SceneBody[] = []
  const fires: SceneBody[] = []
  const embers: SceneBody[] = []
  const burningOil:{x:number;y:number;z:number;r:number}[]=[]
  const orange = new T.Color(1, .22, .02)
  let step = 0
  function reset() {
    step = 0
    debris.length = 0
    fires.length = 0
    embers.length = 0
    burningOil.length=0
    for (const part of components) part.reset()
  }
  return {
    tick(frame: WorldFrame) {
      if (frame.tick < step) reset()
      step = frame.tick
      debris.length = 0
      fires.length = 0
      embers.length=0
      burningOil.length=0
      for(const b of frame.basins??[]) for(const c of b.cells) {
        if(c.oilBurning && (c.oilM??0)>.00006 && burningOil.length<12)
          burningOil.push({x:c.x,y:c.level+.02,z:c.z,r:b.dx*4})
      }
      for(const d of frame.groundOil??[]) if(d.burning && burningOil.length<16)
        burningOil.push({...d.position,r:d.radius*4})
      for (const b of frame.bodies) {
        if (b.flowing) continue
        if (b.role === 'debris' || b.fragment) debris.push(b)
        if (b.burning && fires.length < 64) fires.push(b)
        else if((b.temperatureC??20)>520 && b.material!=='Plasma' && embers.length<12) embers.push(b)
      }
      paths.tick(frame)
      reactions.tick(frame)
      outdoor.tick(frame)
      flow.tick(frame)
      effects.tick(frame, paths.active, step * STEP)
    },
    release(origin: Vec3, aim: Vec3, ground: boolean, tint: Color) {
      effects.release(origin, aim, ground, tint, step * STEP)
    },
    setCircles: seals.setCircles,
    update(dt: number, elapsed: number, camera: T.PerspectiveCamera, height: number, commons=false,banks?:readonly Verge[]) {
      const pixels = height * .5 * camera.projectionMatrix.elements[5]
      light.reset()
      paths.upload(step * STEP)
      bodies.upload(paths.active, step, elapsed, debris)
      for (const b of fires) light.pool(b.position, orange, b.size * 5, .66*(b.airFraction??1) / (1 + Math.max(0, b.position.y)))
      for(const p of burningOil) light.pool(p,orange,p.r,.32)
      for(const b of embers) {
        const heat=Math.min(1,(b.temperatureC!-520)/440)*(b.airFraction??1)
        light.pool(b.position,orange,b.size*6,.84*heat/(1+b.position.y*b.position.y))
        light.flare(b.position,orange,b.size*4.7,heat*.68,0)
      }
      effects.upload(step * STEP, pixels)
      reactions.upload()
      outdoor.upload(banks)
      flow.upload(commons)
      seals.update(dt)
      light.upload()
    },
    reset,
    dispose() {
      for (const part of components) part.dispose()
    },
  }
}
