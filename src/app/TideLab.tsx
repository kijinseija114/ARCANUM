import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useState } from 'react'
import { cases, measureTide, type Setting, type TideRun } from './tide'
import './tide.css'

const mm=(x:number)=>(x*1000).toFixed(2)
const options=[
  ['kg','试球质量',1,8,1,'kg'],
  ['drop','释放落差',4,35,1,'cm'],
  ['depth','初始水深',160,230,1,'mm'],
  ['cooling','每格制冷',0,2000,5,'MP'],
] as const
function Figure({run,i}:{run:TideRun;i:number}) {
  const f=run.frames[i], b=f.tank, cells=b.cells, step=240/8
  const y=(h:number)=>208-375*h
  const top=(j:number)=>y((cells[j+24].level+cells[j+32].level)/2)
  const path=cells.slice(24,32).map((_,j)=>(55+j*step)+' '+top(j)).join(' L')
  const water='M40 '+top(0)+' L'+path+' L280 '+top(7)
  const lo=Math.min(run.setup.depth,...run.frames.map(t=>t.tank.meanLevel*1000))-.75
  const hi=Math.max(lo+4,run.frames[run.high].tank.meanLevel*1000+.75)
  const height=(s:number)=>199-41*(s*1000-lo)/(hi-lo)
  const line=run.frames.map((t,k)=>(342+k*1.38)+','+height(t.tank.meanLevel)).join(' ')
  return <svg viewBox="0 0 562 236" role="img" aria-label="水槽剖面、冰面俯视与平均水位曲线">
    <defs>
      <linearGradient id="bath-water" x2="0" y2="1"><stop stopColor="#51c0df" stopOpacity=".62"/><stop offset="1" stopColor="#153964"/></linearGradient>
      <radialGradient id="bath-ball" cx=".32" cy=".28" r=".75"><stop stopColor="#fff1bd"/><stop offset=".48" stopColor="#db974c"/><stop offset="1" stopColor="#7e4934"/></radialGradient>
    </defs>
    <text x="12" y="16">中央剖面</text>
    <path d="M34 122V213H286V122" strokeWidth="6" fill="none" stroke="#566e86"/>
    <path d={water+' V208 H40 Z'} fill="url(#bath-water)"/>
    <path d={water} fill="none" stroke="#92f3fc" strokeWidth="2"/>
    <path d="M10 122 H309" strokeDasharray="4 4" stroke="#edbe78"/>
    <text x="16" y="113" fill="#edbe78">槽沿 230 mm</text>
    {f.drops.map((d,k)=><circle key={k} cx={160+d.x*375} cy={y(d.y)} r={Math.min(4,d.r*120)} fill="#5bcaed" opacity=".69"/>)}
    {cells.slice(24,32).map((c,j)=>c.iceM>.001&&<rect key={j} x={40+j*step+(c.broken?6:0)} y={top(j)-c.iceM*31}
      width={c.broken?14:step} height={c.iceM*375} opacity={c.broken || c.flooded ? .4 : 1} fill="#cafaff"/>)}
    <circle cx="160" cy={y(f.y)} r="31.875" fill="url(#bath-ball)" stroke="#ffe4ad"/>
    <text x="160" y={y(f.y)+4} textAnchor="middle" fill="#251e15">{run.setup.kg} kg</text>
    <text x="160" y="230" textAnchor="middle">排量 {(f.displacement*1000).toFixed(3)} L · 浮力 {f.thrust.toFixed(2)} N</text>
    {cells.map((c,k)=><g key={k} transform={'translate('+(328+(k%8)*16)+','+(4+Math.floor(k/8)*16)+')'}>
      <rect width="15.5" height="15.5" rx="1" fill={c.broken?'#f69565':c.iceM>=.001&&!c.flooded?'#c5f3ff':
        'hsl(201 65% '+Math.max(20,Math.min(60,35+(c.level-b.meanLevel)*550))+'%)'}/>
      {c.broken&&<path d="M12 0 L5 8 L10 8 L3 16" fill="none" stroke="#7a3527"/>}
    </g>)}
    <text x="468" y="18">冰带俯视</text>
    <text x="468" y="43" fill="#c5f3ff">{mm(cells[27].iceM)} mm</text>
    <text x="468" y="67" fill="#ffaf76">断裂 {b.iceBreaks} 格</text>
    <text x="468" y="91">冰载</text>
    <text x="468" y="110" fill="#eed39e">{f.load.toFixed(1)} N</text>
    <text x="337" y="150">平均水位 · {mm(b.meanLevel)} mm</text>
    <path d="M342 159 H549 M342 199 H549" stroke="#334259"/>
    <polyline points={line} stroke="#57decc" strokeWidth="2" fill="none"/>
    <circle r="3.5" cx={342+1.38*i} cy={height(b.meanLevel)} fill="#ffdc99"/>
    <text x="342" y="218">0 s</text><text x="549" y="218" textAnchor="end">2.5 s</text>
  </svg>
}

export function TideLab(){
  const [setup,set]=useState<Setting>(cases.spill)
  const [draft,adjust]=useState<Setting>(cases.spill)
  const [run,show]=useState<TideRun>()
  const [i,seek]=useState(0), [playing,play]=useState(false)
  const [error,fail]=useState(''),[percent,report]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    play(false);show(undefined);fail('');report(0)
    measureTide(setup,controller.signal,report).then(result=>{
      if (!controller.signal.aborted) { show(result);seek(result.frames.length-1) }
    }).catch(e=>{if(!controller.signal.aborted) fail(String(e))})
    return ()=>controller.abort()
  },[setup])
  useReplay(playing && !!run, 40, () => seek(i => Math.min(run!.frames.length - 1, i + 1)))
  useEffect(()=>{if(run && i===run.frames.length-1)play(false)},[i,run])
  const f=run?.frames[i]
  const reviewing=run && i!==run.frames.length-1
  const current = run && (run.crack>=0 && i>=run.crack ? '冰带破裂'
    : run.spill>=0 && i>=run.spill ? '水已溢出'
    : run.contact>=0 && i>=run.contact ? '试球接触水或冰' : '试球下落')
  const launch=(s:Setting)=>{adjust(s);set({...s})}
  const move=(n:number)=>{play(false);seek(n)}
  const changed=options.some(([k])=>draft[k]!==setup[k])
  return <>
  <div className="modal-body lab-spread tide">
    <section className="lab-controls">
    <LabTitle lab="tide">让试球停在冰上，别让水漫过槽沿。试着少用一点制冷法力。</LabTitle>
    <div className="payloads">{Object.values(cases).map(test=><button key={test.label}
      aria-pressed={options.every(([k])=>test[k]===draft[k])} onClick={()=>launch(test)}>{test.label}</button>)}</div>
    <div className="flight-inputs">{options.map(([k,title,min,max,step,unit])=><label key={k}>
      {title}<span className="tide-setting">{draft[k]} {unit}</span>
      <input type="range" aria-label={title} aria-valuetext={draft[k] + ' ' + unit} min={min} max={max} step={step} value={draft[k]}
        onChange={e=>adjust({...draft,[k]:+e.currentTarget.value})}/>
    </label>)}</div>
    </section>
    <section className="lab-result">
    <div className="flight-profile" aria-busy={!run&&!error}>
      {error?<p role="alert">{error}</p>:run&&f?<>
        <Finding title={changed ? '等待重新投放' : reviewing ? current : run.result} value={(i/60).toFixed(2) + ' s'}>
          {changed ? '现在显示的是上次投放。再投一次，看看这次的水位和冰层。'
            : reviewing ? '拖动时间轴，看看水位和冰带承受的力怎样变化。'
            : run.crack >= 0 ? '冰带没能托住试球。试试降低落差，或者加厚冰层。'
            : run.spill >= 0 ? '试球排开的水漫过了槽沿。把初始水位调低一些再试。'
            : run.result === '承重通过' ? '冰带托住了试球。减少制冷量，试试薄些的冰能不能撑住。'
            : '试球浸入水中，排开的水让液面升高。比较入水前后的平均水位。'}
        </Finding>
        <Figure run={run} i={i}/>
        <Measurements><p>第 {i} 步 · {run.mana.toLocaleString('zh-CN')} MP</p>
        <div className="tide-gauges">
          <span>溢流 <b>{(1000*f.tank.spilledKg).toFixed(1)} g</b></span>
          <span>右壁 <b>{f.panelN.toFixed(1)} N</b></span>
          <span>弯矩 <b>{f.bendNm.toFixed(2)} N·m</b></span>
        </div>
        <p>平均水位变化 {mm(f.tank.meanLevel-setup.depth/1000)} mm · 冰面峰值应力 {(run.frames[run.peak].peakPa/1e6).toFixed(2)} MPa</p></Measurements>
        <ReplaySlider label="试球时间轴" tick={i} end={run.frames.length - 1} seek={move}/>
        <div className="cascade-events">{['起点','接触','最高水位','溢流','破裂','末帧'].map((title,k)=>{
          const n=[0,run.contact,run.high,run.spill,run.crack,run.frames.length-1][k]
          return <button key={title} aria-current={i===n?'step':undefined} disabled={n<0} onClick={()=>move(n)}>{title} {n<0?'—':(n/60).toFixed(2)+' s'}</button>
        })}</div>
        {reviewing && <div className="lab-verdict">最终结果　{run.result}</div>}
      </>:<p role="status">正在投放试球… {Math.round(percent*100)}%</p>}
    </div>
    {run && <details><summary>查看凝桥法术与水量收支</summary>
      <p>槽宽、槽长均为 64 cm，水温 2°C，球半径 8.5 cm。制冷作用于中间两行共 16 格，向环境排出抽热与做功。白色为冰，橙色为断裂区域。</p>
      <p>初始 {run.initial.toFixed(3)} kg，槽内 {f?.tank.cells.reduce((s,c)=>s+c.kg,0).toFixed(3)} kg，
        槽外 {f?.outside.toFixed(3)} kg，待汇成水团 {f?.tank.pendingKg.toFixed(3)} kg。全程质量最大误差 {run.errorKg.toExponential(2)} kg。</p>
      <pre>{run.source}</pre></details>}
    </section>
  </div>
    <div className="modal-actions">
      <button disabled={!run} onClick={()=>{if(run&&i===run.frames.length-1)seek(0);play(!playing)}}>{playing?'暂停':'慢放试载'}</button>
      <button className="primary" onClick={()=>launch(draft)}>投放试球</button>
    </div>
  </>
}
