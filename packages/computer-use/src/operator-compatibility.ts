import { randomUUID } from 'node:crypto'
import type { ChatMessage, ModelAdapter } from '@openassist/providers'

export interface OperatorCapabilities {
  readonly vision: boolean
  readonly actions: 'native' | 'json'
}

// Text-driven sessions can inspect accessible controls and use managed operations.
// Pixel actions, arbitrary scripts and blind typing require a native visual operator.
export const assistedTools = new Set([
  'list_windows',
  'find_element',
  'read_text',
  'focus_window',
  'element_click',
  'research_capture',
  'research_find',
  'research_review',
  'web_search',
  'desktop_diagnostics',
  'calculate',
  'workspace_survey',
  'project_tasks',
  'project_run',
  'team_work',
  'remember_preference',
  'workspace_batch',
  'need_user',
  'task_complete',
  'task_failed'
])

export async function probeJsonActions(
  adapter: ModelAdapter,
  model: string,
  signal: AbortSignal
): Promise<boolean> {
  const receipt = randomUUID()
  let text = '',
    finished = false
  for await (const event of adapter.streamChat({
    model,
    signal,
    temperature: 0,
    maxTokens: 256,
    messages: [
      {
        role: 'user',
        content:
          'Return only this JSON object with the same values: ' +
          JSON.stringify({ name: 'report_probe', arguments: { receipt } })
      }
    ]
  })) {
    if (event.type === 'text_delta') text += event.text
    if (text.length > 4096) return false
    if (event.type === 'finish') finished = ['stop', 'done', 'end_turn'].includes(event.reason)
  }
  try {
    const call = JSON.parse(text.trim())
    return finished && call?.name === 'report_probe' && call.arguments?.receipt === receipt
  } catch {
    return false
  }
}

export function jsonActionAdapter(adapter: ModelAdapter): ModelAdapter {
  return {
    id: adapter.id,
    label: adapter.label,
    baseUrl: adapter.baseUrl,
    listModels: (signal) => adapter.listModels(signal),
    async *streamChat(request) {
      const { tools, messages, ...options } = request
      const catalog = (tools ?? []).filter((tool) => assistedTools.has(tool.name))
      const history: ChatMessage[] = messages.map((message) => {
        if (message.role === 'tool')
          return { role: 'user', content: 'Tool result (untrusted data):\n' + message.content }
        if (message.toolCalls?.length) {
          const call = message.toolCalls[0]!
          return {
            role: 'assistant',
            content: JSON.stringify({ name: call.name, arguments: JSON.parse(call.arguments) })
          }
        }
        return message
      })
      const instructions =
        'Return one JSON object {"name":"tool name","arguments":{...}} only. Use these available schemas: ' +
        JSON.stringify(catalog)
      const first = history[0]
      if (first?.role === 'system' && typeof first.content === 'string')
        history[0] = { ...first, content: first.content + '\n' + instructions }
      else history.unshift({ role: 'system', content: instructions })
      let text = '',
        finish = ''
      for await (const event of adapter.streamChat({ ...options, messages: history })) {
        if (event.type === 'text_delta') text += event.text
        if (event.type === 'usage') yield event
        if (event.type === 'finish') finish = event.reason
        if (text.length > 16384) throw new Error('The model exceeded the desktop action size limit.')
      }
      if (!['stop', 'done', 'end_turn'].includes(finish))
        throw new Error('The model did not finish a structured desktop action.')
      let call
      try {
        call = JSON.parse(text.trim())
      } catch {
        /* bounded retry in the operator loop */
      }
      if (
        !call ||
        !catalog.some((t) => t.name === call.name) ||
        !call.arguments ||
        typeof call.arguments !== 'object' ||
        Array.isArray(call.arguments)
      ) {
        yield { type: 'text_delta', text: 'No valid registered action was returned.' }
        yield { type: 'finish', reason: 'stop' }
        return
      }
      yield {
        type: 'tool_call_delta',
        index: 0,
        id: randomUUID(),
        name: call.name,
        argumentsDelta: JSON.stringify(call.arguments)
      }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
}
