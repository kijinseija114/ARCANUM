import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { costume } from './costume'
import { flat, type Height } from '../regions/height'
import { paintKks, type KksLight } from './kksSurface'
import { studioOutline } from './kksOutline'
import { expression, eyelidProfiles, followTip, fringeShadows, irisCap } from './kksPortrait'
import { kksDynamics } from './kksDynamics'
import { defaultLoadout, type Loadout } from '../equipment'
import { elainaEquipment } from './kksEquipment'
import { areaColour, areas, followGear, silhouette, swatches,
  type Fabric, type Preview, type Style } from './wardrobe'
import { astralTrain } from './kksAstral'

type Driver = Pick<ReturnType<typeof costume>, 'hips' | 'chest' | 'arms' | 'legs'> & KksLight & {
  joint: T.Object3D[]
  head: number
}
export type KksSkin = ReturnType<typeof fitKks>

function release(model: T.Object3D, layers: T.Texture[]) {
  model.removeFromParent()
  const resources = new Set<{ dispose(): void }>()
  const images = new Set<ImageBitmap>()
  for (const layer of layers) {
    resources.add(layer)
    if (layer.image?.close) images.add(layer.image)
  }
  model.traverse(part => {
    if (!(part instanceof T.Mesh)) return
    if (part instanceof T.SkinnedMesh) resources.add(part.skeleton)
    resources.add(part.geometry)
    for (const mat of Array.isArray(part.material) ? part.material : [part.material]) {
      resources.add(mat)
      for (const value of Object.values(mat)) {
        if (!(value instanceof T.Texture)) continue
        resources.add(value)
        if (value.image?.close) images.add(value.image)
      }
    }
  })
  resources.forEach(item => item.dispose())
  images.forEach(item => item.close())
}

type LocalModel = 'elaina' | 'sailor' | 'training'
export async function loadKks(root: T.Group, driver: Driver, signal: AbortSignal, appearance: LocalModel) {
  const files = {
    elaina: ['kks-look/avatar.glb', 'kks-elaina/avatar.glb'],
    sailor: ['kks-v3/sailor.glb'],
    training: ['kks/studio.glb', 'kks/avatar.glb'],
  }[appearance]
  for (const file of files) {
    try {
      signal.throwIfAborted()
      const response = await fetch('./.local/' + file, { signal, mode: 'same-origin', redirect: 'error' })
      if (!response.ok) continue
      const data = await response.arrayBuffer()
      if (data.byteLength < 4 || new DataView(data).getUint32(0, true) !== 0x46546c67) continue
      return await prepare(data, root, driver, signal, appearance)
    } catch (error) {
      if (signal.aborted || file === files.at(-1)) throw error
    }
  }
  throw new Error('Missing model')
}

async function prepare(data: ArrayBuffer, root: T.Group, driver: Driver, signal: AbortSignal, appearance: LocalModel) {
  const manager = new T.LoadingManager()
  // Embedded images are decoded through loader-generated object URLs.
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('External dependency')
    return url
  })
  signal.throwIfAborted()
  const { scene, parser } = await new GLTFLoader(manager).parseAsync(data, '')
  const layers: T.Texture[] = []
  try {
    signal.throwIfAborted()
    if (appearance === 'sailor' && !scene.getObjectByName('Sailor__cf_m_bot_skirt01')) throw new Error('Missing SailorFit skirt')
    if (appearance === 'elaina' && (scene.userData.kksCharacter !== 'elaina' ||
        !scene.getObjectByName('Elaina__cf_m_bot_skirt03_11284'))) throw new Error('Missing Elaina Outfit 04')
    const indices = scene.userData.kksLayers ?? scene.userData.jk01Layers
    if (Array.isArray(indices) && indices.length >= 3) {
      const decoded = await Promise.allSettled(indices.map(async index => {
        const texture: T.Texture = await parser.getDependency('texture', index)
        if (!texture?.isTexture) throw new Error('Missing material layer')
        texture.wrapS = texture.wrapT = T.ClampToEdgeWrapping
        texture.colorSpace = T.NoColorSpace
        return texture
      }))
      for (const item of decoded) if (item.status === 'fulfilled') layers.push(item.value)
      signal.throwIfAborted()
      if (layers.length !== indices.length) throw new Error('Incomplete material layers')
    }
    return fitKks(scene, root, driver, layers)
  } catch (error) {
    release(scene, layers)
    throw error
  }
}

/** MotionQA exports a metric T-pose facing +Z. Cache bind-space directions
 * before attaching to the traveller, since Blender bone rolls vary per limb. */
export function fitKks(model: T.Group, root: T.Group, driver: Driver, layers: T.Texture[] = []) {
  const { joint, hips, chest, head, arms, legs } = driver
  function bone(name: string) {
    const node = model.getObjectByName('cf_j_' + name)
    if (!(node instanceof T.Bone)) throw new Error('Missing joint ' + name)
    return node
  }
  const position = (node: T.Object3D) => node.getWorldPosition(new T.Vector3())
  model.rotation.y = Math.PI
  const shoulder = position(bone('arm00_R'))
  if (!(shoulder.y > 1 && shoulder.y < 1.75 && shoulder.x > 0)) throw new Error('Incompatible units or facing')
  model.scale.setScalar(1.434 / shoulder.y)
  let count = 0
  const eyes: T.SkinnedMesh[] = [], blink: ((weight: number) => void)[] = []
  const expressions: ((weight: number) => void)[] = []
  const panels = Object.fromEntries(areas.map(area => [area, { value:0 }]))
  const weaves = { travel:0, plate:1, robe:2, astral:3 }
  const dye = { value: 0, fabric: { value: 0 }, hosiery: { value: 0 }, panels }
  const elaina = model.userData.kksCharacter === 'elaina'
  const skull = bone('head')
  const shadows = elaina && layers.length > 3 ? fringeShadows(model, skull) : undefined
  const portrait = shadows ? {
    fringe: { value: shadows.map },
    lids: { value: eyelidProfiles(model) },
    gaze: { value: new T.Vector4() },
    sun: { value: new T.Vector3() },
    brim: { value: new T.Vector4() },
    toHead: { value: new T.Quaternion() },
  } : undefined
  if (portrait) layers.push(portrait.fringe.value, portrait.lids.value)
  model.traverse(part => {
    if (!(part instanceof T.SkinnedMesh)) return
    const mat = part.material
    if (!(mat instanceof T.MeshStandardMaterial) || !mat.map) throw new Error('Expected a baked material')
    const cap = portrait && part.name.includes('hitomi') ? irisCap(part.geometry) : undefined
    paintKks(mat, part.name, layers, driver, model.userData.kksEyes, dye, portrait, cap)
    if (layers.length > 3) studioOutline(part, mat)
    if (part.name.includes('hitomi')) eyes.push(part)
    const lid = part.morphTargetDictionary?.Blink
    if (lid !== undefined) blink.push(weight => { part.morphTargetInfluences![lid] = weight })
    const focus = part.morphTargetDictionary?.Focus
    if (focus !== undefined) expressions.push(weight => { part.morphTargetInfluences![focus] = weight })
    part.frustumCulled = false
    count++
  })
  if (!count) throw new Error('Missing skinned geometry')

  // Match the standing reference's open-eye frame, independent of FBX roll.
  model.updateMatrixWorld(true)
  if (portrait) {
    const pivot = model.worldToLocal(skull.getWorldPosition(new T.Vector3()))
    portrait.brim.value.set(pivot.x, pivot.y, pivot.z, 0)
  }
  const eyeCentre = new T.Vector3(), toTip = new T.Vector3()
  const across = new T.Vector3(1, 0, 0)
  if (eyes.length === 2) {
    const centres = eyes.map(eye => {
      eye.computeBoundingBox()
      return eye.boundingBox!.getCenter(new T.Vector3()).applyMatrix4(eye.matrixWorld)
    })
    across.subVectors(centres[1], centres[0]).normalize()
    skull.worldToLocal(eyeCentre.addVectors(centres[0], centres[1]).multiplyScalar(.5))
    if (across.x < 0) across.negate()
  }
  const up = new T.Vector3(0, 1, 0), back = new T.Vector3().crossVectors(across, up).normalize()
  const inverse = new T.Quaternion(), world = new T.Quaternion(), yaw = new T.Quaternion()
  const delta = new T.Quaternion(), axis = new T.Vector3(), pole = new T.Vector3(), segment = new T.Vector3()
  const origin = new T.Vector3(), target = new T.Vector3()
  // The original presentation rig uses a slimmer, gloved palm. Fit the
  // Training hand around the thicker grip while retaining its tip distance.
  const gripX = elaina ? .035 : .041, gripZ = elaina ? .060 : .064
  const gripY = .816 - Math.sqrt(.816 ** 2 + .033 ** 2 + .061 ** 2 - gripX ** 2 - gripZ ** 2)
  function rotation(node: T.Bone) {
    const bind = node.getWorldQuaternion(new T.Quaternion())
    return (q: T.Quaternion) => {
      node.parent!.getWorldQuaternion(inverse).invert()
      node.quaternion.multiplyQuaternions(inverse, q).multiply(bind)
    }
  }
  function follow(name: string, index: number, offset = new T.Quaternion()) {
    const set = rotation(bone(name))
    return () => set(joint[index].getWorldQuaternion(world).premultiply(yaw).multiply(offset))
  }
  const waist = follow('hips', hips), torso = follow('spine01', chest), headRotation = rotation(skull)
  function levelGaze() {
    joint[head].getWorldQuaternion(world).premultiply(yaw)
    axis.copy(back).applyQuaternion(world)
    if (Math.abs(axis.y) < .995) {
      pole.crossVectors(up, axis).normalize()
      delta.setFromUnitVectors(segment.copy(across).applyQuaternion(world), pole)
      world.premultiply(delta)
    }
    headRotation(world)
  }

  // Use the gameplay IK end points but solve with the imported lengths. The
  // clavicle can protract at full reach. Never move the staff to fit a sleeve.
  function chain(i: number, arm: boolean) {
    const sign = i ? 1 : -1, side = i ? '_R' : '_L'
    const upper = bone((arm ? 'arm00' : 'thigh00') + side)
    const lower = bone((arm ? 'forearm01' : 'leg01') + side)
    const end = (arm ? 'hand' : 'foot') + side
    const goal = arm ? arms[i].wrist : legs[i].foot
    const u = position(lower).sub(position(upper)), v = position(bone(end)).sub(position(lower))
    const a = u.length(), b = v.length()
    if (!(a > .12 && a < .6 && b > .12 && b < .6)) throw new Error('Incompatible limb lengths')
    u.normalize()
    v.normalize()
    const rest = upper.position.clone(), setUpper = rotation(upper), setLower = rotation(lower)
    const offset = new T.Quaternion()
    if (arm) offset.setFromEuler(i ? new T.Euler(Math.PI / 2, Math.PI / 2, 0, 'YXZ') : new T.Euler(0, 0, Math.PI / 2))
    const orientEnd = rotation(bone(end))
    const heel = arm ? 0 : position(bone(end)).y
    const ground = new T.Quaternion()
    const foot = new T.Vector3()
    const stance = (surface: Height) => {
      joint[goal].getWorldPosition(foot)
      foot.y += heel - .095
      foot.applyMatrix4(root.matrixWorld)
      ground.identity()
      if (surface === flat) return 0
      // Fit a tangent plane over one shoe. Plant the sole, not the ankle.
      const { x, z } = foot
      axis.set(surface(x - .06, z) - surface(x + .06, z), .12, surface(x, z - .06) - surface(x, z + .06))
      axis.normalize()
      ground.setFromUnitVectors(up, axis)
      foot.y += surface(x, z) - root.position.y + heel * (1 / axis.y - 1)
      upper.getWorldPosition(origin)
      const reach = a + b - .001
      const drop = Math.sqrt(Math.max(0, reach * reach - (origin.x - x) ** 2 - (origin.z - z) ** 2))
      return T.MathUtils.clamp(origin.y - foot.y - drop, 0, .11)
    }
    const solve = () => {
      upper.position.copy(rest)
      upper.getWorldPosition(origin)
      // Keep the shaft between thumb and fingertips despite the shorter palm.
      if (!arm) target.copy(foot)
      else if (i) target.set(gripX - .018, gripY, gripZ - .08)
        .applyMatrix4(joint[goal].matrixWorld).applyMatrix4(root.matrixWorld)
      else joint[goal].getWorldPosition(target).applyMatrix4(root.matrixWorld)
      const distance = axis.subVectors(target, origin).length()
      const limit = a + b - .0001
      let reach = T.MathUtils.clamp(distance, Math.abs(a - b) + .001, limit)
      // Blend into full extension rather than snapping through a straight
      // elbow as the wrist target crosses the reach sphere.
      if (arm && distance > limit - .04) reach = limit - .04 * Math.exp((limit - .04 - distance) / .04)
      axis.normalize()
      if (arm && distance > reach) {
        origin.addScaledVector(axis, i ? distance - reach : Math.min(.032, distance - reach))
        upper.position.copy(upper.parent!.worldToLocal(origin))
      }
      const along = (a * a - b * b + reach * reach) / (2 * reach)
      if (arm) pole.set(i ? .24 : -.42, i ? -.58 : -.68, .94)
      else pole.set(.13 * sign, 0, -1)
      pole.applyQuaternion(yaw)
      pole.addScaledVector(axis, -pole.dot(axis)).setLength(Math.sqrt(Math.max(0, a * a - along * along)))
      segment.copy(axis).multiplyScalar(along).add(pole)
      setUpper(delta.setFromUnitVectors(target.copy(u).applyQuaternion(yaw), segment.normalize()).multiply(yaw))
      segment.copy(axis).multiplyScalar(reach - along).sub(pole)
      setLower(delta.setFromUnitVectors(target.copy(v).applyQuaternion(yaw), segment.normalize()).multiply(yaw))
      joint[goal].getWorldQuaternion(world).premultiply(yaw).multiply(offset)
      orientEnd(world.premultiply(ground))
    }
    return { solve, stance }
  }
  const limbs = [chain(0, false), chain(1, false), chain(0, true), chain(1, true)]
  // Close each phalanx around the native staff in T-pose space.
  for (const [finger, flexion] of Object.entries({
    index: [elaina ? -.012 : .103, 1.23, .89], middle: [elaina ? .082 : .15, 1.30, .90],
    ring: [elaina ? .002 : .075, 1.19, .85], little: [elaina ? -.32 : -.20, 1.12, .85],
    thumb: [elaina ? .872 : .884, -.21, -.31],
  })) {
    for (const [i, angle] of flexion.entries()) {
      const node = model.getObjectByName('cf_j_' + finger + '0' + (i + 1) + '_R')
      if (!node) continue
      node.getWorldQuaternion(inverse).invert()
      node.rotateOnAxis(axis.set(0, 0, -1).applyQuaternion(inverse), angle)
    }
  }
  const accessories = elaina ? elainaEquipment(skull, bone('spine03'), bone('hips'), driver, model) : undefined
  const dynamics = kksDynamics(model, skull, bone('hips'), root)
  const train = elaina ? astralTrain(model, layers, driver, dye) : undefined
  let style = followGear
  let outfit = defaultLoadout
  function dress(draft: Loadout) {
    const loadout = silhouette(draft, style)
    const formal = style.coat === 'astral'
    for (const area of areas) panels[area].value = areaColour(dye.fabric.value, area, style)
    if (portrait) portrait.brim.value.w = loadout.head === 'wizard' ? 1 : loadout.head === 'helm' ? 2 : 0
    dye.value = weaves[formal ? 'astral' : loadout.body]
    const parts = accessories?.(loadout, dye.fabric.value, formal, style)
    dye.hosiery.value = parts ? weaves[parts.hosiery] : dye.value
    train?.(parts?.hem === 'astral')
  }
  function wear(next: Style) {
    style = next
    dress(outfit)
  }
  function equip(loadout: Loadout) {
    outfit = loadout
    dress(loadout)
  }
  root.add(model)
  function setExpression(blinkWeight: number, focus: number) {
    for (const set of blink) set(blinkWeight)
    if (blink.length) for (const eye of eyes) eye.visible = blinkWeight < .93
    for (const set of expressions) set(focus * .62)
  }
  function update(elapsed = 0, surface: Height = flat, cast = -1, deferMesh=false) {
    root.getWorldQuaternion(yaw)
    model.position.copy(joint[hips].position)
    model.position.y -= .973
    waist()
    torso()
    model.position.y -= Math.max(limbs[0].stance(surface), limbs[1].stance(surface))
    for (const limb of limbs) limb.solve()
    levelGaze()
    if (portrait) {
      const sun = portrait.sun.value.set(-.6, .6, -.5)
      if (driver.light) sun.copy(driver.light.uKey.value)
      sun.applyQuaternion(skull.getWorldQuaternion(inverse).invert())
      portrait.toHead.value.copy(inverse)
      expression(portrait.gaze.value, elapsed, cast, blinkWeight(elapsed))
      if (portrait.gaze.value.z > 0 && eyes.length === 2) {
        skull.localToWorld(toTip.copy(eyeCentre))
        toTip.subVectors(driver.tip, toTip).applyQuaternion(inverse)
        followTip(portrait.gaze.value, toTip, cast)
      }
    }
    setExpression(portrait?.gaze.value.w ?? blinkWeight(elapsed), portrait?.gaze.value.z ?? 0)
    dynamics(elapsed,deferMesh)
    shadows?.invalidate()
  }
  update()
  function recolour(fabric: Fabric) {
    dye.fabric.value = swatches[fabric]
    dress(outfit)
  }
  // Reuse a single offscreen target while orbiting this rig in the sheet.
  let sheet: { target: T.WebGLRenderTarget; pixels: Uint8Array; image: ImageData } | undefined
  function preview(renderer: T.WebGLRenderer, canvas: HTMLCanvasElement, draft: Loadout, view: Preview, angle = 0) {
    dynamics.present()
    const ctx = canvas.getContext('2d')
    if (!ctx || renderer.getContext().isContextLost()) return
    const { width, height } = canvas
    const centre = position(skull)
    const worn = outfit
    const { head } = silhouette(draft, style)
    const hat = elaina && head === 'wizard'
    const camera = new T.PerspectiveCamera(42, width / height, .05, 10)
    if (view === 'face' || view === 'focus' || view === 'half' || view === 'blink') {
      centre.y += portrait && head === 'none' ? .106 : .092
      camera.position.set(.016, .012, portrait ? -.469 : -.551)
    } else if (view === 'gear') {
      centre.y += hat ? .043 : elaina && head === 'helm' ? -.075 : -.135
      camera.position.set(.49, .065, -.99).multiplyScalar(hat ? 1.45 : 1.07)
    } else {
      centre.copy(root.position)
      centre.y += hat ? 1.05 : .94
      camera.position.set(.34, .13, (view === 'back' ? 1 : -1) * (hat ? 3.02 : 2.72))
    }
    camera.position.applyAxisAngle(up, -angle).applyQuaternion(root.quaternion).add(centre)
    camera.lookAt(centre)
    if (!sheet || sheet.target.width !== width || sheet.target.height !== height) {
      sheet?.target.dispose()
      sheet = {
        target: new T.WebGLRenderTarget(width, height, {
          samples: Math.min(4, renderer.capabilities.maxSamples), colorSpace: T.SRGBColorSpace,
        }),
        pixels: new Uint8Array(width * height * 4),
        image: ctx.createImageData(width, height),
      }
    }
    const { target, pixels, image } = sheet
    const gaze = portrait?.gaze.value.clone()
    const previous = renderer.getRenderTarget()
    const colour = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha()
    try {
      dress(draft)
      // A paused world can be mid-blink. Pose the preview only, then
      // restore both uniforms and morph weights before play resumes.
      if (portrait) {
        const gaze = expression(portrait.gaze.value, 0, view === 'focus' ? .42 : -1,
          view === 'blink' ? 1 : view === 'half' ? .5 : 0)
        setExpression(gaze.w, gaze.z)
      }
      renderer.setRenderTarget(target)
      renderer.setClearColor(0, 0)
      renderer.clear()
      renderer.render(model, camera)
      const row = width * 4
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
      for (let i = 0; i < height; i++)
        image.data.set(pixels.subarray(i * row, (i + 1) * row), (height - 1 - i) * row)
      ctx.putImageData(image, 0, 0)
    } finally {
      if (portrait && gaze) {
        portrait.gaze.value.copy(gaze)
        setExpression(gaze.w, gaze.z)
      }
      dress(worn)
      renderer.setRenderTarget(previous)
      renderer.setClearColor(colour, alpha)
    }
  }
  return { update, present:dynamics.present, preview, equip, recolour, wear, dispose() { sheet?.target.dispose(); release(model, layers) } }
}

// Absolute simulation time makes double blinks deterministic on replay.
export function blinkWeight(elapsed: number) {
  const t = elapsed % 12.7
  for (const start of [1.91, 5.46, 5.75, 10.16]) {
    const age = t - start
    if (age >= 0 && age < .219) {
      return T.MathUtils.smoothstep(age, 0, .066) * (1 - T.MathUtils.smoothstep(age, .096, .219))
    }
  }
  return 0
}
