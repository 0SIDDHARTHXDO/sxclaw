import type { ActionRequest, ActionResult } from './types'

/** Durable metadata only. Never record text typed, arguments, screenshots or model messages here. */
export interface MissionProgress {
  completed: number
  total: number
  step: number
  lastAction: string
  pending: boolean
  verifiedBy: string[]
}

export function milestones(task: string): string[] {
  // Split only explicit ordering, never comma-separated data, URLs or quoted instructions.
  const parts: string[] = []
  let start = 0, quote = ''
  const split = /(?:[,;.]?\s+(?:and\s+then|then|uske\s+baad|aur\s+phir|aur\s+fir|phir)\s+|\r?\n+\s*\d+[.)]\s+)/iy
  for (let i = 0; i < task.length && parts.length < 11; i++) {
    const c = task[i]!
    if (quote) {
      if (c === quote && task[i - 1] !== '\\') quote = ''
      continue
    }
    if (c === '"' || c === '\x60' || (c === "'" && !/\w/.test(task[i - 1] ?? ''))) {
      quote = c
      continue
    }
    split.lastIndex = i
    const separator = split.exec(task)
    if (!separator) continue
    const part = task.slice(start, i).trim()
    if (part && task.slice(split.lastIndex).trim()) {
      parts.push(part)
      start = split.lastIndex
      i = start - 1
    }
  }
  parts.push(task.slice(start).trim())
  return parts
}

const terminal = new Set(['task_complete', 'task_failed', 'need_user'])
const proof = (result: ActionResult) => result.ok && (result.evidenceTier === 'A' || result.evidenceTier === 'B')
const form = /\b(?:fill|populate|bhar[o]?|bharo)\b/i
const compute = /^(?:please )?(?:calculate|compute|sum|average)\b/i
const media = /\b(?:resize|crop|sharpen|rotate|grayscale|trim)\b/i
const diagnosis = /\b(?:diagnose|diagnostics|troubleshoot)\b/i

export class Mission {
  readonly goals: string[]
  readonly receipts: string[]
  readonly summaries: string[] = []
  readonly actions = new Set<string>()
  private verified = ''
  private attemptedMutation = false

  constructor(task: string, restored?: MissionProgress) {
    this.goals = milestones(task)
    if (restored && (restored.total !== this.goals.length || restored.completed !== restored.verifiedBy.length ||
      restored.completed < 0 || restored.completed >= restored.total)) throw Error('Saved steps no longer match this task.')
    this.receipts = restored?.verifiedBy.slice() ?? []
  }

  get current(): string { return this.goals[this.receipts.length] ?? '' }

  instruction(): string {
    if (this.goals.length === 1) return ''
    return 'Ordered request. Complete only the current goal, preserving the original constraints. ' +
      'Call task_complete with evidence for each goal separately. Do not repeat earlier work. ' +
      'Goal ' + (this.receipts.length + 1) + '/' + this.goals.length + ' — ' + this.current
  }

  record(action: ActionRequest, result: ActionResult, mutates: boolean): void {
    if (terminal.has(action.name)) return
    if (mutates || action.name === 'wait' && !result.ok) {
      this.verified = ''
      this.attemptedMutation = mutates
      if (!result.ok) this.actions.clear()
    }
    if (!result.ok) return
    if (action.name !== 'team_work' || ['start', 'resume'].includes(String(action.arguments.operation)))
      this.actions.add(action.name)
    if (proof(result)) {
      // Merely making a window active cannot prove that a file or field changed.
      const onlyWindow = action.expectedState.predicates.length > 0 &&
        action.expectedState.predicates.every(p => ['window_exists', 'window_title', 'focus_is'].includes(p.kind))
      if (this.attemptedMutation && onlyWindow && !mutates) return
      this.verified = action.name + ' (' + result.evidenceTier + ')'
    }
  }

  missing(): string | null {
    const has = (...names: string[]) => names.some(n => this.actions.has(n))
    if (/^(?:please )?wait\b/i.test(this.current) && !has('wait'))
      return 'The requested wait has not completed. Check the current time and requested condition.'
    if (compute.test(this.current) && !has('calculate', 'sheet_formula'))
      return 'Verify the requested computation using calculate or a spreadsheet formula.'
    if (form.test(this.current) && !has('fill_field', 'type', 'key', 'element_click', 'left_click'))
      return 'No form interaction was recorded. Locate the field or ask for help.'
    if (media.test(this.current) && !has('team_work','media_edit','media_convert','gimp_script','adobe_run_script','left_click','element_click','key'))
      return 'No editing action was observed. Verify a new output before reporting completion.'
    if (diagnosis.test(this.current) && !has('desktop_diagnostics', 'workspace_survey','project_run','read_text','research_capture'))
      return 'Collect a diagnostic or inspect the failing application first.'
    if (!this.verified) return 'Collect fresh Tier A or B evidence for this step. Inspect the result before retrying any action.'
    return null
  }

  finish(summary: string, playback: boolean): void {
    this.receipts.push(playback ? 'player (B)' : this.verified)
    this.summaries.push(summary)
    this.verified = ''
    this.actions.clear()
    this.attemptedMutation = false
  }

  snapshot(step: number, action: string, pending: boolean): MissionProgress {
    return { completed: this.receipts.length, total: this.goals.length, step, lastAction: action, pending,
      verifiedBy: this.receipts.slice() }
  }
}
