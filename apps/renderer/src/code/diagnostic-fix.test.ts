import { describe, expect, it } from 'vitest'
import type { IdeDiagnostic } from '@openassist/shared-contracts'
import {
  buildDiagnosticContextBlock,
  buildDiagnosticFixPrompt,
  formatDiagnosticLocation
} from './diagnostic-fix'

/**
 * These builders are pure, so they are tested directly. The store wiring that
 * CodeProblemsPanel layers on top (open the dock, switch to agent mode, attach
 * the file, stage the prompt) is a thin orchestration over real store actions
 * and is exercised in the app, not stubbed here.
 */

const base: IdeDiagnostic = {
  uri: 'file:///w/src/index.ts',
  file: 'src/index.ts',
  line: 41,
  character: 8,
  severity: 'error',
  message: "Cannot find name 'foo'.",
  source: 'ts'
}

describe('formatDiagnosticLocation', () => {
  it('renders the location 1-based (LSP is 0-based)', () => {
    expect(formatDiagnosticLocation(base, 'src/index.ts')).toBe('src/index.ts:42:9')
  })
})

describe('buildDiagnosticFixPrompt', () => {
  it('names the severity, source, 1-based location and verbatim message', () => {
    const prompt = buildDiagnosticFixPrompt(base, 'src/index.ts')
    expect(prompt).toContain('Fix this error (reported by ts) at src/index.ts:42:9:')
    expect(prompt).toContain("Cannot find name 'foo'.")
    expect(prompt).toContain('smallest change')
  })

  it('omits the source clause when the diagnostic has none', () => {
    const prompt = buildDiagnosticFixPrompt({ ...base, source: null }, 'src/index.ts')
    expect(prompt).toContain('Fix this error at src/index.ts:42:9:')
    expect(prompt).not.toContain('reported by')
  })

  it('carries a warning severity through verbatim', () => {
    const prompt = buildDiagnosticFixPrompt(
      { ...base, severity: 'warning', message: 'Unused variable x', source: 'eslint' },
      'a.ts'
    )
    expect(prompt.startsWith('Fix this warning (reported by eslint) at a.ts:42:9:')).toBe(true)
  })
})

describe('buildDiagnosticContextBlock', () => {
  it('is a diagnostics block with a compact label and the exact record', () => {
    const block = buildDiagnosticContextBlock(base, 'src/index.ts')
    expect(block.type).toBe('diagnostics')
    expect(block.label).toBe('error @ src/index.ts:42:9')
    expect(block.content).toBe("error at src/index.ts:42:9 [ts]: Cannot find name 'foo'.")
  })

  it('falls back to a generic tag when no source is reported', () => {
    const block = buildDiagnosticContextBlock({ ...base, source: null }, 'src/index.ts')
    expect(block.content).toContain('[diagnostic]:')
  })
})
