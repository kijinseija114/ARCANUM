import type { CSSProperties, ReactNode } from 'react'
import {
  ArrowLeft, BookOpen, Box, Braces, Check, ChevronDown, CircleHelp, CodeXml, Crosshair, FileUp, Focus, Hammer,
  Hexagon, Map, Maximize, Minimize, Mouse, Orbit, PanelLeftOpen, PanelRightOpen, Pause,
  Play, RotateCcw, Save, Scan, SlidersHorizontal, Square, StepForward, Terminal, Trophy,
} from 'lucide-react'
import type { Session, Experiment } from './experiment'
import { bodyLabel, phaseTitle } from './experiment'
import { digits, IconButton, Sigil } from './ui'
import type { EntityHandle } from '../contracts'

export type DialogName = 'library' | 'save' | 'guide' | 'files' | 'trials' | 'physics' | 'readings'
export type View = 'stage' | 'source' | 'runes' | 'debug'

export function Toolbar({ session, compile, cast, step, togglePause, reset, stop, open, busy, village, play }: {
  session?: Session; busy: boolean
  compile(): void; cast(): void; step(): void; togglePause(): void; stop(): void; reset(): void
  open(name: DialogName): void; village(): void; play(): void
}) {
  const enabled = !!session && !busy
  const running = session?.phase === 'running'
  const active = session?.runtime.status === 'running'
  return <header className="toolbar">
    <div className="toolbar-left">
      <button className="play-return" aria-label="返回试验场" title="返回试验场，保留当前草稿和场景" onClick={play}>
        <ArrowLeft size={17}/><Sigil size={27}/><span>返回试验场</span>
      </button>
      <span className="v-rule"/>
      <button type="button" className="nav-action" disabled={!enabled} onClick={() => open('library')} aria-label="法术库" title="法术库">
        <BookOpen size={17}/><span>法术库</span><ChevronDown className="dropdown" size={13}/>
      </button>
      <button type="button" className={'nav-action' + (session?.challenge ? ' chosen' : '')}
        disabled={!enabled} onClick={() => open('trials')} aria-label="试炼" title="试验场挑战">
        <Trophy size={16}/><span>试炼</span>
      </button>
    </div>
    <div className="run-tools">
      <button className="btn compile" disabled={!enabled} aria-label="编译 Ctrl + Enter" aria-keyshortcuts="Control+Enter" onClick={compile} title="编译  Ctrl + Enter">
        <Hammer size={16}/>编译<kbd>⌃ ↵</kbd>
      </button>
      <button className="btn gold cast" aria-label="施法 F5" aria-keyshortcuts="F5" onClick={cast} title="从头施法  F5" disabled={!enabled}>
        <Play size={15} fill="currentColor"/>施法<kbd>F5</kbd>
      </button>
      <span className="v-rule"/>
      <IconButton icon={running ? Pause : Play} label={running ? '暂停' : '继续'} disabled={!active || busy} shortcut="F8" onClick={togglePause}/>
      <IconButton icon={StepForward} label="单步执行" disabled={!enabled} shortcut="F10" onClick={step}/>
      <IconButton icon={Square} label="停止" size={15} disabled={!active} shortcut="Shift + F5" onClick={stop} className="stop"/>
      <IconButton icon={RotateCcw} label="重置世界" onClick={reset} disabled={!enabled}/>
    </div>
    <div className="toolbar-right">
      <button className="village-entry" onClick={village} disabled={!enabled} aria-label="进入星栖村" title="进入星栖村 · 移动施法与关卡">
        <Map size={17}/><span>星栖村</span>
      </button>
      <IconButton icon={Save} label="保存法术" shortcut="Ctrl + S" disabled={!enabled} onClick={() => open('save')}/>
      <IconButton icon={FileUp} label="导入与导出" disabled={!enabled} onClick={() => open('files')}/>
      <span className="v-rule"/>
      <IconButton icon={CircleHelp} size={19} label="工坊手册" onClick={() => open('guide')}/>
    </div>
  </header>
}

export function StageOverlay({ session, experiment, fullscreen, toggleFull, openTrials, openPhysics, select, showCode, showRunes, toggleCode, toggleRunes }: {
  openPhysics(): void
  session: Session; experiment: Experiment; fullscreen: boolean
  toggleFull(): void; openTrials(): void; select(handle: EntityHandle): void
  showCode: boolean; showRunes: boolean; toggleCode(): void; toggleRunes(): void
}) {
  const { selected: body, challenge, phase } = session
  const name = challenge?.name ?? '星穹试验场'
  return <>
    <div className="stage-head">
      <div className="stage-title">
        <h2><span className="location-glyph"><Orbit size={18}/></span>{name}</h2>
        <span className={'runtime-status phase-' + phase} data-testid="phase" aria-live="polite">
          <i/>{phaseTitle[phase]}
        </span>
      </div>
      <div className="stage-controls">
        <button className="physics-open" onClick={openPhysics} title="物理装配" aria-label="物理装配">
          <SlidersHorizontal size={15}/><span>物理装配</span>
        </button>
        {!showCode && !fullscreen && <IconButton icon={PanelLeftOpen} label="显示源码" onClick={toggleCode} className="desktop-only"/>}
        {!showRunes && !fullscreen && <IconButton icon={PanelRightOpen} label="显示符文面板" onClick={toggleRunes} className="desktop-only"/>}
        <IconButton icon={Scan} label="复位相机" size={16} onClick={() => experiment.resetCamera()}/>
        <IconButton icon={fullscreen ? Minimize : Maximize} size={16} label={fullscreen ? '退出专注视图' : '放大试验场'} onClick={toggleFull}/>
        {!challenge && <div className="camera-help"><Mouse size={14}/>拖动旋转 · 右键平移 · 滚轮缩放</div>}
      </div>
    </div>
    <TrialProgress session={session} openTrials={openTrials}/>
    <div className="stage-foot">
      <BodyPicker session={session} select={select}/>
      <div className="coordinates" data-testid="position" aria-label="所选实体坐标">
        {(['x', 'y', 'z'] as const).map(axis => <span key={axis}><b>{axis.toUpperCase()}</b>{body.position[axis].toFixed(2)}</span>)}
      </div>
    </div>
  </>
}

export function TrialProgress({ session, openTrials }: { session: Session; openTrials(): void }) {
  const { challenge, progress } = session
  if (!challenge || !progress) return null
  return <button className={'trial-progress' + (progress.complete ? ' done' : '')} onClick={openTrials}>
      <span>{progress.complete ? <Check size={16}/> : <Trophy size={14}/>}
        {progress.complete ? '试炼完成' : progress.label}<ChevronDown size={12}/></span>
      <span>{challenge.detail}</span>
      <i style={{ '--progress': progress.value * 100 + '%' } as CSSProperties}/>
    </button>
}

export function BodyPicker({ session, select }: { session: Session; select(handle: EntityHandle): void }) {
  const { selected: body, target, frame } = session
  const selectedTarget = target === body.handle.id
  const aim = frame.bodies.find(b => b.handle.id === target)
  return <div className="selection">
    <label className="select-body" title={selectedTarget ? '施法目标，可点击场景中的测试物切换' : '查看实体，施法目标为 #' + target}>
      {selectedTarget ? <Crosshair size={16}/> : <Focus size={16}/>}
      <select aria-label="选择场景实体" value={body.handle.id} onChange={e => {
        const b = frame.bodies.find(b => b.handle.id === Number(e.target.value))
        if (b) select(b.handle)
      }}>
        {frame.bodies.map(b => <option key={b.handle.id} value={b.handle.id}>{bodyLabel(b)}</option>)}
      </select>
      <ChevronDown size={12}/>
    </label>
    {!selectedTarget && <small>目标 {aim ? bodyLabel(aim) : '#' + target}</small>}
  </div>
}

const views = [
  ['stage', '试验场', Box], ['source', '源码', CodeXml], ['runes', '符文图', Hexagon], ['debug', '调试', Terminal],
] as const
export function ViewSelector({ view, change, errors }: { view: View; change(v: View): void; errors: number }) {
  return <nav className="view-selector" aria-label="工作区">
    {views.map(([id, label, Icon]) => <button key={id} aria-pressed={view === id} onClick={() => change(id)}>
      <Icon size={17}/>{label}{id === 'debug' && errors > 0 && <b>{errors}</b>}
    </button>)}
  </nav>
}
export function StatusBar({ cursor, session, mode, dirty, compiled }: {
  cursor: [number, number]; session: Session; mode: 'source' | 'graph'; dirty: boolean; compiled: boolean
}) {
  return <footer className="status-bar">
    <span className="local" data-status={!compiled ? 'error' : dirty ? 'changed' : 'ready'} aria-live="polite">
      <i/>{compiled ? (dirty ? '源码有更改' : '编译通过') : '编译错误'}
    </span>
    <span className="language"><Braces size={13}/>{mode === 'source' ? 'ArcanaScript' : 'ARC-ISA'}</span>
    <span>行 {cursor[0]}，列 {cursor[1]}</span>
    <span className="status-spacer"/>
    <span title="本次施法已执行的指令总数">{session.runtime.instructions.toLocaleString('en-US')} 条指令</span>
    <span title="模拟时钟">T+{digits(session.runtime.tick)} · 60 Hz</span>
    <span className="fps">{session.fps ?? '—'} FPS</span>
  </footer>
}

export function Resizer({ label, axis, value, change, min, max, children }: {
  label: string; axis: 'left' | 'right' | 'bottom'; value: number
  change(value: number): void; min: number; max: number; children?: ReactNode
}) {
  const vertical = axis === 'bottom'
  const sign = axis === 'left' ? 1 : -1
  const limit = (n: number) => change(Math.min(max, Math.max(min, n)))
  return <div role="separator" aria-label={label} aria-orientation={vertical ? 'horizontal' : 'vertical'}
    aria-valuemin={min} aria-valuenow={Math.round(value)} aria-valuemax={max} tabIndex={0} className={'resizer resize-' + axis}
    onKeyDown={e => {
      const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
      if (!keys.includes(e.key)) return
      e.preventDefault()
      limit(value + (e.key === keys[0] ? -1 : 1) * sign)
    }}
    onPointerDown={e => {
      const el = e.currentTarget
      const pane = el.parentElement!
      const start = vertical ? e.clientY : e.clientX
      el.setPointerCapture(e.pointerId)
      el.onpointermove = ev => {
        const movement = (vertical ? ev.clientY : ev.clientX) - start
        limit(value + sign * movement / (vertical ? pane.clientHeight : pane.clientWidth) * 100)
      }
      el.onlostpointercapture = () => { el.onpointermove = null }
    }}>{children}</div>
}
