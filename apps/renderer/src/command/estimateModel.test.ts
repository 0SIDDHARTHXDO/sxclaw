import { describe, expect, it } from 'vitest'
import {
  bucketForSteps,
  litTickCount,
  scopeMeterModel,
  bucketWord,
  minutesPhrase,
  listPhrase,
  scopeMeterLabel,
  estimateStepsPhrase,
  estimatePreviewCapabilities,
  estimateAriaLabel,
  estimateSummaryText,
  SCOPE_TICK_COUNT,
  type Estimate,
} from './estimateModel'

function est(over: Partial<Estimate> = {}): Estimate {
  return { steps: 8, minMinutes: 5, maxMinutes: 15, usesComputer: false, willAsk: false, capabilities: [], ...over }
}

describe('bucketForSteps', () => {
  it('maps step counts to the four buckets (§13.6)', () => {
    expect(bucketForSteps(1)).toBe('quick')
    expect(bucketForSteps(2)).toBe('quick')
    expect(bucketForSteps(3)).toBe('short')
    expect(bucketForSteps(6)).toBe('short')
    expect(bucketForSteps(7)).toBe('multi')
    expect(bucketForSteps(15)).toBe('multi')
    expect(bucketForSteps(16)).toBe('long')
    expect(bucketForSteps(99)).toBe('long')
  })
})

describe('litTickCount', () => {
  it('lights the per-bucket tick counts (§13.6)', () => {
    expect(litTickCount('quick')).toBe(3)
    expect(litTickCount('short')).toBe(6)
    expect(litTickCount('multi')).toBe(10)
    expect(litTickCount('long')).toBe(14)
  })
})
describe('scopeMeterModel', () => {
  it('returns 16 unlit ticks with no ask tick for a null estimate', () => {
    const m = scopeMeterModel(null)
    expect(m.ticks).toHaveLength(SCOPE_TICK_COUNT)
    expect(m.ticks.every((t) => !t.lit && !t.computer)).toBe(true)
    expect(m.askTick).toBe(false)
    expect(m.bucket).toBe('quick')
  })

  it('lights the bucket count and never marks computer without custody', () => {
    const m = scopeMeterModel(est({ steps: 10, usesComputer: false }))
    expect(m.bucket).toBe('multi')
    expect(m.ticks.filter((t) => t.lit)).toHaveLength(10)
    expect(m.ticks.some((t) => t.computer)).toBe(false)
  })

  it('marks the last lit tick as computer when custody is expected', () => {
    const m = scopeMeterModel(est({ steps: 10, usesComputer: true }))
    const lit = m.ticks.filter((t) => t.lit)
    expect(lit).toHaveLength(10)
    expect(lit[lit.length - 1]?.computer).toBe(true)
    expect(m.ticks.filter((t) => t.computer)).toHaveLength(1)
  })

  it('surfaces the ask tick when an approval is expected', () => {
    expect(scopeMeterModel(est({ willAsk: true })).askTick).toBe(true)
    expect(scopeMeterModel(est({ willAsk: false })).askTick).toBe(false)
  })
})

describe('phrases and labels', () => {
  it('bucketWord humanises the bucket (§9.13)', () => {
    expect(bucketWord('quick')).toBe('quick')
    expect(bucketWord('multi')).toBe('multi-step')
    expect(bucketWord('long')).toBe('long')
  })

  it('minutesPhrase handles ranges, singletons, and sub-minute', () => {
    expect(minutesPhrase(est({ minMinutes: 5, maxMinutes: 15 }))).toBe('5 to 15 minutes')
    expect(minutesPhrase(est({ minMinutes: 1, maxMinutes: 1 }))).toBe('1 minute')
    expect(minutesPhrase(est({ minMinutes: 3, maxMinutes: 3 }))).toBe('3 minutes')
    expect(minutesPhrase(est({ minMinutes: 0, maxMinutes: 0 }))).toBe('under 1 minute')
  })

  it('listPhrase joins the English way', () => {
    expect(listPhrase([])).toBe('')
    expect(listPhrase(['Files'])).toBe('Files')
    expect(listPhrase(['Files', 'Browser'])).toBe('Files and Browser')
    expect(listPhrase(['Files', 'Browser', 'Email'])).toBe('Files, Browser, and Email')
  })

  it('scopeMeterLabel and estimateStepsPhrase pluralise steps', () => {
    expect(scopeMeterLabel(est({ steps: 8, minMinutes: 5, maxMinutes: 15 }))).toBe('About 8 steps, 5 to 15 min')
    expect(scopeMeterLabel(est({ steps: 1, minMinutes: 0, maxMinutes: 0 }))).toBe('About 1 step, under 1 min')
    expect(estimateStepsPhrase(est({ steps: 1 }))).toBe('About 1 step')
    expect(estimateStepsPhrase(est({ steps: 4 }))).toBe('About 4 steps')
  })

  it('estimatePreviewCapabilities caps at five (§9.3)', () => {
    const caps = estimatePreviewCapabilities(
      est({ capabilities: ['files', 'browser', 'spreadsheet', 'email', 'terminal'] }),
    )
    expect(caps).toHaveLength(5)
  })

  it('estimateAriaLabel composes steps, minutes, capabilities, and the ask clause', () => {
    const label = estimateAriaLabel(est({ steps: 8, capabilities: ['files', 'email'], willAsk: true }))
    expect(label).toContain('about 8 steps, 5 to 15 minutes')
    expect(label).toContain('Uses Files and Email.')
    expect(label).toContain('Will ask before sending email.')
  })

  it('estimateAriaLabel uses the generic ask clause without email', () => {
    const label = estimateAriaLabel(est({ capabilities: ['files'], willAsk: true }))
    expect(label).toContain('Will ask before sensitive actions.')
  })

  it('estimateSummaryText matches the §9.13 exposed form', () => {
    expect(estimateSummaryText(est({ steps: 10, minMinutes: 5, maxMinutes: 15 }))).toBe(
      'Estimated: multi-step, 5 to 15 minutes',
    )
  })
})
