import { STEP } from './motion'

// Spend at most about two 60 Hz intervals on a batch of catch-up steps.
// Never interrupt a transaction between banks. A crowded river can make
// even one synchronized step cost more than the budget.
const batchMs = 1000 / 30
const maxSteps = 12

export class FieldPacer {
  private pending = 0

  reset() { this.pending = 0 }

  run(elapsed: number, advance: () => void, now = () => performance.now()) {
    this.pending += Math.min(.2, Math.max(0, elapsed))
    if (this.pending < STEP) return 0
    const deadline = now() + batchMs
    let steps = 0
    do {
      advance()
      steps++
      this.pending -= STEP
      if (steps >= maxSteps || now() >= deadline) {
        // Carry two complete steps and any sub-step remainder at most.
        // On sustained overload slow the whole simulation together. No
        // part of a shipment, spell, or weather clock jumps ahead.
        if (this.pending >= 3 * STEP) this.pending = 2 * STEP + this.pending % STEP
        break
      }
    } while (this.pending >= STEP)
    return steps
  }
}
