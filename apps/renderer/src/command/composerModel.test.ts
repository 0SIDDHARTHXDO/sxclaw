import { describe, expect, it } from 'vitest'
import {
  composerVisualState,
  composerCoreState,
  launchEnabled,
  launchIntent,
  sectionsDimmed,
  shouldRecall,
  activePicker,
  insertMention,
  pruneMentions,
  intentPlaceholder,
  launchKeyHint,
  composerTopOffset,
  commandColumnWidth,
  commandTwoColumn,
  recentRowLimit,
  contextItemResidency,
  contextChipAriaLabel,
  visibleContextChips,
  computerChipWord,
  computerAccessLabel,
  launchButtonAriaLabel,
  defaultHowSettings,
  filterCandidates,
  nextPickerIndex,
  pickerTitle,
  COMPUTER_ACCESS_OPTIONS,
  CONTEXT_TYPE_RESIDENCY,
  type ComposerFlags,
  type ContextItem,
  type MentionCandidate,
  type MentionRange,
} from './composerModel'

const cand = (label: string, over: Partial<MentionCandidate> = {}): MentionCandidate => ({
  type: 'file',
  id: label,
  label,
  ...over,
})

describe('inline picker candidates (§9.4)', () => {
  const list: MentionCandidate[] = [cand('report.pdf'), cand('README.md'), cand('budget.xlsx')]
  it('empty query keeps all, alphabetical', () => {
    expect(filterCandidates(list, '').map((c) => c.label)).toEqual(['budget.xlsx', 'README.md', 'report.pdf'])
  })
  it('filters case-insensitively and ranks by match position', () => {
    expect(filterCandidates(list, 're').map((c) => c.label)).toEqual(['README.md', 'report.pdf'])
    expect(filterCandidates(list, 'PDF').map((c) => c.label)).toEqual(['report.pdf'])
  })
  it('respects the limit', () => {
    expect(filterCandidates(list, '', 1)).toHaveLength(1)
  })
  it('wraps the active index at both ends', () => {
    expect(nextPickerIndex(0, 3, -1)).toBe(2)
    expect(nextPickerIndex(2, 3, 1)).toBe(0)
    expect(nextPickerIndex(0, 0, 1)).toBe(0)
  })
  it('titles the picker per kind', () => {
    expect(pickerTitle('context')).toBe('Add context')
    expect(pickerTitle('skill')).toBe('Run a skill')
  })
})

function flags(over: Partial<ComposerFlags> = {}): ComposerFlags {
  return {
    focused: false,
    hasText: false,
    estimating: false,
    hasEstimate: false,
    dragOver: false,
    launching: false,
    launchFailed: false,
    blocked: false,
    readOnly: false,
    ...over,
  }
}

describe('composerVisualState', () => {
  it('resolves most-specific-first (§9.5)', () => {
    expect(composerVisualState(flags({ readOnly: true, launchFailed: true }))).toBe('read-only')
    expect(composerVisualState(flags({ launchFailed: true, launching: true }))).toBe('launch-failed')
    expect(composerVisualState(flags({ launching: true, blocked: true }))).toBe('launching')
    expect(composerVisualState(flags({ blocked: true, dragOver: true }))).toBe('blocked')
    expect(composerVisualState(flags({ dragOver: true, hasText: true }))).toBe('drag-over')
  })

  it('covers the empty/typing/estimating/ready ladder', () => {
    expect(composerVisualState(flags())).toBe('idle-empty')
    expect(composerVisualState(flags({ focused: true }))).toBe('focused-empty')
    expect(composerVisualState(flags({ hasText: true }))).toBe('typing')
    expect(composerVisualState(flags({ hasText: true, estimating: true }))).toBe('estimating')
    expect(composerVisualState(flags({ hasText: true, hasEstimate: true }))).toBe('ready')
  })
})
describe('composerCoreState', () => {
  it('maps each visual state to its Core column state (§9.5)', () => {
    expect(composerCoreState('idle-empty')).toBe('idle')
    expect(composerCoreState('focused-empty')).toBe('idle')
    expect(composerCoreState('read-only')).toBe('idle')
    expect(composerCoreState('typing')).toBe('ready')
    expect(composerCoreState('estimating')).toBe('ready')
    expect(composerCoreState('ready')).toBe('ready')
    expect(composerCoreState('drag-over')).toBe('ready')
    expect(composerCoreState('launching')).toBe('thinking')
    expect(composerCoreState('blocked')).toBe('offline')
    expect(composerCoreState('launch-failed')).toBe('error')
  })
})

describe('launchEnabled', () => {
  it('is enabled only with intent text and nothing blocking (§9.5)', () => {
    expect(launchEnabled('typing')).toBe(true)
    expect(launchEnabled('estimating')).toBe(true)
    expect(launchEnabled('ready')).toBe(true)
    expect(launchEnabled('drag-over')).toBe(true)
    expect(launchEnabled('idle-empty')).toBe(false)
    expect(launchEnabled('focused-empty')).toBe(false)
    expect(launchEnabled('launching')).toBe(false)
    expect(launchEnabled('blocked')).toBe(false)
    expect(launchEnabled('read-only')).toBe(false)
  })
})

describe('launchIntent', () => {
  const base = { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false }
  it('routes Enter / Shift+Enter / Ctrl|Cmd+Enter (§9.4 item 5)', () => {
    expect(launchIntent(base)).toBe('foreground')
    expect(launchIntent({ ...base, shiftKey: true })).toBe('newline')
    expect(launchIntent({ ...base, ctrlKey: true })).toBe('background')
    expect(launchIntent({ ...base, metaKey: true })).toBe('background')
    expect(launchIntent({ ...base, key: 'a' })).toBeNull()
  })
  it('prefers newline when both shift and ctrl are held', () => {
    expect(launchIntent({ ...base, shiftKey: true, ctrlKey: true })).toBe('newline')
  })
})

describe('sectionsDimmed / shouldRecall', () => {
  it('dims below the composer only when focused with text (§9.7)', () => {
    expect(sectionsDimmed(true, true)).toBe(true)
    expect(sectionsDimmed(true, false)).toBe(false)
    expect(sectionsDimmed(false, true)).toBe(false)
  })
  it('recalls on Up arrow only in an empty composer (§9.4 item 6)', () => {
    expect(shouldRecall({ key: 'ArrowUp' }, false)).toBe(true)
    expect(shouldRecall({ key: 'ArrowUp' }, true)).toBe(false)
    expect(shouldRecall({ key: 'ArrowDown' }, false)).toBe(false)
  })
})

describe('activePicker', () => {
  it('opens the Context picker at an @ anywhere and captures the query', () => {
    expect(activePicker('hello @inv', 10)).toEqual({ kind: 'context', query: 'inv', tokenStart: 6 })
    expect(activePicker('@', 1)).toEqual({ kind: 'context', query: '', tokenStart: 0 })
  })
  it('opens the Skill picker only when / is the first character', () => {
    expect(activePicker('/rev', 4)).toEqual({ kind: 'skill', query: 'rev', tokenStart: 0 })
    expect(activePicker('go /rev', 7)).toBeNull()
  })
  it('closes at whitespace so a completed mention does not keep it open', () => {
    expect(activePicker('@done more', 10)).toBeNull()
    expect(activePicker('plain text', 10)).toBeNull()
  })
})

describe('insertMention', () => {
  it('replaces the token with the label plus a trailing space and repositions the caret', () => {
    const r = insertMention('hi @inv', 3, 7, { type: 'context', id: 'c1', label: '@Invoices' })
    expect(r.text).toBe('hi @Invoices ')
    expect(r.caret).toBe('hi @Invoices '.length)
    expect(r.mention).toEqual({ start: 3, end: 3 + '@Invoices'.length, type: 'context', id: 'c1', label: '@Invoices' })
  })
  it('keeps trailing text after the caret', () => {
    const r = insertMention('a @b|c', 2, 4, { type: 'file', id: 'f1', label: '@budget.csv' })
    // token [2,4) = '@b'; slice(4) = '|c' is preserved verbatim after the inserted label + space.
    expect(r.text).toBe('a @budget.csv |c')
    expect(r.caret).toBe('a @budget.csv '.length)
  })
})

describe('pruneMentions', () => {
  it('drops ranges whose slice no longer matches the label', () => {
    const mentions: MentionRange[] = [
      { start: 0, end: 4, type: 'context', id: 'c1', label: '@Inv' },
      { start: 5, end: 9, type: 'file', id: 'f1', label: '@doc' },
    ]
    expect(pruneMentions('@Inv @doc', mentions)).toHaveLength(2)
    expect(pruneMentions('@XXX @doc', mentions)).toEqual([mentions[1]])
    expect(pruneMentions('', mentions)).toHaveLength(0)
  })
})

describe('geometry & copy', () => {
  it('composerTopOffset clamps under 800px and takes the larger of 96/22% otherwise (§9.2/§9.11)', () => {
    expect(composerTopOffset(700)).toBe(64)
    expect(composerTopOffset(800)).toBe(176)
    expect(composerTopOffset(1200)).toBe(264)
  })
  it('commandColumnWidth and commandTwoColumn switch at 1920px', () => {
    expect(commandColumnWidth(1920)).toBe(960)
    expect(commandColumnWidth(1400)).toBe(760)
    expect(commandColumnWidth(600)).toBe(600)
    expect(commandTwoColumn(1920)).toBe(true)
    expect(commandTwoColumn(1919)).toBe(false)
  })
  it('recentRowLimit shrinks on short windows', () => {
    expect(recentRowLimit(700)).toBe(4)
    expect(recentRowLimit(900)).toBe(6)
  })
  it('intentPlaceholder and launchKeyHint carry the §13.5/§9.3 copy', () => {
    expect(intentPlaceholder('command')).toBe('Tell SXCLAW what you want done')
    expect(intentPlaceholder('steer')).toContain('Steer')
    expect(launchKeyHint(true)).toContain('Cmd+Enter')
    expect(launchKeyHint(false)).toContain('Ctrl+Enter')
  })
})

describe('WITH row context chips (§9.3)', () => {
  const file: ContextItem = { id: 'f1', type: 'file', label: 'report.pdf' }
  const url: ContextItem = { id: 'u1', type: 'url', label: 'example.com' }
  it('resolves residency from type, honouring an override', () => {
    expect(contextItemResidency(file)).toBe('local')
    expect(contextItemResidency(url)).toBe('cloud')
    expect(contextItemResidency({ ...file, residency: 'permission' })).toBe('permission')
    expect(CONTEXT_TYPE_RESIDENCY.url).toBe('cloud')
  })
  it('labels the remove button per type', () => {
    expect(contextChipAriaLabel(file)).toBe('File: report.pdf. Remove.')
    expect(contextChipAriaLabel(url)).toBe('Link: example.com. Remove.')
  })
  it('folds overflow into a +N count', () => {
    const items = [file, url, { ...file, id: 'f2' }, { ...file, id: 'f3' }]
    expect(visibleContextChips(items, 2)).toEqual({ visible: [file, url], overflow: 2 })
    expect(visibleContextChips(items, 0).overflow).toBe(0)
    expect(visibleContextChips(items, 10).overflow).toBe(0)
  })
})

describe('HOW row helpers (§9.3/§9.4)', () => {
  it('names the computer chip and access options', () => {
    expect(computerChipWord('ready')).toBe('Computer ready')
    expect(computerChipWord('ask')).toBe('Ask first')
    expect(computerAccessLabel('ask')).toBe('Ask me first')
    expect(COMPUTER_ACCESS_OPTIONS.map((o) => o.value)).toEqual(['ready', 'off', 'ask'])
  })
  it('labels the launch button by state', () => {
    expect(launchButtonAriaLabel(true, false)).toBe('Launch (Enter)')
    expect(launchButtonAriaLabel(false, false)).toContain('Type a task')
    expect(launchButtonAriaLabel(true, true)).toBe('Launching')
  })
  it('builds default HOW settings (Act, ask-first)', () => {
    expect(defaultHowSettings('gpt', 'general')).toEqual({
      mode: 'act',
      agentProfileId: 'general',
      modelId: 'gpt',
      computerAccess: 'ask',
    })
  })
})
