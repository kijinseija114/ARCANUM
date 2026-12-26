import { Finding, LabTitle, Measurements } from './LabNotebook'
import { useEffect, useState } from 'react'
import { Play, RotateCcw } from 'lucide-react'
import { JOULES_PER_MP, PROPERTIES, SUBSTANCE } from '../contracts'
import { heatLimit, measureLab, presets, specimens, type LabRecipe, type LabResult, type Sample } from './materials'
import { energy, materialNames, percent, stateOf, temperature } from './matterReading'
import { format, message } from './ui'

function Temperatures({ result }: { result: LabResult }) {
  const { readings, peak, specimen, matter, fragments, sink, mana } = result
  const temperatures = readings.flatMap(r => [r.sample, r.sink]).filter((v): v is number => v !== undefined)
  const min = Math.min(-10, ...temperatures)
  const max = Math.max(30, ...temperatures)
  const x = (tick: number) => 58 + tick / 420 * 474
  const y = (v: number) => 107 - (v - min) / (max - min) * 94
  const curve = (key: 'sample' | 'sink') => readings.map(r =>
    r[key] === undefined ? '' : x(r.tick).toFixed(1) + ',' + y(r[key]).toFixed(1)).join(' ')
  const events = [matter.ignitions && '已引燃', matter.melts ? '完全熔化' :
    (specimen.meltFraction || sink?.meltFraction) && '部分熔化',
    matter.transferJ > 0 && '法术传热 ' + energy(matter.transferJ),
    matter.contactJ >= .05 && '接触传热 ' + energy(matter.contactJ),
    matter.evaporatedKg > 0 && '汽化 ' + (matter.evaporatedKg * 1000).toFixed(1) + ' g',
    matter.fractures && '破裂 · ' + fragments + ' 块碎片']
  const title = matter.fractures ? '试样裂开了' : matter.ignitions ? '木箱着火了'
    : matter.evaporatedKg > 0 ? '有一部分水变成了蒸汽' : matter.melts ? '试样中出现了液体'
    : (specimen.meltFraction || sink?.meltFraction) ? '材料正在熔化'
    : matter.transferJ > 0 || matter.contactJ > .05 ? '冰带走了热量' : '试样保持完整'
  const note = matter.fractures ? '收集到 ' + fragments + ' 块碎片。把下压速度调到零，可以比较静置时的结果。'
    : matter.chemicalJ > 0 ? '点燃后，木箱本身也会放热。试着降低起初的加热量。'
    : matter.transferJ > 0 ? '法术把热量送给了冰。把传热调到零，再贴放冰块试试。'
    : matter.contactJ > .05 ? '材料贴在一起，热量也能从较热的一侧传到较冷的一侧。'
    : specimen.material === 'Ice' ? '冰融化时仍然吸热，温度却可以暂时不变。'
    : '同样的热量，落在不同质量、不同材质的物体上，升温幅度会不同。'
  return <>
    <Finding title={title} value={'峰温 ' + temperature(peak)}>{note}</Finding>
    <svg viewBox="0 0 552 135" role="img" aria-label="试样温度随时间变化，横轴为秒，纵轴为摄氏度">
      <g fontSize="13" fill="#acbfd4">
        {[0, 2, 4, 6, 7].map(t => <g key={t}>
          <line x1={x(t*60)} x2={x(t*60)} y1="12" y2="107" stroke="#283c51"/>
          <text x={x(t*60)} y="128" textAnchor="middle">{t} s</text>
        </g>)}
        {[min, max].map(v => <g key={v}>
          <text x="50" y={y(v)+4} textAnchor="end">{Math.round(v)}°</text>
          <path d={`M58 ${y(v)}H532`} stroke="#314860"/>
        </g>)}
      </g>
      <line x1={x(30)} x2={x(30)} y1="12" y2="107" stroke="#dec88e" strokeDasharray="3 3"/>
      <polyline points={curve('sample')} fill="none" stroke="#ffcf81" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      {sink && <polyline points={curve('sink')} fill="none" stroke="#77d7ff" strokeDasharray="6 3"
        strokeWidth="2" vectorEffect="non-scaling-stroke"/>}
    </svg>
    <div className="lab-legend">
      <span>试样 {temperature(specimen.temperatureC)} · {stateOf(specimen)}
        {specimen.meltFraction !== undefined && specimen.meltFraction > 0 && ' · 熔化 ' + percent(specimen.meltFraction)}</span>
      {sink && <span>冰块 {temperature(sink.temperatureC)} · 熔化 {percent(sink.meltFraction ?? 0)}</span>}
    </div>
    <Measurements>
    <p>{events.filter(Boolean).join('　') || '无相变或破裂'} · 实测 7 秒</p>
    <div className="flight-stats">
      <span>生成费用<b>{format(matter.creationMana)} MP</b></span>
      <span>{specimen.material === 'Wood' ? '燃料放热' : '实际加热'}
        <b>{energy(specimen.material === 'Wood' ? matter.chemicalJ : matter.heatingJ)}</b></span>
      <span>完整度<b>{percent(specimen.integrity ?? 1)}</b></span>
      <span>全程消耗<b>{format(mana)} MP</b></span>
    </div>
    </Measurements>
  </>
}

export function MaterialLab({ recipe, adjust, experiment }: {
  recipe: LabRecipe; adjust(recipe: LabRecipe): void; experiment(text: string, recipe: LabRecipe): void
}) {
  const [run, show] = useState<{ recipe: LabRecipe; value?: LabResult; error?: string }>()
  const { material, heat, transfer, speed, contact } = recipe
  const limit = heatLimit(recipe)
  function changeSink(update: Partial<LabRecipe>) {
    const next = { ...recipe, ...update }
    adjust({ ...next, heat: Math.min(heat, heatLimit(next)) })
  }
  const substance = SUBSTANCE[material]
  useEffect(() => {
    const abort = new AbortController()
    const timer = setTimeout(() => {
      void measureLab(recipe, abort.signal).then(
        value => { if (!abort.signal.aborted) show({ recipe, value }) },
        error => { if (!abort.signal.aborted) show({ recipe, error: message(error) }) },
      )
    }, 110)
    return () => { abort.abort(); clearTimeout(timer) }
  }, [recipe])
  const pending = run?.recipe !== recipe
  const result = pending ? undefined : run?.value
  return <>
    <div className="modal-body material-lab lab-spread">
      <section className="lab-controls">
      <LabTitle lab="materials">{specimens[material].hint}</LabTitle>
      <div className="payloads specimens" role="group" aria-label="材料预设">
        {(Object.keys(presets) as Sample[]).map(key =>
          <button key={key} aria-pressed={material === key} onClick={() => adjust(presets[key])}>
            {materialNames[SUBSTANCE[key]]}<small>{specimens[key].lesson}</small>
          </button>)}
      </div>
      <div className="flight-inputs lab-inputs">
        <label>加热量<output>{format(heat)} MP</output>
          <input aria-label="加热量" aria-valuetext={heat + ' 点法力'} type="range" min="0" max={limit} step="100" value={heat}
            onChange={e => adjust({ ...recipe, heat: e.target.valueAsNumber })}/>
          <small>{energy(heat * JOULES_PER_MP)} · 0.5 s 注入</small>
        </label>
        <label>传热给冰块<output>{transfer} MP</output>
          <input aria-label="传热给冰块" aria-valuetext={transfer + ' 点法力'} type="range" min="0" max="512" step="8" value={transfer}
            onChange={e => changeSink({ transfer: e.target.valueAsNumber })}/>
          <small>{transfer ? '最多 ' + energy(transfer * 256) + ' · 2 s 转移' : '法术传热已关闭'}</small>
        </label>
        {material !== 'Cube' && <label>下压速度<output>{speed} m/s</output>
          <input aria-label="下压速度" aria-valuetext={speed + ' 米每秒'} type="range" min="0" max="48" value={speed}
            onChange={e => adjust({ ...recipe, speed: e.target.valueAsNumber })}/>
          <small>{speed ? '从 3.7 m 下落' : '从台面静置'}</small>
        </label>}
      </div>
      <label className="vent-control"><input type="checkbox" checked={!!contact}
        onChange={e => changeSink({ contact: e.target.checked })}/>
        贴放冰块<span>接触传热，制冰另耗法力</span></label>
      <details><summary>比热与法力上限</summary><div className="lab-parameters">
        {substance !== 'Plasma' && substance !== 'Field' &&
          <span>固相比热 {format(PROPERTIES[substance].cp)} J/(kg·K)</span>}
        <span>预留生成与维持费，加热上限 {format(limit)} MP</span>
      </div></details>
      </section>
      <section className="lab-result">
      <section className="flight-profile lab-profile" aria-busy={pending} aria-label="材料实测">
        {result ? <Temperatures result={result}/> : pending
          ? <p role="status">正在模拟七秒的材料变化…</p> : <p role="alert">{run?.error}</p>}
      </section>
      <p className="lab-footnote">编译时新建法术，原草稿会备份到法术库。</p>
      </section>
    </div>
    <footer>
      <button className="btn" onClick={() => adjust(presets[material])}><RotateCcw size={15}/>还原</button>
      <button className="btn gold" disabled={!result} onClick={() => result && experiment(result.source, recipe)}>
        <Play size={15}/>编译并实验</button>
    </footer>
  </>
}
