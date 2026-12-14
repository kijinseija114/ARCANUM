import type { SceneBody, Vec3 } from '../contracts'
import { defaultLoadout, derive, type Loadout, validLoadout } from './equipment'
import { walk, type Terrain, type Traveller, type WalkInput } from './motion'

// Preserve fill ratios. Clamping to a smaller pool then equipping the larger
// one again must not refill depleted resources. Never knock out a living mage.
function resize(current: number, before: number, after: number) {
  return current === 0 ? 0 : Math.max(1, Math.floor(current * after / before))
}

export class Character {
  loadout = defaultLoadout
  stats = derive(defaultLoadout)
  mana = this.stats.maxMana
  health = this.stats.maxHealth
  private endurance = this.stats.maxStamina * 600
  private rest = 0
  private exhausted = false
  private recovery = 0
  private impactCooldown = 0
  private down = false
  magicHit?: { direct: boolean; blast: boolean; loss: number; blocked: number }

  constructor(loadout: Loadout) {
    this.equip(loadout)
  }

  get stamina() { return Math.ceil(this.endurance / 600) }
  get recovering() { return this.down }

  equip(loadout: Loadout) {
    if (!validLoadout(loadout)) return '配装中有未知部件。'
    const next = derive(loadout)
    if (next.weight > next.capacity) return '负重超过 ' + next.capacity + ' kg，请换用更轻的装备。'
    this.health = resize(this.health, this.stats.maxHealth, next.maxHealth)
    this.endurance = resize(this.endurance, this.stats.maxStamina * 600, next.maxStamina * 600)
    this.mana = resize(this.mana, this.stats.maxMana, next.maxMana)
    this.loadout = Object.freeze({ ...loadout })
    this.stats = next
  }

  private takeDamage(raw: number) {
    if (this.down || !Number.isFinite(raw) || raw <= 0) return { loss: 0, blocked: 0 }
    const reduced = Math.ceil(raw * 100 / (100 + this.stats.defense))
    const loss = Math.min(this.health, reduced)
    this.health -= loss
    this.down = this.health === 0
    this.recovery = 180
    // Overkill is neither lost HP nor damage prevented by armor.
    return { loss, blocked: Math.ceil(raw) - reduced }
  }

  hurt(raw: number) {
    return this.takeDamage(raw).loss
  }

  hurtMagic(direct: number, blast: number) {
    const { loss, blocked } = this.takeDamage(direct + blast)
    if (!loss) return 0
    // Round per impact. Only the feedback is combined across a physics step.
    const hit = this.magicHit ??= { direct: false, blast: false, loss: 0, blocked: 0 }
    hit.direct ||= direct > 0
    hit.blast ||= blast > 0
    hit.loss += loss
    hit.blocked += blocked
    return loss
  }

  // Fixed-point stamina (600 units per point) keeps fractional kg exact at 60 Hz.
  // Sprint costs 12 + carried kg per second. Regen restores 24 per second.
  move(actor: Traveller, input: WalkInput, yaw: number, aim: Vec3 | undefined, bodies: readonly SceneBody[], area?: Terrain) {
    this.magicHit = undefined
    if (this.recovery > 0) this.recovery--
    else if (this.health < this.stats.maxHealth) {
      this.health++
      this.recovery = 5
      if (this.health >= 25) this.down = false
    }
    const sprint = !this.down && !this.exhausted && input.run && !!(input.right || input.forward)
    const impact = walk(actor, input, yaw, aim, bodies, sprint ? this.stats.runSpeed : this.stats.walkSpeed, area)
    if (sprint && actor.speed > .1) {
      this.endurance = Math.max(0, this.endurance - 120 - Math.round(10 * this.stats.weight))
      this.rest = 45
      this.exhausted = this.endurance === 0
    } else if (this.rest > 0) this.rest--
    else {
      this.endurance = Math.min(this.stats.maxStamina * 600, this.endurance + 240)
      if (this.endurance >= 25 * 600) this.exhausted = false
    }
    // A single hit may span multiple sweeps while the controller decelerates.
    if (this.impactCooldown > 0) this.impactCooldown--
    if (sprint && impact >= 5 && !this.impactCooldown) {
      this.impactCooldown = 60
      return this.hurt(20)
    }
    return 0
  }
}
