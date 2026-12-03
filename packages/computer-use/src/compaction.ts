/**
 * Context compaction (Phase 12). Bounds the orchestrator's message history:
 * keeps the system prompt, the first user turn (the task), and the most
 * recent turns; older tool-result text is summarized to one line each.
 * Images are already pruned by pruneImages — this handles the text side.
 */

export interface CompactableMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool'
  readonly text: string
}

export interface CompactionResult {
  readonly messages: CompactableMessage[]
  readonly droppedTurns: number
  readonly savedChars: number
}

const SUMMARY_PREFIX = '(earlier step summarized) '

export function compactMessages(messages: readonly CompactableMessage[], keepRecentTurns = 8): CompactionResult {
  if (messages.length <= keepRecentTurns + 2) {
    return { messages: [...messages], droppedTurns: 0, savedChars: 0 }
  }
  const systemCount = messages[0]?.role === 'system' ? 1 : 0
  const first = systemCount === 1 ? messages[1] : messages[0]
  const protectedCount = systemCount + (first !== undefined && first.role === 'user' ? 1 : 0)

  const head = messages.slice(0, protectedCount)
  const tailStart = Math.max(protectedCount, messages.length - keepRecentTurns)
  const middle = messages.slice(protectedCount, tailStart)
  const tail = messages.slice(tailStart)

  const before = messages.reduce((sum, message) => sum + message.text.length, 0)
  const compactedMiddle: CompactableMessage[] = middle.map((message) => {
    if (message.role !== 'tool') return message
    if (message.text.length <= 160) return message
    const firstLine = message.text.split('\n')[0] ?? ''
    return { role: 'tool', text: `${SUMMARY_PREFIX}${firstLine.slice(0, 140)}` }
  })

  const after = [...head, ...compactedMiddle, ...tail].reduce((sum, message) => sum + message.text.length, 0)
  return {
    messages: [...head, ...compactedMiddle, ...tail],
    droppedTurns: middle.filter((message) => message.role !== 'tool' || message.text.length > 160).length,
    savedChars: Math.max(0, before - after)
  }
}
