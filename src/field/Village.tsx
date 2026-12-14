import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, CircleHelp, DoorOpen, Focus, Footprints, Gem,
  Heart, HeartCrack, Map as MapIcon, Pause, Shirt, Sparkles, Trophy, Volume2, VolumeX, X, Zap,
} from 'lucide-react'
import { Sigil } from '../app/ui'
import type { RevisionActions } from '../app/commissionRevisions'
import type { JourneyDestination } from './objectives/glimmer'
import { glimmerHint } from './GlimmerPanel'
import { ClockButton } from './Almanac'
import { crossing, exits, regions, route } from './atlas/routes'
import { precinct } from './regions/imperial/streets'
import { charge, spellError } from './equipment'
import { MAX_PER_MODE, numberText } from './expedition'
import type { Inscription, WorkshopSpell } from './grimoire'
import { CircleGlyph, Compass, SpellGlyph } from './Heraldry'
import { chapters, freeIndex, serial, touchHints } from './journey'
import { Panels, type MenuProps } from './Panels'
import { VillageSession, type FieldState } from './session'
import './field.css'

// Browsers synthesize a click for the primary finger only. Keep normal
// keyboard/button activation and also accept a second finger on the belt
// while the first is holding the movement pad.
function press(action: () => void) {
  return {
    onClick: action,
    onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
      if (e.pointerType === 'touch' && !e.isPrimary && !e.currentTarget.disabled) {
        e.preventDefault()
        action()
      }
    },
  }
}

function Status({ info, session }: MenuProps) {
  const chapter = chapters[info.chapter], { progress } = info
  const { region, destination } = info
  const step = !info.room && destination && route(region, destination)[0]
  const hint = exits(region).map(e => e.direction + ' · ' + regions[e.to].name).join('　')
  const free = info.chapter === freeIndex
  const showingChallenge = !free && !step
  const festival = chapter.id === 'eclipse' || chapter.id === 'duet' || !!progress.glimmer
  const target = info.city && !step ? 'city' : free || step ? 'atlas' : progress.glimmer ? 'commission' : 'journey'
  const district = info.door?.street ?? info.room?.door.street ?? (info.city && precinct(info.position.x,info.position.z))
  const cityHint = info.room ? '南门可离开 · 点击查看坊图' :
    info.address ? '沿金色箭头走到门前' : '点击查找建筑 · 走近金印进门'
  return <aside className="v-explore" aria-label="小地图与挑战">
    <button className="v-map" onClick={() => session.input.open('atlas')} aria-label="打开世界地图" title="世界地图 · M">
      <Compass info={info}/>
    </button>
    <div className="v-local">
      <div className="v-location">
        <h1>{regions[region].name}</h1>
        <span>{district || (free ? regions[region].type : chapter.place)}</span>
      </div>
      <button className="v-quest" onClick={() => session.input.open(target)}
        title={target === 'city' ? '皇城坊图 · N' : target === 'atlas' ? '世界地图 · M' : target === 'commission' ? '查看微光委托' : '选择关卡 · J'}>
        <span className="v-quest-head">
          {!showingChallenge ? <MapIcon size={16}/> : progress.finished ? <Check size={16}/> : <b>{serial(info.chapter + 1)}</b>}
          <strong>{step && destination ? '前往' + regions[destination].name : info.city ?
            info.room?.door.name ?? (info.address ? '前往' + info.address.name : '皇城坊图') : progress.glimmer ? '微光委托' : chapter.title}</strong>
          {target === 'city' && <kbd className="v-key-tip">N</kbd>}
          {!festival && showingChallenge && <span data-testid="journey-goal">{progress.label}</span>}
          <ChevronRight size={15}/>
        </span>
        {festival && showingChallenge && <span className="v-rites" data-testid="journey-goal">{progress.label}</span>}
        {showingChallenge && <span className="v-rule-line"><i style={{ width: progress.value * 100 + '%' }}/></span>}
        <span className="v-hint">{info.room ? cityHint : step ? '向' + step.direction + '走到「' + regions[step.to].name + '」路标' : info.city ? cityHint : free ? hint : progress.finished ? '挑战完成' : progress.glimmer ? glimmerHint(progress.glimmer) : <>
          <span className="v-key-tip">{chapter.hint}</span><span className="v-touch-tip">{touchHints[chapter.id]}</span>
        </>}</span>
      </button>
      <ClockButton info={info} session={session}/>
    </div>
  </aside>
}

function Toolbar({ info, session, leave }: MenuProps) {
  const { input } = session
  return <nav className="v-tools" aria-label="旅途菜单">
    <button className="v-return" onClick={() => leave()} aria-label="返回工坊" title="返回工坊"><ArrowLeft size={18}/><span>工坊</span></button>
    <button className="v-map-link" onClick={() => input.open('atlas')} aria-label="世界地图" title="世界地图 · M"><MapIcon size={19}/><kbd>M</kbd></button>
    <button onClick={() => input.open('outfit')} aria-label="角色与装备" title="角色与装备 · I"><Shirt size={19}/></button>
    <button onClick={() => input.open('book')} aria-label="法术书" title="法术书 · B"><BookOpen size={19}/></button>
    <button className="v-extra" onClick={() => input.centre()} aria-label="复位镜头" title="复位镜头 · C"><Focus size={18}/></button>
    <button onClick={() => session.sound()} aria-label={info.sound ? '关闭音效' : '开启音效'}
      title={info.sound ? '关闭音效' : '开启音效'} aria-pressed={info.sound}>{info.sound ? <Volume2 size={18}/> : <VolumeX size={18}/>}</button>
    <button onClick={() => input.open('help')} aria-label="旅行手册" title="操作说明 · H"><CircleHelp size={19}/></button>
    <button onClick={() => input.open('pause')} aria-label="暂停旅途" title="暂停 · Esc"><Pause size={17} fill="currentColor"/></button>
  </nav>
}

function Reserve({ info }: MenuProps) {
  const { maxMana, maxHealth, maxStamina } = info.stats
  return <section className="v-reserve" aria-label="角色状态与召唤物">
    <div className="v-vitals">
      <div role="meter" aria-label="生命" aria-valuemin={0} aria-valuemax={maxHealth} aria-valuenow={info.health}
        title={`生命 ${info.health} / ${maxHealth}`}>
        <Heart size={14} fill="currentColor"/><i><b style={{ width: info.health / maxHealth * 100 + '%' }}/></i>
        <span>{info.health}</span>
      </div>
      <div role="meter" aria-label="体力" aria-valuemin={0} aria-valuemax={maxStamina} aria-valuenow={info.stamina}
        title={`体力 ${info.stamina} / ${maxStamina}`}>
        <Zap size={14} fill="currentColor"/><i><b style={{ width: info.stamina / maxStamina * 100 + '%' }}/></i>
        <span>{info.stamina}</span>
      </div>
    </div>
    <div className="v-mp-line"><Gem size={16}/><strong>法力</strong>
      <span><b data-testid="v-mana">{numberText(info.mana)}</b> / {numberText(maxMana)}</span>
    </div>
    <div className="v-meter" role="meter" aria-label="当前法力" aria-valuemin={0} aria-valuenow={info.mana} aria-valuemax={maxMana}>
      <i style={{ width: 100 * info.mana / maxMana + '%' }}/>
      <b style={{ width: 100 * info.available / maxMana + '%' }}/>
    </div>
    <p className="v-reserve-info">
      <span>可用 <b>{numberText(info.available)}</b></span>
      <span>地阵 <b>{info.circles.length} / {MAX_PER_MODE}</b></span><span>召唤 <b>{info.count}</b></span>
    </p>
    <div className="v-cost" data-testid="v-cost">{info.title
      ? <>{info.title} · 已耗 {numberText(info.cost)} MP</>
      : <><kbd>WASD</kbd> 移动 <kbd>Shift</kbd> 奔跑 <span>拖动转向</span></>}
    </div>
  </section>
}

function Belt({ session, info }: MenuProps) {
  const reserve = (spell: Inscription) => '预留 ' + numberText(charge(spell.mana, info.stats.manaRate)) + ' MP'
  const error = (spell: Inscription) => spellError(info.stats, spell, !!info.preview)
  return <section className="v-belt" aria-label="随身法术">
    <button className="v-equipped" title="查看当前法术" onClick={() => session.input.open('book')}>
      <span>{info.spell.title}</span><b>{error(info.spell) ? '超出魔杖限制' : info.slot === 5 ? info.spell.name : reserve(info.spell)}</b>
    </button>
    <div className="v-slots">
      {session.book.map((spell, i) => {
        const chosen = info.slot === i
        const over = error(spell) || info.available < charge(spell.mana, info.stats.manaRate)
        return <button key={i} aria-label={i + 1 + ' ' + spell.title} aria-pressed={chosen}
          className={'v-slot' + (chosen ? ' v-selected' : '') + (over ? ' v-poor' : '')}
          style={{ '--tone': spell.tint } as CSSProperties}
          {...press(() => session.input.choose(i))} disabled={!spell.program}
          title={spell.error ?? error(spell) ?? (spell.title + ' · ' + spell.name + '\n' + spell.summary + '\n' + reserve(spell))}>
          <SpellGlyph slot={i} spell={spell}/><kbd>{i + 1}</kbd>
        </button>
      })}
    </div>
  </section>
}

function Actions({ info, session }: MenuProps) {
  const { input } = session, placing = !!info.preview
  const joy = (e: ReactPointerEvent<HTMLDivElement>) => input.joystick(e.currentTarget, e.nativeEvent)
  return <>
    <div className="v-joystick" role="group" aria-label="移动摇杆" onPointerDown={joy} onPointerMove={joy}
      onPointerUp={joy} onPointerCancel={joy} onLostPointerCapture={joy}><i><Footprints size={18}/></i></div>
    <section className="v-actions" aria-label="施法操作" data-gesture={info.gesture}
      style={{ '--casting': info.casting * 360 + 'deg' } as CSSProperties}>
      {(placing || info.prepared > 0) && <button className="v-store" {...press(() => input.inscribe())}
        title={placing ? '留下法阵，稍后启动 · F' : '一起启动所有待机法阵 · F'}>
        <Sparkles size={14}/><span>{placing ? '留阵' : '启阵 ×' + info.prepared}</span><kbd>F</kbd>
      </button>}
      <button className="v-cancel" {...press(() => placing ? input.cancel() : input.dispel())}
        aria-label={placing ? '取消 Esc' : '解除 X'} title={placing ? '取消布阵 · Esc' : '解除全部法术 · X'}
        disabled={!placing && !info.casting && !info.active && !info.prepared}>
        <X size={15}/><span>{placing ? '取消' : '解除'}</span><kbd>{placing ? 'Esc' : 'X'}</kbd>
      </button>
      <button className="v-action v-ground" aria-label={placing ? '确认 E' : '地面布阵 E'} aria-pressed={placing}
        {...press(() => input.ground())} title="地面法阵 · E">
        <CircleGlyph/><span>{placing ? '确认' : '布阵'}</span><kbd>E</kbd>
      </button>
      <button className="v-action v-staff" aria-label={placing ? '落阵 空格' : '法杖施法 空格'} {...press(() => input.staff())}
        title="法杖施法 · 空格" style={{ '--tone': info.spell.tint } as CSSProperties}>
        {placing ? <Check size={31}/> : <CircleGlyph staff/>}<span>{placing ? '落阵' : '施法'}</span><kbd>空格</kbd>
      </button>
    </section>
  </>
}

function Feedback({ session, info }: MenuProps) {
  const { preview, notice, chapter, progress } = info
  const approach = !info.room && crossing(info.region, info.position, 8)
  const ending = [chapter !== freeIndex && !progress.finished && '挑战',
    (info.active || info.prepared || info.gesture) && '法术'].filter(Boolean).join('和')
  return <>
    {progress.finished && (progress.glimmer ? <button className="v-complete" onClick={() => session.input.open('commission')}>
      <Trophy size={20}/><span><b>委托达标</b><span>查看微光结算</span></span><ArrowRight size={18}/>
    </button> : <button className="v-complete" onClick={() => void session.travel(chapter + 1)}>
      <Trophy size={20}/><span><b>挑战完成</b><span>{chapter + 1 === freeIndex ? '自由漫游' : '下一关 · ' + chapters[chapter + 1].title}</span></span><ArrowRight size={18}/>
    </button>)}
    <div className="v-feedback" role="status">
      {info.door && !preview && !info.injury && (!notice || info.room || info.address === info.door || ending) ? <button className="v-door" {...press(session.interact)}
        aria-keyshortcuts="G">
        <DoorOpen size={19}/><span>{info.room ? '离开' : '进入'}{info.door.name}
        {ending && <small>将解除当前法术</small>}</span><kbd className="v-key-tip">G</kbd>
      </button> : info.injury ? <span data-invalid><HeartCrack size={16} aria-hidden/>{notice}</span>
        : info.recovering ? <span data-invalid>生命恢复到 25 后可再次施法和奔跑。</span>
        : approach && ending && !preview ? <span>前往{regions[approach.to].name}将结束当前{ending}</span>
        : notice ? <span>{notice}</span> : preview && <span data-invalid={!!preview.error}>
        <Sparkles size={15}/>{preview.error ?? '点击地面或再次按 E 布阵'}
      </span>}
    </div>
  </>
}

function Overlay(props: MenuProps) {
  const { info, session } = props
  // A modal keeps the canvas inert until React has removed the dialog.
  // Restore keyboard control after waiting, travelling or closing a menu.
  useEffect(() => {
    if (!info.panel) session.input.focus()
  }, [info.panel, session])
  return <>
    <div className="v-hud" data-quiet={info.quiet} data-mode={info.preview ? 'ground' : 'staff'}
      data-testid="village-hud" data-chapter={chapters[info.chapter].id} data-tick={info.tick}
      data-variant={info.challenge.variantId} data-rule-version={info.challenge.ruleVersion}
      data-attempt={info.attemptId} data-complete={info.progress.finished}
      data-region={info.region} data-explored={info.explored.join(' ')} data-y={info.position.y.toFixed(3)}
      data-room={info.room?.door.id} data-door={info.door?.id} data-address={info.address?.id}
      data-speed={info.speed.toFixed(3)} data-x={info.position.x.toFixed(3)} data-z={info.position.z.toFixed(3)}
      data-circles={info.circles.map(p => [p.x.toFixed(2), p.z.toFixed(2)].join(',')).join(' ')}
      data-entities={info.count} data-slot={info.slot + 1} data-active={info.active} data-prepared={info.prepared}>
      <Status {...props}/><Toolbar {...props}/>
      <Reserve {...props}/><Belt {...props}/><Actions {...props}/><Feedback {...props}/>
    </div>
    {info.panel && <Panels {...props} key={info.panel + (info.attemptId ?? '')}/>}
  </>
}

interface VillageProps {
  workshop: WorkshopSpell
  chapter: number
  challenge?: JourneyDestination
  revisions?: RevisionActions
  exit(chapter: number, edit?: Inscription, challenge?: JourneyDestination): void
}

export default function Village({ workshop, chapter, challenge, revisions, exit }: VillageProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const session = useRef<VillageSession | undefined>(undefined)
  const initial = useRef({ workshop, chapter, challenge })
  const [info, setInfo] = useState<FieldState>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let delayed: number | undefined
    const journey = new VillageSession(canvas.current!, setInfo, (message, retryEntry) => {
      // On a cold-start GPU reset nothing playable has been shown yet. Try
      // once with a fresh canvas and smaller allocations. Never silently
      // restart a live challenge or overwrite the workshop's current draft.
      if (retryEntry && attempt === 0) {
        delayed = window.setTimeout(() => setAttempt(1), 420)
      } else setError(message)
    }, revisions)
    session.current = journey
    void journey.start(initial.current.workshop, initial.current.chapter, attempt > 0, initial.current.challenge)
    return () => { clearTimeout(delayed); journey.dispose() }
  }, [attempt, revisions])
  function reload() {
    if (info) {
      initial.current.chapter = info.chapter
      initial.current.challenge = info.challenge
    }
    setError('')
    setInfo(undefined)
    setAttempt(n => n + 1)
  }
  const leave = (edit?: Inscription) => exit(info?.chapter ?? initial.current.chapter, edit, info?.challenge ?? initial.current.challenge)
  return <main className="village" aria-label="星栖村冒险">
    <canvas ref={canvas} key={attempt} tabIndex={0} className="v-world"
      aria-label={(info?.room?.door.name ?? (info ? regions[info.region].name : '星栖村')) +
        '三维场景。方向键移动，M 打开地图，空格施法，E 布阵，H 查看操作说明。' + (info?.city ? 'N 打开皇城坊图，G 在门前进出。' : '')}/>
    {error || !info || !session.current ? <div className="v-loading">
      <Sigil size={78}/>
      {error ? <div role="alert">
        <h2>未能进入星栖村</h2><p>{error}</p>
        <button onClick={reload}>重新载入</button>
      </div> : <h2 role="status">正在前往星栖村…</h2>}
      <button onClick={() => leave()}><ArrowLeft size={16}/>返回工坊</button>
    </div> : <Overlay info={info} session={session.current} leave={leave}/>}
  </main>
}
