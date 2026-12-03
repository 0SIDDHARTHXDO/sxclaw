// Mock-runtime estimator (PRD §16.5). Development-only, deterministic heuristic that turns
// an intent sentence into a Scope Meter estimate so the Composer, Scope Meter, and estimate
// preview can be built and tested before the real agent runtime returns estimates. Pure +
// DOM-free (node vitest env). Keyword scan -> capability classes + a step count -> bucket.
import type { CapabilityClass, Estimate } from '../../command/estimateModel'
import { bucketForSteps } from '../../command/estimateModel'

interface CapabilitySignal {
  capability: CapabilityClass
  pattern: RegExp
}

// Order here is the display order in the estimate preview (§9.3).
const CAPABILITY_SIGNALS: CapabilitySignal[] = [
  { capability: 'files', pattern: /\b(file|files|folder|download|rename|organi[sz]e|move|copy|pdf|document|photo|image)/i },
  { capability: 'browser', pattern: /\b(browser|web|online|scrape|website|url|http|google|research|search)/i },
  { capability: 'spreadsheet', pattern: /\b(spreadsheet|excel|csv|table|sheet|expense|invoice|budget|report)/i },
  { capability: 'email', pattern: /\b(email|e-mail|mail|inbox|gmail|reply|compose)/i },
  { capability: 'terminal', pattern: /\b(terminal|command|script|npm|git|build|deploy|install|compile)/i },
]

const COMPUTER_PATTERN = /\b(click|type|fill|form|screen|app|window|desktop|browser|open)/i
const APPROVAL_PATTERN = /\b(delete|remove|send|pay|payment|purchase|buy|transfer|email|publish|share)/i

/** Estimate a task from its intent text (+ how many context items are attached). */
export function estimateForIntent(intent: string, contextCount = 0): Estimate | null {
  const text = intent.trim()
  if (text.length < 3) return null

  const capabilities = CAPABILITY_SIGNALS.filter((s) => s.pattern.test(text)).map((s) => s.capability)
  const words = text.split(/\s+/).length

  // Base 2 steps + 2 per capability + one per ~6 words + one per two context items.
  let steps = 2 + capabilities.length * 2 + Math.floor(words / 6) + Math.floor(contextCount / 2)
  steps = Math.max(1, Math.min(40, steps))

  const usesComputer = COMPUTER_PATTERN.test(text) || capabilities.includes('terminal')
  const willAsk = APPROVAL_PATTERN.test(text)

  return { steps, ...minutesForSteps(steps), usesComputer, willAsk, capabilities }
}
/** Steps -> a whole-minute time range, widening with the bucket (§13.6). */
function minutesForSteps(steps: number): { minMinutes: number; maxMinutes: number } {
  switch (bucketForSteps(steps)) {
    case 'quick':
      return { minMinutes: 0, maxMinutes: 0 }
    case 'short':
      return { minMinutes: 1, maxMinutes: 5 }
    case 'multi':
      return { minMinutes: 5, maxMinutes: 15 }
    case 'long':
      return { minMinutes: 15, maxMinutes: Math.max(20, steps) }
  }
}
