import * as T from 'three'

// R8 stores nearest depth over the front 12.75 cm of the head in the
// coordinate's bind space. Static and skinned locks share the rasterizer.
const size = 192
function projector(depth: T.TypedArray) {
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  return (index: T.BufferAttribute | null, p: T.BufferAttribute | T.InterleavedBufferAttribute) => {
    function project(out: T.Vector3, i: number) {
      out.fromBufferAttribute(p, index ? index.getX(i) : i)
      out.x = (out.x + .12) * size / .24 - .5
      out.y = (out.y - 1.36) * size / .24 - .5
    }
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      project(a, i)
      project(b, i + 1)
      project(c, i + 2)
      const minX = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)))
      const maxX = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)))
      const minY = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)))
      const maxY = Math.min(size - 1, Math.floor(Math.max(a.y, b.y, c.y)))
      b.sub(a)
      c.sub(a)
      const area = b.x*c.y - b.y*c.x
      if (Math.abs(area) < 1e-6) continue
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const u = ((x-a.x)*c.y - (y-a.y)*c.x) / area
          const v = ((y-a.y)*b.x - (x-a.x)*b.y) / area
          if (u < 0 || v < 0 || u+v > 1) continue
          const z = Math.round((a.z + b.z*u + c.z*v)*2000)
          const k = y*size + x
          if (z > depth[k]) depth[k] = Math.min(255, z)
        }
      }
    }
  }
}

function front(name: string) { return name.startsWith('Elaina__cf_m_hair_f_') }
function mobile(mesh: T.SkinnedMesh) {
  // Contact projection changes the longer front cards. Two side curls
  // are skinned to the independently animated ElainaLeft/Right chains.
  return (front(mesh.name) && (mesh.geometry.boundingBox?.min.y ?? 2) < 1.39) ||
    /^Elaina__cf_m_hair_(s_02_00_5854|b_12_01_3514)$/.test(mesh.name)
}

export function fringeDepth(model: T.Object3D, fixedOnly = false) {
  const depth = new Uint8Array(size * size)
  const draw = projector(depth)
  model.traverse(part => {
    if (!(part instanceof T.SkinnedMesh) || !front(part.name) || (fixedOnly && mobile(part))) return
    draw(part.geometry.index, part.geometry.getAttribute('position'))
  })
  const texture = new T.DataTexture(depth, size, size, T.RedFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

// Refresh only at portrait distance and only once per pose, including
// when orbiting a frozen preview. Use the final skin *after* hair contact.
export function fringeShadows(model: T.Group, skull: T.Bone) {
  const far = fringeDepth(model), map = fringeDepth(model, true)
  const distant = far.image.data
  const data = map.image.data
  const fixed = data.slice()
  const draw = projector(data)
  const head = new T.Matrix4(), toBind = new T.Matrix4(), point = new T.Vector3()
  const moving: (() => void)[] = []
  model.traverse(mesh => {
    if (!(mesh instanceof T.SkinnedMesh) || !mobile(mesh)) return
    const bone = mesh.skeleton.bones.indexOf(skull)
    if (bone < 0) return
    const bind = mesh.skeleton.boneInverses[bone].clone().invert()
    const count = mesh.geometry.getAttribute('position').count
    const positions = new T.BufferAttribute(new Float32Array(count*3),3)
    moving.push(() => {
      toBind.multiplyMatrices(bind,head).multiply(mesh.matrixWorld)
      for (let i=0; i<count; i++) {
        mesh.getVertexPosition(i,point).applyMatrix4(toBind)
        positions.setXYZ(i,point.x,point.y,point.z)
      }
      draw(mesh.geometry.index,positions)
    })
  })
  let near = false, dirty = true
  function refresh(close: boolean) {
    if (close === near && (!close || !dirty)) return
    if (close) {
      data.set(fixed)
      head.copy(skull.matrixWorld).invert()
      for (const project of moving) project()
      dirty = false
    } else data.set(distant)
    near = close
    map.needsUpdate = true
  }
  data.set(distant)
  far.dispose()
  const face = model.getObjectByName('Elaina__cf_m_face_00')
  if (face instanceof T.SkinnedMesh) {
    const eye = new T.Vector3()
    face.onBeforeRender = (_,__,camera) => refresh(
      eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(point.setFromMatrixPosition(skull.matrixWorld)) < 1.9)
  }
  return { map, refresh, invalidate() { dirty = true } }
}

// Centre and radii for the convex corneal reflection, measured on each
// iris card. The export mirrors the mesh but offsets the two UV islands.
export function irisCap(geometry: T.BufferGeometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  if (max.x-min.x < 1e-5 || max.y-min.y < 1e-5) return new T.Vector4(0,0,0,0)
  return new T.Vector4((min.x+max.x)/2, (min.y+max.y)/2, (max.x-min.x)/2, (max.y-min.y)/2)
}

// The white of each eye and the iris are separate cards with unrelated
// UVs. Sample the silhouette of the white at 17 blink weights so both
// cards see the same moving eyelid shadow. Heights are bind-space metres.
export function eyelidProfiles(model: T.Object3D) {
  const width = 192, rows = 17
  const bytes = new Uint8Array(width * rows * 2)
  // Store the lower and upper edges in RG. A reversed pair means no eye.
  for (let i=0; i<bytes.length; i+=2) bytes[i] = 255
  model.traverse(part => {
    if (!(part instanceof T.SkinnedMesh) || !part.name.includes('sirome')) return
    const blink = part.morphTargetDictionary?.Blink
    if (blink === undefined) return
    const { geometry:g } = part
    const pos = g.getAttribute('position'), delta = g.morphAttributes.position?.[blink]
    if (!delta) return
    const x = new Float32Array(pos.count), y = new Float32Array(pos.count)
    const edge = (a: number, b: number, row: number) => {
      if (x[a] > x[b]) [a,b] = [b,a]
      const begin = Math.max(0,Math.ceil(x[a])), end = Math.min(width-1,Math.floor(x[b]))
      for (let col=begin; col<=end; col++) {
        const t = (col-x[a])/Math.max(1e-6,x[b]-x[a])
        const value = T.MathUtils.clamp(Math.round(y[a]+t*(y[b]-y[a])),0,255)
        const i = 2*(row*width+col)
        bytes[i] = Math.min(bytes[i],value)
        bytes[i+1] = Math.max(bytes[i+1],value)
      }
    }
    for (let row=0; row<rows; row++) {
      const t = row/(rows-1), base = g.morphTargetsRelative ? 1 : 1-t
      for (let i=0; i<pos.count; i++) {
        x[i] = (base*pos.getX(i)+t*delta.getX(i)+.064)*width/.128-.5
        y[i] = (base*pos.getY(i)+t*delta.getY(i)-1.418)*255/.056
      }
      const indices = g.index?.array
      for (let i=0; i<(indices?.length ?? pos.count); i+=3) {
        const a = indices?.[i] ?? i, b = indices?.[i+1] ?? i+1, c = indices?.[i+2] ?? i+2
        edge(a,b,row)
        edge(b,c,row)
        edge(c,a,row)
      }
    }
  })
  const texture = new T.DataTexture(bytes,width,rows,T.RGFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

// Absolute time like A1Body's blinks. A short look away, a fixation and
// return. Both irises in this PMX have the same UV orientation.
export function expression(out: T.Vector4, elapsed: number, cast: number, blink: number) {
  const { smoothstep } = T.MathUtils
  const t = elapsed % 12.7
  const glance = (start: number, end: number) =>
    smoothstep(t, start, start + .084) * (1 - smoothstep(t, end, end + .13))
  const left = glance(.95, 1.81) + glance(8.2, 9.04)
  const right = glance(4.28, 5.38) + glance(10.84, 11.46)
  const focus = smoothstep(cast, 0, .22) * (1 - smoothstep(cast, .42, .96))
  const release = smoothstep(cast, .34, .42) * (1 - smoothstep(cast, .43, .69))
  const lid = Math.max(blink, .10*focus + .11*release)
  const free = (1 - focus) * (1 - lid)
  return out.set((left-right)*.035*free, (.009*left - .015*right)*free + .012*focus, focus, lid)
}

// The two iris cards expose only part of each texture. Aiming past that
// exposed area clips the iris, so limit rotation in the eyes' local frame.
// As the staff releases, return attention to the forward spell trajectory.
export function followTip(gaze: T.Vector4, toTip: T.Vector3, cast: number) {
  if (gaze.z <= 0 || toTip.lengthSq() < 1e-8 || toTip.z <= 0) return
  const weight = gaze.z * (1 - gaze.w) * (1 - T.MathUtils.smoothstep(cast, .31, .53))
  const x = Math.atan2(toTip.x, toTip.z)
  const y = Math.atan2(toTip.y, Math.hypot(toTip.z, toTip.x))
  gaze.x += weight * .047 * Math.tanh(2.4*x)
  gaze.y += weight * .032 * Math.tanh(2.6*y)
}
