import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useState } from 'react'
import { Gauge, Pause, Play } from 'lucide-react'
import { measureHydro, type HydroMode, type HydroRun, type HydroSample } from './hydraulic'
import { message } from './ui'
import './hydraulic.css'

const kpa = (pa:number) => (Math.abs(pa)<5 ? 0 : pa/1000).toFixed(2)+' kPa'

function Tanks({f}:{f:HydroSample}) {
  const upper = 59 - (f.upperLevel-1)*68, lower=131-f.level*74
  const supply=f.speed>1e-5 ? '#65cfeb' : '#415467'
  return <svg viewBox="0 0 162 162" role="img" aria-label="高位槽经单向管向下方气室注水的剖面">
    <rect x="7" y="17" width="69" height="42" fill="#192a3f"/>
    <rect x="7" y={upper} width="69" height={59-upper} fill="#257da1"/>
    <path d={'M7 '+upper+'H76'} stroke="#95e7ff" strokeWidth="2"/>
    <path d="M7 17V59H76V17" stroke="#a6b6c9" strokeWidth="3" fill="none"/>
    <text x="41" y="13" textAnchor="middle" fill="#afc1d8" fontSize="11">高位槽</text>
    <text x="41" y="49" textAnchor="middle" fill="white" fontSize="11">{((f.upperLevel-1)*1000).toFixed(1)} L</text>
    <path d="M48 51V115H88" stroke="#bfd0e1" strokeWidth="10" fill="none"/>
    <path d="M48 51V115H88" stroke={supply} strokeWidth="6" fill="none"/>
    <path d="M41 76H55L48 85Z" fill="#ffc379"/>
    <path d="M40 85H56" stroke="#ffc379" strokeWidth="2"/>
    <rect x="80" y="56" width="77" height="75" fill="#22334a"/>
    <rect x="80" y={lower} width="77" height={131-lower} fill="#257da1"/>
    <path d={'M80 '+lower+'H157'} stroke="#95e7ff" strokeWidth="2"/>
    <path d="M80 56V110M80 120V131H157V56" stroke="#a6b6c9" strokeWidth="3" fill="none"/>
    {f.open ? <path d="M104 57V34l-5 7m5-7 5 7M134 57V34l-5 7m5-7 5 7" stroke="#7bdac6" fill="none" strokeWidth="2"/>
      : <path d="M78 56H159" stroke="#f7cf83" strokeWidth="4"/>}
    <text x="119" y="73" textAnchor="middle" fill="#ffe1a7" fontSize="11">{(1000*f.volume).toFixed(1)} L</text>
    <text x="119" y="89" textAnchor="middle" fill="#ffe1a7" fontSize="11">{f.temp.toFixed(2)} °C</text>
    <text x="119" y="120" textAnchor="middle" fill="white" fontSize="11">+{f.received.toFixed(1)} L</text>
    <text x="81" y="151" textAnchor="middle" fill="#9adfff" fontSize="12">管内流速 {f.speed.toFixed(2)} m/s</text>
  </svg>
}

function Vessel({f,gate}:{f:HydroSample;gate:boolean}) {
  if (!gate) return <Tanks f={f}/>
  const y=132-f.level*184
  return <svg viewBox="0 0 162 162" role="img" aria-label="水槽、管道与阀门剖面">
    <defs>
      <linearGradient id="head-water" x2="0" y2="1">
        <stop stopColor="#389abb"/><stop offset="1" stopColor="#154165"/>
      </linearGradient>
    </defs>
    <rect x="10" y="28" width="116" height="104" fill="#16273a"/>
    <rect x="10" y={y} width="116" height={132-y} fill="url(#head-water)"/>
    <path d={'M10 '+y+'H126'} stroke="#95e7ff" strokeWidth="2"/>
    <path d="M10 28V132H126" stroke="#a6b6c9" fill="none" strokeWidth="4"/>
    <path d={f.open?'M126 28V97L119 102M121 122L126 127V132':'M126 28V132'}
      stroke={f.open?'#ff9673':'#a6b6c9'} strokeWidth="4" fill="none"/>
    <path d="M38 86V118H159" stroke="#d5e3ef" strokeWidth="12" fill="none"/>
    <path d="M38 86V118H159" stroke={f.pressure>15000?'#f6a14f':'#206481'} strokeWidth="8" fill="none"/>
    <path d="M139 93V112M132 93H146" stroke="#f4d6a0" strokeWidth="3"/>
    <rect x="134" y={112-f.opening*12} width="10" height="12" fill="#efc273" rx="2"/>
    <text x="68" y="48" fill="#c6d6ea" textAnchor="middle" fontSize="12">阀开度 {Math.round(f.opening*100)}%</text>
    <text x="81" y="153" textAnchor="middle" fill="#9adfff" fontSize="12">流速 {f.speed.toFixed(2)} m/s</text>
  </svg>
}

function Curves({run,base,tick}:{run:HydroRun;base:HydroRun;tick:number}) {
  const gate=run.mode==='gate', start=gate?160:0, end=run.frames.length-1
  const f=run.frames[tick], pin=base.frames[tick]
  const x=(i:number)=>5+300*(i-start)/(end-start)
  const maxGauge = 1.08*Math.max(100,run.frames[run.peak].pressure,base.frames[base.peak].pressure)
  const minVolume = 1000*Math.min(run.frames[end].volume,base.frames[end].volume)-1
  function chart(key:'pressure'|'structural'|'volume',label:string,format:(n:number)=>string,min:number,max:number) {
    const y=(v:number)=>56-51*(v-min)/(max-min)
    const points=(r:HydroRun)=>r.frames.slice(start).map(p=>x(p.tick).toFixed(2)+','+y(p[key]).toFixed(2)).join(' ')
    return <div>
      <div className="flight-caption"><span>{label}</span>
        <span><b className="hydro-control">{format(pin[key])}</b> / <b>{format(f[key])}</b></span></div>
      <svg viewBox="0 0 310 60" role="img" aria-label={label+'双组实测曲线'}>
        <path d="M5 5H305M5 30H305M5 56H305" stroke="#314258"/>
        {key==='structural' && <path d={'M5 '+y(5500)+'H305'} stroke="#ff827d" strokeDasharray="4 4"/>}
        {min<0 && <path d={'M5 '+y(0)+'H305'} stroke="#536778"/>}
        <polyline points={points(base)} stroke="#ffc279" strokeWidth="1.7" fill="none"/>
        <polyline points={points(run)} stroke="#6be6d1" strokeWidth="1.7" fill="none"/>
        <path d={'M'+x(tick)+' 2V59'} stroke="#d4dfed"/>
        <circle cx={x(tick)} cy={y(f[key])} r="3" fill="#6be6d1"/>
      </svg>
    </div>
  }
  return <div className="burn-plots">
    <Vessel f={f} gate={gate}/>
    <div className="burn-history">
      {chart('pressure',gate?'水锤压差':'气室表压',kpa,gate?-83000:-100,gate?83000:maxGauge)}
      {gate?chart('structural','端板等效载荷',kpa,0,8000)
        :chart('volume','气隙容积',n=>(n*1000).toFixed(1)+' L',minVolume/1000,.601)}
      <div className="flight-caption"><span>{(start/60).toFixed(2)} s</span>
        <span>{gate?'红虚线为端板上限':'气隙随注水量缩小'}</span><span>{(end/60).toFixed(2)} s</span></div>
    </div>
  </div>
}

function Trial({mode,choose}:{mode:HydroMode;choose:(mode:HydroMode)=>void}) {
  const gate=mode==='gate', start=gate?160:0, end=gate?330:120
  const [value,adjust]=useState(gate?60:45)
  const [plan,commit]=useState({steps:value})
  const [run,show]=useState<HydroRun>()
  const [base,compare]=useState<HydroRun>()
  const [tick,seek]=useState(start)
  const [playing,play]=useState(false)
  const [error,fail]=useState('')
  const jump=(n:number)=>{play(false);seek(n)}
  useEffect(()=>{
    const c=new AbortController()
    show(undefined)
    fail('')
    void (async()=>{
      const reference=base ?? await measureHydro(mode,gate?1:45,c.signal,true)
      const result=await measureHydro(mode,plan.steps,c.signal)
      if(c.signal.aborted)return
      compare(reference)
      seek(gate?result.load:result.open>=0?result.open+5:result.peak)
      show(result)
    })().catch(e=>{if(!c.signal.aborted)fail(message(e))})
    return ()=>c.abort()
  },[mode,gate,plan])
  useReplay(playing, 1000 / 45, () => seek(i => Math.min(end, i + 1)))
  useEffect(()=>{if(tick===end)play(false)},[tick,end])
  const f=run?.frames[tick]
  const valve = f?.open ? '端板失效' : f?.opening === 1 ? '阀门开着'
    : f?.opening ? '阀门正在关闭' : '阀门已关'
  return <>
    <div className="modal-body lab-spread hydraulic">
      <section className="lab-controls">
      <LabTitle lab="pipe">{gate ? '同一管水，猛地关阀和慢慢关阀，有什么区别？' : '水从高处流入密闭的罐子，里面的空气会去哪儿？'}</LabTitle>
      <div className="payloads" aria-label="液压实验" role="group">
        <button aria-pressed={mode==='gate'} onClick={()=>choose('gate')}>关阀水锤</button>
        <button aria-pressed={mode==='lid'} onClick={()=>choose('lid')}>气室压缩</button>
      </div>
      <p className="lab-hint">{gate?'试着关上阀门，别冲坏端板。关得慢些通常更费水和法力。':'改变打破罐盖的时机，看看能多装多少水。'}</p>
      <label>{gate?'关阀用时':'破盖前等待'}<output>{value} 步 · {(value/60).toFixed(2)} s</output>
        <input type="range" aria-label={gate?'关阀用时（关阀步数）':'破盖前等待'} aria-valuetext={(value/60).toFixed(2) + ' 秒'}
          min={gate?1:25} max={gate?120:90} value={value}
          onChange={e=>adjust(e.target.valueAsNumber)}/>
      </label>
      <p className="lab-hint">金线是{gate ? '立刻关阀' : '保持密闭'}的结果。青线是本次试验。{gate && '红色虚线表示端板能承受的上限。'}</p>
      </section>
      <section className="lab-result">
      <div className="flight-profile" aria-label="管路与气室实测" aria-busy={!run && !error}>
        {run && base && f ? <>
          <Finding title={plan.steps!==value?'参数已改':gate?valve:f.open?'气室已开放':'气室密闭'}
            value={(tick/60).toFixed(2)+' s'}>
            {plan.steps!==value?'正在显示上次的结果。重新试验就能看到变化。'
              :gate ? f.open ? '压力波冲坏了端板。试着把关阀时间拉长。'
                : f.opening === 1 ? '水正在从管口流出。关阀时留意水流速度和管内压力。'
                : '水流减速，管内的压力跟着变。注意端板的载荷是否越过红线。'
              : f.open ? '罐盖破了，空气能从缺口跑出去。对照金线，看看压力变了多少。' : '罐里的水越多，空气能占的空间就越少。'}
          </Finding>
          <Curves run={run} base={base} tick={tick}/>
          <Measurements>
          <p>第 {tick} 步 · {gate?run.steps+' 步收阀，端板额定 5.50 kPa':'第 '+run.open+' 步破盖'}</p>
          <div className="burn-ledger">
            <span>{gate?'端板合力':'累计进水'} <b>{gate?f.force.toFixed(1)+' N':f.received.toFixed(2)+' L'}</b></span>
            <span>{gate?'经阀排水':'压缩功'} <b>{gate?f.drained.toFixed(2)+' kg':f.work.toFixed(1)+' J'}</b></span>
            <span>{gate?(f.open?'端板破裂':'端板完整'):(f.open?'气室已开放':'气室密闭')}</span>
          </div>
          </Measurements>
          <ReplaySlider label="管路实验时间轴" tick={tick} start={start} end={end} seek={jump}/>
          <div className="cascade-events">
            {(gate?['收阀','峰压','峰载','结束']:['起点','峰压','破盖','结束']).map((label,i)=>{
              const n=[gate?181:0,run.peak,gate?run.load:run.open,end][i]
              return <button key={label} aria-current={n===tick?'step':undefined} disabled={n<0} onClick={()=>jump(n)}>{label} {n<0?'—':(n/60).toFixed(2)+' s'}</button>
            })}
          </div>
          <div role="status">
            {gate && <div className="lab-verdict">{plan.steps !== value ? '上次结果' : '最终结果'}　{run.open < 0 ? '安全关阀，端板保持完整。' : '端板失效，破裂发生在 ' + (run.open / 60).toFixed(2) + ' 秒。'}</div>}
            <div>{gate?'水锤峰值 ':'末步表压 '}<span className="hydro-control">{kpa(base.frames[gate?base.peak:end].pressure)}</span> / <b>{kpa(run.frames[gate?run.peak:end].pressure)}</b>
            {' · '}{run.mana} MP{gate?' · 经阀排出 '+run.frames[end].drained.toFixed(2)+' kg':
              <> · 进水 <span className="hydro-control">{base.frames[end].received.toFixed(2)}</span> / <b>{run.frames[end].received.toFixed(2)} L</b></>}</div>
          </div>
        </> : error || <div role="status">正在编译法术并计算两组物理轨迹…</div>}
      </div>
      {run && <details><summary>查看本次法术与试验条件</summary>
        <p>{gate?'管长 8 m，管径 8 cm，有效波速 120 m/s。两组先排水 180 步，金色组一步关阀。绿色组逐步收阀，每次调节消耗 12 MP。阀座脉冲于下一物理步加载到端板。':'高位槽初始 420 L，下罐初始 400 L 水、600 L 空气。单向管长 1.8 m，内径 10 cm。两组初始条件相同，绿色组测到气隙缩小后向顶板输入破坏功。气隙读帧首水位，进水量含本步输水。'}</p>
        <pre>{run.source}</pre>
      </details>}
      </section>
    </div>
    <footer>
      <button className="btn" disabled={!run} onClick={()=>{if(!playing && tick===end)seek(start);play(!playing)}}>
        {playing?<Pause size={15}/>:<Play size={15}/>}{playing?'暂停':'回放实测'}</button>
      <button className="btn gold" disabled={!run && !error} onClick={()=>{play(false);commit({steps:value})}}>
        <Gauge size={15}/>{gate?'编译并关阀':'编译并破盖'}</button>
    </footer>
  </>
}

export function HydraulicLab() {
  const [mode,choose]=useState<HydroMode>('gate')
  return <Trial key={mode} mode={mode} choose={choose}/>
}
