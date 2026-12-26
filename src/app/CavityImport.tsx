import { useMemo, useRef, useState } from 'react'
import { detectCavity, type Cavity, type Triangles, type UpAxis } from '../world/cavity'
import { meshSample } from './cavity-samples'
import { meshBytes, parseLocalMesh } from './local-mesh'
import './cavity.css'

const examples={side:'侧口弯壶',sealed:'密闭方罐',cup:'敞口方杯'}
const direction:Record<string,string>={'<':'←','>':'→','v':'−Y','^':'+Y','f':'↑','b':'↓'}

function Section({data}:{data:Cavity}) {
  const aperture=data.layers.findIndex(layer=>layer.some(r=>/[^.#]/.test(r)))
  const [slice,pick]=useState(aperture<0?Math.floor(data.layers.length/2):aperture)
  const rows=data.layers[slice]
  const width=rows[0].length,height=rows.length
  const h=Math.max(5,width,height)
  return <div className="cavity-section">
    <svg role="img" aria-label="从上方观察的内腔水平切片" viewBox={[(width-h)*10,(height-h)*10,h*20,h*20].join(' ')}>
      {rows.map((row,z)=>[...row].map((c,x)=><g key={x+'-'+z} transform={'translate('+20*x+' '+20*z+')'}>
        <rect x="1" y="1" width="18" height="18" rx="2" fill={c==='.'?'#1d3040':c==='#'?'#27799d':'#f7cb85'}/>
        {direction[c]&&<text x="10" y="13" textAnchor="middle" fill="#102236" fontSize="10" fontWeight="bold">{direction[c]}</text>}
      </g>))}
      {data.baffles.map(({x,y,z,axis},key)=>y===slice&&<path key={key}
        d={axis===0?'M20 0v20':axis===2?'M0 20h20':'M2 18L18 2'} transform={'translate('+x*20+' '+z*20+')'}
        fill="none" stroke="#ffc8b4" strokeWidth="2.4"/>)}
    </svg>
    <div>
      <div className="flight-caption"><strong>容量约 {data.capacityL.toFixed(2)} L</strong><span>{data.count} 格</span></div>
      <div>开放 {data.vented} 腔 · 密闭 {data.sealed} 腔 · {data.openings} 个开口面</div>
      {!!data.baffles.length&&<div>粉线标出内隔板，共 {data.baffles.length} 面</div>}
      <div>格距 {(100*data.dx).toFixed(2)} cm · 长边采样 {data.resolution} 格</div>
      <label>内腔水平切片　{slice+1} / {data.layers.length}
        <input type="range" aria-label="内腔水平切片" value={slice} min={0} max={data.layers.length-1}
          aria-valuetext={'第 ' + (slice + 1) + ' 层，共 ' + data.layers.length + ' 层'}
          disabled={data.layers.length===1} onChange={e=>pick(e.currentTarget.valueAsNumber)}/>
      </label>
      <span>蓝色为内腔，金色为开口。右为 +X，下为 +Z。</span>
    </div>
  </div>
}

export function CavityImport({apply}:{apply:(c:Cavity)=>void}) {
  const panel=useRef<HTMLDetailsElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  const seq=useRef(0)
  const [model,choose]=useState<{kind?:keyof typeof examples;mesh:Triangles}>(()=>({kind:'side',mesh:meshSample('side')}))
  const [length,scale]=useState(40),[axis,orient]=useState<UpAxis>('Y'),[resolution,limit]=useState(10)
  const [issue,fail]=useState(''),[busy,read]=useState(false)
  async function importFile(file:File) {
    const id=++seq.current
    read(true);fail('')
    try {
      if(file.size>meshBytes) throw new Error('请选择 12 MiB 以内的本地模型')
      const data=await file.arrayBuffer()
      if(seq.current===id) choose({mesh:parseLocalMesh(file.name,data)})
    } catch(e) { if(seq.current===id) fail(e instanceof Error ? e.message : '无法读取该文件') }
    finally { if(seq.current===id) read(false) }
  }
  const result=useMemo(()=>{
    try { return {data:detectCavity(model.mesh,length/100,axis,resolution)} }
    catch(e) {return {error:e instanceof Error ? e.message : '无法识别模型'}}
  },[model,length,axis,resolution])
  const preview=result.data
  return <details className="cavity" ref={panel}>
    <summary>从模型识别内腔</summary>
    <p>选用样件或打开本地 OBJ、STL、静态 GLB（≤ 12 MiB）。只在本机内存中读取几何，不上传文件。</p>
    <div className="payloads">
      {(Object.keys(examples) as (keyof typeof examples)[]).map(k=><button key={k} aria-pressed={model.kind===k&&!busy&&!issue}
        onClick={()=>{
          seq.current++;read(false);fail('')
          if(picker.current) picker.current.value=''
          choose({kind:k,mesh:meshSample(k)})
        }}>{examples[k]}</button>)}
    </div>
    <input ref={picker} type="file" aria-label="本地容器模型" accept=".obj,.stl,.glb"
      onChange={e=>{const file=e.currentTarget.files?.[0];if(file) void importFile(file)}}/>
    <div className="cavity-select">
      <label>向上轴<select value={axis} onChange={e=>orient(e.currentTarget.value as UpAxis)}>
        {['Y','Z','X'].map(a=><option key={a}>{a}</option>)}</select></label>
      <label>最长边<select value={length} onChange={e=>scale(+e.currentTarget.value)}>
        {[20,30,40,60,90].map(l=><option key={l} value={l}>{l} cm</option>)}</select></label>
      <label>采样上限<select value={resolution} onChange={e=>limit(+e.currentTarget.value)}>
        {[6,8,10,12].map(r=><option key={r} value={r}>{r} 格</option>)}</select></label>
    </div>
    {busy?<p role="status">正在读取本地模型…</p>:issue||!preview?<p role="alert">{issue||result.error}</p>:<>
      <Section key={[model.kind,model.mesh.length,length,axis,resolution,preview.layers.length,
        preview.layers.findIndex(layer=>layer.some(r=>/[^.#]/.test(r)))].join('-')} data={preview}/>
      <p>细孔和薄壁可能在采样时消失。核对切片后试放，结果可在「自定义内腔」中修改。</p>
      <button className="pour-use" onClick={()=>{
        apply(preview)
        if(panel.current) panel.current.open=false
      }}>零冲量试放</button>
    </>}
  </details>
}
