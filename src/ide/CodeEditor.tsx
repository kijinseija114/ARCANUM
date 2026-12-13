import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import type { SourceSpan } from '../contracts'
import { connectLanguage, editorRange, monaco } from './monaco'
import { uri, type LanguageClient } from './language-service/client'
import { toRange, type LspDiagnostic } from './language-service/protocol'

export interface EditorControl {
  reveal(span: SourceSpan, focus?: boolean): void
  revealInstruction(pc: number): void
  focus(): void
}
interface Props {
  ref: Ref<EditorControl>
  client: LanguageClient
  text: string
  assembly: boolean
  diagnostics: LspDiagnostic[]
  highlight?: { line: number; error: boolean }
  onEdit(text: string): void
  onCursor(line: number, column: number, fromUser: boolean): void
}

export default function CodeEditor(props: Props) {
  const element = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(null)
  const decorations = useRef<monaco.editor.IEditorDecorationsCollection>(null)
  const latest = useRef(props)
  latest.current = props

  useImperativeHandle(props.ref, () => ({
    reveal(span, focus) {
      const view = editor.current
      const range = editorRange(toRange(span))
      view?.revealRangeInCenterIfOutsideViewport(range)
      view?.setSelection(range, 'arcana')
      if (focus) view?.focus()
    },
    revealInstruction(pc) {
      editor.current?.revealLineInCenterIfOutsideViewport(pc + 1)
      editor.current?.setPosition({ lineNumber: pc + 1, column: 1 }, 'arcana')
    },
    focus: () => editor.current?.focus(),
  }), [])
  const { client, assembly, diagnostics, text, highlight } = props
  useLayoutEffect(() => {
    const model = monaco.editor.createModel(latest.current.text, assembly ? 'arc-isa' : 'arcana',
      monaco.Uri.parse(assembly ? 'inmemory://arcanum/main.asm' : uri))
    const mobile = window.matchMedia('(max-width: 800px)').matches
    const container = element.current!
    const view = monaco.editor.create(container, {
      model, theme: 'obsidian', readOnly: assembly, ariaLabel: assembly ? '符文字节码，只读' : 'ArcanaScript 源代码',
      fontFamily: '"IBM Plex Mono", Consolas, "Microsoft YaHei", monospace',
      fontSize: mobile ? 13 : 13.5, fontWeight: '400', lineHeight: 23,
      automaticLayout: false, scrollBeyondLastLine: false, contextmenu: true, links: false,
      minimap: { enabled: false }, lineNumbersMinChars: 3, lineNumbers: assembly ? 'off' : 'on',
      lineDecorationsWidth: assembly ? 9 : 15, renderLineHighlight: 'line', renderLineHighlightOnlyWhenFocus: true,
      scrollbar: { verticalScrollbarSize: 7, horizontalScrollbarSize: 7, alwaysConsumeMouseWheel: true },
      padding: { top: 14, bottom: 18 }, overviewRulerLanes: 0, hideCursorInOverviewRuler: true,
      overviewRulerBorder: false, folding: !assembly, tabSize: 4, detectIndentation: false,
      suggest: { showStatusBar: false }, wordBasedSuggestions: 'off',
      quickSuggestionsDelay: 110, suggestOnTriggerCharacters: true, stickyScroll: { enabled: false },
      bracketPairColorization: { enabled: false }, matchBrackets: 'near',
      unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
      fixedOverflowWidgets: true, wordWrap: 'on', wrappingIndent: 'indent',
      wordWrapBreakAfterCharacters: ' \t,;+-=*/',
    })
    // Avoid wrapping into a zero-width editor when the graph or stage is enlarged.
    // Restore the selected source location when the pane becomes visible again.
    let hidden = false
    let compact: boolean | undefined
    const size = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) { hidden = true; return }
      const tight = width < 365
      if (compact !== tight) {
        compact = tight
        view.updateOptions({
          fontSize: tight ? 12.5 : (mobile ? 13 : 13.5),
          lineNumbersMinChars: tight ? 2 : 3, lineDecorationsWidth: assembly ? 9 : tight ? 11 : 15,
        })
      }
      view.layout({ width, height })
      const position = view.getPosition()
      if (hidden && position) view.revealPositionInCenterIfOutsideViewport(position)
      hidden = false
    })
    size.observe(container)
    const disconnect = connectLanguage(client)
    editor.current = view
    decorations.current = view.createDecorationsCollection()
    const edits = view.onDidChangeModelContent(event => {
      if (!assembly && !event.isFlush) latest.current.onEdit(model.getValue())
    })
    const cursor = view.onDidChangeCursorPosition(event => {
      latest.current.onCursor(event.position.lineNumber, event.position.column,
        event.source === 'mouse' || event.source === 'keyboard' || event.source === 'jump')
    })
    void document.fonts.ready.then(() => { if (!model.isDisposed()) monaco.editor.remeasureFonts() })
    return () => {
      size.disconnect()
      disconnect()
      cursor.dispose()
      edits.dispose()
      view.dispose()
      model.dispose()
      editor.current = null
      decorations.current = null
    }
  }, [client, assembly])

  useLayoutEffect(() => {
    const view = editor.current
    if (view && view.getValue() !== text) {
      view.setValue(text)
      view.setScrollTop(0)
    }
  }, [text])
  useLayoutEffect(() => {
    const model = editor.current?.getModel()
    if (model && !assembly) monaco.editor.setModelMarkers(model, 'arcana', diagnostics.map(d => ({
      ...editorRange(d.range), message: d.message, code: d.code,
      severity: d.severity === 1 ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      source: d.source,
    })))
  }, [diagnostics, assembly])
  useLayoutEffect(() => {
    const line = highlight?.line
    decorations.current?.set(line ? [{
      range: new monaco.Range(line, 1, line, 1),
      options: { isWholeLine: true, className: highlight.error ? 'line-trap' : 'line-pulse',
        linesDecorationsClassName: highlight.error ? 'gutter-trap' : 'gutter-pulse' },
    }] : [])
  }, [highlight?.line, highlight?.error, assembly])
  return <div className="code-surface" ref={element} />
}
