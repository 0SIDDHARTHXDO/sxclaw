import type { ChatMessage } from '@openassist/providers'
import { fenceUntrusted } from './injection'

function size(message: ChatMessage): number {
  const text =
    typeof message.content === 'string'
      ? message.content.length
      : message.content.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 0), 0)
  return text + 64 + (message.toolCalls ?? []).reduce((n, call) => n + call.arguments.length, 0)
}

interface HistoryState {
  readonly task: string
  readonly contextWindowTokens?: number | undefined
  readonly receipts: readonly string[]
  readonly summaries: readonly string[]
  readonly corrections: readonly string[]
}

// Build a bounded *request* without rewriting the live history. Keep whole
// assistant/tool groups. Never move screen content to a privileged role.
export function planningHistory(messages: ChatMessage[], state: HistoryState) {
  if (messages.length < 10) return messages
  // After a verified handoff we can retrieve finished goals via goal_results.
  // Avoid resending full screens, stale controls and intermediate outputs indefinitely.
  const budget = Math.min(state.receipts.length ? 32000 : 96000,
    Math.max(12000, (state.contextWindowTokens ?? 64000) * 1.25))
  let used = 0,
    first = messages.length
  for (let i = messages.length - 1; i > 0; i--) {
    const item = messages[i]!
    used += size(item)
    // Recent screenshots may come in consecutive user messages. Always
    // retain the latest observation and at least two exchanges.
    if (used > budget && messages.length - i > 7) break
    if (item.role === 'user') first = i
  }
  if (first <= 1 || first >= messages.length) return messages

  const counts = new Map<string, number>()
  for (let i = 1; i < first; i++) {
    for (const call of messages[i]!.toolCalls ?? []) {
      if (/^[a-z_]{1,64}$/.test(call.name)) counts.set(call.name, (counts.get(call.name) ?? 0) + 1)
    }
  }
  const recentOutcomes = state.summaries.slice(-6).map((s) => s.slice(0, 600))
  const context = [
    'Task: ' + state.task,
    'Earlier observations were compressed. Keep the original scope. Check current state before acting. Never repeat a submission, transfer, or write just because older messages were shortened.',
    'Earlier attempts (not proof): ' + [...counts].map(([key, n]) => key + ' × ' + n).join(', '),
    'Verified goals: ' + (state.receipts.join(', ') || 'none'),
    'Review earlier captured pages with research_review and saved team jobs with team_work list.',
    ...(recentOutcomes.length ? [fenceUntrusted(JSON.stringify(recentOutcomes), 'earlier result summaries')] : []),
    ...state.corrections.map((text) => 'Mid-task guidance from the user: ' + text)
  ].join('\n')
  const selected = messages.slice(first)
  const leading = selected[0]!
  // Prefix the first observation so providers requiring strict role alternation
  // don't receive an additional consecutive user message.
  const content =
    typeof leading.content === 'string'
      ? context + '\n' + leading.content
      : [{ type: 'text' as const, text: context + '\n' }, ...leading.content]
  selected[0] = { ...leading, content }
  return [messages[0]!, ...selected]
}
