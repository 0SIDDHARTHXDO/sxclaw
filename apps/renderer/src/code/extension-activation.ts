/**
 * A25 §25 — activates enabled Tier 2 extension contributions inside Monaco.
 *
 *  - Contributed languages register their file extensions (so path detection finds
 *    them) and, when Monaco does not already ship that language, their sanitized
 *    language configuration.
 *  - Contributed snippets become real Monaco completion providers; disabling or
 *    uninstalling disposes them immediately.
 *  - Themes apply through the documented Monaco scope mapping; contributed grammars
 *    use TextMate. Native/mobile workspace families disable these VSIX contributions.
 */

import type * as MonacoNamespace from 'monaco-editor'
import { snippetStartColumn } from './snippet-range'
import { useShellStore } from '../store'
import { BUILTIN_LANGUAGE_IDS, languageIdForPath, setContributedLanguageExtensions } from './editor-language'
import { monacoThemeId, themeToMonaco } from './extension-theme'
import { setExtensionThemeResolver } from './monaco-setup'
import { activateTextMateGrammars, dropTextMateGrammars, type AppliedGrammars } from './textmate'
import { useCodeStore } from './code-store'
import { supportsVsCodeExtensions } from './workspace-profile'

type Monaco = typeof MonacoNamespace

let activeMonaco: Monaco | null = null
let disposables: Array<{ dispose(): void }> = []
let configured = new Set<string>()
let refreshSeq = 0
/** Providers registered by the last grammar activation, and their languages. */
let appliedGrammars: AppliedGrammars | null = null
/** extension theme id → Monaco theme name, for the ids defined by ENABLED extensions. */
const definedThemes = new Map<string, string>()

const builtin = BUILTIN_LANGUAGE_IDS

const THEME_SELECTION_KEY = 'sxclaw.editor.theme'

const readThemeSelection = (): string | null => {
  try {
    return window.localStorage.getItem(THEME_SELECTION_KEY)
  } catch {
    return null
  }
}

const writeThemeSelection = (id: string | null): void => {
  try {
    if (id === null) window.localStorage.removeItem(THEME_SELECTION_KEY)
    else window.localStorage.setItem(THEME_SELECTION_KEY, id)
  } catch {
    // Selection is a preference; losing it must never break activation.
  }
}

const shellThemeName = (): 'sxclaw-dark' | 'sxclaw-light' =>
  useShellStore.getState().theme === 'light' ? 'sxclaw-light' : 'sxclaw-dark'

/** The id of the extension theme currently applied, or null when the shell themes rule. */
export const activeExtensionThemeId = (): string | null => readThemeSelection()

/** Apply (or clear) an extension theme. Unknown ids wait for the next refresh. */
export function setActiveExtensionTheme(id: string | null): void {
  writeThemeSelection(id)
  const monaco = activeMonaco
  if (monaco === null) return
  if (id === null) {
    monaco.editor.setTheme(shellThemeName())
    return
  }
  const monacoId = definedThemes.get(id)
  if (monacoId !== undefined) monaco.editor.setTheme(monacoId)
}

export function installExtensionActivation(monaco: Monaco): void {
  activeMonaco = monaco
  // monaco-setup asks this resolver whenever it needs the editor theme, so an
  // extension theme survives shell theme flips and editor re-creations.
  setExtensionThemeResolver(() => {
    const selection = readThemeSelection()
    if (selection === null) return null
    return definedThemes.get(selection) ?? null
  })
  void refreshExtensionActivation()
}

/**
 * Re-reads the main-process activation payload and applies it. Safe to call after any
 * install/enable/disable/uninstall; overlapping calls resolve to the newest payload.
 */
export async function refreshExtensionActivation(): Promise<void> {
  const monaco = activeMonaco
  if (monaco === null) return
  const seq = ++refreshSeq
  let result: Awaited<ReturnType<typeof window.desktopApi.extensions.state>>
  try {
    result = await window.desktopApi.extensions.state()
  } catch {
    return
  }
  if (monaco !== activeMonaco || seq !== refreshSeq || !result.ok) return
  const allowed = supportsVsCodeExtensions(useCodeStore.getState().profile)
  const activation = allowed ? result.data.activation : { languages: [], snippets: [], themes: [], grammars: [] }

  setContributedLanguageExtensions(
    activation.languages.map((language) => ({ languageId: language.id, extensions: language.extensions }))
  )

  for (const disposable of disposables) {
    try {
      disposable.dispose()
    } catch {
      // A stale provider must never prevent the rest of the activation.
    }
  }
  disposables = []

  const known = new Set(monaco.languages.getLanguages().map((language) => language.id))
  for (const language of activation.languages) {
    if (!known.has(language.id)) {
      try {
        monaco.languages.register({ id: language.id, extensions: language.extensions, aliases: language.aliases })
        known.add(language.id)
      } catch {
        continue
      }
    }
    if (language.configuration !== null && !builtin.has(language.id)) {
      try {
        monaco.languages.setLanguageConfiguration(
          language.id,
          language.configuration as unknown as MonacoNamespace.languages.LanguageConfiguration
        )
        configured.add(language.id)
      } catch {
        // A malformed configuration is ignored; the language still registers.
      }
    }
  }
  for (const id of [...configured]) {
    if (activation.languages.some((language) => language.id === id)) continue
    try {
      monaco.languages.setLanguageConfiguration(id, {})
    } catch {
      // Nothing to restore for a language Monaco does not know.
    }
    configured.delete(id)
  }

  // A file can be opened before the asynchronous activation payload lands. Applying
  // a contributed association only to future models left that tab as plaintext;
  // update existing SXCLAW models whose path now resolves to a contributed language.
  for (const model of monaco.editor.getModels()) {
    if (!model.uri.path.startsWith('/sxclaw-workspace/')) continue
    const path = model.uri.path.slice('/sxclaw-workspace/'.length)
    const target = languageIdForPath(path)
    if (target !== 'plaintext' && model.getLanguageId() !== target) {
      try {
        monaco.editor.setModelLanguage(model, target)
      } catch {
        // A disposed model during activation is harmless.
      }
    }
  }

  // Tier 2 themes: define each enabled theme (approximate scope mapping is stated in
  // extension-theme.ts) and apply the user's selection, reverting if it vanished.
  for (const theme of activation.themes) {
    const monacoId = monacoThemeId(theme.id)
    try {
      const data = themeToMonaco(theme)
      monaco.editor.defineTheme(monacoId, {
        base: data.base,
        inherit: true,
        rules: data.rules.map((rule) => ({ ...rule })),
        colors: { ...data.colors }
      })
      definedThemes.set(theme.id, monacoId)
    } catch {
      definedThemes.delete(theme.id)
    }
  }
  for (const originalId of [...definedThemes.keys()]) {
    if (!activation.themes.some((theme) => theme.id === originalId)) definedThemes.delete(originalId)
  }
  const selection = readThemeSelection()
  if (selection !== null) {
    const monacoId = definedThemes.get(selection)
    if (monacoId !== undefined) monaco.editor.setTheme(monacoId)
    else {
      if (allowed) writeThemeSelection(null)
      monaco.editor.setTheme(shellThemeName())
    }
  }

  // TextMate grammars (Milestone 40). The engine is fetched lazily by `activateTextMateGrammars`
  // and only when an enabled extension contributes one for a non-built-in language. The
  // previous providers are dropped first so a disable/uninstall cannot leave stale colors.
  const previousGrammars = appliedGrammars
  appliedGrammars = null
  if (previousGrammars !== null) dropTextMateGrammars(monaco, previousGrammars, previousGrammars.languages)
  if (activation.grammars.length > 0) {
    const applied = await activateTextMateGrammars(monaco, activation.grammars, result.data.installed)
    if (monaco !== activeMonaco || seq !== refreshSeq) {
      // A newer refresh already applied its own providers; this stale result is dropped.
      dropTextMateGrammars(monaco, applied, applied.languages)
      return
    }
    appliedGrammars = applied
  }

  const snippetsByLanguage = new Map<string, typeof activation.snippets>()
  for (const snippet of activation.snippets) {
    const existing = snippetsByLanguage.get(snippet.language) ?? []
    existing.push(snippet)
    snippetsByLanguage.set(snippet.language, existing)
  }
  for (const [language, snippets] of snippetsByLanguage) {
    // Avoid joining every snippet body on each keystroke. Large packs can
    // narrow by prefix as the word grows instead of losing entries after 500.
    const entries = snippets.map(snippet => ({
      snippet,
      body: snippet.body.join('\n'),
      search: [snippet.name, ...snippet.prefixes].map(key => key.toLowerCase())
    }))
    try {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(language, {
          provideCompletionItems(model, position) {
            const word = model.getWordUntilPosition(position)
            const beforeCursor = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
            const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
            const query = word.word.toLowerCase()
            const matches = entries.length > 1000 && query
              ? entries.filter(item => item.search.some(key => key.includes(query)))
              : entries
            return {
              incomplete: entries.length > 1000,
              suggestions: matches.slice(0, 1000).map(({snippet,body}) => {
                const start = snippetStartColumn(beforeCursor, word.startColumn, snippet.prefixes)
                return {
                  label: {
                    label: snippet.name,
                    description: snippet.description ?? snippet.prefixes.join(', ')
                  },
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  insertText: body,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  filterText: [snippet.name, ...snippet.prefixes].join(' '),
                  ...(snippet.description === null ? {} : { documentation: snippet.description }),
                  range: start === word.startColumn ? range : new monaco.Range(position.lineNumber, start, position.lineNumber, word.endColumn)
                }
              })
            }
          }
        })
      )
    } catch {
      // An unknown language id cannot host a provider; the payload is still honest.
    }
  }
}
