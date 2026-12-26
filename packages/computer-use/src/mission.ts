import { operatorGoals as milestones } from "@openassist/shared-contracts"
export { milestones }
import { numericReport } from './calculation'
import { batchKind } from './batch-intent'
import { fenceUntrusted } from './injection'
import type { DiagnosticTopic } from './desktop-diagnostics'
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

const terminal = new Set(['task_complete', 'task_failed', 'need_user'])
const proof = (result: ActionResult) =>
  result.ok && (result.evidenceTier === 'A' || result.evidenceTier === 'B')
const form = /\b(?:fill|populate|bhar[o]?|bharo)\b/i
const dispatchRequest = /^(?:\d+[.)]\s*)?(?:please )?(?:use (?:my |the )?(?:browser|chrome|edge|gmail|outlook|whatsapp) to )?(?:send (?:the |this |my |a |an )?(?:(?:gmail|whatsapp|outlook) )?(?:e-?mail|message|reply)|submit (?:the |this |my |a )?(?:form|application))\b/i
const dispatchUncertain = /\b(?:not (?:sent|delivered|submitted|confirmed|verified)|never sent|unconfirmed|unverified|unable to confirm|couldn['’]t (?:send|submit|confirm)|didn['’]t (?:send|submit)|nahi bheja|nhi bheja)\b/i
const compute = /^(?:\d+[.)]\s*)?(?:please )?(?:calculate|compute|sum|average)\b/i
const exportComparison = /^(?:please )?compare (?:the |my )?(?:two |both )?(?:csv|tsv)(?: or tsv)? (?:exports|files)\b/i
const media = /\b(?:resize|crop|sharpen|rotate|grayscale|trim)\b/i
const diagnosis = /\b(?:diagnose|diagnostics|troubleshoot)\b/i
const repair = /\b(?:fix|repair|resolve|speed up|optimi[sz]e|thik|theek|sahi kar\w*)\b/i
const diagnosticTerms: Record<DiagnosticTopic, RegExp> = {
  health: /\bhealth\b/i,
  storage: /\b(?:storage|disk|drive space|low space|out of space)\b/i,
  power: /\b(?:power|battery|charging)\b/i,
  network: /\b(?:network|wi[- ]?fi|internet|ethernet|connectivity)\b/i,
  display: /\b(?:display|screen flicker\w*|monitor resolution)\b/i,
  drivers: /\bdrivers?\b/i,
  crashes: /\b(?:crash(?:es|ing|ed)?|bsod|blue screen)\b/i,
  services: /\bservices?\b/i,
  resources: /\b(?:resources|memory usage|ram|cpu)\b/i,
  unresponsive: /\b(?:unresponsive|not responding|frozen|freez(?:e|es|ing)|hung|hang(?:s|ing)?)\b/i
}

/** Restrict mandatory system probes to local troubleshooting. Ordinary edits and research stay independent. */
export function pcDiagnosticTopics(goal: string): DiagnosticTopic[] {
  const text = goal.replace(/"[^"]*"|\x60[^\x60]*\x60/g, '')
  if (/^\s*(?:please |can you )?(?:explain|translate|summarize|write|search|research|look up|how to)\b/i.test(text)) return []
  const explicit = /\b(?:desktop[ _]diagnostics|pc diagnostics|system diagnostics)\b/i.test(text)
  const pc = /\b(?:pc|computer|laptop|windows|desktop|system)\b/i.test(text)
  const topics = (Object.keys(diagnosticTerms) as DiagnosticTopic[]).filter(t => diagnosticTerms[t].test(text))
  if (explicit) return topics.length ? topics : ['health']
  if (/\b(?:tutorial|how to|video|project|repo|code|source|website|api|unit tests?|spreadsheet|presentation|document|typos?|grammar|duplicate files)\b/i.test(text)) return []
  const symptom = /\b(?:slow|sluggish|lagging|not working|offline|disconnected|broken|problems?|issues?|errors?|kharab|dikkat|nahi chal\w*|out of space)\b/i.test(text) ||
    topics.includes('crashes') || topics.includes('unresponsive')
  const troubleshooting = repair.test(text) || diagnosis.test(text)
  const check = /\b(?:check|inspect|scan|jaanch)\b/i.test(text)
  const checkPc = /\b(?:check|inspect|scan) (?:my |this |the )?(?:pc|computer|laptop|system)(?:[.?!]|$| for | health| performance)/i.test(text)
  if (pc && (troubleshooting || symptom || checkPc || (check && topics.length) || topics.includes('health')))
    return topics.length ? topics : ['health']
  // A generic "service", "display", "resources" or "health" may refer to a non-PC task.
  if ((troubleshooting || check || symptom) && /\b(?:wi[- ]?fi|ethernet|internet|network|battery|drivers?|disk space|ram usage|cpu usage)\b/i.test(text))
    return topics
  if ((topics.includes('unresponsive') || topics.includes('crashes')) &&
      /\b(?:app|application|chrome|edge|firefox|word|excel|outlook|powerpoint|notepad)\b/i.test(text))
    return topics
  return []
}

const navigation = new Set(['focus_window', 'move', 'scroll', 'browser_page', 'remember_preference', 'team_work'])
const repairInput = new Set(['power_plan','element_click', 'left_click', 'middle_click', 'right_click', 'drag', 'type', 'key', 'fill_field'])
const readOnly = /\b(?:read[- ]only|diagnos(?:e|is) only|no changes|without making (?:any )?changes|(?:do not|don['’]t|never) (?:fix|repair|make (?:any )?changes|(?:modify|change) anything))\b/i
const unresolved = /\b(?:no (?:safe )?(?:changes?|fix|repairs?|issues?|problems?)|(?:could not|couldn['’]t|unable to) (?:fix|reproduce)|unresolved|not (?:fixed|reproduced)|koi (?:badlav|issue|problem) nahi)\b/i
const claimsRepair = /(?<!\bnot )\b(?:fixed|repaired|resolved|solved)\b/i

function repairRequested(goal: string): boolean {
  return repair.test(goal) && !readOnly.test(goal)
}

/** Only parse explicit lists. Never guess numbers from prose, filenames or dates. */
function statedValues(goal: string): number[] | undefined {
  const list = /\bvalues\s*:\s*([+\-.\deE,\s]+)$/i.exec(goal)?.[1]?.trim()
  if (!list) return
  const fields = list.split(/\s*,\s*|\s+/)
  if (!fields.length || fields.some((field) => !field || !Number.isFinite(Number(field)))) return
  return fields.map(Number)
}

export class Mission {
  readonly goals: string[]
  readonly receipts: string[]
  readonly summaries: string[] = []
  readonly actions = new Set<string>()
  private verified = ''
  private attemptedMutation = false
  private checks = new Set<string>()
  private baselines = new Set<DiagnosticTopic>()
  private repairAttempted = false
  private changeCompleted = false
  private comparison: ActionResult['exportReceipt']
  private batch: ActionResult['batchReceipt']
  private dispatchAttempt = false
  private dispatchObserved = false
  private stats: Record<string, number> | undefined
  private scalar: number | undefined
  private corrected = false
  private inputMismatch = false
  // Per-run only. A persisted checkpoint proves completion, never the value
  // of a result. Do not fabricate earlier outputs when resuming after restart.
  private readonly outputs = new Map<number, { summary: string; numbers?: Record<string, number> }>()

  recall(goal: unknown, offset: unknown = 0): string {
    if (goal === undefined) {
      return JSON.stringify(this.receipts.map((proof, i) => ({
        goal: i + 1, proof, available: this.outputs.has(i + 1),
        metrics: Object.keys(this.outputs.get(i + 1)?.numbers ?? {})
      })))
    }
    if (typeof goal !== 'number' || !Number.isInteger(goal) || !this.outputs.has(goal))
      throw Error('This goal has no result in the current run. Inspect the source again or ask the user.')
    const item = this.outputs.get(goal)!
    if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || offset >= Math.max(1, item.summary.length))
      throw Error('Invalid goal result offset.')
    const end = offset + 1800
    return fenceUntrusted(JSON.stringify({
      goal, proof: this.receipts[goal - 1], calculated: item.numbers,
      summary: item.summary.slice(offset, end), next_offset: end < item.summary.length ? end : null
    }), 'earlier goal result')
  }

  resolveInputs(action: ActionRequest | { error: string }): ActionRequest | { error: string } {
    if ('error' in action || action.name !== 'calculate') return action
    const args = action.arguments
    if (args.from_goals === undefined) return action
    const refs = args.from_goals
    if (args.values !== undefined || !Array.isArray(refs) || !refs.length || refs.length > this.goals.length)
      return { error: 'Use either values or from_goals. Supply the numbers of earlier completed goals.' }
    const key = args.metric ?? 'result'
    if (typeof key !== 'string') return { error: 'Select a single metric from goal_results.' }
    const values: number[] = []
    for (const ref of refs) {
      const metrics = this.outputs.get(ref)?.numbers
      if (!metrics || !Object.hasOwn(metrics, key) || !Number.isFinite(metrics[key]))
        return { error: 'No verified calculation for that goal and metric in this run. Check goal_results.' }
      values.push(metrics[key]!)
    }
    return { ...action, arguments: { ...args, values } }
  }

  constructor(task: string, restored?: MissionProgress) {
    this.goals = milestones(task)
    if (
      restored &&
      (restored.total !== this.goals.length ||
        restored.completed !== restored.verifiedBy.length ||
        restored.completed < 0 ||
        restored.completed >= restored.total)
    )
      throw Error('Saved steps no longer match this task.')
    this.receipts = restored?.verifiedBy.slice() ?? []
  }

  get current(): string {
    return this.goals[this.receipts.length] ?? ''
  }

  interrupted(reason: string): string {
    if (!this.receipts.length || this.receipts.length === this.goals.length) return reason
    return [
      this.receipts.length + ' of ' + this.goals.length + ' goals verified.',
      ...this.summaries,
      'Stopped at goal ' + (this.receipts.length + 1) + '. ' + reason
    ].join('\n')
  }

  private get topics(): DiagnosticTopic[] {
    const topics = pcDiagnosticTopics(this.current)
    if (topics.length || !repairRequested(this.current) || !/\b(?:it|them|those|these|issues?|problems?|isko|usko)\b/i.test(this.current))
      return topics
    return pcDiagnosticTopics(this.goals[this.receipts.length - 1] ?? '')
  }

  instruction(): string {
    const ordered = this.goals.length === 1 ? '' : (
      'Ordered request. Complete only the current goal, preserving the original constraints. ' +
      'Call task_complete with evidence for each goal separately. Do not repeat earlier work. ' +
      'Goal ' +
      (this.receipts.length + 1) +
      '/' +
      this.goals.length +
      ' — ' +
      this.current
    )
    const topics = this.topics
    if (!topics.length) return ordered
    return [ordered, 'Run desktop_diagnostics for ' + topics.join(', ') +
      ' before changing anything. Confirm the reported symptom. After an authorized change, repeat the same checks and retest the symptom. If no safe fix is warranted, report the evidence and what remains unresolved.'].filter(Boolean).join('\n')
  }

  beforeAction(action: ActionRequest, mutates: boolean): string | null {
    if (!mutates || terminal.has(action.name) || navigation.has(action.name)) return null
    const topics = this.topics
    if (topics.length && readOnly.test(this.current))
      return 'No input was sent. The user requested a read-only diagnosis. Report the available evidence.'
    const missing = topics.find(topic => !this.baselines.has(topic))
    return missing
      ? 'No input was sent. Run desktop_diagnostics for ' + missing + ' to establish a baseline before making changes.'
      : null
  }

  requireFreshProof(): void {
    this.corrected = true
    this.dispatchObserved = false
    this.batch = undefined
    this.actions.delete('calculate')
    this.comparison = undefined
    this.inputMismatch = false
    this.verified = ''
    this.stats = undefined
    this.scalar = undefined
  }

  record(action: ActionRequest, result: ActionResult, mutates: boolean): void {
    if (terminal.has(action.name) || action.name === 'goal_results') return
    if (dispatchRequest.test(this.current)) {
      const click = action.name === 'left_click' || action.name === 'element_click'
      const enter = action.name === 'key' && /^(?:ctrl\+)?enter$/i.test(String(action.arguments.combo))
      if (click || enter) this.dispatchAttempt = result.ok
      // Focusing a field and checking the draft cannot verify delivery.
      else if (action.name === 'type' || action.name === 'fill_field') this.dispatchAttempt = false
      if (mutates && !navigation.has(action.name)) this.dispatchObserved = false
      const receipt = action.expectedState.predicates.some(p =>
        p.kind === 'element_exists' || p.kind === 'window_title' || p.kind === 'file_exists')
      const watched = action.name === 'wait' && (action.arguments.until_control || action.arguments.until_text || action.arguments.until_any)
      if (this.dispatchAttempt && proof(result) && (receipt || watched || ['read_text','find_element','research_capture'].includes(action.name)))
        this.dispatchObserved = true
    }
    const topics = this.topics
    if (mutates && !navigation.has(action.name) && topics.length) {
      this.repairAttempted = true
      // Launching a window alone cannot establish that a repair was attempted successfully.
      if (!result.ok || repairInput.has(action.name)) this.changeCompleted = result.ok
      for (const topic of topics) this.checks.delete('diagnostic.' + topic)
    }
    if (action.name === 'desktop_diagnostics') {
      const topic = action.arguments.topic as DiagnosticTopic
      if (proof(result)) {
        if (!this.repairAttempted) this.baselines.add(topic)
        this.checks.add('diagnostic.' + topic)
      } else {
        if (!this.repairAttempted) this.baselines.delete(topic)
        this.checks.delete('diagnostic.' + topic)
      }
    }
    if (action.name === 'compare_exports') this.comparison = proof(result) ? result.exportReceipt : undefined
    if (action.name === 'audit_batch')
      this.batch = proof(result) && result.batchReceipt?.kind === batchKind(this.current) ? result.batchReceipt : undefined
    if (mutates || (!result.ok && (action.name === 'wait' || action.expectedState.predicates.length > 0))) {
      this.verified = ''
      if (mutates) this.attemptedMutation = true
      if (!result.ok) this.actions.clear()
    }
    if (!result.ok) {
      if (action.name === 'calculate') {
        this.scalar = undefined
        this.stats = undefined
        this.actions.delete('calculate')
      }
      if (action.name === 'workspace_survey') this.checks.delete('duplicates')
      return
    }
    if (action.name !== 'team_work' || ['start', 'resume'].includes(String(action.arguments.operation)))
      this.actions.add(action.name)
    if (proof(result)) {
      if (action.name === 'workspace_survey' && action.arguments.duplicates === true)
        this.checks.add('duplicates')
      if (action.name === 'calculate') {
        const report = numericReport(action.arguments.operation, action.arguments.values)
        this.stats = undefined
        const expected = this.corrected ? undefined : statedValues(this.current)
        this.inputMismatch = false
        if (expected && compute.test(this.current)) {
          const actual = [...(action.arguments.values as number[])]
          const requested = /^(?:\d+[.)]\s*)?(?:please )?(?:(?:calculate|compute) (?:the )?)?(sum|average|mean|product|median|minimum|maximum|range|count|percent change) (?:of |for )?(?:these )?values:/i.exec(this.current)?.[1]?.toLowerCase()
          const alias: Record<string,string> = { average: 'mean', minimum: 'min', maximum: 'max', 'percent change': 'percent_change' }
          if (action.arguments.operation !== 'percent_change') {
            expected.sort((a, b) => a - b)
            actual.sort((a, b) => a - b)
          }
          this.inputMismatch = expected.length !== actual.length || expected.some((x, i) => x !== actual[i]) ||
            (!!requested && (alias[requested] ?? requested) !== action.arguments.operation)
        }
        if (!this.inputMismatch && action.arguments.operation === 'summary') this.stats = report
        this.scalar = this.inputMismatch ? undefined : report.result
      }
      // A guard that happened to pass, or a window merely being present,
      // cannot prove that an edit, submission or write succeeded.
      const checks = action.expectedState.predicates.filter(p => !['no_uac','screen_changed'].includes(p.kind))
      if (action.expectedState.predicates.length && !checks.length) return
      if (this.attemptedMutation && checks.length &&
          checks.every(p => ['window_exists','window_title','focus_is'].includes(p.kind)) &&
          (!mutates || (repairInput.has(action.name) && !checks.some(p => p.kind === 'window_title')))) return
      this.verified = action.name + ' (' + result.evidenceTier + ')'
    }
  }

  missing(summary = '', playerVerified = false): string | null {
    const has = (...names: string[]) => names.some((n) => this.actions.has(n))
    if (dispatchRequest.test(this.current) && !dispatchUncertain.test(summary) && !this.dispatchObserved)
      return 'Delivery is unverified. Inspect the original thread or receipt. Do not send or submit again. If the outcome is uncertain, report that explicitly.'
    if (/^(?:\d+[.)]\s*)?(?:please )?audit\b/i.test(this.current) && batchKind(this.current) && !this.batch)
      return 'No verified file audit. Use audit_batch with user-selected files if available. Stop if cancelled.'
    if (/^(?:please )?wait\b/i.test(this.current) && !has('wait'))
      return 'The requested wait has not completed. Check the current time and requested condition.'
    if (exportComparison.test(this.current) && !this.comparison && !has('team_work','code_run'))
      return 'No verified export comparison. Use compare_exports in background mode or ask for the files. Respect a declined request.'
    if (compute.test(this.current) && !has('calculate', 'sheet_formula'))
      return 'Verify the requested computation using calculate or a spreadsheet formula.'
    if (compute.test(this.current) && /\bstatistical summary\b/i.test(this.current) && !this.stats)
      return 'Run calculate with operation summary using every original value exactly once per occurrence. Check for omitted or changed numbers.'
    if (this.inputMismatch) return 'Recalculate the requested operation with every original value, including duplicates.'
    const stated = /^(?:(?:the )?(?:answer|result|total|sum|average|mean|median|product)(?: is|:| =)?\s*)?([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\.?$/i.exec(summary.trim())?.[1]
    if (compute.test(this.current) && this.scalar !== undefined && stated !== undefined &&
        (!Number.isFinite(Number(stated)) || Math.abs(Number(stated) - this.scalar) >
          4 * Number.EPSILON * Math.max(Math.abs(this.scalar), Math.abs(Number(stated)))))
      return 'The reported number differs from the local calculation. Recheck the inputs and use the computed result.'
    if (
      /\b(?:audit|survey|scan)\b.*\bduplicate files\b/i.test(this.current) &&
      !this.checks.has('duplicates')
    )
      return 'Run workspace_survey with duplicates enabled. If no project is open, ask the user to select one.'
    const topics = this.topics
    for (const topic of topics) {
      if (!this.baselines.has(topic))
        return 'Run desktop_diagnostics for ' + topic + ' to establish a baseline before making changes.'
      if (!this.checks.has('diagnostic.' + topic))
        return 'Repeat desktop_diagnostics for ' + topic + ' after the last change and retest the original symptom.'
    }
    if (topics.length && repairRequested(this.current) && !this.changeCompleted &&
        (claimsRepair.test(summary) || !unresolved.test(summary)))
      return 'A repair has not been verified. Report evidence and unresolved issues if no safe change was possible. Do not make a change just to complete the task.'
    if (
      /^(?:please )?(?:build|run|test) (?:the |this |my )?(?:open |current |selected )?project\b/i.test(
        this.current
      ) &&
      !has('project_run', 'code_run', 'element_click', 'left_click', 'key')
    )
      return 'The project has not run. Check detected project tasks and run the approved task before claiming completion.'
    if (form.test(this.current) && !has('fill_field', 'type', 'key', 'element_click', 'left_click'))
      return 'No form interaction was recorded. Locate the field or ask for help.'
    if (
      media.test(this.current) &&
      !has(
        'team_work',
        'media_edit',
        'media_convert',
        'gimp_script',
        'adobe_run_script',
        'left_click',
        'element_click',
        'key'
      )
    )
      return 'No editing action was observed. Verify a new output before reporting completion.'
    if (
      diagnosis.test(this.current) &&
      !has('desktop_diagnostics', 'workspace_survey', 'project_run', 'read_text', 'research_capture')
    )
      return 'Collect a diagnostic or inspect the failing application first.'
    if (!this.verified && !playerVerified)
      return 'Collect fresh Tier A or B evidence for this step. Inspect the result before retrying any action.'
    return null
  }

  finish(summary: string, playback: boolean): void {
    // Appending proof advances current, so bind outputs to the goal we actually ran first.
    const goal = this.current
    this.receipts.push(playback ? 'player (B)' : this.verified)
    const comparison = exportComparison.test(goal) ? this.comparison : undefined
    const numbers = this.batch?.counts ?? comparison?.counts ?? (compute.test(goal)
      ? this.stats ?? (this.scalar === undefined ? undefined : { result: this.scalar })
      : undefined)
    const finalSummary = this.batch?.summary ?? comparison?.summary ?? summary
    this.outputs.set(this.receipts.length, { summary: finalSummary, ...(numbers ? { numbers } : {}) })
    if (this.batch || comparison) this.summaries.push(finalSummary)
    else if (this.stats) {
      const metrics = Object.entries(this.stats).map(
        ([name, value]) => name.replaceAll('_', ' ') + ' ' + value
      )
      this.summaries.push('Local calculation · ' + metrics.join(' · ') + '\n' + summary)
    } else this.summaries.push(summary)
    this.stats = undefined
    this.scalar = undefined
    this.comparison = undefined
    this.batch = undefined
    this.corrected = false
    this.inputMismatch = false
    this.checks.clear()
    this.baselines.clear()
    this.repairAttempted = false
    this.dispatchObserved = false
    this.dispatchAttempt = false
    this.changeCompleted = false
    this.verified = ''
    this.actions.clear()
    this.attemptedMutation = false
  }

  snapshot(step: number, action: string, pending: boolean): MissionProgress {
    return {
      completed: this.receipts.length,
      total: this.goals.length,
      step,
      lastAction: action,
      pending,
      verifiedBy: this.receipts.slice()
    }
  }
}
