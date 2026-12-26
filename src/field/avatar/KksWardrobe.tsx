import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Loadout } from '../equipment'
import { areas, coats, colourArea, crowns, fabrics, followGear, localWardrobe, outfits,
  inheritedColour, paintAreas, parentArea, pieceNames, pieces, slots, wardrobe,
  type Appearance, type Fabric, type PaintArea, type Slot, type Style } from './wardrobe'
import './kksWardrobe.css'

const angles = { gear: '半身', face: '面部', front: '全身', back: '背面' }
const expressions = { face:'自然', focus:'凝神', half:'半睁', blink:'闭眼' }
function followLabel(area: PaintArea) {
  const parent = parentArea[area]
  return parent ? '随' + paintAreas[parent] : '随全身'
}

export function KksWardrobe({ children, draft, dressing }: { children: ReactNode; draft: Loadout; dressing: boolean }) {
  const { current, loading, missing, fabric = 'original', style = followGear, saved,
    slot = 'first', book, writeFailed } =
    useSyncExternalStore(wardrobe.subscribe, wardrobe.read)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<keyof typeof angles>('gear')
  const [expression, setExpression] = useState<keyof typeof expressions>('face')
  const portrait = current === 'elaina' && view === 'face'
  const frame = portrait ? expression : view
  const [tailoring, setTailoring] = useState(false)
  const [area, setArea] = useState<PaintArea | 'all'>('all')
  const tone = area === 'all' ? fabric : style.dyes?.[area]
  const tinted = areas.filter(id => style.dyes?.[id]).length
  const mixed = pieceNames.filter(id => style[id] && style[id] !== 'auto').length
  const baseline = saved?.style ?? followGear
  const changed = style.coat !== baseline.coat || style.crown !== baseline.crown ||
    fabric !== (saved?.fabric ?? 'original') ||
    areas.some(id => style.dyes?.[id] !== baseline.dyes?.[id]) ||
    pieceNames.some(id => (style[id] ?? 'auto') !== (baseline[id] ?? 'auto'))
  const makeDefault = !!book && slot !== book.active
  const rotation = useRef({ start: 0, angle: 0, frame: 0 })
  useLayoutEffect(() => {
    const control = rotation.current
    control.angle = 0
  }, [current, view])
  useLayoutEffect(() => {
    const control = rotation.current
    if (canvas.current) wardrobe.preview(canvas.current, draft, frame, control.angle)
    return () => {
      cancelAnimationFrame(control.frame)
      control.frame = 0
    }
  }, [current, draft, frame, fabric, style])
  function orbit(angle: number) {
    const control = rotation.current
    control.angle = angle
    if (!control.frame) control.frame = requestAnimationFrame(() => {
      control.frame = 0
      if (canvas.current) wardrobe.preview(canvas.current, draft, frame, control.angle)
    })
  }
  if (!localWardrobe()) return <div className="v-kit-preview"><div>{children}<h3>旅行法师</h3></div></div>
  return <>
  <div className="v-kit-preview"><div>
  {current === 'native' ? children : <div className="v-kks-model">
    <canvas className="v-kit-art" ref={canvas} width={576} height={576} aria-label={outfits[current] + '预览'}
      title="拖动或按左右键旋转，双击或按 Home 复位" tabIndex={0}
      aria-description="拖动或按左右键旋转，双击或按 Home 复位"
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        rotation.current.start = rotation.current.angle - Math.PI*2*e.clientX/e.currentTarget.clientWidth
      }}
      onPointerMove={e => {
        if (e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId))
          orbit(rotation.current.start + Math.PI*2*e.clientX/e.currentTarget.clientWidth)
      }}
      onDoubleClick={() => orbit(0)}
      onKeyDown={e => {
        if (!['ArrowLeft','ArrowRight','Home'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        orbit(e.key === 'Home' ? 0 : rotation.current.angle + (e.key === 'ArrowLeft' ? -1 : 1)*Math.PI/12)
      }}/>
    {dressing && current === 'elaina' && <div className="v-kks-fabric" role="group" aria-label="衣装染色">
      <span>{area === 'all' ? '全身' : paintAreas[area]}</span>
      {(Object.keys(fabrics) as Fabric[]).map(id =>
        <button key={id} data-tone={id} aria-pressed={id === tone}
          aria-label={fabrics[id]} title={fabrics[id] + ' · 保存搭配后保留'}
          onClick={() => area === 'all' ? wardrobe.dye(id) : wardrobe.wear(colourArea(style,area,id))}/>)}
      {area !== 'all' && <button className="v-kks-link" aria-pressed={tone === undefined}
        title={followLabel(area) + ' · ' + fabrics[inheritedColour(area,style) ?? fabric]}
        aria-label={followLabel(area) + '染色'}
        onClick={() => wardrobe.wear(colourArea(style,area))}>跟随</button>}
    </div>}
    <div className="v-kks-views" role="group" aria-label="试穿视角">
      {(Object.keys(angles) as (keyof typeof angles)[]).map(angle =>
        <button key={angle} aria-pressed={angle === view}
          onClick={() => angle === view ? orbit(0) : setView(angle)}>{angles[angle]}</button>)}
    </div>
  </div>}
    <h3>{outfits[current]}</h3>
  </div></div>
  {dressing && <div className="v-kit-wardrobe">
    {portrait && <div role="group" aria-label="预览表情" className="v-kks-expressions">
      {(Object.keys(expressions) as (keyof typeof expressions)[]).map(id =>
        <button key={id} aria-pressed={expression === id} onClick={() => setExpression(id)}>
          {expressions[id]}
        </button>)}
    </div>}
    <h3>角色</h3>
    <div role="group" aria-label="本机角色外观">
      {(Object.keys(outfits) as Appearance[]).map(id =>
        <button key={id} aria-pressed={current === id} aria-busy={loading === id}
          onClick={() => wardrobe.select(id)}>{outfits[id]}</button>)}
    </div>
    {current === 'elaina' && <>
    <h3>外观 <small>仅改变穿着，装备属性照旧</small></h3>
    <div role="group" aria-label="伊蕾娜外观" className="v-kks-tailor">
      <label>衣装<select value={style.coat} disabled={!!loading}
        onChange={e => wardrobe.wear({ ...style, coat: e.target.value as Style['coat'] })}>
        {Object.entries(coats).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>头饰<select value={style.crown} disabled={!!loading}
        onChange={e => wardrobe.wear({ ...style, crown: e.target.value as Style['crown'] })}>
        {Object.entries(crowns).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    <div role="group" aria-label="独立部件" className="v-kks-tailor" id="v-kks-parts" hidden={!tailoring}>
      {pieceNames.map(id => <label key={id}>{pieces[id].name}
        <select value={style[id] ?? 'auto'} disabled={!!loading}
          onChange={e => wardrobe.wear({ ...style, [id]: e.target.value })}>
          {Object.entries(pieces[id].items).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>)}
      <button disabled={!mixed || !!loading} onClick={() =>
        wardrobe.wear({ coat:style.coat, crown:style.crown, ...(style.dyes && { dyes:style.dyes }) })}>
        部件随衣装
      </button>
    </div>
    <h3>搭配与染色</h3>
    <div role="group" aria-label="搭配和染色" className="v-kks-tailor">
      <label>搭配<select value={slot} disabled={!!loading}
        onChange={e => wardrobe.switchSlot(e.target.value as Slot)}>
        {slots.map((id,i) => {
          const look = book?.looks[id]
          return <option key={id} value={id}>0{i+1} · {look ? coats[look.style.coat] : '未存'}</option>
        })}
      </select></label>
      <label>染色<select value={area} disabled={!!loading}
        onChange={e => setArea(e.target.value as PaintArea | 'all')}>
        <option value="all">全身</option>
        {areas.map(id => <option key={id} value={id}>{paintAreas[id]} · {style.dyes?.[id] ?
          fabrics[style.dyes[id]] : followLabel(id)}</option>)}
      </select></label>
    </div>
    <div className="v-kks-looks">
      <button aria-expanded={tailoring} aria-controls="v-kks-parts" onClick={() => setTailoring(!tailoring)}>
        {tailoring ? '收起部件' : '混搭部件'}{mixed ? ' · ' + mixed : ''}
      </button>
      <button disabled={!changed || !!loading} onClick={wardrobe.restore}>{saved ? '穿回已存' : '还原外观'}</button>
      <button disabled={(!changed && !makeDefault) || !!loading} onClick={wardrobe.save}
        title="保存到当前搭配，下次进村时穿戴">保存搭配</button>
    </div>
    </>}
    <p aria-live="polite" className={missing || writeFailed ? 'v-kit-warning' : ''}>
      {loading ? '正在载入' + outfits[loading] + '…' : missing ?
        '未载入本机' + outfits[missing] + '，保留' + outfits[current] + '。' :
        current === 'native' ? '切换角色不改属性。其他角色需本机 KKS 模型。' :
        current === 'elaina' ? writeFailed ? '本机存储不可用，搭配仅本次进村生效。' :
          fabrics[fabric] + (tinted ? ' · 分色 ' + tinted : '') + ' · ' +
          (changed ? '未保存' : makeDefault ? '保存后默认穿戴' : saved ? '已存本机' : '跟随装备') :
        outfits[current] + ' · 衣装和头饰只影响属性。'}
    </p>
  </div>}
  </>
}
