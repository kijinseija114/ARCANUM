import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { FlaskConical, Pause, Play } from 'lucide-react'
import { initialAmber, measureAmber, observation, preheat, type AmberRun } from './amber'
import { message } from './ui'
import { OilLab } from './OilLab'
import './amber.css'

const guidance = {
  pressure: '压升超限。给油盘少加一点热，起初就不会有那么多油蒸气。',
  high: '释热过量。降低油温，减少蒸发。',
  low: '释热不足。提高油盘供热，观察更多蒸气溢出。',
  cold: '未起火。先看油蒸气够不够，再试着给空气升温。',
  passed: '调校通过。试着用更少的法力达标。',
}
const grams = (v: number) => (1000 * v).toFixed(2) + ' g'
const kPa = (v: number) => (v / 1000).toFixed(2) + ' kPa'
const kJ = (v: number) => (v / 1000).toFixed(1) + ' kJ'
type Sample = { run: AmberRun; index: number }

function Section({ run, index }: Sample) {
  const f = run.frames[index]
  return <div className="amber-section">
    <svg viewBox="0 0 168 160" role="img" aria-label="油盘上方蒸气浓度剖面，金色标出正在燃烧的空气单元">
      <rect x="5" y="5" width="158" height="146" fill="#233144" stroke="#546883" strokeWidth="3"/>
      {run.geometry.map(({ center: c, half: h }, i) => {
        if (Math.abs(c.z + 1.2) > h.z + 1e-7) return null
        const d = Math.min(1, f.concentrations[i] / .02)
        return <rect key={i} x={84 + 100 * (c.x - h.x)} y={150 - 100 * (c.y + h.y)}
          width={200 * h.x} height={200 * h.y} stroke="#08182688" strokeWidth=".8"
          fill={f.flames[i] ? '#ffb441' : 'hsl(' + (218 - d*48) + ' 60% ' + (14 + 50*d) + '%)'}>
          <title>蒸气 {(1000 * f.concentrations[i]).toFixed(2)} g/m³{f.flames[i] ? ' · 释热' : ''}</title>
        </rect>
      })}
      <path d="M60 143v9h48v-9" fill="none" stroke="#a3b2c9" strokeWidth="2"/>
      <rect x={84 - 100 * f.radius} y="147" width={200 * f.radius} height="4" fill="#ff8e3d"/>
      <circle cx="84" cy="141" r="3.5" stroke="white" fill="#112030"/>
    </svg>
    <div>0 <i/> 20 g/m³</div>
  </div>
}

const x = (t: number) => 4 + t * 302 / observation
function Chart({ run, index, pressure }: Sample & { pressure?: boolean }) {
  const key = pressure ? 'gauge' : 'energyJ'
  const max = pressure ? Math.max(64000, run.frames[run.peak].gauge) : Math.max(330000, run.heat)
  const y = (value: number) => 53 - 48 * value / max
  const line = useMemo(() => run.frames.map(f => x(f.tick).toFixed(1) + ',' +
    (53 - 48 * f[key] / max).toFixed(1)).join(' '), [run, key, max])
  const value = run.frames[index][key]
  const color = pressure ? '#75e7d6' : '#ffc580'
  return <div>
    <div className="flight-caption"><span>{pressure ? '油盘上方表压' : '气相累计释热'}</span>
      <b style={{color}}>{pressure ? kPa(value) : kJ(value)}</b></div>
    <svg viewBox="0 0 310 58" aria-hidden="true">
      <path d="M4 5H306M4 29H306M4 53H306" stroke="#30425a"/>
      {pressure ? <path d={'M4 '+y(48000)+'H306'} stroke="#ff857a" strokeDasharray="4 4"/> :
        <rect x="4" width="302" y={y(270000)} height={y(200000) - y(270000)} fill="#49cf9b44"/>}
      <polyline points={line} stroke={color} strokeWidth="1.8" fill="none" strokeLinejoin="round"/>
      <path d={'M'+x(index)+' 2V56'} stroke="#ffffffbb"/>
      <circle cx={x(index)} cy={y(value)} r="3" fill={color}/>
    </svg>
  </div>
}

function Readout({ run, index }: Sample) {
  const f = run.frames[index]
  return <>
    <div className="burn-plots">
      <Section run={run} index={index}/>
      <div className="burn-history">
        <Chart run={run} index={index} pressure/>
        <Chart run={run} index={index}/>
        <div className="flight-caption"><span>0 s</span><span>红线为上限 · 绿带为目标</span><span>6 s</span></div>
      </div>
    </div>
    <Measurements><p>第 {index} 步 · 油温 {f.temperatureC.toFixed(1)} °C · 氧 {(100*f.oxygen).toFixed(1)}%</p>
    <div className="flight-caption"><span>白点蒸气 {(1000*f.vapor).toFixed(2)} g/m³</span><span>金色为燃烧区</span></div>
    <div className="burn-ledger">
      <span>液态 <b>{grams(f.kg)}</b></span><span>全室蒸气 <b>{grams(f.vaporKg)}</b></span>
      <span>已燃 <b>{grams(f.burnedKg)}</b></span>
    </div></Measurements>
  </>
}

export function AmberLab() {
  const [film, choose] = useState(false)
  const selector = <div role="group" aria-label="琥珀油实验" className="payloads">
      <button aria-pressed={!film} onClick={() => choose(false)}>浅盘燃烧</button>
      <button aria-pressed={film} onClick={() => choose(true)}>油水分层</button>
    </div>
  return film ? <OilLab selector={selector}/> : <TrayLab selector={selector}/>
}

function TrayLab({ selector }: { selector: ReactNode }) {
  const [draft, edit] = useState(initialAmber)
  const [plan, test] = useState(initialAmber)
  const [run, show] = useState<AmberRun>()
  const [index, seek] = useState(0)
  const [playing, play] = useState(false)
  const [error, fail] = useState('')
  const [previous, compare] = useState('')
  const dirty = draft.oil !== plan.oil || draft.air !== plan.air
  const frame = run?.frames[index]
  const burning = frame?.flames.some(Boolean)
  const phase = burning ? '油蒸气正在燃烧' : frame?.burnedKg ? '火焰已熄灭' : frame?.vaporKg ? '油蒸气在扩散' : '油盘上方还没有蒸气'
  useEffect(() => {
    const controller = new AbortController()
    show(undefined)
    fail('')
    void measureAmber(plan, controller.signal).then(result => {
      if (controller.signal.aborted) return
      seek(result.first < 0 ? preheat : result.first)
      show(result)
    }, e => { if (!controller.signal.aborted) fail(message(e)) })
    return () => controller.abort()
  }, [plan])
  useReplay(playing, 1000 / 60, () => seek(i => Math.min(observation, i + 1)))
  useEffect(() => { if (index === observation) play(false) }, [index])
  const jump = (tick: number) => { play(false); seek(tick) }
  const report = (r: AmberRun) => kJ(r.heat) + ' · 峰值 ' + kPa(r.frames[r.peak].gauge) + ' · ' + r.mana + ' MP'
  return <>
    <div className="modal-body lab-spread amber">
      <section className="lab-controls">
      <LabTitle lab="amber">先给油加热，再加热上方的空气。是什么在燃烧？</LabTitle>
      {selector}
      <p className="lab-hint">让 100 克油产生的蒸气在 6 秒内放出 200 至 270 千焦热量，表压别超过 48 千帕。</p>
      <div className="flight-inputs">
        {(['oil', 'air'] as const).map(key => <label key={key}>
          {key === 'oil' ? '油盘供热' : '空气供热'}<output>{draft[key]} MP</output>
          <input type="range" min={0} max={key === 'oil' ? 2500 : 6000} step={key === 'oil' ? 50 : 100}
            aria-label={key === 'oil' ? '油盘供热' : '空气供热'} aria-valuetext={draft[key] + ' 点法力'} value={draft[key]}
            onChange={event => edit({ ...draft, [key]:event.target.valueAsNumber })}/>
        </label>)}
      </div>
      </section>
      <section className="lab-result">
      <div className="flight-profile" aria-label="琥珀油实测" aria-busy={!run && !error}>
        {run ? <>
          <Finding title={dirty ? '参数已改' : phase} value={(index / 60).toFixed(2) + ' s'}>
            {dirty ? '图里是上次加热的结果。再加热一次，看看发生了什么。' : burning ? '金色标出着火的地方。火焰在油面上方，那里有油蒸气和氧气。'
              : '白点是加热空气的位置。拖动时间轴，观察油蒸气什么时候飘到这里。'}
          </Finding>
          <Readout run={run} index={index}/>
          <ReplaySlider label="琥珀油实验时间轴" tick={index} end={observation} seek={jump}/>
          <div className="cascade-events">
            {['预热', '起火', '峰压', '结束'].map((name, i) => {
              const t = [preheat, run.first, run.peak, observation][i]
              return <button key={name} disabled={t < 0} aria-current={index === t ? 'step' : undefined}
                onClick={() => jump(t)}>{name} {t < 0 ? '—' : (t / 60).toFixed(2) + ' s'}</button>
            })}
          </div>
          <div className="amber-result" role="status" data-ok={run.outcome === 'passed'}>
            <div className="lab-verdict">{dirty ? '上次结果' : '最终结果'}　{guidance[run.outcome]}</div>
            <div>{report(run)}</div>
            {previous && <small>上次 {previous}</small>}
          </div>
        </> : error || <div role="status">正在计算蒸发、扩散和燃烧…</div>}
      </div>
      {run && <details>
        <summary>查看本次法术和实验设置</summary>
        <p>油盘初温 20°C，试验屋额定耐压 5 MPa。首步加热油盘，等 40 步后在盘上方 9 cm 处测量蒸气并加热空气。任一项设为 0 可关闭对应供热。白点表示测量位置，金色是燃烧区。</p>
        <pre>{run.source}</pre>
      </details>}
      </section>
    </div>
    <footer>
      <button className="btn" disabled={!run} onClick={() => { if (index === observation) seek(0); play(!playing) }}>
        {playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? '暂停' : '回放实测'}</button>
      <button className="btn gold" disabled={!run && !error} onClick={() => {
        if (run) compare(report(run))
        play(false)
        test({ ...draft })
      }}><FlaskConical size={15}/>编译并加热</button>
    </footer>
  </>
}
