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
  patches: z.array(z.uuid()).max(100),
  // Only scoped hashes are persisted, never a failure log or task arguments.
  failures: z.array(z.tuple([z.string().regex(/^[a-f0-9]{64}$/),z.string().regex(/^[a-f0-9]{64}$/)])).max(10).default([])
})
type State = { plan: CodeAgentPlanItem[]; repairAttemptsUsed: number; repairHalted?: boolean; patchIds: string[]; verifyFailures?: Map<string,Set<string>> }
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
  readonly #receipts = new Map<string, string>()
  get checks() { return [...this.#receipts.values()] }
  readonly #owners = new Set<string>()
  readonly #results = new Map<string, Map<string, string>>()
  readonly #files = new Set<string>()
  readonly #consumers = new Set<string>()
  #partialImpact = false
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
    const { failures, ...context } = prior
    for (const [scope,key] of failures) {
      const entries = turn.verifyFailures?.get(scope) ?? new Set<string>()
      turn.verifyFailures?.set(scope,entries.add(key))
    }
    return { ...context, checks: prior.checks.map(line => 'Historical only · ' + line) }
  }

  snapshot(turn: State) {
    if (!this.enabled) return
    this.settings.set(this.#key, {
      messageId: this.messageId,
      plan: turn.plan.slice(0, 100).map(item => ({ ...item, title: redact.redactText(item.title).slice(0, 300) })),
      repairs: turn.repairAttemptsUsed, halted: !!turn.repairHalted, patches: turn.patchIds.slice(-100),
      failures: [...(turn.verifyFailures ?? [])].flatMap(([scope,keys]) => [...keys].map(key => [scope,key])).slice(-10),
      inFlight: [...this.pending.values()].slice(-12), actions: this.actions.slice(-12), checks: this.checks.slice(-16)
    })
  }

  proposed(paths: string[]) {
    // A second edit can invalidate results for earlier dependencies as well.
    this.#receipts.clear()
    this.#results.clear()
    this.#awaitingOwners = true
    for (const path of paths) this.#files.add(path)
  }

  applied(owners: Iterable<string>, impact?: {projects:string[]; partial:boolean}) {
    if (!this.enabled) return new Set(owners)
    const direct = new Set(owners)
    this.#partialImpact ||= !!impact?.partial
    for (const dir of impact?.projects ?? []) {
      if (!direct.has(dir)) this.#consumers.add(dir)
      this.#owners.add(dir)
    }
    for (const dir of direct) this.#owners.add(dir)
    this.#awaitingOwners = false
    return new Set([...(impact?.projects ?? []),...this.#owners])
  }

  recordCheck(project: string, stage: string, result: string) {
    const stages = this.#results.get(project) ?? new Map<string, string>()
    const key = (name: string) => JSON.stringify([project, name])
    // An interrupted verification invalidates previous successful checks.
    // Retrying a single stage must not revive an older build or test.
    if (stage === 'verification') {
      for (const name of ['typecheck', 'lint', 'build', 'test']) {
        stages.delete(name)
        this.#receipts.delete(key(name))
      }
    } else if (['typecheck', 'lint', 'build', 'test'].includes(stage)) {
      stages.delete('verification')
      this.#receipts.delete(key('verification'))
    }
    stages.set(stage, result)
    this.#results.set(project, stages)
    const entry = redact.redactText(project).slice(0, 190) + ' · ' + stage + ' — ' + result
    this.#receipts.delete(key(stage))
    this.#receipts.set(key(stage), entry.slice(0, 300))
  }

  #handoff(turn: State, statuses: string[], interrupted: boolean) {
    if (!statuses.length) return []
    const blockers: string[] = []
    if (interrupted || this.pending.size || this.timedOut || turn.repairHalted) blockers.push('run interrupted')
    if (statuses.some(status => status !== 'applied')) blockers.push('pending or reverted edits')
    if (this.#awaitingOwners || !this.#owners.size) blockers.push('project coverage unknown')
    if (this.#partialImpact) blockers.push('partial import coverage, check downstream projects')
    if (this.reviewCount) blockers.push('inspect local review findings')
    for (const project of this.#owners) {
      const missing = ['build','test'].filter(stage => this.#results.get(project)?.get(stage) !== 'passed')
      if (missing.length) blockers.push(redact.redactText(project).slice(0,120) + ' needs a passing ' + missing.join(' and '))
    }
    for (const [project, stages] of this.#results) {
      for (const [stage, result] of stages) {
        if (result !== 'passed' && result !== 'skipped') {
          blockers.push(redact.redactText(project).slice(0,120) + ' · ' + stage + ' ' + result)
        }
      }
    }
    const summary = blockers.length
      ? 'Review required · ' + blockers.slice(0,6).join(', ') + (blockers.length > 6 ? ' and ' + (blockers.length - 6) + ' more' : '')
      : 'Local build and test passed for ' + this.#owners.size + ' affected project(s). CI and deployment are separate.'
    const dependents = this.#consumers.size ? ['Dependent projects (' + this.#consumers.size + ') · ' +
      [...this.#consumers].slice(0,8).map(dir => redact.redactText(dir).slice(0,110)).join(', ')] : []
    return [...dependents,'Proposed files (' + this.#files.size + ') · ' + [...this.#files].slice(0,8).map(file => redact.redactText(file).slice(0,110)).join(', ') +
      (this.#files.size > 8 ? ' …' : ''), summary]
  }

  report(turn: State, patchStatuses: string[], maxRepairs: number, interrupted = false) {
    if (!this.enabled) return ''
    const plan = turn.plan.length ? [turn.plan.filter(item => item.status === 'done').length + '/' + turn.plan.length + ' steps marked done by the model'] : []
    const edits = patchStatuses.length ? ['Patch review · ' + patchStatuses.join(', ')] : ['No patch proposed this turn']
    // Show actual results before filling the remaining space with skip reasons.
    // Otherwise four projects without lint can hide the fifth project's tests.
    const receipts = this.checks
    const performed = receipts.filter(line => !line.endsWith(' — skipped'))
    const skipped = receipts.filter(line => line.endsWith(' — skipped'))
    const checks = receipts.length ? [...performed, ...skipped].slice(0, 16) : ['No completed verification recorded for the current edits']
    if (receipts.length > 16) checks.push((receipts.length - 16) + ' additional check results omitted')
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
