import type { IRFunction, IRNode, ProgramIR, ValueType } from '../contracts'

export type FlowKind = 'data' | 'control' | 'event'
export interface RunePort {
  id: string
  kind: FlowKind
  type: ValueType | 'Flow'
}
export interface RuneNode extends Omit<IRNode, 'args' | 'targets'> {
  scope: string
  inputs: RunePort[]
  outputs: RunePort[]
}
export interface RuneEdge {
  kind: FlowKind
  from: string
  fromPort: string
  to: string
  toPort: string
}
export interface RuneBlock {
  id: string
  scope: string
  head: string
}
export interface RuneFunction extends Omit<IRFunction, 'blocks'> {
  blocks: RuneBlock[]
}
export interface MagicCircle extends Omit<ProgramIR, 'functions'> {
  functions: RuneFunction[]
  nodes: RuneNode[]
  edges: RuneEdge[]
}

export const targetPort = { CALL: 'call', FORK: 'fork', SUBSCRIBE: 'collision' } as const
const flow = (id: string): RunePort => ({ id, kind: 'control', type: 'Flow' })
const collision = (): RunePort => ({ id: 'collision', kind: 'event', type: 'CollisionEvent' })

export function ports(n: Pick<IRNode, 'op' | 'type'>, args: ValueType[], entry?: IRFunction['kind']) {
  const inputs = [flow('in')]
  const outputs: RunePort[] = []
  if (entry === 'function') inputs.push(flow('call'))
  if (entry === 'parallel') inputs.push(flow('fork'))
  if (entry === 'event') inputs.push(collision())
  args.forEach((type, i) => inputs.push({ id: 'arg' + i, kind: 'data', type }))

  if (n.op === 'JUMP') outputs.push(flow('jump'))
  else if (n.op === 'BRANCH') outputs.push(flow('yes'), flow('no'))
  else if (n.op !== 'RET') outputs.push(flow('next'))
  if (n.op === 'CALL') outputs.push(flow('call'))
  if (n.op === 'FORK') outputs.push(flow('fork'))
  if (n.op === 'SUBSCRIBE') outputs.push(collision())
  if (n.type !== 'Void') outputs.push({ id: 'value', kind: 'data', type: n.type })
  return { inputs, outputs }
}
