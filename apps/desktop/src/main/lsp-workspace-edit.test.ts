import { describe, expect, it } from 'vitest'
import { MAX_IDE_RENAME_FILES } from '@openassist/shared-contracts'
import {
  applyTextEdits,
  firstChangedLinePreview,
  normalizeWorkspaceEdit,
  WorkspaceEditError
} from './lsp-workspace-edit'

const resolve = (uri: string): string | null => {
  if (!uri.startsWith('file:///ws/')) return null
  return uri.slice('file:///ws/'.length)
}

const edit = (startLine: number, startCharacter: number, endLine: number, endCharacter: number, newText: string) => ({
  range: { start: { line: startLine, character: startCharacter }, end: { line: endLine, character: endCharacter } },
  newText
})

describe('normalizeWorkspaceEdit', () => {
  it('accepts a changes record and sorts edits descending per file', () => {
    const files = normalizeWorkspaceEdit({
      changes: {
        'file:///ws/src/app.ts': [edit(0, 6, 0, 11, 'alice2'), edit(2, 0, 2, 3, 'let')]
      }
    }, resolve)
    expect(files).toHaveLength(1)
    expect(files[0]?.path).toBe('src/app.ts')
    expect(files[0]?.edits.map((entry) => entry.startLine)).toEqual([2, 0])
  })

  it('accepts documentChanges and ignores their document version', () => {
    const files = normalizeWorkspaceEdit({
      documentChanges: [{
        textDocument: { uri: 'file:///ws/src/model.ts', version: 7 },
        edits: [edit(1, 9, 1, 14, 'person')]
      }]
    }, resolve)
    expect(files).toEqual([{ path: 'src/model.ts', edits: [{ startLine: 1, startCharacter: 9, endLine: 1, endCharacter: 14, newText: 'person' }] }])
  })

  it('refuses file create/rename/delete operations instead of applying them partially', () => {
    expect(() => normalizeWorkspaceEdit({
      documentChanges: [{ kind: 'rename', oldUri: 'file:///ws/a.ts', newUri: 'file:///ws/b.ts' }]
    }, resolve)).toThrow(WorkspaceEditError)
    try {
      normalizeWorkspaceEdit({ documentChanges: [{ kind: 'delete', uri: 'file:///ws/a.ts' }] }, resolve)
    } catch (error) {
      expect((error as WorkspaceEditError).code).toBe('unsupported-operation')
    }
  })

  it('refuses files outside the workspace', () => {
    try {
      normalizeWorkspaceEdit({ changes: { 'file:///etc/passwd': [edit(0, 0, 0, 0, 'x')] } }, resolve)
      throw new Error('should have thrown')
    } catch (error) {
      expect((error as WorkspaceEditError).code).toBe('outside-workspace')
    }
  })

  it('rejects inverted, malformed and overlapping ranges', () => {
    expect(() => normalizeWorkspaceEdit({ changes: { 'file:///ws/a.ts': [edit(2, 0, 1, 0, 'x')] } }, resolve)).toThrow(/inverted/u)
    expect(() => normalizeWorkspaceEdit({ changes: { 'file:///ws/a.ts': [{ range: {}, newText: 'x' }] } }, resolve)).toThrow(/invalid position|no position/u)
    expect(() => normalizeWorkspaceEdit({
      changes: { 'file:///ws/a.ts': [edit(0, 0, 0, 5, 'x'), edit(0, 3, 0, 8, 'y')] }
    }, resolve)).toThrow(/overlapping/u)
    // Touching ranges are NOT overlapping.
    expect(normalizeWorkspaceEdit({
      changes: { 'file:///ws/a.ts': [edit(0, 0, 0, 5, 'x'), edit(0, 5, 0, 8, 'y')] }
    }, resolve)).toHaveLength(1)
  })

  it('rejects an empty edit and oversized file counts', () => {
    expect(() => normalizeWorkspaceEdit({ changes: {} }, resolve)).toThrow(/no edits/u)
    const changes: Record<string, unknown[]> = {}
    for (let index = 0; index < 129; index += 1) changes[`file:///ws/f${index}.ts`] = [edit(0, 0, 0, 1, 'x')]
    expect(normalizeWorkspaceEdit({ changes }, resolve)).toHaveLength(129)
    for (let index = 129; index <= MAX_IDE_RENAME_FILES; index++) changes['file:///ws/f'+index+'.ts'] = [edit(0,0,0,1,'x')]
    expect(() => normalizeWorkspaceEdit({ changes }, resolve)).toThrow('limit is ' + MAX_IDE_RENAME_FILES)
  })
})

describe('applyTextEdits', () => {
  const content = 'line one\nline two\nline three\n'

  it('applies multiple edits without shifting earlier offsets', () => {
    const files = normalizeWorkspaceEdit({
      changes: {
        'file:///ws/a.ts': [
          edit(2, 5, 2, 10, 'THREE'),
          edit(0, 0, 0, 4, 'LINE'),
          edit(1, 4, 1, 4, 'X')
        ]
      }
    }, resolve)
    expect(applyTextEdits(content, files[0]!.edits)).toBe('LINE one\nlineX two\nline THREE\n')
  })

  it('preserves CRLF files and edits within a line', () => {
    const crlf = 'a\r\nbeta\r\nc\r\n'
    const files = normalizeWorkspaceEdit({ changes: { 'file:///ws/a.ts': [edit(1, 0, 1, 4, 'BETA')] } }, resolve)
    expect(applyTextEdits(crlf, files[0]!.edits)).toBe('a\r\nBETA\r\nc\r\n')
  })

  it('refuses a range past the end of the line instead of guessing', () => {
    const files = normalizeWorkspaceEdit({ changes: { 'file:///ws/a.ts': [edit(0, 0, 0, 99, 'x')] } }, resolve)
    expect(() => applyTextEdits(content, files[0]!.edits)).toThrow(/past the end of a line/u)
    const past = normalizeWorkspaceEdit({ changes: { 'file:///ws/a.ts': [edit(9, 0, 9, 0, 'x')] } }, resolve)
    expect(() => applyTextEdits(content, past[0]!.edits)).toThrow(/past the end of the file/u)
  })

  it('reports the first changed line for a preview', () => {
    expect(firstChangedLinePreview('a\nold name\nc', 'a\nnew name\nc')).toBe('new name')
  })
})

describe('bulk UTF-16 workspace edits', () => {
  it('preserves adjacent edits, surrogate pairs, multiline replacements and CRLF', () => {
    const source = '\u{1F680}ab\r\ncd'
    const edits = [
      { startLine: 1, startCharacter: 0, endLine: 1, endCharacter: 2, newText: 'z' },
      { startLine: 0, startCharacter: 3, endLine: 0, endCharacter: 4, newText: 'B\r\n2' },
      { startLine: 0, startCharacter: 2, endLine: 0, endCharacter: 3, newText: 'A' }
    ]
    expect(applyTextEdits(source, edits)).toBe('\u{1F680}AB\r\n2\r\nz')
    expect(() => applyTextEdits(source, [edits[0]!, edits[0]!])).toThrow(WorkspaceEditError)
  })

  it('replaces 10,000 adjacent identifiers without shifting offsets', () => {
    const edits = Array.from({ length: 10_000 }, (_, i) => ({
      startLine: 0, startCharacter: 9999 - i, endLine: 0, endCharacter: 10000 - i, newText: 'item'
    }))
    expect(applyTextEdits('x'.repeat(10_000), edits)).toBe('item'.repeat(10_000))
  })
})
