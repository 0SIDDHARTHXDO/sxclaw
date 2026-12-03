import { describe, expect, it } from 'vitest'
import { parseTestOutput, summarizeParsed } from './test-output'

describe('test output parser', () => {
  it('reads TAP results, directives and failure details', () => {
    const parsed = parseTestOutput([
      'TAP version 13',
      'ok 1 - adds numbers',
      'not ok 2 - subtracts numbers # FIXME',
      '  ---',
      '  expected 1 to equal 2',
      'ok 3 - skips network # SKIP offline',
      ''
    ].join('\n'))
    expect(parsed.format).toBe('tap')
    expect(parsed.results.map((result) => [result.name, result.status])).toEqual([
      ['adds numbers', 'passed'],
      ['subtracts numbers', 'failed'],
      ['skips network', 'skipped']
    ])
    expect(parsed.results[2]?.detail).toBe('offline')
  })

  it('reads Node spec reporter symbols and strips timings', () => {
    const parsed = parseTestOutput([
      '✔ greet returns a string (1.234ms)',
      '✖ handles null (0.5ms)',
      '﹣ skipped on windows'
    ].join('\n'))
    expect(parsed.format).toBe('node-spec')
    expect(parsed.results.map((result) => result.status)).toEqual(['passed', 'failed', 'skipped'])
    expect(parsed.results[0]?.name).toBe('greet returns a string')
  })

  it('reads pytest verbose lines with file identity', () => {
    const parsed = parseTestOutput([
      'tests/test_core.py::test_add PASSED    [ 50%]',
      'tests/test_core.py::test_fail FAILED  [100%]',
      'tests/test_core.py::test_slow SKIPPED'
    ].join('\n'))
    expect(parsed.format).toBe('pytest')
    expect(parsed.results[0]).toMatchObject({ status: 'passed', file: 'tests/test_core.py' })
    expect(parsed.results[1]?.status).toBe('failed')
    expect(parsed.results[2]?.status).toBe('skipped')
    expect(summarizeParsed(parsed)).toEqual({ passed: 1, failed: 1, skipped: 1 })
  })

  it('reports an unknown format instead of guessing results', () => {
    const parsed = parseTestOutput('all good, trust me\n2 passing (30ms)')
    expect(parsed).toEqual({ format: 'unknown', results: [], truncated: false })
    expect(summarizeParsed(parsed)).toEqual({ passed: 0, failed: 0, skipped: 0 })
  })

  it('strips ANSI colour and caps the result list', () => {
    const lines = ['\u001b[32mok 1 - coloured\u001b[0m']
    for (let index = 0; index < 600; index += 1) lines.push(`ok ${index + 2} - case ${index}`)
    const parsed = parseTestOutput(lines.join('\n'))
    expect(parsed.results[0]?.name).toBe('coloured')
    expect(parsed.results).toHaveLength(500)
    expect(parsed.truncated).toBe(true)
  })

  it('is safe on empty and malformed input', () => {
    expect(parseTestOutput('').format).toBe('unknown')
    expect(parseTestOutput('ok\nnot ok\n').format).toBe('unknown')
  })
})
