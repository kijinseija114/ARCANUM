import { useReplay, ReplaySlider, Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { createFlow } from '../rendering/flow'
import { CavityImport } from './CavityImport'
import { firstPour, measurePour, shapes, type PourPlan, type PourRun } from './pouring'
import './tide.css'

function Tank({run,i}:{run:PourRun;i:number}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const redraw=useRef<(index:number)=>void>(undefined)
  useEffect(()=>{
    const el=canvas.current!, renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true})
    renderer.setPixelRatio(Math.min(2,window.devicePixelRatio))
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.01,6)
    const grid=new T.GridHelper(4,40,0x426989,0x21354a)
    scene.add(grid)
    const flow=createFlow(scene,true)
    let current=0,yaw=.53,drag:number|undefined
    const render=()=>{
      const {center}=run.frames[current].v
      const distance=Math.max(1.08,1.1/camera.aspect,extent*3.8)
      const x=center.x*.8,z=center.z*.8
      camera.position.set(x+distance*Math.sin(yaw),.22+distance*.38,z+distance*Math.cos(yaw))
      camera.lookAt(x,Math.max(.22,center.y*.84),z)
      renderer.render(scene,camera)
    }
    const extent=Math.max(...run.frames[0].v.walls.map(({center:p})=>Math.hypot(p.x,p.y,p.z)))
    const resize=()=>{
      const {clientWidth:w,clientHeight:h}=el
      if(!w||!h) return
      renderer.setSize(w,h,false)
      camera.aspect=w/h
      camera.updateProjectionMatrix()
      render()
    }
    el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);drag=e.clientX}
    el.onlostpointercapture=()=>{drag=undefined}
    el.onpointermove=e=>{
      if(drag===undefined) return
      yaw-=(e.clientX-drag)*.012
      drag=e.clientX
      render()
    }
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    redraw.current=(index:number)=>{
      current=index
      const f=run.frames[index]
      flow.tick({tick:index,bodies:[],collisions:[],effects:[],vessels:[f.v],water:f.water,groundOil:f.groundOil})
      flow.upload()
      render()
    }
    resize()
    return ()=>{
      observer.disconnect()
      redraw.current=undefined
      el.onpointerdown=el.onpointermove=el.onlostpointercapture=null
      grid.dispose()
      flow.dispose()
      renderer.dispose()
    }
  },[run])
  useEffect(()=>redraw.current?.(i),[run,i])
  return <canvas ref={canvas} aria-label="容器倾转和排水三维回放" style={{display:'block',width:'100%',height:208,
    touchAction:'none',cursor:'grab',background:'radial-gradient(ellipse at center,#1c364a, #091521 84%)'}}/>
}

export function PourLab() {
  const [draft,edit]=useState(firstPour),[plan,set]=useState(firstPour)
  const [custom,draw]=useState(shapes.neck.layers.map(layer=>layer.join(' ')).join('\n\n'))
  const [run,show]=useState<PourRun>(),[i,seek]=useState(0)
  const [error,fail]=useState(''),[playing,play]=useState(false)
  useEffect(()=>{
    const ctl=new AbortController()
    play(false);show(undefined);fail('')
    measurePour(plan,ctl.signal).then(r=>{
      if(ctl.signal.aborted) return
      seek(r.first>0?Math.min(120,r.first+17):0)
      show(r)
    }).catch(e=>{if(!ctl.signal.aborted) fail(String(e))})
    return ()=>ctl.abort()
  },[plan])
  useReplay(playing && !!run, 35, () => seek(i => Math.min(run!.frames.length - 1, i + 1)))
  useEffect(()=>{if(run && i===run.frames.length-1) play(false)},[i,run])
  const f=run?.frames[i]
  const changed = draft.fill !== plan.fill || draft.impulse !== plan.impulse
  const flowing = run && f && i > 0 && f.v.spilledKg > run.frames[i - 1].v.spilledKg
  const current = changed ? '参数已改' : flowing ? '水正在往外流' : plan.sealed ? '壶口已封'
    : f?.v.spilledKg ? '水暂时不往外流了' : '水还在壶里'
  const launch=(s:PourPlan)=>{edit(s);set({...s})}
  const move=(i:number)=>{play(false);seek(i)}
  return <>
  <div className="modal-body lab-spread tide pour">
    <section className="lab-controls">
    <LabTitle lab="pour">把壶里的水倒出一部分。两秒后，能留下五成到七成半吗？</LabTitle>
    <div className="payloads" style={{gridTemplateColumns:'repeat(3,1fr)'}}>
      {(Object.keys(shapes) as PourPlan['shape'][]).map(shape=><button key={shape}
        aria-pressed={draft.custom===undefined&&shape===draft.shape} onClick={()=>{
          draw(shapes[shape].layers.map(layer=>layer.join(' ')).join('\n\n'))
          launch({...draft,shape,custom:undefined,dx:undefined,baffles:undefined})
        }}>{shapes[shape].label}</button>)}
    </div>
    <div className="flight-inputs">
      <label>装水率<span className="tide-setting">{draft.fill}%</span>
        <input type="range" aria-label="装水率" aria-valuetext={draft.fill + '%'} min="45" max="90" step="1" value={draft.fill}
          onChange={e=>edit({...draft,fill:+e.currentTarget.value})}/></label>
      <label>倾倒力度<span className="tide-setting">{draft.impulse.toFixed(2)} N·m·s</span>
        <input type="range" aria-label="倾倒力度（角冲量）" aria-valuetext={draft.impulse.toFixed(2) + ' 牛米秒'} min="0" max="2.6" step=".05" value={draft.impulse}
          onChange={e=>edit({...draft,impulse:+e.currentTarget.value})}/></label>
    </div>
    <CavityImport apply={({layers,dx,baffles})=>{
      const custom=layers.map(layer=>layer.join(' ')).join('\n\n')
      draw(custom)
      launch({...draft,custom,dx,baffles,impulse:0})
    }}/>
    <details><summary>{plan.custom!==undefined?'自定义内腔已选用':'自定义内腔'}</summary>
      <p>从底层向上建模，层间留一空行。每层沿 Z 分行，用空格分隔，每行从左到右沿 X 排列。各层尺寸相同，每格边长 {((draft.dx??.065)*100).toFixed(2)} cm。</p>
      <p>点号为外部，# 为内腔。开孔格可用 &lt; &gt; v ^ f b，依次朝左、右、下、上、负 Z 和正 Z。开孔必须朝外。小容器建议先把角冲量调至 0。</p>
      {!!draft.baffles?.length&&<p>模型还有 {draft.baffles.length} 个内隔板面。手动重绘截面后会清除这些隔板。</p>}
      <textarea aria-label="内腔截面" maxLength={2600} spellCheck={false} value={custom}
        onChange={e=>draw(e.currentTarget.value)} rows={7}/>
      <button className="pour-use" onClick={()=>launch({...draft,custom,baffles:custom===draft.custom?draft.baffles:undefined})}>按截面试放</button>
    </details>
    <details className="cargo"><summary>装填与封口</summary>
      <p>装水率控制总装填体积。选油水时，油占装填体积的 20%。三相试样另含 30% 体积的冰，初温 0°C。</p>
      <div className="payloads" style={{gridTemplateColumns:'repeat(3,1fr)'}}>
        {(['water','oil','ice'] as const).map((load,index)=><button key={load} aria-pressed={(draft.load??'water')===load}
          onClick={()=>launch({...draft,load})}>{['清水','油水分层','油水与冰'][index]}</button>)}
      </div>
      <label><input type="checkbox" checked={!!draft.sealed} onChange={e=>launch({...draft,sealed:e.target.checked})}/> 封闭所有开口</label>
    </details>
    </section>
    <section className="lab-result">
    <div className="flight-profile" aria-busy={!run&&!error}>
      {error?<p role="alert">{error}</p>:run&&f?<div>
        <Finding title={current} value={(i / 60).toFixed(2) + ' s'}>
          {changed ? '仍显示上一次倾倒。重新倾转后再看水位。'
            : plan.sealed ? '开口都封住了。留意壶内的气压随水和冰怎样变化。'
            : '拖动壶身，换个角度看壶口和水面的位置。'}
        </Finding>
        <Tank run={run} i={i}/>
        <Measurements>
        <p>释放高度 17.5 cm · 角冲量 {plan.impulse.toFixed(2)} N·m·s · 做功 {run.work.toFixed(2)} J · {(i/60).toFixed(2)} s</p>
        <div className="tide-gauges"><span>壶内 <b>{f.v.kg.toFixed(3)} kg</b></span>
          <span>壶外 <b>{f.outside.toFixed(3)} kg</b></span><span>汇流 <b>{f.v.pendingKg.toFixed(3)} kg</b></span></div>
        {(!!plan.sealed||!!f.v.oilKg||!!f.v.spilledOilKg)&&<div className="tide-gauges">
          <span>壶内油 <b>{(f.v.oilKg??0).toFixed(3)} kg</b></span>
          <span>冰 <b>{(f.v.iceKg??0).toFixed(3)} kg</b></span>
          <span>气压 <b>{((f.v.pressurePa??0)/1000).toFixed(2)} kPa</b></span></div>}
        </Measurements>
        <ReplaySlider label="倾转时间轴" tick={i} end={120} seek={move}/>
        <div className="cascade-events">
          <button onClick={()=>move(0)}>释放</button>
          <button disabled={run.first<0} onClick={()=>move(run.first)}>出水 {run.first<0?'—':(run.first/60).toFixed(2)+' s'}</button>
          <button onClick={()=>move(120)}>末帧</button>
        </div>
        <div className="lab-verdict">{changed ? '上次结果' : '最终结果'}　末态保留 {(100 * run.retained).toFixed(1)}%。
          {run.ok ? '留量达标。' : plan.sealed ? '打开壶口再试试。' : run.retained > .75
            ? '水倒得太少，试着让壶再倾斜一点。' : '倒出的水太多了，下次轻一点。'}</div>
      </div>:<p role="status">正在倾倒容器…</p>}
    </div>
    {run&&<details><summary>查看地阵与质量收支</summary>
      <p>初装 {run.frames[0].v.kg.toFixed(3)} kg，累计流出 {f?.v.spilledKg.toFixed(3)} kg，回流 {f?.v.capturedKg.toFixed(3)} kg。
        全程水质量最大误差 {run.errorKg.toExponential(2)} kg。蓝色网格间距 10 cm。</p><pre>{run.source}</pre></details>}
    </section>
  </div>
    <div className="modal-actions">
      <button disabled={!run} onClick={()=>{if(!playing&&i===120)seek(0);play(!playing)}}>{playing?'暂停':'慢放倾转'}</button>
      <button className="primary" onClick={()=>launch(draft)}>编译并倾转</button>
    </div>
  </>
}
