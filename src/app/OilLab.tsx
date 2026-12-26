import { useReplay, ReplaySlider, Finding, LabTitle } from './LabNotebook'
import { FlaskConical, Pause, Play } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { filmDuration, filmTarget, initialFilm, measureFilm, pilotTick, type FilmRun } from './oil'
import { message } from './ui'

const grams = (kg:number) => (kg*1000).toFixed(2)+' g'
const notices = {
  passed:'转移达标，观察期内未起火。',
  control:'关闭热脉冲的对照组，不参与判定。',
  burn:'蒸气起火。降低油膜预热，减少蒸发。',
  short:'过线油量不足。试着调整入水速度，找出水流最强的时机。',
}

function Tank({run,index}:{run:FilmRun;index:number}) {
  const f = run.frames[index]
  const {nx,nz,dx} = run.basin
  const size = 300
  const x = (v:number) => 160 + v * size
  const y = (v:number) => 65 - v * size
  // The top view uses all columns. The longitudinal slice below uses only
  // the centre row, drawn with the same scale along the two spatial axes.
  const row = Math.floor(nz/2)*nx
  const line = Array.from({length:nx},(_,i)=>({
    x:16+(i+.5)*dx*size, y:y(f.level[row+i]), oil: f.depth[row+i]*size,
  }))
  const edge = [{...line[0],x:16}, ...line, {...line[nx-1],x:304}]
  const water = edge.map(v=>v.x+','+v.y).join(' ')
  const oil = edge.map(v=>v.x+','+(v.y-v.oil)).join(' ')
  return <div className="film-tank">
    <svg viewBox="0 0 320 110" role="img" aria-label="水槽俯视，橙色越亮浮油越厚，右半槽为目标区">
      <rect x="14" y="8" width="292" height="94" rx="3" fill="#144365" stroke="#6887a4" strokeWidth="2"/>
      {Array.from(f.depth,(h,i) => <rect key={i} x={16+i%nx*dx*size} y={10+Math.floor(i/nx)*dx*size}
        width={dx*size} height={dx*size} stroke="#0a172457" strokeWidth=".6"
        fill={h>0?'#ffb146':'#144365'} fillOpacity={Math.min(1,Math.sqrt(h/.002))}>
        <title>油厚 {(h*1000).toFixed(3)} mm</title>
      </rect>)}
      <rect x="160" y="10" width="144" height="90" stroke="#77e6d6" strokeDasharray="4 3" fill="#4ce0be10"/>
      <circle cx={x(f.x)} cy={55+f.z*size} r={.068*size} fill="#93acbe" fillOpacity=".7" stroke="#d2e9fb"/>
      <circle cx={x(f.x)-6} cy={49+f.z*size} r="4" fill="#d2e9fb"/>
    </svg>
    <div className="flight-caption"><span>蓝色为水 · 橙色为油</span><span>右侧 {grams(f.right)}</span></div>
    <svg viewBox="0 0 320 70" role="img" aria-label="中心线纵剖面，按实际水位与油膜厚度绘制">
      <defs><linearGradient id="amber-burn" x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#7d331c"/><stop offset=".6" stopColor="#ee8533"/>
      </linearGradient></defs>
      <rect x="16" y="1" width="288" height="64" fill={f.burning?'url(#amber-burn)':'#142337'}/>
      <polygon points={'16,65 '+oil+' 304,65'} fill="#ffbf51"/>
      <polygon points={'16,65 '+water+' 304,65'} fill="#2875a5"/>
      <circle cx={x(f.x)} cy={y(f.y)} r={size*Math.sqrt(Math.max(0,.068**2-f.z**2))} fill="#a2b5cb99" stroke="#d2e9fb"/>
      <path d="M15 18V66H305V18" fill="none" stroke="#7697b3" strokeWidth="2"/>
      <path d="M160 0V65" stroke="#94eee3" strokeDasharray="3 3"/>
    </svg>
    <div className="flight-caption"><span>中心剖面</span><span>最厚 {(Math.max(...f.depth)*1000).toFixed(2)} mm</span></div>
  </div>
}

function History({run,index}:{run:FilmRun;index:number}) {
  const f = run.frames[index]
  const x = (i:number) => 3 + 230*i/filmDuration
  const y = (kg:number) => 68 - 64*kg/Math.max(.026,run.frames[run.peak].right)
  return <div className="film-history">
    <div className="flight-caption"><strong>右半槽油量</strong><span>目标 20 g</span></div>
    <svg viewBox="0 0 236 72" aria-label="右半槽油量变化，虚线为目标值" role="img">
      <path d="M3 4H233M3 36H233M3 68H233" stroke="#30425a"/>
      <path d={'M3 '+y(filmTarget)+'H233'} stroke="#ffc580" strokeDasharray="4 3"/>
      <polyline points={run.frames.map(s=>x(s.t)+','+y(s.right)).join(' ')} fill="none" stroke="#73e4d4" strokeWidth="1.8"/>
      <path d={'M'+x(index)+' 1V70'} stroke="#ffffffbb"/>
      <circle cx={x(index)} cy={y(f.right)} r="3" fill="#73e4d4"/>
    </svg>
    <dl>
      <dt>平均油温</dt><dd>{f.temp.toFixed(1)} °C</dd>
      <dt>油膜余量</dt><dd>{grams(f.kg)}</dd>
      <dt>油蒸气</dt><dd>{grams(f.vapor)}</dd>
      <dt>已燃</dt><dd>{grams(f.burned)}</dd>
      <dt>累计释热</dt><dd>{(f.heat/1000).toFixed(1)} kJ</dd>
      <dt>舱内表压</dt><dd>{(f.gauge/1000).toFixed(1)} kPa</dd>
    </dl>
  </div>
}

export function OilLab({ selector }: { selector: ReactNode }) {
  const [draft, edit] = useState(initialFilm)
  const [plan, launch] = useState(initialFilm)
  const [run, show] = useState<FilmRun>()
  const [index, seek] = useState(0)
  const [playing, play] = useState(false)
  const [error, fail] = useState('')
  const [previous, compare] = useState('')
  const dirty = draft.speed!==plan.speed || draft.oilMP!==plan.oilMP || draft.pulse!==plan.pulse
  useEffect(() => {
    const controller = new AbortController()
    show(undefined)
    fail('')
    void measureFilm(plan,controller.signal).then(result => {
      if (controller.signal.aborted) return
      seek(result.first<0 ? result.peak : result.first)
      show(result)
    }, e => {if (!controller.signal.aborted) fail(message(e))})
    return () => controller.abort()
  },[plan])
  useReplay(playing, 1000 / 30, () => seek(i => Math.min(filmDuration, i + 1)))
  useEffect(()=>{if(index===filmDuration) play(false)},[index])
  const jump = (t:number)=>{play(false); seek(t)}
  const report = (r:FilmRun) => '右侧峰值 '+grams(r.frames[r.peak].right)+' · '+r.mana+' MP'
  return <>
    <div className="modal-body lab-spread amber oil-film">
      <section className="lab-controls">
      <LabTitle lab="amber">石球落水后，水波会把浮油推到哪里？</LabTitle>
      {selector}
      <p className="lab-hint">水面上有 100 克油。试着在 3 秒内把至少 20 克推到右半槽，别让油气着火。</p>
      <div className="flight-inputs">
        <label>水平初速<output>{draft.speed.toFixed(1)} m/s</output>
          <input aria-label="水平初速" aria-valuetext={draft.speed.toFixed(1) + ' 米每秒'} type="range" min={0} max={4} step={.1} value={draft.speed}
            onChange={e=>edit({...draft,speed:e.target.valueAsNumber})}/></label>
        <label>油膜预热<output>{draft.oilMP} MP</output>
          <input aria-label="油膜预热" aria-valuetext={draft.oilMP + ' 点法力'} type="range" min={0} max={2000} step={50} value={draft.oilMP}
            onChange={e=>edit({...draft,oilMP:e.target.valueAsNumber})}/></label>
      </div>
      <label className="vent-control"><input type="checkbox" checked={draft.pulse}
        onChange={e=>edit({...draft,pulse:e.target.checked})}/>向空气供热<span>关闭后可作对照</span></label>
      </section>
      <section className="lab-result">
      <div className="flight-profile" aria-label="油水分层实测" aria-busy={!run&&!error}>
        {run ? <>
          <Finding title={dirty ? '参数已改' : run.frames[index].burning ? '蒸气燃烧中' : '浮油与水流'} value={(index / 60).toFixed(2) + ' s'}>
            {dirty ? '仍显示上次的水流。再投一次，观察浮油的位置。' : run.frames[index].burning
              ? '火焰沿着油面移动。看一看有多少油越过了中线。' : '俯视图里，橙色越亮的地方，油膜越厚。'}
          </Finding>
          <div className="film-plots"><Tank run={run} index={index}/><History run={run} index={index}/></div>
          <ReplaySlider label="浮油实验时间轴" tick={index} end={filmDuration} seek={jump}/>
          <div className="cascade-events">
            {['入水','过线峰值','起火','结束'].map((label,i)=>{
              const t=[run.contact,run.peak,run.first,filmDuration][i]
              return <button key={label} disabled={t<0} aria-current={index===t?'step':undefined}
                onClick={()=>jump(t)}>{label} {t<0?'—':(t/60).toFixed(2)+' s'}</button>
            })}
          </div>
          <div className="amber-result" role="status" data-ok={run.outcome==='passed'}>
            <div className="lab-verdict">{dirty ? '上次结果' : '最终结果'}　{notices[run.outcome]}</div>
            <div>{report(run)}</div>
            {previous&&<small>上次 {previous}</small>}
          </div>
        </> : error || <div role="status">正在模拟分层、传热与气相燃烧…</div>}
      </div>
      {run&&<details><summary>查看浮油法术与水槽设置</summary>
        <p>第 {index} 步。启用供热时，第 {pilotTick} 步向空气供热 9,200 MP。水深 9 cm，槽长 96 cm，石球重 750 g。油膜在中央左侧 9 cm 处铺开。俯视图按厚度着色，2 mm 以上使用相同亮橙色。剖面按实际比例显示，极薄的油膜可能难以看清。舱内气体均匀混合。</p>
        <pre>{run.source}</pre></details>}
      </section>
    </div>
    <footer>
      <button className="btn" disabled={!run} onClick={()=>{if(index === filmDuration)seek(0);play(!playing)}}>
        {playing?<Pause size={15}/>:<Play size={15}/>}{playing?'暂停':'慢放推流'}</button>
      <button className="btn gold" disabled={!run&&!error} onClick={()=>{
        if(run) compare(report(run))
        play(false); launch({...draft})
      }}><FlaskConical size={15}/>编译并投球</button>
    </footer>
  </>
}
