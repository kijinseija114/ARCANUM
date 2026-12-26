import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { EntityHandle } from '../contracts/values'
import type { ArenaMarker, SceneBody, WorldFrame } from '../contracts/world'
import { createBodies } from './bodies'
import { cacheBackdrop, createCompositor } from './compositor'
import { createEffects } from './effects'
import { createInscriptions } from './inscriptions'
import { loadInstruments } from './instruments'
import { halfHeight } from './surface'
import { createReactions } from './reactions'
import { createFlow, volumetricWater } from './flow'
import { addPlatform } from './platform'
import { sharedUniforms, STEP } from './shared'
import { addTemple } from './temple'
import { createTrails } from './trails'

export interface ArenaView {
  sync(frame: WorldFrame): void
  render(dt: number): void
  setCircle(svg: string | null, positions: readonly [string, number, number][]): void
  highlight(nodeIds: readonly string[], trap: boolean): void
  select(handle: EntityHandle | null): void
  setMarkers(markers: readonly ArenaMarker[]): void
  resetCamera(): void
  suspend(): void
  dispose(): void
}

function disposeScene(scene: T.Scene) {
  const resources = new Set<T.Material | T.BufferGeometry | T.InstancedMesh>()
  scene.traverse(obj => {
    if (obj instanceof T.Mesh || obj instanceof T.Points) {
      if (obj instanceof T.InstancedMesh) resources.add(obj)
      resources.add(obj.geometry)
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) resources.add(m)
    }
  })
  for (const r of resources) r.dispose()
  scene.clear()
}

export function createArena(canvas: HTMLCanvasElement, onPick: (handle: EntityHandle) => void,
  report: (error: string) => void = console.error): ArenaView {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
  const gl = renderer.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const software = !!debug && /SwiftShader|llvmpipe|Software Rasterizer/i.test(
    gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(44, 1, .095, 260)
  const common = sharedUniforms()
  const composer = createCompositor(renderer, common, software)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = .143
  controls.rotateSpeed = .64
  controls.panSpeed = .71
  controls.minDistance = 3.2
  controls.maxDistance = 38
  controls.minPolarAngle = .024
  controls.maxPolarAngle = 1.481
  controls.screenSpacePanning = false
  controls.maxTargetRadius = 13.7
  controls.cursor.set(0, 1.79, 0)
  function resetCamera() {
    // Flush any pan and angle deltas left by the last damped gesture.
    controls.enableDamping = false
    controls.update()
    controls.target.copy(controls.cursor)
    camera.position.set(0, 10.36, 16.5)
    controls.update()
    controls.enableDamping = true
  }
  resetCamera()
  const scenery = software ? new T.Scene() : scene
  const cache = software ? cacheBackdrop(scene, scenery, renderer) : null
  const ink = addPlatform(scenery, common, software)
  addTemple(scenery, common)
  const diagram = createInscriptions(scene, common, report)
  const bodies = createBodies(scene, common)
  const trails = createTrails(scene, common)
  const effects = createEffects(scene, common, composer.impact)
  const reactions = createReactions(scene, software, true)
  const flow = createFlow(scene, true)
  let w = 0, h = 0, dirty = true, tick = -1, disposed = false
  let list: readonly SceneBody[] = []
  let cells: WorldFrame['water']
  let selection: EntityHandle | null = null
  // Start immediately with the collider-sized procedural models. The file
  // can finish after the arena is suspended, reset or even disposed.
  void loadInstruments().then(assets => {
    if (disposed) {
      assets.dial.dispose()
      assets.cradle.dispose()
      return
    }
    bodies.install(assets)
    dirty = true
  }).catch(() => {
    if (!disposed) console.warn('未载入试验场仪器，继续使用基础模型')
  })

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return false
    const pixels = software ? 370000 : 1900000
    const dpr = Math.min(window.devicePixelRatio || 1, 1.85, Math.sqrt(pixels / (width * height)))
    const x = Math.round(width * dpr), y = Math.round(height * dpr)
    if (x !== w || y !== h) {
      w = x; h = y
      camera.aspect = w / h
      // Retain the complete outer orbit in portrait without enlarging the landscape frustum.
      const fov = Math.max(39, Math.min(78, 2 * Math.atan(.465 / camera.aspect) * 180 / Math.PI))
      camera.fov = fov
      camera.updateProjectionMatrix()
      common.uScale.value = .5 * h * camera.projectionMatrix.elements[5]
      renderer.setSize(w, h, false)
      composer.resize(w, h)
    }
    return true
  }

  let press: { x: number; y: number; id: number } | null = null
  const raycaster = new T.Raycaster()
  function down(ev: PointerEvent) {
    press = ev.isPrimary && ev.button === 0 ? { x: ev.clientX, y: ev.clientY, id: ev.pointerId } : null
  }
  function move(ev: PointerEvent) {
    if (press && Math.hypot(press.x - ev.clientX, press.y - ev.clientY) > 5) press = null
  }
  function cancel() { press = null }
  function up(ev: PointerEvent) {
    move(ev)
    if (!press || press.id !== ev.pointerId) return
    press = null
    const rect = canvas.getBoundingClientRect()
    const ndc = new T.Vector2((ev.clientX - rect.left) * 2 / rect.width - 1, 1 - (ev.clientY - rect.top) * 2 / rect.height)
    raycaster.setFromCamera(ndc, camera)
    const center = new T.Vector3(), quat = new T.Quaternion(), offset = new T.Vector3()
    const ray = new T.Ray(), point = new T.Vector3(), box = new T.Box3(), sphere = new T.Sphere()
    let best: number = Infinity, hit: EntityHandle | null = null
    for (const body of list) {
      if (body.flowing) continue
      center.copy(body.position)
      quat.copy(body.rotation).invert()
      ray.origin.copy(raycaster.ray.origin).sub(center).applyQuaternion(quat)
      ray.direction.copy(raycaster.ray.direction).applyQuaternion(quat)
      const r = Math.max(body.size, .197)
      if (body.shape !== 'Stone' && body.shape !== 'Shard' && body.shape !== 'Light' && body.shape !== 'Plasma') {
        box.max.set(r, halfHeight(body) * (body.shape === 'Crystal' ? 1.678 : 1), r)
        box.min.copy(box.max).negate()
        if (!ray.intersectBox(box, point)) continue
      } else {
        sphere.radius = r
        if (!ray.intersectSphere(sphere, point)) continue
      }
      const t = offset.copy(point).sub(ray.origin).lengthSq()
      if (t < best) { hit = body.handle; best = t }
    }
    if (cells) {
      for (const cell of cells) {
        if (cell.kg <= 0 || cell.radius <= 0 || cell.depth <= 0) continue
        if (volumetricWater(cell)) {
          offset.set(cell.radius, .5 * cell.depth, cell.radius)
          ray.origin.copy(raycaster.ray.origin).sub(cell.position).divide(offset)
          ray.direction.copy(raycaster.ray.direction).divide(offset).normalize()
          sphere.radius = 1
          if (!ray.intersectSphere(sphere, point)) continue
          const t2 = point.sub(ray.origin).multiply(offset).lengthSq()
          if (t2 < best) { best = t2; hit = cell.source }
          continue
        }
        if (Math.abs(raycaster.ray.direction.y) < .0001) continue
        const t = (cell.position.y + .5 * cell.depth - raycaster.ray.origin.y) / raycaster.ray.direction.y
        if (t < 0 || t * t >= best) continue
        raycaster.ray.at(t, point)
        if ((point.x - cell.position.x) ** 2 + (point.z - cell.position.z) ** 2 > cell.radius ** 2) continue
        hit = cell.source
        best = t * t
      }
    }
    if (hit) onPick(hit)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointercancel', cancel)
  return {
    sync(frame) {
      if (disposed) return
      const cleared = frame.tick === tick && frame.bodies !== list && !frame.effects.length
      if (frame.tick < tick || frame.tick === 0 || cleared) {
        selection = null
        trails.reset()
        effects.reset()
        reactions.reset()
        flow.reset()
        diagram.highlight([], false)
        common.uCast.value = common.uFault.value = 0
      }
      list = frame.bodies
      cells = frame.water
      reactions.tick(frame)
      flow.tick(frame)
      if (tick !== frame.tick || frame.tick === 0) {
        trails.sync(list, frame.tick)
        effects.sync(frame)
      }
      tick = frame.tick
      common.uTime.value = tick * STEP
      dirty = true
    },
    render(dt) {
      if (disposed || !resize()) return
      const delta = Math.max(0, Math.min(.1, dt))
      common.uClock.value += delta
      common.uCast.value *= Math.exp(-delta * 3.62)
      common.uFault.value *= Math.exp(-delta * 2.15)
      controls.update(delta)
      if (dirty) {
        bodies.update(list, selection)
        reactions.upload()
        flow.upload()
        effects.upload(bodies.glow, bodies.pool)
        bodies.commit()
        trails.upload(list)
        dirty = false
      }
      camera.updateMatrixWorld()
      effects.project(camera)
      cache?.draw(camera, w, h)
      composer.render(scene, camera)
    },
    setCircle: diagram.setCircle,
    highlight: diagram.highlight,
    setMarkers: diagram.setMarkers,
    select(handle) { selection = handle; dirty = true },
    resetCamera,
    suspend() {
      if (disposed || !w) return
      // Keep the VM, camera and selection. Only the temporary colour, depth
      // and bloom buffers need to be rebuilt when the lab is visible again.
      w = h = 0
      composer.resize(1, 1)
      cache?.suspend()
      renderer.setSize(1, 1, false)
    },
    dispose() {
      if (disposed) return
      disposed = true
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointercancel', cancel)
      controls.dispose()
      reactions.dispose()
      flow.dispose()
      diagram.dispose()
      composer.dispose()
      ink.dispose()
      common.uNoise.value.dispose()
      cache?.dispose()
      if (software) disposeScene(scenery)
      disposeScene(scene)
      renderer.dispose()
      if (!canvas.isConnected && !gl.isContextLost()) renderer.forceContextLoss()
    },
  }
}
