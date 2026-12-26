import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, CircleHelp, Compass as CompassIcon,
  FileCode2, Flag, Focus, Gauge, Map, Pause, Play, RotateCcw, Shirt, Sparkles, Volume2, VolumeX, X,
} from 'lucide-react'
import { Almanac } from './Almanac'
import { Atlas } from './atlas/Atlas'
import { CityMap } from './atlas/City'
import { regionIds, regions } from './atlas/routes'
import { charge, spellError } from './equipment'
import { numberText } from './expedition'
import type { Inscription } from './grimoire'
import { glimmerGoal, GlimmerPanel } from './GlimmerPanel'
import { JourneyMenu } from './JourneyMenu'
import { SpellGlyph } from './Heraldry'
import { SteamStats } from './SteamGauge'
import { AirplayStats } from './AirplayPanel'
import { chapters, freeIndex } from './journey'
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
  { title: '移动与视角', icon: Focus, keys: [
    ['W A S D / 方向键', '移动。按住 Shift 奔跑，跑动中也能施法。'],
    ['拖动 / 滚轮', '转动镜头或拉近、拉远。按 C 回到初始视角。'],
    ['Esc', '暂停旅途，或关闭当前面板。'],
    ['R / F2', '按 R 重试当前关卡。F2 隐藏或恢复界面。'],
  ] },
  { title: '施法与留阵', icon: Sparkles, keys: [
    ['Z / 右键', '自由漫游时切换引火、凝霜和御风。用过法术书后，按 Z 回到直接施法。'],
    ['1 — 6', '取出随身法术。第六格来自工坊。'],
    ['左键 / 空格', '点向目标施法。空格可以辅助瞄准关卡目标。'],
    ['E / Q', '按 E 预览落点，再按 E 或点击地面确认。Q 在脚下布阵。'],
    ['F', '预览时按 F 留阵，先预留法力。走到别处再按 F，启动所有留下的法阵。'],
    ['Esc / 右键', '取消这次布阵。'],
    ['X', '收起当前法术和地阵，取回还没用掉的法力。'],
  ] },
  { title: '地图、时间与随身物品', icon: CompassIcon, keys: [
    ['M', '查看世界地图。点击已到过的地方，可以传送过去。'],
    ['N / G', '在赤霄皇城，按 N 查找建筑、标记路线。到门前按 G 或点击提示进出。换场景会解除当前法术。'],
    ['J / B / H', '选择关卡、打开法术书或查阅手册。'],
    ['I', '更换装备或组装魔杖。'],
    ['T', '查看历法、日出日落和天气，或快进到下一时段和下一季。'],
  ] },
]

function Book({ info, session, leave }: MenuProps) {
  const [numbers, setNumbers] = useState(false)
  return <>
    <div className="v-book-tools">
      <span>点选即可装备，第六格来自工坊。</span>
      <button aria-pressed={numbers} onClick={() => setNumbers(!numbers)}><Gauge size={15}/>消耗和范围</button>
    </div>
    <div className="v-volume">
      {session.book.map((spell, i) => <div key={i} data-current={i === info.slot}>
        <button className="v-equip" onClick={() => session.input.choose(i)} disabled={!spell.program}
          aria-pressed={i === info.slot} title={'装备' + spell.title}>
          <SpellGlyph spell={spell} slot={i}/>
          <span>
            <strong>{i + 1} · {spell.title}{i === info.slot && <Check size={15}/>}</strong>
            <small>{spell.error ?? (i === 5 ? spell.name : spell.summary)}</small>
            {spell.program && <>
              {numbers && <em>上限 {numberText(spell.mana)} MP　阵径 {(spell.radius * 2).toFixed(1)} m
                {info.stats.manaRate !== 100 && '　预留 ' + numberText(charge(spell.mana, info.stats.manaRate)) + ' MP'}
              </em>}
              <small className="v-gear-limit">{spellError(info.stats, spell, true)}</small>
            </>}
          </span>
        </button>
        <button className="v-edit" title={'在工坊编辑' + spell.title} aria-label={'在工坊编辑' + spell.title} onClick={() => leave(spell)}>
          <FileCode2 size={15}/><span>编辑</span>
        </button>
      </div>)}
    </div>
  </>
}

function Help({ info: { stats } }: MenuProps) {
  return <div className="v-help">
    <p className="v-intro">触屏时用左侧摇杆移动，推到外圈奔跑。滑动转向，轻点目标施法。</p>
    <details name="travel-help">
      <summary><Gauge size={17}/>怎样让法术影响周围的东西？</summary>
      <p>轻点目标，或按住鼠标左键、空格蓄力。等杖尖牵住目标，再移动指针。松手施法，Esc 取消。</p>
      <p>凝霜沿水面划出冰路。路越长，冰越薄。泛白处更厚，脚下裂纹变深就往回走，冰上很难急停。</p>
      <p>引火能点燃水上的油。试着把炉石和油膜连起来，反过来划也行。箭头指向较冷的一端。凝霜也能引热。</p>
      <p>选御风，轻点壶口开合，朝一侧划动就能倾倒。把炉石划向水面，光点会标出大致落点。小心风把它吹偏。</p>
      <p>轻点门窗、水车或铜扣。选御风，在水面划动推水，从门窗往里划送风，反向划抽风。屋里有火时，当心新风助燃。</p>
    </details>
    {bindings.map(({ title, icon: Icon, keys }) => <details name="travel-help" key={title}>
      <summary><Icon size={17}/>{title}</summary>
      <dl>{keys.map(([key, caption]) => <div key={key}><dt>{key}</dt><dd>{caption}</dd></div>)}</dl>
    </details>)}
    <details name="travel-help"><summary><CompassIcon size={17}/>探索和传送</summary>
    <p>从村北过桥去风咏草原，或向南穿过村门去金穗原。点击地图上的锁可查看路线并标记下一处出口。跨区进入自由漫游，保留装备、生命、体力和法力，结束当前法术、留阵和未完成的挑战。已完成的奖章会保留。</p>
    </details>
    <details name="travel-help"><summary><Sparkles size={17}/>法力和布阵上限</summary>
    <p>法力池共 {numberText(stats.maxMana)} MP。按法术上限的 {stats.manaRate}% 预留，实际扣费随指令执行结算。蓝条表示可用法力，浅紫表示预留，出手约 1.8 秒后开始恢复。</p>
    <p>最多同时维持 3 道杖术和 3 座地面法阵。当前可在 {stats.reach} 米内的开阔地面布阵，最大阵径 {stats.radius * 2} 米。单次上限 {numberText(stats.castLimit)} MP，按减耗前的法术上限检查。</p>
    </details>
    <details name="travel-help"><summary><Shirt size={17}/>装备、体力和受伤</summary>
    <p>点衣装图标或按 I 换装。负重越大，奔跑消耗体力越快。体力耗尽后转为步行，恢复到 25 后可继续跑。</p>
    <p>自己的法术也可能伤到自己。小心飞回来的召唤物，离爆心越远，受到的伤害越低。防御能减轻直击、爆炸、疾跑撞墙和法术反噬的伤害。</p>
    <p>3 秒未受伤后开始恢复生命。生命归零后仍可步行，恢复到 25 后可再次奔跑和施法。</p>
    </details>
    <details name="travel-help"><summary><FileCode2 size={17}/>带上自己的法术</summary>
    <p>在工坊修改源码或符文图，再进入星栖村，按 6 装备。使用 cast_origin() 读取杖尖或阵心，cast_aim() 读取瞄准点，caster_position() 跟随角色，ground_cast() 判断施法方式。</p>
    </details>
  </div>
}

function PauseMenu({ session, info, leave }: MenuProps) {
  return <div className="v-pause">
    <small>{regions[info.region].name}　/　{info.chapter === freeIndex ? regions[info.region].type : chapters[info.chapter].place}</small>
    <strong>{info.progress.glimmer ? '微光委托' : chapters[info.chapter].title}</strong>
    <p>{info.progress.glimmer ? glimmerGoal : chapters[info.chapter].goal}</p>
    <details className="v-notes"><summary>本局记录{(info.progress.steam || info.progress.smoke || info.progress.airplay || info.progress.fire) && '与提示'}</summary>
    {info.progress.steam && <SteamStats run={info.progress.steam}/>}
    {info.progress.smoke && <>
      <p>从密闭试屋的窗外向木箱施放「引热」，把余热转移至重石。用「启扉」开窗或「破风」打出缺口。未降温就通风可能引发烟气爆燃。</p>
      <p>木温低于 200°C，氧气至少 17.5%，未燃烟气余能低于 230 kJ，内外压差小于 400 Pa。持续通风达标 1 秒。</p>
      <p className="v-stats">烟尘 {(info.progress.smoke.smoke*1000).toFixed(1)} g　余能 {Math.round(info.progress.smoke.energy/1000)} kJ　气相释热 {Math.round(info.progress.smoke.released/1000)} kJ</p>
    </>}
    {info.progress.airplay && <AirplayStats run={info.progress.airplay}/>}
    {info.progress.fire && <>
      <p>第 1 格汲火把热量移入冰块或融水。双按 E 布阵压火 4 秒，再按空格给过热的箱子降温。第 2 格牵星可拉开木箱，减缓蔓延。保住更多冰和木料、少耗法力都能提高分数。</p>
      <p className="v-stats">木箱最低完好度 {Math.floor(info.progress.fire.condition * 100)}%　剩冰 {(info.progress.fire.ice * 2).toFixed(2)} kg　移热 {Math.round(info.progress.fire.movedJ / 1000)} kJ</p>
    </>}
    <p className="v-stats">召唤物 {info.count}　法阵 {info.circles.length}　累计 {numberText(info.total)} MP</p>
    </details>
    <button className="v-main" onClick={() => session.input.open()}><Play size={16}/>继续旅途</button>
    {info.progress.glimmer && <button onClick={() => session.input.open('commission')}><Sparkles size={16}/>查看微光委托</button>}
    <div className="v-pause-actions">
    <button onClick={() => session.input.open('atlas')}><Map size={16}/>世界地图</button>
    {info.city && <button onClick={() => session.input.open('city')}><Map size={16}/>皇城坊图</button>}
    {info.room && <button onClick={() => void session.leaveRoom()}><ArrowLeft size={16}/>回到门外</button>}
    <button onClick={() => session.input.open('journey')}><Flag size={16}/>选择关卡</button>
    <button onClick={() => session.input.open('outfit')}><Shirt size={16}/>角色与装备</button>
    <button onClick={() => session.input.open('help')}><CircleHelp size={16}/>旅行手册</button>
    <button onClick={() => { session.input.centre(); session.input.open() }}><Focus size={16}/>复位镜头</button>
    <button onClick={() => session.sound()} aria-pressed={info.sound}>
      {info.sound ? <><Volume2 size={16}/>关闭音效</> : <><VolumeX size={16}/>开启音效</>}
    </button>
    </div>
    <div className="v-pause-actions v-leave">
    <button onClick={session.retry}><RotateCcw size={16}/>重新开始</button>
    <button onClick={() => leave()}><ArrowLeft size={16}/>返回工坊</button>
    </div>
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
        {page === 'journey' && <span>奖章 {info.marks.filter(Boolean).length} / {freeIndex}</span>}
        <button className="v-close" onClick={close} aria-label="关闭面板"><X size={19}/></button>
      </header>
      {page === 'atlas' ? <Atlas {...props}/> : page === 'city' && info.city ? <CityMap {...props}/> : page === 'outfit' ? <Outfit {...props}/> : <div className="v-sheet" key={page}>
        {page === 'journey' && <JourneyMenu {...props}/>}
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
