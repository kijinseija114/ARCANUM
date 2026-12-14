import { useId } from 'react'
import { ArrowLeft, Hexagon, Map, Minus, Plus, RotateCcw, Undo2 } from 'lucide-react'
import type { JourneyDestination } from '../field/objectives/glimmer'
import type { TravelEdit, TravelHistory } from './travelEditing'
import { parseTravelValue, predictTravelStars, type TravelParameter } from './travelParameters'
import { IconButton } from './ui'
import './travelTuner.css'

// Routing is independent of the slot that happens to be selected on return.
// Variant and rule version must travel together, or both be absent.
export type WorkshopDestination = JourneyDestination
export type WorkshopReturnIntent = Readonly<{
  destination: WorkshopDestination
  restart: true
  equip: 'workshop' | 'recommended'
}>

export interface TravelTunerProps {
  parameter: TravelParameter
  history?: TravelHistory
  adjustment?: { text: string; pending?: boolean; error?: string }
  measuredPeak?: number
  disabled?: boolean
  edit(action: TravelEdit): void
  graph: boolean
  switchMode?: () => void
  journey?: { destination: WorkshopDestination; onReturn(intent: WorkshopReturnIntent): void }
}

// A small diagram of the proposed layout. Its input is deliberately separate
// from the measured peak reported by the experiment.
function Constellation({ flower, count }: { flower: boolean; count: number }) {
  return <svg aria-hidden="true" className="travel-stars" viewBox="-24 -24 48 48" fill="none">
    <circle r="22" stroke="currentColor" opacity=".24"/>
    <circle r="5" stroke="currentColor" opacity=".4"/>
    {Array.from({ length: count }, (_, i) =>
      <g key={i} transform={`rotate(${360 * i / count})`} fill="currentColor">
        {flower ? <>
          <ellipse cy="-12" rx="4" ry="7" fill="none" stroke="currentColor" opacity=".45"/>
          {[[0, -19], [4, -14], [-4, -14], [3, -8], [-3, -8]].map(([x, y], j) =>
            <circle key={j} cx={x} cy={y} r="1.55"/>)}
        </> : <><circle cy="-18" r="2"/><circle cy="-10" r="1.65" transform={`rotate(${180 / count})`}/></>}
      </g>)}
  </svg>
}

export function TravelTuner({ parameter, history, adjustment, measuredPeak, disabled, edit, graph, switchMode, journey }: TravelTunerProps) {
  const id = useId()
  const text = adjustment?.text ?? String(parameter.value)
  const value = parseTravelValue(parameter, text)
  const current = value ?? parameter.value
  const flower = parameter.key === 'petals'
  const range = `请输入 ${parameter.min} 至 ${parameter.max} 的整数。`
  const error = value === undefined ? range : adjustment?.error
  const pending = adjustment?.pending
  const step = (by: number) => edit({ type: 'set', text: String(current + by) })
  const cancel = () => edit({ type: 'cancel' })
  const undo = () => edit({ type: adjustment ? 'cancel' : 'undo' })
  const canUndo = !!(adjustment || history?.previous.length)
  return <section className="travel-tuner" aria-label="旅行法术调参" data-template={parameter.spell}>
    <div className="travel-setting">
      <Constellation flower={flower} count={current}/>
      <label htmlFor={id}>{parameter.label}<small>{flower ? '每瓣 5 星' : '共 2 圈'}</small></label>
      <div className="travel-stepper">
        <IconButton label={'减少' + parameter.label} icon={Minus} disabled={disabled || current === parameter.min} onClick={() => step(-1)}/>
        <input id={id} aria-label={parameter.label} inputMode="numeric" autoComplete="off" value={text} disabled={disabled}
          title={range} aria-invalid={!!error} aria-describedby={id + '-result' + (error ? ' ' + id + '-error' : '')}
          onFocus={e => e.currentTarget.select()}
          onChange={e => edit({ type: 'set', text: e.target.value })}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
              event.preventDefault()
              if (canUndo) undo()
            }
            if (event.key === 'Escape') { event.preventDefault(); cancel() }
            if (event.key === 'ArrowUp' && current !== parameter.max) { event.preventDefault(); step(1) }
            if (event.key === 'ArrowDown' && current !== parameter.min) { event.preventDefault(); step(-1) }
          }}/>
        <IconButton label={'增加' + parameter.label} icon={Plus} disabled={disabled || current === parameter.max} onClick={() => step(1)}/>
      </div>
    </div>
    <div className="travel-result" id={id + '-result'} aria-live="polite">
      <span>预计 <strong>{value === undefined ? '—' : predictTravelStars(parameter, value)}</strong> 星</span>
      <small>{pending ? (graph ? '正在校验图…' : '正在编译…') : error ? (flower ? `仍为 ${parameter.value} 瓣` : `仍为每圈 ${parameter.value} 星`) :
        measuredPeak === undefined ? '尚未试放' : `实测峰值 ${measuredPeak} 星`}</small>
    </div>
    <div className="travel-actions">
      <button type="button" disabled={disabled || !canUndo} onClick={undo}><Undo2 size={15}/>撤销</button>
      <button type="button" disabled={disabled || (!adjustment && (!history || history.original === parameter.value))}
        onClick={() => edit({ type: 'original' })}><RotateCcw size={14}/>返回原稿</button>
      {switchMode && <button type="button" disabled={disabled || !!adjustment} onClick={switchMode}>
        {graph ? <><ArrowLeft size={15}/>回到源码</> : <><Hexagon size={15}/>编辑独立图</>}
      </button>}
      {journey && <button type="button" className="travel-return" disabled={disabled || !!adjustment}
        onClick={() => journey.onReturn({ destination: journey.destination, restart: true, equip: 'workshop' })}>
        <Map size={15}/>回村重开</button>}
    </div>
    {error && <p role="alert" className="travel-error" id={id + '-error'}>{error}
      {adjustment?.error && <button type="button" disabled={disabled} onClick={() => edit({ type: 'set', text })}>重试</button>}
      <button type="button" disabled={disabled} onClick={cancel}>恢复为 {parameter.value}</button>
    </p>}
  </section>
}
