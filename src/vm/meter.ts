import { BUILTINS, DEFAULT_BUDGET, type ResourceBudget, type Value } from '../contracts'
import type { FunctionCode, Instruction } from '../bytecode'
import { captureCost } from './heap'
import { bits, Fault } from './value'

// Overloads of each builtin share one price.
const prices = new Map(BUILTINS.map(s => [s.name, s]))

export function budgetFor(mana: number, limits: Partial<ResourceBudget>): ResourceBudget {
  const budget = { ...DEFAULT_BUDGET }
  for (const key of Object.keys(budget) as (keyof ResourceBudget)[]) {
    const n = limits[key] ?? budget[key]
    budget[key] = Number.isSafeInteger(n) && n >= 0 ? n : 0
  }
  budget.intBits = Math.min(budget.intBits, 65_536)
  if (Number.isSafeInteger(mana)) budget.mana = Math.min(budget.mana, Math.max(mana, 0))
  return Object.freeze(budget)
}

export const frameCost = (fn: FunctionCode) => Math.ceil((fn.slots.length + fn.registers) / 32)

export class Meter {
  gas: number
  mana: number
  constructor(limits: ResourceBudget) {
    this.gas = limits.gas
    this.mana = limits.mana
  }

  pay(gas: number, mana = 0) {
    if (this.gas < gas) throw new Fault('GAS_LIMIT', '本次施法的总 Gas 不足。')
    if (this.mana < mana) throw new Fault('MANA_LIMIT', '剩余法力不足。')
    this.gas -= gas
    this.mana -= mana
  }

  instruction(ins: Instruction, args: Value[], callee?: FunctionCode, quotedMana?: number) {
    const price = ins.op === 'HOST' || ins.op === 'BUILTIN' ? prices.get(ins.name!) : undefined
    let gas = price?.gas ?? 1
    if (ins.op === 'CONST' && ins.type === 'Int') {
      const words = Math.ceil((ins.literal as string).length / 19)
      gas += words * words - 1
    }
    // One unit covers a word. Multiplication and division are priced by the product
    // of operand widths before any BigInt arithmetic is attempted.
    if (ins.op === 'MUL' || ins.op === 'DIV' || ins.op === 'MOD') {
      if (typeof args[0] === 'bigint' && typeof args[1] === 'bigint') {
        gas += Math.ceil(bits(args[0]) / 64) * Math.ceil(bits(args[1]) / 64) - 1
      }
    } else {
      for (const v of args) if (typeof v === 'bigint') gas += Math.ceil(bits(v) / 64) - 1
    }
    switch (ins.op) {
      case 'ARRAY': gas += args.length; break
      case 'CALL': gas += frameCost(callee!) + args.length; break
      case 'FORK': gas += frameCost(callee!) + captureCost(args); break
      case 'SUBSCRIBE': gas += captureCost(args); break
    }
    this.pay(gas, quotedMana ?? price?.mana)
  }
}
