import { useEffect, useRef } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, CircleHelp, Compass as CompassIcon,
  FileCode2, Flag, Map, Pause, Play, RotateCcw, Sparkles, Trophy, X,
} from 'lucide-react'
import { CAPACITY, numberText } from './expedition'
import type { Inscription } from './grimoire'
import { SpellGlyph } from './Heraldry'
import { chapters, freeIndex, serial } from './journey'
import type { FieldState, VillageSession } from './session'

export interface MenuProps {
  info: FieldState
  session: VillageSession
  leave(spell?: Inscription): void
}

const headings = {
  journey: { title: '旅途关卡', icon: Map },
  book: { title: '法术书', icon: BookOpen },
  help: { title: '旅行手册', icon: CircleHelp },
  pause: { title: '旅途暂停', icon: Pause },
}

const bindings = [
  ['W A S D / 方向键', '移动。按住 Shift 奔跑，移动中也能施法。'],
  ['拖动 / 滚轮', '转动镜头或调整远近。按 C 回到初始视角。'],
  ['1 — 6', '切换法术。前五格是旅途法术，第六格来自当前工坊。'],
  ['左键 / 空格', '点击场景从杖尖施法，空格辅助瞄准关卡目标。'],
  ['E / Q', '按 E 预览落点，再按 E 或点击地面确认。Q 在脚下布阵。'],
  ['F', '预览时按 F 留阵，先预留法力。走到别处再按 F，可同时启动所有留下的法阵。'],
  ['Esc / 右键', '取消布阵。平时按 Esc 暂停旅途。'],
  ['X', '解除运行中的法术和留下的地阵，归还尚未消耗的法力。'],
  ['M / B / H', '选择关卡、打开法术书或查阅本手册。'],
  ['R / F2', '重试当前关卡。F2 隐藏或恢复界面。'],
]

function Book({ info, session, leave }: MenuProps) {
  return <>
    <p className="v-intro">选择随身法术，或到工坊编辑源码。第 6 格会在进入村庄时同步。</p>
    <div className="v-volume">
      {session.book.map((spell, i) => <div key={i} data-current={i === info.slot}>
        <button className="v-equip" onClick={() => session.input.choose(i)} disabled={!spell.program}
          aria-pressed={i === info.slot} title={'装备' + spell.title}>
          <SpellGlyph spell={spell} slot={i}/>
          <span>
            <strong>{i + 1} · {spell.title}{i === info.slot && <Check size={15}/>}</strong>
            <small>{i === 5 && <b>{spell.name} · </b>}{spell.error ?? spell.summary}</small>
            {spell.program && <em>上限 {numberText(spell.mana)} MP　阵径 {(spell.radius * 2).toFixed(1)} m</em>}
          </span>
        </button>
        <button className="v-edit" aria-label={'在工坊编辑' + spell.title} onClick={() => leave(spell)}>
          <FileCode2 size={15}/><span>编辑</span>
        </button>
      </div>)}
    </div>
  </>
}

function Road({ session, info }: MenuProps) {
  return <>
    <p className="v-intro">可任选关卡或自由漫游。进入后会回到广场，恢复法力并装备推荐法术。</p>
    <div className="v-road">
      {chapters.map((chapter, i) => {
        const marked = info.marks[i]
        return <button key={chapter.id} data-current={i === info.chapter} onClick={() => void session.travel(i)}
          title={'进入' + chapter.title} aria-current={i === info.chapter ? 'step' : undefined}>
          <span className="v-road-id">{marked ? <Trophy size={20}/> : i === freeIndex ? <CompassIcon size={22}/> : serial(i + 1)}</span>
          <span className="v-road-description">
            <strong>{chapter.title}
              {i === info.chapter && <em>当前</em>}{marked && <em className="v-clear">已完成</em>}
            </strong>
            <small>{chapter.goal}</small>
            {i !== freeIndex && <b>推荐 · {session.book[chapter.slot].title}</b>}
          </span>
          <ChevronRight size={18}/>
        </button>
      })}
    </div>
  </>
}

function Help() {
  return <div className="v-help">
    <p className="v-intro">触屏可用左侧摇杆移动，推到外圈奔跑。滑动画面转动镜头，轻点目标施法。</p>
    <dl>{bindings.map(([key, caption]) => <div key={key}><dt>{key}</dt><dd>{caption}</dd></div>)}</dl>
    <h3><Sparkles size={16}/>法力与法阵</h3>
    <p>法力池共 {numberText(CAPACITY)} MP。施法时按法术上限预留法力，消耗随指令执行结算。蓝条表示可用法力，浅紫表示预留，停手约 1.8 秒后开始恢复。</p>
    <p>最多同时维持 3 道杖术和 3 座地面法阵。阵心固定，法术决定星体的运动。可在 18 米以内的开阔地面布阵，金印附近会自动对齐。</p>
    <h3><FileCode2 size={16}/>带上自己的法术</h3>
    <p>在工坊修改源码或符文图，再进入星栖村，按 6 装备。使用 cast_origin() 读取杖尖或阵心，cast_aim() 读取瞄准点，caster_position() 跟随角色，ground_cast() 判断施法方式。</p>
  </div>
}

function PauseMenu({ session, info, leave }: MenuProps) {
  return <div className="v-pause">
    <small>星栖村　/　{chapters[info.chapter].place}</small>
    <strong>{chapters[info.chapter].title}</strong>
    <p>{chapters[info.chapter].goal}</p>
    <p className="v-stats">召唤物 {info.count}　法阵 {info.circles.length}　累计 {numberText(info.total)} MP</p>
    <button className="v-main" onClick={() => session.input.open()}><Play size={16}/>继续旅途</button>
    <button onClick={session.retry}><RotateCcw size={16}/>重新开始</button>
    <button onClick={() => session.input.open('journey')}><Flag size={16}/>选择关卡</button>
    <button onClick={() => session.input.open('help')}><CircleHelp size={16}/>旅行手册</button>
    <button onClick={() => leave()}><ArrowLeft size={16}/>返回工坊</button>
  </div>
}

export function Panels(props: MenuProps) {
  const { session, info } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const page = info.panel!
  const heading = headings[page]
  const close = () => session.input.open()
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => { el.close() }
  }, [])
  return <dialog className={'v-dialog v-page-' + page} ref={dialog} aria-labelledby="v-d-title"
    onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === dialog.current) close() }}
    onKeyDown={e => {
      if (!e.repeat && ((page === 'book' && e.code === 'KeyB') || (page === 'journey' && e.code === 'KeyM') ||
        (page === 'help' && e.code === 'KeyH'))) { e.preventDefault(); e.stopPropagation(); close() }
    }}>
    <section>
      <header><heading.icon size={21}/><h2 id="v-d-title">{heading.title}</h2>
        {page === 'journey' && <span>{info.marks.filter(Boolean).length} / {freeIndex}</span>}
        <button className="v-close" onClick={close} aria-label="关闭面板"><X size={19}/></button>
      </header>
      <div className="v-sheet">
        {page === 'journey' && <Road {...props}/>}
        {page === 'book' && <Book {...props}/>}
        {page === 'help' && <Help/>}
        {page === 'pause' && <PauseMenu {...props}/>}
      </div>
      {page !== 'pause' && <footer><button onClick={close}>继续旅途<ArrowRight size={16}/></button></footer>}
    </section>
  </dialog>
}
