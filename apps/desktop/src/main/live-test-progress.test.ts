import { describe, expect, it } from 'vitest'
import { appendBounded, completeLines, liveProgress } from './live-test-progress'

describe('live test progress', () => {
  it('parses only complete lines, so a partial line cannot invent a result', () => {
    expect(completeLines('ok 1 - done\nnot ok 2 - par')).toBe('ok 1 - done\n')
    expect(liveProgress('ok 1 - done\nnot ok 2 - par')).toMatchObject({ passed: 1, failed: 0 })
    expect(liveProgress('ok 1 - done\n')).toMatchObject({ passed: 1, failed: 0, skipped: 0 })
    expect(liveProgress('ok 1 - par')).toEqual({ passed: null, failed: null, skipped: null, runningTest: null, format: 'unknown' })
  })

  it('parses TAP, Node spec and pytest complete lines', () => {
    expect(liveProgress('ok 1 - a\nnot ok 2 - b\nok 3 - c # SKIP\n')).toMatchObject({ passed: 1, failed: 1, skipped: 1 })
    expect(liveProgress('\u2714 passes (1ms)\n\u2716 fails\n')).toMatchObject({ passed: 1, failed: 1 })
    expect(liveProgress('tests/test_a.py::test_one PASSED\ntests/test_a.py::test_two FAILED\n')).toMatchObject({ passed: 1, failed: 1 })
  })

  it('strips ANSI escapes and keeps unknown formats unknown', () => {
    expect(liveProgress('\u001b[32mok 1 - coloured\u001b[0m\n')).toMatchObject({ passed: 1 })
    expect(liveProgress('all tests look great\n')).toMatchObject({ passed: null, format: 'unknown' })
    expect(liveProgress('')).toMatchObject({ passed: null, format: 'unknown' })
  })

  it('is monotonic when duplicate chunks are appended', () => {
    const once = 'ok 1 - a\nok 2 - b\n'
    const doubled = once + once
    expect(liveProgress(doubled).passed).toBe(2)
    expect(liveProgress(doubled).passed).toBeGreaterThanOrEqual(liveProgress(once).passed ?? 0)
  })

  it('bounds the retained output', () => {
    const big = 'x'.repeat(300_000)
    expect(appendBounded('', big)).toHaveLength(200_000)
    expect(appendBounded('abc', 'def')).toBe('abcdef')
  })

  it('never invents a currently-running test', () => {
    expect(liveProgress('ok 1 - done\n').runningTest).toBeNull()
  })
})
