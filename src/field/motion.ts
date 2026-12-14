import { vec3, type SceneBody, type Vec3 } from '../contracts'
import { CHARACTER_HEIGHT, CHARACTER_RADIUS as RADIUS } from '../world/field'
import { cameraBoundary, obstacles, type Obstacle, type Overhang } from './village/map'
import { regionEdge } from './atlas/routes'
import { flat, type Height } from './regions/height'

export const STEP = 1 / 60
export const EDGE = regionEdge('village')
export const REACH = 18
export const WALK_SPEED = 4.25
export const RUN_SPEED = 7.2
export function terrain(boxes: readonly Obstacle[], height: Height = flat, overhangs: readonly Overhang[] = [],
  edge: number = EDGE, indoors = false) {
  const walls = boxes.map(o => ({
    ...o, height: o.height + height(o.x, o.z),
    c: Math.cos(o.yaw ?? 0), s: Math.sin(o.yaw ?? 0),
  }))
  return { walls, camera: [...walls, ...overhangs, ...cameraBoundary(edge)], height, edge, indoors }
}
export type Terrain = ReturnType<typeof terrain>
export const villageTerrain = terrain(obstacles)
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const horizontal = (a: Pick<Vec3, 'x' | 'z'>, b: Pick<Vec3, 'x' | 'z'>) => Math.hypot(a.x - b.x, a.z - b.z)
export const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz)
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

export interface WalkInput { right: number; forward: number; run: boolean }
export const still: WalkInput = { right: 0, forward: 0, run: false }
export interface Traveller {
  position: Vec3
  yaw: number
  moveX: number
  moveZ: number
  speed: number
}

export function spawnTraveller(x = 0, z = 6): Traveller {
  return { position: vec3(x, 0, z), yaw: 0, moveX: 0, moveZ: 0, speed: 0 }
}

export function occupied(x: number, z: number, padding = .25, area = villageTerrain) {
  for (const w of area.walls) {
    const dx = x - w.x, dz = z - w.z
    const u = Math.abs(w.c * dx - w.s * dz) - w.halfX
    const v = Math.abs(w.s * dx + w.c * dz) - w.halfZ
    if (Math.hypot(Math.max(0, u), Math.max(0, v)) <= padding) return true
  }
  return false
}

// A swept line against the same oriented buildings used by Rapier. The return
// value is a fraction of the segment, including its height above the village.
export function sight(from: Vec3, to: Vec3, padding = 0, boxes: readonly (Obstacle | Overhang)[] = obstacles) {
  let closest = 1
  for (const wall of boxes) {
    const dx = from.x - wall.x, dz = from.z - wall.z
    const ex = to.x - from.x, ez = to.z - from.z
    const c = Math.cos(wall.yaw ?? 0), s = Math.sin(wall.yaw ?? 0)
    const base = 'base' in wall ? wall.base : 0
    let near = 0, far = closest
    function axis(at: number, delta: number, limit: number) {
      if (Math.abs(delta) < 1e-8) return Math.abs(at) <= limit
      const t0 = (-limit - at) / delta, t1 = (limit - at) / delta
      near = Math.max(near, Math.min(t0, t1))
      far = Math.min(far, Math.max(t0, t1))
      return near <= far
    }
    if (axis(dx * c - dz * s, ex * c - ez * s, wall.halfX + padding)
        && axis(dx * s + dz * c, ex * s + ez * c, wall.halfZ + padding)
        && axis(from.y - (wall.height + base) / 2, to.y - from.y, (wall.height - base) / 2 + padding)) {
      closest = near
    }
  }
  return closest
}

export function siteError(player: Vec3, site: Vec3, reach = REACH, area = villageTerrain) {
  if (Math.max(Math.abs(site.x), Math.abs(site.z)) > area.edge || horizontal(player, site) > reach) {
    return '落点太远，请走近一些。'
  }
  if (occupied(site.x, site.z, .48, area)) return '这里有障碍，请选择开阔地面。'
  if (sight(vec3(player.x, player.y + 1.45, player.z), site, .09, area.walls) < 1) return '建筑遮住了落点，请换个角度。'
}

// At top speed a fixed step travels less than the capsule radius. Projecting
// the overlap along its local normal lets the mage slide along rotated walls.
export function walk(actor: Traveller, input: WalkInput, cameraYaw: number, lookAt: Vec3 | undefined,
  bodies: readonly SceneBody[], speed = input.run ? RUN_SPEED : WALK_SPEED, area = villageTerrain) {
  const c = Math.cos(cameraYaw), s = Math.sin(cameraYaw)
  const strength = speed / Math.max(1, Math.hypot(input.right, input.forward))
  const targetX = (c * input.right - s * input.forward) * strength
  const targetZ = (-s * input.right - c * input.forward) * strength
  const blend = input.right || input.forward ? .29 : .42
  const vx = actor.moveX + (targetX - actor.moveX) * blend
  const vz = actor.moveZ + (targetZ - actor.moveZ) * blend
  const p = actor.position
  let x = p.x + vx * STEP, z = p.z + vz * STEP
  let impact = 0
  for (let pass = 0; pass < 3; pass++) {
    let corrected = false
    for (const w of area.walls) {
      const dx = x - w.x, dz = z - w.z
      const u = w.c * dx - w.s * dz, v = w.s * dx + w.c * dz
      if (Math.abs(u) >= w.halfX + RADIUS || Math.abs(v) >= w.halfZ + RADIUS) continue
      const du = u - clamp(u, -w.halfX, w.halfX), dv = v - clamp(v, -w.halfZ, w.halfZ)
      const d = Math.hypot(du, dv)
      if (d >= RADIUS || d < 1e-7) continue
      // Only the velocity into a solid surface counts, not tangential sliding.
      impact = Math.max(impact, -(vx * (w.c * du + w.s * dv) + vz * (-w.s * du + w.c * dv)) / d)
      const push = RADIUS / d - 1
      x += (w.c * du + w.s * dv) * push
      z += (-w.s * du + w.c * dv) * push
      corrected = true
    }
    for (const b of bodies) {
      if (b.role === 'summoned' || b.position.y > p.y + CHARACTER_HEIGHT + b.size || b.position.y < p.y - b.size) continue
      const dx = x - b.position.x, dz = z - b.position.z
      const d = Math.hypot(dx, dz)
      const r = RADIUS + b.size
      if (d >= r) continue
      if (d < 1e-6) { z += r; corrected = true; continue }
      x += dx * (r / d - 1)
      z += dz * (r / d - 1)
      // A crystal centred precisely on the north road has no tangential
      // normal for straight keyboard movement. Start a gentle sidestep.
      if (b.shape === 'Crystal' && Math.abs(dx) < .24 && Math.abs(targetX) < .01 && targetZ * dz < 0) {
        x += (Math.sign(dx) || 1) * Math.abs(targetZ) * STEP * .45
      }
      corrected = true
    }
    if (!corrected) break
  }
  x = clamp(x, -area.edge, area.edge)
  z = clamp(z, -area.edge, area.edge)
  actor.position = vec3(x, area.height(x, z), z)
  actor.moveX = (actor.position.x - p.x) / STEP
  actor.moveZ = (actor.position.z - p.z) / STEP
  actor.speed = Math.hypot(actor.moveX, actor.moveZ)
  const aim = lookAt && horizontal(p, lookAt) > .15
    ? facing(lookAt.x - p.x, lookAt.z - p.z)
    : Math.hypot(targetX, targetZ) > .05 ? facing(targetX, targetZ) : actor.yaw
  actor.yaw += angleDiff(actor.yaw, aim) * (lookAt ? .37 : .24)
  return impact
}
