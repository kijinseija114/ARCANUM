import * as T from 'three'
import { pleatContact } from './kksPleats'

// Weld coincident UV/back-face copies only for the relaxation stencil. Keeping
// the index buffer and attribute layout preserves both sides and every seam.
export function relaxPleats(geometry: T.BufferGeometry) {
  const index = geometry.index
  if (!index) return
  const pos = geometry.getAttribute('position')
  const groups = new Map<string, number>()
  const points: T.Vector3[] = [], neighbours: Set<number>[] = []
  const weld = new Uint32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(pos, i)
    const key = v.toArray().map(n => n.toFixed(5)).join('/')
    if (!groups.has(key)) {
      groups.set(key, points.length)
      points.push(v)
      neighbours.push(new Set())
    }
    weld[i] = groups.get(key)!
  }
  for (let i = 0; i < index.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = weld[index.getX(i+j)], b = weld[index.getX(i+(j+1)%3)]
      neighbours[a].add(b)
      neighbours[b].add(a)
    }
  }
  const rest = points.map(p => p.clone()), target = new T.Vector3()
  for (let pass = 0; pass < 4; pass++) {
    const old = points.map(p => p.clone())
    for (let i = 0; i < points.length; i++) {
      if (!neighbours[i].size) continue
      target.set(0, 0, 0)
      for (const j of neighbours[i]) target.add(old[j])
      points[i].lerp(target.divideScalar(neighbours[i].size), .35)
        .sub(rest[i]).clampLength(0, .004).add(rest[i])
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const p = points[weld[i]]
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  pos.needsUpdate = true
}

const ab = new T.Vector3(), cd = new T.Vector3(), gap = new T.Vector3()
const unit = (n: number) => T.MathUtils.clamp(n, 0, 1)

/** Position-based contact between two disjoint cloth edges. Distribute the
 * correction by barycentric weights. Anchors have zero inverse mass. */
export function separateEdges(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3,
  thickness: number, fixedA = false, fixedC = false) {
  ab.subVectors(b, a)
  cd.subVectors(d, c)
  gap.subVectors(a, c)
  const aa = ab.lengthSq(), cc = cd.lengthSq(), ac = ab.dot(cd)
  if (aa < 1e-12 || cc < 1e-12) return false
  const u = gap.dot(ab), v = gap.dot(cd), determinant = aa*cc-ac*ac
  let s = determinant > 1e-15 ? unit((ac*v - cc*u)/determinant) : .5
  const t = unit((ac*s + v)/cc)
  s = unit((ac*t - u)/aa)
  gap.addScaledVector(ab, s).addScaledVector(cd, -t)
  const distance = gap.length()
  if (distance >= thickness) return false
  if (distance < 1e-9) {
    gap.crossVectors(ab, cd)
    if (gap.lengthSq() < 1e-16) gap.set(0, 1, 0)
  }
  const wa = fixedA ? 0 : 1-s, wc = fixedC ? 0 : 1-t
  const sum = wa*wa+s*s+wc*wc+t*t
  if (sum < 1e-6) return false
  gap.setLength((thickness - distance) / sum)
  a.addScaledVector(gap, wa)
  b.addScaledVector(gap, s)
  c.addScaledVector(gap, -wc)
  d.addScaledVector(gap, -t)
  return true
}

/** The actual driven skirt joints form an 8 × 4 periodic lattice shared
 * by all three garments. The waist is fixed. Cull by expanded segment bounds
 * before testing long-range folds, including across the rear wrap. */
export function clothContact(panels: { rows: { node: T.Bone }[] }[]) {
  const joints = panels.flatMap(panel => panel.rows.map(row => row.node))
  const points = joints.map(() => new T.Vector3()), start = points.map(() => new T.Vector3())
  const edges: { a: number; b: number; box: T.Box3 }[] = []
  for (let i = 0; i < points.length; i++) {
    if (i % 4 < 3) edges.push({ a: i, b: i+1, box: new T.Box3() })
    if (i % 4) edges.push({ a: i, b: (i+4)%points.length, box: new T.Box3() })
  }
  const inverse = new T.Matrix3(), offset = new T.Vector3()
  return () => {
    for (let i = 0; i < joints.length; i++) start[i].copy(joints[i].getWorldPosition(points[i]))
    let changed = false
    for (let pass = 0; pass < 4; pass++) {
      let contacts = 0
      for (let i = 0; i < edges.length; i++) {
        const { a, b, box } = edges[i]
        box.makeEmpty().expandByPoint(points[a]).expandByPoint(points[b]).expandByScalar(.009)
        for (let j = 0; j < i; j++) {
          const { a: c, b: d, box: other } = edges[j]
          if (a === c || a === d || b === c || b === d || !box.intersectsBox(other)) continue
          if (separateEdges(points[a], points[b], points[c], points[d], .018, !(a%4), !(c%4))) contacts++
        }
      }
      if (!contacts) break
      changed = true
    }
    if (!changed) return
    for (let i = 0; i < joints.length; i++) {
      if (!(i % 4)) continue
      offset.subVectors(points[i], start[i])
      const parent = joints[i].parent!
      if (parent === joints[i-1]) offset.sub(points[i-1]).add(start[i-1])
      inverse.setFromMatrix4(parent.matrixWorld).invert()
      joints[i].position.add(offset.applyMatrix3(inverse))
    }
  }
}

// Body-local X,Y columns. Positive Z faces forward in the imported model.
// Keep front and back distinct so that a turned head cannot drag a lock
// through the collar to the opposite side of the garment.
const W = 54, H = 54, density = 40, bottom = .48
const pad = .018
export class ContactSurface {
  private front = new Float32Array(W * H)
  private back = new Float32Array(W * H)
  clear() {
    this.front.fill(-1)
    this.back.fill(-1)
  }
  add(x: number, y: number, z: number) {
    const i = Math.round(x * density) + W / 2, j = Math.round((y - bottom) * density)
    if (i < 0 || i >= W || j < 0 || j >= H) return
    const k = j * W + i
    this.front[k] = Math.max(this.front[k], z)
    this.back[k] = Math.max(this.back[k], -z)
  }
  // Conservative gather over neighbouring columns covers gaps between
  // vertices and leaves room for interpolation at triangle boundaries.
  close() {
    for (const grid of [this.front, this.back]) {
      // Continue each support point by a cone. Limiting the slope avoids
      // a step discontinuity where a strand crosses the top of a shoulder.
      for (const stride of [1, W]) {
        const drop = (stride === 1 ? .75 : .61) / density
        for (let k = stride; k < grid.length; k++) grid[k] = Math.max(grid[k], grid[k-stride] - drop)
        for (let k = grid.length-stride-1; k >= 0; k--) grid[k] = Math.max(grid[k], grid[k+stride] - drop)
      }
    }
  }
  limit(x: number, y: number, sign: number) {
    const u = x * density + W / 2, v = (y - bottom) * density
    if (u < 2 || u >= W-3 || v < 2 || v >= H-3) return -1
    const i = Math.floor(u), j = Math.floor(v)
    const k = i + j * W, a = u - i, b = v - j, d = sign > 0 ? this.front : this.back
    return (1-b)*((1-a)*d[k]+a*d[k+1]) + b*((1-a)*d[k+W]+a*d[k+W+1])
  }
}

// Cache bind vertices and active influences once. A contact offset is
// unskinned using the actual four-weight Jacobian, never accumulated in bind
// space. This also covers short locks on independent accessory bones.
function sample(mesh: T.SkinnedMesh, sign: number, palette: T.Matrix4[]) {
  const g = mesh.geometry
  const pos = g.getAttribute('position'), joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight')
  const ids: number[] = []
  for (let i = 0; i < pos.count; i++) {
    if (sign ? pos.getY(i) < 1.61 : pos.getY(i) > .62) ids.push(i)
  }
  const rest = new Float32Array(ids.length * 3), masks = new Float32Array(ids.length * 4)
  const bones: number[][] = []
  const offsets = new Uint32Array(ids.length + 1)
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k]
    rest[3*k] = pos.getX(i)
    rest[3*k+1] = pos.getY(i)
    rest[3*k+2] = pos.getZ(i)
    offsets[k] = bones.length
    for (let j = 0; j < 4; j++) {
      const w = weights.getComponent(i, j)
      if (!w) continue
      masks[bones.length] = w
      bones.push(palette[joints.getComponent(i, j)].elements)
    }
  }
  offsets[ids.length] = bones.length
  if (sign && pos instanceof T.BufferAttribute) pos.setUsage(T.DynamicDrawUsage)
  return (surface: ContactSurface) => {
    for (let k = 0; k < ids.length; k++) {
      const x = rest[3*k], y = rest[3*k+1], z = rest[3*k+2]
      let a=0,b=0,c=0,d=0,e=0,f=0,h=0,l=0,m=0,tx=0,ty=0,tz=0
      for (let j = offsets[k]; j < offsets[k+1]; j++) {
        const n = bones[j], w = masks[j]
        a += w*n[0]; b += w*n[4]; c += w*n[8]; tx += w*n[12]
        d += w*n[1]; e += w*n[5]; f += w*n[9]; ty += w*n[13]
        h += w*n[2]; l += w*n[6]; m += w*n[10]; tz += w*n[14]
      }
      const u = a*x + b*y + c*z + tx, v = d*x + e*y + f*z + ty, t = h*x + l*y + m*z + tz
      if (!sign) {
        if (Math.abs(t) < .35) surface.add(u, v, t)
        continue
      }
      const depth = surface.limit(u, v, sign) + pad + (sign < 0 ? .024 * T.MathUtils.smoothstep(1.3-v, 0, .18) : 0) - sign * t
      const rx = b*f-c*e, ry = c*d-a*f, rz = a*e-b*d
      const det = h*rx+l*ry+m*rz
      // A hard max collapses adjacent hair cards onto exactly the same
      // depth at the temple during a cast. Continue the 55 mm transition
      // with a rational tail. Value and slope match at zero, and the
      // remaining clearance decreases strictly with penetration.
      const band = .055
      const smooth = depth > 0 ? depth + band * .25 / (1 + 2 * depth / band)
        : Math.max(0, depth + band) ** 2 / (4 * band)
      // Blend to zero around the attachment. A hard vertex cutoff folds a
      // lock across the face when the casting arm rises beside the temple.
      const pin = T.MathUtils.smoothstep(1.61-y, 0, .11)
      const push = Math.abs(det) > 1e-6 ? sign * smooth * pin / det : 0
      pos.setXYZ(ids[k], x + push*rx, y + push*ry, z + push*rz)
    }
    if (sign) pos.needsUpdate = true
  }
}

// A rigid armour panel can span several contact columns without containing
// a vertex. Sample large triangles in local space once, before they move.
function gearSamples(gear: T.Mesh) {
  const pos = gear.geometry.getAttribute('position'), index = gear.geometry.index
  const samples: number[] = []
  for (let i = 0; i < pos.count; i++) samples.push(pos.getX(i), pos.getY(i), pos.getZ(i))
  if (index) {
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(pos, index.getX(i))
      b.fromBufferAttribute(pos, index.getX(i+1))
      c.fromBufferAttribute(pos, index.getX(i+2))
      const r = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
      const steps = Math.min(8, Math.ceil(r/.022))
      for (let j = 0; j < steps; j++) for (let k = 0; k <= steps-j; k++) {
        if (j === 0 && (k === 0 || k === steps)) continue
        const u = j/steps, v = k/steps, w = 1-u-v
        samples.push(a.x*u+b.x*v+c.x*w, a.y*u+b.y*v+c.y*w, a.z*u+b.z*v+c.z*w)
      }
    }
  }
  return { gear, samples: new Float32Array(samples) }
}

export function hairContact(model: T.Group) {
  const body = model.getObjectByName('Elaina__cf_m_body')
  if (!(body instanceof T.SkinnedMesh)) return
  const skin = body.skeleton, bind = body.bindMatrix, palette = skin.bones.map(() => new T.Matrix4())
  const hair: ReturnType<typeof sample>[] = [], layers: typeof hair = []
  model.traverse(mesh => {
    if (!(mesh instanceof T.SkinnedMesh) || mesh.skeleton !== skin) return
    if (mesh.name.includes('_hair_') && (mesh.geometry.boundingBox?.min.y ?? 0) < 1.39)
      hair.push(sample(mesh, mesh.name.includes('_aurora_') ? -1 : 1, palette))
    if (mesh === body || /_top_(inner|jacket)/.test(mesh.name)) layers.push(sample(mesh, 0, palette))
  })
  const skirt = model.getObjectByName('Elaina__cf_m_bot_skirt03_11284')
  const cloth = [body, model.getObjectByName('Elaina__cf_m_top_inner01_11034'),
    model.getObjectByName('Elaina__cf_m_top_jacket_usagiP_11134')]
    .filter((mesh): mesh is T.SkinnedMesh => mesh instanceof T.SkinnedMesh && mesh.skeleton === skin)
  const pleats = skirt instanceof T.SkinnedMesh && skirt.skeleton === skin ?
    pleatContact(skirt.geometry, cloth.map(mesh => mesh.geometry), palette) : undefined
  if (!hair.length && !pleats) return
  const surface = new ContactSurface(), inverse = new T.Matrix4(), transform = new T.Matrix4()
  const point = new T.Vector3(), normal = new T.Vector3()
  const gearParts = ['VillageCuirass', 'VillageGorget', 'VillageMantle', 'VillageSash', 'VillageBracerL', 'VillageBracerR',
    'AstralYoke', 'AstralBelt', 'AstralCuffL', 'AstralCuffR']
    .map(name => model.getObjectByName(name)).filter((part): part is T.Mesh => part instanceof T.Mesh)
    .map(gearSamples)
  function pose() {
    model.updateWorldMatrix(true, true)
    inverse.copy(model.matrixWorld).invert()
    for (let i = 0; i < palette.length; i++) {
      palette[i].multiplyMatrices(inverse, skin.bones[i].matrixWorld)
        .multiply(skin.boneInverses[i]).multiply(bind)
    }
  }
  return {
    prepare() {
      pose()
      surface.clear()
      for (const layer of layers) layer(surface)
      for (const { gear, samples } of gearParts) {
        if (!gear.visible) continue
        transform.multiplyMatrices(inverse, gear.matrixWorld)
        for (let i = 0; i < samples.length; i += 3) {
          point.fromArray(samples, i).applyMatrix4(transform)
          surface.add(point.x, point.y, point.z + Math.sign(point.z)*.007)
        }
      }
      surface.close()
    },
    constrain(anchor: T.Vector3, dir: T.Vector3, length: number, fringe: boolean) {
      const sign = fringe ? 1 : -1
      point.addVectors(anchor, dir).applyMatrix4(inverse)
      const depth = surface.limit(point.x, point.y, sign) + (fringe ? .016 : .039) - sign * point.z
      if (depth <= 0) return
      normal.set(0, 0, sign).transformDirection(model.matrixWorld)
      const z = normal.dot(dir)
      const target = Math.min(length * .85, z + depth * model.scale.x)
      if (target > z && Math.abs(z) < length - 1e-9) {
        dir.addScaledVector(normal, -z).setLength(Math.sqrt(length*length - target*target)).addScaledVector(normal, target)
      }
    },
    finish(ticks=1) {
      // Still use the palette captured before the locks were constrained.
      pleats?.(ticks)
      pose()
      for (const layer of hair) layer(surface)
    },
  }
}
