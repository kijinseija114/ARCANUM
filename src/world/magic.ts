import RAPIER from '@dimforge/rapier3d-compat'
import { MOTION_MANA } from '../contracts/builtins'
import { vec3, type CollisionEvent, type Vec3 } from '../contracts/values'
import { JOULES_PER_MP, type MagicStats, type PhysicalStats, type WorldEffect } from '../contracts/world'
import { DT, isField, MAX_FORCE, speedLimit, type Body } from './arena'
import { afterImpulse, kinetic, minus, norm, plus, scale } from './dynamics'
import { limitMagnitude } from './guards'
import { ambientHeat } from './enthalpy'

const add = (current: number, amount: number) => Math.min(Number.MAX_SAFE_INTEGER, current + amount)

// Each live cast has its own counters. The world needs only one running sum,
// never a history of casts or references to expired summons.
export class MagicLedger {
  private readonly stats: MagicStats = {
    peakMomentum: 0, launchMana: 0, chargedMana: 0, explosions: 0, totalDamage: 0, lastRadius: 0,
  }

  constructor(private readonly world?: MagicLedger) {}

  snapshot(): MagicStats {
    const p = this.stats.physics
    return p ? { ...this.stats, physics: {
      ...p, recoil: { ...p.recoil }, support: { ...p.support }, exhaust: { ...p.exhaust },
    } } : { ...this.stats }
  }

  private physical() {
    return this.stats.physics ??= {
      workJ: 0, recoilJ: 0, dragJ: 0, injectedJ: 0, dissipatedJ: 0, deliveredJ: 0, pressureJ: 0,
      recoil: vec3(0, 0, 0), support: vec3(0, 0, 0), exhaust: vec3(0, 0, 0), ventedJ: 0,
    }
  }

  energy(key: Exclude<keyof PhysicalStats, 'recoil' | 'support' | 'exhaust'>, joules: number) {
    if (joules <= 0) return
    const stats = this.physical()
    stats[key] = add(stats[key], joules)
    this.world?.energy(key, joules)
  }

  exhaust(impulse: Vec3) {
    const stats = this.physical()
    stats.exhaust = plus(stats.exhaust, impulse)
    this.world?.exhaust(impulse)
  }

  react(ground: boolean, impulse: Vec3) {
    const stats = this.physical()
    const key = ground ? 'support' : 'recoil'
    stats[key] = plus(stats[key], impulse)
    this.world?.react(ground, impulse)
  }

  observe(momentum: number, prepayment = 0) {
    this.stats.peakMomentum = Math.max(this.stats.peakMomentum, momentum)
    this.stats.launchMana = add(this.stats.launchMana, prepayment)
    this.world?.observe(momentum, prepayment)
  }

  charge(mana: number) {
    this.stats.chargedMana = add(this.stats.chargedMana, mana)
    this.physical().injectedJ += mana * JOULES_PER_MP
    this.world?.charge(mana)
  }

  damage(amount: number) {
    this.stats.totalDamage = add(this.stats.totalDamage, amount)
    this.world?.damage(amount)
  }

  explode(radius: number) {
    this.stats.explosions = add(this.stats.explosions, 1)
    this.stats.lastRadius = radius
    this.world?.explode(radius)
  }
}

// The same quote is used for VM preflight and for committing the operation.
// Positive mechanical work is a floor on each command for material bodies.
export function motion(body: Body, action: keyof typeof MOTION_MANA, input: Vec3, pending?: Vec3) {
  // Forces accumulate unbounded until the solver clamps their sum. Preserve
  // this order, even when two commands oppose each other.
  const command = action === 'apply_force'
    ? pending ? vec3(input.x + pending.x, input.y + pending.y, input.z + pending.z) : input
    : limitMagnitude(input, action === 'apply_impulse' ? 80 : speedLimit(body))
  const base = MOTION_MANA[action]
  const start = body.rigid.linvel()
  const v = action === 'set_velocity' ? command
    : action === 'apply_impulse' ? afterImpulse(body, start, command) : start
  const m = body.mass
  const momentum = norm(v) * m
  const force = action === 'apply_force' ? command : pending
  const projected = force ? afterImpulse(body, v, scale(limitMagnitude(force, MAX_FORCE), DT)) : v
  const peak = Math.max(momentum, norm(projected) * m)
  // Use Rapier's Float32 precision at billing boundaries, including diagonal shots.
  const minimum = body.role === 'summoned' ? 1 + Math.ceil(Math.fround(peak)) : 0
  const control = Math.max(0, base - body.motionCredit, minimum - body.motionPaid)
  return { command, momentum, base, control, velocity: v }
}

export const damageable = (body: Body) =>
  body.role === 'focus' || body.role === 'test' || body.role === 'fixed' || body.role === 'moving'
    || body.role === 'character'

// A short-lived nozzle couples the hot solid to a packet of ambient air.
// Both momenta must fit in the SAME energy budget, even for a moving target.
export function vent(body: Body, direction: Vec3, wind: Vec3, ledger: MagicLedger) {
  if (body.conjured) throw new Error('只能从受热的常驻动态物体回收余热')
  if (norm(direction) < 1e-8) throw new RangeError('喷气推力方向不能为零向量')
  const heat = Math.min(body.heat - ambientHeat(body), 1024)
  if (heat <= 0) return 0
  const axis = scale(direction, 1 / norm(direction))
  const before = body.rigid.linvel()
  const relative = minus(before, wind)
  const along = Math.max(0, relative.x * axis.x + relative.y * axis.y + relative.z * axis.z)
  const inverseMass = 1 / body.mass + 1 / .125
  const p = (Math.sqrt(along ** 2 + 2 * inverseMass * heat * .25) - along) / inverseMass
  // Cap the scalar impulse along the selected axis without bending the jet.
  const v = before.x * axis.x + before.y * axis.y + before.z * axis.z
  const headroom = Math.max(0, speedLimit(body) ** 2 - norm(before) ** 2)
  const applied = Math.min(p, body.mass * (Math.sqrt(v * v + headroom) - v))
  if (applied <= 0) return 0
  body.rigid.applyImpulse(scale(axis, applied), true)
  body.heat -= heat
  ledger.energy('ventedJ', heat)
  ledger.exhaust(scale(axis, -applied))
  return applied
}

// Combine both components before the character applies defense and rounds.
// Props retain fractional damage. A character contributes only HP actually lost.
function applyDamage(body: Body, direct: number, blast: number) {
  if (!direct && !blast) return 0
  const amount = body.character ? body.character.hurt(direct, blast) : direct + blast
  body.damage = add(body.damage, amount)
  return amount
}

// The remaining energy has a single owner. Divide it among visible surfaces
// before converting a fraction to pressure. A crowded room cannot multiply it.
export function pressure(body: Body, from: Vec3, budget: number) {
  const m = body.character?.massKg ?? body.mass
  if (!m || !budget || (!body.dynamic && !body.character?.impulse)) return 0
  const offset = minus(body.rigid.translation(), from)
  const axis = norm(offset) < 1e-6 ? vec3(0, 1, 0) : scale(offset, 1 / norm(offset))
  const v = body.character?.velocity?.() ?? body.rigid.linvel()
  const outward = Math.max(0, axis.x * v.x + axis.y * v.y + axis.z * v.z)
  // Solve m(v·dv + |dv|²/2) <= budget even if already receding.
  const dv = Math.sqrt(outward ** 2 + 2 * budget / m) - outward
  const impulse = scale(axis, m * dv)
  if (body.character) {
    body.character.impulse!(impulse)
    return Math.min(budget, Math.max(0, kinetic(m, plus(v, scale(impulse, 1 / m))) - kinetic(m, v)))
  }
  const next = afterImpulse(body, v, impulse)
  body.rigid.setLinvel(next, true)
  return Math.min(budget, Math.max(0, kinetic(m, next) - kinetic(m, v)))
}

export function hit(source: Body, target: Body, event: CollisionEvent, bodies: Iterable<Body>,
  ledger: MagicLedger, onCharacterWork?: (joules:number)=>void,
  onSurfaceHeat?: (residual:number)=>number): WorldEffect | undefined {
  const plasma = source.shape === 'Plasma'
  const direct = damageable(target) ? source.mass * event.speed ** 2 / 8 : 0
  const joules = plasma ? source.heat : source.charge * JOULES_PER_MP
  const mana = joules / JOULES_PER_MP
  if (plasma) {
    source.spent = true
    source.heat = 0
  }
  source.charge = 0
  if (!mana) {
    ledger.damage(applyDamage(target, direct, 0))
    return
  }
  const radius = 1 + Math.sqrt(mana) / 4
  const center = event.point
  const receivers: { body: Body; falloff: number; weight: number }[] = []
  const walls: Body[] = []
  for (const body of bodies) {
    if (body.role === 'obstacle') walls.push(body)
    if (!damageable(body) && !(body !== source && (body.role === 'summoned' || body.role === 'debris')
      && (body.shape === 'Stone' || body.shape === 'Cube' || body.shape === 'Crystal'))) continue
    // Project onto the actual collider after the solve. A large target can
    // intersect the blast even when its centre lies outside the radius.
    const p = body.collider.projectPoint(center, true)?.point ?? body.rigid.translation()
    const distance = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)
    if (distance >= radius && body !== target) continue
    const falloff = Math.max(0, 1 - distance / radius)
    const weight = falloff ** 2 * (body.size / (body.size + distance)) ** 2
    receivers.push({ body, falloff, weight })
  }
  // Start slightly on the incident side of a wall, not inside the manifold.
  const origin = plus(center, scale(minus(source.position, center), .04))
  let sum = 0
  for (const candidate of receivers) {
    if (walls.length && candidate.body !== target) {
      const ray = new RAPIER.Ray(origin, minus(candidate.body.rigid.translation(), origin))
      if (walls.some(w => w.collider.castRay(ray, 1, true) >= 0)) {
        candidate.weight = candidate.falloff = 0
      }
    }
    sum += candidate.weight
  }
  let damage = 0, delivered = 0, mechanical = 0
  for (const { body, falloff, weight } of receivers) {
    const share = joules * weight / Math.max(1, sum)
    const impulseJ=pressure(body, center, share * .12)
    if(body.character) onCharacterWork?.(impulseJ)
    mechanical+=impulseJ
    const heat = share * .88
    body.heat += heat
    delivered += heat
    // Preserve the original abstract damage scale for legacy field spells.
    const blast = isField(source.shape) ? mana / 2 * falloff : heat / 32
    if (damageable(body)) damage += applyDamage(body, body === target ? direct : 0, blast)
  }
  // Only residual energy can be intercepted at the actual contact.
  // Never charge a second time for heat/pressure already sent to bodies.
  if(onSurfaceHeat)delivered+=onSurfaceHeat(Math.max(0,joules-delivered-mechanical))
  ledger.energy('deliveredJ', delivered)
  ledger.energy('pressureJ', mechanical)
  ledger.energy('dissipatedJ', joules - delivered - mechanical)
  ledger.damage(damage)
  ledger.explode(radius)
  return { type: 'explosion', position: center, color: source.color, strength: mana, radius,
    ...(plasma ? { surfaceNormal: event.normal } : {}) }
}
