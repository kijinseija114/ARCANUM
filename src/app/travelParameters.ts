import type { SourceSpan } from '../contracts'

export interface TravelParameter {
  spell: 'Sunbloom' | 'JadeWard'
  key: 'petals' | 'count'
  label: '花瓣数' | '每圈星数'
  min: number
  max: number
  value: number
  nodeId: string
  // Only a source build can authorize a text edit. An imported diagram may
  // contain arbitrary, stale locations even when its instructions are valid.
  sourceSpan?: SourceSpan
}

function inRange(parameter: Pick<TravelParameter, 'min' | 'max'>, value: number) {
  return Number.isInteger(value) && value >= parameter.min && value <= parameter.max
}

export function parseTravelValue(parameter: Pick<TravelParameter, 'min' | 'max'>, text: string) {
  const decimal = text.trim()
  if (!/^[1-9]\d*$/.test(decimal)) return
  const value = Number(decimal)
  return inRange(parameter, value) ? value : undefined
}

export function predictTravelStars(parameter: TravelParameter, value = parameter.value) {
  return value * (parameter.key === 'petals' ? 5 : 2)
}

/** Use only on the unchanged text of the build that returned this parameter. */
export function editTravelSource(source: string, parameter: TravelParameter, value: number) {
  const span = parameter.sourceSpan
  if (!span || !inRange(parameter, value) || source.slice(span.start, span.end) !== String(parameter.value)) return
  return source.slice(0, span.start) + value + source.slice(span.end)
}
