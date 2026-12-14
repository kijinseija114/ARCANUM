import { memo, useMemo, useState } from 'react'
import { ChevronDown, DoorOpen, Footprints, Map, Navigation, X } from 'lucide-react'
import type { MenuProps } from '../Panels'
import { horizontal } from '../motion'
import { localPoint, outside, residence, type Chamber, type Door, type HomeStyle } from '../regions/doors'
import { Footpaths } from '../regions/imperial/navigation'
import { bridges, canal, courtGates, kiosks, lanes, pools, precinct } from '../regions/imperial/streets'
import type { FieldState } from '../session'
import './city.css'

const descriptions: Record<Chamber,string> = {
  throne: '登上白石御阶，沿朱红地毯走到殿内的鎏金御座。',
  archive: '西殿藏书直抵高窗。穿过两排木架，北面长案上摊着一卷书。',
  feast: '宫灯悬在宴席上方，穿过两列食案可以看见尽头的山水屏。',
  orrery: '从两座侧门中的任意一座穿过宫墙，去内苑看运转的浑天仪。',
  tea: '御道东侧的茶楼，窗边有六桌茶席和整墙彩瓷。',
  silk: '绸庄里陈列着各色锦缎。左手边的织机还绷着金线。',
  herbs: '循着药草的香气穿过药柜，柜台上摊着医书。',
  home: '单层小宅，屏风后面是卧房。',
  loft: '两层民居，沿木梯可上楼。',
}
const decor: Record<HomeStyle,string> = {
  tea: '茶席旁放着一柜藏书。', strings: '桌上搁着七弦琴，山水画前悬着一排风铃。',
  garden: '窗边的花架上摆满了盆景。', ink: '书案上的长卷已经落了红印。',
  porcelain: '彩釉瓷瓶从案上摆到陈列架。', textiles: '案边垂着绣布，木架上堆着彩绸。',
}
type City = NonNullable<FieldState['city']>
const transform = (x: number,z: number,yaw=0) => 'translate('+x+' '+z+') rotate('+(-yaw*180/Math.PI)+')'

function Roof({x,z,w,d,yaw,royal}:{x:number;z:number;w:number;d:number;yaw?:number;royal:boolean}) {
  const ridge = Math.max(.16,w-d*.79)
  return <g transform={transform(x,z,yaw)}>
    <rect x={-w+.35} y={-d+.53} width={w*2} height={d*2} fill="#402435" fillOpacity=".38" rx=".26"/>
    <rect x={-w} y={-d} width={2*w} height={2*d} fill={royal?'#ac462b':'#355564'} stroke="#512b2b" strokeWidth=".24" rx=".13"/>
    <path d={`M${-w} ${-d}H${w}L${ridge} 0H${-ridge}Z`} fill={royal?'#ffd688':'#95b7b5'}/>
    <path d={`M${-w} ${d}H${w}L${ridge} 0H${-ridge}Z`} fill={royal?'#c37c38':'#577a80'}/>
    <path d={`M${-w} ${-d}L${-ridge} 0L${-w} ${d}M${w} ${-d}L${ridge} 0L${w} ${d}M${-ridge} 0H${ridge}`}
      stroke={royal?'#fff1ac':'#e3d8b4'} fill="none" strokeWidth=".18"/>
  </g>
}

// Use the same metres and rotated footprints as the playable scene. Only
// the styling and the fine paper grid live in the chart.
const Plan = memo(function Plan({ city }: { city: City }) {
  return <g>
    <defs>
      <pattern id="city-grid" width="3" height="3" patternUnits="userSpaceOnUse">
        <path d="M3 0H0V3" stroke="#684727" opacity=".14" strokeWidth=".12" fill="none"/>
      </pattern>
      <pattern id="city-tide" width="2.4" height=".82" patternUnits="userSpaceOnUse">
        <rect width="2.4" height=".82" fill="#367782"/>
        <path d="M0 .42Q.6 0 1.2 .42T2.4 .42" stroke="#a6d1ae" strokeWidth=".13" fill="none"/>
      </pattern>
      <radialGradient id="city-vellum"><stop stopColor="#dfc695"/><stop offset="1" stopColor="#aa7956"/></radialGradient>
    </defs>
    <rect x="-42" y="-42" width="84" height="84" fill="url(#city-vellum)"/>
    <rect x="-40" y="-40" width="80" height="26.5" fill="#c2704e" fillOpacity=".38"/>
    <rect x="-42" y="-42" width="84" height="84" fill="url(#city-grid)"/>
    {lanes.map(({points,width},i) => <polyline key={i} points={points.join(' ')}
      stroke="#f9dfad" strokeWidth={width} fill="none" opacity=".72" strokeLinejoin="round"/>)}
    <path d="M0 -11V41M-41 0H40" stroke="#975442" strokeWidth="6.2"/>
    <path d="M0 -11V41M-41 0H40" stroke="#fae1aa" strokeWidth="5.56"/>
    <circle r="5.18" fill="#a43c31" stroke="#fff0c1" strokeWidth=".34"/>
    <circle r="4.23" fill="#ebba77" stroke="#632924" strokeWidth=".18"/>
    <path d="M0 -4L1 -1L4 0L1 1L0 4L-1 1L-4 0L-1 -1Z" fill="#8b3227"/>
    {city.walls.map(({x,z,halfX:w,halfZ:d,yaw,height},i) => {
      if (w>2 && d>1.7) return <Roof key={i} x={x} z={z} yaw={yaw} w={w} d={d} royal={z<-11}/>
      if (w<.34 && d<.34) return null
      if (w<1 && height>4 && d>.55) return <g key={i} transform={transform(x,z)}>
        <circle r="1.26" fill="#435747"/><circle r="1.01" cx="-.21" cy="-.27" fill={i%2 ? '#c66a37':'#70895b'}/>
      </g>
      return <rect key={i} transform={transform(x,z,yaw)} x={-w} y={-d} width={2*w} height={2*d}
        fill={d<1 && w<2 ? '#a64328' : '#774638'} stroke="#552d2a" strokeWidth=".14" rx=".1"/>
    })}
    <g fill="url(#city-tide)" stroke="#365967" strokeWidth=".23">
      <rect x={canal.x-canal.radius} y={canal.start} width={canal.radius*2} height={canal.end-canal.start}/>
      {pools.map(p=><rect key={p.x} x={p.x-p.halfX} y={p.z-p.halfZ} width={2*p.halfX} height={2*p.halfZ}/>)}
    </g>
    {bridges.map(b => <g transform={transform(canal.x,b.z)} key={b.z}>
      <rect x="-2.48" y={-b.depth/2} width="4.96" height={b.depth} fill="#edb76e" stroke="#813a2b" strokeWidth=".27"/>
      {[-2,-1,0,1,2].map(x => <path key={x} d={'M'+x+' '+(-b.depth/2)+'v'+b.depth} stroke="#97532e" strokeWidth=".1"/>)}
    </g>)}
    {kiosks.map(p=><Roof key={p.x} {...p} w={3.66} d={3.66} royal={false}/>)}
    {courtGates.map(p=><Roof key={p.x} {...p} w={3.61} d={1.57} royal={false}/>)}
    <g fill="#41212c" fontWeight="bold" fontFamily="var(--serif)" textAnchor="middle" fontSize="2.01">
      <text x="-30" y=".74" letterSpacing=".38">西门大街</text>
      <text x="17" y=".74" letterSpacing=".38">东桥大街</text>
      <text x="0" y="-24.82" letterSpacing=".72">内 苑</text>
      <text x="0" y="36.79" letterSpacing=".6">南门</text>
      {courtGates.map(p=><text key={p.x} x={p.x} y={p.z+4.03}>{p.x<0?'西阙':'东阙'}</text>)}
    </g>
    <g transform="translate(-35 -34)">
      <circle r="3.67" fill="#412a32" stroke="#ecc589" strokeWidth=".25"/>
      <path d="M0 -3L2.19 2.17L0 .88L-2.19 2.17Z" fill="#ffce83"/>
      <text y="-4" textAnchor="middle" fill="#44262a" fontWeight="bold" fontSize="1.96">北</text>
    </g>
    <rect x="-41.48" y="-41.48" width="82.96" height="82.96" fill="none" stroke="#f8e6ac" strokeWidth=".16"/>
  </g>
})

function labelAt(d: Door) {
  return localPoint(d,0,d.z<-12 ? -4.11 : -2.02)
}

export function CityMap({info,session}:MenuProps) {
  const city=info.city!
  const [target,setTarget]=useState(info.address ?? info.door ?? info.room?.door ?? city.doors[0])
  const here=info.room?.door.id===target.id
  const arrived=!info.room && info.door?.id===target.id
  const stop=target.id===info.address?.id
  const at=info.room ? outside(info.room.door) : info.position
  const plan=useMemo(()=>new Footpaths(city,city.props),[city])
  const path=useMemo(()=>{
    plan.guide(outside(target))
    return plan.route(at)
  },[at,plan,target])
  const length=path.reduce((sum,p,i)=>sum+(i?horizontal(p,path[i-1]):0),0)
  const points=path.map(p => p.x+','+p.z).join(' ')
  const streets=Array.from(new Set(city.doors.map(d=>d.street)))
  const locals=city.doors.filter(d=>residence(d.kind))
  const places=city.doors.filter(d=>!residence(d.kind))
  const close=()=>session.input.open()
  return <div className="city-body">
    <section className="city-map" aria-label="皇城街道与建筑">
      <div className="city-plan">
        <svg viewBox="-42 -42 84 84" aria-hidden="true">
          <Plan city={city}/>
          {!here && <g strokeLinejoin="round" fill="none" strokeLinecap="round">
            <polyline points={points} stroke="#43232a" strokeWidth=".91"/>
            <polyline points={points} stroke="#ffec74" strokeDasharray="1.06 .58" strokeWidth=".55"/>
            <circle cx={target.x} cy={target.z} r=".93" fill="#ffdf66" stroke="#43232a" strokeWidth=".28"/>
          </g>}
          <g transform={transform(at.x,at.z,info.room ? outside(info.room.door).yaw : info.yaw)}>
            <circle r="1.97" fill="#154451" stroke="#fff6d4" strokeWidth=".27"/>
            <path d="M0 -1.73L1.24 1.29L0 .68L-1.24 1.29Z" fill="#87ffff"/>
          </g>
        </svg>
        {city.doors.map(d=>{
          const p=labelAt(d), home=residence(d.kind)
          return <button key={d.id} aria-label={'查看'+d.name} data-building={d.id} data-home={home} title={d.street+' · '+d.name}
            style={{left:(p.x+42)/.84+'%',top:(p.z+42)/.84+'%'}} aria-pressed={target.id===d.id}
            onClick={()=>setTarget(d)}>
            {home ? <i/> : <b>{d.name}</b>}
          </button>
        })}
      </div>
    </section>
    <aside className="city-index">
      <div className="city-here"><Navigation size={15}/>{info.room ? '门外' : '当前位置'} · {info.room?.door.street ?? precinct(at.x,at.z)}</div>
      <div className="city-entry" aria-live="polite">
        <div><span>{target.street}</span><small>{here ? '室内' : arrived ? '已到门前' : !path.length ? '回到街上接续' : '步行约 '+Math.max(1,Math.round(length))+' 米'}</small></div>
        <h3>{target.name}</h3>
        <p>{descriptions[target.kind]}{target.decor && decor[target.decor]}</p>
      </div>
      <div className="city-tours">
        <h4>王宫与商铺</h4>
        <div>{places.map(d=><button key={d.id} aria-pressed={d.id===target.id} onClick={()=>setTarget(d)}>{d.name}</button>)}</div>
      </div>
      <label className="city-places">
        <select aria-label="按街巷选择建筑" value={target.id}
          onChange={e=>setTarget(city.doors.find(d=>d.id===e.target.value)!)}>
          {streets.map(street=><optgroup key={street} label={street}>
            {city.doors.filter(d=>d.street===street).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
          </optgroup>)}
        </select>
        <ChevronDown size={17}/>
      </label>
      <div className="city-actions">
        {!here && <button className="city-guide" onClick={()=>session.findAddress(stop ? undefined : target.id)}>
          {stop ? <X size={17}/> : <Footprints size={17}/>}{stop ? '停止引路' : info.room ? '出门并引路' : '标记步行路线'}
        </button>}
        {info.room && <button className={here?'city-guide':''} onClick={()=>void session.leaveRoom()}><DoorOpen size={17}/>回到门外</button>}
        {info.room && !!(info.active || info.prepared || info.gesture) && <small>出门将解除当前法术</small>}
        <button onClick={()=>session.input.open('atlas')}><Map size={16}/>世界地图</button>
      </div>
      <p className="city-note">{locals.length} 处民宅可进入。选择屋顶上的金点，或从名录里查找。到门前按 G 或点进门提示。</p>
      <button className="city-resume" onClick={close}>继续探索</button>
    </aside>
  </div>
}
