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
  const disposable = monaco.languages.registerInlineCompletionsProvider(
    { pattern: '**/*' },
    {
      async provideInlineCompletions(model, position, _context, token) {
        if (!state.enabled()) return { items: [] }
        const modelRef = state.modelRef()
        if (modelRef === null) return { items: [] }
        const seq = ++requestSeq
        await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS))
        if (token.isCancellationRequested || seq !== requestSeq) return { items: [] }

        const offset = model.getOffsetAt(position)
        const value = model.getValue()
        const prefix = value.slice(Math.max(0, offset - PREFIX_WINDOW), offset)
        const suffix = value.slice(offset, offset + SUFFIX_WINDOW)
        try {
          const result = await window.desktopApi.inlineCompletion.complete({
            modelRef,
            language: model.getLanguageId(),
            prefix,
            suffix,
            ...(state.reasoning === undefined ? {} : { reasoning: state.reasoning() })
          })
          if (token.isCancellationRequested || seq !== requestSeq) return { items: [] }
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
  return disposable
}
