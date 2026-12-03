import { abstractToSkillSteps, segmentDemonstration, type DemoEvent, type DemoSegment } from './demonstration'
import { wilsonLowerBound, type SkillRecord, type SkillStatus, type SkillStep } from './skills'

/**
 * Skill capture (Phase 10). Records the operator's executed actions during a
 * live session and synthesizes a draft skill from a completed task — the
 * "learn from doing" path. Sensitive values are parameterized at capture
 * time by the caller's policy; nothing is stored verbatim unless the caller
 * allows it.
 */
export class SkillCapture {
  readonly #events: DemoEvent[] = []
  #startedAt: number | null = null

  begin(at = Date.now()): void {
    this.#startedAt = at
    this.#events.length = 0
  }

  recordAction(input: {
    readonly name: string
    readonly args: Record<string, unknown>
    readonly at?: number
  }): void {
    if (this.#startedAt === null) return
    const kind = demoKindFor(input.name)
    if (kind === null) return // observe/terminal actions are not replayable
    this.#events.push({
      at: input.at ?? Date.now(),
      kind,
      args: input.args,
      ...(typeof input.args.target_hint === 'string' ? { targetHint: input.args.target_hint as string } : {})
    })
  }

  get recording(): boolean {
    return this.#startedAt !== null
  }

  get eventCount(): number {
    return this.#events.length
  }

  segments(): readonly DemoSegment[] {
    return segmentDemonstration(this.#events)
  }

  /**
   * Synthesize a draft skill. Returns null when there is nothing replayable
   * (observe-only sessions). Drafts start at 'draft' status; promotion goes
   * through SkillStore validation — never automatic.
   */
  synthesize(input: {
    readonly id: string
    readonly name: string
    readonly app: string
    readonly minTier: 'click' | 'full'
    readonly parameterize?: (value: string) => string | null
  }): SkillRecord | null {
    const segments = this.segments()
    if (segments.length === 0) return null
    const steps: SkillStep[] = abstractToSkillSteps(segments, input.parameterize)
    return {
      id: input.id,
      name: input.name,
      app: input.app,
      minTier: input.minTier,
      status: 'draft',
      steps,
      successCount: 0,
      trialCount: 0
    }
  }

  reset(): void {
    this.#startedAt = null
    this.#events.length = 0
  }
}

/** Default sensitivity policy: type events with credential-shaped text become vault parameters. */
export const defaultParameterize = (value: string): string | null => {
  if (value.length === 0) return null
  if (/(?:password|passcode|pin|otp|token|secret|api[_-]?key)/iu.test(value)) return 'credential'
  return null
}

export function skillConfidence(skill: SkillRecord): number {
  return wilsonLowerBound(skill.successCount, skill.trialCount)
}

export function statusSummary(status: SkillStatus): string {
  switch (status) {
    case 'draft': return 'Draft — never auto-executed.'
    case 'candidate': return 'Candidate — replaying in shadow mode.'
    case 'validated': return 'Validated — eligible for promotion.'
    case 'promoted': return 'Promoted — available for retrieval.'
    case 'quarantined': return 'Quarantined — failing its prerequisites.'
  }
}

function demoKindFor(name: string): DemoEvent['kind'] | null {
  switch (name) {
    case 'left_click':
    case 'right_click':
    case 'middle_click':
    case 'element_click':
      return 'click'
    case 'type':
      return 'type'
    case 'key':
      return 'key'
    case 'scroll':
      return 'scroll'
    default:
      return null
  }
}
