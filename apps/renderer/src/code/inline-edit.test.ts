/**
 * Real unit tests for the FR-CODE-047 inline-edit core — the instruction builder
 * and the selection→context-block mapping. Pure functions only: no DOM, no store.
 */

import { describe, expect, it } from 'vitest'
import {
  INLINE_EDIT_PRESETS,
  buildInlineEditInstruction,
  buildSelectionContextBlock,
  formatSelectionLocation,
  isEditAction,
  type InlineEditSelection
} from './inline-edit'

const multi: InlineEditSelection = { file: 'src/app.ts', startLine: 3, endLine: 9, text: 'const x = 1\nreturn x' }
const single: InlineEditSelection = { file: 'src/app.ts', startLine: 5, endLine: 5, text: 'const x = 1' }

describe('formatSelectionLocation', () => {
  it('renders a single line without a range and a span with one', () => {
    expect(formatSelectionLocation(single)).toBe('src/app.ts:5')
    expect(formatSelectionLocation(multi)).toBe('src/app.ts:3-9')
  })
})

describe('INLINE_EDIT_PRESETS / isEditAction', () => {
  it('offers the eight presets and excludes the free-form path', () => {
    expect(INLINE_EDIT_PRESETS).toHaveLength(8)
    expect(INLINE_EDIT_PRESETS).not.toContain('custom')
    expect(INLINE_EDIT_PRESETS).toEqual(['explain', 'improve', 'refactor', 'fix', 'optimize', 'document', 'tests', 'convert'])
  })

  it('treats every action except explain as an edit', () => {
    expect(isEditAction('explain')).toBe(false)
    for (const action of ['improve', 'refactor', 'fix', 'optimize', 'document', 'tests', 'convert', 'custom'] as const) {
      expect(isEditAction(action)).toBe(true)
    }
  })
})

describe('buildInlineEditInstruction', () => {
  it('explain asks for an explanation and never for a patch', () => {
    const out = buildInlineEditInstruction('explain', multi)
    expect(out).toContain('Explain what the selected code does')
    expect(out).toContain('src/app.ts:3-9 (7 lines)')
    expect(out).not.toContain('patch')
  })

  it('an edit action names the location and demands a reviewable patch', () => {
    const out = buildInlineEditInstruction('refactor', multi)
    expect(out).toContain('Refactor the selected code')
    expect(out).toContain('src/app.ts:3-9 (7 lines)')
    expect(out).toContain('Propose the change as a patch')
    expect(out.toLowerCase()).toContain('do not edit the file directly')
  })

  it('appends a free-form note to a preset action', () => {
    const out = buildInlineEditInstruction('convert', single, '  to Python  ')
    expect(out).toContain('Convert the selected code as described. to Python')
    expect(out).toContain('src/app.ts:5 (1 line)')
  })

  it('a custom action uses the free-form text as the instruction and steers changes to a patch', () => {
    const out = buildInlineEditInstruction('custom', single, 'extract this into a helper')
    expect(out.startsWith('extract this into a helper')).toBe(true)
    expect(out).toContain('If your answer includes code changes')
  })

  it('falls back to a generic instruction when custom is given no text', () => {
    const out = buildInlineEditInstruction('custom', single, '   ')
    expect(out).toContain('Work with the selected code as described.')
  })
})

describe('buildSelectionContextBlock', () => {
  it('builds a selection-typed block whose content is the exact selected text', () => {
    const block = buildSelectionContextBlock(multi)
    expect(block.type).toBe('selection')
    expect(block.label).toBe('selection src/app.ts:3-9 (7 lines)')
    expect(block.content).toBe('const x = 1\nreturn x')
  })

  it('uses the singular line word for a one-line selection', () => {
    expect(buildSelectionContextBlock(single).label).toBe('selection src/app.ts:5 (1 line)')
  })

  it('clamps the content to the contract limit so a huge selection still sends', () => {
    const huge: InlineEditSelection = { file: 'src/big.ts', startLine: 1, endLine: 2, text: 'a'.repeat(500_000) }
    const block = buildSelectionContextBlock(huge)
    expect(block.content.length).toBe(400_000)
    expect(block.label.length).toBeLessThanOrEqual(200)
  })
})
