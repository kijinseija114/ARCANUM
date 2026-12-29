import {bankView,farGround,farSoil,type Verge} from './regions/verge'
import { createCommonsView } from './commonsView'
import { createMillView } from './millView'
import { createFordSplash } from './fordSplash'
import type {FieldInput} from './input'
import {createBanks} from './banks'
import {createWandView} from './wandView'
import {createHeatThreads} from './heatThreads'
import {createStreetView} from './regions/streetView'
import * as T from 'three'
import { vec3 } from '../contracts'
import { createAvatar } from './avatar'
import { VillageClock } from './calendar'
import { ChaseCamera } from './camera'
import type { Expedition, Presentation } from './expedition'
import { createGlow } from './glow'
import { createMagic } from './magic'
import { createRelics, type Preview } from './relics'
import { createVillage } from './village/index'
import { createRiverRamp } from './riverRamp'

// A driver may still be reclaiming the canvas used by the previous visit.
// Acquire it before creating Three resources, and allow the browser to pick
// its default adapter if the high-performance request is unavailable.
export async function villageContext(canvas: HTMLCanvasElement, recovering = false) {
  for (const delay of [0, 110, 340, 820]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    if (!canvas.isConnected) return
    const context = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: true, powerPreference: delay || recovering ? 'default' : 'high-performance',
    })
    if (context && !context.isContextLost()) return context
  }
  throw new Error('无法初始化 WebGL 2。请确认浏览器已开启硬件加速，或返回工坊后重试。')
}

export function createScenery(canvas: HTMLCanvasElement, context?: WebGL2RenderingContext, recovering = false,
  clock = VillageClock.load(),verges:()=>readonly Verge[]=()=>[]) {
  const renderer = new T.WebGLRenderer({ canvas, context, powerPreference: 'high-performance', alpha: false })
  const gl = renderer.getContext()
  const gpu = gl.getExtension('WEBGL_debug_renderer_info')
  const software = !!(gpu && /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL)))
  const low = software || recovering
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const rig = new ChaseCamera()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const village = createVillage(scene, low, rig.cutaway.bind)
  let ramp:ReturnType<typeof createRiverRamp>|undefined
  let commons:ReturnType<typeof createCommonsView>|undefined
  let mill:ReturnType<typeof createMillView>|undefined
  let splash:ReturnType<typeof createFordSplash>|undefined
  const avatar = createAvatar(scene, low, village.light, renderer)
  const magic = createMagic(scene, low, rig.cutaway.bind)
  const banks=createBanks(scene)
  const fronts=createStreetView(scene,rig.cutaway.bind)
  const wand=createWandView(scene)
  const threads=createHeatThreads(scene)
  const relics = createRelics(scene)
  const glow = software ? undefined : createGlow(renderer, recovering ? 0 : 4)
  const presentation: Presentation = {
    equip: avatar.equip,
    pose(pose) {
      avatar.update(pose,true)
      const { x, y, z } = avatar.tip
      return vec3(x, y, z)
    },
    tick(frame) {
      magic.tick(rig.shoulderView&&!rig.area.indoors?bankView(frame,verges()):frame)
      threads.tick(frame)
    },
    release(origin,aim,ground,tint,time) {
      if(time!==undefined) wand.release(origin,aim,tint,time)
      else magic.release(origin,aim,ground,tint)
    },
    reset() {magic.reset();wand.reset();threads.reset()},
  }
  let width = 0, height = 0, ratio = 0
  const ceiling = software ? 550000 : recovering ? 1152000 : 2520000
  let pixels = ceiling
  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
    const scale = Math.min(Math.sqrt(pixels / (w * h)), devicePixelRatio, 2.15)
    if (w === width && h === height && scale === ratio) return false
    width = w; height = h; ratio = scale
    renderer.setSize(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)), false)
    rig.resize(width, height)
    glow?.resize(canvas.width, canvas.height)
    return true
  }

  // Limit fill cost on software WebGL and on very high-density displays.
  // Adjust infrequently, leaving the physical simulation clock unchanged.
  let measured = 0, duration = 0
  function sample(dt: number) {
    if (dt <= 0 || dt > .65 || (pixels <= 305000 && low)) return
    duration += dt
    measured++
    if (measured < 90) return
    const average = duration / measured
    measured = 0; duration = 0
    const floor = low ? 300000 : 680000
    if (average > (low ? .072 : .037)) pixels = Math.max(floor, Math.round(pixels * .72))
    else if (average < .018 && pixels < ceiling) pixels = Math.min(ceiling, Math.round(pixels * 1.19))
  }

  function draw(game: Expedition, dt: number, preview?: Preview, aim?: number, quiet = false, input?:FieldInput) {
    rig.area = game.area
    if(game.journey.river) ramp??=createRiverRamp(scene)
    if(ramp) ramp.root.visible=!!game.journey.river
    if(game.commons) {
      commons??=createCommonsView(scene,rig.cutaway.bind)
      mill??=createMillView(commons.root,relics.shine)
    }
    if(commons) commons.root.visible=game.commons
    banks.update(game.frame)
    fronts.update(dt,game.frame.fronts,reduced.matches)
    if(game.waterEntry) splash??=createFordSplash(scene)
    splash?.update(game,reduced.matches)
    const { camera } = rig
    rig.update(dt, game.actor.position, game.frame, !!preview, reduced.matches,canvas.height)
    const tip=avatar.tip
    const focus=input?.direct?.update(vec3(tip.x,tip.y,tip.z)) ?? input?.staffFocus
    if(game.commons) mill?.update(game.frame,focus)
    wand.update(focus,avatar.tip,camera,game.elapsed,width,height)
    threads.update(focus,game.frame.panels)
    if(canvas.hasAttribute('data-target')!==!!focus?.hit) canvas.toggleAttribute('data-target',!!focus?.hit)
    // React to what is being simulated, so custom inscriptions can also
    // darken the sky independently of the time and weather.
    const offerings = game.active.reduce((sum, cast) => sum + cast.spent, 0)
    const strength = T.MathUtils.smoothstep(game.world.entityCount, 48, 106) *
      T.MathUtils.smoothstep(offerings, 2400, 11500)
    const far=game.journey.chapter.id==='free'&&!game.area.indoors?verges():[]
    village.update(dt, game.elapsed, camera, clock.read(), strength, reduced.matches, quiet,game.frame,far)
    avatar.present()
    avatar.setVisible(!rig.closeView)
    avatar.fitShadow(game.area.height)
    const visible=bankView(game.frame,far)
    const elevation=game.area.height
    relics.update(visible,game.journey.landmarks(game.frame),preview,aim,game.elapsed,
      visible===game.frame?elevation:(x,z)=>farGround(game.area.district??'village',x,z,elevation(x,z))+farSoil(far,x,z))
    magic.setCircles(game.seals, game.area.height)
    magic.update(dt, game.elapsed, camera, canvas.height, game.commons,far)
    if (glow) glow.draw(scene, camera)
    else renderer.render(scene, camera)
  }
  resize()
  return {
    rig, presentation, draw, resize, sample, guide: village.guide, trail: village.trail,
    enter(region: Parameters<typeof village.enter>[0]) { rig.scenery = village.enter(region) },
    dispose() {
      ramp?.dispose()
      splash?.dispose()
      mill?.dispose()
      commons?.dispose()
      banks.dispose()
      fronts.dispose()
      wand.dispose()
      threads.dispose()
      magic.dispose()
      avatar.dispose()
      village.dispose()
      relics.dispose()
      glow?.dispose()
      renderer.dispose()
      if (!canvas.isConnected && !gl.isContextLost()) renderer.forceContextLoss()
    },
  }
}
