/**
 * lsp-monaco — bridges the Code editor's Monaco instance to the real language
 * servers behind `window.desktopApi.ide`.
 *
 * Registering these providers is what turns the ide-service (which already
 * backs the Problems panel with diagnostics) into an in-editor experience:
 * hover, go-to-definition, find-references and the symbol outline all resolve
 * against the SAME session the Problems panel reads. Nothing is fabricated — a
 * language with no installed server yields no session id, so the provider
 * returns null and Monaco falls back to whatever built-in support it has
 * (RULE B: nothing is shown that a language server did not actually report).
 *
 * Positions cross a base boundary: Monaco is 1-based (lineNumber/column) while
 * LSP is 0-based (line/character) on the wire, so every query maps out (−1) and
 * every result maps back (+1).
 */

import type * as MonacoNamespace from 'monaco-editor'
import type { IdeLocation, IdeSymbol } from '@openassist/shared-contracts'
import type { MonacoApi } from './monaco-setup'

/**
 * The host owns the per-file session map and the tab-opening path; the bridge
 * exposes just those two so this module stays free of store imports.
 */
export interface LspBridge {
  /** The LSP session id for a workspace-relative path, or null if none opened. */
  readonly getSessionId: (path: string) => string | null
  /** Open (or focus) a workspace tab and reveal a 1-based line/column. */
  readonly openInEditor: (path: string, line: number, column: number) => void
}

/** LSP SymbolKind is 1-based; Monaco's SymbolKind enum is the same list 0-based. */
function toMonacoSymbolKind(lspKind: number): MonacoNamespace.languages.SymbolKind {
  return Math.max(0, Math.min(25, lspKind - 1)) as MonacoNamespace.languages.SymbolKind
}

function toMonacoLocations(
  monaco: typeof MonacoNamespace,
  api: MonacoApi,
  locations: readonly IdeLocation[]
): MonacoNamespace.languages.Location[] {
  return locations.map((loc) => ({
    // Prefer the workspace-relative path so navigation lands in our own models
    // (and the editor-opener can open the tab); fall back to the raw uri only
    // for a target that lives outside the workspace.
    uri: loc.file !== null ? api.uriForPath(loc.file) : monaco.Uri.parse(loc.uri),
    range: new monaco.Range(loc.line + 1, loc.character + 1, loc.line + 1, loc.character + 1)
  }))
}

function toMonacoSymbols(
  monaco: typeof MonacoNamespace,
  symbols: readonly IdeSymbol[]
): MonacoNamespace.languages.DocumentSymbol[] {
  return symbols.map((symbol) => {
    // Only a point is reported, so range === selectionRange at that point; the
    // outline still reveals the correct line when clicked.
    const range = new monaco.Range(symbol.line + 1, symbol.character + 1, symbol.line + 1, symbol.character + 1)
    return { name: symbol.name, detail: '', kind: toMonacoSymbolKind(symbol.kind), tags: [], range, selectionRange: range }
  })
}

/**
 * Registers hover / definition / references / document-symbol providers plus a
 * cross-file editor opener, all backed by `ide.*`. Returns one disposable that
 * tears every registration down (on editor teardown / re-register).
 */
export function registerLspProviders(api: MonacoApi, bridge: LspBridge): MonacoNamespace.IDisposable {
  const { monaco } = api
  // scheme:'file' matches every workspace model regardless of language;
  // hasAccessToAllModels marks these as UI-thread providers (they call the main
  // process over IPC, not a Monaco web worker) so they are never gated out.
  const selector: MonacoNamespace.languages.LanguageSelector = { scheme: 'file', hasAccessToAllModels: true }

  const sessionForModel = (model: MonacoNamespace.editor.ITextModel): string | null => {
    const path = api.pathForUri(model.uri)
    return path === null ? null : bridge.getSessionId(path)
  }

  /**
   * One cancellable query.
   *
   * Monaco hands every provider a CancellationToken. Without wiring it, a hover
   * the user moved away from would stay in flight (and a wedged server would hold
   * it for the full deadline). The token is mapped to a caller-chosen request id
   * that `ide:cancel-query` aborts all the way down to `$/cancelRequest`.
   *
   * The result is also dropped when the session that produced it is no longer the
   * one bound to this path — a workspace switch disposes sessions, and a late
   * answer from the old project must never reach the new editor.
   */
  const runQuery = async <T>(
    model: MonacoNamespace.editor.ITextModel,
    token: MonacoNamespace.CancellationToken | undefined,
    run: (sessionId: string, requestId: string) => Promise<T | null>
  ): Promise<T | null> => {
    const path = api.pathForUri(model.uri)
    if (path === null) return null
    const sessionId = bridge.getSessionId(path)
    if (sessionId === null) return null
    const requestId = globalThis.crypto.randomUUID()
    const cancel = (): void => { void window.desktopApi.ide.cancelQuery({ sessionId, requestId }).catch(() => undefined) }
    token?.onCancellationRequested(cancel)
    try {
      const value = await run(sessionId, requestId)
      if (token?.isCancellationRequested === true) return null
      if (bridge.getSessionId(path) !== sessionId) return null
      return value
    } catch {
      return null
    }
  }

  const navigate = (navigation: 'implementation' | 'typeDefinition' | 'declaration') =>
    async (model: MonacoNamespace.editor.ITextModel, position: MonacoNamespace.Position, token: MonacoNamespace.CancellationToken) => {
      const version = model.getVersionId()
      return runQuery(model, token, async (sessionId, requestId) => {
        const result = await window.desktopApi.ide.definition({
          sessionId, requestId, navigation, line:position.lineNumber - 1, character:position.column - 1
        })
        if (!result.ok || model.isDisposed() || model.getVersionId() !== version) return null
        return toMonacoLocations(monaco, api, result.data.locations.filter(loc => loc.file !== null))
      })
    }

  const disposables: MonacoNamespace.IDisposable[] = [
    monaco.languages.registerImplementationProvider(selector, {provideImplementation:navigate('implementation')}),
    monaco.languages.registerTypeDefinitionProvider(selector, {provideTypeDefinition:navigate('typeDefinition')}),
    monaco.languages.registerDeclarationProvider(selector, {provideDeclaration:navigate('declaration')}),
    monaco.languages.registerSignatureHelpProvider(selector, {
      signatureHelpTriggerCharacters: ['(', ','],
      signatureHelpRetriggerCharacters: [','],
      provideSignatureHelp: async (model, position, token) => {
        const version = model.getVersionId()
        const value = await runQuery(model, token, async (sessionId, requestId) => {
          const reply = await window.desktopApi.ide.signature({
            sessionId, requestId, line: position.lineNumber - 1, character: position.column - 1
          })
          return reply.ok ? reply.data.signatures ?? null : null
        })
        if (!value || model.isDisposed() || model.getVersionId() !== version) return null
        return { value, dispose() {} }
      }
    }),
    monaco.languages.registerCodeActionProvider(selector, {
      provideCodeActions: async (model, range, context, token) => {
        if (!context.markers.length || (context.only && !context.only.startsWith('quickfix'))) return null
        const version = model.getVersionId()
        return runQuery(model, token, async (sessionId, requestId) => {
          const marker = context.markers[0]!
          const result = await window.desktopApi.ide.fixes({
            sessionId, requestId, line: marker.startLineNumber - 1, character: marker.startColumn - 1
          })
          if (!result.ok || !result.data.fixes?.actions.length || model.isDisposed() || model.getVersionId() !== version) return null
          const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(model.getValue()))
          const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
          if (hash !== result.data.fixes.hash || model.isDisposed() || model.getVersionId() !== version) return null
          const actions = result.data.fixes.actions.flatMap(action => {
            const edits = action.edits.map(({text, ...coords}) => ({
              resource: model.uri, versionId: version,
              textEdit: { range: monaco.Range.lift(coords), text }
            })).sort((a, b) => monaco.Range.compareRangesUsingStarts(a.textEdit.range, b.textEdit.range))
            for (const [i, entry] of edits.entries()) {
              const r = entry.textEdit.range
              const source = action.edits.find(e => e.startLineNumber === r.startLineNumber && e.startColumn === r.startColumn &&
                e.endLineNumber === r.endLineNumber && e.endColumn === r.endColumn)
              if (!source || !r.equalsRange(model.validateRange(r))) return []
              if (i > 0 && edits[i - 1]!.textEdit.range.getEndPosition().isBeforeOrEqual(r.getStartPosition()) === false) return []
            }
            return [{ title: action.title, kind: 'quickfix', isPreferred: action.preferred, edit: { edits } }]
          })
          return { actions, dispose() {} }
        })
      }
    }),
    monaco.languages.registerHoverProvider(selector, {
      provideHover: async (model, position, token) => {
        const value = await runQuery(model, token, async (sessionId, requestId) => {
          const result = await window.desktopApi.ide.hover({
            sessionId, line: position.lineNumber - 1, character: position.column - 1, requestId
          })
          if (!result.ok || result.data.hover === null || result.data.hover.length === 0) return null
          // Servers answer with Markdown (tsserver sends a fenced code block even
          // when plaintext is requested). Passing it as an untrusted
          // IMarkdownString is what Monaco is built to render — as a raw string it
          // showed the backticks and fence markers literally.
          return { contents: [{ value: result.data.hover, isTrusted: false, supportThemeIcons: false }] }
        })
        return value
      }
    }),
    monaco.languages.registerDefinitionProvider(selector, {
      provideDefinition: async (model, position, token) => {
        return await runQuery(model, token, async (sessionId, requestId) => {
          const result = await window.desktopApi.ide.definition({
            sessionId, line: position.lineNumber - 1, character: position.column - 1, requestId
          })
          if (!result.ok || result.data.locations.length === 0) return null
          return toMonacoLocations(monaco, api, result.data.locations)
        })
      }
    }),
    monaco.languages.registerReferenceProvider(selector, {
      provideReferences: async (model, position, _context, token) => {
        return await runQuery(model, token, async (sessionId, requestId) => {
          const result = await window.desktopApi.ide.references({
            sessionId, line: position.lineNumber - 1, character: position.column - 1, requestId
          })
          if (!result.ok || result.data.locations.length === 0) return null
          return toMonacoLocations(monaco, api, result.data.locations)
        })
      }
    }),
    monaco.languages.registerCompletionItemProvider(selector, {
      // These are the common triggers; the provider is also invoked manually (Ctrl+Space)
      // for languages/servers with different characters.
      triggerCharacters: ['.', ':', '/', '"', "'", '-', '$'],
      provideCompletionItems: async (model, position, _context, token) => {
        // Stale-result guard: the model must be the SAME revision that asked. A server
        // answer that arrives after the user typed again is dropped, never applied.
        const version = model.getVersionId()
        const data = await runQuery(model, token, async (sessionId, requestId) => {
          const result = await window.desktopApi.ide.completion({
            sessionId,
            line: position.lineNumber - 1,
            character: position.column - 1,
            requestId,
            triggerKind: 1
          })
          return result.ok ? result.data : null
        })
        if (data === null || model.isDisposed() || model.getVersionId() !== version) {
          return { suggestions: [], incomplete: false }
        }
        const Kind = monaco.languages.CompletionItemKind
        // Replace the identifier fragment under the cursor. The server's own textEdit
        // RANGE is intentionally not used (it may refer to another revision); the word
        // span in THIS model is always correct for an insertion.
        const word = model.getWordUntilPosition(position)
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
        const suggestions: MonacoNamespace.languages.CompletionItem[] = data.items.map((item) => ({
            range,
            label: item.label,
            // LSP kinds are 1-based; Monaco's enum is the same list 0-based. `0` means
            // the server sent no kind — show it as plain text rather than a wrong icon.
            kind: item.kind === 0 ? Kind.Text : Math.max(0, Math.min(24, item.kind - 1)) as MonacoNamespace.languages.CompletionItemKind,
            insertText: item.insertText,
            ...(item.isSnippet
              ? { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet }
              : {}),
            ...(item.detail === null ? {} : { detail: item.detail }),
            ...(item.documentation === null
              ? {}
              : { documentation: { value: item.documentation, isTrusted: false } }),
            ...(item.filterText === null ? {} : { filterText: item.filterText }),
            ...(item.sortText === null ? {} : { sortText: item.sortText })
          }))
        return { incomplete: data.isIncomplete, suggestions }
      }
    }),
    monaco.languages.registerDocumentSymbolProvider(selector, {
      provideDocumentSymbols: async (model, token) => {
        return await runQuery(model, token, async (sessionId) => {
          const result = await window.desktopApi.ide.symbols({ sessionId })
          if (!result.ok || result.data.symbols.length === 0) return null
          return toMonacoSymbols(monaco, result.data.symbols)
        })
      }
    }),
    // Go-to-definition to a resource other than the current model routes here;
    // map it back to a workspace tab and reveal it, mirroring the Problems jump.
    monaco.editor.registerEditorOpener({
      openCodeEditor: (_source, resource, selectionOrPosition) => {
        const path = api.pathForUri(resource)
        if (path === null) return false
        let line = 1
        let column = 1
        if (selectionOrPosition !== undefined) {
          if ('lineNumber' in selectionOrPosition) {
            line = selectionOrPosition.lineNumber
            column = selectionOrPosition.column
          } else {
            line = selectionOrPosition.startLineNumber
            column = selectionOrPosition.startColumn
          }
        }
        bridge.openInEditor(path, line, column)
        return true
      }
    })
  ]

  return { dispose: () => { for (const disposable of disposables) disposable.dispose() } }
}
