import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { cases, duration, measureCascade, rating, type Series } from './cascade'
import { energy } from './matterReading'
import { message } from './ui'

const kpa = (p: number) => (Math.abs(p) < 5 ? 0 : p / 1000).toFixed(2) + ' kPa'

function Section({ series, index, incline }: { series: Series; index: number; incline: number }) {
  const f = series[index]
  const x = (m: number) => 85 + m * 92
  const y = (m: number) => 119 - m * 63
  const t = (i: number) => 348 + 188 * i / duration
  const p = (pa: number) => 127 - Math.max(0, Math.min(6300, pa)) / 60
  const bed = (m: number) => y(-m * incline)
  const cap = Math.min(30, f.lid ? Math.max(0, (f.lid.y - 1.42) * 20) : 0)
  return <svg role="img" aria-label="左侧是融水沿坡接触热金属的剖面，右侧为舱内表压随时间变化" viewBox="0 0 554 171">
    <defs>
      <linearGradient id="vapor-sky" x2="0" y2="1">
        <stop stopColor="#b9edff" stopOpacity=".54"/><stop offset="1" stopColor="#73b8ee" stopOpacity=".04"/>
      </linearGradient>
      <linearGradient id="hot-surface" x2="0" y2="1">
        <stop stopColor="#ffd792"/><stop offset=".2" stopColor="#ed935c"/><stop offset="1" stopColor="#69343a"/>
      </linearGradient>
      <clipPath id="slope-air"><path d={`M21 30H297V${bed(2.3)}L21 ${bed(-.7)}Z`}/></clipPath>
    </defs>
    <g clipPath="url(#slope-air)">
      <rect x="21" y="30" width="276" height="126" fill="#13263c"/>
      <rect x="21" y="30" width="276" height="126" fill="url(#vapor-sky)" opacity={Math.min(1, f.steam * 14)}/>
      <path d={`M${x(.45)} ${bed(.45)} L${x(1.1)} ${bed(1.1) - 12} L${x(1.75)} ${bed(1.75)} V158H${x(.45)}Z`} fill="url(#hot-surface)"/>
      {f.liquid.length === 0 && <rect x={x(f.ice.position.x) - 18} y={y(f.ice.position.y) - 12}
        width="36" height="24" rx="3" fill="#92dcfa" stroke="#d7f3ff"/>}
      {f.liquid.map((cell, i) => <ellipse key={i} cx={x(cell.position.x)} cy={y(cell.position.y) - 1.8}
        rx={Math.max(3, cell.radius * 92)} ry={Math.min(6, 2 + 900 * cell.depth)} fill="#66d8ff" opacity=".75"/>)}
    </g>
    <g stroke="#91a6be" strokeWidth="3" fill="none">
      <path d={`M21 30V${bed(-.7)}L297 ${bed(2.3)}V30`} opacity={f.broken ? .32 : 1}/>
      <path d={f.broken ? 'M21 30H70M248 30H297' : 'M21 30H297'}/>
      {cap < 30 && <path d={`M112 ${29 - cap}h94`} stroke="#ebc486" strokeWidth="5"/>}
    </g>
    <g fill="#c4d4e7" fontSize="12">
      <text x="21" y="17">沿坡剖面</text><text x="297" y="17" textAnchor="end">{f.broken ? '舱盖脱离' : f.steam > 0 ? '蒸汽积聚' : '舱内'}</text>
      <text x="32" y="52" fill="#9fe8ff">水样 {(f.ice.massKg! * 1000).toFixed(0)} g · {f.ice.temperatureC!.toFixed(1)}°C</text>
      <text x="282" y="52" textAnchor="end" fill="#c9f2ff">沸点 {f.boiling.toFixed(1)}°C</text>
      <text x="282" y="71" textAnchor="end" fill="#ffcd91">金属 {Math.round(f.temperature)}°C</text>
      <text x="348" y="17">表压</text><text x="536" y="17" textAnchor="end">{kpa(f.pressure)}</text>
      <path d="M348 26V127H536" stroke="#526983" fill="none"/>
      <path d={`M348 ${p(rating)}h188`} stroke="#ec8986" strokeDasharray="4 4"/>
      <text x="354" y="49" fill="#ffaaaa">额定 5.6 kPa</text>
      <polyline fill="none" stroke="#ffce7e" strokeWidth="2"
        points={series.slice(0, index + 1).map(f => t(f.tick) + ',' + p(f.pressure)).join(' ')}/>
      <circle cx={t(f.tick)} cy={p(f.pressure)} r="3" fill="#ffe3aa"/>
      <text x="348" y="145">0 s</text><text x="536" y="145" textAnchor="end">2.92 s</text>
    </g>
  </svg>
}

export function CascadeLab() {
  const [preset, choose] = useState(0)
  const [index, seek] = useState(duration)
  const [playing, play] = useState(false)
  const [run, set] = useState<{ series?: Series; error?: string }>({})
  const setup = cases[preset]
  useEffect(() => {
    const controller = new AbortController()
    set({})
    seek(duration)
    play(false)
    void measureCascade(setup, controller.signal).then(series => {
      if (!controller.signal.aborted) set({ series })
    }, err => { if (!controller.signal.aborted) set({ error: message(err) }) })
    return () => controller.abort()
  }, [setup])
  useReplay(playing, 1000 / 60, () => seek(i => Math.min(duration, i + 1)))
  useEffect(() => { if (index === duration) play(false) }, [index])
  const series = run.series, frame = series?.[index]
  return <>
    <div className="modal-body lab-spread cascade">
      <section className="lab-controls">
      <LabTitle lab="water">冰化成水，流过一块烧热的金属。蒸汽会把舱盖顶开吗？</LabTitle>
      <div className="payloads" role="group" aria-label="水汽对照">
        {cases.map(({ name }, i) => <button key={name} aria-pressed={preset === i}
          onClick={() => choose(i)}>{name}</button>)}
      </div>
      <p className="lab-hint">{!setup.mana ? '不加热，看看冰块能不能化开。' : setup.valve ? '打开阀门，看看蒸汽能不能及时排出去。'
        : setup.incline < 0 ? '把斜坡掉个头，让融水流向另一边。' : '保持阀门关闭，等融水顺坡流到金属上。'}</p>
      <details><summary>实验条件</summary><p>冰块 250 g，投入 {setup.mana.toLocaleString('zh-CN')} MP。坡度 {setup.incline * 100}%，阀门{setup.valve ? '全开' : '关闭'}。剖面图放大了水层厚度。</p></details>
      </section>
      <section className="lab-result">
      <div className="flight-profile lab-profile" aria-label="水汽实测" aria-busy={!series && !run.error}>
        {series && frame ? <>
          <Finding title={frame.broken ? '舱体破裂' : '舱体完好'} value={'表压 ' + kpa(frame.pressure)}>
            {frame.broken ? '蒸汽来不及排出，压力超过了舱体能承受的上限。'
              : frame.vapor > .000001 ? setup.valve ? '蒸汽正从阀门排出，比较一下关闭阀门时的最高压力。' : '融水受热变成蒸汽，密闭舱里的压力开始上升。'
              : frame.contact > 0 ? '水碰到了热金属，正在吸收热量。'
              : frame.liquid.length ? '冰开始融化，水正沿着斜坡流动。' : '冰块和热金属还没有接触。'}
          </Finding>
          <Section series={series} index={index} incline={setup.incline}/>
          <Measurements>
          <p>第 {index} 步 · {(index / 60).toFixed(2)} s · 峰值 {kpa(frame.peakPa)}</p>
          <div className="flight-stats">
            <span>接触传热<b>{energy(frame.contact)}</b></span>
            <span>累计汽化<b>{(frame.vapor * 1000).toFixed(1)} g</b></span>
            <span>舱内蒸汽<b>{(frame.steam * 1000).toFixed(1)} g</b></span>
            <span>当前表压<b>{kpa(frame.pressure)}</b></span>
          </div>
          </Measurements>
        </> : run.error ?? '正在观察冰块融化…'}
      </div>
      {series && <>
        <ReplaySlider label="水汽实验时间轴" tick={index} end={duration} seek={i => { play(false); seek(i) }}/>
        <div className="cascade-events">
          {['接触', '产汽', '破裂'].map((label, i) => {
            const tick = series.findIndex(f => [f.contact > 0, f.vapor > 1e-6, f.broken][i])
            return <button key={label} disabled={tick < 0} onClick={() => { play(false); seek(tick) }}>
              {label} {tick < 0 ? '—' : '· ' + (tick / 60).toFixed(2) + ' s'}</button>
          })}
        </div>
      </>}
      </section>
    </div>
    <footer>
      <button className="btn" onClick={() => { play(false); seek(0) }}><RotateCcw size={15}/>回到起点</button>
      <button className="btn gold" disabled={!series} onClick={() => {
        if (index === duration) seek(0)
        play(!playing)
      }}>{playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? '暂停' : '播放实测'}</button>
    </footer>
  </>
}
