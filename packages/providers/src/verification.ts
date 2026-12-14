import { AdapterError } from './errors'
import type { ChatRequest, ModelAdapter, ToolDefinition } from './types'

export type VerifiedCapability = 'generation' | 'streaming' | 'tools' | 'vision'

export interface GenerationVerification {
  readonly modelId: string
  readonly verifiedAt: number
  readonly checks?: { tools: string; vision: string }
  readonly latencyMs: number
  readonly capabilities: readonly VerifiedCapability[]
}

/** A no-op tool the tool-support probe offers; nothing about it has side effects. */
const TOOL_PROBE: readonly ToolDefinition[] = [
  {
    name: 'report_probe',
    description: 'Reports that the probe ran. Call this tool.',
    inputSchema: { type: 'object', properties: {}, required: [] }
  }
]

export async function verifyModelGeneration(
  adapter: ModelAdapter,
  modelId: string,
  signal?: AbortSignal,
  now: () => number = () => Date.now(),
  challenge?: { png: string; answer: string }
): Promise<GenerationVerification> {
  const startedAt = now()
  let firstTextMs: number | undefined
  let finishReason: string | null = null
  const baseRequest: ChatRequest = {
    model: modelId,
    messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
    // Includes the model's reasoning budget as well as visible output. An
    // eight-token cap cuts off valid reasoning models before they can say OK.
    maxTokens: 256,
    temperature: 0,
    ...(signal === undefined ? {} : { signal })
  }
  const stream = adapter.streamChat(baseRequest)
  for await (const event of stream) {
    if (event.type === 'text_delta' && event.text.trim().length > 0) firstTextMs ??= Math.max(0, now() - startedAt)
    if (event.type === 'finish') finishReason = event.reason
  }
  if (firstTextMs === undefined || finishReason === null || finishReason === 'eof') {
    throw new AdapterError('INVALID_RESPONSE', 'The selected model did not complete a text generation check')
  }

  // Tool support is PROBED, never assumed: one bounded call offering a no-op tool.
  // A provider that rejects tools simply does not advertise the capability — the
  // generation verification above still stands, so the model stays usable for chat.
  let tools = false
  let toolsStatus = 'Not demonstrated'
  try {
    const probeStream = adapter.streamChat({
      model: modelId,
      messages: [{ role: 'user', content: 'Call the report_probe tool.' }],
      tools: TOOL_PROBE,
      maxTokens: 256,
      temperature: 0,
      ...(signal === undefined ? {} : { signal })
    })
    const calls = new Map<number, { id?: string; name?: string; arguments: string }>()
    let probeFinished = false
    for await (const event of probeStream) {
      if (probeFinished && event.type !== 'usage') throw new AdapterError('MALFORMED_STREAM', 'Provider sent output after completion')
      if (event.type === 'tool_call_delta') {
        if (!Number.isSafeInteger(event.index) || event.index < 0) throw new AdapterError('MALFORMED_STREAM', 'Provider sent invalid tool identity')
        const call = calls.get(event.index) ?? { arguments: '' }
        if (event.id !== undefined) {
          if (!event.id || (call.id !== undefined && call.id !== event.id) || [...calls.entries()].some(([index, other]) => index !== event.index && other.id === event.id)) throw new AdapterError('MALFORMED_STREAM', 'Provider sent invalid tool identity')
          call.id = event.id
        }
        if (event.name !== undefined) {
          if (call.name !== undefined && call.name !== event.name) throw new AdapterError('MALFORMED_STREAM', 'Provider sent invalid tool identity')
          call.name = event.name
        }
        call.arguments += event.argumentsDelta ?? ''
        calls.set(event.index, call)
      }
      if (event.type === 'finish') probeFinished = ['tool_calls', 'tool_use', 'stop', 'done'].includes(event.reason)
    }
    tools = probeFinished && calls.size > 0 && [...calls.values()].every((call) => {
      if (!call.id || call.name !== 'report_probe') return false
      try {
        const args: unknown = JSON.parse(call.arguments)
        return args !== null && typeof args === 'object' && !Array.isArray(args)
      } catch { return false }
    })
  } catch (error) {
    if (signal?.aborted || (error instanceof AdapterError && error.code === 'ABORTED')) throw new AdapterError('ABORTED', 'Provider request was aborted')
    toolsStatus = error instanceof AdapterError ? error.code : 'Request failed'
    // Tools unsupported or the probe errored: capability omitted, honestly.
  }

  const capabilities: VerifiedCapability[] = ['generation', 'streaming']
  if (tools) capabilities.push('tools')
  let vision = 'Not demonstrated'
  if (challenge) {
    try {
      let answer = ''
      let finished = false
      for await (const event of adapter.streamChat({
        ...baseRequest, messages: [{role:'user', content:[
          {type:'text', text:'Read the four digits shown. Reply with only those four digits.'},
          {type:'image', mediaType:'image/png', data:challenge.png}
        ]}]
      })) {
        if (event.type === 'text_delta') answer += event.text
        if (event.type === 'finish') finished = event.reason !== 'eof'
      }
      if (finished && answer.trim() === challenge.answer) {
        vision = 'Verified'
        capabilities.push('vision')
      }
    } catch (error) {
      if (signal?.aborted) throw new AdapterError('ABORTED', 'Model verification timed out')
      vision = error instanceof AdapterError ? error.code : 'Request failed'
    }
  }
  return {
    ...(challenge ? {checks:{tools: tools ? 'Verified' : toolsStatus, vision}} : {}),
    modelId,
    verifiedAt: Date.now(),
    latencyMs: firstTextMs,
    capabilities
  }
}
