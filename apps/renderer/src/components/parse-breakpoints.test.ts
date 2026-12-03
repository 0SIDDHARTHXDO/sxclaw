import { describe, expect, it } from 'vitest'
import { parseBreakpointText } from './parse-breakpoints'

type ParsedItem = { line: number; condition: null; logMessage: null }

/** Shorthand: a path with plain line breakpoints in the current contract shape. */
const group = (path: string, lines: readonly number[]): { path: string; items: ParsedItem[] } => ({
  path,
  items: lines.map((line) => ({ line, condition: null, logMessage: null }))
})

/**
 * Independent re-implementation of the pre-extraction inline algorithm, kept
 * deliberately verbose so the PARITY test below fails loudly if the module's
 * behaviour ever drifts from the DebugPanel closure it replaced.
 */
function reference(input: string): { path: string; lines: number[] }[] {
  const grouped = new Map<string, number[]>()
  for (const raw of input.split('\n')) {
    const entry = raw.trim()
    if (entry.length === 0) continue
    const match = /^(.*):(\d+)$/u.exec(entry)
    if (match === null) continue
    const path = match[1]?.trim() ?? ''
    const line = Number.parseInt(match[2] ?? '', 10)
    if (path.length === 0 || !Number.isFinite(line) || line <= 0) continue
    grouped.set(path, [...(grouped.get(path) ?? []), line])
  }
  return [...grouped.entries()].map(([path, lines]) => ({ path, lines }))
}

describe('parseBreakpointText', () => {
  it('parses a single path:line entry', () => {
    expect(parseBreakpointText('scripts/build.ts:12')).toEqual([group('scripts/build.ts', [12])])
  })

  it('keeps distinct paths as separate groups in first-seen order', () => {
    expect(parseBreakpointText('a.ts:1\nb.ts:2')).toEqual([
      group('a.ts', [1]),
      group('b.ts', [2])
    ])
  })

  it('groups multiple lines for the same path in input order (no dedup)', () => {
    // A repeated line is intentionally NOT deduped — pinning the contract.
    expect(parseBreakpointText('a.ts:9\na.ts:1\na.ts:5\na.ts:5')).toEqual([
      group('a.ts', [9, 1, 5, 5])
    ])
  })

  it('skips blank and whitespace-only lines', () => {
    expect(parseBreakpointText('\n  \n\t\nsrc/x.ts:3\n\n')).toEqual([group('src/x.ts', [3])])
  })

  it('trims surrounding whitespace on each entry and path', () => {
    expect(parseBreakpointText('   scripts/x.ts:7   ')).toEqual([group('scripts/x.ts', [7])])
  })

  it('keeps a Windows drive-letter colon with the path (greedy match from the end)', () => {
    // The documented hazard: a naive split(":") would tear "C" off the path.
    expect(parseBreakpointText('C:\\proj\\app.ts:42')).toEqual([group('C:\\proj\\app.ts', [42])])
  })

  it('treats every colon but the last-before-digits as part of the path', () => {
    expect(parseBreakpointText('a:b:12')).toEqual([group('a:b', [12])])
  })

  it('drops lines with no trailing :number suffix', () => {
    expect(parseBreakpointText('justapath\nno-colon-here\nsrc/y.ts')).toEqual([])
  })

  it('rejects a zero or negative line number', () => {
    // ":0" is caught by the line<=0 guard; ":-3" never matches \d+ at all.
    expect(parseBreakpointText('a.ts:0\nb.ts:-3')).toEqual([])
  })

  it('drops an entry whose path is empty', () => {
    expect(parseBreakpointText(':12\n   :34')).toEqual([])
  })

  it('returns an empty list for empty or whitespace-only input', () => {
    expect(parseBreakpointText('')).toEqual([])
    expect(parseBreakpointText('   \n\t\n  ')).toEqual([])
  })

  it('tolerates CRLF line endings via the per-entry trim', () => {
    expect(parseBreakpointText('a.ts:1\r\nb.ts:2\r\n')).toEqual([
      group('a.ts', [1]),
      group('b.ts', [2])
    ])
  })

  it('matches the pre-extraction inline algorithm across a spread of inputs (parity guard)', () => {
    const samples = [
      '',
      '   ',
      'scripts/build.ts:12',
      'a.ts:1\nb.ts:2\nc.ts:3',
      'a.ts:9\na.ts:1\na.ts:5\na.ts:5',
      '\n  \n\tsrc/x.ts:3\n\n',
      '   scripts/x.ts:7   ',
      'C:\\proj\\app.ts:42\nC:\\proj\\app.ts:7',
      'a:b:12',
      'justapath\nno-colon-here',
      'a.ts:0\nb.ts:-3\n:34',
      'a.ts:1\r\nb.ts:2\r\n',
      'x.ts:00042',
      'deep/nested/path/file.tsx:1234'
    ]
    for (const sample of samples) {
      const expected = reference(sample).map((entry) => ({
        path: entry.path,
        items: entry.lines.map((line): ParsedItem => ({ line, condition: null, logMessage: null }))
      }))
      expect(parseBreakpointText(sample)).toEqual(expected)
    }
  })
})
