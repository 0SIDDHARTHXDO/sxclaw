import { describe, expect, it } from 'vitest'
import { MAX_COMPLETION_ITEMS, normalizeCompletion } from './lsp-completion'

describe('LSP completion normalization', () => {
  it('accepts a bare array and a CompletionList, preserving item details', () => {
    expect(normalizeCompletion([
      { label: 'greet', kind: 3, detail: '(user: User) => string', documentation: 'Greets', sortText: 'a' }
    ])).toEqual({
      isIncomplete: false,
      items: [{
        label: 'greet',
        kind: 3,
        detail: '(user: User) => string',
        documentation: 'Greets',
        insertText: 'greet',
        isSnippet: false,
        filterText: null,
        sortText: 'a'
      }]
    })

    const list = normalizeCompletion({ isIncomplete: true, items: [{ label: 'x' }] })
    expect(list.isIncomplete).toBe(true)
    expect(list.items).toHaveLength(1)
  })

  it('prefers textEdit.newText over insertText and never applies additionalTextEdits', () => {
    const result = normalizeCompletion([{
      label: 'log',
      insertText: 'ignored',
      textEdit: { range: {}, newText: 'console.log()' },
      additionalTextEdits: [{ range: {}, newText: 'import "x"' }]
    }])
    expect(result.items[0]?.insertText).toBe('console.log()')
    // The edit list has no field for additional edits at all.
    expect(Object.keys(result.items[0] ?? {})).not.toContain('additionalTextEdits')
  })

  it('handles object labels, MarkupContent documentation and snippet items', () => {
    const result = normalizeCompletion([{
      label: { label: 'const', description: 'keyword' },
      kind: 14,
      documentation: { kind: 'markdown', value: '**const** declaration' },
      insertText: 'const ${1:name} = ${2:value}',
      insertTextFormat: 2
    }])
    expect(result.items[0]).toMatchObject({
      label: 'const',
      documentation: '**const** declaration',
      insertText: 'const ${1:name} = ${2:value}',
      isSnippet: true
    })
  })

  it('skips malformed items instead of inventing one', () => {
    const result = normalizeCompletion([
      null,
      42,
      { kind: 3 },
      { label: '' },
      { label: 'ok', kind: 99, detail: 42, documentation: {}, filterText: [] }
    ])
    expect(result.items).toEqual([{
      label: 'ok',
      kind: 0,
      detail: null,
      documentation: null,
      insertText: 'ok',
      isSnippet: false,
      filterText: null,
      sortText: null
    }])
  })

  it('deduplicates identical label+text offers and caps the list', () => {
    const items = Array.from({ length: MAX_COMPLETION_ITEMS + 20 }, (_, index) => ({ label: `item${index}` }))
    items.push({ label: 'item0' })
    expect(normalizeCompletion(items).items).toHaveLength(MAX_COMPLETION_ITEMS)
  })

  it('returns an empty, non-incomplete result for null/odd payloads', () => {
    expect(normalizeCompletion(null)).toEqual({ items: [], isIncomplete: false })
    expect(normalizeCompletion('nope')).toEqual({ items: [], isIncomplete: false })
    expect(normalizeCompletion({ items: 'nope' })).toEqual({ items: [], isIncomplete: false })
  })
})
