import { vec3,type Vec3 } from '../contracts/values'
import { WOOD_DENSITY } from '../contracts/materials'
import { DT, MAX_SPEED, type Body } from './arena'
import { minus, norm, plus, scale } from './dynamics'
import type { XYZ } from './guards'
import type { Parcel } from './water'
import type { WaterGeometry } from './water-geometry'

const RHO = 1000, G = 9.81
const materialDensity = { Wood: WOOD_DENSITY, Glass: 2500, Ice: 917, Rock: 2650, Metal: 7800 }
const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x))
const dot = (a: XYZ, b: XYZ) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: XYZ, b: XYZ) => vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)

export interface HullShape {
  axes: XYZ[]
  half: XYZ
  radius: number
  volume: number
  sphere: boolean
}

interface Hull extends HullShape {
  b: Body
  travel: XYZ
}

export function hull(b: Body, previous: XYZ): Hull {
  return { ...hullShape(b,b.rigid.rotation()), b, travel:minus(b.position,previous) }
}

// A receiver must be able to test the incoming hull against its water
// surface before allocating a rigid body in the neighbouring world.
export function hullShape(b:Pick<Body,'shape'|'material'|'size'|'halfHeight'|'openStack'|'measuredHull'|'mass'>,
  q:XYZ & {w:number}):HullShape {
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
  // Water between loose logs does not contribute buoyancy. Spread their
  // solid volume over the stack instead of shrinking it to a dry core.
  // The bottom row now exchanges heat even in shallow water.
  const volume = density && (b.openStack || !b.measuredHull) ? Math.min(nominal, b.mass / density) : nominal
  const k = b.openStack ? 1 : Math.cbrt(volume / nominal)
  a *= k
  h *= k
  return { axes, half: vec3(a, h, a), sphere, volume,
    radius: sphere ? a : Math.hypot(a, h, a) }
}

// Resolve the current waterline even on the first combustion step. Loose
// parcels have no common level, so use their last integrated displacement.
export function airContact(b:Body,level?:number):{fraction:number;point?:Vec3;area?:number} {
  if(level===undefined && !b.displacedM3)return {fraction:1}
  const h=hull(b,b.position)
  if(level===undefined)return {fraction:1-clamp((b.displacedM3??0)/h.volume)}
  const y=level-b.position.y
  return y<=-h.radius?{fraction:1}:dryContact(h,y,submerged(h,y))
}

// The dry and submerged first moments about the centre sum to zero.
// A tilted raft can release its plume in a different cell from its keel.
// Keep the volume fraction (fuel stock) separate from the exposed area
// (heat flux) and use the same footprint weights as the hydraulic solve.
export function dryContact(h:Hull,y:number,sub:ReturnType<typeof submerged>,covered=wettedArea(h,y)){
  const wet=clamp(sub.fraction),fraction=1-wet
  if(fraction<=1e-12)return {fraction:0,area:0}
  if(!wet)return {fraction:1}
  const point=minus(h.b.position,scale(sub.arm,wet/fraction))
  const area=Math.max(0,wettedArea(h,h.radius*2)-covered)
  return {fraction,point,area}
}

// Surface wetted by a horizontal free surface. A shallow draft can
// cover the entire bottom face of a crate, even though the displaced
// volume and its frontal area facing a horizontal current are small.
export function wettedArea(h:HullShape,level:number){
  if(h.sphere)return 2*Math.PI*h.radius*clamp(level+h.radius,2*h.radius)
  // A uniform point on a rectangular face has a vertical offset equal
  // to the sum of two uniforms on [-u,u] and [-v,v]. The submerged
  // share is the exact integral of that trapezoidal density.
  function below(d:number,u:number,v:number){
    const large=Math.max(u,v),small=Math.min(u,v)
    if(large<1e-12)return d>0?1:0
    const span=large+small-Math.abs(d)
    const tail=span<=0?0:span<2*small?span*span/(8*large*small):(span-small)/(2*large)
    return d<0?tail:1-tail
  }
  const {x,y,z}=h.half
  const a=x*Math.abs(h.axes[0].y),b=y*Math.abs(h.axes[1].y),c=z*Math.abs(h.axes[2].y)
  const pair=(arm:number,u:number,v:number)=>below(level-arm,u,v)+below(level+arm,u,v)
  return 4*(y*z*pair(a,b,c)+x*z*pair(b,a,c)+x*y*pair(c,a,b))
}

function local(h: Hull, v: XYZ) {
  return vec3(dot(h.axes[0], v), dot(h.axes[1], v), dot(h.axes[2], v))
}

// A tilted box has independent uniform coordinates along its axes.
// Integrate volume and first moments below the plane together. Sort
// the projected spans to integrate the shortest one without dividing
// by a nearly horizontal edge. The waterplane is continuous through
// a roll, even when two axes exchange their order.
export function submerged(h: HullShape, level: number) {
  const r = h.radius
  if (level >= r) return { fraction: 1, arm: vec3(0, 0, 0) }
  if (h.sphere) {
    const d = clamp(level + r, 2 * r)
    const fraction = d ** 2 * (3 * r - d) / (4 * r ** 3)
    return { fraction, arm: vec3(0, -r + d * (8 * r - 3 * d) / (4 * (3 * r - d)), 0) }
  }
  const [a,b,c]=h.axes,{x,y,z}=h.half
  const u=x*Math.abs(a.y),v=y*Math.abs(b.y),w=z*Math.abs(c.y)
  if(u>=v&&u>=w)return v>=w?cutBox(level,a,x,b,y,c,z):cutBox(level,a,x,c,z,b,y)
  if(v>=w)return u>=w?cutBox(level,b,y,a,x,c,z):cutBox(level,b,y,c,z,a,x)
  return u>=v?cutBox(level,c,z,a,x,b,y):cutBox(level,c,z,b,y,a,x)
}

// Integrals of (x - c*t)₊², its cube and the centred first moment
// over 0 <= t <= 1. The polynomial branch also covers c=0.
function wedge(x:number,c:number){
  if(x<=0)return {area:0,cube:0,moment:0}
  if(x<c){
    const area=x*x*(x/(3*c))
    return {area,cube:.75*x*area,moment:area*(x/(4*c)-.5)}
  }
  const y=x-.5*c
  return {area:y*y+c*c/12,cube:y*(y*y+c*c/4),moment:-y*c/6}
}

function cutBox(level:number,u:XYZ,x:number,v:XYZ,y:number,w:XYZ,z:number){
  const a=2*x*Math.abs(u.y),b=2*y*Math.abs(v.y),c=2*z*Math.abs(w.y)
  // By central symmetry the two complementary caps have opposite
  // moments. Evaluate only the smaller cap to avoid cancellation.
  const h=.5*(a+b+c)-Math.abs(level)
  if(h<=0)return {fraction:level>0?1:0,arm:vec3(0,0,0)}
  let f,mu,mv,mw
  if(h>=b+c){
    // Every line parallel to the long axis intersects the waterplane.
    f=.5-Math.abs(level)/a
    mu=.5*(f*(f-1)+(b*b+c*c)/(12*a*a))
    mv=-b/(12*a)
    mw=-c/(12*a)
  }else{
    // Integrate triangular sections, clipping their two far edges.
    // The corner beyond both edges cannot lie in the smaller cap.
    const all=wedge(h,c),i=wedge(h-a,c),j=wedge(h-b,c)
    const area=all.area-i.area-j.area,scale=1/(2*a*b)
    const first=(all.cube-i.cube-j.cube)/3
    f=area*scale
    mu=(first/a-i.area-.5*area)*scale
    mv=(first/b-j.area-.5*area)*scale
    mw=(all.moment-i.moment-j.moment)*scale
  }
  const fraction=level>0?1-f:f
  const k=2/(fraction||1)
  const l=k*mu*x*Math.sign(u.y),m=k*mv*y*Math.sign(v.y),n=k*mw*z*Math.sign(w.y)
  return {fraction,arm:vec3(l*u.x+m*v.x+n*w.x,l*u.y+m*v.y+n*w.y,l*u.z+m*v.z+n*w.z)}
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
