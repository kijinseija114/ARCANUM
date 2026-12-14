import { Fragment, useEffect, useRef } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, CircleHelp, Compass as CompassIcon,
  FileCode2, Flag, Map, Pause, Play, RotateCcw, Shirt, Sparkles, Trophy, X,
} from 'lucide-react'
import { Almanac } from './Almanac'
import { Atlas } from './atlas/Atlas'
import { CityMap } from './atlas/City'
import { regionIds, regions } from './atlas/routes'
import { charge, spellError } from './equipment'
import { numberText } from './expedition'
import type { Inscription } from './grimoire'
import { glimmerGoal, GlimmerPanel } from './GlimmerPanel'
import { GLIMMER } from './objectives/glimmer'
import { SpellGlyph } from './Heraldry'
import { chapters, freeIndex, serial } from './journey'
import { Outfit } from './Outfit'
import type { FieldState, VillageSession } from './session'

export interface MenuProps {
  info: FieldState
  session: VillageSession
  leave(spell?: Inscription): void
}

const headings = {
  atlas: { title: '世界地图', icon: CompassIcon },
  city: { title: '皇城坊图', icon: Map },
  journey: { title: '旅途关卡', icon: Map },
  commission: { title: '微光委托', icon: Sparkles },
  book: { title: '法术书', icon: BookOpen },
  help: { title: '旅行手册', icon: CircleHelp },
  pause: { title: '旅途暂停', icon: Pause },
  outfit: { title: '角色与装备', icon: Shirt },
  calendar: { title: '历法与天气', icon: CalendarDays },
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
  ['M', '打开世界地图。走到路标处即可进入新区域，再次前往时可直接点击地图传送。'],
  ['N / G', '在赤霄皇城按 N 查找建筑、标记路线。走到门前按 G 或点击提示进出，切换场景会解除当前法术。'],
  ['J / B / H', '选择星栖村关卡、打开法术书或查阅本手册。'],
  ['I', '查看角色、穿戴装备或组装魔杖。'],
  ['T', '查看历法、日出日落和天气概率，或快进到下一时段和下一季。'],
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
            {spell.program && <>
              <em>上限 {numberText(spell.mana)} MP　阵径 {(spell.radius * 2).toFixed(1)} m
                {info.stats.manaRate !== 100 && '　预留 ' + numberText(charge(spell.mana, info.stats.manaRate)) + ' MP'}
              </em>
              <small className="v-gear-limit">{spellError(info.stats, spell, true)}</small>
            </>}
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
        const current = i === info.chapter && !info.challenge.variantId
        return <Fragment key={chapter.id}><button data-current={current} onClick={() => void session.travel(i)}
          title={'进入' + chapter.title} aria-current={current ? 'step' : undefined}>
          <span className="v-road-id">{marked ? <Trophy size={20}/> : i === freeIndex ? <CompassIcon size={22}/> : serial(i + 1)}</span>
          <span className="v-road-description">
            <strong>{chapter.title}
              {current && <em>当前</em>}{marked && <em className="v-clear">已完成</em>}
            </strong>
            <small>{chapter.goal}</small>
            {i !== freeIndex && <b>推荐 · {session.book[chapter.slot].title}</b>}
          </span>
          <ChevronRight size={18}/>
        </button>
        {chapter.id === GLIMMER.chapterId && <button className="v-glimmer-link" title="进入微光委托"
          data-current={!!info.progress.glimmer} aria-current={info.progress.glimmer ? 'step' : undefined}
          onClick={() => void session.travel(i, undefined, GLIMMER)}>
          <span className="v-road-id"><Sparkles size={19}/></span>
          <span className="v-road-description">
            <strong>微光委托 <em>双生花庭 · 可选</em>{info.progress.glimmer && <em>当前</em>}</strong>
            <small>{glimmerGoal}</small><b>进入后可去工坊改写法术</b>
          </span>
          <ChevronRight size={18}/>
        </button>}
        </Fragment>
      })}
    </div>
  </>
}

function Help({ info: { stats } }: MenuProps) {
  return <div className="v-help">
    <p className="v-intro">触屏可用左侧摇杆移动，推到外圈奔跑。滑动画面转动镜头，轻点目标施法。</p>
    <dl>{bindings.map(([key, caption]) => <div key={key}><dt>{key}</dt><dd>{caption}</dd></div>)}</dl>
    <h3><CompassIcon size={16}/>探索和传送</h3>
    <p>从村北过桥去风咏草原，或向南穿过村门去金穗原。点击地图上的锁可查看路线并标记下一处出口。跨区进入自由漫游，保留装备、生命、体力和法力，结束当前法术、留阵和未完成的挑战。已完成的奖章会保留。</p>
    <h3><Sparkles size={16}/>法力与法阵</h3>
    <p>法力池共 {numberText(stats.maxMana)} MP。按法术上限的 {stats.manaRate}% 预留，实际扣费随指令执行结算。蓝条表示可用法力，浅紫表示预留，出手约 1.8 秒后开始恢复。</p>
    <p>最多同时维持 3 道杖术和 3 座地面法阵。当前可在 {stats.reach} 米内的开阔地面布阵，最大阵径 {stats.radius * 2} 米。单次上限 {numberText(stats.castLimit)} MP，按减耗前的法术上限检查。</p>
    <h3><Shirt size={16}/>角色与装备</h3>
    <p>点衣装图标或按 I 换装。负重越大，奔跑消耗体力越快。体力耗尽后转为步行，恢复到 25 后可继续跑。</p>
    <p>自己的法术也可能伤到自己。小心飞回来的召唤物，离爆心越远，受到的伤害越低。防御能减轻直击、爆炸、疾跑撞墙和法术反噬的伤害。</p>
    <p>3 秒未受伤后开始恢复生命。生命归零后仍可步行，恢复到 25 后可再次奔跑和施法。</p>
    <h3><FileCode2 size={16}/>带上自己的法术</h3>
    <p>在工坊修改源码或符文图，再进入星栖村，按 6 装备。使用 cast_origin() 读取杖尖或阵心，cast_aim() 读取瞄准点，caster_position() 跟随角色，ground_cast() 判断施法方式。</p>
  </div>
}

function PauseMenu({ session, info, leave }: MenuProps) {
  return <div className="v-pause">
    <small>{regions[info.region].name}　/　{info.chapter === freeIndex ? regions[info.region].type : chapters[info.chapter].place}</small>
    <strong>{info.progress.glimmer ? '微光委托' : chapters[info.chapter].title}</strong>
    <p>{info.progress.glimmer ? glimmerGoal : chapters[info.chapter].goal}</p>
    <p className="v-stats">召唤物 {info.count}　法阵 {info.circles.length}　累计 {numberText(info.total)} MP</p>
    <button className="v-main" onClick={() => session.input.open()}><Play size={16}/>继续旅途</button>
    {info.progress.glimmer && <button onClick={() => session.input.open('commission')}><Sparkles size={16}/>查看微光委托</button>}
    <button onClick={session.retry}><RotateCcw size={16}/>重新开始</button>
    <button onClick={() => session.input.open('atlas')}><Map size={16}/>世界地图</button>
    {info.city && <button onClick={() => session.input.open('city')}><Map size={16}/>皇城坊图</button>}
    {info.room && <button onClick={() => void session.leaveRoom()}><ArrowLeft size={16}/>回到门外</button>}
    <button onClick={() => session.input.open('journey')}><Flag size={16}/>选择关卡</button>
    <button onClick={() => session.input.open('outfit')}><Shirt size={16}/>角色与装备</button>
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
      if (!e.repeat && ((page === 'book' && e.code === 'KeyB') || (page === 'atlas' && e.code === 'KeyM') ||
        (page === 'journey' && e.code === 'KeyJ') ||
        (page === 'city' && e.code === 'KeyN') ||
        (page === 'calendar' && e.code === 'KeyT') ||
        (page === 'help' && e.code === 'KeyH') || (page === 'outfit' && e.code === 'KeyI'))) {
        e.preventDefault(); e.stopPropagation(); close()
      }
    }}>
    <section>
      <header><heading.icon size={21}/><h2 id="v-d-title">{heading.title}</h2>
        {page === 'atlas' && <span>已探索 {info.explored.length} / {regionIds.length}</span>}
        {page === 'city' && <span>可进入 {info.city?.doors.length} 处</span>}
        {page === 'journey' && <span>{info.marks.filter(Boolean).length} / {freeIndex}</span>}
        <button className="v-close" onClick={close} aria-label="关闭面板"><X size={19}/></button>
      </header>
      {page === 'atlas' ? <Atlas {...props}/> : page === 'city' && info.city ? <CityMap {...props}/> : page === 'outfit' ? <Outfit {...props}/> : <div className="v-sheet">
        {page === 'journey' && <Road {...props}/>}
        {page === 'commission' && info.progress.glimmer && <GlimmerPanel {...props}/>}
        {page === 'book' && <Book {...props}/>}
        {page === 'help' && <Help {...props}/>}
        {page === 'calendar' && <Almanac {...props}/>}
        {page === 'pause' && <PauseMenu {...props}/>}
      </div>}
      {page === 'atlas' && <footer>首次到访需走到路标处。跨区会结束当前挑战与法术，保留装备和奖章。</footer>}
      {page !== 'atlas' && page !== 'city' && page !== 'pause' && page !== 'outfit' && <footer><button onClick={close}>继续旅途<ArrowRight size={16}/></button></footer>}
    </section>
  </dialog>
}
