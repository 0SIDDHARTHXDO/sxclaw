import { expectedStateSchema } from './operator-tools'
import { randomUUID } from 'node:crypto'
import type { ChatMessage, ModelAdapter, ToolDefinition } from '@openassist/providers'

export interface OperatorCapabilities {
  readonly vision: boolean
  readonly actions: 'native' | 'json'
}

// Text-driven sessions can inspect accessible controls and use managed operations.
// Pixel actions, arbitrary scripts and blind typing require a native visual operator.
export const assistedTools = new Set([
  'list_windows',
  'wait',
  'open_application',
  'browser_page',
  'youtube_search',
  'find_element',
  'read_text',
  'focus_window',
  'fill_field', 'element_click',
  'research_capture',
  'research_find',
  'goal_results',
  'research_review',
  'web_search',
  'desktop_diagnostics',
  'power_plan',
  'calculate',
  'workspace_survey',
  'project_tasks',
  'project_run',
  'team_work',
  'remember_preference',
  'compare_exports',
  'audit_batch',
  'workspace_batch',
  'need_user',
  'task_complete',
  'task_failed'
])

export const assistedPredicates = new Set(['window_title', 'window_exists', 'focus_is', 'element_exists', 'element_enabled'])

// Give native and JSON clients the same contract the dispatch gate enforces.
export function assistedSchema(tool: ToolDefinition): ToolDefinition {
  const properties = tool.inputSchema.properties as Record<string, unknown> | undefined
  if (!properties?.expected_state) return tool
  const state = structuredClone(expectedStateSchema)
  const kinds = [...assistedPredicates]
  Object.assign(state.properties.predicates.items.properties.kind, { description: kinds.join(' | '), enum: kinds })
  return {
    ...tool,
    inputSchema: { ...tool.inputSchema, properties: { ...properties, expected_state: state } }
  }
}

function parseJsonReply(text: string) {
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(trimmed)
  return JSON.parse(fenced?.[1] ?? trimmed)
}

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
    const call = parseJsonReply(text)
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
        call = parseJsonReply(text)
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
