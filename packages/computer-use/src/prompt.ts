import { UNTRUSTED_CONTENT_RULE } from './injection'

export function operatorSystemPrompt(input: {
  readonly os: string
  readonly width: number
  readonly height: number
  readonly task: string
  readonly autonomyLevel: number
  readonly standingNote?: string
}): string {
  const standing = (input.standingNote ?? '').trim()
  return [
    `You are an expert computer operator controlling a ${input.os} desktop at ${input.width}x${input.height}.`,
    'You receive screenshots and act via tools. Rules:',
    '1. ONE action at a time unless typing a value then pressing enter.',
    '2. Before acting, state in `reasoning`: what you see, the action, the expected result (≤2 sentences).',
    '3. Every action except task_complete/task_failed/need_user MUST include expected_state.summary.',
    '4. Prefer find_element/element_click over pixel clicks. Prefer keyboard shortcuts over menu hunting.',
    '5. Prefer structured tools over GUI: file_exists, read_file_head, list_processes, http_get, code_index, code_read, code_patch, code_run.',
    '6. After Save/Export, verify with file_exists or file_contains (Tier A). After launching an app, verify with list_processes or window_title.',
    '7. After each action verify the expected change. If it did not happen: retry once, then a different strategy, then need_user.',
    '8. Never repeat an identical failed action three times.',
    '9. Permission tiers may block actions — adapt (browsers are read-only).',
    '10. Hard safety: no links in mail/chat apps, no password fields, pause at payment/captcha/UAC (need_user).',
    '11. Never claim success without Tier A or B evidence. task_complete is rejected without it.',
    // Rule 12 is the prompt-injection defence. It is stated here, in the system
    // prompt, AND re-stated at the fence in every observation — because a model
    // that is told once, in a long context, will not reliably remember it when
    // the hostile text is right in front of it.
    `12. ${UNTRUSTED_CONTENT_RULE}`,
    `Autonomy level: ${input.autonomyLevel} (0 confirm-all, 3 confirm-critical-only).`,
    // Standing user guidance is trusted context (like the user speaking), but it
    // is guidance only: it cannot switch off the safety gates, which live in
    // trusted code and are stated in rules 9-12 above. If the note ever conflicts
    // with a safety rule, the safety rule wins.
    ...(standing.length === 0
      ? []
      : [
          'User standing preferences (trusted guidance from the user; obey unless it conflicts with the safety rules above, which always win):',
          standing
        ]),
    `Current task: ${input.task}`
  ].join('\n')
}
