import { MOTION_MANA } from '../contracts/builtins'
import { vec3, type CollisionEvent, type Vec3 } from '../contracts/values'
import type { MagicStats, WorldEffect } from '../contracts/world'
import { DT, MAX_FORCE, MAX_SPEED, type Body } from './arena'
import { limitMagnitude } from './guards'

const add = (current: number, amount: number) => Math.min(Number.MAX_SAFE_INTEGER, current + amount)

// Each live cast has its own counters. The world needs only one running sum,
// never a history of casts or references to expired summons.
export class MagicLedger {
  private readonly stats: MagicStats = {
    peakMomentum: 0, launchMana: 0, chargedMana: 0, explosions: 0, totalDamage: 0, lastRadius: 0,
  }

  constructor(private readonly world?: MagicLedger) {}

  snapshot() { return { ...this.stats } }

  observe(momentum: number, prepayment = 0) {
    this.stats.peakMomentum = Math.max(this.stats.peakMomentum, momentum)
    this.stats.launchMana = add(this.stats.launchMana, prepayment)
    this.world?.observe(momentum, prepayment)
  }

  charge(mana: number) {
    this.stats.chargedMana = add(this.stats.chargedMana, mana)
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
// Total paid = max(sum of base prices, 1 + ceil(peak commanded momentum)).
export function motion(body: Body, action: keyof typeof MOTION_MANA, input: Vec3, pending?: Vec3) {
  // Forces accumulate unbounded until the solver clamps their sum. Preserve
  // this order, even when two commands oppose each other.
  const command = action === 'apply_force'
    ? pending ? vec3(input.x + pending.x, input.y + pending.y, input.z + pending.z) : input
    : limitMagnitude(input, action === 'apply_impulse' ? 80 : MAX_SPEED)
  const base = MOTION_MANA[action]
  if (body.role !== 'summoned') return { command, base, mana: base, momentum: 0 }
  let v = action === 'set_velocity' ? command : body.rigid.linvel()
  const m = body.mass
  if (action === 'apply_impulse') {
    v = limitMagnitude({ x: v.x + command.x / m, y: v.y + command.y / m, z: v.z + command.z / m }, MAX_SPEED)
  }
  const momentum = Math.hypot(v.x, v.y, v.z) * m
  const force = action === 'apply_force' ? command : pending
  let peak = momentum
  if (force) {
    // An earlier force still acts after set_velocity or apply_impulse. Quote
    // its one-step effect without publishing a prediction as a measurement.
    const f = limitMagnitude(force, MAX_FORCE)
    const projected = Math.hypot(m * v.x + f.x * DT, m * v.y + f.y * DT, m * v.z + f.z * DT)
    peak = Math.max(momentum, Math.min(projected, m * MAX_SPEED))
  }
  // Use Rapier's Float32 precision at billing boundaries, including diagonal shots.
  const minimum = 1 + Math.ceil(Math.fround(peak))
  const mana = Math.max(0, base - body.motionCredit, minimum - body.motionPaid)
  return { command, mana, momentum, base }
}

export const damageable = (body: Body) =>
  body.role === 'focus' || body.role === 'test' || body.role === 'fixed' || body.role === 'moving'
    || body.role === 'character'

// Combine both components before the character applies defense and rounds.
// Props retain fractional damage. A character contributes only HP actually lost.
function applyDamage(body: Body, direct: number, blast: number) {
  if (!direct && !blast) return 0
  const amount = body.character ? body.character.hurt(direct, blast) : direct + blast
  body.damage = add(body.damage, amount)
  return amount
}

export function hit(source: Body, target: Body, event: CollisionEvent, bodies: Iterable<Body>,
  ledger: MagicLedger): WorldEffect | undefined {
  const direct = damageable(target) ? source.mass * event.speed ** 2 / 8 : 0
  const mana = source.charge
  if (!mana) {
    ledger.damage(applyDamage(target, direct, 0))
    return
  }
  source.charge = 0
  const radius = 1 + Math.sqrt(mana) / 4
  const center = event.point
  let damage = 0
  for (const body of bodies) {
    if (!damageable(body)) continue
    // Project onto the actual collider after the solve. A large target can
    // intersect the blast even when its centre lies outside the radius.
    const p = body.collider.projectPoint(center, true)?.point ?? body.rigid.translation()
    const distance = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)
    const blast = mana / 2 * Math.max(0, 1 - distance / radius)
    damage += applyDamage(body, body === target ? direct : 0, blast)
  }
  ledger.damage(damage)
  ledger.explode(radius)
  return { type: 'explosion', position: center, color: source.color, strength: mana, radius }
}
