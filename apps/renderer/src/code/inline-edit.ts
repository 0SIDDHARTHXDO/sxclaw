/**
 * inline-edit — the pure core of "Inline editing" (PRDIDE FR-CODE-047).
 *
 * A selection in the editor can be handed to the coding agent through one of a
 * fixed set of actions (Explain / Improve / Refactor / Fix / Optimize / Document
 * / Tests / Convert) or a free-form instruction. The two builders here are
 * deterministic and self-contained: given the REAL selection they produce the
 * instruction the agent receives and the `selection` context block that carries
 * the exact selected text. Nothing is invented (RULE A), and every edit action
 * asks for a reviewable PATCH rather than a blind overwrite (RULE C) — the result
 * always lands in the Changes surface for the user to accept.
 */

import type { CodeChatContextBlock } from '@openassist/shared-contracts'

export type InlineEditActionId =
  | 'explain'
  | 'improve'
  | 'refactor'
  | 'fix'
  | 'optimize'
  | 'document'
  | 'tests'
  | 'convert'
  | 'custom'

/** The preset actions offered in the menu, in display order ('custom' is the free-form path). */
export const INLINE_EDIT_PRESETS = [
  'explain',
  'improve',
  'refactor',
  'fix',
  'optimize',
  'document',
  'tests',
  'convert'
] as const

/** A real editor selection: workspace-relative file, 1-based line range, and its exact text. */
export interface InlineEditSelection {
  readonly file: string
  readonly startLine: number
  readonly endLine: number
  readonly text: string
}

const MAX_LABEL = 200
const MAX_CONTENT = 400_000

const ACTION_INSTRUCTION: Record<Exclude<InlineEditActionId, 'custom'>, string> = {
  explain: 'Explain what the selected code does, step by step.',
  improve: 'Improve the readability and quality of the selected code without changing its behaviour.',
  refactor: 'Refactor the selected code for clarity and structure while preserving its behaviour.',
  fix: 'Find and fix any bugs in the selected code.',
  optimize: 'Optimize the selected code for performance without changing its observable behaviour.',
  document: 'Add clear doc comments to the selected code, matching the surrounding style.',
  tests: 'Write focused unit tests for the selected code using the project test framework and conventions.',
  convert: 'Convert the selected code as described.'
}

/** Everything except "explain" produces an edit and must be proposed as a patch. */
export function isEditAction(action: InlineEditActionId): boolean {
  return action !== 'explain'
}

/** A human "file:line" (single line) or "file:start-end" (range) location. */
export function formatSelectionLocation(selection: InlineEditSelection): string {
  return selection.startLine === selection.endLine
    ? `${selection.file}:${selection.startLine}`
    : `${selection.file}:${selection.startLine}-${selection.endLine}`
}

function lineCountOf(selection: InlineEditSelection): number {
  return selection.endLine - selection.startLine + 1
}

/**
 * The exact instruction sent to the coding agent. It states the action, appends
 * any free-form note, names the real location, and — for edit actions — demands a
 * reviewable patch instead of a direct write (RULE C). "explain" asks only for an
 * explanation; "custom" carries the user's own instruction and, defensively,
 * still steers any code changes into the Changes surface.
 */
export function buildInlineEditInstruction(
  action: InlineEditActionId,
  selection: InlineEditSelection,
  freeform = ''
): string {
  const lines = lineCountOf(selection)
  const lineWord = lines === 1 ? 'line' : 'lines'
  const extra = freeform.trim()

  const head =
    action === 'custom'
      ? extra.length > 0
        ? extra
        : 'Work with the selected code as described.'
      : ACTION_INSTRUCTION[action] + (extra.length > 0 ? ` ${extra}` : '')

  const parts = [
    head,
    '',
    `The selection is ${formatSelectionLocation(selection)} (${lines} ${lineWord}); its exact text is attached as a selection context block.`
  ]

  if (action === 'custom') {
    parts.push(
      '',
      'If your answer includes code changes, propose them as a patch I can review in the Changes surface rather than editing the file directly.'
    )
  } else if (isEditAction(action)) {
    parts.push('', 'Propose the change as a patch I can review in the Changes surface; do not edit the file directly.')
  }
  return parts.join('\n')
}

/**
 * The `selection` context block that pins the model to the real selected text.
 * The label is a short chip ("selection file:3-9 (7 lines)"); the content is the
 * exact text. Both are clamped to the contract's limits so an enormous selection
 * still sends instead of failing schema validation.
 */
export function buildSelectionContextBlock(selection: InlineEditSelection): CodeChatContextBlock {
  const lines = lineCountOf(selection)
  const lineWord = lines === 1 ? 'line' : 'lines'
  const rawLabel = `selection ${formatSelectionLocation(selection)} (${lines} ${lineWord})`
  const label = rawLabel.length > MAX_LABEL ? `${rawLabel.slice(0, MAX_LABEL - 1)}…` : rawLabel
  const content = selection.text.length > MAX_CONTENT ? selection.text.slice(0, MAX_CONTENT) : selection.text
  return { type: 'selection', label, content }
}
