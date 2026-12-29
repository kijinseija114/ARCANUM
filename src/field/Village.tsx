import { CommonsPanel } from './CommonsPanel'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, DoorOpen, Flag, Footprints, Gem,
  Flame, Gauge, Heart, HeartCrack, Map as MapIcon, Pause, RotateCcw, Shirt, Sparkles, Timer, Trophy, X, Zap,
} from 'lucide-react'
import { Sigil } from '../app/ui'
import type { RevisionActions } from '../app/commissionRevisions'
import type { JourneyDestination } from './objectives/glimmer'
import { glimmerHint } from './GlimmerPanel'
import type { SalvageProgress } from './objectives/salvage'
import type { FireProgress } from './objectives/firewatch'
import { riverBudget } from './objectives/river'
import { SteamGauge, steamHint } from './SteamGauge'
import { airplayHint } from './AirplayPanel'
import { ClockButton } from './Almanac'
import { crossing, exits, regions, route } from './atlas/routes'
import { precinct } from './regions/imperial/streets'
import { charge, spellError } from './equipment'
import { MAX_PER_MODE, numberText } from './expedition'
import type { Inscription, WorkshopSpell } from './grimoire'
import { CircleGlyph, Compass, SpellGlyph } from './Heraldry'
import { chapters, freeIndex, serial, touchHints, trialOutcome } from './journey'
import { Panels, type MenuProps } from './Panels'
import { VillageSession, type FieldState } from './session'
import './field.css'
import {HandBelt,Rune} from './HandBelt'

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

function salvageHint(run: SalvageProgress) {
  if (run.finished) return (run.broken ? '破损 ' + run.broken + ' 件 · ' : '') + '本局消耗 ' + numberText(run.mana) + ' MP'
  if (run.broken) return '破损 ' + run.broken + ' 件，继续抢运其余货物或按 R 重试。'
  if (run.settling) return '保持低速半秒，货物就会入库。'
  if (run.fastest > .6) return '最快 ' + run.fastest.toFixed(1) + ' m/s · 减至 0.6 以下'
  if (run.count >= 2) return '靠近金圈再拉滚石，冲过头就绕到另一侧。'
}

function fireHint(run: FireProgress, slot: number) {
  const condition = Math.floor(run.condition * 100) + '%'
  if (run.outcome) return '完好 ' + condition + ' · 移热 ' + Math.round(run.movedJ / 1000) + ' kJ · ' + numberText(run.mana) + ' MP'
  if (run.streak) return '两箱降温 · 稳定 ' + (run.streak / 60).toFixed(1) + ' / 2.0 s'
  if (slot === 1) return '拉开两箱阻断蔓延，再切回汲火降温。'
  if (!run.ice) return '冰已融尽，趁融水没沸腾继续汲火。'
  if (run.condition < .75) return '完好度 ' + condition + ' · 快用汲火降温！'
  if (run.burning === 2) return '两箱起火！用汲火布阵，再连续挥杖。'
  if (run.hottest && run.burning === 0) return '空格或点木箱，降到 200°C 以下。'
}

function Status({ info, session }: MenuProps) {
  const chapter = chapters[info.chapter], { progress } = info
  const { region, destination } = info
  const step = !info.room && destination && route(region, destination)[0]
  const hint = exits(region).map(e => e.direction + ' · ' + regions[e.to].name).join('　')
  const free = info.chapter === freeIndex
  const [readout, setReadout] = useState(false)
  const rescue = progress.smoke
  const river=progress.river
  const challengeHint = river ? river.outcome ? '试放结束，可重试。'
    : !river.released ? river.seal ? '壶口封好了。挥杖，撤掉托板。' : undefined
    : river.thickness<.0042 ? '冰变薄了。换到护渠，挥杖降温。' : '最后两秒，全渠的冰都得有 3 毫米厚。'
    : rescue ? rescue.outcome ? '排烟试验结束' : rescue.released > 0 ? '烟气爆燃，室内压力回升！'
    : rescue.woodC >= 200 ? '先用引热给木箱降温，热烟遇到新鲜空气可能复燃。'
    : rescue.sealed ? '木箱冷下来了。换到启扉，挥杖开窗。' : '保持通风，等烟气散去、氧气回升。'
    : progress.airplay ? airplayHint(progress.airplay, info.slot, info.circles.length > 0)
    : progress.steam ? steamHint(progress.steam, info.slot)
    : progress.fire ? fireHint(progress.fire, info.slot) : progress.salvage && salvageHint(progress.salvage)
  const showingChallenge = !free && !step
  const outcome = trialOutcome(progress)
  const iceTrial = progress.crossing ?? progress.bridge
  const timerOnly = iceTrial && info.usingHand && !readout
  const failed = !!outcome && outcome !== 'saved'
  const festival = chapter.id === 'eclipse' || chapter.id === 'duet' || !!progress.glimmer || !!progress.salvage || !!progress.fire || !!progress.steam || !!progress.airplay || !!rescue || !!progress.bridge || !!progress.crossing || !!river
  const target = info.city && !step ? 'city' : free || step ? 'atlas' : progress.glimmer ? 'commission' : 'journey'
  const district = info.door?.street ?? info.room?.door.street ?? (info.city && precinct(info.position.x,info.position.z))
  const cityHint = info.room ? '南门可离开 · 点击查看坊图' :
    info.address ? '沿金色箭头走到门前' : '点击查找建筑 · 走近金印进门'
  const detailed = river || rescue || progress.airplay || progress.crossing || progress.bridge
  if (session.input.inspecting && !info.panel && !info.preview) return <CommonsPanel session={session}/>
  return <aside className="v-explore" aria-label="小地图与挑战">
    <button className="v-map" onClick={() => session.input.open('atlas')} aria-label="打开世界地图" title="世界地图 · M">
      <Compass info={info}/>
    </button>
    <div className="v-local" data-ice-trial={iceTrial ? true : undefined}>
      <div className="v-location">
        <h1>{regions[region].name}</h1>
        <span>{district || (free ? regions[region].type : chapter.place)}</span>
      </div>
      {(!session.input.game.commons && (!info.usingHand || !free || info.city) || step) && <button className="v-quest" onClick={() => session.input.open(target)}
        title={target === 'city' ? '皇城坊图 · N' : target === 'atlas' ? '世界地图 · M' : target === 'commission' ? '查看微光委托' : '选择关卡 · J'}>
        <span className="v-quest-head">
          {!showingChallenge ? <MapIcon size={16}/> : failed ? <RotateCcw size={16}/> : progress.airplay || rescue ? <DoorOpen size={16}/> : progress.steam ? <Gauge size={16}/> : progress.fire ? <Flame size={16}/>
            : progress.salvage ? <Timer size={16}/> : progress.finished ? <Check size={16}/> : <b>{serial(info.chapter + 1)}</b>}
          <strong>{step && destination ? '前往' + regions[destination].name : info.city ?
            info.room?.door.name ?? (info.address ? '前往' + info.address.name : '皇城坊图') : progress.glimmer ? '微光委托' : chapter.title}</strong>
          {target === 'city' && <kbd className="v-key-tip">N</kbd>}
          {showingChallenge && (!festival || timerOnly) && <span data-testid="journey-goal">
            {timerOnly ? iceTrial.seconds+'s' : progress.label}
          </span>}
          <ChevronRight size={15}/>
        </span>
        {festival && showingChallenge && !timerOnly && <span className="v-rites" data-testid="journey-goal">{progress.label}</span>}
        {showingChallenge && progress.steam && <SteamGauge run={progress.steam}/>}
        {showingChallenge && readout && river && <span className="v-rites" data-testid="river-state" style={{display:'flex',alignItems:'center',gap:9}}>
          <svg viewBox="0 0 60 60" width="48" height="48" role="img" aria-label="冰渠厚度俯视图，橙色低于 3 毫米，蓝色达标">
            {river.sheet.map((h,i)=><rect key={i} x={10*(i%6)} y={10*Math.floor(i/6)} width="9" height="9" rx="1"
              fill={h<.003?'#fe834a':h<.0042?'#479ac8':h<.006?'#80d5f4':'#e6feff'}/>)}
          </svg>
          <span>渠油 {(1000*river.oil).toFixed(1)} g · 余 {Math.max(0,riverBudget-river.spent)} MP<br/>
            {river.sheet.filter(h=>h>=.003).length}/36 格达标 · {(river.stable/60).toFixed(1)}/2 s</span>
        </span>}
        {showingChallenge && readout && progress.crossing && <span className="v-rites" data-testid="crossing-state">
          冰上 {progress.crossing.distance.toFixed(2)} m · 峰值 {(progress.crossing.peak/1e6).toFixed(2)} MPa
        </span>}
        {showingChallenge && readout && progress.bridge && <span className="v-rites" data-testid="bridge-state">
          {progress.bridge.open ? '已卸托' : '待投放'} · 峰值 {(progress.bridge.stress/1e6).toFixed(2)} MPa · 稳定 {(progress.bridge.stable/60).toFixed(1)} s
        </span>}
        {showingChallenge && readout && rescue && <span className="v-rites" data-testid="smoke-state">
          {rescue.sealed ? '密闭' : '通风'} · {rescue.released > 0 ? '释热 ' + Math.round(rescue.released/1000) : '余能 ' + Math.round(rescue.energy/1000)} kJ · {(rescue.pressure/1000).toFixed(1)} kPa
        </span>}
        {showingChallenge && readout && progress.airplay && <span className="v-rites">
          {progress.airplay.sealed ? '密闭' : '通风'} · 门{progress.airplay.door ? '开' : '关'} · 窗{progress.airplay.window ? '开' : '关'} · {progress.airplay.speed.toFixed(1)} m/s
        </span>}
        {showingChallenge && <span className="v-rule-line"><i style={{ width: progress.value * 100 + '%' }}/></span>}
        {(step || (!failed && !iceTrial && chapter.id!=='lantern')) && <span className="v-hint">{info.room ? cityHint : step ? '向' + step.direction + '走到「' + regions[step.to].name + '」路标' : info.city ? cityHint : free ? hint : challengeHint ?? (progress.finished ? '挑战完成' : progress.glimmer ? glimmerHint(progress.glimmer) : <>
          <span className="v-key-tip">{chapter.hint}</span><span className="v-touch-tip">{touchHints[chapter.id]}</span>
        </>)}</span>}
      </button>}
      {showingChallenge && detailed && <button className="v-observe" aria-expanded={readout}
        onClick={e => { setReadout(v => !v); if (e.detail) session.input.focus() }}><Gauge size={15}/>{readout ? '收起读数' : '现场读数'}</button>}
      {session.input.game.commons ? <div className="v-station">
        <ClockButton info={info} session={session}/>
        {!info.panel && !info.preview && <CommonsPanel session={session}/>}
      </div> : <ClockButton info={info} session={session}/>}
      {info.roomAir && <div className="v-vent" role="group" aria-label="室内通风">
        <details>
          <summary><span>{info.roomAir.sealed ? '室内密闭' : '正在通风'}</span><span>读数<ChevronRight size={14}/></span></summary>
          <dl>
            <div><dt>相对外界气压</dt><dd>{info.roomAir.pressure > 0 ? '+' : ''}{info.roomAir.pressure} Pa</dd></div>
            <div><dt>身边的氧气</dt><dd>{info.roomAir.oxygen}%</dd></div>
            <div><dt>室内蒸汽</dt><dd>{info.roomAir.steam} g</dd></div>
          </dl>
          <div>{info.roomAir.controls.map(p =>
          <button key={p.name} disabled={p.broken} data-open={p.open} title={'走近' + p.name + '后点按开关'}
            onClick={() => session.toggleOpening(p.point)}>{p.broken ? p.name + '已破' : (p.open ? '关' : '开') + p.name}</button>)}</div>
        </details>
      </div>}
    </div>
  </aside>
}

function Toolbar({ session, leave,info }: MenuProps) {
  const { input } = session
  return <nav className="v-tools" aria-label="旅途菜单">
    {!info.usingHand && <><button className="v-return" onClick={() => leave()} aria-label="返回工坊" title="返回工坊"><ArrowLeft size={18}/><span>工坊</span></button>
    <button onClick={() => input.open('journey')} aria-label="选择关卡" title="选择关卡 · J"><Flag size={18}/></button>
    <button onClick={() => input.open('outfit')} aria-label="角色与装备" title="角色与装备 · I"><Shirt size={19}/></button></>}
    <button onClick={() => input.open('book')} aria-label="法术书" title="法术书 · B"><BookOpen size={19}/></button>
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
        {info.health < maxHealth && <span>{info.health}</span>}
      </div>
      <div role="meter" aria-label="体力" aria-valuemin={0} aria-valuemax={maxStamina} aria-valuenow={info.stamina}
        title={`体力 ${info.stamina} / ${maxStamina}`}>
        <Zap size={14} fill="currentColor"/><i><b style={{ width: info.stamina / maxStamina * 100 + '%' }}/></i>
        {info.stamina < maxStamina && <span>{info.stamina}</span>}
      </div>
    </div>
    <div className="v-mp-line"><Gem size={16}/><strong>法力</strong>
      <span><b data-testid="v-mana">{numberText(info.mana)}</b>{info.mana < maxMana && <> / {numberText(maxMana)}</>}</span>
    </div>
    <div className="v-meter" role="meter" aria-label="当前法力" aria-valuemin={0} aria-valuenow={info.mana} aria-valuemax={maxMana}>
      <i style={{ width: 100 * info.mana / maxMana + '%' }}/>
      <b style={{ width: 100 * info.available / maxMana + '%' }}/>
    </div>
    {(info.available !== info.mana || info.circles.length > 0 || info.count > 0) && <p className="v-reserve-info">
      {info.available !== info.mana && <span>可用 <b>{numberText(info.available)}</b></span>}
      {info.circles.length > 0 && <span>地阵 <b>{info.circles.length} / {MAX_PER_MODE}</b></span>}
      {info.count > 0 && <span>召唤 <b>{info.count}</b></span>}
    </p>}
    {info.title && (!info.usingHand || info.inspecting) && <div className="v-cost" data-testid="v-cost">{info.title} · 已耗 {numberText(info.cost)} MP</div>}
  </section>
}

function Belt({ session, info }: MenuProps) {
  if(info.usingHand) return null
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
    {info.usingHand ? <section aria-label="施法操作" data-gesture={info.gesture}>
      <HandBelt info={info} choose={art=>input.art(art)}/>
      {info.chapter!==freeIndex && <button className="v-unbind" aria-keyshortcuts={String(info.slot+1)} onClick={()=>input.choose(info.slot)}>
        <SpellGlyph slot={info.slot} spell={info.spell}/>{info.spell.title}</button>}
    </section> : <section className="v-actions" aria-label="施法操作" data-gesture={info.gesture}
      style={{ '--casting': info.casting * 360 + 'deg' } as CSSProperties}>
      {(placing || info.prepared > 0) && <button className="v-store" {...press(() => input.inscribe())}
        title={placing ? '留下法阵，稍后启动 · F' : '一起启动所有待机法阵 · F'}>
        <Sparkles size={14}/><span>{placing ? '留阵' : '启阵 ×' + info.prepared}</span><kbd>F</kbd>
      </button>}
      {(placing || !!info.casting || !!info.active || !!info.prepared) && <button className="v-cancel" {...press(() => placing ? input.cancel() : input.dispel())}
        aria-label={placing ? '取消 Esc' : '解除 X'} title={placing ? '取消布阵 · Esc' : '解除全部法术 · X'}
        >
        <X size={15}/><span>{placing ? '取消' : '解除'}</span><kbd>{placing ? 'Esc' : 'X'}</kbd>
      </button>}
      <button className="v-action v-ground" aria-label={placing ? '确认 E' : '地面布阵 E'} aria-pressed={placing}
        {...press(() => input.ground())} title="地面法阵 · E">
        <CircleGlyph/><span>{placing ? '确认' : '布阵'}</span><kbd>E</kbd>
      </button>
      <button className="v-action v-staff" aria-label={placing ? '落阵 空格' : '法杖施法 空格'} {...press(() => input.staff())}
        title="法杖施法 · 空格" style={{ '--tone': info.spell.tint } as CSSProperties}>
        {placing ? <Check size={31}/> : <CircleGlyph staff/>}<span>{placing ? '落阵' : '施法'}</span><kbd>空格</kbd>
      </button>
    </section>}
    {!info.usingHand && info.art && !placing &&
      <button className="v-unbind" aria-label="直接施法" aria-keyshortcuts="Z" onClick={()=>input.art()}>
        <Rune art={info.art}/>直接施法</button>}
  </>
}

function Feedback({ session, info }: MenuProps) {
  const { preview, notice, chapter, progress } = info
  const approach = !info.room && crossing(info.region, info.position, 8)
  const ending = [chapter !== freeIndex && !progress.finished && '挑战',
    (info.active || info.prepared || info.gesture) && '法术'].filter(Boolean).join('和')
  return <>
    {progress.finished && (progress.river ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.river.outcome==='saved'?'冰渠保全 · '+progress.river.score+' 分'
        :progress.river.outcome==='budget'?'护渠法力超支':'冰层未能稳住'}</b><span>再来一局</span></span>
    </button> : progress.crossing ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.crossing.outcome==='saved'?'踏冰渡渠成功':progress.crossing.outcome==='cracked'?'冰面失稳落水':'渡渠超时'}</b><span>再来一局</span></span>
    </button> : progress.bridge ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.bridge.outcome === 'saved' ? '冰桥承重通过 · ' + progress.bridge.score + ' 分'
        : progress.bridge.outcome === 'cracked' ? '冰桥断裂' : progress.bridge.outcome === 'sank' ? '试球落水' : '试载超时'}</b><span>再来一局</span></span>
    </button> : progress.smoke ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.smoke.outcome === 'saved' ? '排烟完成 · ' + progress.smoke.score + ' 分'
        : progress.smoke.outcome === 'flash' ? '烟气爆燃 · 释热 ' + Math.round(progress.smoke.released/1000) + ' kJ' : '排烟超时'}</b><span>再来一局</span></span>
    </button> : progress.airplay ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.airplay.outcome === 'saved' ? '排险完成 · ' + progress.airplay.score + ' 分'
        : progress.airplay.outcome === 'leak' ? '房屋破损，无法密闭' : '排险超时'}</b><span>再来一局</span></span>
    </button> : progress.steam ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.steam.outcome === 'saved' ? '稳压完成 · ' + progress.steam.score + ' 分'
        : progress.steam.outcome === 'ruptured' ? '容器破裂' : progress.steam.outcome === 'depleted' ? '氧气不足' : '调压超时'}</b><span>再来一局</span></span>
    </button> : progress.fire ? <button className="v-complete" onClick={session.retry}>
      <RotateCcw size={20}/><span><b>{progress.fire.outcome === 'saved' ? '保住两箱 · ' + progress.fire.score + ' 分'
        : progress.fire.outcome === 'lost' ? '货损过重' : '救火超时'}</b><span>再来一局</span></span>
    </button> : progress.salvage ? <button className="v-complete" onClick={session.retry}>
      <Trophy size={20}/><span><b>{progress.salvage.count === 4 ? '全部入库' : progress.salvage.broken
        ? '入库 ' + progress.salvage.count + '/4' : '时间到'} · {progress.salvage.score} 分</b><span>再来一局</span></span><ArrowRight size={18}/>
    </button> : progress.glimmer ? <button className="v-complete" onClick={() => session.input.open('commission')}>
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
    <div className="v-hud" inert={!!info.panel} aria-hidden={info.panel ? true : undefined} data-quiet={info.quiet} data-mode={info.preview ? 'ground' : 'staff'}
      data-testid="village-hud" data-chapter={chapters[info.chapter].id} data-tick={info.tick}
      data-hand={info.usingHand?info.art:undefined} data-charging={info.charging} data-contact={info.contact}
      data-locked={info.locked} data-blocked={info.blocked} data-starved={info.starved}
      data-surface={info.surface} data-ice={info.ice} data-fire={info.fire} data-current={info.flow?.toFixed(4)}
      data-spent={info.total} data-spring={info.spring}
      data-parcel={info.parcel} data-west-gate={info.westGate}
      data-radiance={info.exposure.heat.toFixed(2)} data-breath={info.exposure.breath.toFixed(2)}
      data-field-fire={info.fieldFire} data-soot={info.soot} data-scorched={info.scorched}
      data-flood={info.flood} data-fallen={info.fallen} data-gust={info.gust}
      data-front-open={info.frontOpen} data-front-broken={info.frontBroken}
      data-front-in={info.frontIn} data-front-out={info.frontOut}
      data-earth={info.earth} data-soil={info.soil} data-embers={info.embers}
      data-arrived-water={info.arrivals?.waterKg} data-sent-water={info.departures?.waterKg}
      data-arrived-load={info.arrivals?.solidKg} data-sent-load={info.departures?.solidKg} data-arrived-fuel={info.arrivals?.solidFuelJ}
      data-arrived-soot={info.arrivals?.wetSootKg} data-wet-soot={info.wetSoot}
      data-arrived-silt={info.arrivals?.sedimentKg} data-scour={info.scour} data-silt={info.sediment}
      data-arrived-ash={info.arrivals?.embers} data-sent-ash={info.departures?.embers}
      data-arrived-steam={info.arrivals?.steamKg} data-arrived-smoke={info.arrivals?.smokeKg} data-lift={info.lift} data-indoor-smoke={info.indoorSmoke}
      data-breaks={info.breaks} data-spill={info.spill} data-draft={info.draft??0} data-transfer={info.transfer}
      data-jets={info.venting} data-burned={info.flames??0}
      data-variant={info.challenge.variantId} data-rule-version={info.challenge.ruleVersion}
      data-attempt={info.attemptId} data-complete={info.progress.finished} data-trial={trialOutcome(info.progress)}
      data-pressure={info.progress.smoke?.pressure ?? info.progress.steam?.gaugePa ?? info.progress.airplay?.gaugePa} data-valve={info.progress.steam?.chamber?.valve}
      data-sealed={info.progress.airplay?.sealed} data-steamed={info.progress.airplay?.ready} data-broken={info.progress.airplay?.broken}
      data-region={info.region} data-explored={info.explored.join(' ')} data-y={info.position.y.toFixed(3)}
      data-room={info.room?.door.id} data-door={info.door?.id} data-address={info.address?.id}
      data-speed={info.speed.toFixed(3)} data-x={info.position.x.toFixed(3)} data-z={info.position.z.toFixed(3)}
      data-circles={info.circles.map(p => [p.x.toFixed(2), p.z.toFixed(2)].join(',')).join(' ')}
      data-entities={info.count} data-slot={info.slot + 1} data-active={info.active} data-prepared={info.prepared}>
      <div className="v-heat-edge" aria-hidden="true" style={{opacity:info.exposure.heat}}/>
      <div className="v-smoke-edge" aria-hidden="true" style={{opacity:info.exposure.breath}}/>
      <span aria-live="polite" aria-atomic="true" className="v-exposure-voice">
        {info.exposure.heat>.17?'灼热，离开火源或热水':''}
        {info.exposure.breath>.16?'呼吸困难，离开房间或打开门窗':''}
      </span>
      <Status key={info.chapter} {...props}/><Toolbar {...props}/>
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
        (info?.usingHand?'三维场景。方向键移动。指向物体，点按或按空格施法。Z 切换法术，M 打开地图，H 查看操作说明。':
          '三维场景。方向键移动，M 打开地图，空格施法，E 布阵，H 查看操作说明。') + (info?.city ? 'N 打开皇城坊图，G 在门前进出。' : '')}/>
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
