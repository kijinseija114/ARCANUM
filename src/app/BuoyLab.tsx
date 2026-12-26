import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useState } from 'react'
import { ArrowDownToLine, Pause, Play } from 'lucide-react'
import { band, measureBuoy, standard, tank, type BuoyFrame, type Trial, type Trim } from './buoy'
import { message } from './ui'
import './buoy.css'

const advice = {
  bottom: '触底。减轻浮标、降低下压冲量，或启用入水缓冲。',
  light: '排水偏少。增加配重，让浮标多浸入一些。',
  heavy: '排水偏多。减轻配重，试着让浮标上浮。',
  surge: '排水峰值超限。试试减小下压冲量，或启用入水缓冲。',
  unstable: '上下振荡过大。减小冲量或启用入水缓冲。',
  passed: '校准通过。切换入水缓冲，比较两次的排水峰值与耗魔。',
}

function waterColor(c: number) {
  const f = Math.min(1, Math.max(0, (c - 12) / 16))
  return 'rgb(' + (36 + 219 * f) + ' ' + (153 + 31 * f) + ' ' + (255 - 149 * f) + ')'
}

function Tank({ frame, weight }: { frame: BuoyFrame; weight: number }) {
  const x = (m: number) => 92 + m * 410
  const y = (m: number) => 194 - m * 410
  const arrow = (force: number, up: boolean) => {
    const v = (up ? -1 : 1) * force * 5
    const offset = up ? -5 : 5
    const d = 4 * Math.sign(v)
    return force > .05 && <path d={'M' + offset + ' 0v' + v + 'm-3 ' + -d + 'l3 ' + d + 'l3 ' + -d}
      fill="none" stroke={up ? '#7ffae4' : '#ffc777'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
  }
  return <svg className="buoy-tank" viewBox="0 0 172 224" role="img" aria-label="水槽侧视投影，水团按温度着色，浮标上显示浮力和重力">
    <rect x={x(-tank.half)} y={y(tank.height)} width={820 * tank.half} height={410 * tank.height} fill="#101f30"/>
    {[0, 10, 20, 30].map(cm => <g key={cm}>
      <text x="31" y={y(cm / 100) + 4} textAnchor="end" fill="#aec0ce" fontSize="12">{cm}</text>
      <path d={'M36 ' + y(cm / 100) + 'h108'} stroke="#3a5369" strokeDasharray="4 4"/>
    </g>)}
    <text x="31" y="37" textAnchor="end" fill="#aec0ce" fontSize="11">cm</text>
    {frame.water.map((p, i) => <ellipse key={i} cx={x(p.position.x)} cy={y(p.position.y)}
      rx={410 * p.radius} ry={205 * p.depth} fill={waterColor(p.temperatureC)} fillOpacity=".48" stroke="#cee7f833" strokeWidth=".6">
      <title>{p.temperatureC.toFixed(2)} °C</title>
    </ellipse>)}
    <path d={'M' + x(-tank.half) + ' ' + y(tank.height) + 'V194H' + x(tank.half) + 'V' + y(tank.height)}
      fill="none" stroke="#8faec8" strokeWidth="3"/>
    <g transform={'translate(' + x(frame.x) + ' ' + y(frame.y) + ')'}>
      <circle r={tank.radius * 410} fill="#182d44" stroke="#edd09b" strokeWidth="2"/>
      <path d="M-19 0H19M-14-9Q-12-14-6-16" stroke="#d4dde688" fill="none" strokeWidth="2"/>
      {arrow(frame.buoyancy, true)}
      {arrow(weight, false)}
    </g>
    <text x="92" y="219" textAnchor="middle" fontSize="11.5" fill="#b9cfde">22 cm · 水槽侧视</text>
  </svg>
}

function History({ result, index }: { result: Trial; index: number }) {
  const f = result.frames[index]
  const x = (t: number) => 5 + 300 * t / tank.duration
  const y = (ml: number) => 80 - ml * .19
  return <>
    <div className="flight-caption"><strong>排水 {f.volume.toFixed(1)} mL</strong>
      <span>{(f.tick / 60).toFixed(2)} s</span></div>
    <svg viewBox="0 0 310 96" role="img" aria-label="排水量随时间变化，绿色区间为校准目标">
      <rect x="5" width="300" y={y(band.upper)} height={y(band.lower) - y(band.upper)} fill="#7af8c227" stroke="#78dba955"/>
      <path d={'M5 ' + y(band.peak) + 'H305'} stroke="#ff856d" strokeDasharray="4 4"/>
      <path d="M5 80H305M5 4H305" stroke="#49667b"/>
      <polyline points={result.frames.map(p => x(p.tick) + ',' + y(p.volume)).join(' ')}
        stroke="#73bff8" fill="none" strokeWidth="1.8" strokeLinejoin="round"/>
      <path d={'M' + x(index) + ' 4V80'} stroke="#ffe4aa88"/>
      <circle cx={x(index)} cy={y(f.volume)} r="3.5" fill="#f4c882"/>
      <g fill="#a3b8cf" fontSize="11.5">
        <text x="5" y="94">0 s</text>
        <text x="154" y="94" textAnchor="middle">排水峰值 {result.frames[result.peak].volume.toFixed(0)} mL</text>
        <text x="305" y="94" textAnchor="end">{tank.duration / 60} s</text>
      </g>
    </svg>
    <div className="flight-caption buoy-forces">
      <span>↑ 浮力 {f.buoyancy.toFixed(2)} N</span>
      <span>↓ 重力 {(result.trim.grams * .00981).toFixed(2)} N</span>
    </div>
  </>
}

function Outcome({ result, index }: { result: Trial; index: number }) {
  const f = result.frames[index]
  return <Measurements>
    <p>第 {f.tick} 步 · 竖速 {f.speed.toFixed(2)} m/s · 球心 {(100 * f.y).toFixed(1)} cm</p>
    <div className="buoy-heat"><i/>水团 {f.coolest.toFixed(1)} 至 {f.warmest.toFixed(1)} °C</div>
    <p>末段平均排水 {result.mean.toFixed(1)} mL · 竖速均方根 {result.speed.toFixed(2)} m/s · {result.mana} MP</p>
  </Measurements>
}

export function BuoyLab() {
  const [draft, edit] = useState<Trim>(standard)
  const [setup, cast] = useState<Trim>(standard)
  const [result, setResult] = useState<Trial>()
  const [error, fail] = useState('')
  const [progress, report] = useState(0)
  const [index, seek] = useState(0)
  const [playing, play] = useState(false)
  const [previous, compare] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    report(0)
    fail('')
    play(false)
    void measureBuoy(setup, controller.signal, report).then(trial => {
      if (controller.signal.aborted) return
      setResult(trial)
      seek(trial.peak)
    }, err => { if (!controller.signal.aborted) fail(message(err)) })
    return () => controller.abort()
  }, [setup])
  useReplay(playing, 1000 / 30, () => seek(i => Math.min(tank.duration, i + 1)))
  useEffect(() => { if (index === tank.duration) play(false) }, [index])
  const pending = !result && !error
  const dirty = draft.grams !== setup.grams || draft.impulse !== setup.impulse || draft.brake !== setup.brake
  const frame = result?.frames[index]
  const motion = !frame || !result ? '' : index === result.bottom ? '浮标碰到了槽底'
    : index === result.brake ? '入水缓冲生效' : index === result.contact ? '浮标刚碰到水面'
    : index === result.peak ? '排水量最大' : frame.speed > .04 ? '浮标向上浮' : frame.speed < -.04 ? '浮标向下沉' : '浮标几乎静止'
  const jump = (i: number) => { play(false); seek(i) }
  function drop() {
    if (result) {
      const { grams, impulse, brake } = result.trim
      compare('上次 ' + grams + ' g · ' + impulse.toFixed(2) + ' N·s · ' + (brake ? '缓冲' : '自由入水') +
        ' · 峰值 ' + result.frames[result.peak].volume.toFixed(1) + ' mL · ' + result.mana + ' MP')
    }
    cast({ ...draft })
  }
  return <>
    <div className="modal-body lab-spread buoy">
      <section className="lab-controls">
      <LabTitle lab="buoy">让浮标稳稳地浮在水面。太重会触底，太轻又压不进水里。</LabTitle>
      <details><summary>校准标准</summary>
      <p className="lab-hint">调节直径 9 cm 的浮标，全程不触底，排水峰值不超过 {band.peak} mL。末 {band.seconds} 秒平均排水应为
        {' '}{band.lower}–{band.upper} mL，竖速均方根不超过 {band.speed} m/s。排水超过 10 mL 且有浮力时，缓冲会抵消 90% 的下行动量。</p></details>
      <div className="flight-inputs">
        <label>浮标总质量<output>{draft.grams} g</output>
          <input aria-label="浮标总质量" aria-valuetext={draft.grams + ' 克'} type="range" min={80} max={600} step={10} value={draft.grams}
            onChange={e => edit({ ...draft, grams: e.target.valueAsNumber })}/>
        </label>
        <label>下压力度<output>{draft.impulse.toFixed(2)} N·s</output>
          <input aria-label="下压力度（下压冲量）" aria-valuetext={draft.impulse.toFixed(2) + ' 牛秒'} type="range" min={0} max={.4} step={.02} value={draft.impulse}
            onChange={e => edit({ ...draft, impulse: e.target.valueAsNumber })}/>
        </label>
      </div>
      <label className="vent-control"><input type="checkbox" checked={draft.brake}
        onChange={e => edit({ ...draft, brake: e.target.checked })}/>入水缓冲<span>让浮标入水时慢下来</span></label>
      </section>
      <section className="lab-result">
      <div className="flight-profile" aria-label="浮标实测" aria-busy={pending}>
        {result ? <>
          <Finding title={dirty ? '参数已改' : motion} value={(index / 60).toFixed(2) + ' s'}>
            {result.trim.grams} g · {result.trim.brake ? '缓冲开启' : '自由入水'}。
            {dirty ? '这里是上次的结果，重新投放后才会改变。' :
              index === result.peak ? '看看排水量能否回到图中绿色的范围。' : '浸入水中的部分越大，受到的浮力越大。'}
          </Finding>
          <div className="buoy-plots">
            <Tank frame={result.frames[index]} weight={result.trim.grams * .00981}/>
            <div><History result={result} index={index}/></div>
          </div>
          <ReplaySlider label="浮标实验时间轴" tick={index} end={tank.duration} seek={jump}/>
          <div className="cascade-events">
            {['入水', '缓冲', '峰值', '触底', '结束'].map((label, i) => {
              const t = [result.contact, result.brake, result.peak, result.bottom, tank.duration][i]
              return <button key={label} disabled={t < 0} aria-current={index === t ? 'step' : undefined}
                onClick={() => jump(t)}>{label} {t < 0 ? '—' : (t / 60).toFixed(2) + ' s'}</button>
            })}
          </div>
          <div className="lab-verdict">{dirty ? '上次结果' : '最终结果'}　{advice[result.outcome]}</div>
          <Outcome result={result} index={index}/>
          {previous && <div className="buoy-previous">{previous}</div>}
        </> : error || <div role="status">正在投放浮标…<progress value={progress} max="1"/></div>}
      </div>
      {result && <details>
        <summary>查看本次法术与水槽设置</summary>
        <p>下压冲量 {result.trim.impulse.toFixed(2)} N·s。槽内三列水样初温为 12、20、28 °C。控重 1 秒后释放浮标，时间轴从释放前一帧开始。颜色标注水团温度，绿带标注排水目标，红虚线为峰值上限。入水缓冲只触发一次。</p>
        <pre>{result.source}</pre>
      </details>}
      </section>
    </div>
    <footer>
      <button className="btn" disabled={!result} onClick={() => {
        if (index === tank.duration) seek(0)
        play(!playing)
      }}>{playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? '暂停' : '慢放入水'}</button>
      <button className="btn gold" disabled={pending} onClick={drop}>
        <ArrowDownToLine size={15}/>投放浮标</button>
    </footer>
  </>
}
