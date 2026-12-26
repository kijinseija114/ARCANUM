import { useMemo, useState } from 'react'
import {
  ArrowDownToLine, ArrowUpRight, Binary, BookOpen, Box, Braces, Check, ChevronRight, CodeXml, Download,
  ClipboardPaste, Copy, FileCode2, Flame, FolderOpen, Hexagon, Orbit, Save, Share2, Shield, Sparkles, Telescope, Trash2,
  TreePine, Trophy, Upload, Wind, Waves, X,
} from 'lucide-react'
import { examples, momentumExample } from '../examples'
import { fieldSpells } from '../field/spells'
import { challenges, type Challenge } from './challenges'
import { IconButton, Modal, digits } from './ui'
import type { LibraryItem } from './storage'
import { revisionActions } from './commissionRevisions'
import { RevisionShelf } from './RevisionShelf'

const workshopSamples = [...examples, momentumExample]
const emblems = [Orbit, Wind, Sparkles, Shield, TreePine, Box, Waves, Flame]
export function LibraryDialog({ authoring, onClose, saved, load, loadField, loadSaved, remove, create, importFile }: {
  authoring: boolean; onClose(): void; saved: LibraryItem[]; load(example: typeof workshopSamples[number]): void; loadSaved(item: LibraryItem): void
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
    <div className="modal-body" key={page}>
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
          const Icon = (page === 'field' ? [Sparkles, Shield, TreePine, Flame, Orbit][i] : emblems[i]) ?? Sparkles
          return <button key={example.name} className="library-entry example" title={example.name + '.arc'} onClick={() => page === 'field' ? loadField(fieldSpells[i]) : load(workshopSamples[i])}>
            <span className="library-icon"><Icon size={25} strokeWidth={1.5}/></span>
            <span><strong>{example.title}{authoring && <small>{example.name}.arc</small>}</strong><p>{example.summary}</p></span>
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
  const [hints, showHints] = useState(false)
  return <Modal title="试验场挑战" icon={Trophy} onClose={onClose} className="challenge-modal">
    <div className="modal-body">
      <div className="trial-intro"><p>选中试炼会重置场地，可以用任何法术。</p>
        <button onClick={() => showHints(!hints)} aria-pressed={hints}>{hints ? '收起提示' : '查看提示'}</button>
      </div>
      {challenges.map((item, i) => <button key={item.id} className="library-entry challenge" onClick={() => choose(item)}>
        <span className="trial-number">{digits(i + 1, 2)}</span>
        <span><strong>{item.name}</strong><p>{item.detail}</p>{hints && <small>{item.hint}</small>}</span>
        {current?.id === item.id ? <Check size={17}/> : <ChevronRight size={17}/>}
      </button>)}
    </div>
    <footer><button className="btn" onClick={() => choose()}><Telescope size={16}/>自由试验</button></footer>
  </Modal>
}
