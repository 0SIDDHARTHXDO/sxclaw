import { describe, expect, it } from 'vitest'
import { estimateForIntent } from './estimate'
import { bucketForSteps } from '../../command/estimateModel'

describe('estimateForIntent', () => {
  it('returns null for empty or too-short intent', () => {
    expect(estimateForIntent('')).toBeNull()
    expect(estimateForIntent('  ')).toBeNull()
    expect(estimateForIntent('hi')).toBeNull()
  })

  it('is deterministic for the same input', () => {
    const a = estimateForIntent('organise my downloads folder')
    const b = estimateForIntent('organise my downloads folder')
    expect(a).toEqual(b)
  })

  it('detects capability classes from keywords in display order', () => {
    const e = estimateForIntent('download the invoice pdf files and email me the spreadsheet')
    expect(e).not.toBeNull()
    expect(e?.capabilities).toEqual(['files', 'spreadsheet', 'email'])
  })

  it('flags custody when the task drives the computer', () => {
    expect(estimateForIntent('open the browser and click through the form')?.usesComputer).toBe(true)
    expect(estimateForIntent('run the npm build script')?.usesComputer).toBe(true)
    expect(estimateForIntent('summarise this paragraph of text for me')?.usesComputer).toBe(false)
  })

  it('flags an approval for sensitive verbs', () => {
    expect(estimateForIntent('delete the old backups')?.willAsk).toBe(true)
    expect(estimateForIntent('send the report to my manager')?.willAsk).toBe(true)
    expect(estimateForIntent('list the largest items on disk')?.willAsk).toBe(false)
  })

  it('grows the step count with capabilities, length, and context', () => {
    const small = estimateForIntent('rename a file')
    const big = estimateForIntent(
      'download every invoice pdf, open the browser to research each vendor, and build a budget spreadsheet',
      6,
    )
    expect(small).not.toBeNull()
    expect(big).not.toBeNull()
    expect(big!.steps).toBeGreaterThan(small!.steps)
    expect(big!.steps).toBeLessThanOrEqual(40)
  })

  it('keeps the minute range consistent with the step bucket', () => {
    const e = estimateForIntent('open the browser and research five competitors then build a comparison spreadsheet', 4)
    expect(e).not.toBeNull()
    expect(e!.minMinutes).toBeLessThanOrEqual(e!.maxMinutes)
    // multi/long buckets never report "under 1 minute"
    if (bucketForSteps(e!.steps) !== 'quick') {
      expect(e!.maxMinutes).toBeGreaterThanOrEqual(1)
    }
  })
})
