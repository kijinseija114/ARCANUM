import { memo, useState } from 'react'
import {
  Activity, ArrowRight, Blocks, Box, CircleDot, CircleDotDashed, Cpu, Diamond, Feather, FileCode2, Hexagon,
  Maximize2, MemoryStick, Minimize2, Network, PencilLine, Waypoints, X,
} from 'lucide-react'
import { RuneCanvas, type RuneNode } from '../circle'
import { BODY_KINDS, BUILTINS, type Literal, type ResourceBudget, type NodeProfile } from '../contracts'
import { builtinCost } from '../ide/reference'
import { digits, format, IconButton, message } from './ui'
import type { Program } from './program'
import type { Session } from './experiment'

const Diagram = memo(RuneCanvas)

export function RunePanel({ program, session, selected, inspect, setInspect, choose, edit, expanded, expand, dirty, hide, profile }: {
  program: Program
  session: Session
  selected?: string
  profile?: NodeProfile
  inspect: boolean
  setInspect: (enabled: boolean) => void
  choose: (id: string) => void
  edit: (nodeId: string, literal: Literal) => Promise<void>
  expanded: boolean
  expand(): void
  dirty: boolean
  hide(): void
}) {
  const { graph } = program
  const node = graph.nodes.find(n => n.id === selected)
  const inspectMode = inspect || expanded
  function openConstants() {
    const target = !dirty && program.travelParameter?.nodeId
    const first = (target && graph.nodes.find(n => n.id === target))
      || graph.nodes.find(n => n.op === 'CONST' && (n.type === 'Float' || n.type === 'Int'))
      || graph.nodes.find(n => n.op === 'CONST')
    setInspect(true)
    if (first) choose(first.id)
  }
  const trap = session.runtime.trap?.nodeId
  return <aside className={'rune-panel' + (expanded ? ' expanded' : '')} aria-label="可执行符文图">
    <section className="diagram-panel">
      <div className="panel-head">
        <h2><Hexagon className="head-symbol" size={17}/>符文图</h2>
        <span className="node-count">{graph.nodes.length} 节点</span>
        <div className="head-tools">
          <button type="button" className="edit-constants" onClick={openConstants} disabled={!graph.nodes.some(n => n.op === 'CONST')}
            title="查找并修改常量符文"><PencilLine size={13}/>常量</button>
          <IconButton className="desktop-only" icon={expanded ? Minimize2 : Maximize2} label={expanded ? '还原符文图' : '放大符文图'} size={15} onClick={expand}/>
          {!expanded && <IconButton className="desktop-only hide-runes" icon={X} label="隐藏符文面板" size={15} onClick={hide}/>}
        </div>
      </div>
      <div className="diagram-view" data-playing={session.phase === 'running'}>
        <Diagram graph={graph} selected={selected} active={session.active} trap={trap} onSelect={choose} />
        {dirty && <span className="graph-stale">上次编译结果</span>}
      </div>
      <div className="legend">
        <span className="control">控制流</span><span className="data">数据流</span><span className="event">事件流</span>
      </div>
    </section>
    <section className="telemetry">
      <div className="panel-head telemetry-head">
        <h2>{inspectMode ? <><Waypoints size={17} className="head-symbol"/>符文属性</> :
          <><Activity size={17} className="head-symbol"/>运行监视</>}</h2>
        {inspectMode && !expanded && <button type="button" className="small-action" onClick={() => setInspect(false)}>
          <Activity size={14}/>运行监视</button>}
        {!inspectMode && node && <button type="button" className="small-action" onClick={() => setInspect(true)}>
          <Waypoints size={14}/>查看 {node.id}</button>}
        {!inspectMode && !node && <span className="telemetry-tag">T+{digits(session.runtime.tick)}</span>}
      </div>
      {inspectMode ? <Inspector profile={profile} program={program} node={node} choose={choose} edit={edit} dirty={dirty}/> :
        <Profiler session={session}/>}
    </section>
  </aside>
}

const resourceDefs = [
  { icon: Diamond, name: '法力', key: 'mana', help: '剩余法力，物理操作和维持实体会消耗法力。' },
  { icon: Cpu, name: 'Gas', key: 'gas', help: '剩余计算预算。每条指令按实际成本计费。' },
  { icon: MemoryStick, name: '内存', key: 'heap', help: '当前程序使用的逻辑内存，包括栈帧、数组和事件。' },
] as const
function size(n: number) {
  if (n < 1024) return n + ' B'
  return n < 1024 * 1024 ? (n / 1024).toFixed(1) + ' KiB' : Number((n / 1048576).toFixed(2)) + ' MiB'
}
function resource(key: keyof ResourceBudget, n: number) { return key === 'heap' ? size(n) : format(n) }
function Profiler({ session }: { session: Session }) {
  const { budget, runtime } = session
  return <div className="profiler">
    {resourceDefs.map(({ icon: Icon, name, key, help }) => {
      const n = runtime[key], max = budget[key]
      return <div title={help} className={'resource ' + key} key={key}>
        <div><span><Icon size={15}/>{name}</span><span className="measure">
          <strong data-testid={'resource-' + key}>{resource(key, n)}</strong> / {resource(key, max)}</span></div>
        <div className="meter" role="meter" aria-label={name} aria-valuenow={n} aria-valuemin={0} aria-valuemax={max}>
          <i style={{ width: n / max * 100 + '%' }} />
        </div>
      </div>
    })}
    <div className="metrics">
      <span title="本次施法的活跃召唤物"><Box/>实体<strong data-testid="entities">{runtime.entities}</strong><small>/{budget.entities}</small></span>
      <span title="正在执行与等待的任务"><Network/>任务<strong data-testid="tasks">{runtime.tasks.length}</strong><small>/{budget.tasks}</small></span>
      <span title="已注册的碰撞回调"><CircleDot/>订阅<strong>{runtime.subscriptions}</strong></span>
    </div>
  </div>
}

function Inspector({ profile, program, node, choose, edit, dirty }: {
  profile?: NodeProfile; program: Program; node?: RuneNode
  choose(id: string): void; edit(nodeId: string, literal: Literal): Promise<void>; dirty: boolean
}) {
  const { graph } = program
  const pc = node && program.pc.get(node.id)
  const latest = profile?.last
  const signature = node && (node.op === 'HOST' || node.op === 'BUILTIN') && BUILTINS.find(b => b.name === node.name)
  const constants = graph.nodes.filter(n => n.op === 'CONST')
  const incoming = node ? graph.edges.filter(e => e.to === node.id) : []
  const outgoing = node ? graph.edges.filter(e => e.from === node.id) : []
  const scope = node && graph.scopes.find(s => s.id === node.scope)
  return <div className="inspector">
    {!!constants.length && <label className="constant-picker">常量
      <select aria-label="选择常量符文" value={node?.op === 'CONST' ? node.id : ''} onChange={e => choose(e.target.value)}>
        <option value="" disabled>选择数值或类型</option>
        {constants.map(n => <option value={n.id} key={n.id}>
          {n.span ? 'L' + n.span.line + ' · ' : ''}{n.id}　{n.type}　{String(n.literal)}
        </option>)}
      </select>
    </label>}
    {node ? <>
      <div className="inspect-heading">
        <span><Blocks size={15}/>{node.id}</span>
        <strong>{node.op}{node.name && ' ' + node.name}</strong>
        <code>{node.type}</code>
      </div>
      {node.op === 'CONST' && <ConstantForm key={node.id + ':' + node.literal} node={node} edit={edit} dirty={dirty}/>}
      {signature && <p>{signature.description}</p>}
      <div className="inspect-detail">
        <span><FileCode2 size={14}/> {node.span ? '第 ' + node.span.line + ' 行 · ' : ''}PC {digits(pc ?? 0)}</span>
        <span><Feather size={14}/>{scope?.name ?? node.scope}</span>
      </div>
      <div className="inspect-detail">
        <span>{profile ? '累计 ' + format(profile.calls) + ' 次' : '单次消耗'}</span>
        <code>{profile ? format(profile.mana) + ' MP · ' + format(profile.gas) + ' Gas' :
          signature ? builtinCost(signature) : '尚未执行'}</code>
      </div>
      {latest && <div className="inspect-detail"><span>上次执行 T+{latest.tick}</span><code>{latest.value ?? 'Void'}</code></div>}
      <div className="edge-list">
        {[...incoming, ...outgoing].slice(0, 32).map(e => {
          const input = e.to === node.id
          const port = (input ? node.inputs : node.outputs).find(p => p.id === (input ? e.toPort : e.fromPort))
          return <button key={[e.from,e.fromPort,e.to,e.toPort].join('/')} className={e.kind} onClick={() => choose(input ? e.from : e.to)}>
            {input ? e.from : e.fromPort}<ArrowRight size={12}/>{input ? e.toPort : e.to}<small>{port?.type}</small>
          </button>
        })}
      </div>
    </> : <p className="inspect-empty"><CircleDotDashed size={22}/>选择符文，查看指令、端口与执行消耗。</p>}
  </div>
}

function ConstantForm({ node, edit, dirty }: { node: RuneNode; edit(id: string, literal: Literal): Promise<void>; dirty: boolean }) {
  const [value, setValue] = useState(String(node.literal))
  const [error, setError] = useState('')
  const options = node.type === 'Bool' ? ['true', 'false'] : node.type === 'BodyKind' ? BODY_KINDS : undefined
  const [pending, setPending] = useState(false)
  return <form className="constant-form" onSubmit={async event => {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    try {
      let next: Literal = value.trim()
      if (node.type === 'Int' && !/^(0|-?[1-9]\d*)$/.test(next)) throw new Error('请输入十进制整数。')
      if (node.type === 'Float') {
        if (!next || !Number.isFinite(Number(next))) throw new Error('请输入有限的浮点数。')
        next = Number(next)
      }
      if (node.type === 'Bool') next = next === 'true'
      await edit(node.id, next)
    } catch (err) { setError(message(err)) }
    finally { setPending(false) }
  }}>
    <div>
      {options ? <select aria-label="常量值" value={value} onChange={e => setValue(e.target.value)}>
        {options.map(item => <option key={item}>{item}</option>)}
      </select> : <input aria-label="常量值" value={value} maxLength={1235} onChange={e => setValue(e.target.value)} autoComplete="off"/>}
      <button type="submit" className="btn gold" disabled={dirty || pending || value === String(node.literal)}>应用并编译</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {dirty && <p>请先编译源码，再编辑符文。</p>}
  </form>
}
