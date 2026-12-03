import { describe, expect, it } from 'vitest'
import { Position, Range, Selection, TextEdit, EndOfLine } from './extension-text-types'
import { createExtensionSandbox, WorkspaceEdit, Uri } from './extension-sandbox'

describe('extension editor coordinates', () => {
  it('compares lexicographically and preserves identity for unchanged positions', () => {
    const p = new Position(2, 4)
    expect(p.isBefore(new Position(3, 0))).toBe(true)
    expect(p.isAfter(new Position(2, 3))).toBe(true)
    expect(p.isBeforeOrEqual(p)).toBe(true)
    expect(p.isAfterOrEqual(p)).toBe(true)
    expect(p.with()).toBe(p)
    expect(p.with({ character: 4 })).toBe(p)
    expect(p.translate()).toBe(p)
    expect(p.translate({ lineDelta: -1, characterDelta: 2 })).toEqual(new Position(1, 6))
    expect(p.with(undefined, 7)).toEqual(new Position(2, 7))
  })

  it.each([-1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1])('rejects invalid coordinates %s', value => {
    expect(() => new Position(value, 0)).toThrow()
    expect(() => new Position(0, value)).toThrow()
  })

  it('normalizes reversed ranges, includes endpoints and intersects touching ranges', () => {
    const range = new Range(3, 2, 1, 4)
    expect(range.start).toEqual(new Position(1, 4))
    expect(range.end).toEqual(new Position(3, 2))
    expect(range.contains(new Range(2, 0, 3, 2))).toBe(true)
    expect(range.contains(new Position(3, 3))).toBe(false)
    expect(range.intersection(new Range(3, 2, 4, 0))?.isEmpty).toBe(true)
    expect(range.intersection(new Range(4, 0, 5, 0))).toBeUndefined()
    expect(range.union(new Range(0, 0, 2, 0))).toEqual(new Range(0, 0, 3, 2))
    expect(range.with()).toBe(range)
    expect(range.with({ start: new Position(2, 0) })).toEqual(new Range(2, 0, 3, 2))
  })

  it('retains selection direction while exposing a sorted range', () => {
    const selection = new Selection(5, 8, 2, 1)
    expect(selection).toBeInstanceOf(Range)
    expect(selection.isReversed).toBe(true)
    expect(selection.anchor).toEqual(new Position(5, 8))
    expect(selection.active).toEqual(selection.start)
    expect(new Selection(selection.active, selection.anchor).isReversed).toBe(false)
    expect(() => { (selection as unknown as { active: Position }).active = new Position(0, 0) }).toThrow()
  })

  it('constructs edits without applying changes or losing UTF-16 text', () => {
    const point = new Position(0, 2)
    const edit = TextEdit.insert(point, '😀\r\nनमस्ते')
    expect(edit.range.isEmpty).toBe(true)
    expect(edit.newText).toBe('😀\r\nनमस्ते')
    expect(TextEdit.delete(new Range(0, 0, 1, 0)).newText).toBe('')
    expect(TextEdit.setEndOfLine(EndOfLine.CRLF).newEol).toBe(2)
    expect(() => TextEdit.setEndOfLine(3)).toThrow()
  })

  it('collects multi-file edits by URI value and replaces or removes their lists', () => {
    const edits = new WorkspaceEdit()
    const a = Uri.file('/workspace/a.ts')
    const same = Uri.parse(a.toString())
    const b = Uri.file('/workspace/b.ts')
    edits.insert(a, new Position(0, 0), 'first')
    edits.replace(same, new Range(1, 0, 1, 3), 'second')
    edits.delete(b, new Range(0, 0, 0, 4))
    expect(edits.size).toBe(2)
    expect(edits.get(a).map(edit => edit.newText)).toEqual(['first', 'second'])
    const list = edits.get(a)
    list.length = 0
    expect(edits.get(same)).toHaveLength(2)
    const entries = edits.entries()
    entries[0]![1].length = 0
    expect(edits.get(a)).toHaveLength(2)
    edits.set(a, [TextEdit.insert(new Position(2, 0), 'replacement')])
    expect(edits.get(a)).toHaveLength(1)
    edits.set(same, undefined)
    expect(edits.has(a)).toBe(false)
    edits.set(b, [])
    expect(edits.size).toBe(0)
    expect(() => edits.set(a, [{}] as TextEdit[])).toThrow(/TextEdit/)
  })

  it('exposes interoperable constructors to actual extension code in the VM', async () => {
    const sandbox = createExtensionSandbox({
      extensionId: 'fixture.coordinates', filename: 'extension.js', permissions: ['commands'],
      source: `const v = require('vscode'); exports.activate = ctx => {
        ctx.subscriptions.push(v.commands.registerCommand('coordinates.check', () => {
          const s = new v.Selection(2, 4, 0, 1);
          const e = v.TextEdit.replace(s, 'changed');
          const w = new v.WorkspaceEdit();
          const uri = v.Uri.file('/workspace/example.ts');
          w.insert(uri, new v.Position(0, 0), 'hello');
          return { reversed: s.isReversed, range: e.range instanceof v.Range,
            files: w.size, inserted: w.get(uri)[0].newText, start: e.range.start, eol: v.TextEdit.setEndOfLine(v.EndOfLine.LF).newEol,
            translated: new v.Position(0, 1).translate(1, 2), text: e.newText };
        }));
      }`,
      hooks: { readFile: async () => '', notification: () => {}, status: () => {}, log: () => {} }
    })
    try {
      await sandbox.activate()
      expect(await sandbox.invoke('coordinates.check', [])).toEqual({
        reversed: true, range: true, files: 1, inserted: 'hello', start: { line: 0, character: 1 }, eol: 1,
        translated: { line: 1, character: 3 }, text: 'changed'
      })
    } finally { await sandbox.deactivate() }
  })
})
