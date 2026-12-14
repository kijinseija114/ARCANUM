import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle, Binary, Braces, ChevronDown, ChevronUp, CircuitBoard, Gauge, Layers3, ListTree, Radio, Terminal, Trash2,
} from 'lucide-react'
import type { Experiment, Session } from './experiment'
import type { Program } from './program'
import type { LspDiagnostic } from '../ide/language-service/protocol'
import { formatValue } from '../vm'
import { MomentumPanel } from './MomentumPanel'
import { digits, IconButton } from './ui'

const tabs = [
  ['log', '运行日志', Terminal], ['momentum', '动量与伤害', Gauge],
  ['diagnostics', '问题', AlertCircle], ['assembly', '字节码', Binary],
  ['trace', '执行追踪', ListTree], ['registers', '寄存器', CircuitBoard], ['tasks', '任务', Layers3],
  ['events', '事件', Radio],
] as const
export type DebugTab = typeof tabs[number][0]
const source = { build: '编译', error: '异常', info: '系统', vm: 'VM', world: '物理', trial: '试炼' }
const taskState: Record<string, string> = { runnable: '可运行', waiting: '等待', joining: '等待子任务' }

export function Debugger({ session, program, experiment, tab, setTab, collapsed, collapse, diagnostics, navigate, select, selected }: {
  session: Session
  program: Program
  experiment: Experiment
  tab: DebugTab
  setTab: (tab: DebugTab) => void
  collapsed: boolean
  collapse(): void
  diagnostics: LspDiagnostic[]
  navigate: (diagnostic: LspDiagnostic) => void
  select: (id: string) => void
  selected?: string
}) {
  const output = useRef<HTMLDivElement>(null)
  const [task, setTask] = useState<number>()
  const { runtime, logs, events, traces } = session
  const tasks = runtime.tasks
  const activeTask = tasks.find(t => t.id === task) ?? tasks[0]
  const detail = tab === 'registers' && activeTask ? experiment.task(activeTask.id) : undefined
  const fn = detail && program.code.functions.find(f => f.name === detail.name)
  const currentPC = runtime.trap?.pc ?? traces.at(-1)?.pc
  const target = selected ? program.pc.get(selected) : currentPC
  const errors = diagnostics.filter(d => d.severity === 1).length
  const trace = [...traces].reverse()
  const [assemblyCenter, setAssemblyCenter] = useState<number>()
  const center = assemblyCenter ?? target ?? 0
  const base = Math.max(0, Math.min(center - 120, program.listing.length - 240))
  useEffect(() => {
    const el = output.current
    if (!el || collapsed) return
    if (tab === 'log') el.scrollTop = el.scrollHeight
    else if (tab !== 'assembly') el.scrollTop = 0
  }, [tab, logs, collapsed])
  useEffect(() => {
    if (tab === 'assembly' && !collapsed && assemblyCenter === undefined) {
      const row = output.current?.querySelector<HTMLElement>('[aria-current="true"]')
      if (row) output.current!.scrollTop = row.offsetTop - output.current!.clientHeight / 2 + row.offsetHeight / 2
    }
  }, [target, tab, collapsed, assemblyCenter])
  useEffect(() => { setAssemblyCenter(undefined) }, [program, selected, tab])
  return <section className={'debugger' + (collapsed ? ' is-collapsed' : '')} aria-label="调试器">
    <div className="debug-head">
      <div className="debug-tabs" role="tablist" aria-label="调试面板">
        {tabs.map(([id, title, Icon]) => <button type="button" key={id} role="tab" aria-selected={id === tab && !collapsed}
          onClick={() => setTab(id)}>
          <Icon size={15}/>{title}
          {id === 'diagnostics' && <span className={'count' + (errors ? ' has-errors' : '')}>{diagnostics.length}</span>}
        </button>)}
      </div>
      <div className="debug-buttons">
        {!collapsed && tab === 'log' && <IconButton icon={Trash2} label="清空日志" size={15} onClick={() => experiment.clearLog()}/>}
        <IconButton className="desktop-only" icon={collapsed ? ChevronUp : ChevronDown} label={collapsed ? '展开调试器' : '折叠调试器'} onClick={collapse}/>
      </div>
    </div>
    <div className={'debug-content debug-' + tab} role="tabpanel" aria-label={tabs.find(t => t[0] === tab)![1]}
      tabIndex={tab === 'momentum' ? 0 : undefined} ref={output}>
      {tab === 'momentum' && <MomentumPanel session={session}/>}
      {tab === 'log' && (logs.length ? logs.map(item => {
        const line = <><time>T+{digits(item.tick)}</time><b>{source[item.type]}</b><span>{item.message}</span></>
        const klass = 'log-line type-' + item.type
        return item.nodeId && program.pc.has(item.nodeId) ?
          <button className={klass} key={item.id} onClick={() => select(item.nodeId!)}>{line}</button> :
          <div className={klass} key={item.id}>{line}</div>
      }) : <Empty text="暂无日志"/>)}
      {tab === 'diagnostics' && (diagnostics.length ? diagnostics.map((d, i) =>
        <button key={i} className={'log-line type-' + (d.severity === 1 ? 'error' : 'build')} onClick={() => navigate(d)}>
          <time>{d.range.start.line + 1} 行 {d.range.start.character + 1} 列</time><b>{d.code}</b><span>{d.message}</span>
        </button>) : <Empty text="未发现编译问题"/>)}
      {tab === 'assembly' && <>
        {base > 0 && <button className="text-link" onClick={() => setAssemblyCenter(base - 100)}>前一段指令</button>}
        {program.listing.slice(base, base + 240).map((line, index) => {
          const pc = index + base
          const ins = program.code.instructions[pc]
          return <button key={pc} className="byte-line" aria-current={pc === target} onClick={() => select(ins.nodeId)}>
            <span>{pc === currentPC ? '▶' : ' '}</span><code>{line}</code>
            <small>{ins.nodeId}{ins.span ? '  ·  L' + ins.span.line : ''}</small>
          </button>
        })}
        {base + 240 < program.listing.length && <button className="text-link" onClick={() => setAssemblyCenter(base + 330)}>后一段指令</button>}
      </>}
      {tab === 'trace' && (trace.length ? trace.map((t, i) =>
        <button key={runtime.instructions - i} className="trace-line" onClick={() => select(t.nodeId)}>
          <time>T+{digits(t.tick)}</time><b>#{t.task}</b><code>{digits(t.pc)} · {t.op}</code><span>{t.value ?? t.nodeId}</span>
          <small>{t.gas} Gas · {t.mana} MP</small>
        </button>) : <Empty text="施法后可查看最近 160 条指令"/>)}
      {tab === 'registers' && (detail ? <div className="register-wrap">
        <label>任务<select aria-label="查看任务寄存器" value={detail.id} onChange={e => setTask(Number(e.target.value))}>
          {tasks.map(t => <option key={t.id} value={t.id}>#{t.id} · {t.name}</option>)}
        </select></label>
        <span>PC {digits(detail.pc)}　栈深 {detail.depth}</span>
        <div className="registers">
          {detail.registers.map((v, i) => <span key={'r' + i}><b>r{i}</b>{formatValue(v)}</span>)}
          {detail.locals.map((v, i) => <span key={'s' + i}><b>{fn?.slots[i]?.name ?? 's' + i}</b>{formatValue(v)}</span>)}
          {!detail.registers.length && !detail.locals.length && <span>当前帧还没有值。</span>}
        </div>
      </div> : <Empty text="没有活动栈帧，可用单步执行检查寄存器"/>)}
      {tab === 'tasks' && (tasks.length ? tasks.map(t =>
        <button key={t.id} className="task-line" onClick={() => { setTask(t.id); setTab('registers') }}>
          <b>#{digits(t.id, 3)}</b><code>{t.name}</code><span>PC {digits(t.pc)}</span><span>栈深 {t.depth}</span>
          <small>{taskState[t.state]}{t.wakeTick !== undefined && ' · T+' + digits(t.wakeTick)}</small>
        </button>) : <Empty text="当前没有活动任务"/>)}
      {tab === 'events' && <>
        <div className="event-meta">碰撞订阅 {runtime.subscriptions}　·　当前步输入 {runtime.events.length}　·　最近碰撞 {events.length}</div>
        {events.map(({ tick, event: e }, i) => <div key={i} className="event-line">
          <time>T+{digits(tick)}</time><b>#{e.entity.id} ↔ #{e.other.id}</b><span>{formatValue(e.point)}</span><small>{e.speed.toFixed(2)} m/s</small>
        </div>)}
      </>}
    </div>
  </section>
}
function Empty({ text }: { text: string }) {
  return <div className="debug-empty"><Braces size={18}/>{text}</div>
}
