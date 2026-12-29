import { vec3, type Vec3 } from '../contracts/values'
import { WOOD_DENSITY } from '../contracts/materials'
import { DT, speedLimit, type Body } from './arena'
import { limitMagnitude, type XYZ } from './guards'

export const AIR_DENSITY = 1.225
export const norm = (v: XYZ) => Math.hypot(v.x, v.y, v.z)
export const plus = (a: XYZ, b: XYZ) => vec3(a.x + b.x, a.y + b.y, a.z + b.z)
export const minus = (a: XYZ, b: XYZ) => vec3(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (v: XYZ, k: number) => vec3(v.x * k, v.y * k, v.z * k)
export const kinetic = (m: number, v: XYZ) => .5 * m * (v.x * v.x + v.y * v.y + v.z * v.z)
export const afterImpulse = (body: Body, velocity: XYZ, impulse: XYZ) =>
  limitMagnitude(plus(velocity, scale(impulse, 1 / body.mass)), speedLimit(body))

// Effective Cd, not a measurement. The projected area of a rotating cube
// is the sum of its three visible projected faces.
export function dragArea(body: Body, relative: Vec3, speed: number) {
  const r2 = body.size ** 2
  if (body.shape === 'Cube') {
    const { x, y, z, w } = body.rigid.rotation()
    const u = relative.x, v = relative.y, s = relative.z
    // Rotate airflow into the collider's local frame.
    const a = 2 * (z * v - y * s), b = 2 * (x * s - z * u), c = 2 * (y * u - x * v)
    const h = body.halfHeight / body.size
    const end = h * Math.abs(s + w * c + y * a - x * b)
    const side = h * Math.abs(u + w * a + z * b - y * c) + Math.abs(v + w * b + x * c - z * a)
    let sum = side + end
    if (body.openStack) {
      // Parallel sticks run along local Z. End-on the timber occupies
      // the solid volume fraction. Across a row the projected strip is
      // a diameter per spacing (fill = π/4 times that ratio squared).
      const fill = Math.min(1, body.mass / (WOOD_DENSITY * 8 * r2 * body.halfHeight))
      sum = side * Math.min(1, Math.sqrt(4 * fill / Math.PI)) + end * fill
    }
    return 1.05 * 4 * r2 * sum / speed
  }
  const cd = { Plasma: .19, Stone: .47, Crystal: .53, Light: .03, Shard: .04, Ice: 1.05, Metal: 1.05, Glass: 1.05 }[body.shape]
  return cd * Math.PI * r2
}

export interface DragParcel {
  mass:number
  velocity:Vec3
  push(impulse:Vec3):{work:number;change:number}
}

export function drag(body: Body, wind: Vec3, integrate = false, workLimit = Infinity,parcel?:DragParcel) {
  const v = body.rigid.linvel()
  const relative = minus(v, wind), speed = norm(relative)
  if (!body.dynamic || speed < 1e-6 || body.airFraction===0) return { force: vec3(0, 0, 0), loss: 0, gain: 0, velocity:v,change:0 }
  const rate = .5 * AIR_DENSITY * dragArea(body, relative, speed) * speed * (body.airFraction??1)
  const force = scale(relative, -rate)
  if (!integrate) return { force, loss: 0, gain: 0, velocity:v,change:0 }
  // Exact drag-only flow for this fixed step: u' = u / (1 + k |u| dt).
  // Even on very light projectiles it cannot overshoot the wind velocity.
  let factor = 1 / (1 + rate * DT / body.mass)
  if (body.rigid.isSleeping() && norm(force) < .1) return { force, loss: 0, gain: 0, velocity:v,change:0 }
  const travel = body.verticalGuide ? vec3(0,relative.y,0) : relative
  if(parcel){
    // The body and its surrounding parcel share a finite reduced mass.
    // Projected pressure steers the impulse but cannot supply more local
    // kinetic energy than the actual pre-projection relative motion.
    const d=minus(v,parcel.velocity)
    const square=travel.x*travel.x+travel.y*travel.y+travel.z*travel.z
    if(!square)return {force,loss:0,gain:0,velocity:v,change:0}
    const along=Math.max(0,d.x*travel.x+d.y*travel.y+d.z*travel.z)/square
    const inv=1/body.mass+1/parcel.mass
    const k=Math.min(rate*DT/(1+rate*DT*inv),along/inv)
    if(k<=0)return {force,loss:0,gain:0,velocity:v,change:0}
    factor=1-k/body.mass
  }
  let next = plus(v, scale(travel, factor - 1))
  const before = kinetic(body.mass, v)
  const requested = kinetic(body.mass, next) - before
  if (requested > workLimit) {
    // Kinetic energy is convex along the drag impulse. Shorten the impulse
    // without changing direction when multiple bodies share a weak jet.
    factor = 1 - (1 - factor) * workLimit / requested
    next = plus(v, scale(travel, factor - 1))
  }
  body.rigid.setLinvel(next, true)
  // Both the control volume and the orbit drive need the velocity
  // stored by Rapier after float32 rounding. Read it only once.
  const actual=body.rigid.linvel()
  const change=kinetic(body.mass,actual)-before
  if(parcel){
    const received=parcel.push(scale(minus(v,actual),body.mass))
    return {force,velocity:actual,change,gain:Math.max(0,change),work:received.work,loss:Math.max(0,received.work-change-received.change)}
  }
  return { force, velocity:actual,change, loss: kinetic(body.mass, relative) * (1 - factor * factor),
    gain: Math.max(0, kinetic(body.mass, next) - before) }
}

export function cool(body: Body) {
  if (!body.heat || (body.material !== 'Plasma' && body.material !== 'Field')) return 0
  const before = body.heat
  const halfLife = body.shape === 'Plasma' ? .85 : 6
  body.heat *= Math.pow(.5, DT / halfLife)
  if (body.heat < .001) body.heat = 0
  return before - body.heat
}
