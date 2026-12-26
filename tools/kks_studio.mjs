import { readFileSync as read, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

// Extend a local, unanimated JK01 GLB with the matching T-pose
// blink and original mask layers. No Blender, Unity or KKS process is used.
const [, , source, kks, output] = process.argv
assert(output?.endsWith('.glb'), 'Usage: node tools/kks_studio.mjs input.glb <02Chrysoprase/KKS> output.glb')
const maker = join(kks, 'JK01_MotionQA/export/Maker/Export_PMX')
const face = join(kks, 'Signal06/Project/Assets/JK01Face')
const candidates = readdirSync(maker, { recursive: true }).filter(p => p === join(p.split(/[\\/]/)[0], 'model.pmx'))
assert.equal(candidates.length, 1, 'Expected one JK01 Maker base')
const pmx = read(join(maker, candidates[0]))
const input = read(source), jsonSize = input.readUInt32LE(12)
const gltf = JSON.parse(input.subarray(20, 20 + jsonSize))
const sailor = gltf.meshes.some(mesh => mesh.name === 'Sailor__cf_m_bot_skirt01')
const prefix = sailor ? 'Sailor__cf_m_' : 'Training__cf_m_'
const capture = join(kks, 'JK01_MotionQA/motion/export', sailor ? 'sailor' : 'train', 'meshes')
const binary = input.subarray(28 + jsonSize), chunks = [binary]
let length = binary.length

function add(bytes) {
  const index = gltf.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length }) - 1
  const padding = Buffer.alloc((4 - bytes.length % 4) % 4)
  length += bytes.length + padding.length
  chunks.push(bytes, padding)
  return index
}

function view(index) {
  const { byteOffset = 0, byteLength } = gltf.bufferViews[index]
  return binary.subarray(byteOffset, byteOffset + byteLength)
}
for (const [kind, layer] of [['face_00', 'Face'], ['hitomi_00', 'Iris'], ['hitomi_00_B', 'Iris']]) {
  const image = gltf.images.find(item => item.name === prefix + kind)
  assert(image && view(image.bufferView).equals(read(join(face, 'JK01_' + layer + '.png'))), 'Wrong JK01 layer: ' + kind)
}
const layers = ['Detail', 'HighlightUp', 'HighlightDown'].map(name => {
  const bufferView = add(read(join(face, 'JK01_' + name + '.png')))
  const index = gltf.images.push({ name, mimeType: 'image/png', bufferView }) - 1
  return gltf.textures.push({ source: index }) - 1
})
gltf.scenes[gltf.scene].extras = { ...gltf.scenes[gltf.scene].extras, jk01Layers: layers }

// This Maker export uses contiguous 16-bit PMX vertex indices and UTF-16LE
// names. Reject any other layout before writing the new optional resource.
function morph(key, count) {
  const name = Buffer.from(key, 'utf16le')
  const offset = pmx.indexOf(name)
  assert(offset >= 4 && pmx.readUInt32LE(offset - 4) === name.length)
  const start = offset + name.length + 10
  assert.equal(pmx.readUInt32LE(start - 4), count, key)
  const first = pmx.readUInt16LE(start)
  for (let i = 0; i < count; i++) assert.equal(pmx.readUInt16LE(start + 14 * i), first + i)
  return (i, axis) => pmx.readFloatLE(start + 14 * i + 2 + 4 * axis)
}

const profiles = [
  ['face_00', 449, 'eye_face.f00'], ['noseline_00', 451, 'eye_nose.nl00'],
  ['eyeline_00_up', 454, 'eye_line_u.elu00'], ['eyeline_down', 455, 'eye_line_l.ell00'],
  ['sirome_00', 459, 'eye_siroL.sL00'], ['sirome_00_B', 460, 'eye_siroR.sR00'],
]
for (const [name, id, key] of profiles) {
  const mesh = gltf.meshes.find(m => m.name === prefix + name)
  const primitive = mesh.primitives[0]
  assert(!primitive.targets)
  const a = gltf.accessors[primitive.attributes.POSITION]
  const rest = read(join(capture, id + '.rest')), n = rest.length / 12
  const position = view(a.bufferView)
  assert(a.componentType === 5126 && a.count === n && position.length === n * 12)
  const closed = morph(key + '_def_cl', n), open = morph(key + '_def_op', n)
  const bytes = Buffer.alloc(n * 12), min = [0, 0, 0], max = [0, 0, 0]
  let error = 0
  for (let i = 0; i < n; i++) {
    let best = -1, distance = Infinity
    for (let j = 0; j < n; j++) {
      const x = position.readFloatLE(12*i) + rest.readFloatLE(12*j)
      const y = position.readFloatLE(12*i+4) - rest.readFloatLE(12*j+4)
      const z = position.readFloatLE(12*i+8) - rest.readFloatLE(12*j+8)
      const d = x*x + y*y + z*z
      if (d < distance) { best = j; distance = d }
    }
    error = Math.max(error, Math.sqrt(distance))
    for (let k = 0; k < 3; k++) {
      // The source rest face already contains 16% closed + 84% open.
      const d = Math.fround((k === 2 ? -.84 : .84) * (closed(best, k) - open(best, k)))
      bytes.writeFloatLE(d, 12*i + 4*k)
      min[k] = Math.min(min[k], d)
      max[k] = Math.max(max[k], d)
    }
  }
  assert(error < .000005, 'Incompatible T-pose ' + name)
  console.log(name, n, 'max matching error (mm)', error * 1000)
  const index = gltf.accessors.push({ bufferView: add(bytes), componentType: 5126, count: n, type: 'VEC3', min, max }) - 1
  primitive.targets = [{ POSITION: index }]
  mesh.weights = [0]
  mesh.extras = { ...mesh.extras, targetNames: ['Blink'] }
}
gltf.buffers[0].byteLength = length
const json = Buffer.from(JSON.stringify(gltf))
const manifest = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)])
const header = Buffer.from(input.subarray(0,20)), binHeader = Buffer.from(input.subarray(20 + jsonSize,28 + jsonSize))
header.writeUInt32LE(28 + manifest.length + length, 8)
header.writeUInt32LE(manifest.length, 12)
binHeader.writeUInt32LE(length)
writeFileSync(output, Buffer.concat([header, manifest, binHeader, ...chunks]), {flag:'wx'})
