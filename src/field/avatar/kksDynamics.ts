import * as T from 'three'
import { clothContact, hairContact, relaxPleats } from './kksContact'
import { untanglePleats } from './kksPleats'

const position = (node: T.Object3D) => node.getWorldPosition(new T.Vector3())
const rotation = (node: T.Object3D) => node.getWorldQuaternion(new T.Quaternion())
const { clamp } = T.MathUtils

/** A chain lives in world space. Its root follows the head immediately. Tips
 * retain inertia when the head turns, then settle under gravity, relative air
 * drag and a restoring torque. Project to the authored length after each step. */
function strand(model: T.Group, name: string, count: number, side: number) {
  const nodes: T.Object3D[] = []
  for (let i = 0; i < count; i++) {
    const node = model.getObjectByName(name + i)
    if (!node || (i && node.parent !== nodes[i - 1])) return
    nodes.push(node)
  }
  const links = nodes.slice(0, -1).map((node, i) => {
    const point = position(nodes[i + 1])
    const rest = point.clone().sub(position(node))
    return { node, point, rest, velocity: new T.Vector3(), bind: rotation(node), length: rest.length() }
  })
  const fringe = side !== 0, long = count === 8, stiffness = fringe ? 760 : long ? 245 : 126
  const pivot = new T.Vector3(), from = new T.Vector3(), anchor = new T.Vector3(), aim = new T.Vector3()
  const base = new T.Vector3(), old = new T.Vector3(), dir = new T.Vector3(), limit = new T.Vector3()
  const parent = new T.Quaternion(), next = new T.Quaternion()
  return (frame: T.Quaternion, dt: number, reset: boolean, contact?: ReturnType<typeof hairContact>) => {
    nodes[0].getWorldPosition(pivot)
    if (reset || from.distanceToSquared(pivot) > .25) {
      anchor.copy(pivot)
      for (const link of links) {
        anchor.add(base.copy(link.rest).applyQuaternion(frame))
        link.point.copy(anchor)
        link.velocity.set(0, 0, 0)
      }
      from.copy(pivot)
    }
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps
    // Keep the side locks outside the cheeks and the ponytail behind the neck.
    limit.set(side, 0, fringe ? 0 : 1).applyQuaternion(frame)
    for (let s = 1; s <= steps; s++) {
      anchor.lerpVectors(from, pivot, s / steps)
      if (s === steps) nodes[0].parent!.getWorldQuaternion(parent)
      for (const { node, point, velocity, rest, bind, length } of links) {
        old.copy(point)
        base.copy(rest).applyQuaternion(frame)
        aim.copy(base).add(anchor).sub(point)
        if (h) {
          velocity.addScaledVector(aim, stiffness * h)
          velocity.y -= 9.81 * h
          velocity.multiplyScalar(1 / (1 + h * ((fringe ? 12 : 5) + 1.25 * velocity.length())))
          point.addScaledVector(velocity, h)
        }
        // Bound the deviation from the rest direction even after a sudden stop.
        dir.copy(point).sub(anchor).setLength(length)
        aim.copy(dir).sub(base).clampLength(0, length * (fringe ? .23 : long ? .45 : .84))
        dir.copy(base).add(aim)
        const inward = dir.dot(limit)
        const minimum = long ? 0 : -length * .12
        if (inward < minimum) dir.addScaledVector(limit, minimum - inward)
        dir.setLength(length)
        contact?.constrain(anchor, dir, length, fringe)
        point.copy(anchor).add(dir)
        if (h) velocity.subVectors(point, old).multiplyScalar(1 / h).clampLength(0, 12)
        if (s === steps) {
          next.setFromUnitVectors(base.normalize(), dir.normalize()).multiply(frame).multiply(bind)
          node.quaternion.copy(parent).invert().multiply(next)
          parent.copy(next)
        }
        anchor.copy(point)
      }
    }
    from.copy(pivot)
  }
}

type Panel = 'skirt' | 'inner' | 'coat' | 'jacket'
type Fit = { source: Float32Array; index: Uint32Array; drape: Float32Array }
const fitted = new WeakMap<T.Group, Partial<Record<Panel,Fit>>>()

// Bound the cache to one avatar root. Switching characters disposes the
// previous GLB and all its GPU objects. Keep only copies of the four bind
// layouts and their corrected positions until this village is released.
export function fitCloth(g: T.BufferGeometry, layer: Panel, owner?: T.Group) {
  const pos = g.getAttribute('position'), index = g.index
  const cacheable = owner && index && pos instanceof T.BufferAttribute &&
    pos.itemSize === 3 && pos.array instanceof Float32Array && !pos.normalized
  const saved = cacheable && fitted.get(owner)?.[layer]
  if (saved && saved.source.length === pos.array.length && saved.index.length === index.count &&
      saved.source.every((v,i) => v === pos.array[i]) && saved.index.every((v,i) => v === index.array[i])) {
    pos.array.set(saved.drape)
    pos.needsUpdate = true
    return true
  }
  const source = cacheable && new Float32Array(pos.array)
  if (layer === 'skirt') relaxPleats(g)
  untanglePleats(g, layer === 'skirt')
  if (source) {
    const cache = fitted.get(owner) ?? {}
    cache[layer] = { source, index: new Uint32Array(index.array), drape: new Float32Array(pos.array) }
    fitted.set(owner,cache)
  }
  return false
}

/** Both skirts have eight pleats with four driven rows each. Adjacent rows and
 * adjacent pleats share normalized weights, including at the rear seam.
 * Remap only this parsed instance. The private GLB is never rewritten. */
function skirtPanels(model: T.Group, hips: T.Object3D, owner?: T.Group) {
  const elaina = model.userData.kksCharacter === 'elaina'
  const skirt = model.getObjectByName(elaina ? 'Elaina__cf_m_bot_skirt03_11284' : 'Sailor__cf_m_bot_skirt01')
  if (!(skirt instanceof T.SkinnedMesh)) return
  const panels = Array.from({ length: 8 }, (_, j) => {
    const angle = j * Math.PI / 4
    const axis = new T.Vector3(Math.sin(angle), 0, -Math.cos(angle))
    const rows = Array.from({ length: 4 }, (_, k) => {
      const node = model.getObjectByName('cf_j_sk_0' + j + '_0' + k)
      if (!(node instanceof T.Bone)) throw new Error('Missing skirt joint')
      const index = skirt.skeleton.bones.indexOf(node)
      if (index < 0) throw new Error('Unbound skirt joint')
      return { node, index, original: node.position.clone(), inverse: rotation(node.parent!).invert() }
    })
    return { axis, rows, lift: 0, angle: 0, rate: 0 }
  })
  const pivot = position(hips), point = new T.Vector3()
  function drape(mesh: T.SkinnedMesh, layer: 'skirt' | 'inner' | 'coat') {
    const lower = mesh.skeleton.bones.findIndex(b => b.name === 'cf_s_waist01')
    const upper = mesh.skeleton.bones.findIndex(b => b.name === 'cf_s_spine01')
    const joints = mesh.geometry.getAttribute('skinIndex'), weights = mesh.geometry.getAttribute('skinWeight')
    const vertices = mesh.geometry.getAttribute('position')
    for (let i = 0; i < joints.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).sub(pivot).divideScalar(model.scale.x)
      if (layer !== 'skirt' && point.y > .05) continue
      const sector = Math.atan2(.8 * point.x, .032 - point.z) * 4 / Math.PI + 8
      const depth = 3 * clamp((-point.y - .042) / (elaina ? .286 : .243), 0, 1)
      const j = Math.floor(sector), k = Math.min(2, Math.floor(depth))
      const f = sector - j, t = depth - k
      const a = panels[j % 8].rows, b = panels[(j + 1) % 8].rows
      if (elaina && point.y > -.042 && upper >= 0 && lower >= 0) {
        // All three layers must agree across the waistband. At this height
        // depth is zero, leaving two influences for the waist and spine.
        const w = T.MathUtils.smoothstep(point.y, -.042, .05)
        joints.setXYZW(i, a[0].index, b[0].index, lower, upper)
        weights.setXYZW(i, (1-f)*(1-w), f*(1-w), w*(1-w), w*w)
      } else {
        joints.setXYZW(i, a[k].index, b[k].index, a[k+1].index, b[k+1].index)
        weights.setXYZW(i, (1-f)*(1-t), f*(1-t), (1-f)*t, f*t)
      }
      if (layer !== 'skirt') {
        const gap = (layer === 'coat' ? .021 : .009) * clamp(-point.y / .09, 0, 1)
        const angle = sector * Math.PI / 4
        vertices.setX(i, vertices.getX(i) - gap * Math.sin(angle))
        vertices.setZ(i, vertices.getZ(i) + gap * Math.cos(angle))
      }
    }
  }
  if (elaina) fitCloth(skirt.geometry,'skirt',owner)
  drape(skirt, 'skirt')
  const cloth = elaina ? clothContact(panels) : undefined
  if (elaina) {
    // All three garment layers need the same deformation below the waistband.
    const jacket = model.getObjectByName('Elaina__cf_m_top_jacket_usagiP_11124')
    const inner = model.getObjectByName('Elaina__cf_m_top_inner01_11034')
    const coat = model.getObjectByName('Elaina__cf_m_top_jacket_usagiP_11134')
    // Clear folds inside each authored garment before moving its outer edge
    // away from the lining. Keep the upper jacket's original bone weights.
    if (jacket instanceof T.SkinnedMesh) fitCloth(jacket.geometry,'jacket',owner)
    if (inner instanceof T.SkinnedMesh) fitCloth(inner.geometry,'inner',owner)
    if (coat instanceof T.SkinnedMesh) fitCloth(coat.geometry,'coat',owner)
    if (inner instanceof T.SkinnedMesh && coat instanceof T.SkinnedMesh) {
      drape(inner, 'inner')
      drape(coat, 'coat')
    }
  }
  const legs = ['L', 'R'].map(side => ({
    hip: model.getObjectByName('cf_j_thigh00_' + side)!,
    knee: model.getObjectByName('cf_j_leg01_' + side)!,
    dir: new T.Vector3(),
  }))
  const inverseBind = rotation(hips).invert(), local = new T.Quaternion()
  const speed = new T.Vector3(), previous = new T.Vector3(), offset = new T.Vector3()
  return (dt: number, reset: boolean) => {
    hips.getWorldQuaternion(local).multiply(inverseBind).invert()
    hips.getWorldPosition(point)
    if (dt && !reset) speed.subVectors(previous, point).multiplyScalar(1 / dt).applyQuaternion(local).clampLength(0, 8)
    else speed.set(0, 0, 0)
    previous.copy(point)
    for (const { hip, knee, dir } of legs) {
      knee.getWorldPosition(dir).sub(hip.getWorldPosition(point)).applyQuaternion(local).normalize()
    }
    for (const panel of panels) {
      panel.lift = 0
      for (const { dir } of legs) {
        const radial = Math.max(0, dir.dot(panel.axis))
        const slope = Math.max(0, Math.atan2(radial, Math.max(.04, -dir.y)) - .17)
        panel.lift = Math.max(panel.lift, slope * Math.min(1, 1.7 * radial / Math.max(.01, Math.hypot(dir.x, dir.z))))
      }
    }
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps
    for (let j = 0; j < 8; j++) {
      const p = panels[j]
      const minimum = .64*p.lift + .18*(panels[(j+1)%8].lift + panels[(j+7)%8].lift)
      // Thigh contact pushes the cloth out immediately. It drops back with
      // inertia and damping once the leg clears, with the rear pleats trailing.
      const goal = minimum + clamp(speed.dot(p.axis) * .021, 0, .15)
      if (reset) { p.angle = minimum; p.rate = 0 }
      for (let s = 0; s < steps; s++) {
        p.rate += ((goal - p.angle) * 205 - p.rate * 22) * h
        p.angle += p.rate * h
        if (p.angle < minimum) { p.angle = minimum; p.rate = 0 }
      }
      const tilt = Math.min(1.5, p.angle + .2 * Math.max(0, p.angle - .85))
      const sine = Math.sin(tilt)
      for (const [k, row] of p.rows.entries()) {
        offset.copy(p.axis).multiplyScalar(k === 0 ? .004 :
          (elaina ? .19 * sine + .058 : .15 * sine + .028) / 3)
        if (k) offset.y = ((1 - Math.cos(tilt)) * .21 + sine * .06 + .1 * sine ** 3) / 3
        row.node.position.copy(row.original).add(offset.applyQuaternion(row.inverse))
      }
    }
    cloth?.()
  }
}

export function kksDynamics(model: T.Group, head: T.Object3D, hips: T.Object3D, owner?: T.Group) {
  const locks = model.userData.kksCharacter === 'elaina' ? [
    strand(model, 'cf_J_hairB_0', 8, 0),
    strand(model, 'cf_J_hairBL_0', 8, 0),
    strand(model, 'cf_J_hairBR_0', 8, 0),
    strand(model, 'ElainaLeft', 7, -1),
    strand(model, 'ElainaRight', 6, 1),
  ] : [
    strand(model, 'cf_J_hairBpo_01_0', 5, 0),
    strand(model, 'cf_J_hairFL_02_0', 4, -1),
    strand(model, 'cf_J_hairFR_02_0', 4, 1),
  ]
  const skirt = skirtPanels(model, hips, owner)
  const contact = model.userData.kksCharacter === 'elaina' ? hairContact(model) : undefined
  const frame = new T.Quaternion(), inverse = rotation(head).invert()
  const last = new T.Vector3(), here = new T.Vector3()
  let previous: number | undefined, pending=0
  // The bone simulation samples the torso on every fixed step. Neither
  // the final hair vertices nor the pleat projection feed its next pose.
  // When the renderer catches up, solve those two render meshes once.
  function present(){
    if(!pending)return
    contact?.finish(pending)
    pending=0
  }
  function advance(time: number, deferMesh=false){
    hips.getWorldPosition(here)
    const elapsed = time - (previous ?? time)
    const reset = previous === undefined || elapsed < 0 || elapsed > .1 || here.distanceToSquared(last) > .25
    const dt = reset ? 0 : elapsed
    previous = time
    last.copy(here)
    head.getWorldQuaternion(frame).multiply(inverse)
    skirt?.(dt, reset)
    contact?.prepare()
    for (const lock of locks) lock?.(frame, dt, reset, contact)
    pending++
    if(!deferMesh)present()
  }
  return Object.assign(advance,{present})
}
