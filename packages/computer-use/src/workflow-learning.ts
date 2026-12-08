import { OPERATOR_TOOLS } from './operator-tools'
import { createHash } from 'node:crypto'
import type { PersistentSkillStore, SkillRecord } from './skills'
import { wilsonLowerBound } from './skills'

const workflows = [
  [
    'research',
    'Source comparison',
    /research|compare|sources?|vendor|keemat|price list|data collect/i,
    'Collect independent sources. Use research_find to cross-check phrases across captured pages. Carry title, date, currency and units into the comparison. Reopen disputed values before reporting.'
  ],
  [
    'build',
    'Project build',
    /build|compil|repo|toolchain|compiler/i,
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
    /index|inventory|batch|resume|documents|catalog/i,
    'Use workspace_batch when available for a restartable index of trusted project files. Verify processed and skipped counts before claiming full coverage.'
  ],
  [
    'migration',
    'Verified file copy',
    /migrat|backup|back up|copy.*(?:folder|files)|files.*copy/i,
    'Confirm the source and destination. Preserve original names. Recheck bytes before skipping a previous copy and report conflicts.'
  ],
  [
    'accounts',
    'Spreadsheet reconciliation',
    /reconcil|invoice|refund|ledger|spreadsheet|excel/i,
    'Identify invoice keys and currency. Separate duplicates, refunds and unmatched entries. Check totals against the original sheets.'
  ],
  [
    'media',
    'Media export',
    /video|caption|timeline|premiere|ffmpeg|render.*clip/i,
    'Inspect the original streams. Export a separate file, probe its duration and streams, then sample multiple positions for visual review.'
  ],
  [
    'diagnosis',
    'Windows diagnosis',
    /crash|diagnos|troubleshoot|driver|disk space|memory usage/i,
    'Correlate the actual symptom with a diagnostic and timestamp. Reproduce before a change and verify the same operation afterwards.'
  ],
  [
    'office',
    'Correspondence and attachments',
    /email|gmail|mailbox|attachment|whatsapp|reply/i,
    'Identify the requested account, recipient and latest attachment. Verify the draft or sent item before any retry.'
  ],
  [
    'qa',
    'Application testing',
    /regression|onboarding|qa test|test.*(?:app|ui)|accessibility/i,
    'Record starting state and expected result. Repeat representative actions at two window sizes. Report steps and observed evidence for failures.'
  ],
  [
    'creative',
    'Creative application workflow',
    /blender|photoshop|photo|3d|design|editing/i,
    'Inspect the installed version and active document. Work on a copy. Preview a representative sample and verify export format and dimensions.'
  ],
  [
    'demonstration',
    'Repeat a demonstrated workflow',
    /demonstrat|same style|as shown|repeat.*workflow|aise hi|jaise dikhaya/i,
    'Identify the example and intended result. Test the method on a small sample, ask for feedback, then check outputs individually.'
  ]
] as const
export function applicableWorkflows(task: string) {
  return workflows.filter((row) => row[2].test(task)).slice(0, 3)
}

const excluded = new Set(['task_complete', 'task_failed', 'need_user', 'skill_recall', 'wait', 'screenshot'])
const registered = new Set(OPERATOR_TOOLS.map((tool) => tool.name))
const learnedPrefix = 'workflow-v1-'

/** Store tool names only. Names, literal text, screen contents and user-specific paths are never part of a recipe. */
export class WorkflowPractice {
  readonly #trace: string[] = []
  #verified = false
  #useful = false
  readonly #matching: SkillRecord[]
  readonly #family: string
  readonly #label: string
  readonly #scope: string
  constructor(
    task: string,
    apps: readonly string[],
    private readonly store: PersistentSkillStore
  ) {
    const domain = applicableWorkflows(task)[0]
    // An unfamiliar recurring task can learn an exact-wording procedure without persisting its text.
    const identity = createHash('sha256')
      .update(task.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' '))
      .digest('hex')
      .slice(0, 24)
    this.#family = domain?.[0] ?? identity
    this.#label = domain?.[1] ?? 'Custom workflow ' + identity
    this.#scope = apps.length
      ? [...apps]
          .map((app) => app.toLowerCase())
          .sort()
          .join(',')
          .slice(0, 200)
      : 'desktop'
    this.#matching = store
      .list()
      .filter(
        (skill) =>
          skill.id.startsWith(learnedPrefix) &&
          skill.name === this.#label &&
          skill.app === this.#scope &&
          skill.status !== 'quarantined'
      )
  }

  hints(allowed: ReadonlySet<string>): string {
    const best = this.#matching
      .filter((skill) => skill.successCount >= 1 && skill.steps.every((step) => allowed.has(step.action)))
      .sort(
        (a, b) =>
          wilsonLowerBound(b.successCount, b.trialCount) - wilsonLowerBound(a.successCount, a.trialCount)
      )[0]
    return best
      ? 'An earlier verified task used this sequence: ' +
          best.steps.map((s) => s.action).join(' → ') +
          '. Observed successes: ' +
          best.successCount +
          '/' +
          best.trialCount +
          '. Recheck current inputs, permissions and results at every step.'
      : ''
  }

  observe(action: string, success: boolean, evidence: unknown): void {
    if (!registered.has(action) || excluded.has(action) || !success) return
    if (this.#trace.at(-1) !== action && this.#trace.length < 64) this.#trace.push(action)
    if (!['list_windows', 'focus_window', 'find_element', 'move'].includes(action)) {
      this.#useful = true
      if (evidence === 'A' || evidence === 'B') this.#verified = true
    }
  }

  finish(outcome: string): void {
    if (!this.#useful || this.#trace.length < 2 || outcome === 'aborted') return
    const id =
      learnedPrefix +
      createHash('sha256')
        .update(JSON.stringify([this.#family, this.#scope, this.#trace]))
        .digest('hex')
        .slice(0, 32)
    const existing = this.store.get(id)
    if (outcome === 'completed' && this.#verified) {
      if (!existing)
        this.store.put({
          id,
          name: this.#label,
          app: this.#scope,
          minTier: 'full',
          status: 'candidate',
          steps: this.#trace.map((action) => ({ action, args: {}, expected: 'Verify current result' })),
          successCount: 1,
          trialCount: 1
        })
      else this.store.recordTrial(id, true)
    } else if (outcome === 'failed' && existing) {
      this.store.recordTrial(id, false)
      const updated = this.store.get(id)
      if (updated && updated.trialCount >= 4 && updated.successCount * 2 < updated.trialCount)
        this.store.quarantine(id)
    }
  }
}
