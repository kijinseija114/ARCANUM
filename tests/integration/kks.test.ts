import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { afterEach, expect, it, vi } from 'vitest'
import { createAvatar } from '../../src/field/avatar'
import { blinkWeight } from '../../src/field/avatar/kks'
import { kksDynamics } from '../../src/field/avatar/kksDynamics'
import { localWardrobe, wardrobe } from '../../src/field/avatar/wardrobe'
import { defaultLoadout } from '../../src/field/equipment'

// Synthetic T-pose. No private FBX or texture is required for CI.
function model() {
  const group = new T.Group()
  function bone(name: string, parent: T.Object3D, x: number, y: number) {
    const joint = new T.Bone()
    joint.name = 'cf_j_' + name
    joint.position.set(x, y, 0)
    parent.add(joint)
    return joint
  }
  const hips = bone('hips', group, 0, 1.04), chest = bone('spine01', hips, 0, .01)
  bone('head', chest, 0, .33)
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    const arm = bone('arm00_' + side, chest, s * .1, .24)
    const elbow = bone('forearm01_' + side, arm, s * .23, 0)
    bone('hand_' + side, elbow, s * .23, 0)
    const thigh = bone('thigh00_' + side, hips, s * .08, -.15)
    const knee = bone('leg01_' + side, thigh, 0, -.42)
    bone('foot_' + side, knee, 0, -.44)
  }
  const mesh = new T.SkinnedMesh(new T.BufferGeometry(), new T.MeshStandardMaterial({ map: new T.Texture() }))
  mesh.bind(new T.Skeleton([hips]))
  group.add(mesh)
  return { group, mesh }
}

function localAsset(scene: T.Group) {
  vi.stubGlobal('window', { location: { search: '?avatar=kks&costume=training' } })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('glTF')))
  vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockResolvedValue({ scene } as GLTF)
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('retargets a moving cast to a rig with different proportions without altering the release point', async () => {
  const original = createAvatar(new T.Scene(), true)
  const { group, mesh } = model(), scene = new T.Scene()
  localAsset(group)
  const avatar = createAvatar(scene, true)
  const body = scene.children[0].children[0] as T.Mesh
  const originalCount = body.geometry.drawRange.count
  await vi.waitFor(() => expect(group.parent === scene.children[0]).toBe(true))
  expect(body.geometry.drawRange.count).toBeLessThan(originalCount)
  const staff = body.geometry.drawRange.count
  avatar.equip({ ...defaultLoadout, body: 'plate', head: 'helm' })
  expect(body.geometry.drawRange.count).toBe(staff)
  avatar.equip({ ...defaultLoadout, shaft: 'oak', core: 'amber', focus: 'sun' })
  expect(body.geometry.drawRange.count).not.toBe(staff)
  const wrist = group.getObjectByName('cf_j_hand_R')!
  const elbow = group.getObjectByName('cf_j_forearm01_R')!
  const head = group.getObjectByName('cf_j_head')!
  const forearm = wrist.getWorldPosition(new T.Vector3()).distanceTo(elbow.getWorldPosition(new T.Vector3()))
  const position = new T.Vector3()
  for (let n = 0; n < 90; n++) {
    const pose = { x: n / 20, y: .4, z: -n / 15, yaw: n / 20, speed: 5, moveX: 3, moveZ: -4,
      elapsed: n / 60, dt: 1 / 60, cast: n % 30 / 30, ritual: n >= 45 }
    original.update(pose)
    avatar.update(pose)
    expect(avatar.tip.toArray()).toEqual(original.tip.toArray())
    expect(wrist.getWorldPosition(position).distanceTo(avatar.tip)).toBeCloseTo(Math.hypot(.033, .061, .816), 5)
    expect(position.distanceTo(elbow.getWorldPosition(new T.Vector3()))).toBeCloseTo(forearm, 5)
    expect(new T.Vector3(1, 0, 0).transformDirection(head.matrixWorld).y).toBeCloseTo(0, 5)
  }
  const release = vi.spyOn(mesh.material.map!, 'dispose')
  avatar.dispose()
  original.dispose()
  expect(release).toHaveBeenCalledOnce()
  expect(group.parent).toBe(null)
})

it('plants both feet along the slope and still loads a plain GLB if Studio data is unavailable', async () => {
  const { group } = model(), scene = new T.Scene()
  localAsset(group)
  vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>missing</html>'))
  const avatar = createAvatar(scene, true)
  await vi.waitFor(() => expect(group.parent === scene.children[0]).toBe(true))
  expect(vi.mocked(fetch).mock.calls.map(call => call[0])).toEqual(['./.local/kks/studio.glb', './.local/kks/avatar.glb'])
  const slope = (x: number, z: number) => .21 * x - .16 * z
  avatar.fitShadow(slope)
  const groundNormal = new T.Vector3(-.21, 1, .16).normalize()
  const ankleHeight = .03 * 1.434 / 1.29
  for (let i = 0; i < 48; i++) {
    avatar.update({ x: 2, y: slope(2, 1), z: 1, yaw: i / 7, speed: 0, moveX: 0, moveZ: 0,
      elapsed: i / 60, dt: 1 / 60, cast: -1, ritual: false })
    for (const side of ['L', 'R']) {
      const foot = group.getObjectByName('cf_j_foot_' + side)!
      expect(foot.getWorldPosition(new T.Vector3()).dot(groundNormal)).toBeCloseTo(ankleHeight, 5)
      expect(new T.Vector3(0, 1, 0).transformDirection(foot.matrixWorld).dot(groundNormal)).toBeCloseTo(1, 5)
    }
  }
  avatar.dispose()
})

it('replays lid closure, hold, slower release and double blink independently of sample order', () => {
  const times = [0, 1.943, 1.997, 2.0675, 2.13, 5.54, 5.71, 5.83]
  const expected = [0, .5, 1, .5, 0, 1, 0, 1]
  for (let n = times.length - 1; n >= 0; n--) {
    expect(blinkWeight(times[n])).toBeCloseTo(expected[n], 6)
    expect(blinkWeight(times[n] + 12.7)).toBeCloseTo(expected[n], 6)
  }
})

it('keeps the outfitted native model if the supplied rig is incompatible', async () => {
  const scene = new T.Scene(), warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  localAsset(new T.Group())
  const avatar = createAvatar(scene, true)
  const body = scene.children[0].children[0] as T.Mesh
  const originalCount = body.geometry.drawRange.count
  await vi.waitFor(() => expect(warning).toHaveBeenCalledWith(expect.stringContaining('已保留观星师')))
  expect(body.geometry.drawRange.count).toBe(originalCount)
  expect(scene.children[0].children.length).toBe(3)
  avatar.dispose()
})

it('keeps the last working outfit on load failure and ignores a stale switch after returning to native', async () => {
  const { group } = model(), scene = new T.Scene()
  localAsset(group)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const avatar = createAvatar(scene, true)
  await vi.waitFor(() => expect(wardrobe.read().current).toBe('training'))
  vi.mocked(fetch).mockResolvedValueOnce(new Response('missing', { status: 404 }))
  wardrobe.select('sailor')
  await vi.waitFor(() => expect(wardrobe.read()).toEqual({ current: 'training', missing: 'sailor' }))
  expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe('./.local/kks-v3/sailor.glb')
  expect(group.parent === scene.children[0]).toBe(true)
  wardrobe.select('sailor')
  expect(wardrobe.read().loading).toBe('sailor')
  wardrobe.select('native')
  await vi.waitFor(() => expect(wardrobe.read()).toEqual({ current: 'native' }))
  expect(group.parent).toBe(null)
  expect(GLTFLoader.prototype.parseAsync).toHaveBeenCalledOnce()
  avatar.dispose()
})

it('maintains link lengths as the ponytail trails motion and resets on teleport', () => {
  const root = new T.Group(), head = new T.Bone(), hips = new T.Bone()
  root.add(head, hips)
  const locks: T.Bone[] = []
  for (let i = 0; i < 5; i++) {
    const bone = new T.Bone()
    bone.name = 'cf_J_hairBpo_01_0' + i
    bone.position.y = i ? -.08 : 0
    const parent = locks.at(-1) ?? head
    parent.add(bone)
    locks.push(bone)
  }
  const update = kksDynamics(root, head, hips)
  const point = (i: number) => locks[i].getWorldPosition(new T.Vector3())
  update(0)
  root.position.x = .035
  update(1 / 60)
  expect(point(4).x).toBeLessThan(.018)
  for (let i = 1; i < locks.length; i++) expect(point(i).distanceTo(point(i - 1))).toBeCloseTo(.08, 7)
  root.position.x = 10
  update(2 / 60)
  expect(point(4).x).toBeCloseTo(10, 7)
  expect(point(4).y).toBeCloseTo(-.32, 7)
})

it('defaults to Elaina on loopback development and explicit KKS links only', () => {
  const location = { hostname: 'localhost', search: '' }
  vi.stubGlobal('window', { location })
  vi.stubEnv('DEV', true)
  expect(localWardrobe()).toBe('elaina')
  location.search = '?avatar=native'
  expect(localWardrobe()).toBe('native')
  location.search = ''
  location.hostname = 'example.invalid'
  expect(localWardrobe()).toBeUndefined()
  location.hostname = 'localhost'
  vi.stubEnv('DEV', false)
  expect(localWardrobe()).toBeUndefined()
  location.search = '?avatar=kks'
  expect(localWardrobe()).toBe('elaina')
  location.search = '?avatar=kks&costume=sailor'
  expect(localWardrobe()).toBe('sailor')
  location.search = '?avatar=kks&costume=training'
  expect(localWardrobe()).toBe('training')
  vi.unstubAllEnvs()
})

it('rejects a different character in the Elaina slot without silently relabelling JK01', async () => {
  const { group } = model(), scene = new T.Scene()
  localAsset(group)
  vi.stubGlobal('window', { location: { search: '?avatar=kks' } })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const avatar = createAvatar(scene, true)
  await vi.waitFor(() => expect(wardrobe.read()).toEqual({ current: 'native', missing: 'elaina' }))
  expect(vi.mocked(fetch).mock.calls.map(call => call[0])).toEqual(['./.local/kks-look/avatar.glb', './.local/kks-elaina/avatar.glb'])
  expect(group.parent).toBe(null)
  avatar.dispose()
})

it('fits the village gear over the original Elaina coordinate and frees it on exit', async () => {
  const { group, mesh } = model()
  const spine = new T.Bone()
  spine.name = 'cf_j_spine03'
  group.getObjectByName('cf_j_spine01')!.add(spine)
  group.userData.kksCharacter = 'elaina'
  mesh.name = 'Elaina__cf_m_bot_skirt03_11284'
  const hips = mesh.skeleton.bones[0]
  const panels = Array.from({ length: 32 }, (_, i) => {
    const node = new T.Bone()
    node.name = 'cf_j_sk_0' + Math.floor(i / 4) + '_0' + (i % 4)
    hips.add(node)
    return node
  })
  const waist = new T.Bone(), torso = new T.Bone()
  waist.name = 'cf_s_waist01'
  torso.name = 'cf_s_spine01'
  hips.add(waist, torso)
  group.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton([hips, ...panels, waist, torso]))
  mesh.geometry.setAttribute('position', new T.Float32BufferAttribute([0, .9, -.1, .07, 1.04, -.1], 3))
  mesh.geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(8), 4))
  mesh.geometry.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4))
  localAsset(group)
  vi.stubGlobal('window', { location: { search: '?avatar=kks' } })
  const avatar = createAvatar(new T.Scene(), true)
  await vi.waitFor(() => expect(wardrobe.read().current).toBe('elaina'))
  const parts = ['Cuirass', 'Mantle', 'WingedHelm', 'WizardHat'].map(name =>
    group.getObjectByName('Village' + name) as T.Mesh)
  const active = () => parts.map(p => p.visible)
  expect(active()).toEqual([false, false, false, false])
  expect(parts[0].parent).toBe(spine)
  expect(parts[2].parent?.name).toBe('cf_j_head')
  const weights = mesh.geometry.getAttribute('skinWeight'), indices = mesh.geometry.getAttribute('skinIndex')
  for (let i = 0; i < 2; i++) {
    expect(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i)).toBeCloseTo(1, 6)
    expect(indices.getX(i)).toBeGreaterThan(0)
  }
  expect(mesh.skeleton.bones[indices.getZ(1)]).toBe(waist)
  expect(mesh.skeleton.bones[indices.getW(1)]).toBe(torso)
  expect(weights.getZ(1)).toBeGreaterThan(0)
  expect(weights.getW(1)).toBeGreaterThan(0)
  avatar.equip({ ...defaultLoadout, body: 'plate', head: 'helm' })
  expect(active()).toEqual([true, false, true, false])
  avatar.equip({ ...defaultLoadout, body: 'robe', head: 'wizard' })
  expect(active()).toEqual([false, true, false, true])
  avatar.equip(defaultLoadout)
  expect(active()).toEqual([false, false, false, false])
  const dispose = parts.map(p => vi.spyOn(p.geometry, 'dispose'))
  avatar.dispose()
  for (const fn of dispose) expect(fn).toHaveBeenCalledOnce()
})
