import { describe, it, expect } from 'vitest'
import {
  matchDiagnostics,
  groupDiagnostics,
  primaryFailure,
  summarizeDiagnostics,
  diffAgainstBaseline,
  assessFlakiness,
  describeCategory,
  errorMapCoverage,
  ERROR_RULES
} from './error-map'

describe('matchDiagnostics', () => {
  it('returns nothing for empty or whitespace-only text', () => {
    expect(matchDiagnostics('')).toEqual([])
    expect(matchDiagnostics('   \n\t  \n')).toEqual([])
  })

  it('matches a TypeScript module error and parses its colon location', () => {
    const matches = matchDiagnostics("src/app.ts:3:10 - error TS2307: Cannot find module './db'")
    expect(matches).toHaveLength(1)
    const [only] = matches
    expect(only?.ruleId).toBe('TS2307')
    expect(only?.category).toBe('import')
    expect(only?.file).toBe('src/app.ts')
    expect(only?.line).toBe(3)
    expect(only?.autoFixable).toBe(false)
    expect(only?.typicallyPreExisting).toBe(false)
  })

  it('parses the parenthesised TypeScript location shape', () => {
    const matches = matchDiagnostics("src/app.ts(14,7): error TS2322: Type 'string' is not assignable to type 'number'")
    expect(matches).toHaveLength(1)
    expect(matches[0]?.ruleId).toBe('TS2322')
    expect(matches[0]?.category).toBe('type')
    expect(matches[0]?.file).toBe('src/app.ts')
    expect(matches[0]?.line).toBe(14)
  })
  it('reports only the matched signature as the message, never the whole line (credential safety)', () => {
    const matches = matchDiagnostics(
      "src/app.ts:3:10 - error TS2307: Cannot find module './db' AWS_SECRET_ACCESS_KEY=abcd1234TOPSECRET"
    )
    expect(matches).toHaveLength(1)
    const message = matches[0]?.message ?? ''
    expect(message).toContain('TS2307')
    expect(message).not.toContain('AWS_SECRET_ACCESS_KEY')
    expect(message).not.toContain('TOPSECRET')
  })

  it('keeps one diagnostic per line, preferring the longest (most specific) match', () => {
    // ECONNREFUSED (generic network) and PG_CONN_REFUSED (Postgres) both match
    // this line; the Postgres rule matches a longer span and must win.
    const matches = matchDiagnostics('Error: connect ECONNREFUSED 127.0.0.1:5432')
    expect(matches).toHaveLength(1)
    expect(matches[0]?.ruleId).toBe('PG_CONN_REFUSED')
    expect(matches[0]?.category).toBe('database')
  })

  it('returns matches in source order (earliest offset first)', () => {
    const log = [
      "first.ts:1:1 - error TS2322: Type 'a' is not assignable to type 'b'",
      "second.ts:2:1 - error TS2304: Cannot find name 'z'"
    ].join('\n')
    const matches = matchDiagnostics(log)
    expect(matches).toHaveLength(2)
    const [a, b] = matches
    expect(a?.ruleId).toBe('TS2322')
    expect(b?.ruleId).toBe('TS2304')
    expect(a!.offset).toBeLessThan(b!.offset)
  })
  it('caps the result count at the requested limit, keeping the earliest', () => {
    const log = [
      "a.ts:1:1 - error TS2304: Cannot find name 'a'",
      "b.ts:2:1 - error TS2304: Cannot find name 'b'",
      "c.ts:3:1 - error TS2304: Cannot find name 'c'"
    ].join('\n')
    const matches = matchDiagnostics(log, { limit: 2 })
    expect(matches).toHaveLength(2)
    expect(matches[0]?.file).toBe('a.ts')
    expect(matches[1]?.file).toBe('b.ts')
  })

  it('filters rules by language, keeping only rules for that language', () => {
    const log = [
      "error TS2304: Cannot find name 'foo'",
      "ModuleNotFoundError: No module named 'requests'"
    ].join('\n')
    expect(matchDiagnostics(log)).toHaveLength(2)

    const py = matchDiagnostics(log, { language: 'py' })
    expect(py).toHaveLength(1)
    expect(py[0]?.ruleId).toBe('PY_MODULE_NOT_FOUND')

    const ts = matchDiagnostics(log, { language: 'ts' })
    expect(ts).toHaveLength(1)
    expect(ts[0]?.ruleId).toBe('TS2304')
  })
})

describe('groupDiagnostics', () => {
  it('returns nothing for no matches', () => {
    expect(groupDiagnostics([])).toEqual([])
  })

  it('collapses matches by rule, counts them, collects files, sorts by count desc', () => {
    const log = [
      "a.ts:1:1 - error TS2304: Cannot find name 'foo'",
      "b.ts:2:1 - error TS2304: Cannot find name 'bar'",
      "c.ts:3:5 - error TS2322: Type 'string' is not assignable to type 'number'"
    ].join('\n')
    const groups = groupDiagnostics(matchDiagnostics(log))
    expect(groups).toHaveLength(2)
    expect(groups[0]?.ruleId).toBe('TS2304')
    expect(groups[0]?.count).toBe(2)
    expect(groups[0]?.category).toBe('type')
    expect(groups[0]?.files).toEqual(expect.arrayContaining(['a.ts', 'b.ts']))
    expect(groups[1]?.ruleId).toBe('TS2322')
    expect(groups[1]?.count).toBe(1)
    expect(groups[1]?.files).toEqual(['c.ts'])
  })
  it('caps the collected file list at 8 even when more files are affected', () => {
    const log = Array.from(
      { length: 9 },
      (_unused, i) => `f${i}.ts:1:1 - error TS2304: Cannot find name 'x'`
    ).join('\n')
    const groups = groupDiagnostics(matchDiagnostics(log))
    expect(groups).toHaveLength(1)
    expect(groups[0]?.count).toBe(9)
    expect(groups[0]?.files).toHaveLength(8)
  })
})

describe('primaryFailure', () => {
  it('returns null for no matches', () => {
    expect(primaryFailure([])).toBeNull()
  })

  it('returns the earliest match by offset', () => {
    const log = [
      "first.ts:1:1 - error TS2322: Type 'a' is not assignable to type 'b'",
      "second.ts:2:1 - error TS2304: Cannot find name 'z'"
    ].join('\n')
    const matches = matchDiagnostics(log)
    const root = primaryFailure(matches)
    expect(root?.ruleId).toBe('TS2322')
    expect(root?.offset).toBe(Math.min(...matches.map((m) => m.offset)))
  })
})

describe('summarizeDiagnostics', () => {
  it('describes an empty result honestly', () => {
    const summary = summarizeDiagnostics([])
    expect(summary.total).toBe(0)
    expect(summary.distinct).toBe(0)
    expect(summary.rootCause).toBeNull()
    expect(summary.preExistingLikely).toBe(false)
    expect(summary.autoFixableCount).toBe(0)
    expect(summary.text).toContain('No known error signature')
  })

  it('summarises totals, distinct signatures, and the root cause', () => {
    const log = [
      "first.ts:1:1 - error TS2322: Type 'a' is not assignable to type 'b'",
      "second.ts:2:1 - error TS2304: Cannot find name 'z'"
    ].join('\n')
    const summary = summarizeDiagnostics(matchDiagnostics(log))
    expect(summary.total).toBe(2)
    expect(summary.distinct).toBe(2)
    expect(summary.rootCause?.ruleId).toBe('TS2322')
    expect(summary.text).toContain('Start here')
  })
  it('flags preExistingLikely when every match is typically pre-existing', () => {
    const matches = matchDiagnostics('● Button › handles a click')
    expect(matches).toHaveLength(1)
    expect(matches[0]?.ruleId).toBe('JEST_FAIL')
    const summary = summarizeDiagnostics(matches)
    expect(summary.preExistingLikely).toBe(true)
    expect(summary.text).toContain('pre-existing')
  })

  it('counts auto-fixable diagnostics', () => {
    const matches = matchDiagnostics('Error [ERR_REQUIRE_ESM]: require() of an ES Module is not supported')
    expect(matches.some((m) => m.autoFixable)).toBe(true)
    const summary = summarizeDiagnostics(matches)
    expect(summary.autoFixableCount).toBeGreaterThanOrEqual(1)
    expect(summary.text).toContain('mechanical fix')
  })
})

describe('diffAgainstBaseline', () => {
  it('classifies a mix of new and fixed failures as mixed', () => {
    const d = diffAgainstBaseline(['a', 'b', 'c'], ['b', 'c', 'd'])
    expect(d.newFailures).toEqual(['d'])
    expect(d.fixed).toEqual(['a'])
    expect(d.stillFailing).toEqual(['b', 'c'])
    expect(d.preExisting).toEqual(['b', 'c'])
    expect(d.verdict).toBe('mixed')
  })

  it('calls a strictly new failure a regression', () => {
    const d = diffAgainstBaseline(['a'], ['a', 'b'])
    expect(d.verdict).toBe('regression')
    expect(d.newFailures).toEqual(['b'])
    expect(d.text).toContain('regression')
  })

  it('calls a strictly resolved failure an improvement', () => {
    const d = diffAgainstBaseline(['a', 'b'], ['a'])
    expect(d.verdict).toBe('improvement')
    expect(d.fixed).toEqual(['b'])
  })

  it('calls an unchanged failing set unchanged', () => {
    const d = diffAgainstBaseline(['a'], ['a'])
    expect(d.verdict).toBe('unchanged')
    expect(d.stillFailing).toEqual(['a'])
  })

  it('handles the empty-before-and-after case', () => {
    const d = diffAgainstBaseline([], [])
    expect(d.verdict).toBe('unchanged')
    expect(d.text).toContain('Nothing was failing before or after.')
  })
})
describe('assessFlakiness', () => {
  it('needs at least two runs', () => {
    expect(assessFlakiness([]).verdict).toBe('insufficient-runs')
    expect(assessFlakiness([false]).verdict).toBe('insufficient-runs')
    expect(assessFlakiness([false]).flaky).toBe(false)
  })

  it('recognises a consistently passing suite', () => {
    const r = assessFlakiness([true, true, true])
    expect(r.verdict).toBe('consistently-passing')
    expect(r.consistent).toBe(true)
    expect(r.flaky).toBe(false)
  })

  it('recognises a consistently failing suite as safe to fix', () => {
    const r = assessFlakiness([false, false, false])
    expect(r.verdict).toBe('consistently-failing')
    expect(r.consistent).toBe(true)
    expect(r.flaky).toBe(false)
  })

  it('flags a mixed pass/fail record as flaky', () => {
    const r = assessFlakiness([true, false, true])
    expect(r.verdict).toBe('flaky')
    expect(r.flaky).toBe(true)
    expect(r.consistent).toBe(false)
    expect(r.text).toContain('flaky')
  })
})

describe('describeCategory', () => {
  it('maps known categories to human labels', () => {
    expect(describeCategory('syntax')).toBe('Syntax')
    expect(describeCategory('type')).toBe('Types')
    expect(describeCategory('port')).toBe('Ports')
    expect(describeCategory('git')).toBe('Version control')
    expect(describeCategory('security')).toBe('Security')
  })

  it('describes every category the rule table actually uses (drift guard)', () => {
    const used = new Set(ERROR_RULES.map((rule) => rule.category))
    for (const category of used) {
      const label = describeCategory(category)
      expect(typeof label).toBe('string')
      expect(label.length).toBeGreaterThan(0)
    }
  })
})
describe('errorMapCoverage', () => {
  it('counts every rule exactly once across categories', () => {
    const coverage = errorMapCoverage()
    const total = coverage.reduce((sum, entry) => sum + entry.rules, 0)
    expect(total).toBe(ERROR_RULES.length)
  })

  it('is sorted by rule count descending with a positive count per category', () => {
    const coverage = errorMapCoverage()
    for (let i = 1; i < coverage.length; i += 1) {
      expect(coverage[i - 1]!.rules).toBeGreaterThanOrEqual(coverage[i]!.rules)
    }
    for (const entry of coverage) {
      expect(entry.rules).toBeGreaterThan(0)
      expect(describeCategory(entry.category).length).toBeGreaterThan(0)
    }
  })

  it('covers exactly the categories present in the rule table', () => {
    const fromCoverage = new Set(errorMapCoverage().map((entry) => entry.category))
    const fromRules = new Set(ERROR_RULES.map((rule) => rule.category))
    expect(fromCoverage).toEqual(fromRules)
  })
})






