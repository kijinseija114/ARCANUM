import type { LanguageClient } from '../ide/language-service/client'
import type { ProgramData } from './program'
import { editTravelSource, parseTravelValue, type TravelParameter } from './travelParameters'

export type TravelEdit = { type: 'set'; text: string } | { type: 'undo' | 'original' | 'cancel' }

// Only the verified integer changes in a tuning session. Keep the opening
// value separate from the last save, including for a non-default import.
export interface TravelHistory {
  readonly original: number
  readonly saved?: number
  readonly previous: readonly number[]
}

export function planTravelEdit(parameter: TravelParameter, edit: TravelEdit, modified: boolean, history?: TravelHistory) {
  const { value } = parameter
  const base = history ?? { original: value, saved: modified ? undefined : value, previous: [] }
  const next = edit.type === 'set' ? parseTravelValue(parameter, edit.text)
    : edit.type === 'original' ? base.original
    : edit.type === 'undo' ? base.previous.at(-1) ?? value : value
  if (next === undefined || next === value) return
  const previous = edit.type === 'undo' ? base.previous.slice(0, -1) : [...base.previous.slice(-63), value]
  return { value: next, history: { ...base, previous }, modified: base.saved !== next }
}

export async function buildTravelEdit(client: Pick<LanguageClient, 'build' | 'link'>, program: ProgramData,
  source: string | undefined, value: number) {
  const parameter = program.travelParameter
  if (!parameter || parseTravelValue(parameter, String(value)) !== value) throw new Error('参数或数值不适用。')
  let next: ProgramData
  let text: string | undefined
  if (source === undefined) {
    next = await client.link(program.graph, { id: parameter.nodeId, literal: String(value) })
  } else {
    text = editTravelSource(source, parameter, value)
    if (text === undefined) throw new Error('源码已变化，请重新编译。')
    const result = await client.build(text)
    if (!result.program) {
      throw new Error(result.diagnostics.find(d => d.severity === 'error')?.message ?? '编译失败。')
    }
    next = result.program
  }
  const verified = next.travelParameter
  if (verified?.spell !== parameter.spell || verified.key !== parameter.key || verified.value !== value
    || verified.nodeId !== parameter.nodeId || (text !== undefined && !verified.sourceSpan)) {
    throw new Error('构建后无法核实目标常量，可使用通用编辑器。')
  }
  return { program: next, text }
}
