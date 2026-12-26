import { useEffect, useState } from 'react'
import { Play, RotateCcw } from 'lucide-react'
import { JOULES_PER_MP } from '../contracts'
import { compose, initialRecipe, materials, measure, type Recipe } from './ballistics'
import { MaterialLab } from './MaterialLab'
import { CascadeLab } from './CascadeLab'
import { ReigniteLab } from './ReigniteLab'
import { BuoyLab } from './BuoyLab'
import { TideLab } from './TideLab'
import { AmberLab } from './AmberLab'
import { HydraulicLab } from './HydraulicLab'
import { PourLab } from './PourLab'
import { DeltaLab } from './DeltaLab'
import { presets, type LabRecipe } from './materials'
import { Finding, LabNotebook, LabTitle, Measurements, type Lab } from './LabNotebook'
import './ballistics.css'
import './lab-notebook.css'

type Flight = Awaited<ReturnType<typeof measure>>

function Profile({ flight, recipe }: { flight: Flight; recipe: Recipe }) {
  const { path, contact, speed, elapsed, physics } = flight
  const end = path.at(-1)!
  const length = Math.max(5, ...path.map(p => 4 - p.z))
  const height = Math.max(3.4, ...path.map(p => p.y))
  const x = (z: number) => 22 + (4 - z) * 516 / length
  const y = (h: number) => 168 - h * 133 / height
  const side = end.x > path[0].x ? '右' : '左'
  const drift = Math.abs(end.x - path[0].x)
  const hit = contact === '命中晶体'
  const note = contact === '落地' ? '弹体先落地了。试着抬高杖尖，或增加发射动能。'
    : hit && recipe.wind && drift > .01 ? '从侧面看不出横移，弹体实际向' + side + '偏了 ' + Math.round(drift * 100) + ' 厘米。'
    : hit ? '点与点越近，弹体飞得越慢。换成' + (recipe.material === 'Stone' ? '等离子体' : '岩石') + '，比较杖端的反冲。'
    : contact === '未接触' ? '两秒内没有碰到目标。试着减小偏转，或者调高初速。'
    : '弹体碰到了别的物体。调整发射方向再试。'
  return <>
    <Finding title={contact} value={elapsed.toFixed(2) + ' s'}>{note}</Finding>
    <svg className="lab-arc" viewBox="0 0 560 206" role="img" aria-label="侧视实测弹道，虚线指向四米外的晶体中心">
      {[0, 1, 2, 3, 4, 5].map(i => <path key={i} d={`M${22 + i * 103.2},12V168`} stroke="#2a405a"/>)}
      <path d="M22 168H538" stroke="#58718c"/>
      <path d={`M22 ${y(1.4)} L${x(0)} ${y(1.65)}`} stroke="#8293ad" strokeDasharray="4 5"/>
      <path d={`M${x(0)} ${y(2.925)} L${x(-.76)} ${y(1.65)} L${x(0)} ${y(.375)} L${x(.76)} ${y(1.65)} Z`}
        fill="#68c7ff22" stroke="#68c7ffbb"/>
      <path d={`M${x(.76)} ${y(1.65)}H${x(-.76)}M${x(0)} ${y(.375)}L${x(.31)} ${y(1.65)}L${x(0)} ${y(2.925)}L${x(-.31)} ${y(1.65)}Z`}
        fill="#72d7f536" stroke="#68c7ff99"/>
      <path d={`M3 ${y(1.4) + 21}l14-16 3 4-13 15M22 ${y(1.4)-8}l6 8-6 8-6-8Z`} fill="#dda96b44" stroke="#f1c97f"/>
      <polyline points={path.map(p => x(p.z) + ',' + y(p.y)).join(' ')} fill="none" stroke="#f6cc85" strokeWidth="2"/>
      {path.map((p, i) => <circle key={i} cx={x(p.z)} cy={y(p.y)} r={p === end ? 4 : 1.8} fill="#ffdfa7"/>)}
      <circle cx={x(end.z)} cy={y(end.y)} r="8" fill="none" stroke="#ffdc98" strokeOpacity=".6"/>
      <g fill="#b5cbdb" fontSize="14"><text x="22" y="190">杖尖</text>
        <text x={x(0)} y="190" textAnchor="middle">4 m</text>{length > 5.2 && <text x="538" y="190" textAnchor="end">{length.toFixed(1)} m</text>}</g>
    </svg>
    <div className="lab-main-values">
      <span>初速<b>{Math.sqrt(2 * recipe.energy / materials[recipe.material].mass).toFixed(1)} m/s</b></span>
      <span>杖端反冲<b>{Math.sqrt(2 * recipe.energy * materials[recipe.material].mass).toFixed(2)} N·s</b></span>
      <span>全程消耗<b>{flight.mana} MP</b></span>
    </div>
    <Measurements>
    <div className="flight-stats">
      <span>空气耗散<b>{physics.dragJ.toFixed(2)} J</b></span>
      <span>靶体吸热<b>{physics.deliveredJ.toFixed(1)} J</b></span>
      <span>冲击波做功<b>{physics.pressureJ.toFixed(1)} J</b></span>
      <span>储能<b>{recipe.charge * JOULES_PER_MP} J</b></span>
      <span>终点 X<b>{end.x.toFixed(2)} m</b></span><span>法向速度<b>{speed.toFixed(1)} m/s</b></span>
    </div>
    <p>每点间隔 1/60 秒。横风只影响本次试射，重新载入作品时归零。进村后按 6 装备，风随天气变化。</p>
    </Measurements>
    {!!physics.ventedJ && <p>回收 {physics.ventedJ.toFixed(1)} J 余热 · 反推冲量 {Math.hypot(
      physics.exhaust.x, physics.exhaust.y, physics.exhaust.z).toFixed(2)} N·s</p>}
  </>
}

export default function BallisticsDialog({ onClose, fire, initial, experiment, material: initialMaterial }: {
  onClose(): void; fire(text: string, recipe: Recipe): void; initial?: Recipe
  experiment(text: string, recipe: LabRecipe): void; material?: LabRecipe
}) {
  const [recipe, set] = useState(initial ?? initialRecipe)
  const [lab, setLab] = useState<Lab>(initialMaterial ? 'materials' : 'flight')
  const [specimen, adjust] = useState(initialMaterial ?? presets.Cube)
  const [flight, show] = useState<{ recipe: Recipe; value?: Flight; error?: string }>()
  const { material } = recipe
  const { max } = materials[material]
  useEffect(() => {
    if (lab !== 'flight') return
    let live = true
    const timer = setTimeout(() => {
      void measure(recipe).then(value => { if (live) show({ recipe, value }) },
        error => { if (live) show({ recipe, error: String(error) }) })
    }, 90)
    return () => { live = false; clearTimeout(timer) }
  }, [recipe, lab])
  function slider(key: 'energy' | 'charge' | 'pitch' | 'wind', name: string, unit: string, low: number, high: number, step = 1) {
    return <label>{name}<output>{recipe[key]} {unit}</output>
      <input type="range" aria-label={name} aria-valuetext={recipe[key] + ' ' + unit} min={low} max={high} step={step} value={recipe[key]}
        onChange={e => set({ ...recipe, [key]: e.target.valueAsNumber })}/>
    </label>
  }
  const pending = flight?.recipe !== recipe
  return <LabNotebook active={lab} onChange={setLab} onClose={onClose}>
    {lab === 'delta' ? <DeltaLab/> : lab === 'pour' ? <PourLab/> : lab === 'pipe' ? <HydraulicLab/> : lab === 'tide' ? <TideLab/> : lab === 'amber' ? <AmberLab/> : lab === 'buoy' ? <BuoyLab/> : lab === 'reignite' ? <ReigniteLab/> : lab === 'water' ? <CascadeLab/> : lab === 'materials' ? <MaterialLab recipe={specimen} adjust={adjust} experiment={experiment}/> : <>
    <div className="modal-body lab-spread">
      <section className="lab-controls">
      <LabTitle lab="flight">试着打中四米外的晶体。换一颗重弹，手里的杖会怎样？</LabTitle>
      <div className="payloads">{(Object.keys(materials) as Recipe['material'][]).map(key => {
        const option = materials[key]
        return <button key={key} aria-pressed={key === material}
          onClick={() => set({ ...recipe, material: key, energy: option.initial })}>
          {option.title}<small>{option.mass * 1000} g</small></button>
      })}</div>
      <div className="flight-inputs">
        {slider('energy', '发射动能', 'J', .1, max, .1)}
        {slider('charge', '注能', 'MP', 0, 256)}
        {slider('pitch', '杖尖上抬', '%', -40, 100)}
        {slider('wind', '试验场横风', 'm/s', -12, 12)}
      </div>
      <label className="vent-control"><input type="checkbox" checked={!!recipe.recover}
        onChange={e => set({ ...recipe, recover: e.target.checked })}/>
        余热反推<span>用靶体吸收的热量帮它减速</span></label>
      </section>
      <section className="lab-result" aria-label="试射结果">
      <div className="flight-profile" aria-busy={pending}>
        {pending ? <div role="status">正在重新试射…</div> : flight?.value ? <Profile flight={flight.value} recipe={flight.recipe}/> : flight?.error ?? '正在模拟飞行…'}
      </div>
      </section>
    </div>
    <footer>
      <button className="btn" onClick={() => set(initialRecipe)}><RotateCcw size={15}/>还原</button>
      <button className="btn gold" disabled={pending || !flight?.value} onClick={() => fire(compose(recipe), recipe)}>
        <Play size={15}/>编译并试射</button>
    </footer>
    </>}
  </LabNotebook>
}
