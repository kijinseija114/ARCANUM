import { useState } from 'react'
import { ArrowRight, Check, ChevronRight, Compass, NotebookText, Sparkles } from 'lucide-react'
import { chapters, freeIndex, serial, type ChapterId } from './journey'
import { glimmerGoal } from './GlimmerPanel'
import { GLIMMER } from './objectives/glimmer'
import type { MenuProps } from './Panels'
import './journey-menu.css'

const briefs: Record<ChapterId, string> = {
  lantern: '点亮三盏晶灯', wind: '跑动中瞄准', twins: '让两座法阵同时亮起',
  pilgrim: '带群星穿过星门', eclipse: '让群星汇聚祭台', duet: '法杖与地阵合奏',
  free: '沿路标探索各地', salvage: '减速，护住货物', firewatch: '借冰给木箱降温',
  steam: '让蒸汽压力保持稳定', airplay: '关门蓄压，开窗排汽', smoke: '通风前先给木箱降温',
  bridge: '冻出能接住钢球的冰', crossing: '修好薄冰，走到对岸', river: '护住浮油下的冰层',
}

// A small woodcut of the roofs, lanterns and floating islands of Starhaven.
function Skyline() {
  return <svg className="v-skyline" viewBox="0 0 800 136" preserveAspectRatio="xMaxYMid slice" aria-hidden>
    <defs>
      <linearGradient id="journey-dusk" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#2d4165"/><stop offset=".6" stopColor="#697c95"/><stop offset="1" stopColor="#edb884"/>
      </linearGradient>
      <linearGradient id="journey-night">
        <stop stopColor="#142237"/><stop offset=".23" stopColor="#182940" stopOpacity=".95"/>
        <stop offset=".65" stopColor="#28375a" stopOpacity="0"/>
      </linearGradient>
      <g id="journey-roof">
        <path d="M-21 0h42v13h-42Z" fill="#243448"/>
        <path d="M-15 3v7m6-7v7M9 3v7m6-7v7" stroke="#ffd190" strokeWidth="3"/>
        <path d="M-34 -6Q-16 -2 0 -21 Q16 -2 34 -6 L23 1H-23Z" fill="#182537" stroke="#dab783" strokeWidth=".8"/>
        <path d="M-19 -2L0 -16L19 -2 M-11 -2L0 -15L11 -2" fill="none" stroke="#607689" strokeWidth=".8"/>
      </g>
      <g id="journey-fir" fill="currentColor"><path d="M0 0 -6 17 -3 15 -10 28 -5 26 -14 42H14L5 26L10 28L3 15L6 17Z"/></g>
      <g id="journey-house"><path d="M-16 0H16V20H-16Z" fill="#1d2e45"/><use href="#journey-roof"/><path d="M-4 3H4V19H-4Z" fill="#e29261"/></g>
    </defs>
    <path fill="url(#journey-dusk)" d="M0 0H800V136H0Z"/>
    <g fill="#ffdb9c">
      {Array.from({ length: 38 }, (_, i) => <circle key={i} cx={250 + i * 211 % 540} cy={4 + i * 147 % 80} r={i % 6 === 0 ? 1.4 : .7}/>)}
      <circle cx="576" cy="56" r="38" fill="#ffe6b3"/>
      <path d="M442 12l2 10 8 2-8 2-2 10-2-10-8-2 8-2Z M755 24l1 7 7 2-7 1-1 8-2-8-6-1 6-2Z"/>
    </g>
    <g fill="none" stroke="#ffdea4" opacity=".6">
      <circle cx="576" cy="56" r="44" strokeDasharray="1 4"/><circle cx="576" cy="56" r="51" strokeWidth=".5"/>
      <path d="M410 46H541m-40 5h57m25-12h82m-71 5h40M365 30h44m297 26h79"/>
    </g>
    <path d="M0 109 286 52 343 86 427 55 476 85 510 67 571 86 630 52 675 73 728 48 792 88 800 79V136H0Z" fill="#596782"/>
    <path d="M0 128 316 91 372 116 509 74 543 87 594 67 651 89 741 64 800 87V136H0Z" fill="#3b526a"/>
    <path d="M0 127Q445 66 525 110Q604 86 800 94V136H0Z" fill="#2a4158"/>
    <g transform="translate(675 88)">
      <path d="M-32 0H32V43H-32ZM-4-7V-58H4V-7Z" fill="#26394e"/>
      <path d="M0 -81V-57" stroke="#ffd295" strokeWidth="1.5"/><circle cy="-74" r="2" fill="#ffd295"/>
      {[0, 1, 2, 3].map(i => <use key={i} href="#journey-roof" transform={'translate(0 ' + (-53 + i * 19) + ') scale(' + (.77 + .22 * i) + ')'}/>)}
    </g>
    {[413, 462, 515, 583, 623, 687, 739].map((x, i) => <use key={x} href="#journey-house" transform={'translate(' + x + ' ' + (104 + (21 * i) % 16) + ') scale(' + (.82 + (i % 3) * .18) + ')'}/>)}
    <path d="M0 134Q410 119 507 133T800 110V136H0Z" fill="#131f32"/>
    {[368, 391, 473, 534, 560, 784, 749, 766, 807].map((x, i) =>
      <use key={x} href="#journey-fir" color={i % 3 ? '#142438' : '#1f3447'} transform={'translate(' + x + ' 137) scale(' + (.63 + (i * 13 % 9) / 7) + ') translate(0 -42)'}/>)}
    <path fill="url(#journey-night)" d="M0 0H800V136H0Z"/>
  </svg>
}

export function JourneyMenu({ session, info }: MenuProps) {
  const [goals, setGoals] = useState(false)
  const active = info.challenge.variantId ? -1 : info.chapter
  function entry(i: number, variant = false) {
    const chapter = chapters[i]
    const title = variant ? '微光委托' : chapter.title
    const current = variant ? !!info.progress.glimmer : i === active
    const passed = !!info.marks[i] && !variant
    return <button className="v-stop" key={title} title={'进入' + title} aria-current={current ? 'step' : undefined}
      onClick={() => void session.travel(i, undefined, variant ? GLIMMER : undefined)}>
      <span className="v-stop-no">
        {variant ? <Sparkles size={16}/> : passed ? <Check size={18} aria-label="已完成"/> : serial(i < freeIndex ? i + 1 : i - freeIndex)}
      </span>
      <strong>{title}</strong>
      <span className="v-stop-brief">{variant ? '双生花庭的额外委托' : briefs[chapter.id]}</span>
      {current ? <em>当前</em> : <ChevronRight size={15}/>}
      {goals && <span className="v-stop-goal">{variant ? glimmerGoal : chapter.goal}
        <small>{variant ? '可去工坊改写法术' : '推荐法术　' + session.recommended(i).title}</small></span>}
    </button>
  }
  return <div className="v-trip">
    <button className="v-wander" title="进入自由漫游" aria-current={active === freeIndex ? 'step' : undefined}
      onClick={() => void session.travel(freeIndex)}>
      <Skyline/>
      <strong>自由漫游<ArrowRight size={19}/></strong>
      <span>在广场试试环境施法，或循着路标去远方。</span>
    </button>
    <div className="v-trip-caption">
      <span>从广场出发，自动补满法力。</span>
      <button aria-expanded={goals} onClick={() => setGoals(v => !v)}><NotebookText size={15}/>{goals ? '收起目标' : '查看目标'}</button>
    </div>
    <div className="v-trip-list">
      <section><h3><Compass size={17}/>星灯旅途</h3>
        {chapters.map((_, i) => i < freeIndex && entry(i))}
        {entry(chapters.findIndex(c => c.id === GLIMMER.chapterId), true)}
      </section>
      <section><h3><Sparkles size={17}/>环境挑战</h3>
        {chapters.map((_, i) => i > freeIndex && entry(i))}
      </section>
    </div>
  </div>
}
