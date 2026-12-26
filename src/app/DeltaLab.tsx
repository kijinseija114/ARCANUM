import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import {useEffect,useRef,useState} from 'react'
import * as T from 'three'
import {createFlow} from '../rendering/flow'
import {measureDelta,river,type DeltaPlan,type DeltaRun} from './delta'
import './delta.css'

function Scene({run,i}:{run:DeltaRun;i:number}){
  const ref=useRef<HTMLCanvasElement>(null), render=useRef<(i:number)=>void>(undefined)
  useEffect(()=>{
    const el=ref.current!, renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true})
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio))
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(32,1,.01,6)
    const flow=createFlow(scene,true), freeze=run.plan.mode==='freeze'
    const grid=new T.GridHelper(2,freeze?80:20,0x527396,0x27455e)
    if(!freeze){
      grid.position.set(-1,.3,0)
      grid.rotation.z=-Math.atan(.18)
      grid.scale.x=Math.hypot(1,.18)
    }
    scene.add(grid)
    let yaw=freeze?.63:.15,drag:number|undefined
    const draw=()=>{
      const radius=freeze?.51:Math.max(1.41,3.14/camera.aspect)
      const x=freeze?0:-.1,y=freeze?.105:.113
      camera.position.set(x+radius*Math.sin(yaw),y+radius*(freeze?.34:.68),radius*Math.cos(yaw))
      camera.lookAt(x,y,0)
      renderer.render(scene,camera)
    }
    const size=()=>{
      const {clientWidth:w,clientHeight:h}=el
      if(!w||!h)return
      renderer.setSize(w,h,false)
      camera.aspect=w/h
      camera.updateProjectionMatrix()
      draw()
    }
    const resize=new ResizeObserver(size)
    resize.observe(el)
    el.onpointerdown=e=>{drag=e.clientX;el.setPointerCapture(e.pointerId)}
    el.onpointermove=e=>{if(drag!==undefined){yaw-=(e.clientX-drag)*.01;drag=e.clientX;draw()}}
    el.onlostpointercapture=()=>{drag=undefined}
    render.current=index=>{
      flow.tick(run.frames[index].frame)
      flow.upload()
      draw()
    }
    size()
    return ()=>{
      resize.disconnect()
      el.onpointerdown=el.onpointermove=el.onlostpointercapture=null
      render.current=undefined
      grid.dispose()
      flow.dispose()
      renderer.dispose()
    }
  },[run])
  useEffect(()=>render.current?.(i),[run,i])
  return <canvas ref={ref} aria-label={run.plan.mode==='freeze'?'冰水与密闭气室三维剖视':'倾倒、坡流和冰渠三维回放'}/>
}

function Timeline({run,i,seek}:{run:DeltaRun;i:number;seek:(i:number)=>void}){
  const freeze=run.plan.mode==='freeze'
  const n=run.frames.length-1
  const scale=Math.max(1,run.frames[run.peak].pressure)
  const values=run.frames.map(f=>freeze?f.pressure/scale:f.iceM/.005)
  const curve=values.map((v,index)=>index*500/n+','+(29-26*v)).join(' ')
  const marks:[string,number][]=freeze?
    [['初态',0],['峰压',run.peak],['开盖',run.opened],['末态',n]]:
    [['着火',run.fire],['浮油',run.drift],['入渠',run.arrived],['融穿',run.thaw],['末态',n]]
  return <>
    <svg viewBox="0 0 500 32" aria-hidden="true" preserveAspectRatio="none">
      <polygon points={'0,32 '+curve+' 500,32'} fill="#6dc8ed1c"/>
      <polyline points={curve} fill="none" stroke="#8bd4ed" strokeWidth="1.5"/>
      <line x1={i*500/n} y1="0" x2={i*500/n} y2="32" stroke="#f8cd87" strokeWidth="2"/>
    </svg>
    <ReplaySlider label="流火时间轴" tick={i} end={n} seek={seek}/>
    <div className="cascade-events">{marks.map(([label,j])=>
      <button key={label} aria-current={i===j?'step':undefined} disabled={j<0} onClick={()=>seek(j)}>{label} {j<0?'—':(j/60).toFixed(2)+' s'}</button>)}</div>
  </>
}

const grams=(kg=0)=>(kg*1000).toFixed(1)+' g'
const pressure=(pa:number)=>(pa/1000).toFixed(2)+' kPa'
function Results({run,i,seek}:{run:DeltaRun;i:number;seek:(i:number)=>void}){
  const s=run.frames[i], {v}=s
  const freeze=run.plan.mode==='freeze'
  const end=run.frames.at(-1)!
  const result=freeze ? (run.opened>=0?'达到阈值，开盖泄压':'未达阈值，保持密封') :
    run.thaw>=0?'冰面融穿':run.arrived<0?'油未入渠':'冰面保留'
  const thawed = run.thaw >= 0 && i >= run.thaw
  const now = freeze ? v.lid ? '壶盖已打开' : (v.iceKg ?? 0) > 0 ? '壶里的水正在结冰' : '壶盖紧闭'
    : thawed ? '冰面已经融穿' : s.burning ? '浮油在冰上燃烧' : s.onFire ? '油在坡上着火了'
    : s.inBasin > 0 ? '浮油流进冰渠' : s.film > 0 ? '油正往坡下流' : '油还在壶里'
  return <div>
    <Finding title={now} value={(i/60).toFixed(2) + ' s'}>
      {freeze ? v.lid ? '压力超过了设定值。壶盖打开，里面的气体可以排出去了。'
        : '冰会挤占空气的空间。看看气压怎样随冰量变化。'
        : thawed ? '现在有水面露出来了。换成冷油，看看冰会怎样。'
        : s.burning ? '火跟着浮油走。注意看下方曲线，冰层正在变薄。'
        : s.onFire ? '坡上的油着火了。留意它什么时候流进冰渠。'
        : s.inBasin > 0 ? '拖动模型，看看油往哪边漂。' : '留意壶口和地面的坡度，看看油会往哪边流。'}
    </Finding>
    <div className="delta-stage">
      <Scene run={run} i={i}/>
      <span>{freeze?(v.lid?'开盖':'密闭'):(s.burning?'渠内燃烧 '+s.burning+' 格':s.onFire?'坡上燃烧':'无明火')}</span>
      <small>{freeze?'气室表压':'最薄冰层'}　<b>{freeze?pressure(s.pressure):(1000*s.iceM).toFixed(2)+' mm'}</b></small>
    </div>
    <Timeline run={run} i={i} seek={seek}/>
    <div className="lab-verdict">最终结果　{result}{!freeze && run.thaw >= 0 && '（' + (run.thaw / 60).toFixed(2) + ' 秒）'}</div>
    <Measurements>
    <p>本次消耗 {run.mana} MP</p>
    <div className="tide-gauges">{freeze?<><span>结冰 <b>{grams(v.iceKg)}</b></span>
      <span>余气空间 <b>{((v.airVolumeM3??0)*1e6).toFixed(1)} mL</b></span>
      <span>峰压 <b>{pressure(run.frames[run.peak].pressure)}</b></span></>:
      <><span>壶内油 <b>{grams(v.oilKg)}</b></span><span>在途 <b>{grams(s.film)}</b></span>
        <span>渠内 <b>{grams(s.inBasin)}</b></span><span>已燃 <b>{grams(s.burned)}</b></span></>}
    </div>
    <p>{freeze?'末态冰量 '+grams(end.v.iceKg)+' · 末态表压 '+pressure(end.pressure):
      '末态最薄 '+(end.iceM*1000).toFixed(2)+' mm · 入渠峰值 '+grams(Math.max(...run.frames.map(s=>s.inBasin)))}</p>
    </Measurements>
    <details><summary>查看法术与收支</summary>
      {freeze?<p>制冷半秒后检查一次，表压超过设定值才会开盖。制冷做功 {end.frame.matter?.coolingWorkJ} J，抽热 {end.frame.matter?.extractedJ?.toFixed(1)} J，
        气体压缩功 {end.frame.matter?.compressionJ?.toFixed(2)} J。曲线为表压，法术读取绝对压强。</p>:
        <p>壶内水 {v.kg.toFixed(3)} kg，累计出水 {v.spilledKg.toFixed(3)} kg。初始油 320 g，
          在途中有 {grams(s.floating)} 浮在水上，逸散 {grams(s.vapor)}。全程油质量最大误差 {run.errorKg.toExponential(2)} kg。
          曲线为最薄冰层厚度。</p>}
      <pre>{run.source}</pre>
    </details>
  </div>
}

export function DeltaLab(){
  const [plan,set]=useState(river),[draft,edit]=useState(river)
  const [run,show]=useState<DeltaRun>(),[i,seek]=useState(0)
  const [error,fail]=useState(''),[playing,play]=useState(false)
  const freeze=draft.mode==='freeze'
  useEffect(()=>{
    const ctl=new AbortController()
    play(false);show(undefined);fail('')
    measureDelta(plan,ctl.signal).then(r=>{
      if(ctl.signal.aborted)return
      seek(r.plan.mode==='freeze'?r.peak:Math.min(190,Math.max(45,r.arrived+32)))
      show(r)
    }).catch(e=>{if(!ctl.signal.aborted)fail(String(e))})
    return ()=>ctl.abort()
  },[plan])
  const end=run?run.frames.length-1:0
  useReplay(playing && end > 0, 30, () => seek(i => Math.min(i + 1, end)))
  useEffect(()=>{if(i===end)play(false)},[i,end])
  const launch=(p:DeltaPlan)=>{const next={...p};edit(next);set(next)}
  const move=(j:number)=>{play(false);seek(j)}
  function knob(key:Exclude<keyof DeltaPlan,'mode'>,label:string,unit:string,min:number,max:number,step:number){
    return <label>{label}<span className="tide-setting">{draft[key]} {unit}</span>
      <input type="range" aria-label={key === 'impulse' ? '倾倒力度（角冲量）' : label} aria-valuetext={draft[key] + ' ' + unit}
        min={min} max={max} step={step} value={draft[key]}
        onChange={e=>edit({...draft,[key]:+e.currentTarget.value})}/></label>
  }
  return <>
  <div className="modal-body lab-spread tide delta">
    <section className="lab-controls">
    <LabTitle lab="delta">{freeze ? '水结冰后体积变大，密封的壶会发生什么？' : '油沿着水面漂，火也会跟着走。能让冰面保持完整吗？'}</LabTitle>
    <div className="payloads">
      <button aria-pressed={!freeze&&plan.temperature>20} onClick={()=>launch(river)}>流火入渠</button>
      <button aria-pressed={!freeze&&plan.temperature===20} onClick={()=>launch({...river,temperature:20,impulse:draft.impulse})}>冷油对照</button>
      <button aria-pressed={freeze} onClick={()=>launch({...river,mode:'freeze'})}>冻胀泄压</button>
    </div>
    <p className="lab-hint">{freeze?'至少留下 90 克冰，让壶内外的压差降到 1 千帕以下。':
      '壶里有 1.9 千克水和 320 克油，冰只有 5 毫米厚。'}</p>
    <div className="flight-inputs">{freeze?
      <>{knob('cooling','制冷投入','MP',80,960,10)}{knob('threshold','开盖表压','kPa',5,45,1)}</>:
      <>{knob('temperature','初始油温','°C',20,380,5)}{knob('impulse','倾倒力度','N·m·s',0,.25,.01)}</>}
    </div>
    </section>
    <section className="lab-result">
    <div className="flight-profile" aria-busy={!run&&!error}>
      {error?<p role="alert">{error}</p>:run?<Results run={run} i={i} seek={move}/>:<p role="status">正在观察油、水和冰…</p>}
    </div>
    </section>
  </div>
    <div className="modal-actions">
      {plan!==draft&&<span>参数待试验</span>}
      <button disabled={!run} onClick={()=>{if(i===end)seek(0);play(!playing)}}>{playing?'暂停':'慢放过程'}</button>
      <button className="primary" onClick={()=>launch(draft)}>编译并试验</button>
    </div>
  </>
}
