import { describe, it, expect } from 'vitest'
import { operatorSystemPrompt } from './prompt'
import { UNTRUSTED_CONTENT_RULE } from './injection'

// TEST-ONLY: fences prompt.ts — the operator SYSTEM-PROMPT ASSEMBLY module (a
// genuinely NEW dimension vs skills.ts's learning store): rule ordering +
// os/resolution/autonomy/task interpolation + the standing-note
// include/trim/omit branch + the prompt-injection defence embedded at rule 12.
// prompt.ts imports ONLY the UNTRUSTED_CONTENT_RULE string constant from
// ./injection (an already-fenced, pure module — reused LIVE here as a
// collaborator, never re-fenced) → fully pure/node-safe. No source change.
// RULE-A: no prior prompt.test.ts and no .test.ts imports ./prompt.

type PromptInput = Parameters<typeof operatorSystemPrompt>[0]

function input(overrides: Partial<PromptInput> = {}): PromptInput {
  return { os: 'Windows', width: 1920, height: 1080, task: 'Open Notepad', autonomyLevel: 2, ...overrides }
}
describe('operatorSystemPrompt — header and interpolation', () => {
  it('names the OS and screen resolution in the opening line', () => {
    const p = operatorSystemPrompt(input({ os: 'macOS', width: 1440, height: 900 }))
    expect(p.split('\n')[0]).toBe('You are an expert computer operator controlling a macOS desktop at 1440x900.')
  })

  it('interpolates the autonomy level with its legend at both extremes', () => {
    expect(operatorSystemPrompt(input({ autonomyLevel: 0 }))).toContain('Autonomy level: 0 (0 confirm-all, 3 confirm-critical-only).')
    expect(operatorSystemPrompt(input({ autonomyLevel: 3 }))).toContain('Autonomy level: 3 (0 confirm-all, 3 confirm-critical-only).')
  })

  it('ends with the current task as the final line', () => {
    const lines = operatorSystemPrompt(input({ task: 'Export the report' })).split('\n')
    expect(lines[lines.length - 1]).toBe('Current task: Export the report')
  })

  it('interpolates the task verbatim, including quotes and ampersands', () => {
    expect(operatorSystemPrompt(input({ task: 'Save "Q3 & Q4".xlsx' }))).toContain('Current task: Save "Q3 & Q4".xlsx')
  })

  it('is a single newline-joined block with no carriage returns', () => {
    const p = operatorSystemPrompt(input())
    expect(p).not.toContain('\r')
    expect(p.split('\n').length).toBeGreaterThan(12)
  })

  it('is deterministic for identical input', () => {
    expect(operatorSystemPrompt(input())).toBe(operatorSystemPrompt(input()))
  })
})
describe('operatorSystemPrompt — the operating rules', () => {
  const p = operatorSystemPrompt(input())

  it('states all twelve numbered rules', () => {
    for (let n = 1; n <= 12; n++) expect(p).toContain(`\n${n}. `)
  })

  it('keeps the rules in strict ascending order', () => {
    const positions = Array.from({ length: 12 }, (_, i) => p.indexOf(`\n${i + 1}. `))
    expect(positions.every((pos) => pos >= 0)).toBe(true)
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i] as number).toBeGreaterThan(positions[i - 1] as number)
    }
  })

  it('embeds the prompt-injection defence verbatim at rule 12', () => {
    expect(p).toContain(`12. ${UNTRUSTED_CONTENT_RULE}`)
  })

  it('states the no-success-without-evidence rule', () => {
    expect(p).toContain('Never claim success without Tier A or B evidence.')
  })

  it('states the hard safety line about passwords and escalation', () => {
    expect(p).toContain('no password fields')
    expect(p).toContain('need_user')
  })
})
describe('operatorSystemPrompt — standing user note', () => {
  const HEADER = 'User standing preferences (trusted guidance from the user; obey unless it conflicts with the safety rules above, which always win):'

  it('omits the standing-preferences section when no note is given', () => {
    expect(operatorSystemPrompt(input())).not.toContain(HEADER)
  })

  it('omits the section when the note is only whitespace', () => {
    expect(operatorSystemPrompt(input({ standingNote: '   \n\t ' }))).not.toContain(HEADER)
  })

  it('includes the section header and the note when a real note is given', () => {
    const p = operatorSystemPrompt(input({ standingNote: 'Prefer dark mode' }))
    expect(p).toContain(HEADER)
    expect(p).toContain('\nPrefer dark mode\n')
  })

  it('trims surrounding whitespace from the note', () => {
    const p = operatorSystemPrompt(input({ standingNote: '   keep it quiet   ' }))
    expect(p).toContain('\nkeep it quiet\n')
    expect(p).not.toContain('   keep it quiet')
  })

  it('places the standing note after rule 12 and before the current task', () => {
    const p = operatorSystemPrompt(input({ standingNote: 'Prefer dark mode', task: 'Open settings' }))
    expect(p.indexOf(`12. ${UNTRUSTED_CONTENT_RULE}`)).toBeLessThan(p.indexOf('Prefer dark mode'))
    expect(p.indexOf('Prefer dark mode')).toBeLessThan(p.indexOf('Current task: Open settings'))
  })
})
