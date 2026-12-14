import { parseJsonResponse, textContent } from './common'
import { AdapterError } from './errors'
import { openAiReasoning, remainingOutputTokens, resolveReasoning, shouldSendTemperature } from './model-options'
import { isRecord, parseEventJson, parseSse } from './sse'
import type { ChatRequest, StreamEvent } from './types'

// Use stateless input items. A gateway never needs access to a stored thread.
export function responsesBody(request: ChatRequest): Record<string, unknown> {
  const input: Record<string, unknown>[] = []
  for (const message of request.messages) {
    if (message.role === 'tool') {
      if (!message.toolCallId) throw new AdapterError('CONFIGURATION_ERROR', 'Missing function call ID')
      input.push({ type: 'function_call_output', call_id: message.toolCallId, output: textContent(message.content) })
      continue
    }
    const content = typeof message.content === 'string' ? message.content : message.content.map(part =>
      part.type === 'text' ? { type: message.role === 'assistant' ? 'output_text' : 'input_text', text: part.text }
        : { type: 'input_image', image_url: 'data:' + part.mediaType + ';base64,' + part.data })
    if (content.length) input.push({ role: message.role, content })
    for (const call of message.toolCalls ?? []) {
      input.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: call.arguments })
    }
  }
  const body: Record<string, unknown> = { model: request.model, input, stream: true, store: false }
  if (request.tools?.length) body.tools = request.tools.map(tool => ({
    type: 'function', name: tool.name, description: tool.description, parameters: tool.inputSchema, strict: false
  }))
  const reasoning = resolveReasoning(request, 'openai')
  const effort = openAiReasoning(request, reasoning).reasoning_effort
  if (effort) body.reasoning = { effort }
  const limit = request.maxTokens ?? (request.contextWindowTokens === undefined ? undefined : remainingOutputTokens(request))
  if (limit !== undefined) body.max_output_tokens = limit
  if (request.temperature !== undefined && shouldSendTemperature(request, reasoning)) body.temperature = request.temperature
  return body
}

function invalid(): never {
  throw new AdapterError('MALFORMED_STREAM', 'Invalid or incomplete Responses payload')
}

export async function* readResponses(response: Response, request: ChatRequest): AsyncGenerator<StreamEvent> {
  // Buffer function calls until success. Never execute an incomplete tool on a failed turn.
  const calls = new Map<string, { name: string; args: string }>()
  const addCall = (item: Record<string, unknown>): void => {
    const { call_id: id, name, arguments: args } = item
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name || typeof args !== 'string') invalid()
    const previous = calls.get(id)
    if (previous && (previous.name !== name || previous.args !== args)) invalid()
    calls.set(id, { name, args })
  }
  let final: unknown
  let streamed = false
  if (/text\/event-stream/iu.test(response.headers.get('content-type') ?? '')) {
    for await (const event of parseSse(response, request.signal)) {
      if (event.data.trim() === '[DONE]') break
      const frame = parseEventJson(event.data)
      if (!isRecord(frame) || typeof frame.type !== 'string') invalid()
      request.onActivity?.()
      if (frame.type === 'response.failed' || frame.type === 'error') throw new AdapterError('HTTP_ERROR', 'Responses request failed')
      if (frame.type === 'response.output_text.delta' || frame.type === 'response.refusal.delta') {
        if (typeof frame.delta !== 'string') invalid()
        if (frame.delta) {
          streamed = true
          yield { type: 'text_delta', text: frame.delta }
        }
      } else if (frame.type === 'response.output_item.done' && isRecord(frame.item) && frame.item.type === 'function_call') {
        addCall(frame.item)
      } else if (frame.type === 'response.completed' || frame.type === 'response.incomplete') {
        final = frame.response
        break
      }
    }
  } else final = await parseJsonResponse(response, request.signal)

  if (request.signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
  if (!isRecord(final) || final.error || !Array.isArray(final.output)) invalid()
  const truncated = final.status === 'incomplete' && isRecord(final.incomplete_details) && final.incomplete_details.reason === 'max_output_tokens'
  if (final.status !== 'completed' && !truncated) invalid()
  const texts: string[] = []
  for (const item of final.output) {
    if (!isRecord(item)) invalid()
    if (item.type === 'function_call') addCall(item)
    if (item.type === 'message' && !streamed) {
      if (!Array.isArray(item.content)) invalid()
      for (const part of item.content) {
        if (!isRecord(part)) invalid()
        const text = part.type === 'refusal' ? part.refusal : part.text
        if (typeof text !== 'string') invalid()
        if (text) texts.push(text)
      }
    }
  }
  if (!streamed && !texts.length && !calls.size && !truncated) invalid()
  for (const text of texts) yield { type:'text_delta', text }
  let index = 0
  if (!truncated) for (const [id, call] of calls) {
    yield { type:'tool_call_delta', index:index++, id, name:call.name, argumentsDelta:call.args }
  }
  if (isRecord(final.usage)) {
    const usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number } = {}
    for (const [source, key] of [['input_tokens','inputTokens'],['output_tokens','outputTokens'],['total_tokens','totalTokens']] as const) {
      const count = final.usage[source]
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) usage[key] = count
    }
    if (Object.keys(usage).length) yield { type:'usage', ...usage }
  }
  yield { type:'finish', reason:truncated ? 'length' : calls.size ? 'tool_calls' : 'stop' }
}
