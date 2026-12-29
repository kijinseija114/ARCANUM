import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, Crosshair, NotebookPen, Gauge, RotateCcw, Scale, X } from 'lucide-react'
import { Vector3 } from 'three'
import type { EnergyFrame, Vec3 } from '../contracts'
import { rites } from './commonsSpells'
import { charge } from './equipment'
import { actionText, inspectCommons, kj, stationOrder, stations, type Observation, type Station } from './observations'
import { numberText } from './expedition'
import type { VillageSession } from './session'
import './commons.css'

type Page = 'play' | 'readings' | 'energy' | 'spells'

function Marker({ point, session }: { point: Vec3; session: VillageSession }) {
  const marker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const screen = new Vector3()
    let frame = 0
    const project = () => {
      const node = marker.current
      if (!node) return
      screen.set(point.x, point.y + .1, point.z).project(session.input.rig.camera)
      node.hidden = Math.abs(screen.z) > 1 || Math.abs(screen.x) > .98 || Math.abs(screen.y) > .96
      if (!node.hidden) {
        node.style.left = (screen.x + 1) * 50 + '%'
        node.style.top = (1 - screen.y) * 50 + '%'
      }
      frame = requestAnimationFrame(project)
    }
    project()
    return () => cancelAnimationFrame(frame)
  }, [point, session])
  return <div aria-hidden className="v-object-marker" ref={marker}>
    <svg width="34" height="53" viewBox="0 0 34 53">
      <path d="M17 5 28 18 17 31 6 18Z" stroke="#ffdf9b" strokeWidth="1.5" fill="#14253e"/>
      <path d="M17 10Q18 17 23 18 18 19 17 26 16 19 11 18 16 17 17 10Z" fill="#fff4c9"/>
      <path d="M17 31V45M4 18H1M30 18H33" stroke="#ffdf9b" strokeWidth="1.5"/>
      <ellipse cx="17" cy="46" rx="9" ry="3" fill="#f2c2743d" stroke="#fff3bc"/>
    </svg>
  </div>
}

function Readings({ rows }: { rows: Observation['readings'] }) {
  return <dl className="v-lab-read" data-testid="commons-read">
    {rows.map(([name, value], i) => <div key={name + i}><dt>{name}</dt> <dd>{value}</dd></div>)}
  </dl>
}

function Energy({ e }: { e: EnergyFrame }) {
  return <>
    <p>初始能量加上净输入，应该等于当前总能。两者相差的部分记作累计误差。</p>
    <Readings rows={[
      ['初始总能', kj(e.initialJ)], ['净输入', kj(e.inputJ - e.outputJ)], ['当前总能', kj(e.totalJ)], ['累计误差', e.errorJ.toFixed(3) + ' J'],
    ]}/>
    <details className="v-lab-ledger"><summary>能量去了哪里？</summary>
      <dl className="v-lab-read">
        {[
          ['流入场地', kj(e.inputJ)], ['流出场地', kj(e.outputJ)],
          ['机械能', kj(e.mechanicalJ)], ['热与相变', kj(e.thermalJ)], ['化学能', kj(e.chemicalJ)], ['储能', kj(e.chargeJ)],
        ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      <p>水结冰时，抽走的热量会流向外界。油烧起来时，一部分化学能转成热量。</p>
    </details>
  </>
}

function lookAt(session: VillageSession, point: Vec3) {
  session.input.clearAim()
  const { rig, game } = session.input
  const { x, z } = game.actor.position
  const d = Math.hypot(point.x - x, point.z - z)
  // Keep the marked object just off the character's shoulder.
  if (d > .01) rig.yaw = Math.atan2(x - point.x, z - point.z) + .23
  rig.pitch = Math.min(.86, Math.atan2(2.1, d))
  session.input.focus()
}

function Inspector({ session, id }: { session: VillageSession; id: Station }) {
  const [page, setPage] = useState<Page>('play')
  const [selected, setSelected] = useState<number>()
  const scroll = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const previous = useRef<Page>('play')
  const { input } = session
  const { game } = input
  const { frame } = game
  const station = stations[id]
  const observation = inspectCommons(frame, id)
  const spell = selected !== undefined && station.actions.includes(selected) ? selected : station.actions[0]
  const point = id === 'pot' ? frame.vessels?.[0].center ?? station.point : station.point
  const watching = game.watching.filter(s => s.name === 'FlameRelay' || s.name === 'IceTrip')
  const sub = page === 'energy' || page === 'spells'
  useLayoutEffect(() => {
    const panel = scroll.current
    if (!panel) return
    const frameScene = () => {
      const { right, bottom } = panel.getBoundingClientRect()
      // A narrow landscape display docks the inspector at the left.
      // Reserve the part of the pin above its real anchor and a finger's
      // margin. Move the shared lens so the visible tip still picks the
      // same water cell after a resize or a change of inspector height.
      const margin=10
      if (right < innerWidth * .67) input.rig.frameViewport(Math.max(0, Math.min(.28, (right+17+margin)/innerWidth - .27)))
      else input.rig.frameViewport(0, Math.max(0, Math.min(.18, (bottom+53*.88+margin)/innerHeight - .45)))
    }
    frameScene()
    const sizes=new ResizeObserver(frameScene)
    sizes.observe(panel)
    window.addEventListener('resize', frameScene)
    return () => {
      sizes.disconnect()
      window.removeEventListener('resize', frameScene)
      input.rig.frameViewport()
    }
  }, [input])
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
    if (sub) {
      input.backToStation = () => setPage('play')
      back.current?.focus({ preventScroll: true })
    } else if (previous.current === 'energy' || previous.current === 'spells') {
      scroll.current?.querySelector<HTMLButtonElement>('[data-page="' + previous.current + '"]')?.focus({ preventScroll: true })
    }
    previous.current = page
    return () => { input.backToStation = undefined }
  }, [page, sub, input])
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [id])
  if (!observation || !frame.energy) return null
  const choose = (target: Station) => {
    setSelected(undefined)
    if (page === 'energy') setPage('play')
    input.inspect(target)
  }
  return <>
    <Marker session={session} point={point}/>
    <section ref={scroll} className="v-lab-panel" aria-label="环境施法台" data-testid="commons">
      <header>
        <div className="v-lab-pages" role="group" aria-label="选择物件">
          {stationOrder.map(target => <button key={target} aria-pressed={target === id}
            onClick={() => choose(target)}>{stations[target].title}</button>)}
        </div>
        <button className="v-lab-close" title="收起 · V" aria-label="收起环境施法" onClick={() => input.inspect()}><X size={17}/></button>
      </header>
      {sub ? <>
        <button className="v-lab-back" ref={back} onClick={() => setPage('play')}><ChevronLeft size={17}/>{station.title}操作</button>
        <h2>{page === 'energy' ? '全场能量收支' : '术式手记'}</h2>
        {page === 'energy' ? <Energy e={frame.energy}/> : <>
          <div className="v-lab-formulas">{station.actions.map(i => <button key={i} aria-pressed={spell === i}
            onClick={() => setSelected(i)}>{rites[i].title}</button>)}</div>
          <p>{rites[spell].summary}</p>
          <pre tabIndex={0} aria-label={rites[spell].title + '术式'}>{rites[spell].source}</pre>
        </>}
      </> : <>
        <div className="v-lab-line">
          <h2>{observation.headline}</h2>
          <button onClick={() => lookAt(session, point)} title={'看向' + station.title} aria-label={'看向' + station.title}><Crosshair size={16}/>定位</button>
        </div>
        {page === 'readings' && <Readings rows={observation.readings}/>}
        {!!watching.length && <div className="v-lab-watch">感应中 · {watching.map(s => s.name === 'FlameRelay' ? '遇火开闸' : '冰薄关闸').join('、')}</div>}
        <div className="v-lab-tools">{station.actions.map(i => {
          const rite = rites[i]
          const cost = charge(rite.mana, game.stats.manaRate)
          const { label, done } = actionText(frame, i, watching.some(s => s.name === rite.name))
          return <button key={i} disabled={!!done} aria-label={label}
            aria-description={done || '最多预留 ' + cost + ' 点法力。' + rite.summary}
            onClick={() => { setSelected(i); session.castCommons(i) }}>
            {label}<small>{done || numberText(cost) + ' MP'}</small>
          </button>
        })}</div>
        <footer>
          <button aria-pressed={page === 'readings'} onClick={() => setPage(page === 'readings' ? 'play' : 'readings')}><Gauge size={15}/>读数</button>
          <button data-page="spells" onClick={() => setPage('spells')}><BookOpen size={14}/>术式</button>
          <button data-page="energy" onClick={() => setPage('energy')}><Scale size={15}/>能量</button>
          <button className="v-lab-retry" title="复原本区 · R" aria-label="复原本区 · R" onClick={() => { setSelected(undefined); session.retry() }}><RotateCcw size={14}/>复原</button>
        </footer>
      </>}
    </section>
  </>
}

export function CommonsPanel({ session }: { session: VillageSession }) {
  const { input } = session
  if (!input.game.commons) return null
  return input.inspecting ? <Inspector session={session} id={input.inspecting}/> :
    <button className="v-lab-toggle" aria-label="环境施法" title="观察笔记 · V" aria-keyshortcuts="V" onClick={() => input.inspect()}>
      <NotebookPen size={16}/><span>观察笔记</span><kbd className="v-key-tip">V</kbd>
    </button>
}
