import { AnthropicAdapter } from './anthropic'
import { readResponses, responsesBody } from './responses'
import { AdapterError } from './errors'
import { parseJsonResponse, parseOpenAiModels, trimBaseUrl } from './common'
import { createDependencies, fetchCatalogJson, fetchWithRetry } from './retry'
import { isRecord, parseEventJson, parseSse } from './sse'
import { openAiReasoning, remainingOutputTokens, resolveReasoning, shouldSendTemperature } from './model-options'
import type { AdapterDependencies, ChatMessage, ChatRequest, ContentPart, ModelAdapter, StreamEvent, ToolDefinition } from './types'

export type OpenAICompatibleProvider = 'openai' | 'openrouter' | 'groq' | 'mistral' | 'deepseek' | 'local' | 'ollama' | 'custom'

const DEFAULT_BASE_URLS: Record<Exclude<OpenAICompatibleProvider, 'custom' | 'local'>, string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  deepseek: 'https://api.deepseek.com/v1',
  ollama: 'http://127.0.0.1:11434/v1'
}

export interface OpenAICompatibleConfig extends AdapterDependencies {
  provider: OpenAICompatibleProvider
  apiKey?: string
  baseUrl?: string
  label?: string
  headers?: Readonly<Record<string, string>>
}

function mapContent(content: string | ContentPart[]): unknown {
  if (typeof content === 'string') return content
  return content.map((part) => part.type === 'text'
    ? { type: 'text', text: part.text }
    : { type: 'image_url', image_url: { url: `data:${part.mediaType};base64,${part.data}` } })
}

function mapMessage(message: ChatMessage): Record<string, unknown> {
  const mapped: Record<string, unknown> = { role: message.role, content: mapContent(message.content) }
  if (message.toolCallId) mapped.tool_call_id = message.toolCallId
  if (message.toolCalls) mapped.tool_calls = message.toolCalls.map((call) => ({
    id: call.id,
    type: 'function',
    function: { name: call.name, arguments: call.arguments }
  }))
  return mapped
}

function mapTool(tool: ToolDefinition): Record<string, unknown> {
  const fn: Record<string, unknown> = { name: tool.name, parameters: tool.inputSchema }
  if (tool.description) fn.description = tool.description
  return { type: 'function', function: fn }
}

function completionEvents(value: unknown, jsonCompletion: boolean): StreamEvent[] {
  const code = jsonCompletion ? 'INVALID_RESPONSE' : 'MALFORMED_STREAM'
  const invalid = (): never => { throw new AdapterError(code, 'Provider sent an invalid completion event') }
  if (!isRecord(value)) return invalid()
  if (value.error !== undefined) throw new AdapterError('HTTP_ERROR', 'Provider reported a completion error')
  if (!Array.isArray(value.choices) || value.choices.length > 1) return invalid()
  const events: StreamEvent[] = []
  if (value.usage !== undefined && value.usage !== null) {
    if (!isRecord(value.usage)) return invalid()
    const usage: Record<string, number> = {}
    for (const [wire, field] of [['prompt_tokens', 'inputTokens'], ['completion_tokens', 'outputTokens'], ['total_tokens', 'totalTokens']] as const) {
      const count = value.usage[wire]
      if (count !== undefined && count !== null) {
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return invalid()
        usage[field] = count
      }
    }
    if (Object.keys(usage).length) events.push({ type: 'usage', ...usage })
  }
  if (value.choices.length === 0) {
    if (jsonCompletion || (events.length === 0 && !('usage' in value))) return invalid()
    return events
  }
  const choice = value.choices[0]
  if (!isRecord(choice) || (choice.index !== undefined && choice.index !== 0)) return invalid()
  const delta = jsonCompletion ? choice.message : choice.delta
  if (!isRecord(delta)) return invalid()
  if (delta.role !== undefined && delta.role !== 'assistant') return invalid()
  if (delta.content !== undefined && delta.content !== null && typeof delta.content !== 'string') return invalid()
  if (typeof delta.content === 'string' && delta.content.length > 0) events.push({ type: 'text_delta', text: delta.content })
  if (delta.tool_calls !== undefined && delta.tool_calls !== null) {
    if (!Array.isArray(delta.tool_calls)) return invalid()
    for (const [position, call] of delta.tool_calls.entries()) {
      if (!isRecord(call) || (call.type !== undefined && call.type !== 'function')) return invalid()
      // Streaming fallback: many gateways OMIT `index` on each tool delta (one
      // call per chunk) — that quirk gets position. A PRESENT but non-numeric
      // index is still garbage and stays malformed.
      const index = jsonCompletion
        ? call.index ?? position
        : (call.index === undefined
            ? position
            : (typeof call.index === 'number' && Number.isSafeInteger(call.index) && call.index >= 0 ? call.index : invalid()))
      if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return invalid()
      if (call.function !== undefined && !isRecord(call.function)) return invalid()
      const fn = isRecord(call.function) ? call.function : undefined
      if (call.id !== undefined && (typeof call.id !== 'string' || call.id.trim().length === 0)) return invalid()
      if (fn?.name !== undefined && (typeof fn.name !== 'string' || fn.name.trim().length === 0)) return invalid()
      if (fn?.arguments !== undefined && typeof fn.arguments !== 'string') return invalid()
      const id = call.id as string | undefined
      const name = fn?.name as string | undefined
      const argumentsDelta = fn?.arguments as string | undefined
      if (id === undefined && name === undefined && argumentsDelta === undefined) return invalid()
      if (jsonCompletion && (id === undefined || name === undefined || argumentsDelta === undefined)) return invalid()
      events.push({ type: 'tool_call_delta', index, ...(id === undefined ? {} : { id }), ...(name === undefined ? {} : { name }), ...(argumentsDelta === undefined ? {} : { argumentsDelta }) })
    }
  }
  // Legacy function_call cannot supply a stable tool identity; do not silently drop it.
  if (delta.function_call !== undefined && delta.function_call !== null) return invalid()
  const reason = choice.finish_reason
  if (reason !== undefined && reason !== null) {
    if (typeof reason !== 'string' || reason.length === 0) return invalid()
    events.push({ type: 'finish', reason })
  } else if (jsonCompletion) {
    if (typeof delta.content !== 'string' && !events.some((event) => event.type === 'tool_call_delta')) return invalid()
    events.push({ type: 'finish', reason: 'done' })
  }
  return events
}

export class OpenAICompatibleAdapter implements ModelAdapter {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  private readonly protocol: 'chat' | 'messages' | 'responses'
  private readonly exactRoute: boolean
  private readonly apiKey: string | undefined
  private readonly headers: Readonly<Record<string, string>>
  private readonly dependencies: ReturnType<typeof createDependencies>
  // The desktop creates an adapter for each turn. Retain the path preference
  // across turns without retaining adapters, request bodies, or auth headers.
  private static readonly plainChatRoutes = new Set<string>()
  private static readonly versionedRoutes = new Set<string>()

  constructor(config: OpenAICompatibleConfig) {
    this.id = config.provider
    this.label = config.label ?? config.provider
    let configuredUrl = config.baseUrl ?? (
      config.provider === 'custom' || config.provider === 'local'
        ? undefined
        : DEFAULT_BASE_URLS[config.provider]
    )
    if (!configuredUrl) throw new AdapterError('CONFIGURATION_ERROR', 'Custom and local provider base URL is required')
    // Ollama serves its OpenAI-compatible surface under /v1; URLs saved by the
    // older prefill (http://127.0.0.1:11434 without the suffix) would 404 every
    // /models call forever. Normalize once here so every adapter for this kind
    // speaks the right path, whatever the saved row says.
    if (config.provider === 'ollama' && !/\/v\d+$/u.test(configuredUrl.replace(/\/+$/u, ''))) {
      configuredUrl = `${configuredUrl.replace(/\/+$/u, '')}/v1`
    }
    const allowsMissingKey = config.provider === 'ollama' || config.provider === 'local'
    if (!allowsMissingKey && !config.apiKey) throw new AdapterError('CONFIGURATION_ERROR', 'Provider API key is required')
    const custom = config.provider === 'custom' || config.provider === 'local'
    const url = trimBaseUrl(configuredUrl.trim())
    if (custom) {
      let parsed: URL
      try { parsed = new URL(url) } catch { throw new AdapterError('CONFIGURATION_ERROR', 'Invalid provider URL') }
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new AdapterError('CONFIGURATION_ERROR', 'Use an HTTP API URL without embedded credentials, query or fragment')
      }
    }
    const endpoint = custom && new URL(url).pathname !== '/' ? /\/(chat\/completions|responses|messages|models)$/u.exec(url) : null
    this.protocol = endpoint?.[1] === 'messages' ? 'messages' : endpoint?.[1] === 'responses' ? 'responses' : 'chat'
    this.exactRoute = endpoint !== null && endpoint[1] !== 'models'
    this.baseUrl = endpoint ? url.slice(0, endpoint.index) : url
    this.apiKey = config.apiKey
    this.headers = config.headers ?? {}
    this.dependencies = createDependencies(config)
  }

  /**
   * Request URL candidates for custom/local/ollama gateways: these are frequently
   * registered WITHOUT the /v1 prefix the OpenAI-compatible surface lives under.
   * When the plain path fails (404 or a website instead of the API), retrying once
   * with /v1 appended turns a dead endpoint into a working one — transparently.
   */
  private requestCandidates(path: string): string[] {
    const base = trimBaseUrl(this.baseUrl)
    if (this.exactRoute) return [base + path]
    if (this.id !== 'custom' && this.id !== 'local' && this.id !== 'ollama') return [`${base}${path}`]
    if (/\/v\d+$/u.test(base)) return [`${base}${path}`]
    const plain = `${base}${path}`
    const versioned = `${base}/v1${path}`
    return OpenAICompatibleAdapter.versionedRoutes.has(versioned) ? [versioned, plain] : [plain, versioned]
  }

  private rememberRoute(path: string, route: string, candidates: string[]): void {
    if (candidates.length < 2) return
    const versioned = `${this.baseUrl}/v1${path}`
    const routes = OpenAICompatibleAdapter.versionedRoutes
    if (path === '/chat/completions') {
      const plain = OpenAICompatibleAdapter.plainChatRoutes
      plain.delete(this.baseUrl)
      if (route !== versioned) plain.add(this.baseUrl)
      if (plain.size > 128) plain.delete(plain.values().next().value!)
    }
    routes.delete(versioned)
    if (route === versioned) routes.add(versioned)
    if (routes.size > 128) routes.delete(routes.values().next().value!)
  }

  private static isFallbackWorthwhile(error: unknown): boolean {
    return error instanceof AdapterError &&
      (error.code === 'HTTP_ERROR' && error.status === 404 || error.code === 'INVALID_RESPONSE')
  }

  private messagesAdapter(): AnthropicAdapter {
    return new AnthropicAdapter({
      apiKey: this.apiKey ?? '', baseUrl: this.baseUrl, label: this.label, ...this.dependencies
    })
  }

  async listModels(signal?: AbortSignal) {
    if (this.protocol === 'messages') return this.messagesAdapter().listModels(signal)
    const init: RequestInit = { headers: this.requestHeaders() }
    if (signal) init.signal = signal
    const candidates = this.requestCandidates('/models')
    let lastError: unknown = undefined
    for (let attempt = 0; attempt < candidates.length; attempt++) {
      try {
        let value = await fetchCatalogJson(candidates[attempt]!, init, this.dependencies)
        if (this.id === 'custom' || this.id === 'local' || this.id === 'ollama') {
          const rows = Array.isArray(value) ? value : isRecord(value) ? value.data ?? value.models : undefined
          if (Array.isArray(rows)) {
            value = { data: rows.map(item => {
              if (typeof item === 'string' && item.trim()) return { id: item.trim() }
              if (isRecord(item) && !item.id && typeof item.model === 'string') return { ...item, id: item.model }
              return item
            }) }
          }
        }
        const models = parseOpenAiModels(value)
        this.rememberRoute('/models', candidates[attempt]!, candidates)
        // A versioned catalog is a useful first choice for a new chat. A
        // confirmed chat route still takes precedence over catalog discovery.
        if (candidates.length > 1 && candidates[attempt] === this.baseUrl + '/v1/models' &&
            !OpenAICompatibleAdapter.plainChatRoutes.has(this.baseUrl)) {
          this.rememberRoute('/chat/completions', this.baseUrl + '/v1/chat/completions', candidates)
        }
        return models
      } catch (error) {
        lastError = error
        if (error instanceof AdapterError && error.detail === 'The endpoint returned an empty response') throw error
        if (attempt === candidates.length - 1 || !OpenAICompatibleAdapter.isFallbackWorthwhile(error)) throw error
      }
    }
    throw lastError ?? new AdapterError('INVALID_RESPONSE', 'The endpoint could not be listed')
  }

  private requestHeaders(accept = 'application/json'): Record<string, string> {
    const headers: Record<string, string> = { Accept: accept, ...this.headers }
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`
    return headers
  }

  async *streamChat(request: ChatRequest): AsyncGenerator<StreamEvent> {
    if (this.protocol === 'messages') {
      yield* this.messagesAdapter().streamChat(request)
      return
    }
    const headers = { ...this.requestHeaders('text/event-stream, application/json'), 'Content-Type': 'application/json' }
    if (this.protocol === 'responses') {
      const init: RequestInit = { method:'POST', headers, body:JSON.stringify(responsesBody(request)) }
      if (request.signal) init.signal = request.signal
      const response = await fetchWithRetry(this.baseUrl + '/responses', init, this.dependencies, request.preferBackup || request.callerHandlesRetries ? 0 : 2, request.onRepairWait)
      yield* readResponses(response, request)
      return
    }
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map(mapMessage),
      stream: true
    }
    // Strict third-party gateways reject stream_options. Standard usage
    // events remain accepted even without requesting this optional field.
    if (this.id !== 'custom' && this.id !== 'local') body.stream_options = { include_usage: true }
    const reasoning = resolveReasoning(request, 'openai')
    Object.assign(body, openAiReasoning(request, reasoning))
    if (this.id === 'openrouter') body.provider = { sort: 'latency' }
    if (request.tools?.length) body.tools = request.tools.map(mapTool)
    if (request.temperature !== undefined && shouldSendTemperature(request, reasoning)) body.temperature = request.temperature
    const maxTokens = request.maxTokens ?? (request.contextWindowTokens === undefined ? undefined : remainingOutputTokens(request))
    if (maxTokens !== undefined) {
      const configuredField = request.reasoningCapabilities?.outputTokenParameter
      const field = configuredField === 'max_tokens' || configuredField === 'max_completion_tokens' ? configuredField :
        (request.reasoning !== undefined && request.reasoning.mode !== 'providerDefault' ? 'max_completion_tokens' : 'max_tokens')
      body[field] = maxTokens
    }

    const init: RequestInit = {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    }
    if (request.signal) init.signal = request.signal
    const candidates = this.requestCandidates('/chat/completions')
    let response: Response | undefined
    let jsonEvents: StreamEvent[] | undefined
    let receivedJson = false
    for (let attempt = 0; attempt < candidates.length; attempt++) {
      try {
        response = await fetchWithRetry(candidates[attempt]!, init, this.dependencies, request.preferBackup || request.callerHandlesRetries ? 0 : 2, request.onRepairWait)
        if (/text\/event-stream/iu.test(response.headers.get('content-type') ?? '')) {
          this.rememberRoute('/chat/completions', candidates[attempt]!, candidates)
          break
        }
        // Validate the whole JSON response BEFORE emitting anything. Never replay a
        // completion request after output or a response-body/network interruption.
        const value = await parseJsonResponse(response, request.signal)
        receivedJson = true
        jsonEvents = completionEvents(value, true)
        this.rememberRoute('/chat/completions', candidates[attempt]!, candidates)
        break
      } catch (error) {
        if (receivedJson || request.signal?.aborted || attempt === candidates.length - 1 || !OpenAICompatibleAdapter.isFallbackWorthwhile(error)) throw error
        response = undefined
      }
    }
    if (jsonEvents !== undefined) {
      for (const event of jsonEvents) {
        if (request.signal?.aborted) throw new AdapterError("ABORTED", "Provider request was aborted")
        yield event
      }
      return
    }
    if (response === undefined) throw new AdapterError("INVALID_RESPONSE", "Provider returned no completion response")
    let finished = false
    for await (const event of parseSse(response, request.signal)) {
      if (event.data.trim() === "[DONE]") {
        if (!finished) yield { type: "finish", reason: "done" }
        return
      }
      const events = completionEvents(parseEventJson(event.data), false)
      // Reasoning-only chunks are deliberately not transcript text, but a
      // validated provider event still proves the stream has not stalled.
      request.onActivity?.()
      for (const normalized of events) {
        if (request.signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
        if (finished && normalized.type !== "usage") throw new AdapterError("MALFORMED_STREAM", "Provider sent output after completion")
        if (normalized.type === "finish") finished = true
        yield normalized
      }
    }
    if (!finished) throw new AdapterError("MALFORMED_STREAM", "Provider stream ended before completion")
  }
}
