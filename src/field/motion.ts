import { vec3, type PanelFrame, type SceneBody, type Vec3 } from '../contracts'
import { footprint } from '../world/member-shape'
import { CHARACTER_HEIGHT, CHARACTER_RADIUS as RADIUS } from '../world/field'
import { cameraBoundary, obstacles, type Obstacle, type Overhang } from './village/map'
import { regionEdge, type RegionId } from './atlas/routes'
import { flat, type Height } from './regions/height'
import type { Room } from './regions/doors'

export const STEP = 1 / 60
export const EDGE = regionEdge('village')
export const REACH = 18
export const WALK_SPEED = 4.25
export const RUN_SPEED = 7.2
export function terrain(boxes: readonly Obstacle[], height: Height = flat, overhangs: readonly Overhang[] = [],
  edge: number = EDGE, indoors = false, room?: Room, district?:RegionId,
  outdoors?:import('../contracts').OutdoorSpec) {
  const walls = boxes.map(o => ({
    ...o, height: o.height + height(o.x, o.z),
    c: Math.cos(o.yaw ?? 0), s: Math.sin(o.yaw ?? 0),
  }))
  return { walls, outdoors, overhangs, camera: [...walls, ...overhangs, ...cameraBoundary(edge)], height, edge, indoors, room, district }
}
export type Terrain = ReturnType<typeof terrain> & { traction?: (x:number,z:number)=>number|undefined }
export const villageTerrain = terrain(obstacles)
export function panelTerrain(area: Terrain, panels: readonly PanelFrame[],members?:readonly import('../contracts').MemberFrame[]): Terrain {
  const walls = members?area.walls.filter(o=>!o.living):[...area.walls]
  const camera = members?area.camera.filter(o=>!('living' in o&&o.living)):[...area.camera]
  const overhangs=members?area.overhangs.filter(o=>!o.living):[...area.overhangs]
  for(const p of members??[]){
    if(p.broken)continue
    const box=p.detached?footprint(p.center,p.half,p.rotation):{
      x:p.center.x,z:p.center.z,halfX:p.half.x,halfZ:p.half.z,yaw:p.yaw,
      base:p.center.y-p.half.y,height:p.center.y+p.half.y,
    }
    const w={...box,living:true,c:Math.cos(box.yaw),s:Math.sin(box.yaw)}
    const floor=area.height(w.x,w.z)
    if(w.base<floor+CHARACTER_HEIGHT&&w.height>floor+.22)walls.push(w)
    else if(w.base>=floor+CHARACTER_HEIGHT)overhangs.push(w)
    camera.push(w)
  }
  for (const panel of panels) {
    if (panel.open || panel.broken || panel.hidden) continue
    const { half, center, yaw } = panel
    const w = { x: center.x, z: center.z, base: center.y - half.y, height: center.y + half.y,
      halfX: half.x, halfZ: half.z, yaw, c: Math.cos(yaw), s: Math.sin(yaw) }
    if (w.base < CHARACTER_HEIGHT) walls.push(w)
    camera.push(w)
  }
  return { ...area, walls, camera, overhangs }
}
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const horizontal = (a: Pick<Vec3, 'x' | 'z'>, b: Pick<Vec3, 'x' | 'z'>) => Math.hypot(a.x - b.x, a.z - b.z)
export const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz)
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

export interface WalkInput { right: number; forward: number; run: boolean }
export const still: WalkInput = { right: 0, forward: 0, run: false }
export interface Traveller {
  landingSpeed?: number
  position: Vec3
  yaw: number
  moveX: number
  moveZ: number
  speed: number
  drift?: { x: number; y: number; z: number; gaitX: number; gaitZ: number }
}

// The external velocity is separate from walking. Releasing a movement key
// must not erase momentum, and several impulses in a tick add as vectors.
export function pushTraveller(actor: Traveller, impulse: Vec3, massKg: number) {
  const drift = actor.drift ??= { x: 0, y: 0, z: 0, gaitX: actor.moveX, gaitZ: actor.moveZ }
  drift.x += impulse.x / massKg
  drift.y += impulse.y / massKg
  drift.z += impulse.z / massKg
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

const GRAVITY = 9.81
const BRAKING = .32 * GRAVITY

export function walk(actor: Traveller, input: WalkInput, cameraYaw: number, lookAt: Vec3 | undefined,
  bodies: readonly SceneBody[], speed = input.run ? RUN_SPEED : WALK_SPEED, area:Terrain = villageTerrain) {
  const c = Math.cos(cameraYaw), s = Math.sin(cameraYaw)
  const strength = speed / Math.max(1, Math.hypot(input.right, input.forward))
  const targetX = (c * input.right - s * input.forward) * strength
  const targetZ = (-s * input.right - c * input.forward) * strength
  const p = actor.position
  actor.landingSpeed=undefined
  const drift = actor.drift
  const airborne = drift && (drift.y > 0 || p.y > area.height(p.x, p.z))
  let blend = airborne ? 0 : input.right || input.forward ? .29 : .42
  const gaitX = drift?.gaitX ?? actor.moveX, gaitZ = drift?.gaitZ ?? actor.moveZ
  if (drift) {
    // Bound the work of a simultaneous barrage and keep the capsule in-world.
    const scale = 48 / Math.max(48, Math.hypot(drift.x, drift.y, drift.z))
    drift.x *= scale
    drift.y *= scale
    drift.z *= scale
  }
  // Limited grip is shared by steering, stopping and the recoil already
  // in flight. A key release can no longer erase the slide on an ice sheet.
  let braking=BRAKING*STEP
  const grip=!airborne?area.traction?.(p.x,p.z):undefined
  if(grip!==undefined) {
    const demand=blend*Math.hypot(targetX-gaitX,targetZ-gaitZ)
    const coast=drift?Math.min(braking,Math.hypot(drift.x,drift.z)):0
    const scale=Math.min(1,grip*GRAVITY*STEP/Math.max(1e-8,demand+coast))
    blend*=scale
    braking=coast*scale
  }
  let vx = gaitX + (targetX - gaitX) * blend + (drift?.x ?? 0)
  let vz = gaitZ + (targetZ - gaitZ) * blend + (drift?.z ?? 0)
  let x = p.x, z = p.z
  let impact = 0
  // Remove only inward momentum. A recoil into a wall must not build up
  // hidden speed that reappears when the traveller walks around the corner.
  function block(nx: number, nz: number) {
    if (!drift) return
    const closing = Math.min(0, vx * nx + vz * nz)
    if (!closing) return
    vx -= nx * closing
    vz -= nz * closing
    const inward = clamp(drift.x * nx + drift.z * nz, closing, 0)
    drift.x -= nx * inward
    drift.z -= nz * inward
  }
  // Sweep at most half a radius per substep, including faster external pushes.
  const stride = .5 * RADIUS
  const steps = Math.max(1, Math.ceil(Math.hypot(vx, vz) * STEP / stride))
  let remaining = stride
  for (let step = 0; step < steps; step++) {
    x += vx * STEP / steps
    z += vz * STEP / steps
    slide()
  }

  function resolveWalls() {
    let corrected = false
    for (const w of area.walls) {
      const dx = x - w.x, dz = z - w.z
      const u = w.c * dx - w.s * dz, v = w.s * dx + w.c * dz
      if (Math.abs(u) >= w.halfX + RADIUS || Math.abs(v) >= w.halfZ + RADIUS) continue
      const du = u - clamp(u, -w.halfX, w.halfX), dv = v - clamp(v, -w.halfZ, w.halfZ)
      const d = Math.hypot(du, dv)
      if (d >= RADIUS || d < 1e-7) continue
      // Only the velocity into a solid surface counts, not tangential sliding.
      const nx = (w.c * du + w.s * dv) / d, nz = (-w.s * du + w.c * dv) / d
      impact = Math.max(impact, -(vx * nx + vz * nz))
      block(nx, nz)
      const push = RADIUS / d - 1
      x += (w.c * du + w.s * dv) * push
      z += (-w.s * du + w.c * dv) * push
      corrected = true
    }
    return corrected
  }

  // A loose prop can displace a stationary traveller farther than a wall
  // is thick. Share a single substep across all depenetration passes, so
  // a pin against a wall cannot turn into a sideways launch in one tick.
  function separate(dx: number, dz: number) {
    if (remaining <= 0) return
    const length = Math.hypot(dx, dz)
    const scale = length > remaining ? remaining / length : 1
    remaining -= Math.min(remaining, length)
    x += dx * scale
    z += dz * scale
    resolveWalls()
  }

  function slide() {
    for (let pass = 0; pass < 3; pass++) {
      let corrected = resolveWalls()
      for (const b of bodies) {
        if (b.role === 'summoned' || b.position.y > p.y + CHARACTER_HEIGHT + b.size || b.position.y < p.y - b.size) continue
        const dx = x - b.position.x, dz = z - b.position.z
        const d = Math.hypot(dx, dz)
        const r = RADIUS + b.size
        if (d >= r) continue
        if (d < 1e-6) { separate(0, r); corrected = true; continue }
        block(dx / d, dz / d)
        let pushX = dx * (r / d - 1)
        // A crystal centred precisely on the north road has no tangential
        // normal for straight keyboard movement. Start a gentle sidestep.
        if (b.shape === 'Crystal' && Math.abs(dx) < .24 && Math.abs(targetX) < .01 && targetZ * dz < 0) {
          pushX += (Math.sign(dx) || 1) * Math.abs(targetZ) * STEP * .45 / steps
        }
        separate(pushX, dz * (r / d - 1))
        corrected = true
      }
      if (!corrected) break
    }
    if (Math.abs(x) > area.edge) block(-Math.sign(x), 0)
    if (Math.abs(z) > area.edge) block(0, -Math.sign(z))
    x = clamp(x, -area.edge, area.edge)
    z = clamp(z, -area.edge, area.edge)
  }

  const floor = area.height(x, z)
  let y = floor
  if (drift) {
    drift.gaitX = vx - drift.x
    drift.gaitZ = vz - drift.z
    if (airborne) {
      y = p.y + (drift.y - .5 * GRAVITY * STEP) * STEP
      drift.y -= GRAVITY * STEP
      let ceiling = 64 - CHARACTER_HEIGHT
      for (const roof of area.overhangs) {
        const dx = x - roof.x, dz = z - roof.z
        const cos = Math.cos(roof.yaw ?? 0), sin = Math.sin(roof.yaw ?? 0)
        if (Math.abs(dx * cos - dz * sin) < roof.halfX + RADIUS &&
            Math.abs(dx * sin + dz * cos) < roof.halfZ + RADIUS) {
          ceiling = Math.min(ceiling, roof.base - CHARACTER_HEIGHT)
        }
      }
      if (y >= ceiling) { y = ceiling; drift.y = Math.min(0, drift.y) }
    }
    if (y <= floor) {
      if (airborne && drift.y<0) actor.landingSpeed=-drift.y
      y = floor
      drift.y = 0
      // Keep the final zero-drift tick so the measured displacement does
      // not feed back into the locomotion controller as voluntary movement.
      const speed = Math.hypot(drift.x, drift.z)
      if (!speed) actor.drift = undefined
      else {
        const scale = Math.max(0, 1 - braking / speed)
        drift.x *= scale
        drift.z *= scale
      }
    }
  }
  actor.position = vec3(x, y, z)
  actor.moveX = (actor.position.x - p.x) / STEP
  actor.moveZ = (actor.position.z - p.z) / STEP
  actor.speed = Math.hypot(actor.moveX, actor.moveZ)
  const aim = lookAt && horizontal(p, lookAt) > .15
    ? facing(lookAt.x - p.x, lookAt.z - p.z)
    : Math.hypot(targetX, targetZ) > .05 ? facing(targetX, targetZ) : actor.yaw
  actor.yaw += angleDiff(actor.yaw, aim) * (lookAt ? .37 : .24)
  return impact
}
