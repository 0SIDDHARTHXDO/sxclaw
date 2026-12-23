import { createHash } from 'node:crypto'
import type { FailureClass } from './recovery'
import type { ActionRequest, ActionResult, WindowInfo } from './types'

// A changed element ID, a fresh model rationale or Enter instead of a click
// must not turn a possibly delivered submission into a safe retry. These keys
// live for one run only and never contain raw typed text or window titles.
const commitKeys = /^(?:(?:ctrl|alt|shift)\+)*(?:enter|space|delete|s|v)$/iu
const outputTools = new Set([
  'sheet_write',
  'sheet_chart',
  'deck_build',
  'media_edit',
  'media_convert',
  'after_effects_edit',
  'after_effects_render',
  'download_file',
  'workspace_batch',
  'project_run',
  'team_work',
  'power_plan',
  'adobe_run_script',
  'blender_script',
  'gimp_script'
])

export function effectKey(action: ActionRequest, active: WindowInfo | null): string | null {
  const { name, arguments: args } = action
  const windowKey = active && active.pid + '/' + active.hwnd
  if (
    windowKey &&
    (name === 'element_click' ||
      name === 'left_click' ||
      (name === 'key' && commitKeys.test(String(args.combo).trim())))
  )
    return 'activate/' + windowKey
  if (windowKey && (name === 'type' || name === 'fill_field')) {
    return 'input/' + windowKey + '/' + digest(String(args.text).slice(0, 5000))
  }
  if (name === 'open_application') return 'launch/' + digest(String(args.name_or_path).trim().toLowerCase())
  if (!outputTools.has(name) || (name === 'team_work' && args.operation === 'list')) return null
  const destination = args.output_path ?? args.save_as ?? args.path ?? args.task_id
  if (typeof destination === 'string' && destination)
    return 'output/' + digest(destination.replaceAll('\\', '/').toLowerCase())
  return name
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('base64url')
}

/** A local gate independent of model memory, context compaction and prompting. */
export class OutcomeJournal {
  readonly #uncertain = new Map<string, string>()

  review(key: string | null, action: string): string | null {
    const previous = key && this.#uncertain.get(key)
    return previous
      ? 'An earlier ' +
          previous +
          ' may already have taken effect. Check the destination before approving ' +
          action +
          ' again. Only continue if repeating the action is safe.'
      : null
  }

  record(key: string | null, result: ActionResult): void {
    if (!key) return
    if (result.ok && (result.evidenceTier === 'A' || result.evidenceTier === 'B')) this.#uncertain.delete(key)
    else this.#uncertain.set(key, result.name)
  }
}

export function recoveryAdvice(failure: FailureClass, uncertain: boolean): string {
  if (uncertain)
    return 'The action may already have taken effect. Inspect the destination for the result first. Never retry by switching input methods. If the result is unclear, ask the user.'
  switch (failure) {
    case 'element_missing':
    case 'grounding_conflict':
      return 'Read the latest visible labels, wait for the control to be enabled and locate it again. Discard old IDs and coordinates.'
    case 'wrong_window':
      return 'Check the available windows and the approved target ID. Verify focus before input. Ask the user to choose if two windows could match.'
    case 'modal':
      return 'Inspect the dialog. Ask which option to choose before accepting or dismissing it.'
    case 'timeout':
    case 'no_change':
      return 'Inspect the actual result. If loading is visible, use a bounded wait for a specific change. Otherwise use another source of evidence.'
    default:
      return 'Check the unmet condition. Pick a different supported approach or ask one concrete question.'
  }
}

/**
 * Detect short repeated runs of equivalent observations, including AAA and
 * ABCABCABC. A repeated successful probe is not necessarily new information.
 * Compare results and the active window, not a frame timestamp or a model ID.
 */
export class ObservationWatch {
  readonly #tail: string[] = []
  #warning = false

  reset(): void {
    this.#tail.length = 0
    this.#warning = false
  }

  record(signature: string, result: ActionResult): 'adapt' | 'stalled' | null {
    const { focused, diff } = result.observation
    if (
      !result.ok ||
      result.name === 'wait' ||
      (result.name === 'screenshot' && (diff?.changedPercent ?? 0) > 0)
    ) {
      this.reset()
      return null
    }
    // Accessibility handles are temporary even when the same label was returned.
    const note = result.name === 'find_element' ? result.note.replace(/\[\d+\]/gu, '[]') : result.note
    this.#tail.push(digest(JSON.stringify([signature, focused?.hwnd, focused?.pid, focused?.title, note])))
    if (this.#tail.length > 12) this.#tail.shift()
    const n = this.#tail.length
    for (let period = 1; period <= 4 && period * 3 <= n; period++) {
      if (!this.#tail.slice(-2 * period).every((item, i) => item === this.#tail[n - 3 * period + i])) continue
      if (this.#warning) return 'stalled'
      this.#warning = true
      return 'adapt'
    }
    this.#warning = false
    return null
  }
}
