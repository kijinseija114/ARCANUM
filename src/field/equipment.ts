import { DEFAULT_BUDGET } from '../contracts'
import type { Inscription } from './grimoire'
import { REACH, RUN_SPEED, WALK_SPEED } from './motion'

// Kilograms, metres, integer MP and percentage points. Only item IDs go into storage.
export const catalog = {
  body: [
    { id: 'travel', name: '旅行装', weight: 2, defense: 0, speed: 100, saving: 0, stamina: 20, detail: '体力 +20' },
    { id: 'plate', name: '板甲', weight: 15, defense: 80, speed: 80, saving: 0, stamina: 0, detail: '防御 +80 · 移速 −20%' },
    { id: 'robe', name: '长袍', weight: 1.5, defense: 0, speed: 100, saving: 12, stamina: 0, detail: '法力消耗 −12%' },
  ],
  head: [
    { id: 'none', name: '旅行帽', weight: .3, defense: 0, reach: 0, health: 0, detail: '轻便 · 适合长跑' },
    { id: 'wizard', name: '巫师帽', weight: .8, defense: 0, reach: 5, health: 0, detail: '施法距离 +5 m' },
    { id: 'helm', name: '翼盔', weight: 3, defense: 25, reach: 0, health: 20, detail: '防御 +25 · 生命 +20' },
  ],
  shaft: [
    { id: 'ash', name: '白蜡木', weight: 1.4, limit: 32768, haste: 0, bonus: 0, detail: '单次上限 32,768 MP' },
    { id: 'reed', name: '风芦', weight: .6, limit: 18432, haste: 15, bonus: 0, detail: '间隔 −15% · 上限 18,432 MP' },
    { id: 'oak', name: '橡木', weight: 2.8, limit: 32768, haste: 0, bonus: 4096, detail: '法力 +4,096 · 上限 32,768 MP' },
  ],
  core: [
    { id: 'quartz', name: '白水晶', weight: .4, bonus: 8192, saving: 0, detail: '法力 +8,192' },
    { id: 'amber', name: '琥珀', weight: .3, bonus: 4096, saving: 6, detail: '法力 +4,096 · 消耗 −6%' },
    { id: 'sapphire', name: '蓝宝石', weight: 1, bonus: 16384, saving: 0, detail: '法力 +16,384' },
  ],
  focus: [
    { id: 'star', name: '星冠', weight: .6, radius: 6, haste: 0, bonus: 0, detail: '最大阵径 12 m' },
    { id: 'crescent', name: '弦月', weight: .4, radius: 4.2, haste: 12, bonus: 0, detail: '间隔 −12% · 阵径 8.4 m' },
    { id: 'sun', name: '日轮', weight: 1.2, radius: 4.6, haste: 0, bonus: 8192, detail: '法力 +8,192 · 阵径 9.2 m' },
  ],
} as const

export type Loadout = { readonly [K in keyof typeof catalog]: typeof catalog[K][number]['id'] }
export const defaultLoadout: Loadout = Object.freeze({
  body: 'travel', head: 'none', shaft: 'ash', core: 'quartz', focus: 'star',
})

const kg = (weight: number) => Math.round(weight * 10) / 10
export const STAFF_TICKS = 33
export const GROUND_TICKS = 48

export function derive(loadout: Loadout) {
  const body = catalog.body.find(item => item.id === loadout.body)!
  const head = catalog.head.find(item => item.id === loadout.head)!
  const shaft = catalog.shaft.find(item => item.id === loadout.shaft)!
  const core = catalog.core.find(item => item.id === loadout.core)!
  const focus = catalog.focus.find(item => item.id === loadout.focus)!
  const wandWeight = kg(shaft.weight + core.weight + focus.weight)
  const weight = kg(body.weight + head.weight + wandWeight)
  const manaBonus = shaft.bonus + core.bonus + focus.bonus
  const haste = shaft.haste + focus.haste
  const ticks = (base: number) => Math.round(base * (100 - haste) / 100)
  return {
    maxHealth: 100 + head.health, maxStamina: 100 + body.stamina, maxMana: 57344 + manaBonus,
    weight, wandWeight, capacity: 21, defense: body.defense + head.defense,
    walkSpeed: WALK_SPEED * body.speed / 100, runSpeed: RUN_SPEED * body.speed / 100,
    manaBonus, manaRate: 100 - core.saving - body.saving,
    castLimit: Math.min(shaft.limit, DEFAULT_BUDGET.mana), radius: focus.radius, reach: REACH + head.reach,
    haste, staffTicks: ticks(STAFF_TICKS), groundTicks: ticks(GROUND_TICKS),
  }
}
export type Stats = ReturnType<typeof derive>

// Use on cumulative VM spend, never on individual ticks. Even tiny spells cost at least one MP.
export const charge = (raw: number, rate: number) => Math.ceil(raw * rate / 100)

export function spellError(stats: Stats, spell: Inscription, ground: boolean) {
  if (spell.mana > stats.castLimit) return '超出单次上限 ' + stats.castLimit.toLocaleString('en-US') + ' MP，请更换杖身。'
  if (ground && spell.radius > stats.radius) return '超过最大阵径 ' + stats.radius * 2 + ' m，请更换杖首或用杖术。'
}

const slots = Object.keys(catalog) as (keyof Loadout)[]
const SAVE_KEY = 'arcanum.village.loadout.v1'

export function validLoadout(value: unknown): value is Loadout {
  if (!value || typeof value !== 'object') return false
  const choice = value as Loadout
  return slots.every(slot => catalog[slot].some(item => item.id === choice[slot]))
}

export function readLoadout(storage: Pick<Storage, 'getItem'>) {
  try {
    const saved: unknown = JSON.parse(storage.getItem(SAVE_KEY) ?? 'null')
    if (validLoadout(saved) && Object.keys(saved).length === slots.length) {
      const stats = derive(saved)
      if (stats.weight <= stats.capacity) return saved
    }
  } catch { /* Corrupt or unavailable storage leaves the starter set usable. */ }
  return defaultLoadout
}

export function writeLoadout(storage: Pick<Storage, 'setItem'>, loadout: Loadout) {
  storage.setItem(SAVE_KEY, JSON.stringify(loadout, slots))
}
