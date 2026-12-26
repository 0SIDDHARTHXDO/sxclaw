import { AdapterError, validateModelOptions } from '@openassist/providers'
import type {
  ChatMessage,
  ChatRequest,
  FinishEvent,
  ModelAdapter,
  ModelReasoningOptions,
  ModelReasoningCapabilities,
  StreamEvent,
  TextDeltaEvent,
  ToolCallDeltaEvent,
  ToolProviderMetadata,
  ToolDefinition,
  UsageEvent
} from '@openassist/providers'

export const MAX_RUN_TIMEOUT_MS = 30 * 60 * 1_000

export interface SingleTurnChatInput {
  model: string
  messages: readonly ChatMessage[]
  tools?: readonly ToolDefinition[]
  reasoning?: ModelReasoningOptions
  reasoningCapabilities?: ModelReasoningCapabilities
  contextWindowTokens?: number
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  /**
   * Kill the turn when the provider goes SILENT between events for this long —
   * a stalled SSE socket used to hang an agent turn for the full run timeout
   * (the reported 10-minute freeze). Reasoning models legitimately pause 1–2
   * minutes before the first token, so the default is generous.
   */
  idleTimeoutMs?: number
  signal?: AbortSignal
}

export interface ChatRunCallbacks {
  /** Provider activity without exposing reasoning or transport payloads. */
  onActivity?(): void
  onEvent?(event: StreamEvent): void
  onTextDelta?(event: TextDeltaEvent): void
  onToolCallDelta?(event: ToolCallDeltaEvent): void
  onUsage?(event: UsageEvent): void
  onFinish?(event: FinishEvent): void
}

export interface AggregatedToolCall {
  index: number
  id?: string
  name?: string
  arguments: string
  providerMetadata?: ToolProviderMetadata
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

export type ChatRunErrorCode =
  | 'AUTHENTICATION_FAILED'
  | 'CONFIGURATION_ERROR'
  | 'INVALID_RESPONSE'
  | 'MALFORMED_STREAM'
  | 'NETWORK_ERROR'
  | 'PROVIDER_ERROR'
  | 'RATE_LIMITED'
  | 'RUNTIME_ERROR'

export interface ChatRunError {
  code: ChatRunErrorCode
  message: string
}

interface ChatRunOutput {
  text: string
  toolCalls: AggregatedToolCall[]
  usage: TokenUsage
}

export interface CompletedChatRunResult extends ChatRunOutput {
  status: 'completed'
  finishReason: string
}

export interface AbortedChatRunResult extends ChatRunOutput {
  status: 'aborted'
  abortReason: 'parent' | 'timeout' | 'adapter'
}

export interface FailedChatRunResult extends ChatRunOutput {
  status: 'failed'
  error: ChatRunError
}

export type ChatRunResult = CompletedChatRunResult | AbortedChatRunResult | FailedChatRunResult

class MalformedStreamError extends Error {
  constructor() {
    super('Malformed normalized stream')
    this.name = 'MalformedStreamError'
  }
}

interface MutableUsage extends TokenUsage {
  explicitTotal?: number
}

function emptyOutput(): ChatRunOutput {
  return {
    text: '',
    toolCalls: [],
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
  }
}

function safeFailure(error: unknown): ChatRunError {
  if (error instanceof MalformedStreamError) {
    return { code: 'MALFORMED_STREAM', message: 'The model returned an invalid event sequence' }
  }

  if (error instanceof AdapterError) {
    switch (error.code) {
      case 'AUTHENTICATION_ERROR':
        return { code: 'AUTHENTICATION_FAILED', message: 'Model authentication failed' }
      case 'CONFIGURATION_ERROR':
        return { code: 'CONFIGURATION_ERROR', message: 'The model provider is not configured correctly' }
      case 'INVALID_RESPONSE':
        return { code: 'INVALID_RESPONSE', message: 'The model returned an invalid response' }
      case 'MALFORMED_STREAM':
        return { code: 'MALFORMED_STREAM', message: 'The model returned an invalid event sequence' }
      case 'NETWORK_ERROR':
        return { code: 'NETWORK_ERROR', message: 'The model request could not be completed' }
      case 'RATE_LIMITED':
        return { code: 'RATE_LIMITED', message: 'The model request was rate limited' }
      case 'HTTP_ERROR':
        // Show actionable, fixed text for exhausted credit. Never forward an
        // upstream response, arbitrary status or account detail to the IDE.
        if (error.status === 402) {
          return {
            code: 'PROVIDER_ERROR',
            message: 'The provider declined the request (HTTP 402). Check your credits or billing, or select another model.'
          }
        }
        return { code: 'PROVIDER_ERROR', message: 'The model request failed' }
      case 'ABORTED':
        return { code: 'PROVIDER_ERROR', message: 'The model request failed' }
    }
  }

  return { code: 'RUNTIME_ERROR', message: 'The chat run failed' }
}

function validateTimeout(timeoutMs: number): boolean {
  return Number.isFinite(timeoutMs) && Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= MAX_RUN_TIMEOUT_MS
}

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function emit(callbacks: ChatRunCallbacks, event: StreamEvent): void {
  callbacks.onEvent?.(event)
  switch (event.type) {
    case 'text_delta':
      callbacks.onTextDelta?.(event)
      break
    case 'tool_call_delta':
      callbacks.onToolCallDelta?.(event)
      break
    case 'usage':
      callbacks.onUsage?.(event)
      break
    case 'finish':
      callbacks.onFinish?.(event)
      break
  }
}

function snapshot(text: string, calls: Map<number, AggregatedToolCall>, usage: MutableUsage): ChatRunOutput {
  return {
    text,
    toolCalls: [...calls.values()]
      .sort((left, right) => left.index - right.index)
      .map((call) => ({ ...call })),
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.explicitTotal ?? usage.inputTokens + usage.outputTokens
    }
  }
}

function validateEvent(event: unknown): asserts event is StreamEvent {
  if (typeof event !== 'object' || event === null || !('type' in event)) throw new MalformedStreamError()
  const candidate = event as Record<string, unknown>

  switch (candidate.type) {
    case 'text_delta':
      if (typeof candidate.text !== 'string') throw new MalformedStreamError()
      return
    case 'tool_call_delta':
      if (!Number.isSafeInteger(candidate.index) || (candidate.index as number) < 0) throw new MalformedStreamError()
      if (candidate.id !== undefined && (typeof candidate.id !== 'string' || candidate.id.trim().length === 0)) throw new MalformedStreamError()
      if (candidate.name !== undefined && (typeof candidate.name !== 'string' || candidate.name.trim().length === 0)) throw new MalformedStreamError()
      if (candidate.argumentsDelta !== undefined && typeof candidate.argumentsDelta !== 'string') throw new MalformedStreamError()
      if (candidate.providerMetadata !== undefined) {
        const metadata = candidate.providerMetadata
        if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) throw new MalformedStreamError()
        const gemini = (metadata as Record<string, unknown>).gemini
        if (gemini === null || typeof gemini !== 'object' || Array.isArray(gemini)) throw new MalformedStreamError()
        for (const [key, value] of Object.entries(gemini)) if (!['thoughtSignature', 'functionCallId'].includes(key) || typeof value !== 'string' || value.length === 0 || value.length > 65_536) throw new MalformedStreamError()
      }
      if (candidate.id === undefined && candidate.name === undefined && candidate.argumentsDelta === undefined) throw new MalformedStreamError()
      return
    case 'usage': {
      const fields = [candidate.inputTokens, candidate.outputTokens, candidate.totalTokens]
      if (fields.every((value) => value === undefined)) throw new MalformedStreamError()
      if (fields.some((value) => value !== undefined && !isTokenCount(value))) throw new MalformedStreamError()
      return
    }
    case 'finish':
      if (typeof candidate.reason !== 'string' || candidate.reason.length === 0) throw new MalformedStreamError()
      return
    default:
      throw new MalformedStreamError()
  }
}

function mergeToolDelta(calls: Map<number, AggregatedToolCall>, event: ToolCallDeltaEvent): void {
  const current = { ...(calls.get(event.index) ?? { index: event.index, arguments: '' }) }
  if (event.id !== undefined) {
    if ([...calls.values()].some((call) => call.index !== event.index && call.id === event.id)) throw new MalformedStreamError()
    if (current.id !== undefined && current.id !== event.id) throw new MalformedStreamError()
    current.id = event.id
  }
  if (event.name !== undefined) {
    if (current.name !== undefined && current.name !== event.name) throw new MalformedStreamError()
    current.name = event.name
  }
  if (event.providerMetadata !== undefined) {
    if (current.providerMetadata !== undefined && JSON.stringify(current.providerMetadata) !== JSON.stringify(event.providerMetadata)) throw new MalformedStreamError()
    current.providerMetadata = structuredClone(event.providerMetadata)
  }
  if (event.argumentsDelta !== undefined) current.arguments += event.argumentsDelta
  calls.set(event.index, current)
}

function mergeUsage(usage: MutableUsage, event: UsageEvent): void {
  if (event.inputTokens !== undefined) usage.inputTokens = event.inputTokens
  if (event.outputTokens !== undefined) usage.outputTokens = event.outputTokens
  if (event.totalTokens !== undefined) usage.explicitTotal = event.totalTokens
}

function buildRequest(input: SingleTurnChatInput, signal: AbortSignal): ChatRequest {
  const request: ChatRequest = { model: input.model, messages: input.messages, signal }
  if (input.tools !== undefined) request.tools = input.tools
  if (input.temperature !== undefined) request.temperature = input.temperature
  if (input.maxTokens !== undefined) request.maxTokens = input.maxTokens
  if (input.reasoning !== undefined) request.reasoning = input.reasoning
  if (input.reasoningCapabilities !== undefined) request.reasoningCapabilities = input.reasoningCapabilities
  if (input.contextWindowTokens !== undefined) request.contextWindowTokens = input.contextWindowTokens
  validateModelOptions(request)
  return request
}

export class SingleTurnChatRunner {
  readonly #adapter: ModelAdapter

  constructor(adapter: ModelAdapter) {
    this.#adapter = adapter
  }

  async run(input: SingleTurnChatInput, callbacks: ChatRunCallbacks = {}): Promise<ChatRunResult> {
    const timeoutMs = input.timeoutMs ?? MAX_RUN_TIMEOUT_MS
    if (input.model.length === 0 || !validateTimeout(timeoutMs)) {
      return {
        status: 'failed',
        ...emptyOutput(),
        error: { code: 'CONFIGURATION_ERROR', message: 'The chat run configuration is invalid' }
      }
    }

    const controller = new AbortController()
    let abortReason: AbortedChatRunResult['abortReason'] | undefined
    let text = ''
    const calls = new Map<number, AggregatedToolCall>()
    const usage: MutableUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
    let finishReason: string | undefined
    let iterator: AsyncIterator<StreamEvent> | undefined
    let iteratorDone = false

    const abort = (reason: AbortedChatRunResult['abortReason']): void => {
      if (controller.signal.aborted) return
      abortReason = reason
      controller.abort()
    }
    const onParentAbort = (): void => abort('parent')
    if (input.signal?.aborted === true) abort('parent')
    else input.signal?.addEventListener('abort', onParentAbort, { once: true })

    const timer = setTimeout(() => abort('timeout'), timeoutMs)
    timer.unref?.()
    // Provider silence watchdog: reset on every event. Firing counts as an
    // adapter abort so partial output is kept and reported as interrupted.
    const idleMs = input.idleTimeoutMs ?? 180_000
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    const resetIdle = (): void => {
      if (!Number.isFinite(idleMs) || idleMs <= 0) return
      if (idleTimer !== undefined) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => abort('adapter'), idleMs)
      idleTimer.unref?.()
    }
    resetIdle()
    let rejectAbort: (() => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAbort = () => reject(new DOMException('Aborted', 'AbortError'))
      if (controller.signal.aborted) rejectAbort()
      else controller.signal.addEventListener('abort', rejectAbort, { once: true })
    })

    // A pre-aborted input never enters Promise.race, but this rejection is still handled.
    void aborted.catch(() => undefined)
    try {
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const request = buildRequest(input, controller.signal)
      request.onActivity = () => {
        if (controller.signal.aborted) return
        resetIdle()
        callbacks.onActivity?.()
      }
      iterator = this.#adapter.streamChat(request)[Symbol.asyncIterator]()

      while (true) {
        const next = await Promise.race([iterator.next(), aborted])
        resetIdle()
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (next.done === true) { iteratorDone = true; break }
        validateEvent(next.value)
        callbacks.onActivity?.()
        // Only a usage tail is valid after completion; never discard malformed output.
        if (finishReason !== undefined && next.value.type !== 'usage') throw new MalformedStreamError()

        switch (next.value.type) {
          case 'text_delta':
            text += next.value.text
            break
          case 'tool_call_delta':
            mergeToolDelta(calls, next.value)
            break
          case 'usage':
            mergeUsage(usage, next.value)
            break
          case 'finish':
            finishReason = next.value.reason
            break
        }
        emit(callbacks, next.value)
      }

      if (finishReason === undefined || finishReason === 'eof') throw new MalformedStreamError()
      if (calls.size === 0 && ['tool_calls', 'tool_use'].includes(finishReason)) throw new MalformedStreamError()
      if (calls.size > 0 && !['tool_calls', 'tool_use', 'stop', 'done'].includes(finishReason)) throw new MalformedStreamError()
      for (const call of calls.values()) {
        if (call.id === undefined || call.name === undefined) throw new MalformedStreamError()
        let args: unknown
        try { args = JSON.parse(call.arguments) } catch { throw new MalformedStreamError() }
        if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new MalformedStreamError()
      }
      return { status: 'completed', ...snapshot(text, calls, usage), finishReason }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof AdapterError && error.code === 'ABORTED')) {
        if (abortReason === undefined) abortReason = 'adapter'
        return { status: 'aborted', ...snapshot(text, calls, usage), abortReason }
      }
      return { status: 'failed', ...snapshot(text, calls, usage), error: safeFailure(error) }
    } finally {
      clearTimeout(timer)
      if (idleTimer !== undefined) clearTimeout(idleTimer)
      input.signal?.removeEventListener('abort', onParentAbort)
      if (rejectAbort !== undefined) controller.signal.removeEventListener('abort', rejectAbort)
      if (!iteratorDone && iterator?.return !== undefined) {
        controller.abort()
        void iterator.return().catch(() => undefined)
      }
    }
  }
}

export function runSingleTurnChat(
  adapter: ModelAdapter,
  input: SingleTurnChatInput,
  callbacks?: ChatRunCallbacks
): Promise<ChatRunResult> {
  return new SingleTurnChatRunner(adapter).run(input, callbacks)
}

export const DEFAULT_MAX_ITERATIONS = 8
export const MAX_ALLOWED_ITERATIONS = 16
export const MAX_TOOL_RESULT_CHARACTERS = 50_000

export interface ToolCallRequest {
  readonly id: string
  readonly name: string
  readonly arguments: string
  readonly providerMetadata?: ToolProviderMetadata
}

export interface ToolCallOutcome {
  readonly content: string
  readonly isError: boolean
}

export type ToolExecutor = (call: ToolCallRequest, signal: AbortSignal) => Promise<ToolCallOutcome>

export interface AgentLoopOptions {
  /**
   * Returns true for side-effect-free tools that may run in parallel with their neighbours.
   * Anything that writes, deletes, or needs approval must stay ordered, so it defaults to false.
   */
  canRunConcurrently?(call: ToolCallRequest): boolean
  /**
   * Called ONCE per model step with the step's complete tool-call list, before any call
   * executes. The host uses it to run the §30.2 grouped approval (consecutive
   * same-category actions) and stash per-call decisions its executor then consumes.
   * A throwing hook is swallowed: the loop still runs, and each call simply prompts
   * through its own path (fail-open-to-individual-consent, never fail-open-to-execution).
   */
  beforeToolBatch?(requests: readonly ToolCallRequest[], signal: AbortSignal): Promise<void>
}

export interface AgentLoopInput extends SingleTurnChatInput {
  /** Hard ceiling on model turns so a tool-calling model can never loop forever. */
  maxIterations?: number
}

export interface AgentLoopCallbacks extends ChatRunCallbacks {
  /** End at a host-defined review boundary only after the whole tool batch succeeded. */
  readyForReview?(requests: readonly ToolCallRequest[]): boolean
  onIterationStart?(iteration: number): void
  onToolCall?(call: ToolCallRequest): void
  onToolResult?(call: ToolCallRequest, outcome: ToolCallOutcome): void
}

interface AgentLoopBase {
  text: string
  iterations: number
  toolCallCount: number
  usage: TokenUsage
}

export interface CompletedAgentLoopResult extends AgentLoopBase {
  status: 'completed'
  finishReason: string
}

export interface AbortedAgentLoopResult extends AgentLoopBase {
  status: 'aborted'
  abortReason: AbortedChatRunResult['abortReason']
}

export interface FailedAgentLoopResult extends AgentLoopBase {
  status: 'failed'
  error: ChatRunError
}

export type AgentLoopResult =
  | CompletedAgentLoopResult
  | AbortedAgentLoopResult
  | FailedAgentLoopResult

/** Keeps a chatty tool from eating the whole context window. */
function boundToolOutput(content: string): string {
  if (content.length <= MAX_TOOL_RESULT_CHARACTERS) return content
  return `${content.slice(0, MAX_TOOL_RESULT_CHARACTERS)}\n[tool output truncated at ${MAX_TOOL_RESULT_CHARACTERS} characters]`
}

function appendText(current: string, addition: string): string {
  if (addition.length === 0) return current
  if (current.length === 0) return addition
  return `${current}\n\n${addition}`
}

function addUsage(total: TokenUsage, addition: TokenUsage): TokenUsage {
  return {
    inputTokens: total.inputTokens + addition.inputTokens,
    outputTokens: total.outputTokens + addition.outputTokens,
    totalTokens: total.totalTokens + addition.totalTokens
  }
}

function toToolCallRequests(calls: readonly AggregatedToolCall[]): ToolCallRequest[] | undefined {
  const requests: ToolCallRequest[] = []
  for (const call of calls) {
    if (call.id === undefined || call.name === undefined) return undefined
    requests.push({ id: call.id, name: call.name, arguments: call.arguments, ...(call.providerMetadata === undefined ? {} : { providerMetadata: call.providerMetadata }) })
  }
  return requests
}

/**
 * Runs the model until it stops requesting tools, an abort arrives, the iteration ceiling is
 * reached, or the provider fails. Tool execution itself is injected: this package never touches
 * the filesystem, the network, or the operating system.
 */
export class AgentLoopRunner {
  readonly #adapter: ModelAdapter
  readonly #executeTool: ToolExecutor | undefined
  readonly #canRunConcurrently: ((call: ToolCallRequest) => boolean) | undefined
  readonly #beforeToolBatch: ((requests: readonly ToolCallRequest[], signal: AbortSignal) => Promise<void>) | undefined

  constructor(adapter: ModelAdapter, executeTool?: ToolExecutor, options: AgentLoopOptions = {}) {
    this.#adapter = adapter
    this.#executeTool = executeTool
    this.#canRunConcurrently = options.canRunConcurrently
    this.#beforeToolBatch = options.beforeToolBatch
  }

  /**
   * Groups consecutive independent calls so they can run together while anything ordered stays
   * in its own group, preserving the model's requested sequence.
   */
  #groupCalls(requests: readonly ToolCallRequest[]): ToolCallRequest[][] {
    const groups: ToolCallRequest[][] = []
    let currentIsConcurrent = false

    for (const request of requests) {
      const concurrent = this.#canRunConcurrently?.(request) ?? false
      const last = groups.at(-1)
      if (concurrent && currentIsConcurrent && last !== undefined) last.push(request)
      else {
        groups.push([request])
        currentIsConcurrent = concurrent
      }
    }
    return groups
  }

  async run(input: AgentLoopInput, callbacks: AgentLoopCallbacks = {}): Promise<AgentLoopResult> {
    const requestedIterations = input.maxIterations ?? DEFAULT_MAX_ITERATIONS
    if (
      !Number.isInteger(requestedIterations) ||
      requestedIterations < 1 ||
      requestedIterations > MAX_ALLOWED_ITERATIONS
    ) {
      return {
        status: 'failed',
        text: '',
        iterations: 0,
        toolCallCount: 0,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        error: { code: 'CONFIGURATION_ERROR', message: 'The agent loop configuration is invalid' }
      }
    }

    const runner = new SingleTurnChatRunner(this.#adapter)
    const messages: ChatMessage[] = [...input.messages]
    let text = ''
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
    let toolCallCount = 0
    let iterations = 0
    // One silent recovery per run: a provider that momentarily emits a malformed
    // event BEFORE anything user-visible gets a fresh attempt instead of failing
    // the whole turn. Once text/tool output exists, a retry would duplicate it,
    // so that path keeps the honest interrupted result.
    let malformedRetried = false

    while (iterations < requestedIterations) {
      iterations += 1
      callbacks.onIterationStart?.(iterations)

      let turn = await runner.run({ ...input, messages }, callbacks)
      // One silent recovery per run: a provider that momentarily emits a malformed
      // event BEFORE anything user-visible gets a fresh attempt instead of failing
      // the whole turn. Once text/tool output exists, a retry would duplicate it,
      // so that path keeps the honest interrupted result.
      if (turn.status === 'failed' && turn.error.code === 'MALFORMED_STREAM' && !malformedRetried && turn.text.length === 0 && turn.toolCalls.length === 0) {
        malformedRetried = true
        callbacks.onIterationStart?.(iterations)
        turn = await runner.run({ ...input, messages }, callbacks)
      }
      usage = addUsage(usage, turn.usage)
      text = appendText(text, turn.text)

      if (turn.status === 'aborted') {
        return { status: 'aborted', text, iterations, toolCallCount, usage, abortReason: turn.abortReason }
      }
      if (turn.status === 'failed') {
        return { status: 'failed', text, iterations, toolCallCount, usage, error: turn.error }
      }
      if (turn.toolCalls.length === 0) {
        return { status: 'completed', text, iterations, toolCallCount, usage, finishReason: turn.finishReason }
      }

      const requests = toToolCallRequests(turn.toolCalls)
      if (requests === undefined || this.#executeTool === undefined) {
        return {
          status: 'failed',
          text,
          iterations,
          toolCallCount,
          usage,
          error: {
            code: 'CONFIGURATION_ERROR',
            message: 'The model requested a tool but no tool runtime is available'
          }
        }
      }

      if (input.tools !== undefined && requests.some((request) => !input.tools?.some((tool) => tool.name === request.name))) {
        return { status: 'failed', text, iterations, toolCallCount, usage, error: {
          code: 'CONFIGURATION_ERROR', message: 'The model requested a tool that is not available for this run'
        } }
      }
      if (Boolean(input.signal?.aborted)) {
        return { status: 'aborted', text, iterations, toolCallCount, usage, abortReason: 'parent' }
      }
      messages.push({
        role: 'assistant',
        content: turn.text,
        toolCalls: requests.map((request) => ({
          id: request.id,
          name: request.name,
          arguments: request.arguments,
          ...(request.providerMetadata === undefined ? {} : { providerMetadata: request.providerMetadata })
        }))
      })

      const executeTool = this.#executeTool
      const signal = input.signal ?? new AbortController().signal

      // §30.2 batch consent: one grouped approval for the step's consecutive
      // same-category actions, before ANY of them runs. Only the consent coordinate
      // happens here — execution order and per-call gates are unchanged below.
      if (this.#beforeToolBatch !== undefined) {
        try {
          await this.#beforeToolBatch(requests, signal)
        } catch {
          // Swallowed on purpose: the executor's per-call path is the fail-closed
          // fallback (each action prompts individually).
        }
      }

      let batchSucceeded = true
      for (const group of this.#groupCalls(requests)) {
        if (input.signal?.aborted === true) {
          return { status: 'aborted', text, iterations, toolCallCount, usage, abortReason: 'parent' }
        }

        const outcomes = await Promise.all(
          group.map(async (request): Promise<ToolCallOutcome> => {
            toolCallCount += 1
            callbacks.onToolCall?.(request)
            try {
              const outcome = await executeTool(request, signal)
              return { content: boundToolOutput(outcome.content), isError: outcome.isError }
            } catch {
              return { content: 'The tool failed to run.', isError: true }
            }
          })
        )

        for (const [index, request] of group.entries()) {
          const outcome = outcomes[index]
          if (!outcome || outcome.isError) batchSucceeded = false
          if (outcome === undefined) continue
          callbacks.onToolResult?.(request, outcome)
          messages.push({ role: 'tool', content: outcome.content, toolCallId: request.id })
        }
      }
      if (batchSucceeded && !signal.aborted && callbacks.readyForReview?.(requests)) {
        return { status: 'completed', text, iterations, toolCallCount, usage, finishReason: 'pending_review' }
      }
    }

    return { status: 'completed', text, iterations, toolCallCount, usage, finishReason: 'max_iterations' }
  }
}

export type {
  ChatMessage,
  FinishEvent,
  ModelAdapter,
  ModelReasoningOptions,
  ModelReasoningCapabilities,
  StreamEvent,
  TextDeltaEvent,
  ToolCallDeltaEvent,
  ToolProviderMetadata,
  ToolDefinition,
  UsageEvent
} from '@openassist/providers'
