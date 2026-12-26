import { vec3 } from '../contracts/values'
import { DT, MAX_SPEED, type Body } from './arena'
import { minus, norm, plus, scale } from './dynamics'
import type { XYZ } from './guards'
import type { Parcel } from './water'
import type { WaterGeometry } from './water-geometry'

const RHO = 1000, G = 9.81
const materialDensity = { Wood: 600, Glass: 2500, Ice: 917, Rock: 2650, Metal: 7800 }
const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x))
const dot = (a: XYZ, b: XYZ) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: XYZ, b: XYZ) => vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)

interface Hull {
  b: Body
  axes: XYZ[]
  half: XYZ
  radius: number
  volume: number
  travel: XYZ
  sphere: boolean
}

export function hull(b: Body, previous: XYZ): Hull {
  const q = b.rigid.rotation()
  const axes = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)].map(v => {
    const t = scale(cross(q, v), 2)
    return plus(v, plus(scale(t, q.w), cross(q, t)))
  })
  const sphere = b.shape !== 'Cube'
  let a = b.size, h = b.halfHeight
  const nominal = sphere ? 4 / 3 * Math.PI * a ** 3 : 8 * a * a * h
  // Oversized legacy models retain their original Rapier colliders. Only
  // the hydraulic solid volume is rescaled, at unchanged aspect ratio.
  const density = b.material in materialDensity ? materialDensity[b.material as keyof typeof materialDensity] : 0
  const volume = density && !b.measuredHull ? Math.min(nominal, b.mass / density) : nominal
  const k = Math.cbrt(volume / nominal)
  a *= k
  h *= k
  return { b, axes, half: vec3(a, h, a), sphere, volume,
    radius: sphere ? a : Math.hypot(a, h, a), travel: minus(b.position, previous) }
}

// Resolve the current waterline even on the first combustion step. Loose
// parcels have no common level, so use their last integrated displacement.
export function airFraction(b:Body,level?:number) {
  if(level===undefined && !b.displacedM3)return 1
  const h=hull(b,b.position)
  if(level===undefined)return 1-clamp((b.displacedM3??0)/h.volume)
  if(level<=b.position.y-h.radius)return 1
  return 1-submerged(h,level-b.position.y).fraction
}

function local(h: Hull, v: XYZ) {
  return vec3(dot(h.axes[0], v), dot(h.axes[1], v), dot(h.axes[2], v))
}

// The spherical cap is analytic. Midpoint integration in the rotating
// box also gives the horizontal lever arm of the displaced volume.
export function submerged(h: Hull, level: number) {
  const r = h.radius
  if (level >= r) return { fraction: 1, arm: vec3(0, 0, 0) }
  if (h.sphere) {
    const d = clamp(level + r, 2 * r)
    const fraction = d ** 2 * (3 * r - d) / (4 * r ** 3)
    return { fraction, arm: vec3(0, -r + d * (8 * r - 3 * d) / (4 * (3 * r - d)), 0) }
  }
  const [a, b, c] = h.axes
  const { x, y, z } = h.half
  const cell = (x * Math.abs(a.y) + y * Math.abs(b.y) + z * Math.abs(c.y)) / 4
  let sum = 0, X = 0, Y = 0, Z = 0
  for (let i = -3; i <= 3; i += 2) for (let j = -3; j <= 3; j += 2) for (let k = -3; k <= 3; k += 2) {
    const u = i * x / 4, v = j * y / 4, w = k * z / 4
    const height = a.y * u + b.y * v + c.y * w
    const weight = clamp(.5 + (level - height) / (2 * cell))
    sum += weight
    X += weight * (a.x * u + b.x * v + c.x * w)
    Y += weight * height
    Z += weight * (a.z * u + b.z * v + c.z * w)
  }
  return { fraction: sum / 64, arm: scale(vec3(X, Y, Z), 1 / (sum || 1)) }
}

// Inverse effective mass in the direction of the impulse. The second
// term prevents a glancing hit from creating excess rotational energy.
function inverseMass(h: Hull, arm: XYZ, direction: XYZ) {
  const r = cross(arm, direction)
  const i = h.b.rigid.effectiveWorldInvInertia()
  return h.b.rigid.invMass() + r.x ** 2 * i.m11 + r.y ** 2 * i.m22 + r.z ** 2 * i.m33 +
    2 * (r.x * r.y * i.m12 + r.x * r.z * i.m13 + r.y * r.z * i.m23)
}

// Clamp the pair's common impulse, never either final velocity in isolation.
// This is relevant for very light custom samples hit by a jet.
function admissible(v: XYZ, change: XYZ) {
  const a = dot(change, change), b = dot(v, change), c = dot(v, v) - MAX_SPEED ** 2
  if (!a || a + 2 * b + c <= 0) return 1
  return clamp((Math.sqrt(Math.max(0, b * b - a * c)) - b) / a)
}

function transfer(h: Hull, at: XYZ, impulse: XYZ, water: Parcel[], volume: number) {
  const reaction = scale(impulse, -1 / (RHO * volume))
  let ratio = admissible(h.b.rigid.linvel(), scale(impulse, 1 / h.b.mass))
  for (const p of water) ratio = Math.min(ratio, admissible(vec3(p.vx, p.vy, p.vz), reaction))
  h.b.rigid.applyImpulseAtPoint(scale(impulse, ratio), at, true)
  for (const p of water) {
    p.vx += reaction.x * ratio
    p.vy += reaction.y * ratio
    p.vz += reaction.z * ratio
  }
}

function hydrostatic(h: Hull, center: XYZ, near: Parcel[], dt: number) {
  let volume = 0, u = 0, v = 0, w = 0
  for (const p of near) {
    volume += p.volume
    u += p.volume * p.vx
    v += p.volume * p.vy
    w += p.volume * p.vz
  }
  if (!volume) return
  // A high volume quantile suppresses spray and isolated upward jets.
  near.sort((a, b) => b.y + b.depth * .5 - a.y - a.depth * .5)
  let remaining = volume * .10
  let level = 0
  for (const p of near) {
    level = p.y + p.depth * .5
    remaining -= p.volume
    if (remaining <= 0) break
  }
  const submergedPart = submerged(h, level - center.y)
  const displaced = Math.min(volume, h.volume * submergedPart.fraction)
  if (!displaced) return
  const { b } = h
  const lift = G * RHO * displaced
  b.displacedM3 = (b.displacedM3 ?? 0) + displaced * dt / DT
  b.buoyancyN = (b.buoyancyN ?? 0) + lift * dt / DT
  const at = plus(b.position, submergedPart.arm)
  const relative = minus(scale(vec3(u, v, w), 1 / volume), b.rigid.velocityAtPoint(at))
  const speed = norm(relative)
  const impulse = vec3(0, lift * dt, 0)
  if (speed > 1e-7) {
    const dir = scale(relative, 1 / speed)
    const inv = inverseMass(h, submergedPart.arm, dir) + 1 / (RHO * volume)
    const n = local(h, dir), { x, y, z } = h.half
    const cdArea = h.sphere ? .47 * Math.PI * x * x :
      1.05 * 4 * (Math.abs(n.x) * y * z + Math.abs(n.y) * x * z + Math.abs(n.z) * x * y)
    const fraction = displaced / h.volume
    // A bobbing waterline radiates gravity waves. The impedance scale
    // ρ A √(g R) vanishes here as the free surface leaves the hull.
    const wave = RHO * Math.PI * x * z * Math.sqrt(G * h.radius) * 4 * fraction * (1 - fraction)
    const drag = (.5 * RHO * cdArea * fraction ** (2 / 3) * speed + wave * dir.y ** 2) * dt
    const factor = drag / (1 + drag * inv)
    impulse.x += relative.x * factor
    impulse.y += relative.y * factor
    impulse.z += relative.z * factor
  }
  transfer(h, at, impulse, near, volume)
}

// Sweep the relative motion through a sphere or a box in its own frame.
// Return the outward surface normal and signed correction at the end.
function contact(h: Hull, v: XYZ, step: XYZ, pad: number) {
  if (h.sphere) {
    const reach = h.radius + pad
    const before = minus(v, step)
    const a = dot(step, step), b = dot(step, before), c = dot(before, before) - reach ** 2
    if (a > 1e-12 && b < 0 && c > 0 && b * b >= a * c) {
      const t = (-b - Math.sqrt(b * b - a * c)) / a
      if (t <= 1) {
        const n = scale(plus(before, scale(step, t)), 1 / reach)
        return { n, depth: reach - dot(v, n) }
      }
    }
    const d = norm(v)
    if (d < reach) return { n: d > 1e-8 ? scale(v, 1 / d) : vec3(0, 1, 0), depth: reach - d }
    return
  }
  const u = local(h, v), delta = local(h, step), start = minus(u, delta)
  let near = -Infinity, far = Infinity, best = Infinity, face = 0, edge = 0
  const axis = ['x', 'y', 'z'] as const
  for (let i = 0; i < 3; i++) {
    const name = axis[i], r = h.half[name] + pad, x = start[name], d = delta[name]
    const gap = r - Math.abs(u[name])
    if (gap < best) { best = gap; edge = i }
    if (Math.abs(d) < 1e-10) {
      if (Math.abs(x) > r) return
      continue
    }
    const enter = (-Math.sign(d) * r - x) / d
    if (enter > near) { near = enter; face = i }
    far = Math.min(far, (Math.sign(d) * r - x) / d)
  }
  if (near > far || near > 1 || far < 0) return
  if (near >= 0) {
    const d = delta[axis[face]]
    return { n: scale(h.axes[face], -Math.sign(d)), depth: Math.abs(d) * (1 - near) }
  }
  if (best >= 0) return { n: scale(h.axes[edge], Math.sign(u[axis[edge]] || 1)), depth: best }
}

function displace(h: Hull, center: XYZ, p: Parcel, geometry: WaterGeometry, dt: number) {
  const step = minus(scale(vec3(p.vx, p.vy, p.vz), dt), scale(h.travel, dt / DT))
  const v = minus(p, center)
  const pad = Math.min(p.depth / 2, p.radius)
  const hit = contact(h, v, step, pad)
  if (!hit || hit.depth <= 0) return
  const { n, depth } = hit
  const offset = plus(v, scale(n, depth - pad))
  const arm = scale(offset, Math.min(1, h.radius / (norm(offset) || 1)))
  const at = plus(h.b.position, arm)
  const velocity = h.b.rigid.velocityAtPoint(at)
  // Supported flow already contributes hydrostatic pressure and drag.
  // Resolve only the excess above the parcel-scale gravity wave speed.
  const speed = dot(velocity, n)
  const closing = p.supported || p.grounded
    ? Math.min(speed - Math.sqrt(G * 2 * p.bead), speed - p.vx * n.x - p.vy * n.y - p.vz * n.z)
    : speed - p.vx * n.x - p.vy * n.y - p.vz * n.z
  if (closing > 0) {
    const mass = p.volume * RHO
    const impulse = closing / (1 / mass + inverseMass(h, arm, n))
    transfer(h, at, scale(n, -impulse), [p], p.volume)
  }
  geometry.move(p, n.x * depth, n.y * depth, n.z * depth)
  // A solid can squeeze a parcel against a floor or wall. Search for
  // the shortest unobstructed lateral exit instead of trapping it there.
  const after = minus(p, center)
  const trapped = contact(h, after, vec3(0, 0, 0), 0)
  if (!trapped || trapped.depth < 1e-6) return
  let shortest = Infinity, best: Parcel | undefined
  for (const axis of h.axes) for (const sign of [-1, 1]) {
    const dir = scale(axis, sign), along = dot(after, dir)
    const distance = h.sphere
      ? Math.sqrt(Math.max(0, (h.radius + pad) ** 2 - dot(after, after) + along ** 2)) - along
      : (axis === h.axes[1] ? h.half.y : h.half.x) + pad - along
    if (distance >= shortest) continue
    const trial = { ...p } as Parcel
    geometry.move(trial, dir.x * distance, dir.y * distance, dir.z * distance)
    if (contact(h, minus(trial, center), vec3(0, 0, 0), 0)) continue
    shortest = distance
    best = trial
  }
  if (best) Object.assign(p, best)
}

export class Buoyancy {
  private previous = new WeakMap<Body, XYZ>()
  private hulls: Hull[] = []
  get active() { return this.hulls.length > 0 }

  prepare(b: Body) {
    if (b.dynamic && !b.flowing) this.previous.set(b, b.position)
  }

  begin(bodies: Iterable<Body>, wet: boolean) {
    this.hulls.length = 0
    for (const b of bodies) {
      if (!b.dynamic || b.material === 'Field' || b.material === 'Plasma' || b.role === 'focus') continue
      b.buoyancyN = b.displacedM3 = 0
      if (!wet || b.flowing || b.liquid) continue
      this.hulls.push(hull(b, this.previous.get(b) ?? b.position))
    }
  }

  // Hydrostatic lift needs a continuous path to supporting geometry.
  // Isolated drops, even a large pack in free fall, only transfer impulse.
  support(bins: Map<number, Parcel[]>, links: { p: Parcel; q: Parcel }[]) {
    const parents = new Map<Parcel, Parcel>()
    const root = (p: Parcel) => {
      let q = p
      while (parents.has(q)) q = parents.get(q)!
      if (q !== p) parents.set(p, q)
      return q
    }
    for (const { p, q } of links) {
      const a = root(p), b = root(q)
      if (a === b) continue
      if (a.grounded) parents.set(b, a)
      else parents.set(a, b)
    }
    for (const bin of bins.values()) for (const p of bin) p.supported = root(p).grounded
  }

  solve(points: Parcel[], geometry: WaterGeometry, dt: number, t: number) {
    for (const h of this.hulls) {
      const center = plus(h.b.position, scale(h.travel, t - 1))
      const near: Parcel[] = [], contacts: Parcel[] = []
      const broad = h.radius + 96 * dt + .14
      for (const p of points) {
        const dx = p.x - center.x, dy = p.y - center.y, dz = p.z - center.z
        if (Math.abs(dx) > broad || Math.abs(dz) > broad || Math.abs(dy) > broad) continue
        const range = h.radius + p.kernel
        if (geometry.blocked(center, p)) continue
        if ((p.grounded || p.supported) && Math.abs(dy) <= range && dx * dx + dz * dz < range * range) near.push(p)
        contacts.push(p)
      }
      for (const p of contacts) displace(h, center, p, geometry, dt)
      hydrostatic(h, center, near, dt)
    }
  }
}
