/**
 * Monaco setup for the Code section (PRDIDE §15-D1, PHASE 3).
 *
 *  - Workers are bundled through Vite's `?worker` imports (no CDN, no
 *    network — the IDE must work offline).
 *  - Two custom themes mirror SXCLAW's token palette so the editor looks
 *    native in both shell themes. Monaco themes need concrete colours, so
 *    the hexes below are the exact values the CSS tokens use.
 *  - `loadMonaco()` is async on purpose: the ~2 MB editor chunk is
 *    code-split and only fetched the first time a file tab opens, so the
 *    rest of the app never pays for it.
 */

import editorWorker from 'monaco-editor/editor/editor.worker?worker'
import cssWorker from 'monaco-editor/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { registerSelectionRefactors } from './typescript-refactor'
import type * as MonacoNamespace from 'monaco-editor'
import { registerBuildLanguages } from './build-languages'
import { languageIdForPath } from './editor-language'

let bootstrapped = false

function bootstrapWorkers(): void {
  if (bootstrapped) return
  self.MonacoEnvironment = {
    getWorker(_workerId: string, label: string): Worker {
      if (label === 'json') return new jsonWorker()
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
      if (label === 'typescript' || label === 'javascript') return new tsWorker()
      return new editorWorker()
    }
  }
  bootstrapped = true
}

export const SXCLAW_EDITOR_FONT_STACK =
  "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace"

// Colours are paired by token role so both themes use the same visual vocabulary.
const syntaxPalette = [
  ['comment', '98A5B5', '536678'],
  ['keyword', 'C4AAFF', '66399D'],
  ['string', '8DD8AF', '226948'],
  ['number', 'F3B783', '8C4A16'],
  ['regexp', 'F3A5C3', '9F3564'],
  ['type', '87CFEB', '16657E'],
  ['type.identifier', '87CFEB', '16657E'],
  ['identifier', 'E5EAF1', '293444'],
  ['function', 'EBCB8C', '795710'],
  ['delimiter', 'ACB6C7', '526174'],
  ['operator', 'B4BFFF', '4B5093'],
  ['tag', '83C9EA', '116680'],
  ['attribute.name', 'D5B6F4', '70428F'],
  ['attribute.value', '8DD8AF', '226948'],
  ['variable', 'E5EAF1', '293444'],
  ['variable.predefined', 'F3B783', '8C4A16'],
  ['string.escape', 'F3A5C3', '9F3564'],
  ['constant', 'F3B783', '8C4A16'],
  ['key', '87CFEB', '16657E'],
  ['string.key', '87CFEB', '16657E'],
  ['metatag', 'C4AAFF', '66399D'],
] as const

function syntaxRules(theme: 'dark' | 'light'): MonacoNamespace.editor.ITokenThemeRule[] {
  return syntaxPalette.map(([token, dark, light]) => ({
    token,
    foreground: theme === 'dark' ? dark : light,
    ...(token === 'comment' ? {fontStyle:'italic'} : {})
  }))
}

export function defineEditorThemes(monaco: typeof MonacoNamespace): void {
  monaco.editor.defineTheme('sxclaw-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: syntaxRules('dark'),
    colors: {
      'editor.background': '#242424',
      'editor.foreground': '#E8EAED',
      'editorLineNumber.foreground': '#747B87',
      'editorLineNumber.activeForeground': '#A0A5B0',
      'editor.lineHighlightBackground': '#2a2a2a',
      'editor.selectionBackground': '#454545',
      'editor.inactiveSelectionBackground': '#383838',
      'editorCursor.foreground': '#D6D6D6',
      'editorIndentGuide.background1': '#343A41',
      'editorIndentGuide.activeBackground1': '#414850',
      'editorBracketMatch.background': '#30363D',
      'editorBracketMatch.border': '#A5A5A5',
      'editorWidget.background': '#202020',
      'editorWidget.border': '#414850',
      'editorSuggestWidget.background': '#202020',
      'editorSuggestWidget.selectedBackground': '#393939',
      'editorHoverWidget.background': '#202020',
      'editorGutter.background': '#242424',
      'scrollbarSlider.background': '#4A4A4A80',
      'scrollbarSlider.hoverBackground': '#626262AA',
      'scrollbarSlider.activeBackground': '#7A7A7ACC',
      'editorOverviewRuler.border': '#00000000',
      'editorError.foreground': '#EF6B73',
      'editorWarning.foreground': '#E5B96B',
      'editorInfo.foreground': '#B5BBC3'
    }
  })

  monaco.editor.defineTheme('sxclaw-light', {
    base: 'vs',
    inherit: true,
    rules: syntaxRules('light'),
    colors: {
      'editor.background': '#FFFFFF',
      'editor.foreground': '#242424',
      'editorLineNumber.foreground': '#A8A8A8',
      'editorLineNumber.activeForeground': '#666666',
      'editor.lineHighlightBackground': '#F5F5F5',
      'editor.selectionBackground': '#DEDEDE',
      'editorCursor.foreground': '#333333',
      'editorGutter.background': '#FFFFFF',
      'editorError.foreground': '#C0392F',
      'editorWarning.foreground': '#9A6410'
    }
  })
}

/** Every workspace model URI is namespaced under this path so it can be reversed. */
const WORKSPACE_URI_PREFIX = '/sxclaw-workspace/'

export interface MonacoApi {
  readonly monaco: typeof MonacoNamespace
  /** Map a workspace-relative path to a unique model URI. */
  readonly uriForPath: (path: string) => MonacoNamespace.Uri
  /** Reverse of `uriForPath`: the workspace-relative path for one of our model
   *  URIs, or null for a URI this Code section did not mint (so a foreign
   *  resource in an editor opener is left to Monaco's default handling). */
  readonly pathForUri: (uri: MonacoNamespace.Uri) => string | null
  readonly languageForPath: (path: string) => string
  /** The editor theme to use right now: an enabled extension theme, else the shell pair. */
  readonly themeForShell: (theme: 'dark' | 'light') => string
}

let monacoApiPromise: Promise<MonacoApi> | null = null

/** Set by extension-activation so an enabled extension theme can override the shell pair. */
let extensionThemeResolver: (() => string | null) | null = null

export function setExtensionThemeResolver(resolver: (() => string | null) | null): void {
  extensionThemeResolver = resolver
}

/** Loads (once) and returns the Monaco API with workers + themes wired. */
export function loadMonaco(): Promise<MonacoApi> {
  monacoApiPromise ??= (async (): Promise<MonacoApi> => {
    bootstrapWorkers()
    const monaco = await import('monaco-editor')
    registerBuildLanguages(monaco)
    registerSelectionRefactors(monaco)
    // JSON config files often gain a trailing comma when their last entry is
    // removed. Offer the edit only when it makes the whole document valid JSON.
    monaco.languages.registerCodeActionProvider('json', {
      provideCodeActions(model, range) {
        const line = model.getLineContent(range.startLineNumber)
        const comma = /,(?=\s*[}\]]?\s*$)/u.exec(line)
        const actions: MonacoNamespace.languages.CodeAction[] = []
        if (comma && model.getValueLength() <= 256_000) {
          const column = comma.index + 1
          const offset = model.getOffsetAt({ lineNumber: range.startLineNumber, column })
          const source = model.getValue()
          if (/^\s*[}\]]/u.test(source.slice(offset + 1))) {
            try {
              JSON.parse(source.slice(0, offset) + source.slice(offset + 1))
              actions.push({
                title: 'Remove trailing comma', kind: 'quickfix', isPreferred: true,
                edit: { edits: [{ resource: model.uri, versionId: model.getVersionId(),
                  textEdit: { range: new monaco.Range(range.startLineNumber, column, range.startLineNumber, column + 1), text: '' } }] }
              })
            } catch { /* The single edit would leave the document invalid. */ }
          }
        }
        return { actions, dispose() {} }
      }
    })
    defineEditorThemes(monaco)
    // A25: apply enabled declarative extension contributions (language associations,
    // configurations, snippets). Refresh is idempotent and re-run by the panel.
    const { installExtensionActivation } = await import('./extension-activation')
    installExtensionActivation(monaco)
    return {
      monaco,
      uriForPath: (path) => monaco.Uri.from({scheme:'file', path:WORKSPACE_URI_PREFIX + path}),
      pathForUri: (uri) => (uri.path.startsWith(WORKSPACE_URI_PREFIX) ? uri.path.slice(WORKSPACE_URI_PREFIX.length) : null),
      languageForPath: languageIdForPath,
      themeForShell: (theme) => extensionThemeResolver?.() ?? (theme === 'light' ? 'sxclaw-light' : 'sxclaw-dark')
    }
  })()
  return monacoApiPromise
}
