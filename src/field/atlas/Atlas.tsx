import { Fragment, memo, useState } from 'react'
import {
  Castle, Church, Compass, Flag, Footprints, House, Landmark, LockKeyhole, MapPin, Navigation,
  MountainSnow, Pickaxe, Sparkles, Sun, Trees, Trophy, Wheat,
} from 'lucide-react'
import { chapters, freeIndex, serial } from '../journey'
import { GLIMMER } from '../objectives/glimmer'
import type { MenuProps } from '../Panels'
import { Chart } from './Chart'
import { exits, regionIds, regions, roads, route, type RegionId } from './routes'
import './atlas.css'

const Landscape = memo(Chart)
const symbols = {
  village: House, meadow: Trees, desert: Sun, snow: MountainSnow, academy: Landmark,
  sanctum: Church, capital: Castle, farm: Wheat, mine: Pickaxe,
}

function Routes({ from, target, explored }: { from: RegionId; target: RegionId; explored: readonly RegionId[] }) {
  const path = [from, ...route(from, target).map(e => e.to)]
  return <svg aria-hidden="true" viewBox="0 0 900 600" className="atlas-routes">
    {roads.map(([[a], [b]], i) => {
      const start = regions[a], end = regions[b], bend = (i % 2 ? 1 : -1) * .14
      const dx = end.x - start.x, dy = end.y - start.y
      const d = 'M' + start.x + ',' + start.y + 'c' + [dx*.4-bend*dy, dy*.4+bend*dx,
        dx*.67+bend*dy, dy*.69-bend*dx, dx, dy].join(' ')
      const active = path.includes(a) && path.includes(b) && Math.abs(path.indexOf(a) - path.indexOf(b)) === 1
      const open = explored.includes(a) && explored.includes(b)
      return <g key={a + b} fill="none" strokeLinecap="round">
        <path d={d} stroke="#312231" strokeWidth={active ? 7 : 4} opacity={active ? .88 : .57}/>
        <path d={d} stroke={active ? '#ffe895' : open ? '#caffef' : '#fff2c6'} strokeWidth={active ? 4 : 2.5}
          strokeDasharray={open && !active ? undefined : '5 7'}/>
      </g>
    })}
  </svg>
}

export function Atlas({ info, session }: MenuProps) {
  const { region, explored, destination } = info
  const [target, setTarget] = useState(destination ?? region)
  const path = route(region, target)
  const selected = regions[target], Mark = symbols[target]
  const current = region === target
  const walking = !explored.includes(target)
  const stop = destination === target
  const close = () => session.input.open()
  return <div className="atlas-body">
    <div className="atlas-main">
      <div className="atlas-chart" role="group" aria-label="区域与传送点">
        <Landscape/>
        <Routes from={region} target={target} explored={explored}/>
        {regionIds.map(id => {
          const { x, y, name, type } = regions[id]
          const here = id === region, locked = !explored.includes(id)
          const Icon = here ? Navigation : locked ? LockKeyhole : symbols[id]
          const action = here ? '当前位置' : locked ? '未探索，查看路线' : '传送至'
          return <button key={id} className="atlas-site" style={{ left: x/9+'%', top: y/6+'%' }}
            data-region={id} data-state={here ? 'here' : locked ? 'locked' : 'open'} data-selected={target === id}
            aria-current={here ? 'location' : undefined} aria-label={action + ' · ' + name}
            title={name + ' · ' + type + ' · ' + action}
            onClick={() => {
              if (here || locked) setTarget(id)
              else void session.teleport(id)
            }}>
            <i><Icon size={17} strokeWidth={2.2} fill={here ? 'currentColor' : 'none'}/></i><b>{name}</b>
          </button>
        })}
      </div>
      <div className="atlas-legend">
        <span><Navigation size={14}/>所在位置</span><span><Sparkles size={14}/>点击传送</span><span><LockKeyhole size={13}/>查看路线</span>
      </div>
    </div>
    <div className="atlas-aside">
      <section aria-live="polite" className="atlas-place">
        <span><Mark size={15}/>{selected.type}<b>{current ? '所在地' : '未探索'}</b></span>
        <h3>{selected.name}</h3>
        <p>{selected.detail}</p>
        {walking && <p className="atlas-itinerary">{regions[region].name}
          {path.map(e => <span key={e.to}> → {regions[e.to].name}</span>)}</p>}
        <button className="atlas-action" onClick={() => walking ? session.guide(stop ? undefined : target) : close()}>
          {walking ? <><Footprints size={17}/>{stop ? '停止引路' : info.room ? '出门并引路' : '标记路线 · 向' + path[0].direction + '出发'}</>
            : <><Compass size={17}/>继续探索</>}
        </button>
        {info.city && <button className="atlas-city" onClick={()=>session.input.open('city')}><Castle size={15}/>皇城坊图 · 查找建筑</button>}
      </section>
      <section className="atlas-lanes" aria-label="本地出口">
        <h4>从{regions[region].name}出发</h4>
        {info.city && <button onClick={()=>session.input.open('city')}><strong>N</strong>皇城坊图<span>查找建筑</span></button>}
        {exits(region).map(e => {
          const locked = !explored.includes(e.to)
          return <button key={e.to} data-track={path[0]?.to === e.to}
            onClick={() => locked ? setTarget(e.to) : void session.teleport(e.to)}>
            <strong>{e.direction}</strong>{regions[e.to].name}
            <span>{locked ? '步行' : '传送'}</span>
          </button>
        })}
      </section>
      <section className="atlas-chapters">
        <button onClick={() => session.input.open('journey')}><Flag size={15}/>星栖村关卡<span>全部 ›</span></button>
        <div>{chapters.map(({ id, title }, i) => {
          const passed = info.marks[i]
          return <Fragment key={id}><button title={'进入' + title} data-active={i === info.chapter && region === 'village' && !info.challenge.variantId}
            onClick={() => void session.travel(i)}>
            {passed ? <><Trophy size={14}/><span className="atlas-passed">已完成</span></>
              : i === freeIndex ? <MapPin size={14}/> : <em>{serial(i+1)}</em>}
            {title}
          </button>
          {id === GLIMMER.chapterId && <button title="进入微光委托" data-active={!!info.progress.glimmer}
            onClick={() => void session.travel(i, undefined, GLIMMER)}><Sparkles size={14}/>微光委托</button>}
          </Fragment>
        })}</div>
      </section>
    </div>
  </div>
}
