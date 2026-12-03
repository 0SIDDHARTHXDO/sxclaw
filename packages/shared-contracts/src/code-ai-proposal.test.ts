import { describe, expect, it } from 'vitest'
import { parseAiProposal, proposalInstruction, PROPOSAL_FORMAT_INSTRUCTION } from './code-ai-proposal'

describe('parseAiProposal', () => {
  it('parses a fenced JSON proposal into bounded patch ops', () => {
    const parsed = parseAiProposal([
      'Sure — here is the fix.',
      '',
      '```json',
      JSON.stringify({
        summary: 'Fix the off-by-one loop',
        files: [
          { path: 'src/loop.ts', action: 'modify', content: 'export const answer = 42\n' },
          { path: 'src/new.ts', action: 'create', content: 'export const ok = true\n' },
          { path: 'src/old.ts', action: 'delete' }
        ]
      }),
      '```'
    ].join('\n'))
    expect(parsed.summary).toBe('Fix the off-by-one loop')
    expect(parsed.files.map((file) => file.path)).toEqual(['src/loop.ts', 'src/new.ts', 'src/old.ts'])
    expect(parsed.ops.map((op) => op.op)).toEqual(['REPLACE_FILE', 'CREATE_FILE', 'DELETE_FILE'])
  })

  it('accepts a bare JSON object without a fence', () => {
    const parsed = parseAiProposal('{"files":[{"path":"a.ts","action":"modify","content":"x"}]}')
    expect(parsed.files[0]?.path).toBe('a.ts')
  })

  it('refuses prose-only answers, malformed JSON and invalid shapes without changing files', () => {
    expect(() => parseAiProposal('I would change the loop but cannot write files.')).toThrow(/did not return a structured/u)
    expect(() => parseAiProposal('```json\n{"files":\n```')).toThrow(/malformed JSON/u)
    expect(() => parseAiProposal('```json\n{"files":[]}\n```')).toThrow(/invalid/u)
    expect(() => parseAiProposal('```json\n{"files":[{"path":"a.ts","action":"modify"}]}\n```')).toThrow(/no content/u)
  })

  it('refuses traversal, absolute and duplicate paths before the patch engine sees them', () => {
    const escape = '```json\n{"files":[{"path":"../escape.ts","action":"modify","content":"x"}]}\n```'
    expect(() => parseAiProposal(escape)).toThrow(/outside the workspace/u)
    const absolute = '```json\n{"files":[{"path":"C:/windows/evil.ts","action":"modify","content":"x"}]}\n```'
    expect(() => parseAiProposal(absolute)).toThrow(/outside the workspace/u)
    const duplicate = '```json\n{"files":[{"path":"a.ts","action":"modify","content":"x"},{"path":"./a.ts","action":"modify","content":"y"}]}\n```'
    expect(() => parseAiProposal(duplicate)).toThrow(/same path twice/u)
  })

  it('bounds oversized payloads', () => {
    const tooMany = '```json\n' + JSON.stringify({
      files: Array.from({ length: 65 }, (_, index) => ({ path: `f${index}.ts`, action: 'create', content: 'x' }))
    }) + '\n```'
    expect(() => parseAiProposal(tooMany)).toThrow(/invalid/u)
  })

  it('documents the proposal contract for every edit action', () => {
    expect(proposalInstruction('fix')).toMatch(/fix/i)
    expect(proposalInstruction('fix-build')).toMatch(/do not weaken tests/i)
    expect(PROPOSAL_FORMAT_INSTRUCTION).toMatch(/workspace-relative/i)
  })
})
