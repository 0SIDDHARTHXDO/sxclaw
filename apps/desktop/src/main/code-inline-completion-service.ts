/**
 * AI10 — inline code completion (ghost text), main-process half.
 *
 * The renderer sends the bounded text around the cursor; this service resolves the
 * SAME configured model registry as CODE chat; verification is not a prerequisite.
 * Guardrails that are part of the contract, not polish:
 *  - bounded inputs (8 KB prefix / 2 KB suffix) and a bounded, 4-second overall
 *    deadline with small maxTokens — a completion can never hang typing;
 *  - code fences are stripped when a model wraps its answer, but the text is
 *    otherwise untouched — no silent rewriting of model output;
 *  - missing providers, failed or incomplete responses ⇒ a typed error; the renderer treats
 *    ANY failure as "no suggestion" (ghost text must never interrupt typing).
 */

import type { ModelAdapter } from '@openassist/providers'
import type { ProviderRecord } from '@openassist/database'
import { runSingleTurnChat, type SingleTurnChatInput, type ChatRunErrorCode } from '@openassist/agent-runtime'
import type { CodeInlineCompletionInput } from '@openassist/shared-contracts'

export class InlineCompletionError extends Error {
  readonly code:
    | ChatRunErrorCode
    | 'ABORTED'
    | 'E-INLINE-MODEL-REF'
    | 'E-INLINE-PROVIDER'
    | 'E-INLINE-TOOLS'
    | 'E-INLINE-ADAPTER'
    | 'E-INLINE-DEADLINE'

  constructor(code: InlineCompletionError['code'], message: string) {
    super(message)
    this.name = 'InlineCompletionError'
    this.code = code
  }
}

export type InlineCompletionInput = CodeInlineCompletionInput

export interface InlineCompletionResult {
  readonly text: string
  readonly modelId: string
}

export interface InlineCompletionServiceDependencies {
  readonly providers: {
    list(): readonly ProviderRecord[]
  }
  readonly createAdapter: (provider: ProviderRecord) => Promise<ModelAdapter | null>
  readonly modelOptions?: (provider: ProviderRecord, modelId: string) => Pick<SingleTurnChatInput, 'reasoningCapabilities' | 'contextWindowTokens'>
  readonly now?: () => number
}

const PREFIX_CAP = 8_000
const SUFFIX_CAP = 2_000
const OUTPUT_CAP = 1_000
const DEADLINE_MS = 4_000
const MAX_TOKENS = 128

const SYSTEM_PROMPT =
  'You are a code completion engine inside an IDE. Continue the code at the <CURSOR> marker. ' +
  'Output ONLY the code that should be inserted at the cursor: no explanations, no markdown ' +
  'fences, no repetition of code that already exists around the cursor. Keep the style of the surrounding code.'

const stripFences = (text: string): string => {
  const trimmed = text.trim()
  if (!trimmed.startsWith('```')) return text
  const withoutFirst = trimmed.slice(trimmed.indexOf('\n') + 1)
  const closing = withoutLastFence(withoutFirst)
  return closing.endsWith('\n') ? closing.slice(0, -1) : closing
}

const withoutLastFence = (text: string): string => {
  const index = text.lastIndexOf('```')
  return index === -1 ? text : text.slice(0, index)
}

export class CodeInlineCompletionService {
  readonly #providers: InlineCompletionServiceDependencies['providers']
  readonly #createAdapter: InlineCompletionServiceDependencies['createAdapter']
  readonly #modelOptions: InlineCompletionServiceDependencies['modelOptions']

  constructor(dependencies: InlineCompletionServiceDependencies) {
    this.#providers = dependencies.providers
    this.#createAdapter = dependencies.createAdapter
    this.#modelOptions = dependencies.modelOptions
  }

  async complete(input: InlineCompletionInput, signal?: AbortSignal): Promise<InlineCompletionResult> {
    if (signal?.aborted) throw new InlineCompletionError('ABORTED', 'The completion was cancelled.')
    const slash = input.modelRef.indexOf('/')
    if (slash <= 0 || slash === input.modelRef.length - 1) {
      throw new InlineCompletionError('E-INLINE-MODEL-REF', 'The model reference must be providerId/modelId.')
    }
    const providerId = input.modelRef.slice(0, slash)
    const modelId = input.modelRef.slice(slash + 1)
    const provider = this.#providers.list().find((candidate) => candidate.id === providerId)
    if (provider === undefined || !provider.enabled) {
      throw new InlineCompletionError('E-INLINE-PROVIDER', 'That provider is not configured or is disabled.')
    }
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), DEADLINE_MS)
    timer.unref?.()
    const onExternalAbort = (): void => deadline.abort()
    signal?.addEventListener('abort', onExternalAbort, { once: true })
    let rejectAbort: (() => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAbort = () => reject(new InlineCompletionError(signal?.aborted ? 'ABORTED' : 'E-INLINE-DEADLINE', signal?.aborted ? 'The completion was cancelled.' : 'The completion did not answer within 4 seconds.'))
      deadline.signal.addEventListener('abort', rejectAbort, { once: true })
    })
    try {
      const adapter = await Promise.race([
        this.#createAdapter(provider).catch(() => { throw new InlineCompletionError('E-INLINE-ADAPTER', 'The model provider could not be initialized.') }),
        aborted
      ])
      if (adapter === null) throw new InlineCompletionError('E-INLINE-ADAPTER', 'The provider has no usable credential — add a key in Settings.')
      const prefix = input.prefix.slice(-PREFIX_CAP)
      const suffix = input.suffix.slice(0, SUFFIX_CAP)
      const messages = [
        { role: 'system' as const, content: SYSTEM_PROMPT },
        {
          role: 'user' as const,
          content: `Language: ${input.language}\n\nCode before the cursor:\n${prefix}\n<CURSOR>${suffix.length > 0 ? `\nCode after the cursor:\n${suffix}` : ''}\n\nContinue the code at <CURSOR>.`
        }
      ]
      const result = await Promise.race([runSingleTurnChat(adapter, {
        model: modelId,
        messages,
        maxTokens: MAX_TOKENS,
        temperature: 0.2,
        signal: deadline.signal,
        timeoutMs: DEADLINE_MS,
        ...this.#modelOptions?.(provider, modelId),
        ...(input.reasoning === undefined ? {} : { reasoning: input.reasoning })
      }), aborted])
      if (result.status === 'failed') throw new InlineCompletionError(result.error.code, result.error.message)
      if (result.status === 'aborted') throw new InlineCompletionError(signal?.aborted ? 'ABORTED' : 'E-INLINE-DEADLINE', 'The completion was cancelled or exceeded its deadline.')
      if (result.toolCalls.length > 0) throw new InlineCompletionError('E-INLINE-TOOLS', 'Inline suggestions cannot execute tools.')
      return { text: stripFences(result.text).slice(0, OUTPUT_CAP), modelId }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onExternalAbort)
      if (rejectAbort !== undefined) deadline.signal.removeEventListener('abort', rejectAbort)
    }
  }
}
