import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useMemo, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { changeStep, interventions, lastStep, measureReignition, type BurnRun, type BurnSample, type Intervention } from './reignite'
import { message } from './ui'

const oxygen = (v: number) => (v * 100).toFixed(2) + '%'
const pressure = (v: number) => (v / 1000).toFixed(2) + ' kPa'
const seconds = (i: number) => (i / 60).toFixed(2)
type Snapshot = { run: BurnRun; frame: BurnSample }

// Front elevation at the depth of the fire. The window outline projects the
// front wall onto the section, keeping the cells behind the glass visible.
function Section({ run, frame }: Snapshot) {
  return <div className="oxygen-section">
    <svg viewBox="0 0 180 164" role="img" aria-label="火源所在竖直截面的氧气分布，右侧白框为窗">
      <rect x="10" y="6" width="160" height="150" fill="#203141" stroke="#526980" strokeWidth="3"/>
      {run.geometry.map(({ center, half }, i) => {
        if (Math.abs(center.z + 1.2) > half.z) return null
        const ratio = Math.max(0, Math.min(1, (frame.cells[i] - .14) / .07))
        const energy = frame.front[i]
        return <rect key={i} x={90 + 100 * (center.x - half.x)} y={153 - 100 * (center.y + half.y)}
          width={200 * half.x} height={200 * half.y} stroke="#0b192544" strokeWidth=".8"
          fill={energy > 0 ? '#ffc567' : 'hsl(' + (5 + ratio * 166) + ' 50% 36%)'}>
          <title>氧气 {oxygen(frame.cells[i])} · 气相释热 {Math.round(energy)} J</title>
        </rect>
      })}
      <path d="M25 152V31H77V152 M30 90h7" stroke="#142435" strokeWidth="3" fill="none"/>
      <rect x="103" y="41.4" width="52" height="64.8" stroke="#edfaff" strokeWidth="2"
        strokeDasharray={frame.broken ? '5 4' : undefined} fill={frame.sealed ? '#88cefa33' : 'none'}/>
      {frame.sealed ? <path d="M129 42v64 M103 74h52" stroke="#edfaff"/> :
        <path d="M143 61L118 86m0-13v13h13" fill="none" stroke="white" strokeWidth="2.5"/>}
      <g transform={'translate(' + (90 + frame.x * 100) + ' ' + (153 - frame.y * 100) + ')'}>
        <circle r="16" fill="#101927" stroke={frame.burning ? '#ffc469' : '#ecb29a'} strokeWidth="2"/>
        {frame.burning ? <path fill="#ffae4a" d="M0-11C3-5-5-4-5 0L-8-3C-11 7-5 10 0 10S14 2 0-11"/> :
          <path d="M-7 6H7M-4 1Q-7-2-4-6M3 1Q0-2 3-6" fill="none" stroke="#ecb29a" strokeWidth="2"/>}
      </g>
    </svg>
    <div>14% <i/> 21% 氧</div>
  </div>
}

const chartX = (tick: number) => 4 + 302 * tick / lastStep
function History({ run, frame, field }: Snapshot & { field: 'oxygen' | 'gaugePa' }) {
  const gas = field === 'oxygen'
  const scale = gas ? .21 : Math.ceil(run.peakPa / 10000) * 10000 || 10000
  const floor = gas ? .14 : 0
  const y = (v: number) => 50 - 45 * Math.max(0, Math.min(1,(v - floor) / (scale - floor)))
  const points = useMemo(() => run.frames
    .filter(f => f.tick % 5 === 0 || Math.abs(f.tick - changeStep) <= 45 || f.tick === run.extinguished)
    .map(f => chartX(f.tick).toFixed(2) + ',' + y(f[field]).toFixed(2)).join(' '), [run, field])
  const x = chartX(frame.tick)
  const color = gas ? '#75e7d6' : '#f8c180'
  return <div>
    <div className="flight-caption">
      <span>{gas ? '火源氧浓度' : '火源表压'}</span>
      <b style={{ color }}>{gas ? oxygen(frame.oxygen) : pressure(frame.gaugePa)}</b>
    </div>
    <svg viewBox="0 0 310 56" aria-hidden="true">
      <path d="M4 5H306M4 27.5H306M4 50H306" stroke="#2b3c4f" fill="none"/>
      {run.opened >= 0 && <rect x={chartX(run.opened)} width={306 - chartX(run.opened)} y="5" height="45" fill="#7bdfff13"/>}
      {run.flash >= 0 && <path d={'M'+chartX(run.flash)+' 4v46'} stroke="#ff9355" strokeWidth="1.4"/>}
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round"/>
      <path d={'M' + x + ' 0V55'} stroke="#edfaff99"/>
      <circle cx={x} cy={y(frame[field])} r="3.4" fill={color} stroke="#142531"/>
    </svg>
  </div>
}

// Expand the secondary pressure pulse on its own linear scale without
// downsampling. The oxygen curve above retains the full time axis.
function Pulse({run, frame}: Snapshot) {
  const start = run.flash - 5
  const samples = run.frames.slice(start,start+61)
  const min = Math.min(...samples.map(f=>f.gaugePa))
  const range = Math.max(1,...samples.map(f=>f.gaugePa-min))
  const points = samples.map((f,i)=> (i*5+4)+','+(50-45*(f.gaugePa-min)/range)).join(' ')
  return <>
    <div>
      <div className="flight-caption"><span>爆燃前后 1 秒 · 表压</span><b style={{color:'#f8c180'}}>{pressure(frame.gaugePa)}</b></div>
      <svg viewBox="0 0 310 56" role="img" aria-label="爆燃压力局部曲线，白线为当前物理步">
        <path d="M4 5H304M4 27.5H304M4 50H304" stroke="#35475c"/>
        <polyline points={points} stroke="#f29551" fill="none" strokeWidth="1.8"/>
        <path d={'M'+(4+5*(frame.tick-start))+' 0v55'} stroke="#fff"/>
      </svg>
    </div>
    <div className="flight-caption"><span>{seconds(start)} s</span><span>压升 {pressure(run.pulsePa)}</span><span>{seconds(start+60)} s</span></div>
  </>
}

function Readout({ run, frame }: Snapshot) {
  const hasReignited = run.reignited >= 0 && frame.tick >= run.reignited
  const phase = !frame.tick ? '预热' : !frame.burning ? '缺氧熄灭' : hasReignited ? '已复燃' : '燃烧中'
  const explanation = frame.releaseJ > 0 ? '黄光标出了正在燃烧的烟气。木箱和周围的气体可以先后着火。'
    : frame.burning ? hasReignited ? '新鲜空气从窗口涌入，尚热的木料又烧了起来。' : '木料在燃烧，周围空气中的氧气逐渐减少。'
    : frame.sealed ? '明火虽然熄了，热木料仍可能放出可燃烟气。'
    : frame.temperatureC < 200 ? '木箱冷了下来。空气从窗边流入，烟气也在散去。' : '空气正在流入。留意烟气和木箱各自在什么时候着火。'
  return <>
    <Finding title={<>{frame.sealed ? '密闭' : frame.broken ? '窗已破损' : '窗已开启'} · {phase}</>}
      value={seconds(frame.tick) + ' s'}>{!frame.tick ? '先把木箱加热。白框标出了窗户的位置。' : explanation}</Finding>
    <div className="burn-plots">
      <Section run={run} frame={frame}/>
      <div className="burn-history">
        <History run={run} frame={frame} field="oxygen"/>
        {run.flash >= 0 && frame.tick >= run.flash-5 && frame.tick <= run.flash+55 ?
          <Pulse run={run} frame={frame}/> : <>
            <History run={run} frame={frame} field="gaugePa"/>
            <div className="flight-caption"><span>0 s</span><span>峰值 {pressure(run.peakPa)}</span><span>{seconds(lastStep)} s</span></div>
          </>}
      </div>
    </div>
    <Measurements>
    <div>第 {frame.tick} 步</div>
    <div className="flight-caption">
      <span>木箱 {frame.temperatureC.toFixed(0)} °C · 燃料余量 {(frame.fuel * 100).toFixed(1)}%</span>
      <span>白框为窗 · 亮黄为气相燃烧区</span>
    </div>
    <div className="burn-ledger">
      <span>烟尘 <b>{(frame.smokeKg*1000).toFixed(1)} g</b></span>
      <span>未燃余能 <b>{Math.round(frame.gasFuelJ/1000)} kJ</b></span>
      <span>气相累计释热 <b>{(frame.burnedJ/1000).toFixed(1)} kJ</b></span>
    </div>
    </Measurements>
  </>
}

export function ReigniteLab() {
  const [mode, choose] = useState<Intervention>('break')
  const [cache, store] = useState<Partial<Record<Intervention, BurnRun>>>({})
  const [error, fail] = useState('')
  const [progress, report] = useState(0)
  const [tick, seek] = useState<number | null>(null)
  const [playing, play] = useState(false)
  const run = cache[mode]
  const index = tick ?? changeStep
  useEffect(() => {
    if (run) return
    const controller = new AbortController()
    void measureReignition(mode, controller.signal, report).then(result => {
      if (controller.signal.aborted) return
      seek(previous => previous ?? (result.reignited < 0 ? changeStep : result.reignited))
      store(old => ({ ...old, [mode]: result }))
    }, err => { if (!controller.signal.aborted) fail(message(err)) })
    return () => controller.abort()
  }, [run, mode])
  useReplay(playing, 1000 / 60, () => seek(i => Math.min(lastStep, (i ?? 0) + 1)))
  useEffect(() => { if (index === lastStep) play(false) }, [index])
  const jump = (i: number) => { play(false); seek(i) }
  return <>
    <div className="modal-body lab-spread reignite">
      <section className="lab-controls">
      <LabTitle lab="reignite">木箱上的火已经熄了，现在能开窗吗？</LabTitle>
      <div className="payloads" role="group" aria-label="通风方式">
        {(Object.keys(interventions) as Intervention[]).map(key => <button key={key}
          aria-pressed={mode === key} onClick={() => {
            if (mode !== key) { play(false); report(0); fail(''); choose(key) }
          }}>{interventions[key]}</button>)}
      </div>
      <p className="lab-hint">{mode === 'cool' ? '先把木箱的热量移给旁边的石头，再开窗。'
        : mode === 'closed' ? '保持门窗紧闭，看看木箱能烧多久。'
        : '等火熄灭后' + (mode === 'break' ? '打破窗户' : '打开窗户') + '。试着在同一时刻切换通风方式。'}</p>
      <details><summary>实验条件</summary><p>木箱预热 520 kJ，试屋耐压 5 MPa。降温时向石块转移两次热量。</p></details>
      </section>
      <section className="lab-result">
      <div className="flight-profile" aria-label="复燃实测" aria-busy={!run && !error}>
        {run ? <Readout run={run} frame={run.frames[index]}/> : error || <div role="status">
          正在模拟通风与燃烧…
          <progress value={progress} max={lastStep}/>
        </div>}
      </div>
      {run && <>
        <ReplaySlider label="复燃实验时间轴" tick={index} end={lastStep} seek={jump}/>
        <div className="cascade-events">
          {(['熄灭', '开口', '爆燃', '复燃']).map((label, i) => {
            const step = [run.extinguished, run.opened, run.flash, run.reignited][i]
            return <button key={label} disabled={step < 0} aria-current={index === step ? 'step' : undefined}
              onClick={() => jump(step)}>{label} {step < 0 ? '—' : '· ' + seconds(step) + ' s'}</button>
          })}
        </div>
        <Measurements title="比较起火时机"><p className="burn-outcome">{run.opened < 0 ? '保持密闭，热木料继续释放可燃烟气。' : mode === 'cool'
          ? <>开窗前已转移 {Math.round(run.transferJ/1000)} kJ。</>
          : <>第 {run.opened} 步{mode === 'break' ? '用 200 MP 破窗' : '开窗'}。</>}
          {run.flash >= 0 ? <>补氧 {seconds(run.flash-run.opened)} 秒后烟气爆燃，表压回升 {pressure(run.pulsePa)}。</> : '观察期内无爆燃。'}
          {run.reignited < 0 ? '木料未复燃。' : <>木料在第 {run.reignited} 步复燃。</>}
        </p></Measurements>
      </>}
      </section>
    </div>
    <footer>
      <button className="btn" disabled={!run} onClick={() => jump(0)}><RotateCcw size={15}/>回到起点</button>
      <button className="btn gold" disabled={!run} onClick={() => {
        if (index === lastStep) seek(0)
        play(!playing)
      }}>{playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? '暂停' : '播放实测'}</button>
    </footer>
  </>
}
