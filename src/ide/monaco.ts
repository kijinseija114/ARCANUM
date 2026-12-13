import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import 'monaco-editor/esm/vs/editor/browser/coreCommands.js'
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js'
import 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js'
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment.js'
import 'monaco-editor/esm/vs/editor/contrib/contextmenu/browser/contextmenu.js'
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js'
import 'monaco-editor/esm/vs/editor/contrib/folding/browser/folding.js'
import 'monaco-editor/esm/vs/editor/contrib/gotoSymbol/browser/goToCommands.js'
import 'monaco-editor/esm/vs/editor/contrib/gotoSymbol/browser/link/goToDefinitionAtPosition.js'
import 'monaco-editor/esm/vs/editor/contrib/gotoError/browser/gotoError.js'
import 'monaco-editor/esm/vs/editor/contrib/hover/browser/hoverContribution.js'
import 'monaco-editor/esm/vs/editor/contrib/linesOperations/browser/linesOperations.js'
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController.js'
import 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetController2.js'
import 'monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations.js'
import 'monaco-editor/esm/vs/editor/contrib/multicursor/browser/multicursor.js'
import 'monaco-editor/esm/vs/editor/contrib/indentation/browser/indentation.js'
import 'monaco-editor/esm/vs/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode.js'
import 'monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import { BODY_KINDS, SCALARS } from '../contracts'
import { keywords, operations } from './reference'
import type { LanguageClient } from './language-service/client'
import type { Completion, Range } from './language-service/protocol'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
monaco.languages.register({ id: 'arcana', extensions: ['.arc'] })
monaco.languages.setLanguageConfiguration('arcana', {
  comments: { lineComment: '//', blockComment: ['/*', '*/'] },
  brackets: [['{', '}'], ['(', ')'], ['[', ']']],
  autoClosingPairs: [{ open: '{', close: '}' }, { open: '(', close: ')' }, { open: '[', close: ']' }],
  wordPattern: /[_\p{ID_Start}][_\p{ID_Continue}]*|\d+(?:\.\d+)?/gu,
})
monaco.languages.setMonarchTokensProvider('arcana', {
  keywords, functions: operations, types: [...SCALARS, 'Array', 'Void'],
  constants: [...BODY_KINDS, 'PI', 'TAU', 'Impulse', 'true', 'false'],
  unicode: true,
  tokenizer: {
    root: [
      [/\/\/.*/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/[_\p{ID_Start}][_\p{ID_Continue}]*/u, {
        cases: { '@keywords': 'keyword', '@types': 'type', '@functions': 'function', '@constants': 'constant', '@default': 'identifier' },
      }],
      [/\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?/, 'number'],
      [/[{}()[\]]/, '@brackets'],
      [/[+\-*/%=!<>&|.]+/, 'operator'],
      [/[,:;]/, 'delimiter'],
    ],
    comment: [[/\/\*/, 'comment', '@push'], [/\*\//, 'comment', '@pop'], [/[^/*]+/, 'comment'], [/[/*]/, 'comment']],
  },
})
monaco.languages.register({ id: 'arc-isa' })
monaco.languages.setMonarchTokensProvider('arc-isa', {
  tokenizer: { root: [
    [/\b[A-Z_]+\b/, 'keyword'], [/\b[rsf]\d+\b/, 'type'], [/\b\d+(\.\d+)?\b/, 'number'],
    [/[a-z_][a-z_0-9]+/, 'function'],
  ] },
})
monaco.editor.defineTheme('obsidian', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: '', foreground: 'DCE6F4' },
    { token: 'identifier', foreground: 'D9E5F2' },
    { token: 'type', foreground: '67D5D1' },
    { token: 'keyword', foreground: 'C19AF7' },
    { token: 'constant', foreground: '7FDCF2' },
    { token: 'function', foreground: 'EFCD8A' },
    { token: 'number', foreground: '85C6FF' },
    { token: 'comment', foreground: '758FA9', fontStyle: 'italic' },
    { token: 'delimiter', foreground: '91A4BE' },
    { token: 'operator', foreground: 'B3C5DF' },
  ],
  colors: {
    'editor.background': '#0b111d',
    'editor.foreground': '#DBE6F6',
    'editorLineNumber.foreground': '#7288a2',
    'editorLineNumber.activeForeground': '#EDCC92',
    'editor.lineHighlightBackground': '#172333',
    'editor.lineHighlightBorder': '#00000000',
    'editorCursor.foreground': '#F9D99B',
    'editorIndentGuide.background1': '#1A2739',
    'editorIndentGuide.activeBackground1': '#41506b',
    'editor.selectionBackground': '#31537A',
    'editor.inactiveSelectionBackground': '#254567',
    'editorWidget.background': '#121e30',
    'editorWidget.border': '#33435b',
    'editorHoverWidget.background': '#111b2b',
    'editorSuggestWidget.selectedBackground': '#294363',
    'editorError.foreground': '#FF838B',
    'scrollbarSlider.background': '#4b628044',
    'scrollbarSlider.hoverBackground': '#6183AC88',
    'scrollbar.shadow': '#00000000',
  },
})

export function editorRange(range: Range) {
  return new monaco.Range(range.start.line + 1, range.start.character + 1, range.end.line + 1, range.end.character + 1)
}
function fromPosition(p: monaco.Position) {
  return { line: p.lineNumber - 1, character: p.column - 1 }
}

const kinds = monaco.languages.CompletionItemKind
const kind: Record<Completion['kind'], monaco.languages.CompletionItemKind> = {
  2: kinds.Method, 3: kinds.Function, 5: kinds.Field, 6: kinds.Variable, 14: kinds.Keyword,
  15: kinds.Snippet, 21: kinds.Constant, 22: kinds.Struct,
}
export function connectLanguage(client: LanguageClient) {
  const providers = [
    monaco.languages.registerCompletionItemProvider('arcana', {
      triggerCharacters: ['.'],
      async provideCompletionItems(model, position, _, token) {
        const word = model.getWordUntilPosition(position)
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
        const list = await client.complete(model.getValue(), fromPosition(position))
        if (token.isCancellationRequested) return
        return { suggestions: list.map(c => ({
          label: c.label, detail: c.detail, kind: kind[c.kind], documentation: c.documentation,
          range, insertText: c.insertText,
          insertTextRules: c.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
        })) }
      },
    }),
    monaco.languages.registerHoverProvider('arcana', {
      async provideHover(model, position) {
        const hover = await client.hover(model.getValue(), fromPosition(position))
        return hover ? { contents: [{ value: hover.contents.value }], range: hover.range && editorRange(hover.range) } : null
      },
    }),
    monaco.languages.registerDefinitionProvider('arcana', {
      async provideDefinition(model, position) {
        const location = await client.definition(model.getValue(), fromPosition(position))
        return location ? { uri: model.uri, range: editorRange(location.range) } : null
      },
    }),
  ]
  return () => providers.forEach(p => p.dispose())
}
export { monaco }
