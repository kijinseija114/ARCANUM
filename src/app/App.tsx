import {
  lazy, Suspense, useCallback, useEffect, useRef, useState,
  type CSSProperties,
} from 'react'
import {
  AlertTriangle, Braces, CheckCircle2, ChevronLeft, FileCode2, Hexagon, PanelLeftClose, Plus, X,
} from 'lucide-react'
import { serialize } from '../circle'
import type { Literal, SourceSpan } from '../contracts'
import { examples, blankSource, momentumExample } from '../examples'
import type { Inscription } from '../field/grimoire'
import { chapters,freeIndex } from '../field/journey'
import { destinationFor, isGlimmer } from '../field/objectives/glimmer'
import type { EditorControl } from '../ide/CodeEditor'
import { LanguageClient } from '../ide/language-service/client'
import { toRange, type LspDiagnostic } from '../ide/language-service/protocol'
import { Experiment, type Session } from './experiment'
import type { Program } from './program'
import { indexProgram, nodeAt } from './programIndex'
import { download, library, type LibraryItem } from './storage'
import { revisionActions } from './commissionRevisions'
import { Debugger, type DebugTab } from './Debugger'
import { RunePanel } from './RunePanel'
import { ChallengesDialog, FilesDialog, LibraryDialog, SaveDialog, type FileFormat } from './Dialogs'
import { PlayDesk, ReadingDialog } from './PlayDesk'
import { Resizer, StageOverlay, StatusBar, Toolbar, ViewSelector, type DialogName, type View } from './Workbench'
import { IconButton, Sigil, message } from './ui'
import { buildTravelEdit, planTravelEdit, type TravelEdit, type TravelHistory } from './travelEditing'
import { parseTravelValue } from './travelParameters'
import { TravelTuner, type TravelTunerProps, type WorkshopDestination, type WorkshopReturnIntent } from './TravelTuner'
import type { Recipe } from './ballistics'
import type { LabRecipe } from './materials'

const WorkshopGuide = lazy(() => import('./WorkshopGuide'))
const BallisticsDialog = lazy(() => import('./BallisticsDialog'))
const CodeEditor = lazy(() => import('../ide/CodeEditor'))
const Village = lazy(() => import('../field/Village'))
interface Draft {
  draftId: string
  name: string
  text: string
  kind: 'source' | 'graph'
  compiled?: string
  modified: boolean
  title?: string
  id?: string
  tuning?: TravelHistory
  destination?: WorkshopDestination
  recipe?: Recipe
  material?: LabRecipe
}
interface Rewrite {
  destination: WorkshopDestination
  original: Draft
  parent?: Draft
  program: Program
  diagnostics: LspDiagnostic[]
}
let nextDraft = 0
const makeDraft = (doc: Omit<Draft, 'draftId'>): Draft => ({ draftId: String(++nextDraft), ...doc })
const initial = makeDraft({ name: examples[0].name, text: examples[0].source, modified: false, kind: 'source' })
const storageId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('')
const normalize = (source: string) => source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

const roaming=()=>!location.hash || location.hash==='#roam'
const inWorld=()=>roaming() || location.hash==='#village'
export default function App() {
  const [field, setField] = useState(inWorld)
  const [workshopStarted, setWorkshopStarted] = useState(!field)
  const fieldActive = useRef(field)
  const returnChapter = useRef(roaming()?freeIndex:0)
  const [visit,setVisit]=useState(0)
  const pendingReturn = useRef<WorkshopReturnIntent | undefined>(undefined)
  const [entry, setEntry] = useState<WorkshopReturnIntent>()
  const pendingEdit = useRef<{ edit?: Inscription; destination: WorkshopDestination } | undefined>(undefined)
  const [rewrite, setRewrite] = useState<Rewrite>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const editor = useRef<EditorControl>(null)
  const input = useRef<HTMLInputElement>(null)
  const job = useRef(0)
  const [program, setProgram] = useState<Program>()
  const [session, setSession] = useState<Session>()
  const [client, setClient] = useState<LanguageClient>()
  const [experiment, setExperiment] = useState<Experiment>()
  const [startupError, setStartupError] = useState('')
  const [busy, setBusy] = useState(true)
  const [adjustment, setAdjustment] = useState<TravelTunerProps['adjustment']>()
  const [draft, setState] = useState<Draft>(initial)
  const current = useRef(draft)
  const setDraft = (next: Draft) => { current.current = next; setState(next) }
  const backup = useRef<Draft | undefined>(undefined)
  const [diagnostics, setDiagnostics] = useState<LspDiagnostic[]>([])
  const [selected, setSelected] = useState<string>()
  const [inspect, setInspect] = useState(false)
  const [tab, setTab] = useState<DebugTab>('log')
  const [collapsed, setCollapsed] = useState(false)
  // Mount Monaco on first use and keep it alive when switching back to the arena.
  const [desk, setDesk] = useState<'first' | 'edit' | 'play'>('first')
  const playing = desk !== 'edit'
  const [view, setView] = useState<View>('stage')
  const [expand, setExpand] = useState<'stage' | 'runes'>()
  const [code, setCode] = useState(true)
  const [runes, setRunes] = useState(true)
  const [left, setLeft] = useState(29.6)
  const [right, setRight] = useState(23.2)
  const [bottom, setBottom] = useState(22)
  const [cursor, setCursor] = useState<[number, number]>([1, 1])
  const [dialog, setDialog] = useState<DialogName>()
  const [saved, setSaved] = useState<LibraryItem[]>([])
  const [notice, setNotice] = useState<{ text: string; error: boolean }>()
  const graph = draft.kind === 'graph'
  const hasUnsavedEdits = draft.modified || (graph && !!backup.current?.modified)
  const dirty = !graph && draft.compiled !== draft.text
  const parameter = !dirty && (graph || program?.travelParameter?.sourceSpan) ? program?.travelParameter : undefined
  const errors = diagnostics.filter(d => d.severity === 1).length
  const ready = !!(program && experiment && client && session)
  const active = session?.runtime.status === 'running'
  const trapped = session?.runtime.trap
  const flash = (text: string, error = false) => setNotice({ text, error })
  const close = () => setDialog(undefined)
  function showEditor(next: View = graph ? 'runes' : 'source') {
    close()
    setDesk('edit')
    setExpand(undefined)
    setView(next)
    if (next === 'source') setCode(true)
    if (next === 'runes') setRunes(true)
  }
  function showArena() {
    setDesk('play')
    setView('stage')
    setExpand(undefined)
  }
  const chooseTab = (next: DebugTab) => {
    setTab(next)
    setCollapsed(false)
  }
  const openFile = () => { close(); input.current?.click() }

  useEffect(() => {
    const navigate = () => {
      const entering = inWorld()
      if(entering) {
        if(roaming()) returnChapter.current=freeIndex
        else if(fieldActive.current && !pendingReturn.current) returnChapter.current=0
        setVisit(n=>n+1)
      }
      // Only an explicit workshop action carries a commission across this
      // transition. Direct links, history and refresh have no pending intent.
      setEntry(entering ? pendingReturn.current : undefined)
      pendingReturn.current = undefined
      if (!entering) {
        setWorkshopStarted(true)
      }
      else {
        pendingEdit.current = undefined
        setRewrite(undefined)
        setDialog(undefined)
        ++job.current
        setAdjustment(undefined)
        // A return intent is single-use. A later, ordinary chapter change
        // must not leave a previous "return" action in either draft.
        if (current.current.destination) setDraft({ ...current.current, destination: undefined })
        if (backup.current?.destination) backup.current = { ...backup.current, destination: undefined }
        setBusy(false)
      }
      fieldActive.current = entering
      setField(entering)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = field ? 'ARCANUM · 星栖村' : 'ARCANUM · 奥术工坊'
  }, [field])
  useEffect(() => {
    if (field) experiment?.suspendView()
  }, [field, experiment])

  function leaveField(chapter: number, edit?: Inscription, challenge?: WorkshopDestination) {
    pendingReturn.current = undefined
    setEntry(undefined)
    const destination = challenge ?? { chapterId: chapters[chapter].id }
    pendingEdit.current = edit || destination.variantId !== undefined ? { edit, destination } : undefined
    if (pendingEdit.current) setDesk('edit')
    returnChapter.current = chapter
    history.replaceState(history.state, '', location.pathname + location.search + '#workshop')
    fieldActive.current = false
    setWorkshopStarted(true)
    setField(false)
  }

  async function returnToJourney({ destination, equip }: WorkshopReturnIntent) {
    const index = chapters.findIndex(chapter => chapter.id === destination.chapterId)
    if (index < 0 || ((destination.variantId !== undefined || destination.ruleVersion !== undefined) && !isGlimmer(destination))) {
      flash('当前旅途版本尚不支持此委托，作品已留在工坊。', true)
      return
    }
    if (isGlimmer(destination)) {
      if (busy || adjustment || !rewrite || !isGlimmer(rewrite.destination)) return
      // Validate the exact current document, including generic, hand-edited
      // programs. A failed build stays editable with its original return path.
      const doc = current.current
      if (!await build(doc, true) || fieldActive.current || current.current.draftId !== doc.draftId) return
    }
    if (pendingReturn.current || location.hash === '#village') return
    returnChapter.current = index
    pendingReturn.current = { destination: destinationFor(chapters[index].id, destination), equip, restart: true }
    location.hash = 'village'
  }

  function ordinaryTravel() {
    if (!rewrite) { location.hash = 'village'; return }
    void returnToJourney({ destination: { chapterId: rewrite.destination.chapterId }, restart: true, equip: 'recommended' })
  }

  function cancelRewrite() {
    if (!rewrite) return
    ++job.current
    setBusy(false)
    setRewrite(undefined)
    install(rewrite.program, rewrite.original)
    backup.current = rewrite.parent
    setDiagnostics(rewrite.diagnostics)
    if (rewrite.original.kind === 'source') client?.sync(rewrite.original.text)
    setView(rewrite.original.kind === 'source' ? 'source' : 'runes')
    setCode(true)
    setRunes(true)
    setExpand(undefined)
    flash('已取消改写，恢复进入委托前的工坊原稿。')
  }

  useEffect(() => {
    if (!notice || notice.error) return
    const timer = setTimeout(() => setNotice(undefined), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!workshopStarted) return
    let disposed = false
    let raf = 0
    let lab: Experiment | undefined
    const service = new LanguageClient((items, text) => {
      if (!disposed && current.current.kind === 'source' && text === current.current.text) setDiagnostics(items)
    })
    const mount = async () => {
      const [{ createWorld }, { createArena }, result] = await Promise.all([
        import('../world'), import('../rendering'), service.build(initial.text),
      ])
      if (!result.program) throw new Error(result.diagnostics[0]?.message ?? '示例编译失败。')
      if (disposed) return
      const built = indexProgram(result.program)
      const world = await createWorld()
      if (disposed) { world.dispose(); return }
      try {
        const arena = createArena(canvas.current!, handle => lab?.select(handle), error => lab?.log('error', error))
        lab = new Experiment(world, arena, setSession)
        lab.load(built, true)
      } catch (error) {
        if (lab) lab.dispose()
        else world.dispose()
        throw error
      }
      setDraft({ ...initial, compiled: initial.text })
      setClient(service)
      setProgram(built)
      setExperiment(lab)
      setBusy(false)
      let last = performance.now()
      const frame = (time: number) => {
        if (disposed || !lab) return
        const dt = Math.max(0, time - last) / 1000
        last = time
        try { if (!fieldActive.current) lab.animate(dt) } catch (error) {
          setStartupError(message(error))
          return
        }
        raf = requestAnimationFrame(frame)
      }
      raf = requestAnimationFrame(frame)
    }
    mount().catch(error => { if (!disposed) setStartupError(message(error)) })
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      service.dispose()
      lab?.dispose()
    }
  }, [workshopStarted])

  useEffect(() => {
    if (!client || graph) return
    const timer = setTimeout(() => client.sync(draft.text), 160)
    return () => clearTimeout(timer)
  }, [client, draft.text, graph])
  useEffect(() => {
    if (!hasUnsavedEdits) return
    function beforeUnload(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [hasUnsavedEdits])

  const selectNode = useCallback((id: string) => {
    setSelected(id)
    setInspect(true)
    if (!program || dirty) return
    const node = program.graph.nodes.find(n => n.id === id)
    if (graph) editor.current?.revealInstruction(program.pc.get(id) ?? 0)
    else if (node?.span) editor.current?.reveal(node.span)
  }, [dirty, graph, program])
  useEffect(() => {
    if (!trapped) return
    setDesk('edit')
    setExpand(undefined)
    chooseTab('log')
    if (trapped.nodeId) selectNode(trapped.nodeId)
    flash(trapped.code + ' · ' + trapped.message, true)
  }, [trapped?.code, trapped?.nodeId])

  function onCursor(line: number, column: number, user: boolean) {
    setCursor([line, column])
    if (user && program && !dirty) {
      const id = graph ? program.code.instructions[line - 1]?.nodeId : nodeAt(program, line, column)
      if (id) setSelected(id)
    }
  }
  function locate(d: LspDiagnostic) {
    const { start, end } = d.range
    const span: SourceSpan = {
      start: 0, end: 0, line: start.line + 1, column: start.character + 1,
      endLine: end.line + 1, endColumn: end.character + 1,
    }
    setCode(true)
    setExpand(undefined)
    setView('source')
    requestAnimationFrame(() => editor.current?.reveal(span, true))
  }
  function install(next: Program, document: Draft, keepSelection = false) {
    if (!experiment) return
    experiment.load(next, false, document.recipe?.wind)
    if (document.kind === 'source') backup.current = undefined
    if (!document.modified && document.tuning && next.travelParameter) {
      // A graph save may also have saved this source as an independent backup.
      document = { ...document, tuning: { ...document.tuning, saved: next.travelParameter.value } }
    }
    setProgram(next)
    setDraft(document)
    setAdjustment(undefined)
    setNotice(undefined)
    if (!keepSelection) {
      setInspect(false)
      setSelected(undefined)
    }
    if (document.recipe || document.material || document.text === momentumExample.source) chooseTab('momentum')
    else if (tab !== 'momentum' || document.draftId !== draft.draftId) setTab('log')
    if (document.kind === 'graph') setDiagnostics([])
  }
  function report(error: unknown) {
    const text = message(error)
    experiment?.log('error', text)
    flash(text, true)
    chooseTab('log')
  }

  async function build(doc = current.current, force = false): Promise<Program | undefined> {
    if (!experiment || !program || !client) return
    if (!force && doc === current.current && (doc.kind === 'graph' || doc.compiled === doc.text)) return program
    const ticket = ++job.current
    const before = current.current
    setBusy(true)
    try {
      if (doc.kind === 'graph') {
        const next = indexProgram(await client.link(program.graph))
        if (ticket !== job.current || current.current !== before) return
        install(next, doc, true)
        return next
      }
      const result = await client.build(doc.text)
      if (ticket !== job.current || current.current !== before) return
      const items = result.diagnostics.map(d => ({
        code: d.code, message: d.message, source: 'ArcanaScript' as const, range: toRange(d.span),
        severity: d.severity === 'error' ? 1 as const : 2 as const,
      }))
      setDiagnostics(items)
      if (!result.program) {
        setAdjustment(undefined)
        backup.current = undefined
        if (experiment && active) experiment.stop()
        setDraft({ ...doc, compiled: undefined })
        setDesk('edit')
        chooseTab('diagnostics')
        setExpand(undefined)
        setSelected(undefined)
        setInspect(false)
        setCode(true)
        const error = items.find(d => d.severity === 1) ?? items[0]
        if (error) {
          experiment.log('error', error.code + ' · ' + error.message)
          flash('第 ' + (error.range.start.line + 1) + ' 行 · ' + error.message, true)
          locate(error)
        }
        return
      }
      const next = indexProgram(result.program)
      install(next, { ...doc, name: next.name, compiled: doc.text })
      return next
    } catch (err) {
      if (ticket === job.current && current.current === before) report(err)
    } finally {
      if (ticket === job.current) setBusy(false)
    }
  }
  async function run(action: 'compile' | 'step' | 'cast') {
    if (busy || !ready) return
    if (playing && action !== 'cast') showEditor(action === 'step' ? 'debug' : undefined)
    const compiled = await build(current.current, action === 'compile')
    if (!compiled) return
    setNotice(undefined)
    if (action === 'cast') {
      setView('stage')
      experiment.cast(current.current.material?.material)
    } else if (action === 'step') {
      experiment.step()
    } else flash('编译通过 · ' + compiled.graph.nodes.length + ' 枚符文')
  }

  async function editTravel(edit: TravelEdit) {
    if (!parameter || !program || !client || (busy && !adjustment?.pending)) return
    const before = current.current
    if (before !== draft) return
    // Supersede the previous build even for an empty field, an invalid edit,
    // undo, or a return to the currently installed value.
    const ticket = ++job.current
    const plan = planTravelEdit(parameter, edit, draft.modified, draft.tuning)
    setNotice(undefined)
    if (!plan) {
      setBusy(false)
      setAdjustment(edit.type === 'set' && parseTravelValue(parameter, edit.text) === undefined
        ? { text: edit.text } : undefined)
      if (!graph) client.sync(draft.text)
      return
    }
    const input = String(plan.value)
    setBusy(true)
    setAdjustment({ text: input, pending: true })
    try {
      const result = await buildTravelEdit(client, program, graph ? undefined : before.text, plan.value)
      if (ticket !== job.current || current.current !== before) return
      install(indexProgram(result.program), {
        ...before, modified: plan.modified, tuning: plan.history,
        ...(result.text === undefined ? {} : { text: result.text, compiled: result.text }),
      })
      setDiagnostics([])
      setSelected(parameter.nodeId)
    } catch (error) {
      if (ticket !== job.current || current.current !== before) return
      if (!graph) client.sync(before.text)
      setAdjustment({ text: input, error: message(error) })
    } finally {
      if (ticket === job.current) setBusy(false)
    }
  }

  async function editGraph(edit?: { id: string; literal: Literal }) {
    if (!program || !client || dirty || busy) return
    const ticket = ++job.current
    setBusy(true)
    try {
      const next = indexProgram(await client.link(program.graph, edit))
      if (ticket !== job.current || current.current !== draft) return
      if (!graph) backup.current = draft
      const doc = graph ? draft : makeDraft({ kind: 'graph', name: next.name, text: '', modified: false, destination: draft.destination })
      const plan = parameter && edit?.id === parameter.nodeId && next.travelParameter
        ? planTravelEdit(parameter, { type: 'set', text: String(edit.literal) }, doc.modified, doc.tuning) : undefined
      install(next, { ...doc, modified: plan?.modified ?? !!edit, tuning: plan?.history }, !!edit)
      if (edit) {
        setSelected(edit.id)
        flash('符文已重编译，施法将使用修改后的图。')
      } else {
        setView('runes')
        setRunes(true)
      }
    } catch (error) {
      if (ticket === job.current && current.current === draft) {
        if (edit) throw error
        report(error)
      }
    } finally { if (ticket === job.current) setBusy(false) }
  }

  async function refresh() {
    try { setSaved(await library.list()) }
    catch (error) { report(error) }
  }
  function open(name: DialogName) {
    if (name === 'library') void refresh()
    setDialog(name)
  }
  async function save(title: string) {
    if (!program) return
    const document = current.current
    const id = document.title === title && document.id ? document.id : storageId()
    try {
      const data = document.kind === 'graph' ? serialize(program.graph) : document.text
      const parent = document.kind === 'graph' ? backupItem(backup.current) : undefined
      await library.save({ id, title, kind: document.kind, name: document.name, text: data, updated: Date.now() }, parent)
      if (current.current === document) {
        if (parent && backup.current) backup.current = { ...backup.current, id: parent.id, title: parent.title, modified: false }
        setDraft({ ...document, title, id, modified: false,
          tuning: document.tuning && { ...document.tuning, saved: parameter?.value } })
      }
      close()
      flash('已保存「' + title + '」' + (parent ? '，并单独备份了源码草稿。' : ''))
    } catch (err) { close(); report(err) }
  }
  function backupItem(doc?: Draft): LibraryItem | undefined {
    if (!doc?.modified || !program || (doc.kind === 'source' && !doc.text.trim())) return
    const data = doc.kind === 'graph' ? serialize(program.graph) : doc.text
    return { id: storageId(), title: (doc.title ?? doc.name) + ' · 自动备份',
      name: doc.name, text: data, kind: doc.kind, updated: Date.now() }
  }
  async function switchDocument(input: Omit<Draft, 'draftId'> | Draft | File, imported?: string, returning = false) {
    if (!client || (busy && !(input instanceof File))) return
    close()
    setAdjustment(undefined)
    if (adjustment?.pending && !graph) client.sync(draft.text)
    const ticket = ++job.current
    setBusy(true)
    const preexisting = current.current
    try {
      let doc: Draft
      if (input instanceof File) {
        const source = /\.arc$/i.test(input.name)
        if (!source && !/\.(json|svg)$/i.test(input.name)) throw new Error('请选择 .arc、.json 或 .svg 文件。')
        if (input.size > (source ? 512 * 1024 : 64 * 1024 * 1024)) throw new Error('文件超出允许大小。')
        const text = normalize(await input.text())
        if (ticket !== job.current || preexisting !== current.current) return
        if (source && text.length > 131072) throw new Error('源代码长度不能超过 131072。')
        doc = makeDraft({ name: input.name.replace(/\.arc$/i, ''), kind: source ? 'source' : 'graph',
          text: source ? text : '', modified: false })
        if (!source) imported = text
      } else doc = 'draftId' in input ? input : makeDraft(input)
      const next = imported === undefined ? undefined : indexProgram(await client.readCircle(imported))
      if (ticket !== job.current || preexisting !== current.current) return
      // A graph edit can leave two independent unsaved programs. Keep both in
      // one transaction unless the source itself is about to be restored.
      const item = backupItem(preexisting)
      const parent = !returning && preexisting.kind === 'graph' ? backupItem(backup.current) : undefined
      if (item) await library.save(item, parent)
      else if (parent) await library.save(parent)
      if (ticket !== job.current || preexisting !== current.current) return
      if (next) {
        backup.current = undefined
        install(next, { ...doc, name: next.name })
        setDesk('edit')
        setRunes(true)
        setView('runes')
        setExpand(undefined)
      } else {
        const compiled = await build(doc, true)
        if (compiled) {
          if (input instanceof File || doc.destination || doc.id) setDesk('edit')
          setView(doc.recipe || doc.material ? 'stage' : 'source')
          setCode(true)
          setExpand(undefined)
          if (doc.recipe || doc.material) experiment?.cast(doc.material?.material)
        }
      }
    } catch (err) { if (ticket === job.current && preexisting === current.current) report(err) }
    finally { if (ticket === job.current) setBusy(false) }
  }
  function newFile() {
    showEditor('source')
    void switchDocument({ name: 'MySpell', text: blankSource, kind: 'source', modified: false })
  }
  useEffect(() => {
    if (!ready || field || busy || !pendingEdit.current) return
    const { edit, destination } = pendingEdit.current
    pendingEdit.current = undefined
    if (destination.chapterId !== chapters[returnChapter.current].id ||
      (destination.variantId !== undefined && !isGlimmer(destination))) {
      flash('无法识别原委托的规则版本，已保留工坊原稿。', true)
      return
    }
    const ordinary = isGlimmer(destination) ? undefined : destination
    if (isGlimmer(destination)) {
      setRewrite({ destination, original: draft, parent: backup.current, program, diagnostics })
    }
    if (edit?.source !== undefined && (graph || edit.source !== draft.text)) {
      void switchDocument({ name: edit.name, text: edit.source, kind: 'source', modified: false, destination: ordinary })
    } else {
      setDraft({ ...draft, destination: ordinary })
      setExpand(undefined)
      setCode(true)
      setRunes(true)
      setView(graph ? 'runes' : 'source')
    }
  }, [field, ready, busy])
  function loadSaved(item: LibraryItem) {
    void switchDocument({ id: item.id, name: item.name, title: item.title, kind: item.kind, modified: false,
      text: item.kind === 'graph' ? '' : item.text }, item.kind === 'graph' ? item.text : undefined)
  }
  async function exportFile(format: FileFormat) {
    close()
    try {
      if (format === 'arc' && !graph) download(draft.text, draft.name + '.arc', 'text/plain')
      else {
        const compiled = await build()
        if (!compiled) return
        if (format === 'json') download(serialize(compiled.graph), compiled.name + '.acn.json', 'application/json')
        if (format === 'svg') download(compiled.svg, compiled.name + '.svg', 'image/svg+xml')
        if (format === 'asm') download(compiled.listing.join('\n'), compiled.name + '.asm', 'text/plain')
      }
    } catch (err) { report(err) }
  }
  function reset() {
    if (experiment && program) {
      experiment.reset(program)
      setSelected(undefined)
      setNotice(undefined)
      setInspect(false)
    }
  }
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (field || dialog || !ready || event.isComposing) return
      const mod = event.ctrlKey || event.metaKey
      const k = event.key
      if (k === 'Escape') { setNotice(undefined); setExpand(undefined); return }
      if (!['F5', 'F8', 'F10'].includes(k) && !(mod && (k === 'Enter' || k.toLowerCase() === 's'))) return
      event.preventDefault()
      event.stopPropagation()
      if (busy || event.repeat) return
      if (k === 'F5' && event.shiftKey) { if (active) experiment.stop() }
      else if (k === 'F5') void run('cast')
      else if (k === 'F8') experiment.togglePause()
      else if (k === 'F10') void run('step')
      else if (k === 'Enter') void run('compile')
      else open('save')
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  })

  const trace = session?.active.at(-1)
  const line = graph ? ((trapped?.pc ?? trace?.pc ?? -1) + 1) : (trapped?.span ?? trace?.span)?.line
  const highlight = !dirty && line ? { line, error: !!trapped } : undefined
  const expanded = expand === 'runes'
  const fullscreen = expand === 'stage'
  const workspaceStyle = {
    '--editor-width': code ? left + '%' : '0px',
    '--rune-width': runes ? right + '%' : '0px',
    '--debug-height': collapsed ? '41px' : bottom + '%',
  } as CSSProperties
  return <>
  {field && <Suspense fallback={<div className="village-pending" role="status"><Sigil size={55}/>正在前往星栖村…</div>}>
    <Village key={visit} chapter={returnChapter.current} challenge={entry?.destination} revisions={revisionActions} exit={leaveField} workshop={{
      name: draft.name, source: draft.text, built: dirty ? undefined : program,
      kind: draft.kind, draftId: draft.draftId, builtSource: draft.compiled,
      savedId: draft.modified ? undefined : draft.id,
      prefer: entry ? entry.equip === 'workshop' : graph || draft.modified || draft.text !== initial.text,
    }}/>
  </Suspense>}
  {workshopStarted && <div className="app" hidden={field} data-playing={playing}
    onDragOverCapture={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = ready && !dialog ? 'copy' : 'none'
    }}
    onDropCapture={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      if (!ready || dialog) return
      const files = event.dataTransfer.files
      if (files.length === 1) void switchDocument(files[0])
      else flash('请一次拖入一个法术文件。', true)
    }}>
    {!playing && <Toolbar play={showArena} session={session} compile={() => void run('compile')} cast={() => void run('cast')} step={() => void run('step')}
      togglePause={() => experiment?.togglePause()} reset={reset} stop={() => experiment?.stop()} open={open} busy={busy}
      village={ordinaryTravel}/>}
    <input type="file" accept=".arc,.json,.svg" hidden ref={input} aria-label="导入法术文件" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void switchDocument(file)
    }}/>
    {ready && !playing && rewrite && !fullscreen && <section className="commission-return" aria-label="返回微光委托">
      <div><strong>双生花庭 · 微光</strong>　规则 v{rewrite.destination.ruleVersion}
        <span>回村将重开本局，优先装备第六格</span></div>
      <div>
        <button onClick={cancelRewrite}>取消改写</button>
        <button onClick={ordinaryTravel} disabled={busy}>普通旅途</button>
        <button className="btn gold" disabled={busy || !!adjustment} onClick={() => void returnToJourney({
          destination: rewrite.destination, restart: true, equip: 'workshop',
        })}>回村重开</button>
      </div>
    </section>}
    {ready && !playing && parameter && !fullscreen && <TravelTuner parameter={parameter} graph={graph} history={draft.tuning}
      adjustment={adjustment} disabled={busy && !adjustment?.pending} edit={edit => void editTravel(edit)}
      measuredPeak={session.runtime.status === 'ready' ? undefined : session.peakEntities}
      switchMode={!graph ? () => void editGraph() : backup.current ? () => void switchDocument(backup.current!, undefined, true) : undefined}
      journey={!rewrite && draft.destination ? { destination: draft.destination, onReturn: returnToJourney } : undefined}/>}
    <main className="workspace" style={workspaceStyle} data-view={view} data-expand={expand}
      data-code={code} data-runes={runes} data-collapsed={collapsed}>
      <section className="stage" aria-label="三维试验场">
        <canvas ref={canvas} aria-label="交互式三维试验场，拖动旋转视角，滚轮缩放，点击实体选择目标"/>
        {ready && playing && <PlayDesk session={session} experiment={experiment} draft={draft} dirty={dirty}
          busy={busy} open={open} village={ordinaryTravel} write={() => showEditor()}
          cast={() => void run('cast')} reset={reset}/>}
        {ready && !playing && <StageOverlay session={session} experiment={experiment} fullscreen={fullscreen} showCode={code} showRunes={runes}
          openPhysics={() => { if (!busy) open('physics') }}
          toggleFull={() => setExpand(fullscreen ? undefined : 'stage')} select={h => experiment.select(h)} openTrials={() => open('trials')}
          toggleCode={() => setCode(true)} toggleRunes={() => setRunes(true)}/>}
      </section>
      {ready && desk !== 'first' && <>
        <section className="source-pane" aria-label="法术编辑器">
          <div className="panel-head editor-head">
            <button className="filename" title="打开法术库" onClick={() => open('library')}>
              {graph ? <Hexagon size={16}/> : <FileCode2 size={16}/>}
              <span>{draft.name}<em>{graph ? '.asm' : '.arc'}</em></span>
              {draft.modified && <i aria-label="未保存"/>}
            </button>
            <div className="head-tools">
              <IconButton icon={Plus} size={17} label="新建法术" onClick={newFile}/>
              <IconButton className="desktop-only" icon={PanelLeftClose} label="收起源码" size={16} onClick={() => setCode(false)}/>
            </div>
          </div>
          {graph && <div className="graph-mode">
            <span><Braces size={14}/>符文图 · 只读反汇编</span>
            {backup.current ? <button onClick={() => void switchDocument(backup.current!, undefined, true)}><ChevronLeft size={14}/>返回源码</button> :
              <button onClick={newFile}>新建源码</button>}
          </div>}
          <Suspense fallback={<div className="editor-loading">载入编辑器…</div>}>
            <CodeEditor ref={editor} client={client} assembly={graph} text={graph ? program.listing.join('\n') : draft.text}
              diagnostics={diagnostics} onCursor={onCursor} highlight={highlight}
              onEdit={text => {
                ++job.current
                setBusy(false)
                setAdjustment(undefined)
                setDraft({ ...current.current, text, modified: true, tuning: undefined })
                setSelected(undefined)
                setNotice(undefined)
              }}/>
          </Suspense>
        </section>
        <RunePanel program={program} session={session} selected={selected} inspect={inspect} setInspect={setInspect}
          profile={selected && (inspect || expanded) ? experiment.profile(selected) : undefined}
          choose={selectNode} edit={(id, literal) => editGraph({ id, literal })} expanded={expanded} expand={() => setExpand(expanded ? undefined : 'runes')}
          dirty={dirty} hide={() => setRunes(false)}/>
        <Debugger session={session} program={program} experiment={experiment} tab={tab} setTab={chooseTab} collapsed={collapsed}
          collapse={() => setCollapsed(!collapsed)} diagnostics={diagnostics} navigate={locate} selected={selected}
          select={selectNode}/>
        {code && <Resizer label="源码宽度" axis="left" value={left} min={20} max={Math.min(50, 71 - (runes ? right : 0))} change={setLeft}/>}
        {runes && <Resizer label="符文面板宽度" axis="right" value={right} min={19} max={Math.min(42, 71 - (code ? left : 0))} change={setRight}/>}
        {!collapsed && <Resizer label="调试器高度" axis="bottom" value={bottom} min={14} max={56} change={setBottom}/>}
      </>}
      {(!ready || startupError) && <div className="startup">
        <Sigil size={70}/>
        {startupError ? <div role="alert"><h2>工坊启动失败</h2><p>{startupError}</p>
          <p>请使用支持 WebGL 2 的浏览器，并确认硬件加速可用。</p><button className="btn" onClick={() => location.reload()}>重新载入</button>
        </div> : <p role="status">正在构建试验场…</p>}
      </div>}
    </main>
    {ready && !playing && <StatusBar session={session} cursor={cursor} mode={draft.kind} dirty={dirty} compiled={!errors}/>}
    {ready && !playing && !fullscreen && <ViewSelector view={view} errors={errors} change={v => {
      setExpand(undefined); setView(v); setCollapsed(false)
    }}/>}
    {dialog === 'readings' && ready && <ReadingDialog session={session} close={close}
      inspect={() => { chooseTab('momentum'); showEditor('debug') }}/>}
    {dialog === 'physics' && <Suspense fallback={null}><BallisticsDialog initial={draft.recipe} material={draft.material} onClose={close}
      experiment={(text, material) => void switchDocument({ name: 'MatterLab', text, material, kind: 'source', modified: true })}
      fire={(text, recipe) => void switchDocument({ name: 'Ballistics', text, recipe, kind: 'source', modified: true })}/>
    </Suspense>}
    {dialog === 'library' && <LibraryDialog authoring={!playing} saved={saved} onClose={close} loadSaved={loadSaved} create={newFile}
      load={example => void switchDocument({ name: example.name, text: example.source, kind: 'source', modified: false })}
      loadField={s => void switchDocument({ name: s.name, text: s.source, kind: 'source', modified: false })}
      remove={id => void library.remove(id).then(refresh).catch(report)} importFile={openFile}/>}
    {dialog === 'save' && <SaveDialog initial={draft.title ?? draft.name} kind={draft.kind} save={save} onClose={close}/>}
    {dialog === 'files' && <FilesDialog onClose={close} source={!graph} importFile={openFile} exportFile={exportFile}
      dirty={dirty} busy={busy} importSvg={text => void switchDocument({ kind: 'graph', text: '', name: 'SVG', modified: false }, text)}
      prepareSvg={async () => {
        const compiled = await build()
        if (!compiled) close()
        return compiled
      }}/>}
    {dialog === 'trials' && <ChallengesDialog current={session?.challenge} onClose={close} choose={challenge => {
      close()
      if (experiment && program) {
        experiment.chooseChallenge(challenge, program)
        setView('stage'); setExpand(undefined)
        setNotice(undefined)
      }
    }}/>}
    {dialog === 'guide' && <Suspense fallback={null}><WorkshopGuide onClose={close}/></Suspense>}
    {notice && <div className={'notice' + (notice.error ? ' error' : '')} role={notice.error ? 'alert' : 'status'}>
      {notice.error ? <AlertTriangle size={17}/> : <CheckCircle2 size={17}/>}<span>{notice.text}</span>
      <IconButton icon={X} size={15} label="关闭消息" onClick={() => setNotice(undefined)}/>
    </div>}
  </div>}
  </>
}
