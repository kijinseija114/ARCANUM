import { createContext, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, Check, ChevronDown, ChevronRight, Orbit, Search } from 'lucide-react'
import { Modal } from './ui'

const LabControls = createContext({ tuning: false, browsing: false, toggle() {} })

// Keep the apparatus mounted behind the index. A replay should return to the
// same instant even after spending time looking up a different experiment.
export function useReplay(playing: boolean, interval: number, advance: () => void) {
  const { browsing } = useContext(LabControls)
  const tick = useEffectEvent(advance)
  useEffect(() => {
    if (!playing || browsing) return
    const id = window.setInterval(() => tick(), interval)
    return () => window.clearInterval(id)
  }, [playing, browsing, interval])
}

export function ReplaySlider({ label, tick, start = 0, end, seek }: {
  label: string; tick: number; start?: number; end: number; seek: (tick: number) => void
}) {
  return <input type="range" min={start} max={end} value={tick} aria-label={label}
    aria-valuetext={(tick / 60).toFixed(2) + ' 秒'} onChange={e => seek(e.currentTarget.valueAsNumber)}/>
}

const experiments = {
  flight: ['弹道试射', '换一颗重弹，反冲有多大？', '发射 石头 质量 横风 重力 抛物线 等离子体 动量'],
  materials: ['材料实验', '木头、冰和石头，谁先升温？', '加热 熔化 相变 热容 燃烧 造物 能量 热传导 损伤 破坏'],
  water: ['融水与蒸汽', '冰化成水后，能冲破密封舱吗？', '汽化 压力 气压 阀门 爆裂 斜坡 重力'],
  reignite: ['通风复燃', '为什么一开窗，屋里又着火了？', '爆燃 烟气 供氧 木箱 门窗 热室 房子 氧气'],
  buoy: ['浮标校准', '怎样让浮标入水后停得稳？', '浮力 排水 下沉 配重 缓冲 漂浮'],
  tide: ['水位与冰桥', '多厚的冰能接住钢球？', '浮力 水位 溢出 承重 结冰 冻结 破裂 受力 应力'],
  amber: ['琥珀油', '油面上的火从哪里来？', '浮油 分层 氧气 燃烧 挥发 油气 蒸气 混合'],
  pour: ['动态容器', '壶翻倒时，能留住多少水？', '倾倒 水壶 模型 导入 内腔 油水 加盖 气室'],
  pipe: ['管路与气室', '关阀快慢，水压能差多少？', '压缩 水锤 管道 水闸 破盖 泄压 气压'],
  delta: ['流火冰渠', '浮油着火后，冰还能撑多久？', '油水 流动 冻胀 泄压 倾倒 熔化 融化 冰面'],
} as const
export type Lab = keyof typeof experiments

const chapters: { name: string; labs: Lab[] }[] = [
  { name: '运动与承重', labs: ['flight', 'buoy', 'tide'] },
  { name: '热与燃烧', labs: ['materials', 'reignite', 'amber'] },
  { name: '流动与压力', labs: ['water', 'pour', 'pipe', 'delta'] },
]

// Engraved vignettes for the three sections of the experiment index.
function Plate({ group }: { group: number }) {
  return <svg viewBox="0 0 210 96" className="lab-plate" fill="none" stroke="currentColor"
    strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="105" cy="51" r="45" strokeDasharray="1 5" opacity=".52"/>
    <path d="M4 82h202M18 86h31m10 0h33m61 0h33M34 42h16m95-23h20" opacity=".45"/>
    {group === 0 ? <>
      <path d="M23 79Q97 -40 177 69" strokeDasharray="4 4" strokeWidth="1.6"/>
      <path d="M157 57l16-22 17 22-17 25Z M157 57h33m-17-22-7 22 7 25 7-25Z" fill="#508b9b" fillOpacity=".18"/>
      <path d="M7 81l34-20 3 5-26 15M31 66l5 6m-1-9 5 6M39 61 44 50l11 5-3 11-8 0M44 50l8 16m-13-5 16-6"/>
      <circle cx="108" cy="22" r="8" fill="#e7b570"/><path d="M102 22q1-5 6-6M75 28h22m-14-4h10m-5 8h15"/>
    </> : group === 1 ? <>
      <path d="M72 80 81 53 75 46H135L129 53 138 80Z M79 79l6-22h40l6 22M86 53h38M71 81h68M90 77l4-17m3 17 2-17m4 17 1-17m6 17-1-17m7 17-2-17m9 17-4-17"/>
      <path d="M101 46Q83 40 94 22Q94 29 99 30Q110 17 105 7Q119 13 117 27L123 20Q129 36 113 46Z" fill="#d8884c" fillOpacity=".58"/>
      <path d="M104 46Q99 38 110 28Q109 35 114 36L110 46M42 81l9-11 21-4-6 15Zm9-11 4 11m83-21 16 9 13-2 7 14h-34m14-12-4 10m17-12-7 13"/>
      <path d="M64 18l1 7 6 1-6 1-1 8-1-8-6-1 6-1ZM135 39l5-6m-62 3-6-4m63 12h10"/>
    </> : <>
      <path d="M23 81V25h46v38H141V25h46V81Z M35 33h24v38h92V33h25v47H35Z" fill="#75b9ca" fillOpacity=".24"/>
      <path d="M34 48q6-4 12 0t13 0m92 12q6-4 12 0t13 0M39 55h13m-10 4h9m106 10h10M67 76h47m6 0h18M157 38h14m-14 5h14"/>
      <circle cx="106" cy="35" r="23"/><circle cx="106" cy="35" r="19" strokeDasharray="1 4"/>
      <path d="M101 62v-5h10v6m-5-41v4m12 9h4m-32 0h5m8 3 13-13m-19 19h18"/>
      <circle cx="106" cy="35" r="3" fill="#d99854"/>
    </>}
  </svg>
}

function Index({ active, choose }: { active: Lab; choose: (id: Lab) => void }) {
  const [term, setTerm] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    // Do not cover the catalogue with a software keyboard.
    if (matchMedia('(pointer: fine)').matches) field.current?.focus()
  }, [])
  const parts = term.toLocaleLowerCase().trim().split(/\s+/)
  const groups = chapters.map(g => g.labs.filter(id =>
    parts.every(p => (g.name + ' ' + experiments[id].join(' ') + ' ' + id).includes(p))))
  const hits = groups.flat()
  return <div className="lab-index modal-body">
    <div className="lab-find">
      <h3>想观察什么？</h3>
      <label><Search size={17}/><input type="search" ref={field} aria-label="搜索实验" value={term}
        placeholder="试试「浮力」或「开窗」" onChange={e => setTerm(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.key !== 'Enter' || hits.length !== 1) return
          // Focus goes back to the catalogue button. Don't let this Enter
          // activate that button again after the search field unmounts.
          e.preventDefault()
          choose(hits[0])
        }}/></label>
    </div>
    <div role="group" aria-label="实验类型" className="lab-categories">
      {chapters.map((chapter, g) => groups[g].length ? <section key={chapter.name}>
        <Plate group={g}/>
        <h4>{chapter.name}</h4>
        {groups[g].map(id => <div key={id} className="lab-entry">
          <button aria-describedby={'question-' + id} aria-pressed={id === active} onClick={() => choose(id)}>
            <strong>{experiments[id][0]}</strong>
            {active === id ? <Check size={17}/> : <ChevronRight size={16}/>}
          </button>
          <span id={'question-' + id}>{experiments[id][1]}</span>
        </div>)}
      </section> : null)}
    </div>
    {!hits.length && <p role="status">没找到相关实验。<button onClick={() => { setTerm(''); field.current?.focus() }}>查看全部</button></p>}
  </div>
}

export function LabNotebook({ active, onChange, children, onClose }: {
  active: Lab; onChange: (lab: Lab) => void; children: ReactNode; onClose: () => void
}) {
  const [index, setIndex] = useState(false)
  const [tuning, setTuning] = useState(false)
  const pages = useRef<HTMLDivElement>(null)
  function revealSettings(next: boolean) {
    setTuning(next)
    const spread = pages.current?.querySelector('.lab-spread')
    spread?.scrollTo(0, 0)
    if (!next) {
      spread?.querySelector('.lab-result')?.scrollTo(0, 0)
      spread?.querySelector<HTMLButtonElement>('.lab-adjust')?.focus({ preventScroll: true })
    }
  }
  const trigger = useRef<HTMLButtonElement>(null)
  const returnToLab = () => {
    setIndex(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return <Modal title="物理装配" icon={Orbit} className="ballistics lab-book" onClose={onClose}
    onDismiss={index ? returnToLab : () => {
      if (tuning && matchMedia('(max-width:680px)').matches) revealSettings(false)
      else onClose()
    }}
    tools={<button className="lab-select" ref={trigger} aria-expanded={index} aria-controls="lab-pages"
      onClick={() => index ? returnToLab() : setIndex(true)}>
      {index ? <><ArrowLeft size={16}/>返回实验</> : <><BookOpen size={16}/>选择实验<ChevronDown size={15}/></>}
    </button>}>
    <div id="lab-pages" className="lab-pages" ref={pages}>
      {index && <Index active={active} choose={id => {
        if (id !== active) setTuning(false)
        onChange(id)
        returnToLab()
      }}/>}
      <div className="lab-open" hidden={index} key={active} data-tuning={tuning}
        onClick={event => {
          if (tuning && event.target instanceof Element && event.target.closest('footer button:enabled, .modal-actions button:enabled')) {
            revealSettings(false)
          }
        }}>
        <LabControls.Provider value={{ tuning, browsing: index, toggle: () => revealSettings(!tuning) }}>{children}</LabControls.Provider>
      </div>
    </div>
  </Modal>
}

export function LabTitle({ lab, children }: { lab: Lab; children?: ReactNode }) {
  const { tuning, toggle } = useContext(LabControls)
  return <div className="lab-title">
    <div>
      <h3>{experiments[lab][0]}</h3>
      <button className="lab-adjust" aria-expanded={tuning} onClick={toggle}>
        {tuning ? '查看结果' : '调整条件'}<ChevronDown size={15}/>
      </button>
    </div>
    <p>{children ?? experiments[lab][1]}</p>
  </div>
}

export function Finding({ title, children, value }: { title: ReactNode; children?: ReactNode; value?: ReactNode }) {
  return <div className="lab-finding">
    <div className="flight-caption"><strong>{title}</strong>{value && <span>{value}</span>}</div>
    {children && <p>{children}</p>}
  </div>
}

export function Measurements({ title = '查看读数', children }: { title?: string; children: ReactNode }) {
  return <details className="lab-notes"><summary>{title}</summary><div>{children}</div></details>
}
