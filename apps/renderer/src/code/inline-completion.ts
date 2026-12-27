/**
 * AI10 — the Monaco ghost-text provider.
 *
 * Hard rules, in order:
 *  - OFF is OFF: the provider is registered always but returns no items unless the
 *    user enabled inline suggestions AND a configured model reference exists — typing
 *    must never start a billable model call the user did not opt into;
 *  - debounced 350 ms and request-sequenced, so a fast typist never fires a burst;
 *  - ANY error (no key, network, incomplete response, deadline) is "no suggestion".
 *    Ghost text must never interrupt typing with toasts or banners.
 */

import type * as MonacoNamespace from 'monaco-editor'
import type { ModelReasoningOptions } from '@openassist/shared-contracts'

export interface InlineCompletionState {
  readonly eligible?: (model: MonacoNamespace.editor.ITextModel) => boolean
  readonly symbols?: (model: MonacoNamespace.editor.ITextModel, prefix: string) => string[]
  readonly enabled: () => boolean
  readonly modelRef: () => string | null
  readonly reasoning?: () => ModelReasoningOptions
}

const DEBOUNCE_MS = 350
const PREFIX_WINDOW = 8_000
const SUFFIX_WINDOW = 2_000

export function registerInlineCompletionProvider(
  monaco: typeof MonacoNamespace,
  state: InlineCompletionState
): { dispose(): void } {
  let requestSeq = 0
  // Monaco can ask twice for the exact same cursor before a slow reply.
  // Keep one in-flight request only. Never retain code after it settles.
  type Completion = ReturnType<typeof window.desktopApi.inlineCompletion.complete>
  let pending: {model: MonacoNamespace.editor.ITextModel; key: string; response: Completion} | undefined
  const disposable = monaco.languages.registerInlineCompletionsProvider(
    { pattern: '**/*' },
    {
      async provideInlineCompletions(model, position, _context, token) {
        if (!state.enabled() || state.eligible?.(model) === false) return { items: [] }
        const modelRef = state.modelRef()
        if (modelRef === null) return { items: [] }
        const seq = ++requestSeq
        const version = model.getVersionId()
        const current = () => !token.isCancellationRequested && seq === requestSeq && state.enabled() &&
          !model.isDisposed() && version === model.getVersionId() && state.modelRef() === modelRef && state.eligible?.(model) !== false
        await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS))
        if (!current()) return { items: [] }

        const offset = model.getOffsetAt(position)
        const prefix = model.getValueInRange(monaco.Range.fromPositions(model.getPositionAt(Math.max(0, offset - PREFIX_WINDOW)), position))
        const suffix = model.getValueInRange(monaco.Range.fromPositions(position, model.getPositionAt(Math.min(model.getValueLength(), offset + SUFFIX_WINDOW))))
        try {
          const relatedSymbols = state.symbols?.(model, prefix)
          const input = {
            modelRef,
            ...(relatedSymbols?.length ? { relatedSymbols } : {}),
            language: model.getLanguageId(),
            prefix,
            suffix,
            ...(state.reasoning === undefined ? {} : { reasoning: state.reasoning() })
          }
          const key = JSON.stringify([offset, version, input])
          if (!pending || pending.model !== model || pending.key !== key) {
            const response = window.desktopApi.inlineCompletion.complete(input)
            pending = {model, key, response}
            const clear = () => { if (pending?.response === response) pending = undefined }
            void response.then(clear, clear)
          }
          const result = await pending.response
          if (JSON.stringify(state.reasoning?.()) !== JSON.stringify(input.reasoning)) return { items: [] }
          if (!current()) return { items: [] }
          if (!result.ok) return { items: [] }
          const text = result.data.text
          if (text.length === 0 || text.trim().length === 0) return { items: [] }
          return {
            items: [
              {
                insertText: text,
                range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column)
              }
            ]
          }
        } catch {
          return { items: [] }
        }
      },
      disposeInlineCompletions() {
        // Stateless: every request carries its own bounded window.
      }
    }
  )
  return { dispose() { requestSeq++; pending = undefined; disposable.dispose() } }
}
