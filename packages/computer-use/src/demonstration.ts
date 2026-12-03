import type { SkillStep } from './skills'
import { LOOP_CAPS } from './types'

export interface DemoEvent {
  readonly at: number
  readonly kind: 'click' | 'type' | 'key' | 'scroll'
  readonly args: Readonly<Record<string, unknown>>
  readonly targetHint?: string
}

export interface DemoSegment {
  readonly action: string
  readonly args: Record<string, unknown>
  readonly expected: string
  readonly at: number
}

const MERGE_WINDOW_MS = 350

/**
 * Demonstration segmentation (Phase 10). Turns a raw captured input stream
 * into semantic actions: consecutive keystrokes merge into one type step,
 * consecutive scrolls merge, clicks stay distinct.
 */
export function segmentDemonstration(events: readonly DemoEvent[]): DemoSegment[] {
  const segments: DemoSegment[] = []
  for (const event of events) {
    const previous = segments[segments.length - 1]
    if (event.kind === 'type' && previous?.action === 'type' && event.at - previous.at <= MERGE_WINDOW_MS) {
      segments[segments.length - 1] = {
        ...previous,
        args: {
          ...previous.args,
          text: `${String(previous.args.text ?? '')}${String(event.args.text ?? '')}`.slice(0, LOOP_CAPS.typeTextLimit)
        }
      }
      continue
    }
    if (event.kind === 'scroll' && previous?.action === 'scroll' && event.at - previous.at <= MERGE_WINDOW_MS) {
      const merged = clampScroll(Number(previous.args.amount ?? 0) + Number(event.args.amount ?? 0))
      segments[segments.length - 1] = { ...previous, args: { ...previous.args, amount: merged } }
      continue
    }
    if (event.kind === 'click') {
      segments.push({
        action: 'left_click',
        args: { ...event.args, ...(event.targetHint !== undefined ? { target_hint: event.targetHint } : {}) },
        expected: `The control${event.targetHint !== undefined ? ` "${event.targetHint}"` : ''} responds to the click.`,
        at: event.at
      })
      continue
    }
    if (event.kind === 'key') {
      const combo = String(event.args.combo ?? '').trim().toLowerCase()
      segments.push({
        action: 'key',
        args: { combo },
        expected: `The ${combo} shortcut takes effect.`,
        at: event.at
      })
      continue
    }
    if (event.kind === 'type') {
      const text = String(event.args.text ?? '').slice(0, LOOP_CAPS.typeTextLimit)
      segments.push({
        action: 'type',
        args: { text },
        expected: `The focused field contains the typed text.`,
        at: event.at
      })
      continue
    }
    if (event.kind === 'scroll') {
      segments.push({
        action: 'scroll',
        args: { amount: clampScroll(Number(event.args.amount ?? 0)) },
        expected: 'The view scrolls.',
        at: event.at
      })
    }
  }
  return segments
}

/**
 * Demonstration abstraction (Phase 10). Converts segments into skill steps,
 * replacing sensitive values (credentials, tokens) with parameter references
 * via `parameterize`. Everything the parameterizer does not claim stays
 * literal. Doc-derived steps are never auto-promoted — callers own validation.
 */
export function abstractToSkillSteps(
  segments: readonly DemoSegment[],
  parameterize?: (value: string) => string | null
): SkillStep[] {
  return segments.map((segment) => {
    const args: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(segment.args)) {
      if (typeof value === 'string' && parameterize !== undefined) {
        const replacement = parameterize(value)
        if (replacement !== null) {
          args[key] = `{{${replacement}}}`
          continue
        }
      }
      args[key] = value
    }
    return { action: segment.action, args, expected: segment.expected }
  })
}

function clampScroll(amount: number): number {
  if (!Number.isFinite(amount)) return 0
  return Math.max(-10, Math.min(10, Math.round(amount)))
}
