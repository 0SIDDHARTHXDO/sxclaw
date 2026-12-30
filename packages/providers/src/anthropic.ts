import { anthropicReasoning, remainingOutputTokens } from './model-options'
import { AdapterError } from './errors'
import { parseJsonResponse, declaredReasoningCapabilities, systemText, textContent, trimBaseUrl } from './common'
import { createDependencies, fetchCatalogJson, fetchWithRetry } from './retry'
import { isRecord, optionalNumber, parseEventJson, parseSse } from './sse'
import type { AdapterDependencies, ChatMessage, ChatRequest, ModelAdapter, ModelMetadata, StreamEvent, ToolDefinition } from './types'

export interface AnthropicConfig extends AdapterDependencies {
  apiKey: string
  baseUrl?: string
  label?: string
  anthropicVersion?: string
}

function mapMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === 'tool') return {
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: message.toolCallId, content: textContent(message.content) }]
  }
  const content: unknown[] = typeof message.content === 'string'
    ? [{ type: 'text', text: message.content }]
    : message.content.map((part) => part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'image', source: { type: 'base64', media_type: part.mediaType, data: part.data } })
  if (message.toolCalls) content.push(...message.toolCalls.map((call) => ({
    type: 'tool_use', id: call.id, name: call.name, input: parseToolArguments(call.arguments)
  })))
  return { role: message.role, content }
}

function parseToolArguments(value: string): unknown {
  try { return JSON.parse(value) } catch { return {} }
}

function mapTool(tool: ToolDefinition): Record<string, unknown> {
  return { name: tool.name, ...(tool.description ? { description: tool.description } : {}), input_schema: tool.inputSchema }
}

export class AnthropicAdapter implements ModelAdapter {
  readonly id = 'anthropic'
  readonly label: string
  readonly baseUrl: string
  private readonly apiKey: string
  private readonly version: string
  private readonly dependencies: ReturnType<typeof createDependencies>

  constructor(config: AnthropicConfig) {
    if (!config.apiKey) throw new AdapterError('CONFIGURATION_ERROR', 'Anthropic API key is required')
    this.apiKey = config.apiKey
    this.label = config.label ?? 'Anthropic'
    this.baseUrl = trimBaseUrl(config.baseUrl ?? 'https://api.anthropic.com/v1')
    this.version = config.anthropicVersion ?? '2023-06-01'
    this.dependencies = createDependencies(config)
  }

  private headers(): Record<string, string> {
    return { Accept: 'application/json', 'anthropic-version': this.version, 'x-api-key': this.apiKey }
  }

  async listModels(signal?: AbortSignal): Promise<ModelMetadata[]> {
    const init: RequestInit = { headers: this.headers() }
    if (signal) init.signal = signal
    const value = await fetchCatalogJson(`${this.baseUrl}/models`, init, this.dependencies)
    if (!isRecord(value) || !Array.isArray(value.data)) throw new AdapterError('INVALID_RESPONSE', 'Anthropic returned an invalid model list')
    return value.data.map((item) => {
      if (!isRecord(item) || typeof item.id !== 'string') throw new AdapterError('INVALID_RESPONSE', 'Anthropic returned an invalid model entry')
      return { id: item.id, name: typeof item.display_name === 'string' ? item.display_name : item.id, ...declaredReasoningCapabilities(item) }
    })
  }

  async *streamChat(request: ChatRequest): AsyncGenerator<StreamEvent> {
    const maxTokens = request.maxTokens ?? Math.min(4096, remainingOutputTokens(request))
    const thinking = anthropicReasoning(request, maxTokens)
    const body: Record<string, unknown> = {
      ...thinking,
      model: request.model,
      messages: request.messages.filter((message) => message.role !== 'system').map(mapMessage),
      max_tokens: maxTokens,
      stream: true
    }
    const system = systemText(request.messages)
    if (system) body.system = system
    if (request.tools?.length) body.tools = request.tools.map(mapTool)
    // Native thinking requires default sampling; never combine it with custom temperature.
    if (request.temperature !== undefined && request.reasoning?.mode !== 'budget' && request.reasoning?.mode !== 'adaptive') body.temperature = request.temperature

    const init: RequestInit = {
      method: 'POST', headers: { ...this.headers(), Accept: 'text/event-stream, application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }
    if (request.signal) init.signal = request.signal
    const response = await fetchWithRetry(`${this.baseUrl}/messages`, init, this.dependencies, request.preferBackup || request.callerHandlesRetries ? 0 : 2, request.onRepairWait)
    if (/application\/json/iu.test(response.headers.get('content-type') ?? '')) {
      const message = await parseJsonResponse(response, request.signal)
      if (!isRecord(message) || message.type !== 'message' || !Array.isArray(message.content) ||
          typeof message.stop_reason !== 'string') throw new AdapterError('INVALID_RESPONSE', 'Invalid Messages completion')
      const events: StreamEvent[] = []
      for (const [index, part] of message.content.entries()) {
        if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
          events.push({ type:'text_delta', text:part.text })
        } else if (isRecord(part) && part.type === 'tool_use' && typeof part.id === 'string' &&
                   typeof part.name === 'string' && isRecord(part.input)) {
          if (message.stop_reason === 'tool_use') events.push({ type:'tool_call_delta', index, id:part.id,
            name:part.name, argumentsDelta:JSON.stringify(part.input) })
        } else if (!isRecord(part) || !['thinking','redacted_thinking'].includes(String(part.type))) {
          throw new AdapterError('INVALID_RESPONSE', 'Unsupported Messages block')
        }
      }
      if (isRecord(message.usage)) {
        const inputTokens = optionalNumber(message.usage.input_tokens)
        const outputTokens = optionalNumber(message.usage.output_tokens)
        if (inputTokens !== undefined && outputTokens !== undefined) events.push({ type:'usage', inputTokens, outputTokens })
      }
      for (const event of events) {
        if (request.signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
        yield event
      }
      yield { type:'finish', reason:message.stop_reason }
      return
    }
    let finished = false
    const toolBlocks = new Map<number, { input: Record<string, unknown>; streamed: boolean }>()
    for await (const event of parseSse(response, request.signal)) {
      const value = parseEventJson(event.data)
      if (!isRecord(value) || typeof value.type !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid stream event')
      request.onActivity?.()
      if (value.type === 'ping') continue
      if (value.type === 'error') throw new AdapterError('HTTP_ERROR', 'Anthropic stream reported an error')
      if (finished && value.type !== 'message_stop' && value.type !== 'message_delta') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent output after completion')
      if (value.type === 'message_start') {
        if (!isRecord(value.message) || (value.message.usage != null && !isRecord(value.message.usage))) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid message start')
        const usage = isRecord(value.message.usage) ? value.message.usage : undefined
        const inputTokens = optionalNumber(usage?.input_tokens)
        if (inputTokens !== undefined) yield { type: 'usage', inputTokens }
      } else if (value.type === 'content_block_start') {
        if (typeof value.index !== 'number' || !Number.isSafeInteger(value.index) || value.index < 0 || !isRecord(value.content_block)) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid content block')
        if (toolBlocks.has(value.index)) throw new AdapterError('MALFORMED_STREAM', 'Anthropic repeated a tool block')
        if (value.content_block.type === 'tool_use') {
          if (typeof value.content_block.id !== 'string' || typeof value.content_block.name !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid tool block')
          const initial = value.content_block.input
          if (initial !== undefined && !isRecord(initial)) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent invalid tool arguments')
          toolBlocks.set(value.index, { input: initial ?? {}, streamed: false })
          yield { type: 'tool_call_delta', index: value.index, id: value.content_block.id, name: value.content_block.name }
        } else if (value.content_block.type === 'text') {
          if (typeof value.content_block.text !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent invalid initial text')
          if (value.content_block.text) yield { type: 'text_delta', text: value.content_block.text }
        } else if (!['thinking', 'redacted_thinking'].includes(String(value.content_block.type))) {
          throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an unknown content block')
        }
      } else if (value.type === 'content_block_delta') {
        if (typeof value.index !== 'number' || !isRecord(value.delta) || typeof value.delta.type !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid content delta')
        if (value.delta.type === 'text_delta') {
          if (typeof value.delta.text !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent invalid text data')
          yield { type: 'text_delta', text: value.delta.text }
        } else if (value.delta.type === 'input_json_delta') {
          if (typeof value.delta.partial_json !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent invalid tool data')
          const block = toolBlocks.get(value.index)
          if (block === undefined || Object.keys(block.input).length > 0) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an unexpected tool delta')
          block.streamed = true
          yield { type: 'tool_call_delta', index: value.index, argumentsDelta: value.delta.partial_json }
        } else if (!['thinking_delta', 'signature_delta', 'citations_delta'].includes(value.delta.type)) {
          throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an unknown content delta')
        }
      } else if (value.type === 'content_block_stop') {
        if (typeof value.index !== 'number') throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid block stop')
        const block = toolBlocks.get(value.index)
        if (block !== undefined && !block.streamed) yield { type: 'tool_call_delta', index: value.index, argumentsDelta: JSON.stringify(block.input) }
        toolBlocks.delete(value.index)
      } else if (value.type === 'message_delta') {
        if (!isRecord(value.delta) || (value.usage != null && !isRecord(value.usage))) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid message delta')
        const usage = isRecord(value.usage) ? value.usage : undefined
        const outputTokens = optionalNumber(usage?.output_tokens)
        if (outputTokens !== undefined) yield { type: 'usage', outputTokens }
        const reason = isRecord(value.delta) ? value.delta.stop_reason : undefined
        if (reason !== null && reason !== undefined) {
          if (typeof reason !== 'string' || finished) throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an invalid finish reason')
          finished = true
          yield { type: 'finish', reason }
        }
      } else if (value.type === 'message_stop') {
        if (!finished) yield { type: 'finish', reason: 'stop' }
        return
      } else {
        throw new AdapterError('MALFORMED_STREAM', 'Anthropic sent an unknown stream event')
      }
    }
    if (!finished) throw new AdapterError('MALFORMED_STREAM', 'Provider stream ended before completion')
  }
}
