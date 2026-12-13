import type { FunctionCode } from '../bytecode'
import type { TaskSnapshot, Value } from '../contracts'
import type { Heap } from './heap'

export class Frame {
  readonly locals: (Value | undefined)[]
  readonly regs: Value[] = []
  pc: number
  private readonly bytes: number

  constructor(
    private heap: Heap, readonly fn: FunctionCode, args: Value[], readonly returnReg?: number,
  ) {
    this.pc = fn.entry
    this.bytes = 64 + 8 * (fn.registers + fn.slots.length)
    heap.reserve(this.bytes)
    this.locals = new Array(fn.slots.length).fill(undefined)
    for (let i = 0; i < args.length; i++) this.store(i, args[i])
  }

  store(index: number, v: Value) {
    this.heap.release(this.locals[index])
    this.heap.retain(v)
    this.locals[index] = v
  }

  define(dst: number, v: Value) {
    this.heap.retain(v)
    this.regs[dst] = v
  }

  jump(pc: number) {
    for (const v of this.regs) this.heap.release(v)
    this.regs.length = 0
    this.pc = pc
  }

  close() {
    this.jump(-1)
    for (const v of this.locals) this.heap.release(v)
    this.heap.reserve(-this.bytes)
  }
}

export class Task {
  state: 'runnable' | 'waiting' | 'joining' = 'runnable'
  children = 0
  wakeTick?: number
  readonly stack: Frame[]

  constructor(readonly id: number, frame: Frame, readonly parent?: number) {
    this.stack = [frame]
  }

  get frame() { return this.stack[this.stack.length - 1] }

  describe(): TaskSnapshot {
    return {
      id: this.id, name: this.frame.fn.name, pc: this.frame.pc,
      state: this.state, depth: this.stack.length, wakeTick: this.wakeTick,
    }
  }
}
