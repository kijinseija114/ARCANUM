import { useId, useLayoutEffect, useMemo, useRef } from 'react'
import { LocateFixed, Minus, Plus, Scan } from 'lucide-react'
import type { ExecutionTrace } from '../contracts'
import { highlights } from './highlights'
import type { MagicCircle } from './model'
import { defaultView, navigation } from './navigation'
import { drawing } from './svg'
import './runes.css'

export interface RuneCanvasProps {
  graph: MagicCircle
  selected?: string
  onSelect: (id: string) => void
  active?: readonly ExecutionTrace[]
  trap?: string
}

export function RuneCanvas({ graph, selected, onSelect, active = [], trap }: RuneCanvasProps) {
  const uid = 'arc' + useId().replace(/[^A-Za-z0-9_-]/g, '')
  const holder = useRef<HTMLDivElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const pick = useRef(onSelect)
  const nav = useRef<ReturnType<typeof navigation> | null>(null)
  const paint = useRef<ReturnType<typeof highlights> | null>(null)
  const view = useMemo(defaultView, [graph.functions])
  const scene = useMemo(() => drawing(graph, uid, true), [graph, uid])
  // The SVG only comes from our validated graph and escaping renderer. Imported
  // SVG strings are never mounted. Keep this tree stable while traces change.
  const stage = useMemo(() => (
    <div className="arc-drawing" ref={holder} dangerouslySetInnerHTML={{ __html: scene.markup }} />
  ), [scene])
  useLayoutEffect(() => {
    const svg = holder.current!.querySelector('svg')!
    const controller = navigation(svg, tooltip.current!, scene.diagram, view, id => pick.current(id))
    nav.current = controller
    paint.current = highlights(svg, graph, scene.diagram)
    return () => {
      controller.dispose()
      nav.current = null
      paint.current = null
    }
  }, [scene, graph, view])
  useLayoutEffect(() => {
    pick.current = onSelect
    nav.current?.select(selected)
    paint.current?.(selected, active, trap)
  })
  useLayoutEffect(() => {
    if (trap) nav.current?.locate(trap, false)
  }, [trap, scene])
  const focus = selected ? '定位选中符文' : '定位入口符文'
  return (
    <div className="arc-rune-canvas">
      {stage}
      <div className="arc-rune-tooltip" ref={tooltip} hidden />
      <div className="arc-rune-tools" role="group" aria-label="魔法阵视图">
        <button type="button" title={focus + '（Enter）'} aria-label={focus} onClick={() => nav.current?.locate()}>
          <LocateFixed />
        </button>
        <button type="button" title="缩小（-）" aria-label="缩小魔法阵" onClick={() => nav.current?.zoom(1 / 1.5)}>
          <Minus />
        </button>
        <button type="button" title="还原视图（0）" aria-label="还原魔法阵视图" onClick={() => nav.current?.reset()}>
          <Scan />
        </button>
        <button type="button" title="放大（+）" aria-label="放大魔法阵" onClick={() => nav.current?.zoom(1.5)}>
          <Plus />
        </button>
      </div>
    </div>
  )
}
