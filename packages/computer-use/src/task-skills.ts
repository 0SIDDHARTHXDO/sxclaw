import type { ChatMessage } from '@openassist/providers'
import { desktopHints } from '@openassist/shared-contracts'
import { applicableWorkflows } from './workflow-learning'
import { batchKind } from './batch-intent'

interface Recipe {
  match: RegExp
  label: string
  tools: string[]
  start: string
  check: string
}

// Only fixed instructions and names from the current grant can enter the system turn.
// UI text, assistant suggestions and document contents must never select a skill.
const recipes: Recipe[] = [
  {
    match: /\b(?:bulk|batch|hundreds?|thousands?|all files|saari files|sare files|har file|in parallel|multiple files)\b/i,
    label: 'Batch delivery', tools: ['team_work', 'workspace_batch'],
    start: 'Define the input set and destination. Separate independent outputs from ordered work. Use one small sample to check the method before scaling.',
    check: 'Reconcile requested, produced, verified, failed and skipped items. Resume only missing work. Preserve conflicts and originals.'
  },
  {
    match: /\b(?:pages?|paginate|pagination|extract|collect|gather|research|sources?|reviews?|compare sites|jaankari|dhundo)\b/i,
    label: 'Source tracking', tools: ['web_search','browser_page','research_capture','research_review','research_find'],
    start: 'Keep the search within the requested scope. Capture the source and date for each claim. Use stable item IDs to remove overlapping pages.',
    check: 'Check coverage and conflicting sources. Stop at the requested count, end of results or a repeated page. Cite what you used and flag missing pages.'
  },
  {
    match: /\b(?:email|mail|whatsapp|reply|inbox|message|bhej\w*|forward|send)\b/i,
    label: 'Message delivery', tools: ['list_windows','find_element','read_text','fill_field','wait'],
    start: 'Check account, recipient and thread. Distinguish draft from send. Verify attachments and final text. Respect send approvals.',
    check: 'Check the outgoing item in that same thread before waiting for a new incoming item. A draft, old reply or cleared field is insufficient. Never resend on uncertainty.'
  },
  {
    match: /\b(?:forms?|application form|register|submit|populate|bharo|bharna|checkout)\b/i,
    label: 'Form review', tools: ['read_text','find_element','fill_field','element_click'],
    start: 'Identify required labels and match them to user-supplied values. Ask for missing facts and leave sensitive fields to the user.',
    check: 'Read back field validation after edits. Stop at review unless submission was requested and approved. Check for a receipt before any further action.'
  },
  {
    match: /\b(?:calendar|time ?zone|meeting|invite|schedule|appointment|reminder)\b/i,
    label: 'Calendar checks', tools: ['read_text','find_element','fill_field'],
    start: 'Resolve the requested date, time zone, duration and participants. Check conflicts and existing entries before creating anything.',
    check: 'Reopen the saved entry. Check local time, recurrence and attendees. Distinguish saving from sending invitations.'
  },
  {
    match: /\b(?:xlsx|excel|pivot|spreadsheet|workbook|worksheets?|columns?|cells?)\b/i,
    label: 'Workbook validation', tools: ['sheet_read','sheet_formula','sheet_write','sheet_chart','calculate','team_work'],
    start: 'Inspect headers, units, data types and formula ranges. Preserve IDs with leading zeroes. Use a separate output unless an overwrite is approved.',
    check: 'Reopen the result. Reconcile row counts and totals against source rows. Check formulas for missing ranges and error values.'
  },
  {
    match: /\b(?:deck|presentation|slides?|pptx?|powerpoint)\b/i,
    label: 'Presentation review', tools: ['deck_build','deck_inspect','team_work'],
    start: 'Map each slide to a claim, source and audience. Carry verified figures forward unchanged and keep the original deck.',
    check: 'Inspect the exported file for page count, text clipping, missing assets and unsupported numbers. Report what could be checked.'
  },
  {
    match: /\b(?:build|compile|debug|tests?|crash|apk|executable|project|regression|logs?)\b/i,
    label: 'Build triage', tools: ['project_tasks','project_run','workspace_survey','code_read','read_text'],
    start: 'Confirm target and configuration. Use detected tasks and capture the first causal error. Separate environment, source and test failures.',
    check: 'Check the exit result, failed tests and expected artifact. Rerun only the failing scope after an approved change. Report untested targets.'
  },
  {
    match: /\b(?:backup|back up|copy|migrate|organize|organise|move|duplicate|rename|folder|files)\b/i,
    label: 'File integrity', tools: ['workspace_survey','workspace_batch','file_exists'],
    start: 'Confirm source, destination and selection. Check collisions and available space before writing. Keep originals.',
    check: 'Verify expected counts and available checksums, including skipped items. Do not delete sources to finish a copy.'
  },
  {
    match: /\b(?:render|export|photos?|videos?|images?|crop|resize|transcode|footage|editing)\b/i,
    label: 'Export review', tools: ['media_probe','media_edit','media_convert','team_work','file_exists'],
    start: 'Inspect input type, dimensions and duration. Translate user constraints into output settings. Use distinct output names.',
    check: 'Reopen output. Verify dimensions, format, duration and retained tracks as applicable. A progress bar closing alone is insufficient.'
  },
  {
    match: /\b(?:install|setup|repair|fix|troubleshoot|not working|slow|hang|thik|theek|sahi karo)\b/i,
    label: 'Reversible repair', tools: ['desktop_diagnostics','list_processes','read_text'],
    start: 'Reproduce the symptom. Record the baseline, identify the smallest reversible change and check the official source. Keep approval boundaries.',
    check: 'Retest the same symptom and compare with baseline. Stop if the change made things worse. Describe rollback and any unresolved issue.'
  },
  {
    match: /\b(?:wait|until|when ready|jab tak|intezaar|intazar|loading|download|long.running)\b/i,
    label: 'Event monitoring', tools: ['wait','find_element','read_text','file_exists'],
    start: 'Define a success condition and an explicit failure signal. Prefer a supported condition wait over repeated model turns.',
    check: 'Confirm the event belongs to this operation. Inspect partial outputs or error messages before deciding to continue. Never relaunch a job just because it is slow.'
  }
]

function select(goal: string) {
  // Avoid matching incidental words in URLs and pasted literal content.
  const text = goal.normalize('NFKC').replace(/https?:\/\/\S+|"[^"]*"|“[^”]*”/gu, ' ').replace(/\s+/gu, ' ').trim()
  return { recipes: recipes.filter(r => r.match.test(text)), guides: applicableWorkflows(text), menus: desktopHints(text) }
}

export class TaskSkills {
  private active: ReturnType<typeof select> | undefined
  private key = ''
  private refused = 0
  private failure = false
  constructor(private readonly available: ReadonlySet<string>) {}

  outcome(action: string, ok: boolean) {
    if (action === 'task_complete' || action === 'task_failed') return
    this.failure = !ok
    if (ok && action !== 'goal_results') this.refused = 0
  }

  reset() {
    this.failure = false
    this.refused = 0
    this.active = undefined
  }

  refuse() {
    return ++this.refused >= 3
  }

  guide(goal: string, actions: ReadonlySet<string>, correction: string, index: number, total: number, remaining: number) {
    const key = JSON.stringify([goal, correction])
    if (!this.active || this.key !== key) {
      this.active = select(correction ? correction + ' ' + goal : goal)
      this.key = key
    }
    const lines: string[] = []
    if (this.available.has('element_click') && this.available.has('find_element')) {
      lines.push('For visible controls, prefer find_element and element_click. Confirm the foreground app, label and selection, click once, then check the visible effect before continuing. Never use a shell to simulate a click.')
      if (this.active.menus.length) {
        lines.push('LibreOffice menu hints, only for the requested operation: ' +
          this.active.menus.map(row => row.join(' › ')).join(' or ') +
          '. Inspect each level before clicking. If a menu differs, check Help › Search Commands. Stop if the target is disabled, uncertain or already set. Keep all approvals.')
      }
    }
    if (total > 1) {
      lines.push('Current goal ' + index + ' of ' + total + '. Finish this goal before moving on.')
      if (index > 1 && this.available.has('goal_results'))
        lines.push('Use goal_results for prior receipts. For calculations reuse exact metrics with from_goals when possible.')
      if (remaining <= 3 * (total - index + 1))
        lines.push('Action budget is low. Prefer direct tools. Preserve verified work and report anything unfinished. Never skip a check.')
    }
    if (batchKind(goal) && this.available.has('audit_batch'))
      lines.push('Use audit_batch for the requested local file audit. Let the user select files. Report exact counts and limitations. Stop on cancellation.')
    if (this.refused) lines.push('Completion was refused. Resolve the specific missing proof before calling task_complete again. If blocked, ask for help or report the blocker.')
    if (this.failure) lines.push('Last action failed. Inspect the current state before changing approach. Do not repeat a possible side effect.')
    let slots = 3
    for (const recipe of this.active.recipes) {
      const tools = recipe.tools.filter(t => this.available.has(t))
      if (!tools.length) continue
      const underway = tools.some(t => actions.has(t) && !['list_windows','find_element','read_text','project_tasks'].includes(t))
      lines.push(recipe.label + ' (' + tools.join(', ') + '). ' + (underway ? recipe.check : recipe.start))
      if (--slots === 0) break
    }
    for (const [, , , guidance] of this.active.guides) {
      // Legacy guides may name primitives disabled in this mode or on this provider.
      const usable = guidance.split(/(?<=\.)\s+/u).filter(sentence =>
        (sentence.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []).every(name => this.available.has(name)))
      if (usable.length) lines.push(usable.join(' '))
    }
    return lines.join('\n')
  }

  attach(history: ChatMessage[], guide: string) {
    const first = history[0]
    if (!guide || first?.role !== 'system' || typeof first.content !== 'string') return history
    return [{ ...first, content: first.content + '\n' + guide }, ...history.slice(1)]
  }
}
