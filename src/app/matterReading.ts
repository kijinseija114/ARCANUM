import type { Material, SceneBody } from '../contracts'

export const materialNames: Record<Material, string> = {
  Wood: '木材', Ice: '冰块', Metal: '金属', Glass: '玻璃', Rock: '岩石', Plasma: '等离子体', Field: '光场',
}
export const percent = (value: number) => (100 * value).toFixed(1) + '%'
export const temperature = (value?: number) => value === undefined ? '—' : value.toFixed(1) + ' °C'
export const energy = (value: number) => Math.abs(value) >= 1000
  ? (value / 1000).toFixed(2) + ' kJ' : value.toFixed(1) + ' J'

export function stateOf(body: SceneBody) {
  if (body.material === 'Field') return '场'
  if (body.material === 'Plasma') return '等离子态'
  if (body.vaporFraction) return body.vaporFraction >= 1 ? '水蒸气' : '液汽共存'
  const melt = body.meltFraction ?? 0
  if (melt >= 1) return '液态'
  if (melt > 0) return '固液共存'
  return '固态'
}
