/**
 * Per-case test output parsing (Master PRD TST-001/002) — pure and deliberately narrow.
 *
 * Only formats that are machine-shaped are parsed:
 *  - TAP (`ok 1 - name`, `not ok 2 - name # SKIP …`)
 *  - Node's test runner spec reporter (`✔ name`, `✖ name`, `﹣ name`)
 *  - pytest verbose (`path::test PASSED|FAILED|SKIPPED|ERROR`)
 *
 * Everything else returns `format: 'unknown'` with no results — the UI must then say
 * "suite-level result only". No pass is ever invented from a successful exit code: the
 * caller compares `failed > 0` against the process state.
 */

export type TestCaseStatus = 'passed' | 'failed' | 'skipped'

export interface ParsedTestCase {
  readonly name: string
  readonly status: TestCaseStatus
  readonly detail: string | null
  /** Workspace-relative file when the format carries one (pytest), else null. */
  readonly file: string | null
  readonly line: number | null
}

export interface ParsedTestOutput {
  readonly format: 'tap' | 'node-spec' | 'pytest' | 'unknown'
  readonly results: readonly ParsedTestCase[]
  /** True when the result list was capped (output was huge). */
  readonly truncated: boolean
}

export const MAX_PARSED_CASES = 500

const stripAnsi = (value: string): string => value.replace(/\u001b\[[0-9;]*m/gu, '')

const cleanName = (value: string): string =>
  value.trim().replace(/\s+\(\d+(?:\.\d+)?\s*m?s\)$/u, '').replace(/\s*\[[^\]]*\]$/u, '').slice(0, 300)

/** pytest: `tests/test_x.py::test_y PASSED` plus a `[ 33%]` prefix. */
const parsePytest = (lines: readonly string[]): ParsedTestCase[] => {
  const results: ParsedTestCase[] = []
  for (const raw of lines) {
    const line = raw.replace(/^\[[^\]]*\]\s*/u, '')
    const match = /^(\S+?)(?:::(\S+))?\s+(PASSED|FAILED|SKIPPED|ERROR|XFAIL|XPASS)\b/u.exec(line)
    if (match === null) continue
    const file = match[1] ?? ''
    const testName = match[2] ?? ''
    if (!file.includes('/') && !file.toLowerCase().endsWith('.py')) continue
    const outcome = match[3] ?? ''
    const status: TestCaseStatus = outcome === 'PASSED' || outcome === 'XPASS'
      ? 'passed'
      : outcome === 'SKIPPED' || outcome === 'XFAIL'
        ? 'skipped'
        : 'failed'
    results.push({
      name: cleanName(testName.length > 0 ? `${file}::${testName}` : file),
      status,
      detail: null,
      file,
      line: null
    })
    if (results.length >= MAX_PARSED_CASES) break
  }
  return results
}

/** TAP 12/13 and Node's spec reporter symbols. */
const parseTapOrSpec = (lines: readonly string[]): ParsedTestCase[] => {
  const results: ParsedTestCase[] = []
  for (const raw of lines) {
    const line = raw.trimEnd()
    const tap = /^(not ok|ok)\s+\d+(?:\s*-\s*(.*?))?(?:\s*#\s*(SKIP|TODO)\b(.*))?$/iu.exec(line.trim())
    if (tap !== null) {
      const ok = tap[1]?.toLowerCase() === 'ok'
      const directive = tap[3]?.toUpperCase()
      const rawName = tap[2] ?? '(unnamed)'
      // `name # comment` is TAP's diagnostic form; only SKIP/TODO change the outcome.
      const commentAt = rawName.indexOf(' # ')
      const name = cleanName(commentAt >= 0 ? rawName.slice(0, commentAt) : rawName)
      results.push({
        name,
        status: directive === 'SKIP' || directive === 'TODO' ? 'skipped' : ok ? 'passed' : 'failed',
        detail: tap[4]?.trim() || (commentAt >= 0 ? rawName.slice(commentAt + 3).trim() : null),
        file: null,
        line: null
      })
      if (results.length >= MAX_PARSED_CASES) break
      continue
    }
    const spec = /^\s*([✔✖﹣])\s+(.+)$/u.exec(line)
    if (spec !== null) {
      results.push({
        name: cleanName(spec[2] ?? '(unnamed)'),
        status: spec[1] === '✔' ? 'passed' : spec[1] === '✖' ? 'failed' : 'skipped',
        detail: null,
        file: null,
        line: null
      })
      if (results.length >= MAX_PARSED_CASES) break
    }
  }
  return results
}

export function parseTestOutput(stdout: string): ParsedTestOutput {
  const text = stripAnsi(stdout)
  if (text.trim().length === 0) return { format: 'unknown', results: [], truncated: false }
  const lines = text.split(/\r?\n/u)
  const pytest = parsePytest(lines)
  if (pytest.length > 0) {
    return { format: 'pytest', results: pytest, truncated: pytest.length >= MAX_PARSED_CASES }
  }
  const tapOrSpec = parseTapOrSpec(lines)
  if (tapOrSpec.length > 0) {
    // Which name to report is a presentation detail; both derive from a machine line.
    const format = lines.some((line) => /^(not ok|ok)\s+\d+/iu.test(line.trim())) ? 'tap' : 'node-spec'
    return { format, results: tapOrSpec, truncated: tapOrSpec.length >= MAX_PARSED_CASES }
  }
  return { format: 'unknown', results: [], truncated: false }
}

/** Counts for the UI; `failed` wins over a zero exit code (see the panel). */
export function summarizeParsed(output: ParsedTestOutput): { passed: number; failed: number; skipped: number } {
  let passed = 0
  let failed = 0
  let skipped = 0
  for (const result of output.results) {
    if (result.status === 'passed') passed += 1
    else if (result.status === 'failed') failed += 1
    else skipped += 1
  }
  return { passed, failed, skipped }
}
