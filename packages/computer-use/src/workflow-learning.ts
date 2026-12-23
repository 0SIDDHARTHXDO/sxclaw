import { createHash } from 'node:crypto'
import { pcDiagnosticTopics } from './mission'
import { OPERATOR_TOOLS } from './operator-tools'
import type { PersistentSkillStore, SkillRecord } from './skills'
import { wilsonLowerBound } from './skills'
import { rehearseWorkflow, workflowSetup as setup, workflowStepLimit as maxSteps, type WorkflowReceipt } from './workflow-validation'

type Workflow = readonly [id: string, label: string, pattern: RegExp, instructions: string]

// These patterns match the topics required by Mission, so the guide and completion checks agree.
const diagnostics: readonly Workflow[] = [
  [
    'health',
    'PC health check',
    /\bhealth\b/,
    'Separate current resource pressure, disk space and active problems from historical warnings. Follow up only on findings related to the symptom. Mention unavailable checks.'
  ],
  [
    'network',
    'Network troubleshooting',
    /\bnetwork\b/,
    'Check the active adapter and link state. An active adapter alone cannot prove internet access. Recheck the affected app or site and distinguish a single service failure from a wider outage.'
  ],
  [
    'unresponsive',
    'Frozen application recovery',
    /\bunresponsive\b/,
    'Check unresponsive twice with a short wait. Match the same process and window. Check for a modal dialog or long-running work before suggesting recovery. Protect unsaved work and never force-quit without approval.'
  ],
  [
    'storage',
    'Storage assessment',
    /\bstorage\b/,
    'Identify the affected volume, free space and capacity. For a selected project use workspace_survey when available to locate large files. List cleanup candidates for review. Never delete or move files based on size alone.'
  ],
  [
    'resources',
    'Slow PC troubleshooting',
    /\bresources\b/,
    'Compare samples during and after the slowdown. Distinguish a transient spike from sustained CPU or memory pressure. Identify the affected app before suggesting changes.'
  ],
  [
    'diagnosis',
    'Windows diagnosis',
    /\b(?:crashes|display|drivers|power|services)\b/,
    'Match the affected app or device, version and symptom time to the findings. Old crashes and stopped services alone cannot establish the cause.'
  ]
]

// Match specific tasks before general words such as “open”, “app” or “settings”.
const workflows: readonly Workflow[] = [
  [
    'playback',
    'YouTube playback',
    /\b(?:youtube|you tube|yt)\b|यूट्यूब/iu,
    'Use the requested browser profile. List and focus an existing permitted browser window, launching only if absent. Use youtube_search once for a new results tab with just the requested title words, then wait for results. Read titles, channel and view counts. Distinguish an official video from ads, Shorts and covers. If the result is offscreen, use browser_page then inspect again. Find the matching visible link and invoke its exact element ID. After loading, check the watch title and Pause (k) button. If Play (k) appears, click it once and verify again. Never stop at launching the browser. Never invent a view count or change accounts.'
  ],
  [
    'app-recovery',
    'Application troubleshooting',
    /\b(?:app|program|software|application)\b.{0,60}\b(?:error|repair|fix|crashes?|doesn.t open|won.t open|nahi khul|nahi chal|theek|thik)|\b(?:fix|repair|troubleshoot)\b.{0,50}\b(?:app|software|application)\b/i,
    'Identify the app, version, last working state and exact error. Inspect any visible dialog. If it crashed, compare the time with desktop_diagnostics topic crashes. Save work before an approved reversible change, repeat the failing action and report any unresolved error.'
  ],
  [
    'duplicates',
    'Duplicate file audit',
    /\b(?:duplicates?|dupes?|dedup(?:e|licate)|same files?|ek jaise files?)\b.{0,50}\b(?:files?|folders?|photos?|images?|downloads|project|documents?)\b|\b(?:files?|photos?|folders?|downloads|documents?)\b.{0,50}\b(?:duplicates?|dupes?|ek jaise)\b|\b(?:same|ek jaise) files?\b/i,
    'Confirm the intended project. Use workspace_survey with duplicates enabled when available. Report only content-matched groups, their sizes, skipped files and coverage. Never treat matching names as proof or remove copies without approval.'
  ],
  [
    'organization',
    'Folder organization',
    /\b(?:organi[sz]e|sort|arrange|rename|tidy|clean up|saaf|alag)\b.{0,55}\b(?:files?|downloads|desktop|folders?|photos?|documents?)\b|\b(?:files?|downloads|desktop|folders?|photos?|documents?)\b.{0,55}\b(?:organi[sz]e|sort|arrange|rename|tidy|clean(?: up)?|saaf|alag|sambhal)\b/i,
    'Inspect the requested folder only. Preview a source-to-destination list grouped by the requested rule. Flag collisions and uncertain items. Preserve originals, avoid overwrites and verify counts and sample destinations after approved changes.'
  ],
  [
    'slides',
    'Presentation preparation',
    /\b(?:slides?|slide deck|pptx?|powerpoint|presentation|prastuti)\b/i,
    'Check audience, slide count and source figures. For a workbook-based deck use deck_build when available, then deck_inspect to compare slide titles and figures to the source. Otherwise use the approved editor. Check layout, clipping and readability in the saved presentation.'
  ],
  [
    'document',
    'Document preparation',
    /\b(?:docx?|pdf|(?:ms|microsoft) word|word (?:document|me|mein)|google docs|cover letter|cv|resume (?:banao|likho|edit)|(?:report|letter) (?:banao|likho)|(?:draft|write|format|edit|create) (?:a |the |my )?(?:document|report|resume|letter))\b|résumé/i,
    'Read the supplied source and identify the audience and output format. Preserve names, dates and figures. Work on a copy in the approved editor. Reopen the saved file or exported PDF and check headings, page breaks, tables and the final page.'
  ],
  [
    'calendar',
    'Calendar and meetings',
    /\b(?:calendar|appointment|meeting|invite|reschedule|reminder|yaad dila(?:na|o)?|baithak)\b/i,
    'Check date, local time, time zone, attendees and conflicts. Resolve ambiguous times before making changes. Review the event and obtain authorization before sending invitations. Verify the saved time and guest list before any retry.'
  ],
  [
    'research',
    'Source comparison',
    /\b(?:research|compare|sources?|vendors?|keemat|kimat|daam|tulna|price list|data collect)\b/i,
    'Collect independent sources. Use research_find to cross-check phrases across captured pages. Carry title, date, currency and units into the comparison. Reopen disputed values before reporting.'
  ],
  [
    'build',
    'Project build',
    /\b(?:builds?|building|compil\w*|repo|repository|toolchain)\b/i,
    'Reproduce the failure using the detected target. Read the first actionable diagnostic, review the fix, rerun that target and check its artifact.'
  ],
  [
    'android',
    'Device qualification',
    /android|flutter|emulator|\bapk\b/i,
    'Identify the installed SDK and device first. Exercise the same journey in portrait, landscape and a smaller viewport. Reopen the generated artifact.'
  ],
  [
    'inventory',
    'Document indexing',
    /\b(?:index(?:ing)?|inventory|batch|catalog(?:ue)?|documents ki list)\b/i,
    'Use workspace_batch when available for a restartable index of trusted project files. Verify processed and skipped counts before claiming full coverage.'
  ],
  [
    'migration',
    'Verified file copy',
    /\b(?:migrat\w*|back ?up|copy.{0,60}(?:folders?|files?)|(?:folders?|files?).{0,60}copy)\b/i,
    'Confirm the source and destination. For a trusted project use workspace_batch in copy mode when available. Preserve original names. Check copied, skipped and conflicting files and verify bytes before claiming a complete backup.'
  ],
  [
    'accounts',
    'Spreadsheet reconciliation',
    /\b(?:reconcil\w*|invoices?|refunds?|ledger|khata|hisaab milao)\b/i,
    'Identify invoice keys and currency. Separate duplicates, refunds and unmatched entries. Check totals against the original sheets.'
  ],
  [
    'spreadsheet',
    'Spreadsheet preparation',
    /\b(?:spreadsheet|excel|xlsx?|csv|workbook|google sheets?|formula|budget|kharcha|kharcho|hisaab)\b/i,
    'Inspect existing headers, ranges and units with sheet_read when available or in the approved editor. Check formulas and missing rows. Use sheet_write only for a new workbook or authorized replacement. For a live numeric dashboard set dashboard true and header_row on labelled data. Reopen the output and cross-check totals with calculate.'
  ],
  [
    'calculation',
    'Numerical checks',
    /\b(?:calculate|compute|sum|median|average|percent(?:age)?|statistical summary|numbers? jodo|kitna hua|pratishat)\b/i,
    'Use calculate with the observed numbers. Check the count, units, signs and repeated values. For percent_change use the original value first. Use summary for descriptive statistics. Round only the reported result.'
  ],
  [
    'audio',
    'Audio extraction and conversion',
    /\b(?:mp3|wav|m4a|audio|awaaz|awaz|soundtrack)\b.{0,50}\b(?:extract|nikal\w*|alag|convert|trim|normalize|export|banao)\b|\b(?:extract|convert|trim|normalize|export)\b.{0,50}\b(?:audio|mp3|wav|m4a|soundtrack)\b/i,
    'Check the source audio stream, duration and requested format. When available use media_probe, then media_convert in audio mode for extraction or media_edit for cuts. Write a new file. Probe the output and check duration and audio playback around edits.'
  ],
  [
    'photo',
    'Photo editing',
    /\b(?:photoshop|photos?|images?|pics?|tasveer|tasvir|pictures?)\b.{0,50}\b(?:resize|crop|edit|rotate|sharpen|compress|chh?ot[ai]|grayscale)\w*|\b(?:resize|crop|edit|rotate|sharpen|compress|grayscale)\w*.{0,50}\b(?:photos?|images?|pics?|pictures?)\b/i,
    'In Photoshop use a duplicate layer or document, compare before and after and keep an editable master. Check source dimensions and orientation. Use team_work for supported photo changes when available. Apply crop coordinates in original pixels before rotation and resize. Preserve aspect ratio unless specified. Save a copy and inspect framing, dimensions and format.'
  ],
  [
    'media',
    'Media export',
    /\b(?:captions?|subtitles?|timeline|premiere|davinci resolve|storyboard|ffmpeg|reels?|(?:edit|export|trim|render|cut|join|convert|merge)\w*.{0,50}(?:videos?|clips?)|(?:videos?|clips?).{0,50}(?:edit|export|trim|cut|join|convert|merge|kaato|kato|jodo|banao))\b/i,
    'For Premiere Pro and DaVinci Resolve, work from a duplicate timeline. Use team_work with storyboard for an overview or subtitles for editable SRT cues. An interchange file does not prove a native project was edited. Inspect source streams and timecodes. When available use media_edit for ordered segments or team_work for supported trims and timed captions. Export a separate file. Verify duration, audio, caption timing and frames near each cut.'
  ],
  [
    'office',
    'Correspondence and attachments',
    /\b(?:e-?mails?|gmail|mail|mailbox|attachments?|whatsapp|reply|jawab|jawaab)\b/i,
    'Identify the account, thread and recipient. Check attachment names and versions. Keep a draft unless sending is authorized. Inspect Drafts or Sent before any retry to avoid duplicate messages.'
  ],
  [
    'qa',
    'Application testing',
    /regression|onboarding|qa test|test.*(?:app|ui)|accessibility|reproduce.*(?:bug|error|fail)/i,
    'Record starting state and expected result. For reported build or test failures, use project_tasks then project_run with reproduce true if available. Compare both results and never treat one passing repeat as proof of a fix. Repeat representative UI actions at two window sizes. Report steps and observed evidence for failures.'
  ],
  [
    'creative',
    'Creative application workflow',
    /\b(?:blender|photoshop|3d|design|editing)\b/i,
    'Check source and dimensions. Use team_work when available for supported local transforms. For visual changes inspect the active document in the approved editor. Work on a copy, preserve aspect ratio unless specified and wait for export to complete. Preview a representative sample and verify export format and dimensions.'
  ],
  [
    'demonstration',
    'Repeat a demonstrated workflow',
    /demonstrat|same style|as shown|repeat.*workflow|aise hi|jaise dikhaya/i,
    'Identify the example and intended result. Test the method on a small sample, ask for feedback, then check outputs individually.'
  ],
  [
    'forms',
    'Forms and dialogs',
    /\b(?:forms?|fill in|bhar(?:o|na|wa)?|dialogs?|settings|preferences|details)\b/i,
    'Read the visible labels, locate the intended control, and check its value after each change. Keep private inputs with the user. Check errors and ask before an external submission. After submitting once, inspect the receipt before any retry.'
  ],
  [
    'desktop',
    'Application control',
    /\b(?:open|launch|close|switch|kholo|khol|band|window|app)\b/i,
    'Use list_windows first. Match the exact app and document. Reuse the window by ID or open the approved executable, wait, and verify focus. Use visible named controls. Before closing, check for unsaved work and ask before discarding. Verify the target window disappeared, preserving other windows.'
  ]
]

export function applicableWorkflows(task: string): Workflow[] {
  const normalized = task.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  const matches = workflows.filter((row) => row[2].test(normalized))
  const topics = pcDiagnosticTopics(normalized)
  const checks = topics.join(', ')
  const diagnostic = diagnostics.find((row) => row[2].test(checks))
  if (diagnostic) {
    const [id, label, pattern, guidance] = diagnostic
    const topicRequest = topics.length === 1
      ? 'Run desktop_diagnostics with topic ' + checks + ' first. '
      : 'Run desktop_diagnostics separately for each of these topics before changes (' + checks + '). '
    matches.unshift([
      id, label, pattern,
      topicRequest + guidance + ' Save work and note original settings. Try one approved reversible change at a time. Ask before restarting, installing, elevating or removing data. Recheck the same topics and retest the symptom. Report what changed, remaining issues and rollback steps.'
    ])
  }
  return matches.slice(0, 3)
}

const excluded = new Set([
  'task_complete', 'task_failed', 'need_user', 'skill_recall', 'wait', 'screenshot',
  'remember_preference', 'capability_report'
])
const registered = new Set(OPERATOR_TOOLS.map((tool) => tool.name).filter((name) => !excluded.has(name)))
const learnedPrefix = 'workflow-v1-'
const demoLabel = 'Demonstration'

function digest(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
}

/** A hint is a sequence of tool names. Arguments, user text and screen contents never enter the recipe. */
export class WorkflowPractice {
  readonly #attempts: WorkflowReceipt[] = []
  #finished = false
  #recommended: SkillRecord | undefined
  #allowed: ReadonlySet<string> | undefined
  readonly #matching: SkillRecord[]
  readonly #family: string
  readonly #label: string
  readonly #scope: string
  readonly #desktop: boolean
  #currentApp = ''

  static preferenceAllowed(note: string): boolean {
    return note.length > 0 && note.length <= 240 &&
      !/[\p{Cc}\p{Cf}]|\b(password|passcode|secret|otp|bearer|api[ _-]?key|token|pin|cvv|private key)\b|\bsk-[\w-]{8,}|(?:\d[ -]?){12,}|\S+@\S+\.\S+/iu.test(note)
  }

  static dashboard(store: PersistentSkillStore, owner: string): SkillRecord[] {
    return store.list().filter(s => this.visibleToOwner(s,owner))
      .map(s => s.id.startsWith(learnedPrefix) ? {...s, app:s.name === demoLabel ? demoLabel : 'Verified task'} : s)
  }

  static forget(store: PersistentSkillStore, owner:string, id:string): boolean {
    const skill = store.get(id)
    return !!skill && this.visibleToOwner(skill,owner) && store.forget(id)
  }

  static forgetDemonstrations(store:PersistentSkillStore, owner:string): void {
    for (const row of store.list()) {
      if (row.id.startsWith(learnedPrefix) && row.name === demoLabel && this.visibleToOwner(row,owner)) store.forget(row.id)
    }
  }

  /** Settings span the owner's app sets. Legacy workflows have no trustworthy owner. */
  static visibleToOwner(skill: SkillRecord, owner: string): boolean {
    if (!skill.id.startsWith('workflow-')) return true
    return skill.id.startsWith(learnedPrefix) &&
      /^[a-f0-9]{32}\.[a-f0-9]{32}$/.test(skill.app) &&
      skill.app.startsWith(digest([owner]) + '.')
  }

  constructor(
    task: string,
    apps: readonly string[],
    private readonly store: PersistentSkillStore,
    owner = '',
    demonstration?: readonly {exe:string;role:string}[],
    standingNote = ''
  ) {
    const domain = applicableWorkflows(task)[0]
    const appSet = new Set(apps.map((app) => app.trim().toLowerCase()).filter(Boolean))
    this.#desktop = appSet.has('@all-apps')
    const scope: unknown[] = [owner, [...appSet].sort()]
    if (standingNote.trim()) scope.push(digest([standingNote.trim()]))
    if (demonstration) scope.push(digest(demonstration.map(step => [step.exe.toLowerCase(), step.role])))
    this.#scope = digest([owner]) + '.' + digest(scope)
    // Exact-wording custom tasks share no visible identifier across owners or app sets.
    this.#family = domain?.[0] ?? digest([this.#scope, task.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')])
    this.#label = demonstration ? demoLabel : domain?.[1] ?? 'Custom workflow'
    this.#matching = store.list().filter((skill) => this.#valid(skill))
  }

  #id(actions: readonly string[]): string {
    return learnedPrefix + digest([this.#family, this.#scope, actions, ...(this.#desktop ? [this.#currentApp] : [])])
  }

  #valid(skill: SkillRecord): boolean {
    return skill.id.startsWith(learnedPrefix) && skill.name === this.#label && skill.app === this.#scope &&
      skill.status !== 'quarantined' && skill.successCount >= 1 && skill.successCount <= skill.trialCount &&
      skill.steps.length > 0 && skill.steps.length <= maxSteps &&
      skill.steps.every((step) => registered.has(step.action) && Object.keys(step.args).length === 0) &&
      skill.id === this.#id(skill.steps.map((step) => step.action))
  }

  #available(skill: SkillRecord): boolean {
    const allowed = this.#allowed
    return !allowed || skill.steps.every((step) => allowed.has(step.action))
  }

  /** Explicit skill searches must obey the same scope and tool access as automatic suggestions. */
  matchesSkill(id: string): boolean {
    return this.#matching.some((skill) => skill.id === id && this.#available(skill))
  }

  hints(allowed: ReadonlySet<string>, app?: string): string {
    this.#allowed = allowed
    if (this.#desktop) {
      this.#currentApp = app?.toLowerCase() ?? ''
      this.#matching.splice(0,this.#matching.length,...this.store.list().filter(skill => this.#valid(skill)))
    }
    const best = this.#matching
      .filter((skill) => this.#available(skill))
      .sort(
        (a, b) =>
          wilsonLowerBound(b.successCount, b.trialCount) - wilsonLowerBound(a.successCount, a.trialCount) ||
          a.steps.length - b.steps.length
      )[0]
    this.#recommended = best
    return best
      ? 'An earlier verified task used ' + best.steps.map((s) => s.action).join(' → ') +
          ' (' + best.successCount + '/' + best.trialCount + ' runs succeeded). ' +
          'Use this only as a hint. Never replay automatically. Check current inputs, permissions and results at each step.'
      : ''
  }

  observe(action: string, success: boolean, evidence: unknown, app?: string): void {
    if (this.#finished || !registered.has(action) || this.#attempts.length > maxSteps) return
    if (this.#desktop && !this.#attempts.length && !this.#currentApp) this.#currentApp = app?.toLowerCase() ?? ''
    if (this.#attempts.at(-1)?.action === action) this.#attempts.pop()
    this.#attempts.push({ action, success, verified: success && (evidence === 'A' || evidence === 'B') })
  }

  finish(outcome: string): string | undefined {
    if (this.#finished) return
    this.#finished = true
    if (this.#attempts.length > maxSteps || !this.#attempts.length) return
    if (outcome === 'failed') return this.#failedTrial()
    if (outcome !== 'completed') return
    const actions = rehearseWorkflow(this.#attempts, this.#allowed ?? registered, this.#label === demoLabel)
    if (!actions) return
    const id = this.#id(actions)
    const existing = this.store.get(id)
    if (existing) {
      if (!this.#valid(existing)) return
      this.store.recordTrial(id, true)
      const updated = this.store.get(id)
      if (updated && updated.successCount >= 2 && updated.status !== 'promoted') {
        this.store.put({...updated,status:'validated'})
        if (wilsonLowerBound(updated.successCount,updated.trialCount) >= .8) this.store.tryPromote(id)
      }
      return 'Verified ' + this.#label + ' again (' + (existing.successCount + 1) + '/' + (existing.trialCount + 1) + ' runs succeeded).'
    }
    this.store.put({
      id, name: this.#label, app: this.#scope, minTier: 'full', status: 'candidate',
      steps: actions.map((action) => ({ action, args: {}, expected: 'Verify current result' })),
      successCount: 1, trialCount: 1
    })
    return 'Learned ' + this.#label + ' from a verified run. Saved tool names only.'
  }

  #failedTrial(): string | undefined {
    const actions = this.#attempts.map((step) => step.action)
    const last = this.#attempts.at(-1)!
    // Count a failed final call as attempted. Merely showing a hint or starting with
    // common navigation steps does not prove that the agent tried that procedure.
    let id = this.#id(actions)
    const suggested = this.#recommended
    if (suggested && !last.success && !setup.has(last.action) && actions.length >= 2 &&
        actions.every((action, i) => suggested.steps[i]?.action === action)) {
      id = suggested.id
    }
    if (!this.matchesSkill(id)) return
    this.store.recordTrial(id, false)
    const updated = this.store.get(id)
    if (updated && updated.trialCount >= 4 && updated.successCount * 2 < updated.trialCount) {
      this.store.quarantine(id)
      return 'Stopped suggesting ' + this.#label + ' after repeated failures.'
    }
    return 'Lowered confidence in ' + this.#label + ' after a failed attempt.'
  }
}
