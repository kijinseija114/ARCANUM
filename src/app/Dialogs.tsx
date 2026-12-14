import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowDownToLine, ArrowUpRight, Binary, BookOpen, Box, Braces, Check, ChevronRight, CodeXml, Download,
  ClipboardPaste, Copy, FileCode2, Flame, FolderOpen, Hexagon, Orbit, Save, Search, Share2, Shield, Sparkles, Telescope, Trash2,
  TreePine, Trophy, Upload, Waypoints, Wind, X,
} from 'lucide-react'
import { BUILTINS } from '../contracts'
import { examples, momentumExample } from '../examples'
import { fieldSpells } from '../field/spells'
import { builtinHint, forms, signature } from '../ide/reference'
import { challenges, type Challenge } from './challenges'
import { IconButton, Modal, digits } from './ui'
import type { LibraryItem } from './storage'
import { revisionActions } from './commissionRevisions'
import { RevisionShelf } from './RevisionShelf'

const workshopSamples = [...examples, momentumExample]
const emblems = [Orbit, Wind, Sparkles, Shield, TreePine, Box, Flame]
export function LibraryDialog({ onClose, saved, load, loadField, loadSaved, remove, create, importFile }: {
  onClose(): void; saved: LibraryItem[]; load(example: typeof workshopSamples[number]): void; loadSaved(item: LibraryItem): void
  loadField(spell: typeof fieldSpells[number]): void
  remove(id: string): void; create(): void; importFile(): void
}) {
  const [page, setPage] = useState<'samples' | 'field' | 'local' | 'revisions'>('samples')
  const [deleting, setDeleting] = useState('')
  return <Modal title="法术库" icon={BookOpen} onClose={onClose} className="library-modal">
    <div className="modal-tabs">
      <button aria-pressed={page === 'samples'} onClick={() => setPage('samples')}>示例法术</button>
      <button aria-pressed={page === 'field'} onClick={() => setPage('field')}>村庄法术</button>
      <button aria-pressed={page === 'local'} onClick={() => setPage('local')}>我的法术 · {saved.length}</button>
      <button aria-pressed={page === 'revisions'} onClick={() => setPage('revisions')}>委托修订</button>
    </div>
    <div className="modal-body">
      {page === 'revisions' ? <RevisionShelf actions={revisionActions}/> : page === 'local' ? (saved.length ? saved.map(item => <div key={item.id} className="library-entry local">
        <button onClick={() => loadSaved(item)}><span className="library-icon">{item.kind === 'graph' ? <Hexagon/> : <FileCode2/>}</span>
          <span><strong>{item.title}</strong><small>{item.name}{item.kind === 'graph' ? '.acn.json' : '.arc'} · {new Date(item.updated).toLocaleString('zh-CN')}</small></span>
        </button>
        {deleting === item.id ? <>
          <button className="text-link danger" onClick={() => { remove(item.id); setDeleting('') }}>确认删除</button>
          <IconButton label="取消删除" icon={X} onClick={() => setDeleting('')}/>
        </> : <IconButton icon={Trash2} label={'删除 ' + item.title} onClick={() => setDeleting(item.id)}/>}
      </div>) : <div className="library-empty"><FolderOpen size={32}/><strong>还没有保存的法术</strong>
        <p>编辑后按 Ctrl + S，将法术保存到当前浏览器。</p></div>)
        : (page === 'field' ? fieldSpells : workshopSamples).map((example, i) => {
          const Icon = page === 'field' ? [Sparkles, Shield, TreePine, Flame, Orbit][i] : emblems[i]
          return <button key={example.name} className="library-entry example" onClick={() => page === 'field' ? loadField(fieldSpells[i]) : load(workshopSamples[i])}>
            <span className="library-icon"><Icon size={25} strokeWidth={1.5}/></span>
            <span><strong>{example.title}<small>{example.name}.arc</small></strong><p>{example.summary}</p></span>
            <ChevronRight size={17}/>
          </button>
        })}
    </div>
    <footer>
      <button className="btn" onClick={importFile}><Upload size={15}/>导入文件</button>
      <button className="btn gold" onClick={create}><CodeXml size={16}/>新建法术</button>
    </footer>
  </Modal>
}

export function SaveDialog({ onClose, initial, save, kind }: {
  onClose(): void; initial: string; save(title: string): void; kind: LibraryItem['kind']
}) {
  const [title, setTitle] = useState(initial)
  return <Modal icon={Save} title="保存到法术库" onClose={onClose} className="small-modal">
    <form onSubmit={e => { e.preventDefault(); if (title.trim()) save(title.trim()) }}>
      <div className="modal-body">
        <label className="stacked">法术名称<input autoFocus value={title} maxLength={60} onChange={e => setTitle(e.target.value)}/></label>
        <p className="help-text">{kind === 'graph' ? '只保存可重新执行的符文图。' : '保存当前 ArcanaScript 源码。'}内容保存在此浏览器内，可通过导出文件备份。</p>
      </div>
      <footer><button type="button" className="btn" onClick={onClose}>取消</button>
        <button type="submit" className="btn gold" disabled={!title.trim()}><Save size={15}/>保存</button></footer>
    </form>
  </Modal>
}

export type FileFormat = 'arc' | 'json' | 'svg' | 'asm'
type Shareable = { name: string; svg: string }

function ShareSvg({ work, save }: { work: Shareable; save(): void }) {
  const [feedback, setFeedback] = useState('')
  const [manual, setManual] = useState(false)
  const file = useMemo(() => new File([work.svg], work.name + '.svg', { type: 'image/svg+xml' }), [work])
  const canShare = !!navigator.share && navigator.canShare?.({ files: [file] })
  async function copy() {
    try {
      await navigator.clipboard.writeText(work.svg)
      setFeedback('已复制。对方可以在工坊选择「粘贴 SVG」。')
    } catch {
      setManual(true)
      setFeedback('浏览器不允许自动复制。请复制下方内容，或下载 SVG 文件。')
    }
  }
  async function share() {
    try {
      await navigator.share({ files: [file], title: work.name })
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setFeedback('系统分享不可用，可下载 SVG 或复制内容。')
    }
  }
  return <div className="modal-body file-choices">
    <p className="help-text"><strong>{file.name}</strong>只包含可执行符文图。接收者可以导入、修改并施法，无需源码。</p>
    {canShare && <button onClick={share}><Share2/>系统分享文件<ArrowUpRight/></button>}
    <button onClick={copy}><Copy/>复制 SVG 内容<ArrowUpRight/></button>
    <button onClick={save}><Download/>下载 SVG 文件<ArrowDownToLine/></button>
    {feedback && <p className="help-text" role="status">{feedback}</p>}
    {manual && <textarea className="svg-transfer" aria-label="待复制的 SVG" value={work.svg} readOnly
      autoFocus onFocus={e => e.currentTarget.select()}/>}
  </div>
}

export function FilesDialog({ onClose, source, importFile, exportFile, dirty, importSvg, prepareSvg, busy }: {
  onClose(): void; source: boolean; importFile(): void; exportFile(format: FileFormat): void; dirty: boolean
  importSvg(text: string): void; prepareSvg(): Promise<Shareable | undefined>; busy: boolean
}) {
  const [page, setPage] = useState<'paste' | Shareable>()
  const [text, setText] = useState('')
  if (page === 'paste') return <Modal icon={ClipboardPaste} title="粘贴 SVG" onClose={onClose} className="small-modal">
    <div className="modal-body">
      <label className="stacked">ARCANUM 符文图
        <textarea className="svg-transfer" autoFocus value={text} onChange={e => setText(e.target.value)}
          placeholder="粘贴完整的 <svg>…</svg>" spellCheck={false} autoCapitalize="off"/>
      </label>
      <p className="help-text">校验通过后会打开独立图。导入不会自动施法。</p>
      {text.trim() && !text.trimStart().startsWith('<') && <p role="alert">请粘贴完整的 SVG 标记。</p>}
    </div>
    <footer><button className="btn" onClick={() => setPage(undefined)}>返回</button>
      <button className="btn gold" disabled={busy || !text.trimStart().startsWith('<')} onClick={() => importSvg(text)}>
        <Upload size={15}/>校验并导入</button></footer>
  </Modal>
  if (page) return <Modal icon={Share2} title="分享 SVG" onClose={onClose} className="small-modal">
    <ShareSvg work={page} save={() => exportFile('svg')}/>
    <footer><button className="btn" onClick={() => setPage(undefined)}>返回</button></footer>
  </Modal>
  return <Modal icon={Download} title="导入与导出" onClose={onClose} className="small-modal">
    <div className="modal-body file-choices">
      <button disabled={busy} onClick={importFile}><Upload/><span><strong>打开本地文件</strong><small>.arc、符文图 JSON 或 ARCANUM SVG，也可拖入工坊</small></span><ArrowUpRight/></button>
      <button disabled={busy} onClick={() => setPage('paste')}><ClipboardPaste/><span><strong>粘贴 SVG</strong><small>从分享的文本恢复独立法术</small></span><ArrowUpRight/></button>
      <button disabled={busy} onClick={async () => setPage(await prepareSvg())}><Share2/><span><strong>分享 SVG</strong><small>复制可执行图，或保存为文件</small></span><ArrowUpRight/></button>
      <h3>导出到本机</h3>
      <button disabled={!source} onClick={() => exportFile('arc')}><FileCode2/><span><strong>源代码</strong><small>{source ? 'ArcanaScript · .arc' : '独立符文图不含原始源码'}</small></span><ArrowDownToLine/></button>
      <button onClick={() => exportFile('json')}><Braces/><span><strong>符文图 JSON</strong><small>可独立载入并施法 · .acn.json</small></span><ArrowDownToLine/></button>
      <button onClick={() => exportFile('svg')}><Hexagon/><span><strong>魔法阵 SVG</strong><small>可逆的矢量符文与连线 · .svg</small></span><ArrowDownToLine/></button>
      <button onClick={() => exportFile('asm')}><Binary/><span><strong>反汇编清单</strong><small>供检查指令和寄存器使用 · .asm</small></span><ArrowDownToLine/></button>
      {dirty && <p className="help-text">导出符文图或反汇编前将重新编译当前源码。</p>}
    </div>
  </Modal>
}

export function ChallengesDialog({ current, choose, onClose }: {
  current?: Challenge; choose(challenge?: Challenge): void; onClose(): void
}) {
  return <Modal title="试验场挑战" icon={Trophy} onClose={onClose} className="challenge-modal">
    <div className="modal-body">
      <p className="help-text">选择挑战会重置场地。可以使用任意法术，结果由每一步真实的物理状态判定。</p>
      {challenges.map((item, i) => <button key={item.id} className="library-entry challenge" onClick={() => choose(item)}>
        <span className="trial-number">{digits(i + 1, 2)}</span>
        <span><strong>{item.name}</strong><p>{item.detail}</p><small>{item.hint}</small></span>
        {current?.id === item.id ? <Check size={17}/> : <ChevronRight size={17}/>}
      </button>)}
    </div>
    <footer><button className="btn" onClick={() => choose()}><Telescope size={16}/>自由试验</button></footer>
  </Modal>
}

const shortcuts = [
  ['Ctrl + Enter', '编译'], ['F5', '重新施法'], ['F8', '暂停或继续'], ['F10', '单步执行'], ['Shift + F5', '停止'],
  ['Ctrl + S', '保存'], ['Ctrl + Space', '补全'], ['F12', '转到定义'], ['Esc', '退出放大视图或关闭弹窗'],
]
function Step({ title, children }: { title: string; children: ReactNode }) {
  return <div className="guide-step"><h3>{title}</h3><p>{children}</p></div>
}
export function GuideDialog({ onClose }: { onClose(): void }) {
  const [tab, setTab] = useState(0)
  const [query, setQuery] = useState('')
  const matches = (v: string) => v.toLowerCase().includes(query.trim().toLowerCase())
  const entries = [
    ...forms.map(([, title, help]) => ({ title, help })),
    ...BUILTINS.map(b => ({ title: signature(b), help: builtinHint(b) })),
  ].filter(e => matches(e.title + e.help))
  return <Modal icon={BookOpen} title="工坊手册" onClose={onClose}>
    <div className="modal-tabs">
      {['快速上手', '原语参考', '快捷键'].map((name, i) => <button key={name} aria-pressed={tab === i} onClick={() => setTab(i)}>{name}</button>)}
    </div>
    <div className="modal-body">
      {tab === 0 && <>
        <Step title="01　让星轨动起来">初次打开会停在「天体风暴」预演的第 52 步。按继续让它运行，或点击施法从头开始。鼠标拖动旋转视角，右键拖动平移，滚轮缩放。点击中心晶体或地面测试物，设定下一次施法的目标。</Step>
        <Step title="02　改写法术">试着把 <code>let radius = 5.0;</code> 改为 <code>3.0</code>，点击编译，观察右侧的符文变化。再次施法即可看到新的轨道。每次施法都会从初始世界开始。</Step>
        <Step title="03　从符文中施法">选中源码或点击符文查看指令与端口。点击「常量」，修改数值并应用，会进入独立符文图模式。此时左侧显示反汇编。可以导出 JSON 或 SVG，重新导入后独立执行。点击「返回源码」恢复源码草稿。</Step>
        <Step title="04　调试与预算">一秒包含 60 个物理步。单步执行一条指令，全部任务都在等待时前进一个模拟步。当前任务、寄存器、事件、最近指令及消耗都可在调试器中查看。程序超出预算时会停止，点击错误可定位。</Step>
        <Step title="05　走进星栖村">点击工具栏的地图进入村庄。按 WASD 移动，空格从杖尖施法，E 选择地面阵心，再按 E 确认。按 6 使用当前工坊的法术，J 选择旅途关卡，M 打开世界地图。法术库中的「村庄法术」提供五份可编辑源码。</Step>
        <Step title="06　调整旅行法术">在「村庄法术」选择星花庭或翡翠环，调整花瓣数或每圈星数。预计值随输入变化，实测峰值来自本次试放。修改其他逻辑后可继续使用源码和常量编辑器。</Step>
        <Step title="07　观察星爆术">在示例中选择星爆术，施法后查看「动量与伤害」。试着改变初速和注能量，对比实际耗魔、爆炸半径和各目标的承伤。</Step>
        <div className="guide-icons"><Flame size={15}/>法力限制物理操作　<Waypoints size={15}/>Gas 限制运算</div>
      </>}
      {tab === 1 && <>
        <label className="search"><Search size={16}/><input aria-label="查找原语" placeholder="搜索名称、类型或说明" value={query} onChange={e => setQuery(e.target.value)}/></label>
        {entries.map(e => <div key={e.title} className="reference-entry"><code>{e.title}</code><p>{e.help}</p></div>)}
        {!entries.length && <p>没有匹配的原语。</p>}
      </>}
      {tab === 2 && shortcuts.map(([key, description]) =>
        <div className="shortcut" key={key}><span>{description}</span><kbd>{key}</kbd></div>)}
    </div>
  </Modal>
}
