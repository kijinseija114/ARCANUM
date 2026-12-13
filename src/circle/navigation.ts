import type { Layout, Placed } from './layout'
import { describe } from './svg'

interface Pointer { x: number; y: number }
export const defaultView = () => ({ x: 500, y: 500, zoom: 1 })
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))
const pointer = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
const hit = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<SVGElement>('[data-node-id]')?.dataset.nodeId : undefined
const ports: Record<string, string> = {
  in: '进入', next: '后继', yes: '条件成立', no: '条件不成立', jump: '跳转',
  call: '调用', fork: '并行', collision: '碰撞事件', value: '结果',
}

function adjacent(diagram: Layout, node: Placed, key: string): Placed {
  const { order, rings } = diagram
  if (key === 'Home') return diagram.nodes.get(diagram.entry)!
  if (key === 'End') return order.at(-1)!
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    return order[(order.indexOf(node) + order.length + (key === 'ArrowLeft' ? -1 : 1)) % order.length]
  }
  const delta = key === 'ArrowUp' ? 1 : -1
  for (let i = node.ring + delta; i >= 0 && i < rings.length; i += delta) {
    const candidates = rings[i].nodes
    if (candidates.length) return candidates.reduce((a, b) =>
      Math.cos(node.angle - a.angle) > Math.cos(node.angle - b.angle) ? a : b)
  }
  return node
}

export function navigation(
  svg: SVGSVGElement, tooltip: HTMLElement, diagram: Layout,
  view: ReturnType<typeof defaultView>, select: (id: string) => void,
) {
  const events = new AbortController()
  const signal = events.signal
  const touch = new Map<number, Pointer>()
  let down: Pointer | undefined, startId: string | undefined, selected: string | undefined
  let moved = false

  function render() {
    const half = 500 / view.zoom
    view.x = clamp(view.x, 0, 1000)
    view.y = clamp(view.y, 0, 1000)
    svg.setAttribute('viewBox', [view.x - half, view.y - half, 2 * half, 2 * half].join(' '))
    tooltip.hidden = true
  }
  function reset() {
    Object.assign(view, defaultView())
    render()
  }
  function zoom(factor: number, at?: Pointer) {
    const next = clamp(view.zoom * factor, 0.6, 32)
    if (at) {
      const rect = svg.getBoundingClientRect()
      const scale = (1 / view.zoom - 1 / next) * 1000 / Math.max(1, Math.min(rect.width, rect.height))
      view.x += (at.x - rect.x - rect.width / 2) * scale
      view.y += (at.y - rect.y - rect.height / 2) * scale
    }
    view.zoom = next
    render()
  }
  function locate(id = selected ?? diagram.entry, force = true) {
    const p = diagram.nodes.get(id)
    if (!p) return
    const room = 500 / view.zoom - 1.7 * p.size
    if (!force && Math.max(Math.abs(p.x - view.x), Math.abs(p.y - view.y)) < room) return
    view.x = p.x
    view.y = p.y
    if (force) view.zoom = clamp(65 / p.size, 3, 14)
    render()
  }

  svg.addEventListener('wheel', e => {
    e.preventDefault()
    const delta = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 200 : 1)
    zoom(Math.exp(clamp(-delta * 0.0019, -0.63, 0.63)), { x: e.clientX, y: e.clientY })
  }, { passive: false, signal })
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    svg.focus({ preventScroll: true })
    svg.setPointerCapture(e.pointerId)
    touch.set(e.pointerId, pointer(e))
    down = pointer(e)
    moved = touch.size > 1
    startId = hit(e.target)
    tooltip.hidden = true
  }, { signal })
  svg.addEventListener('pointermove', e => {
    const old = touch.get(e.pointerId)
    if (!old || !down) {
      const item = diagram.nodes.get(hit(e.target) ?? '')
      if (!item || !(e.target instanceof SVGElement)) {
        tooltip.hidden = true
        return
      }
      const d = e.target.dataset
      if (d.port) {
        const label = ports[d.port] ?? '参数 ' + (Number(d.port.slice(3)) + 1)
        tooltip.textContent = (d.side === 'in' ? '输入' : '输出') + ' · ' + label + ' · ' + d.type
      } else tooltip.textContent = describe(item.node)
      tooltip.hidden = false
      const rect = svg.getBoundingClientRect()
      const offset = clamp(item.size * view.zoom * Math.min(rect.width, rect.height) / 1000 + 7, 14, 65)
      const y = e.clientY - rect.y
      tooltip.style.left = clamp(e.clientX - rect.x + 14, 4, Math.max(4, rect.width - tooltip.offsetWidth - 4)) + 'px'
      tooltip.style.top = (y < offset + 34 ? y + offset : y - offset - 30) + 'px'
      return
    }
    if (!moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return
    moved = true
    svg.classList.add('is-panning')
    const next = pointer(e)
    touch.set(e.pointerId, next)
    if (touch.size > 1) {
      const other = [...touch.values()].find(p => p !== next)!
      const distance = (p: Pointer) => Math.max(4, Math.hypot(p.x - other.x, p.y - other.y))
      zoom(distance(next) / distance(old), other)
    } else {
      const scale = 1000 / (Math.max(1, Math.min(svg.clientWidth, svg.clientHeight)) * view.zoom)
      view.x -= (next.x - old.x) * scale
      view.y -= (next.y - old.y) * scale
      render()
    }
  }, { signal })
  function release(e: PointerEvent) {
    if (!touch.delete(e.pointerId)) return
    if (touch.size) return
    svg.classList.remove('is-panning')
    down = undefined
    if (e.type === 'pointerup' && !moved && startId) select(startId)
  }
  svg.addEventListener('pointerup', release, { signal })
  svg.addEventListener('pointercancel', release, { signal })
  svg.addEventListener('lostpointercapture', release, { signal })
  svg.addEventListener('pointerleave', () => { tooltip.hidden = true }, { signal })
  svg.addEventListener('click', e => {
    const id = hit(e.target)
    if (e.detail === 0 && id) select(id)
    if (e.detail === 2 && !moved) {
      if (startId) locate(startId)
      else reset()
    }
  }, { signal })
  svg.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === '+' || e.key === '=') zoom(1.4)
    else if (e.key === '-') zoom(1 / 1.4)
    else if (e.key === '0' || e.key === 'Escape') reset()
    else if (e.key === 'Enter' || e.key === ' ') {
      select(selected ?? diagram.entry)
      locate()
    } else if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
      const n = selected && diagram.nodes.get(selected)
      const id = n ? adjacent(diagram, n, e.key).node.id : e.key === 'End' ? diagram.order.at(-1)!.node.id : diagram.entry
      select(id)
      locate(id, false)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }, { signal })
  render()
  return {
    reset, locate, zoom,
    select(id?: string) {
      if (id && id !== selected) locate(id, false)
      selected = id
    },
    dispose() { events.abort() },
  }
}
