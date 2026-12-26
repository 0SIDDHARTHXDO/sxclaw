import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { TokenUsage } from '@openassist/agent-runtime'
import type { OpenAssistDatabase } from '@openassist/database'
import { SecretRedactor } from '@openassist/sentinel'
import { codeAgentPlanItemSchema, type CodeAgentPlanItem } from '@openassist/shared-contracts'

const savedRun = z.object({
  messageId: z.uuid(), plan: z.array(codeAgentPlanItemSchema).max(100),
  repairs: z.number().int().min(0).max(10), halted: z.boolean(),
  inFlight: z.array(z.string().max(64)).max(12),
  actions: z.array(z.string().max(90)).max(12),
  checks: z.array(z.string().max(300)).max(16),
  patches: z.array(z.uuid()).max(100)
})
type State = { plan: CodeAgentPlanItem[]; repairAttemptsUsed: number; repairHalted?: boolean; patchIds: string[] }
const redact = new SecretRedactor()
export function runScope(owner: string | null, path: string) {
  return createHash('sha256').update(JSON.stringify([owner, path])).digest('hex')
}

/** Only bounded, redacted facts go into a checkpoint. No tool arguments, credentials,
 * raw diagnostics, worker responses or approvals are replayed on restart. */
export class EngineeringRun {
  readonly #key: string
  readonly pending = new Map<string, string>()
  readonly actions: string[] = []
  readonly checks: string[] = []
  readonly #owners = new Set<string>()
  readonly #results = new Map<string, Map<string, string>>()
  readonly #files = new Set<string>()
  #awaitingOwners = false
  readonly usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
  workerCalls = 0
  reviewCount = 0
  timedOut = false

  constructor(readonly enabled: boolean, private readonly settings: OpenAssistDatabase['settings'],
    scope: string, session: string, private readonly messageId: string) {
    this.#key = 'codeagent.run.' + scope + '.' + session
  }

  restore(previousId: string | undefined, turn: State) {
    if (!this.enabled || !previousId) return
    const result = this.settings.get(this.#key, { parse: value => savedRun.safeParse(value) })
    if (!result?.success || result.data.messageId !== previousId) return
    const prior = result.data
    turn.plan = prior.plan
    turn.repairAttemptsUsed = prior.repairs
    turn.repairHalted = prior.halted
    this.actions.push(...prior.actions)
    return { ...prior, checks: prior.checks.map(line => 'Historical only · ' + line) }
  }

  snapshot(turn: State) {
    if (!this.enabled) return
    this.settings.set(this.#key, {
      messageId: this.messageId,
      plan: turn.plan.slice(0, 100).map(item => ({ ...item, title: redact.redactText(item.title).slice(0, 300) })),
      repairs: turn.repairAttemptsUsed, halted: !!turn.repairHalted, patches: turn.patchIds.slice(-100),
      inFlight: [...this.pending.values()].slice(-12), actions: this.actions.slice(-12), checks: this.checks.slice(-16)
    })
  }

  proposed(paths: string[]) {
    // A second edit can invalidate results for earlier dependencies as well.
    this.checks.length = 0
    this.#results.clear()
    this.#awaitingOwners = true
    for (const path of paths) this.#files.add(path)
  }

  applied(owners: Iterable<string>) {
    if (!this.enabled) return new Set(owners)
    for (const dir of owners) this.#owners.add(dir)
    this.#awaitingOwners = false
    return new Set(this.#owners)
  }

  recordCheck(project: string, stage: string, result: string) {
    const stages = this.#results.get(project) ?? new Map<string, string>()
    stages.set(stage, result)
    this.#results.set(project, stages)
    const entry = redact.redactText(project).slice(0, 220) + ' · ' + stage + ' — '
    const old = this.checks.findIndex(line => line.startsWith(entry))
    if (old >= 0) this.checks.splice(old, 1)
    this.checks.push(entry + result)
  }

  #handoff(turn: State, statuses: string[], interrupted: boolean) {
    if (!statuses.length) return []
    const blockers: string[] = []
    if (interrupted || this.pending.size || this.timedOut || turn.repairHalted) blockers.push('run interrupted')
    if (statuses.some(status => status !== 'applied')) blockers.push('pending or reverted edits')
    if (this.#awaitingOwners || !this.#owners.size) blockers.push('project coverage unknown')
    if (this.reviewCount) blockers.push('inspect local review findings')
    for (const project of this.#owners) {
      const missing = ['build','test'].filter(stage => this.#results.get(project)?.get(stage) !== 'passed')
      if (missing.length) blockers.push(redact.redactText(project).slice(0,120) + ' needs a passing ' + missing.join(' and '))
    }
    for (const [project, stages] of this.#results) {
      for (const [stage, result] of stages) {
        if (result !== 'passed' && result !== 'skipped' && stage !== 'verification') {
          blockers.push(redact.redactText(project).slice(0,120) + ' · ' + stage + ' ' + result)
        }
      }
    }
    const summary = blockers.length
      ? 'Review required · ' + blockers.slice(0,6).join(', ') + (blockers.length > 6 ? ' and ' + (blockers.length - 6) + ' more' : '')
      : 'Local build and test passed for ' + this.#owners.size + ' affected project(s). CI and deployment are separate.'
    return ['Proposed files (' + this.#files.size + ') · ' + [...this.#files].slice(0,8).map(file => redact.redactText(file).slice(0,110)).join(', ') +
      (this.#files.size > 8 ? ' …' : ''), summary]
  }

  report(turn: State, patchStatuses: string[], maxRepairs: number, interrupted = false) {
    if (!this.enabled) return ''
    const plan = turn.plan.length ? [turn.plan.filter(item => item.status === 'done').length + '/' + turn.plan.length + ' steps marked done by the model'] : []
    const edits = patchStatuses.length ? ['Patch review · ' + patchStatuses.join(', ')] : ['No patch proposed this turn']
    const checks = this.checks.length ? this.checks.slice(-16) : ['No completed verification recorded for the current edits']
    const workers = this.workerCalls ? [this.workerCalls + ' worker model requests'] : []
    const review = this.reviewCount ? ['Local review · ' + this.reviewCount + ' findings across proposals. Inspect Changes for details.'] : []
    return '\n\n**Engineering report**\n' + [...plan, ...edits, ...this.#handoff(turn,patchStatuses,interrupted), ...review, ...checks, ...workers,
      'Repair attempts · ' + turn.repairAttemptsUsed + '/' + maxRepairs,
      ...(turn.repairHalted ? ['Repair paused for review'] : []),
      ...(this.pending.size ? ['Interrupted actions · check the workspace before retrying'] : [])
    ].map(line => '- ' + line.replace(/[\r\n<>[\]_*]/g, ' ')).join('\n')
  }

  total(coordinator: TokenUsage): TokenUsage {
    return {
      inputTokens: coordinator.inputTokens + this.usage.inputTokens,
      outputTokens: coordinator.outputTokens + this.usage.outputTokens,
      totalTokens: (coordinator.totalTokens || coordinator.inputTokens + coordinator.outputTokens) + this.usage.totalTokens
    }
  }
}
